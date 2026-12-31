# -*- coding: utf-8 -*-
"""
Reproducible PyInstaller Windows Executable Builder for HSE ERP (Hôtel Saint Eugène).
Builds `release/HSE_ERP/HSE_ERP.exe` bundling all modular Python packages, SQL migrations,
trilingual localization, modular frontend, reusable UI components, official logo & .ico icon,
and historical `saint_eugene_2026_data.json` seed file.
"""
from __future__ import annotations

import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST_DIR = ROOT / "release"
WORK_DIR = ROOT / "build" / "pyinstaller_work"
SPEC_DIR = ROOT / "build"


def build() -> int:
    if (DIST_DIR / "HSE_ERP").exists():
        shutil.rmtree(DIST_DIR / "HSE_ERP")
    if WORK_DIR.exists():
        shutil.rmtree(WORK_DIR)

    datas = [
        ("saint_eugene", "saint_eugene"),
        ("migrations", "migrations"),
        ("localization", "localization"),
        ("frontend", "frontend"),
        ("components", "components"),
        ("assets", "assets"),
        ("rh_module.js", "."),
        ("hse_extensions.js", "."),
        ("utilisateurs.js", "."),
        ("hotel_saint_eugene_logo.png", "."),
        ("saint_eugene_2026_data.json", "."),
    ]

    hidden_imports = [
        "launch_now",
        "rh_module",
        "saint_eugene.utils.fiscal_dz",
        "saint_eugene.utils.invoice_calc",
        "application",
        "application.config",
        "application.server",
        "application.desktop_launcher",
        "backend",
        "backend.api_router",
        "database",
        "database.connection",
        "database.migrations_runner",
        "security",
        "security.auth",
        "security.audit",
        "security.crypto",
        "security.rbac",
        "services",
        "services.attachment_service",
        "services.backup_service",
        "services.export_service",
        "integrations",
        "integrations.hotix_parser",
        "integrations.bank_statement_parser",
        "integrations.document_ocr",
        "modules.accounting.service",
        "modules.banking.service",
        "modules.bdl_loan.service",
        "modules.cash.service",
        "modules.cheques.service",
        "modules.conventions.service",
        "modules.hotix.service",
        "modules.hr_payroll.service",
        "modules.invoices_expenses.service",
        "modules.reporting.service",
        "shared.money",
        "sqlite3",
        "tkinter",
        "tkinter.ttk",
        "tkinter.messagebox",
        "openpyxl",
        "xlrd",
        "pypdf",
        "PIL",
        "cryptography",
        "cryptography.fernet",
        "reportlab",
        "reportlab.platypus",
        "reportlab.pdfgen.canvas",
    ]

    cmd = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--noconfirm",
        "--clean",
        "--onedir",
        "--windowed",
        "--name",
        "HSE_ERP",
        "--icon",
        str(ROOT / "assets" / "hse_erp.ico"),
        "--distpath",
        str(DIST_DIR),
        "--workpath",
        str(WORK_DIR),
        "--specpath",
        str(SPEC_DIR),
        "--paths",
        str(ROOT),
    ]

    for src, dest in datas:
        src_path = ROOT / src
        if src_path.exists():
            cmd.extend(["--add-data", f"{src_path};{dest}"])

    for hi in hidden_imports:
        cmd.extend(["--hidden-import", hi])

    cmd.append(str(ROOT / "application" / "main.py"))

    print("Building HSE_ERP.exe via PyInstaller...")
    proc = subprocess.run(cmd, cwd=str(ROOT))
    if proc.returncode != 0:
        return proc.returncode

    exe_path = DIST_DIR / "HSE_ERP" / "HSE_ERP.exe"
    if not exe_path.exists():
        raise FileNotFoundError(f"Build failed: {exe_path} not found")
    print(f"SUCCESS: Windows executable built at {exe_path} ({exe_path.stat().st_size:,} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(build())
