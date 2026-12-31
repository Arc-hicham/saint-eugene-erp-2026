# -*- coding: utf-8 -*-
"""
Human Resources & Date-Effective Algerian Payroll Module for HSE ERP.
- Essential employee records + immutable salary history
- Configurable, date-effective Algerian legal payroll parameters (CNAS 9%/26% & Progressive IRG)
- Supports BOTH:
    1. Forward calculation from Base Salary (`FROM_BASE`)
    2. Verified numeric bisection solver from user-supplied Net Salary (`FROM_TARGET_NET`)
       using the exact piecewise Algerian legal forward function (never an invented linear formula!),
       displaying complete step-by-step calculation details and requiring manual validation.
- Generates monthly payroll reports, paid/unpaid status, and SCF Payroll accounting proposals.
"""
from __future__ import annotations

import json
import sqlite3

from modules.accounting.service import create_accounting_proposal
from security.audit import record_audit_event
from security.rbac import require_permission
from shared.money import month_key, round_dzd, today_iso


def get_effective_legal_params(conn: sqlite3.Connection, ref_date: str) -> dict:
    dt = ref_date[:10]
    row = conn.execute(
        """
        SELECT * FROM payroll_legal_params
        WHERE effective_from <= ?
          AND (effective_to IS NULL OR effective_to >= ?)
        ORDER BY effective_from DESC, id DESC
        LIMIT 1
        """,
        (dt, dt),
    ).fetchone()
    if not row:
        row = conn.execute("SELECT * FROM payroll_legal_params ORDER BY id DESC LIMIT 1").fetchone()
    if not row:
        raise ValueError("Aucun barème légal de paie algérien configuré.")
    d = dict(row)
    d["irg_brackets"] = json.loads(d["irg_brackets_json"])
    return d


def upsert_payroll_legal_params(conn: sqlite3.Connection, actor: dict, payload: dict) -> dict:
    require_permission(conn, actor, "HR_PAYROLL", "EDIT")
    code = str(payload.get("code") or f"DZ-PARAMS-{today_iso()}").strip()
    brackets = payload.get("irg_brackets") or [
        [20000.0, 0.0],
        [40000.0, 0.23],
        [80000.0, 0.27],
        [160000.0, 0.30],
        [320000.0, 0.33],
        [999999999.0, 0.35],
    ]
    conn.execute(
        """
        INSERT INTO payroll_legal_params (
            code, label, effective_from, effective_to,
            cnas_employee_rate, cnas_employer_rate,
            irg_exemption_threshold, irg_smoothing_upper,
            irg_abatement_rate, irg_abatement_min, irg_abatement_max,
            irg_brackets_json, is_verified, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(code) DO UPDATE SET
            label = excluded.label,
            effective_from = excluded.effective_from,
            effective_to = excluded.effective_to,
            cnas_employee_rate = excluded.cnas_employee_rate,
            cnas_employer_rate = excluded.cnas_employer_rate,
            irg_exemption_threshold = excluded.irg_exemption_threshold,
            irg_smoothing_upper = excluded.irg_smoothing_upper,
            irg_abatement_rate = excluded.irg_abatement_rate,
            irg_abatement_min = excluded.irg_abatement_min,
            irg_abatement_max = excluded.irg_abatement_max,
            irg_brackets_json = excluded.irg_brackets_json,
            notes = excluded.notes
        """,
        (
            code,
            str(payload.get("label") or code),
            str(payload.get("effective_from") or "2022-01-01")[:10],
            payload.get("effective_to"),
            float(payload.get("cnas_employee_rate") or 9.0),
            float(payload.get("cnas_employer_rate") or 26.0),
            float(payload.get("irg_exemption_threshold") or 30000.0),
            float(payload.get("irg_smoothing_upper") or 35000.0),
            float(payload.get("irg_abatement_rate") or 40.0),
            float(payload.get("irg_abatement_min") or 1000.0),
            float(payload.get("irg_abatement_max") or 1500.0),
            json.dumps(brackets),
            1,
            str(payload.get("notes") or ""),
        ),
    )
    record_audit_event(conn, user=actor, action_type="MODIFICATION", module="HR_PAYROLL", entity_type="payroll_legal_params", entity_id=code, after=payload)
    return get_effective_legal_params(conn, str(payload.get("effective_from") or today_iso()))


