# -*- coding: utf-8 -*-
"""
Incoming and Outgoing Cheque Lifecycle Management Module for HSE ERP.
Statuses supported: RECEIVED, ISSUED, DEPOSITED, PRESENTED, CLEARED, PAID, REJECTED, CANCELLED.
Provides monthly cheque registers, upcoming due-date alerts, image attachment linkage,
CPA bank balance synchronization on CLEARED/PAID, and SCF Bank Journal proposals.
"""
from __future__ import annotations

import json
import sqlite3
from datetime import date, timedelta

from modules.accounting.service import create_accounting_proposal
from security.audit import record_audit_event
from security.rbac import require_permission
from shared.money import now_iso, round_dzd, today_iso

VALID_CHEQUE_STATUSES = (
    "RECEIVED",
    "ISSUED",
    "DEPOSITED",
    "PRESENTED",
    "CLEARED",
    "PAID",
    "REJECTED",
    "CANCELLED",
)


def create_cheque(conn: sqlite3.Connection, actor: dict, payload: dict) -> dict:
    require_permission(conn, actor, "CHEQUES", "CREATE")
    direction = str(payload.get("direction") or "INCOMING").upper()
    if direction not in ("INCOMING", "OUTGOING"):
        raise ValueError("Direction du chèque invalide (INCOMING ou OUTGOING).")
    chq_no = str(payload.get("cheque_no") or "").strip()
    if not chq_no:
        raise ValueError("Le numéro de chèque est obligatoire.")
    amt = round_dzd(payload.get("amount") or 0.0)
    if amt <= 0:
        raise ValueError("Le montant du chèque doit être strictement positif.")

    default_st = "RECEIVED" if direction == "INCOMING" else "ISSUED"
    status = str(payload.get("status") or default_st).upper()
    if status not in VALID_CHEQUE_STATUSES:
        raise ValueError(f"Statut chèque invalide: {status}")

    issue_dt = str(payload.get("issue_date") or today_iso())[:10]
    due_dt = str(payload.get("due_date") or issue_dt)[:10]

    cur = conn.execute(
        """
        INSERT INTO cheques (
            cheque_no, direction, bank_name, issuer_or_beneficiary, partner_id,
            amount, issue_date, due_date, related_invoice_id, related_payment_id,
            image_attachment_id, status, notes, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            chq_no,
            direction,
            str(payload.get("bank_name") or "CPA").strip(),
            str(payload.get("issuer_or_beneficiary") or "Tiers").strip(),
            payload.get("partner_id"),
            amt,
            issue_dt,
            due_dt,
            payload.get("related_invoice_id"),
            payload.get("related_payment_id"),
            payload.get("image_attachment_id"),
            status,
            str(payload.get("notes") or ""),
            int(actor["id"]),
        ),
    )
    cid = int(cur.lastrowid)
    out = get_cheque(conn, cid)
    record_audit_event(
        conn,
        user=actor,
        action_type="CREATION",
        module="CHEQUES",
        entity_type="cheques",
        entity_id=f"{chq_no} ({cid})",
        after=out,
        reason=f"Enregistrement chèque {direction}",
    )
    return out


def update_cheque_status(
    conn: sqlite3.Connection,
    actor: dict,
    cheque_id: int,
    *,
    new_status: str,
    event_date: str | None = None,
    notes: str = "",
) -> dict:
    require_permission(conn, actor, "CHEQUES", "EDIT")
    chq = get_cheque(conn, cheque_id)
    st = new_status.upper()
    if st not in VALID_CHEQUE_STATUSES:
        raise ValueError(f"Statut chèque non reconnu: {new_status}")

    old_st = chq["status"]
    if old_st == st:
        return chq
    if old_st in ("CLEARED", "PAID") and st not in ("REJECTED",):
        raise ValueError(f"Le chèque {chq['cheque_no']} est déjà dénoué ({old_st}).")

    dt_str = (event_date or today_iso())[:10]
    amt = float(chq["amount"])
    conn.execute(
        "UPDATE cheques SET status = ?, notes = CASE WHEN ? != '' THEN ? ELSE notes END, updated_at = ? WHERE id = ?",
        (st, notes.strip(), notes.strip(), now_iso(), int(cheque_id)),
    )

    # Reflect final bank settlement on CPA account & emit SCF Bank Journal proposal
    cpa = conn.execute("SELECT id, current_balance FROM bank_accounts WHERE code = 'CPA-COURANT'").fetchone()
    if st == "CLEARED" and chq["direction"] == "INCOMING":
        if cpa:
            new_bal = round_dzd(float(cpa["current_balance"]) + amt)
            conn.execute(
                """
                INSERT INTO bank_transactions (
                    tx_ref, bank_account_id, operation_date, value_date, description,
                    debit, credit, running_balance, suggested_class, confirmed_class,
                    reconciliation_status, matched_amount, raw_payload_json
                ) VALUES (?, ?, ?, ?, ?, 0.0, ?, ?, 'CHEQUE_DEPOSIT', 'CHEQUE_DEPOSIT', 'MATCHED', ?, ?)
                """,
                (
                    f"CHQ-IN-{chq['cheque_no']}",
                    cpa["id"],
                    dt_str,
                    dt_str,
                    f"Encaissement chèque N° {chq['cheque_no']} — {chq['issuer_or_beneficiary']}",
                    amt,
                    new_bal,
                    amt,
                    json.dumps({"cheque_id": cheque_id, "cheque_no": chq["cheque_no"]}),
                ),
            )
            conn.execute("UPDATE bank_accounts SET current_balance = ? WHERE id = ?", (new_bal, cpa["id"]))
        create_accounting_proposal(
            conn,
            actor=actor,
            journal_code="BANK",
            entry_date=dt_str,
            description=f"Encaissement effectif chèque N° {chq['cheque_no']}",
            lines=[
                {"account_code": "512100", "label": f"Remise chèque {chq['cheque_no']}", "debit": amt, "credit": 0.0},
                {"account_code": "511200", "partner_id": chq["partner_id"], "label": f"Chèque à l'encaissement {chq['cheque_no']}", "debit": 0.0, "credit": amt},
            ],
            source_module="CHEQUES",
            source_id=cheque_id,
            event_type="CHEQUE_CLEARED",
        )
    elif st == "PAID" and chq["direction"] == "OUTGOING":
        if cpa:
            new_bal = round_dzd(float(cpa["current_balance"]) - amt)
            conn.execute(
                """
                INSERT INTO bank_transactions (
                    tx_ref, bank_account_id, operation_date, value_date, description,
                    debit, credit, running_balance, suggested_class, confirmed_class,
                    reconciliation_status, matched_amount, raw_payload_json
                ) VALUES (?, ?, ?, ?, ?, ?, 0.0, ?, 'CHEQUE_PAYMENT', 'CHEQUE_PAYMENT', 'MATCHED', ?, ?)
                """,
                (
                    f"CHQ-OUT-{chq['cheque_no']}",
                    cpa["id"],
                    dt_str,
                    dt_str,
                    f"Débit chèque émis N° {chq['cheque_no']} — {chq['issuer_or_beneficiary']}",
                    amt,
                    new_bal,
                    amt,
                    json.dumps({"cheque_id": cheque_id, "cheque_no": chq["cheque_no"]}),
                ),
            )
            conn.execute("UPDATE bank_accounts SET current_balance = ? WHERE id = ?", (new_bal, cpa["id"]))
        create_accounting_proposal(
            conn,
            actor=actor,
            journal_code="BANK",
            entry_date=dt_str,
            description=f"Paiement bancaire chèque émis N° {chq['cheque_no']}",
            lines=[
                {"account_code": "511500", "partner_id": chq["partner_id"], "label": f"Chèque émis {chq['cheque_no']}", "debit": amt, "credit": 0.0},
                {"account_code": "512100", "label": f"Débit CPA chèque {chq['cheque_no']}", "debit": 0.0, "credit": amt},
            ],
            source_module="CHEQUES",
            source_id=cheque_id,
            event_type="CHEQUE_PAID",
        )

    out = get_cheque(conn, cheque_id)
    record_audit_event(
        conn,
        user=actor,
        action_type="MODIFICATION",
        module="CHEQUES",
        entity_type="cheques",
        entity_id=chq["cheque_no"],
        before={"status": old_st},
        after={"status": st},
        reason=notes.strip() or f"Transition cycle de vie chèque: {old_st} -> {st}",
    )
    return out


def get_cheque(conn: sqlite3.Connection, cheque_id: int) -> dict:
    row = conn.execute(
        """
        SELECT c.*, i.invoice_no AS related_invoice_no
        FROM cheques c
        LEFT JOIN invoices i ON i.id = c.related_invoice_id
        WHERE c.id = ?
        """,
        (int(cheque_id),),
    ).fetchone()
    if not row:
        raise ValueError("Chèque introuvable.")
    return dict(row)


def list_cheques_and_alerts(
    conn: sqlite3.Connection,
    *,
    month: str | None = None,
    direction: str | None = None,
    status: str | None = None,
    alert_horizon_days: int = 7,
) -> dict:
    clauses = ["1=1"]
    params: list = []
    if month:
        clauses.append("(substr(c.issue_date, 1, 7) = ? OR substr(c.due_date, 1, 7) = ?)")
        params.extend([month[:7], month[:7]])
    if direction:
        clauses.append("c.direction = ?")
        params.append(direction.upper())
    if status:
        clauses.append("c.status = ?")
        params.append(status.upper())

    rows = [
        dict(r)
        for r in conn.execute(
            f"""
            SELECT c.*, i.invoice_no AS related_invoice_no
            FROM cheques c
            LEFT JOIN invoices i ON i.id = c.related_invoice_id
            WHERE {' AND '.join(clauses)}
            ORDER BY c.due_date ASC, c.id DESC
            """,
            params,
        ).fetchall()
    ]

    horizon = (date.today() + timedelta(days=int(alert_horizon_days))).isoformat()
    alerts = [
        dict(r)
        for r in conn.execute(
            """
            SELECT c.*, i.invoice_no AS related_invoice_no
            FROM cheques c
            LEFT JOIN invoices i ON i.id = c.related_invoice_id
            WHERE c.status IN ('RECEIVED', 'ISSUED', 'DEPOSITED', 'PRESENTED')
              AND c.due_date <= ?
            ORDER BY c.due_date ASC
            """,
            (horizon,),
        ).fetchall()
    ]
    return {"rows": rows, "upcoming_due_alerts": alerts}
