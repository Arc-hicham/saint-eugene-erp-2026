# -*- coding: utf-8 -*-
"""
Automated tests for:
  - Invoices, Proformas, Room Observations, PDF OCR extraction & Multi-Payment settlements
  - Configurable Expense Categories (create, edit, soft-deactivate preserving historical records)
  - Cheque Lifecycle across 8 statuses & CPA settlement sync
  - CPA Bank Statement Import & Intelligent Reconciliation (never auto-confirmed)
  - Independent BDL Loan Amortization & Cash Deposit vs CPA Transfer anti-double-counting
"""
from __future__ import annotations

import io
import pytest
from reportlab.pdfgen import canvas

from database.connection import db_transaction
from modules.banking.service import (
    confirm_reconciliation_match,
    generate_reconciliation_suggestions,
    get_banking_overview,
    import_bank_statement_file,
)
from modules.bdl_loan.service import create_bdl_loan, record_bdl_instalment_repayment
from modules.cash.service import get_cash_overview, record_cash_operation
from modules.cheques.service import create_cheque, list_cheques_and_alerts, update_cheque_status
from modules.invoices_expenses.service import (
    convert_proforma_to_customer_invoice,
    create_expense,
    create_invoice,
    get_expense_analytics,
    list_expense_categories,
    record_invoice_payment,
    scan_and_stage_invoice_document,
    update_proforma_status,
    upsert_expense_category,
    upsert_partner,
)


def test_invoices_proforma_ocr_and_multi_method_partial_payments(isolated_erp):
    admin = isolated_erp["admin"]

    # Build a synthetic supplier PDF invoice to test OCR / text-layer extraction
    pdf_buf = io.BytesIO()
    c = canvas.Canvas(pdf_buf)
    c.drawString(50, 780, "SONELGAZ ALGER - FACTURE N° F-2026-8841")
    c.drawString(50, 760, "NIF: 000216001234567")
    c.drawString(50, 740, "Date: 2026-05-12")
    c.drawString(50, 710, "Montant HT: 100000.00")
    c.drawString(50, 690, "TVA: 19000.00")
    c.drawString(50, 670, "Total TTC: 119000.00")
    c.save()

    with db_transaction() as conn:
        ocr_res = scan_and_stage_invoice_document(
            conn,
            admin,
            filename="facture_sonelgaz_mai.pdf",
            file_bytes=pdf_buf.getvalue(),
        )
        assert ocr_res["attachment"]["id"] > 0
        assert ocr_res["ocr"]["extracted"]["supplier_nif"] == "000216001234567"

        client = upsert_partner(
            conn,
            admin,
            {"partner_type": "CUSTOMER", "legal_name": "Air Algérie Direction Générale", "nif": "000016001122334"},
        )

        # Create Proforma -> verify NON_VALIDATED by default -> validate -> convert to Customer Invoice
        proforma = create_invoice(
            conn,
            admin,
            {
                "doc_type": "PROFORMA",
                "partner_id": client["id"],
                "issue_date": "2026-05-12",
                "payment_method_expected": "BANK_TRANSFER",
                "lines": [
                    {
                        "item_category": "ACCOMMODATION",
                        "room_or_service_code": "SDL",
                        "description": "Suite Deluxe Vue Baie d'Alger",
                        "quantity": 2,
                        "nights_or_units": 3,
                        "persons": 2,
                        "unit_price": 25000.0,
                        "vat_rate": 9.0,
                        "room_observation": "Délégation VIP\nArrivée tardive 23h",
                    }
                ],
            },
        )
        assert proforma["status"] == "NON_VALIDATED"
        assert "Délégation VIP" in proforma["lines"][0]["room_observation"]

        # Proforma cannot be directly paid
        with pytest.raises(ValueError, match="Pro Forma"):
            record_invoice_payment(conn, admin, proforma["id"], amount=10000.0, payment_method="CASH")

        validated_pro = update_proforma_status(conn, admin, proforma["id"], "VALIDATED")
        assert validated_pro["status"] == "VALIDATED"

        inv = convert_proforma_to_customer_invoice(conn, admin, proforma["id"])
        assert inv["doc_type"] == "CUSTOMER_INVOICE"
        assert inv["status"] == "VALIDATED"
        total_ttc = inv["total_ttc"]
        # 2 * 3 * 25,000 = 150,000 HT + 9% VAT (13,500) + Tourist Tax (2 persons * 3 nights * 500 = 3,000) = 166,500 TTC
        assert total_ttc == 166500.0

        # Multi-payment across 3 distinct payment methods (Cash + Cheque + Bank Transfer)
        inv = record_invoice_payment(conn, admin, inv["id"], amount=40000.0, payment_method="CASH", payment_date="2026-05-13")
        assert inv["status"] == "PARTIALLY_PAID"
        assert inv["paid_amount"] == 40000.0
        assert inv["remaining_balance"] == 126500.0

        inv = record_invoice_payment(
            conn,
            admin,
            inv["id"],
            amount=66500.0,
            payment_method="CHEQUE",
            payment_date="2026-05-14",
            cheque_payload={"cheque_no": "CHQ-AA-7788", "bank_name": "BEA"},
        )
        assert inv["status"] == "PARTIALLY_PAID"
        assert inv["remaining_balance"] == 60000.0

        inv = record_invoice_payment(conn, admin, inv["id"], amount=60000.0, payment_method="BANK_TRANSFER", payment_date="2026-05-15")
        assert inv["status"] == "PAID"
        assert inv["remaining_balance"] == 0.0
        assert len(inv["payments"]) == 3


