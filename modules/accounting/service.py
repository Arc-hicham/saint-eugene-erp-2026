# -*- coding: utf-8 -*-
"""
Hybrid Algerian SCF General Accounting Module for HSE ERP.
- Customizable SCF Chart of Accounts (Classes 1-7)
- 6 Journals: SALES, PURCHASE, BANK, CASH, PAYROLL, GENERAL
- Automatic accounting proposals from operational events (review, edit, approve -> POSTED)
- Strict double-entry validation (never posts unbalanced entries)
- Duplicate posting prevention via (source_module, source_id, event_type)
- Immutability of posted entries; corrections exclusively via linked Reversal Entries (Extourne)
- General Ledger, Trial/General Balance, VAT & Stamp Duty G50 preparation, Partner balances
- Monthly and Annual Period Locking with authorized reopening & audit trail
"""
from __future__ import annotations

import calendar
import sqlite3
from decimal import Decimal

from security.audit import record_audit_event
from security.rbac import require_permission
from shared.money import month_key, now_iso, round_dzd, to_decimal


def ensure_period_exists_and_open(conn: sqlite3.Connection, entry_date: str) -> str:
    p_key = month_key(entry_date)
    yr, mo = int(p_key[:4]), int(p_key[5:7])
    last_day = calendar.monthrange(yr, mo)[1]
    conn.execute(
        """
        INSERT OR IGNORE INTO accounting_periods (period_key, period_type, start_date, end_date, status)
        VALUES (?, 'MONTHLY', ?, ?, 'OPEN')
        """,
        (p_key, f"{p_key}-01", f"{p_key}-{last_day:02d}"),
    )
    annual_key = p_key[:4]
    conn.execute(
        """
        INSERT OR IGNORE INTO accounting_periods (period_key, period_type, start_date, end_date, status)
        VALUES (?, 'ANNUAL', ?, ?, 'OPEN')
        """,
        (annual_key, f"{annual_key}-01-01", f"{annual_key}-12-31"),
    )
    locked = conn.execute(
        "SELECT period_key FROM accounting_periods WHERE period_key IN (?, ?) AND status = 'LOCKED'",
        (p_key, annual_key),
    ).fetchone()
    if locked:
        raise ValueError(f"La période comptable '{locked['period_key']}' est clôturée/verrouillée. Réouverture autorisée requise.")
    return p_key


def _next_entry_no(conn: sqlite3.Connection, journal_code: str, period_key: str) -> str:
    cnt = conn.execute("SELECT COUNT(*) AS c FROM journal_entries WHERE journal_code = ?", (journal_code,)).fetchone()["c"]
    return f"SCF-{journal_code[:3]}-{period_key.replace('-', '')}-{int(cnt) + 1:05d}"


def _validate_balanced_lines(lines: list[dict]) -> tuple[float, float, list[dict]]:
    if not lines or len(lines) < 2:
        raise ValueError("Une écriture comptable SCF doit comporter au moins 2 lignes.")
    tot_d = Decimal("0.00")
    tot_c = Decimal("0.00")
    cleaned: list[dict] = []
    for idx, ln in enumerate(lines, start=1):
        d = to_decimal(ln.get("debit") or 0)
        c = to_decimal(ln.get("credit") or 0)
        if d < 0 or c < 0:
            raise ValueError("Les montants débit/crédit ne peuvent pas être négatifs.")
        if d == 0 and c == 0:
            continue
        if d > 0 and c > 0:
            raise ValueError(f"Ligne {idx}: une ligne ne peut pas être simultanément débitée et créditée.")
        acc = str(ln.get("account_code") or "").strip()
        if not acc:
            raise ValueError(f"Ligne {idx}: compte SCF manquant.")
        tot_d += d
        tot_c += c
        cleaned.append(
            {
                "line_no": len(cleaned) + 1,
                "account_code": acc,
                "partner_id": ln.get("partner_id"),
                "label": str(ln.get("label") or acc).strip(),
                "debit": float(d),
                "credit": float(c),
            }
        )
    if len(cleaned) < 2:
        raise ValueError("Une écriture comptable SCF valide requiert au moins un débit et un crédit non nuls.")
    if tot_d != tot_c or tot_d <= Decimal("0.00"):
        raise ValueError(f"Écriture déséquilibrée rejetée: Total Débit ({tot_d}) != Total Crédit ({tot_c}).")
    return float(tot_d), float(tot_c), cleaned


