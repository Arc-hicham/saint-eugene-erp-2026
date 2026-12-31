# -*- coding: utf-8 -*-
"""
Automated tests for:
  - Non-destructive legacy `saint_eugene_2026_data.json` migration into SQLite
  - Authentication, PBKDF2 hashing, lockout & RBAC API enforcement (Consultant read-only, Cashier boundaries)
  - Immutable append-only SHA-256 hash-chained `audit_logs`
  - `.csv`, `.xlsx`, and `.pdf` binary exports via `dispatch_api_request`
  - Encrypted `.hsebak` backup creation, tamper detection, and verified restoration with pre-restore safety backup
"""
from __future__ import annotations

import json
import sqlite3
from pathlib import Path

import pytest

from backend.api_router import dispatch_api_request
from database.connection import db_transaction
from database.migrations_runner import initialize_database
from security.audit import verify_audit_chain
from security.auth import AuthenticationError, authenticate_user
from services.backup_service import create_encrypted_backup, list_backups, restore_encrypted_backup


def test_legacy_saint_eugene_2026_json_migration_preserves_records(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    data_dir = tmp_path / "legacy_mig_test"
    monkeypatch.setenv("HSE_DATA_DIR", str(data_dir))
    monkeypatch.setenv("HSE_SKIP_LEGACY_SEED", "0")
    initialize_database()

    with db_transaction() as conn:
        hotel = conn.execute("SELECT * FROM hotel_settings WHERE id = 1").fetchone()
        assert hotel["raison_sociale"] == "HOTEL SAINT EUGENE"
        assert hotel["nif"] == "001416099002973"
        assert hotel["cpa_rib"] == "004 00175 4000261090 62"

        partners_cnt = conn.execute("SELECT COUNT(*) AS c FROM partners").fetchone()["c"]
        employees_cnt = conn.execute("SELECT COUNT(*) AS c FROM employees").fetchone()["c"]
        invoices_cnt = conn.execute("SELECT COUNT(*) AS c FROM invoices").fetchone()["c"]
        assert partners_cnt > 0
        assert employees_cnt > 0
        assert invoices_cnt > 0


def test_rbac_api_enforcement_lockout_and_immutable_audit_hash_chain(isolated_erp):
    admin_hdr = {"Authorization": f"Bearer {isolated_erp['admin_token']}"}
    cons_hdr = {"Authorization": f"Bearer {isolated_erp['consultant_token']}"}
    cash_hdr = {"Authorization": f"Bearer {isolated_erp['cashier_token']}"}

    # Consultant can view dashboard & invoices (HTTP 200)
    st, _, body = dispatch_api_request("GET", "/api/dashboard", b"", cons_hdr)
    assert st == 200
    assert json.loads(body.decode("utf-8"))["kpis"] is not None

    # Consultant is strictly blocked from creating partners/invoices/expenses (HTTP 403)
    st_w, _, _ = dispatch_api_request(
        "POST",
        "/api/partners",
        json.dumps({"partner_type": "CUSTOMER", "legal_name": "Tentative Consultant"}).encode("utf-8"),
        cons_hdr,
    )
    assert st_w == 403

    # Cashier is blocked from creating user accounts (HTTP 403)
    st_u, _, _ = dispatch_api_request(
        "POST",
        "/api/security/users",
        json.dumps({"username": "hacker", "full_name": "No", "role": "ADMINISTRATEUR", "password": "Password123!"}).encode("utf-8"),
        cash_hdr,
    )
    assert st_u == 403

    # Admin can create partner via REST API (HTTP 201)
    st_ok, _, p_body = dispatch_api_request(
        "POST",
        "/api/partners",
        json.dumps({"partner_type": "CUSTOMER", "legal_name": "Client Autorisé Admin"}).encode("utf-8"),
        admin_hdr,
    )
    assert st_ok == 201
    assert json.loads(p_body.decode("utf-8"))["legal_name"] == "Client Autorisé Admin"

    # Verify failed-login lockout after 5 wrong attempts & immutable audit chain
    with db_transaction() as conn:
        for _ in range(5):
            with pytest.raises(AuthenticationError):
                authenticate_user(conn, username="consultant_hse", password="WrongPassword!")
        # 6th attempt even with the right password must be locked out
        with pytest.raises(AuthenticationError, match="verrouillé|tentatives"):
            authenticate_user(conn, username="consultant_hse", password="ConsultantPass!2026")

        # Audit logs cannot be deleted or modified even via raw SQL
        with pytest.raises(sqlite3.DatabaseError):
            conn.execute("DELETE FROM audit_logs WHERE id = 1")
        with pytest.raises(sqlite3.DatabaseError):
            conn.execute("UPDATE audit_logs SET action_type = 'TAMPER' WHERE id = 1")

        chain = verify_audit_chain(conn)
        assert chain["valid"] is True
        assert chain["checked"] >= 5


def test_exports_csv_xlsx_pdf_and_encrypted_backup_restore_cycle(isolated_erp):
    admin = isolated_erp["admin"]
    admin_hdr = {"Authorization": f"Bearer {isolated_erp['admin_token']}"}

    # Seed one partner and invoice via API so exports have rows
    _, _, p_raw = dispatch_api_request(
        "POST",
        "/api/partners",
        json.dumps({"partner_type": "CUSTOMER", "legal_name": "Entreprise Port d'Alger"}).encode("utf-8"),
        admin_hdr,
    )
    pid = json.loads(p_raw.decode("utf-8"))["id"]
    st_inv, _, inv_raw = dispatch_api_request(
        "POST",
        "/api/invoices",
        json.dumps(
            {
                "doc_type": "CUSTOMER_INVOICE",
                "partner_id": pid,
                "issue_date": "2026-06-18",
                "lines": [{"item_category": "ACCOMMODATION", "description": "DBL-MER", "quantity": 1, "nights_or_units": 2, "unit_price": 15000, "vat_rate": 9}],
            }
        ).encode("utf-8"),
        admin_hdr,
    )
    assert st_inv == 201
    inv_no = json.loads(inv_raw.decode("utf-8"))["invoice_no"]

    # Test CSV, XLSX (PK zip header), and PDF (%PDF header) exports
    st_csv, _, b_csv = dispatch_api_request("GET", "/api/export/invoices?format=csv", b"", admin_hdr)
    assert st_csv == 200 and inv_no.encode("utf-8") in b_csv

    st_xlsx, _, b_xlsx = dispatch_api_request("GET", "/api/export/invoices?format=xlsx", b"", admin_hdr)
    assert st_xlsx == 200 and b_xlsx[:2] == b"PK"

    st_pdf, _, b_pdf = dispatch_api_request("GET", "/api/export/invoices?format=pdf", b"", admin_hdr)
    assert st_pdf == 200 and b_pdf.startswith(b"%PDF")

    # Create passphrase-encrypted .hsebak backup
    bkp = create_encrypted_backup(admin, passphrase="SecretBackupKey!2026", label="unit_test")
    bkp_bytes = Path(bkp["path"]).read_bytes()
    assert bkp_bytes.startswith(b"HSE1")

    # Tampered ciphertext or wrong passphrase must be rejected BEFORE touching live DB
    with pytest.raises(ValueError):
        restore_encrypted_backup(admin, encrypted_bytes=bkp_bytes, passphrase="WrongKey")
    tampered = bkp_bytes[:-8] + b"00000000"
    with pytest.raises(ValueError):
        restore_encrypted_backup(admin, encrypted_bytes=tampered, passphrase="SecretBackupKey!2026")

    # Add a new partner AFTER the backup, then restore backup -> new partner disappears, AND safety backup exists!
    dispatch_api_request(
        "POST",
        "/api/partners",
        json.dumps({"partner_type": "CUSTOMER", "legal_name": "Client Post-Backup Temporaire"}).encode("utf-8"),
        admin_hdr,
    )
    res = restore_encrypted_backup(admin, encrypted_bytes=bkp_bytes, passphrase="SecretBackupKey!2026")
    assert "pre_restore_safety" in res["safety_backup"]
    assert len(list_backups()) >= 2

    with db_transaction() as conn:
        post_row = conn.execute("SELECT id FROM partners WHERE legal_name = 'Client Post-Backup Temporaire'").fetchone()
        orig_row = conn.execute("SELECT id FROM partners WHERE legal_name = 'Entreprise Port d''Alger'").fetchone()
        assert post_row is None
        assert orig_row is not None