def compute_irg_from_params(taxable_income: float, params: dict) -> tuple[float, dict]:
    rev = round_dzd(taxable_income)
    ex_thresh = float(params["irg_exemption_threshold"])
    if rev <= ex_thresh:
        return 0.0, {"taxable_income": rev, "exempt": True, "raw_bracket_tax": 0.0, "abatement": 0.0, "smoothed": False}

    raw_tax = 0.0
    floor_val = 0.0
    for ceiling_val, rate in params["irg_brackets"]:
        c_val = float(ceiling_val)
        r_val = float(rate)
        if rev <= floor_val:
            break
        raw_tax += (min(rev, c_val) - floor_val) * r_val
        floor_val = c_val

    ab_rate = float(params["irg_abatement_rate"]) / 100.0
    ab_min = float(params["irg_abatement_min"])
    ab_max = float(params["irg_abatement_max"])
    abatement = min(max(raw_tax * ab_rate, ab_min), ab_max)
    irg = max(0.0, raw_tax - abatement)

    smoothed = False
    smooth_upper = float(params["irg_smoothing_upper"])
    if ex_thresh < rev < smooth_upper:
        irg = max(0.0, irg * (137.0 / 51.0) - (27_925.0 / 8.0))
        smoothed = True

    irg_final = round_dzd(irg)
    return irg_final, {
        "taxable_income": rev,
        "exempt": False,
        "raw_bracket_tax": round_dzd(raw_tax),
        "abatement": round_dzd(abatement),
        "smoothed_30k_35k": smoothed,
        "irg_final": irg_final,
    }


def calculate_algerian_payroll_forward(
    *,
    base_salary: float,
    bonuses_cotisable: float,
    allowances_taxable: float,
    allowances_exempt: float,
    other_deductions: float,
    params: dict,
) -> dict:
    base = round_dzd(base_salary)
    bonuses = round_dzd(bonuses_cotisable)
    allow_tax = round_dzd(allowances_taxable)
    allow_ex = round_dzd(allowances_exempt)
    ded = round_dzd(other_deductions)

    cnas_base = round_dzd(base + bonuses)
    cnas_emp_rate = float(params["cnas_employee_rate"]) / 100.0
    cnas_pat_rate = float(params["cnas_employer_rate"]) / 100.0

    cnas_emp = round_dzd(cnas_base * cnas_emp_rate)
    cnas_pat = round_dzd(cnas_base * cnas_pat_rate)
    gross = round_dzd(cnas_base + allow_tax + allow_ex)
    taxable = round_dzd(max(0.0, cnas_base - cnas_emp + allow_tax))
    irg, irg_breakdown = compute_irg_from_params(taxable, params)
    net = round_dzd(max(0.0, gross - cnas_emp - irg - ded))
    employer_cost = round_dzd(gross + cnas_pat)

    return {
        "base_salary": base,
        "bonuses_cotisable": bonuses,
        "allowances_taxable": allow_tax,
        "allowances_exempt": allow_ex,
        "cnas_base": cnas_base,
        "gross_salary": gross,
        "cnas_employee": cnas_emp,
        "taxable_income": taxable,
        "irg_amount": irg,
        "other_deductions": ded,
        "net_salary": net,
        "cnas_employer": cnas_pat,
        "total_employer_cost": employer_cost,
        "legal_params_code": params["code"],
        "effective_from": params["effective_from"],
        "irg_breakdown": irg_breakdown,
    }


def estimate_payroll_from_target_net(
    *,
    target_net_salary: float,
    bonuses_cotisable: float,
    allowances_taxable: float,
    allowances_exempt: float,
    other_deductions: float,
    params: dict,
) -> dict:
    """
    Numerically solve for Base Salary using monotonic bisection over the verified
    Algerian forward payroll calculation (never assuming a universal linear reverse formula!).
    """
    target = round_dzd(target_net_salary)
    if target <= 0:
        raise ValueError("Le salaire net cible doit être strictement positif.")

    low = 0.0
    high = max(target * 2.5, 100_000.0)
    while calculate_algerian_payroll_forward(
        base_salary=high,
        bonuses_cotisable=bonuses_cotisable,
        allowances_taxable=allowances_taxable,
        allowances_exempt=allowances_exempt,
        other_deductions=other_deductions,
        params=params,
    )["net_salary"] < target:
        high *= 2.0

    best = None
    for _ in range(70):
        mid = (low + high) / 2.0
        res = calculate_algerian_payroll_forward(
            base_salary=mid,
            bonuses_cotisable=bonuses_cotisable,
            allowances_taxable=allowances_taxable,
            allowances_exempt=allowances_exempt,
            other_deductions=other_deductions,
            params=params,
        )
        best = res
        if abs(res["net_salary"] - target) <= 0.01:
            break
        if res["net_salary"] < target:
            low = mid
        else:
            high = mid

    assert best is not None
    best["target_net_requested"] = target
    best["solver_note"] = "Estimation numérique vérifiée sur barème légal algérien en vigueur; validation manuelle requise."
    return best