def create_accounting_proposal(
    conn: sqlite3.Connection,
    *,
    actor: dict | None,
    journal_code: str,
    entry_date: str,
    description: str,
    lines: list[dict],
    source_module: str | None = None,
    source_id: str | int | None = None,
    event_type: str | None = None,
    auto_post: bool = False,
) -> dict:
    """
    Create a balanced SCF accounting proposal (status='PROPOSAL') or post immediately if requested.
    Prevents duplicate automatic proposals for the same (source_module, source_id, event_type).
    """
    if source_module and source_id is not None and event_type:
        dup = conn.execute(
            "SELECT id, entry_no, status FROM journal_entries WHERE source_module = ? AND source_id = ? AND event_type = ?",
            (source_module, str(source_id), event_type),
        ).fetchone()
        if dup:
            return dict(dup)

    p_key = ensure_period_exists_and_open(conn, entry_date)
    tot_d, tot_c, clean_lines = _validate_balanced_lines(lines)
    for ln in clean_lines:
        exists = conn.execute("SELECT code FROM scf_accounts WHERE code = ? AND is_active = 1", (ln["account_code"],)).fetchone()
        if not exists:
            raise ValueError(f"Compte SCF inconnu ou inactif: {ln['account_code']}")

    j_code = journal_code.upper()
    entry_no = _next_entry_no(conn, j_code, p_key)
    uid = int(actor["id"]) if actor and actor.get("id") else None
    status = "POSTED" if auto_post else "PROPOSAL"
    posted_at = now_iso() if auto_post else None

    cur = conn.execute(
        """
        INSERT INTO journal_entries (
            entry_no, journal_code, entry_date, period_key, description,
            source_module, source_id, event_type, total_debit, total_credit,
            status, created_by, approved_by, posted_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            entry_no,
            j_code,
            entry_date[:10],
            p_key,
            description,
            source_module,
            str(source_id) if source_id is not None else None,
            event_type,
            tot_d,
            tot_c,
            status,
            uid,
            uid if auto_post else None,
            posted_at,
        ),
    )
    entry_id = int(cur.lastrowid)
    for ln in clean_lines:
        conn.execute(
            """
            INSERT INTO journal_lines (entry_id, line_no, account_code, partner_id, label, debit, credit)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (entry_id, ln["line_no"], ln["account_code"], ln["partner_id"], ln["label"], ln["debit"], ln["credit"]),
        )

    record_audit_event(
        conn,
        user=actor,
        action_type="CREATION",
        module="ACCOUNTING",
        entity_type="journal_entries",
        entity_id=entry_no,
        after={"journal": j_code, "debit": tot_d, "credit": tot_c, "status": status},
        reason=f"Génération écriture comptable ({status})",
    )
    return get_journal_entry(conn, entry_id)


def update_proposal_entry(
    conn: sqlite3.Connection,
    actor: dict,
    entry_id: int,
    *,
    entry_date: str,
    description: str,
    lines: list[dict],
) -> dict:
    require_permission(conn, actor, "ACCOUNTING", "EDIT")
    row = conn.execute("SELECT * FROM journal_entries WHERE id = ?", (int(entry_id),)).fetchone()
    if not row:
        raise ValueError("Écriture comptable introuvable.")
    if row["status"] != "PROPOSAL":
        raise ValueError("Les écritures comptables validées (POSTED) ne peuvent jamais être modifiées directement. Utilisez une écriture d'extourne.")

    p_key = ensure_period_exists_and_open(conn, entry_date)
    tot_d, tot_c, clean_lines = _validate_balanced_lines(lines)
    before = get_journal_entry(conn, entry_id)

    conn.execute(
        "UPDATE journal_entries SET entry_date = ?, period_key = ?, description = ?, total_debit = ?, total_credit = ? WHERE id = ?",
        (entry_date[:10], p_key, description, tot_d, tot_c, int(entry_id)),
    )
    conn.execute("DELETE FROM journal_lines WHERE entry_id = ?", (int(entry_id),))
    for ln in clean_lines:
        conn.execute(
            "INSERT INTO journal_lines (entry_id, line_no, account_code, partner_id, label, debit, credit) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (int(entry_id), ln["line_no"], ln["account_code"], ln["partner_id"], ln["label"], ln["debit"], ln["credit"]),
        )
    after = get_journal_entry(conn, entry_id)
    record_audit_event(
        conn,
        user=actor,
        action_type="MODIFICATION",
        module="ACCOUNTING",
        entity_type="journal_entries",
        entity_id=row["entry_no"],
        before=before,
        after=after,
        reason="Révision d'un brouillon/proposition comptable avant validation",
    )
    return after


