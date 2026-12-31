# HSE ERP — Hôtel Saint Eugène 4★ (Alger)

**Project Identity:** HSE ERP  
**Organization:** HOTEL SAINT EUGENE (SARL — Capital social : 70 000 000 DA)  
**Address:** 04, Boulevard Omar LOUNAS, Bab El Oued, Alger  
**Legal Identifiers:** RC `16/00-0990029B14` | AI `16175066192` | NIF `001416099002973` | NIS `001416170291741`  
**Operating Bank:** Crédit Populaire d'Algérie (CPA) — Agence Bab El Oued (`175`) — RIB `004 00175 4000261090 62`

---

## 1. Project Overview & Scope

**HSE ERP** is the central financial, accounting (Algerian **SCF**), treasury, payroll, and administrative management system of **Hôtel Saint Eugène 4★**.

- **Operational Boundary with Hotix HNG:** Hotix HNG remains the hotel's exclusive reservation and front-office PMS. HSE ERP intentionally implements **zero** reservation management; instead, it imports and reconciles daily, monthly, and annual Hotix revenue reports (keeping cumulative monthly/annual figures strictly separated from daily figures, and keeping revenue separate from actual collections).
- **Integrated Business Modules:**
  1. **Executive Management Dashboard** (16 real-time KPIs)
  2. **Hotix HNG Import** (`XLSX`, `XLS`, `CSV`, `PDF` staging preview, manual correction, duplicate detection, file archiving)
  3. **Central Cash Register (`Caisse Centrale`)** (individual cashier sessions, receipts, expenses, CPA deposits, physical vs theoretical count & variance explanations)
  4. **Invoices, Proforma, Room Observations, Scan/OCR & Multi-Payments** (partial & mixed-method settlements, A4 single-line header printing)
  5. **Expenses & Configurable Categories** (15+ categories, add/edit/soft-deactivate without losing historical analytics)
  6. **Banking (CPA) & Intelligent Bank Reconciliation** (`XLSX`/`CSV`/`PDF` statement import, 10-class auto-classification, multi-criteria matching never auto-confirmed)
  7. **Cheque Management** (incoming & outgoing cheques across 8 lifecycle statuses + due-date alerts)
  8. **Independent BDL Loan Management** (amortization schedule independent of CPA balance; `CASH_DEPOSIT` vs `CPA_TRANSFER` anti-double-counting)
  9. **Hotel Conventions & Contracted Tariffs** (Accommodation conventions + Service conventions + partner revenue analytics)
  10. **Human Resources & Algerian Payroll** (date-effective CNAS 9%/26% & progressive IRG forward engine + verified target-net numeric solver + manual validation)
  11. **Hybrid General Accounting (Algerian SCF)** (6 journals, automated proposals, review/approve/post, immutable posted entries with reversal `Extourne`, General Ledger, Trial Balance, G50 preparation, Period Locking)
  12. **Security, RBAC, Immutable Hash-Chained Audit & Encrypted `.hsebak` Backups**
- **Trilingual UI & Themes:** French, Arabic (with native RTL layout), and English, with Light & Dark themes.

---

## 2. Architecture & Directory Structure

```text
saint_eugene/
├── application/        # Entry point (main.py), runtime config, HTTP server, Windows desktop shell
├── backend/            # Authenticated REST API router & dataset export endpoints
├── modules/            # 10 isolated domain modules (hotix, cash, invoices_expenses, banking,
│                       # cheques, bdl_loan, conventions, hr_payroll, accounting, reporting)
├── integrations/       # File parsers (Hotix XLSX/XLS/CSV/PDF, Bank statements, Document OCR)
├── services/           # Technical services (attachments, encrypted .hsebak backups, CSV/XLSX/PDF exports)
├── security/           # PBKDF2-HMAC-SHA256 auth, fine-grained RBAC, Fernet AES+HMAC crypto, SHA-256 audit chain
├── database/           # SQLite 3 WAL connection manager & idempotent SQL/legacy JSON migration runner
├── migrations/         # 001_core_schema.sql (36 tables + triggers), 002_scf_and_reference_seed.sql
├── shared/             # Algerian DZD monetary rounding, stamp duty, 4★ tourist tax, French DZD words
├── localization/       # fr.json, ar.json (RTL), en.json
├── frontend/           # Modular SPA (index.html, css/hse_erp.css, js/api.js, i18n.js, views_*.js, app.js)
├── components/         # Reusable DataTable (filters, search, sort, pagination, print, CSV/XLSX/PDF export)
├── assets/             # Official Hôtel Saint Eugène logo & multi-size Windows icon (hse_erp.ico)
├── tests/              # Automated pytest unit & integration suite running on isolated temp SQLite DBs
├── scripts/            # Windows batch scripts (run_dev.bat, run_tests.bat, build_windows_exe.bat)
├── build/              # PyInstaller spec & reproducible Windows EXE build script (build_exe.py)
├── release/            # Standalone packaged Windows executable (release/HSE_ERP/HSE_ERP.exe)
└── documentation/      # Installation manual, test report, known limitations, final checklist
```