def upsert_employee(conn: sqlite3.Connection, actor: dict, payload: dict) -> dict:
    require_permission(conn, actor, "HR_PAYROLL", "CREATE")
    emp_id = payload.get("id")
    full_name = str(payload.get("full_name") or "").strip()
    if not full_name:
        raise ValueError("Nom complet du salarié requis.")
    position = str(payload.get("position") or "Collaborateur Hôtel").strip()
    dept = str(payload.get("department") or "Exploitation").strip()
    rec_date = str(payload.get("recruitment_date") or today_iso())[:10]
    exit_date = (str(payload.get("exit_date") or "").strip()[:10]) or None
    status = "EXITED" if exit_date else str(payload.get("status") or "ACTIVE").upper()
    pm = str(payload.get("payment_method") or "BANK_TRANSFER").upper()

    base_sal = round_dzd(payload.get("base_salary") or 0.0)
    target_net = round_dzd(payload["target_net_salary"]) if payload.get("target_net_salary") not in (None, "", 0, "0") else None
    bonuses = round_dzd(payload.get("default_bonuses_cotisable") or 0.0)
    allow_tax = round_dzd(payload.get("default_allowances_taxable") or 0.0)
    allow_ex = round_dzd(payload.get("default_allowances_exempt") or 0.0)

    if target_net and base_sal <= 0:
        params = get_effective_legal_params(conn, today_iso())
        solved = estimate_payroll_from_target_net(
            target_net_salary=target_net,
            bonuses_cotisable=bonuses,
            allowances_taxable=allow_tax,
            allowances_exempt=allow_ex,
            other_deductions=0.0,
            params=params,
        )
        base_sal = solved["base_salary"]

    if emp_id:
        prev = conn.execute("SELECT * FROM employees WHERE id = ?", (int(emp_id),)).fetchone()
        if not prev:
            raise ValueError("Employé introuvable.")
        before = dict(prev)
        conn.execute(
            """
            UPDATE employees SET
                full_name = ?, position = ?, department = ?, recruitment_date = ?, exit_date = ?,
                contract_type = ?, contract_ref = ?, payment_method = ?, cnas_number = ?, rib = ?,
                base_salary = ?, target_net_salary = ?, default_bonuses_cotisable = ?,
                default_allowances_taxable = ?, default_allowances_exempt = ?, status = ?
            WHERE id = ?
            """,
            (
                full_name,
                position,
                dept,
                rec_date,
                exit_date,
                str(payload.get("contract_type") or prev["contract_type"]),
                str(payload.get("contract_ref") or prev["contract_ref"]),
                pm,
                str(payload.get("cnas_number") or prev["cnas_number"]),
                str(payload.get("rib") or prev["rib"]),
                base_sal,
                target_net,
                bonuses,
                allow_tax,
                allow_ex,
                status,
                int(emp_id),
            ),
        )
        if abs(float(prev["base_salary"]) - base_sal) >= 0.01 or prev["target_net_salary"] != target_net:
            conn.execute(
                """
                INSERT INTO employee_salary_history (employee_id, effective_date, base_salary, target_net_salary, payment_method, reason, recorded_by)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (int(emp_id), today_iso(), base_sal, target_net, pm, str(payload.get("salary_change_reason") or "Révision salariale"), int(actor["id"])),
            )
        out = get_employee(conn, int(emp_id))
        record_audit_event(conn, user=actor, action_type="MODIFICATION", module="HR_PAYROLL", entity_type="employees", entity_id=out["matricule"], before=before, after=out)
        return out

    cnt = conn.execute("SELECT COUNT(*) AS c FROM employees").fetchone()["c"]
    mat = str(payload.get("matricule") or f"HSE-EMP-{int(cnt) + 1:04d}").strip()
    cur = conn.execute(
        """
        INSERT INTO employees (
            matricule, full_name, position, department, recruitment_date, exit_date,
            contract_type, contract_ref, payment_method, cnas_number, rib,
            base_salary, target_net_salary, default_bonuses_cotisable,
            default_allowances_taxable, default_allowances_exempt, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            mat,
            full_name,
            position,
            dept,
            rec_date,
            exit_date,
            str(payload.get("contract_type") or "CDI"),
            str(payload.get("contract_ref") or ""),
            pm,
            str(payload.get("cnas_number") or ""),
            str(payload.get("rib") or ""),
            base_sal,
            target_net,
            bonuses,
            allow_tax,
            allow_ex,
            status,
        ),
    )
    new_id = int(cur.lastrowid)
    conn.execute(
        """
        INSERT INTO employee_salary_history (employee_id, effective_date, base_salary, target_net_salary, payment_method, reason, recorded_by)
        VALUES (?, ?, ?, ?, ?, 'Embauche initiale', ?)
        """,
        (new_id, rec_date, base_sal, target_net, pm, int(actor["id"])),
    )
    out = get_employee(conn, new_id)
    record_audit_event(conn, user=actor, action_type="CREATION", module="HR_PAYROLL", entity_type="employees", entity_id=mat, after=out)
    return out


