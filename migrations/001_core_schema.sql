-- =============================================================================
-- HSE ERP (Hôtel Saint Eugène) — Migration 001: Core Relational Schema
-- Engine: SQLite 3 (WAL + Foreign Keys ON)
-- =============================================================================

CREATE TABLE IF NOT EXISTS schema_migrations (
    version TEXT PRIMARY KEY,
    applied_at TEXT NOT NULL,
    checksum TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS hotel_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    hotel_name TEXT NOT NULL DEFAULT 'Hôtel Saint Eugène 4★ - Alger',
    raison_sociale TEXT NOT NULL DEFAULT 'HOTEL SAINT EUGENE',
    forme_juridique TEXT NOT NULL DEFAULT 'SARL',
    capital_social TEXT NOT NULL DEFAULT '70 000 000 DA',
    adresse TEXT NOT NULL DEFAULT '04, Boulevard Omar LOUNAS, Bab El Oued, Alger',
    telephone TEXT NOT NULL DEFAULT '+213 (0) 770 05 95 43',
    email_general TEXT NOT NULL DEFAULT 'contact@sainteugenehotel.com',
    email_direction TEXT NOT NULL DEFAULT 'general.manager@sainteugenehotel.com',
    email_reservation TEXT NOT NULL DEFAULT 'reservation@sainteugenehotel.com',
    rc TEXT NOT NULL DEFAULT '16/00-0990029B14',
    ai TEXT NOT NULL DEFAULT '16175066192',
    nif TEXT NOT NULL DEFAULT '001416099002973',
    nis TEXT NOT NULL DEFAULT '001416170291741',
    cpa_bank_name TEXT NOT NULL DEFAULT 'Crédit Populaire d''Algérie (CPA)',
    cpa_agency TEXT NOT NULL DEFAULT 'CPA Bab El Oued (175)',
    cpa_rib TEXT NOT NULL DEFAULT '004 00175 4000261090 62',
    cnas_employer_no TEXT NOT NULL DEFAULT '16 4458 92 01',
    room_capacity INTEGER NOT NULL DEFAULT 45,
    vat_accommodation REAL NOT NULL DEFAULT 9.0,
    vat_standard REAL NOT NULL DEFAULT 19.0,
    tourist_tax_rate REAL NOT NULL DEFAULT 500.0,
    stamp_duty_enabled INTEGER NOT NULL DEFAULT 1,
    stamp_duty_cap REAL NOT NULL DEFAULT 10000.0,
    default_language TEXT NOT NULL DEFAULT 'fr',
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- -----------------------------------------------------------------------------
-- SECURITY, USERS, SESSIONS, RBAC & IMMUTABLE AUDIT LOGS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    email TEXT DEFAULT '',
    role TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    password_salt TEXT NOT NULL,
    iterations INTEGER NOT NULL DEFAULT 310000,
    is_active INTEGER NOT NULL DEFAULT 1,
    failed_attempts INTEGER NOT NULL DEFAULT 0,
    locked_until TEXT DEFAULT NULL,
    must_change_password INTEGER NOT NULL DEFAULT 0,
    last_login_at TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    ip_address TEXT DEFAULT '',
    user_agent TEXT DEFAULT '',
    is_revoked INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS role_permissions (
    role TEXT NOT NULL,
    module TEXT NOT NULL,
    action TEXT NOT NULL,
    allowed INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (role, module, action)
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp TEXT NOT NULL,
    user_id INTEGER DEFAULT NULL,
    username TEXT NOT NULL,
    role TEXT NOT NULL,
    action_type TEXT NOT NULL,
    module TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    before_json TEXT DEFAULT NULL,
    after_json TEXT DEFAULT NULL,
    reason TEXT DEFAULT '',
    prev_hash TEXT NOT NULL,
    entry_hash TEXT NOT NULL
);

CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_update
BEFORE UPDATE ON audit_logs
BEGIN
    SELECT RAISE(ABORT, 'SECURITY VIOLATION: audit_logs records are append-only and immutable.');
END;

CREATE TRIGGER IF NOT EXISTS trg_audit_logs_no_delete
BEFORE DELETE ON audit_logs
BEGIN
    SELECT RAISE(ABORT, 'SECURITY VIOLATION: audit_logs records cannot be deleted.');
END;

CREATE TABLE IF NOT EXISTS attachments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entity_type TEXT NOT NULL,
    entity_id TEXT NOT NULL,
    original_filename TEXT NOT NULL,
    stored_filename TEXT NOT NULL,
    mime_type TEXT NOT NULL,
    size_bytes INTEGER NOT NULL,
    sha256_hash TEXT NOT NULL,
    doc_category TEXT NOT NULL DEFAULT 'SUPPORTING_DOC',
    ocr_extracted_json TEXT DEFAULT NULL,
    uploaded_by INTEGER REFERENCES users(id),
    uploaded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_attachments_entity ON attachments(entity_type, entity_id);

-- -----------------------------------------------------------------------------
-- HOTIX HNG IMPORT MODULE (DAILY / MONTHLY / ANNUAL STRICTLY SEPARATED)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS hotix_imports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    import_ref TEXT NOT NULL UNIQUE,
    source_type TEXT NOT NULL CHECK (source_type IN ('FILE_XLSX', 'FILE_XLS', 'FILE_CSV', 'FILE_PDF', 'MANUAL')),
    period_granularity TEXT NOT NULL CHECK (period_granularity IN ('DAILY', 'MONTHLY', 'ANNUAL')),
    period_start TEXT NOT NULL,
    period_end TEXT NOT NULL,
    original_filename TEXT DEFAULT '',
    file_sha256 TEXT DEFAULT NULL,
    attachment_id INTEGER REFERENCES attachments(id),
    staging_payload_json TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('PREVIEW', 'CONFIRMED', 'CANCELLED')) DEFAULT 'PREVIEW',
    imported_by INTEGER REFERENCES users(id),
    imported_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    confirmed_at TEXT DEFAULT NULL,
    notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS hotix_reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    import_id INTEGER NOT NULL REFERENCES hotix_imports(id) ON DELETE RESTRICT,
    period_granularity TEXT NOT NULL CHECK (period_granularity IN ('DAILY', 'MONTHLY', 'ANNUAL')),
    report_date TEXT NOT NULL,
    period_key TEXT NOT NULL,
    accommodation_revenue_ht REAL NOT NULL DEFAULT 0.0,
    restaurant_revenue_ht REAL NOT NULL DEFAULT 0.0,
    other_services_revenue_ht REAL NOT NULL DEFAULT 0.0,
    total_revenue_ht REAL NOT NULL DEFAULT 0.0,
    reported_taxes REAL NOT NULL DEFAULT 0.0,
    tourist_tax REAL NOT NULL DEFAULT 0.0,
    total_revenue_ttc REAL NOT NULL DEFAULT 0.0,
    occupied_rooms INTEGER NOT NULL DEFAULT 0,
    available_rooms INTEGER NOT NULL DEFAULT 45,
    occupancy_rate REAL NOT NULL DEFAULT 0.0,
    cash_collections REAL NOT NULL DEFAULT 0.0,
    cib_card_collections REAL NOT NULL DEFAULT 0.0,
    transfer_collections REAL NOT NULL DEFAULT 0.0,
    cheque_collections REAL NOT NULL DEFAULT 0.0,
    total_collections REAL NOT NULL DEFAULT 0.0,
    outstanding_balance REAL NOT NULL DEFAULT 0.0,
    notes TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (period_granularity, period_key)
);

