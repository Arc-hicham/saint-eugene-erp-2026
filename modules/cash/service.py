# -*- coding: utf-8 -*-
"""
Central Hotel Cash Management Module (`Caisse Centrale`) with individual cashier identification.
Supports: opening balance, daily receipts, cash expenses, bank deposits, cash withdrawals,
transfers from cash to bank (CPA), closing physical count, theoretical balance, variance
explanations, cashier-level history, daily/monthly reports, and automatic SCF Cash Journal proposals.
"""
from __future__ import annotations

import sqlite3

from modules.accounting.service import create_accounting_proposal
from security.audit import record_audit_event
from security.rbac import require_permission
from shared.money import now_iso, round_dzd, today_iso

INFLOW_TYPES = {"OPENING", "DAILY_RECEIPT", "CASH_WITHDRAWAL"}  # CASH_WITHDRAWAL from bank into cash; or outflow if withdrawal from cash
# Explicit direction mapping for hotel cash register:
OP_DIRECTIONS = {
    "OPENING": "IN",
    "DAILY_RECEIPT": "IN",
    "CASH_EXPENSE": "OUT",
    "BANK_DEPOSIT": "OUT",
    "CASH_WITHDRAWAL": "OUT",
    "CASH_TO_BANK_TRANSFER": "OUT",
    "BDL_CASH_REPAYMENT": "OUT",
}


def get_primary_register(conn: sqlite3.Connection) -> dict:
    row = conn.execute("SELECT * FROM cash_registers WHERE is_active = 1 ORDER BY id ASC LIMIT 1").fetchone()
    if not row:
        raise ValueError("Aucune caisse centrale configurée.")
    return dict(row)


def recompute_register_and_session(conn: sqlite3.Connection, register_id: int, session_id: int | None = None) -> None:
    reg = conn.execute("SELECT * FROM cash_registers WHERE id = ?", (int(register_id),)).fetchone()
    if not reg:
        return
    sums = conn.execute(
        """
        SELECT
            COALESCE(SUM(CASE WHEN direction = 'IN' AND op_type != 'OPENING' THEN amount ELSE 0 END), 0) AS tot_in,
            COALESCE(SUM(CASE WHEN direction = 'OUT' THEN amount ELSE 0 END), 0) AS tot_out
        FROM cash_operations
        WHERE register_id = ?
        """,
        (int(register_id),),
    ).fetchone()
    cur_bal = round_dzd(float(reg["opening_balance"]) + float(sums["tot_in"]) - float(sums["tot_out"]))
    conn.execute("UPDATE cash_registers SET current_balance = ? WHERE id = ?", (cur_bal, int(register_id)))

    if session_id:
        sess = conn.execute("SELECT * FROM cash_sessions WHERE id = ?", (int(session_id),)).fetchone()
        if sess:
            s_ops = conn.execute(
                """
                SELECT
                    COALESCE(SUM(CASE WHEN op_type = 'DAILY_RECEIPT' THEN amount ELSE 0 END), 0) AS rec,
                    COALESCE(SUM(CASE WHEN op_type IN ('CASH_EXPENSE', 'BDL_CASH_REPAYMENT') THEN amount ELSE 0 END), 0) AS exp,
                    COALESCE(SUM(CASE WHEN op_type IN ('BANK_DEPOSIT', 'CASH_TO_BANK_TRANSFER') THEN amount ELSE 0 END), 0) AS dep,
                    COALESCE(SUM(CASE WHEN op_type = 'CASH_WITHDRAWAL' THEN amount ELSE 0 END), 0) AS wdr
                FROM cash_operations
                WHERE session_id = ?
                """,
                (int(session_id),),
            ).fetchone()
            theo = round_dzd(
                float(sess["opening_balance"])
                + float(s_ops["rec"])
                - float(s_ops["exp"])
                - float(s_ops["dep"])
                - float(s_ops["wdr"])
            )
            actual = sess["actual_cash_count"]
            diff = round_dzd(float(actual) - theo) if actual is not None else 0.0
            conn.execute(
                """
                UPDATE cash_sessions SET
                    total_receipts = ?, total_expenses = ?, total_bank_deposits = ?,
                    total_withdrawals = ?, theoretical_closing = ?, cash_difference = ?
                WHERE id = ?
                """,
                (
                    round_dzd(s_ops["rec"]),
                    round_dzd(s_ops["exp"]),
                    round_dzd(s_ops["dep"]),
                    round_dzd(s_ops["wdr"]),
                    theo,
                    diff,
                    int(session_id),
                ),
            )


