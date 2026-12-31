# -*- coding: utf-8 -*-
"""
Automated tests for:
  - Hotix HNG Import Module (CSV & XLSX parsing, preview, manual correction, duplicate guard,
    original file archiving, revenue vs collections separation, and strict DAILY/MONTHLY/ANNUAL separation)
  - Central Cash Register (opening session, daily receipts, expenses, cash-to-CPA deposits,
    closing physical count vs theoretical balance, mandatory variance explanation)
"""
from __future__ import annotations

import io
import openpyxl
import pytest

from database.connection import db_transaction
from modules.cash.service import close_cash_session, get_cash_overview, open_cash_session, record_cash_operation
from modules.hotix.service import (
    confirm_hotix_import,
    create_manual_hotix_report,
    list_hotix_reports,
    stage_hotix_file_import,
)
from modules.reporting.service import get_executive_dashboard


def test_hotix_csv_and_xlsx_staging_correction_duplicates_and_period_separation(isolated_erp):
    admin = isolated_erp["admin"]

    csv_content = (
        "Date;CA Hebergement;CA Restaurant;Autres Services;Taxes;Chambres Occupees;Capacite;Especes;CIB;Virements\n"
        "2026-05-10;240000;85000;15000;30600;36;45;120000;95000;80000\n"
    ).encode("utf-8")

    with db_transaction() as conn:
        staged = stage_hotix_file_import(
            conn,
            admin,
            filename="hotix_jour_2026_05_10.csv",
            file_bytes=csv_content,
            period_granularity="DAILY",
            notes="Clôture réception du 10 mai",
        )
        assert staged["status"] == "PREVIEW"
        assert staged["attachment_id"] is not None
        assert len(staged["staging_rows"]) == 1

        # Manual correction before confirmation (adjust restaurant revenue from 85,000 to 90,000)
        corrected = list(staged["staging_rows"])
        corrected[0]["restaurant_revenue_ht"] = 90000.0

        confirmed = confirm_hotix_import(conn, admin, staged["id"], corrected_rows=corrected)
        assert confirmed["status"] == "CONFIRMED"

        # Exact duplicate file SHA-256 must be rejected
        with pytest.raises(ValueError, match="Doublon"):
            stage_hotix_file_import(
                conn,
                admin,
                filename="hotix_jour_2026_05_10_copy.csv",
                file_bytes=csv_content,
                period_granularity="DAILY",
            )

        # Period-level duplicate must also be rejected
        with pytest.raises(ValueError, match="Doublon"):
            create_manual_hotix_report(
                conn,
                admin,
                {
                    "period_granularity": "DAILY",
                    "report_date": "2026-05-10",
                    "accommodation_revenue_ht": 100000,
                },
            )

        # Import XLSX MONTHLY report & manual ANNUAL report — must NEVER be added to DAILY figures!
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.append(["Période", "Hébergement", "Restaurant", "Autres", "TVA", "Occupées", "Disponibles", "Espèces", "CIB"])
        ws.append(["2026-05", 7200000, 2400000, 400000, 900000, 1080, 1395, 3500000, 4100000])
        xbuf = io.BytesIO()
        wb.save(xbuf)

        staged_m = stage_hotix_file_import(
            conn,
            admin,
            filename="hotix_mensuel_2026_05.xlsx",
            file_bytes=xbuf.getvalue(),
            period_granularity="MONTHLY",
        )
        confirm_hotix_import(conn, admin, staged_m["id"])

        create_manual_hotix_report(
            conn,
            admin,
            {
                "period_granularity": "ANNUAL",
                "period_key": "2026",
                "report_date": "2026-12-31",
                "accommodation_revenue_ht": 88000000,
                "restaurant_revenue_ht": 26000000,
                "other_services_revenue_ht": 5000000,
            },
        )

        daily_res = list_hotix_reports(conn, period_granularity="DAILY")
        monthly_res = list_hotix_reports(conn, period_granularity="MONTHLY")
        annual_res = list_hotix_reports(conn, period_granularity="ANNUAL")

        # Verify strict period separation: DAILY contains only the corrected 345,000 HT daily figure
        assert daily_res["summary"]["count"] == 1
        assert daily_res["summary"]["total_revenue_ht"] == 345000.0
        # Verify revenue vs actual collections separation (collections = 120k + 95k + 80k = 295k < TTC 375.6k)
        assert daily_res["summary"]["total_collections"] == 295000.0
        assert daily_res["summary"]["outstanding_balance"] > 0.0

        assert monthly_res["summary"]["count"] == 1
        assert monthly_res["summary"]["total_revenue_ht"] == 10000000.0

        assert annual_res["summary"]["count"] == 1
        assert annual_res["summary"]["total_revenue_ht"] == 119000000.0

        # Dashboard on 2026-05-10 must keep daily, monthly, and annual strictly distinct
        dash = get_executive_dashboard(conn, "2026-05-10")
        assert dash["kpis"]["daily_revenue_ht"] == 345000.0
        assert dash["kpis"]["monthly_revenue_ht"] == 10000000.0
        assert dash["kpis"]["annual_revenue_ht"] == 119000000.0


def test_cash_register_sessions_cpa_deposit_and_closing_variance(isolated_erp):
    cashier = isolated_erp["cashier"]

    with db_transaction() as conn:
        cpa_before = float(conn.execute("SELECT current_balance FROM bank_accounts WHERE code = 'CPA-COURANT'").fetchone()["current_balance"])
        sess = open_cash_session(conn, cashier, session_date="2026-05-11", opening_balance=50000.0)
        assert sess["status"] == "OPEN"

        # +120,000 DA daily cash receipt
        record_cash_operation(
            conn,
            cashier,
            op_type="DAILY_RECEIPT",
            amount=120000.0,
            op_date="2026-05-11",
            category="Encaissements Réception",
            description="Recette journalière réception",
            session_id=sess["id"],
        )
        # -15,000 DA petty cash expense
        record_cash_operation(
            conn,
            cashier,
            op_type="CASH_EXPENSE",
            amount=15000.0,
            op_date="2026-05-11",
            category="Fournitures",
            description="Achat urgent maintenance",
            session_id=sess["id"],
        )
        # -80,000 DA cash deposit to CPA bank account
        record_cash_operation(
            conn,
            cashier,
            op_type="BANK_DEPOSIT",
            amount=80000.0,
            op_date="2026-05-11",
            category="Versement CPA",
            description="Remise espèces agence CPA Bab El Oued 175",
            session_id=sess["id"],
        )

        # Theoretical closing = 50,000 + 120,000 - 15,000 - 80,000 = 75,000 DA
        overview = get_cash_overview(conn)
        open_s = [s for s in overview["sessions"] if s["id"] == sess["id"]][0]
        assert open_s["theoretical_closing"] == 75000.0

        # CPA current balance must reflect the +80,000 deposit
        cpa = conn.execute("SELECT current_balance FROM bank_accounts WHERE code = 'CPA-COURANT'").fetchone()
        assert round(float(cpa["current_balance"]) - cpa_before, 2) == 80000.0

        # Physical count with -500 DA variance MUST fail if explanation is omitted
        with pytest.raises(ValueError, match="Écart de caisse"):
            close_cash_session(conn, cashier, sess["id"], actual_cash_count=74500.0, difference_explanation="")

        # Succeeds when a documented variance explanation is provided
        closed = close_cash_session(
            conn,
            cashier,
            sess["id"],
            actual_cash_count=74500.0,
            difference_explanation="Écart monnaie caisse réception constaté sur PV N°11",
        )
        assert closed["status"] == "CLOSED"
        assert closed["cash_difference"] == -500.0
