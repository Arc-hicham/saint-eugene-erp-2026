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


def test_hotix_hng_2998_feuille_situation_synthetique_exact_model():
    from integrations.hotix_parser import _parse_hotix_feuille_situation_pdf

    sample_hotix_2998 = """*** Utilisateur: ALI BAKIR HICHAM *** P. Travail: COMPTABILITE *** 1 / 2 ***
HNG.FRONT HOTEL SAINT EUGENE Version: 2.9.9.8
Feuille Situation Synthétique
25 décembre 2026
Détails
Type Libellé Jour Mois Année
Statistiques
Occupées 15 349 5789
Capacité Chambre 45 1125 16155
Taux Occupation 33.30 31.00 35.80
Nombre Client(s) 39 667 12252
Rev. Prix Moy. Chambre 18\u202f640.00 15\u202f532.87 15\u202f020.18
Ventilation C.A
HEBERGEMENT 279\u202f600.00 5\u202f420\u202f970.00 86\u202f951\u202f850.82
PETIT DEJEUNER 60\u202f000.00 991\u202f500.00 17\u202f194\u202f350.00
LE CAPITOLE
DEJEUNER 700.00 275\u202f920.00 1\u202f512\u202f570.00
LE CAPITOLE DINER 1\u202f750.00 496\u202f950.00 5\u202f296\u202f396.00
MARCEL CERDAN
SOIR 0 1\u202f450.00 21\u202f000.00
MARCEL CERDAN
MATIN 0 0 10\u202f700.00
PAUSE CAFE 0 102\u202f000.00 352\u202f400.00
LOCATION SALLE 0 90\u202f000.00 180\u202f000.00
BLANCHISSERIE 0 11\u202f100.00 144\u202f450.00
VENTE DIVERSES 0 600.00 263\u202f800.00
NAVETTE 0 8\u202f000.00 293\u202f000.00
Total Ventilation C.A 342050 7398490 112\u202f220\u202f516.82
H.C.A
COMMISION RAHI
HAKMA 2\u202f000.00 137\u202f000.00 2\u202f932\u202f400.00
TAXE DE SEJOUR 22\u202f000.00 334\u202f500.00 6\u202f339\u202f600.00
DROIT DE TIMBRE 0 0 13\u202f686.00
Total H.C.A 24000 471500 9285686
Reglements
Encaissements
Espèces -167\u202f700.00 -6\u202f543\u202f090.00 -98\u202f579\u202f749.00
VIREMENT 0 -1\u202f056\u202f098.80 -10\u202f560\u202f885.50
Master Card 0 -40\u202f350.00 -60\u202f150.00
Visa -34\u202f250.00 -120\u202f400.00 -4\u202f217\u202f653.17
CIB 0 -307\u202f000.00 -4\u202f318\u202f250.00
Chèque 0 0 -1\u202f296\u202f300.21
Total Reglements
Encaissements -201950 -8\u202f066\u202f938.80 -119\u202f032\u202f987.88
Balance
Type Montant
Débiteur 2\u202f761\u202f100.00
Permanente -623\u202f400.00
Acompte -18\u202f900.00
Résident 119\u202f350.00
Total 2\u202f238\u202f150.00
"""
    rows = _parse_hotix_feuille_situation_pdf(sample_hotix_2998, "ALL")
    assert len(rows) == 3
    daily, monthly, annual = rows[0], rows[1], rows[2]

    assert daily["period_granularity"] == "DAILY" and daily["period_key"] == "2026-12-25"
    assert daily["occupied_rooms"] == 15 and daily["available_rooms"] == 45 and daily["occupancy_rate"] == 33.3
    assert daily["accommodation_revenue_ht"] == 279600.0
    assert daily["restaurant_revenue_ht"] == 62450.0
    assert daily["total_revenue_ht"] == 342050.0
    assert daily["tourist_tax"] == 22000.0
    assert daily["cash_collections"] == 167700.0 and daily["cib_card_collections"] == 34250.0
    assert daily["total_collections"] == 201950.0

    assert monthly["period_granularity"] == "MONTHLY" and monthly["period_key"] == "2026-12"
    assert monthly["occupied_rooms"] == 349 and monthly["total_revenue_ht"] == 7398490.0
    assert monthly["total_collections"] == 8066938.8

    assert annual["period_granularity"] == "ANNUAL" and annual["period_key"] == "2026"
    assert annual["occupied_rooms"] == 5789 and annual["total_revenue_ht"] == 112220516.82
    assert annual["total_collections"] == 119032987.88
    assert annual["outlet_breakdown"]["balance_total"] == 2238150.0

