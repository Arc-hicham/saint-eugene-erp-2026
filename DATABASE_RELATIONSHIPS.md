# DATABASE RELATIONSHIPS & SCHEMA DOCUMENTATION — HSE ERP

**Database Engine:** SQLite 3 (`PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA synchronous = NORMAL;`)  
**Runtime Location:** `%LOCALAPPDATA%\HSE_ERP\data\hse_erp.sqlite3` (overridable via `HSE_DATA_DIR` for isolated testing)  
**Legacy Migration:** Automatically imports all existing hotel records from `saint_eugene_2026_data.json` on first initialization via `migrations/` without altering or deleting the original JSON file.

---

## 1. Entity-Relationship Diagram (Core Financial & Administrative Domains)

```mermaid
erDiagram
    USERS ||--o{ SESSIONS : authenticates
    USERS ||--o{ AUDIT_LOGS : generates
    USERS ||--o{ CASH_OPERATIONS : records

    HOTIX_IMPORTS ||--|{ HOTIX_REPORTS : contains
    ATTACHMENTS ||--o{ HOTIX_IMPORTS : archives_original

    PARTNERS ||--o{ CONVENTIONS_ACCOMMODATION : signs
    PARTNERS ||--o{ CONVENTIONS_SERVICE : signs
    PARTNERS ||--o{ INVOICES : billed_or_bills

    EXPENSE_CATEGORIES ||--o{ INVOICES : classifies
    EXPENSE_CATEGORIES ||--o{ EXPENSES : classifies

    INVOICES ||--|{ INVOICE_LINES : details
    INVOICES ||--o{ INVOICE_PAYMENTS : settled_by
    INVOICES ||--o{ CHEQUES : linked_to
    INVOICES ||--o{ ATTACHMENTS : supported_by

    CASH_REGISTERS ||--o{ CASH_SESSIONS : opens
    CASH_SESSIONS ||--o{ CASH_OPERATIONS : logs

    BANK_ACCOUNTS ||--o{ BANK_STATEMENT_IMPORTS : imports
    BANK_STATEMENT_IMPORTS ||--|{ BANK_TRANSACTIONS : parses
    BANK_TRANSACTIONS ||--o{ BANK_RECONCILIATIONS : reconciles_with

    BDL_LOANS ||--|{ BDL_INSTALMENTS : schedules
    BDL_INSTALMENTS ||--o{ BDL_REPAYMENTS : paid_via

    EMPLOYEES ||--o{ EMPLOYEE_SALARY_HISTORY : tracks
    PAYROLL_LEGAL_PARAMS ||--o{ PAYSLIPS : governs
    EMPLOYEES ||--o{ PAYSLIPS : receives

    SCF_ACCOUNTS ||--o{ JOURNAL_LINES : posts_to
    ACCOUNTING_PERIODS ||--o{ JOURNAL_ENTRIES : controls
    JOURNAL_ENTRIES ||--|{ JOURNAL_LINES : balances
    JOURNAL_ENTRIES ||--o| JOURNAL_ENTRIES : reversed_by
```

---

## 2. Table Catalog & Referential Integrity Constraints

### 2.1 System, Security & Documents
1. **`schema_migrations`** (`version PK`, `applied_at`, `checksum`) — Tracks applied SQL/Python migrations.
2. **`hotel_settings`** (`id PK`, `raison_sociale`, `forme_juridique`, `capital_social`, `adresse`, `rc`, `ai`, `nif`, `nis`, `cpa_rib`, `cnas_employer_no`, `room_capacity`, `vat_accommodation`, `vat_standard`, `tourist_tax_rate`, `default_language`, `updated_at`) — Official Hôtel Saint Eugène 4★ legal & tax parameters.
3. **`users`** (`id PK`, `username UNIQUE`, `full_name`, `email`, `role`, `password_hash`, `password_salt`, `iterations`, `is_active`, `failed_attempts`, `locked_until`, `must_change_password`, `last_login_at`, `created_at`).
4. **`sessions`** (`token_hash PK`, `user_id FK -> users.id`, `created_at`, `expires_at`, `ip_address`, `user_agent`, `is_revoked`).
5. **`role_permissions`** (`role`, `module`, `action`, `allowed`, `PRIMARY KEY (role, module, action)`).
6. **`audit_logs`** (`id PK AUTOINCREMENT`, `timestamp`, `user_id`, `username`, `role`, `action_type`, `module`, `entity_type`, `entity_id`, `before_json`, `after_json`, `reason`, `prev_hash`, `entry_hash`) — Protected by `BEFORE UPDATE` and `BEFORE DELETE` SQLite triggers (`RAISE(ABORT, 'Audit logs are immutable')`).
7. **`attachments`** (`id PK`, `entity_type`, `entity_id`, `original_filename`, `stored_path`, `mime_type`, `size_bytes`, `sha256_hash`, `doc_category`, `ocr_extracted_json`, `uploaded_by FK -> users.id`, `uploaded_at`).

