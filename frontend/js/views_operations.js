/* -*- coding: utf-8 -*-
 * HSE ERP — Operational Modules Views:
 * 1. Executive Management Dashboard (16 KPIs)
 * 2. Hotix HNG Import (XLSX/XLS/CSV/PDF, Preview & Manual Correction, DAILY/MONTHLY/ANNUAL strict separation)
 * 3. Central Cash Register & Cashier Sessions (Opening, Operations, CPA Deposit, Physical Variance)
 * 4. Invoices, Proforma, Room Categories & Observations, OCR Scan, A4 Print, Multi-Payments
 * 5. Expenses & Configurable Soft-Deactivatable Expense Categories + Analytics
 */
(function () {
  "use strict";

  const ROOM_CATEGORIES = [
    { code: "SGL-STD", label: "Single Standard" },
    { code: "SGL-MER", label: "Single Vue Mer" },
    { code: "DBL-STD", label: "Double Standard" },
    { code: "DBL-MER", label: "Double Vue Mer" },
    { code: "TWIN", label: "Chambre Twin" },
    { code: "TRP", label: "Chambre Triple" },
    { code: "SDL", label: "Suite Deluxe" },
    { code: "SSE", label: "Suite Saint Eugène" },
  ];

  function kpiHtml(label, valueStr, sub, cls) {
    return (
      '<div class="kpi-card ' +
      (cls || "") +
      '"><div class="kpi-label">' +
      window.HSEApi.escapeHtml(label) +
      '</div><div class="kpi-value">' +
      window.HSEApi.escapeHtml(valueStr) +
      "</div>" +
      (sub ? '<div class="kpi-sub">' + window.HSEApi.escapeHtml(sub) + "</div>" : "") +
      "</div>"
    );
  }

  // 1. DASHBOARD (16 KPIs)
  async function renderDashboard(root) {
    const I = window.HSEI18n;
    const data = await window.HSEApi.get("/api/dashboard?ref_date=" + I.todayISO());
    const k = data.kpis || {};

    root.innerHTML =
      '<div class="alert alert-info">' +
      window.HSEApi.escapeHtml(I.t("hotix_notice")) +
      "</div>" +
      '<div class="kpi-grid">' +
      kpiHtml(I.t("kpi_daily_rev"), I.formatDZD(k.daily_revenue_ht), "Date réf : " + data.reference_date) +
      kpiHtml(I.t("kpi_monthly_rev"), I.formatDZD(k.monthly_revenue_ht), "Mois : " + data.reference_month) +
      kpiHtml(I.t("kpi_annual_rev"), I.formatDZD(k.annual_revenue_ht), "Exercice : " + data.reference_year) +
      kpiHtml(I.t("kpi_accom_rev"), I.formatDZD(k.accommodation_revenue_ht), "Hébergement 4★") +
      kpiHtml(I.t("kpi_rest_rev"), I.formatDZD(k.restaurant_revenue_ht), "Restauration & Banquets") +
      kpiHtml(I.t("kpi_other_rev"), I.formatDZD(k.other_service_revenue_ht), "Services annexes") +
      kpiHtml(I.t("kpi_occupancy"), Number(k.occupancy_rate || 0).toFixed(2) + " %", "Hotix HNG", "kpi-info") +
      kpiHtml(I.t("kpi_cash"), I.formatDZD(k.cash_position), "Caisse Centrale Hôtel", "kpi-success") +
      kpiHtml(I.t("kpi_cpa"), I.formatDZD(k.cpa_bank_balance), "CPA Bab El Oued (175)", "kpi-success") +
      kpiHtml(I.t("kpi_collections"), I.formatDZD(k.customer_collections_ttc), "Créances : " + I.formatDZD(k.customer_receivables_ttc)) +
      kpiHtml(I.t("kpi_liabilities"), I.formatDZD(k.supplier_liabilities_ttc), "Fournisseurs restant dû", "kpi-danger") +
      kpiHtml(I.t("kpi_payroll"), I.formatDZD(k.payroll_cost_monthly), "Annuel : " + I.formatDZD(k.payroll_cost_annual)) +
      kpiHtml(I.t("kpi_bdl"), I.formatDZD(k.bdl_outstanding_loan), "Indépendant du solde CPA", "kpi-info") +
      kpiHtml(I.t("kpi_vat"), I.formatDZD(k.vat_net_payable_g50), "Total G50 : " + I.formatDZD(k.total_g50_payable)) +
      kpiHtml(
        I.t("kpi_result"),
        I.formatDZD(k.monthly_accounting_result),
        "Résultat d'exploitation mensuel",
        k.monthly_accounting_result >= 0 ? "kpi-success" : "kpi-danger"
      ) +
      kpiHtml(
        I.t("kpi_unreconciled"),
        String(k.unreconciled_bank_tx_count || 0) + " op.",
        "Montant : " + I.formatDZD(k.unreconciled_bank_tx_amount),
        k.unreconciled_bank_tx_count > 0 ? "kpi-danger" : "kpi-success"
      ) +
      "</div>" +
      '<div class="split-2"><div class="card"><div class="card-header"><h3>Dépenses par Catégorie</h3></div><div id="dash-exp-cat"></div></div>' +
      '<div class="card"><div class="card-header"><h3>Situation des Chèques</h3></div><div id="dash-chq-sum"></div></div></div>';

    window.HSEDataTable.render(document.getElementById("dash-exp-cat"), {
      rows: data.expenses_by_category || [],
      exportDataset: "expenses",
      pageSize: 8,
      columns: [
        { key: "cat_code", label: "Code" },
        { key: "cat_name", label: "Catégorie" },
        { key: "total_ht", label: "Montant HT", currency: true },
        { key: "total_ttc", label: "Montant TTC", currency: true },
      ],
    });

    window.HSEDataTable.render(document.getElementById("dash-chq-sum"), {
      rows: data.cheque_status_summary || [],
      exportDataset: "cheques",
      pageSize: 8,
      columns: [
        { key: "direction", label: "Sens" },
        { key: "status", label: "Statut" },
        { key: "count", label: "Nombre", numeric: true },
        { key: "total_amount", label: "Montant", currency: true },
      ],
    });
  }

  // 2. HOTIX HNG IMPORT MODULE
  async function renderHotix(root, gran) {
    const granularity = gran || "DAILY";
    const data = await window.HSEApi.get("/api/hotix/reports?granularity=" + granularity);
    const canWrite = window.HSEApp.can("HOTIX", "IMPORT") || window.HSEApp.can("HOTIX", "CREATE");

    root.innerHTML =
      '<div class="alert alert-warning">' +
      window.HSEApi.escapeHtml(window.HSEI18n.t("hotix_notice")) +
      "</div>" +
      '<div class="tabs-bar">' +
      ["DAILY", "MONTHLY", "ANNUAL"]
        .map(
          (g) =>
            '<button type="button" class="tab-btn ' +
            (g === granularity ? "active" : "") +
            '" data-gran="' +
            g +
            '">Rapports ' +
            (g === "DAILY" ? "Journaliers (DAILY)" : g === "MONTHLY" ? "Mensuels (MONTHLY)" : "Annuels (ANNUAL)") +
            "</button>"
        )
        .join("") +
      "</div>" +
      (canWrite
        ? '<div class="split-2"><div class="card"><div class="card-header"><h3>Import Fichier Hotix (XLSX / XLS / CSV / PDF)</h3></div>' +
          '<form id="hotix-upload-form" class="form-grid">' +
          '<label><span>Périodicité</span><select name="period_granularity"><option value="DAILY">DAILY (Journalier)</option><option value="MONTHLY">MONTHLY (Mensuel)</option><option value="ANNUAL">ANNUAL (Annuel)</option></select></label>' +
          '<label><span>Fichier Hotix HNG</span><input type="file" name="file" accept=".xlsx,.xls,.csv,.pdf" required /></label>' +
          '<label><span>Notes</span><input type="text" name="notes" placeholder="Rapport clôture Hotix" /></label>' +
          '<div><button type="submit" class="btn btn-primary" style="margin-top:21px">Analyser &amp; Prévisualiser</button></div>' +
          "</form><div id=\"hotix-preview-box\"></div></div>" +
          '<div class="card"><div class="card-header"><h3>Saisie Manuelle Rapport Hotix</h3></div>' +
          '<form id="hotix-manual-form" class="form-grid">' +
          '<label><span>Type Période</span><select name="period_granularity"><option value="' +
          granularity +
          '">' +
          granularity +
          '</option><option value="DAILY">DAILY</option><option value="MONTHLY">MONTHLY</option><option value="ANNUAL">ANNUAL</option></select></label>' +
          '<label><span>Clé Période (YYYY-MM-DD / YYYY-MM / YYYY)</span><input type="text" name="period_key" value="' +
          (granularity === "DAILY"
            ? window.HSEI18n.todayISO()
            : granularity === "MONTHLY"
            ? window.HSEI18n.currentMonthISO()
            : window.HSEI18n.todayISO().slice(0, 4)) +
          '" required /></label>' +
          '<label><span>CA Hébergement HT</span><input type="number" step="0.01" name="accommodation_revenue_ht" value="0" required /></label>' +
          '<label><span>CA Restauration HT</span><input type="number" step="0.01" name="restaurant_revenue_ht" value="0" required /></label>' +
          '<label><span>Autres Prestations HT</span><input type="number" step="0.01" name="other_services_revenue_ht" value="0" /></label>' +
          '<label><span>TVA + Taxes</span><input type="number" step="0.01" name="reported_taxes" value="0" /></label>' +
          '<label><span>Chambres Occupées</span><input type="number" name="occupied_rooms" value="0" /></label>' +
          '<label><span>Capacité Chambres</span><input type="number" name="available_rooms" value="48" /></label>' +
          '<label><span>Encaissements Espèces</span><input type="number" step="0.01" name="cash_collections" value="0" /></label>' +
          '<label><span>Encaissements CIB / TPE</span><input type="number" step="0.01" name="cib_card_collections" value="0" /></label>' +
          '<label><span>Virements Bancaires</span><input type="number" step="0.01" name="transfer_collections" value="0" /></label>' +
          '<div><button type="submit" class="btn btn-success" style="margin-top:21px">Enregistrer Période</button></div>' +
          "</form></div></div>"
        : "") +
      '<div class="card"><div class="card-header"><h3>Rapports Hotix Enregistrés — ' +
      granularity +
      " (CA HT : " +
      window.HSEI18n.formatDZD((data.summary || {}).total_revenue_ht) +
      " | Encaissé : " +
      window.HSEI18n.formatDZD((data.summary || {}).total_collections) +
      ')</h3></div><div id="hotix-table"></div></div>';

    root.querySelectorAll("[data-gran]").forEach((b) => {
      b.addEventListener("click", () => renderHotix(root, b.dataset.gran));
    });

    const uploadForm = document.getElementById("hotix-upload-form");
    if (uploadForm) {
      uploadForm.querySelector('[name="period_granularity"]').value = granularity;
      uploadForm.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const f = uploadForm.elements.file.files[0];
        if (!f) return;
        const b64 = await window.HSEApi.readFileAsBase64(f);
        const staged = await window.HSEApi.post("/api/hotix/stage-file", {
          filename: f.name,
          content_base64: b64,
          period_granularity: uploadForm.elements.period_granularity.value,
          notes: uploadForm.elements.notes.value,
        });
        const box = document.getElementById("hotix-preview-box");
        const rowsJson = JSON.stringify(staged.staging_rows || staged.staged_rows || [], null, 2);
        box.innerHTML =
          '<div class="alert alert-info" style="margin-top:10px">Prévisualisation Import #' +
          staged.import_id +
          " — Vérifiez ou corrigez avant confirmation :</div>" +
          '<textarea id="hotix-staged-editor" rows="7" class="mono" style="width:100%"></textarea>' +
          '<button type="button" id="hotix-confirm-btn" class="btn btn-success" style="margin-top:8px">Confirmer l\'Import Hotix</button>';
        document.getElementById("hotix-staged-editor").value = rowsJson;
        document.getElementById("hotix-confirm-btn").addEventListener("click", async () => {
          const edited = JSON.parse(document.getElementById("hotix-staged-editor").value);
          await window.HSEApi.post("/api/hotix/confirm", {
            import_id: staged.import_id,
            corrected_rows: edited,
          });
          window.HSEApi.toast("Rapport Hotix importé et archivé avec succès.", "success");
          renderHotix(root, uploadForm.elements.period_granularity.value);
        });
      });
    }

    const manualForm = document.getElementById("hotix-manual-form");
    if (manualForm) {
      manualForm.addEventListener("submit", async (ev) => {
        ev.preventDefault();
        const fd = new FormData(manualForm);
        const payload = Object.fromEntries(fd.entries());
        await window.HSEApi.post("/api/hotix/manual", payload);
        window.HSEApi.toast("Rapport Hotix enregistré.", "success");
        renderHotix(root, payload.period_granularity);
      });
    }

    window.HSEDataTable.render(document.getElementById("hotix-table"), {
      rows: data.rows || [],
      dateField: "report_date",
      exportDataset: "hotix",
      exportExtraParams: { granularity },
      columns: [
        { key: "period_key", label: "Période" },
        { key: "period_granularity", label: "Granularité" },
        { key: "accommodation_revenue_ht", label: "Hébergement HT", currency: true },
        { key: "restaurant_revenue_ht", label: "Restauration HT", currency: true },
        { key: "other_services_revenue_ht", label: "Autres HT", currency: true },
        { key: "total_revenue_ht", label: "Total CA HT", currency: true },
        { key: "total_revenue_ttc", label: "Total CA TTC", currency: true },
        { key: "occupancy_rate", label: "Occupation %", numeric: true },
        { key: "total_collections", label: "Encaissements", currency: true },
        { key: "outstanding_balance", label: "Reste / Écart", currency: true },
      ],
    });
  }

  // 3. CENTRAL CASH REGISTER
  async function renderCash(root) {
    const data = await window.HSEApi.get("/api/cash/overview");
    const reg = data.register || { current_balance: 0 };
    const openSess = (data.sessions || []).find((s) => s.status === "OPEN") || null;
    const canCreate = window.HSEApp.can("CASH", "CREATE");

    root.innerHTML =
      '<div class="kpi-grid">' +
      kpiHtml("Solde Théorique Caisse Centrale", window.HSEI18n.formatDZD(reg.current_balance), reg.name || "Caisse Centrale", "kpi-success") +
      kpiHtml(
        "Session Caissier Active",
        openSess ? openSess.cashier_name : "Aucune session ouverte",
        openSess ? "Ouverture : " + window.HSEI18n.formatDZD(openSess.opening_balance) + " (" + openSess.session_date + ")" : "Ouvrez une caisse pour saisir"
      ) +
      "</div>" +
      (canCreate
        ? '<div class="split-2"><div class="card"><div class="card-header"><h3>Ouverture / Clôture Session Caissier</h3></div>' +
          (!openSess
            ? '<form id="cash-open-form" class="form-grid">' +
              '<label><span>Date Session</span><input type="date" name="session_date" value="' +
              window.HSEI18n.todayISO() +
              '" required /></label>' +
              '<label><span>Solde d\'ouverture constaté (DA)</span><input type="number" step="0.01" name="opening_balance" value="' +
              Number(reg.current_balance || 0) +
              '" required /></label>' +
              '<div><button type="submit" class="btn btn-primary" style="margin-top:21px">Ouvrir la Session Caisse</button></div></form>'
            : '<form id="cash-close-form" class="form-grid">' +
              '<input type="hidden" name="session_id" value="' +
              openSess.id +
              '" />' +
              '<label><span>Comptage Physique Espèces (DA)</span><input type="number" step="0.01" name="actual_cash_count" value="' +
              Number(reg.current_balance || 0) +
              '" required /></label>' +
              '<label><span>Explication d\'écart (obligatoire si écart ≠ 0)</span><input type="text" name="difference_explanation" placeholder="Justification si différence" /></label>' +
              '<div><button type="submit" class="btn btn-danger" style="margin-top:21px">Clôturer &amp; Arrêter la Caisse</button></div></form>') +
          "</div>" +
          '<div class="card"><div class="card-header"><h3>Nouvelle Opération de Caisse</h3></div>' +
          '<form id="cash-op-form" class="form-grid">' +
          '<label><span>Type d\'opération</span><select name="op_type">' +
          '<option value="DAILY_RECEIPT">Encaissement Espèces (Recette)</option>' +
          '<option value="CASH_EXPENSE">Dépense Espèces (Décaissement)</option>' +
          '<option value="BANK_DEPOSIT">Versement Espèces vers Banque CPA</option>' +
          '<option value="CASH_TO_BANK_TRANSFER">Transfert Caisse → CPA</option>' +
          '<option value="CASH_WITHDRAWAL">Retrait Caisse</option>' +
          "</select></label>" +
          '<label><span>Date</span><input type="date" name="op_date" value="' +
          window.HSEI18n.todayISO() +
          '" required /></label>' +
          '<label><span>Montant (DA)</span><input type="number" step="0.01" min="0.01" name="amount" required /></label>' +
          '<label><span>Catégorie</span><input type="text" name="category" value="Recette Hôtel" required /></label>' +
          '<label><span>Libellé / Référence pièce</span><input type="text" name="description" required placeholder="Motif détaillé" /></label>' +
          '<div><button type="submit" class="btn btn-success" style="margin-top:21px">Valider Opération</button></div>' +
          "</form></div></div>"
        : "") +
      '<div class="card"><div class="card-header"><h3>Journal des Opérations de Caisse</h3></div><div id="cash-ops-table"></div></div>' +
      '<div class="card"><div class="card-header"><h3>Historique des Sessions &amp; Écarts Caissiers</h3></div><div id="cash-sess-table"></div></div>';

    const openForm = document.getElementById("cash-open-form");
    if (openForm) {
      openForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        await window.HSEApi.post("/api/cash/open-session", {
          session_date: openForm.elements.session_date.value,
          opening_balance: Number(openForm.elements.opening_balance.value),
        });
        window.HSEApi.toast("Session caissier ouverte.", "success");
        renderCash(root);
      });
    }

    const closeForm = document.getElementById("cash-close-form");
    if (closeForm) {
      closeForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        await window.HSEApi.post("/api/cash/close-session", {
          session_id: Number(closeForm.elements.session_id.value),
          actual_cash_count: Number(closeForm.elements.actual_cash_count.value),
          difference_explanation: closeForm.elements.difference_explanation.value,
        });
        window.HSEApi.toast("Session caissier clôturée.", "success");
        renderCash(root);
      });
    }

    const opForm = document.getElementById("cash-op-form");
    if (opForm) {
      opForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        await window.HSEApi.post("/api/cash/operation", {
          op_type: opForm.elements.op_type.value,
          op_date: opForm.elements.op_date.value,
          amount: Number(opForm.elements.amount.value),
          category: opForm.elements.category.value,
          description: opForm.elements.description.value,
          session_id: openSess ? openSess.id : null,
        });
        window.HSEApi.toast("Opération de caisse enregistrée.", "success");
        renderCash(root);
      });
    }

    window.HSEDataTable.render(document.getElementById("cash-ops-table"), {
      rows: data.operations || [],
      dateField: "op_date",
      categoryField: "op_type",
      exportDataset: "cash",
      columns: [
        { key: "op_ref", label: "Réf." },
        { key: "op_date", label: "Date" },
        { key: "op_type", label: "Opération" },
        { key: "direction", label: "Sens" },
        { key: "amount", label: "Montant", currency: true },
        { key: "category", label: "Catégorie" },
        { key: "operator_name", label: "Caissier" },
        { key: "description", label: "Libellé" },
      ],
    });

    window.HSEDataTable.render(document.getElementById("cash-sess-table"), {
      rows: data.sessions || [],
      dateField: "session_date",
      categoryField: "status",
      columns: [
        { key: "id", label: "#" },
        { key: "session_date", label: "Date" },
        { key: "cashier_name", label: "Caissier" },
        { key: "opening_balance", label: "Ouverture", currency: true },
        { key: "theoretical_closing", label: "Solde Théorique", currency: true },
        { key: "actual_cash_count", label: "Comptage Physique", currency: true },
        { key: "cash_difference", label: "Écart", currency: true },
        { key: "difference_explanation", label: "Explication Écart" },
        { key: "status", label: "Statut" },
      ],
    });
  }

  // A4 Print helper preserving single-line Hôtel Saint Eugène header
  function printInvoiceA4(inv) {
    const h = window.HSEApp.hotel || {};
    const sheet = document.getElementById("a4-print-sheet");
    const docLabel =
      inv.doc_type === "PROFORMA"
        ? "FACTURE PRO FORMA"
        : inv.doc_type === "SUPPLIER_INVOICE"
        ? "FACTURE FOURNISSEUR"
        : "FACTURE";

    const linesHtml = (inv.lines || [])
      .map(
        (l) =>
          "<tr><td>" +
          window.HSEApi.escapeHtml((l.room_or_service_code ? "[" + l.room_or_service_code + "] " : "") + l.description) +
          "</td><td>" +
          window.HSEApi.escapeHtml(l.room_observation || "-") +
          '</td><td class="num">' +
          Number(l.quantity || 1) +
          " × " +
          Number(l.nights_or_units || 1) +
          '</td><td class="num">' +
          window.HSEI18n.formatDZD(l.unit_price) +
          '</td><td class="num">' +
          Number(l.vat_rate || 0) +
          '%</td><td class="num">' +
          window.HSEI18n.formatDZD(l.line_ttc) +
          "</td></tr>"
      )
      .join("");

    sheet.innerHTML =
      '<div class="a4-doc">' +
      '<div class="a4-header-row">' +
      '<img src="/assets/hotel_saint_eugene_logo.png" class="a4-header-logo" alt="Hôtel Saint Eugène" />' +
      '<div class="a4-header-info">' +
      '<div class="a4-header-title">' +
      window.HSEApi.escapeHtml(h.raison_sociale || "HOTEL SAINT EUGENE") +
      " (" +
      window.HSEApi.escapeHtml(h.forme_juridique || "SARL") +
      ") ★★★★</div>" +
      '<div class="a4-header-line">' +
      window.HSEApi.escapeHtml(h.adresse || "04, Boulevard Omar LOUNAS, Bab El Oued, Alger") +
      " | Capital : 70 000 000 DA</div>" +
      '<div class="a4-header-line">Tél : ' +
      window.HSEApi.escapeHtml(h.telephone || "+213 (0) 770 05 95 43") +
      " | Réservations : " +
      window.HSEApi.escapeHtml(h.email_reservation || "reservation@sainteugenehotel.com") +
      "</div>" +
      '<div class="a4-header-line"><strong>RC :</strong> ' +
      window.HSEApi.escapeHtml(h.rc || "16/00-0990029B14") +
      " | <strong>NIF :</strong> " +
      window.HSEApi.escapeHtml(h.nif || "001416099002973") +
      " | <strong>NIS :</strong> " +
      window.HSEApi.escapeHtml(h.nis || "001416170291741") +
      " | <strong>AI :</strong> " +
      window.HSEApi.escapeHtml(h.ai || "16175066192") +
      "</div>" +
      '<div class="a4-header-line"><strong>Banque :</strong> CPA Bab El Oued (Code 175) — RIB : ' +
      window.HSEApi.escapeHtml(h.cpa_rib || "004 00175 4000261090 62") +
      "</div></div></div>" +
      '<div class="a4-meta-grid"><div><h3 style="color:#b45309;margin:0 0 4px">' +
      docLabel +
      "</h3><strong>N° :</strong> " +
      window.HSEApi.escapeHtml(inv.invoice_no) +
      "<br/><strong>Date :</strong> " +
      window.HSEApi.escapeHtml(inv.issue_date) +
      (inv.doc_type === "PROFORMA"
        ? "<br/><strong>Statut Pro Forma :</strong> " + window.HSEApi.escapeHtml(inv.status === "VALIDATED" ? "Validée" : "Non validée")
        : "") +
      "</div><div><strong>Client / Tiers :</strong> " +
      window.HSEApi.escapeHtml(inv.partner_name) +
      "</div></div>" +
      '<table class="a4-table"><thead><tr><th>Chambre / Désignation</th><th>Observations Chambre</th><th>Qté × Nuits</th><th>P.U HT</th><th>TVA</th><th>Total TTC</th></tr></thead><tbody>' +
      linesHtml +
      "</tbody></table>" +
      '<table class="a4-table" style="width:55%;margin-left:auto"><tbody>' +
      "<tr><th>Total HT</th><td class=\"num\">" +
      window.HSEI18n.formatDZD(inv.subtotal_ht) +
      "</td></tr>" +
      "<tr><th>TVA</th><td class=\"num\">" +
      window.HSEI18n.formatDZD(inv.vat_amount) +
      "</td></tr>" +
      "<tr><th>Taxe de Séjour</th><td class=\"num\">" +
      window.HSEI18n.formatDZD(inv.tourist_tax) +
      "</td></tr>" +
      "<tr><th>Droit de Timbre</th><td class=\"num\">" +
      window.HSEI18n.formatDZD(inv.stamp_duty) +
      "</td></tr>" +
      "<tr><th>Total TTC</th><td class=\"num\"><strong>" +
      window.HSEI18n.formatDZD(inv.total_ttc) +
      "</strong></td></tr>" +
      "<tr><th>Montant Réglé</th><td class=\"num\">" +
      window.HSEI18n.formatDZD(inv.paid_amount) +
      "</td></tr>" +
      "<tr><th>Reste à Payer</th><td class=\"num\"><strong>" +
      window.HSEI18n.formatDZD(inv.remaining_balance) +
      "</strong></td></tr></tbody></table>" +
      "<p style=\"font-size:9pt\"><strong>Arrêtée la présente facture à la somme de :</strong> " +
      window.HSEApi.escapeHtml(inv.amount_in_words || "") +
      "</p></div>";

    sheet.classList.remove("hidden");
    document.body.classList.add("printing-a4-doc");
    window.print();
    setTimeout(() => {
      document.body.classList.remove("printing-a4-doc");
      sheet.classList.add("hidden");
    }, 600);
  }

  // 4. INVOICES, PROFORMA, OCR & MULTI-PAYMENT
  async function renderInvoices(root) {
    const [invRes, pmRes, partRes] = await Promise.all([
      window.HSEApi.get("/api/invoices"),
      window.HSEApi.get("/api/payment-methods"),
      window.HSEApi.get("/api/partners"),
    ]);
    const canCreate = window.HSEApp.can("INVOICES", "CREATE");
    const methods = pmRes.rows || [];
    const partners = partRes.rows || [];

    root.innerHTML =
      (canCreate
        ? '<div class="card"><div class="card-header"><h3>Nouvelle Facture Client / Facture Pro Forma / Facture Fournisseur (avec Scan OCR)</h3>' +
          '<div><label class="btn btn-sm btn-navy" style="display:inline-flex;cursor:pointer">📷 Scanner Facture (OCR PDF/Image)<input type="file" id="ocr-file-input" accept=".pdf,.png,.jpg,.jpeg" class="hidden" /></label></div></div>' +
          '<form id="invoice-create-form">' +
          '<div class="form-grid">' +
          '<label><span>Type Document</span><select name="doc_type"><option value="CUSTOMER_INVOICE">Facture Client</option><option value="PROFORMA">Facture Pro Forma</option><option value="SUPPLIER_INVOICE">Facture Fournisseur</option></select></label>' +
          '<label><span>Tiers Existant</span><select name="partner_id"><option value="">-- Nouveau Tiers ci-contre --</option>' +
          partners.map((p) => '<option value="' + p.id + '">' + window.HSEApi.escapeHtml(p.legal_name) + " (" + p.partner_type + ")</option>").join("") +
          "</select></label>" +
          '<label><span>Ou Nouveau Tiers (Raison Sociale)</span><input type="text" name="partner_name" placeholder="Nom client ou fournisseur" /></label>' +
          '<label><span>NIF Tiers (optionnel)</span><input type="text" name="partner_nif" placeholder="NIF" /></label>' +
          '<label><span>Date Émission</span><input type="date" name="issue_date" value="' +
          window.HSEI18n.todayISO() +
          '" required /></label>' +
          '<label><span>Mode Règlement Prévu</span><select name="payment_method_expected"><option value="BANK_TRANSFER">Virement Bancaire</option><option value="CASH">Espèces (+ Timbre)</option><option value="CHEQUE">Chèque</option><option value="CIB_CARD">Carte CIB / TPE</option></select></label>' +
          "</div>" +
          '<h4 style="margin:12px 0 6px">Tableau de Détail des Chambres &amp; Prestations (Observations multi-lignes par chambre)</h4>' +
          '<div id="inv-lines-container"></div>' +
          '<div style="display:flex;gap:8px;margin-top:10px">' +
          '<button type="button" id="add-inv-line-btn" class="btn btn-sm">+ Ajouter Chambre / Prestation</button>' +
          '<button type="submit" class="btn btn-primary">Enregistrer le Document</button>' +
          "</div></form></div>"
        : "") +
      '<div class="card"><div class="card-header"><h3>Registre des Factures, Pro Forma &amp; Soldes Multi-Règlements</h3></div><div id="invoices-table"></div></div>';

    const linesBox = document.getElementById("inv-lines-container");
    function addLineRow(defaults) {
      if (!linesBox) return;
      const d = defaults || {};
      const row = document.createElement("div");
      row.className = "form-grid inv-line-row";
      row.style.marginBottom = "8px";
      row.style.padding = "8px";
      row.style.border = "1px dashed var(--border-color)";
      row.innerHTML =
        '<label><span>Catégorie Chambre</span><select class="ln-room"><option value="">Prestation / Hors chambre</option>' +
        ROOM_CATEGORIES.map(
          (rc) => '<option value="' + rc.code + '">' + rc.code + " — " + rc.label + "</option>"
        ).join("") +
        "</select></label>" +
        '<label><span>Désignation</span><input type="text" class="ln-desc" value="' +
        window.HSEApi.escapeHtml(d.description || "Nuitée Single Standard") +
        '" required /></label>' +
        '<label><span>Qté</span><input type="number" step="1" min="1" class="ln-qty" value="' +
        Number(d.quantity || 1) +
        '" /></label>' +
        '<label><span>Nuits</span><input type="number" step="1" min="1" class="ln-nights" value="' +
        Number(d.nights || 1) +
        '" /></label>' +
        '<label><span>P.U HT (DA)</span><input type="number" step="0.01" class="ln-price" value="' +
        Number(d.unit_price_ht || 12000) +
        '" required /></label>' +
        '<label><span>TVA %</span><input type="number" step="0.01" class="ln-vat" value="' +
        Number(d.vat_rate !== undefined ? d.vat_rate : 9) +
        '" /></label>' +
        '<label><span>Observations Chambre (libre)</span><textarea rows="1" class="ln-obs" placeholder="Client VIP, Vue mer, Arrivée tardive..."></textarea></label>';
      linesBox.appendChild(row);
    }

    if (linesBox) {
      addLineRow({ description: "Single Standard (SGL-STD)", unit_price_ht: 12000, vat_rate: 9 });
      document.getElementById("add-inv-line-btn").addEventListener("click", () => addLineRow());
    }

    const ocrIn = document.getElementById("ocr-file-input");
    if (ocrIn) {
      ocrIn.addEventListener("change", async () => {
        const f = ocrIn.files[0];
        if (!f) return;
        const b64 = await window.HSEApi.readFileAsBase64(f);
        const res = await window.HSEApi.post("/api/invoices/scan-ocr", {
          filename: f.name,
          content_base64: b64,
        });
        const ex = (res.ocr && res.ocr.extracted) || {};
        const form = document.getElementById("invoice-create-form");
        form.elements.doc_type.value = "SUPPLIER_INVOICE";
        if (res.matched_partner) form.elements.partner_id.value = String(res.matched_partner.id);
        if (ex.invoice_date) form.elements.issue_date.value = ex.invoice_date;
        if (ex.supplier_nif) form.elements.partner_nif.value = ex.supplier_nif;
        if (ex.subtotal_ht) {
          const priceInput = linesBox.querySelector(".ln-price");
          if (priceInput) priceInput.value = ex.subtotal_ht;
        }
        form.dataset.attachmentId = res.attachment ? res.attachment.id : "";
        window.HSEApi.toast("Extraction OCR terminée — vérifiez les champs avant validation.", "success");
      });
    }

    const createForm = document.getElementById("invoice-create-form");
    if (createForm) {
      createForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const dtype = createForm.elements.doc_type.value;
        let partnerId = Number(createForm.elements.partner_id.value || 0);
        if (!partnerId) {
          const pname = createForm.elements.partner_name.value.trim();
          if (!pname) {
            window.HSEApi.toast("Sélectionnez un tiers ou saisissez un nouveau nom.", "error");
            return;
          }
          const createdP = await window.HSEApi.post("/api/partners", {
            partner_type: dtype === "SUPPLIER_INVOICE" ? "SUPPLIER" : "CUSTOMER",
            legal_name: pname,
            nif: createForm.elements.partner_nif.value.trim(),
          });
          partnerId = createdP.id;
        }
        const lines = [];
        linesBox.querySelectorAll(".inv-line-row").forEach((r) => {
          const rc = r.querySelector(".ln-room").value;
          lines.push({
            room_or_service_code: rc || "",
            item_category: dtype === "SUPPLIER_INVOICE" ? "EXPENSE" : (rc ? "ACCOMMODATION" : "SERVICE"),
            description: r.querySelector(".ln-desc").value,
            quantity: Number(r.querySelector(".ln-qty").value || 1),
            nights_or_units: Number(r.querySelector(".ln-nights").value || 1),
            persons: rc ? 1 : 0,
            unit_price: Number(r.querySelector(".ln-price").value || 0),
            vat_rate: Number(r.querySelector(".ln-vat").value || 9),
            room_observation: r.querySelector(".ln-obs").value,
          });
        });
        await window.HSEApi.post("/api/invoices", {
          doc_type: dtype,
          partner_id: partnerId,
          issue_date: createForm.elements.issue_date.value,
          payment_method_expected: createForm.elements.payment_method_expected.value,
          ocr_source_attachment_id: createForm.dataset.attachmentId ? Number(createForm.dataset.attachmentId) : null,
          lines,
        });
        window.HSEApi.toast("Document enregistré avec propositions SCF.", "success");
        renderInvoices(root);
      });
    }

    function openPaymentModal(row) {
      const wrap = document.createElement("form");
      wrap.className = "form-grid";
      wrap.innerHTML =
        '<label><span>Montant à régler (Reste : ' +
        window.HSEI18n.formatDZD(row.remaining_balance) +
        ')</span><input type="number" step="0.01" max="' +
        Number(row.remaining_balance) +
        '" name="amount" value="' +
        Number(row.remaining_balance) +
        '" required /></label>' +
        '<label><span>Mode de paiement</span><select name="payment_method">' +
        methods.map((m) => '<option value="' + m.code + '">' + (m.name_fr || m.code) + "</option>").join("") +
        "</select></label>" +
        '<label><span>Date règlement</span><input type="date" name="payment_date" value="' +
        window.HSEI18n.todayISO() +
        '" required /></label>' +
        '<label><span>N° Chèque / Réf. Virement</span><input type="text" name="notes" placeholder="Référence pièce" /></label>';

      window.HSEApi.openModal("Règlement Partiel / Multiple — " + row.invoice_no, wrap, [
        { label: "Annuler", onClick: () => window.HSEApi.closeModal() },
        {
          label: "Enregistrer Paiement",
          className: "btn-success",
          onClick: async () => {
            const pm = wrap.elements.payment_method.value;
            const payload = {
              invoice_id: row.id,
              amount: Number(wrap.elements.amount.value),
              payment_method: pm,
              payment_date: wrap.elements.payment_date.value,
              notes: wrap.elements.notes.value,
            };
            if (pm === "CHEQUE") {
              payload.cheque = {
                cheque_no: wrap.elements.notes.value || ("CHQ-" + Date.now()),
                bank_name: "CPA / Banque Client",
              };
            }
            await window.HSEApi.post("/api/invoices/payment", payload);
            window.HSEApi.closeModal();
            window.HSEApi.toast("Règlement imputé avec succès.", "success");
            renderInvoices(root);
          },
        },
      ]);
    }

    window.HSEDataTable.render(document.getElementById("invoices-table"), {
      rows: invRes.rows || [],
      dateField: "issue_date",
      categoryField: "doc_type",
      exportDataset: "invoices",
      columns: [
        { key: "invoice_no", label: "N° Document" },
        { key: "doc_type", label: "Type" },
        { key: "partner_name", label: "Tiers" },
        { key: "issue_date", label: "Date" },
        { key: "subtotal_ht", label: "HT", currency: true },
        { key: "total_ttc", label: "Total TTC", currency: true },
        { key: "paid_amount", label: "Payé", currency: true },
        { key: "remaining_balance", label: "Reste Dû", currency: true },
        {
          key: "status",
          label: "Statut",
          render: (r) =>
            '<span class="badge badge-gold">' +
            window.HSEApi.escapeHtml(
              r.doc_type === "PROFORMA"
                ? (r.status === "VALIDATED" ? "Validée" : "Non validée")
                : r.status
            ) +
            "</span>",
        },
      ],
      rowActions: [
        {
          label: "🖨 A4",
          className: "btn-navy",
          onClick: async (r) => {
            const full = await window.HSEApi.get("/api/invoices/detail?id=" + r.id);
            printInvoiceA4(full);
          },
        },
        {
          label: "💳 Régler",
          className: "btn-success",
          when: (r) =>
            canCreate &&
            r.doc_type !== "PROFORMA" &&
            Number(r.remaining_balance || 0) > 0.009,
          onClick: (r) => openPaymentModal(r),
        },
        {
          label: (r) => (r.status === "VALIDATED" ? "Non validée" : "Validée"),
          className: "btn-primary",
          when: (r) => canCreate && r.doc_type === "PROFORMA",
          onClick: async (r) => {
            const next = r.status === "VALIDATED" ? "NON_VALIDATED" : "VALIDATED";
            await window.HSEApi.post("/api/invoices/proforma-status", {
              invoice_id: r.id,
              status: next,
            });
            window.HSEApi.toast("Statut Pro Forma mis à jour.", "success");
            renderInvoices(root);
          },
        },
        {
          label: "→ Facture",
          when: (r) =>
            canCreate && r.doc_type === "PROFORMA" && r.status === "VALIDATED",
          onClick: async (r) => {
            await window.HSEApi.post("/api/invoices/convert-proforma", { proforma_id: r.id });
            window.HSEApi.toast("Pro Forma convertie en Facture Client.", "success");
            renderInvoices(root);
          },
        },
      ],
    });
  }

  // 5. EXPENSES & CONFIGURABLE EXPENSE CATEGORIES
  async function renderExpenses(root) {
    const [expRes, catRes, pmRes] = await Promise.all([
      window.HSEApi.get("/api/expenses"),
      window.HSEApi.get("/api/expense-categories"),
      window.HSEApi.get("/api/payment-methods"),
    ]);
    const categories = catRes.rows || [];
    const activeCats = categories.filter((c) => Number(c.is_active) === 1);
    const canCreate = window.HSEApp.can("EXPENSES", "CREATE");

    root.innerHTML =
      (canCreate
        ? '<div class="split-2"><div class="card"><div class="card-header"><h3>Enregistrer une Charge / Dépense</h3></div>' +
          '<form id="exp-create-form" class="form-grid">' +
          '<label><span>Date</span><input type="date" name="expense_date" value="' +
          window.HSEI18n.todayISO() +
          '" required /></label>' +
          '<label><span>Catégorie</span><select name="category_id" required>' +
          activeCats.map((c) => '<option value="' + c.id + '">' + c.name_fr + " (" + c.scf_account + ")</option>").join("") +
          "</select></label>" +
          '<label><span>Fournisseur / Bénéficiaire</span><input type="text" name="supplier_name" placeholder="SONELGAZ, SEAAL, Fournisseur..." /></label>' +
          '<label><span>Désignation</span><input type="text" name="description" required /></label>' +
          '<label><span>Montant HT (DA)</span><input type="number" step="0.01" name="amount_ht" required /></label>' +
          '<label><span>TVA (DA)</span><input type="number" step="0.01" name="vat_amount" value="0" /></label>' +
          '<label><span>Mode Paiement</span><select name="payment_method">' +
          (pmRes.rows || []).map((m) => '<option value="' + m.code + '">' + (m.name_fr || m.code) + "</option>").join("") +
          "</select></label>" +
          '<div><button type="submit" class="btn btn-primary" style="margin-top:21px">Enregistrer Dépense</button></div>' +
          "</form></div>" +
          '<div class="card"><div class="card-header"><h3>Ajouter / Configurer une Catégorie de Dépenses</h3></div>' +
          '<form id="cat-upsert-form" class="form-grid">' +
          '<label><span>Code</span><input type="text" name="code" required placeholder="EX: TELECOM" /></label>' +
          '<label><span>Libellé FR</span><input type="text" name="name_fr" required placeholder="Télécommunications" /></label>' +
          '<label><span>Libellé AR</span><input type="text" name="name_ar" placeholder="اتصالات" /></label>' +
          '<label><span>Compte SCF</span><input type="text" name="scf_account" value="628000" required /></label>' +
          '<div><button type="submit" class="btn btn-navy" style="margin-top:21px">Enregistrer Catégorie</button></div>' +
          "</form></div></div>"
        : "") +
      '<div class="card"><div class="card-header"><h3>Journal des Dépenses</h3></div><div id="expenses-table"></div></div>' +
      '<div class="card"><div class="card-header"><h3>Référentiel des Catégories (Désactivation sans perte d\'historique)</h3></div><div id="categories-table"></div></div>';

    const expForm = document.getElementById("exp-create-form");
    if (expForm) {
      expForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = Object.fromEntries(new FormData(expForm).entries());
        await window.HSEApi.post("/api/expenses", fd);
        window.HSEApi.toast("Dépense enregistrée.", "success");
        renderExpenses(root);
      });
    }

    const catForm = document.getElementById("cat-upsert-form");
    if (catForm) {
      catForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = Object.fromEntries(new FormData(catForm).entries());
        await window.HSEApi.post("/api/expense-categories", fd);
        window.HSEApi.toast("Catégorie enregistrée.", "success");
        renderExpenses(root);
      });
    }

    window.HSEDataTable.render(document.getElementById("expenses-table"), {
      rows: expRes.expenses || [],
      dateField: "expense_date",
      categoryField: "category_name",
      exportDataset: "expenses",
      columns: [
        { key: "expense_ref", label: "Réf." },
        { key: "expense_date", label: "Date" },
        { key: "category_name", label: "Catégorie" },
        { key: "supplier_name", label: "Fournisseur" },
        { key: "description", label: "Désignation" },
        { key: "amount_ht", label: "HT", currency: true },
        { key: "vat_amount", label: "TVA", currency: true },
        { key: "amount_ttc", label: "TTC", currency: true },
        { key: "payment_method", label: "Paiement" },
      ],
    });

    window.HSEDataTable.render(document.getElementById("categories-table"), {
      rows: categories,
      pageSize: 10,
      columns: [
        { key: "code", label: "Code" },
        { key: "name_fr", label: "Catégorie (FR)" },
        { key: "name_ar", label: "Catégorie (AR)" },
        { key: "scf_account", label: "Compte SCF" },
        {
          key: "is_active",
          label: "État",
          render: (r) =>
            Number(r.is_active) === 1
              ? '<span class="badge badge-success">Active</span>'
              : '<span class="badge badge-danger">Désactivée</span>',
        },
      ],
      rowActions: [
        {
          label: (r) => (Number(r.is_active) === 1 ? "Désactiver" : "Réactiver"),
          when: () => window.HSEApp.can("EXPENSES", "EDIT"),
          onClick: (r) => {
            window.HSEApi.confirmAction(
              "Êtes-vous sûr de vouloir modifier l'état actif de cette catégorie ? L'historique comptable est intégralement préservé.",
              Number(r.is_active) === 1 ? "Désactiver" : "Réactiver",
              async () => {
                await window.HSEApi.post("/api/expense-categories", {
                  id: r.id,
                  code: r.code,
                  name_fr: r.name_fr,
                  name_ar: r.name_ar,
                  name_en: r.name_en,
                  scf_account: r.scf_account,
                  is_active: Number(r.is_active) === 1 ? 0 : 1,
                });
                renderExpenses(root);
              }
            );
          },
        },
      ],
    });
  }

  window.HSEViewsOperations = {
    renderDashboard,
    renderHotix,
    renderCash,
    renderInvoices,
    renderExpenses,
  };
})();
