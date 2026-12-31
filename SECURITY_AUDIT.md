# SECURITY AUDIT — HSE ERP (Hôtel Saint Eugène)

**Audit Date:** 2026-12-26  
**Project:** HSE ERP (Phase 1 Security Hardening)  
**Compliance Baseline:** HSE ERP Security Architecture & Algerian SCF Financial Integrity Rules

---

## 1. Vulnerability Assessment of Legacy Baseline

| ID | Severity | Area | Legacy Finding | Remediation Implemented in Phase 1 |
|---|:---:|---|---|---|
| **SEC-01** | **CRITICAL** | Credential Storage & Git | Plaintext passwords (`123454321`, `user2026`, `consultant2026`) and universal master override code (`1234567890`) were hardcoded in `encrypt_web_portal.py`, `launch_now.py`, `utilisateurs.json`, and `utilisateurs.js` and tracked in Git. | Removed all hardcoded passwords, master codes, and secret keys from source code and removed `utilisateurs.json`/`utilisateurs.js` from active credential use (added secret patterns to `.gitignore`). Passwords are stored exclusively as **PBKDF2-HMAC-SHA256** hashes (`310,000` iterations + 16-byte cryptographic random salt). First-run bootstrap generates/prompts administrator setup outside Git. |
| **SEC-02** | **CRITICAL** | API Authentication | `launch_now.py` accepted `user_role` and `user_id` directly from unauthenticated POST JSON bodies/headers, allowing privilege spoofing via `curl`. | Implemented server-side signed/stored **Session Tokens** (`security/auth.py`) with 256-bit random tokens (`secrets.token_urlsafe(32)`), configurable idle/absolute session expiration, brute-force lockout after 5 failed attempts, and mandatory Bearer/Cookie token verification on every API endpoint. |
| **SEC-03** | **HIGH** | Fine-Grained RBAC | Legacy system had only 3 coarse checks and did not restrict exports, accounting posting, period locking, or module-specific scopes. | Implemented a granular **Role × Module × Action RBAC matrix** (`security/rbac.py`) covering `Administrateur`, `Chef Comptable`, `Caissier / Trésorerie`, `Gestionnaire Facturation & RH`, and `Consultant (Auditeur)` across actions: `view`, `create`, `edit`, `approve`, `post_accounting`, `lock_period`, `export`, `backup_restore`, `manage_users`, and `delete`. |
| **SEC-04** | **HIGH** | Audit Trail Mutability | Audit logs were stored inside the same mutable JSON dictionary (`SE Journal Audit`) that could be overwritten if storage was replaced. | Implemented an **append-only, hash-chained SQLite table (`audit_logs`)** protected by database `BEFORE UPDATE` and `BEFORE DELETE` triggers that abort any mutation, plus SHA-256 chaining (`prev_hash` + payload -> `entry_hash`) covering Login, Logout, Creation, Modification, Approval, Rejection, Cancellation, Reversal, Export, and Permission changes. |
| **SEC-05** | **HIGH** | Backup Confidentiality | Exported `.json` backups were unencrypted plaintext and lacked cryptographic authentication against tampering. | Implemented **Encrypted Backup Packages (`.hsebak`)** in `services/backup_service.py` using `cryptography.fernet` (AES-128-CBC + HMAC-SHA256) with PBKDF2 key derivation, SHA-256 payload verification, and mandatory pre-restore safety snapshot before any database restoration. |
| **SEC-06** | **HIGH** | Financial Immutability | Posted invoices or payroll items could be overwritten or deleted by an administrator if not linked to a receipt. | Approved/posted financial documents and posted SCF journal entries (`status = 'POSTED'`) are immutable at both service and SQLite trigger levels; corrections require an explicit **Reversal Entry (`EXTOURNE`)** or credit/cancellation workflow, and locked accounting periods reject backdated postings unless explicitly reopened by an authorized Administrator with logged reason. |
| **SEC-07** | **MEDIUM** | File Upload & XSS/Injection | Legacy server lacked multipart upload validation, attachment isolation, and HTTP security headers. | All SQL queries use strict parameterized placeholders (`?`); uploads enforce extension + magic-byte allowlists (`pdf`, `png`, `jpg`, `jpeg`, `xlsx`, `xls`, `csv`), max size limits, UUID/SHA-256 storage names outside executable directories, HTML escaping on frontend rendering, and strict HTTP headers (`Content-Security-Policy`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`). |

---

## 2. Authentication & Bootstrap Policy (Zero Hardcoded Secrets)

1. **No Hardcoded Credentials:** Source code contains zero passwords, zero master backdoor codes, and zero static encryption keys.
2. **First-Run Administrator Bootstrap:**
   - When `HSE_ERP` launches against an empty database, it checks `HSE_BOOTSTRAP_ADMIN_PASSWORD` (optional environment variable for automated provisioning) or generates a one-time cryptographic setup token / first-run setup screen allowing the hotel administrator to set the `admin` password immediately on first launch, forcing password hashing via PBKDF2-HMAC-SHA256 (`310,000` iterations).
3. **Per-Installation Secret Key:**
   - A 32-byte cryptographic key is generated via `os.urandom(32)` on first run and stored in `%LOCALAPPDATA%\HSE_ERP\config\instance_secret.key` (outside the Git repository and source directory) with restricted user file permissions.

---

## 3. Financial Integrity & Duplicate Prevention Controls

- **Hotix Import Isolation:** Composite unique index + SHA-256 file digest check prevents re-importing the same Hotix report; `DAILY`, `MONTHLY`, and `ANNUAL` period types are stored with explicit `period_granularity` constraints so monthly/annual summaries are never summed into daily totals.
- **BDL Loan Anti-Double-Counting:** Each BDL instalment payment creates a single atomic `bdl_repayments` transaction linked either to a `cash_operations` entry (`CASH_DEPOSIT`) **or** a `bank_transactions` entry (`CPA_TRANSFER`), enforced by a `CHECK` constraint and unique source reference.
- **Double-Entry Accounting Guard:** `journal_entries` cannot transition to `POSTED` unless `ROUND(SUM(debit), 2) == ROUND(SUM(credit), 2)` and `SUM(debit) > 0`, and `UNIQUE(source_module, source_id, event_type)` prevents duplicate automatic postings.
