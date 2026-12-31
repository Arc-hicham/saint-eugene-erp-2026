# -*- coding: utf-8 -*-
"""
Hotix HNG report parser for HSE ERP.
Supports Excel (.xlsx, .xls), CSV (.csv), and PDF (.pdf) operational revenue reports.
Automatically maps French/English/Arabic headers, validates figures, separates
DAILY, MONTHLY, and ANNUAL periods, and keeps revenue strictly distinct from collections.
"""
from __future__ import annotations

import csv
import io
import re
import unicodedata
from pathlib import Path
from typing import Any

import openpyxl
import pypdf
import xlrd

from shared.money import round_dzd, today_iso

FIELD_SYNONYMS: dict[str, tuple[str, ...]] = {
    "report_date": ("date", "jour", "periode", "period", "report_date", "date_rapport", "التاريخ"),
    "accommodation_revenue_ht": (
        "accommodation", "hebergement", "hébergement", "ca_hebergement", "chambres_ca", "room_revenue", "إيرادات الإيواء",
    ),
    "restaurant_revenue_ht": (
        "restaurant", "restauration", "f&b", "fb_revenue", "ca_restaurant", "banquet", "المطعم",
    ),
    "other_services_revenue_ht": (
        "other", "autres", "autres_services", "divers", "spa", "laundry", "blanchisserie", "خدمات أخرى",
    ),
    "reported_taxes": ("tva", "vat", "taxes", "impots", "tax_amount", "الضرائب"),
    "tourist_tax": ("taxe_sejour", "taxe de séjour", "tourist_tax", "sejour_tax", "رسم الإقامة"),
    "occupied_rooms": ("occupied", "occupees", "occupées", "chambres_vendues", "chambres_occupees", "rooms_sold", "الغرف المشغولة"),
    "available_rooms": ("available", "disponibles", "capacite", "capacity", "chambres_disponibles", "الطاقة الاستيعابية"),
    "occupancy_rate": ("occupancy", "taux_occupation", "taux d'occupation", "occ_rate", "to_%", "نسبة الإشغال"),
    "cash_collections": ("cash", "especes", "espèces", "encaissement_especes", "caisse", "نقدا"),
    "cib_card_collections": ("cib", "tpe", "card", "carte", "edahabia", "cb", "بطاقة"),
    "transfer_collections": ("transfer", "virement", "virements", "bank_transfer", "تحويل"),
    "cheque_collections": ("cheque", "chèque", "cheques", "chèques", "شيك"),
}


def _norm_header(h: Any) -> str:
    s = str(h or "").strip().lower()
    # Fold Latin diacritics (e.g. Période -> periode, Espèces -> especes) while preserving Arabic script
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


def _normalize_period_key(raw_val: Any, granularity: str) -> tuple[str, str]:
    s = str(raw_val or "").strip()
    m_iso = re.search(r"(\d{4})[-/](\d{1,2})(?:[-/](\d{1,2}))?", s)
    m_fr = re.search(r"(\d{1,2})[-/](\d{1,2})[-/](\d{4})", s)
    m_yr = re.search(r"\b(20\d{2})\b", s)

    if m_iso:
        y, mo, d = int(m_iso.group(1)), int(m_iso.group(2)), int(m_iso.group(3) or 1)
        dt_str = f"{y:04d}-{mo:02d}-{d:02d}"
    elif m_fr:
        d, mo, y = int(m_fr.group(1)), int(m_fr.group(2)), int(m_fr.group(3))
        dt_str = f"{y:04d}-{mo:02d}-{d:02d}"
    elif m_yr:
        y = int(m_yr.group(1))
        dt_str = f"{y:04d}-01-01"
    else:
        dt_str = today_iso()

    gran = granularity.upper()
    if gran == "DAILY":
        return dt_str, dt_str
    if gran == "MONTHLY":
        return dt_str, dt_str[:7]
    if gran == "ANNUAL":
        return dt_str, dt_str[:4]
    raise ValueError(f"Granularité Hotix invalide: {granularity}")


