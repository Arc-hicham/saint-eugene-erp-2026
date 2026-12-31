# -*- coding: utf-8 -*-
"""
Invoices, Proforma Invoices, Multi-Payments, OCR Document Scan & Expense Management Module.
- Supports Customer Invoices, Proforma Invoices, Supplier Invoices, and Operating Expenses
- Supports document scanning / OCR extraction with mandatory manual verification
- Supports multiple partial payments with different payment methods on a single invoice
- Supports configurable expense categories (add, edit, soft-deactivate without breaking history)
- Provides supplier-level, category-level, and monthly expense analytics
- Generates automatic Algerian SCF accounting proposals
"""
from __future__ import annotations

import json
import sqlite3

from integrations.document_ocr import extract_invoice_fields_from_document
from modules.accounting.service import create_accounting_proposal
from modules.cash.service import record_cash_operation
from security.audit import record_audit_event
from security.rbac import require_permission
from services.attachment_service import list_attachments, store_attachment
from shared.money import amount_in_words_dzd, compute_stamp_duty_dz, compute_tourist_tax_dz, now_iso, round_dzd, today_iso


# -----------------------------------------------------------------------------
# PARTNERS & CONFIGURABLE EXPENSE CATEGORIES / PAYMENT METHODS
# -----------------------------------------------------------------------------
def list_partners(conn: sqlite3.Connection, partner_type: str | None = None) -> list[dict]:
    if partner_type:
        rows = conn.execute(
            "SELECT * FROM partners WHERE partner_type IN (?, 'BOTH') ORDER BY legal_name ASC",
            (partner_type.upper(),),
        ).fetchall()
    else:
        rows = conn.execute("SELECT * FROM partners ORDER BY legal_name ASC").fetchall()
    return [dict(r) for r in rows]


def upsert_partner(conn: sqlite3.Connection, actor: dict, payload: dict) -> dict:
    require_permission(conn, actor, "INVOICES", "CREATE")
    pid = payload.get("id")
    ptype = str(payload.get("partner_type") or "CUSTOMER").upper()
    name = str(payload.get("legal_name") or "").strip()
    if not name:
        raise ValueError("Raison sociale / nom du tiers obligatoire.")

    if pid:
        before = dict(conn.execute("SELECT * FROM partners WHERE id = ?", (int(pid),)).fetchone() or {})
        conn.execute(
            """
            UPDATE partners SET
                partner_type = ?, category = ?, legal_name = ?, nif = ?, nis = ?, rc = ?, ai = ?,
                rib = ?, phone = ?, email = ?, address = ?, payment_terms_days = ?, is_active = ?
            WHERE id = ?
            """,
            (
                ptype,
                str(payload.get("category") or "CORPORATE").upper(),
                name,
                str(payload.get("nif") or ""),
                str(payload.get("nis") or ""),
                str(payload.get("rc") or ""),
                str(payload.get("ai") or ""),
                str(payload.get("rib") or ""),
                str(payload.get("phone") or ""),
                str(payload.get("email") or ""),
                str(payload.get("address") or ""),
                int(payload.get("payment_terms_days") or 30),
                1 if payload.get("is_active", True) else 0,
                int(pid),
            ),
        )
        out = dict(conn.execute("SELECT * FROM partners WHERE id = ?", (int(pid),)).fetchone())
        record_audit_event(conn, user=actor, action_type="MODIFICATION", module="INVOICES", entity_type="partners", entity_id=pid, before=before, after=out)
        return out

    cnt = conn.execute("SELECT COUNT(*) AS c FROM partners").fetchone()["c"]
    prefix = "FRN" if ptype == "SUPPLIER" else "CLI"
    code = str(payload.get("partner_code") or f"{prefix}-{int(cnt) + 1:04d}")
    cur = conn.execute(
        """
        INSERT INTO partners (
            partner_code, partner_type, category, legal_name, nif, nis, rc, ai,
            rib, phone, email, address, payment_terms_days, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
        """,
        (
            code,
            ptype,
            str(payload.get("category") or ("SUPPLIER" if ptype == "SUPPLIER" else "CORPORATE")).upper(),
            name,
            str(payload.get("nif") or ""),
            str(payload.get("nis") or ""),
            str(payload.get("rc") or ""),
            str(payload.get("ai") or ""),
            str(payload.get("rib") or ""),
            str(payload.get("phone") or ""),
            str(payload.get("email") or ""),
            str(payload.get("address") or ""),
            int(payload.get("payment_terms_days") or 30),
        ),
    )
    out = dict(conn.execute("SELECT * FROM partners WHERE id = ?", (int(cur.lastrowid),)).fetchone())
    record_audit_event(conn, user=actor, action_type="CREATION", module="INVOICES", entity_type="partners", entity_id=out["id"], after=out)
    return out


def list_expense_categories(conn: sqlite3.Connection, active_only: bool = False) -> list[dict]:
    sql = "SELECT * FROM expense_categories WHERE is_active = 1 ORDER BY id ASC" if active_only else "SELECT * FROM expense_categories ORDER BY id ASC"
    return [dict(r) for r in conn.execute(sql).fetchall()]


