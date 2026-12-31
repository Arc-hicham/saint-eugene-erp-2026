# KNOWN LIMITATIONS & PHASE 2 READINESS — HSE ERP

## 1. Intentional Scope & Phase 1 Boundaries

1. **No Reservation Management System (By Design):**
   - Per hotel architecture rules, **Hotix HNG** remains the exclusive reservation and front-office PMS of Hôtel Saint Eugène. HSE ERP deliberately does not manage room bookings, check-in/check-out calendars, or room availability racks; it ingests daily, monthly, and annual Hotix financial reports.
2. **Phase 1 Standalone Local Boundary (By Design — Section 21):**
   - Phase 1 builds and stabilizes the standalone Windows application (`HSE_ERP.exe`) bound to `127.0.0.1` with local SQLite 3 (`WAL`) storage.
   - Multi-workstation LAN/WAN synchronization, portable SSD server mode, and public remote HTTPS access are intentionally deferred to **Phase 2 (Hybrid Portable ERP Server)** per Section 21.

---

## 2. Technical Limitations in Phase 1

1. **Scanned Image/PDF OCR Without Embedded Text Layer:**
   - Digital PDFs containing an embedded text layer (`pypdf`) are parsed natively out-of-the-box with zero external dependencies.
   - Flat raster image scans (`.png`, `.jpg`, or image-only `.pdf` from a flatbed scanner) require **Tesseract OCR** (`tesseract.exe` with `fra` + `ara` language packs) to be installed on the Windows host (`C:\Program Files\Tesseract-OCR\tesseract.exe`). When Tesseract is not installed on the workstation, HSE ERP gracefully attaches and archives the scanned document with SHA-256 verification and prompts the operator to complete manual field entry.
2. **PDF Bank Statements & PDF Hotix Exports Layout Variability:**
   - Excel (`.xlsx`, `.xls`) and `.csv` exports from Hotix HNG and CPA banking portals provide deterministic tabular columns and are recommended whenever available.
   - Text-based `.pdf` parsing uses heuristic line/amount tokenization; therefore, HSE ERP always routes imported Hotix reports through a **Staging Preview & Manual Correction** step and leaves imported bank statement lines in `UNMATCHED` status until human confirmation.
3. **Passphrase-Protected Backups vs Instance-Key Backups:**
   - Backups created **with** an administrator passphrase can be restored on any workstation running HSE ERP using that passphrase.
   - Backups created **without** a passphrase use the workstation's unique `%LOCALAPPDATA%\HSE_ERP\keys\instance_secret.key`; if migrating to a new PC without copying `instance_secret.key`, always set an explicit passphrase when creating off-site `.hsebak` archives.
