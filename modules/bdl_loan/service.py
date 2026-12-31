# -*- coding: utf-8 -*-
"""
Independent BDL Loan Management Module for HSE ERP.
- Strictly independent of the CPA current-account balance unless paid via CPA_TRANSFER
- Generates exact monthly repayment schedule (principal component, interest component, remaining principal)
- Supports ONLY two repayment methods:
    1. CASH_DEPOSIT (originating from hotel cash collections)
    2. CPA_TRANSFER (bank transfer from CPA operating account)
- Prevents double-counting the same payment as both a cash expense and a bank expense
- Emits SCF Loan Repayment proposals (Debit 164100 Principal + Debit 661000 Interest / Credit 531000 or 512100)
"""
from __future__ import annotations

import calendar
import json
import sqlite3
from datetime import date

from modules.accounting.service import create_accounting_proposal
from modules.cash.service import record_cash_operation
from security.audit import record_audit_event
from security.rbac import require_permission
from services.attachment_service import list_attachments
from shared.money import round_dzd, today_iso


def _add_months(start_dt: date, months: int) -> date:
    total_month = (start_dt.month - 1) + months
    yr = start_dt.year + total_month // 12
    mo = (total_month % 12) + 1
    day = min(start_dt.day, calendar.monthrange(yr, mo)[1])
    return date(yr, mo, day)


def build_amortization_schedule(principal: float, annual_rate_pct: float, duration_months: int, start_date_str: str) -> list[dict]:
    p = round_dzd(principal)
    n = int(duration_months)
    r_monthly = (float(annual_rate_pct) / 100.0) / 12.0
    start_dt = date.fromisoformat(start_date_str[:10])

    if r_monthly > 0:
        annuity = p * (r_monthly / (1.0 - (1.0 + r_monthly) ** (-n)))
    else:
        annuity = p / n
    annuity = round_dzd(annuity)

    rem = p
    schedule: list[dict] = []
    for idx in range(1, n + 1):
        due_dt = _add_months(start_dt, idx).isoformat()
        interest = round_dzd(rem * r_monthly)
        if idx == n:
            principal_comp = rem
            inst_amt = round_dzd(principal_comp + interest)
            rem_after = 0.0
        else:
            principal_comp = round_dzd(annuity - interest)
            inst_amt = annuity
            rem_after = round_dzd(max(0.0, rem - principal_comp))
        schedule.append(
            {
                "instalment_no": idx,
                "due_date": due_dt,
                "scheduled_amount": inst_amt,
                "principal_component": principal_comp,
                "interest_component": interest,
                "remaining_principal_after": rem_after,
            }
        )
        rem = rem_after
    return schedule


def create_bdl_loan(conn: sqlite3.Connection, actor: dict, payload: dict) -> dict:
    require_permission(conn, actor, "BDL_LOAN", "CREATE")
    principal = round_dzd(payload.get("principal_amount") or 0.0)
    duration = int(payload.get("duration_months") or 0)
    rate = float(payload.get("annual_interest_rate") or 0.0)
    start_dt = str(payload.get("start_date") or today_iso())[:10]
    if principal <= 0 or duration <= 0 or rate < 0:
        raise ValueError("Paramètres d'emprunt BDL invalides (capital > 0, durée > 0, taux >= 0 requis).")

    cnt = conn.execute("SELECT COUNT(*) AS c FROM bdl_loans").fetchone()["c"]
    loan_ref = str(payload.get("loan_ref") or f"BDL-LOAN-{start_dt[:4]}-{int(cnt) + 1:03d}").strip()
    schedule = build_amortization_schedule(principal, rate, duration, start_dt)

    cur = conn.execute(
        """
        INSERT INTO bdl_loans (
            loan_ref, lender_bank, principal_amount, start_date, duration_months,
            annual_interest_rate, remaining_principal, scf_loan_account, status,
            contract_attachment_id, notes
        ) VALUES (?, 'Banque de Développement Local (BDL)', ?, ?, ?, ?, ?, '164100', 'ACTIVE', ?, ?)
        """,
        (loan_ref, principal, start_dt, duration, rate, principal, payload.get("contract_attachment_id"), str(payload.get("notes") or "")),
    )
    loan_id = int(cur.lastrowid)

    today = today_iso()
    for row in schedule:
        init_st = "LATE" if row["due_date"] < today else "UNPAID"
        conn.execute(
            """
            INSERT INTO bdl_instalments (
                loan_id, instalment_no, due_date, scheduled_amount,
                principal_component, interest_component, remaining_principal_after,
                paid_amount, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 0.0, ?)
            """,
            (
                loan_id,
                row["instalment_no"],
                row["due_date"],
                row["scheduled_amount"],
                row["principal_component"],
                row["interest_component"],
                row["remaining_principal_after"],
                init_st,
            ),
        )

    # Mirror outstanding liability on BDL loan relationship record (strictly separate from CPA!)
    conn.execute("UPDATE bank_accounts SET current_balance = -? WHERE code = 'BDL-EMPRUNT'", (principal,))

    out = get_bdl_loan(conn, loan_id)
    record_audit_event(
        conn,
        user=actor,
        action_type="CREATION",
        module="BDL_LOAN",
        entity_type="bdl_loans",
        entity_id=loan_ref,
        after={"principal": principal, "duration_months": duration, "rate": rate},
        reason="Création emprunt BDL avec échéancier d'amortissement",
    )
    return out


