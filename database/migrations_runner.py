# -*- coding: utf-8 -*-
"""
Idempotent SQL migration runner and non-destructive legacy data importer.
Preserves all existing Hôtel Saint Eugène records from `saint_eugene_2026_data.json`
without deleting or altering the legacy JSON file.
"""
from __future__ import annotations

import hashlib
import json
import sqlite3
from pathlib import Path

from application.config import load_config
from database.connection import db_transaction
from security.auth import bootstrap_from_env_if_configured
from security.rbac import seed_default_permissions
from shared.money import amount_in_words_dzd, now_iso, round_dzd, today_iso


def _apply_sql_file(conn: sqlite3.Connection, sql_path: Path) -> None:
    version = sql_path.name
    content = sql_path.read_text(encoding="utf-8")
    checksum = hashlib.sha256(content.encode("utf-8")).hexdigest()
    conn.execute(
        "CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL, checksum TEXT NOT NULL)"
    )
    already = conn.execute("SELECT version FROM schema_migrations WHERE version = ?", (version,)).fetchone()
    if already:
        return
    conn.executescript(content)
    conn.execute(
        "INSERT INTO schema_migrations (version, applied_at, checksum) VALUES (?, ?, ?)",
        (version, now_iso(), checksum),
    )


def _import_legacy_saint_eugene_json(conn: sqlite3.Connection, json_path: Path) -> None:
    version = "003_legacy_saint_eugene_2026_import"
    already = conn.execute("SELECT version FROM schema_migrations WHERE version = ?", (version,)).fetchone()
    if already or not json_path.exists():
        return

    raw = json.loads(json_path.read_text(encoding="utf-8"))

    # 1. Hotel Settings
    cfg_list = raw.get("SE Parametres Hotel") or []
    if cfg_list:
        c = cfg_list[0]
        conn.execute(
            """
            UPDATE hotel_settings SET
                raison_sociale = COALESCE(?, raison_sociale),
                forme_juridique = COALESCE(?, forme_juridique),
                capital_social = COALESCE(?, capital_social),
                adresse = COALESCE(?, adresse),
                telephone = COALESCE(?, telephone),
                email_general = COALESCE(?, email_general),
                email_direction = COALESCE(?, email_direction),
                email_reservation = COALESCE(?, email_reservation),
                rc = COALESCE(?, rc),
                ai = COALESCE(?, ai),
                nif = COALESCE(?, nif),
                nis = COALESCE(?, nis)
            WHERE id = 1
            """,
            (
                c.get("raison_sociale"),
                c.get("forme_juridique"),
                c.get("capital_social"),
                c.get("adresse"),
                c.get("telephone"),
                c.get("email"),
                c.get("email_direction"),
                c.get("email_reservation"),
                c.get("rc"),
                c.get("article_imposition"),
                c.get("nif"),
                c.get("nis"),
            ),
        )

    # 2. Customers & Suppliers -> partners
    partner_map: dict[str, int] = {}
    for idx, cli in enumerate(raw.get("SE Client") or [], start=1):
        name = cli.get("nom_client") or cli.get("name") or f"Client {idx}"
        code = f"CLI-{idx:04d}"
        cat = (cli.get("type_client") or "CORPORATE").upper()
        cur = conn.execute(
            """
            INSERT OR IGNORE INTO partners (
                partner_code, partner_type, category, legal_name, nif, nis, rc, ai,
                phone, address, payment_terms_days, is_active
            ) VALUES (?, 'CUSTOMER', ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
            """,
            (
                code,
                cat,
                name,
                cli.get("nif") or "",
                cli.get("nis") or "",
                cli.get("rc") or "",
                cli.get("article_imposition") or "",
                cli.get("telephone") or "",
                cli.get("adresse") or "",
                int(cli.get("delai_paiement_jours") or 30),
            ),
        )
        row = conn.execute("SELECT id FROM partners WHERE partner_code = ? OR legal_name = ?", (code, name)).fetchone()
        if row:
            partner_map[cli.get("name") or name] = int(row["id"])
            partner_map[name] = int(row["id"])

    for idx, sup in enumerate(raw.get("SE Fournisseur") or [], start=1):
        name = sup.get("nom_fournisseur") or sup.get("name") or f"Fournisseur {idx}"
        code = f"FRN-{idx:04d}"
        conn.execute(
            """
            INSERT OR IGNORE INTO partners (
                partner_code, partner_type, category, legal_name, nif, rc, rib, phone, is_active
            ) VALUES (?, 'SUPPLIER', 'SUPPLIER', ?, ?, ?, ?, ?, 1)
            """,
            (
                code,
                name,
                sup.get("nif") or "",
                sup.get("rc") or "",
                sup.get("rib") or "",
                sup.get("telephone") or "",
            ),
        )
        row = conn.execute("SELECT id FROM partners WHERE partner_code = ? OR legal_name = ?", (code, name)).fetchone()
        if row:
            partner_map[sup.get("name") or name] = int(row["id"])
            partner_map[name] = int(row["id"])

    default_partner = conn.execute("SELECT id FROM partners ORDER BY id ASC LIMIT 1").fetchone()
    fallback_partner_id = int(default_partner["id"]) if default_partner else 1

    # 3. Employees & Payslips
    legal_row = conn.execute("SELECT id FROM payroll_legal_params ORDER BY id ASC LIMIT 1").fetchone()
    legal_id = int(legal_row["id"]) if legal_row else 1
    emp_map: dict[str, int] = {}
    for emp in raw.get("SE Employe") or []:
        mat = emp.get("name") or emp.get("matricule")
        if not mat:
            continue
        st = "EXITED" if (emp.get("date_sortie") or emp.get("statut") == "Sorti") else "ACTIVE"
        pm_raw = (emp.get("mode_paiement_defaut") or "Virement").upper()
        pm = "CASH" if "ESP" in pm_raw else "BANK_TRANSFER"
        base_sal = round_dzd(emp.get("salaire_base") or 0)
        conn.execute(
            """
            INSERT OR IGNORE INTO employees (
                matricule, full_name, position, department, recruitment_date, exit_date,
                contract_type, payment_method, cnas_number, base_salary, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                mat,
                emp.get("nom_complet") or mat,
                emp.get("fonction") or "Collaborateur",
                emp.get("departement") or "Exploitation",
                (emp.get("date_embauche") or "2024-01-01")[:10],
                (emp.get("date_sortie") or None),
                emp.get("type_contrat") or "CDI",
                pm,
                emp.get("numero_cnas") or "",
                base_sal,
                st,
            ),
        )
        erow = conn.execute("SELECT id FROM employees WHERE matricule = ?", (mat,)).fetchone()
        if erow:
            emp_map[mat] = int(erow["id"])

    for fp in raw.get("SE Fiche de Paie Mensuelle") or []:
        eid = emp_map.get(fp.get("employe", ""))
        if not eid:
            continue
        base = round_dzd(fp.get("salaire_base") or 0)
        primes = round_dzd(fp.get("primes") or 0)
        indem = round_dzd(fp.get("indemnites") or 0)
        gross = round_dzd(fp.get("salaire_brut") or (base + primes + indem))
        cnas_emp = round_dzd(fp.get("retenue_cnas") or ((base + primes) * 0.09))
        cnas_pat = round_dzd(fp.get("charges_patronales_cnas") or ((base + primes) * 0.26))
        irg = round_dzd(fp.get("retenue_irg") or 0)
        net = round_dzd(fp.get("net_a_payer") or (gross - cnas_emp - irg))
        conn.execute(
            """
            INSERT OR IGNORE INTO payslips (
                payslip_ref, period_month, employee_id, legal_params_id, calculation_mode,
                base_salary, bonuses_cotisable, allowances_exempt, cnas_base, gross_salary,
                cnas_employee, taxable_income, irg_amount, net_salary, cnas_employer,
                total_employer_cost, calculation_details_json, validation_status, payment_status
            ) VALUES (?, ?, ?, ?, 'FROM_BASE', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'VALIDATED', 'PAID')
            """,
            (
                fp.get("name") or f"PAIE-{fp.get('mois')}-{eid}",
                (fp.get("mois") or "2026-01")[:7],
                eid,
                legal_id,
                base,
                primes,
                indem,
                round_dzd(base + primes),
                gross,
                cnas_emp,
                round_dzd(base + primes - cnas_emp),
                irg,
                net,
                cnas_pat,
                round_dzd(gross + cnas_pat),
                json.dumps({"migrated_from": "saint_eugene_2026_data.json"}, ensure_ascii=False),
            ),
        )

    # 4. Customer Invoices, Proformas & Supplier Invoices
    status_map = {
        "Payée": "PAID",
        "Partielle": "PARTIALLY_PAID",
        "Validée": "VALIDATED",
        "Non validée": "NON_VALIDATED",
        "Échue": "OVERDUE",
        "Brouillon": "DRAFT",
        "Annulée": "CANCELLED",
    }
    pm_map = {"Espèces": "CASH", "Chèque": "CHEQUE", "Virement": "BANK_TRANSFER", "TPE": "CIB_CARD"}

    for dt_key, target_type in (
        ("SE Facture Client", "CUSTOMER_INVOICE"),
        ("SE Facture Pro Forma", "PROFORMA"),
        ("SE Facture Fournisseur", "SUPPLIER_INVOICE"),
    ):
        for doc in raw.get(dt_key) or []:
            inv_no = doc.get("name")
            if not inv_no:
                continue
            p_name = doc.get("client") or doc.get("fournisseur") or ""
            pid = partner_map.get(p_name, fallback_partner_id)
            ht = round_dzd(doc.get("montant_ht") or 0)
            tva = round_dzd(doc.get("montant_tva") or 0)
            ts = round_dzd(doc.get("taxe_sejour") or 0)
            timbre = round_dzd(doc.get("droit_timbre") or 0)
            ttc = round_dzd(doc.get("montant_ttc") or (ht + tva + ts + timbre))
            paid = round_dzd(doc.get("montant_encaisse") or doc.get("montant_paye") or 0)
            rem = round_dzd(max(0.0, ttc - paid))
            st = status_map.get(doc.get("statut") or "Validée", "VALIDATED")
            cur = conn.execute(
                """
                INSERT OR IGNORE INTO invoices (
                    invoice_no, doc_type, partner_id, issue_date, due_date, payment_method_expected,
                    subtotal_ht, vat_amount, tourist_tax, stamp_duty, total_ttc, paid_amount,
                    remaining_balance, amount_in_words, status, notes
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    inv_no,
                    target_type,
                    pid,
                    (doc.get("date_facture") or today_iso())[:10],
                    (doc.get("date_echeance") or doc.get("date_validite") or doc.get("date_facture") or today_iso())[:10],
                    pm_map.get(doc.get("mode_paiement_prevu") or "Virement", "BANK_TRANSFER"),
                    ht,
                    tva,
                    ts,
                    timbre,
                    ttc,
                    paid,
                    rem,
                    doc.get("montant_en_lettres") or amount_in_words_dzd(ttc),
                    st,
                    doc.get("objet") or doc.get("detail_tva") or "",
                ),
            )
            if cur.lastrowid:
                inv_id = int(cur.lastrowid)
                lignes = doc.get("lignes") or []
                if lignes:
                    for lno, ln in enumerate(lignes, start=1):
                        conn.execute(
                            """
                            INSERT INTO invoice_lines (
                                invoice_id, line_no, item_category, description, quantity,
                                nights_or_units, unit_price, vat_rate, line_ht, line_vat,
                                tourist_tax, line_ttc, room_observation
                            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                            """,
                            (
                                inv_id,
                                lno,
                                "ACCOMMODATION" if (ln.get("type_ligne") == "Hébergement") else "SERVICE",
                                ln.get("article") or "Prestation",
                                float(ln.get("quantite") or 1),
                                float(ln.get("nb_jours") or 1),
                                round_dzd(ln.get("prix_unitaire_ttc") or 0),
                                float(ln.get("taux_tva") or 9.0),
                                round_dzd(ln.get("montant_ht") or 0),
                                round_dzd(ln.get("montant_tva") or 0),
                                round_dzd(ln.get("taxe_sejour") or 0),
                                round_dzd(ln.get("total_ligne_ttc") or 0),
                                ln.get("observation") or ln.get("obs") or "",
                            ),
                        )
                else:
                    conn.execute(
                        """
                        INSERT INTO invoice_lines (
                            invoice_id, line_no, item_category, description, quantity,
                            nights_or_units, unit_price, vat_rate, line_ht, line_vat, tourist_tax, line_ttc
                        ) VALUES (?, 1, 'SERVICE', ?, 1, 1, ?, ?, ?, ?, ?, ?)
                        """,
                        (
                            inv_id,
                            doc.get("nature_prestation") or doc.get("objet") or inv_no,
                            ht,
                            float(doc.get("taux_tva") or 19.0),
                            ht,
                            tva,
                            ts,
                            ttc,
                        ),
                    )

    # 5. Operating Expenses (SE Charge et Depense)
    cat_other = conn.execute("SELECT id FROM expense_categories WHERE code = 'OTHER_EXPENSES'").fetchone()
    cat_id_default = int(cat_other["id"]) if cat_other else 1
    for chg in raw.get("SE Charge et Depense") or []:
        ref = chg.get("name")
        if not ref:
            continue
        ht = round_dzd(chg.get("montant_ht") or 0)
        tva = round_dzd(chg.get("montant_tva") or 0)
        ttc = round_dzd(chg.get("montant_ttc") or (ht + tva))
        conn.execute(
            """
            INSERT OR IGNORE INTO expenses (
                expense_ref, expense_date, category_id, description, amount_ht, vat_rate,
                vat_amount, amount_ttc, paid_amount, remaining_balance, payment_method, status
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0.0, 'BANK_TRANSFER', 'PAID')
            """,
            (
                ref,
                (chg.get("date_charge") or today_iso())[:10],
                cat_id_default,
                chg.get("designation") or chg.get("categorie_charge") or ref,
                ht,
                float(chg.get("taux_tva") or 19.0),
                tva,
                ttc,
                ttc,
            ),
        )

    # 6. Daily Hotel Performance -> Hotix Daily Reports
    perf_rows = raw.get("SE Performance Hoteliere") or []
    if perf_rows:
        cur = conn.execute(
            """
            INSERT OR IGNORE INTO hotix_imports (
                import_ref, source_type, period_granularity, period_start, period_end,
                staging_payload_json, status, confirmed_at, notes
            ) VALUES ('HTX-LEGACY-2026', 'MANUAL', 'DAILY', '2026-01-01', '2026-12-31', '[]', 'CONFIRMED', ?, 'Migration historique SE Performance Hoteliere')
            """,
            (now_iso(),),
        )
        imp_row = conn.execute("SELECT id FROM hotix_imports WHERE import_ref = 'HTX-LEGACY-2026'").fetchone()
        if imp_row:
            imp_id = int(imp_row["id"])
            for p in perf_rows:
                dt = (p.get("date_jour") or today_iso())[:10]
                heb = round_dzd(p.get("ca_hebergement") or 0)
                rest = round_dzd(p.get("ca_restaurant") or 0)
                aut = round_dzd(p.get("autres_revenus") or 0)
                tot = round_dzd(heb + rest + aut)
                occ = int(p.get("chambres_vendues") or 0)
                cap = int(p.get("chambres_disponibles") or 45)
                rate = round_dzd((occ / cap) * 100.0) if cap > 0 else 0.0
                conn.execute(
                    """
                    INSERT OR IGNORE INTO hotix_reports (
                        import_id, period_granularity, report_date, period_key,
                        accommodation_revenue_ht, restaurant_revenue_ht, other_services_revenue_ht,
                        total_revenue_ht, total_revenue_ttc, occupied_rooms, available_rooms, occupancy_rate
                    ) VALUES (?, 'DAILY', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (imp_id, dt, dt, heb, rest, aut, tot, tot, occ, cap, rate),
                )

    conn.execute(
        "INSERT INTO schema_migrations (version, applied_at, checksum) VALUES (?, ?, ?)",
        (version, now_iso(), "legacy_json_v1"),
    )


def initialize_database(db_path: Path | None = None, skip_legacy_seed: bool | None = None) -> None:
    cfg = load_config()
    migrations_dir = cfg.resource_root / "migrations"
    do_skip = cfg.skip_legacy_seed if skip_legacy_seed is None else skip_legacy_seed

    with db_transaction(db_path) as conn:
        for sql_file in sorted(migrations_dir.glob("*.sql")):
            _apply_sql_file(conn, sql_file)
        seed_default_permissions(conn)
        bootstrap_from_env_if_configured(conn)
        if not do_skip:
            legacy_json = cfg.resource_root / "saint_eugene_2026_data.json"
            _import_legacy_saint_eugene_json(conn, legacy_json)
