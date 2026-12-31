# -*- coding: utf-8 -*-
"""
Invoice & supporting-document scanning / OCR extraction engine for HSE ERP.
Extracts structured fields (invoice number, issue date, supplier NIF, HT, VAT, TTC)
from scanned PDFs, text documents, and uploaded images (via embedded text, PDF streams,
or optional local Tesseract binary when present), always returning an editable draft
for mandatory manual verification and correction.
"""
from __future__ import annotations

import io
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

import pypdf
from PIL import Image

from shared.money import round_dzd, today_iso


def _extract_raw_text(filename: str, file_bytes: bytes) -> tuple[str, str]:
    ext = Path(filename or "").suffix.lower()
    if ext == ".pdf":
        reader = pypdf.PdfReader(io.BytesIO(file_bytes))
        txt = "\n".join((p.extract_text() or "") for p in reader.pages).strip()
        return txt, "PDF_TEXT_LAYER"

    if ext in (".png", ".jpg", ".jpeg"):
        img = Image.open(io.BytesIO(file_bytes))
        img.verify()
        tesseract_bin = shutil.which("tesseract")
        if tesseract_bin:
            with tempfile.TemporaryDirectory() as tmp:
                img_path = Path(tmp) / f"scan{ext}"
                img_path.write_bytes(file_bytes)
                res = subprocess.run(
                    [tesseract_bin, str(img_path), "stdout", "-l", "fra+eng"],
                    capture_output=True,
                    text=True,
                    timeout=20,
                )
                if res.returncode == 0 and res.stdout.strip():
                    return res.stdout.strip(), "TESSERACT_OCR"
        return "", "IMAGE_MANUAL_VERIFICATION"

    return file_bytes.decode("utf-8-sig", errors="replace"), "PLAIN_TEXT"


def extract_invoice_fields_from_document(filename: str, file_bytes: bytes) -> dict:
    raw_text, engine = _extract_raw_text(filename, file_bytes)

    inv_m = re.search(r"(?:facture|invoice|proforma|n°|no|ref)\s*[:#\-]?\s*([A-Z0-9][A-Z0-9\-/]{2,24})", raw_text, flags=re.I)
    nif_m = re.search(r"\bNIF\s*[:\-]?\s*(\d{13,20})\b", raw_text, flags=re.I)
    dt_iso = re.search(r"\b(20\d{2}-\d{2}-\d{2})\b", raw_text)
    dt_fr = re.search(r"\b(\d{2})/(\d{2})/(20\d{2})\b", raw_text)

    if dt_iso:
        issue_date = dt_iso.group(1)
    elif dt_fr:
        issue_date = f"{dt_fr.group(3)}-{dt_fr.group(2)}-{dt_fr.group(1)}"
    else:
        issue_date = today_iso()

    def _amt(labels: tuple[str, ...]) -> float:
        for lbl in labels:
            m = re.search(rf"{lbl}\s*[:\-]?\s*([0-9][0-9\s]*[.,][0-9]{{2}}|[0-9]{{3,}})", raw_text, flags=re.I)
            if m:
                return round_dzd(m.group(1))
        return 0.0

    ht = _amt(("total ht", "montant ht", "hors taxe", "subtotal"))
    tva = _amt(("montant tva", "total tva", "tva 19%", "tva 9%", "vat"))
    ttc = _amt(("net à payer", "net a payer", "total ttc", "montant ttc", "total due"))
    if ttc == 0 and ht > 0:
        ttc = round_dzd(ht + tva)
    elif ht == 0 and ttc > 0 and tva > 0:
        ht = round_dzd(ttc - tva)

    return {
        "engine": engine,
        "requires_manual_verification": True,
        "extracted": {
            "external_ref": inv_m.group(1) if inv_m else "",
            "supplier_nif": nif_m.group(1) if nif_m else "",
            "issue_date": issue_date,
            "subtotal_ht": ht,
            "vat_amount": tva,
            "total_ttc": ttc,
            "raw_excerpt": raw_text[:800],
        },
    }
