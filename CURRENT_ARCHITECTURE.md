# CURRENT ARCHITECTURE & TARGET PHASE 1 MODULAR DESIGN — HSE ERP

## 1. Pre-Upgrade Architecture (Baseline Inspected)

Prior to Phase 1, the repository (`Arc-hicham/saint-eugene-erp-2026`) operated as three loosely coupled artifacts sharing JSON files:

```mermaid
flowchart TD
    Schemas["saint_eugene/saint_eugene/doctype/*/*.json (37 DocTypes)"] --> LocalSrv["launch_now.py (3,112-line Local HTTP Server)"]
    Schemas --> WebCompiler["encrypt_web_portal.py (4,941-line Static Portal Generator)"]
    SeedJSON["saint_eugene_2026_data.json (Flat JSON Store)"] --> LocalSrv
    SeedJSON --> WebCompiler
    UsersJSON["utilisateurs.json / utilisateurs.js (Plaintext Passwords)"] --> LocalSrv
    UsersJSON --> WebCompiler
    WebCompiler --> IndexHTML["index.html (2.05 MB Monolithic SPA)"]
    RHJS["rh_module.js"] --> IndexHTML
    WebCompiler --> GScript["GOOGLE_SHEET_AUTO_BACKUP.gs"]
```

### Key Baseline Limitations
- **Duplicated Business Rules:** Fiscal calculations (`fiscal_dz.py`, `invoice_calc.py`) were re-implemented inline inside JavaScript strings in both `launch_now.py` and `encrypt_web_portal.py`.
- **No Relational Integrity:** `saint_eugene_2026_data.json` stored flat arrays without foreign keys, ACID transactions, double-entry accounting constraints, or period locks.
- **PMS Boundary Blur:** Included room-reservation planning views instead of ingesting operational reports from **Hotix HNG**.

---

## 2. Upgraded Phase 1 Modular Architecture (HSE ERP v2.0)

HSE ERP Phase 1 reorganizes the application into a clean, layered architecture powered by Python 3.12, SQLite 3 (WAL + Foreign Keys), server-enforced RBAC/sessions, trilingual UI (`FR`/`AR` RTL/`EN`), and PyInstaller Windows executable packaging.

```mermaid
flowchart LR
    subgraph Presentation["frontend/ & components/ & localization/"]
        UI["Modular Web/Desktop UI (FR / AR RTL / EN)"]
        Comp["Reusable Tables, Filters, Charts & Print Views"]
    end

    subgraph AppLayer["application/ & backend/"]
        Entry["application/main.py & desktop_launcher.py"]
        Router["backend/api_router.py (REST JSON & File Multipart)"]
    end

    subgraph SecurityLayer["security/"]
        Auth["auth.py (PBKDF2-SHA256 + Expiring Sessions)"]
        RBAC["rbac.py (Role, Module & Action Matrix)"]
        Audit["audit.py (Append-Only Hash-Chained Audit Log)"]
        Crypto["crypto.py (Fernet AES-128-CBC + HMAC Backups)"]
    end

    subgraph DomainModules["modules/ & integrations/ & services/"]
        Hotix["modules/hotix/ + integrations/hotix_parser.py"]
        Cash["modules/cash/ (Cashier Sessions & Operations)"]
        InvExp["modules/invoices_expenses/ + OCR/Doc Scanner"]
        Bank["modules/banking/ + Statement Parser & Matcher"]
        Cheques["modules/cheques/ (8-State Cheque Lifecycle)"]
        BDL["modules/bdl_loan/ (Independent BDL Amortization)"]
        Conv["modules/conventions/ (Accommodation & Service Tariffs)"]
        HR["modules/hr_payroll/ (Date-Effective DZ CNAS/IRG)"]
        Acct["modules/accounting/ (Hybrid SCF Double-Entry & G50)"]
        Rep["modules/reporting/ (16-KPI Dashboard & XLSX/PDF/CSV)"]
        Svc["services/ (Encrypted Backup, Attachments, Exports)"]
    end

    subgraph DataLayer["database/ & migrations/"]
        DB["SQLite 3 WAL Engine (%LOCALAPPDATA%/HSE_ERP/data/hse_erp.sqlite3)"]
        Mig["Versioned SQL Migrations + Legacy JSON Importer"]
    end

    UI --> Router
    Entry --> Router
    Router --> Auth --> RBAC
    Router --> DomainModules
    DomainModules --> Audit
    DomainModules --> Svc
    DomainModules --> DB
    Mig --> DB
```

---

## 3. Directory Map & Responsibilities

- `application/` — `config.py` (environment & `%LOCALAPPDATA%\HSE_ERP` runtime directory resolution), `server.py` (threaded production WSGI/HTTP server bound to `127.0.0.1`), `desktop_launcher.py` & `main.py` (Windows `.exe` & CLI entry point with native app window / single-instance health check).
- `backend/` — `api_router.py` (authenticated REST endpoints, input validation, security headers `CSP`, `X-Content-Type-Options`, `X-Frame-Options`, CSRF/Bearer session enforcement).
- `database/` — `connection.py` (SQLite connection factory with `PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;`), `schema.py` & `migrations_runner.py` (idempotent schema migrations and safe one-time import from `saint_eugene_2026_data.json`).
- `migrations/` — Ordered SQL migration scripts (`001_core_schema.sql`, `002_scf_and_reference_seed.sql`).
- `security/` — `auth.py`, `rbac.py`, `audit.py`, `crypto.py`.
- `modules/` — Independent domain services: `hotix/`, `cash/`, `invoices_expenses/`, `banking/`, `cheques/`, `bdl_loan/`, `conventions/`, `hr_payroll/`, `accounting/`, `reporting/`.
- `integrations/` — `hotix_parser.py` (`XLSX`/`XLS`/`CSV`/`PDF` Hotix report parser), `bank_statement_parser.py` (`CPA`/`BDL` statement parser & classifier), `document_ocr.py` (PDF/image invoice metadata extractor).
- `services/` — `attachment_service.py`, `backup_service.py`, `export_service.py` (`.xlsx`, `.pdf`, `.csv`).
- `shared/` — `money.py`, `algerian_fiscal.py`, `dates.py`, `validators.py`.
- `localization/` — `fr.json`, `ar.json`, `en.json`.
- `frontend/`, `components/`, `assets/` — Clean modular UI shell, CSS design system (Light/Dark + RTL), reusable UI table/modal/chart components, official Hôtel Saint Eugène logo & `.ico`.
- `tests/` — Automated `pytest` suite covering unit and cross-module integration workflows on isolated temporary SQLite instances.
- `build/` & `release/` — PyInstaller specification (`hse_erp.spec`), icon generator, build verifier, and compiled Windows executable output (`release/HSE_ERP/HSE_ERP.exe`).
- `documentation/` — Installation manual, developer guide, test report, known limitations, and final acceptance checklist.