def approve_and_post_entry(conn: sqlite3.Connection, actor: dict, entry_id: int) -> dict:
    require_permission(conn, actor, "ACCOUNTING", "POST_ACCOUNTING")
    entry = get_journal_entry(conn, entry_id)
    if entry["status"] == "POSTED":
        raise ValueError("Cette écriture est déjà comptabilisée.")
    if entry["status"] == "REVERSED":
        raise ValueError("Cette écriture a été extournée.")
    ensure_period_exists_and_open(conn, entry["entry_date"])
    _validate_balanced_lines(entry["lines"])

    ts = now_iso()
    conn.execute(
        "UPDATE journal_entries SET status = 'POSTED', approved_by = ?, posted_at = ? WHERE id = ?",
        (int(actor["id"]), ts, int(entry_id)),
    )
    record_audit_event(
        conn,
        user=actor,
        action_type="APPROVAL",
        module="ACCOUNTING",
        entity_type="journal_entries",
        entity_id=entry["entry_no"],
        before={"status": "PROPOSAL"},
        after={"status": "POSTED", "posted_at": ts},
        reason="Approbation et comptabilisation définitive SCF",
    )
    return get_journal_entry(conn, entry_id)


def reverse_posted_entry(
    conn: sqlite3.Connection,
    actor: dict,
    entry_id: int,
    *,
    reversal_date: str,
    reason: str,
) -> dict:
    require_permission(conn, actor, "ACCOUNTING", "REVERSE")
    if not (reason or "").strip():
        raise ValueError("Le motif d'extourne comptable est obligatoire.")
    orig = get_journal_entry(conn, entry_id)
    if orig["status"] != "POSTED":
        raise ValueError("Seules les écritures comptabilisées (POSTED) peuvent faire l'objet d'une extourne.")
    if orig.get("reversed_by_entry_id"):
        raise ValueError("Cette écriture a déjà été extournée.")

    p_key = ensure_period_exists_and_open(conn, reversal_date)
    rev_lines = [
        {
            "account_code": ln["account_code"],
            "partner_id": ln["partner_id"],
            "label": f"EXTOURNE {orig['entry_no']} — {ln['label']}",
            "debit": ln["credit"],
            "credit": ln["debit"],
        }
        for ln in orig["lines"]
    ]
    tot_d, tot_c, clean_lines = _validate_balanced_lines(rev_lines)
    rev_no = _next_entry_no(conn, orig["journal_code"], p_key)
    ts = now_iso()

    cur = conn.execute(
        """
        INSERT INTO journal_entries (
            entry_no, journal_code, entry_date, period_key, description,
            source_module, source_id, event_type, total_debit, total_credit,
            status, reversal_of_id, created_by, approved_by, posted_at
        ) VALUES (?, ?, ?, ?, ?, 'ACCOUNTING_REVERSAL', ?, 'REVERSAL', ?, ?, 'POSTED', ?, ?, ?, ?)
        """,
        (
            rev_no,
            orig["journal_code"],
            reversal_date[:10],
            p_key,
            f"Extourne de {orig['entry_no']}: {reason.strip()}",
            str(orig["id"]),
            tot_d,
            tot_c,
            int(orig["id"]),
            int(actor["id"]),
            int(actor["id"]),
            ts,
        ),
    )
    rev_id = int(cur.lastrowid)
    for ln in clean_lines:
        conn.execute(
            "INSERT INTO journal_lines (entry_id, line_no, account_code, partner_id, label, debit, credit) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (rev_id, ln["line_no"], ln["account_code"], ln["partner_id"], ln["label"], ln["debit"], ln["credit"]),
        )
    conn.execute("UPDATE journal_entries SET status = 'REVERSED', reversed_by_entry_id = ? WHERE id = ?", (rev_id, int(orig["id"])))

    record_audit_event(
        conn,
        user=actor,
        action_type="REVERSAL",
        module="ACCOUNTING",
        entity_type="journal_entries",
        entity_id=orig["entry_no"],
        before={"status": "POSTED"},
        after={"status": "REVERSED", "reversal_entry_no": rev_no},
        reason=reason.strip(),
    )
    return get_journal_entry(conn, rev_id)