---

## 3. Installation & Development Environment

### Prerequisites
- Windows 10 / Windows 11 (x64)
- Python **3.12+** (a dedicated `.venv` with CPython 3.12.16 is recommended for PyInstaller compatibility)

### Setup
```powershell
uv venv --python 3.12 .venv
uv pip install --python .venv\Scripts\python.exe openpyxl xlrd pypdf pillow cryptography reportlab pytest pyinstaller
```

---

## 4. Database Configuration & Runtime Persistence

- By default, HSE ERP stores all runtime data **outside** the source repository in:
  - `%LOCALAPPDATA%\HSE_ERP\data\hse_erp.sqlite3` (SQLite 3 in `WAL` mode with `PRAGMA foreign_keys = ON`)
  - `%LOCALAPPDATA%\HSE_ERP\attachments\` (SHA-256 verified supporting documents & archived Hotix/statement files)
  - `%LOCALAPPDATA%\HSE_ERP\backups\` (Encrypted `.hsebak` archives)
  - `%LOCALAPPDATA%\HSE_ERP\keys\instance_secret.key` (Per-installation 256-bit random master key, never committed to Git)
- Override the runtime directory anytime via the `HSE_DATA_DIR` environment variable.
- On first startup, `database/migrations_runner.py` automatically runs `migrations/001_core_schema.sql`, `migrations/002_scf_and_reference_seed.sql`, and non-destructively migrates existing records from `saint_eugene_2026_data.json`.

---

## 5. Running Locally

- **Desktop Window + Embedded Server:**
  ```powershell
  scripts\run_dev.bat
  ```
- **Headless Local HTTP Service:**
  ```powershell
  .venv\Scripts\python.exe -m application.main --headless --port 8765
  ```
- **First-Run Administrator Setup:** Zero passwords or master codes are hardcoded. On a fresh database, open the UI (or `http://127.0.0.1:8765`) to create the initial `ADMINISTRATEUR` account via the First-Run Setup screen.

---

## 6. Running Automated Tests

All tests use isolated temporary `HSE_DATA_DIR` folders and never modify live hotel records:
```powershell
scripts\run_tests.bat
# or directly:
.venv\Scripts\python.exe -m pytest -v
```

---

## 7. Building the Standalone Windows Executable (`HSE_ERP.exe`)

```powershell
scripts\build_windows_exe.bat
# or directly:
.venv\Scripts\python.exe build\build_exe.py
```
- Output folder: `release\HSE_ERP\HSE_ERP.exe`
- Verify standalone EXE health:
  ```powershell
  release\HSE_ERP\HSE_ERP.exe --self-test
  ```

---

## 8. Troubleshooting & Modifying Modules

- **Port 8765 already in use:** HSE ERP automatically detects busy ports and binds to an available local TCP port, or you can pass `--port 8890`.
- **Locked user account after 5 failed login attempts:** Wait 15 minutes for automatic lockout expiration, or ask an `ADMINISTRATEUR` to reset/reactivate the account in **Utilisateurs, Audit & Sauvegardes**.
- **Modifying modules manually:** See [DEVELOPER_GUIDE.md](DEVELOPER_GUIDE.md) for a module-by-module guide to extending backend services, SQL migrations, SCF rules, and frontend views.
