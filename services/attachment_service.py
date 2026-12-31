# -*- coding: utf-8 -*-
"""
Secure document storage service for HSE ERP.
Stores scanned invoices, receipts, payment vouchers, cheque copies, bank statements,
Hotix original reports, and BDL loan documents outside the source tree.
"""
from __future__ import annotations

import base64
import hashlib
import re
import sqlite3
import uuid
from pathlib import Path

from application.config import load_config
from security.audit import record_audit_event

ALLOWED_EXTENSIONS = {".pdf", ".png", ".jpg", ".jpeg", ".xlsx", ".xls", ".csv", ".txt"}
MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024  # 25 MB

MIME_BY_EXT = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ".xls": "application/vnd.ms-excel",
    ".csv": "text/csv",
    ".txt": "text/plain",
}


def sanitize_filename(filename: str) -> str:
    base = Path(filename or "document").name
    clean = re.sub(r"[^A-Za-z0-9._-]", "_", base)
    return clean[:120] or "document"


def store_attachment(
    conn: sqlite3.Connection,
    *,
    user: dict | None,
    entity_type: str,
    entity_id: str | int,
    original_filename: str,
    content_bytes: bytes | str,
    doc_category: str = "SUPPORTING_DOC",
    ocr_extracted_json: str | None = None,
) -> dict:
    if isinstance(content_bytes, str):
        raw_str = content_bytes.split(",", 1)[-1] if "," in content_bytes and "base64" in content_bytes[:64] else content_bytes
        data = base64.b64decode(raw_str)
    else:
        data = bytes(content_bytes)

    if len(data) == 0:
        raise ValueError("Le fichier joint est vide.")
    if len(data) > MAX_ATTACHMENT_BYTES:
        raise ValueError("Le fichier dépasse la taille maximale autorisée (25 Mo).")

    safe_name = sanitize_filename(original_filename)
    ext = Path(safe_name).suffix.lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise ValueError(f"Extension de fichier non autorisée: '{ext}'. Formats acceptés: {', '.join(sorted(ALLOWED_EXTENSIONS))}")

    # Basic magic-byte sanity checks for binary formats
    if ext == ".pdf" and not data.startswith(b"%PDF"):
        raise ValueError("Signature binaire PDF invalide.")
    if ext == ".png" and not data.startswith(b"\x89PNG"):
        raise ValueError("Signature binaire PNG invalide.")
    if ext in (".jpg", ".jpeg") and not data.startswith(b"\xff\xd8"):
        raise ValueError("Signature binaire JPEG invalide.")

    sha256_hex = hashlib.sha256(data).hexdigest()
    stored_filename = f"{uuid.uuid4().hex[:12]}_{sha256_hex[:12]}{ext}"
    att_dir = load_config().attachments_dir
    att_dir.mkdir(parents=True, exist_ok=True)
    target_path = att_dir / stored_filename
    target_path.write_bytes(data)

    mime = MIME_BY_EXT.get(ext, "application/octet-stream")
    uid = int(user["id"]) if user and user.get("id") else None
    cur = conn.execute(
        """
        INSERT INTO attachments (
            entity_type, entity_id, original_filename, stored_filename,
            mime_type, size_bytes, sha256_hash, doc_category, ocr_extracted_json, uploaded_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            entity_type,
            str(entity_id),
            safe_name,
            stored_filename,
            mime,
            len(data),
            sha256_hex,
            doc_category,
            ocr_extracted_json,
            uid,
        ),
    )
    att_id = int(cur.lastrowid)
    record_audit_event(
        conn,
        user=user,
        action_type="CREATION",
        module="ATTACHMENTS",
        entity_type="attachments",
        entity_id=att_id,
        after={"filename": safe_name, "sha256": sha256_hex, "target": f"{entity_type}:{entity_id}"},
        reason="Archivage sécurisé de pièce justificative",
    )
    return {
        "id": att_id,
        "original_filename": safe_name,
        "stored_filename": stored_filename,
        "mime_type": mime,
        "size_bytes": len(data),
        "sha256_hash": sha256_hex,
        "doc_category": doc_category,
    }


def get_attachment_file(conn: sqlite3.Connection, attachment_id: int) -> tuple[dict, bytes]:
    row = conn.execute("SELECT * FROM attachments WHERE id = ?", (int(attachment_id),)).fetchone()
    if not row:
        raise FileNotFoundError("Pièce jointe introuvable.")
    path = load_config().attachments_dir / row["stored_filename"]
    if not path.exists():
        raise FileNotFoundError("Fichier physique introuvable dans le coffre documentaire.")
    data = path.read_bytes()
    if hashlib.sha256(data).hexdigest() != row["sha256_hash"]:
        raise ValueError("Alerte d'intégrité: l'empreinte SHA-256 de la pièce jointe ne correspond pas.")
    return dict(row), data


def list_attachments(conn: sqlite3.Connection, entity_type: str, entity_id: str | int) -> list[dict]:
    rows = conn.execute(
        "SELECT id, entity_type, entity_id, original_filename, mime_type, size_bytes, sha256_hash, doc_category, uploaded_at FROM attachments WHERE entity_type = ? AND entity_id = ? ORDER BY id DESC",
        (entity_type, str(entity_id)),
    ).fetchall()
    return [dict(r) for r in rows]
