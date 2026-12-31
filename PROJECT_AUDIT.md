# PROJECT AUDIT — HSE ERP (Hôtel Saint Eugène 4★ Alger)

**Audit Date:** 2026-12-26  
**Project Name:** HSE ERP  
**Organization:** Hôtel Saint Eugène (SARL — Capital 70 000 000 DA, 04 Boulevard Omar LOUNAS, Bab El Oued, Alger)  
**Scope Boundary:** Exclusively HSE ERP (`Arc-hicham/saint-eugene-erp-2026`). Zero external project dependencies or unrelated modules.

---

## 1. Technology Stack & Runtime Inventory

| Layer | Existing Implementation | Findings & Phase 1 Upgrade Target |
|---|---|---|
| **Languages** | Python 3.10+ (`3.12.16` / `3.15.2`), Vanilla JavaScript (ES2022), HTML5, CSS3, Google Apps Script (`.gs`) | Retain Python + Modular Vanilla JS/HTML/CSS (zero heavy SPA build-chain fragility; deterministic PyInstaller Windows `.exe` packaging). |
| **Frameworks** | Dual-mode: Frappe v15 DocType metadata (`saint_eugene/`) + standalone Python `http.server` (`launch_now.py`) + static SPA compiler (`encrypt_web_portal.py`) | Consolidate into a clean, modular Python WSGI/HTTP backend (`application/`, `backend/`, `modules/`, `services/`, `security/`, `database/`) serving a modular trilingual (`FR`/`AR`/`EN`) frontend (`frontend/`). |
| **Database** | Flat JSON file (`saint_eugene_2026_data.json`, 39 DocType arrays, ~195 KB) & browser `localStorage` | Upgrade to transactional **SQLite 3 (WAL mode, Foreign Keys ON)** with versioned migrations (`migrations/`) and automatic non-destructive import of all 39 existing JSON collections. |
| **Packaging** | `.bat` scripts (`LANCER_SAINT_EUGENE.bat`) launching system Python | Build a self-contained **Windows Executable (`HSE_ERP.exe`)** via PyInstaller 6.22 (Python 3.12) with custom hotel `.ico`, external `%LOCALAPPDATA%\HSE_ERP` persistence, and zero source-folder dependency. |
| **Dependencies** | Zero declared in `pyproject.toml` (`dependencies = []`); CDN Chart.js & SheetJS in browser | Declare explicit production/build dependencies (`openpyxl`, `xlrd`, `pypdf`, `pillow`, `cryptography`, `reportlab`, `pytest`, `pyinstaller`) for offline Excel/CSV/PDF import, OCR/text extraction, encrypted backups, and native PDF/Excel generation. |

---

## 2. Existing Modules & Functional Audit

### 2.1 Existing Assets Worth Preserving
1. **Official Hotel Identity & Legal Metadata (`SE Parametres Hotel`, `fiscal_dz.py`, `hotel_saint_eugene_logo.png`):**
   - Verified legal parameters: `HOTEL SAINT EUGENE` (`SARL`), RC `16/00-0990029B14`, AI `16175066192`, NIF `001416099002973`, NIS `001416170291741`, CPA Bab El Oued (`175`) RIB `004 00175 4000261090 62`.
2. **Algerian Fiscal Utilities (`saint_eugene/utils/fiscal_dz.py` & `invoice_calc.py`):**
   - Progressive Algerian cash stamp duty (`Droit de timbre`), 4★ tourist tax (`500 DZD / person / night`), accommodation VAT (`9%`) vs standard service VAT (`19%`), and French DZD amount-in-words converter.