### 2.2 Hotix HNG Operational Revenue Import (No Reservation Management)
8. **`hotix_imports`** (`id PK`, `import_ref UNIQUE`, `source_type` [`FILE_XLSX`, `FILE_XLS`, `FILE_CSV`, `FILE_PDF`, `MANUAL`], `period_granularity` [`DAILY`, `MONTHLY`, `ANNUAL`], `period_start`, `period_end`, `file_sha256`, `attachment_id FK -> attachments.id`, `status` [`PREVIEW`, `CONFIRMED`, `CANCELLED`], `imported_by FK -> users.id`, `imported_at`, `notes`).
9. **`hotix_reports`** (`id PK`, `import_id FK -> hotix_imports.id`, `period_granularity` [`DAILY`, `MONTHLY`, `ANNUAL`], `report_date`, `period_key`, `accommodation_revenue_ht`, `restaurant_revenue_ht`, `other_services_revenue_ht`, `total_revenue_ht`, `reported_taxes`, `total_revenue_ttc`, `occupied_rooms`, `available_rooms`, `occupancy_rate`, `cash_collections`, `cib_card_collections`, `transfer_collections`, `cheque_collections`, `total_collections`, `uncollected_variance`, `UNIQUE(period_granularity, period_key)`).
   - *Rule Enforced:* `DAILY`, `MONTHLY`, and `ANNUAL` rows are queried strictly by `period_granularity` — cumulative monthly or annual reports are **never** added to daily figures, and `total_revenue_ttc` is tracked independently from `total_collections`.

### 2.3 Central Cash Management (`Caisse Centrale`)
10. **`cash_registers`** (`id PK`, `code UNIQUE`, `name`, `scf_account`, `current_balance`, `is_active`).
11. **`cash_sessions`** (`id PK`, `session_ref UNIQUE`, `register_id FK -> cash_registers.id`, `cashier_user_id FK -> users.id`, `cashier_name`, `session_date`, `opening_balance`, `total_receipts`, `total_expenses`, `total_bank_deposits`, `total_withdrawals`, `theoretical_closing`, `actual_cash_count`, `cash_difference`, `difference_explanation`, `status` [`OPEN`, `CLOSED`, `APPROVED`], `closed_at`).
12. **`cash_operations`** (`id PK`, `op_ref UNIQUE`, `register_id FK -> cash_registers.id`, `session_id FK -> cash_sessions.id`, `op_date`, `op_type` [`OPENING`, `DAILY_RECEIPT`, `CASH_EXPENSE`, `BANK_DEPOSIT`, `CASH_WITHDRAWAL`, `CASH_TO_BANK_TRANSFER`, `BDL_CASH_REPAYMENT`], `direction` [`IN`, `OUT`], `amount`, `category`, `operator_id FK -> users.id`, `operator_name`, `description`, `related_entity_type`, `related_entity_id`, `attachment_id FK -> attachments.id`, `created_at`).