-- -----------------------------------------------------------------------------
-- CENTRAL CASH MANAGEMENT WITH CASHIER IDENTIFICATION
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS cash_registers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    scf_account TEXT NOT NULL DEFAULT '531000',
    opening_balance REAL NOT NULL DEFAULT 0.0,
    current_balance REAL NOT NULL DEFAULT 0.0,
    is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS cash_sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    session_ref TEXT NOT NULL UNIQUE,
    register_id INTEGER NOT NULL REFERENCES cash_registers(id),
    cashier_user_id INTEGER REFERENCES users(id),
    cashier_name TEXT NOT NULL,
    session_date TEXT NOT NULL,
    opening_balance REAL NOT NULL DEFAULT 0.0,
    total_receipts REAL NOT NULL DEFAULT 0.0,
    total_expenses REAL NOT NULL DEFAULT 0.0,
    total_bank_deposits REAL NOT NULL DEFAULT 0.0,
    total_withdrawals REAL NOT NULL DEFAULT 0.0,
    theoretical_closing REAL NOT NULL DEFAULT 0.0,
    actual_cash_count REAL DEFAULT NULL,
    cash_difference REAL NOT NULL DEFAULT 0.0,
    difference_explanation TEXT DEFAULT '',
    status TEXT NOT NULL CHECK (status IN ('OPEN', 'CLOSED', 'APPROVED')) DEFAULT 'OPEN',
    opened_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    closed_at TEXT DEFAULT NULL
);