def upsert_expense_category(conn: sqlite3.Connection, actor: dict, payload: dict) -> dict:
    """Add, edit, or deactivate an expense category without deleting or breaking historical records."""
    require_permission(conn, actor, "EXPENSES", "EDIT")
    cid = payload.get("id")
    name_fr = str(payload.get("name_fr") or "").strip()
    if not name_fr:
        raise ValueError("Libellé de la catégorie de dépense requis.")
    scf_acc = str(payload.get("scf_account") or "628000").strip()

    if cid:
        before = dict(conn.execute("SELECT * FROM expense_categories WHERE id = ?", (int(cid),)).fetchone() or {})
        conn.execute(
            """
            UPDATE expense_categories SET
                name_fr = ?, name_ar = ?, name_en = ?, scf_account = ?, is_active = ?
            WHERE id = ?
            """,
            (
                name_fr,
                str(payload.get("name_ar") or name_fr),
                str(payload.get("name_en") or name_fr),
                scf_acc,
                1 if payload.get("is_active", True) else 0,
                int(cid),
            ),
        )
        out = dict(conn.execute("SELECT * FROM expense_categories WHERE id = ?", (int(cid),)).fetchone())
        record_audit_event(
            conn,
            user=actor,
            action_type="MODIFICATION",
            module="EXPENSES",
            entity_type="expense_categories",
            entity_id=cid,
            before=before,
            after=out,
            reason="Mise à jour / activation / désactivation de catégorie de charge",
        )
        return out

    code = str(payload.get("code") or name_fr.upper().replace(" ", "_")[:24])
    cur = conn.execute(
        """
        INSERT INTO expense_categories (code, name_fr, name_ar, name_en, scf_account, is_active, is_system)
        VALUES (?, ?, ?, ?, ?, 1, 0)
        """,
        (code, name_fr, str(payload.get("name_ar") or name_fr), str(payload.get("name_en") or name_fr), scf_acc),
    )
    out = dict(conn.execute("SELECT * FROM expense_categories WHERE id = ?", (int(cur.lastrowid),)).fetchone())
    record_audit_event(conn, user=actor, action_type="CREATION", module="EXPENSES", entity_type="expense_categories", entity_id=out["id"], after=out)
    return out


def list_payment_methods(conn: sqlite3.Connection) -> list[dict]:
    return [dict(r) for r in conn.execute("SELECT * FROM payment_methods_config WHERE is_active = 1 ORDER BY code ASC").fetchall()]


def upsert_payment_method(conn: sqlite3.Connection, actor: dict, payload: dict) -> dict:
    require_permission(conn, actor, "SETTINGS", "EDIT")
    code = str(payload.get("code") or "").strip().upper().replace(" ", "_")
    name_fr = str(payload.get("name_fr") or code).strip()
    if not code:
        raise ValueError("Code moyen de paiement requis.")
    conn.execute(
        """
        INSERT INTO payment_methods_config (code, name_fr, name_ar, name_en, scf_account, is_active)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(code) DO UPDATE SET
            name_fr = excluded.name_fr, name_ar = excluded.name_ar, name_en = excluded.name_en,
            scf_account = excluded.scf_account, is_active = excluded.is_active
        """,
        (
            code,
            name_fr,
            str(payload.get("name_ar") or name_fr),
            str(payload.get("name_en") or name_fr),
            str(payload.get("scf_account") or "512100"),
            1 if payload.get("is_active", True) else 0,
        ),
    )
    return dict(conn.execute("SELECT * FROM payment_methods_config WHERE code = ?", (code,)).fetchone())


# -----------------------------------------------------------------------------
# DOCUMENT SCANNING & OCR EXTRACTION
# -----------------------------------------------------------------------------
def scan_and_stage_invoice_document(
    conn: sqlite3.Connection,
    actor: dict,
    *,
    filename: str,
    file_bytes: bytes,
) -> dict:
    require_permission(conn, actor, "INVOICES", "CREATE")
    ocr_result = extract_invoice_fields_from_document(filename, file_bytes)
    att = store_attachment(
        conn,
        user=actor,
        entity_type="ocr_staging",
        entity_id="DRAFT",
        original_filename=filename,
        content_bytes=file_bytes,
        doc_category="SCANNED_INVOICE",
        ocr_extracted_json=json.dumps(ocr_result, ensure_ascii=False),
    )
    nif = ocr_result["extracted"].get("supplier_nif")
    matched_partner = None
    if nif:
        prow = conn.execute("SELECT id, legal_name FROM partners WHERE nif = ?", (nif,)).fetchone()
        if prow:
            matched_partner = dict(prow)
    return {"attachment": att, "ocr": ocr_result, "matched_partner": matched_partner}