def record_bdl_instalment_repayment(
    conn: sqlite3.Connection,
    actor: dict,
    *,
    instalment_id: int,
    payment_source: str,
    amount: float | None = None,
    payment_date: str | None = None,
    receipt_attachment_id: int | None = None,
    notes: str = "",
) -> dict:
    """
    Pay a BDL instalment from EITHER:
      - 'CASH_DEPOSIT' (hotel cash register -> BDL deposit slip)
      - 'CPA_TRANSFER' (bank transfer from CPA current account)
    Enforces strict anti-double-counting so a repayment NEVER affects both Cash and CPA.
    """
    require_permission(conn, actor, "BDL_LOAN", "CREATE")
    src = payment_source.strip().upper()
    if src not in ("CASH_DEPOSIT", "CPA_TRANSFER"):
        raise ValueError("Source de remboursement BDL invalide: choisissez 'CASH_DEPOSIT' ou 'CPA_TRANSFER'.")

    inst = conn.execute("SELECT * FROM bdl_instalments WHERE id = ?", (int(instalment_id),)).fetchone()
    if not inst:
        raise ValueError("Échéance BDL introuvable.")
    if inst["status"] == "PAID":
        raise ValueError(f"L'échéance N° {inst['instalment_no']} est déjà intégralement payée.")

    loan = conn.execute("SELECT * FROM bdl_loans WHERE id = ?", (int(inst["loan_id"]),)).fetchone()
    rem_inst = round_dzd(float(inst["scheduled_amount"]) - float(inst["paid_amount"]))
    pay_amt = round_dzd(amount if amount is not None else rem_inst)
    if pay_amt <= 0 or pay_amt > round_dzd(rem_inst + 0.01):
        raise ValueError(f"Montant de remboursement invalide (attendu <= {rem_inst:.2f} DZD).")

    p_date = (payment_date or today_iso())[:10]
    cnt = conn.execute("SELECT COUNT(*) AS c FROM bdl_repayments").fetchone()["c"]
    rep_ref = f"BDL-REG-{p_date.replace('-', '')}-{int(cnt) + 1:04d}"

    # Proportional split of principal and interest
    ratio = pay_amt / float(inst["scheduled_amount"]) if float(inst["scheduled_amount"]) > 0 else 1.0
    interest_paid = round_dzd(float(inst["interest_component"]) * ratio)
    principal_paid = round_dzd(pay_amt - interest_paid)

    cash_op_id = None
    bank_tx_id = None
    credit_scf = "531000"

    if src == "CASH_DEPOSIT":
        cop = record_cash_operation(
            conn,
            actor,
            op_type="BDL_CASH_REPAYMENT",
            amount=pay_amt,
            op_date=p_date,
            category="Remboursement Emprunt BDL (Versement Espèces)",
            description=f"{rep_ref} — Échéance BDL #{inst['instalment_no']} ({loan['loan_ref']})",
            related_entity_type="bdl_instalments",
            related_entity_id=instalment_id,
            attachment_id=receipt_attachment_id,
            emit_accounting_proposal=False,
        )
        cash_op_id = int(cop["id"])
        credit_scf = "531000"
    else:  # CPA_TRANSFER
        cpa = conn.execute("SELECT id, current_balance, scf_account FROM bank_accounts WHERE code = 'CPA-COURANT'").fetchone()
        if not cpa:
            raise ValueError("Compte courant CPA introuvable.")
        new_cpa_bal = round_dzd(float(cpa["current_balance"]) - pay_amt)
        cur_b = conn.execute(
            """
            INSERT INTO bank_transactions (
                tx_ref, bank_account_id, operation_date, value_date, description,
                debit, credit, running_balance, suggested_class, confirmed_class,
                reconciliation_status, matched_amount, raw_payload_json
            ) VALUES (?, ?, ?, ?, ?, ?, 0.0, ?, 'OTHER', 'BDL_LOAN_TRANSFER', 'MATCHED', ?, ?)
            """,
            (
                rep_ref,
                cpa["id"],
                p_date,
                p_date,
                f"Virement CPA remboursement échéance BDL #{inst['instalment_no']} ({loan['loan_ref']})",
                pay_amt,
                new_cpa_bal,
                pay_amt,
                json.dumps({"repayment_ref": rep_ref, "loan_ref": loan["loan_ref"]}, ensure_ascii=False),
            ),
        )
        bank_tx_id = int(cur_b.lastrowid)
        conn.execute("UPDATE bank_accounts SET current_balance = ? WHERE id = ?", (new_cpa_bal, cpa["id"]))
        credit_scf = cpa["scf_account"] or "512100"

    cur_r = conn.execute(
        """
        INSERT INTO bdl_repayments (
            repayment_ref, loan_id, instalment_id, payment_date, amount,
            principal_paid, interest_paid, payment_source,
            cash_operation_id, bank_transaction_id, receipt_attachment_id,
            recorded_by, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            rep_ref,
            loan["id"],
            int(instalment_id),
            p_date,
            pay_amt,
            principal_paid,
            interest_paid,
            src,
            cash_op_id,
            bank_tx_id,
            receipt_attachment_id,
            int(actor["id"]),
            notes,
        ),
    )
    rep_id = int(cur_r.lastrowid)

    new_inst_paid = round_dzd(float(inst["paid_amount"]) + pay_amt)
    inst_status = "PAID" if abs(float(inst["scheduled_amount"]) - new_inst_paid) <= 0.01 else "PARTIALLY_PAID"
    conn.execute("UPDATE bdl_instalments SET paid_amount = ?, status = ? WHERE id = ?", (new_inst_paid, inst_status, int(instalment_id)))

    new_rem_principal = round_dzd(max(0.0, float(loan["remaining_principal"]) - principal_paid))
    loan_status = "CLOSED" if new_rem_principal <= 0.01 else "ACTIVE"
    conn.execute("UPDATE bdl_loans SET remaining_principal = ?, status = ? WHERE id = ?", (new_rem_principal, loan_status, loan["id"]))
    conn.execute("UPDATE bank_accounts SET current_balance = -? WHERE code = 'BDL-EMPRUNT'", (new_rem_principal,))

    # Emit SCF Accounting Proposal (Principal 164100 + Interest 661000 vs SINGLE Cash or CPA source)
    scf_lines = []
    if principal_paid > 0:
        scf_lines.append({"account_code": "164100", "label": f"Amortissement capital BDL #{inst['instalment_no']}", "debit": principal_paid, "credit": 0.0})
    if interest_paid > 0:
        scf_lines.append({"account_code": "661000", "label": f"Intérêts emprunt BDL #{inst['instalment_no']}", "debit": interest_paid, "credit": 0.0})
    scf_lines.append({"account_code": credit_scf, "label": f"Règlement BDL ({src}) {rep_ref}", "debit": 0.0, "credit": pay_amt})

    create_accounting_proposal(
        conn,
        actor=actor,
        journal_code="CASH" if src == "CASH_DEPOSIT" else "BANK",
        entry_date=p_date,
        description=f"Remboursement échéance BDL #{inst['instalment_no']} ({src})",
        lines=scf_lines,
        source_module="BDL_LOAN",
        source_id=rep_id,
        event_type="BDL_REPAYMENT",
    )

    record_audit_event(
        conn,
        user=actor,
        action_type="CREATION",
        module="BDL_LOAN",
        entity_type="bdl_repayments",
        entity_id=rep_ref,
        after={"amount": pay_amt, "principal_paid": principal_paid, "interest_paid": interest_paid, "source": src, "remaining_principal": new_rem_principal},
        reason=f"Remboursement échéance BDL via {src} (anti-double-comptabilisation actif)",
    )
    return get_bdl_loan(conn, int(loan["id"]))


def get_bdl_loan(conn: sqlite3.Connection, loan_id: int) -> dict:
    row = conn.execute("SELECT * FROM bdl_loans WHERE id = ?", (int(loan_id),)).fetchone()
    if not row:
        raise ValueError("Emprunt BDL introuvable.")
    today = today_iso()
    conn.execute(
        "UPDATE bdl_instalments SET status = 'LATE' WHERE loan_id = ? AND status = 'UNPAID' AND due_date < ?",
        (int(loan_id), today),
    )
    d = dict(row)
    d["instalments"] = [dict(i) for i in conn.execute("SELECT * FROM bdl_instalments WHERE loan_id = ? ORDER BY instalment_no ASC", (int(loan_id),)).fetchall()]
    d["repayments"] = [dict(r) for r in conn.execute("SELECT * FROM bdl_repayments WHERE loan_id = ? ORDER BY payment_date DESC, id DESC", (int(loan_id),)).fetchall()]
    d["attachments"] = list_attachments(conn, "bdl_loans", loan_id)
    return d


def list_bdl_loans(conn: sqlite3.Connection) -> list[dict]:
    ids = [r["id"] for r in conn.execute("SELECT id FROM bdl_loans ORDER BY id DESC").fetchall()]
    return [get_bdl_loan(conn, i) for i in ids]
