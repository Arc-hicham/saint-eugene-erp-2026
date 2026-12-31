# -*- coding: utf-8 -*-
"""
Authentication, PBKDF2-HMAC-SHA256 password hashing, brute-force protection,
first-run administrator bootstrap, and expiring server-side session management.
Zero hardcoded passwords, backdoors, or administrator credentials.
"""
from __future__ import annotations

import hashlib
import hmac
import os
import secrets
import sqlite3
from datetime import datetime, timedelta

from application.config import load_config
from security.audit import record_audit_event
from security.rbac import ROLES, normalize_role, require_permission

PBKDF2_ITERATIONS = 310_000
MAX_FAILED_ATTEMPTS = 5
LOCKOUT_MINUTES = 15


class AuthenticationError(PermissionError):
    """Raised on invalid credentials, locked account, or expired session."""


def hash_password(password: str, salt_hex: str | None = None, iterations: int = PBKDF2_ITERATIONS) -> tuple[str, str, int]:
    if not password or len(password.strip()) < 8:
        raise ValueError("Le mot de passe doit comporter au moins 8 caractères.")
    salt = bytes.fromhex(salt_hex) if salt_hex else os.urandom(16)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations, dklen=32)
    return dk.hex(), salt.hex(), iterations


def verify_password(password: str, expected_hash_hex: str, salt_hex: str, iterations: int) -> bool:
    if not password or not expected_hash_hex or not salt_hex:
        return False
    salt = bytes.fromhex(salt_hex)
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, int(iterations), dklen=32)
    return hmac.compare_digest(dk.hex(), expected_hash_hex)


def _hash_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode("utf-8")).hexdigest()


def needs_admin_bootstrap(conn: sqlite3.Connection) -> bool:
    row = conn.execute("SELECT COUNT(*) AS cnt FROM users WHERE is_active = 1").fetchone()
    return int(row["cnt"]) == 0


def bootstrap_from_env_if_configured(conn: sqlite3.Connection) -> bool:
    """
    Optional non-interactive administrator bootstrap via HSE_BOOTSTRAP_ADMIN_PASSWORD
    environment variable (never hardcoded in source).
    """
    if not needs_admin_bootstrap(conn):
        return False
    env_pwd = os.environ.get("HSE_BOOTSTRAP_ADMIN_PASSWORD", "").strip()
    if not env_pwd:
        return False
    env_user = os.environ.get("HSE_BOOTSTRAP_ADMIN_USER", "admin").strip() or "admin"
    env_name = os.environ.get("HSE_BOOTSTRAP_ADMIN_NAME", "Administrateur Hôtel Saint Eugène").strip()
    setup_initial_admin(conn, username=env_user, full_name=env_name, password=env_pwd, email="general.manager@sainteugenehotel.com")
    return True


def setup_initial_admin(
    conn: sqlite3.Connection,
    *,
    username: str,
    full_name: str,
    password: str,
    email: str = "general.manager@sainteugenehotel.com",
) -> dict:
    if not needs_admin_bootstrap(conn):
        raise PermissionError("L'administrateur initial est déjà configuré.")
    uname = username.strip().lower()
    if not uname:
        raise ValueError("Nom d'utilisateur requis.")
    pwd_hash, salt_hex, iters = hash_password(password)
    cur = conn.execute(
        """
        INSERT INTO users (username, full_name, email, role, password_hash, password_salt, iterations, is_active)
        VALUES (?, ?, ?, 'ADMINISTRATEUR', ?, ?, ?, 1)
        """,
        (uname, full_name.strip() or "Administrateur HSE", email.strip(), pwd_hash, salt_hex, iters),
    )
    uid = int(cur.lastrowid)
    user_dict = {"id": uid, "username": uname, "full_name": full_name, "role": "ADMINISTRATEUR", "is_active": 1}
    record_audit_event(
        conn,
        user=user_dict,
        action_type="CREATION",
        module="USERS",
        entity_type="users",
        entity_id=uid,
        after={"username": uname, "role": "ADMINISTRATEUR"},
        reason="Initialisation sécurisée du compte Administrateur HSE ERP",
    )
    return user_dict