def open_cash_session(
    conn: sqlite3.Connection,
    actor: dict,
    *,
    session_date: str | None = None,
    opening_balance: float | None = None,
    register_id: int | None = None,
) -> dict:
    require_permission(conn, actor, "CASH", "CREATE")
    reg = dict(conn.execute("SELECT * FROM cash_registers WHERE id = ?", (register_id,)).fetchone()) if register_id else get_primary_register(conn)
    existing_open = conn.execute(
        "SELECT id, session_ref FROM cash_sessions WHERE register_id = ? AND cashier_user_id = ? AND status = 'OPEN'",
        (reg["id"], int(actor["id"])),
    ).fetchone()
    if existing_open:
        return get_cash_session(conn, int(existing_open["id"]))

    s_date = (session_date or today_iso())[:10]
    open_bal = round_dzd(opening_balance if opening_balance is not None else reg["current_balance"])
    cnt = conn.execute("SELECT COUNT(*) AS c FROM cash_sessions").fetchone()["c"]
    s_ref = f"CAISSE-{s_date.replace('-', '')}-{int(cnt) + 1:04d}"
    cashier_name = actor.get("full_name") or actor.get("username")

    cur = conn.execute(
        """
        INSERT INTO cash_sessions (
            session_ref, register_id, cashier_user_id, cashier_name, session_date,
            opening_balance, theoretical_closing, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'OPEN')
        """,
        (s_ref, reg["id"], int(actor["id"]), cashier_name, s_date, open_bal, open_bal),
    )
    sid = int(cur.lastrowid)
    record_audit_event(
        conn,
        user=actor,
        action_type="CREATION",
        module="CASH",
        entity_type="cash_sessions",
        entity_id=s_ref,
        after={"cashier": cashier_name, "opening_balance": open_bal},
        reason="Ouverture de session caisse avec identification caissier",
    )
    return get_cash_session(conn, sid)