def get_journal_entry(conn: sqlite3.Connection, entry_id: int) -> dict:
    row = conn.execute("SELECT * FROM journal_entries WHERE id = ?", (int(entry_id),)).fetchone()
    if not row:
        raise ValueError("Écriture comptable introuvable.")
    lines = conn.execute(
        """
        SELECT jl.*, sa.label_fr AS account_label
        FROM journal_lines jl
        LEFT JOIN scf_accounts sa ON sa.code = jl.account_code
        WHERE jl.entry_id = ?
        ORDER BY jl.line_no ASC
        """,
        (int(entry_id),),
    ).fetchall()
    d = dict(row)
    d["lines"] = [dict(l) for l in lines]
    return d


def list_journal_entries(
    conn: sqlite3.Connection,
    *,
    journal_code: str | None = None,
    status: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
) -> list[dict]:
    clauses = ["1=1"]
    params: list = []
    if journal_code:
        clauses.append("journal_code = ?")
        params.append(journal_code.upper())
    if status:
        clauses.append("status = ?")
        params.append(status.upper())
    if date_from:
        clauses.append("entry_date >= ?")
        params.append(date_from)
    if date_to:
        clauses.append("entry_date <= ?")
        params.append(date_to)
    rows = conn.execute(
        f"SELECT * FROM journal_entries WHERE {' AND '.join(clauses)} ORDER BY entry_date DESC, id DESC",
        params,
    ).fetchall()
    return [get_journal_entry(conn, r["id"]) for r in rows]


def get_general_ledger(
    conn: sqlite3.Connection,
    *,
    account_code: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
) -> list[dict]:
    clauses = ["je.status IN ('POSTED', 'REVERSED')"]
    params: list = []
    if account_code:
        clauses.append("jl.account_code = ?")
        params.append(account_code)
    if date_from:
        clauses.append("je.entry_date >= ?")
        params.append(date_from)
    if date_to:
        clauses.append("je.entry_date <= ?")
        params.append(date_to)
    rows = conn.execute(
        f"""
        SELECT je.entry_no, je.journal_code, je.entry_date, jl.account_code, sa.label_fr AS account_label,
               jl.label, jl.debit, jl.credit, p.legal_name AS partner_name
        FROM journal_lines jl
        JOIN journal_entries je ON je.id = jl.entry_id
        JOIN scf_accounts sa ON sa.code = jl.account_code
        LEFT JOIN partners p ON p.id = jl.partner_id
        WHERE {' AND '.join(clauses)}
        ORDER BY jl.account_code ASC, je.entry_date ASC, je.id ASC
        """,
        params,
    ).fetchall()
    running: dict[str, Decimal] = {}
    result: list[dict] = []
    for r in rows:
        d = dict(r)
        acc = d["account_code"]
        running[acc] = running.get(acc, Decimal("0.00")) + to_decimal(d["debit"]) - to_decimal(d["credit"])
        d["running_balance"] = float(running[acc])
        result.append(d)
    return result


