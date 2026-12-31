# INSTALLATION MANUAL — HSE ERP (Hôtel Saint Eugène 4★)

## 1. System Requirements

- **Operating System:** Windows 10 (64-bit) or Windows 11 (64-bit)
- **Processor & RAM:** Dual-core CPU, 4 GB RAM minimum (8 GB recommended)
- **Disk Space:** 300 MB for application binaries + space for attached invoice scans and encrypted `.hsebak` backups
- **Browser (for Dedicated App Window Mode):** Microsoft Edge (pre-installed on Windows 10/11) or Google Chrome
- **Network Requirement:** **None** for Phase 1 standalone operation (runs 100% locally on `127.0.0.1` without external servers or Python installation)

---

## 2. Installing the Standalone Windows Package (`HSE_ERP.exe`)

1. Copy the packaged `HSE_ERP` folder (located under `release\HSE_ERP\`) to a permanent workstation folder, for example:
   ```text
   C:\Program Files\HSE_ERP\
   ```
   or for a single Windows user account:
   ```text
   C:\HSE_ERP\
   ```
2. Do **not** separate `HSE_ERP.exe` from its sibling `_internal\` runtime directory inside `HSE_ERP\`.
3. (Optional) Right-click `HSE_ERP.exe` → **Send to** → **Desktop (create shortcut)** to place the Hôtel Saint Eugène 4★ icon on the desktop.

---

## 3. First Launch & Automatic Database Initialization

1. Double-click **`HSE_ERP.exe`**.
2. On first launch, HSE ERP automatically creates its isolated local data folder at:
   ```text
   %LOCALAPPDATA%\HSE_ERP\
   ├── data\hse_erp.sqlite3          (Transactional SQLite 3 WAL database)
   ├── attachments\                  (SHA-256 verified invoice scans, Hotix reports, bank statements)
   ├── backups\                      (Encrypted .hsebak archives)
   ├── keys\instance_secret.key      (Unique 256-bit random cryptographic key for this workstation)
   └── logs\access.log               (Local operational log)
   ```
3. All database migrations (`001_core_schema.sql`, `002_scf_and_reference_seed.sql`) and non-destructive historical records from Hôtel Saint Eugène (`saint_eugene_2026_data.json`) are applied automatically.

---

## 4. First-Run Administrator Account Setup

For security compliance, **HSE ERP ships with zero hardcoded passwords and zero master backdoor codes**.

1. When the application window opens for the first time, the **First-Run Administrator Setup** screen is displayed automatically.
2. Enter:
   - **Username** (e.g., `admin`)
   - **Full Name** (e.g., `Direction Générale — Hôtel Saint Eugène`)
   - **Email** (`general.manager@sainteugenehotel.com`)
   - **Strong Password** (minimum 8 characters; hashed via PBKDF2-HMAC-SHA256 with 310,000 iterations)
3. Click **Confirmer**. You are signed in immediately and can create accounts for the **Chef Comptable**, **Caissiers**, **Gestionnaires**, and **Consultants** under **Utilisateurs, Audit & Sauvegardes**.

---

## 5. Backup & Disaster Recovery Procedure

1. Open **Utilisateurs, Audit & Sauvegardes** (`ADMINISTRATEUR` role required).
2. Enter a backup label (e.g., `cloture_mensuelle`) and an optional passphrase, then click **Créer Sauvegarde Chiffrée**.
3. Click **⬇** to download a copy of the `.hsebak` encrypted container onto an external USB drive or secure hotel NAS.
4. **Restoring a Backup:** Click **Restaurer** on a verified `.hsebak` file. HSE ERP first verifies the HMAC-SHA256 signature, `manifest.json` checksums, and SQLite `PRAGMA integrity_check`, automatically creates a `pre_restore_safety` backup of the current state, and then restores the database and attachments atomically.

---

## 6. Upgrading Without Losing Data

Because all business data, attachments, backups, and encryption keys live in `%LOCALAPPDATA%\HSE_ERP\` (outside the program folder), upgrading to a newer `HSE_ERP` build simply consists of:
1. Closing `HSE_ERP.exe` via the **Arrêter** button on the HSE ERP control console.
2. Replacing the `C:\HSE_ERP\` application folder with the new `release\HSE_ERP\` build.
3. Launching `HSE_ERP.exe` — any new SQL migrations run automatically while preserving 100% of existing hotel records.