def get_employee(conn: sqlite3.Connection, employee_id: int) -> dict:
    row = conn.execute("SELECT * FROM employees WHERE id = ?", (int(employee_id),)).fetchone()
    if not row:
        raise ValueError("Employé introuvable.")
    d = dict(row)
    d["salary_history"] = [
        dict(h)
        for h in conn.execute("SELECT * FROM employee_salary_history WHERE employee_id = ? ORDER BY id DESC", (int(employee_id),)).fetchall()
    ]
    return d


def generate_or_preview_payslip(
    conn: sqlite3.Connection,
    actor: dict,
    *,
    employee_id: int,
    period_month: str,
    calculation_mode: str = "FROM_BASE",
    base_salary: float | None = None,
    target_net_salary: float | None = None,
    bonuses_cotisable: float | None = None,
    allowances_taxable: float | None = None,
    allowances_exempt: float | None = None,
    other_deductions: float = 0.0,
    save_draft: bool = True,
) -> dict:
    require_permission(conn, actor, "HR_PAYROLL", "CREATE")
    emp = get_employee(conn, employee_id)
    if emp["status"] != "ACTIVE":
        raise ValueError(f"L'employé {emp['full_name']} n'est pas actif ({emp['status']}).")

    p_month = month_key(f"{period_month}-01")
    params = get_effective_legal_params(conn, f"{p_month}-01")
    mode = calculation_mode.upper()

    bon = bonuses_cotisable if bonuses_cotisable is not None else float(emp["default_bonuses_cotisable"])
    al_tax = allowances_taxable if allowances_taxable is not None else float(emp["default_allowances_taxable"])
    al_ex = allowances_exempt if allowances_exempt is not None else float(emp["default_allowances_exempt"])

    if mode == "FROM_TARGET_NET" or (target_net_salary is not None and float(target_net_salary) > 0):
        mode = "FROM_TARGET_NET"
        t_net = float(target_net_salary if target_net_salary is not None else (emp["target_net_salary"] or 0))
        calc = estimate_payroll_from_target_net(
            target_net_salary=t_net,
            bonuses_cotisable=bon,
            allowances_taxable=al_tax,
            allowances_exempt=al_ex,
            other_deductions=other_deductions,
            params=params,
        )
    else:
        mode = "FROM_BASE"
        b_sal = float(base_salary if base_salary is not None else emp["base_salary"])
        calc = calculate_algerian_payroll_forward(
            base_salary=b_sal,
            bonuses_cotisable=bon,
            allowances_taxable=al_tax,
            allowances_exempt=al_ex,
            other_deductions=other_deductions,
            params=params,
        )

    if not save_draft:
        return {"preview": True, "employee": emp, "period_month": p_month, "calculation": calc}

    existing = conn.execute("SELECT id, validation_status FROM payslips WHERE period_month = ? AND employee_id = ?", (p_month, int(employee_id))).fetchone()
    if existing and existing["validation_status"] == "VALIDATED":
        raise ValueError(f"Le bulletin de paie de {emp['full_name']} pour {p_month} est déjà validé.")

    ps_ref = f"PAIE-{p_month}-{emp['matricule']}"
    if existing:
        conn.execute(
            """
            UPDATE payslips SET
                legal_params_id = ?, calculation_mode = ?, base_salary = ?, bonuses_cotisable = ?,
                allowances_taxable = ?, allowances_exempt = ?, cnas_base = ?, gross_salary = ?,
                cnas_employee = ?, taxable_income = ?, irg_amount = ?, other_deductions = ?,
                net_salary = ?, cnas_employer = ?, total_employer_cost = ?, calculation_details_json = ?
            WHERE id = ?
            """,
            (
                params["id"],
                mode,
                calc["base_salary"],
                calc["bonuses_cotisable"],
                calc["allowances_taxable"],
                calc["allowances_exempt"],
                calc["cnas_base"],
                calc["gross_salary"],
                calc["cnas_employee"],
                calc["taxable_income"],
                calc["irg_amount"],
                calc["other_deductions"],
                calc["net_salary"],
                calc["cnas_employer"],
                calc["total_employer_cost"],
                json.dumps(calc, ensure_ascii=False),
                existing["id"],
            ),
        )
        ps_id = int(existing["id"])
    else:
        cur = conn.execute(
            """
            INSERT INTO payslips (
                payslip_ref, period_month, employee_id, legal_params_id, calculation_mode,
                base_salary, bonuses_cotisable, allowances_taxable, allowances_exempt,
                cnas_base, gross_salary, cnas_employee, taxable_income, irg_amount,
                other_deductions, net_salary, cnas_employer, total_employer_cost,
                calculation_details_json, validation_status, payment_status, payment_method
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', 'UNPAID', ?)
            """,
            (
                ps_ref,
                p_month,
                int(employee_id),
                params["id"],
                mode,
                calc["base_salary"],
                calc["bonuses_cotisable"],
                calc["allowances_taxable"],
                calc["allowances_exempt"],
                calc["cnas_base"],
                calc["gross_salary"],
                calc["cnas_employee"],
                calc["taxable_income"],
                calc["irg_amount"],
                calc["other_deductions"],
                calc["net_salary"],
                calc["cnas_employer"],
                calc["total_employer_cost"],
                json.dumps(calc, ensure_ascii=False),
                emp["payment_method"],
            ),
        )
        ps_id = int(cur.lastrowid)

    record_audit_event(conn, user=actor, action_type="CREATION", module="HR_PAYROLL", entity_type="payslips", entity_id=ps_ref, after=calc, reason="Préparation bulletin de paie (en attente validation manuelle)")
    return get_payslip(conn, ps_id)


