# -*- coding: utf-8 -*-
"""
Banking & Intelligent Bank Reconciliation Module for HSE ERP.
- Manages CPA current operating account and separate BDL loan relationship
- Imports bank statements (XLSX, XLS, CSV, PDF) while preserving raw imported records
- Automatically classifies suggested transactions across 10 operational categories
- Performs multi-criteria candidate matching against Invoices, Payments, Cash Deposits,
  CIB Receipts, Cheques, BDL Repayments, and Journal Entries
- NEVER automatically confirms uncertain matches; requires explicit human confirmation
"""
from __future__ import annotations

import hashlib
import json
import sqlite3
from datetime import date

from integrations.bank_statement_parser import classify_bank_transaction, parse_bank_statement
from modules.accounting.service import create_accounting_proposal
from security.audit import record_audit_event
from security.rbac import require_permission
from services.attachment_service import store_attachment
from shared.money import round_dzd, today_iso


def list_bank_accounts(conn: sqlite3.Connection) -> list[dict]:
    return [dict(r) for r in conn.execute("SELECT * FROM bank_accounts ORDER BY id ASC").fetchall()]


def import_bank_statement_file(
    conn: sqlite3.Connection,
    actor: dict,
    *,
    bank_account_id: int,
    filename: str,
    file_bytes: bytes,
) -> dict:
    require_permission(conn, actor, "BANKING", "CREATE")
    acc = conn.execute("SELECT * FROM bank_accounts WHERE id = ?", (int(bank_account_id),)).fetchone()
    if not acc:
        raise ValueError("Compte bancaire introuvable.")

    sha256_hex = hashlib.sha256(file_bytes).hexdigest()
    dup = conn.execute(
        "SELECT import_ref FROM bank_statement_imports WHERE bank_account_id = ? AND file_sha256 = ?",
        (int(bank_account_id), sha256_hex),
    ).fetchone()
    if dup:
        raise ValueError(f"Ce relevé bancaire a déjà été importé ({dup['import_ref']}).")

    fmt, parsed_rows = parse_bank_statement(filename, file_bytes)
    if not parsed_rows:
        raise ValueError("Aucune transaction bancaire trouvée dans le relevé.")

    cnt = conn.execute("SELECT COUNT(*) AS c FROM bank_statement_imports").fetchone()["c"]
    imp_ref = f"REL-{acc['code'][:3]}-{int(cnt) + 1:05d}"
    att = store_attachment(
        conn,
        user=actor,
        entity_type="bank_statement_imports",
        entity_id=imp_ref,
        original_filename=filename,
        content_bytes=file_bytes,
        doc_category="BANK_STATEMENT",
    )

    dates = sorted(r["operation_date"] for r in parsed_rows)
    cur = conn.execute(
        """
        INSERT INTO bank_statement_imports (
            import_ref, bank_account_id, source_format, original_filename,
            file_sha256, attachment_id, period_start, period_end, row_count, imported_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (imp_ref, int(bank_account_id), fmt, filename, sha256_hex, att["id"], dates[0], dates[-1], len(parsed_rows), int(actor["id"])),
    )
    imp_id = int(cur.lastrowid)

    net_delta = 0.0
    for r in parsed_rows:
        conn.execute(
            """
            INSERT INTO bank_transactions (
                tx_ref, bank_account_id, statement_import_id, operation_date, value_date,
                description, debit, credit, running_balance, suggested_class,
                reconciliation_status, matched_amount, raw_payload_json
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'UNMATCHED', 0.0, ?)
            """,
            (
                r["tx_ref"],
                int(bank_account_id),
                imp_id,
                r["operation_date"],
                r["value_date"],
                r["description"],
                r["debit"],
                r["credit"],
                r["running_balance"],
                r["suggested_class"],
                r["raw_payload_json"],
            ),
        )
        net_delta = round_dzd(net_delta + float(r["credit"]) - float(r["debit"]))

    # Update operating bank balance ONLY on current operating accounts (never mix BDL loan into CPA!)
    if acc["account_role"] == "CURRENT_OPERATING":
        last_running = next((r["running_balance"] for r in reversed(parsed_rows) if r["running_balance"] is not None), None)
        new_bal = round_dzd(last_running) if last_running is not None else round_dzd(float(acc["current_balance"]) + net_delta)
        conn.execute("UPDATE bank_accounts SET current_balance = ? WHERE id = ?", (new_bal, int(bank_account_id)))

    record_audit_event(
        conn,
        user=actor,
        action_type="CREATION",
        module="BANKING",
        entity_type="bank_statement_imports",
        entity_id=imp_ref,
        after={"bank_account": acc["code"], "rows_imported": len(parsed_rows), "format": fmt},
        reason="Import de relevé bancaire avec préservation des lignes originales",
    )
    return {"import_id": imp_id, "import_ref": imp_ref, "rows_imported": len(parsed_rows)}


def record_manual_bank_transaction(conn: sqlite3.Connection, actor: dict, payload: dict) -> dict:
    require_permission(conn, actor, "BANKING", "CREATE")
    acc_id = int(payload["bank_account_id"])
    acc = conn.execute("SELECT * FROM bank_accounts WHERE id = ?", (acc_id,)).fetchone()
    if not acc:
        raise ValueError("Compte bancaire introuvable.")
    op_date = str(payload.get("operation_date") or today_iso())[:10]
    desc = str(payload.get("description") or "").strip()
    debit = round_dzd(payload.get("debit") or 0.0)
    credit = round_dzd(payload.get("credit") or 0.0)
    if debit <= 0 and credit <= 0:
        raise ValueError("Saisissez un montant au débit ou au crédit.")
    suggested = str(payload.get("suggested_class") or classify_bank_transaction(desc, debit, credit)).upper()
    tx_ref = str(payload.get("tx_ref") or f"BNK-{op_date.replace('-', '')}-{conn.execute('SELECT COUNT(*) FROM bank_transactions').fetchone()[0] + 1:04d}")

    new_bal = round_dzd(float(acc["current_balance"]) + credit - debit) if acc["account_role"] == "CURRENT_OPERATING" else float(acc["current_balance"])
    cur = conn.execute(
        """
        INSERT INTO bank_transactions (
            tx_ref, bank_account_id, operation_date, value_date, description,
            debit, credit, running_balance, suggested_class, reconciliation_status,
            matched_amount, raw_payload_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'UNMATCHED', 0.0, ?)
        """,
        (tx_ref, acc_id, op_date, str(payload.get("value_date") or op_date)[:10], desc or tx_ref, debit, credit, new_bal, suggested, json.dumps(payload, ensure_ascii=False)),
    )
    tx_id = int(cur.lastrowid)
    if acc["account_role"] == "CURRENT_OPERATING":
        conn.execute("UPDATE bank_accounts SET current_balance = ? WHERE id = ?", (new_bal, acc_id))

    if suggested in ("BANK_COMMISSION", "BANK_CHARGE", "VAT_ON_COMMISSION") and debit > 0:
        debit_acc = "445600" if suggested == "VAT_ON_COMMISSION" else "627000"
        create_accounting_proposal(
            conn,
            actor=actor,
            journal_code="BANK",
            entry_date=op_date,
            description=f"Frais/Commission bancaire {tx_ref}: {desc}",
            lines=[
                {"account_code": debit_acc, "label": desc or suggested, "debit": debit, "credit": 0.0},
                {"account_code": acc["scf_account"], "label": f"Prélèvement {acc['code']}", "debit": 0.0, "credit": debit},
            ],
            source_module="BANKING",
            source_id=tx_id,
            event_type=suggested,
        )

    record_audit_event(conn, user=actor, action_type="CREATION", module="BANKING", entity_type="bank_transactions", entity_id=tx_ref, after={"debit": debit, "credit": credit, "class": suggested})
    return dict(conn.execute("SELECT * FROM bank_transactions WHERE id = ?", (tx_id,)).fetchone())


def _days_apart(d1: str, d2: str) -> int:
    try:
        return abs((date.fromisoformat(d1[:10]) - date.fromisoformat(d2[:10])).days)
    except Exception:
        return 999


def generate_reconciliation_suggestions(conn: sqlite3.Connection, bank_account_id: int | None = None) -> list[dict]:
    """
    Intelligent bank reconciliation engine.
    Compares unmatched/partially matched bank transactions against:
      - Recorded invoices (Customer & Supplier)
      - Invoice payments (Transfers, CIB receipts, Cheques)
      - Cash deposits / Cash-to-bank transfers
      - Cheques
      - BDL repayments
      - SCF Journal entries
    Produces ranked candidate matches with confidence scores (0.0 - 0.99) and reasons.
    NEVER auto-confirms matches!
    """
    clauses = ["reconciliation_status IN ('UNMATCHED', 'PARTIALLY_MATCHED', 'UNIDENTIFIED')"]
    params: list = []
    if bank_account_id:
        clauses.append("bank_account_id = ?")
        params.append(int(bank_account_id))
    txs = [dict(r) for r in conn.execute(f"SELECT * FROM bank_transactions WHERE {' AND '.join(clauses)} ORDER BY operation_date DESC", params).fetchall()]

    invoices = [dict(r) for r in conn.execute("SELECT i.*, p.legal_name AS partner_name FROM invoices i JOIN partners p ON p.id = i.partner_id WHERE i.doc_type != 'PROFORMA' AND i.status != 'CANCELLED'").fetchall()]
    payments = [dict(r) for r in conn.execute("SELECT ip.*, i.invoice_no, i.doc_type FROM invoice_payments ip JOIN invoices i ON i.id = ip.invoice_id").fetchall()]
    cash_deps = [dict(r) for r in conn.execute("SELECT * FROM cash_operations WHERE op_type IN ('BANK_DEPOSIT', 'CASH_TO_BANK_TRANSFER')").fetchall()]
    cheques = [dict(r) for r in conn.execute("SELECT * FROM cheques WHERE status NOT IN ('CANCELLED', 'REJECTED')").fetchall()]

    results: list[dict] = []
    for tx in txs:
        tx_amt = round_dzd((float(tx["credit"]) if float(tx["credit"]) > 0 else float(tx["debit"])) - float(tx["matched_amount"]))
        is_credit = float(tx["credit"]) > 0
        desc_l = (tx["description"] or "").lower()
        ref_l = (tx["tx_ref"] or "").lower()
        candidates: list[dict] = []

        # 1. Match against Invoice Payments (Transfers / CIB)
        for p in payments:
            p_is_in = p["doc_type"] == "CUSTOMER_INVOICE"
            if p_is_in != is_credit:
                continue
            p_amt = round_dzd(p["amount"])
            diff_amt = abs(tx_amt - p_amt)
            days = _days_apart(tx["operation_date"], p["payment_date"])
            if diff_amt <= 1.0 and days <= 14:
                score = 0.78 + (0.12 if (p["payment_ref"].lower() in desc_l or p["invoice_no"].lower() in desc_l) else 0.0) + (0.06 if days <= 2 else 0.0)
                t_type = "CIB_RECEIPT" if p["payment_method"] == "CIB_CARD" else "INVOICE_PAYMENT"
                candidates.append({"target_type": t_type, "target_id": str(p["id"]), "label": f"{p['payment_ref']} ({p['invoice_no']})", "candidate_amount": p_amt, "confidence": round(min(score, 0.98), 2), "reason": f"Montant exact ({p_amt:.2f} DZD), écart {days}j"})

        # 2. Match against Open/Recorded Invoices (including partial payment detection)
        for inv in invoices:
            inv_is_in = inv["doc_type"] == "CUSTOMER_INVOICE"
            if inv_is_in != is_credit:
                continue
            target_amt = round_dzd(inv["remaining_balance"] if inv["remaining_balance"] > 0 else inv["total_ttc"])
            if target_amt <= 0:
                continue
            name_hit = (inv["invoice_no"].lower() in desc_l) or (inv["invoice_no"].lower() in ref_l) or (inv["partner_name"].lower()[:10] in desc_l)
            days = _days_apart(tx["operation_date"], inv["issue_date"])
            if abs(tx_amt - target_amt) <= 1.0 and (days <= 45 or name_hit):
                score = 0.72 + (0.20 if name_hit else 0.0)
                candidates.append({"target_type": "INVOICE", "target_id": str(inv["id"]), "label": f"{inv['invoice_no']} — {inv['partner_name']}", "candidate_amount": target_amt, "confidence": round(min(score, 0.96), 2), "reason": "Correspondance montant facture" + (" + référence tiers/N°" if name_hit else "")})
            elif name_hit and tx_amt < target_amt:
                candidates.append({"target_type": "INVOICE", "target_id": str(inv["id"]), "label": f"{inv['invoice_no']} — {inv['partner_name']} (Partiel)", "candidate_amount": tx_amt, "confidence": 0.74, "reason": f"Règlement partiel détecté sur {inv['invoice_no']} ({tx_amt:.2f} / {target_amt:.2f} DZD)"})

        # 3. Match against Cash Deposits to Bank
        if is_credit:
            for cd in cash_deps:
                cd_amt = round_dzd(cd["amount"])
                days = _days_apart(tx["operation_date"], cd["op_date"])
                if abs(tx_amt - cd_amt) <= 1.0 and days <= 7:
                    candidates.append({"target_type": "CASH_DEPOSIT", "target_id": str(cd["id"]), "label": f"Versement Caisse {cd['op_ref']}", "candidate_amount": cd_amt, "confidence": 0.88, "reason": f"Versement espèces Caisse Centrale ({days}j)"})

        # 4. Match against Cheques
        for chq in cheques:
            chq_is_in = chq["direction"] == "INCOMING"
            if chq_is_in != is_credit:
                continue
            chq_amt = round_dzd(chq["amount"])
            num_hit = chq["cheque_no"].lower() in desc_l or chq["cheque_no"].lower() in ref_l
            if abs(tx_amt - chq_amt) <= 1.0 or num_hit:
                score = 0.93 if (abs(tx_amt - chq_amt) <= 1.0 and num_hit) else 0.76
                candidates.append({"target_type": "CHEQUE", "target_id": str(chq["id"]), "label": f"Chèque N° {chq['cheque_no']} ({chq['issuer_or_beneficiary']})", "candidate_amount": min(tx_amt, chq_amt), "confidence": score, "reason": "Correspondance registre des chèques"})

        candidates.sort(key=lambda x: x["confidence"], reverse=True)
        results.append({**tx, "remaining_to_match": tx_amt, "suggestions": candidates[:5]})
    return results


def confirm_reconciliation_match(
    conn: sqlite3.Connection,
    actor: dict,
    *,
    bank_transaction_id: int,
    target_type: str,
    target_id: str | int,
    matched_amount: float,
    confirmed_class: str | None = None,
    notes: str = "",
) -> dict:
    require_permission(conn, actor, "BANKING", "APPROVE")
    tx = conn.execute("SELECT * FROM bank_transactions WHERE id = ?", (int(bank_transaction_id),)).fetchone()
    if not tx:
        raise ValueError("Transaction bancaire introuvable.")
    tx_total = round_dzd(float(tx["credit"]) if float(tx["credit"]) > 0 else float(tx["debit"]))
    amt = round_dzd(matched_amount)
    if amt <= 0:
        raise ValueError("Montant rapproché invalide.")
    new_matched = round_dzd(float(tx["matched_amount"]) + amt)
    if new_matched > round_dzd(tx_total + 0.01):
        raise ValueError("Le cumul rapproché dépasse le montant de la ligne bancaire.")

    new_status = "MATCHED" if abs(tx_total - new_matched) <= 0.01 else "PARTIALLY_MATCHED"
    cls = (confirmed_class or tx["confirmed_class"] or tx["suggested_class"]).upper()

    conn.execute(
        """
        INSERT INTO bank_reconciliations (
            bank_transaction_id, target_type, target_id, matched_amount,
            confidence_score, match_reason, status, reconciled_by, notes
        ) VALUES (?, ?, ?, ?, 1.0, 'Validation manuelle utilisateur', 'CONFIRMED', ?, ?)
        """,
        (int(bank_transaction_id), target_type.upper(), str(target_id), amt, int(actor["id"]), notes),
    )
    conn.execute(
        "UPDATE bank_transactions SET matched_amount = ?, reconciliation_status = ?, confirmed_class = ? WHERE id = ?",
        (new_matched, new_status, cls, int(bank_transaction_id)),
    )
    record_audit_event(
        conn,
        user=actor,
        action_type="APPROVAL",
        module="BANKING",
        entity_type="bank_transactions",
        entity_id=tx["tx_ref"],
        before={"reconciliation_status": tx["reconciliation_status"], "matched_amount": tx["matched_amount"]},
        after={"reconciliation_status": new_status, "matched_amount": new_matched, "target": f"{target_type}:{target_id}"},
        reason=notes or "Confirmation manuelle de rapprochement bancaire",
    )
    return dict(conn.execute("SELECT * FROM bank_transactions WHERE id = ?", (int(bank_transaction_id),)).fetchone())


def mark_transaction_unidentified(conn: sqlite3.Connection, actor: dict, bank_transaction_id: int, notes: str = "") -> dict:
    require_permission(conn, actor, "BANKING", "EDIT")
    conn.execute("UPDATE bank_transactions SET reconciliation_status = 'UNIDENTIFIED' WHERE id = ?", (int(bank_transaction_id),))
    record_audit_event(
        conn,
        user=actor,
        action_type="MODIFICATION",
        module="BANKING",
        entity_type="bank_transactions",
        entity_id=bank_transaction_id,
        after={"reconciliation_status": "UNIDENTIFIED", "notes": notes},
        reason="Marquage opération bancaire en suspens / non identifiée",
    )
    return dict(conn.execute("SELECT * FROM bank_transactions WHERE id = ?", (int(bank_transaction_id),)).fetchone())


def get_banking_overview(conn: sqlite3.Connection, bank_account_id: int | None = None) -> dict:
    accounts = list_bank_accounts(conn)
    cpa = next((a for a in accounts if a["code"] == "CPA-COURANT"), accounts[0] if accounts else None)
    target_id = int(bank_account_id) if bank_account_id else (int(cpa["id"]) if cpa else 1)

    txs = [
        dict(r)
        for r in conn.execute(
            "SELECT * FROM bank_transactions WHERE bank_account_id = ? ORDER BY operation_date DESC, id DESC",
            (target_id,),
        ).fetchall()
    ]
    history = [
        dict(r)
        for r in conn.execute(
            """
            SELECT br.*, bt.tx_ref, bt.operation_date, bt.description, u.full_name AS reconciled_by_name
            FROM bank_reconciliations br
            JOIN bank_transactions bt ON bt.id = br.bank_transaction_id
            LEFT JOIN users u ON u.id = br.reconciled_by
            WHERE bt.bank_account_id = ?
            ORDER BY br.id DESC
            """,
            (target_id,),
        ).fetchall()
    ]
    counts = {"MATCHED": 0, "PARTIALLY_MATCHED": 0, "UNMATCHED": 0, "UNIDENTIFIED": 0}
    unreconciled_delta = 0.0
    for t in txs:
        counts[t["reconciliation_status"]] = counts.get(t["reconciliation_status"], 0) + 1
        if t["reconciliation_status"] != "MATCHED":
            amt = (float(t["credit"]) if float(t["credit"]) > 0 else float(t["debit"])) - float(t["matched_amount"])
            unreconciled_delta = round_dzd(unreconciled_delta + amt)

    return {
        "accounts": accounts,
        "selected_account_id": target_id,
        "status_counts": counts,
        "bank_difference_unreconciled": unreconciled_delta,
        "transactions": txs,
        "reconciliation_history": history,
    }
