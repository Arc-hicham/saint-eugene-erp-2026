# -*- coding: utf-8 -*-
"""
Hotix HNG report parser for HSE ERP (including exact HNG.FRONT v2.9.9.8 'Feuille Situation Synthétique').
Supports Excel (.xlsx, .xls), CSV/TSV (.csv, .tsv), and PDF (.pdf) operational revenue reports.
Automatically maps French/English/Arabic headers, validates figures, separates
DAILY, MONTHLY, and ANNUAL periods, and keeps revenue strictly distinct from collections.
"""
from __future__ import annotations

import csv
import io
import json
import re
import unicodedata
from pathlib import Path
from typing import Any

import openpyxl
import pypdf
import xlrd

from shared.money import round_dzd, today_iso

FRENCH_MONTHS: dict[str, int] = {
    "janvier": 1,
    "fevrier": 2,
    "février": 2,
    "mars": 3,
    "avril": 4,
    "mai": 5,
    "juin": 6,
    "juillet": 7,
    "aout": 8,
    "août": 8,
    "septembre": 9,
    "octobre": 10,
    "novembre": 11,
    "decembre": 12,
    "décembre": 12,
}

FIELD_SYNONYMS: dict[str, tuple[str, ...]] = {
    "report_date": ("date", "jour", "periode", "period", "report_date", "date_rapport", "التاريخ"),
    "accommodation_revenue_ht": (
        "accommodation", "hebergement", "hébergement", "ca_hebergement", "chambres_ca", "room_revenue", "إيرادات الإيواء",
    ),
    "restaurant_revenue_ht": (
        "restaurant", "restauration", "f&b", "fb_revenue", "ca_restaurant", "banquet", "petit_dejeuner", "capitole", "المطعم",
    ),
    "other_services_revenue_ht": (
        "other", "autres", "autres_services", "divers", "spa", "laundry", "blanchisserie", "location_salle", "navette", "خدمات أخرى",
    ),
    "reported_taxes": ("tva", "vat", "taxes", "impots", "tax_amount", "droit_de_timbre", "timbre", "الضرائب"),
    "tourist_tax": ("taxe_sejour", "taxe de séjour", "taxe_de_sejour", "tourist_tax", "sejour_tax", "رسم الإقامة"),
    "occupied_rooms": ("occupied", "occupees", "occupées", "chambres_vendues", "chambres_occupees", "rooms_sold", "الغرف المشغولة"),
    "available_rooms": ("available", "disponibles", "capacite", "capacity", "chambres_disponibles", "capacite_chambre", "الطاقة الاستيعابية"),
    "occupancy_rate": ("occupancy", "taux_occupation", "taux d'occupation", "occ_rate", "to_%", "نسبة الإشغال"),
    "cash_collections": ("cash", "especes", "espèces", "encaissement_especes", "caisse", "نقدا"),
    "cib_card_collections": ("cib", "tpe", "card", "carte", "edahabia", "cb", "visa", "master_card", "mastercard", "بطاقة"),
    "transfer_collections": ("transfer", "virement", "virements", "bank_transfer", "تحويل"),
    "cheque_collections": ("cheque", "chèque", "cheques", "chèques", "شيك"),
}


def _clean_spaces(text: str) -> str:
    return (
        str(text or "")
        .replace("\u202f", " ")
        .replace("\u00a0", " ")
        .replace("\u2009", " ")
    )


def _norm_header(h: Any) -> str:
    s = _clean_spaces(str(h or "")).strip().lower()
    s = "".join(
        ch for ch in unicodedata.normalize("NFKD", s)
        if not (unicodedata.combining(ch) and ord(ch) < 0x0600)
    )
    s = re.sub(r"[\s\-/]+", "_", s)
    return s


def _match_canonical_field(header_text: str) -> str | None:
    nh = _norm_header(header_text)
    if not nh:
        return None
    for field, syns in FIELD_SYNONYMS.items():
        for syn in syns:
            ns = _norm_header(syn)
            if nh == ns or ns in nh:
                return field
    return None


