# -*- coding: utf-8 -*-
"""
Central runtime configuration and path resolution for HSE ERP.
Supports both source execution and frozen PyInstaller Windows EXE execution
without depending on the developer's source directory.
"""
from __future__ import annotations

import os
import sys
from dataclasses import dataclass
from pathlib import Path


def get_resource_root() -> Path:
    """Return read-only bundled resource root (PyInstaller _MEIPASS or repo root)."""
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(getattr(sys, "_MEIPASS")).resolve()
    return Path(__file__).resolve().parent.parent


def get_runtime_data_dir() -> Path:
    """
    Return writable runtime data directory outside the source/install tree.
    Priority:
      1. HSE_DATA_DIR environment variable (used by isolated tests or custom paths)
      2. %LOCALAPPDATA%\\HSE_ERP on Windows
      3. ~/.local/share/HSE_ERP fallback
    """
    override = os.environ.get("HSE_DATA_DIR", "").strip()
    if override:
        base = Path(override).expanduser().resolve()
    elif os.name == "nt":
        local_app = os.environ.get("LOCALAPPDATA")
        base = (Path(local_app) if local_app else (Path.home() / "AppData" / "Local")) / "HSE_ERP"
    else:
        base = Path.home() / ".local" / "share" / "HSE_ERP"

    for sub in ("data", "attachments", "backups", "config", "logs", "exports"):
        (base / sub).mkdir(parents=True, exist_ok=True)
    return base


@dataclass(frozen=True)
class AppConfig:
    resource_root: Path
    runtime_dir: Path
    db_path: Path
    attachments_dir: Path
    backups_dir: Path
    config_dir: Path
    logs_dir: Path
    exports_dir: Path
    secret_key_path: Path
    host: str
    port: int
    session_ttl_minutes: int
    skip_legacy_seed: bool


def load_config() -> AppConfig:
    res_root = get_resource_root()
    run_dir = get_runtime_data_dir()
    host = os.environ.get("HSE_HOST", "127.0.0.1").strip() or "127.0.0.1"
    port = int(os.environ.get("HSE_PORT", "8765"))
    ttl = int(os.environ.get("HSE_SESSION_TTL_MINUTES", "480"))
    skip_seed = os.environ.get("HSE_SKIP_LEGACY_SEED", "0").strip() == "1"
    return AppConfig(
        resource_root=res_root,
        runtime_dir=run_dir,
        db_path=run_dir / "data" / "hse_erp.sqlite3",
        attachments_dir=run_dir / "attachments",
        backups_dir=run_dir / "backups",
        config_dir=run_dir / "config",
        logs_dir=run_dir / "logs",
        exports_dir=run_dir / "exports",
        secret_key_path=run_dir / "config" / "instance_secret.key",
        host=host,
        port=port,
        session_ttl_minutes=ttl,
        skip_legacy_seed=skip_seed,
    )
