# -*- coding: utf-8 -*-
"""
Hotel Conventions & Contracted Tariffs Module for HSE ERP.
Implements two separate but connected categories (no reservation management):
  A. Accommodation Conventions (room types & contracted room rates)
  B. Service Conventions (service description/libellé & contracted service rates)
Tracks partner revenue, contracted rates, and actual invoiced amounts.
"""
from __future__ import annotations

import json
import sqlite3

from security.audit import record_audit_event
from security.rbac import require_permission
from shared.money import round_dzd, today_iso


def create_accommodation_convention(conn: sqlite3.Connection, actor: dict, payload: dict) -> dict:
    require_permission(conn, actor, "CONVENTIONS", "CREATE")
    partner_id = int(payload["partner_id"])
    start_dt = str(payload.get("start_date") or today_iso())[:10]
    end_dt = str(payload.get("end_date") or f"{start_dt[:4]}-12-31")[:10]
    cnt = conn.execute("SELECT COUNT(*) AS c FROM conventions_accommodation").fetchone()["c"]
    c_no = str(payload.get("contract_no") or f"CONV-HEB-{start_dt[:4]}-{int(cnt) + 1:04d}").strip()

    rates = payload.get("room_rates") or []
    if isinstance(rates, str):
        rates = json.loads(rates)
    clean_rates = [
        {"room_type": str(r.get("room_type") or "Single Standard"), "contracted_rate": round_dzd(r.get("contracted_rate") or 0)}
        for r in rates
    ]
    if not clean_rates:
        raise ValueError("Ajoutez au moins un tarif de chambre conventionné.")

    cur = conn.execute(
        """
        INSERT INTO conventions_accommodation (
            contract_no, partner_id, start_date, end_date, room_rates_json,
            conditions, payment_terms, status, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            c_no,
            partner_id,
            start_dt,
            end_dt,
            json.dumps(clean_rates, ensure_ascii=False),
            str(payload.get("conditions") or ""),
            str(payload.get("payment_terms") or "30 jours"),
            str(payload.get("status") or "ACTIVE").upper(),
            int(actor["id"]),
        ),
    )
    cid = int(cur.lastrowid)
    out = get_accommodation_convention(conn, cid)
    record_audit_event(conn, user=actor, action_type="CREATION", module="CONVENTIONS", entity_type="conventions_accommodation", entity_id=c_no, after=out)
    return out


def get_accommodation_convention(conn: sqlite3.Connection, conv_id: int) -> dict:
    row = conn.execute(
        """
        SELECT ca.*, p.legal_name AS partner_name
        FROM conventions_accommodation ca
        JOIN partners p ON p.id = ca.partner_id
        WHERE ca.id = ?
        """,
        (int(conv_id),),
    ).fetchone()
    if not row:
        raise ValueError("Convention d'hébergement introuvable.")
    d = dict(row)
    d["room_rates"] = json.loads(d.get("room_rates_json") or "[]")
    inv_rows = conn.execute(
        """
        SELECT id, invoice_no, issue_date, subtotal_ht, total_ttc, paid_amount, remaining_balance, status
        FROM invoices
        WHERE convention_type = 'ACCOMMODATION' AND convention_id = ? AND doc_type = 'CUSTOMER_INVOICE' AND status != 'CANCELLED'
        ORDER BY issue_date DESC
        """,
        (int(conv_id),),
    ).fetchall()
    d["related_invoices"] = [dict(i) for i in inv_rows]
    d["invoiced_total_ht"] = round_dzd(sum(i["subtotal_ht"] for i in inv_rows))
    d["invoiced_total_ttc"] = round_dzd(sum(i["total_ttc"] for i in inv_rows))
    return d


def create_service_convention(conn: sqlite3.Connection, actor: dict, payload: dict) -> dict:
    require_permission(conn, actor, "CONVENTIONS", "CREATE")
    partner_id = int(payload["partner_id"])
    label = str(payload.get("service_label") or "").strip()
    if not label:
        raise ValueError("Le libellé de la prestation conventionnée est obligatoire.")
    rate = round_dzd(payload.get("contracted_rate") or 0.0)
    if rate <= 0:
        raise ValueError("Le tarif conventionné du service doit être supérieur à zéro.")
    start_dt = str(payload.get("start_date") or today_iso())[:10]
    end_dt = str(payload.get("end_date") or f"{start_dt[:4]}-12-31")[:10]
    cnt = conn.execute("SELECT COUNT(*) AS c FROM conventions_service").fetchone()["c"]
    c_no = str(payload.get("contract_no") or f"CONV-SRV-{start_dt[:4]}-{int(cnt) + 1:04d}").strip()

    cur = conn.execute(
        """
        INSERT INTO conventions_service (
            contract_no, partner_id, service_label, contracted_rate, vat_rate,
            start_date, end_date, conditions, status, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            c_no,
            partner_id,
            label,
            rate,
            float(payload.get("vat_rate") or 19.0),
            start_dt,
            end_dt,
            str(payload.get("conditions") or ""),
            str(payload.get("status") or "ACTIVE").upper(),
            int(actor["id"]),
        ),
    )
    cid = int(cur.lastrowid)
    out = get_service_convention(conn, cid)
    record_audit_event(conn, user=actor, action_type="CREATION", module="CONVENTIONS", entity_type="conventions_service", entity_id=c_no, after=out)
    return out


