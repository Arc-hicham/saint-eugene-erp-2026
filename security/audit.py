# -*- coding: utf-8 -*-
"""
Append-only, SHA-256 hash-chained audit trail for HSE ERP.
Covers: CREATION, MODIFICATION, APPROVAL, REJECTION, CANCELLATION, REVERSAL,
EXPORT, LOGIN, LOGOUT, LOGIN_FAILED, PERMISSION_CHANGE, BACKUP, RESTORE, PERIOD_LOCK.
"""
from __future__ import annotations

import hashlib
import json
import sqlite3
from typing import Any

from shared.money import now_iso

GENESIS_HASH = "0" * 64


def _canonical_json(obj: Any) -> str | None:
    if obj is None:
        return None
    if isinstance(obj, str):
        return obj
    return json.dumps(obj, ensure_ascii=False, sort_keys=True, default=str)


def record_audit_event(
    conn: sqlite3.Connection,
    *,
    user: dict | None,
    action_type: str,
    module: str,
    entity_type: str,
    entity_id: str | int,
    before: Any = None,
    after: Any = None,
    reason: str = "",
) -> int:
    ts = now_iso()
    uid = int(user["id"]) if user and user.get("id") is not None else None
    uname = str(user.get("username") or "system") if user else "system"
    urole = str(user.get("role") or "SYSTEM") if user else "SYSTEM"

    last = conn.execute("SELECT entry_hash FROM audit_logs ORDER BY id DESC LIMIT 1").fetchone()
    prev_hash = str(last["entry_hash"]) if last else GENESIS_HASH

    before_str = _canonical_json(before)
    after_str = _canonical_json(after)
    chain_input = "|".join(
        [
            prev_hash,
            ts,
            str(uid or ""),
            uname,
            urole,
            action_type,
            module,
            entity_type,
            str(entity_id),
            before_str or "",
            after_str or "",
            reason or "",
        ]
    )
    entry_hash = hashlib.sha256(chain_input.encode("utf-8")).hexdigest()

    cur = conn.execute(
        """
        INSERT INTO audit_logs (
            timestamp, user_id, username, role, action_type, module,
            entity_type, entity_id, before_json, after_json, reason, prev_hash, entry_hash
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            ts,
            uid,
            uname,
            urole,
            action_type.upper(),
            module,
            entity_type,
            str(entity_id),
            before_str,
            after_str,
            reason or "",
            prev_hash,
            entry_hash,
        ),
    )
    return int(cur.lastrowid)


def verify_audit_chain(conn: sqlite3.Connection) -> dict:
    """Verify cryptographic hash continuity across every row in audit_logs."""
    rows = conn.execute("SELECT * FROM audit_logs ORDER BY id ASC").fetchall()
    expected_prev = GENESIS_HASH
    for r in rows:
        if r["prev_hash"] != expected_prev:
            return {"valid": False, "checked": len(rows), "broken_at_id": r["id"], "reason": "prev_hash mismatch"}
        chain_input = "|".join(
            [
                r["prev_hash"],
                r["timestamp"],
                str(r["user_id"] or ""),
                r["username"],
                r["role"],
                r["action_type"],
                r["module"],
                r["entity_type"],
                r["entity_id"],
                r["before_json"] or "",
                r["after_json"] or "",
                r["reason"] or "",
            ]
        )
        calc = hashlib.sha256(chain_input.encode("utf-8")).hexdigest()
        if calc != r["entry_hash"]:
            return {"valid": False, "checked": len(rows), "broken_at_id": r["id"], "reason": "entry_hash tampered"}
        expected_prev = calc
    return {"valid": True, "checked": len(rows), "head_hash": expected_prev}


def list_audit_logs(
    conn: sqlite3.Connection,
    *,
    module: str | None = None,
    action_type: str | None = None,
    username: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    search: str | None = None,
    limit: int = 300,
) -> list[dict]:
    clauses = ["1=1"]
    params: list[Any] = []
    if module:
        clauses.append("module = ?")
        params.append(module)
    if action_type:
        clauses.append("action_type = ?")
        params.append(action_type.upper())
    if username:
        clauses.append("username = ?")
        params.append(username)
    if date_from:
        clauses.append("substr(timestamp, 1, 10) >= ?")
        params.append(date_from)
    if date_to:
        clauses.append("substr(timestamp, 1, 10) <= ?")
        params.append(date_to)
    if search:
        clauses.append("(entity_id LIKE ? OR reason LIKE ? OR after_json LIKE ? OR username LIKE ?)")
        q = f"%{search}%"
        params.extend([q, q, q, q])
    params.append(int(limit))
    sql = f"SELECT * FROM audit_logs WHERE {' AND '.join(clauses)} ORDER BY id DESC LIMIT ?"
    return [dict(r) for r in conn.execute(sql, params).fetchall()]
