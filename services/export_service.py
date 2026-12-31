# -*- coding: utf-8 -*-
"""
Universal permission-aware export service for HSE ERP (CSV, Excel .xlsx, PDF .pdf).
Preserves exact financial figures, official Hôtel Saint Eugène branding, and logs every export in audit_logs.
"""
from __future__ import annotations

import csv
import io
import sqlite3
from typing import Sequence

import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

from security.audit import record_audit_event
from security.rbac import require_permission
from shared.money import now_iso


def _get_hotel_header(conn: sqlite3.Connection) -> dict:
    row = conn.execute("SELECT * FROM hotel_settings WHERE id = 1").fetchone()
    return dict(row) if row else {"raison_sociale": "HOTEL SAINT EUGENE", "forme_juridique": "SARL"}


def export_dataset(
    conn: sqlite3.Connection,
    *,
    actor: dict,
    module: str,
    report_title: str,
    columns: Sequence[tuple[str, str]],
    rows: Sequence[dict],
    fmt: str,
) -> tuple[bytes, str, str]:
    """
    Export rows as 'csv', 'xlsx', or 'pdf' after enforcing RBAC EXPORT permission on `module`.
    `columns` is a sequence of `(field_key, column_label)`.
    Returns `(file_bytes, mime_type, suggested_extension)`.
    """
    require_permission(conn, actor, module, "EXPORT")
    fmt_clean = (fmt or "csv").strip().lower()
    hotel = _get_hotel_header(conn)

    if fmt_clean == "csv":
        sio = io.StringIO()
        writer = csv.writer(sio, delimiter=";")
        writer.writerow([f"{hotel.get('raison_sociale', 'HOTEL SAINT EUGENE')} ({hotel.get('forme_juridique', 'SARL')}) — {report_title}"])
        writer.writerow([f"Export: {now_iso()} | Utilisateur: {actor.get('full_name') or actor.get('username')}"])
        writer.writerow([])
        writer.writerow([label for _, label in columns])
        for r in rows:
            writer.writerow([r.get(k, "") if r.get(k) is not None else "" for k, _ in columns])
        data = ("\ufeff" + sio.getvalue()).encode("utf-8")
        mime, ext = "text/csv; charset=utf-8", "csv"

    elif fmt_clean in ("xlsx", "excel"):
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = (report_title[:28] or "HSE_Export").replace("/", "-")

        title_font = Font(name="Calibri", size=13, bold=True, color="FFFFFF")
        hdr_fill = PatternFill("solid", fgColor="1E293B")
        gold_fill = PatternFill("solid", fgColor="B45309")
        thin = Side(border_style="thin", color="CBD5E1")
        border = Border(left=thin, right=thin, top=thin, bottom=thin)

        ws.append([f"{hotel.get('raison_sociale', 'HOTEL SAINT EUGENE')} 4★ — {report_title}"])
        ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=max(1, len(columns)))
        ws.cell(row=1, column=1).font = title_font
        ws.cell(row=1, column=1).fill = gold_fill
        ws.append(
            [
                f"RC: {hotel.get('rc', '')} | NIF: {hotel.get('nif', '')} | NIS: {hotel.get('nis', '')} | Exporté le {now_iso()} par {actor.get('username', '')}"
            ]
        )
        ws.append([])
        header_row_idx = 4
        ws.append([label for _, label in columns])
        for col_idx in range(1, len(columns) + 1):
            c = ws.cell(row=header_row_idx, column=col_idx)
            c.font = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
            c.fill = hdr_fill
            c.alignment = Alignment(horizontal="center", vertical="center")
            c.border = border

        for r in rows:
            vals = []
            for k, _ in columns:
                v = r.get(k, "")
                vals.append("" if v is None else v)
            ws.append(vals)
            cur_r = ws.max_row
            for col_idx in range(1, len(columns) + 1):
                cell = ws.cell(row=cur_r, column=col_idx)
                cell.border = border
                if isinstance(cell.value, float):
                    cell.number_format = "#,##0.00"

        for col_cells in ws.columns:
            col_letter = openpyxl.utils.get_column_letter(col_cells[0].column)
            max_len = max((len(str(c.value or "")) for c in col_cells[2:]), default=12)
            ws.column_dimensions[col_letter].width = min(max(max_len + 4, 12), 45)

        bio = io.BytesIO()
        wb.save(bio)
        data = bio.getvalue()
        mime, ext = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "xlsx"

    elif fmt_clean == "pdf":
        bio = io.BytesIO()
        page_sz = landscape(A4) if len(columns) > 5 else A4
        doc = SimpleDocTemplate(bio, pagesize=page_sz, leftMargin=24, rightMargin=24, topMargin=24, bottomMargin=24)
        styles = getSampleStyleSheet()
        title_style = ParagraphStyle("HSETitle", parent=styles["Heading2"], textColor=colors.HexColor("#0F172A"), spaceAfter=4)
        sub_style = ParagraphStyle("HSESub", parent=styles["Normal"], fontSize=8.5, textColor=colors.HexColor("#475569"), spaceAfter=10)
        cell_style = ParagraphStyle("HSECell", parent=styles["Normal"], fontSize=7.8, leading=9.5)

        story = [
            Paragraph(f"{hotel.get('raison_sociale', 'HOTEL SAINT EUGENE')} ({hotel.get('forme_juridique', 'SARL')}) — {report_title}", title_style),
            Paragraph(
                f"{hotel.get('adresse', '')} | RC: {hotel.get('rc', '')} | NIF: {hotel.get('nif', '')} | RIB CPA: {hotel.get('cpa_rib', '')}<br/>"
                f"Édité le {now_iso()} par {actor.get('full_name') or actor.get('username')} ({len(rows)} lignes)",
                sub_style,
            ),
            Spacer(1, 4),
        ]

        table_data = [[label for _, label in columns]]
        for r in rows:
            row_cells = []
            for k, _ in columns:
                v = r.get(k, "")
                if isinstance(v, float):
                    txt = f"{v:,.2f}".replace(",", " ")
                else:
                    txt = "" if v is None else str(v)
                row_cells.append(Paragraph(txt[:140].replace("&", "&amp;").replace("<", "&lt;"), cell_style))
            table_data.append(row_cells)

        tbl = Table(table_data, repeatRows=1)
        tbl.setStyle(
            TableStyle(
                [
                    ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#0F172A")),
                    ("TEXTCOLOR", (0, 0), (-1, 0), colors.white),
                    ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
                    ("FONTSIZE", (0, 0), (-1, 0), 8),
                    ("BOTTOMPADDING", (0, 0), (-1, 0), 6),
                    ("TOPPADDING", (0, 0), (-1, 0), 6),
                    ("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#CBD5E1")),
                    ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#F8FAFC")]),
                    ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ]
            )
        )
        story.append(tbl)
        doc.build(story)
        data = bio.getvalue()
        mime, ext = "application/pdf", "pdf"
    else:
        raise ValueError(f"Format d'export non supporté: {fmt}")

    record_audit_event(
        conn,
        user=actor,
        action_type="EXPORT",
        module=module,
        entity_type="report_export",
        entity_id=f"{report_title}.{ext}",
        after={"format": ext, "row_count": len(rows)},
        reason=f"Export {ext.upper()} ({len(rows)} lignes)",
    )
    return data, mime, ext