def validate_payslip(conn: sqlite3.Connection, actor: dict, payslip_id: int, mark_paid: bool = False) -> dict:
    """Manual validation of a payslip + automatic generation of SCF Payroll accounting proposal."""
    require_permission(conn, actor, "HR_PAYROLL", "EDIT")
    ps = get_payslip(conn, payslip_id)
    pay_st = "PAID" if mark_paid else ps["payment_status"]
    paid_dt = today_iso() if mark_paid and not ps["paid_date"] else ps["paid_date"]

    conn.execute(
        "UPDATE payslips SET validation_status = 'VALIDATED', payment_status = ?, paid_date = ?, validated_by = ? WHERE id = ?",
        (pay_st, paid_dt, int(actor["id"]), int(payslip_id)),
    )

    # Emit SCF Payroll Journal Proposal (631 Gross + 635 Employer CNAS vs 421 Net + 431 CNAS 35% + 442 IRG)
    tot_cnas = round_dzd(float(ps["cnas_employee"]) + float(ps["cnas_employer"]))
    scf_lines = [
        {"account_code": "631000", "label": f"Salaire brut {ps['full_name']} ({ps['period_month']})", "debit": float(ps["gross_salary"]), "credit": 0.0},
    ]
    if float(ps["cnas_employer"]) > 0:
        scf_lines.append({"account_code": "635000", "label": f"CNAS patronale 26% {ps['full_name']}", "debit": float(ps["cnas_employer"]), "credit": 0.0})
    if float(ps["net_salary"]) > 0:
        scf_lines.append({"account_code": "421000", "label": f"Net à payer {ps['full_name']}", "debit": 0.0, "credit": float(ps["net_salary"])})
    if tot_cnas > 0:
        scf_lines.append({"account_code": "431000", "label": f"Cotisations CNAS (9%+26%) {ps['full_name']}", "debit": 0.0, "credit": tot_cnas})
    if float(ps["irg_amount"]) > 0:
        scf_lines.append({"account_code": "442000", "label": f"IRG retenu {ps['full_name']}", "debit": 0.0, "credit": float(ps["irg_amount"])})
    if float(ps["other_deductions"]) > 0:
        scf_lines.append({"account_code": "421000", "label": f"Autres retenues {ps['full_name']}", "debit": 0.0, "credit": float(ps["other_deductions"])})

    create_accounting_proposal(
        conn,
        actor=actor,
        journal_code="PAYROLL",
        entry_date=f"{ps['period_month']}-28",
        description=f"Paie validée {ps['payslip_ref']} — {ps['full_name']}",
        lines=scf_lines,
        source_module="HR_PAYROLL",
        source_id=payslip_id,
        event_type="PAYSLIP_VALIDATED",
    )

    record_audit_event(
        conn,
        user=actor,
        action_type="APPROVAL",
        module="HR_PAYROLL",
        entity_type="payslips",
        entity_id=ps["payslip_ref"],
        after={"validation_status": "VALIDATED", "payment_status": pay_st},
        reason="Validation manuelle bulletin de paie et génération proposition comptable SCF",
    )
    return get_payslip(conn, payslip_id)