def parse_french_or_iso_date(raw_val: Any) -> str | None:
    s = _clean_spaces(str(raw_val or "")).strip()
    if not s:
        return None
    m_iso = re.search(r"(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?", s)
    if m_iso:
        y, mo, d = int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3) or 1)
        return f"{y:04d}-{mo:02d}-{d:02d}"
    m_fr = re.search(r"(\d{1,2})[-/](\d{1,2})[-/](\d{4})", s)
    if m_fr:
        d, mo, y = int(m_fr.group(1)), int(m_fr.group(2)), int(m_fr.group(3))
        return f"{y:04d}-{mo:02d}-{d:02d}"
    m_words = re.search(
        r"\b(\d{1,2})\s+(janvier|f[eé]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[eé]cembre)\s+(20\d{2})\b",
        s,
        flags=re.I,
    )
    if m_words:
        d = int(m_words.group(1))
        mo = FRENCH_MONTHS.get(m_words.group(2).lower(), 1)
        y = int(m_words.group(3))
        return f"{y:04d}-{mo:02d}-{d:02d}"
    m_yr = re.search(r"\b(20\d{2})\b", s)
    if m_yr:
        return f"{int(m_yr.group(1)):04d}-01-01"
    return None


def _normalize_period_key(raw_val: Any, granularity: str) -> tuple[str, str]:
    dt_str = parse_french_or_iso_date(raw_val) or today_iso()
    gran = granularity.upper()
    if gran == "DAILY":
        return dt_str, dt_str
    if gran == "MONTHLY":
        return dt_str, dt_str[:7]
    if gran == "ANNUAL":
        return dt_str, dt_str[:4]
    raise ValueError(f"Granularité Hotix invalide: {granularity}")


def normalize_hotix_row(raw: dict[str, Any], period_granularity: str, default_capacity: int = 45) -> dict[str, Any]:
    gran = str(raw.get("period_granularity") or period_granularity or "DAILY").upper()
    report_date, period_key = _normalize_period_key(raw.get("report_date") or raw.get("period_key"), gran)
    heb = round_dzd(raw.get("accommodation_revenue_ht") or 0)
    rest = round_dzd(raw.get("restaurant_revenue_ht") or 0)
    other = round_dzd(raw.get("other_services_revenue_ht") or 0)
    comp_sum = round_dzd(heb + rest + other)
    if comp_sum > 0:
        tot_ht = comp_sum
    else:
        tot_ht = round_dzd(raw.get("total_revenue_ht") or 0)
        if tot_ht > 0:
            heb = tot_ht

    taxes = round_dzd(raw.get("reported_taxes") or 0)
    t_tax = round_dzd(raw.get("tourist_tax") or 0)
    if comp_sum > 0 or raw.get("total_revenue_ttc") in (None, ""):
        tot_ttc = round_dzd(tot_ht + taxes + t_tax)
    else:
        tot_ttc = round_dzd(raw.get("total_revenue_ttc") or (tot_ht + taxes + t_tax))

    occ_rooms = max(0, int(float(raw.get("occupied_rooms") or 0)))
    avail_rooms = max(1, int(float(raw.get("available_rooms") or default_capacity)))
    occ_rate_raw = raw.get("occupancy_rate")
    if occ_rate_raw not in (None, "") and float(str(occ_rate_raw).replace("%", "").replace(",", ".").strip() or 0) > 0:
        occ_rate = round_dzd(str(occ_rate_raw).replace("%", ""))
    else:
        occ_rate = round_dzd((occ_rooms / avail_rooms) * 100.0) if avail_rooms > 0 else 0.0

    c_cash = abs(round_dzd(raw.get("cash_collections") or 0))
    c_cib = abs(round_dzd(raw.get("cib_card_collections") or 0))
    c_trf = abs(round_dzd(raw.get("transfer_collections") or 0))
    c_chq = abs(round_dzd(raw.get("cheque_collections") or 0))
    tot_coll = round_dzd(c_cash + c_cib + c_trf + c_chq)
    # Revenue is strictly separate from actual collections; positive variance = uncollected / delayed receivable
    outstanding = round_dzd(tot_ttc - tot_coll)

    warnings: list[str] = []
    if occ_rooms > avail_rooms:
        warnings.append(f"Chambres occupées ({occ_rooms}) > capacité disponible ({avail_rooms}).")
    if tot_ht < 0 or tot_coll < 0:
        warnings.append("Montants négatifs détectés dans le rapport Hotix.")

    res = {
        "period_granularity": gran,
        "report_date": report_date,
        "period_key": period_key,
        "accommodation_revenue_ht": heb,
        "restaurant_revenue_ht": rest,
        "other_services_revenue_ht": other,
        "total_revenue_ht": tot_ht,
        "reported_taxes": taxes,
        "tourist_tax": t_tax,
        "total_revenue_ttc": tot_ttc,
        "occupied_rooms": occ_rooms,
        "available_rooms": avail_rooms,
        "occupancy_rate": occ_rate,
        "cash_collections": c_cash,
        "cib_card_collections": c_cib,
        "transfer_collections": c_trf,
        "cheque_collections": c_chq,
        "total_collections": tot_coll,
        "outstanding_balance": outstanding,
        "warnings": warnings,
        "notes": str(raw.get("notes") or ""),
    }
    if raw.get("outlet_breakdown"):
        res["outlet_breakdown"] = raw["outlet_breakdown"]
    return res