def test_configurable_expense_categories_cheques_and_bank_reconciliation(isolated_erp):
    admin = isolated_erp["admin"]

    with db_transaction() as conn:
        # 1. Add a custom expense category, post an expense, then soft-deactivate without losing history
        cat = upsert_expense_category(
            conn,
            admin,
            {"code": "BLANCHISSERIE_EXT", "name_fr": "Blanchisserie Externe", "scf_account": "628000"},
        )
        exp = create_expense(
            conn,
            admin,
            {
                "expense_date": "2026-05-14",
                "category_id": cat["id"],
                "description": "Nettoyage linge étages",
                "amount_ht": 30000.0,
                "vat_rate": 19.0,
                "payment_method": "CASH",
            },
        )
        assert exp["amount_ttc"] == 35700.0

        deactivated = upsert_expense_category(
            conn,
            admin,
            {"id": cat["id"], "name_fr": "Blanchisserie Externe", "scf_account": "628000", "is_active": False},
        )
        assert deactivated["is_active"] == 0
        active_codes = [c["code"] for c in list_expense_categories(conn, active_only=True)]
        assert "BLANCHISSERIE_EXT" not in active_codes

        analytics = get_expense_analytics(conn)
        cat_totals = {r["cat_code"]: r["total_ttc"] for r in analytics["by_category"]}
        assert cat_totals["BLANCHISSERIE_EXT"] == 35700.0

        # 2. Cheque 8-status lifecycle & upcoming alert
        chq = create_cheque(
            conn,
            admin,
            {
                "cheque_no": "9900112",
                "direction": "INCOMING",
                "bank_name": "BNA",
                "issuer_or_beneficiary": "Agence Tourisme Méditerranée",
                "amount": 95000.0,
                "issue_date": "2026-05-14",
                "due_date": "2026-05-16",
            },
        )
        assert chq["status"] == "RECEIVED"
        chq = update_cheque_status(conn, admin, chq["id"], new_status="DEPOSITED", event_date="2026-05-15")
        assert chq["status"] == "DEPOSITED"
        chq = update_cheque_status(conn, admin, chq["id"], new_status="CLEARED", event_date="2026-05-16")
        assert chq["status"] == "CLEARED"
        assert len(list_cheques_and_alerts(conn)["rows"]) >= 1

        # 3. CPA Bank Statement CSV Import & Intelligent Reconciliation (never auto-confirmed!)
        cpa = conn.execute("SELECT id FROM bank_accounts WHERE code = 'CPA-COURANT'").fetchone()
        # Record a cash deposit of 55,000 DA so reconciliation engine has a matching candidate
        cop = record_cash_operation(
            conn,
            admin,
            op_type="BANK_DEPOSIT",
            amount=55000.0,
            op_date="2026-05-18",
            category="Versement CPA",
            description="Versement especes caisse centrale",
        )

        stmt_csv = (
            "Date Operation;Date Valeur;Reference;Libelle;Debit;Credit;Solde\n"
            "2026-05-18;2026-05-18;VER-550;VERSEMENT ESPECES HOTEL SAINT EUGENE;0;55000;150000\n"
            "2026-05-18;2026-05-18;COM-175;COMMISSION TENUE DE COMPTE CPA;1200;0;148800\n"
        ).encode("utf-8")

        imp = import_bank_statement_file(
            conn,
            admin,
            bank_account_id=cpa["id"],
            filename="releve_cpa_mai_2026.csv",
            file_bytes=stmt_csv,
        )
        assert imp["rows_imported"] == 2

        overview = get_banking_overview(conn, cpa["id"])
        imported_txs = [t for t in overview["transactions"] if t["tx_ref"] in ("VER-550", "COM-175")]
        # Verify original imported rows are NEVER auto-confirmed as MATCHED
        assert all(t["reconciliation_status"] == "UNMATCHED" for t in imported_txs)
        classes = {t["tx_ref"]: t["suggested_class"] for t in imported_txs}
        assert classes["COM-175"] == "BANK_COMMISSION"

        suggestions = generate_reconciliation_suggestions(conn, cpa["id"])
        ver_tx = [t for t in imported_txs if t["tx_ref"] == "VER-550"][0]
        ver_sugg = [s for s in suggestions if s["id"] == ver_tx["id"]]
        assert len(ver_sugg) == 1
        top_cand = ver_sugg[0]["suggestions"][0]
        assert top_cand["candidate_amount"] == 55000.0

        # Human confirmation marks the transaction MATCHED
        rec = confirm_reconciliation_match(
            conn,
            admin,
            bank_transaction_id=ver_tx["id"],
            target_type=top_cand["target_type"],
            target_id=top_cand["target_id"],
            matched_amount=55000.0,
        )
        assert rec["reconciliation_status"] == "MATCHED"


