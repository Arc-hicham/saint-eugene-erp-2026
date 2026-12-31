# -*- coding: utf-8 -*-
"""
Bank statement parser and automated transaction classifier for HSE ERP (CPA Bab El Oued / Algerian Banks).
Supports Excel (.xlsx, binary BIFF8 .xls, AND CPA e-banking TSV-formatted .xls), CSV/TSV (.csv, .tsv), and PDF (.pdf).
Recognizes CPA metadata headers (RIB, Solde initial, Solde final), skips summary 'Total' rows,
extracts cheque numbers ('PAIEMENT CHQ NUM 8967537', 'RETRAIT CHQ NUM 8967535'), and classifies
transactions into the 10 required operational categories.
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

TX_CLASSES = (
    "CUSTOMER_TRANSFER",
    "SUPPLIER_TRANSFER",
    "PAYROLL_TRANSFER",
    "TPE_CIB_RECEIPT",
    "CHEQUE_PAYMENT",
    "CHEQUE_DEPOSIT",
    "BANK_COMMISSION",
    "VAT_ON_COMMISSION",
    "BANK_CHARGE",
    "OTHER",
)


def _fold_ascii(s: Any) -> str:
    txt = str(s or "").replace("\u202f", " ").replace("\u00a0", " ").strip().lower()
    txt = "".join(ch for ch in unicodedata.normalize("NFKD", txt) if not unicodedata.combining(ch))
    return re.sub(r"\s+", " ", txt)


def extract_cheque_number(description: str) -> str | None:
    m = re.search(r"(?:chq|cheque|chèque)\s*(?:num|n°|no)?\s*[:.]?\s*(\d{5,12})", description or "", flags=re.I)
    return m.group(1) if m else None


def classify_bank_transaction(description: str, debit: float, credit: float) -> str:
    d = _fold_ascii(description)
    # 1. Deductible VAT on bank commissions & TPE fees ('TVA 588000...', 'TVA CPA P/CARTE...', 'TVA S FRAIS...')
    if (
        d.startswith("tva ")
        or d.startswith("tva/")
        or any(k in d for k in ("tva cpa", "tva s frais", "tva s/comm", "tva sur comm", "tva commission", "taxe bancaire", "tva/frais"))
    ):
        return "VAT_ON_COMMISSION"
    # 2. Bank commissions ('COM 588000...', 'COM CPA P/CARTE...', 'PERCEP.COM SUR PAIEMENTS CHQ')
    if (
        d.startswith("com ")
        or any(k in d for k in ("com cpa", "percep.com", "commission", "comm.", "com tpe", "comm virement"))
    ):
        return "BANK_COMMISSION"
    # 3. Bank charges ('FRAIS VRT.', 'LOCATION TPE NOV 2026', 'OUV DOMICI...')
    if any(k in d for k in ("frais vrt", "location tpe", "ouv domici", "frais tenue", "agios", "frais bancaire", "timbre bancaire", "frais")):
        return "BANK_CHARGE"
    # 4. TPE / CIB / Visa / MasterCard settlements ('P TPE 588000...', 'CRED P/CARTE REF:.../TPE')
    if d.startswith("p tpe") or any(k in d for k in ("cred p/carte", "/tpe", "tpe", "cib", "satim", "edahabia", "monetique", "p/carte")):
        return "TPE_CIB_RECEIPT"
    # 5. Payroll bank transfer ('VRT. ORD. REG SLR NOV 2026' — avoid matching 'paiement' via '\bpaie\b')
    if re.search(r"\b(reg\s+slr|paie|salaire|salaires|remuneration)\b", d):
        return "PAYROLL_TRANSFER"
    # 6. Cheques ('PAIEMENT CHQ NUM 8967537', 'RETRAIT CHQ NUM 8967535', 'REMISE CHQ')
    if any(k in d for k in ("paiement chq", "retrait chq", "chq", "cheque", "remise chq")):
        return "CHEQUE_DEPOSIT" if credit > 0 else "CHEQUE_PAYMENT"
    # 7. Customer transfers & cash deposits ('VRT. RECU ...', 'VERSEMENT SEMROUD TOUFIK')
    if credit > 0 and any(
        k in d for k in ("vrt. recu", "vrt recu", "vir", "virement", "reglement", "client", "sonatrach", "air algerie", "mobilis", "cosider", "versement")
    ):
        return "CUSTOMER_TRANSFER"
    # 8. Outgoing supplier transfers
    if debit > 0 and any(k in d for k in ("vrt", "vir", "virement", "fournisseur", "sonelgaz", "seaal", "telecom", "facture")):
        return "SUPPLIER_TRANSFER"
    if credit > 0:
        return "CUSTOMER_TRANSFER"
    return "OTHER"


def _has_valid_date(raw: Any) -> bool:
    if hasattr(raw, "strftime"):
        return True
    s = str(raw or "").strip()
    return bool(re.search(r"(\d{4})[-/](\d{1,2})[-/](\d{1,2})|(\d{1,2})[-/](\d{1,2})[-/](\d{4})", s))


def _parse_date(raw: Any) -> str:
    if hasattr(raw, "strftime"):
        return raw.strftime("%Y-%m-%d")
    s = str(raw or "").strip()
    m_iso = re.search(r"(\d{4})[-/](\d{1,2})[-/](\d{1,2})", s)
    if m_iso:
        return f"{int(m_iso.group(1)):04d}-{int(m_iso.group(2)):02d}-{int(m_iso.group(3)):02d}"
    m_fr = re.search(r"(\d{1,2})[-/](\d{1,2})[-/](\d{4})", s)
    if m_fr:
        return f"{int(m_fr.group(3)):04d}-{int(m_fr.group(2)):02d}-{int(m_fr.group(1)):02d}"
    return today_iso()


def _map_bank_columns(header_row: list[Any]) -> dict[int, str]:
    col_map: dict[int, str] = {}
    for idx, cell in enumerate(header_row):
        txt = _fold_ascii(cell).replace("_", " ")
        if not txt:
            continue
        if "valeur" in txt or txt == "value date":
            if "value_date" not in col_map.values():
                col_map[idx] = "value_date"
        elif ("date" in txt and ("oper" in txt or txt == "date" or "op" in txt)) or txt == "operation date":
            if "operation_date" not in col_map.values():
                col_map[idx] = "operation_date"
        elif any(k in txt for k in ("reference", "ref", "num piece", "piece", "tx ref", "n°")):
            if "tx_ref" not in col_map.values():
                col_map[idx] = "tx_ref"
        elif txt in ("operations", "operation") or any(k in txt for k in ("libelle", "description", "designation", "motif", "detail")):
            if "description" not in col_map.values():
                col_map[idx] = "description"
        elif any(k in txt for k in ("debit", "sortie")):
            if "debit" not in col_map.values():
                col_map[idx] = "debit"
        elif any(k in txt for k in ("credit", "entree")):
            if "credit" not in col_map.values():
                col_map[idx] = "credit"
        elif any(k in txt for k in ("solde", "balance")):
            if "running_balance" not in col_map.values():
                col_map[idx] = "running_balance"
    return col_map


def extract_cpa_statement_metadata(grid: list[list[Any]]) -> dict[str, Any]:
    meta: dict[str, Any] = {}
    for i, row in enumerate(grid[:25]):
        if len(row) < 2:
            continue
        k = _fold_ascii(row[0])
        v = str(row[1] or "").strip().strip("'")
        if not k:
            continue
        if k == "date d'edition":
            meta["edition_date"] = _parse_date(v)
        elif k == "banque":
            meta["bank_name"] = v
        elif k == "agence":
            meta["agency"] = v
        elif k == "rib":
            meta["rib"] = v
        elif k == "solde initial":
            meta["opening_balance"] = round_dzd(v)
            if i + 1 < len(grid) and _fold_ascii(grid[i + 1][0]) == "solde au":
                meta["opening_date"] = _parse_date(grid[i + 1][1])
        elif k == "solde final":
            meta["closing_balance"] = round_dzd(v)
            if i + 1 < len(grid) and _fold_ascii(grid[i + 1][0]) == "solde au":
                meta["closing_date"] = _parse_date(grid[i + 1][1])
    return meta


def _parse_grid(grid: list[list[Any]]) -> list[dict]:
    header_idx = None
    col_map: dict[int, str] = {}
    for r_idx, row in enumerate(grid[:35]):
        cm = _map_bank_columns(row)
        if "description" in cm.values() and ("debit" in cm.values() or "credit" in cm.values()):
            header_idx = r_idx
            col_map = cm
            break
    if header_idx is None:
        raise ValueError("En-têtes du relevé bancaire non reconnus (attendus: Date d'opération, Opérations/Libellé, Débit, Crédit).")

    meta = extract_cpa_statement_metadata(grid[:header_idx])
    has_date_col = "operation_date" in col_map.values()

    out: list[dict] = []
    for idx, row in enumerate(grid[header_idx + 1 :], start=1):
        if not any(str(c or "").strip() for c in row):
            continue
        rec_raw = {field: (row[c_idx] if c_idx < len(row) else "") for c_idx, field in col_map.items()}
        desc = str(rec_raw.get("description") or "").strip()
        fold_desc = _fold_ascii(desc)
        # Skip CPA bottom summary row ('\t\tTotal\t-2 606 063,30\t2 511 098,80\t\t') and non-transaction summary lines
        if fold_desc in ("total", "totaux", "solde initial", "solde final", "sous total", "sous-total"):
            continue
        if has_date_col and not _has_valid_date(rec_raw.get("operation_date")):
            continue

        debit = abs(round_dzd(rec_raw.get("debit") or 0))
        credit = abs(round_dzd(rec_raw.get("credit") or 0))
        if not desc and debit == 0 and credit == 0:
            continue
        if debit == 0 and credit == 0:
            continue

        op_date = _parse_date(rec_raw.get("operation_date"))
        val_date = _parse_date(rec_raw.get("value_date")) if _has_valid_date(rec_raw.get("value_date")) else op_date
        ref = str(rec_raw.get("tx_ref") or f"STMT-{op_date}-{idx:04d}").strip()
        bal = round_dzd(rec_raw.get("running_balance")) if rec_raw.get("running_balance") not in (None, "") else None
        chq_no = extract_cheque_number(desc)
        payload = {str(k): str(v) for k, v in rec_raw.items()}
        if chq_no:
            payload["cheque_no"] = chq_no
        if meta:
            payload["statement_meta"] = meta

        out.append(
            {
                "tx_ref": ref,
                "operation_date": op_date,
                "value_date": val_date,
                "description": desc or ref,
                "debit": debit,
                "credit": credit,
                "running_balance": bal,
                "cheque_no": chq_no,
                "suggested_class": classify_bank_transaction(desc, debit, credit),
                "raw_payload_json": json.dumps(payload, ensure_ascii=False),
            }
        )
    return out


def _parse_pdf_statement(text: str) -> list[dict]:
    out: list[dict] = []
    line_re = re.compile(r"(\d{2}[-/]\d{2}[-/]\d{4}|\d{4}-\d{2}-\d{2})\s+(.+?)\s+([-+]?\d[\d\s]*[.,]\d{2})\s*$")
    for idx, line in enumerate(text.splitlines(), start=1):
        m = line_re.search(line.strip())
        if not m:
            continue
        op_date = _parse_date(m.group(1))
        desc = m.group(2).strip()
        if _fold_ascii(desc) in ("total", "totaux", "solde initial", "solde final"):
            continue
        amt = round_dzd(m.group(3))
        is_debit = "-" in m.group(3) or any(
            w in _fold_ascii(desc) for w in ("frais", "commission", "com ", "tva ", "paiement chq", "retrait chq", "reg slr", "ouv domici", "location tpe", "prelev", "vir emis")
        )
        debit = abs(amt) if is_debit else 0.0
        credit = 0.0 if is_debit else abs(amt)
        out.append(
            {
                "tx_ref": f"PDF-{op_date}-{idx:03d}",
                "operation_date": op_date,
                "value_date": op_date,
                "description": desc,
                "debit": debit,
                "credit": credit,
                "running_balance": None,
                "cheque_no": extract_cheque_number(desc),
                "suggested_class": classify_bank_transaction(desc, debit, credit),
                "raw_payload_json": json.dumps({"raw_line": line.strip()}, ensure_ascii=False),
            }
        )
    if not out:
        raise ValueError("Aucune ligne d'opération bancaire détectée dans ce PDF.")
    return out


def _decode_statement_bytes(file_bytes: bytes) -> str:
    for enc in ("utf-8-sig", "cp1252", "latin1"):
        try:
            return file_bytes.decode(enc)
        except UnicodeDecodeError:
            continue
    return file_bytes.decode("utf-8", errors="replace")


def _parse_text_statement(file_bytes: bytes) -> list[dict]:
    text = _decode_statement_bytes(file_bytes)
    counts = {"\t": text.count("\t"), ";": text.count(";"), ",": text.count(",")}
    # Note: French decimals use ',' so only pick ',' if neither '\t' nor ';' is used as column separator
    if counts["\t"] >= 5:
        delim = "\t"
    elif counts[";"] >= 3:
        delim = ";"
    else:
        delim = ","
    return _parse_grid(list(csv.reader(io.StringIO(text), delimiter=delim)))


def parse_bank_statement(filename: str, file_bytes: bytes) -> tuple[str, list[dict]]:
    ext = Path(filename or "").suffix.lower()
    if ext in (".csv", ".tsv", ".txt"):
        return "CSV", _parse_text_statement(file_bytes)
    if ext == ".xlsx":
        wb = openpyxl.load_workbook(io.BytesIO(file_bytes), data_only=True)
        ws = wb.active
        return "XLSX", _parse_grid([list(r) for r in ws.iter_rows(values_only=True)])
    if ext == ".xls":
        # Binary BIFF8 Excel vs CPA e-banking TSV text exported with .xls extension
        if file_bytes[:8] == b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1":
            book = xlrd.open_workbook(file_contents=file_bytes)
            sh = book.sheet_by_index(0)
            return "XLS", _parse_grid([sh.row_values(i) for i in range(sh.nrows)])
        return "XLS", _parse_text_statement(file_bytes)
    if ext == ".pdf":
        reader = pypdf.PdfReader(io.BytesIO(file_bytes))
        txt = "\n".join((p.extract_text() or "") for p in reader.pages)
        return "PDF", _parse_pdf_statement(txt)
    raise ValueError(f"Format de relevé bancaire non supporté: '{ext}'.")