def _rows_from_tabular_grid(grid: list[list[Any]], granularity: str) -> list[dict]:
    header_idx = None
    col_map: dict[int, str] = {}
    for r_idx, row in enumerate(grid[:25]):
        candidate: dict[int, str] = {}
        for c_idx, cell in enumerate(row):
            mapped = _match_canonical_field(str(cell or ""))
            if mapped and mapped not in candidate.values():
                candidate[c_idx] = mapped
        if len(candidate) >= 2:
            header_idx = r_idx
            col_map = candidate
            break

    if header_idx is None:
        # Check if tabular Excel/CSV is actually an exported Feuille Situation Synthétique (Type | Libellé | Jour | Mois | Année)
        flat_text = "\n".join(" ".join(str(c or "") for c in r if str(c or "").strip()) for r in grid)
        if "feuille situation" in flat_text.lower() or ("hebergement" in _norm_header(flat_text) and "jour" in _norm_header(flat_text)):
            return _parse_hotix_feuille_situation_pdf(flat_text, granularity)
        raise ValueError("Impossible de reconnaître les colonnes Hotix dans le fichier fourni.")

    parsed: list[dict] = []
    for row in grid[header_idx + 1 :]:
        if not any(str(c or "").strip() for c in row):
            continue
        first_txt = " ".join(str(c or "").lower() for c in row[:2])
        if "total" in first_txt and granularity.upper() == "DAILY":
            continue
        item: dict[str, Any] = {}
        for c_idx, field in col_map.items():
            if c_idx < len(row):
                item[field] = row[c_idx]
        norm = normalize_hotix_row(item, granularity)
        if norm["total_revenue_ht"] > 0 or norm["total_collections"] > 0 or norm["occupied_rooms"] > 0:
            parsed.append(norm)
    return parsed


_HOTIX_NUM_TOKEN_RE = re.compile(r"[-+]?(?:\d{1,3}(?: \d{3})+|\d+)(?:[.,]\d+)?")


def _extract_trailing_three_numbers(line: str) -> tuple[str, tuple[float, float, float]] | None:
    """
    Given a normalized line from Hotix Feuille Situation Synthétique such as:
      'HEBERGEMENT 279 600.00 5 420 970.00 86 951 850.82'
      'MARCEL CERDAN SOIR 0 1 450.00 21 000.00'
      'Espèces -167 700.00 -6 543 090.00 -98 579 749.00'
    Extracts (label_text, (jour_val, mois_val, annee_val)).
    Walks right-to-left greedily grouping thousand-separated numbers (`1 512 570.00`) while keeping standalone `0` separate!
    """
    s = re.sub(r"\s+", " ", _clean_spaces(line)).strip()
    if not s:
        return None
    # In Hotix HNG, space-grouped thousands NEVER start with '0' and ALWAYS carry decimals ('279 600.00'), while integers are contiguous ('15 349 5789')
    tail_num_re = re.compile(
        r"(.*?)(?:\s+|^)([-+]?(?:[1-9]\d{0,2}(?: \d{3})+[.,]\d+|\d+(?:[.,]\d+)?))$"
    )
    vals: list[float] = []
    rem = s
    for _ in range(3):
        m = tail_num_re.match(rem)
        if not m:
            return None
        rem = m.group(1).strip()
        vals.append(round_dzd(m.group(2)))
    if not rem or re.fullmatch(r"[\d\s.,+-]+", rem):
        return None
    vals.reverse()
    return rem, (vals[0], vals[1], vals[2])