def get_service_convention(conn: sqlite3.Connection, conv_id: int) -> dict:
    row = conn.execute(
        """
        SELECT cs.*, p.legal_name AS partner_name
        FROM conventions_service cs
        JOIN partners p ON p.id = cs.partner_id
        WHERE cs.id = ?
        """,
        (int(conv_id),),
    ).fetchone()
    if not row:
        raise ValueError("Convention de service introuvable.")
    d = dict(row)
    inv_rows = conn.execute(
        """
        SELECT id, invoice_no, issue_date, subtotal_ht, total_ttc, paid_amount, remaining_balance, status
        FROM invoices
        WHERE convention_type = 'SERVICE' AND convention_id = ? AND doc_type = 'CUSTOMER_INVOICE' AND status != 'CANCELLED'
        ORDER BY issue_date DESC
        """,
        (int(conv_id),),
    ).fetchall()
    d["related_invoices"] = [dict(i) for i in inv_rows]
    d["invoiced_total_ht"] = round_dzd(sum(i["subtotal_ht"] for i in inv_rows))
    d["invoiced_total_ttc"] = round_dzd(sum(i["total_ttc"] for i in inv_rows))
    return d


def get_conventions_overview(conn: sqlite3.Connection) -> dict:
    acc_ids = [r["id"] for r in conn.execute("SELECT id FROM conventions_accommodation ORDER BY id DESC").fetchall()]
    srv_ids = [r["id"] for r in conn.execute("SELECT id FROM conventions_service ORDER BY id DESC").fetchall()]
    accom = [get_accommodation_convention(conn, i) for i in acc_ids]
    services = [get_service_convention(conn, i) for i in srv_ids]

    partner_summary = conn.execute(
        """
        SELECT p.id AS partner_id, p.legal_name AS partner_name,
               COUNT(DISTINCT ca.id) AS accommodation_conventions_count,
               COUNT(DISTINCT cs.id) AS service_conventions_count,
               ROUND(COALESCE(SUM(CASE WHEN i.doc_type = 'CUSTOMER_INVOICE' AND i.status != 'CANCELLED' THEN i.subtotal_ht ELSE 0 END), 0), 2) AS total_invoiced_ht,
               ROUND(COALESCE(SUM(CASE WHEN i.doc_type = 'CUSTOMER_INVOICE' AND i.status != 'CANCELLED' THEN i.total_ttc ELSE 0 END), 0), 2) AS total_invoiced_ttc,
               ROUND(COALESCE(SUM(CASE WHEN i.doc_type = 'CUSTOMER_INVOICE' AND i.status != 'CANCELLED' THEN i.paid_amount ELSE 0 END), 0), 2) AS total_collected_ttc
        FROM partners p
        LEFT JOIN conventions_accommodation ca ON ca.partner_id = p.id
        LEFT JOIN conventions_service cs ON cs.partner_id = p.id
        LEFT JOIN invoices i ON i.partner_id = p.id
        WHERE p.partner_type IN ('CUSTOMER', 'BOTH')
        GROUP BY p.id, p.legal_name
        HAVING accommodation_conventions_count > 0 OR service_conventions_count > 0 OR total_invoiced_ttc > 0
        ORDER BY total_invoiced_ttc DESC
        """
    ).fetchall()

    return {
        "accommodation_conventions": accom,
        "service_conventions": services,
        "partner_revenue_tracking": [dict(r) for r in partner_summary],
    }
