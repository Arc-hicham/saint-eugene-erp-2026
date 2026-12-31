# -*- coding: utf-8 -*-
"""
Central authenticated REST API dispatcher for HSE ERP.
Enforces session verification, fine-grained RBAC, parameterized SQLite transactions,
audit logging, and binary exports (.csv, .xlsx, .pdf) across all modules.
"""
from __future__ import annotations

import base64
import json
import urllib.parse
from pathlib import Path
from typing import Any

from application import APP_NAME, APP_ORGANIZATION, APP_VERSION
from application.config import load_config
from database.connection import db_transaction
from modules.accounting.service import (
    approve_and_post_entry,
    create_accounting_proposal,
    get_g50_preparation,
    get_general_ledger,
    get_trial_balance,
    list_journal_entries,
    list_scf_accounts,
    lock_accounting_period,
    reopen_accounting_period,
    reverse_posted_entry,
    update_proposal_entry,
    upsert_scf_account,
)
from modules.banking.service import (
    confirm_reconciliation_match,
    generate_reconciliation_suggestions,
    get_banking_overview,
    import_bank_statement_file,
    mark_transaction_unidentified,
    record_manual_bank_transaction,
)
from modules.bdl_loan.service import create_bdl_loan, list_bdl_loans, record_bdl_instalment_repayment
from modules.cash.service import close_cash_session, get_cash_overview, open_cash_session, record_cash_operation
from modules.cheques.service import create_cheque, list_cheques_and_alerts, update_cheque_status
from modules.conventions.service import (
    create_accommodation_convention,
    create_service_convention,
    get_conventions_overview,
)
from modules.hotix.service import (
    confirm_hotix_import,
    create_manual_hotix_report,
    list_hotix_import_history,
    list_hotix_reports,
    stage_hotix_file_import,
)
from modules.hr_payroll.service import (
    generate_or_preview_payslip,
    get_hr_payroll_overview,
    mark_payslip_paid,
    upsert_employee,
    upsert_payroll_legal_params,
    validate_payslip,
)
from modules.invoices_expenses.service import (
    convert_proforma_to_customer_invoice,
    create_expense,
    create_invoice,
    get_expense_analytics,
    get_invoice,
    list_expense_categories,
    list_invoices,
    list_partners,
    list_payment_methods,
    record_invoice_payment,
    scan_and_stage_invoice_document,
    update_proforma_status,
    upsert_expense_category,
    upsert_partner,
    upsert_payment_method,
)
from modules.reporting.service import get_executive_dashboard
from security.audit import list_audit_logs, record_audit_event, verify_audit_chain
from security.auth import (
    AuthenticationError,
    authenticate_user,
    create_user_account,
    get_session_user,
    list_users,
    logout_session,
    needs_admin_bootstrap,
    setup_initial_admin,
    update_user_account,
)
from security.rbac import PermissionDeniedError, list_permissions_matrix, require_permission, set_role_permission
from services.attachment_service import get_attachment_file, store_attachment
from services.backup_service import create_encrypted_backup, list_backups, restore_encrypted_backup
from services.export_service import export_dataset


def _decode_b64(b64_str: str) -> bytes:
    raw = b64_str.split(",", 1)[-1] if "," in b64_str and "base64" in b64_str[:64] else b64_str
    return base64.b64decode(raw)


