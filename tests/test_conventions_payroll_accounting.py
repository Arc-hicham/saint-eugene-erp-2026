# -*- coding: utf-8 -*-
"""
Automated tests for:
  - Hotel Conventions (Accommodation & Service conventions + partner revenue tracking)
  - HR & Date-Effective Algerian Payroll (CNAS 9%/26%, IRG exemption <= 30,000 DA & progressive brackets,
    target-net numeric bisection solver, manual validation -> SCF Payroll proposal)
  - Hybrid SCF General Accounting (6 journals, balanced-entry rule, immutability of POSTED entries,
    reversal Extourne, Trial Balance equilibrium, G50 preparation, and Period Locking / Reopening)
"""
from __future__ import annotations

import sqlite3
import pytest

from database.connection import db_transaction
from modules.accounting.service import (
    approve_and_post_entry,
    create_accounting_proposal,
    get_g50_preparation,
    get_general_ledger,
    get_trial_balance,
    lock_accounting_period,
    reopen_accounting_period,
    reverse_posted_entry,
    update_proposal_entry,
)
from modules.conventions.service import (
    create_accommodation_convention,
    create_service_convention,
    get_conventions_overview,
)
from modules.hr_payroll.service import (
    generate_or_preview_payslip,
    upsert_employee,
    validate_payslip,
)
from modules.invoices_expenses.service import create_invoice, upsert_partner


def test_accommodation_and_service_conventions_revenue_tracking(isolated_erp):
    admin = isolated_erp["admin"]

    with db_transaction() as conn:
        partner = upsert_partner(conn, admin, {"partner_type": "CUSTOMER", "legal_name": "Sonatrach Aval"})

        acc_conv = create_accommodation_convention(
            conn,
            admin,
            {
                "partner_id": partner["id"],
                "contract_no": "CONV-HEB-SH-2026",
                "start_date": "2026-01-01",
                "end_date": "2026-12-31",
                "room_rates": [
                    {"room_type": "SGL-STD", "contracted_rate": 10500.0},
                    {"room_type": "DBL-MER", "contracted_rate": 14500.0},
                ],
            },
        )
        srv_conv = create_service_convention(
            conn,
            admin,
            {
                "partner_id": partner["id"],
                "contract_no": "CONV-SRV-SH-2026",
                "service_label": "Forfait Journée d'Étude & Pause Café",
                "contracted_rate": 4500.0,
                "start_date": "2026-01-01",
                "end_date": "2026-12-31",
            },
        )

        create_invoice(
            conn,
            admin,
            {
                "doc_type": "CUSTOMER_INVOICE",
                "partner_id": partner["id"],
                "convention_type": "ACCOMMODATION",
                "convention_id": acc_conv["id"],
                "issue_date": "2026-06-05",
                "lines": [{"item_category": "ACCOMMODATION", "description": "SGL-STD", "quantity": 4, "nights_or_units": 2, "unit_price": 10500.0, "vat_rate": 9.0}],
            },
        )
        create_invoice(
            conn,
            admin,
            {
                "doc_type": "CUSTOMER_INVOICE",
                "partner_id": partner["id"],
                "convention_type": "SERVICE",
                "convention_id": srv_conv["id"],
                "issue_date": "2026-06-06",
                "lines": [{"item_category": "SERVICE", "description": "Journée d'Étude", "quantity": 20, "nights_or_units": 1, "unit_price": 4500.0, "vat_rate": 19.0}],
            },
        )

        ov = get_conventions_overview(conn)
        tracked = [p for p in ov["partner_revenue_tracking"] if p["partner_id"] == partner["id"]][0]
        assert tracked["accommodation_conventions_count"] == 1
        assert tracked["service_conventions_count"] == 1
        assert tracked["total_invoiced_ht"] == 174000.0  # (4*2*10,500 = 84,000) + (20*4,500 = 90,000)


def test_algerian_payroll_forward_and_target_net_solver_with_scf_proposal(isolated_erp):
    admin = isolated_erp["admin"]

    with db_transaction() as conn:
        # 1. Low-income employee (taxable <= 30,000 DA -> IRG must be 0.00 DA under LF 2022-2026)
        emp1 = upsert_employee(
            conn,
            admin,
            {
                "matricule": "HSE-EMP-001",
                "full_name": "Karim Benali",
                "position": "Agent d'accueil",
                "recruitment_date": "2025-03-01",
                "base_salary": 30000.0,
            },
        )
        ps1 = generate_or_preview_payslip(
            conn,
            admin,
            employee_id=emp1["id"],
            period_month="2026-06",
            calculation_mode="FROM_BASE",
            save_draft=True,
        )
        # Base 30,000 -> CNAS 9% = 2,700 -> Taxable = 27,300 (<= 30,000) -> IRG = 0 -> Net = 27,300 -> Employer CNAS 26% = 7,800
        assert ps1["cnas_employee"] == 2700.0
        assert ps1["irg_amount"] == 0.0
        assert ps1["net_salary"] == 27300.0
        assert ps1["cnas_employer"] == 7800.0
        assert ps1["total_employer_cost"] == 37800.0
        assert ps1["validation_status"] == "DRAFT"

        # 2. Target-Net numeric solver for a senior manager agreed at 85,000 DA net
        emp2 = upsert_employee(
            conn,
            admin,
            {
                "matricule": "HSE-EMP-002",
                "full_name": "Nadia Mansouri",
                "position": "Responsable Hébergement",
                "recruitment_date": "2024-09-01",
                "net_salary_target": 85000.0,
            },
        )
        ps2 = generate_or_preview_payslip(
            conn,
            admin,
            employee_id=emp2["id"],
            period_month="2026-06",
            calculation_mode="FROM_TARGET_NET",
            target_net_salary=85000.0,
            bonuses_cotisable=5000.0,
            save_draft=True,
        )
        assert abs(ps2["net_salary"] - 85000.0) <= 0.02
        assert ps2["irg_amount"] > 0.0
        assert ps2["validation_status"] == "DRAFT"

        # Manual validation transitions DRAFT -> VALIDATED and emits balanced SCF Payroll proposal
        validated = validate_payslip(conn, admin, ps2["id"], mark_paid=True)
        assert validated["validation_status"] == "VALIDATED"
        assert validated["payment_status"] == "PAID"