# -----------------------------------------------------------------------------
# INVOICES (CUSTOMER, PROFORMA, SUPPLIER) & MULTI-PAYMENTS
# -----------------------------------------------------------------------------
def _compute_invoice_totals(conn: sqlite3.Connection, doc_type: str, lines: list[dict], payment_method_expected: str, apply_tourist_tax: bool = True) -> tuple[dict, list[dict]]:
    cfg = dict(conn.execute("SELECT * FROM hotel_settings WHERE id = 1").fetchone() or {})
    ts_rate = float(cfg.get("tourist_tax_rate") or 500.0)
    stamp_enabled = bool(cfg.get("stamp_duty_enabled", 1))
    stamp_cap = float(cfg.get("stamp_duty_cap") or 10000.0)

    if not lines:
        raise ValueError("La facture doit contenir au moins une ligne de prestation ou d'achat.")

    tot_ht = 0.0
    tot_vat = 0.0
    tot_ts = 0.0
    computed_lines: list[dict] = []
    for idx, ln in enumerate(lines, start=1):
        cat = str(ln.get("item_category") or ("EXPENSE" if doc_type == "SUPPLIER_INVOICE" else "ACCOMMODATION")).upper()
        qty = max(0.01, float(ln.get("quantity") or 1.0))
        nights = max(1.0, float(ln.get("nights_or_units") or 1.0))
        persons = max(0, int(ln.get("persons") or 1))
        unit_ht = round_dzd(ln.get("unit_price") or 0.0)
        default_vat = float(cfg.get("vat_accommodation") or 9.0) if cat == "ACCOMMODATION" else float(cfg.get("vat_standard") or 19.0)
        vat_rate = float(ln["vat_rate"]) if ln.get("vat_rate") not in (None, "") else default_vat

        line_ht = round_dzd(unit_ht * qty * nights)
        line_vat = round_dzd(line_ht * (vat_rate / 100.0))
        is_hotel_accom = (doc_type in ("CUSTOMER_INVOICE", "PROFORMA")) and cat == "ACCOMMODATION" and apply_tourist_tax
        ts = compute_tourist_tax_dz(is_hotel_accom, persons, int(nights), ts_rate)
        line_ttc = round_dzd(line_ht + line_vat + ts)

        tot_ht = round_dzd(tot_ht + line_ht)
        tot_vat = round_dzd(tot_vat + line_vat)
        tot_ts = round_dzd(tot_ts + ts)
        computed_lines.append(
            {
                "line_no": idx,
                "item_category": cat,
                "room_or_service_code": str(ln.get("room_or_service_code") or ""),
                "description": str(ln.get("description") or cat),
                "quantity": qty,
                "nights_or_units": nights,
                "persons": persons,
                "unit_price": unit_ht,
                "vat_rate": vat_rate,
                "line_ht": line_ht,
                "line_vat": line_vat,
                "tourist_tax": ts,
                "line_ttc": line_ttc,
                "room_observation": str(ln.get("room_observation") or ""),
            }
        )

    pre_stamp_ttc = round_dzd(tot_ht + tot_vat + tot_ts)
    stamp = compute_stamp_duty_dz(pre_stamp_ttc, payment_method_expected, enabled=stamp_enabled, cap=stamp_cap) if doc_type in ("CUSTOMER_INVOICE", "PROFORMA") else 0.0
    total_ttc = round_dzd(pre_stamp_ttc + stamp)
    totals = {
        "subtotal_ht": tot_ht,
        "vat_amount": tot_vat,
        "tourist_tax": tot_ts,
        "stamp_duty": stamp,
        "total_ttc": total_ttc,
        "amount_in_words": amount_in_words_dzd(total_ttc),
    }
    return totals, computed_lines


def _next_invoice_no(conn: sqlite3.Connection, doc_type: str, issue_date: str) -> str:
    yr = (issue_date or today_iso())[:4]
    prefix = {"CUSTOMER_INVOICE": "FAC-CLI", "PROFORMA": "PRO", "SUPPLIER_INVOICE": "FAC-FRN"}[doc_type]
    cnt = conn.execute("SELECT COUNT(*) AS c FROM invoices WHERE doc_type = ?", (doc_type,)).fetchone()["c"]
    return f"{prefix}-{yr}-{int(cnt) + 1:05d}"