def authenticate_user(
    conn: sqlite3.Connection,
    *,
    username: str,
    password: str,
    ip_address: str = "127.0.0.1",
    user_agent: str = "",
) -> dict:
    uname = (username or "").strip().lower()
    row = conn.execute("SELECT * FROM users WHERE lower(username) = ?", (uname,)).fetchone()
    now = datetime.now()
    now_str = now.strftime("%Y-%m-%d %H:%M:%S")

    if not row:
        record_audit_event(
            conn,
            user={"username": uname or "unknown", "role": "UNAUTHENTICATED"},
            action_type="LOGIN_FAILED",
            module="USERS",
            entity_type="users",
            entity_id=uname or "unknown",
            reason=f"Identifiant inconnu depuis {ip_address}",
        )
        raise AuthenticationError("Identifiant ou mot de passe invalide.")

    if not row["is_active"]:
        raise AuthenticationError("Ce compte utilisateur est désactivé.")

    if row["locked_until"]:
        try:
            locked_dt = datetime.strptime(row["locked_until"], "%Y-%m-%d %H:%M:%S")
            if locked_dt > now:
                raise AuthenticationError(f"Compte temporairement verrouillé jusqu'à {row['locked_until']}.")
        except ValueError:
            pass

    if not verify_password(password, row["password_hash"], row["password_salt"], row["iterations"]):
        fails = int(row["failed_attempts"] or 0) + 1
        lock_str = (now + timedelta(minutes=LOCKOUT_MINUTES)).strftime("%Y-%m-%d %H:%M:%S") if fails >= MAX_FAILED_ATTEMPTS else None
        conn.execute(
            "UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?",
            (fails, lock_str, row["id"]),
        )
        record_audit_event(
            conn,
            user={"id": row["id"], "username": row["username"], "role": row["role"]},
            action_type="LOGIN_FAILED",
            module="USERS",
            entity_type="users",
            entity_id=row["id"],
            reason=f"Échec mot de passe ({fails}/{MAX_FAILED_ATTEMPTS}) depuis {ip_address}",
        )
        raise AuthenticationError("Identifiant ou mot de passe invalide.")

    ttl_mins = load_config().session_ttl_minutes
    expires_str = (now + timedelta(minutes=ttl_mins)).strftime("%Y-%m-%d %H:%M:%S")
    raw_token = secrets.token_urlsafe(32)
    token_hash = _hash_token(raw_token)

    conn.execute(
        "UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = ? WHERE id = ?",
        (now_str, row["id"]),
    )
    conn.execute(
        """
        INSERT INTO sessions (token_hash, user_id, created_at, expires_at, ip_address, user_agent, is_revoked)
        VALUES (?, ?, ?, ?, ?, ?, 0)
        """,
        (token_hash, row["id"], now_str, expires_str, ip_address, (user_agent or "")[:250]),
    )
    user_info = {
        "id": row["id"],
        "username": row["username"],
        "full_name": row["full_name"],
        "email": row["email"],
        "role": normalize_role(row["role"]),
        "is_active": bool(row["is_active"]),
    }
    record_audit_event(
        conn,
        user=user_info,
        action_type="LOGIN",
        module="USERS",
        entity_type="sessions",
        entity_id=row["id"],
        after={"ip": ip_address, "expires_at": expires_str},
        reason="Ouverture de session authentifiée",
    )
    return {"token": raw_token, "expires_at": expires_str, "user": user_info}


def get_session_user(conn: sqlite3.Connection, raw_token: str | None) -> dict | None:
    if not raw_token:
        return None
    th = _hash_token(raw_token.strip())
    now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    row = conn.execute(
        """
        SELECT s.expires_at, s.is_revoked, u.id, u.username, u.full_name, u.email, u.role, u.is_active
        FROM sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ?
        """,
        (th,),
    ).fetchone()
    if not row or row["is_revoked"] or not row["is_active"]:
        return None
    if row["expires_at"] < now_str:
        return None
    return {
        "id": row["id"],
        "username": row["username"],
        "full_name": row["full_name"],
        "email": row["email"],
        "role": normalize_role(row["role"]),
        "is_active": bool(row["is_active"]),
    }