### 2.4 Partners, Conventions, Invoices, Multi-Payments & Expenses
13. **`partners`** (`id PK`, `partner_code UNIQUE`, `partner_type` [`CUSTOMER`, `SUPPLIER`, `BOTH`], `category` [`CORPORATE`, `AGENCY`, `WALKIN`, `SUPPLIER`], `legal_name`, `nif`, `nis`, `rc`, `ai`, `rib`, `phone`, `email`, `address`, `payment_terms_days`, `is_active`).
14. **`conventions_accommodation`** (`id PK`, `contract_no UNIQUE`, `partner_id FK -> partners.id`, `start_date`, `end_date`, `room_rates_json`, `conditions`, `payment_terms`, `status` [`ACTIVE`, `EXPIRED`, `SUSPENDED`]).
15. **`conventions_service`** (`id PK`, `contract_no UNIQUE`, `partner_id FK -> partners.id`, `service_label`, `contracted_rate`, `vat_rate`, `start_date`, `end_date`, `conditions`, `status` [`ACTIVE`, `EXPIRED`, `SUSPENDED`]).
16. **`expense_categories`** (`id PK`, `code UNIQUE`, `name_fr`, `name_ar`, `name_en`, `scf_account`, `is_active`, `is_system`) — Seeded with all 15 required hotel categories; supports adding, editing, and soft-deactivating (`is_active = 0`) without breaking historical invoices/expenses.
17. **`invoices`** (`id PK`, `invoice_no UNIQUE`, `doc_type` [`CUSTOMER_INVOICE`, `PROFORMA`, `SUPPLIER_INVOICE`], `partner_id FK -> partners.id`, `convention_type`, `convention_id`, `expense_category_id FK -> expense_categories.id`, `issue_date`, `due_date`, `payment_method_expected`, `subtotal_ht`, `vat_amount`, `tourist_tax`, `stamp_duty`, `total_ttc`, `paid_amount`, `remaining_balance`, `amount_in_words`, `status` [`DRAFT`, `NON_VALIDATED`, `VALIDATED`, `PARTIALLY_PAID`, `PAID`, `OVERDUE`, `CANCELLED`], `ocr_source_attachment_id FK -> attachments.id`, `notes`, `created_by FK -> users.id`, `approved_by FK -> users.id`, `created_at`, `updated_at`).
18. **`invoice_lines`** (`id PK`, `invoice_id FK -> invoices.id ON DELETE CASCADE`, `line_no`, `item_type`, `description`, `quantity`, `nights_or_units`, `unit_price`, `vat_rate`, `line_ht`, `line_vat`, `tourist_tax`, `line_ttc`, `room_observation`).
19. **`invoice_payments`** (`id PK`, `payment_ref UNIQUE`, `invoice_id FK -> invoices.id`, `payment_date`, `amount`, `payment_method` [`CASH`, `CHEQUE`, `BANK_TRANSFER`, `CIB_CARD`, `OTHER`], `cash_operation_id FK -> cash_operations.id`, `bank_transaction_id FK -> bank_transactions.id`, `cheque_id FK -> cheques.id`, `voucher_attachment_id FK -> attachments.id`, `recorded_by FK -> users.id`, `notes`).
20. **`expenses`** (`id PK`, `expense_ref UNIQUE`, `expense_date`, `category_id FK -> expense_categories.id`, `supplier_id FK -> partners.id`, `description`, `amount_ht`, `vat_rate`, `vat_amount`, `stamp_duty`, `amount_ttc`, `paid_amount`, `remaining_balance`, `payment_method`, `status`, `attachment_id FK -> attachments.id`, `created_by FK -> users.id`).

### 2.5 Banking, Intelligent Reconciliation, Cheques & Independent BDL Loan
21. **`bank_accounts`** (`id PK`, `code UNIQUE`, `bank_name`, `account_name`, `account_role` [`CURRENT_OPERATING`, `LOAN_RELATIONSHIP`, `OTHER`], `rib`, `scf_account`, `opening_balance`, `current_balance`, `currency`, `is_active`) — Configured initially with **CPA** (`CURRENT_OPERATING`, RIB `004 00175 4000261090 62`) and **BDL** (`LOAN_RELATIONSHIP`, independent from CPA balance).
22. **`bank_statement_imports`** (`id PK`, `import_ref UNIQUE`, `bank_account_id FK -> bank_accounts.id`, `source_format`, `file_sha256`, `attachment_id FK -> attachments.id`, `period_start`, `period_end`, `imported_by FK -> users.id`, `imported_at`).
23. **`bank_transactions`** (`id PK`, `tx_ref`, `bank_account_id FK -> bank_accounts.id`, `statement_import_id FK -> bank_statement_imports.id`, `operation_date`, `value_date`, `description`, `debit`, `credit`, `running_balance`, `suggested_class`, `confirmed_class`, `reconciliation_status` [`UNMATCHED`, `SUGGESTED`, `PARTIALLY_MATCHED`, `MATCHED`, `UNIDENTIFIED`], `matched_amount`, `raw_payload_json`, `created_at`) — Preserves original imported statement row immutably in `raw_payload_json`.
24. **`bank_reconciliations`** (`id PK`, `bank_transaction_id FK -> bank_transactions.id`, `target_type` [`INVOICE`, `PAYMENT`, `CASH_DEPOSIT`, `CIB_RECEIPT`, `CHEQUE`, `JOURNAL_ENTRY`], `target_id`, `matched_amount`, `confidence_score`, `status` [`SUGGESTED`, `CONFIRMED`, `REJECTED`], `reconciled_by FK -> users.id`, `reconciled_at`, `notes`).
25. **`cheques`** (`id PK`, `cheque_no`, `direction` [`INCOMING`, `OUTGOING`], `bank_name`, `issuer_or_beneficiary`, `partner_id FK -> partners.id`, `amount`, `issue_date`, `due_date`, `related_invoice_id FK -> invoices.id`, `related_payment_id FK -> invoice_payments.id`, `image_attachment_id FK -> attachments.id`, `status` [`RECEIVED`, `ISSUED`, `DEPOSITED`, `PRESENTED`, `CLEARED`, `PAID`, `REJECTED`, `CANCELLED`], `notes`, `created_by FK -> users.id`, `updated_at`).
26. **`bdl_loans`** (`id PK`, `loan_ref UNIQUE`, `lender_bank` [`BDL`], `principal_amount`, `start_date`, `duration_months`, `annual_interest_rate`, `remaining_principal`, `scf_loan_account` [`164000`], `status`, `contract_attachment_id FK -> attachments.id`).
27. **`bdl_instalments`** (`id PK`, `loan_id FK -> bdl_loans.id ON DELETE CASCADE`, `instalment_no`, `due_date`, `scheduled_amount`, `principal_component`, `interest_component`, `remaining_principal_after`, `paid_amount`, `status` [`UNPAID`, `PARTIALLY_PAID`, `PAID`, `LATE`], `UNIQUE(loan_id, instalment_no)`).
28. **`bdl_repayments`** (`id PK`, `repayment_ref UNIQUE`, `loan_id FK -> bdl_loans.id`, `instalment_id FK -> bdl_instalments.id`, `payment_date`, `amount`, `principal_paid`, `interest_paid`, `payment_source` [`CASH_DEPOSIT`, `CPA_TRANSFER`], `cash_operation_id UNIQUE FK -> cash_operations.id`, `bank_transaction_id UNIQUE FK -> bank_transactions.id`, `receipt_attachment_id FK -> attachments.id`, `recorded_by FK -> users.id`, `CHECK ((payment_source = 'CASH_DEPOSIT' AND cash_operation_id IS NOT NULL AND bank_transaction_id IS NULL) OR (payment_source = 'CPA_TRANSFER' AND bank_transaction_id IS NOT NULL AND cash_operation_id IS NULL))`).

