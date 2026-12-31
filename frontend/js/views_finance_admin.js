/* -*- coding: utf-8 -*-
 * HSE ERP — Treasury, BDL Loan, Conventions, Algerian Payroll, Hybrid SCF Accounting & Security Views:
 * 6. CPA Banking & Statement Import + Intelligent Candidate Reconciliation (Never auto-confirmed)
 * 7. Cheque Management (Incoming/Outgoing, 8 Statuses, Due Date Alerts)
 * 8. Independent BDL Loan Management (Amortization Schedule, Cash Deposit vs CPA Transfer anti-double-counting)
 * 9. Hotel Conventions & Contracted Tariffs (Accommodation + Service Conventions, Partner Revenue)
 * 10. HR & Date-Effective Algerian Payroll (CNAS 9%/26%, Progressive IRG, Target-Net Solver, Manual Validation)
 * 11. Hybrid General Accounting SCF (6 Journals, Proposals, Post, Reversal Extourne, Ledger, Trial Balance, G50, Period Lock)
 * 12. Security, RBAC Users, Hash-Chained Immutable Audit Log, Encrypted .hsebak Backups & Verified Restore
 */
(function () {
  "use strict";

  // 6. BANKING & RECONCILIATION
  async function renderBanking(root) {
    const data = await window.HSEApi.get("/api/banking/overview");
    const cpa = (data.accounts || []).find((a) => a.code === "CPA-COURANT") || (data.accounts || [])[0] || { id: 1, current_balance: 0 };
    const canWrite = window.HSEApp.can("BANKING", "IMPORT") || window.HSEApp.can("BANKING", "CREATE");
    const suggestionsByTx = {};
    (data.suggestions || []).forEach((s) => {
      suggestionsByTx[s.id] = s.suggestions || [];
    });

    root.innerHTML =
      '<div class="kpi-grid">' +
      '<div class="kpi-card kpi-success"><div class="kpi-label">Compte Courant CPA Bab El Oued (175)</div><div class="kpi-value">' +
      window.HSEI18n.formatDZD(cpa.current_balance) +
      '</div><div class="kpi-sub">RIB : 004 00175 4000261090 62</div></div>' +
      '<div class="kpi-card kpi-info"><div class="kpi-label">Propositions de Rapprochement Intelligent</div><div class="kpi-value">' +
      String((data.suggestions || []).length) +
      ' ligne(s)</div><div class="kpi-sub">Validation humaine obligatoire</div></div></div>' +
      (canWrite
        ? '<div class="split-2"><div class="card"><div class="card-header"><h3>Importer un Relevé Bancaire CPA (Excel / CSV / PDF)</h3></div>' +
          '<form id="bank-import-form" class="form-grid">' +
          '<input type="hidden" name="bank_account_id" value="' +
          cpa.id +
          '" />' +
          '<label><span>Fichier Relevé CPA</span><input type="file" name="file" accept=".xlsx,.xls,.csv,.pdf" required /></label>' +
          '<div><button type="submit" class="btn btn-primary" style="margin-top:21px">Importer Relevé CPA</button></div></form></div>' +
          '<div class="card"><div class="card-header"><h3>Saisie Manuelle Mouvement Bancaire CPA</h3></div>' +
          '<form id="bank-tx-form" class="form-grid">' +
          '<input type="hidden" name="bank_account_id" value="' +
          cpa.id +
          '" />' +
          '<label><span>Date Opération</span><input type="date" name="operation_date" value="' +
          window.HSEI18n.todayISO() +
          '" required /></label>' +
          '<label><span>Référence</span><input type="text" name="tx_ref" placeholder="VIR / TPE / CHQ" /></label>' +
          '<label><span>Libellé</span><input type="text" name="description" required /></label>' +
          '<label><span>Débit (Sortie DA)</span><input type="number" step="0.01" name="debit" value="0" /></label>' +
          '<label><span>Crédit (Entrée DA)</span><input type="number" step="0.01" name="credit" value="0" /></label>' +
          '<div><button type="submit" class="btn btn-success" style="margin-top:21px">Enregistrer</button></div></form></div></div>'
        : "") +
      '<div class="card"><div class="card-header"><h3>Opérations Bancaires &amp; Rapprochement Intelligent</h3></div><div id="bank-tx-table"></div></div>';

    const impForm = document.getElementById("bank-import-form");
    if (impForm) {
      impForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const f = impForm.elements.file.files[0];
        if (!f) return;
        const b64 = await window.HSEApi.readFileAsBase64(f);
        const res = await window.HSEApi.post("/api/banking/import-statement", {
          bank_account_id: Number(cpa.id),
          filename: f.name,
          content_base64: b64,
        });
        window.HSEApi.toast("Relevé importé : " + res.rows_imported + " ligne(s).", "success");
        renderBanking(root);
      });
    }

    const txForm = document.getElementById("bank-tx-form");
    if (txForm) {
      txForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = Object.fromEntries(new FormData(txForm).entries());
        await window.HSEApi.post("/api/banking/transaction", fd);
        window.HSEApi.toast("Mouvement CPA enregistré.", "success");
        renderBanking(root);
      });
    }

    function openReconcileModal(tx) {
      const cands = suggestionsByTx[tx.id] || [];
      const amount = Number(tx.credit || 0) > 0 ? Number(tx.credit) : Number(tx.debit || 0);
      const div = document.createElement("div");
      let html =
        "<p><strong>Mouvement :</strong> " +
        window.HSEApi.escapeHtml(tx.description) +
        " (" +
        window.HSEI18n.formatDZD(amount) +
        " le " +
        window.HSEApi.escapeHtml(tx.operation_date) +
        ")</p>";

      if (cands.length > 0) {
        html += "<h4>Correspondances suggérées (Score multi-critères) :</h4>";
      } else {
        html += '<div class="alert alert-warning">Aucune correspondance automatique certaine. Vous pouvez rapprocher manuellement ou marquer Non Identifié.</div>';
      }
      div.innerHTML = html;

      cands.forEach((c) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-sm btn-success";
        b.style.margin = "4px";
        const pct = Math.round(Number(c.confidence || 0) * 100);
        b.textContent =
          "Confirmer [" + pct + "%] " + c.label + " (" + window.HSEI18n.formatDZD(c.candidate_amount) + ")";
        b.addEventListener("click", async () => {
          await window.HSEApi.post("/api/banking/reconcile", {
            bank_transaction_id: tx.id,
            target_type: c.target_type,
            target_id: c.target_id,
            matched_amount: Math.min(amount, Number(c.candidate_amount)),
            confirmed_class: tx.suggested_class,
          });
          window.HSEApi.closeModal();
          window.HSEApi.toast("Rapprochement bancaire confirmé.", "success");
          renderBanking(root);
        });
        div.appendChild(b);
      });

      window.HSEApi.openModal("Rapprochement Bancaire — " + (tx.tx_ref || "#" + tx.id), div, [
        {
          label: "Marquer Non Identifié",
          className: "btn-danger",
          onClick: async () => {
            await window.HSEApi.post("/api/banking/unidentified", {
              bank_transaction_id: tx.id,
              notes: "En attente pièce justificative bancaire",
            });
            window.HSEApi.closeModal();
            renderBanking(root);
          },
        },
        { label: "Fermer", onClick: () => window.HSEApi.closeModal() },
      ]);
    }

    window.HSEDataTable.render(document.getElementById("bank-tx-table"), {
      rows: data.transactions || [],
      dateField: "operation_date",
      categoryField: "reconciliation_status",
      exportDataset: "banking",
      columns: [
        { key: "operation_date", label: "Date Op." },
        { key: "tx_ref", label: "Réf." },
        { key: "description", label: "Libellé Relevé" },
        { key: "debit", label: "Débit", currency: true },
        { key: "credit", label: "Crédit", currency: true },
        { key: "suggested_class", label: "Classification Auto" },
        { key: "reconciliation_status", label: "Rapprochement" },
      ],
      rowActions: [
        {
          label: "Rapprocher",
          className: "btn-primary",
          when: (r) => window.HSEApp.can("BANKING", "APPROVE") && r.reconciliation_status !== "MATCHED",
          onClick: (r) => openReconcileModal(r),
        },
      ],
    });
  }

  // 7. CHEQUES (8 STATUSES)
  async function renderCheques(root) {
    const data = await window.HSEApi.get("/api/cheques");
    const canWrite = window.HSEApp.can("CHEQUES", "CREATE");
    const STATUSES = ["RECEIVED", "ISSUED", "DEPOSITED", "PRESENTED", "CLEARED", "PAID", "REJECTED", "CANCELLED"];

    root.innerHTML =
      ((data.upcoming_alerts || []).length > 0
        ? '<div class="alert alert-warning"><strong>Alertes Échéances Chèques :</strong> ' +
          data.upcoming_alerts.length +
          " chèque(s) arrivent à échéance prochainement.</div>"
        : "") +
      (canWrite
        ? '<div class="card"><div class="card-header"><h3>Enregistrer un Chèque (Entrant Client ou Sortant Fournisseur)</h3></div>' +
          '<form id="chq-create-form" class="form-grid">' +
          '<label><span>Sens</span><select name="direction"><option value="INCOMING">Entrant (Client → Hôtel)</option><option value="OUTGOING">Sortant (Hôtel → Fournisseur)</option></select></label>' +
          '<label><span>N° Chèque</span><input type="text" name="cheque_no" required /></label>' +
          '<label><span>Banque</span><input type="text" name="bank_name" value="CPA" required /></label>' +
          '<label><span>Émetteur / Bénéficiaire</span><input type="text" name="issuer_or_beneficiary" required /></label>' +
          '<label><span>Montant (DA)</span><input type="number" step="0.01" name="amount" required /></label>' +
          '<label><span>Date Émission</span><input type="date" name="issue_date" value="' +
          window.HSEI18n.todayISO() +
          '" required /></label>' +
          '<label><span>Date Échéance</span><input type="date" name="due_date" value="' +
          window.HSEI18n.todayISO() +
          '" /></label>' +
          '<div><button type="submit" class="btn btn-primary" style="margin-top:21px">Enregistrer Chèque</button></div></form></div>'
        : "") +
      '<div class="card"><div class="card-header"><h3>Registre des Chèques &amp; Cycle de Vie (8 Statuts)</h3></div><div id="cheques-table"></div></div>';

    const form = document.getElementById("chq-create-form");
    if (form) {
      form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = Object.fromEntries(new FormData(form).entries());
        await window.HSEApi.post("/api/cheques", fd);
        window.HSEApi.toast("Chèque enregistré.", "success");
        renderCheques(root);
      });
    }

    window.HSEDataTable.render(document.getElementById("cheques-table"), {
      rows: data.rows || [],
      dateField: "due_date",
      categoryField: "status",
      exportDataset: "cheques",
      columns: [
        { key: "cheque_no", label: "N° Chèque" },
        { key: "direction", label: "Sens" },
        { key: "bank_name", label: "Banque" },
        { key: "issuer_or_beneficiary", label: "Tiers" },
        { key: "amount", label: "Montant", currency: true },
        { key: "issue_date", label: "Émission" },
        { key: "due_date", label: "Échéance" },
        { key: "status", label: "Statut" },
      ],
      rowActions: [
        {
          label: "Statut",
          className: "btn-navy",
          when: () => window.HSEApp.can("CHEQUES", "EDIT"),
          onClick: (r) => {
            const f = document.createElement("form");
            f.className = "form-grid";
            f.innerHTML =
              '<label><span>Nouveau Statut</span><select name="status">' +
              STATUSES.map((s) => '<option value="' + s + '" ' + (s === r.status ? "selected" : "") + ">" + s + "</option>").join("") +
              '</select></label><label><span>Notes</span><input type="text" name="notes" placeholder="Bordereau remise / Motif rejet" /></label>';
            window.HSEApi.openModal("Cycle de Vie Chèque N° " + r.cheque_no, f, [
              { label: "Annuler", onClick: () => window.HSEApi.closeModal() },
              {
                label: "Mettre à jour",
                className: "btn-primary",
                onClick: async () => {
                  await window.HSEApi.post("/api/cheques/status", {
                    cheque_id: r.id,
                    status: f.elements.status.value,
                    notes: f.elements.notes.value,
                  });
                  window.HSEApi.closeModal();
                  renderCheques(root);
                },
              },
            ]);
          },
        },
      ],
    });
  }

  // 8. INDEPENDENT BDL LOAN
  async function renderBdl(root) {
    const data = await window.HSEApi.get("/api/bdl/loans");
    const loans = data.loans || [];
    const activeLoan = loans[0] || null;
    const canWrite = window.HSEApp.can("BDL_LOAN", "CREATE");

    root.innerHTML =
      '<div class="alert alert-info"><strong>Séparation Stricte CPA / BDL :</strong> L\'emprunt BDL est géré indépendamment du solde courant CPA. Chaque échéance est réglée soit par <code>CASH_DEPOSIT</code> (Recettes espèces hôtel), soit par <code>CPA_TRANSFER</code> (Virement depuis CPA), sans jamais être comptée deux fois en charges.</div>' +
      (!activeLoan && canWrite
        ? '<div class="card"><div class="card-header"><h3>Initialiser le Contrat d\'Emprunt BDL</h3></div>' +
          '<form id="bdl-create-form" class="form-grid">' +
          '<label><span>Référence Contrat BDL</span><input type="text" name="loan_ref" value="BDL-HSE-001" required /></label>' +
          '<label><span>Montant Initial (DA)</span><input type="number" step="0.01" name="principal_amount" value="50000000" required /></label>' +
          '<label><span>Date Début</span><input type="date" name="start_date" value="2026-01-01" required /></label>' +
          '<label><span>Durée (Mois)</span><input type="number" name="duration_months" value="60" required /></label>' +
          '<label><span>Taux Annuel (%)</span><input type="number" step="0.01" name="annual_interest_rate" value="6.5" required /></label>' +
          '<div><button type="submit" class="btn btn-primary" style="margin-top:21px">Générer Tableau d\'Amortissement</button></div></form></div>'
        : "") +
      (activeLoan
        ? '<div class="kpi-grid">' +
          '<div class="kpi-card"><div class="kpi-label">Capital Initial Emprunté BDL</div><div class="kpi-value">' +
          window.HSEI18n.formatDZD(activeLoan.principal_amount) +
          "</div></div>" +
          '<div class="kpi-card kpi-info"><div class="kpi-label">Capital Restant Dû BDL</div><div class="kpi-value">' +
          window.HSEI18n.formatDZD(activeLoan.remaining_principal) +
          "</div></div>" +
          '<div class="kpi-card"><div class="kpi-label">Mensualité Constante</div><div class="kpi-value">' +
          window.HSEI18n.formatDZD((activeLoan.instalments && activeLoan.instalments[0] && activeLoan.instalments[0].scheduled_amount) || 0) +
          "</div></div></div>" +
          '<div class="card"><div class="card-header"><h3>Tableau d\'Amortissement BDL (' +
          window.HSEApi.escapeHtml(activeLoan.loan_ref) +
          ')</h3></div><div id="bdl-inst-table"></div></div>'
        : "");

    const createForm = document.getElementById("bdl-create-form");
    if (createForm) {
      createForm.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = Object.fromEntries(new FormData(createForm).entries());
        await window.HSEApi.post("/api/bdl/loans", fd);
        window.HSEApi.toast("Emprunt BDL et échéancier créés.", "success");
        renderBdl(root);
      });
    }

    if (activeLoan) {
      window.HSEDataTable.render(document.getElementById("bdl-inst-table"), {
        rows: activeLoan.instalments || [],
        dateField: "due_date",
        categoryField: "status",
        exportDataset: "bdl",
        columns: [
          { key: "instalment_no", label: "Échéance #", numeric: true },
          { key: "due_date", label: "Date Échéance" },
          { key: "scheduled_amount", label: "Mensualité", currency: true },
          { key: "principal_component", label: "Part Capital (164)", currency: true },
          { key: "interest_component", label: "Intérêts (661)", currency: true },
          { key: "remaining_principal_after", label: "Capital Restant", currency: true },
          { key: "paid_amount", label: "Payé", currency: true },
          { key: "status", label: "Statut" },
        ],
        rowActions: [
          {
            label: "Rembourser",
            className: "btn-success",
            when: (r) => canWrite && r.status !== "PAID",
            onClick: (r) => {
              const rem = Number(r.scheduled_amount) - Number(r.paid_amount || 0);
              const f = document.createElement("form");
              f.className = "form-grid";
              f.innerHTML =
                '<label><span>Source Unique de Paiement</span><select name="payment_source">' +
                '<option value="CPA_TRANSFER">Virement Bancaire depuis CPA (CPA_TRANSFER)</option>' +
                '<option value="CASH_DEPOSIT">Versement Espèces Recettes Hôtel (CASH_DEPOSIT)</option>' +
                '</select></label><label><span>Montant (DA)</span><input type="number" step="0.01" name="amount" value="' +
                rem.toFixed(2) +
                '" required /></label><label><span>Date</span><input type="date" name="payment_date" value="' +
                window.HSEI18n.todayISO() +
                '" required /></label>';
              window.HSEApi.openModal("Remboursement Échéance BDL #" + r.instalment_no, f, [
                { label: "Annuler", onClick: () => window.HSEApi.closeModal() },
                {
                  label: "Valider Remboursement",
                  className: "btn-success",
                  onClick: async () => {
                    await window.HSEApi.post("/api/bdl/repay", {
                      instalment_id: r.id,
                      payment_source: f.elements.payment_source.value,
                      amount: Number(f.elements.amount.value),
                      payment_date: f.elements.payment_date.value,
                    });
                    window.HSEApi.closeModal();
                    window.HSEApi.toast("Échéance BDL réglée sans double comptabilisation.", "success");
                    renderBdl(root);
                  },
                },
              ]);
            },
          },
        ],
      });
    }
  }

  // 9. CONVENTIONS (ACCOMMODATION & SERVICE)
  async function renderConventions(root) {
    const data = await window.HSEApi.get("/api/conventions");
    const canWrite = window.HSEApp.can("CONVENTIONS", "CREATE");

    root.innerHTML =
      (canWrite
        ? '<div class="split-2"><div class="card"><div class="card-header"><h3>A. Nouvelle Convention Hébergement</h3></div>' +
          '<form id="conv-acc-form" class="form-grid">' +
          '<label><span>Société / Organisme</span><input type="text" name="partner_name" required /></label>' +
          '<label><span>N° Contrat</span><input type="text" name="contract_no" required placeholder="CONV-HEB-2026-01" /></label>' +
          '<label><span>Début</span><input type="date" name="start_date" value="' +
          window.HSEI18n.todayISO() +
          '" required /></label>' +
          '<label><span>Fin</span><input type="date" name="end_date" value="2026-12-31" required /></label>' +
          '<label><span>Tarif SGL-STD HT</span><input type="number" step="0.01" name="sgl_rate" value="10500" required /></label>' +
          '<label><span>Tarif DBL-STD HT</span><input type="number" step="0.01" name="dbl_rate" value="13500" required /></label>' +
          '<div><button type="submit" class="btn btn-primary" style="margin-top:21px">Créer Convention Hébergement</button></div></form></div>' +
          '<div class="card"><div class="card-header"><h3>B. Nouvelle Convention Services / Séminaires</h3></div>' +
          '<form id="conv-srv-form" class="form-grid">' +
          '<label><span>Société / Organisme</span><input type="text" name="partner_name" required /></label>' +
          '<label><span>N° Contrat</span><input type="text" name="contract_no" required placeholder="CONV-SRV-2026-01" /></label>' +
          '<label><span>Libellé Prestation</span><input type="text" name="service_label" required placeholder="Salle de conférence / Restauration" /></label>' +
          '<label><span>Tarif Contractuel HT</span><input type="number" step="0.01" name="contracted_rate_ht" required /></label>' +
          '<label><span>Début</span><input type="date" name="start_date" value="' +
          window.HSEI18n.todayISO() +
          '" required /></label>' +
          '<label><span>Fin</span><input type="date" name="end_date" value="2026-12-31" required /></label>' +
          '<div><button type="submit" class="btn btn-navy" style="margin-top:21px">Créer Convention Service</button></div></form></div></div>'
        : "") +
      '<div class="card"><div class="card-header"><h3>Suivi du Chiffre d\'Affaires par Partenaire Conventionné</h3></div><div id="conv-rev-table"></div></div>' +
      '<div class="split-2"><div class="card"><div class="card-header"><h3>Conventions Hébergement</h3></div><div id="conv-acc-table"></div></div>' +
      '<div class="card"><div class="card-header"><h3>Conventions Services</h3></div><div id="conv-srv-table"></div></div></div>';

    const accF = document.getElementById("conv-acc-form");
    if (accF) {
      accF.addEventListener("submit", async (e) => {
        e.preventDefault();
        const createdP = await window.HSEApi.post("/api/partners", {
          partner_type: "CUSTOMER",
          legal_name: accF.elements.partner_name.value.trim(),
        });
        await window.HSEApi.post("/api/conventions/accommodation", {
          partner_id: createdP.id,
          contract_no: accF.elements.contract_no.value,
          start_date: accF.elements.start_date.value,
          end_date: accF.elements.end_date.value,
          room_rates: [
            { room_type: "SGL-STD — Single Standard", contracted_rate: Number(accF.elements.sgl_rate.value) },
            { room_type: "DBL-STD — Double Standard", contracted_rate: Number(accF.elements.dbl_rate.value) },
          ],
        });
        window.HSEApi.toast("Convention Hébergement enregistrée.", "success");
        renderConventions(root);
      });
    }

    const srvF = document.getElementById("conv-srv-form");
    if (srvF) {
      srvF.addEventListener("submit", async (e) => {
        e.preventDefault();
        const createdP = await window.HSEApi.post("/api/partners", {
          partner_type: "CUSTOMER",
          legal_name: srvF.elements.partner_name.value.trim(),
        });
        await window.HSEApi.post("/api/conventions/service", {
          partner_id: createdP.id,
          contract_no: srvF.elements.contract_no.value,
          service_label: srvF.elements.service_label.value,
          contracted_rate: Number(srvF.elements.contracted_rate_ht.value),
          start_date: srvF.elements.start_date.value,
          end_date: srvF.elements.end_date.value,
        });
        window.HSEApi.toast("Convention Service enregistrée.", "success");
        renderConventions(root);
      });
    }

    window.HSEDataTable.render(document.getElementById("conv-rev-table"), {
      rows: data.partner_revenue_tracking || [],
      exportDataset: "conventions",
      columns: [
        { key: "partner_name", label: "Partenaire" },
        { key: "accommodation_conventions_count", label: "Conv. Hébergement", numeric: true },
        { key: "service_conventions_count", label: "Conv. Services", numeric: true },
        { key: "total_invoiced_ht", label: "Facturé HT", currency: true },
        { key: "total_invoiced_ttc", label: "Facturé TTC", currency: true },
        { key: "total_collected_ttc", label: "Encaissé TTC", currency: true },
      ],
    });

    window.HSEDataTable.render(document.getElementById("conv-acc-table"), {
      rows: data.accommodation_conventions || [],
      pageSize: 6,
      columns: [
        { key: "contract_no", label: "Contrat" },
        { key: "partner_name", label: "Société" },
        { key: "start_date", label: "Début" },
        { key: "end_date", label: "Fin" },
      ],
    });

    window.HSEDataTable.render(document.getElementById("conv-srv-table"), {
      rows: data.service_conventions || [],
      pageSize: 6,
      columns: [
        { key: "contract_no", label: "Contrat" },
        { key: "partner_name", label: "Société" },
        { key: "service_label", label: "Prestation" },
        { key: "contracted_rate", label: "Tarif HT", currency: true },
      ],
    });
  }

  // 10. HR & ALGERIAN PAYROLL
  async function renderHr(root) {
    const month = window.HSEI18n.currentMonthISO();
    const data = await window.HSEApi.get("/api/hr/overview?month=" + month);
    const employees = data.employees || [];
    const canWrite = window.HSEApp.can("HR_PAYROLL", "CREATE");

    root.innerHTML =
      '<div class="alert alert-info"><strong>Paramètres Légaux Algérie Actifs :</strong> CNAS Salarié 9% | CNAS Employeur 26% | Barème IRG Progressif LF 2022–2026 (Exonération ≤ 30 000 DA). Validation manuelle requise avant comptabilisation SCF (631/421/431/442).</div>' +
      (canWrite
        ? '<div class="split-2"><div class="card"><div class="card-header"><h3>Fiche Salarié Hôtel</h3></div>' +
          '<form id="emp-form" class="form-grid">' +
          '<label><span>Matricule</span><input type="text" name="matricule" placeholder="Auto si vide" /></label>' +
          '<label><span>Nom &amp; Prénom</span><input type="text" name="full_name" required /></label>' +
          '<label><span>Poste / Fonction</span><input type="text" name="position" required placeholder="Réceptionniste / Chef Cuisinier" /></label>' +
          '<label><span>Date Recrutement</span><input type="date" name="recruitment_date" value="' +
          window.HSEI18n.todayISO() +
          '" required /></label>' +
          '<label><span>Salaire de Base (DA)</span><input type="number" step="0.01" name="base_salary" value="45000" /></label>' +
          '<label><span>Ou Salaire Net Convenu (DA)</span><input type="number" step="0.01" name="agreed_net_salary" value="0" /></label>' +
          '<div><button type="submit" class="btn btn-primary" style="margin-top:21px">Enregistrer Salarié</button></div></form></div>' +
          '<div class="card"><div class="card-header"><h3>Calculateur &amp; Brouillon Bulletin de Paie</h3></div>' +
          '<form id="payslip-form" class="form-grid">' +
          '<label><span>Salarié</span><select name="employee_id" required>' +
          employees.map((e) => '<option value="' + e.id + '">' + e.matricule + " — " + e.full_name + "</option>").join("") +
          "</select></label>" +
          '<label><span>Mois</span><input type="month" name="period_month" value="' +
          month +
          '" required /></label>' +
          '<label><span>Mode de Calcul</span><select name="calculation_mode"><option value="FROM_BASE">Depuis Salaire de Base → Net</option><option value="FROM_TARGET_NET">Depuis Net Cible → Brut Estimé</option></select></label>' +
          '<label><span>Salaire Base / Net Cible (DA)</span><input type="number" step="0.01" name="amount_val" placeholder="Laisser vide = fiche salarié" /></label>' +
          '<label><span>Primes Cotisables (DA)</span><input type="number" step="0.01" name="bonuses_cotisable" value="0" /></label>' +
          '<label><span>Indemnités Imposables (Panier/Transport)</span><input type="number" step="0.01" name="allowances_taxable" value="0" /></label>' +
          '<div><button type="submit" class="btn btn-success" style="margin-top:21px">Calculer Bulletin (Brouillon)</button></div></form></div></div>'
        : "") +
      '<div class="card"><div class="card-header"><h3>Bulletins de Paie &amp; Validation Comptable SCF</h3></div><div id="payslips-table"></div></div>' +
      '<div class="card"><div class="card-header"><h3>Effectif Hôtel Saint Eugène</h3></div><div id="employees-table"></div></div>';

    const empF = document.getElementById("emp-form");
    if (empF) {
      empF.addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = Object.fromEntries(new FormData(empF).entries());
        await window.HSEApi.post("/api/hr/employees", fd);
        window.HSEApi.toast("Fiche salarié enregistrée.", "success");
        renderHr(root);
      });
    }

    const psF = document.getElementById("payslip-form");
    if (psF) {
      psF.addEventListener("submit", async (e) => {
        e.preventDefault();
        const mode = psF.elements.calculation_mode.value;
        const val = psF.elements.amount_val.value ? Number(psF.elements.amount_val.value) : null;
        await window.HSEApi.post("/api/hr/payslip", {
          employee_id: Number(psF.elements.employee_id.value),
          period_month: psF.elements.period_month.value,
          calculation_mode: mode,
          base_salary: mode === "FROM_BASE" ? val : null,
          target_net_salary: mode === "FROM_TARGET_NET" ? val : null,
          bonuses_cotisable: Number(psF.elements.bonuses_cotisable.value || 0),
          allowances_taxable: Number(psF.elements.allowances_taxable.value || 0),
          save_draft: true,
        });
        window.HSEApi.toast("Bulletin calculé en brouillon — vérifiez et validez.", "success");
        renderHr(root);
      });
    }

    window.HSEDataTable.render(document.getElementById("payslips-table"), {
      rows: data.payslips || [],
      categoryField: "validation_status",
      exportDataset: "payroll",
      columns: [
        { key: "payslip_ref", label: "Réf." },
        { key: "period_month", label: "Mois" },
        { key: "full_name", label: "Salarié" },
        { key: "gross_salary", label: "Brut", currency: true },
        { key: "cnas_employee", label: "CNAS 9%", currency: true },
        { key: "irg_amount", label: "IRG", currency: true },
        { key: "net_salary", label: "Salaire Net", currency: true },
        { key: "cnas_employer", label: "CNAS Patr. 26%", currency: true },
        { key: "total_employer_cost", label: "Coût Employeur", currency: true },
        { key: "validation_status", label: "Validation" },
        { key: "payment_status", label: "Paiement" },
      ],
      rowActions: [
        {
          label: "Valider + SCF",
          className: "btn-primary",
          when: (r) => window.HSEApp.can("HR_PAYROLL", "APPROVE") && r.validation_status === "DRAFT",
          onClick: async (r) => {
            await window.HSEApi.post("/api/hr/payslip/validate", { payslip_id: r.id, mark_paid: false });
            window.HSEApi.toast("Bulletin validé et proposition SCF générée.", "success");
            renderHr(root);
          },
        },
        {
          label: "Payer",
          className: "btn-success",
          when: (r) => window.HSEApp.can("HR_PAYROLL", "APPROVE") && r.validation_status === "VALIDATED" && r.payment_status !== "PAID",
          onClick: async (r) => {
            await window.HSEApi.post("/api/hr/payslip/pay", { payslip_id: r.id });
            window.HSEApi.toast("Salaire marqué payé.", "success");
            renderHr(root);
          },
        },
      ],
    });

    window.HSEDataTable.render(document.getElementById("employees-table"), {
      rows: employees,
      pageSize: 8,
      columns: [
        { key: "matricule", label: "Matricule" },
        { key: "full_name", label: "Nom Complet" },
        { key: "position", label: "Fonction" },
        { key: "recruitment_date", label: "Recrutement" },
        { key: "base_salary", label: "Salaire Base", currency: true },
        { key: "payment_method", label: "Mode Paiement" },
      ],
    });
  }

  // 11. HYBRID GENERAL ACCOUNTING SCF & G50
  async function renderAccounting(root, activeTab) {
    const tab = activeTab || "entries";
    const ym = window.HSEI18n.currentMonthISO();
    const data = await window.HSEApi.get("/api/accounting/overview?month=" + ym);
    const tb = data.trial_balance || {};
    const g50 = data.g50 || {};

    root.innerHTML =
      '<div class="kpi-grid">' +
      '<div class="kpi-card ' +
      (tb.is_balanced ? "kpi-success" : "kpi-danger") +
      '"><div class="kpi-label">Équilibre Balance Générale SCF</div><div class="kpi-value">' +
      (tb.is_balanced ? "ÉQUILIBRÉE" : "ÉCART DÉTECTÉ") +
      '</div><div class="kpi-sub">Débit : ' +
      window.HSEI18n.formatDZD(tb.total_debit) +
      " | Crédit : " +
      window.HSEI18n.formatDZD(tb.total_credit) +
      "</div></div>" +
      '<div class="kpi-card"><div class="kpi-label">TVA Collectée (' +
      ym +
      ')</div><div class="kpi-value">' +
      window.HSEI18n.formatDZD(g50.vat_collected) +
      '</div><div class="kpi-sub">Déductible : ' +
      window.HSEI18n.formatDZD(g50.vat_deductible) +
      "</div></div>" +
      '<div class="kpi-card kpi-info"><div class="kpi-label">Total Préparation G50 (' +
      ym +
      ')</div><div class="kpi-value">' +
      window.HSEI18n.formatDZD(g50.total_g50_payable) +
      '</div><div class="kpi-sub">Timbre : ' +
      window.HSEI18n.formatDZD(g50.stamp_duty) +
      " | IRG Salaires : " +
      window.HSEI18n.formatDZD(g50.irg_salaries) +
      "</div></div></div>" +
      '<div class="tabs-bar">' +
      [
        ["entries", "Écritures & Propositions SCF"],
        ["ledger", "Grand Livre Général"],
        ["trial", "Balance Générale SCF"],
        ["periods", "Clôture Mensuelle & Périodes"],
      ]
        .map(
          (t) =>
            '<button type="button" class="tab-btn ' +
            (t[0] === tab ? "active" : "") +
            '" data-acctab="' +
            t[0] +
            '">' +
            t[1] +
            "</button>"
        )
        .join("") +
      "</div><div id=\"acc-tab-body\"></div>";

    root.querySelectorAll("[data-acctab]").forEach((b) => {
      b.addEventListener("click", () => renderAccounting(root, b.dataset.acctab));
    });

    const body = document.getElementById("acc-tab-body");
    if (tab === "entries") {
      body.innerHTML = '<div class="card"><div class="card-header"><h3>Journaux SCF (Ventes, Achats, Banque, Caisse, Paie, OD) — Immutabilité des pièces validées</h3></div><div id="acc-entries-dt"></div></div>';
      window.HSEDataTable.render(document.getElementById("acc-entries-dt"), {
        rows: data.entries || [],
        dateField: "entry_date",
        categoryField: "status",
        columns: [
          { key: "entry_no", label: "N° Pièce" },
          { key: "journal_code", label: "Journal" },
          { key: "entry_date", label: "Date" },
          { key: "description", label: "Libellé" },
          { key: "total_debit", label: "Total Débit", currency: true },
          { key: "total_credit", label: "Total Crédit", currency: true },
          { key: "status", label: "Statut" },
        ],
        rowActions: [
          {
            label: "Valider (POST)",
            className: "btn-success",
            when: (r) => window.HSEApp.can("ACCOUNTING", "APPROVE") && r.status === "PROPOSAL",
            onClick: async (r) => {
              await window.HSEApi.post("/api/accounting/entries/post", { entry_id: r.id });
              window.HSEApi.toast("Écriture comptabilisée définitivement.", "success");
              renderAccounting(root, "entries");
            },
          },
          {
            label: "Extourner",
            className: "btn-danger",
            when: (r) => window.HSEApp.can("ACCOUNTING", "REVERSE") && r.status === "POSTED",
            onClick: (r) => {
              const f = document.createElement("form");
              f.className = "form-grid";
              f.innerHTML =
                '<label><span>Date d\'extourne</span><input type="date" name="reversal_date" value="' +
                window.HSEI18n.todayISO() +
                '" required /></label><label><span>Motif obligatoire</span><input type="text" name="reason" required placeholder="Correction comptable approuvée" /></label>';
              window.HSEApi.openModal("Extourne Écriture Validée " + r.entry_no, f, [
                { label: "Annuler", onClick: () => window.HSEApi.closeModal() },
                {
                  label: "Générer Extourne",
                  className: "btn-danger",
                  onClick: async () => {
                    await window.HSEApi.post("/api/accounting/entries/reverse", {
                      entry_id: r.id,
                      reversal_date: f.elements.reversal_date.value,
                      reason: f.elements.reason.value,
                    });
                    window.HSEApi.closeModal();
                    window.HSEApi.toast("Écriture contre-passée par extourne.", "success");
                    renderAccounting(root, "entries");
                  },
                },
              ]);
            },
          },
        ],
      });
    } else if (tab === "ledger") {
      body.innerHTML = '<div class="card"><div class="card-header"><h3>Grand Livre Général SCF</h3></div><div id="acc-ledger-dt"></div></div>';
      window.HSEDataTable.render(document.getElementById("acc-ledger-dt"), {
        rows: data.ledger || [],
        dateField: "entry_date",
        categoryField: "account_code",
        exportDataset: "ledger",
        columns: [
          { key: "entry_date", label: "Date" },
          { key: "entry_no", label: "Pièce" },
          { key: "journal_code", label: "Journal" },
          { key: "account_code", label: "Compte SCF" },
          { key: "account_label", label: "Intitulé" },
          { key: "label", label: "Libellé" },
          { key: "debit", label: "Débit", currency: true },
          { key: "credit", label: "Crédit", currency: true },
          { key: "running_balance", label: "Solde", currency: true },
        ],
      });
    } else if (tab === "trial") {
      body.innerHTML = '<div class="card"><div class="card-header"><h3>Balance Générale des Comptes SCF (Classes 1 à 7)</h3></div><div id="acc-tb-dt"></div></div>';
      window.HSEDataTable.render(document.getElementById("acc-tb-dt"), {
        rows: tb.accounts || [],
        exportDataset: "trial_balance",
        columns: [
          { key: "code", label: "Compte SCF" },
          { key: "label_fr", label: "Intitulé" },
          { key: "scf_class", label: "Classe", numeric: true },
          { key: "total_debit", label: "Mvt Débit", currency: true },
          { key: "total_credit", label: "Mvt Crédit", currency: true },
          { key: "debit_balance", label: "Solde Débiteur", currency: true },
          { key: "credit_balance", label: "Solde Créditeur", currency: true },
        ],
      });
    } else {
      body.innerHTML =
        '<div class="card"><div class="card-header"><h3>Clôture &amp; Verrouillage des Périodes Comptables</h3></div>' +
        '<form id="period-lock-form" class="form-grid" style="margin-bottom:14px">' +
        '<label><span>Période (YYYY-MM ou YYYY)</span><input type="text" name="period_key" value="' +
        ym +
        '" required /></label>' +
        '<div><button type="submit" class="btn btn-danger" style="margin-top:21px">Verrouiller la Période</button></div></form>' +
        '<div id="acc-periods-dt"></div></div>';

      document.getElementById("period-lock-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const pk = e.target.elements.period_key.value;
        await window.HSEApi.post("/api/accounting/periods/lock", { period_key: pk });
        window.HSEApi.toast("Période " + pk + " verrouillée.", "success");
        renderAccounting(root, "periods");
      });

      window.HSEDataTable.render(document.getElementById("acc-periods-dt"), {
        rows: data.periods || [],
        columns: [
          { key: "period_key", label: "Période" },
          { key: "period_type", label: "Type" },
          { key: "status", label: "Statut" },
          { key: "locked_at", label: "Date Verrouillage" },
          { key: "reopen_reason", label: "Motif Réouverture" },
        ],
        rowActions: [
          {
            label: "Réouvrir (Admin)",
            className: "btn-primary",
            when: (r) => window.HSEApp.user && window.HSEApp.user.role === "ADMINISTRATEUR" && r.status === "LOCKED",
            onClick: async (r) => {
              await window.HSEApi.post("/api/accounting/periods/reopen", {
                period_key: r.period_key,
                reason: "Réouverture autorisée par l'Administrateur pour régularisation",
              });
              renderAccounting(root, "periods");
            },
          },
        ],
      });
    }
  }

  // 12. SECURITY, USERS, HASH-CHAINED AUDIT & ENCRYPTED BACKUPS
  async function renderSecurity(root) {
    const data = await window.HSEApi.get("/api/security/overview");
    const chain = data.audit_chain_integrity || {};
    const isAdmin = window.HSEApp.user && window.HSEApp.user.role === "ADMINISTRATEUR";

    root.innerHTML =
      '<div class="alert ' +
      (chain.valid ? "alert-success" : "alert-danger") +
      '"><strong>Intégrité Chaîne Cryptographique SHA-256 du Journal d\'Audit :</strong> ' +
      (chain.valid ? "VÉRIFIÉE (" + (chain.checked || 0) + " événements intacts)" : "ALERTE ALTÉRATION") +
      "</div>" +
      (isAdmin
        ? '<div class="split-2"><div class="card"><div class="card-header"><h3>Créer un Compte Utilisateur RBAC</h3></div>' +
          '<form id="user-create-form" class="form-grid" autocomplete="off">' +
          '<label><span>Identifiant</span><input type="text" name="username" required /></label>' +
          '<label><span>Nom Complet</span><input type="text" name="full_name" required /></label>' +
          '<label><span>Rôle</span><select name="role">' +
          '<option value="ADMINISTRATEUR">ADMINISTRATEUR</option>' +
          '<option value="CHEF_COMPTABLE">CHEF_COMPTABLE</option>' +
          '<option value="CAISSIER">CAISSIER</option>' +
          '<option value="GESTIONNAIRE">GESTIONNAIRE (Utilisateur Normal)</option>' +
          '<option value="CONSULTANT">CONSULTANT (Lecture Seule)</option>' +
          "</select></label>" +
          '<label><span>Mot de passe initial (min. 8 car.)</span><input type="password" name="password" minlength="8" required /></label>' +
          '<div><button type="submit" class="btn btn-primary" style="margin-top:21px">Créer Utilisateur</button></div></form></div>' +
          '<div class="card"><div class="card-header"><h3>Sauvegardes Chiffrées (.hsebak AES-128 + HMAC-SHA256)</h3></div>' +
          '<form id="backup-create-form" class="form-grid">' +
          '<label><span>Étiquette</span><input type="text" name="label" value="cloture" /></label>' +
          '<label><span>Phrase secrète (optionnelle)</span><input type="password" name="passphrase" placeholder="Clé locale auto si vide" /></label>' +
          '<div><button type="submit" class="btn btn-success" style="margin-top:21px">Créer Sauvegarde Chiffrée</button></div></form>' +
          '<div id="backups-table" style="margin-top:12px"></div></div></div>' +
          '<div class="card"><div class="card-header"><h3>Comptes Utilisateurs (Aucun mot de passe stocké en clair)</h3></div><div id="users-table"></div></div>'
        : "") +
      '<div class="card"><div class="card-header"><h3>Journal d\'Audit Immuable (Append-Only SQLite Triggers + Hash Chain)</h3></div><div id="audit-table"></div></div>';

    if (isAdmin) {
      document.getElementById("user-create-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = Object.fromEntries(new FormData(e.target).entries());
        await window.HSEApi.post("/api/security/users", fd);
        window.HSEApi.toast("Compte utilisateur créé.", "success");
        renderSecurity(root);
      });

      document.getElementById("backup-create-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = Object.fromEntries(new FormData(e.target).entries());
        const res = await window.HSEApi.post("/api/security/backups/create", fd);
        window.HSEApi.toast("Sauvegarde chiffrée créée : " + res.filename, "success");
        renderSecurity(root);
      });

      window.HSEDataTable.render(document.getElementById("backups-table"), {
        rows: data.backups || [],
        pageSize: 5,
        columns: [
          { key: "filename", label: "Fichier .hsebak" },
          { key: "size_bytes", label: "Taille (octets)", numeric: true },
          { key: "modified_at", label: "Date" },
        ],
        rowActions: [
          {
            label: "⬇",
            onClick: (r) => window.HSEApi.download("/api/security/backups/download/" + r.filename, r.filename),
          },
          {
            label: "Restaurer",
            className: "btn-danger",
            onClick: (r) => {
              window.HSEApi.confirmAction(
                "Confirmer la restauration de " + r.filename + " ? Une sauvegarde de sécurité pré-restauration sera automatiquement créée avant remplacement.",
                "Restaurer",
                async () => {
                  await window.HSEApi.post("/api/security/backups/restore", { filename: r.filename });
                  window.HSEApi.toast("Base restaurée avec sauvegarde de sécurité préalable.", "success");
                  renderSecurity(root);
                }
              );
            },
          },
        ],
      });

      window.HSEDataTable.render(document.getElementById("users-table"), {
        rows: data.users || [],
        pageSize: 8,
        columns: [
          { key: "id", label: "ID", numeric: true },
          { key: "username", label: "Identifiant" },
          { key: "full_name", label: "Nom Complet" },
          { key: "role", label: "Rôle RBAC" },
          { key: "last_login_at", label: "Dernière Connexion" },
          {
            key: "is_active",
            label: "Statut",
            render: (r) => (Number(r.is_active) === 1 ? '<span class="badge badge-success">Actif</span>' : '<span class="badge badge-danger">Désactivé</span>'),
          },
        ],
        rowActions: [
          {
            label: (r) => (Number(r.is_active) === 1 ? "Désactiver" : "Activer"),
            when: (r) => r.id !== window.HSEApp.user.id,
            onClick: (r) => {
              window.HSEApi.confirmAction(
                "Êtes-vous sûr de vouloir modifier l'accès de " + r.username + " ?",
                "Confirmer",
                async () => {
                  await window.HSEApi.post("/api/security/users", {
                    id: r.id,
                    is_active: Number(r.is_active) === 1 ? 0 : 1,
                  });
                  renderSecurity(root);
                }
              );
            },
          },
        ],
      });
    }

    window.HSEDataTable.render(document.getElementById("audit-table"), {
      rows: data.audit_logs || [],
      dateField: "timestamp",
      categoryField: "action_type",
      exportDataset: "audit",
      columns: [
        { key: "id", label: "#", numeric: true },
        { key: "timestamp", label: "Horodatage UTC" },
        { key: "username", label: "Utilisateur" },
        { key: "role", label: "Rôle" },
        { key: "action_type", label: "Action" },
        { key: "module", label: "Module" },
        { key: "entity_id", label: "Référence" },
      ],
    });
  }

  window.HSEViewsFinanceAdmin = {
    renderBanking,
    renderCheques,
    renderBdl,
    renderConventions,
    renderHr,
    renderAccounting,
    renderSecurity,
  };
})();