def test_bdl_loan_independence_from_cpa_and_anti_double_counting(isolated_erp):
    admin = isolated_erp["admin"]

    with db_transaction() as conn:
        # Seed cash register with 500,000 DA and CPA current account with 1,000,000 DA
        record_cash_operation(conn, admin, op_type="DAILY_RECEIPT", amount=500000.0, op_date="2026-05-01", description="Fond caisse")
        conn.execute("UPDATE bank_accounts SET current_balance = 1000000.0 WHERE code = 'CPA-COURANT'")

        cash_before = get_cash_overview(conn)["register"]["current_balance"]
        cpa_before = float(conn.execute("SELECT current_balance FROM bank_accounts WHERE code = 'CPA-COURANT'").fetchone()["current_balance"])

        # Create a 12,000,000 DA BDL loan -> CPA operating balance MUST remain untouched (1,000,000 DA)
        loan = create_bdl_loan(
            conn,
            admin,
            {
                "loan_ref": "BDL-2026-HSE",
                "principal_amount": 12000000.0,
                "start_date": "2026-01-15",
                "duration_months": 12,
                "annual_interest_rate": 6.0,
            },
        )
        assert len(loan["instalments"]) == 12
        cpa_after_create = float(conn.execute("SELECT current_balance FROM bank_accounts WHERE code = 'CPA-COURANT'").fetchone()["current_balance"])
        assert cpa_after_create == cpa_before

        # Method 1: Pay Instalment #1 via CASH_DEPOSIT -> decreases Cash ONLY; CPA stays 1,000,000 DA!
        inst1 = loan["instalments"][0]
        loan_after_1 = record_bdl_instalment_repayment(
            conn,
            admin,
            instalment_id=inst1["id"],
            payment_source="CASH_DEPOSIT",
            payment_date="2026-02-15",
        )
        cash_after_1 = get_cash_overview(conn)["register"]["current_balance"]
        cpa_after_1 = float(conn.execute("SELECT current_balance FROM bank_accounts WHERE code = 'CPA-COURANT'").fetchone()["current_balance"])
        assert round(cash_before - cash_after_1, 2) == inst1["scheduled_amount"]
        assert cpa_after_1 == cpa_before
        rep1 = [r for r in loan_after_1["repayments"] if r["instalment_id"] == inst1["id"]][0]
        assert rep1["cash_operation_id"] is not None and rep1["bank_transaction_id"] is None

        # Method 2: Pay Instalment #2 via CPA_TRANSFER -> decreases CPA ONLY; Cash stays unchanged!
        inst2 = loan_after_1["instalments"][1]
        loan_after_2 = record_bdl_instalment_repayment(
            conn,
            admin,
            instalment_id=inst2["id"],
            payment_source="CPA_TRANSFER",
            payment_date="2026-03-15",
        )
        cash_after_2 = get_cash_overview(conn)["register"]["current_balance"]
        cpa_after_2 = float(conn.execute("SELECT current_balance FROM bank_accounts WHERE code = 'CPA-COURANT'").fetchone()["current_balance"])
        assert cash_after_2 == cash_after_1
        assert round(cpa_after_1 - cpa_after_2, 2) == inst2["scheduled_amount"]
        rep2 = [r for r in loan_after_2["repayments"] if r["instalment_id"] == inst2["id"]][0]
        assert rep2["bank_transaction_id"] is not None and rep2["cash_operation_id"] is None