### 2.6 Human Resources, Date-Effective Algerian Payroll & Hybrid SCF Accounting
29. **`employees`** (`id PK`, `matricule UNIQUE`, `full_name`, `position`, `department`, `recruitment_date`, `exit_date`, `contract_type`, `contract_ref`, `payment_method`, `cnas_number`, `base_salary`, `target_net_salary`, `allowances_taxable`, `allowances_cnas_exempt`, `status` [`ACTIVE`, `EXITED`, `SUSPENDED`]).
30. **`employee_salary_history`** (`id PK`, `employee_id FK -> employees.id`, `effective_date`, `base_salary`, `target_net_salary`, `reason`, `recorded_by FK -> users.id`).
31. **`payroll_legal_params`** (`id PK`, `code UNIQUE`, `effective_from`, `effective_to`, `cnas_employee_rate`, `cnas_employer_rate`, `irg_exemption_threshold`, `irg_smoothing_upper`, `irg_abatement_rate`, `irg_abatement_min`, `irg_abatement_max`, `irg_brackets_json`, `is_verified`, `notes`).
32. **`payslips`** (`id PK`, `payslip_ref UNIQUE`, `period_month`, `employee_id FK -> employees.id`, `legal_params_id FK -> payroll_legal_params.id`, `calculation_mode` [`FROM_BASE`, `FROM_TARGET_NET`], `base_salary`, `bonuses_cotisable`, `allowances_taxable`, `allowances_exempt`, `gross_salary`, `cnas_employee`, `taxable_income`, `irg_amount`, `other_deductions`, `net_salary`, `cnas_employer`, `total_employer_cost`, `calculation_details_json`, `validation_status` [`DRAFT`, `VALIDATED`], `payment_status` [`UNPAID`, `PAID`], `payment_method`, `UNIQUE(period_month, employee_id)`).
33. **`scf_accounts`** (`code PK`, `label_fr`, `label_ar`, `label_en`, `scf_class`, `account_type`, `is_custom`, `is_active`).
34. **`accounting_periods`** (`period_key PK`, `period_type` [`MONTHLY`, `ANNUAL`], `start_date`, `end_date`, `status` [`OPEN`, `LOCKED`], `locked_by`, `locked_at`, `reopened_by`, `reopen_reason`).
35. **`journal_entries`** (`id PK`, `entry_no UNIQUE`, `journal_code` [`SALES`, `PURCHASE`, `BANK`, `CASH`, `PAYROLL`, `GENERAL`], `entry_date`, `period_key FK -> accounting_periods.period_key`, `description`, `source_module`, `source_id`, `event_type`, `total_debit`, `total_credit`, `status` [`PROPOSAL`, `POSTED`, `REVERSED`], `reversal_of_id FK -> journal_entries.id`, `reversed_by_entry_id`, `created_by FK -> users.id`, `approved_by FK -> users.id`, `posted_at`).
36. **`journal_lines`** (`id PK`, `entry_id FK -> journal_entries.id ON DELETE CASCADE`, `line_no`, `account_code FK -> scf_accounts.code`, `partner_id FK -> partners.id`, `label`, `debit`, `credit`).
