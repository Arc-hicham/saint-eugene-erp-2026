# -*- coding: utf-8 -*-
"""
Encrypted backup & verified restore service for HSE ERP (.hsebak).
- Uses SQLite Online Backup API for consistent transactional database snapshots
- Bundles attachments + SHA-256 integrity manifest into an in-memory ZIP archive
- Encrypts the archive via Fernet (AES-128-CBC + HMAC-SHA256)
- Automatically creates a pre-restore safety backup before any restoration
"""
from __future__ import annotations

import hashlib
import io
import json
import sqlite3
import tempfile
import zipfile
from datetime import datetime
from pathlib import Path

from application.config import load_config
from database.connection import db_transaction, get_connection
from security.audit import record_audit_event
from security.crypto import decrypt_payload, encrypt_payload
from security.rbac import require_permission


def create_encrypted_backup(
    actor: dict | None,
    *,
    passphrase: str | None = None,
    label: str = "manual",
    db_path: Path | None = None,
) -> dict:
    cfg = load_config()
    src_db = db_path or cfg.db_path
    with db_transaction(src_db) as conn:
        if actor:
            require_permission(conn, actor, "BACKUPS", "MANAGE")

    with tempfile.TemporaryDirectory() as tmpdir:
        snap_db = Path(tmpdir) / "hse_erp_snapshot.sqlite3"
        src_conn = get_connection(src_db)
        dst_conn = sqlite3.connect(str(snap_db))
        try:
            src_conn.backup(dst_conn)
        finally:
            dst_conn.close()
            src_conn.close()

        db_bytes = snap_db.read_bytes()
        db_sha256 = hashlib.sha256(db_bytes).hexdigest()

        att_hashes: dict[str, str] = {}
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("database/hse_erp.sqlite3", db_bytes)
            if cfg.attachments_dir.exists():
                for f in sorted(cfg.attachments_dir.iterdir()):
                    if f.is_file():
                        fb = f.read_bytes()
                        att_hashes[f.name] = hashlib.sha256(fb).hexdigest()
                        zf.writestr(f"attachments/{f.name}", fb)
            manifest = {
                "project": "HSE ERP",
                "organization": "Hôtel Saint Eugène",
                "created_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                "label": label,
                "db_sha256": db_sha256,
                "attachments_count": len(att_hashes),
                "attachments_sha256": att_hashes,
            }
            zf.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=2))

        encrypted_bytes = encrypt_payload(buf.getvalue(), passphrase=passphrase)

    ts_slug = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    safe_lbl = "".join(ch if ch.isalnum() or ch in ("-", "_") else "_" for ch in label)[:30]
    filename = f"HSE_ERP_BACKUP_{ts_slug}_{safe_lbl}.hsebak"
    cfg.backups_dir.mkdir(parents=True, exist_ok=True)
    out_path = cfg.backups_dir / filename
    out_path.write_bytes(encrypted_bytes)

    with db_transaction(src_db) as conn:
        record_audit_event(
            conn,
            user=actor,
            action_type="BACKUP",
            module="BACKUPS",
            entity_type="backup_file",
            entity_id=filename,
            after={"size_bytes": len(encrypted_bytes), "db_sha256": db_sha256, "passphrase_protected": bool(passphrase)},
            reason=f"Sauvegarde chiffrée ({label})",
        )

    return {
        "filename": filename,
        "path": str(out_path),
        "size_bytes": len(encrypted_bytes),
        "db_sha256": db_sha256,
        "attachments_count": len(att_hashes),
        "created_at": manifest["created_at"],
    }


def list_backups() -> list[dict]:
    bdir = load_config().backups_dir
    if not bdir.exists():
        return []
    items = []
    for f in sorted(bdir.glob("*.hsebak"), key=lambda p: p.stat().st_mtime, reverse=True):
        st = f.stat()
        items.append(
            {
                "filename": f.name,
                "size_bytes": st.st_size,
                "modified_at": datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M:%S"),
            }
        )
    return items


def restore_encrypted_backup(
    actor: dict,
    *,
    encrypted_bytes: bytes,
    passphrase: str | None = None,
    db_path: Path | None = None,
) -> dict:
    cfg = load_config()
    target_db = db_path or cfg.db_path
    with db_transaction(target_db) as conn:
        require_permission(conn, actor, "BACKUPS", "MANAGE")

    # 1. Decrypt & verify manifest + SQLite integrity BEFORE touching live database
    zip_bytes = decrypt_payload(encrypted_bytes, passphrase=passphrase)
    with zipfile.ZipFile(io.BytesIO(zip_bytes), "r") as zf:
        manifest = json.loads(zf.read("manifest.json").decode("utf-8"))
        if manifest.get("project") != "HSE ERP":
            raise ValueError("Cette archive n'est pas une sauvegarde HSE ERP valide.")
        restored_db_bytes = zf.read("database/hse_erp.sqlite3")
        if hashlib.sha256(restored_db_bytes).hexdigest() != manifest["db_sha256"]:
            raise ValueError("Échec du contrôle d'intégrité SHA-256 de la base de données sauvegardée.")

        with tempfile.TemporaryDirectory() as tmpdir:
            verify_db = Path(tmpdir) / "verify.sqlite3"
            verify_db.write_bytes(restored_db_bytes)
            vconn = sqlite3.connect(str(verify_db))
            try:
                chk = vconn.execute("PRAGMA integrity_check;").fetchone()
                if not chk or chk[0] != "ok":
                    raise ValueError(f"Base SQLite sauvegardée corrompue: {chk}")
            finally:
                vconn.close()

            # 2. Mandatory pre-restore safety backup of current state
            safety = create_encrypted_backup(actor, passphrase=None, label="pre_restore_safety", db_path=target_db)

            # 3. Restore SQLite database via Online Backup API & restore verified attachments
            src_conn = sqlite3.connect(str(verify_db))
            dst_conn = sqlite3.connect(str(target_db))
            try:
                src_conn.backup(dst_conn)
            finally:
                dst_conn.close()
                src_conn.close()

        for name, expected_hash in (manifest.get("attachments_sha256") or {}).items():
            arc_name = f"attachments/{name}"
            if arc_name in zf.namelist():
                ab = zf.read(arc_name)
                if hashlib.sha256(ab).hexdigest() != expected_hash:
                    raise ValueError(f"Pièce jointe altérée dans l'archive: {name}")
                (cfg.attachments_dir / Path(name).name).write_bytes(ab)

    with db_transaction(target_db) as conn:
        record_audit_event(
            conn,
            user=actor,
            action_type="RESTORE",
            module="BACKUPS",
            entity_type="database",
            entity_id="hse_erp.sqlite3",
            after={"restored_manifest": manifest["created_at"], "safety_backup": safety["filename"]},
            reason="Restauration vérifiée d'une sauvegarde chiffrée HSE ERP",
        )

    return {"restored_from": manifest["created_at"], "safety_backup": safety["filename"]}
