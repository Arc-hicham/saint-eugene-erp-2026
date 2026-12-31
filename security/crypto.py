# -*- coding: utf-8 -*-
"""
Cryptographic utilities for HSE ERP:
- Per-installation random secret key stored outside Git/source tree
- Password-derived or instance-key-derived Fernet (AES-128-CBC + HMAC-SHA256) encryption
  for encrypted backup packages (.hsebak) and sensitive configuration data.
- Zero hardcoded keys or passwords.
"""
from __future__ import annotations

import base64
import hashlib
import os
from pathlib import Path

from cryptography.fernet import Fernet, InvalidToken

from application.config import load_config


def get_or_create_instance_key(key_path: Path | None = None) -> bytes:
    """Load or generate a 32-byte per-installation random secret key."""
    path = key_path or load_config().secret_key_path
    path.parent.mkdir(parents=True, exist_ok=True)
    if path.exists():
        raw = path.read_bytes().strip()
        if len(raw) >= 32:
            return raw[:32]
    secret = os.urandom(32)
    path.write_bytes(secret)
    return secret


def derive_fernet_from_passphrase(passphrase: str, salt: bytes) -> Fernet:
    """Derive a URL-safe base64 32-byte Fernet key using PBKDF2-HMAC-SHA256."""
    dk = hashlib.pbkdf2_hmac("sha256", passphrase.encode("utf-8"), salt, 310_000, dklen=32)
    return Fernet(base64.urlsafe_b64encode(dk))


def encrypt_payload(plaintext: bytes, passphrase: str | None = None) -> bytes:
    """
    Encrypt bytes into an authenticated HSE1 container:
      b'HSE1' + 16-byte salt + Fernet token
    Uses user passphrase if provided, otherwise the per-installation secret key.
    """
    salt = os.urandom(16)
    secret_str = passphrase if passphrase else base64.b64encode(get_or_create_instance_key()).decode("ascii")
    f = derive_fernet_from_passphrase(secret_str, salt)
    token = f.encrypt(plaintext)
    return b"HSE1" + salt + token


def decrypt_payload(blob: bytes, passphrase: str | None = None) -> bytes:
    """Verify HMAC and decrypt an HSE1 encrypted container."""
    if not blob or len(blob) < 24 or not blob.startswith(b"HSE1"):
        raise ValueError("Invalid or unrecognized encrypted HSE backup header.")
    salt = blob[4:20]
    token = blob[20:]
    secret_str = passphrase if passphrase else base64.b64encode(get_or_create_instance_key()).decode("ascii")
    f = derive_fernet_from_passphrase(secret_str, salt)
    try:
        return f.decrypt(token)
    except InvalidToken as exc:
        raise ValueError("Clé de déchiffrement invalide ou archive de sauvegarde HSE ERP altérée (échec HMAC).") from exc
