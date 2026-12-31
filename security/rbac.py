# -*- coding: utf-8 -*-
"""
Fine-grained Role-Based Access Control (RBAC) for HSE ERP.
Enforces module-level and action-level permissions on every API request and export.
"""
from __future__ import annotations

import sqlite3

from security.audit import record_audit_event


class PermissionDeniedError(PermissionError):
    """Raised when an authenticated user lacks required module/action permission."""


ROLES = (
    "ADMINISTRATEUR",
    "CHEF_COMPTABLE",
    "CAISSIER",
    "GESTIONNAIRE",
    "CONSULTANT",
)

MODULES = (
    "DASHBOARD",
    "HOTIX",
    "CASH",
    "INVOICES",
    "EXPENSES",
    "BANKING",
    "CHEQUES",
    "BDL_LOAN",
    "CONVENTIONS",
    "HR_PAYROLL",
    "ACCOUNTING",
    "REPORTS",
    "BACKUPS",
    "SETTINGS",
    "USERS",
    "AUDIT",
)

ACTIONS = (
    "VIEW",
    "CREATE",
    "EDIT",
    "APPROVE",
    "CANCEL",
    "REVERSE",
    "POST_ACCOUNTING",
    "LOCK_PERIOD",
    "EXPORT",
    "DELETE",
    "MANAGE",
)


def _default_matrix() -> dict[tuple[str, str, str], int]:
    m: dict[tuple[str, str, str], int] = {}
    for role in ROLES:
        for mod in MODULES:
            for act in ACTIONS:
                allowed = 0
                if role == "ADMINISTRATEUR":
                    allowed = 1
                elif role == "CHEF_COMPTABLE":
                    if mod not in ("USERS", "BACKUPS"):
                        if act in ("VIEW", "CREATE", "EDIT", "APPROVE", "CANCEL", "REVERSE", "POST_ACCOUNTING", "EXPORT"):
                            allowed = 1
                        if mod == "ACCOUNTING" and act == "LOCK_PERIOD":
                            allowed = 1
                elif role == "CAISSIER":
                    if mod in ("DASHBOARD", "CASH", "CHEQUES", "INVOICES", "HOTIX"):
                        if act == "VIEW":
                            allowed = 1
                        if mod in ("CASH", "CHEQUES") and act in ("CREATE", "EDIT", "EXPORT"):
                            allowed = 1
                        if mod == "INVOICES" and act in ("CREATE",):  # record collections
                            allowed = 1
                elif role == "GESTIONNAIRE":
                    if mod in ("DASHBOARD", "HOTIX", "INVOICES", "EXPENSES", "CONVENTIONS", "HR_PAYROLL", "CHEQUES", "REPORTS"):
                        if act in ("VIEW", "CREATE", "EDIT", "EXPORT"):
                            allowed = 1
                    elif mod in ("CASH", "BANKING", "BDL_LOAN", "ACCOUNTING"):
                        if act == "VIEW":
                            allowed = 1
                elif role == "CONSULTANT":
                    if mod not in ("USERS", "BACKUPS", "SETTINGS"):
                        if act in ("VIEW", "EXPORT"):
                            allowed = 1
                m[(role, mod, act)] = allowed
    return m


def seed_default_permissions(conn: sqlite3.Connection) -> None:
    matrix = _default_matrix()
    conn.executemany(
        "INSERT OR IGNORE INTO role_permissions (role, module, action, allowed) VALUES (?, ?, ?, ?)",
        [(r, mod, act, val) for (r, mod, act), val in matrix.items()],
    )


def normalize_role(role: str) -> str:
    r = (role or "").strip().upper()
    mapping = {
        "ADMINISTRATEUR": "ADMINISTRATEUR",
        "ADMIN": "ADMINISTRATEUR",
        "CHEF COMPTABLE": "CHEF_COMPTABLE",
        "CHEF_COMPTABLE": "CHEF_COMPTABLE",
        "CAISSIER": "CAISSIER",
        "UTILISATEUR NORMAL": "GESTIONNAIRE",
        "GESTIONNAIRE": "GESTIONNAIRE",
        "CONSULTANT": "CONSULTANT",
    }
    return mapping.get(r, "CONSULTANT")


def has_permission(conn: sqlite3.Connection, user: dict | None, module: str, action: str) -> bool:
    if not user or not user.get("is_active", 1):
        return False
    role = normalize_role(user.get("role", ""))
    if role == "ADMINISTRATEUR":
        return True
    row = conn.execute(
        "SELECT allowed FROM role_permissions WHERE role = ? AND module = ? AND action = ?",
        (role, module.upper(), action.upper()),
    ).fetchone()
    if row is None:
        return False
    return bool(row["allowed"])


def require_permission(conn: sqlite3.Connection, user: dict | None, module: str, action: str) -> None:
    if not has_permission(conn, user, module, action):
        role = user.get("role", "ANONYMOUS") if user else "ANONYMOUS"
        raise PermissionDeniedError(
            f"Permission refusée: le rôle '{role}' n'est pas autorisé à effectuer '{action}' sur '{module}'."
        )


def list_permissions_matrix(conn: sqlite3.Connection) -> list[dict]:
    rows = conn.execute("SELECT role, module, action, allowed FROM role_permissions ORDER BY role, module, action").fetchall()
    return [dict(r) for r in rows]


def set_role_permission(
    conn: sqlite3.Connection,
    actor: dict,
    role: str,
    module: str,
    action: str,
    allowed: bool,
) -> dict:
    require_permission(conn, actor, "USERS", "MANAGE")
    norm_role = normalize_role(role)
    if norm_role == "ADMINISTRATEUR" and not allowed:
        raise ValueError("Les permissions Administrateur complètes ne peuvent pas être révoquées.")
    prev = conn.execute(
        "SELECT allowed FROM role_permissions WHERE role = ? AND module = ? AND action = ?",
        (norm_role, module.upper(), action.upper()),
    ).fetchone()
    conn.execute(
        """
        INSERT INTO role_permissions (role, module, action, allowed)
        VALUES (?, ?, ?, ?)
        ON CONFLICT(role, module, action) DO UPDATE SET allowed = excluded.allowed
        """,
        (norm_role, module.upper(), action.upper(), 1 if allowed else 0),
    )
    record_audit_event(
        conn,
        user=actor,
        action_type="PERMISSION_CHANGE",
        module="USERS",
        entity_type="role_permissions",
        entity_id=f"{norm_role}:{module.upper()}:{action.upper()}",
        before={"allowed": prev["allowed"] if prev else None},
        after={"allowed": 1 if allowed else 0},
        reason="Modification fine des permissions RBAC",
    )
    return {"role": norm_role, "module": module.upper(), "action": action.upper(), "allowed": bool(allowed)}