def test_cpa_ebanking_tsv_xls_statement_parser_and_cheque_extraction():
    from integrations.bank_statement_parser import parse_bank_statement

    cpa_tsv_xls = (
        "Date d'édition\t26-12-2026\t\t\t\t\t\n"
        "Banque\tCrédit Populaire d'Algérie \t\t\t\t\t\n"
        "Agence\tAGENCE BAB EL OUED\t\t\t\t\t\n"
        "RIB\t'00400175400026109062'\t\t\t\t\t\n"
        "Solde initial\t2 882 931,86\t\t\t\t\t\n"
        "Solde au\t01-12-2026\t\t\t\t\t\n"
        "Solde final\t2 787 967,36\t\t\t\t\t\n"
        "Solde au\t24-12-2026\t\t\t\t\t\n"
        "\t\t\t\t\t\t\n"
        "Date d'opération\tRéférence de l'opération\tOpérations\tDate de Valeur\tDébit\tCrédit\tSolde\n"
        "24-12-2026\t00175-000040\tOUV DOMICI16022620264CT00003DZ\t20-12-2026\t3 570,00\t\t2787967.36\n"
        "24-12-2026\t00175-052296\tVRT. RECU HOTEL IDH OUBELLIL K\t26-12-2026\t\t150 900,00\t2791537.36\n"
        "23-12-2026\t00175-057788\tPAIEMENT CHQ NUM  8967537\t22-12-2026\t270 515,10\t\t2640637.36\n"
        "23-12-2026\t00175-057788\tPERCEP.COM SUR PAIEMENTS CHQ\t22-12-2026\t59,50\t\t2911152.46\n"
        "23-12-2026\t00027-041998\tP TPE 588000 221226 TP261222\t22-12-2026\t\t22 900,00\t2911211.96\n"
        "23-12-2026\t00027-055988\tTVA 588000 221226 TP261222\t22-12-2026\t10,88\t\t2714226.46\n"
        "06-12-2026\t00175-000155\tVRT. ORD. REG SLR NOV 2026\t05-12-2026\t547 333,33\t\t2997553.43\n"
        "\t\tTotal\t-2 606 063,30\t2 511 098,80\t\t\n"
    ).encode("cp1252")

    fmt, rows = parse_bank_statement("relevier_bancair.xls", cpa_tsv_xls)
    assert fmt == "XLS"
    assert len(rows) == 7  # Bottom 'Total' summary row MUST be skipped
    by_desc = {r["description"]: r for r in rows}
    assert by_desc["OUV DOMICI16022620264CT00003DZ"]["suggested_class"] == "BANK_CHARGE"
    assert by_desc["VRT. RECU HOTEL IDH OUBELLIL K"]["suggested_class"] == "CUSTOMER_TRANSFER"
    assert by_desc["PAIEMENT CHQ NUM  8967537"]["suggested_class"] == "CHEQUE_PAYMENT"
    assert by_desc["PAIEMENT CHQ NUM  8967537"]["cheque_no"] == "8967537"
    assert by_desc["PERCEP.COM SUR PAIEMENTS CHQ"]["suggested_class"] == "BANK_COMMISSION"
    assert by_desc["P TPE 588000 221226 TP261222"]["suggested_class"] == "TPE_CIB_RECEIPT"
    assert by_desc["TVA 588000 221226 TP261222"]["suggested_class"] == "VAT_ON_COMMISSION"
    assert by_desc["VRT. ORD. REG SLR NOV 2026"]["suggested_class"] == "PAYROLL_TRANSFER"

