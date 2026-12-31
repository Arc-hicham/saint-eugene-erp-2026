# CHANGELOG — HSE ERP (Hôtel Saint Eugène)

All notable architectural, functional, security, and packaging changes to **HSE ERP** are documented in this file.

---

## [2.0.0-phase1] — 2026-12-26

### Added
- **Clean 18-Directory Modular Architecture:** Organized source code into `application/`, `backend/`, `modules/`, `components/`, `services/`, `database/`, `migrations/`, `integrations/`, `security/`, `shared/`, `localization/`, `assets/`, `tests/`, `scripts/`, `documentation/`, `build/`, and `release/`.
- **Transactional SQLite 3 Database & Legacy Migration:** Replaced flat JSON persistence with normalized SQLite 3 (`WAL` mode + `FOREIGN KEYS = ON`) and automated non-destructive migration of all existing hotel records from `saint_eugene_2026_data.json`.
- **Hotix HNG Import Module:** Added manual entry and `XLSX`/`XLS`/`CSV`/`PDF` import with automatic field recognition, staging preview, manual correction before confirmation, SHA-256 & period duplicate detection, original file archiving, strict `DAILY`/`MONTHLY`/`ANNUAL` separation, and separation of reported revenue from actual collections.
- **Central Hotel Cash Register (`Caisse Centrale`):** Added cashier-identified sessions, opening/closing balances, daily receipts, cash expenses, bank deposits, withdrawals, cash-to-bank transfers, physical cash count vs theoretical balance variance explanations, and daily/monthly reports.
- **Invoices, Multi-Payment Ledger, Expense Categories & OCR Scan:** Added multi-payment/partial-payment tracking (`Cash`, `Cheque`, `Bank transfer`, `CIB/card`, custom), PDF/image OCR & text extraction with manual verification, attachments, and 15+ configurable soft-deactivatable hotel expense categories.
- **Banking & Intelligent Bank Reconciliation:** Configured `CPA` operating current account and independent `BDL` loan relationship; added `XLSX`/`CSV`/`PDF` bank statement import, 10-category transaction auto-classification, and multi-factor reconciliation (`Matched`, `Partially Matched`, `Unmatched`, `Unidentified`) preserving raw bank records without auto-confirming uncertain matches.
- **Cheque Management Register:** Added incoming/outgoing cheque tracking across all 8 statuses (`Received`, `Issued`, `Deposited`, `Presented`, `Cleared`, `Paid`, `Rejected`, `Cancelled`) with cheque image attachments, monthly registers, and due-date alerts.
- **Independent BDL Loan Management:** Added loan amortization schedule (principal/interest/remaining principal) independent of CPA balance, supporting repayments via Hotel Cash Deposit or CPA Bank Transfer with database-enforced anti-double-counting.
- **Hotel Conventions & Contracted Tariffs:** Added separate Accommodation Conventions (room types & contracted rates) and Service Conventions (`libellé` & contracted service rates) with partner revenue analytics (no reservation management).
- **Date-Effective Algerian HR & Payroll:** Added essential HR employee administration, salary history, date-effective configurable Algerian CNAS (`9%` / `26%`) and progressive IRG calculations, transparent target-net to gross numeric solver with manual validation, and SCF payroll accounting proposals.
- **Hybrid Algerian SCF General Accounting:** Added customizable SCF chart of accounts, 6 journals (`Sales`, `Purchase`, `Bank`, `Cash`, `Payroll`, `General`), automatic draft proposals from operational events, balanced double-entry enforcement, reversal-only (`Extourne`) corrections for posted entries, General Ledger, Trial Balance, VAT/Stamp Duty/G50 preparation, and Period Locking/Reopening.
- **Trilingual UI (`FR` / `AR` RTL / `EN`) & Universal Exports:** Added French, Arabic (full RTL), and English interfaces, Light/Dark themes, 16-KPI Executive Dashboard, and permission-checked `.xlsx`, `.pdf`, `.csv`, and print exports across all modules and reports.
- **Enterprise Security & Encrypted Backups:** Implemented PBKDF2-HMAC-SHA256 password hashing (`310,000` iterations), expiring session tokens, Role × Module × Action RBAC, trigger-protected hash-chained immutable `audit_logs`, and Fernet-encrypted `.hsebak` backup/restore packages.
- **Standalone Windows Executable (`HSE_ERP.exe`):** Built self-contained Windows desktop executable via PyInstaller storing runtime data in `%LOCALAPPDATA%\HSE_ERP` independently of the source directory, backed by an automated `pytest` unit and integration test suite.

### Changed
- Removed reservation-planning scope from HSE ERP so **Hotix HNG** remains the hotel's sole reservation/PMS system while HSE ERP serves as the central financial, accounting, and administrative ERP.

### Security
- Removed all hardcoded passwords, backdoor master codes, and tracked plaintext credential files from active runtime and Git tracking.