CREATE TABLE IF NOT EXISTS cash_operations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    op_ref TEXT NOT NULL UNIQUE,
    register_id INTEGER NOT NULL REFERENCES cash_registers(id),
    session_id INTEGER REFERENCES cash_sessions(id),
    op_date TEXT NOT NULL,
    op_type TEXT NOT NULL CHECK (op_type IN (
        'OPENING', 'DAILY_RECEIPT', 'CASH_EXPENSE', 'BANK_DEPOSIT',
        'CASH_WITHDRAWAL', 'CASH_TO_BANK_TRANSFER', 'BDL_CASH_REPAYMENT'
    )),
    direction TEXT NOT NULL CHECK (direction IN ('IN', 'OUT')),
    amount REAL NOT NULL CHECK (amount >= 0),
    category TEXT NOT NULL DEFAULT 'Général',
    operator_id INTEGER REFERENCES users(id),
    operator_name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    related_entity_type TEXT DEFAULT NULL,
    related_entity_id TEXT DEFAULT NULL,
    attachment_id INTEGER REFERENCES attachments(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_cash_ops_date ON cash_operations(op_date, register_id);

-- -----------------------------------------------------------------------------
-- PARTNERS, HOTEL CONVENTIONS, EXPENSE CATEGORIES, INVOICES & MULTI-PAYMENTS
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS partners (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    partner_code TEXT NOT NULL UNIQUE,
    partner_type TEXT NOT NULL CHECK (partner_type IN ('CUSTOMER', 'SUPPLIER', 'BOTH')),
    category TEXT NOT NULL DEFAULT 'CORPORATE',
    legal_name TEXT NOT NULL,
    nif TEXT DEFAULT '',
    nis TEXT DEFAULT '',
    rc TEXT DEFAULT '',
    ai TEXT DEFAULT '',
    rib TEXT DEFAULT '',
    phone TEXT DEFAULT '',
    email TEXT DEFAULT '',
    address TEXT DEFAULT '',
    payment_terms_days INTEGER NOT NULL DEFAULT 30,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS conventions_accommodation (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    contract_no TEXT NOT NULL UNIQUE,
    partner_id INTEGER NOT NULL REFERENCES partners(id),
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    room_rates_json TEXT NOT NULL,
    conditions TEXT DEFAULT '',
    payment_terms TEXT DEFAULT '30 jours fin de mois',
    status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'EXPIRED', 'SUSPENDED')) DEFAULT 'ACTIVE',
    created_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS conventions_service (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    contract_no TEXT NOT NULL UNIQUE,
    partner_id INTEGER NOT NULL REFERENCES partners(id),
    service_label TEXT NOT NULL,
    contracted_rate REAL NOT NULL CHECK (contracted_rate >= 0),
    vat_rate REAL NOT NULL DEFAULT 19.0,
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    conditions TEXT DEFAULT '',
    status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'EXPIRED', 'SUSPENDED')) DEFAULT 'ACTIVE',
    created_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS expense_categories (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    name_fr TEXT NOT NULL,
    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,
    scf_account TEXT NOT NULL DEFAULT '600000',
    is_active INTEGER NOT NULL DEFAULT 1,
    is_system INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS payment_methods_config (
    code TEXT PRIMARY KEY,
    name_fr TEXT NOT NULL,
    name_ar TEXT NOT NULL,
    name_en TEXT NOT NULL,
    scf_account TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS invoices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_no TEXT NOT NULL UNIQUE,
    external_ref TEXT DEFAULT '',
    doc_type TEXT NOT NULL CHECK (doc_type IN ('CUSTOMER_INVOICE', 'PROFORMA', 'SUPPLIER_INVOICE')),
    partner_id INTEGER NOT NULL REFERENCES partners(id),
    convention_type TEXT DEFAULT NULL CHECK (convention_type IN (NULL, 'ACCOMMODATION', 'SERVICE')),
    convention_id INTEGER DEFAULT NULL,
    expense_category_id INTEGER REFERENCES expense_categories(id),
    issue_date TEXT NOT NULL,
    due_date TEXT NOT NULL,
    payment_method_expected TEXT NOT NULL DEFAULT 'BANK_TRANSFER',
    subtotal_ht REAL NOT NULL DEFAULT 0.0,
    vat_amount REAL NOT NULL DEFAULT 0.0,
    tourist_tax REAL NOT NULL DEFAULT 0.0,
    stamp_duty REAL NOT NULL DEFAULT 0.0,
    total_ttc REAL NOT NULL DEFAULT 0.0,
    paid_amount REAL NOT NULL DEFAULT 0.0,
    remaining_balance REAL NOT NULL DEFAULT 0.0,
    amount_in_words TEXT DEFAULT '',
    status TEXT NOT NULL CHECK (status IN (
        'DRAFT', 'NON_VALIDATED', 'VALIDATED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED'
    )) DEFAULT 'DRAFT',
    ocr_source_attachment_id INTEGER REFERENCES attachments(id),
    notes TEXT DEFAULT '',
    created_by INTEGER REFERENCES users(id),
    approved_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_invoices_type_date ON invoices(doc_type, issue_date);

CREATE TABLE IF NOT EXISTS invoice_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
    line_no INTEGER NOT NULL DEFAULT 1,
    item_category TEXT NOT NULL DEFAULT 'ACCOMMODATION',
    room_or_service_code TEXT DEFAULT '',
    description TEXT NOT NULL,
    quantity REAL NOT NULL DEFAULT 1.0,
    nights_or_units REAL NOT NULL DEFAULT 1.0,
    persons INTEGER NOT NULL DEFAULT 1,
    unit_price REAL NOT NULL DEFAULT 0.0,
    vat_rate REAL NOT NULL DEFAULT 9.0,
    line_ht REAL NOT NULL DEFAULT 0.0,
    line_vat REAL NOT NULL DEFAULT 0.0,
    tourist_tax REAL NOT NULL DEFAULT 0.0,
    line_ttc REAL NOT NULL DEFAULT 0.0,
    room_observation TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    expense_ref TEXT NOT NULL UNIQUE,
    expense_date TEXT NOT NULL,
    category_id INTEGER NOT NULL REFERENCES expense_categories(id),
    supplier_id INTEGER REFERENCES partners(id),
    description TEXT NOT NULL,
    amount_ht REAL NOT NULL DEFAULT 0.0,
    vat_rate REAL NOT NULL DEFAULT 19.0,
    vat_amount REAL NOT NULL DEFAULT 0.0,
    stamp_duty REAL NOT NULL DEFAULT 0.0,
    amount_ttc REAL NOT NULL DEFAULT 0.0,
    paid_amount REAL NOT NULL DEFAULT 0.0,
    remaining_balance REAL NOT NULL DEFAULT 0.0,
    payment_method TEXT NOT NULL DEFAULT 'CASH',
    status TEXT NOT NULL CHECK (status IN ('DRAFT', 'VALIDATED', 'PARTIALLY_PAID', 'PAID', 'CANCELLED')) DEFAULT 'VALIDATED',
    attachment_id INTEGER REFERENCES attachments(id),
    created_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- -----------------------------------------------------------------------------
-- BANKING, BANK STATEMENT IMPORT, RECONCILIATION, CHEQUES & BDL LOAN
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS bank_accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    bank_name TEXT NOT NULL,
    account_name TEXT NOT NULL,
    account_role TEXT NOT NULL CHECK (account_role IN ('CURRENT_OPERATING', 'LOAN_RELATIONSHIP', 'OTHER')),
    rib TEXT NOT NULL DEFAULT '',
    scf_account TEXT NOT NULL DEFAULT '512100',
    opening_balance REAL NOT NULL DEFAULT 0.0,
    current_balance REAL NOT NULL DEFAULT 0.0,
    currency TEXT NOT NULL DEFAULT 'DZD',
    is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS bank_statement_imports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    import_ref TEXT NOT NULL UNIQUE,
    bank_account_id INTEGER NOT NULL REFERENCES bank_accounts(id),
    source_format TEXT NOT NULL,
    original_filename TEXT NOT NULL,
    file_sha256 TEXT NOT NULL,
    attachment_id INTEGER REFERENCES attachments(id),
    period_start TEXT DEFAULT '',
    period_end TEXT DEFAULT '',
    row_count INTEGER NOT NULL DEFAULT 0,
    imported_by INTEGER REFERENCES users(id),
    imported_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS bank_transactions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tx_ref TEXT NOT NULL,
    bank_account_id INTEGER NOT NULL REFERENCES bank_accounts(id),
    statement_import_id INTEGER REFERENCES bank_statement_imports(id),
    operation_date TEXT NOT NULL,
    value_date TEXT DEFAULT '',
    description TEXT NOT NULL,
    debit REAL NOT NULL DEFAULT 0.0,
    credit REAL NOT NULL DEFAULT 0.0,
    running_balance REAL DEFAULT NULL,
    suggested_class TEXT NOT NULL DEFAULT 'OTHER',
    confirmed_class TEXT DEFAULT NULL,
    reconciliation_status TEXT NOT NULL CHECK (reconciliation_status IN (
        'UNMATCHED', 'PARTIALLY_MATCHED', 'MATCHED', 'UNIDENTIFIED'
    )) DEFAULT 'UNMATCHED',
    matched_amount REAL NOT NULL DEFAULT 0.0,
    raw_payload_json TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_bank_tx_account_date ON bank_transactions(bank_account_id, operation_date);

CREATE TABLE IF NOT EXISTS cheques (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    cheque_no TEXT NOT NULL,
    direction TEXT NOT NULL CHECK (direction IN ('INCOMING', 'OUTGOING')),
    bank_name TEXT NOT NULL,
    issuer_or_beneficiary TEXT NOT NULL,
    partner_id INTEGER REFERENCES partners(id),
    amount REAL NOT NULL CHECK (amount > 0),
    issue_date TEXT NOT NULL,
    due_date TEXT NOT NULL,
    related_invoice_id INTEGER REFERENCES invoices(id),
    related_payment_id INTEGER DEFAULT NULL,
    image_attachment_id INTEGER REFERENCES attachments(id),
    status TEXT NOT NULL CHECK (status IN (
        'RECEIVED', 'ISSUED', 'DEPOSITED', 'PRESENTED', 'CLEARED', 'PAID', 'REJECTED', 'CANCELLED'
    )),
    notes TEXT DEFAULT '',
    created_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS invoice_payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    payment_ref TEXT NOT NULL UNIQUE,
    invoice_id INTEGER NOT NULL REFERENCES invoices(id),
    payment_date TEXT NOT NULL,
    amount REAL NOT NULL CHECK (amount > 0),
    payment_method TEXT NOT NULL,
    cash_operation_id INTEGER REFERENCES cash_operations(id),
    bank_transaction_id INTEGER REFERENCES bank_transactions(id),
    cheque_id INTEGER REFERENCES cheques(id),
    voucher_attachment_id INTEGER REFERENCES attachments(id),
    recorded_by INTEGER REFERENCES users(id),
    notes TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS bank_reconciliations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    bank_transaction_id INTEGER NOT NULL REFERENCES bank_transactions(id),
    target_type TEXT NOT NULL CHECK (target_type IN (
        'INVOICE', 'INVOICE_PAYMENT', 'EXPENSE', 'CASH_DEPOSIT', 'CIB_RECEIPT', 'CHEQUE', 'BDL_REPAYMENT', 'JOURNAL_ENTRY'
    )),
    target_id TEXT NOT NULL,
    matched_amount REAL NOT NULL CHECK (matched_amount > 0),
    confidence_score REAL NOT NULL DEFAULT 0.0,
    match_reason TEXT DEFAULT '',
    status TEXT NOT NULL CHECK (status IN ('SUGGESTED', 'CONFIRMED', 'REJECTED')) DEFAULT 'SUGGESTED',
    reconciled_by INTEGER REFERENCES users(id),
    reconciled_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS bdl_loans (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    loan_ref TEXT NOT NULL UNIQUE,
    lender_bank TEXT NOT NULL DEFAULT 'Banque de Développement Local (BDL)',
    principal_amount REAL NOT NULL CHECK (principal_amount > 0),
    start_date TEXT NOT NULL,
    duration_months INTEGER NOT NULL CHECK (duration_months > 0),
    annual_interest_rate REAL NOT NULL CHECK (annual_interest_rate >= 0),
    remaining_principal REAL NOT NULL DEFAULT 0.0,
    scf_loan_account TEXT NOT NULL DEFAULT '164100',
    status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'CLOSED', 'RESTRUCTURED')) DEFAULT 'ACTIVE',
    contract_attachment_id INTEGER REFERENCES attachments(id),
    notes TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS bdl_instalments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    loan_id INTEGER NOT NULL REFERENCES bdl_loans(id) ON DELETE CASCADE,
    instalment_no INTEGER NOT NULL,
    due_date TEXT NOT NULL,
    scheduled_amount REAL NOT NULL,
    principal_component REAL NOT NULL,
    interest_component REAL NOT NULL,
    remaining_principal_after REAL NOT NULL,
    paid_amount REAL NOT NULL DEFAULT 0.0,
    status TEXT NOT NULL CHECK (status IN ('UNPAID', 'PARTIALLY_PAID', 'PAID', 'LATE')) DEFAULT 'UNPAID',
    UNIQUE (loan_id, instalment_no)
);

CREATE TABLE IF NOT EXISTS bdl_repayments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    repayment_ref TEXT NOT NULL UNIQUE,
    loan_id INTEGER NOT NULL REFERENCES bdl_loans(id),
    instalment_id INTEGER NOT NULL REFERENCES bdl_instalments(id),
    payment_date TEXT NOT NULL,
    amount REAL NOT NULL CHECK (amount > 0),
    principal_paid REAL NOT NULL DEFAULT 0.0,
    interest_paid REAL NOT NULL DEFAULT 0.0,
    payment_source TEXT NOT NULL CHECK (payment_source IN ('CASH_DEPOSIT', 'CPA_TRANSFER')),
    cash_operation_id INTEGER UNIQUE REFERENCES cash_operations(id),
    bank_transaction_id INTEGER UNIQUE REFERENCES bank_transactions(id),
    receipt_attachment_id INTEGER REFERENCES attachments(id),
    recorded_by INTEGER REFERENCES users(id),
    notes TEXT DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (
        (payment_source = 'CASH_DEPOSIT' AND cash_operation_id IS NOT NULL AND bank_transaction_id IS NULL)
        OR
        (payment_source = 'CPA_TRANSFER' AND bank_transaction_id IS NOT NULL AND cash_operation_id IS NULL)
    )
);

