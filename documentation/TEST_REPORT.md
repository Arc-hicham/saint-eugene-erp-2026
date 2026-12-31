# TEST & ACCEPTANCE REPORT — HSE ERP (Phase 1)

**Execution Date:** 2026-12-31  
**Project:** HSE ERP — Hôtel Saint Eugène 4★ (Alger)  
**Test Interpreter:** Python `3.12.16` (`pytest 9.2.0`)  
**Isolation Guarantee:** Every automated test ran inside a fresh temporary `HSE_DATA_DIR` directory via `tests/conftest.py`. Live hotel records were **never** modified during testing.

---

## 1. Automated Unit & Integration Test Suite (`pytest`)

Command executed:
```powershell
.\.venv\Scripts\python.exe -m pytest -v
```

Result: **`11 passed in 39.97s` (100% Pass Rate, 0 Failures)**

| Test Module & Case | Requirements Verified | Status |
|---|---|---|
| `tests/test_hotix_and_cash.py::test_hotix_csv_and_xlsx_staging_correction_duplicates_and_period_separation` | Hotix HNG CSV & XLSX import, French header accent folding, staging preview, manual correction before confirmation, original file archiving, SHA-256 file duplicate rejection, period duplicate rejection, revenue vs collections variance, and strict separation of `DAILY`, `MONTHLY`, and `ANNUAL` figures (monthly/annual never added to daily). | **PASSED** |
| `tests/test_hotix_and_cash.py::test_cash_register_sessions_cpa_deposit_and_closing_variance` | Cashier session opening, daily cash receipt, petty cash expense, cash-to-CPA bank deposit mirroring on `CPA-COURANT`, theoretical vs physical cash count variance detection, rejection of unexplained variance, and closure with documented explanation. | **PASSED** |
| `tests/test_invoices_cheques_banking_bdl.py::test_invoices_proforma_ocr_and_multi_method_partial_payments` | Supplier PDF OCR/text-layer extraction (NIF, date, totals), Proforma `NON_VALIDATED` default & manual validation toggle, conversion to Customer Invoice, 9% accommodation VAT + 4★ tourist tax (500 DA/night/person), room observations, and 3 partial payments across mixed methods (`CASH`, `CHEQUE`, `BANK_TRANSFER`) transitioning `VALIDATED` → `PARTIALLY_PAID` → `PAID` (`remaining_balance = 0.00`). | **PASSED** |
| `tests/test_invoices_cheques_banking_bdl.py::test_configurable_expense_categories_cheques_and_bank_reconciliation` | Custom expense category creation, expense posting with SCF proposal, soft-deactivation preserving 100% of historical category analytics, incoming cheque lifecycle (`RECEIVED` → `DEPOSITED` → `CLEARED`), CPA bank statement CSV import preserving raw payload, 10-category classification, multi-factor reconciliation candidate scoring (never auto-confirmed), and manual reconciliation confirmation. | **PASSED** |
| `tests/test_invoices_cheques_banking_bdl.py::test_bdl_loan_independence_from_cpa_and_anti_double_counting` | 12-month BDL loan amortization schedule independent of CPA operating balance; Instalment #1 paid via `CASH_DEPOSIT` (reducing Cash only, CPA untouched) and Instalment #2 paid via `CPA_TRANSFER` (reducing CPA only, Cash untouched), proving zero double-counting. | **PASSED** |
| `tests/test_conventions_payroll_accounting.py::test_accommodation_and_service_conventions_revenue_tracking` | Separate Accommodation conventions (contracted room tariffs) and Service conventions (`libellé` + contracted service tariff) with aggregated partner invoiced/collected revenue tracking. | **PASSED** |
| `tests/test_conventions_payroll_accounting.py::test_algerian_payroll_forward_and_target_net_solver_with_scf_proposal` | Date-effective Algerian legal payroll (`DZ-LF-2022-2026`): IRG exemption `<= 30,000 DA`, CNAS 9% employee / 26% employer, numeric bisection target-net solver (`85,000 DA` net target solved within `<= 0.02 DA` without invented linear formulas), and manual validation generating SCF Payroll proposals. | **PASSED** |
| `tests/test_conventions_payroll_accounting.py::test_scf_accounting_immutability_reversals_trial_balance_g50_and_period_lock` | Unbalanced SCF entry rejection, proposal posting (`PROPOSAL` → `POSTED`), service & SQLite trigger immutability blocking modification/deletion of `POSTED` entries, reversal-only correction (`Extourne`), Trial Balance equilibrium (`total_debit == total_credit`), G50 VAT calculation, Period Locking, and Administrator Reopening. | **PASSED** |
| `tests/test_security_exports_backup_api.py::test_legacy_saint_eugene_2026_json_migration_preserves_records` | Non-destructive migration of Hôtel Saint Eugène legal/banking identifiers, partners, employees, payslips, invoices, expenses, and hotel performance history from `saint_eugene_2026_data.json` into SQLite 3. | **PASSED** |
| `tests/test_security_exports_backup_api.py::test_rbac_api_enforcement_lockout_and_immutable_audit_hash_chain` | API-level RBAC (`CONSULTANT` blocked with HTTP 403 on writes; `CAISSIER` blocked with HTTP 403 on user management), 5-attempt failed-login lockout, SQLite trigger blocking `DELETE`/`UPDATE` on `audit_logs`, and `verify_audit_chain` cryptographic SHA-256 verification. | **PASSED** |
| `tests/test_security_exports_backup_api.py::test_exports_csv_xlsx_pdf_and_encrypted_backup_restore_cycle` | Authenticated `.csv`, `.xlsx`, and `.pdf` exports via `/api/export/invoices`, passphrase-encrypted `.hsebak` (`HSE1` Fernet AES-128-CBC + HMAC-SHA256) creation, wrong-key & tampered-ciphertext rejection, and verified restoration with automatic `pre_restore_safety` backup. | **PASSED** |

