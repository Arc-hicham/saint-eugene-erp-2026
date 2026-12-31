# -*- coding: utf-8 -*-
"""
General Management Dashboard & Cross-Module Reporting Service for HSE ERP.
Delivers all 16 executive management indicators while strictly respecting
Hotix DAILY / MONTHLY / ANNUAL separation and CPA vs BDL independence.
"""
from __future__ import annotations

import sqlite3

from modules.accounting.service import get_g50_preparation
from modules.invoices_expenses.service import get_expense_analytics
from shared.money import month_key, round_dzd, today_iso


def get_executive_dashboard(conn: sqlite3.Connection, ref_date: str | None = None) -> dict:
    dt = (ref_date or today_iso())[:10]
    ym = month_key(dt)
    yr = dt[:4]

    # 1. Hotix Revenue strictly separated by DAILY / MONTHLY / ANNUAL
    daily_hotix = conn.execute(
        """
        SELECT COALESCE(SUM(total_revenue_ht), 0) AS rev_ht,
               COALESCE(SUM(accommodation_revenue_ht), 0) AS heb_ht,
               COALESCE(SUM(restaurant_revenue_ht), 0) AS rest_ht,
               COALESCE(SUM(other_services_revenue_ht), 0) AS oth_ht,
               COALESCE(AVG(occupancy_rate), 0) AS occ_rate
        FROM hotix_reports
        WHERE period_granularity = 'DAILY' AND report_date = ?
        """,
        (dt,),
    ).fetchone()

    daily_month_agg = conn.execute(
        """
        SELECT COALESCE(SUM(total_revenue_ht), 0) AS rev_ht,
               COALESCE(SUM(accommodation_revenue_ht), 0) AS heb_ht,
               COALESCE(SUM(restaurant_revenue_ht), 0) AS rest_ht,
               COALESCE(SUM(other_services_revenue_ht), 0) AS oth_ht,
               COALESCE(AVG(occupancy_rate), 0) AS occ_rate
        FROM hotix_reports
        WHERE period_granularity = 'DAILY' AND substr(report_date, 1, 7) = ?
        """,
        (ym,),
    ).fetchone()

    monthly_hotix = conn.execute(
        "SELECT COALESCE(SUM(total_revenue_ht), 0) AS rev_ht, COALESCE(AVG(occupancy_rate), 0) AS occ_rate FROM hotix_reports WHERE period_granularity = 'MONTHLY' AND period_key = ?",
        (ym,),
    ).fetchone()

    annual_hotix = conn.execute(
        "SELECT COALESCE(SUM(total_revenue_ht), 0) AS rev_ht FROM hotix_reports WHERE period_granularity = 'ANNUAL' AND period_key = ?",
        (yr,),
    ).fetchone()

    # Invoiced revenue (SCF 70)
    inv_sales_year = conn.execute(
        """
        SELECT COALESCE(SUM(subtotal_ht), 0) AS yr_ht,
               COALESCE(SUM(CASE WHEN substr(issue_date, 1, 7) = ? THEN subtotal_ht ELSE 0 END), 0) AS mo_ht,
               COALESCE(SUM(CASE WHEN issue_date = ? THEN subtotal_ht ELSE 0 END), 0) AS day_ht,
               COALESCE(SUM(paid_amount), 0) AS collected_ttc,
               COALESCE(SUM(remaining_balance), 0) AS receivables_ttc
        FROM invoices
        WHERE doc_type = 'CUSTOMER_INVOICE' AND status NOT IN ('DRAFT', 'CANCELLED') AND substr(issue_date, 1, 4) = ?
        """,
        (ym, dt, yr),
    ).fetchone()

    inv_lines_breakdown = conn.execute(
        """
        SELECT
            COALESCE(SUM(CASE WHEN il.item_category = 'ACCOMMODATION' THEN il.line_ht ELSE 0 END), 0) AS heb_ht,
            COALESCE(SUM(CASE WHEN il.item_category IN ('RESTAURANT', 'SERVICE') THEN il.line_ht ELSE 0 END), 0) AS srv_ht
        FROM invoice_lines il
        JOIN invoices i ON i.id = il.invoice_id
        WHERE i.doc_type = 'CUSTOMER_INVOICE' AND i.status NOT IN ('DRAFT', 'CANCELLED') AND substr(i.issue_date, 1, 4) = ?
        """,
        (yr,),
    ).fetchone()

    # Cash & Bank Positions (CPA operating vs separate BDL loan)
    cash_bal = conn.execute("SELECT COALESCE(SUM(current_balance), 0) AS b FROM cash_registers WHERE is_active = 1").fetchone()["b"]
    cpa_row = conn.execute("SELECT current_balance FROM bank_accounts WHERE code = 'CPA-COURANT'").fetchone()
    cpa_bal = round_dzd(cpa_row["current_balance"]) if cpa_row else 0.0

    # Supplier Liabilities & Expenses
    sup_liab = conn.execute(
        "SELECT COALESCE(SUM(remaining_balance), 0) AS l FROM invoices WHERE doc_type = 'SUPPLIER_INVOICE' AND status NOT IN ('DRAFT', 'CANCELLED')"
    ).fetchone()["l"]
    exp_analytics = get_expense_analytics(conn, date_from=f"{yr}-01-01", date_to=f"{yr}-12-31")

    # Payroll Costs
    payroll_row = conn.execute(
        """
        SELECT COALESCE(SUM(total_employer_cost), 0) AS total_cost,
               COALESCE(SUM(CASE WHEN period_month = ? THEN total_employer_cost ELSE 0 END), 0) AS month_cost,
               COALESCE(SUM(CASE WHEN period_month = ? THEN gross_salary ELSE 0 END), 0) AS month_gross,
               COALESCE(SUM(CASE WHEN period_month = ? THEN cnas_employer ELSE 0 END), 0) AS month_cnas_pat
        FROM payslips
        WHERE validation_status = 'VALIDATED' AND substr(period_month, 1, 4) = ?
        """,
        (ym, ym, ym, yr),
    ).fetchone()

    # Independent BDL Loan
    bdl_outstanding = conn.execute("SELECT COALESCE(SUM(remaining_principal), 0) AS r FROM bdl_loans WHERE status = 'ACTIVE'").fetchone()["r"]

    # Cheque Status Breakdown
    cheque_stats = [
        dict(r)
        for r in conn.execute(
            "SELECT status, direction, COUNT(*) AS count, ROUND(COALESCE(SUM(amount), 0), 2) AS total_amount FROM cheques GROUP BY status, direction"
        ).fetchall()
    ]

    # VAT Position (G50) & Unreconciled Bank Transactions
    g50 = get_g50_preparation(conn, ym)
    unrec = conn.execute(
        """
        SELECT COUNT(*) AS cnt,
               ROUND(COALESCE(SUM((CASE WHEN credit > 0 THEN credit ELSE debit END) - matched_amount), 0), 2) AS total_amount
        FROM bank_transactions
        WHERE reconciliation_status != 'MATCHED'
        """
    ).fetchone()

    # Monthly Accounting Result (Month Revenue HT - Month Purchases/Expenses HT - Month Payroll Cost)
    month_purchases_ht = conn.execute(
        "SELECT COALESCE(SUM(subtotal_ht), 0) AS s FROM invoices WHERE doc_type = 'SUPPLIER_INVOICE' AND status NOT IN ('DRAFT', 'CANCELLED') AND substr(issue_date, 1, 7) = ?",
        (ym,),
    ).fetchone()["s"]
    month_expenses_ht = conn.execute(
        "SELECT COALESCE(SUM(amount_ht), 0) AS s FROM expenses WHERE status != 'CANCELLED' AND substr(expense_date, 1, 7) = ?",
        (ym,),
    ).fetchone()["s"]
    month_rev_ht = round_dzd(max(float(inv_sales_year["mo_ht"]), float(monthly_hotix["rev_ht"]) or float(daily_month_agg["rev_ht"])))
    monthly_result = round_dzd(month_rev_ht - float(month_purchases_ht) - float(month_expenses_ht) - float(payroll_row["month_cost"]))

    return {
        "reference_date": dt,
        "reference_month": ym,
        "reference_year": yr,
        "kpis": {
            "daily_revenue_ht": round_dzd(max(float(daily_hotix["rev_ht"]), float(inv_sales_year["day_ht"]))),
            "monthly_revenue_ht": month_rev_ht,
            "annual_revenue_ht": round_dzd(max(float(annual_hotix["rev_ht"]), float(inv_sales_year["yr_ht"]))),
            "accommodation_revenue_ht": round_dzd(max(float(daily_month_agg["heb_ht"]), float(inv_lines_breakdown["heb_ht"]))),
            "restaurant_revenue_ht": round_dzd(max(float(daily_month_agg["rest_ht"]), float(inv_lines_breakdown["srv_ht"]))),
            "other_service_revenue_ht": round_dzd(daily_month_agg["oth_ht"]),
            "occupancy_rate": round_dzd(float(daily_hotix["occ_rate"]) or float(daily_month_agg["occ_rate"]) or float(monthly_hotix["occ_rate"])),
            "cash_position": round_dzd(cash_bal),
            "cpa_bank_balance": cpa_bal,
            "customer_collections_ttc": round_dzd(inv_sales_year["collected_ttc"]),
            "customer_receivables_ttc": round_dzd(inv_sales_year["receivables_ttc"]),
            "supplier_liabilities_ttc": round_dzd(sup_liab),
            "payroll_cost_annual": round_dzd(payroll_row["total_cost"]),
            "payroll_cost_monthly": round_dzd(payroll_row["month_cost"]),
            "bdl_outstanding_loan": round_dzd(bdl_outstanding),
            "vat_net_payable_g50": g50["net_vat_payable"],
            "total_g50_payable": g50["total_g50_payable"],
            "monthly_accounting_result": monthly_result,
            "unreconciled_bank_tx_count": int(unrec["cnt"]),
            "unreconciled_bank_tx_amount": round_dzd(unrec["total_amount"]),
        },
        "expenses_by_category": exp_analytics["by_category"],
        "cheque_status_summary": cheque_stats,
        "g50_summary": g50,
    }