def _handle_export(conn, user: dict, dataset: str, qs: dict[str, list[str]]) -> tuple[int, dict[str, str], bytes]:
    fmt = (qs.get("format", ["csv"])[0] or "csv").lower()
    d_from = qs.get("date_from", [None])[0] or None
    d_to = qs.get("date_to", [None])[0] or None

    export_defs: dict[str, tuple[str, str, list[tuple[str, str]], list[dict]]] = {}
    if dataset == "hotix":
        gran = qs.get("granularity", ["DAILY"])[0]
        rows = list_hotix_reports(conn, period_granularity=gran, date_from=d_from, date_to=d_to)["rows"]
        cols = [
            ("period_key", "Période"),
            ("period_granularity", "Type"),
            ("accommodation_revenue_ht", "CA Hébergement HT"),
            ("restaurant_revenue_ht", "CA Restauration HT"),
            ("other_services_revenue_ht", "Autres HT"),
            ("total_revenue_ht", "Total CA HT"),
            ("total_revenue_ttc", "Total CA TTC"),
            ("occupancy_rate", "Occupation %"),
            ("total_collections", "Encaissements Réels"),
            ("outstanding_balance", "Écart / Reste à Encaisser"),
        ]
        export_defs[dataset] = ("HOTIX", f"Rapports Hotix ({gran})", cols, rows)
    elif dataset == "cash":
        rows = get_cash_overview(conn, date_from=d_from, date_to=d_to)["operations"]
        cols = [
            ("op_ref", "Référence"),
            ("op_date", "Date"),
            ("op_type", "Opération"),
            ("direction", "Sens"),
            ("amount", "Montant DZD"),
            ("category", "Catégorie"),
            ("operator_name", "Caissier / Opérateur"),
            ("description", "Libellé"),
        ]
        export_defs[dataset] = ("CASH", "Journal de Caisse Centrale", cols, rows)
    elif dataset == "invoices":
        dtype = qs.get("doc_type", [None])[0] or None
        rows = list_invoices(conn, doc_type=dtype, date_from=d_from, date_to=d_to)
        cols = [
            ("invoice_no", "N° Document"),
            ("doc_type", "Type"),
            ("partner_name", "Tiers"),
            ("issue_date", "Date"),
            ("due_date", "Échéance"),
            ("subtotal_ht", "Montant HT"),
            ("vat_amount", "TVA"),
            ("tourist_tax", "Taxe Séjour"),
            ("stamp_duty", "Timbre"),
            ("total_ttc", "Total TTC"),
            ("paid_amount", "Payé"),
            ("remaining_balance", "Reste Dû"),
            ("status", "Statut"),
        ]
        export_defs[dataset] = ("INVOICES", "État des Factures & Proforma", cols, rows)
    elif dataset == "expenses":
        rows = get_expense_analytics(conn, date_from=d_from, date_to=d_to)["expenses"]
        cols = [
            ("expense_ref", "Référence"),
            ("expense_date", "Date"),
            ("category_name", "Catégorie"),
            ("supplier_name", "Fournisseur"),
            ("description", "Désignation"),
            ("amount_ht", "Montant HT"),
            ("vat_amount", "TVA"),
            ("amount_ttc", "Montant TTC"),
            ("payment_method", "Paiement"),
            ("status", "Statut"),
        ]
        export_defs[dataset] = ("EXPENSES", "État des Charges & Dépenses", cols, rows)
    elif dataset == "banking":
        rows = get_banking_overview(conn)["transactions"]
        cols = [
            ("tx_ref", "Référence"),
            ("operation_date", "Date Op."),
            ("value_date", "Date Valeur"),
            ("description", "Libellé Bancaire"),
            ("debit", "Débit"),
            ("credit", "Crédit"),
            ("suggested_class", "Classification"),
            ("reconciliation_status", "Rapprochement"),
        ]
        export_defs[dataset] = ("BANKING", "Opérations Bancaires & Rapprochement", cols, rows)
    elif dataset == "cheques":
        rows = list_cheques_and_alerts(conn)["rows"]
        cols = [
            ("cheque_no", "N° Chèque"),
            ("direction", "Sens"),
            ("bank_name", "Banque"),
            ("issuer_or_beneficiary", "Émetteur / Bénéficiaire"),
            ("amount", "Montant DZD"),
            ("issue_date", "Émission"),
            ("due_date", "Échéance"),
            ("related_invoice_no", "Facture Liée"),
            ("status", "Statut"),
        ]
        export_defs[dataset] = ("CHEQUES", "Registre des Chèques", cols, rows)
    elif dataset == "bdl":
        loans = list_bdl_loans(conn)
        rows = loans[0]["instalments"] if loans else []
        cols = [
            ("instalment_no", "Échéance #"),
            ("due_date", "Date Échéance"),
            ("scheduled_amount", "Mensualité"),
            ("principal_component", "Part Capital"),
            ("interest_component", "Part Intérêts"),
            ("remaining_principal_after", "Capital Restant"),
            ("paid_amount", "Montant Payé"),
            ("status", "Statut"),
        ]
        export_defs[dataset] = ("BDL_LOAN", "Échéancier Emprunt BDL", cols, rows)
    elif dataset == "conventions":
        rows = get_conventions_overview(conn)["partner_revenue_tracking"]
        cols = [
            ("partner_name", "Partenaire / Société"),
            ("accommodation_conventions_count", "Conv. Hébergement"),
            ("service_conventions_count", "Conv. Services"),
            ("total_invoiced_ht", "CA Facturé HT"),
            ("total_invoiced_ttc", "CA Facturé TTC"),
            ("total_collected_ttc", "Total Encaissé TTC"),
        ]
        export_defs[dataset] = ("CONVENTIONS", "Suivi Chiffre d'Affaires Conventions", cols, rows)
    elif dataset == "payroll":
        mo = qs.get("month", [None])[0] or None
        rows = get_hr_payroll_overview(conn, mo)["payslips"]
        cols = [
            ("payslip_ref", "Réf. Bulletin"),
            ("period_month", "Mois"),
            ("matricule", "Matricule"),
            ("full_name", "Salarié"),
            ("base_salary", "Salaire Base"),
            ("gross_salary", "Salaire Brut"),
            ("cnas_employee", "CNAS Salarié 9%"),
            ("irg_amount", "IRG"),
            ("net_salary", "Salaire Net"),
            ("cnas_employer", "CNAS Employeur 26%"),
            ("total_employer_cost", "Coût Total Employeur"),
            ("validation_status", "Validation"),
            ("payment_status", "Paiement"),
        ]
        export_defs[dataset] = ("HR_PAYROLL", "État Mensuel de Paie Algérie", cols, rows)
    elif dataset == "ledger":
        rows = get_general_ledger(conn, date_from=d_from, date_to=d_to)
        cols = [
            ("entry_date", "Date"),
            ("entry_no", "N° Pièce"),
            ("journal_code", "Journal"),
            ("account_code", "Compte SCF"),
            ("account_label", "Intitulé Compte"),
            ("label", "Libellé"),
            ("debit", "Débit"),
            ("credit", "Crédit"),
            ("running_balance", "Solde Progressif"),
        ]
        export_defs[dataset] = ("ACCOUNTING", "Grand Livre Général SCF", cols, rows)
    elif dataset == "trial_balance":
        rows = get_trial_balance(conn, date_from=d_from, date_to=d_to)["accounts"]
        cols = [
            ("code", "Compte SCF"),
            ("label_fr", "Intitulé"),
            ("scf_class", "Classe"),
            ("total_debit", "Mouvements Débit"),
            ("total_credit", "Mouvements Crédit"),
            ("debit_balance", "Solde Débiteur"),
            ("credit_balance", "Solde Créditeur"),
        ]
        export_defs[dataset] = ("ACCOUNTING", "Balance Générale des Comptes SCF", cols, rows)
    elif dataset == "audit":
        rows = list_audit_logs(conn, date_from=d_from, date_to=d_to, limit=500)
        cols = [
            ("id", "ID"),
            ("timestamp", "Horodatage"),
            ("username", "Utilisateur"),
            ("role", "Rôle"),
            ("action_type", "Action"),
            ("module", "Module"),
            ("entity_id", "Référence"),
            ("reason", "Motif / Détail"),
            ("entry_hash", "Empreinte SHA-256"),
        ]
        export_defs[dataset] = ("AUDIT", "Journal d'Audit Immuable HSE ERP", cols, rows)
    else:
        raise ValueError(f"Jeu de données d'export inconnu: {dataset}")

    mod, title, cols, rows = export_defs[dataset]
    file_bytes, mime, ext = export_dataset(conn, actor=user, module=mod, report_title=title, columns=cols, rows=rows, fmt=fmt)
    headers = {
        "Content-Type": mime,
        "Content-Disposition": f'attachment; filename="HSE_ERP_{dataset}.{ext}"',
    }
    return 200, headers, file_bytes