def test_scf_accounting_immutability_reversals_trial_balance_g50_and_period_lock(isolated_erp):
    admin = isolated_erp["admin"]
    accountant = isolated_erp["accountant"]

    with db_transaction() as conn:
        # 1. Unbalanced entry must NEVER be accepted
        with pytest.raises(ValueError, match="déséquilibrée|équilibre|Débit"):
            create_accounting_proposal(
                conn,
                actor=accountant,
                journal_code="GENERAL",
                entry_date="2026-06-15",
                description="Écriture déséquilibrée test",
                lines=[
                    {"account_code": "628000", "label": "Télécom", "debit": 10000.0, "credit": 0.0},
                    {"account_code": "512100", "label": "CPA", "debit": 0.0, "credit": 9500.0},
                ],
            )

        # 2. Balanced proposal -> review/edit -> approve & post
        prop = create_accounting_proposal(
            conn,
            actor=accountant,
            journal_code="SALES",
            entry_date="2026-06-15",
            description="Prestation banquet entreprise",
            lines=[
                {"account_code": "411000", "label": "Client Banquet", "debit": 119000.0, "credit": 0.0},
                {"account_code": "706200", "label": "CA Restauration", "debit": 0.0, "credit": 100000.0},
                {"account_code": "445700", "label": "TVA Collectée 19%", "debit": 0.0, "credit": 19000.0},
            ],
        )
        assert prop["status"] == "PROPOSAL"

        posted = approve_and_post_entry(conn, accountant, prop["id"])
        assert posted["status"] == "POSTED"

        # 3. Posted entry cannot be silently modified via service OR via raw SQL trigger!
        with pytest.raises(ValueError):
            update_proposal_entry(
                conn,
                accountant,
                posted["id"],
                entry_date="2026-06-15",
                description="Tentative modification silencieuse",
                lines=posted["lines"],
            )
        with pytest.raises(sqlite3.DatabaseError):
            conn.execute("DELETE FROM journal_entries WHERE id = ?", (posted["id"],))

        # 4. Trial balance & G50 check before reversal
        tb = get_trial_balance(conn)
        assert tb["is_balanced"] is True
        assert tb["total_debit"] == 119000.0

        p_g50 = upsert_partner(conn, admin, {"partner_type": "CUSTOMER", "legal_name": "Client G50 Juin"})
        create_invoice(
            conn,
            admin,
            {
                "doc_type": "CUSTOMER_INVOICE",
                "partner_id": p_g50["id"],
                "issue_date": "2026-06-15",
                "apply_tourist_tax": False,
                "lines": [{"item_category": "SERVICE", "description": "Séminaire", "quantity": 1, "nights_or_units": 1, "unit_price": 100000.0, "vat_rate": 19.0}],
            },
        )
        g50 = get_g50_preparation(conn, "2026-06")
        assert g50["vat_collected"] == 19000.0
        assert g50["total_g50_payable"] == 19000.0

        # 5. Approved correction via Reversal (Extourne) zeroes out net account balances while preserving full audit history
        rev = reverse_posted_entry(conn, accountant, posted["id"], reversal_date="2026-06-20", reason="Annulation banquet reporté")
        assert rev["status"] == "POSTED"
        ledger_706 = get_general_ledger(conn, account_code="706200")
        assert len(ledger_706) == 2
        assert ledger_706[-1]["running_balance"] == 0.0

        # 6. Period Locking blocks new postings in 2026-06 until reopened by ADMINISTRATEUR
        lock_accounting_period(conn, accountant, "2026-06")
        with pytest.raises(ValueError, match="verrouillée|clôturée"):
            p2 = create_accounting_proposal(
                conn,
                actor=accountant,
                journal_code="GENERAL",
                entry_date="2026-06-25",
                description="Test période verrouillée",
                lines=[
                    {"account_code": "628000", "label": "Frais", "debit": 5000.0, "credit": 0.0},
                    {"account_code": "512100", "label": "CPA", "debit": 0.0, "credit": 5000.0},
                ],
            )
            approve_and_post_entry(conn, accountant, p2["id"])

        reopened = reopen_accounting_period(conn, admin, "2026-06", "Régularisation inventaire autorisée DG")
        assert reopened["status"] == "OPEN"
