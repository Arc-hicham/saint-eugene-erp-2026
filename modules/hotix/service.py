# -*- coding: utf-8 -*-
"""Hotix HNG Import domain module."""
from __future__ import annotations

import hashlib
import json
import sqlite3

from integrations.hotix_parser import normalize_hotix_row, parse_hotix_file
from modules.accounting.service import create_accounting_proposal
from security.audit import record_audit_event
from security.rbac import require_permission
from services.attachment_service import store_attachment
from shared.money import now_iso, round_dzd


def stage_hotix_file_import(
    conn: sqlite3.Connection,
    actor: dict,
    *,
    filename: str,
    file_bytes: bytes,
    period_granularity: str,
    notes: str = "",
) -> dict:
    require_permission(conn, actor, "HOTIX", "CREATE")
    gran = period_granularity.upper()
    if gran not in ("DAILY", "MONTHLY", "ANNUAL"):
        raise ValueError("Granularité Hotix invalide (DAILY, MONTHLY ou ANNUAL requis).")

    sha256_hex = hashlib.sha256(file_bytes).hexdigest()
    dup_file = conn.execute(
        "SELECT import_ref FROM hotix_imports WHERE file_sha256 = ? AND status = 'CONFIRMED'",
        (sha256_hex,),
    ).fetchone()
    if dup_file:
        raise ValueError(f"Doublon détecté: ce fichier Hotix a déjà été importé et confirmé ({dup_file['import_ref']}).")

    source_type, rows = parse_hotix_file(filename, file_bytes, gran)
    if not rows:
        raise ValueError("Aucune donnée financière Hotix exploitable détectée dans le fichier.")

    # Check period-level duplicates before staging preview
    for r in rows:
        existing_period = conn.execute(
            "SELECT id, period_key FROM hotix_reports WHERE period_granularity = ? AND period_key = ?",
            (gran, r["period_key"]),
        ).fetchone()
        r["duplicate_exists"] = bool(existing_period)

    cnt = conn.execute("SELECT COUNT(*) AS c FROM hotix_imports").fetchone()["c"]
    imp_ref = f"HTX-{gran[:3]}-{int(cnt) + 1:05d}"

    att = store_attachment(
        conn,
        user=actor,
        entity_type="hotix_imports",
        entity_id=imp_ref,
        original_filename=filename,
        content_bytes=file_bytes,
        doc_category="HOTIX_ORIGINAL_REPORT",
    )

    dates = sorted(r["report_date"] for r in rows)
    cur = conn.execute(
        """
        INSERT INTO hotix_imports (
            import_ref, source_type, period_granularity, period_start, period_end,
            original_filename, file_sha256, attachment_id, staging_payload_json,
            status, imported_by, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PREVIEW', ?, ?)
        """,
        (
            imp_ref,
            source_type,
            gran,
            dates[0],
            dates[-1],
            filename,
            sha256_hex,
            att["id"],
            json.dumps(rows, ensure_ascii=False),
            int(actor["id"]),
            notes,
        ),
    )
    imp_id = int(cur.lastrowid)
    record_audit_event(
        conn,
        user=actor,
        action_type="CREATION",
        module="HOTIX",
        entity_type="hotix_imports",
        entity_id=imp_ref,
        after={"granularity": gran, "rows": len(rows), "status": "PREVIEW"},
        reason="Prévisualisation et archivage d'un rapport Hotix HNG",
    )
    return get_hotix_import(conn, imp_id)