def _parse_hotix_feuille_situation_pdf(text: str, granularity: str) -> list[dict]:
    """
    Exact parser for Hotix HNG.FRONT v2.9.9.8 'Feuille Situation Synthétique'.
    Handles wrapped multi-line labels ('LE CAPITOLE\\nDEJEUNER', 'COMMISION RAHI\\nHAKMA'),
    narrow non-breaking spaces (\\u202f), signed negative Reglements Encaissements,
    and simultaneous Jour / Mois / Année columns without ever mixing cumulative totals into DAILY.
    """
    cleaned = _clean_spaces(text)
    report_dt = parse_french_or_iso_date(cleaned) or today_iso()

    raw_lines = [re.sub(r"\s+", " ", ln).strip() for ln in cleaned.splitlines()]
    raw_lines = [ln for ln in raw_lines if ln and not ln.startswith("***") and not ln.startswith("HNG.FRONT")]

    # Rejoin wrapped label lines (lines with letters only that precede a line ending with numbers)
    merged_lines: list[str] = []
    section_headers = {
        "details", "détails", "statistiques", "total statistiques",
        "ventilation c.a", "h.c.a", "reglements", "encaissements",
        "reglements encaissements", "balance", "type libelle jour mois annee",
        "type libellé jour mois année", "type montant",
    }
    carry = ""
    for ln in raw_lines:
        low = ln.lower()
        if low in section_headers or low == "feuille situation synthétique" or parse_french_or_iso_date(ln) == report_dt and len(ln) <= 25:
            carry = ""
            merged_lines.append(ln)
            continue
        has_digit = any(ch.isdigit() for ch in ln)
        if not has_digit:
            carry = (carry + " " + ln).strip() if carry else ln
        else:
            full_ln = (carry + " " + ln).strip() if carry else ln
            carry = ""
            merged_lines.append(full_ln)

    rows_3col: dict[str, tuple[float, float, float]] = {}
    balance_map: dict[str, float] = {}
    in_balance = False

    for ln in merged_lines:
        if ln.lower().startswith("balance"):
            in_balance = True
            continue
        if in_balance:
            m_bal = re.match(r"^([A-Za-zÀ-ÿ\s']+?)\s+([-+]?[\d\s]+[.,]\d{2})$", ln)
            if m_bal:
                b_key = _norm_header(m_bal.group(1))
                balance_map[b_key] = round_dzd(m_bal.group(2))
            continue

        parsed3 = _extract_trailing_three_numbers(ln)
        if parsed3:
            lbl, triple = parsed3
            rows_3col[_norm_header(lbl)] = triple

    def _get3(*keys: str) -> tuple[float, float, float]:
        for k in keys:
            nk = _norm_header(k)
            if nk in rows_3col:
                return rows_3col[nk]
            for rk, rv in rows_3col.items():
                if nk == rk or (len(nk) >= 5 and nk in rk and not rk.startswith("total_")):
                    return rv
        return (0.0, 0.0, 0.0)

    occ = _get3("occupees")
    cap = _get3("capacite_chambre")
    to_pct = _get3("taux_occupation")
    nb_clients = _get3("nombre_client(s)", "nombre_clients")
    adr = _get3("rev._prix_moy._chambre", "prix_moy")

    heb = _get3("hebergement")
    pdj = _get3("petit_dejeuner")
    cap_dej = _get3("le_capitole_dejeuner")
    cap_din = _get3("le_capitole_diner")
    mc_soir = _get3("marcel_cerdan_soir")
    mc_matin = _get3("marcel_cerdan_matin")
    pause_cafe = _get3("pause_cafe")
    loc_salle = _get3("location_salle")
    blanch = _get3("blanchisserie")
    vente_div = _get3("vente_diverses")
    navette = _get3("navette")

    comm_rahi = _get3("commision_rahi_hakma", "commission_rahi_hakma")
    taxe_sej = _get3("taxe_de_sejour")
    timbre = _get3("droit_de_timbre")

    esp = _get3("especes")
    vir = _get3("virement")
    mcard = _get3("master_card")
    visa = _get3("visa")
    cib = _get3("cib")
    chq = _get3("cheque")

    solde_back = _get3("solde_back")
    a_reporter = _get3("a_reporter")

    period_specs = [
        ("DAILY", 0, 45),
        ("MONTHLY", 1, 1125),
        ("ANNUAL", 2, 16155),
    ]

    built: dict[str, dict] = {}
    for gran_code, idx, def_cap in period_specs:
        rest_sum = round_dzd(pdj[idx] + cap_dej[idx] + cap_din[idx] + mc_soir[idx] + mc_matin[idx] + pause_cafe[idx])
        other_sum = round_dzd(loc_salle[idx] + blanch[idx] + vente_div[idx] + navette[idx])
        cards_sum = round_dzd(abs(mcard[idx]) + abs(visa[idx]) + abs(cib[idx]))
        hca_other = round_dzd(comm_rahi[idx] + timbre[idx])

        breakdown = {
            "source_system": "Hotix HNG.FRONT 2.9.9.8",
            "hebergement": heb[idx],
            "petit_dejeuner": pdj[idx],
            "le_capitole_dejeuner": cap_dej[idx],
            "le_capitole_diner": cap_din[idx],
            "marcel_cerdan_soir": mc_soir[idx],
            "marcel_cerdan_matin": mc_matin[idx],
            "pause_cafe": pause_cafe[idx],
            "location_salle": loc_salle[idx],
            "blanchisserie": blanch[idx],
            "vente_diverses": vente_div[idx],
            "navette": navette[idx],
            "commission_rahi_hakma": comm_rahi[idx],
            "taxe_de_sejour": taxe_sej[idx],
            "droit_de_timbre": timbre[idx],
            "master_card": abs(mcard[idx]),
            "visa": abs(visa[idx]),
            "cib": abs(cib[idx]),
            "nombre_clients": int(nb_clients[idx]),
            "adr_chambre": adr[idx],
            "solde_back": solde_back[idx],
            "a_reporter": a_reporter[idx],
            "balance_debiteur": balance_map.get("debiteur", 0.0),
            "balance_permanente": balance_map.get("permanente", 0.0),
            "balance_acompte": balance_map.get("acompte", 0.0),
            "balance_resident": balance_map.get("resident", 0.0),
            "balance_total": balance_map.get("total", 0.0),
        }

        raw_row = {
            "period_granularity": gran_code,
            "report_date": report_dt,
            "accommodation_revenue_ht": heb[idx],
            "restaurant_revenue_ht": rest_sum,
            "other_services_revenue_ht": other_sum,
            "reported_taxes": hca_other,
            "tourist_tax": taxe_sej[idx],
            "occupied_rooms": int(occ[idx]),
            "available_rooms": int(cap[idx] or def_cap),
            "occupancy_rate": to_pct[idx],
            "cash_collections": abs(esp[idx]),
            "cib_card_collections": cards_sum,
            "transfer_collections": abs(vir[idx]),
            "cheque_collections": abs(chq[idx]),
            "notes": json.dumps(breakdown, ensure_ascii=False),
            "outlet_breakdown": breakdown,
        }
        built[gran_code] = normalize_hotix_row(raw_row, gran_code, default_capacity=def_cap)

    req = (granularity or "DAILY").upper()
    if req == "ALL":
        return [built["DAILY"], built["MONTHLY"], built["ANNUAL"]]
    if req in built:
        return [built[req]]
    return [built["DAILY"]]


