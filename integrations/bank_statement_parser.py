# -*- coding: utf-8 -*-
"""
Bank statement parser and automated transaction classifier for HSE ERP (CPA / Algerian Banks).
Supports Excel (.xlsx, .xls), CSV (.csv), and PDF (.pdf).
Recognizes: operation_date, tx_ref, description, value_date, debit, credit, running_balance.
Classifies transactions into the 10 required operational categories.
"""
from __future__ import annotations

import csv
import io
import json
import re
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


def classify_bank_transaction(description: str, debit: float, credit: float) -> str:
    d = (description or "").lower()
    if any(k in d for k in ("tva s/comm", "tva sur comm", "tva commission", "taxe bancaire", "tva/frais")):
        return "VAT_ON_COMMISSION"
    if any(k in d for k in ("commission", "comm.", "com tpe", "comm virement")):
        return "BANK_COMMISSION"
    if any(k in d for k in ("frais tenue", "agios", "frais bancaire", "timbre bancaire", "frais")):
        return "BANK_CHARGE"
    if any(k in d for k in ("tpe", "cib", "satim", "edahabia", "monétique", "monetique", "carte")):
        return "TPE_CIB_RECEIPT"
    if any(k in d for k in ("paie", "salaire", "salaires", "virement paie", "remuneration")):
        return "PAYROLL_TRANSFER"
    if any(k in d for k in ("chq", "cheque", "chèque", "remise chq")):
        return "CHEQUE_DEPOSIT" if credit > 0 else "CHEQUE_PAYMENT"
    if credit > 0 and any(k in d for k in ("vir", "virement", "reglement", "client", "sonatrach", "air algerie", "mobilis", "cosider", "versement")):
        return "CUSTOMER_TRANSFER"
    if debit > 0 and any(k in d for k in ("vir", "virement", "fournisseur", "sonelgaz", "seaal", "telecom", "facture")):
        return "SUPPLIER_TRANSFER"
    if credit > 0:
        return "CUSTOMER_TRANSFER"
    return "OTHER"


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


BANK_COL_SYNONYMS: dict[str, tuple[str, ...]] = {
    "operation_date": ("date_op", "date operation", "date opération", "operation_date", "date"),
    "value_date": ("date_valeur", "date valeur", "value_date", "valeur"),
    "tx_ref": ("reference", "référence", "ref", "num_piece", "piece", "tx_ref", "n°"),
    "description": ("libelle", "libellé", "description", "designation", "désignation", "motif", "detail"),
    "debit": ("debit", "débit", "sortie", "montant_debit"),
    "credit": ("credit", "crédit", "entree", "entrée", "montant_credit"),
    "running_balance": ("solde", "balance", "running_balance", "solde_progressif"),
}


def _map_bank_columns(header_row: list[Any]) -> dict[int, str]:
    col_map: dict[int, str] = {}
    for idx, cell in enumerate(header_row):
        txt = str(cell or "").strip().lower().replace("_", " ")
        if not txt:
            continue
        for field, syns in BANK_COL_SYNONYMS.items():
            if field in col_map.values():
                continue
            if any(txt == s or s in txt for s in syns):
                col_map[idx] = field
                break
    return col_map


def _parse_grid(grid: list[list[Any]]) -> list[dict]:
    header_idx = None
    col_map: dict[int, str] = {}
    for r_idx, row in enumerate(grid[:25]):
        cm = _map_bank_columns(row)
        if "description" in cm.values() and ("debit" in cm.values() or "credit" in cm.values()):
            header_idx = r_idx
            col_map = cm
            break
    if header_idx is None:
        raise ValueError("En-têtes du relevé bancaire non reconnus (attendus: Date, Libellé, Débit, Crédit).")

    out: list[dict] = []
    for idx, row in enumerate(grid[header_idx + 1 :], start=1):
        if not any(str(c or "").strip() for c in row):
            continue
        rec_raw = {field: (row[c_idx] if c_idx < len(row) else "") for c_idx, field in col_map.items()}
        desc = str(rec_raw.get("description") or "").strip()
        debit = abs(round_dzd(rec_raw.get("debit") or 0))
        credit = abs(round_dzd(rec_raw.get("credit") or 0))
        if not desc and debit == 0 and credit == 0:
            continue
        if debit == 0 and credit == 0:
            continue
        op_date = _parse_date(rec_raw.get("operation_date"))
        val_date = _parse_date(rec_raw.get("value_date")) if rec_raw.get("value_date") else op_date
        ref = str(rec_raw.get("tx_ref") or f"STMT-{op_date}-{idx:04d}").strip()
        bal = round_dzd(rec_raw.get("running_balance")) if rec_raw.get("running_balance") not in (None, "") else None
        out.append(
            {
                "tx_ref": ref,
                "operation_date": op_date,
                "value_date": val_date,
                "description": desc or ref,
                "debit": debit,
                "credit": credit,
                "running_balance": bal,
                "suggested_class": classify_bank_transaction(desc, debit, credit),
                "raw_payload_json": json.dumps({str(k): str(v) for k, v in rec_raw.items()}, ensure_ascii=False),
            }
        )
    return out


def _parse_pdf_statement(text: str) -> list[dict]:
    out: list[dict] = []
    # Match lines starting with a date DD/MM/YYYY or YYYY-MM-DD followed by description and signed/column amount
    line_re = re.compile(r"(\d{2}/\d{2}/\d{4}|\d{4}-\d{2}-\d{2})\s+(.+?)\s+([-+]?\d[\d\s]*[.,]\d{2})\s*$")
    for idx, line in enumerate(text.splitlines(), start=1):
        m = line_re.search(line.strip())
        if not m:
            continue
        op_date = _parse_date(m.group(1))
        desc = m.group(2).strip()
        amt = round_dzd(m.group(3))
        is_debit = "-" in m.group(3) or any(w in desc.lower() for w in ("frais", "commission", "prelev", "vir emis", "chq paye"))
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
                "suggested_class": classify_bank_transaction(desc, debit, credit),
                "raw_payload_json": json.dumps({"raw_line": line.strip()}, ensure_ascii=False),
            }
        )
    if not out:
        raise ValueError("Aucune ligne d'opération bancaire détectée dans ce PDF.")
    return out


def parse_bank_statement(filename: str, file_bytes: bytes) -> tuple[str, list[dict]]:
    ext = Path(filename or "").suffix.lower()
    if ext == ".csv":
        text = file_bytes.decode("utf-8-sig", errors="replace")
        delim = ";" if text.count(";") >= text.count(",") else ","
        return "CSV", _parse_grid(list(csv.reader(io.StringIO(text), delimiter=delim)))
    if ext == ".xlsx":
        wb = openpyxl.load_workbook(io.BytesIO(file_bytes), data_only=True)
        ws = wb.active
        return "XLSX", _parse_grid([list(r) for r in ws.iter_rows(values_only=True)])
    if ext == ".xls":
        book = xlrd.open_workbook(file_contents=file_bytes)
        sh = book.sheet_by_index(0)
        return "XLS", _parse_grid([sh.row_values(i) for i in range(sh.nrows)])
    if ext == ".pdf":
        reader = pypdf.PdfReader(io.BytesIO(file_bytes))
        txt = "\n".join((p.extract_text() or "") for p in reader.pages)
        return "PDF", _parse_pdf_statement(txt)
    raise ValueError(f"Format de relevé bancaire non supporté: '{ext}'.")