def confirm_hotix_import(
    conn: sqlite3.Connection,
    actor: dict,
    import_id: int,
    *,
    corrected_rows: list[dict] | None = None,
) -> dict:
    require_permission(conn, actor, "HOTIX", "EDIT")
    imp = get_hotix_import(conn, import_id)
    if imp["status"] == "CONFIRMED":
        raise ValueError("Cet import Hotix est déjà confirmé.")
    gran = imp["period_granularity"]
    rows_to_save = [normalize_hotix_row(r, gran) for r in (corrected_rows if corrected_rows is not None else imp["staging_rows"])]
    if not rows_to_save:
        raise ValueError("Aucune ligne Hotix à confirmer.")

    for r in rows_to_save:
        dup = conn.execute(
            "SELECT id FROM hotix_reports WHERE period_granularity = ? AND period_key = ?",
            (gran, r["period_key"]),
        ).fetchone()
        if dup:
            raise ValueError(f"Doublon rejeté: la période {gran} '{r['period_key']}' existe déjà dans HSE ERP.")

    for r in rows_to_save:
        cur = conn.execute(
            """
            INSERT INTO hotix_reports (
                import_id, period_granularity, report_date, period_key,
                accommodation_revenue_ht, restaurant_revenue_ht, other_services_revenue_ht,
                total_revenue_ht, reported_taxes, tourist_tax, total_revenue_ttc,
                occupied_rooms, available_rooms, occupancy_rate,
                cash_collections, cib_card_collections, transfer_collections, cheque_collections,
                total_collections, outstanding_balance, notes
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                int(import_id),
                gran,
                r["report_date"],
                r["period_key"],
                r["accommodation_revenue_ht"],
                r["restaurant_revenue_ht"],
                r["other_services_revenue_ht"],
                r["total_revenue_ht"],
                r["reported_taxes"],
                r["tourist_tax"],
                r["total_revenue_ttc"],
                r["occupied_rooms"],
                r["available_rooms"],
                r["occupancy_rate"],
                r["cash_collections"],
                r["cib_card_collections"],
                r["transfer_collections"],
                r["cheque_collections"],
                r["total_collections"],
                r["outstanding_balance"],
                r.get("notes", ""),
            ),
        )
        rep_id = int(cur.lastrowid)
        # Generate automatic SCF Sales proposal ONLY for DAILY reports (never double-post monthly/annual summaries!)
        if gran == "DAILY" and r["total_revenue_ttc"] > 0:
            lines = [{"account_code": "411000", "label": f"CA Hotix {r['period_key']}", "debit": r["total_revenue_ttc"], "credit": 0.0}]
            if r["accommodation_revenue_ht"] > 0:
                lines.append({"account_code": "706100", "label": "CA Hébergement Hotix", "debit": 0.0, "credit": r["accommodation_revenue_ht"]})
            if r["restaurant_revenue_ht"] > 0:
                lines.append({"account_code": "706200", "label": "CA Restauration Hotix", "debit": 0.0, "credit": r["restaurant_revenue_ht"]})
            rem_ht = round_dzd(r["total_revenue_ht"] - r["accommodation_revenue_ht"] - r["restaurant_revenue_ht"])
            if rem_ht > 0:
                lines.append({"account_code": "706800", "label": "Autres Prestations Hotix", "debit": 0.0, "credit": rem_ht})
            if r["reported_taxes"] > 0:
                lines.append({"account_code": "445700", "label": "TVA Collectée Hotix", "debit": 0.0, "credit": r["reported_taxes"]})
            if r["tourist_tax"] > 0:
                lines.append({"account_code": "447200", "label": "Taxe de Séjour Hotix", "debit": 0.0, "credit": r["tourist_tax"]})
            create_accounting_proposal(
                conn,
                actor=actor,
                journal_code="SALES",
                entry_date=r["report_date"],
                description=f"Rapport journalier Hotix HNG ({r['period_key']})",
                lines=lines,
                source_module="HOTIX",
                source_id=rep_id,
                event_type="DAILY_REVENUE",
            )

    ts = now_iso()
    conn.execute(
        "UPDATE hotix_imports SET status = 'CONFIRMED', confirmed_at = ?, staging_payload_json = ? WHERE id = ?",
        (ts, json.dumps(rows_to_save, ensure_ascii=False), int(import_id)),
    )
    record_audit_event(
        conn,
        user=actor,
        action_type="APPROVAL",
        module="HOTIX",
        entity_type="hotix_imports",
        entity_id=imp["import_ref"],
        before={"status": "PREVIEW"},
        after={"status": "CONFIRMED", "confirmed_rows": len(rows_to_save)},
        reason="Validation définitive de l'import Hotix HNG après vérification",
    )
    return get_hotix_import(conn, import_id)


def create_manual_hotix_report(conn: sqlite3.Connection, actor: dict, payload: dict) -> dict:
    require_permission(conn, actor, "HOTIX", "CREATE")
    gran = str(payload.get("period_granularity") or "DAILY").upper()
    norm = normalize_hotix_row(payload, gran)
    dup = conn.execute(
        "SELECT id FROM hotix_reports WHERE period_granularity = ? AND period_key = ?",
        (gran, norm["period_key"]),
    ).fetchone()
    if dup:
        raise ValueError(f"Doublon rejeté: un rapport Hotix {gran} existe déjà pour '{norm['period_key']}'.")

    cnt = conn.execute("SELECT COUNT(*) AS c FROM hotix_imports").fetchone()["c"]
    imp_ref = f"HTX-MAN-{int(cnt) + 1:05d}"
    cur = conn.execute(
        """
        INSERT INTO hotix_imports (
            import_ref, source_type, period_granularity, period_start, period_end,
            staging_payload_json, status, imported_by, notes
        ) VALUES (?, 'MANUAL', ?, ?, ?, ?, 'PREVIEW', ?, ?)
        """,
        (
            imp_ref,
            gran,
            norm["report_date"],
            norm["report_date"],
            json.dumps([norm], ensure_ascii=False),
            int(actor["id"]),
            str(payload.get("notes") or "Saisie manuelle Hotix"),
        ),
    )
    return confirm_hotix_import(conn, actor, int(cur.lastrowid), corrected_rows=[norm])


def get_hotix_import(conn: sqlite3.Connection, import_id: int) -> dict:
    row = conn.execute("SELECT * FROM hotix_imports WHERE id = ?", (int(import_id),)).fetchone()
    if not row:
        raise ValueError("Import Hotix introuvable.")
    d = dict(row)
    d["staging_rows"] = json.loads(d.get("staging_payload_json") or "[]")
    return d


def list_hotix_reports(
    conn: sqlite3.Connection,
    *,
    period_granularity: str = "DAILY",
    date_from: str | None = None,
    date_to: str | None = None,
) -> dict:
    gran = period_granularity.upper()
    clauses = ["period_granularity = ?"]
    params: list = [gran]
    if date_from:
        clauses.append("report_date >= ?")
        params.append(date_from)
    if date_to:
        clauses.append("report_date <= ?")
        params.append(date_to)
    rows = [
        dict(r)
        for r in conn.execute(
            f"SELECT * FROM hotix_reports WHERE {' AND '.join(clauses)} ORDER BY period_key DESC",
            params,
        ).fetchall()
    ]
    summary = {
        "period_granularity": gran,
        "count": len(rows),
        "total_revenue_ht": round_dzd(sum(r["total_revenue_ht"] for r in rows)),
        "accommodation_revenue_ht": round_dzd(sum(r["accommodation_revenue_ht"] for r in rows)),
        "restaurant_revenue_ht": round_dzd(sum(r["restaurant_revenue_ht"] for r in rows)),
        "other_services_revenue_ht": round_dzd(sum(r["other_services_revenue_ht"] for r in rows)),
        "total_revenue_ttc": round_dzd(sum(r["total_revenue_ttc"] for r in rows)),
        "total_collections": round_dzd(sum(r["total_collections"] for r in rows)),
        "outstanding_balance": round_dzd(sum(r["outstanding_balance"] for r in rows)),
        "avg_occupancy_rate": round_dzd(sum(r["occupancy_rate"] for r in rows) / len(rows)) if rows else 0.0,
    }
    return {"summary": summary, "rows": rows}


def list_hotix_import_history(conn: sqlite3.Connection) -> list[dict]:
    rows = conn.execute(
        """
        SELECT hi.id, hi.import_ref, hi.source_type, hi.period_granularity, hi.period_start, hi.period_end,
               hi.original_filename, hi.file_sha256, hi.attachment_id, hi.status, hi.imported_at, hi.confirmed_at,
               u.full_name AS imported_by_name
        FROM hotix_imports hi
        LEFT JOIN users u ON u.id = hi.imported_by
        ORDER BY hi.id DESC
        """
    ).fetchall()
    return [dict(r) for r in rows]