def record_cash_operation(
    conn: sqlite3.Connection,
    actor: dict,
    *,
    op_type: str,
    amount: float,
    op_date: str | None = None,
    category: str = "Exploitation Hôtelière",
    description: str = "",
    session_id: int | None = None,
    register_id: int | None = None,
    related_entity_type: str | None = None,
    related_entity_id: str | int | None = None,
    attachment_id: int | None = None,
    emit_accounting_proposal: bool = True,
) -> dict:
    require_permission(conn, actor, "CASH", "CREATE")
    otype = op_type.upper()
    if otype not in OP_DIRECTIONS:
        raise ValueError(f"Type d'opération de caisse invalide: {op_type}")
    amt = round_dzd(amount)
    if amt <= 0:
        raise ValueError("Le montant de l'opération de caisse doit être strictement positif.")

    reg = dict(conn.execute("SELECT * FROM cash_registers WHERE id = ?", (register_id,)).fetchone()) if register_id else get_primary_register(conn)
    if session_id is None:
        open_s = conn.execute(
            "SELECT id FROM cash_sessions WHERE register_id = ? AND status = 'OPEN' ORDER BY id DESC LIMIT 1",
            (reg["id"],),
        ).fetchone()
        session_id = int(open_s["id"]) if open_s else open_cash_session(conn, actor, session_date=op_date, register_id=reg["id"])["id"]

    direction = OP_DIRECTIONS[otype]
    dt_str = (op_date or today_iso())[:10]
    cnt = conn.execute("SELECT COUNT(*) AS c FROM cash_operations").fetchone()["c"]
    op_ref = f"OP-CAI-{dt_str.replace('-', '')}-{int(cnt) + 1:05d}"
    op_name = actor.get("full_name") or actor.get("username")

    cur = conn.execute(
        """
        INSERT INTO cash_operations (
            op_ref, register_id, session_id, op_date, op_type, direction, amount,
            category, operator_id, operator_name, description,
            related_entity_type, related_entity_id, attachment_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            op_ref,
            reg["id"],
            session_id,
            dt_str,
            otype,
            direction,
            amt,
            category,
            int(actor["id"]),
            op_name,
            description or otype,
            related_entity_type,
            str(related_entity_id) if related_entity_id is not None else None,
            attachment_id,
        ),
    )
    op_id = int(cur.lastrowid)
    recompute_register_and_session(conn, reg["id"], session_id)

    # Mirror cash-to-bank deposit/transfer onto CPA current bank account automatically
    if otype in ("BANK_DEPOSIT", "CASH_TO_BANK_TRANSFER"):
        cpa = conn.execute("SELECT id, current_balance FROM bank_accounts WHERE code = 'CPA-COURANT'").fetchone()
        if cpa:
            new_bal = round_dzd(float(cpa["current_balance"]) + amt)
            conn.execute(
                """
                INSERT INTO bank_transactions (
                    tx_ref, bank_account_id, operation_date, value_date, description,
                    debit, credit, running_balance, suggested_class, confirmed_class,
                    reconciliation_status, matched_amount, raw_payload_json
                ) VALUES (?, ?, ?, ?, ?, 0.0, ?, ?, 'OTHER', 'CASH_DEPOSIT', 'MATCHED', ?, ?)
                """,
                (
                    f"DEP-{op_ref}",
                    cpa["id"],
                    dt_str,
                    dt_str,
                    f"Versement espèces Caisse Centrale ({op_ref}) — {description}",
                    amt,
                    new_bal,
                    amt,
                    f'{{"cash_op_ref": "{op_ref}"}}',
                ),
            )
            conn.execute("UPDATE bank_accounts SET current_balance = ? WHERE id = ?", (new_bal, cpa["id"]))

    if emit_accounting_proposal and otype != "OPENING":
        cash_scf = reg.get("scf_account") or "531000"
        if otype == "DAILY_RECEIPT":
            lines = [
                {"account_code": cash_scf, "label": description or f"Recette caisse {op_ref}", "debit": amt, "credit": 0.0},
                {"account_code": "411000", "label": description or f"Encaissement client {op_ref}", "debit": 0.0, "credit": amt},
            ]
        elif otype in ("BANK_DEPOSIT", "CASH_TO_BANK_TRANSFER"):
            lines = [
                {"account_code": "512100", "label": f"Versement espèces CPA {op_ref}", "debit": amt, "credit": 0.0},
                {"account_code": cash_scf, "label": f"Sortie caisse vers CPA {op_ref}", "debit": 0.0, "credit": amt},
            ]
        else:
            lines = [
                {"account_code": "628000", "label": description or f"Dépense espèces {op_ref}", "debit": amt, "credit": 0.0},
                {"account_code": cash_scf, "label": f"Décaissement caisse {op_ref}", "debit": 0.0, "credit": amt},
            ]
        create_accounting_proposal(
            conn,
            actor=actor,
            journal_code="CASH",
            entry_date=dt_str,
            description=f"Caisse ({otype}): {description or op_ref}",
            lines=lines,
            source_module="CASH",
            source_id=op_id,
            event_type=otype,
        )

    record_audit_event(
        conn,
        user=actor,
        action_type="CREATION",
        module="CASH",
        entity_type="cash_operations",
        entity_id=op_ref,
        after={"op_type": otype, "direction": direction, "amount": amt, "operator": op_name},
        reason="Mouvement de caisse enregistré",
    )
    return dict(conn.execute("SELECT * FROM cash_operations WHERE id = ?", (op_id,)).fetchone())


def close_cash_session(
    conn: sqlite3.Connection,
    actor: dict,
    session_id: int,
    *,
    actual_cash_count: float,
    difference_explanation: str = "",
) -> dict:
    require_permission(conn, actor, "CASH", "EDIT")
    recompute_register_and_session(conn, get_primary_register(conn)["id"], session_id)
    sess = get_cash_session(conn, session_id)
    if sess["status"] != "OPEN":
        raise ValueError("Cette session de caisse est déjà clôturée.")
    actual = round_dzd(actual_cash_count)
    diff = round_dzd(actual - float(sess["theoretical_closing"]))
    if abs(diff) >= 0.01 and not (difference_explanation or "").strip():
        raise ValueError(
            f"Écart de caisse détecté ({diff:+.2f} DZD entre comptage physique et solde théorique). Une explication justificative est obligatoire."
        )
    ts = now_iso()
    conn.execute(
        """
        UPDATE cash_sessions SET
            actual_cash_count = ?, cash_difference = ?, difference_explanation = ?,
            status = 'CLOSED', closed_at = ?
        WHERE id = ?
        """,
        (actual, diff, difference_explanation.strip(), ts, int(session_id)),
    )
    record_audit_event(
        conn,
        user=actor,
        action_type="APPROVAL",
        module="CASH",
        entity_type="cash_sessions",
        entity_id=sess["session_ref"],
        before={"status": "OPEN"},
        after={"status": "CLOSED", "theoretical": sess["theoretical_closing"], "actual": actual, "difference": diff},
        reason=difference_explanation.strip() or "Clôture de caisse conforme sans écart",
    )
    return get_cash_session(conn, session_id)


def get_cash_session(conn: sqlite3.Connection, session_id: int) -> dict:
    row = conn.execute("SELECT * FROM cash_sessions WHERE id = ?", (int(session_id),)).fetchone()
    if not row:
        raise ValueError("Session de caisse introuvable.")
    d = dict(row)
    ops = conn.execute("SELECT * FROM cash_operations WHERE session_id = ? ORDER BY id DESC", (int(session_id),)).fetchall()
    d["operations"] = [dict(o) for o in ops]
    return d


def get_cash_overview(
    conn: sqlite3.Connection,
    *,
    date_from: str | None = None,
    date_to: str | None = None,
    cashier_user_id: int | None = None,
) -> dict:
    reg = get_primary_register(conn)
    clauses = ["1=1"]
    params: list = []
    if date_from:
        clauses.append("op_date >= ?")
        params.append(date_from)
    if date_to:
        clauses.append("op_date <= ?")
        params.append(date_to)
    if cashier_user_id:
        clauses.append("operator_id = ?")
        params.append(int(cashier_user_id))
    ops = [
        dict(r)
        for r in conn.execute(
            f"SELECT * FROM cash_operations WHERE {' AND '.join(clauses)} ORDER BY op_date DESC, id DESC",
            params,
        ).fetchall()
    ]
    sessions = [dict(r) for r in conn.execute("SELECT * FROM cash_sessions ORDER BY id DESC LIMIT 100").fetchall()]
    return {"register": reg, "sessions": sessions, "operations": ops}