def create_invoice(conn: sqlite3.Connection, actor: dict, payload: dict) -> dict:
    require_permission(conn, actor, "INVOICES", "CREATE")
    dtype = str(payload.get("doc_type") or "CUSTOMER_INVOICE").upper()
    if dtype not in ("CUSTOMER_INVOICE", "PROFORMA", "SUPPLIER_INVOICE"):
        raise ValueError(f"Type de facture invalide: {dtype}")
    partner_id = int(payload["partner_id"])
    issue_date = str(payload.get("issue_date") or today_iso())[:10]
    due_date = str(payload.get("due_date") or issue_date)[:10]
    pm_expected = str(payload.get("payment_method_expected") or "BANK_TRANSFER").upper()
    apply_ts = bool(payload.get("apply_tourist_tax", True))

    totals, clean_lines = _compute_invoice_totals(conn, dtype, payload.get("lines") or [], pm_expected, apply_tourist_tax=apply_ts)
    inv_no = str(payload.get("invoice_no") or "").strip() or _next_invoice_no(conn, dtype, issue_date)

    default_status = "NON_VALIDATED" if dtype == "PROFORMA" else str(payload.get("status") or "VALIDATED").upper()
    cur = conn.execute(
        """
        INSERT INTO invoices (
            invoice_no, external_ref, doc_type, partner_id, convention_type, convention_id,
            expense_category_id, issue_date, due_date, payment_method_expected,
            subtotal_ht, vat_amount, tourist_tax, stamp_duty, total_ttc,
            paid_amount, remaining_balance, amount_in_words, status,
            ocr_source_attachment_id, notes, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0.0, ?, ?, ?, ?, ?, ?)
        """,
        (
            inv_no,
            str(payload.get("external_ref") or ""),
            dtype,
            partner_id,
            payload.get("convention_type"),
            payload.get("convention_id"),
            payload.get("expense_category_id"),
            issue_date,
            due_date,
            pm_expected,
            totals["subtotal_ht"],
            totals["vat_amount"],
            totals["tourist_tax"],
            totals["stamp_duty"],
            totals["total_ttc"],
            totals["total_ttc"],
            totals["amount_in_words"],
            default_status,
            payload.get("ocr_source_attachment_id"),
            str(payload.get("notes") or ""),
            int(actor["id"]),
        ),
    )
    inv_id = int(cur.lastrowid)
    for ln in clean_lines:
        conn.execute(
            """
            INSERT INTO invoice_lines (
                invoice_id, line_no, item_category, room_or_service_code, description,
                quantity, nights_or_units, persons, unit_price, vat_rate,
                line_ht, line_vat, tourist_tax, line_ttc, room_observation
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                inv_id,
                ln["line_no"],
                ln["item_category"],
                ln["room_or_service_code"],
                ln["description"],
                ln["quantity"],
                ln["nights_or_units"],
                ln["persons"],
                ln["unit_price"],
                ln["vat_rate"],
                ln["line_ht"],
                ln["line_vat"],
                ln["tourist_tax"],
                ln["line_ttc"],
                ln["room_observation"],
            ),
        )

    if payload.get("ocr_source_attachment_id"):
        conn.execute(
            "UPDATE attachments SET entity_type = 'invoices', entity_id = ? WHERE id = ?",
            (str(inv_id), int(payload["ocr_source_attachment_id"])),
        )

    # Automatic SCF Accounting Proposal for validated Customer or Supplier invoices (never for Proforma!)
    if dtype == "CUSTOMER_INVOICE" and default_status == "VALIDATED" and totals["total_ttc"] > 0:
        heb_ht = round_dzd(sum(l["line_ht"] for l in clean_lines if l["item_category"] == "ACCOMMODATION"))
        srv_ht = round_dzd(totals["subtotal_ht"] - heb_ht)
        scf_lines = [{"account_code": "411000", "partner_id": partner_id, "label": f"Facture client {inv_no}", "debit": totals["total_ttc"], "credit": 0.0}]
        if heb_ht > 0:
            scf_lines.append({"account_code": "706100", "label": f"Hébergement {inv_no}", "debit": 0.0, "credit": heb_ht})
        if srv_ht > 0:
            scf_lines.append({"account_code": "706200", "label": f"Restauration & Services {inv_no}", "debit": 0.0, "credit": srv_ht})
        if totals["vat_amount"] > 0:
            scf_lines.append({"account_code": "445700", "label": f"TVA collectée {inv_no}", "debit": 0.0, "credit": totals["vat_amount"]})
        if totals["tourist_tax"] > 0:
            scf_lines.append({"account_code": "447200", "label": f"Taxe de séjour {inv_no}", "debit": 0.0, "credit": totals["tourist_tax"]})
        if totals["stamp_duty"] > 0:
            scf_lines.append({"account_code": "447100", "label": f"Droit de timbre {inv_no}", "debit": 0.0, "credit": totals["stamp_duty"]})
        create_accounting_proposal(
            conn,
            actor=actor,
            journal_code="SALES",
            entry_date=issue_date,
            description=f"Facture de vente {inv_no}",
            lines=scf_lines,
            source_module="INVOICES",
            source_id=inv_id,
            event_type="CUSTOMER_INVOICE_VALIDATED",
        )
    elif dtype == "SUPPLIER_INVOICE" and default_status == "VALIDATED" and totals["total_ttc"] > 0:
        exp_scf = "601100"
        if payload.get("expense_category_id"):
            crow = conn.execute("SELECT scf_account FROM expense_categories WHERE id = ?", (int(payload["expense_category_id"]),)).fetchone()
            if crow:
                exp_scf = crow["scf_account"]
        scf_lines = [{"account_code": exp_scf, "label": f"Achat/Charge {inv_no}", "debit": totals["subtotal_ht"], "credit": 0.0}]
        if totals["vat_amount"] > 0:
            scf_lines.append({"account_code": "445600", "label": f"TVA déductible {inv_no}", "debit": totals["vat_amount"], "credit": 0.0})
        scf_lines.append({"account_code": "401000", "partner_id": partner_id, "label": f"Fournisseur {inv_no}", "debit": 0.0, "credit": totals["total_ttc"]})
        create_accounting_proposal(
            conn,
            actor=actor,
            journal_code="PURCHASE",
            entry_date=issue_date,
            description=f"Facture fournisseur {inv_no}",
            lines=scf_lines,
            source_module="INVOICES",
            source_id=inv_id,
            event_type="SUPPLIER_INVOICE_VALIDATED",
        )

    out = get_invoice(conn, inv_id)
    record_audit_event(
        conn,
        user=actor,
        action_type="CREATION",
        module="INVOICES",
        entity_type="invoices",
        entity_id=inv_no,
        after={"doc_type": dtype, "total_ttc": totals["total_ttc"], "status": default_status},
        reason=f"Création {dtype}",
    )
    return out


def update_proforma_status(conn: sqlite3.Connection, actor: dict, invoice_id: int, new_status: str) -> dict:
    require_permission(conn, actor, "INVOICES", "EDIT")
    inv = get_invoice(conn, invoice_id)
    if inv["doc_type"] != "PROFORMA":
        raise ValueError("Seul le statut d'une Facture Pro Forma peut être basculé manuellement ici.")
    st = new_status.upper()
    if st not in ("VALIDATED", "NON_VALIDATED", "CANCELLED"):
        raise ValueError("Statut Pro Forma invalide (VALIDATED ou NON_VALIDATED attendu).")
    conn.execute("UPDATE invoices SET status = ?, updated_at = ? WHERE id = ?", (st, now_iso(), int(invoice_id)))
    record_audit_event(
        conn,
        user=actor,
        action_type="MODIFICATION",
        module="INVOICES",
        entity_type="invoices",
        entity_id=inv["invoice_no"],
        before={"status": inv["status"]},
        after={"status": st},
        reason="Modification manuelle du statut Pro Forma",
    )
    return get_invoice(conn, invoice_id)


def convert_proforma_to_customer_invoice(conn: sqlite3.Connection, actor: dict, proforma_id: int) -> dict:
    require_permission(conn, actor, "INVOICES", "CREATE")
    pro = get_invoice(conn, proforma_id)
    if pro["doc_type"] != "PROFORMA":
        raise ValueError("Ce document n'est pas une Facture Pro Forma.")
    return create_invoice(
        conn,
        actor,
        {
            "doc_type": "CUSTOMER_INVOICE",
            "partner_id": pro["partner_id"],
            "convention_type": pro["convention_type"],
            "convention_id": pro["convention_id"],
            "issue_date": today_iso(),
            "due_date": pro["due_date"],
            "payment_method_expected": pro["payment_method_expected"],
            "external_ref": pro["invoice_no"],
            "notes": f"Convertie depuis Pro Forma {pro['invoice_no']}. {pro.get('notes') or ''}".strip(),
            "lines": pro["lines"],
        },
    )


def record_invoice_payment(
    conn: sqlite3.Connection,
    actor: dict,
    invoice_id: int,
    *,
    amount: float,
    payment_method: str,
    payment_date: str | None = None,
    cheque_payload: dict | None = None,
    voucher_attachment_id: int | None = None,
    notes: str = "",
) -> dict:
    """
    Record a full or partial payment against a Customer or Supplier invoice.
    Supports multiple payments with different payment methods on the same invoice!
    Updates paid_amount, remaining_balance, invoice status, cash/bank/cheque ledgers,
    and creates the corresponding SCF accounting proposal.
    """
    require_permission(conn, actor, "INVOICES", "CREATE")
    inv = get_invoice(conn, invoice_id)
    if inv["doc_type"] == "PROFORMA":
        raise ValueError("Une Facture Pro Forma ne peut pas être encaissée directement; convertissez-la d'abord en Facture Client.")
    if inv["status"] == "CANCELLED":
        raise ValueError("Impossible d'enregistrer un règlement sur une facture annulée.")

    amt = round_dzd(amount)
    if amt <= 0:
        raise ValueError("Le montant du règlement doit être supérieur à zéro.")
    if amt > round_dzd(inv["remaining_balance"] + 0.01):
        raise ValueError(f"Le montant ({amt:.2f} DZD) dépasse le solde restant dû ({inv['remaining_balance']:.2f} DZD).")

    pm = payment_method.strip().upper()
    pm_row = conn.execute("SELECT * FROM payment_methods_config WHERE code = ?", (pm,)).fetchone()
    if not pm_row:
        raise ValueError(f"Moyen de paiement inconnu: {pm}")

    p_date = (payment_date or today_iso())[:10]
    cnt = conn.execute("SELECT COUNT(*) AS c FROM invoice_payments").fetchone()["c"]
    pay_ref = f"REG-{p_date.replace('-', '')}-{int(cnt) + 1:05d}"
    is_customer = inv["doc_type"] == "CUSTOMER_INVOICE"

    cash_op_id = None
    bank_tx_id = None
    cheque_id = None

    if pm == "CASH":
        cop = record_cash_operation(
            conn,
            actor,
            op_type="DAILY_RECEIPT" if is_customer else "CASH_EXPENSE",
            amount=amt,
            op_date=p_date,
            category="Encaissement Client" if is_customer else "Règlement Fournisseur",
            description=f"{pay_ref} / {inv['invoice_no']}",
            related_entity_type="invoices",
            related_entity_id=inv["id"],
            attachment_id=voucher_attachment_id,
            emit_accounting_proposal=False,
        )
        cash_op_id = cop["id"]
    elif pm == "CHEQUE":
        chq_data = cheque_payload or {}
        chq_no = str(chq_data.get("cheque_no") or f"CHQ-{pay_ref}").strip()
        cur_c = conn.execute(
            """
            INSERT INTO cheques (
                cheque_no, direction, bank_name, issuer_or_beneficiary, partner_id,
                amount, issue_date, due_date, related_invoice_id, image_attachment_id,
                status, notes, created_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                chq_no,
                "INCOMING" if is_customer else "OUTGOING",
                str(chq_data.get("bank_name") or "CPA"),
                inv["partner_name"],
                inv["partner_id"],
                amt,
                p_date,
                str(chq_data.get("due_date") or p_date)[:10],
                inv["id"],
                voucher_attachment_id,
                "RECEIVED" if is_customer else "ISSUED",
                notes,
                int(actor["id"]),
            ),
        )
        cheque_id = int(cur_c.lastrowid)
    elif pm in ("BANK_TRANSFER", "CIB_CARD") or pm_row["scf_account"].startswith("512"):
        cpa = conn.execute("SELECT id, current_balance FROM bank_accounts WHERE code = 'CPA-COURANT'").fetchone()
        if cpa:
            debit = 0.0 if is_customer else amt
            credit = amt if is_customer else 0.0
            new_bal = round_dzd(float(cpa["current_balance"]) + credit - debit)
            tx_cls = ("TPE_CIB_RECEIPT" if pm == "CIB_CARD" else "CUSTOMER_TRANSFER") if is_customer else "SUPPLIER_TRANSFER"
            cur_b = conn.execute(
                """
                INSERT INTO bank_transactions (
                    tx_ref, bank_account_id, operation_date, value_date, description,
                    debit, credit, running_balance, suggested_class, confirmed_class,
                    reconciliation_status, matched_amount, raw_payload_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'MATCHED', ?, ?)
                """,
                (
                    pay_ref,
                    cpa["id"],
                    p_date,
                    p_date,
                    f"Règlement {inv['invoice_no']} ({pm}) — {inv['partner_name']}",
                    debit,
                    credit,
                    new_bal,
                    tx_cls,
                    tx_cls,
                    amt,
                    json.dumps({"payment_ref": pay_ref, "invoice_no": inv["invoice_no"]}, ensure_ascii=False),
                ),
            )
            bank_tx_id = int(cur_b.lastrowid)
            conn.execute("UPDATE bank_accounts SET current_balance = ? WHERE id = ?", (new_bal, cpa["id"]))

    cur_p = conn.execute(
        """
        INSERT INTO invoice_payments (
            payment_ref, invoice_id, payment_date, amount, payment_method,
            cash_operation_id, bank_transaction_id, cheque_id, voucher_attachment_id,
            recorded_by, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (pay_ref, inv["id"], p_date, amt, pm, cash_op_id, bank_tx_id, cheque_id, voucher_attachment_id, int(actor["id"]), notes),
    )
    payment_id = int(cur_p.lastrowid)
    if cheque_id:
        conn.execute("UPDATE cheques SET related_payment_id = ? WHERE id = ?", (payment_id, cheque_id))

    tot_paid = round_dzd(
        conn.execute("SELECT COALESCE(SUM(amount), 0) AS s FROM invoice_payments WHERE invoice_id = ?", (inv["id"],)).fetchone()["s"]
    )
    rem = round_dzd(max(0.0, float(inv["total_ttc"]) - tot_paid))
    new_status = "PAID" if rem <= 0.009 else "PARTIALLY_PAID"
    conn.execute(
        "UPDATE invoices SET paid_amount = ?, remaining_balance = ?, status = ?, updated_at = ? WHERE id = ?",
        (tot_paid, rem, new_status, now_iso(), inv["id"]),
    )

    # Emit SCF Treasury/Payment Proposal
    treasury_scf = pm_row["scf_account"] if is_customer or pm != "CHEQUE" else "511500"
    j_code = "CASH" if pm == "CASH" else "BANK"
    if is_customer:
        scf_lines = [
            {"account_code": treasury_scf, "label": f"Encaissement {pay_ref} ({pm})", "debit": amt, "credit": 0.0},
            {"account_code": "411000", "partner_id": inv["partner_id"], "label": f"Client {inv['invoice_no']}", "debit": 0.0, "credit": amt},
        ]
    else:
        scf_lines = [
            {"account_code": "401000", "partner_id": inv["partner_id"], "label": f"Règlement fournisseur {inv['invoice_no']}", "debit": amt, "credit": 0.0},
            {"account_code": treasury_scf, "label": f"Décaissement {pay_ref} ({pm})", "debit": 0.0, "credit": amt},
        ]
    create_accounting_proposal(
        conn,
        actor=actor,
        journal_code=j_code,
        entry_date=p_date,
        description=f"Règlement {pay_ref} sur facture {inv['invoice_no']} ({pm})",
        lines=scf_lines,
        source_module="INVOICE_PAYMENTS",
        source_id=payment_id,
        event_type="PAYMENT_RECORDED",
    )

    record_audit_event(
        conn,
        user=actor,
        action_type="CREATION",
        module="INVOICES",
        entity_type="invoice_payments",
        entity_id=pay_ref,
        after={"invoice_no": inv["invoice_no"], "amount": amt, "method": pm, "remaining_balance": rem, "new_status": new_status},
        reason="Enregistrement d'un règlement sur facture",
    )
    return get_invoice(conn, invoice_id)


def get_invoice(conn: sqlite3.Connection, invoice_id: int) -> dict:
    row = conn.execute(
        """
        SELECT i.*, p.legal_name AS partner_name, p.nif AS partner_nif, p.rc AS partner_rc,
               p.address AS partner_address, ec.name_fr AS expense_category_name
        FROM invoices i
        JOIN partners p ON p.id = i.partner_id
        LEFT JOIN expense_categories ec ON ec.id = i.expense_category_id
        WHERE i.id = ?
        """,
        (int(invoice_id),),
    ).fetchone()
    if not row:
        raise ValueError("Facture introuvable.")
    d = dict(row)
    d["lines"] = [dict(l) for l in conn.execute("SELECT * FROM invoice_lines WHERE invoice_id = ? ORDER BY line_no ASC", (int(invoice_id),)).fetchall()]
    d["payments"] = [dict(p) for p in conn.execute("SELECT * FROM invoice_payments WHERE invoice_id = ? ORDER BY payment_date ASC, id ASC", (int(invoice_id),)).fetchall()]
    d["attachments"] = list_attachments(conn, "invoices", invoice_id)
    return d


def list_invoices(
    conn: sqlite3.Connection,
    *,
    doc_type: str | None = None,
    status: str | None = None,
    partner_id: int | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    search: str | None = None,
) -> list[dict]:
    clauses = ["1=1"]
    params: list = []
    if doc_type:
        clauses.append("i.doc_type = ?")
        params.append(doc_type.upper())
    if status:
        clauses.append("i.status = ?")
        params.append(status.upper())
    if partner_id:
        clauses.append("i.partner_id = ?")
        params.append(int(partner_id))
    if date_from:
        clauses.append("i.issue_date >= ?")
        params.append(date_from)
    if date_to:
        clauses.append("i.issue_date <= ?")
        params.append(date_to)
    if search:
        clauses.append("(i.invoice_no LIKE ? OR p.legal_name LIKE ? OR i.external_ref LIKE ?)")
        q = f"%{search}%"
        params.extend([q, q, q])
    rows = conn.execute(
        f"""
        SELECT i.*, p.legal_name AS partner_name, ec.name_fr AS expense_category_name
        FROM invoices i
        JOIN partners p ON p.id = i.partner_id
        LEFT JOIN expense_categories ec ON ec.id = i.expense_category_id
        WHERE {' AND '.join(clauses)}
        ORDER BY i.issue_date DESC, i.id DESC
        """,
        params,
    ).fetchall()
    return [dict(r) for r in rows]


# -----------------------------------------------------------------------------
# DIRECT EXPENSES & ANALYTICS (SUPPLIER / CATEGORY / MONTHLY)
# -----------------------------------------------------------------------------
def create_expense(conn: sqlite3.Connection, actor: dict, payload: dict) -> dict:
    require_permission(conn, actor, "EXPENSES", "CREATE")
    cat_id = int(payload["category_id"])
    cat = conn.execute("SELECT * FROM expense_categories WHERE id = ?", (cat_id,)).fetchone()
    if not cat:
        raise ValueError("Catégorie de dépense introuvable.")
    if not cat["is_active"]:
        raise ValueError("Cette catégorie de dépense est désactivée pour les nouvelles saisies.")

    exp_date = str(payload.get("expense_date") or today_iso())[:10]
    ht = round_dzd(payload.get("amount_ht") or 0.0)
    if ht <= 0:
        raise ValueError("Le montant HT de la dépense doit être strictement positif.")
    vat_rate = float(payload.get("vat_rate") if payload.get("vat_rate") not in (None, "") else 19.0)
    vat_amt = round_dzd(ht * (vat_rate / 100.0))
    pm = str(payload.get("payment_method") or "CASH").upper()
    ttc = round_dzd(ht + vat_amt)
    pay_now = bool(payload.get("pay_immediately", True))
    paid = ttc if pay_now else 0.0
    rem = round_dzd(ttc - paid)
    st = "PAID" if pay_now else "VALIDATED"

    cnt = conn.execute("SELECT COUNT(*) AS c FROM expenses").fetchone()["c"]
    exp_ref = f"CHG-{exp_date[:4]}-{int(cnt) + 1:05d}"
    desc = str(payload.get("description") or cat["name_fr"]).strip()
    sup_id = int(payload["supplier_id"]) if payload.get("supplier_id") else None

    cur = conn.execute(
        """
        INSERT INTO expenses (
            expense_ref, expense_date, category_id, supplier_id, description,
            amount_ht, vat_rate, vat_amount, stamp_duty, amount_ttc,
            paid_amount, remaining_balance, payment_method, status, attachment_id, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0.0, ?, ?, ?, ?, ?, ?, ?)
        """,
        (exp_ref, exp_date, cat_id, sup_id, desc, ht, vat_rate, vat_amt, ttc, paid, rem, pm, st, payload.get("attachment_id"), int(actor["id"])),
    )
    exp_id = int(cur.lastrowid)

    if pay_now and pm == "CASH":
        record_cash_operation(
            conn,
            actor,
            op_type="CASH_EXPENSE",
            amount=ttc,
            op_date=exp_date,
            category=cat["name_fr"],
            description=f"{exp_ref} — {desc}",
            related_entity_type="expenses",
            related_entity_id=exp_id,
            attachment_id=payload.get("attachment_id"),
            emit_accounting_proposal=False,
        )

    scf_lines = [{"account_code": cat["scf_account"], "label": f"{exp_ref} — {desc}", "debit": ht, "credit": 0.0}]
    if vat_amt > 0:
        scf_lines.append({"account_code": "445600", "label": f"TVA déductible {exp_ref}", "debit": vat_amt, "credit": 0.0})
    credit_acc = "531000" if (pay_now and pm == "CASH") else ("512100" if pay_now else "401000")
    scf_lines.append({"account_code": credit_acc, "partner_id": sup_id, "label": f"Règlement/Dette {exp_ref}", "debit": 0.0, "credit": ttc})
    create_accounting_proposal(
        conn,
        actor=actor,
        journal_code="CASH" if (pay_now and pm == "CASH") else "PURCHASE",
        entry_date=exp_date,
        description=f"Charge d'exploitation {exp_ref}: {desc}",
        lines=scf_lines,
        source_module="EXPENSES",
        source_id=exp_id,
        event_type="EXPENSE_RECORDED",
    )

    out = dict(conn.execute("SELECT * FROM expenses WHERE id = ?", (exp_id,)).fetchone())
    record_audit_event(conn, user=actor, action_type="CREATION", module="EXPENSES", entity_type="expenses", entity_id=exp_ref, after=out)
    return out


def get_expense_analytics(conn: sqlite3.Connection, *, date_from: str | None = None, date_to: str | None = None) -> dict:
    e_cond = ["e.status != 'CANCELLED'"]
    i_cond = ["i.doc_type = 'SUPPLIER_INVOICE'", "i.status NOT IN ('DRAFT', 'CANCELLED')"]
    e_params: list = []
    i_params: list = []
    if date_from:
        e_cond.append("e.expense_date >= ?")
        e_params.append(date_from)
        i_cond.append("i.issue_date >= ?")
        i_params.append(date_from)
    if date_to:
        e_cond.append("e.expense_date <= ?")
        e_params.append(date_to)
        i_cond.append("i.issue_date <= ?")
        i_params.append(date_to)

    by_category = conn.execute(
        f"""
        SELECT cat_code, cat_name, ROUND(SUM(ht), 2) AS total_ht, ROUND(SUM(ttc), 2) AS total_ttc
        FROM (
            SELECT ec.code AS cat_code, ec.name_fr AS cat_name, e.amount_ht AS ht, e.amount_ttc AS ttc
            FROM expenses e JOIN expense_categories ec ON ec.id = e.category_id
            WHERE {' AND '.join(e_cond)}
            UNION ALL
            SELECT COALESCE(ec.code, 'OTHER_EXPENSES') AS cat_code, COALESCE(ec.name_fr, 'Autres achats') AS cat_name,
                   i.subtotal_ht AS ht, i.total_ttc AS ttc
            FROM invoices i LEFT JOIN expense_categories ec ON ec.id = i.expense_category_id
            WHERE {' AND '.join(i_cond)}
        )
        GROUP BY cat_code, cat_name
        ORDER BY total_ttc DESC
        """,
        e_params + i_params,
    ).fetchall()

    by_supplier = conn.execute(
        f"""
        SELECT supplier_name, ROUND(SUM(ht), 2) AS total_ht, ROUND(SUM(ttc), 2) AS total_ttc, COUNT(*) AS doc_count
        FROM (
            SELECT COALESCE(p.legal_name, 'Dépenses Directes Sans Fournisseur') AS supplier_name, e.amount_ht AS ht, e.amount_ttc AS ttc
            FROM expenses e LEFT JOIN partners p ON p.id = e.supplier_id
            WHERE {' AND '.join(e_cond)}
            UNION ALL
            SELECT p.legal_name AS supplier_name, i.subtotal_ht AS ht, i.total_ttc AS ttc
            FROM invoices i JOIN partners p ON p.id = i.partner_id
            WHERE {' AND '.join(i_cond)}
        )
        GROUP BY supplier_name
        ORDER BY total_ttc DESC
        """,
        e_params + i_params,
    ).fetchall()

    by_month = conn.execute(
        f"""
        SELECT ym AS month, ROUND(SUM(ht), 2) AS total_ht, ROUND(SUM(ttc), 2) AS total_ttc
        FROM (
            SELECT substr(e.expense_date, 1, 7) AS ym, e.amount_ht AS ht, e.amount_ttc AS ttc
            FROM expenses e WHERE {' AND '.join(e_cond)}
            UNION ALL
            SELECT substr(i.issue_date, 1, 7) AS ym, i.subtotal_ht AS ht, i.total_ttc AS ttc
            FROM invoices i WHERE {' AND '.join(i_cond)}
        )
        GROUP BY ym
        ORDER BY ym DESC
        """,
        e_params + i_params,
    ).fetchall()

    expenses_list = conn.execute(
        f"""
        SELECT e.*, ec.name_fr AS category_name, p.legal_name AS supplier_name
        FROM expenses e
        JOIN expense_categories ec ON ec.id = e.category_id
        LEFT JOIN partners p ON p.id = e.supplier_id
        WHERE {' AND '.join(e_cond)}
        ORDER BY e.expense_date DESC, e.id DESC
        """,
        e_params,
    ).fetchall()

    return {
        "by_category": [dict(r) for r in by_category],
        "by_supplier": [dict(r) for r in by_supplier],
        "by_month": [dict(r) for r in by_month],
        "expenses": [dict(r) for r in expenses_list],
    }