def get_trial_balance(conn: sqlite3.Connection, *, date_from: str | None = None, date_to: str | None = None) -> dict:
    clauses = ["je.status IN ('POSTED', 'REVERSED')"]
    params: list = []
    if date_from:
        clauses.append("je.entry_date >= ?")
        params.append(date_from)
    if date_to:
        clauses.append("je.entry_date <= ?")
        params.append(date_to)
    rows = conn.execute(
        f"""
        SELECT sa.code, sa.label_fr, sa.scf_class, sa.account_type,
               ROUND(COALESCE(SUM(jl.debit), 0), 2) AS total_debit,
               ROUND(COALESCE(SUM(jl.credit), 0), 2) AS total_credit
        FROM scf_accounts sa
        JOIN journal_lines jl ON jl.account_code = sa.code
        JOIN journal_entries je ON je.id = jl.entry_id
        WHERE {' AND '.join(clauses)}
        GROUP BY sa.code, sa.label_fr, sa.scf_class, sa.account_type
        ORDER BY sa.code ASC
        """,
        params,
    ).fetchall()
    accounts = []
    sum_d = Decimal("0.00")
    sum_c = Decimal("0.00")
    for r in rows:
        td = to_decimal(r["total_debit"])
        tc = to_decimal(r["total_credit"])
        net = td - tc
        sum_d += td
        sum_c += tc
        accounts.append(
            {
                "code": r["code"],
                "label_fr": r["label_fr"],
                "scf_class": r["scf_class"],
                "account_type": r["account_type"],
                "total_debit": float(td),
                "total_credit": float(tc),
                "debit_balance": float(net) if net > 0 else 0.0,
                "credit_balance": float(-net) if net < 0 else 0.0,
            }
        )
    return {
        "accounts": accounts,
        "total_debit": float(sum_d),
        "total_credit": float(sum_c),
        "is_balanced": sum_d == sum_c,
    }


def get_g50_preparation(conn: sqlite3.Connection, period_month: str, prior_vat_credit: float = 0.0) -> dict:
    p = period_month[:7]
    sales = conn.execute(
        """
        SELECT COALESCE(SUM(subtotal_ht), 0) AS ca_ht,
               COALESCE(SUM(vat_amount), 0) AS vat_collected,
               COALESCE(SUM(stamp_duty), 0) AS stamp_duty,
               COALESCE(SUM(tourist_tax), 0) AS tourist_tax
        FROM invoices
        WHERE doc_type = 'CUSTOMER_INVOICE'
          AND status NOT IN ('DRAFT', 'CANCELLED')
          AND substr(issue_date, 1, 7) = ?
        """,
        (p,),
    ).fetchone()
    sup_vat = conn.execute(
        """
        SELECT COALESCE(SUM(vat_amount), 0) AS v
        FROM invoices
        WHERE doc_type = 'SUPPLIER_INVOICE'
          AND status NOT IN ('DRAFT', 'CANCELLED')
          AND substr(issue_date, 1, 7) = ?
        """,
        (p,),
    ).fetchone()["v"]
    exp_vat = conn.execute(
        """
        SELECT COALESCE(SUM(vat_amount), 0) AS v
        FROM expenses
        WHERE status != 'CANCELLED'
          AND substr(expense_date, 1, 7) = ?
        """,
        (p,),
    ).fetchone()["v"]
    irg_sal = conn.execute(
        """
        SELECT COALESCE(SUM(irg_amount), 0) AS irg
        FROM payslips
        WHERE validation_status = 'VALIDATED' AND period_month = ?
        """,
        (p,),
    ).fetchone()["irg"]

    vat_col = round_dzd(sales["vat_collected"])
    vat_ded = round_dzd(float(sup_vat) + float(exp_vat) + float(prior_vat_credit or 0))
    vat_payable = round_dzd(max(0.0, vat_col - vat_ded))
    vat_credit_next = round_dzd(max(0.0, vat_ded - vat_col))
    stamp = round_dzd(sales["stamp_duty"])
    t_tax = round_dzd(sales["tourist_tax"])
    irg = round_dzd(irg_sal)
    total_g50 = round_dzd(vat_payable + stamp + t_tax + irg)

    return {
        "period_month": p,
        "turnover_ht": round_dzd(sales["ca_ht"]),
        "vat_collected": vat_col,
        "vat_deductible_purchases": round_dzd(sup_vat),
        "vat_deductible_expenses": round_dzd(exp_vat),
        "prior_vat_credit": round_dzd(prior_vat_credit),
        "total_vat_deductible": vat_ded,
        "net_vat_payable": vat_payable,
        "vat_credit_carried_forward": vat_credit_next,
        "stamp_duty_collected": stamp,
        "tourist_tax_collected": t_tax,
        "payroll_irg_withheld": irg,
        "total_g50_payable": total_g50,
    }


