# DEVELOPER GUIDE — HSE ERP (Hôtel Saint Eugène)

This guide explains how any engineer can locate, understand, test, and safely modify each module of **HSE ERP** without touching unrelated subsystems.

---

## 1. Architectural Principles

1. **Strict Separation of Layers:**
   - **UI & Presentation (`frontend/`, `components/`, `localization/`):** Zero financial or tax formulas are trusted from the client; the browser renders state and submits user actions via `frontend/js/api.js`.
   - **API Transport (`application/server.py`, `backend/api_router.py`):** Authenticates Bearer session tokens, opens an atomic SQLite transaction (`with db_transaction() as conn:`), delegates to domain modules, and formats JSON or binary export responses.
   - **Domain Business Logic (`modules/<domain>/service.py`):** Enforces RBAC (`require_permission`), validates inputs, performs Algerian DZD `Decimal` calculations (`shared/money.py`), emits SCF accounting proposals (`modules/accounting/service.py`), and records append-only audit events (`security/audit.py`).
   - **Persistence (`database/`, `migrations/`):** Normalized SQLite 3 schema with `FOREIGN KEY`, `CHECK`, and immutability `TRIGGER` constraints.
2. **Never Edit `saint_eugene_2026_data.json` Directly for New Schema Features:** Add a numbered idempotent migration file in `migrations/` (e.g., `migrations/003_add_custom_field.sql`) — `initialize_database()` automatically tracks checksums in `schema_migrations` and runs new `.sql` files once.

---

## 2. Module-by-Module Modification Map

| Business Domain | Backend Service | Parser / Helper | Frontend View | API Prefix |
|---|---|---|---|---|
| **Executive Dashboard** | `modules/reporting/service.py` | — | `frontend/js/views_operations.js` (`renderDashboard`) | `/api/dashboard` |
| **Hotix HNG Import** | `modules/hotix/service.py` | `integrations/hotix_parser.py` | `frontend/js/views_operations.js` (`renderHotix`) | `/api/hotix/*` |
| **Central Cash Register** | `modules/cash/service.py` | — | `frontend/js/views_operations.js` (`renderCash`) | `/api/cash/*` |
| **Invoices, Proforma, OCR & Expenses** | `modules/invoices_expenses/service.py` | `integrations/document_ocr.py`, `shared/money.py` | `frontend/js/views_operations.js` (`renderInvoices`, `renderExpenses`) | `/api/invoices/*`, `/api/expenses`, `/api/expense-categories` |
| **CPA Banking & Reconciliation** | `modules/banking/service.py` | `integrations/bank_statement_parser.py` | `frontend/js/views_finance_admin.js` (`renderBanking`) | `/api/banking/*` |
| **Cheque Lifecycle (8 Statuses)** | `modules/cheques/service.py` | — | `frontend/js/views_finance_admin.js` (`renderCheques`) | `/api/cheques/*` |
| **Independent BDL Loan** | `modules/bdl_loan/service.py` | — | `frontend/js/views_finance_admin.js` (`renderBdl`) | `/api/bdl/*` |
| **Hotel Conventions** | `modules/conventions/service.py` | — | `frontend/js/views_finance_admin.js` (`renderConventions`) | `/api/conventions/*` |
| **HR & Algerian Payroll** | `modules/hr_payroll/service.py` | — | `frontend/js/views_finance_admin.js` (`renderHr`) | `/api/hr/*` |
| **Hybrid SCF Accounting & G50** | `modules/accounting/service.py` | — | `frontend/js/views_finance_admin.js` (`renderAccounting`) | `/api/accounting/*` |
| **Users, RBAC, Audit & Backups** | `security/auth.py`, `security/rbac.py`, `security/audit.py`, `services/backup_service.py` | `security/crypto.py` | `frontend/js/views_finance_admin.js` (`renderSecurity`) | `/api/security/*`, `/api/auth/*` |

---

## 3. Common Maintenance Recipes

### A. Updating Algerian Payroll Rates or IRG Brackets (New Finance Law)
Do **not** hardcode rates in Python! Payroll parameters are date-effective in `payroll_legal_params`:
- Use `POST /api/hr/legal-params` (or add a seed row in a new SQL migration) specifying `effective_from` (e.g., `"2027-01-01"`), `cnas_employee_rate`, `cnas_employer_rate`, `irg_exemption_threshold`, and `irg_brackets`.
- Historical payslips remain permanently linked to the `legal_params_id` active on their pay period.

### B. Customizing the Algerian SCF Chart of Accounts or Automatic Proposals
- Add or rename accounts via `POST /api/accounting/accounts` (`upsert_scf_account` in `modules/accounting/service.py`).
- To change how an operational transaction proposes journal lines, edit the `create_accounting_proposal(...)` call inside the originating module (`hotix`, `cash`, `invoices_expenses`, `cheques`, `bdl_loan`, or `hr_payroll`). Note that proposals always start in `PROPOSED` status so the `CHEF_COMPTABLE` or `ADMINISTRATEUR` can review/edit before posting (`POSTED`).

### C. Adding a New Column or Export Dataset
1. Add the column in a new SQL file `migrations/003_<feature>.sql`.
2. Expose it in the module's `SELECT`/`INSERT` query in `modules/<module>/service.py`.
3. Add the column tuple `(key, header_label)` to `_handle_export` in `backend/api_router.py` — CSV, Excel `.xlsx`, and A4 `.pdf` exports (`services/export_service.py`) will include it automatically.
4. Add `{ key: "...", label: "..." }` to the `window.HSEDataTable.render(...)` call in `frontend/js/`.

### D. Rebuilding the Windows Executable After Code Changes
1. Run `.venv\Scripts\python.exe -m pytest -v` to ensure zero regressions.
2. Run `.venv\Scripts\python.exe build\build_exe.py`.
3. If you added a brand-new Python package folder, append it to `hidden_imports` (or `datas` for static assets) in `build/build_exe.py`.