def logout_session(conn: sqlite3.Connection, raw_token: str | None) -> None:
    if not raw_token:
        return
    user = get_session_user(conn, raw_token)
    th = _hash_token(raw_token.strip())
    conn.execute("UPDATE sessions SET is_revoked = 1 WHERE token_hash = ?", (th,))
    if user:
        record_audit_event(
            conn,
            user=user,
            action_type="LOGOUT",
            module="USERS",
            entity_type="sessions",
            entity_id=user["id"],
            reason="Fermeture de session utilisateur",
        )


def create_user_account(
    conn: sqlite3.Connection,
    actor: dict,
    *,
    username: str,
    full_name: str,
    role: str,
    password: str,
    email: str = "",
) -> dict:
    require_permission(conn, actor, "USERS", "MANAGE")
    norm_role = normalize_role(role)
    if norm_role not in ROLES:
        raise ValueError(f"Rôle invalide: {role}")
    uname = username.strip().lower()
    if not uname:
        raise ValueError("Identifiant utilisateur obligatoire.")
    pwd_hash, salt_hex, iters = hash_password(password)
    cur = conn.execute(
        """
        INSERT INTO users (username, full_name, email, role, password_hash, password_salt, iterations, is_active)
        VALUES (?, ?, ?, ?, ?, ?, ?, 1)
        """,
        (uname, full_name.strip() or uname, email.strip(), norm_role, pwd_hash, salt_hex, iters),
    )
    uid = int(cur.lastrowid)
    created = {"id": uid, "username": uname, "full_name": full_name.strip() or uname, "email": email.strip(), "role": norm_role, "is_active": True}
    record_audit_event(
        conn,
        user=actor,
        action_type="CREATION",
        module="USERS",
        entity_type="users",
        entity_id=uid,
        after=created,
        reason="Création d'un compte utilisateur HSE ERP",
    )
    return created


def update_user_account(
    conn: sqlite3.Connection,
    actor: dict,
    user_id: int,
    *,
    full_name: str | None = None,
    role: str | None = None,
    email: str | None = None,
    is_active: bool | None = None,
    new_password: str | None = None,
) -> dict:
    require_permission(conn, actor, "USERS", "MANAGE")
    existing = conn.execute("SELECT id, username, full_name, email, role, is_active FROM users WHERE id = ?", (int(user_id),)).fetchone()
    if not existing:
        raise ValueError("Utilisateur introuvable.")
    before = dict(existing)

    new_name = full_name.strip() if full_name is not None else existing["full_name"]
    new_role = normalize_role(role) if role is not None else existing["role"]
    new_email = email.strip() if email is not None else existing["email"]
    new_active = (1 if is_active else 0) if is_active is not None else existing["is_active"]

    if int(existing["id"]) == int(actor["id"]) and (not new_active or new_role != "ADMINISTRATEUR"):
        raise ValueError("Un administrateur ne peut pas désactiver ou rétrograder son propre compte actif.")

    conn.execute(
        "UPDATE users SET full_name = ?, role = ?, email = ?, is_active = ? WHERE id = ?",
        (new_name, new_role, new_email, new_active, int(user_id)),
    )
    if new_password:
        pwd_hash, salt_hex, iters = hash_password(new_password)
        conn.execute(
            "UPDATE users SET password_hash = ?, password_salt = ?, iterations = ?, failed_attempts = 0, locked_until = NULL WHERE id = ?",
            (pwd_hash, salt_hex, iters, int(user_id)),
        )
        conn.execute("UPDATE sessions SET is_revoked = 1 WHERE user_id = ?", (int(user_id),))
    if not new_active:
        conn.execute("UPDATE sessions SET is_revoked = 1 WHERE user_id = ?", (int(user_id),))

    after = {"id": int(user_id), "username": existing["username"], "full_name": new_name, "email": new_email, "role": new_role, "is_active": bool(new_active)}
    record_audit_event(
        conn,
        user=actor,
        action_type="MODIFICATION",
        module="USERS",
        entity_type="users",
        entity_id=user_id,
        before=before,
        after={**after, "password_reset": bool(new_password)},
        reason="Mise à jour compte/rôle utilisateur",
    )
    return after


def list_users(conn: sqlite3.Connection, actor: dict) -> list[dict]:
    require_permission(conn, actor, "USERS", "VIEW")
    rows = conn.execute(
        "SELECT id, username, full_name, email, role, is_active, last_login_at, created_at FROM users ORDER BY id ASC"
    ).fetchall()
    return [dict(r) for r in rows]