def mark_payslip_paid(conn: sqlite3.Connection, actor: dict, payslip_id: int, payment_date: str | None = None) -> dict:
    require_permission(conn, actor, "HR_PAYROLL", "EDIT")
    ps = get_payslip(conn, payslip_id)
    if ps["validation_status"] != "VALIDATED":
        raise ValueError("Validez d'abord le bulletin de paie avant d'enregistrer son décaissement.")
    p_dt = (payment_date or today_iso())[:10]
    conn.execute("UPDATE payslips SET payment_status = 'PAID', paid_date = ? WHERE id = ?", (p_dt, int(payslip_id)))
    treasury_acc = "531000" if ps["payment_method"] == "CASH" else "512100"
    create_accounting_proposal(
        conn,
        actor=actor,
        journal_code="CASH" if ps["payment_method"] == "CASH" else "BANK",
        entry_date=p_dt,
        description=f"Règlement salaire {ps['payslip_ref']} — {ps['full_name']}",
        lines=[
            {"account_code": "421000", "label": f"Paiement net {ps['full_name']}", "debit": float(ps["net_salary"]), "credit": 0.0},
            {"account_code": treasury_acc, "label": f"Décaissement salaire {ps['payslip_ref']}", "debit": 0.0, "credit": float(ps["net_salary"])},
        ],
        source_module="HR_PAYROLL",
        source_id=payslip_id,
        event_type="PAYSLIP_PAID",
    )
    return get_payslip(conn, payslip_id)


def get_payslip(conn: sqlite3.Connection, payslip_id: int) -> dict:
    row = conn.execute(
        """
        SELECT ps.*, e.matricule, e.full_name, e.position, e.department
        FROM payslips ps
        JOIN employees e ON e.id = ps.employee_id
        WHERE ps.id = ?
        """,
        (int(payslip_id),),
    ).fetchone()
    if not row:
        raise ValueError("Bulletin de paie introuvable.")
    d = dict(row)
    d["calculation_details"] = json.loads(d.get("calculation_details_json") or "{}")
    return d


def get_hr_payroll_overview(conn: sqlite3.Connection, period_month: str | None = None) -> dict:
    p_month = period_month[:7] if period_month else month_key()
    employees = [dict(r) for r in conn.execute("SELECT * FROM employees ORDER BY status ASC, full_name ASC").fetchall()]
    slips = [
        dict(r)
        for r in conn.execute(
            """
            SELECT ps.*, e.matricule, e.full_name, e.position, e.department
            FROM payslips ps
            JOIN employees e ON e.id = ps.employee_id
            WHERE ps.period_month = ?
            ORDER BY e.full_name ASC
            """,
            (p_month,),
        ).fetchall()
    ]
    legal_params = [dict(r) for r in conn.execute("SELECT * FROM payroll_legal_params ORDER BY effective_from DESC").fetchall()]
    summary = {
        "period_month": p_month,
        "active_employees": sum(1 for e in employees if e["status"] == "ACTIVE"),
        "payslips_count": len(slips),
        "total_gross": round_dzd(sum(s["gross_salary"] for s in slips)),
        "total_net": round_dzd(sum(s["net_salary"] for s in slips)),
        "total_cnas_employee": round_dzd(sum(s["cnas_employee"] for s in slips)),
        "total_cnas_employer": round_dzd(sum(s["cnas_employer"] for s in slips)),
        "total_irg": round_dzd(sum(s["irg_amount"] for s in slips)),
        "total_employer_cost": round_dzd(sum(s["total_employer_cost"] for s in slips)),
        "paid_count": sum(1 for s in slips if s["payment_status"] == "PAID"),
        "unpaid_count": sum(1 for s in slips if s["payment_status"] == "UNPAID"),
    }
    return {"summary": summary, "employees": employees, "payslips": slips, "legal_parameters": legal_params}
