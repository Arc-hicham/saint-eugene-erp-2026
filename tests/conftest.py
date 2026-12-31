# -*- coding: utf-8 -*-
"""
Isolated pytest fixtures for HSE ERP (Hôtel Saint Eugène).
Every test runs in its own temporary `HSE_DATA_DIR` so live hotel financial
records are NEVER touched or modified during automated testing.
"""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from database.connection import db_transaction
from database.migrations_runner import initialize_database
from security.auth import authenticate_user, create_user_account, setup_initial_admin


@pytest.fixture()
def isolated_erp(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    data_dir = tmp_path / "hse_test_data"
    monkeypatch.setenv("HSE_DATA_DIR", str(data_dir))
    monkeypatch.setenv("HSE_SKIP_LEGACY_SEED", "1")
    monkeypatch.delenv("HSE_BOOTSTRAP_ADMIN_PASSWORD", raising=False)
    initialize_database()

    with db_transaction() as conn:
        admin = setup_initial_admin(
            conn,
            username="admin_hse",
            full_name="Directeur Général HSE",
            password="StrongAdminPass!2026",
            email="general.manager@sainteugenehotel.com",
        )
        admin_sess = authenticate_user(conn, username="admin_hse", password="StrongAdminPass!2026")
        accountant = create_user_account(
            conn,
            admin,
            username="comptable_hse",
            full_name="Chef Comptable SCF",
            role="CHEF_COMPTABLE",
            password="ComptablePass!2026",
        )
        cashier = create_user_account(
            conn,
            admin,
            username="caissier_hse",
            full_name="Caissier Principal",
            role="CAISSIER",
            password="CaissierPass!2026",
        )
        consultant = create_user_account(
            conn,
            admin,
            username="consultant_hse",
            full_name="Auditeur Consultant",
            role="CONSULTANT",
            password="ConsultantPass!2026",
        )
        consultant_sess = authenticate_user(conn, username="consultant_hse", password="ConsultantPass!2026")
        cashier_sess = authenticate_user(conn, username="caissier_hse", password="CaissierPass!2026")

    return {
        "data_dir": data_dir,
        "admin": admin,
        "accountant": accountant,
        "cashier": cashier,
        "consultant": consultant,
        "admin_token": admin_sess["token"],
        "consultant_token": consultant_sess["token"],
        "cashier_token": cashier_sess["token"],
    }