-- -----------------------------------------------------------------------------
-- HUMAN RESOURCES & DATE-EFFECTIVE ALGERIAN PAYROLL
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS employees (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    matricule TEXT NOT NULL UNIQUE,
    full_name TEXT NOT NULL,
    position TEXT NOT NULL,
    department TEXT NOT NULL DEFAULT 'Exploitation Hôtelière',
    recruitment_date TEXT NOT NULL,
    exit_date TEXT DEFAULT NULL,
    contract_type TEXT NOT NULL DEFAULT 'CDI',
    contract_ref TEXT DEFAULT '',
    payment_method TEXT NOT NULL DEFAULT 'BANK_TRANSFER',
    cnas_number TEXT DEFAULT '',
    rib TEXT DEFAULT '',
    base_salary REAL NOT NULL DEFAULT 0.0,
    target_net_salary REAL DEFAULT NULL,
    default_bonuses_cotisable REAL NOT NULL DEFAULT 0.0,
    default_allowances_taxable REAL NOT NULL DEFAULT 0.0,
    default_allowances_exempt REAL NOT NULL DEFAULT 0.0,
    status TEXT NOT NULL CHECK (status IN ('ACTIVE', 'EXITED', 'SUSPENDED')) DEFAULT 'ACTIVE',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS employee_salary_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    effective_date TEXT NOT NULL,
    base_salary REAL NOT NULL,
    target_net_salary REAL DEFAULT NULL,
    payment_method TEXT NOT NULL,
    reason TEXT DEFAULT '',
    recorded_by INTEGER REFERENCES users(id),
    recorded_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS payroll_legal_params (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL,
    effective_from TEXT NOT NULL,
    effective_to TEXT DEFAULT NULL,
    cnas_employee_rate REAL NOT NULL DEFAULT 9.0,
    cnas_employer_rate REAL NOT NULL DEFAULT 26.0,
    irg_exemption_threshold REAL NOT NULL DEFAULT 30000.0,
    irg_smoothing_upper REAL NOT NULL DEFAULT 35000.0,
    irg_abatement_rate REAL NOT NULL DEFAULT 40.0,
    irg_abatement_min REAL NOT NULL DEFAULT 1000.0,
    irg_abatement_max REAL NOT NULL DEFAULT 1500.0,
    irg_brackets_json TEXT NOT NULL,
    is_verified INTEGER NOT NULL DEFAULT 1,
    notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS payslips (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    payslip_ref TEXT NOT NULL UNIQUE,
    period_month TEXT NOT NULL,
    employee_id INTEGER NOT NULL REFERENCES employees(id),
    legal_params_id INTEGER NOT NULL REFERENCES payroll_legal_params(id),
    calculation_mode TEXT NOT NULL CHECK (calculation_mode IN ('FROM_BASE', 'FROM_TARGET_NET')),
    base_salary REAL NOT NULL DEFAULT 0.0,
    bonuses_cotisable REAL NOT NULL DEFAULT 0.0,
    allowances_taxable REAL NOT NULL DEFAULT 0.0,
    allowances_exempt REAL NOT NULL DEFAULT 0.0,
    cnas_base REAL NOT NULL DEFAULT 0.0,
    gross_salary REAL NOT NULL DEFAULT 0.0,
    cnas_employee REAL NOT NULL DEFAULT 0.0,
    taxable_income REAL NOT NULL DEFAULT 0.0,
    irg_amount REAL NOT NULL DEFAULT 0.0,
    other_deductions REAL NOT NULL DEFAULT 0.0,
    net_salary REAL NOT NULL DEFAULT 0.0,
    cnas_employer REAL NOT NULL DEFAULT 0.0,
    total_employer_cost REAL NOT NULL DEFAULT 0.0,
    calculation_details_json TEXT NOT NULL,
    validation_status TEXT NOT NULL CHECK (validation_status IN ('DRAFT', 'VALIDATED')) DEFAULT 'DRAFT',
    payment_status TEXT NOT NULL CHECK (payment_status IN ('UNPAID', 'PAID')) DEFAULT 'UNPAID',
    payment_method TEXT NOT NULL DEFAULT 'BANK_TRANSFER',
    paid_date TEXT DEFAULT NULL,
    validated_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (period_month, employee_id)
);

-- -----------------------------------------------------------------------------
-- HYBRID GENERAL ACCOUNTING (ALGERIAN SCF FRAMEWORK)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS scf_accounts (
    code TEXT PRIMARY KEY,
    label_fr TEXT NOT NULL,
    label_ar TEXT NOT NULL,
    label_en TEXT NOT NULL,
    scf_class INTEGER NOT NULL CHECK (scf_class BETWEEN 1 AND 7),
    account_type TEXT NOT NULL CHECK (account_type IN ('ASSET', 'LIABILITY', 'EQUITY', 'EXPENSE', 'REVENUE')),
    is_custom INTEGER NOT NULL DEFAULT 0,
    is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS accounting_periods (
    period_key TEXT PRIMARY KEY,
    period_type TEXT NOT NULL CHECK (period_type IN ('MONTHLY', 'ANNUAL')),
    start_date TEXT NOT NULL,
    end_date TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('OPEN', 'LOCKED')) DEFAULT 'OPEN',
    locked_by INTEGER REFERENCES users(id),
    locked_at TEXT DEFAULT NULL,
    reopened_by INTEGER REFERENCES users(id),
    reopen_reason TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS journal_entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entry_no TEXT NOT NULL UNIQUE,
    journal_code TEXT NOT NULL CHECK (journal_code IN ('SALES', 'PURCHASE', 'BANK', 'CASH', 'PAYROLL', 'GENERAL')),
    entry_date TEXT NOT NULL,
    period_key TEXT NOT NULL,
    description TEXT NOT NULL,
    source_module TEXT DEFAULT NULL,
    source_id TEXT DEFAULT NULL,
    event_type TEXT DEFAULT NULL,
    total_debit REAL NOT NULL DEFAULT 0.0,
    total_credit REAL NOT NULL DEFAULT 0.0,
    status TEXT NOT NULL CHECK (status IN ('PROPOSAL', 'POSTED', 'REVERSED')) DEFAULT 'PROPOSAL',
    reversal_of_id INTEGER REFERENCES journal_entries(id),
    reversed_by_entry_id INTEGER DEFAULT NULL,
    created_by INTEGER REFERENCES users(id),
    approved_by INTEGER REFERENCES users(id),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    posted_at TEXT DEFAULT NULL,
    UNIQUE (source_module, source_id, event_type)
);

CREATE TABLE IF NOT EXISTS journal_lines (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    entry_id INTEGER NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
    line_no INTEGER NOT NULL,
    account_code TEXT NOT NULL REFERENCES scf_accounts(code),
    partner_id INTEGER REFERENCES partners(id),
    label TEXT NOT NULL,
    debit REAL NOT NULL DEFAULT 0.0 CHECK (debit >= 0),
    credit REAL NOT NULL DEFAULT 0.0 CHECK (credit >= 0)
);
CREATE INDEX IF NOT EXISTS idx_journal_lines_account ON journal_lines(account_code);

CREATE TRIGGER IF NOT EXISTS trg_posted_journal_no_delete
BEFORE DELETE ON journal_entries
WHEN OLD.status IN ('POSTED', 'REVERSED')
BEGIN
    SELECT RAISE(ABORT, 'SCF INTEGRITY VIOLATION: Posted accounting entries cannot be deleted; use a reversal entry.');
END;