def dispatch_api_request(
    method: str,
    raw_path: str,
    body_bytes: bytes,
    headers_in: dict[str, str],
    client_ip: str = "127.0.0.1",
) -> tuple[int, dict[str, str], bytes]:
    parsed = urllib.parse.urlparse(raw_path)
    path = parsed.path.rstrip("/") or "/"
    qs = urllib.parse.parse_qs(parsed.query)
    cfg = load_config()

    def _json_resp(status: int, obj: Any) -> tuple[int, dict[str, str], bytes]:
        return status, {"Content-Type": "application/json; charset=utf-8"}, json.dumps(obj, ensure_ascii=False, default=str).encode("utf-8")

    payload: dict[str, Any] = {}
    if body_bytes:
        try:
            payload = json.loads(body_bytes.decode("utf-8"))
        except Exception:
            payload = {}

    auth_hdr = headers_in.get("Authorization") or headers_in.get("authorization") or ""
    token = auth_hdr[7:].strip() if auth_hdr.lower().startswith("bearer ") else (qs.get("token", [None])[0])

    try:
        # Public endpoints (Health, Localization, Bootstrap check, Initial Setup, Login)
        if path == "/api/health" and method == "GET":
            return _json_resp(200, {"status": "ok", "app": APP_NAME, "organization": APP_ORGANIZATION, "version": APP_VERSION})

        if path.startswith("/api/i18n/") and method == "GET":
            lang = path.split("/")[-1].lower()
            if lang not in ("fr", "ar", "en"):
                lang = "fr"
            i18n_file = cfg.resource_root / "localization" / f"{lang}.json"
            data = json.loads(i18n_file.read_text(encoding="utf-8")) if i18n_file.exists() else {}
            return _json_resp(200, {"lang": lang, "rtl": lang == "ar", "strings": data})

        with db_transaction() as conn:
            if path == "/api/auth/bootstrap-status" and method == "GET":
                hotel = dict(conn.execute("SELECT * FROM hotel_settings WHERE id = 1").fetchone() or {})
                return _json_resp(200, {"needs_bootstrap": needs_admin_bootstrap(conn), "hotel": hotel})

            if path == "/api/auth/setup-admin" and method == "POST":
                u = setup_initial_admin(
                    conn,
                    username=str(payload.get("username") or "admin"),
                    full_name=str(payload.get("full_name") or "Administrateur Hôtel Saint Eugène"),
                    password=str(payload.get("password") or ""),
                    email=str(payload.get("email") or "general.manager@sainteugenehotel.com"),
                )
                sess = authenticate_user(
                    conn,
                    username=u["username"],
                    password=str(payload.get("password") or ""),
                    ip_address=client_ip,
                    user_agent=headers_in.get("User-Agent", ""),
                )
                return _json_resp(201, sess)

            if path == "/api/auth/login" and method == "POST":
                sess = authenticate_user(
                    conn,
                    username=str(payload.get("username") or ""),
                    password=str(payload.get("password") or ""),
                    ip_address=client_ip,
                    user_agent=headers_in.get("User-Agent", ""),
                )
                return _json_resp(200, sess)

            if path == "/api/auth/logout" and method == "POST":
                logout_session(conn, token)
                return _json_resp(200, {"logged_out": True})

            # All subsequent endpoints require an authenticated, non-expired session
            user = get_session_user(conn, token)
            if not user:
                return _json_resp(401, {"error": "Session expirée ou non authentifiée. Veuillez vous connecter."})

            if path == "/api/auth/me" and method == "GET":
                hotel = dict(conn.execute("SELECT * FROM hotel_settings WHERE id = 1").fetchone() or {})
                perms = [
                    dict(r)
                    for r in conn.execute("SELECT module, action, allowed FROM role_permissions WHERE role = ?", (user["role"],)).fetchall()
                ]
                return _json_resp(200, {"user": user, "hotel": hotel, "permissions": perms})

            # Exports
            if path.startswith("/api/export/") and method == "GET":
                dataset = path.split("/")[-1].lower()
                return _handle_export(conn, user, dataset, qs)

            # Attachments
            if path == "/api/attachments/upload" and method == "POST":
                att = store_attachment(
                    conn,
                    user=user,
                    entity_type=str(payload.get("entity_type") or "general"),
                    entity_id=str(payload.get("entity_id") or "0"),
                    original_filename=str(payload.get("filename") or "document.pdf"),
                    content_bytes=_decode_b64(str(payload.get("content_base64") or "")),
                    doc_category=str(payload.get("doc_category") or "SUPPORTING_DOC"),
                )
                return _json_resp(201, att)

            if path.startswith("/api/attachments/") and method == "GET":
                att_id = int(path.split("/")[-1])
                meta, raw_bytes = get_attachment_file(conn, att_id)
                return (
                    200,
                    {
                        "Content-Type": meta["mime_type"],
                        "Content-Disposition": f'inline; filename="{meta["original_filename"]}"',
                    },
                    raw_bytes,
                )

            # Dashboard
            if path == "/api/dashboard" and method == "GET":
                require_permission(conn, user, "DASHBOARD", "VIEW")
                ref_dt = qs.get("ref_date", [None])[0] or None
                return _json_resp(200, get_executive_dashboard(conn, ref_dt))

            # Hotix Module
            if path == "/api/hotix/reports" and method == "GET":
                require_permission(conn, user, "HOTIX", "VIEW")
                gran = qs.get("granularity", ["DAILY"])[0]
                return _json_resp(
                    200,
                    {
                        **list_hotix_reports(conn, period_granularity=gran, date_from=qs.get("date_from", [None])[0], date_to=qs.get("date_to", [None])[0]),
                        "history": list_hotix_import_history(conn),
                    },
                )
            if path == "/api/hotix/stage-file" and method == "POST":
                staged = stage_hotix_file_import(
                    conn,
                    user,
                    filename=str(payload.get("filename") or "hotix.xlsx"),
                    file_bytes=_decode_b64(str(payload.get("content_base64") or "")),
                    period_granularity=str(payload.get("period_granularity") or "DAILY"),
                    notes=str(payload.get("notes") or ""),
                )
                return _json_resp(201, staged)
            if path == "/api/hotix/confirm" and method == "POST":
                return _json_resp(200, confirm_hotix_import(conn, user, int(payload["import_id"]), corrected_rows=payload.get("corrected_rows")))
            if path == "/api/hotix/manual" and method == "POST":
                return _json_resp(201, create_manual_hotix_report(conn, user, payload))

            # Cash Module
            if path == "/api/cash/overview" and method == "GET":
                require_permission(conn, user, "CASH", "VIEW")
                return _json_resp(200, get_cash_overview(conn, date_from=qs.get("date_from", [None])[0], date_to=qs.get("date_to", [None])[0]))
            if path == "/api/cash/open-session" and method == "POST":
                return _json_resp(201, open_cash_session(conn, user, session_date=payload.get("session_date"), opening_balance=payload.get("opening_balance")))
            if path == "/api/cash/operation" and method == "POST":
                return _json_resp(
                    201,
                    record_cash_operation(
                        conn,
                        user,
                        op_type=str(payload["op_type"]),
                        amount=float(payload["amount"]),
                        op_date=payload.get("op_date"),
                        category=str(payload.get("category") or "Exploitation"),
                        description=str(payload.get("description") or ""),
                        session_id=payload.get("session_id"),
                        attachment_id=payload.get("attachment_id"),
                    ),
                )
            if path == "/api/cash/close-session" and method == "POST":
                return _json_resp(
                    200,
                    close_cash_session(
                        conn,
                        user,
                        int(payload["session_id"]),
                        actual_cash_count=float(payload["actual_cash_count"]),
                        difference_explanation=str(payload.get("difference_explanation") or ""),
                    ),
                )

            # Partners, Expense Categories, Payment Methods
            if path == "/api/partners" and method == "GET":
                require_permission(conn, user, "INVOICES", "VIEW")
                return _json_resp(200, {"rows": list_partners(conn, qs.get("type", [None])[0])})
            if path == "/api/partners" and method == "POST":
                return _json_resp(201, upsert_partner(conn, user, payload))
            if path == "/api/expense-categories" and method == "GET":
                require_permission(conn, user, "EXPENSES", "VIEW")
                return _json_resp(200, {"rows": list_expense_categories(conn, active_only=qs.get("active_only", ["0"])[0] == "1")})
            if path == "/api/expense-categories" and method == "POST":
                return _json_resp(200, upsert_expense_category(conn, user, payload))
            if path == "/api/payment-methods" and method == "GET":
                return _json_resp(200, {"rows": list_payment_methods(conn)})
            if path == "/api/payment-methods" and method == "POST":
                return _json_resp(200, upsert_payment_method(conn, user, payload))

            # Invoices, Proformas, OCR & Multi-Payments
            if path == "/api/invoices" and method == "GET":
                require_permission(conn, user, "INVOICES", "VIEW")
                return _json_resp(
                    200,
                    {
                        "rows": list_invoices(
                            conn,
                            doc_type=qs.get("doc_type", [None])[0],
                            status=qs.get("status", [None])[0],
                            date_from=qs.get("date_from", [None])[0],
                            date_to=qs.get("date_to", [None])[0],
                            search=qs.get("search", [None])[0],
                        )
                    },
                )
            if path == "/api/invoices/detail" and method == "GET":
                require_permission(conn, user, "INVOICES", "VIEW")
                return _json_resp(200, get_invoice(conn, int(qs["id"][0])))
            if path == "/api/invoices" and method == "POST":
                return _json_resp(201, create_invoice(conn, user, payload))
            if path == "/api/invoices/scan-ocr" and method == "POST":
                return _json_resp(
                    200,
                    scan_and_stage_invoice_document(
                        conn,
                        user,
                        filename=str(payload.get("filename") or "scan.pdf"),
                        file_bytes=_decode_b64(str(payload.get("content_base64") or "")),
                    ),
                )
            if path == "/api/invoices/proforma-status" and method == "POST":
                return _json_resp(200, update_proforma_status(conn, user, int(payload["invoice_id"]), str(payload["status"])))
            if path == "/api/invoices/convert-proforma" and method == "POST":
                return _json_resp(201, convert_proforma_to_customer_invoice(conn, user, int(payload["proforma_id"])))
            if path == "/api/invoices/payment" and method == "POST":
                return _json_resp(
                    201,
                    record_invoice_payment(
                        conn,
                        user,
                        int(payload["invoice_id"]),
                        amount=float(payload["amount"]),
                        payment_method=str(payload["payment_method"]),
                        payment_date=payload.get("payment_date"),
                        cheque_payload=payload.get("cheque"),
                        voucher_attachment_id=payload.get("voucher_attachment_id"),
                        notes=str(payload.get("notes") or ""),
                    ),
                )

            # Direct Expenses & Analytics
            if path == "/api/expenses" and method == "GET":
                require_permission(conn, user, "EXPENSES", "VIEW")
                return _json_resp(200, get_expense_analytics(conn, date_from=qs.get("date_from", [None])[0], date_to=qs.get("date_to", [None])[0]))
            if path == "/api/expenses" and method == "POST":
                return _json_resp(201, create_expense(conn, user, payload))

            # Banking & Reconciliation
            if path == "/api/banking/overview" and method == "GET":
                require_permission(conn, user, "BANKING", "VIEW")
                acc_id = int(qs["account_id"][0]) if qs.get("account_id") else None
                return _json_resp(
                    200,
                    {
                        **get_banking_overview(conn, acc_id),
                        "suggestions": generate_reconciliation_suggestions(conn, acc_id),
                    },
                )
            if path == "/api/banking/import-statement" and method == "POST":
                return _json_resp(
                    201,
                    import_bank_statement_file(
                        conn,
                        user,
                        bank_account_id=int(payload["bank_account_id"]),
                        filename=str(payload.get("filename") or "releve_cpa.csv"),
                        file_bytes=_decode_b64(str(payload.get("content_base64") or "")),
                    ),
                )
            if path == "/api/banking/transaction" and method == "POST":
                return _json_resp(201, record_manual_bank_transaction(conn, user, payload))
            if path == "/api/banking/reconcile" and method == "POST":
                return _json_resp(
                    200,
                    confirm_reconciliation_match(
                        conn,
                        user,
                        bank_transaction_id=int(payload["bank_transaction_id"]),
                        target_type=str(payload["target_type"]),
                        target_id=payload["target_id"],
                        matched_amount=float(payload["matched_amount"]),
                        confirmed_class=payload.get("confirmed_class"),
                        notes=str(payload.get("notes") or ""),
                    ),
                )
            if path == "/api/banking/unidentified" and method == "POST":
                return _json_resp(200, mark_transaction_unidentified(conn, user, int(payload["bank_transaction_id"]), str(payload.get("notes") or "")))

            # Cheques
            if path == "/api/cheques" and method == "GET":
                require_permission(conn, user, "CHEQUES", "VIEW")
                return _json_resp(
                    200,
                    list_cheques_and_alerts(
                        conn,
                        month=qs.get("month", [None])[0],
                        direction=qs.get("direction", [None])[0],
                        status=qs.get("status", [None])[0],
                    ),
                )
            if path == "/api/cheques" and method == "POST":
                return _json_resp(201, create_cheque(conn, user, payload))
            if path == "/api/cheques/status" and method == "POST":
                return _json_resp(
                    200,
                    update_cheque_status(
                        conn,
                        user,
                        int(payload["cheque_id"]),
                        new_status=str(payload["status"]),
                        event_date=payload.get("event_date"),
                        notes=str(payload.get("notes") or ""),
                    ),
                )

            # BDL Loan
            if path == "/api/bdl/loans" and method == "GET":
                require_permission(conn, user, "BDL_LOAN", "VIEW")
                return _json_resp(200, {"loans": list_bdl_loans(conn)})
            if path == "/api/bdl/loans" and method == "POST":
                return _json_resp(201, create_bdl_loan(conn, user, payload))
            if path == "/api/bdl/repay" and method == "POST":
                return _json_resp(
                    201,
                    record_bdl_instalment_repayment(
                        conn,
                        user,
                        instalment_id=int(payload["instalment_id"]),
                        payment_source=str(payload["payment_source"]),
                        amount=payload.get("amount"),
                        payment_date=payload.get("payment_date"),
                        receipt_attachment_id=payload.get("receipt_attachment_id"),
                        notes=str(payload.get("notes") or ""),
                    ),
                )

            # Conventions
            if path == "/api/conventions" and method == "GET":
                require_permission(conn, user, "CONVENTIONS", "VIEW")
                return _json_resp(200, get_conventions_overview(conn))
            if path == "/api/conventions/accommodation" and method == "POST":
                return _json_resp(201, create_accommodation_convention(conn, user, payload))
            if path == "/api/conventions/service" and method == "POST":
                return _json_resp(201, create_service_convention(conn, user, payload))

            # HR & Payroll
            if path == "/api/hr/overview" and method == "GET":
                require_permission(conn, user, "HR_PAYROLL", "VIEW")
                return _json_resp(200, get_hr_payroll_overview(conn, qs.get("month", [None])[0]))
            if path == "/api/hr/employees" and method == "POST":
                return _json_resp(201, upsert_employee(conn, user, payload))
            if path == "/api/hr/legal-params" and method == "POST":
                return _json_resp(200, upsert_payroll_legal_params(conn, user, payload))
            if path == "/api/hr/payslip" and method == "POST":
                return _json_resp(
                    200,
                    generate_or_preview_payslip(
                        conn,
                        user,
                        employee_id=int(payload["employee_id"]),
                        period_month=str(payload["period_month"]),
                        calculation_mode=str(payload.get("calculation_mode") or "FROM_BASE"),
                        base_salary=payload.get("base_salary"),
                        target_net_salary=payload.get("target_net_salary"),
                        bonuses_cotisable=payload.get("bonuses_cotisable"),
                        allowances_taxable=payload.get("allowances_taxable"),
                        allowances_exempt=payload.get("allowances_exempt"),
                        other_deductions=float(payload.get("other_deductions") or 0.0),
                        save_draft=bool(payload.get("save_draft", True)),
                    ),
                )
            if path == "/api/hr/payslip/validate" and method == "POST":
                return _json_resp(200, validate_payslip(conn, user, int(payload["payslip_id"]), mark_paid=bool(payload.get("mark_paid", False))))
            if path == "/api/hr/payslip/pay" and method == "POST":
                return _json_resp(200, mark_payslip_paid(conn, user, int(payload["payslip_id"]), payload.get("payment_date")))

            # General Accounting (SCF) & G50
            if path == "/api/accounting/overview" and method == "GET":
                require_permission(conn, user, "ACCOUNTING", "VIEW")
                ym = qs.get("month", [None])[0] or None
                d_from = qs.get("date_from", [None])[0] or None
                d_to = qs.get("date_to", [None])[0] or None
                return _json_resp(
                    200,
                    {
                        "accounts": list_scf_accounts(conn),
                        "entries": list_journal_entries(conn, journal_code=qs.get("journal", [None])[0], status=qs.get("status", [None])[0], date_from=d_from, date_to=d_to),
                        "ledger": get_general_ledger(conn, account_code=qs.get("account", [None])[0], date_from=d_from, date_to=d_to),
                        "trial_balance": get_trial_balance(conn, date_from=d_from, date_to=d_to),
                        "g50": get_g50_preparation(conn, ym or "2026-12"),
                        "periods": [dict(r) for r in conn.execute("SELECT * FROM accounting_periods ORDER BY period_key DESC").fetchall()],
                    },
                )
            if path == "/api/accounting/accounts" and method == "POST":
                return _json_resp(
                    200,
                    upsert_scf_account(
                        conn,
                        user,
                        code=str(payload["code"]),
                        label_fr=str(payload["label_fr"]),
                        label_ar=str(payload.get("label_ar") or ""),
                        label_en=str(payload.get("label_en") or ""),
                        scf_class=int(payload["scf_class"]),
                        account_type=str(payload["account_type"]),
                    ),
                )
            if path == "/api/accounting/entries" and method == "POST":
                require_permission(conn, user, "ACCOUNTING", "CREATE")
                return _json_resp(
                    201,
                    create_accounting_proposal(
                        conn,
                        actor=user,
                        journal_code=str(payload.get("journal_code") or "GENERAL"),
                        entry_date=str(payload["entry_date"]),
                        description=str(payload["description"]),
                        lines=payload.get("lines") or [],
                    ),
                )
            if path == "/api/accounting/entries/update" and method == "POST":
                return _json_resp(
                    200,
                    update_proposal_entry(
                        conn,
                        user,
                        int(payload["entry_id"]),
                        entry_date=str(payload["entry_date"]),
                        description=str(payload["description"]),
                        lines=payload.get("lines") or [],
                    ),
                )
            if path == "/api/accounting/entries/post" and method == "POST":
                return _json_resp(200, approve_and_post_entry(conn, user, int(payload["entry_id"])))
            if path == "/api/accounting/entries/reverse" and method == "POST":
                return _json_resp(
                    201,
                    reverse_posted_entry(
                        conn,
                        user,
                        int(payload["entry_id"]),
                        reversal_date=str(payload["reversal_date"]),
                        reason=str(payload["reason"]),
                    ),
                )
            if path == "/api/accounting/periods/lock" and method == "POST":
                return _json_resp(200, lock_accounting_period(conn, user, str(payload["period_key"])))
            if path == "/api/accounting/periods/reopen" and method == "POST":
                return _json_resp(200, reopen_accounting_period(conn, user, str(payload["period_key"]), str(payload["reason"])))

            # Security, Users, Audit, Settings & Encrypted Backups
            if path == "/api/security/overview" and method == "GET":
                require_permission(conn, user, "AUDIT", "VIEW")
                data: dict[str, Any] = {
                    "audit_logs": list_audit_logs(conn, limit=200),
                    "audit_chain_integrity": verify_audit_chain(conn),
                }
                if user["role"] == "ADMINISTRATEUR":
                    data["users"] = list_users(conn, user)
                    data["permissions"] = list_permissions_matrix(conn)
                    data["backups"] = list_backups()
                return _json_resp(200, data)

            if path == "/api/security/users" and method == "POST":
                if payload.get("id"):
                    return _json_resp(
                        200,
                        update_user_account(
                            conn,
                            user,
                            int(payload["id"]),
                            full_name=payload.get("full_name"),
                            role=payload.get("role"),
                            email=payload.get("email"),
                            is_active=payload.get("is_active"),
                            new_password=payload.get("password"),
                        ),
                    )
                return _json_resp(
                    201,
                    create_user_account(
                        conn,
                        user,
                        username=str(payload["username"]),
                        full_name=str(payload["full_name"]),
                        role=str(payload["role"]),
                        password=str(payload["password"]),
                        email=str(payload.get("email") or ""),
                    ),
                )

            if path == "/api/security/permissions" and method == "POST":
                return _json_resp(
                    200,
                    set_role_permission(
                        conn,
                        user,
                        str(payload["role"]),
                        str(payload["module"]),
                        str(payload["action"]),
                        bool(payload["allowed"]),
                    ),
                )

            if path == "/api/settings" and method == "POST":
                require_permission(conn, user, "SETTINGS", "EDIT")
                before = dict(conn.execute("SELECT * FROM hotel_settings WHERE id = 1").fetchone() or {})
                conn.execute(
                    """
                    UPDATE hotel_settings SET
                        raison_sociale = COALESCE(?, raison_sociale),
                        adresse = COALESCE(?, adresse),
                        telephone = COALESCE(?, telephone),
                        cpa_rib = COALESCE(?, cpa_rib),
                        vat_accommodation = COALESCE(?, vat_accommodation),
                        vat_standard = COALESCE(?, vat_standard),
                        tourist_tax_rate = COALESCE(?, tourist_tax_rate)
                    WHERE id = 1
                    """,
                    (
                        payload.get("raison_sociale"),
                        payload.get("adresse"),
                        payload.get("telephone"),
                        payload.get("cpa_rib"),
                        payload.get("vat_accommodation"),
                        payload.get("vat_standard"),
                        payload.get("tourist_tax_rate"),
                    ),
                )
                after = dict(conn.execute("SELECT * FROM hotel_settings WHERE id = 1").fetchone())
                record_audit_event(conn, user=user, action_type="MODIFICATION", module="SETTINGS", entity_type="hotel_settings", entity_id=1, before=before, after=after)
                return _json_resp(200, after)

        # Backup endpoints manage their own connections/locks
        if path == "/api/security/backups/create" and method == "POST":
            with db_transaction() as conn:
                user = get_session_user(conn, token)
                if not user:
                    return _json_resp(401, {"error": "Non authentifié."})
            res = create_encrypted_backup(user, passphrase=payload.get("passphrase") or None, label=str(payload.get("label") or "manual"))
            return _json_resp(201, res)

        if path.startswith("/api/security/backups/download/") and method == "GET":
            with db_transaction() as conn:
                user = get_session_user(conn, token)
                if not user:
                    return _json_resp(401, {"error": "Non authentifié."})
                require_permission(conn, user, "BACKUPS", "MANAGE")
            fname = Path(path.split("/")[-1]).name
            fpath = cfg.backups_dir / fname
            if not fpath.exists():
                return _json_resp(404, {"error": "Fichier de sauvegarde introuvable."})
            return (
                200,
                {"Content-Type": "application/octet-stream", "Content-Disposition": f'attachment; filename="{fname}"'},
                fpath.read_bytes(),
            )

        if path == "/api/security/backups/restore" and method == "POST":
            with db_transaction() as conn:
                user = get_session_user(conn, token)
                if not user:
                    return _json_resp(401, {"error": "Non authentifié."})
            if payload.get("filename"):
                enc_bytes = (cfg.backups_dir / Path(str(payload["filename"])).name).read_bytes()
            else:
                enc_bytes = _decode_b64(str(payload.get("content_base64") or ""))
            res = restore_encrypted_backup(user, encrypted_bytes=enc_bytes, passphrase=payload.get("passphrase") or None)
            return _json_resp(200, res)

        return _json_resp(404, {"error": f"Endpoint introuvable: {method} {path}"})

    except AuthenticationError as exc:
        return _json_resp(401, {"error": str(exc)})
    except (PermissionDeniedError, PermissionError) as exc:
        return _json_resp(403, {"error": str(exc)})
    except FileNotFoundError as exc:
        return _json_resp(404, {"error": str(exc)})
    except ValueError as exc:
        return _json_resp(400, {"error": str(exc)})
    except Exception as exc:
        return _json_resp(500, {"error": f"Erreur serveur HSE ERP: {exc}"})