def _parse_pdf_text(text: str, granularity: str) -> list[dict]:
    low = _clean_spaces(text).lower()
    if "feuille situation" in low or ("ventilation c.a" in low and "hebergement" in _norm_header(low)):
        return _parse_hotix_feuille_situation_pdf(text, granularity)

    def _find_amount(patterns: tuple[str, ...]) -> float:
        cleaned = _clean_spaces(text)
        for pat in patterns:
            m = re.search(rf"{pat}\s*[:\-]?\s*([-+]?[0-9][0-9\s.,]*)", cleaned, flags=re.I)
            if m:
                return abs(round_dzd(m.group(1)))
        return 0.0

    report_dt = parse_french_or_iso_date(text) or today_iso()
    raw = {
        "report_date": report_dt,
        "accommodation_revenue_ht": _find_amount(("hébergement", "hebergement", "accommodation", "room revenue")),
        "restaurant_revenue_ht": _find_amount(("restauration", "restaurant", "f&b")),
        "other_services_revenue_ht": _find_amount(("autres services", "other services", "divers")),
        "reported_taxes": _find_amount(("tva", "vat", "taxes")),
        "tourist_tax": _find_amount(("taxe de séjour", "taxe_sejour", "tourist tax")),
        "occupied_rooms": int(_find_amount(("chambres occupées", "occupied rooms", "chambres vendues", "occupées"))),
        "available_rooms": int(_find_amount(("capacité", "available rooms", "chambres disponibles")) or 45),
        "cash_collections": _find_amount(("espèces", "especes", "cash")),
        "cib_card_collections": _find_amount(("cib", "tpe", "carte", "card", "visa")),
        "transfer_collections": _find_amount(("virement", "transfer")),
        "cheque_collections": _find_amount(("chèque", "cheque")),
    }
    return [normalize_hotix_row(raw, granularity)]