---

## 2. Clean-Environment Standalone Windows EXE Verification (`HSE_ERP.exe`)

Executable tested: `release\HSE_ERP\HSE_ERP.exe` (`6,660,907` bytes, PyInstaller `6.22.3` onedir Windows x64 package with custom `assets/hse_erp.ico`).

To verify zero dependency on the developer's source folder or Python installation:
1. Copied `release\HSE_ERP\` to an isolated `%TEMP%\HSE_ERP_CleanVerify_<id>\HSE_ERP\` directory and changed working directory to `%TEMP%`.
2. Set `HSE_DATA_DIR` to `%TEMP%\HSE_ERP_CleanVerify_<id>\RuntimeData\`.
3. Executed `HSE_ERP.exe --self-test --port 18974` → **Exit code `0` (`self_test: PASSED`)**.
4. Launched `HSE_ERP.exe --headless --port 18975`:
   - Verified `GET /api/auth/bootstrap-status` returned `needs_bootstrap: true` and `hotel.raison_sociale: "HOTEL SAINT EUGENE"`, with historical invoices automatically migrated (`00001`–`00007`).
   - Completed first-run administrator setup (`POST /api/auth/setup-admin`).
   - Created Customer Partner + Customer Invoice `FAC-CLI-2026-00008` (`TTC = 67,400.00 DA`, Suite Saint Eugène `SSE`).
   - Uploaded and SHA-256 verified a PDF supporting document (`POST /api/attachments/upload`, `ID = 1`).
   - Exported `export_invoices.xlsx` (`6,890` bytes).
   - Created encrypted backup `HSE_ERP_BACKUP_20261231_171623_470738_exe_verify.hsebak` (`65,548` bytes).
5. Terminated `HSE_ERP.exe`, relaunched a fresh process on `--port 18976`, authenticated via `POST /api/auth/login`, and verified full persistence of `FAC-CLI-2026-00008` and PDF attachment `ID = 1` (`44` bytes).