def lock_accounting_period(conn: sqlite3.Connection, actor: dict, period_key: str) -> dict:
    require_permission(conn, actor, "ACCOUNTING", "LOCK_PERIOD")
    ensure_period_exists_and_open(conn, f"{period_key}-01" if len(period_key) == 7 else f"{period_key}-01-01")
    ts = now_iso()
    conn.execute(
        "UPDATE accounting_periods SET status = 'LOCKED', locked_by = ?, locked_at = ? WHERE period_key = ?",
        (int(actor["id"]), ts, period_key),
    )
    record_audit_event(
        conn,
        user=actor,
        action_type="PERIOD_LOCK",
        module="ACCOUNTING",
        entity_type="accounting_periods",
        entity_id=period_key,
        after={"status": "LOCKED", "locked_at": ts},
        reason=f"Clôture et verrouillage de la période comptable {period_key}",
    )
    return dict(conn.execute("SELECT * FROM accounting_periods WHERE period_key = ?", (period_key,)).fetchone())


def reopen_accounting_period(conn: sqlite3.Connection, actor: dict, period_key: str, reason: str) -> dict:
    require_permission(conn, actor, "ACCOUNTING", "LOCK_PERIOD")
    if normalize_role_check := (actor.get("role") != "ADMINISTRATEUR"):
        raise PermissionError("Seul un Administrateur est habilité à rouvrir une période comptable clôturée.")
    if not (reason or "").strip():
        raise ValueError("Un motif officiel est obligatoire pour rouvrir une période clôturée.")
    conn.execute(
        "UPDATE accounting_periods SET status = 'OPEN', reopened_by = ?, reopen_reason = ? WHERE period_key = ?",
        (int(actor["id"]), reason.strip(), period_key),
    )
    record_audit_event(
        conn,
        user=actor,
        action_type="MODIFICATION",
        module="ACCOUNTING",
        entity_type="accounting_periods",
        entity_id=period_key,
        before={"status": "LOCKED"},
        after={"status": "OPEN"},
        reason=reason.strip(),
    )
    return dict(conn.execute("SELECT * FROM accounting_periods WHERE period_key = ?", (period_key,)).fetchone())


def list_scf_accounts(conn: sqlite3.Connection) -> list[dict]:
    return [dict(r) for r in conn.execute("SELECT * FROM scf_accounts ORDER BY code ASC").fetchall()]


def upsert_scf_account(
    conn: sqlite3.Connection,
    actor: dict,
    *,
    code: str,
    label_fr: str,
    label_ar: str = "",
    label_en: str = "",
    scf_class: int,
    account_type: str,
) -> dict:
    require_permission(conn, actor, "ACCOUNTING", "EDIT")
    c = code.strip()
    if not c.isdigit() or not (1 <= int(scf_class) <= 7):
        raise ValueError("Code compte SCF invalide.")
    conn.execute(
        """
        INSERT INTO scf_accounts (code, label_fr, label_ar, label_en, scf_class, account_type, is_custom, is_active)
        VALUES (?, ?, ?, ?, ?, ?, 1, 1)
        ON CONFLICT(code) DO UPDATE SET
            label_fr = excluded.label_fr,
            label_ar = excluded.label_ar,
            label_en = excluded.label_en,
            account_type = excluded.account_type
        """,
        (c, label_fr.strip(), (label_ar or label_fr).strip(), (label_en or label_fr).strip(), int(scf_class), account_type.upper()),
    )
    record_audit_event(
        conn,
        user=actor,
        action_type="MODIFICATION",
        module="ACCOUNTING",
        entity_type="scf_accounts",
        entity_id=c,
        after={"code": c, "label_fr": label_fr},
        reason="Configuration du plan comptable SCF",
    )
    return dict(conn.execute("SELECT * FROM scf_accounts WHERE code = ?", (c,)).fetchone())