3. **Existing Business Dataset (`saint_eugene_2026_data.json` — 235+ records across 39 collections):**
   - 6 Corporate/Agency/Walk-in Clients (SONATRACH, Air Algérie, ATM Mobilis, COSIDER, Touring Club d'Algérie, Walk-in).
   - 6 Hotel Suppliers (F&B, SONELGAZ, SEAAL, Algérie Télécom, Blanchisserie, CVC Maintenance).
   - 15 Employees, 14 HR Contracts, 24 Monthly Payslips, 3 CNAS Declarations, 60 Annual Budget lines, Customer/Supplier Invoices, Proformas, Receipts, Disbursements, Bank Operations, and Fixed Assets.

### 2.2 Architectural Weaknesses, Monoliths & Technical Debt Identified
1. **Monolithic Source Files (Critical Maintainability Defect):**
   - `encrypt_web_portal.py` (4,941 lines / 280 KB), `index.html` (4,590 lines / 2.05 MB), and `launch_now.py` (3,112 lines / 199 KB) duplicate invoice math, IRG payroll calculation, RBAC checks, and HTML templates across three places.
2. **Reservation Scope Drift vs. Hotix HNG Boundary (High Functional Gap):**
   - Earlier iterations added a 45-room reservation/occupancy grid inside `index.html`. Per business architecture, **Hotix HNG** is the hotel's reservation/PMS system; HSE ERP must **not** manage room reservations, and instead requires a dedicated **Hotix Import Module** (`XLSX`/`XLS`/`CSV`/`PDF`) keeping `Daily`, `Monthly`, and `Annual` reporting periods strictly separate and separating **reported revenue** from **actual collections**.
3. **Missing Core Financial Modules Required for Hotel Operations:**
   - **Hotix Import Engine:** No file parser, preview/staging workflow, duplicate hash/period guard, or daily/monthly/annual isolation existed.
   - **Cashier-Level Central Cash Register:** `SE Caisse Mensuelle` only tracked monthly aggregates without individual cashier sessions, bank deposits, cash-to-bank transfers, or per-operation operator/supporting-document tracking.
   - **Multi-Payment Invoice Settlement & Configurable Expense Categories:** Invoices lacked a structured partial/multi-method payment schedule, OCR/document scan ingestion, and user-manageable expense categories (15 standard hotel categories with soft deactivation).
   - **Bank Statement Import & Intelligent Reconciliation:** `SE Compte Tresorerie` mixed legacy demo accounts (`BNA`, `BEA`) with `CPA`, lacked statement file import (`XLSX`/`CSV`/`PDF`), lacked automated transaction classification, and lacked candidate matching (`Matched`, `Partially Matched`, `Unmatched`, `Unidentified`).
   - **Cheque Lifecycle Registry:** Cheques were only a text option on receipts rather than a dedicated register tracking incoming/outgoing cheques across all 8 statuses (`Received`, `Issued`, `Deposited`, `Presented`, `Cleared`, `Paid`, `Rejected`, `Cancelled`) with due alerts and cheque image attachments.
   - **Independent BDL Loan Module:** `SE Emprunt et Dette` had 1 flat record without an amortization schedule (principal vs interest breakdown), CPA-independent balance accounting, or dual repayment source control (Cash deposit vs CPA transfer without double-counting).
   - **Hotel Conventions & Contracted Tariffs:** No separation between **Accommodation Conventions** (room types & contracted tariffs) and **Service Conventions** (libellé & contracted service rates) linked to partner revenue tracking.
   - **Hybrid Algerian SCF General Accounting:** No double-entry journal engine (`Sales`, `Purchase`, `Bank`, `Cash`, `Payroll`, `General`), General Ledger, Trial Balance, reversal-only correction workflow, or monthly/annual period locking existed.
   - **Trilingual UI (`FR` / `AR` RTL / `EN`):** Interface was French-only without Arabic RTL support or English localization.

---

## 3. Security & GitHub Repository Audit Summary

- **Git Remote:** `origin -> https://github.com/Arc-hicham/saint-eugene-erp-2026.git` (branch `main`, clean working tree prior to upgrade except untracked `graphify-out/`).
- **Critical Security Findings (Detailed in `SECURITY_AUDIT.md`):**
  1. **Tracked Plaintext Credentials:** `utilisateurs.json`, `utilisateurs.js`, `encrypt_web_portal.py`, and `launch_now.py` contained plaintext passwords and a hardcoded universal master override code tracked in Git.
  2. **Header-Trusted Local API:** `launch_now.py` trusted client-supplied `user_role` / `X-User-Role` JSON/headers without server-verified session tokens or password hashes.
  3. **Flat JSON Concurrency & Integrity Risk:** Full-file JSON overwrites lacked ACID transactions, foreign-key constraints, and cryptographic backup encryption.

---

## 4. Phase 1 Remediation Strategy

1. **Preserve & Migrate:** Keep `saint_eugene/` Frappe metadata and `saint_eugene_2026_data.json` intact; migrate all existing hotel records automatically into a normalized SQLite database on first initialization.
2. **Modularize:** Factor all backend logic, SQLite repositories, security/RBAC/audit, integrations, localization, and frontend modules into the clean 18-folder project layout.
3. **Harden Security:** Remove all hardcoded passwords/master codes from source and git tracking; implement PBKDF2-HMAC-SHA256 password hashing, expiring server-side session tokens, fine-grained RBAC, hash-chained immutable audit logs, and Fernet-encrypted backups.
4. **Deliver All 12 Functional Domains + Tests + Windows `.exe`:** Implement and test every Phase 1 requirement with `pytest` on isolated test databases and package `HSE_ERP.exe` in `release/HSE_ERP/`.