def _decode_text_bytes(file_bytes: bytes) -> str:
    for enc in ("utf-8-sig", "cp1252", "latin1"):
        try:
            return file_bytes.decode(enc)
        except UnicodeDecodeError:
            continue
    return file_bytes.decode("utf-8", errors="replace")


def parse_hotix_file(filename: str, file_bytes: bytes, period_granularity: str) -> tuple[str, list[dict]]:
    ext = Path(filename or "").suffix.lower()
    if ext in (".csv", ".tsv", ".txt"):
        text = _decode_text_bytes(file_bytes)
        counts = {"\t": text.count("\t"), ";": text.count(";"), ",": text.count(",")}
        delim = max(counts, key=counts.get) if max(counts.values()) > 0 else ";"
        grid = list(csv.reader(io.StringIO(text), delimiter=delim))
        return "FILE_CSV", _rows_from_tabular_grid(grid, period_granularity)
    if ext == ".xlsx":
        wb = openpyxl.load_workbook(io.BytesIO(file_bytes), data_only=True)
        ws = wb.active
        grid = [list(r) for r in ws.iter_rows(values_only=True)]
        return "FILE_XLSX", _rows_from_tabular_grid(grid, period_granularity)
    if ext == ".xls":
        if file_bytes[:8] == b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1":
            book = xlrd.open_workbook(file_contents=file_bytes)
            sh = book.sheet_by_index(0)
            grid = [sh.row_values(i) for i in range(sh.nrows)]
            return "FILE_XLS", _rows_from_tabular_grid(grid, period_granularity)
        # Fallback for TSV/CSV exported with .xls extension
        text = _decode_text_bytes(file_bytes)
        delim = "\t" if text.count("\t") >= text.count(";") else ";"
        grid = list(csv.reader(io.StringIO(text), delimiter=delim))
        return "FILE_XLS", _rows_from_tabular_grid(grid, period_granularity)
    if ext == ".pdf":
        reader = pypdf.PdfReader(io.BytesIO(file_bytes))
        full_txt = "\n".join((pg.extract_text() or "") for pg in reader.pages)
        return "FILE_PDF", _parse_pdf_text(full_txt, period_granularity)
    raise ValueError(f"Format Hotix non supporté: '{ext}'. Utilisez XLSX, XLS, CSV ou PDF.")
