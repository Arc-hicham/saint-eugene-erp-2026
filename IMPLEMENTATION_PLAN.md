# IMPLEMENTATION PLAN — HSE ERP (PHASE 1)

**Project:** HSE ERP (Hôtel Saint Eugène 4★ Alger)  
**Phase Boundary:** Phase 1 only — Application Upgrade, Security Hardening, Clean Source Organization, Functional Completion (Hotix, Cash, Invoices/Expenses/OCR, Banking/Reconciliation, Cheques, Independent BDL Loan, Conventions, HR/Payroll, Hybrid SCF Accounting, Trilingual UI/Dashboards/Exports), Automated Testing, GitHub Sync, and Functional Windows Executable (`HSE_ERP.exe`).  
*Explicitly Excluded from Phase 1:* Hybrid Portable ERP Server, SSD migration, public remote tunneling, and production multi-site synchronization infrastructure.

---

## Execution Milestones

### Stage 1 — Audit & Architecture Documentation (Completed)
- Inspect existing Python, JS, Frappe DocType schemas, `saint_eugene_2026_data.json`, and Git repository (`Arc-hicham/saint-eugene-erp-2026`).
- Produce `PROJECT_AUDIT.md`, `CURRENT_ARCHITECTURE.md`, `SECURITY_AUDIT.md`, `DATABASE_RELATIONSHIPS.md`, `IMPLEMENTATION_PLAN.md`, and `CHANGELOG.md`.

### Stage 2 — Modular Core, SQLite WAL Engine, Migrations & Security Architecture
- Build `application/config.py` resolving `%LOCALAPPDATA%\HSE_ERP` (`data/`, `attachments/`, `backups/`, `config/`, `logs/`) independently of the developer's source directory.
- Build `database/connection.py`, `migrations/001_core_schema.sql`, `migrations/002_scf_and_reference_seed.sql`, and `database/migrations_runner.py` including non-destructive migration of all existing hotel data from `saint_eugene_2026_data.json`.
- Build `security/auth.py` (PBKDF2-HMAC-SHA256 password hashing, zero hardcoded credentials, first-run bootstrap, session expiration & lockout), `security/rbac.py` (Role × Module × Action enforcement), `security/audit.py` (immutable trigger-protected hash-chained audit trail), and `security/crypto.py` (Fernet AES+HMAC encrypted `.hsebak` backups).

### Stage 3 — Operational Financial Modules (Hotix, Cash, Invoices/Expenses, Banking, Cheques, BDL Loan)
- **Hotix Import (`modules/hotix/` & `integrations/hotix_parser.py`):** Manual entry + `XLSX`/`XLS`/`CSV`/`PDF` import with field recognition, preview staging, manual edit before confirm, SHA-256 + period duplicate block, file archiving, strict `DAILY`/`MONTHLY`/`ANNUAL` separation, and revenue vs collection separation.
- **Cash Management (`modules/cash/`):** Cashier sessions, opening balance, receipts, cash expenses, bank deposits, withdrawals, cash-to-bank transfers, theoretical vs physical count variance & explanation, daily/monthly reports.
- **Invoices & Expenses (`modules/invoices_expenses/` & `integrations/document_ocr.py`):** Customer/Supplier/Proforma invoices, scan/OCR extraction with manual verification, attachments, multi-payment/partial-payment ledger (`Cash`, `Cheque`, `Bank transfer`, `CIB/card`, custom), and 15+ configurable soft-deactivatable expense categories.
- **Banking & Intelligent Reconciliation (`modules/banking/` & `integrations/bank_statement_parser.py`):** `CPA` operating account + `BDL` loan relationship, statement import (`XLSX`/`CSV`/`PDF`), auto-classification (10 categories), multi-factor candidate matching (`Matched`, `Partially Matched`, `Unmatched`, `Unidentified`) without auto-confirming uncertain matches.
- **Cheque Management (`modules/cheques/`):** Incoming/outgoing cheques, 8 lifecycle statuses, invoice/payment linkage, cheque image attachments, monthly register, and due-date alerts.
- **Independent BDL Loan (`modules/bdl_loan/`):** Amortization schedule (principal/interest/remaining), independent from CPA balance, repayment via Hotel Cash Deposit or CPA Bank Transfer with database-enforced anti-double-counting.

### Stage 4 — Conventions, HR/Payroll, Hybrid SCF Accounting, Reporting & Trilingual Localization
- **Hotel Conventions (`modules/conventions/`):** Accommodation conventions (contracted room rates) & Service conventions (service libellé & contracted rates) with partner invoiced revenue analytics (no reservation management).
- **HR & Payroll (`modules/hr_payroll/`):** Essential employee directory, salary history, date-effective verified Algerian CNAS (`9%` / `26%`) & IRG parameters, forward and verified numeric target-net calculation with full formula breakdown & manual validation, paid/unpaid tracking, and payroll accounting proposals.
- **General Accounting (`modules/accounting/`):** Algerian SCF chart of accounts, 6 journals, automatic accounting proposals from all operational events, review/edit/approve workflow, balanced-entry & duplicate-posting guards, immutable posted entries with Reversal (`Extourne`) corrections, General Ledger, Trial Balance, VAT/Stamp Duty/G50 preparation, and Period Locking/Reopening.
- **Reporting & Trilingual UI (`modules/reporting/`, `localization/`, `frontend/`):** 16-KPI General Management Dashboard, universal table/report filters, sorting, pagination, print, `.xlsx`, `.pdf`, and `.csv` exports respecting RBAC, and complete `FR` / `AR` (RTL) / `EN` localization with Light & Dark themes.

### Stage 5 — Automated Testing, Windows Executable Packaging & GitHub Update
- Run `pytest` unit and cross-module integration tests (`tests/`) against isolated temporary databases.
- Package `HSE_ERP.exe` via PyInstaller (`build/build_exe.py`), generate official hotel `.ico`, and verify clean-environment execution, login, SQLite persistence across restarts, attachments, imports/exports, and encrypted backup/restore.
- Clean tracked secrets from Git, update `.gitignore`, write `README.md`, `DEVELOPER_GUIDE.md`, `documentation/INSTALLATION_MANUAL.md`, `documentation/TEST_REPORT.md`, `documentation/KNOWN_LIMITATIONS.md`, and `documentation/FINAL_IMPLEMENTATION_CHECKLIST.md`, and synchronize with GitHub.