def normalize_hotix_row(raw: dict[str, Any], period_granularity: str, default_capacity: int = 45) -> dict[str, Any]:
    report_date, period_key = _normalize_period_key(raw.get("report_date") or raw.get("period_key"), period_granularity)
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

    c_cash = round_dzd(raw.get("cash_collections") or 0)
    c_cib = round_dzd(raw.get("cib_card_collections") or 0)
    c_trf = round_dzd(raw.get("transfer_collections") or 0)
    c_chq = round_dzd(raw.get("cheque_collections") or 0)
    tot_coll = round_dzd(c_cash + c_cib + c_trf + c_chq)
    # Revenue is strictly separate from actual collections; positive variance = uncollected / delayed receivable
    outstanding = round_dzd(tot_ttc - tot_coll)

    warnings: list[str] = []
    if occ_rooms > avail_rooms:
        warnings.append(f"Chambres occupées ({occ_rooms}) > capacité disponible ({avail_rooms}).")
    if tot_ht < 0 or tot_coll < 0:
        warnings.append("Montants négatifs détectés dans le rapport Hotix.")

    return {
        "period_granularity": period_granularity.upper(),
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


def _rows_from_tabular_grid(grid: list[list[Any]], granularity: str) -> list[dict]:
    header_idx = None
    col_map: dict[int, str] = {}
    for r_idx, row in enumerate(grid[:20]):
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
        raise ValueError("Impossible de reconnaître les colonnes Hotix dans le fichier fourni.")

    parsed: list[dict] = []
    for row in grid[header_idx + 1 :]:
        if not any(str(c or "").strip() for c in row):
            continue
        first_txt = " ".join(str(c or "").lower() for c in row[:2])
        if "total" in first_txt and granularity.upper() == "DAILY":
            # Never ingest cumulative summary rows into DAILY granularity
            continue
        item: dict[str, Any] = {}
        for c_idx, field in col_map.items():
            if c_idx < len(row):
                item[field] = row[c_idx]
        norm = normalize_hotix_row(item, granularity)
        if norm["total_revenue_ht"] > 0 or norm["total_collections"] > 0 or norm["occupied_rooms"] > 0:
            parsed.append(norm)
    return parsed


def _parse_pdf_text(text: str, granularity: str) -> list[dict]:
    def _find_amount(patterns: tuple[str, ...]) -> float:
        for pat in patterns:
            m = re.search(rf"{pat}\s*[:\-]?\s*([0-9][0-9\s.,]*)", text, flags=re.I)
            if m:
                return round_dzd(m.group(1))
        return 0.0

    dt_m = re.search(r"(\d{4}-\d{2}-\d{2}|\d{2}/\d{2}/\d{4})", text)
    raw = {
        "report_date": dt_m.group(1) if dt_m else today_iso(),
        "accommodation_revenue_ht": _find_amount(("hébergement", "hebergement", "accommodation", "room revenue")),
        "restaurant_revenue_ht": _find_amount(("restauration", "restaurant", "f&b")),
        "other_services_revenue_ht": _find_amount(("autres services", "other services", "divers")),
        "reported_taxes": _find_amount(("tva", "vat", "taxes")),
        "tourist_tax": _find_amount(("taxe de séjour", "taxe_sejour", "tourist tax")),
        "occupied_rooms": int(_find_amount(("chambres occupées", "occupied rooms", "chambres vendues"))),
        "available_rooms": int(_find_amount(("capacité", "available rooms", "chambres disponibles")) or 45),
        "cash_collections": _find_amount(("espèces", "especes", "cash")),
        "cib_card_collections": _find_amount(("cib", "tpe", "carte", "card")),
        "transfer_collections": _find_amount(("virement", "transfer")),
        "cheque_collections": _find_amount(("chèque", "cheque")),
    }
    return [normalize_hotix_row(raw, granularity)]


def parse_hotix_file(filename: str, file_bytes: bytes, period_granularity: str) -> tuple[str, list[dict]]:
    ext = Path(filename or "").suffix.lower()
    if ext == ".csv":
        text = file_bytes.decode("utf-8-sig", errors="replace")
        delim = ";" if text.count(";") >= text.count(",") else ","
        grid = list(csv.reader(io.StringIO(text), delimiter=delim))
        return "FILE_CSV", _rows_from_tabular_grid(grid, period_granularity)
    if ext == ".xlsx":
        wb = openpyxl.load_workbook(io.BytesIO(file_bytes), data_only=True)
        ws = wb.active
        grid = [list(r) for r in ws.iter_rows(values_only=True)]
        return "FILE_XLSX", _rows_from_tabular_grid(grid, period_granularity)
    if ext == ".xls":
        book = xlrd.open_workbook(file_contents=file_bytes)
        sh = book.sheet_by_index(0)
        grid = [sh.row_values(i) for i in range(sh.nrows)]
        return "FILE_XLS", _rows_from_tabular_grid(grid, period_granularity)
    if ext == ".pdf":
        reader = pypdf.PdfReader(io.BytesIO(file_bytes))
        full_txt = "\n".join((pg.extract_text() or "") for pg in reader.pages)
        return "FILE_PDF", _parse_pdf_text(full_txt, period_granularity)
    raise ValueError(f"Format Hotix non supporté: '{ext}'. Utilisez XLSX, XLS, CSV ou PDF.")
