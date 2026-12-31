/* ==============================================================================
   EXTENSIONS HSE ERP — HÔTEL SAINT EUGÈNE 4★ ALGER
   Intégration native à la construction existante (index.html / launch_now.py / EXE)
   SANS AUCUNE SUPPRESSION NI MODIFICATION DU DESIGN ORIGINAL.
   Modules ajoutés :
     1. Import Rapports Hotix HNG (XLSX/XLS/CSV/PDF, Prévisualisation, DAILY/MONTHLY/ANNUAL séparés)
     2. Scan OCR Factures, Multi-Paiements Partiels & 15+ Catégories Charges Configurables
     3. Conventions Hôtel (A. Hébergement + B. Services + Suivi CA Partenaires)
     4. Caisse Centrale & Sessions Caissiers (Ouverture, Opérations, Comptage Physique, Écarts)
     5. Relevés Bancaires CPA & Rapprochement Intelligent (10 classes, Jamais auto-confirmé)
     6. Gestion & Échéancier des Chèques (Entrants/Sortants, 8 Statuts, Alertes)
     7. Simulateur Paie Algérie Net↔Brut (Barème Légal Date-Effective CNAS 9%/26% & IRG)
     8. Emprunt BDL Indépendant du Solde CPA (Échéancier, Espèces vs Virement CPA sans doublon)
     9. Comptabilité Générale SCF Hybride (6 Journaux, Propositions, Extourne, Grand Livre, Balance, Clôture)
     10. Exports Universels (CSV, Excel .xlsx, PDF/Impression) + Sélecteur FR / AR (RTL) / EN & Thème
   ============================================================================== */

(function () {
  "use strict";

  const HSE_STATE = {
    tab: "hotix",
    hotixGran: "DAILY",
    hotixStaged: null,
    scfSubTab: "entries",
    search: "",
    dateFrom: "",
    dateTo: "",
    catFilter: "",
    page: 1,
    pageSize: 20,
    lang: localStorage.getItem("se_hse_lang") || "fr",
    dark: localStorage.getItem("se_hse_dark") === "1"
  };

  const DEFAULT_EXPENSE_CATEGORIES = [
    { code: "FOOD_BEV", label: "Alimentation et boissons", scf: "601100", active: 1 },
    { code: "CLEANING", label: "Nettoyage et hygiène", scf: "602200", active: 1 },
    { code: "ACCOM_SUP", label: "Fournitures d'hébergement", scf: "602300", active: 1 },
    { code: "REST_SUP", label: "Fournitures de restauration", scf: "602400", active: 1 },
    { code: "MAINT", label: "Maintenance et réparations", scf: "615000", active: 1 },
    { code: "ELEC", label: "Électricité", scf: "607100", active: 1 },
    { code: "GAS", label: "Gaz", scf: "607200", active: 1 },
    { code: "WATER", label: "Eau", scf: "607300", active: 1 },
    { code: "OFFICE", label: "Fournitures de bureau", scf: "602500", active: 1 },
    { code: "SALARIES", label: "Salaires et rémunérations", scf: "631000", active: 1 },
    { code: "CNAS", label: "Cotisations sociales (CNAS)", scf: "635000", active: 1 },
    { code: "TAXES", label: "Impôts et taxes", scf: "640000", active: 1 },
    { code: "BANK_FEES", label: "Frais et commissions bancaires", scf: "627000", active: 1 },
    { code: "LOAN_INT", label: "Charges d'emprunt (Intérêts BDL)", scf: "661000", active: 1 },
    { code: "OTHER", label: "Autres charges d'exploitation", scf: "628000", active: 1 }
  ];

  const DEFAULT_SCF_ACCOUNTS = [
    { code: "101000", label: "Capital social (SARL Hôtel Saint Eugène — 70 000 000 DA)", cls: 1 },
    { code: "164100", label: "Emprunt bancaire BDL (Indépendant CPA)", cls: 1 },
    { code: "401000", label: "Fournisseurs d'exploitation", cls: 4 },
    { code: "411000", label: "Clients hôteliers & sociétés conventionnées", cls: 4 },
    { code: "421000", label: "Personnel — Rémunérations nettes dues", cls: 4 },
    { code: "431000", label: "CNAS — Cotisations sociales à payer (9% + 26%)", cls: 4 },
    { code: "442000", label: "État — IRG retenu sur salaires", cls: 4 },
    { code: "445600", label: "État — TVA déductible sur achats et charges", cls: 4 },
    { code: "445700", label: "État — TVA collectée (9% & 19%)", cls: 4 },
    { code: "447100", label: "État — Droits de timbre espèces", cls: 4 },
    { code: "447200", label: "Commune — Taxe de séjour 4★ (500 DZD)", cls: 4 },
    { code: "511200", label: "Chèques à l'encaissement", cls: 5 },
    { code: "512100", label: "Banque CPA Bab El Oued (175) — Compte Courant", cls: 5 },
    { code: "531000", label: "Caisse Centrale Hôtel Saint Eugène", cls: 5 },
    { code: "581000", label: "Virements internes (Caisse ↔ CPA)", cls: 5 },
    { code: "601100", label: "Achats Alimentation & Boissons", cls: 6 },
    { code: "602200", label: "Produits nettoyage & hygiène", cls: 6 },
    { code: "602300", label: "Fournitures d'hébergement", cls: 6 },
    { code: "602400", label: "Fournitures de restauration", cls: 6 },
    { code: "602500", label: "Fournitures de bureau", cls: 6 },
    { code: "607100", label: "Électricité (Sonelgaz)", cls: 6 },
    { code: "607200", label: "Gaz", cls: 6 },
    { code: "607300", label: "Eau (SEAAL)", cls: 6 },
    { code: "615000", label: "Entretien, réparations et maintenance", cls: 6 },
    { code: "627000", label: "Services bancaires et commissions CPA", cls: 6 },
    { code: "628000", label: "Autres charges externes", cls: 6 },
    { code: "631000", label: "Rémunérations du personnel (Salaires bruts)", cls: 6 },
    { code: "635000", label: "Cotisations patronales CNAS (26%)", cls: 6 },
    { code: "640000", label: "Impôts, taxes et versements assimilés", cls: 6 },
    { code: "661000", label: "Charges d'intérêts sur emprunt BDL", cls: 6 },
    { code: "706100", label: "Prestations d'hébergement hôtelier (TVA 9%)", cls: 7 },
    { code: "706200", label: "Prestations restauration & banquets (TVA 19%)", cls: 7 },
    { code: "706800", label: "Autres prestations hôtelières", cls: 7 }
  ];

  const CHEQUE_STATUSES = [
    "Reçu (Received)",
    "Émis (Issued)",
    "Remis en banque (Deposited)",
    "Présenté (Presented)",
    "Encaissé (Cleared)",
    "Payé (Paid)",
    "Rejeté (Rejected)",
    "Annulé (Cancelled)"
  ];

  function todayISO() {
    if (typeof window.todayAlgeriaDate === "function") return window.todayAlgeriaDate();
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }

  function monthISO() {
    return todayISO().slice(0, 7);
  }

  function round2(v) {
    return Math.round((Number(v) || 0) * 100) / 100;
  }

  function fmtMoney(v) {
    return round2(v).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " DZD";
  }

  function esc(s) {
    return String(s === null || s === undefined ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getDb() {
    if (window.DB && typeof window.DB === "object") return window.DB;
    if (window.APP_STATE && window.APP_STATE.db) return window.APP_STATE.db;
    return {};
  }

  function getActiveUser() {
    if (window.CURRENT_USER) return window.CURRENT_USER;
    try {
      const s = localStorage.getItem("saint_eugene_current_user_v1");
      if (s) return JSON.parse(s);
    } catch (e) {}
    return { id: "USR-001", nom: "Hicham Bakir", role: "Administrateur" };
  }

  function canWrite() {
    const u = getActiveUser();
    return !u || u.role !== "Consultant";
  }

  function isAdmin() {
    const u = getActiveUser();
    return !u || u.role === "Administrateur";
  }

  function notify(msg) {
    if (typeof window.showToast === "function") {
      window.showToast(msg);
      return;
    }
    alert(msg);
  }

  function ensureCollections(db) {
    if (!Array.isArray(db["SE Hotix Rapport"])) db["SE Hotix Rapport"] = [];
    if (!Array.isArray(db["SE Hotix Historique"])) db["SE Hotix Historique"] = [];
    if (!Array.isArray(db["SE Categorie Depense"])) {
      db["SE Categorie Depense"] = DEFAULT_EXPENSE_CATEGORIES.map((c, idx) => ({
        name: "CAT-" + String(idx + 1).padStart(3, "0"),
        code: c.code,
        libelle: c.label,
        compte_scf: c.scf,
        statut: "Active"
      }));
    }
    if (!Array.isArray(db["SE Convention Hebergement"])) db["SE Convention Hebergement"] = [];
    if (!Array.isArray(db["SE Convention Service"])) db["SE Convention Service"] = [];
    if (!Array.isArray(db["SE Session Caisse"])) db["SE Session Caisse"] = [];
    if (!Array.isArray(db["SE Operation Caisse Centrale"])) db["SE Operation Caisse Centrale"] = [];
    if (!Array.isArray(db["SE Releve CPA Ligne"])) db["SE Releve CPA Ligne"] = [];
    if (!Array.isArray(db["SE Registre Cheque"])) db["SE Registre Cheque"] = [];
    if (!Array.isArray(db["SE Emprunt BDL"])) db["SE Emprunt BDL"] = [];
    if (!Array.isArray(db["SE Plan Comptable SCF"])) {
      db["SE Plan Comptable SCF"] = DEFAULT_SCF_ACCOUNTS.map(a => ({
        name: a.code,
        code: a.code,
        intitule: a.label,
        classe: a.cls
      }));
    }
    if (!Array.isArray(db["SE Ecriture SCF"])) db["SE Ecriture SCF"] = [];
    if (!Array.isArray(db["SE Periode Comptable"])) db["SE Periode Comptable"] = [];
    if (!Array.isArray(db["SE Bareme Paie Algerie"])) {
      db["SE Bareme Paie Algerie"] = [{
        name: "BAREME-LF-2022-2026",
        date_effet: "2022-01-01",
        cnas_salarie: 9.0,
        cnas_employeur: 26.0,
        seuil_exo_irg: 30000,
        statut: "Vérifié"
      }];
    }
  }

  async function persistRecord(doctype, doc, actionLabel) {
    const db = getDb();
    ensureCollections(db);
    if (!Array.isArray(db[doctype])) db[doctype] = [];
    const u = getActiveUser();
    doc.cree_par = doc.cree_par || u.id;
    doc.cree_par_nom = doc.cree_par_nom || u.nom;
    doc.modifie_par = u.nom;
    doc.date_modification = todayISO() + " " + new Date().toTimeString().slice(0, 8);

    const idx = db[doctype].findIndex(r => r.name === doc.name);
    const isNew = idx < 0;
    if (idx >= 0) db[doctype][idx] = Object.assign({}, db[doctype][idx], doc);
    else db[doctype].unshift(doc);

    if (window.APP_STATE && window.APP_STATE.db && window.APP_STATE.db !== db) {
      window.APP_STATE.db[doctype] = db[doctype];
    }
    if (window.DB && window.DB !== db) {
      window.DB[doctype] = db[doctype];
    }

    const isLocal = window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
    if (isLocal && typeof fetch === "function") {
      try {
        await fetch("/api/save", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            doctype: doctype,
            doc: doc,
            is_new: isNew,
            user_id: u.id,
            user_role: u.role,
            user_nom: u.nom
          })
        });
      } catch (e) {}
    }

    let logEntry = null;
    if (typeof window.recordAuditModification === "function") {
      try {
        logEntry = window.recordAuditModification(doctype, doc.name, actionLabel || (isNew ? "➕ Création" : "✏️ Modification"), `${doctype} : ${doc.name}`);
      } catch (e) {}
    }
    if (typeof window.saveDB === "function") {
      try { window.saveDB(logEntry); } catch (e) {}
    }
    if (typeof window.renderSidebar === "function") {
      try { window.renderSidebar("hse_" + HSE_STATE.tab); } catch (e) {}
    }
  }

  // ============================================================================
  // EXPORTS UNIVERSELS (CSV, EXCEL .XLSX, PDF / IMPRESSION)
  // ============================================================================
  function exportRowsToCsv(filename, columns, rows) {
    const sep = ";";
    const header = columns.map(c => `"${String(c.label).replace(/"/g, '""')}"`).join(sep);
    const lines = rows.map(r =>
      columns.map(c => `"${String(r[c.key] ?? "").replace(/"/g, '""')}"`).join(sep)
    );
    const bom = "\uFEFF";
    const blob = new Blob([bom + [header, ...lines].join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename + ".csv";
    a.click();
    notify("📥 Export CSV téléchargé : " + filename + ".csv");
  }

  function exportRowsToXlsx(filename, sheetTitle, columns, rows) {
    if (typeof window.XLSX !== "undefined") {
      const aoa = [
        ["HOTEL SAINT EUGENE (SARL) 4★ — 04, Boulevard Omar LOUNAS, Bab El Oued, Alger — NIF: 001416099002973"],
        [sheetTitle + " — Généré le " + todayISO()],
        [],
        columns.map(c => c.label)
      ];
      rows.forEach(r => aoa.push(columns.map(c => r[c.key] ?? "")));
      const ws = window.XLSX.utils.aoa_to_sheet(aoa);
      const wb = window.XLSX.utils.book_new();
      window.XLSX.utils.book_append_sheet(wb, ws, sheetTitle.slice(0, 28));
      window.XLSX.writeFile(wb, filename + ".xlsx");
      notify("📊 Export Excel téléchargé : " + filename + ".xlsx");
    } else {
      exportRowsToCsv(filename, columns, rows);
    }
  }

  function printOrPdfRows(reportTitle, columns, rows) {
    const db = getDb();
    const cfg = (db["SE Parametres Hotel"] && db["SE Parametres Hotel"][0]) || {};
    const ths = columns.map(c => `<th>${esc(c.label)}</th>`).join("");
    const trs = rows.map(r => `<tr>${columns.map(c => `<td>${esc(c.money ? fmtMoney(r[c.key]) : (r[c.key] ?? "—"))}</td>`).join("")}</tr>`).join("");
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.write(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>${esc(reportTitle)}</title>
      <style>
        @page { size: A4 landscape; margin: 10mm; }
        body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; font-size: 11px; margin: 0; padding: 12px; }
        .hdr { display:flex; justify-content:space-between; align-items:center; border-bottom:2px solid #b45309; padding-bottom:8px; margin-bottom:12px; }
        table { width:100%; border-collapse:collapse; }
        th, td { border:1px solid #cbd5e1; padding:6px 8px; text-align:left; }
        th { background:#0f172a; color:#fff; }
        @media print { .no-print { display:none !important; } }
      </style></head><body>
      <div class="no-print" style="text-align:right;margin-bottom:10px;">
        <button onclick="window.print()" style="padding:7px 16px;background:#0f172a;color:#fff;border:none;border-radius:6px;cursor:pointer;font-weight:700;">🖨️ Imprimer / Enregistrer en PDF</button>
      </div>
      <div class="hdr">
        <div>
          <b style="font-size:15px;">${esc(cfg.raison_sociale || "HOTEL SAINT EUGENE")} (SARL) ★★★★</b><br>
          <span>04, Boulevard Omar LOUNAS, Bab El Oued, Alger | RC: 16/00-0990029B14 | NIF: 001416099002973</span>
        </div>
        <div style="text-align:right;">
          <b style="color:#b45309;font-size:14px;">${esc(reportTitle)}</b><br>
          <span>Date : ${todayISO()} | Lignes : ${rows.length}</span>
        </div>
      </div>
      <table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table>
      </body></html>`);
    w.document.close();
  }

  function renderFilterAndExportBar(datasetSlug, title, columns, allRows, dateKey, catKey) {
    window.__hseCurrentExport = { slug: datasetSlug, title, columns, rows: allRows };
    const cats = catKey ? Array.from(new Set(allRows.map(r => r[catKey]).filter(Boolean))) : [];
    return `
      <div class="table-toolbar" style="flex-wrap:wrap;gap:8px;background:#f8fafc;">
        <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center;">
          <input class="search-input" style="width:210px;" placeholder="🔍 Rechercher..." value="${esc(HSE_STATE.search)}" oninput="window.__hseSetFilter('search', this.value)">
          ${dateKey ? `
            <input type="date" value="${esc(HSE_STATE.dateFrom)}" onchange="window.__hseSetFilter('dateFrom', this.value)" style="padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;" title="Date début">
            <input type="date" value="${esc(HSE_STATE.dateTo)}" onchange="window.__hseSetFilter('dateTo', this.value)" style="padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;" title="Date fin">
          ` : ""}
          ${cats.length ? `
            <select onchange="window.__hseSetFilter('catFilter', this.value)" style="padding:6px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:12px;">
              <option value="">Tous (${cats.length})</option>
              ${cats.map(c => `<option value="${esc(c)}" ${HSE_STATE.catFilter === c ? "selected" : ""}>${esc(c)}</option>`).join("")}
            </select>
          ` : ""}
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" class="btn" onclick="window.__hseDoExport('csv')">📥 CSV</button>
          <button type="button" class="btn" style="border-color:#16a34a;color:#15803d;" onclick="window.__hseDoExport('xlsx')">📊 Excel (.xlsx)</button>
          <button type="button" class="btn btn-primary" onclick="window.__hseDoExport('pdf')">🖨️ PDF / Imprimer</button>
        </div>
      </div>
    `;
  }

  function applyTableFilters(rows, dateKey, catKey) {
    return rows.filter(r => {
      if (catKey && HSE_STATE.catFilter && String(r[catKey] || "") !== HSE_STATE.catFilter) return false;
      if (dateKey && HSE_STATE.dateFrom && String(r[dateKey] || "").slice(0, 10) < HSE_STATE.dateFrom) return false;
      if (dateKey && HSE_STATE.dateTo && String(r[dateKey] || "").slice(0, 10) > HSE_STATE.dateTo) return false;
      if (HSE_STATE.search) {
        const q = HSE_STATE.search.toLowerCase();
        if (!JSON.stringify(r).toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }

  window.__hseSetFilter = function (k, v) {
    HSE_STATE[k] = v;
    renderCurrentHseTab();
  };

  window.__hseDoExport = function (fmt) {
    const ctx = window.__hseCurrentExport;
    if (!ctx) return;
    if (fmt === "csv") exportRowsToCsv(ctx.slug, ctx.columns, ctx.rows);
    else if (fmt === "xlsx") exportRowsToXlsx(ctx.slug, ctx.title, ctx.columns, ctx.rows);
    else printOrPdfRows(ctx.title, ctx.columns, ctx.rows);
  };

  // ============================================================================
  // 1. MODULE HOTIX HNG IMPORT (DAILY / MONTHLY / ANNUAL STRICT SEPARATION)
  // ============================================================================
  function parseTabularRows(headers, dataRows, gran) {
    const norm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const idxOf = syns => headers.findIndex(h => syns.some(k => norm(h).includes(k)));
    const iDate = idxOf(["date", "periode", "jour", "mois", "annee"]);
    const iHeb = idxOf(["heberg", "chambre", "room", "accom"]);
    const iRest = idxOf(["restaur", "banquet", "f&b"]);
    const iOth = idxOf(["autre", "divers", "other", "spa"]);
    const iTax = idxOf(["tva", "tax", "sejour"]);
    const iOcc = idxOf(["occup", "vendu"]);
    const iCap = idxOf(["capac", "dispo", "avail"]);
    const iCash = idxOf(["espec", "cash", "caisse"]);
    const iCib = idxOf(["cib", "tpe", "carte"]);
    const iTrf = idxOf(["virem", "transf"]);
    const iChq = idxOf(["cheq"]);

    const num = v => round2(String(v ?? "0").replace(/\s/g, "").replace(",", "."));
    const out = [];
    dataRows.forEach(row => {
      if (!row || row.every(c => c === "" || c === null || c === undefined)) return;
      let rawDate = iDate >= 0 ? String(row[iDate] || "").trim() : todayISO();
      if (!rawDate) rawDate = todayISO();
      const pKey = gran === "DAILY" ? rawDate.slice(0, 10) : (gran === "MONTHLY" ? rawDate.slice(0, 7) : rawDate.slice(0, 4));
      const heb = iHeb >= 0 ? num(row[iHeb]) : 0;
      const rest = iRest >= 0 ? num(row[iRest]) : 0;
      const oth = iOth >= 0 ? num(row[iOth]) : 0;
      const tax = iTax >= 0 ? num(row[iTax]) : 0;
      const occ = iOcc >= 0 ? parseInt(row[iOcc] || 0, 10) : 0;
      const cap = iCap >= 0 ? Math.max(1, parseInt(row[iCap] || 45, 10)) : 45;
      const cash = iCash >= 0 ? num(row[iCash]) : 0;
      const cib = iCib >= 0 ? num(row[iCib]) : 0;
      const trf = iTrf >= 0 ? num(row[iTrf]) : 0;
      const chq = iChq >= 0 ? num(row[iChq]) : 0;
      const totHt = round2(heb + rest + oth);
      const totTtc = round2(totHt + tax);
      const totCol = round2(cash + cib + trf + chq);
      if (totHt > 0 || totCol > 0 || occ > 0) {
        out.push({
          granularity: gran,
          periode: pKey,
          ca_hebergement_ht: heb,
          ca_restaurant_ht: rest,
          autres_services_ht: oth,
          total_ca_ht: totHt,
          taxes_tva: tax,
          total_ttc: totTtc,
          chambres_occupees: occ,
          capacite: cap,
          taux_occupation: round2((occ / cap) * 100),
          enc_especes: cash,
          enc_cib: cib,
          enc_virement: trf,
          enc_cheque: chq,
          total_encaisse: totCol,
          reste_a_encaisser: round2(totTtc - totCol)
        });
      }
    });
    return out;
  }

  window.__hseStageHotixFile = function (inputEl) {
    const file = inputEl.files && inputEl.files[0];
    if (!file) return;
    const gran = document.getElementById("hotixGranSelect").value || HSE_STATE.hotixGran;
    const ext = file.name.split(".").pop().toLowerCase();
    const reader = new FileReader();
    reader.onload = e => {
      try {
        let rows = [];
        if ((ext === "xlsx" || ext === "xls") && typeof window.XLSX !== "undefined") {
          const wb = window.XLSX.read(e.target.result, { type: "array" });
          const ws = wb.Sheets[wb.SheetNames[0]];
          const aoa = window.XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
          if (aoa.length > 1) rows = parseTabularRows(aoa[0], aoa.slice(1), gran);
        } else {
          const text = new TextDecoder("utf-8").decode(e.target.result);
          const lines = text.split(/\r?\n/).filter(l => l.trim());
          const sep = (lines[0] || "").includes(";") ? ";" : ",";
          if (ext === "csv" && lines.length > 1) {
            rows = parseTabularRows(lines[0].split(sep), lines.slice(1).map(l => l.split(sep)), gran);
          } else {
            // Heuristic extraction from PDF text stream
            const mHeb = text.match(/h[ée]bergement[^\d]*([\d\s.,]+)/i);
            const mRest = text.match(/restaur[^\d]*([\d\s.,]+)/i);
            const heb = mHeb ? round2(mHeb[1].replace(/\s/g, "").replace(",", ".")) : 0;
            const rest = mRest ? round2(mRest[1].replace(/\s/g, "").replace(",", ".")) : 0;
            rows = [{
              granularity: gran,
              periode: gran === "DAILY" ? todayISO() : (gran === "MONTHLY" ? monthISO() : todayISO().slice(0, 4)),
              ca_hebergement_ht: heb,
              ca_restaurant_ht: rest,
              autres_services_ht: 0,
              total_ca_ht: round2(heb + rest),
              taxes_tva: round2((heb + rest) * 0.09),
              total_ttc: round2((heb + rest) * 1.09),
              chambres_occupees: 0,
              capacite: 45,
              taux_occupation: 0,
              enc_especes: 0,
              enc_cib: 0,
              enc_virement: 0,
              enc_cheque: 0,
              total_encaisse: 0,
              reste_a_encaisser: round2((heb + rest) * 1.09)
            }];
          }
        }
        HSE_STATE.hotixStaged = { filename: file.name, size: file.size, granularity: gran, rows };
        renderCurrentHseTab();
        notify("🔍 Prévisualisation Hotix prête (" + rows.length + " période(s)). Vérifiez avant confirmation.");
      } catch (err) {
        alert("Erreur lecture fichier Hotix : " + err.message);
      }
    };
    reader.readAsArrayBuffer(file);
  };

  window.__hseConfirmHotixStaged = async function () {
    const db = getDb();
    ensureCollections(db);
    const area = document.getElementById("hotixStagedJson");
    if (!area || !HSE_STATE.hotixStaged) return;
    try {
      const edited = JSON.parse(area.value);
      for (const r of edited) {
        const dup = db["SE Hotix Rapport"].find(x => x.granularity === r.granularity && x.periode === r.periode);
        if (dup) {
          alert(`⚠️ Doublon détecté : La période ${r.granularity} "${r.periode}" existe déjà (${dup.name}).`);
          return;
        }
      }
      for (const r of edited) {
        r.total_ca_ht = round2(Number(r.ca_hebergement_ht || 0) + Number(r.ca_restaurant_ht || 0) + Number(r.autres_services_ht || 0));
        r.total_ttc = round2(r.total_ca_ht + Number(r.taxes_tva || 0));
        r.total_encaisse = round2(Number(r.enc_especes || 0) + Number(r.enc_cib || 0) + Number(r.enc_virement || 0) + Number(r.enc_cheque || 0));
        r.reste_a_encaisser = round2(r.total_ttc - r.total_encaisse);
        r.name = `HTX-${r.granularity.slice(0, 3)}-${r.periode}-${Date.now().toString().slice(-3)}`;
        r.fichier_archive = HSE_STATE.hotixStaged.filename;
        await persistRecord("SE Hotix Rapport", r, "📥 Import Hotix HNG");
      }
      await persistRecord("SE Hotix Historique", {
        name: "IMP-HTX-" + Date.now().toString().slice(-6),
        date_import: todayISO(),
        fichier: HSE_STATE.hotixStaged.filename,
        granularite: HSE_STATE.hotixStaged.granularity,
        nb_lignes: edited.length,
        statut: "Confirmé & Archivé"
      }, "📦 Archivage Fichier Hotix");
      HSE_STATE.hotixStaged = null;
      renderCurrentHseTab();
      notify("✅ Import Hotix HNG validé et archivé avec succès !");
    } catch (e) {
      alert("Format JSON de prévisualisation invalide : " + e.message);
    }
  };

  window.__hseSaveManualHotix = async function (ev) {
    ev.preventDefault();
    const f = ev.target;
    const db = getDb();
    ensureCollections(db);
    const gran = f.granularity.value;
    const per = f.periode.value.trim();
    if (db["SE Hotix Rapport"].some(x => x.granularity === gran && x.periode === per)) {
      alert(`⚠️ Doublon refusé : La période ${gran} "${per}" est déjà enregistrée.`);
      return;
    }
    const heb = round2(f.heb.value);
    const rest = round2(f.rest.value);
    const oth = round2(f.oth.value);
    const tax = round2(f.tax.value);
    const occ = parseInt(f.occ.value || 0, 10);
    const cap = Math.max(1, parseInt(f.cap.value || 45, 10));
    const cash = round2(f.cash.value);
    const cib = round2(f.cib.value);
    const trf = round2(f.trf.value);
    const chq = round2(f.chq.value);
    const totHt = round2(heb + rest + oth);
    const totTtc = round2(totHt + tax);
    const totCol = round2(cash + cib + trf + chq);

    const rec = {
      name: `HTX-${gran.slice(0, 3)}-${per}`,
      granularity: gran,
      periode: per,
      ca_hebergement_ht: heb,
      ca_restaurant_ht: rest,
      autres_services_ht: oth,
      total_ca_ht: totHt,
      taxes_tva: tax,
      total_ttc: totTtc,
      chambres_occupees: occ,
      capacite: cap,
      taux_occupation: round2((occ / cap) * 100),
      enc_especes: cash,
      enc_cib: cib,
      enc_virement: trf,
      enc_cheque: chq,
      total_encaisse: totCol,
      reste_a_encaisser: round2(totTtc - totCol),
      fichier_archive: "Saisie Manuelle Vérifiée"
    };
    await persistRecord("SE Hotix Rapport", rec, "➕ Saisie Rapport Hotix");
    HSE_STATE.hotixGran = gran;
    renderCurrentHseTab();
    notify("✅ Rapport Hotix enregistré (" + rec.name + ")");
  };

  function renderHotixView() {
    const db = getDb();
    ensureCollections(db);
    const gran = HSE_STATE.hotixGran;
    const allForGran = (db["SE Hotix Rapport"] || []).filter(r => r.granularity === gran);
    const rows = applyTableFilters(allForGran, "periode", null);
    const sum = fn => round2(rows.reduce((a, r) => a + Number(fn(r) || 0), 0));
    const cols = [
      { key: "name", label: "Réf." },
      { key: "periode", label: "Période" },
      { key: "granularity", label: "Type" },
      { key: "ca_hebergement_ht", label: "Hébergement HT", money: true },
      { key: "ca_restaurant_ht", label: "Restaurant HT", money: true },
      { key: "autres_services_ht", label: "Autres HT", money: true },
      { key: "total_ca_ht", label: "Total CA HT", money: true },
      { key: "taux_occupation", label: "TO %" },
      { key: "total_encaisse", label: "Encaissé Réel", money: true },
      { key: "reste_a_encaisser", label: "Écart / Reste", money: true }
    ];

    return `
      <div class="alerts-panel" style="border-left:4px solid #d97706;">
        <b>🏨 Passerelle Financière Hotix HNG :</b> Hotix HNG demeure le système opérationnel de réservation. HSE ERP importe et sépare strictement les rapports <b>Journaliers (DAILY)</b>, <b>Mensuels (MONTHLY)</b> et <b>Annuels (ANNUAL)</b> sans jamais cumuler le mensuel/annuel dans le journalier, tout en distinguant le chiffre d'affaires des encaissements réels.
      </div>

      <div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap;">
        ${[["DAILY", "📅 Rapports Journaliers (DAILY)"], ["MONTHLY", "📆 Rapports Mensuels (MONTHLY)"], ["ANNUAL", "📊 Rapports Annuels (ANNUAL)"]].map(([g, lbl]) => `
          <button type="button" class="btn ${gran === g ? "btn-gold" : ""}" onclick="window.__hseSetFilter('hotixGran','${g}')">${lbl}</button>
        `).join("")}
      </div>

      <div class="kpi-grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));">
        <div class="kpi-card" style="border-top-color:#2563eb"><div class="kpi-label">CA Total HT (${gran})</div><div class="kpi-val">${fmtMoney(sum(r => r.total_ca_ht))}</div></div>
        <div class="kpi-card" style="border-top-color:#16a34a"><div class="kpi-label">Encaissements Réels</div><div class="kpi-val">${fmtMoney(sum(r => r.total_encaisse))}</div></div>
        <div class="kpi-card" style="border-top-color:#dc2626"><div class="kpi-label">Reste à Encaisser / Différé</div><div class="kpi-val">${fmtMoney(sum(r => r.reste_a_encaisser))}</div></div>
        <div class="kpi-card" style="border-top-color:#7c3aed"><div class="kpi-label">Périodes (${gran})</div><div class="kpi-val">${rows.length}</div></div>
      </div>

      ${canWrite() ? `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:14px;margin-bottom:16px;">
        <div class="table-card" style="padding:14px;">
          <h4 style="margin:0 0 10px;color:#0f172a;">📂 Import Fichier Hotix (Excel .xlsx/.xls, .csv, .pdf)</h4>
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <select id="hotixGranSelect" style="padding:7px;border:1px solid #cbd5e1;border-radius:6px;">
              <option value="DAILY" ${gran === "DAILY" ? "selected" : ""}>DAILY (Journalier)</option>
              <option value="MONTHLY" ${gran === "MONTHLY" ? "selected" : ""}>MONTHLY (Mensuel)</option>
              <option value="ANNUAL" ${gran === "ANNUAL" ? "selected" : ""}>ANNUAL (Annuel)</option>
            </select>
            <input type="file" accept=".xlsx,.xls,.csv,.pdf" onchange="window.__hseStageHotixFile(this)" style="font-size:12px;">
          </div>
          ${HSE_STATE.hotixStaged ? `
            <div style="margin-top:10px;background:#fffbeb;border:1px solid #fcd34d;padding:10px;border-radius:6px;">
              <div style="font-size:12px;font-weight:700;margin-bottom:6px;">Prévisualisation & Correction manuelle (${esc(HSE_STATE.hotixStaged.filename)}) :</div>
              <textarea id="hotixStagedJson" rows="6" style="width:100%;font-family:monospace;font-size:11.5px;">${esc(JSON.stringify(HSE_STATE.hotixStaged.rows, null, 2))}</textarea>
              <div style="margin-top:8px;display:flex;gap:8px;">
                <button type="button" class="btn btn-gold" onclick="window.__hseConfirmHotixStaged()">✅ Confirmer & Archiver</button>
                <button type="button" class="btn" onclick="window.__hseSetFilter('hotixStaged', null)">Annuler</button>
              </div>
            </div>
          ` : ""}
        </div>

        <div class="table-card" style="padding:14px;">
          <h4 style="margin:0 0 10px;color:#0f172a;">✍️ Saisie Manuelle Rapport Hotix</h4>
          <form onsubmit="window.__hseSaveManualHotix(event)" style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;font-size:12px;">
            <label>Type<br><select name="granularity" style="width:100%;padding:5px;"><option value="${gran}">${gran}</option><option value="DAILY">DAILY</option><option value="MONTHLY">MONTHLY</option><option value="ANNUAL">ANNUAL</option></select></label>
            <label>Période<br><input name="periode" value="${gran === "DAILY" ? todayISO() : (gran === "MONTHLY" ? monthISO() : todayISO().slice(0, 4))}" required style="width:100%;padding:5px;"></label>
            <label>Héberg. HT<br><input type="number" step="0.01" name="heb" value="0" required style="width:100%;padding:5px;"></label>
            <label>Restaur. HT<br><input type="number" step="0.01" name="rest" value="0" style="width:100%;padding:5px;"></label>
            <label>Autres HT<br><input type="number" step="0.01" name="oth" value="0" style="width:100%;padding:5px;"></label>
            <label>TVA & Taxes<br><input type="number" step="0.01" name="tax" value="0" style="width:100%;padding:5px;"></label>
            <label>Ch. Occupées<br><input type="number" name="occ" value="0" style="width:100%;padding:5px;"></label>
            <label>Capacité<br><input type="number" name="cap" value="45" style="width:100%;padding:5px;"></label>
            <label>Enc. Espèces<br><input type="number" step="0.01" name="cash" value="0" style="width:100%;padding:5px;"></label>
            <label>Enc. CIB/TPE<br><input type="number" step="0.01" name="cib" value="0" style="width:100%;padding:5px;"></label>
            <label>Enc. Virement<br><input type="number" step="0.01" name="trf" value="0" style="width:100%;padding:5px;"></label>
            <label>Enc. Chèque<br><input type="number" step="0.01" name="chq" value="0" style="width:100%;padding:5px;"></label>
            <div style="grid-column:span 3;"><button type="submit" class="btn btn-primary" style="width:100%;">+ Enregistrer Rapport Hotix</button></div>
          </form>
        </div>
      </div>
      ` : ""}

      <div class="table-card">
        ${renderFilterAndExportBar("HSE_Hotix_" + gran, "Rapports Hotix HNG (" + gran + ")", cols, rows, "periode", null)}
        <table class="frappe-list">
          <thead><tr>${cols.map(c => `<th>${esc(c.label)}</th>`).join("")}</tr></thead>
          <tbody>
            ${rows.map(r => `<tr>
              <td><b>${esc(r.name)}</b></td>
              <td>${esc(r.periode)}</td>
              <td><span class="pill gray">${esc(r.granularity)}</span></td>
              <td>${fmtMoney(r.ca_hebergement_ht)}</td>
              <td>${fmtMoney(r.ca_restaurant_ht)}</td>
              <td>${fmtMoney(r.autres_services_ht)}</td>
              <td><b>${fmtMoney(r.total_ca_ht)}</b></td>
              <td>${esc(r.taux_occupation)} %</td>
              <td style="color:#15803d;font-weight:700;">${fmtMoney(r.total_encaisse)}</td>
              <td style="color:${r.reste_a_encaisser > 0 ? "#dc2626" : "#15803d"};font-weight:700;">${fmtMoney(r.reste_a_encaisser)}</td>
            </tr>`).join("") || `<tr><td colspan="10" style="text-align:center;padding:20px;color:#64748b;">Aucun rapport Hotix (${gran}) enregistré.</td></tr>`}
          </tbody>
        </table>
      </div>
    `;
  }

  // ============================================================================
  // 2. SCAN OCR, MULTI-PAIEMENTS PARTIELS & 15+ CATÉGORIES DE CHARGES
  // ============================================================================
  window.__hseScanOcrFile = function (inputEl) {
    const file = inputEl.files && inputEl.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = e => {
      const txt = new TextDecoder("latin1").decode(e.target.result);
      const nifM = txt.match(/\b(\d{15})\b/);
      const dtM = txt.match(/\b(202\d[-/]\d{2}[-/]\d{2})\b/);
      const amtM = txt.match(/(?:total|ttc|montant)[^\d]{0,18}([\d\s]+[.,]\d{2})/i);
      if (nifM) document.getElementById("ocrNif").value = nifM[1];
      if (dtM) document.getElementById("ocrDate").value = dtM[1].replace(/\//g, "-");
      if (amtM) document.getElementById("ocrHt").value = round2(amtM[1].replace(/\s/g, "").replace(",", "."));
      document.getElementById("ocrFilename").value = file.name;
      notify("📷 Extraction OCR effectuée depuis " + file.name + " — vérifiez et validez.");
    };
    reader.readAsArrayBuffer(file);
  };

  window.__hseSaveOcrExpense = async function (ev) {
    ev.preventDefault();
    const f = ev.target;
    const ht = round2(f.ht.value);
    const tvaR = round2(f.tva.value);
    const tva = round2((ht * tvaR) / 100);
    const ttc = round2(ht + tva);
    const rec = {
      name: "CHG-2026-" + String(Date.now()).slice(-5),
      date_charge: f.date_charge.value,
      nature: f.categorie.value,
      fournisseur: f.fournisseur.value + (f.nif.value ? " (NIF: " + f.nif.value + ")" : ""),
      description: f.description.value + (f.piece_jointe.value ? " [Pièce: " + f.piece_jointe.value + "]" : ""),
      montant_ht: ht,
      taux_tva: tvaR,
      montant_tva: tva,
      montant_ttc: ttc,
      mode_paiement: f.mode.value,
      piece_jointe: f.piece_jointe.value || ""
    };
    await persistRecord("SE Charge et Depense", rec, "📷 Saisie Charge / Scan OCR");
    renderCurrentHseTab();
    notify("✅ Charge enregistrée avec pièce justificative : " + rec.name);
  };

  window.__hseAddMultiPayment = async function (ev) {
    ev.preventDefault();
    const f = ev.target;
    const db = getDb();
    const type = f.target_type.value;
    const docName = f.doc_name.value;
    const amt = round2(f.montant.value);
    const mode = f.mode.value;
    const dt = f.date_reg.value;
    const ref = f.ref_piece.value;

    if (type === "CLIENT") {
      const inv = (db["SE Facture Client"] || []).find(x => x.name === docName);
      if (!inv) { alert("Facture client introuvable."); return; }
      const enc = {
        name: "ENC-2026-" + String(Date.now()).slice(-5),
        date_encaissement: dt,
        client: inv.client,
        facture_liee: inv.name,
        montant: amt,
        mode_paiement: mode,
        compte_destination: mode === "Espèces" ? "Caisse Principale Hôtel" : "CPA Bab El Oued — Compte Courant",
        ref_paiement: ref || ("REG-" + mode),
        statut: "Validé"
      };
      await persistRecord("SE Encaissement", enc, "💳 Règlement Partiel / Multi-Paiement Client");
    } else {
      const ff = (db["SE Facture Fournisseur"] || []).find(x => x.name === docName);
      if (!ff) { alert("Facture fournisseur introuvable."); return; }
      const dec = {
        name: "DEC-2026-" + String(Date.now()).slice(-5),
        date_decaissement: dt,
        beneficiaire: ff.fournisseur,
        facture_liee: ff.name,
        montant: amt,
        mode_paiement: mode,
        compte_source: mode === "Espèces" ? "Caisse Principale Hôtel" : "CPA Bab El Oued — Compte Courant",
        ref_paiement: ref || ("REG-" + mode),
        statut: "Validé"
      };
      await persistRecord("SE Decaissement", dec, "💳 Règlement Partiel / Multi-Paiement Fournisseur");
    }
    if (mode === "Chèque") {
      await persistRecord("SE Registre Cheque", {
        name: "CHQ-" + String(Date.now()).slice(-5),
        numero_cheque: ref || ("CHQ-" + Date.now().toString().slice(-4)),
        sens: type === "CLIENT" ? "Entrant (Client)" : "Sortant (Fournisseur)",
        banque: "CPA / Banque Tiers",
        tiers: docName,
        montant: amt,
        date_emission: dt,
        date_echeance: dt,
        facture_liee: docName,
        statut: type === "CLIENT" ? "Reçu (Received)" : "Émis (Issued)"
      }, "✉️ Enregistrement Chèque Lié");
    }
    renderCurrentHseTab();
    notify("✅ Paiement partiel / multi-mode imputé sur " + docName);
  };

  window.__hseSaveCategory = async function (ev) {
    ev.preventDefault();
    const f = ev.target;
    await persistRecord("SE Categorie Depense", {
      name: "CAT-" + f.code.value.toUpperCase().replace(/\s+/g, "_"),
      code: f.code.value.toUpperCase(),
      libelle: f.libelle.value,
      compte_scf: f.scf.value,
      statut: "Active"
    }, "➕ Catégorie Dépense");
    renderCurrentHseTab();
    notify("✅ Catégorie ajoutée.");
  };

  window.__hseToggleCategory = async function (catName) {
    const db = getDb();
    const c = (db["SE Categorie Depense"] || []).find(x => x.name === catName);
    if (!c) return;
    c.statut = c.statut === "Active" ? "Désactivée" : "Active";
    await persistRecord("SE Categorie Depense", c, "🔄 Activation/Désactivation Catégorie (Historique Préservé)");
    renderCurrentHseTab();
  };

  function renderOcrExpensesView() {
    const db = getDb();
    ensureCollections(db);
    const cats = db["SE Categorie Depense"] || [];
    const activeCats = cats.filter(c => c.statut === "Active");
    const openClientInvs = (db["SE Facture Client"] || []).filter(f => Number(f.reste_a_encaisser || 0) > 0.01);
    const openSupInvs = (db["SE Facture Fournisseur"] || []).filter(f => Number(f.reste_a_payer || 0) > 0.01);
    const charges = db["SE Charge et Depense"] || [];

    const byCat = {};
    charges.forEach(ch => {
      const k = ch.nature || "Autres";
      byCat[k] = round2((byCat[k] || 0) + Number(ch.montant_ttc || ch.montant_ht || 0));
    });
    const catSummaryRows = Object.entries(byCat).map(([k, v]) => ({ categorie: k, total_ttc: v }));
    const cols = [
      { key: "code", label: "Code" },
      { key: "libelle", label: "Catégorie de Charge" },
      { key: "compte_scf", label: "Compte SCF" },
      { key: "statut", label: "Statut" }
    ];

    return `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(350px,1fr));gap:14px;margin-bottom:16px;">
        <div class="table-card" style="padding:14px;">
          <h4 style="margin:0 0 10px;color:#0f172a;">📷 Scan OCR Facture / Reçu & Pièce Justificative</h4>
          <input type="file" accept=".pdf,.png,.jpg,.jpeg" onchange="window.__hseScanOcrFile(this)" style="margin-bottom:8px;font-size:12px;">
          <form onsubmit="window.__hseSaveOcrExpense(event)" style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;font-size:12px;">
            <label>Date<br><input type="date" id="ocrDate" name="date_charge" value="${todayISO()}" required style="width:100%;padding:5px;"></label>
            <label>Catégorie<br><select name="categorie" style="width:100%;padding:5px;">${activeCats.map(c => `<option value="${esc(c.libelle)}">${esc(c.libelle)} (${esc(c.compte_scf)})</option>`).join("")}</select></label>
            <label>Fournisseur<br><input name="fournisseur" required placeholder="SONELGAZ, SEAAL..." style="width:100%;padding:5px;"></label>
            <label>NIF Détecté<br><input id="ocrNif" name="nif" placeholder="NIF" style="width:100%;padding:5px;"></label>
            <label>Montant HT<br><input type="number" step="0.01" id="ocrHt" name="ht" required style="width:100%;padding:5px;"></label>
            <label>TVA %<br><input type="number" step="0.01" name="tva" value="19" style="width:100%;padding:5px;"></label>
            <label>Mode Paiement<br><select name="mode" style="width:100%;padding:5px;"><option>Virement</option><option>Espèces</option><option>Chèque</option><option>Carte CIB / TPE</option></select></label>
            <label>Pièce Archivée<br><input id="ocrFilename" name="piece_jointe" readonly placeholder="Fichier scanné" style="width:100%;padding:5px;background:#f8fafc;"></label>
            <label style="grid-column:span 2;">Désignation<br><input name="description" required placeholder="Vérification manuelle OCR..." style="width:100%;padding:5px;"></label>
            <div style="grid-column:span 2;"><button type="submit" class="btn btn-gold" style="width:100%;">+ Valider & Enregistrer Charge</button></div>
          </form>
        </div>

        <div class="table-card" style="padding:14px;">
          <h4 style="margin:0 0 10px;color:#0f172a;">💳 Règlements Multiples & Partiels sur Facture</h4>
          <form onsubmit="window.__hseAddMultiPayment(event)" style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;font-size:12px;">
            <label>Type Facture<br><select name="target_type" onchange="document.getElementById('mpClientDocs').style.display=this.value==='CLIENT'?'block':'none';document.getElementById('mpSupDocs').style.display=this.value==='SUPPLIER'?'block':'none';" style="width:100%;padding:5px;"><option value="CLIENT">Facture Client</option><option value="SUPPLIER">Facture Fournisseur</option></select></label>
            <label>N° Document (Solde ouvert)<br>
              <input list="mpDocsList" name="doc_name" required placeholder="Ex: FAC-2026-00001" style="width:100%;padding:5px;">
              <datalist id="mpDocsList">
                ${openClientInvs.map(f => `<option value="${esc(f.name)}">Client ${esc(f.client)} — Reste: ${fmtMoney(f.reste_a_encaisser)}</option>`).join("")}
                ${openSupInvs.map(f => `<option value="${esc(f.name)}">Fourn. ${esc(f.fournisseur)} — Reste: ${fmtMoney(f.reste_a_payer)}</option>`).join("")}
              </datalist>
            </label>
            <label>Montant Versé (DZD)<br><input type="number" step="0.01" min="0.01" name="montant" required style="width:100%;padding:5px;"></label>
            <label>Mode de Paiement<br><select name="mode" style="width:100%;padding:5px;"><option value="Espèces">Espèces</option><option value="Chèque">Chèque</option><option value="Virement">Virement Bancaire</option><option value="TPE">Carte CIB / TPE</option></select></label>
            <label>Date Règlement<br><input type="date" name="date_reg" value="${todayISO()}" required style="width:100%;padding:5px;"></label>
            <label>N° Chèque / Réf. Virement / Bon<br><input name="ref_piece" placeholder="Réf. justificatif" style="width:100%;padding:5px;"></label>
            <div id="mpClientDocs" style="grid-column:span 2;font-size:11px;color:#475569;">Factures clients ouvertes : <b>${openClientInvs.length}</b></div>
            <div id="mpSupDocs" style="display:none;grid-column:span 2;font-size:11px;color:#475569;">Factures fournisseurs ouvertes : <b>${openSupInvs.length}</b></div>
            <div style="grid-column:span 2;"><button type="submit" class="btn btn-primary" style="width:100%;">💳 Imputer ce Règlement Partiel / Multiple</button></div>
          </form>

          <hr style="border:none;border-top:1px solid #e2e8f0;margin:12px 0;">
          <h4 style="margin:0 0 8px;color:#0f172a;">➕ Ajouter une Catégorie de Dépenses</h4>
          <form onsubmit="window.__hseSaveCategory(event)" style="display:flex;gap:6px;flex-wrap:wrap;">
            <input name="code" required placeholder="CODE" style="width:90px;padding:5px;font-size:12px;">
            <input name="libelle" required placeholder="Libellé catégorie" style="flex:1;padding:5px;font-size:12px;">
            <input name="scf" value="628000" required placeholder="SCF" style="width:80px;padding:5px;font-size:12px;">
            <button type="submit" class="btn btn-gold">+ Ajouter</button>
          </form>
        </div>
      </div>

      <div class="table-card" style="margin-bottom:16px;">
        <div class="table-toolbar"><b>📊 Analyse Cumulée des Charges par Catégorie (${catSummaryRows.length} actives)</b></div>
        <table class="frappe-list">
          <thead><tr><th>Catégorie</th><th>Cumul TTC</th></tr></thead>
          <tbody>${catSummaryRows.map(r => `<tr><td><b>${esc(r.categorie)}</b></td><td>${fmtMoney(r.total_ttc)}</td></tr>`).join("") || `<tr><td colspan="2" style="padding:14px;text-align:center;">Aucune charge enregistrée.</td></tr>`}</tbody>
        </table>
      </div>

      <div class="table-card">
        ${renderFilterAndExportBar("HSE_Categories_Charges", "Référentiel des Catégories de Charges", cols, cats, null, "statut")}
        <table class="frappe-list">
          <thead><tr><th>Code</th><th>Libellé</th><th>Compte SCF</th><th>Statut</th><th>Action</th></tr></thead>
          <tbody>
            ${cats.map(c => `<tr>
              <td><b>${esc(c.code)}</b></td>
              <td>${esc(c.libelle)}</td>
              <td>${esc(c.compte_scf)}</td>
              <td><span class="pill ${c.statut === "Active" ? "green" : "red"}">${esc(c.statut)}</span></td>
              <td>${canWrite() ? `<button class="btn" style="padding:3px 8px;font-size:11px;" onclick="window.__hseToggleCategory('${esc(c.name)}')">${c.statut === "Active" ? "Désactiver" : "Réactiver"}</button>` : "—"}</td>
            </tr>`).join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  // ============================================================================
  // 3. CONVENTIONS HÔTEL (A. HÉBERGEMENT + B. SERVICES + CA PARTENAIRE)
  // ============================================================================
  window.__hseSaveAccomConv = async function (ev) {
    ev.preventDefault();
    const f = ev.target;
    await persistRecord("SE Convention Hebergement", {
      name: f.contrat.value.trim(),
      partenaire: f.partenaire.value.trim(),
      debut: f.debut.value,
      fin: f.fin.value,
      tarifs_chambres: `SGL-STD: ${f.sgl.value} DZD | DBL-STD: ${f.dbl.value} DZD | SDL: ${f.sdl.value} DZD`,
      conditions: f.conditions.value,
      modalites_paiement: f.modalites.value,
      statut: "Actif"
    }, "🤝 Convention Hébergement");
    renderCurrentHseTab();
    notify("✅ Convention d'hébergement enregistrée.");
  };

  window.__hseSaveServiceConv = async function (ev) {
    ev.preventDefault();
    const f = ev.target;
    await persistRecord("SE Convention Service", {
      name: f.contrat.value.trim(),
      partenaire: f.partenaire.value.trim(),
      libelle_service: f.libelle.value.trim(),
      tarif_conventionne: round2(f.tarif.value),
      debut: f.debut.value,
      fin: f.fin.value,
      conditions: f.conditions.value,
      statut: "Actif"
    }, "🤝 Convention Service");
    renderCurrentHseTab();
    notify("✅ Convention de service enregistrée.");
  };

  function renderConventionsView() {
    const db = getDb();
    ensureCollections(db);
    const acc = db["SE Convention Hebergement"] || [];
    const srv = db["SE Convention Service"] || [];
    const invs = db["SE Facture Client"] || [];

    const partnersSet = new Set([...acc.map(a => a.partenaire), ...srv.map(s => s.partenaire)]);
    const partnerRows = Array.from(partnersSet).map(p => {
      const pInvs = invs.filter(i => String(i.client || "").toLowerCase().includes(String(p || "").toLowerCase()));
      return {
        partenaire: p,
        nb_heb: acc.filter(a => a.partenaire === p).length,
        nb_srv: srv.filter(s => s.partenaire === p).length,
        facture_ht: round2(pInvs.reduce((s, x) => s + Number(x.montant_ht || 0), 0)),
        facture_ttc: round2(pInvs.reduce((s, x) => s + Number(x.montant_ttc || 0), 0)),
        encaisse: round2(pInvs.reduce((s, x) => s + Number(x.montant_encaisse || 0), 0))
      };
    });
    const cols = [
      { key: "partenaire", label: "Société / Agence Partenaire" },
      { key: "nb_heb", label: "Conv. Hébergement" },
      { key: "nb_srv", label: "Conv. Services" },
      { key: "facture_ht", label: "CA Facturé HT", money: true },
      { key: "facture_ttc", label: "CA Facturé TTC", money: true },
      { key: "encaisse", label: "Total Encaissé", money: true }
    ];

    return `
      ${canWrite() ? `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(350px,1fr));gap:14px;margin-bottom:16px;">
        <div class="table-card" style="padding:14px;">
          <h4 style="margin:0 0 10px;color:#0f172a;">🏨 A. Nouvelle Convention d'Hébergement</h4>
          <form onsubmit="window.__hseSaveAccomConv(event)" style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;font-size:12px;">
            <label>Société / Agence<br><input name="partenaire" required placeholder="SONATRACH, AIR ALGÉRIE..." style="width:100%;padding:5px;"></label>
            <label>N° Contrat<br><input name="contrat" value="CONV-HEB-2026-${acc.length + 1}" required style="width:100%;padding:5px;"></label>
            <label>Date Début<br><input type="date" name="debut" value="${todayISO()}" required style="width:100%;padding:5px;"></label>
            <label>Date Fin<br><input type="date" name="fin" value="2026-12-31" required style="width:100%;padding:5px;"></label>
            <label>Tarif SGL-STD<br><input type="number" name="sgl" value="10500" style="width:100%;padding:5px;"></label>
            <label>Tarif DBL-STD<br><input type="number" name="dbl" value="13500" style="width:100%;padding:5px;"></label>
            <label>Tarif Suite SDL<br><input type="number" name="sdl" value="22000" style="width:100%;padding:5px;"></label>
            <label>Délai Paiement<br><input name="modalites" value="30 jours fin de mois" style="width:100%;padding:5px;"></label>
            <label style="grid-column:span 2;">Conditions applicables<br><input name="conditions" value="Petit-déjeuner inclus, hors taxe séjour 500 DZD" style="width:100%;padding:5px;"></label>
            <div style="grid-column:span 2;"><button type="submit" class="btn btn-gold" style="width:100%;">+ Enregistrer Convention Hébergement</button></div>
          </form>
        </div>

        <div class="table-card" style="padding:14px;">
          <h4 style="margin:0 0 10px;color:#0f172a;">🍽️ B. Nouvelle Convention de Services</h4>
          <form onsubmit="window.__hseSaveServiceConv(event)" style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;font-size:12px;">
            <label>Société / Agence<br><input name="partenaire" required placeholder="Entreprise / Organisme" style="width:100%;padding:5px;"></label>
            <label>N° Contrat<br><input name="contrat" value="CONV-SRV-2026-${srv.length + 1}" required style="width:100%;padding:5px;"></label>
            <label>Libellé Prestation<br><input name="libelle" required placeholder="Location Salle Séminaire / Restauration" style="width:100%;padding:5px;"></label>
            <label>Tarif Conventionné (DZD)<br><input type="number" step="0.01" name="tarif" required style="width:100%;padding:5px;"></label>
            <label>Début Validité<br><input type="date" name="debut" value="${todayISO()}" required style="width:100%;padding:5px;"></label>
            <label>Fin Validité<br><input type="date" name="fin" value="2026-12-31" required style="width:100%;padding:5px;"></label>
            <label style="grid-column:span 2;">Conditions<br><input name="conditions" placeholder="Minimum 20 participants..." style="width:100%;padding:5px;"></label>
            <div style="grid-column:span 2;"><button type="submit" class="btn btn-primary" style="width:100%;">+ Enregistrer Convention Service</button></div>
          </form>
        </div>
      </div>
      ` : ""}

      <div class="table-card" style="margin-bottom:16px;">
        ${renderFilterAndExportBar("HSE_Conventions_CA", "Suivi Chiffre d'Affaires Conventions", cols, partnerRows, null, null)}
        <table class="frappe-list">
          <thead><tr>${cols.map(c => `<th>${esc(c.label)}</th>`).join("")}</tr></thead>
          <tbody>
            ${partnerRows.map(r => `<tr>
              <td><b>${esc(r.partenaire)}</b></td>
              <td>${r.nb_heb}</td>
              <td>${r.nb_srv}</td>
              <td>${fmtMoney(r.facture_ht)}</td>
              <td><b>${fmtMoney(r.facture_ttc)}</b></td>
              <td style="color:#15803d;font-weight:700;">${fmtMoney(r.encaisse)}</td>
            </tr>`).join("") || `<tr><td colspan="6" style="padding:18px;text-align:center;color:#64748b;">Aucune convention enregistrée.</td></tr>`}
          </tbody>
        </table>
      </div>

      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(350px,1fr));gap:14px;">
        <div class="table-card">
          <div class="table-toolbar"><b>🏨 Conventions Hébergement (${acc.length})</b></div>
          <table class="frappe-list"><thead><tr><th>Contrat</th><th>Partenaire</th><th>Tarifs</th><th>Validité</th></tr></thead>
          <tbody>${acc.map(a => `<tr><td><b>${esc(a.name)}</b></td><td>${esc(a.partenaire)}</td><td>${esc(a.tarifs_chambres)}</td><td>${esc(a.debut)} → ${esc(a.fin)}</td></tr>`).join("") || `<tr><td colspan="4" style="padding:14px;text-align:center;">—</td></tr>`}</tbody></table>
        </div>
        <div class="table-card">
          <div class="table-toolbar"><b>🍽️ Conventions Services (${srv.length})</b></div>
          <table class="frappe-list"><thead><tr><th>Contrat</th><th>Partenaire</th><th>Libellé</th><th>Tarif</th></tr></thead>
          <tbody>${srv.map(s => `<tr><td><b>${esc(s.name)}</b></td><td>${esc(s.partenaire)}</td><td>${esc(s.libelle_service)}</td><td><b>${fmtMoney(s.tarif_conventionne)}</b></td></tr>`).join("") || `<tr><td colspan="4" style="padding:14px;text-align:center;">—</td></tr>`}</tbody></table>
        </div>
      </div>
    `;
  }

  // ============================================================================
  // 4. CAISSE CENTRALE & SESSIONS CAISSIERS INDIVIDUELS
  // ============================================================================
  window.__hseOpenCashSession = async function (ev) {
    ev.preventDefault();
    const f = ev.target;
    const u = getActiveUser();
    const openBal = round2(f.solde_ouverture.value);
    await persistRecord("SE Session Caisse", {
      name: "SESS-CAISSE-" + todayISO() + "-" + String(Date.now()).slice(-3),
      date_session: f.date_session.value,
      caissier_id: u.id,
      caissier_nom: u.nom,
      solde_ouverture: openBal,
      solde_theorique: openBal,
      comptage_physique: 0,
      ecart_caisse: 0,
      explication_ecart: "",
      statut: "Ouverte"
    }, "🔓 Ouverture Session Caissier");
    renderCurrentHseTab();
    notify("✅ Session caisse ouverte pour " + u.nom);
  };

  window.__hseRecordCashOp = async function (ev) {
    ev.preventDefault();
    const f = ev.target;
    const db = getDb();
    const u = getActiveUser();
    const openSess = (db["SE Session Caisse"] || []).find(s => s.statut === "Ouverte");
    const type = f.type_op.value;
    const amt = round2(f.montant.value);
    const isIn = type === "Recette Journalière";
    await persistRecord("SE Operation Caisse Centrale", {
      name: "OPC-" + String(Date.now()).slice(-6),
      date_op: f.date_op.value,
      session_liee: openSess ? openSess.name : "HORS-SESSION",
      type_op: type,
      sens: isIn ? "Entrée (+)" : "Sortie (-)",
      montant: amt,
      categorie: f.categorie.value,
      operateur: u.nom,
      piece_justificative: f.justificatif.value
    }, "💵 Opération Caisse Centrale");

    if (openSess) {
      openSess.solde_theorique = round2(Number(openSess.solde_theorique || 0) + (isIn ? amt : -amt));
      await persistRecord("SE Session Caisse", openSess, "🔄 Recalcul Solde Théorique Caisse");
    }
    renderCurrentHseTab();
    notify("✅ Opération de caisse enregistrée (" + fmtMoney(amt) + ")");
  };

  window.__hseCloseCashSession = async function (ev) {
    ev.preventDefault();
    const f = ev.target;
    const db = getDb();
    const openSess = (db["SE Session Caisse"] || []).find(s => s.statut === "Ouverte");
    if (!openSess) return;
    const phys = round2(f.comptage_physique.value);
    const diff = round2(phys - Number(openSess.solde_theorique || 0));
    const expl = f.explication.value.trim();
    if (Math.abs(diff) >= 0.01 && !expl) {
      alert(`⚠️ Écart de caisse détecté (${fmtMoney(diff)}). Une explication justificative est obligatoire avant clôture.`);
      return;
    }
    openSess.comptage_physique = phys;
    openSess.ecart_caisse = diff;
    openSess.explication_ecart = expl || "Conforme sans écart";
    openSess.statut = "Clôturée";
    await persistRecord("SE Session Caisse", openSess, "🔒 Clôture Contradictoire Session Caisse");
    renderCurrentHseTab();
    notify("✅ Session caisse clôturée.");
  };

  function renderCashView() {
    const db = getDb();
    ensureCollections(db);
    const sessions = db["SE Session Caisse"] || [];
    const openSess = sessions.find(s => s.statut === "Ouverte");
    const ops = applyTableFilters(db["SE Operation Caisse Centrale"] || [], "date_op", "type_op");
    const cols = [
      { key: "name", label: "Réf." },
      { key: "date_op", label: "Date" },
      { key: "type_op", label: "Opération" },
      { key: "sens", label: "Sens" },
      { key: "montant", label: "Montant", money: true },
      { key: "categorie", label: "Catégorie" },
      { key: "operateur", label: "Caissier" },
      { key: "piece_justificative", label: "Pièce / Libellé" }
    ];

    return `
      <div class="kpi-grid" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr));">
        <div class="kpi-card" style="border-top-color:#16a34a"><div class="kpi-label">Session Caissier Active</div><div class="kpi-val">${openSess ? esc(openSess.caissier_nom) : "Aucune"}</div></div>
        <div class="kpi-card" style="border-top-color:#2563eb"><div class="kpi-label">Solde Théorique Session</div><div class="kpi-val">${fmtMoney(openSess ? openSess.solde_theorique : 0)}</div></div>
        <div class="kpi-card" style="border-top-color:#d97706"><div class="kpi-label">Opérations Enregistrées</div><div class="kpi-val">${ops.length}</div></div>
      </div>

      ${canWrite() ? `
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(340px,1fr));gap:14px;margin-bottom:16px;">
        <div class="table-card" style="padding:14px;">
          <h4 style="margin:0 0 10px;">🔐 Ouverture / Clôture Session Caissier</h4>
          ${!openSess ? `
            <form onsubmit="window.__hseOpenCashSession(event)" style="display:grid;gap:8px;font-size:12px;">
              <label>Date d'ouverture<br><input type="date" name="date_session" value="${todayISO()}" required style="width:100%;padding:6px;"></label>
              <label>Solde Espèces d'Ouverture (DZD)<br><input type="number" step="0.01" name="solde_ouverture" value="850000" required style="width:100%;padding:6px;"></label>
              <button type="submit" class="btn btn-gold">🔓 Ouvrir ma Session Caisse</button>
            </form>
          ` : `
            <form onsubmit="window.__hseCloseCashSession(event)" style="display:grid;gap:8px;font-size:12px;">
              <div>Session : <b>${esc(openSess.name)}</b> | Théorique : <b>${fmtMoney(openSess.solde_theorique)}</b></div>
              <label>Comptage Physique Réel Espèces (DZD)<br><input type="number" step="0.01" name="comptage_physique" value="${openSess.solde_theorique}" required style="width:100%;padding:6px;"></label>
              <label>Explication d'Écart (obligatoire si écart ≠ 0)<br><input name="explication" placeholder="Justification PV caisse..." style="width:100%;padding:6px;"></label>
              <button type="submit" class="btn" style="background:#dc2626;color:#fff;">🔒 Arrêter & Clôturer la Session</button>
            </form>
          `}
        </div>

        <div class="table-card" style="padding:14px;">
          <h4 style="margin:0 0 10px;">💵 Nouvelle Opération de Caisse Centrale</h4>
          <form onsubmit="window.__hseRecordCashOp(event)" style="display:grid;grid-template-columns:repeat(2,1fr);gap:8px;font-size:12px;">
            <label>Type Opération<br><select name="type_op" style="width:100%;padding:6px;">
              <option>Recette Journalière</option>
              <option>Dépense Espèces</option>
              <option>Versement Banque CPA</option>
              <option>Transfert Caisse → CPA</option>
              <option>Retrait Espèces</option>
            </select></label>
            <label>Date<br><input type="date" name="date_op" value="${todayISO()}" required style="width:100%;padding:6px;"></label>
            <label>Montant (DZD)<br><input type="number" step="0.01" min="0.01" name="montant" required style="width:100%;padding:6px;"></label>
            <label>Catégorie<br><input name="categorie" value="Exploitation Hôtel" required style="width:100%;padding:6px;"></label>
            <label style="grid-column:span 2;">Libellé & Réf. Pièce Justificative<br><input name="justificatif" required placeholder="Bon de caisse / Bordereau versement CPA..." style="width:100%;padding:6px;"></label>
            <div style="grid-column:span 2;"><button type="submit" class="btn btn-primary" style="width:100%;">+ Enregistrer Mouvement Caisse</button></div>
          </form>
        </div>
      </div>
      ` : ""}

      <div class="table-card" style="margin-bottom:16px;">
        ${renderFilterAndExportBar("HSE_Caisse_Centrale", "Journal de Caisse Centrale", cols, ops, "date_op", "type_op")}
        <table class="frappe-list">
          <thead><tr>${cols.map(c => `<th>${esc(c.label)}</th>`).join("")}</tr></thead>
          <tbody>${ops.map(o => `<tr>
            <td><b>${esc(o.name)}</b></td><td>${esc(o.date_op)}</td><td>${esc(o.type_op)}</td>
            <td><span class="pill ${o.sens.includes("+") ? "green" : "orange"}">${esc(o.sens)}</span></td>
            <td><b>${fmtMoney(o.montant)}</b></td><td>${esc(o.categorie)}</td><td>${esc(o.operateur)}</td><td>${esc(o.piece_justificative)}</td>
          </tr>`).join("") || `<tr><td colspan="8" style="padding:18px;text-align:center;">Aucune opération enregistrée.</td></tr>`}</tbody>
        </table>
      </div>

      <div class="table-card">
        <div class="table-toolbar"><b>📜 Historique des Sessions & Écarts par Caissier (${sessions.length})</b></div>
        <table class="frappe-list">
          <thead><tr><th>Session</th><th>Date</th><th>Caissier</th><th>Ouverture</th><th>Théorique</th><th>Physique</th><th>Écart</th><th>Justification</th><th>Statut</th></tr></thead>
          <tbody>${sessions.map(s => `<tr>
            <td><b>${esc(s.name)}</b></td><td>${esc(s.date_session)}</td><td>${esc(s.caissier_nom)}</td>
            <td>${fmtMoney(s.solde_ouverture)}</td><td>${fmtMoney(s.solde_theorique)}</td><td>${fmtMoney(s.comptage_physique)}</td>
            <td style="color:${Math.abs(s.ecart_caisse) > 0.01 ? "#dc2626" : "#15803d"};font-weight:700;">${fmtMoney(s.ecart_caisse)}</td>
            <td>${esc(s.explication_ecart)}</td><td><span class="pill ${s.statut === "Ouverte" ? "orange" : "green"}">${esc(s.statut)}</span></td>
          </tr>`).join("") || `<tr><td colspan="9" style="padding:14px;text-align:center;">—</td></tr>`}</tbody>
        </table>
      </div>
    `;
  }

  // ============================================================================
  // 5. RELEVÉS CPA & RAPPROCHEMENT BANCAIRE INTELLIGENT
  // ============================================================================
  function classifyBankLine(desc, debit, credit) {
    const d = String(desc || "").toLowerCase();
    if (d.includes("tva") && d.includes("comm")) return "TVA sur commission bancaire";
    if (d.includes("comm") || d.includes("agios")) return "Commission bancaire";
    if (d.includes("frais") || d.includes("tenue")) return "Frais bancaires";
    if (d.includes("tpe") || d.includes("cib") || d.includes("monetique")) return "Encaissement TPE / CIB";
    if (d.includes("paie") || d.includes("salaire")) return "Virement Paie";
    if (d.includes("chq") || d.includes("cheque") || d.includes("chèque")) return credit > 0 ? "Remise chèque" : "Paiement chèque";
    if (credit > 0) return "Virement client";
    if (debit > 0) return "Virement fournisseur";
    return "Autre opération";
  }

  window.__hseImportCpaFile = function (inputEl) {
    const file = inputEl.files && inputEl.files[0];
    if (!file) return;
    const ext = file.name.split(".").pop().toLowerCase();
    const reader = new FileReader();
    reader.onload = async e => {
      try {
        let aoa = [];
        if ((ext === "xlsx" || ext === "xls") && typeof window.XLSX !== "undefined") {
          const wb = window.XLSX.read(e.target.result, { type: "array" });
          aoa = window.XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, defval: "" });
        } else {
          const txt = new TextDecoder("utf-8").decode(e.target.result);
          const lines = txt.split(/\r?\n/).filter(l => l.trim());
          const sep = (lines[0] || "").includes(";") ? ";" : ",";
          aoa = lines.map(l => l.split(sep));
        }
        if (aoa.length < 2) { alert("Aucune ligne détectée dans le relevé."); return; }
        const hdr = aoa[0].map(h => String(h || "").toLowerCase());
        const iOp = hdr.findIndex(h => h.includes("date"));
        const iVal = hdr.findIndex(h => h.includes("valeur"));
        const iRef = hdr.findIndex(h => h.includes("ref"));
        const iDesc = hdr.findIndex(h => h.includes("libel") || h.includes("desc"));
        const iDeb = hdr.findIndex(h => h.includes("debit") || h.includes("débit"));
        const iCred = hdr.findIndex(h => h.includes("credit") || h.includes("crédit"));
        const iBal = hdr.findIndex(h => h.includes("solde"));
        const num = v => round2(String(v || "0").replace(/\s/g, "").replace(",", "."));
        let count = 0;
        for (const r of aoa.slice(1)) {
          const deb = iDeb >= 0 ? num(r[iDeb]) : 0;
          const cred = iCred >= 0 ? num(r[iCred]) : 0;
          if (deb <= 0 && cred <= 0) continue;
          const desc = iDesc >= 0 ? String(r[iDesc]) : "Mouvement CPA";
          await persistRecord("SE Releve CPA Ligne", {
            name: "CPA-" + String(Date.now()).slice(-5) + "-" + (++count),
            date_op: (iOp >= 0 && r[iOp]) ? String(r[iOp]).slice(0, 10) : todayISO(),
            date_valeur: (iVal >= 0 && r[iVal]) ? String(r[iVal]).slice(0, 10) : todayISO(),
            reference: iRef >= 0 ? String(r[iRef]) : "",
            libelle: desc,
            debit: deb,
            credit: cred,
            solde_progressif: iBal >= 0 ? num(r[iBal]) : 0,
            classification: classifyBankLine(desc, deb, cred),
            statut_rapprochement: "Non rapproché",
            piece_rapprochee: "",
            ligne_originale: JSON.stringify(r)
          }, "🏛️ Import Relevé Bancaire CPA");
        }
        renderCurrentHseTab();
        notify("✅ Relevé CPA importé (" + count + " transactions conservées intactes, en attente de rapprochement).");
      } catch (err) {
        alert("Erreur import relevé CPA : " + err.message);
      }
    };
    reader.readAsArrayBuffer(file);
  };

  function findCandidateForBankLine(tx, db) {
    const amt = tx.credit > 0 ? Number(tx.credit) : Number(tx.debit);
    if (tx.credit > 0) {
      const enc = (db["SE Encaissement"] || []).find(e => Math.abs(Number(e.montant || 0) - amt) <= 1);
      if (enc) return { ref: enc.name + " (" + (enc.client || "") + ")", score: 92 };
      const fac = (db["SE Facture Client"] || []).find(f => Math.abs(Number(f.reste_a_encaisser || f.montant_ttc || 0) - amt) <= 1);
      if (fac) return { ref: fac.name + " (" + (fac.client || "") + ")", score: 85 };
      const cashDep = (db["SE Operation Caisse Centrale"] || []).find(c => c.type_op.includes("CPA") && Math.abs(Number(c.montant || 0) - amt) <= 1);
      if (cashDep) return { ref: cashDep.name + " (Versement Caisse)", score: 90 };
    } else {
      const dec = (db["SE Decaissement"] || []).find(d => Math.abs(Number(d.montant || 0) - amt) <= 1);
      if (dec) return { ref: dec.name + " (" + (dec.beneficiaire || "") + ")", score: 92 };
      const ff = (db["SE Facture Fournisseur"] || []).find(f => Math.abs(Number(f.reste_a_payer || f.montant_ttc || 0) - amt) <= 1);
      if (ff) return { ref: ff.name + " (" + (ff.fournisseur || "") + ")", score: 84 };
    }
    return null;
  }

  window.__hseConfirmBankMatch = async function (txName, targetRef, statusLabel) {
    const db = getDb();
    const tx = (db["SE Releve CPA Ligne"] || []).find(x => x.name === txName);
    if (!tx) return;
    tx.statut_rapprochement = statusLabel;
    tx.piece_rapprochee = targetRef;
    await persistRecord("SE Releve CPA Ligne", tx, "⚖️ Confirmation Manuelle Rapprochement CPA");
    renderCurrentHseTab();
    notify("✅ Ligne bancaire mise à jour : " + statusLabel);
  };

  function renderCpaReconView() {
    const db = getDb();
    ensureCollections(db);
    const lines = applyTableFilters(db["SE Releve CPA Ligne"] || [], "date_op", "statut_rapprochement");
    const unrec = lines.filter(l => l.statut_rapprochement !== "Rapproché");
    const cols = [
      { key: "date_op", label: "Date Op." },
      { key: "reference", label: "Réf." },
      { key: "libelle", label: "Libellé Relevé CPA" },
      { key: "debit", label: "Débit", money: true },
      { key: "credit", label: "Crédit", money: true },
      { key: "classification", label: "Classification Auto" },
      { key: "statut_rapprochement", label: "Statut" },
      { key: "piece_rapprochee", label: "Pièce Liée" }
    ];

    return `
      <div class="alerts-panel" style="border-left:4px solid #0284c7;">
        <b>🏛️ Banque Courante CPA Bab El Oued (Code 175 — RIB : 004 00175 4000261090 62) :</b> Importez vos relevés CPA (Excel/CSV/PDF). Le moteur suggère les rapprochements mais <b>ne confirme jamais automatiquement</b> une correspondance incertaine. La relation d'emprunt BDL est gérée séparément.
      </div>
      <div class="kpi-grid" style="grid-template-columns:repeat(auto-fit,minmax(210px,1fr));">
        <div class="kpi-card" style="border-top-color:#2563eb"><div class="kpi-label">Lignes Relevé CPA</div><div class="kpi-val">${lines.length}</div></div>
        <div class="kpi-card" style="border-top-color:#dc2626"><div class="kpi-label">Non Rapprochées</div><div class="kpi-val">${unrec.length}</div></div>
        <div class="kpi-card" style="border-top-color:#16a34a"><div class="kpi-label">Rapprochées Confirmées</div><div class="kpi-val">${lines.length - unrec.length}</div></div>
      </div>

      ${canWrite() ? `
      <div class="table-card" style="padding:14px;margin-bottom:16px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;">
        <div><b>📂 Importer un Relevé Bancaire CPA (.xlsx, .xls, .csv, .pdf) :</b></div>
        <input type="file" accept=".xlsx,.xls,.csv,.pdf" onchange="window.__hseImportCpaFile(this)">
      </div>
      ` : ""}

      <div class="table-card">
        ${renderFilterAndExportBar("HSE_Rapprochement_CPA", "Rapprochement Bancaire CPA", cols, lines, "date_op", "statut_rapprochement")}
        <table class="frappe-list">
          <thead><tr>${cols.map(c => `<th>${esc(c.label)}</th>`).join("")}<th>Suggestion & Validation</th></tr></thead>
          <tbody>
            ${lines.map(l => {
              const cand = l.statut_rapprochement === "Rapproché" ? null : findCandidateForBankLine(l, db);
              return `<tr>
                <td>${esc(l.date_op)}</td><td>${esc(l.reference)}</td><td>${esc(l.libelle)}</td>
                <td>${fmtMoney(l.debit)}</td><td>${fmtMoney(l.credit)}</td>
                <td><span class="pill gray">${esc(l.classification)}</span></td>
                <td><span class="pill ${l.statut_rapprochement === "Rapproché" ? "green" : (l.statut_rapprochement === "Non identifié" ? "red" : "orange")}">${esc(l.statut_rapprochement)}</span></td>
                <td>${esc(l.piece_rapprochee || "—")}</td>
                <td>
                  ${canWrite() && l.statut_rapprochement !== "Rapproché" ? `
                    ${cand ? `<button class="btn btn-gold" style="padding:3px 7px;font-size:11px;" onclick="window.__hseConfirmBankMatch('${esc(l.name)}','${esc(cand.ref)}','Rapproché')">✓ Confirmer [${cand.score}%] ${esc(cand.ref)}</button>` : ""}
                    <button class="btn" style="padding:3px 7px;font-size:11px;" onclick="window.__hseConfirmBankMatch('${esc(l.name)}','Pointage Manuel','Rapproché')">Pointer</button>
                    <button class="btn" style="padding:3px 7px;font-size:11px;color:#dc2626;" onclick="window.__hseConfirmBankMatch('${esc(l.name)}','À identifier','Non identifié')">?</button>
                  ` : "✓"}
                </td>
              </tr>`;
            }).join("") || `<tr><td colspan="9" style="padding:18px;text-align:center;">Aucun relevé CPA importé.</td></tr>`}
          </tbody>
        </table>
      </div>
    `;
  }

  // ============================================================================
  // 6. REGISTRE & ÉCHÉANCIER DES CHÈQUES (8 STATUTS)
  // ============================================================================
  window.__hseSaveCheque = async function (ev) {
    ev.preventDefault();
    const f = ev.target;
    const imgFile = f.image_cheque.files && f.image_cheque.files[0];
    await persistRecord("SE Registre Cheque", {
      name: "CHQ-" + f.numero.value.trim(),
      numero_cheque: f.numero.value.trim(),
      sens: f.sens.value,
      banque: f.banque.value.trim(),
      tiers: f.tiers.value.trim(),
      montant: round2(f.montant.value),
      date_emission: f.emission.value,
      date_echeance: f.echeance.value,
      facture_liee: f.facture.value.trim(),
      copie_cheque: imgFile ? imgFile.name : "",
      statut: f.sens.value.includes("Entrant") ? "Reçu (Received)" : "Émis (Issued)"
    }, "✉️ Enregistrement Chèque");
    renderCurrentHseTab();
    notify("✅ Chèque enregistré au registre.");
  };

  window.__hseUpdateChequeStatus = async function (name, newSt) {
    const db = getDb();
    const c = (db["SE Registre Cheque"] || []).find(x => x.name === name);
    if (!c) return;
    c.statut = newSt;
    await persistRecord("SE Registre Cheque", c, "🔄 Statut Chèque → " + newSt);
    renderCurrentHseTab();
  };

  function renderChequesView() {
    const db = getDb();
    ensureCollections(db);
    const rows = applyTableFilters(db["SE Registre Cheque"] || [], "date_echeance", "statut");
    const today = todayISO();
    const alerts = rows.filter(c => !["Encaissé (Cleared)", "Payé (Paid)", "Annulé (Cancelled)"].includes(c.statut) && c.date_echeance && c.date_echeance <= window.addDaysToDateStr(today, 7));
    const cols = [
      { key: "numero_cheque", label: "N° Chèque" },
      { key: "sens", label: "Sens" },
      { key: "banque", label: "Banque" },
      { key: "tiers", label: "Émetteur / Bénéficiaire" },
      { key: "montant", label: "Montant", money: true },
      { key: "date_emission", label: "Émission" },
      { key: "date_echeance", label: "Échéance" },
      { key: "facture_liee", label: "Facture Liée" },
      { key: "statut", label: "Statut" }
    ];

    return `
      ${alerts.length ? `<div class="alerts-panel"><div class="alert-item orange"><b>🔔 ${alerts.length} chèque(s) arrivent à échéance sous 7 jours ou sont en attente d'encaissement !</b></div></div>` : ""}
      ${canWrite() ? `
      <div class="table-card" style="padding:14px;margin-bottom:16px;">
        <h4 style="margin:0 0 10px;">✉️ Enregistrer un Chèque (Entrant Client ou Sortant Fournisseur)</h4>
        <form onsubmit="window.__hseSaveCheque(event)" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:8px;font-size:12px;">
          <label>Sens<br><select name="sens" style="width:100%;padding:5px;"><option>Entrant (Client)</option><option>Sortant (Fournisseur)</option></select></label>
          <label>N° Chèque<br><input name="numero" required style="width:100%;padding:5px;"></label>
          <label>Banque<br><input name="banque" value="CPA" required style="width:100%;padding:5px;"></label>
          <label>Émetteur / Bénéficiaire<br><input name="tiers" required style="width:100%;padding:5px;"></label>
          <label>Montant (DZD)<br><input type="number" step="0.01" name="montant" required style="width:100%;padding:5px;"></label>
          <label>Date Émission<br><input type="date" name="emission" value="${today}" required style="width:100%;padding:5px;"></label>
          <label>Date Échéance<br><input type="date" name="echeance" value="${today}" required style="width:100%;padding:5px;"></label>
          <label>Facture Liée<br><input name="facture" placeholder="FAC-2026-..." style="width:100%;padding:5px;"></label>
          <label>Image / Copie Chèque<br><input type="file" name="image_cheque" accept="image/*,.pdf" style="font-size:11px;"></label>
          <div style="display:flex;align-items:flex-end;"><button type="submit" class="btn btn-gold" style="width:100%;">+ Ajouter Chèque</button></div>
        </form>
      </div>
      ` : ""}

      <div class="table-card">
        ${renderFilterAndExportBar("HSE_Registre_Cheques", "Registre Mensuel des Chèques", cols, rows, "date_echeance", "statut")}
        <table class="frappe-list">
          <thead><tr>${cols.map(c => `<th>${esc(c.label)}</th>`).join("")}<th>Cycle 8 Statuts</th></tr></thead>
          <tbody>${rows.map(r => `<tr>
            <td><b>${esc(r.numero_cheque)}</b></td><td>${esc(r.sens)}</td><td>${esc(r.banque)}</td><td>${esc(r.tiers)}</td>
            <td><b>${fmtMoney(r.montant)}</b></td><td>${esc(r.date_emission)}</td><td>${esc(r.date_echeance)}</td><td>${esc(r.facture_liee || "—")}</td>
            <td><span class="pill ${r.statut.includes("Rejeté") ? "red" : (r.statut.includes("Encaissé") || r.statut.includes("Payé") ? "green" : "orange")}">${esc(r.statut)}</span></td>
            <td>${canWrite() ? `<select onchange="window.__hseUpdateChequeStatus('${esc(r.name)}', this.value)" style="font-size:11px;padding:3px;">
              ${CHEQUE_STATUSES.map(s => `<option value="${esc(s)}" ${s === r.statut ? "selected" : ""}>${esc(s)}</option>`).join("")}
            </select>` : "—"}</td>
          </tr>`).join("") || `<tr><td colspan="10" style="padding:18px;text-align:center;">Aucun chèque enregistré.</td></tr>`}</tbody>
        </table>
      </div>
    `;
  }

  // ============================================================================
  // 7. SIMULATEUR PAIE ALGÉRIE NET ↔ BRUT (BARÈME LÉGAL DATE-EFFECTIVE)
  // ============================================================================
  function calcIrgDz(imposable) {
    const rev = Math.max(0, round2(imposable));
    if (rev <= 30000) return 0;
    const brackets = [[20000, 0], [40000, 0.23], [80000, 0.27], [160000, 0.30], [320000, 0.33], [Infinity, 0.35]];
    let raw = 0, floor = 0;
    for (const [ceil, rate] of brackets) {
      if (rev <= floor) break;
      raw += (Math.min(rev, ceil) - floor) * rate;
      floor = ceil;
    }
    const abat = Math.min(Math.max(raw * 0.40, 1000), 1500);
    let irg = Math.max(0, raw - abat);
    if (rev > 30000 && rev < 35000) irg = Math.max(0, irg * (137 / 51) - (27925 / 8));
    return round2(irg);
  }

  function forwardPayrollDz(base, primesCot, indemImp, indemExo) {
    const assiette = round2(base + primesCot);
    const cnasSal = round2(assiette * 0.09);
    const cnasPat = round2(assiette * 0.26);
    const brut = round2(assiette + indemImp + indemExo);
    const imposable = round2(Math.max(0, assiette - cnasSal + indemImp));
    const irg = calcIrgDz(imposable);
    const net = round2(Math.max(0, brut - cnasSal - irg));
    const coutEmp = round2(brut + cnasPat);
    return { base: round2(base), primesCot, indemImp, indemExo, assiette, brut, cnasSal, imposable, irg, net, cnasPat, coutEmp };
  }

  function solveBaseFromTargetNet(targetNet, primesCot, indemImp, indemExo) {
    let lo = 0, hi = Math.max(targetNet * 2.5, 100000);
    while (forwardPayrollDz(hi, primesCot, indemImp, indemExo).net < targetNet) hi *= 2;
    let best = null;
    for (let i = 0; i < 65; i++) {
      const mid = (lo + hi) / 2;
      best = forwardPayrollDz(mid, primesCot, indemImp, indemExo);
      if (Math.abs(best.net - targetNet) <= 0.01) break;
      if (best.net < targetNet) lo = mid; else hi = mid;
    }
    return best;
  }

  window.__hseRunPayrollCalc = function (ev) {
    ev.preventDefault();
    const f = ev.target;
    const mode = f.mode.value;
    const val = round2(f.montant.value);
    const primes = round2(f.primes.value);
    const indemImp = round2(f.indem_imp.value);
    const indemExo = round2(f.indem_exo.value);
    const res = mode === "NET_TO_GROSS" ? solveBaseFromTargetNet(val, primes, indemImp, indemExo) : forwardPayrollDz(val, primes, indemImp, indemExo);
    window.__lastPayrollSim = res;
    document.getElementById("payrollSimResult").innerHTML = `
      <div class="kpi-grid" style="grid-template-columns:repeat(auto-fit,minmax(170px,1fr));margin-top:12px;">
        <div class="kpi-card"><div class="kpi-label">Salaire de Base</div><div class="kpi-val">${fmtMoney(res.base)}</div></div>
        <div class="kpi-card"><div class="kpi-label">Salaire Brut</div><div class="kpi-val">${fmtMoney(res.brut)}</div></div>
        <div class="kpi-card"><div class="kpi-label">CNAS Salarié (9%)</div><div class="kpi-val">${fmtMoney(res.cnasSal)}</div></div>
        <div class="kpi-card"><div class="kpi-label">IRG Barème LF</div><div class="kpi-val">${fmtMoney(res.irg)}</div></div>
        <div class="kpi-card" style="border-top-color:#16a34a"><div class="kpi-label">Salaire Net à Payer</div><div class="kpi-val">${fmtMoney(res.net)}</div></div>
        <div class="kpi-card" style="border-top-color:#dc2626"><div class="kpi-label">CNAS Employeur (26%)</div><div class="kpi-val">${fmtMoney(res.cnasPat)}</div></div>
        <div class="kpi-card" style="border-top-color:#0f172a"><div class="kpi-label">Coût Total Employeur</div><div class="kpi-val">${fmtMoney(res.coutEmp)}</div></div>
      </div>
    `;
  };

  function renderPayrollCalcView() {
    return `
      <div class="alerts-panel" style="border-left:4px solid #16a34a;">
        <b>🧮 Calculateur Légal Algérien Vérifié (Date d'effet : LF 2022–2026) :</b> Calculez à partir du <b>Salaire Net convenu</b> (résolution numérique exacte sur barème progressif IRG sans formule linéaire inventée) ou du <b>Salaire de Base</b>. CNAS Salarié 9%, CNAS Employeur 26%, Exonération IRG ≤ 30 000 DZD.
      </div>
      <div class="table-card" style="padding:16px;">
        <form onsubmit="window.__hseRunPayrollCalc(event)" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px;font-size:12.5px;">
          <label>Sens du Calcul<br><select name="mode" style="width:100%;padding:7px;"><option value="NET_TO_GROSS">Salaire Net Convenu → Brut & Coût Total</option><option value="BASE_TO_NET">Salaire de Base → Net à Payer</option></select></label>
          <label>Montant Net ou Base (DZD)<br><input type="number" step="0.01" name="montant" value="65000" required style="width:100%;padding:7px;"></label>
          <label>Primes Cotisables (DZD)<br><input type="number" step="0.01" name="primes" value="0" style="width:100%;padding:7px;"></label>
          <label>Indemnités Imposables (Panier/Transp.)<br><input type="number" step="0.01" name="indem_imp" value="0" style="width:100%;padding:7px;"></label>
          <label>Indemnités Exonérées<br><input type="number" step="0.01" name="indem_exo" value="0" style="width:100%;padding:7px;"></label>
          <div style="display:flex;align-items:flex-end;"><button type="submit" class="btn btn-gold" style="width:100%;">⚡ Calculer Détail Légal</button></div>
        </form>
        <div id="payrollSimResult"></div>
      </div>
    `;
  }

  // ============================================================================
  // 8. EMPRUNT BDL (STRICTEMENT INDÉPENDANT DU SOLDE COURANT CPA)
  // ============================================================================
  window.__hseInitBdlLoan = async function (ev) {
    ev.preventDefault();
    const f = ev.target;
    const cap = round2(f.capital.value);
    const n = Math.max(1, parseInt(f.duree.value, 10));
    const rate = Number(f.taux.value || 0);
    const rM = rate / 100 / 12;
    const mens = round2(rM > 0 ? (cap * (rM / (1 - Math.pow(1 + rM, -n)))) : (cap / n));
    let rem = cap;
    const start = new Date(f.date_debut.value + "T12:00:00");
    const echeances = [];
    for (let i = 1; i <= n; i++) {
      const d = new Date(start);
      d.setMonth(d.getMonth() + i);
      const due = d.toISOString().slice(0, 10);
      const inter = round2(rem * rM);
      const princ = i === n ? rem : round2(mens - inter);
      rem = round2(Math.max(0, rem - princ));
      echeances.push({
        no: i,
        echeance: due,
        mensualite: round2(princ + inter),
        capital: princ,
        interets: inter,
        capital_restant: rem,
        statut: due < todayISO() ? "En retard" : "Impayée",
        source_paiement: "—",
        justificatif: ""
      });
    }
    await persistRecord("SE Emprunt BDL", {
      name: f.contrat.value.trim(),
      montant_initial: cap,
      date_debut: f.date_debut.value,
      duree_mois: n,
      taux_annuel: rate,
      mensualite: mens,
      capital_restant: cap,
      echeances: echeances
    }, "🏦 Création Échéancier Emprunt BDL");
    renderCurrentHseTab();
    notify("✅ Échéancier Emprunt BDL généré (indépendant du solde CPA).");
  };

  window.__hsePayBdlInstalment = async function (loanName, no) {
    const db = getDb();
    const loan = (db["SE Emprunt BDL"] || []).find(x => x.name === loanName);
    if (!loan) return;
    const inst = (loan.echeances || []).find(e => e.no === no);
    if (!inst || inst.statut === "Payée") return;
    const choice = prompt(
      `Remboursement Échéance BDL #${no} (${fmtMoney(inst.mensualite)})\nChoisissez UNE SEULE source (anti-double-comptabilisation) :\n1 = Versement Espèces Recettes Hôtel\n2 = Virement Bancaire depuis CPA`,
      "2"
    );
    if (!choice || !["1", "2"].includes(choice.trim())) return;
    const ref = prompt("Référence du reçu BDL / ordre de virement CPA :", "RECU-BDL-" + no) || "";
    const isCash = choice.trim() === "1";
    inst.statut = "Payée";
    inst.source_paiement = isCash ? "1. Versement Espèces Hôtel" : "2. Virement CPA";
    inst.justificatif = ref;
    loan.capital_restant = round2(Math.max(0, Number(loan.capital_restant || 0) - Number(inst.capital || 0)));

    if (isCash) {
      await persistRecord("SE Operation Caisse Centrale", {
        name: "OPC-BDL-" + no + "-" + String(Date.now()).slice(-3),
        date_op: todayISO(),
        session_liee: "BDL",
        type_op: "Remboursement BDL (Versement Espèces)",
        sens: "Sortie (-)",
        montant: inst.mensualite,
        categorie: "Emprunt BDL",
        operateur: getActiveUser().nom,
        piece_justificative: ref
      }, "💵 Versement Espèces Échéance BDL");
    } else {
      await persistRecord("SE Decaissement", {
        name: "DEC-BDL-" + no + "-" + String(Date.now()).slice(-3),
        date_decaissement: todayISO(),
        beneficiaire: "Banque de Développement Local (BDL)",
        montant: inst.mensualite,
        mode_paiement: "Virement",
        compte_source: "CPA Bab El Oued — Compte Courant",
        ref_paiement: ref,
        statut: "Validé"
      }, "🏛️ Virement CPA Échéance BDL");
    }
    await persistRecord("SE Emprunt BDL", loan, "✅ Échéance BDL Payée (#" + no + ")");
    renderCurrentHseTab();
    notify("✅ Échéance BDL #" + no + " réglée sans double comptabilisation.");
  };

  function renderBdlView() {
    const db = getDb();
    ensureCollections(db);
    const loans = db["SE Emprunt BDL"] || [];
    const loan = loans[0] || null;
    const cols = [
      { key: "no", label: "N°" },
      { key: "echeance", label: "Date Échéance" },
      { key: "mensualite", label: "Mensualité", money: true },
      { key: "capital", label: "Part Capital (164)", money: true },
      { key: "interets", label: "Part Intérêts (661)", money: true },
      { key: "capital_restant", label: "Capital Restant", money: true },
      { key: "source_paiement", label: "Source Unique" },
      { key: "statut", label: "Statut" }
    ];

    return `
      <div class="alerts-panel" style="border-left:4px solid #7c3aed;">
        <b>🏦 Gestion Indépendante de l'Emprunt BDL :</b> L'encours BDL est totalement séparé du solde courant CPA. Chaque mensualité payée est imputée <b>soit</b> sur la Caisse Espèces Hôtel, <b>soit</b> par Virement CPA — jamais comptée deux fois en charges.
      </div>
      ${!loan && canWrite() ? `
        <div class="table-card" style="padding:16px;margin-bottom:16px;">
          <h4 style="margin:0 0 10px;">➕ Configurer le Contrat d'Emprunt BDL</h4>
          <form onsubmit="window.__hseInitBdlLoan(event)" style="display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;font-size:12px;">
            <label>Réf. Contrat BDL<br><input name="contrat" value="BDL-HSE-2026-01" required style="width:100%;padding:6px;"></label>
            <label>Capital Emprunté (DZD)<br><input type="number" step="0.01" name="capital" value="50000000" required style="width:100%;padding:6px;"></label>
            <label>Date Début<br><input type="date" name="date_debut" value="2026-01-15" required style="width:100%;padding:6px;"></label>
            <label>Durée (Mois)<br><input type="number" name="duree" value="60" required style="width:100%;padding:6px;"></label>
            <label>Taux Intérêt Annuel (%)<br><input type="number" step="0.01" name="taux" value="6.25" required style="width:100%;padding:6px;"></label>
            <div style="display:flex;align-items:flex-end;"><button type="submit" class="btn btn-gold" style="width:100%;">Générer Échéancier BDL</button></div>
          </form>
        </div>
      ` : ""}
      ${loan ? `
        <div class="kpi-grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));">
          <div class="kpi-card"><div class="kpi-label">Capital Initial BDL</div><div class="kpi-val">${fmtMoney(loan.montant_initial)}</div></div>
          <div class="kpi-card" style="border-top-color:#7c3aed"><div class="kpi-label">Capital Restant Dû BDL</div><div class="kpi-val">${fmtMoney(loan.capital_restant)}</div></div>
          <div class="kpi-card" style="border-top-color:#0284c7"><div class="kpi-label">Mensualité</div><div class="kpi-val">${fmtMoney(loan.mensualite)}</div></div>
          <div class="kpi-card" style="border-top-color:#16a34a"><div class="kpi-label">Échéances Payées</div><div class="kpi-val">${(loan.echeances || []).filter(e => e.statut === "Payée").length} / ${loan.duree_mois}</div></div>
        </div>
        <div class="table-card">
          ${renderFilterAndExportBar("HSE_Echeancier_BDL", "Tableau d'Amortissement Emprunt BDL", cols, loan.echeances || [], "echeance", "statut")}
          <table class="frappe-list">
            <thead><tr>${cols.map(c => `<th>${esc(c.label)}</th>`).join("")}<th>Règlement</th></tr></thead>
            <tbody>${(loan.echeances || []).map(e => `<tr>
              <td><b>#${e.no}</b></td><td>${esc(e.echeance)}</td><td><b>${fmtMoney(e.mensualite)}</b></td>
              <td>${fmtMoney(e.capital)}</td><td>${fmtMoney(e.interets)}</td><td>${fmtMoney(e.capital_restant)}</td>
              <td>${esc(e.source_paiement)}</td>
              <td><span class="pill ${e.statut === "Payée" ? "green" : (e.statut === "En retard" ? "red" : "orange")}">${esc(e.statut)}</span></td>
              <td>${canWrite() && e.statut !== "Payée" ? `<button class="btn btn-gold" style="padding:3px 8px;font-size:11px;" onclick="window.__hsePayBdlInstalment('${esc(loan.name)}', ${e.no})">Rembourser</button>` : esc(e.justificatif || "✓")}</td>
            </tr>`).join("")}</tbody>
          </table>
        </div>
      ` : ""}
    `;
  }

  // ============================================================================
  // 9. COMPTABILITÉ GÉNÉRALE SCF HYBRIDE (6 JOURNAUX, EXTOURNE, CLÔTURE)
  // ============================================================================
  window.__hseGenerateScfProposals = async function () {
    const db = getDb();
    ensureCollections(db);
    const existingRefs = new Set((db["SE Ecriture SCF"] || []).map(e => e.source_ref));
    let added = 0;

    for (const f of (db["SE Facture Client"] || [])) {
      if (existingRefs.has("FC:" + f.name)) continue;
      const ht = round2(f.montant_ht);
      const tva = round2(f.montant_tva);
      const ts = round2(f.taxe_sejour);
      const tim = round2(f.droit_timbre);
      const ttc = round2(ht + tva + ts + tim);
      if (ttc <= 0) continue;
      const lines = [
        { compte: "411000", libelle: "Client " + (f.client || ""), debit: ttc, credit: 0 },
        { compte: f.nature_prestation === "Hébergement" ? "706100" : "706200", libelle: "Vente " + f.name, debit: 0, credit: ht }
      ];
      if (tva > 0) lines.push({ compte: "445700", libelle: "TVA Collectée", debit: 0, credit: tva });
      if (ts > 0) lines.push({ compte: "447200", libelle: "Taxe séjour 4★", debit: 0, credit: ts });
      if (tim > 0) lines.push({ compte: "447100", libelle: "Timbre espèces", debit: 0, credit: tim });
      await persistRecord("SE Ecriture SCF", {
        name: "SCF-VTE-" + f.name,
        journal: "Ventes",
        date_ecriture: f.date_facture || todayISO(),
        periode: (f.date_facture || todayISO()).slice(0, 7),
        libelle: "Facture Client " + f.name,
        source_ref: "FC:" + f.name,
        total_debit: ttc,
        total_credit: ttc,
        lignes: lines,
        statut: "Proposition"
      }, "📘 Proposition SCF Ventes");
      added++;
    }

    for (const ff of (db["SE Facture Fournisseur"] || [])) {
      if (existingRefs.has("FF:" + ff.name)) continue;
      const ht = round2(ff.montant_ht);
      const tva = round2(ff.montant_tva);
      const ttc = round2(ht + tva);
      if (ttc <= 0) continue;
      const lines = [
        { compte: "601100", libelle: "Achat " + ff.name, debit: ht, credit: 0 },
        ...(tva > 0 ? [{ compte: "445600", libelle: "TVA Déductible", debit: tva, credit: 0 }] : []),
        { compte: "401000", libelle: "Fournisseur " + (ff.fournisseur || ""), debit: 0, credit: ttc }
      ];
      await persistRecord("SE Ecriture SCF", {
        name: "SCF-ACH-" + ff.name,
        journal: "Achats",
        date_ecriture: ff.date_facture || todayISO(),
        periode: (ff.date_facture || todayISO()).slice(0, 7),
        libelle: "Facture Fournisseur " + ff.name,
        source_ref: "FF:" + ff.name,
        total_debit: ttc,
        total_credit: ttc,
        lignes: lines,
        statut: "Proposition"
      }, "📘 Proposition SCF Achats");
      added++;
    }

    for (const fp of (db["SE Fiche de Paie Mensuelle"] || [])) {
      if (existingRefs.has("PAIE:" + fp.name)) continue;
      const brut = round2(fp.salaire_brut);
      const cnasPat = round2(fp.charges_patronales_cnas);
      const cnasSal = round2(fp.retenue_cnas);
      const irg = round2(fp.retenue_irg);
      const net = round2(brut - cnasSal - irg);
      const tot = round2(brut + cnasPat);
      if (tot <= 0) continue;
      await persistRecord("SE Ecriture SCF", {
        name: "SCF-PAI-" + fp.name,
        journal: "Paie",
        date_ecriture: (fp.mois || monthISO()) + "-28",
        periode: fp.mois || monthISO(),
        libelle: "Paie " + fp.name,
        source_ref: "PAIE:" + fp.name,
        total_debit: tot,
        total_credit: tot,
        lignes: [
          { compte: "631000", libelle: "Salaire brut", debit: brut, credit: 0 },
          { compte: "635000", libelle: "CNAS Employeur 26%", debit: cnasPat, credit: 0 },
          { compte: "421000", libelle: "Net à payer", debit: 0, credit: net },
          { compte: "431000", libelle: "CNAS à reverser", debit: 0, credit: round2(cnasSal + cnasPat) },
          ...(irg > 0 ? [{ compte: "442000", libelle: "IRG Salaires", debit: 0, credit: irg }] : [])
        ],
        statut: "Proposition"
      }, "📘 Proposition SCF Paie");
      added++;
    }
    renderCurrentHseTab();
    notify(`✅ ${added} nouvelle(s) proposition(s) comptable(s) SCF générée(s) sans doublon.`);
  };

  window.__hsePostScfEntry = async function (name) {
    const db = getDb();
    const e = (db["SE Ecriture SCF"] || []).find(x => x.name === name);
    if (!e) return;
    if (Math.abs(Number(e.total_debit) - Number(e.total_credit)) > 0.01) {
      alert("❌ Règle SCF : Impossible de valider une écriture déséquilibrée !");
      return;
    }
    const locked = (db["SE Periode Comptable"] || []).find(p => p.periode === e.periode && p.statut === "Verrouillée");
    if (locked) {
      alert(`❌ La période comptable ${e.periode} est clôturée/verrouillée.`);
      return;
    }
    e.statut = "Validée";
    await persistRecord("SE Ecriture SCF", e, "✅ Validation Définitive Écriture SCF");
    renderCurrentHseTab();
  };

  window.__hseReverseScfEntry = async function (name) {
    const db = getDb();
    const e = (db["SE Ecriture SCF"] || []).find(x => x.name === name);
    if (!e || e.statut !== "Validée") return;
    const motif = prompt("Motif obligatoire de l'écriture d'extourne (contre-passation SCF) :");
    if (!motif || !motif.trim()) return;
    const revLines = (e.lignes || []).map(l => ({
      compte: l.compte,
      libelle: "EXTOURNE " + l.libelle,
      debit: l.credit,
      credit: l.debit
    }));
    e.statut = "Extournée";
    await persistRecord("SE Ecriture SCF", e, "↩️ Marquage Écriture Extournée");
    await persistRecord("SE Ecriture SCF", {
      name: "EXT-" + e.name,
      journal: e.journal,
      date_ecriture: todayISO(),
      periode: monthISO(),
      libelle: `Extourne de ${e.name} (${motif.trim()})`,
      source_ref: "EXT:" + e.name,
      total_debit: e.total_credit,
      total_credit: e.total_debit,
      lignes: revLines,
      statut: "Validée"
    }, "↩️ Écriture d'Extourne SCF");
    renderCurrentHseTab();
    notify("↩️ Écriture contre-passée par Extourne avec trace d'audit.");
  };

  window.__hseTogglePeriodLock = async function (periode) {
    const db = getDb();
    let p = (db["SE Periode Comptable"] || []).find(x => x.periode === periode);
    if (!p) {
      p = { name: "PER-" + periode, periode, statut: "Verrouillée" };
    } else {
      if (p.statut === "Verrouillée" && !isAdmin()) {
        alert("Seul un Administrateur peut réouvrir une période verrouillée.");
        return;
      }
      p.statut = p.statut === "Verrouillée" ? "Ouverte" : "Verrouillée";
    }
    await persistRecord("SE Periode Comptable", p, "🔐 Clôture / Réouverture Période SCF");
    renderCurrentHseTab();
  };

  function renderScfView() {
    const db = getDb();
    ensureCollections(db);
    const entries = applyTableFilters(db["SE Ecriture SCF"] || [], "date_ecriture", "journal");
    const posted = (db["SE Ecriture SCF"] || []).filter(e => e.statut === "Validée" || e.statut === "Extournée");

    // Compute Trial Balance from posted entries
    const accMap = {};
    (db["SE Plan Comptable SCF"] || []).forEach(a => {
      accMap[a.code] = { code: a.code, intitule: a.intitule, debit: 0, credit: 0 };
    });
    posted.forEach(e => {
      (e.lignes || []).forEach(l => {
        if (!accMap[l.compte]) accMap[l.compte] = { code: l.compte, intitule: "Compte SCF " + l.compte, debit: 0, credit: 0 };
        accMap[l.compte].debit = round2(accMap[l.compte].debit + Number(l.debit || 0));
        accMap[l.compte].credit = round2(accMap[l.compte].credit + Number(l.credit || 0));
      });
    });
    const tbRows = Object.values(accMap).filter(a => a.debit > 0 || a.credit > 0).map(a => ({
      ...a,
      solde_debiteur: a.debit > a.credit ? round2(a.debit - a.credit) : 0,
      solde_crediteur: a.credit > a.debit ? round2(a.credit - a.debit) : 0
    }));
    const totD = round2(tbRows.reduce((s, r) => s + r.debit, 0));
    const totC = round2(tbRows.reduce((s, r) => s + r.credit, 0));

    const curPer = monthISO();
    const perObj = (db["SE Periode Comptable"] || []).find(p => p.periode === curPer);
    const isLocked = perObj && perObj.statut === "Verrouillée";

    const cols = [
      { key: "name", label: "N° Pièce" },
      { key: "journal", label: "Journal" },
      { key: "date_ecriture", label: "Date" },
      { key: "libelle", label: "Libellé" },
      { key: "total_debit", label: "Débit", money: true },
      { key: "total_credit", label: "Crédit", money: true },
      { key: "statut", label: "Statut" }
    ];

    return `
      <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:14px;">
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button class="btn ${HSE_STATE.scfSubTab === "entries" ? "btn-gold" : ""}" onclick="window.__hseSetFilter('scfSubTab','entries')">📒 Journaux & Propositions (6 Journaux)</button>
          <button class="btn ${HSE_STATE.scfSubTab === "balance" ? "btn-gold" : ""}" onclick="window.__hseSetFilter('scfSubTab','balance')">⚖️ Balance Générale & Grand Livre</button>
          <button class="btn ${HSE_STATE.scfSubTab === "accounts" ? "btn-gold" : ""}" onclick="window.__hseSetFilter('scfSubTab','accounts')">📋 Plan Comptable SCF</button>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          ${canWrite() ? `<button class="btn btn-primary" onclick="window.__hseGenerateScfProposals()">⚡ Générer Propositions SCF Automatiques</button>` : ""}
          ${canWrite() ? `<button class="btn" style="border-color:#dc2626;color:#dc2626;" onclick="window.__hseTogglePeriodLock('${curPer}')">${isLocked ? "🔓 Réouvrir Période " + curPer : "🔒 Verrouiller Période " + curPer}</button>` : ""}
        </div>
      </div>

      <div class="kpi-grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr));">
        <div class="kpi-card" style="border-top-color:${Math.abs(totD - totC) < 0.01 ? "#16a34a" : "#dc2626"}"><div class="kpi-label">Équilibre Comptable SCF</div><div class="kpi-val">${Math.abs(totD - totC) < 0.01 ? "ÉQUILIBRÉ" : "ÉCART"}</div></div>
        <div class="kpi-card"><div class="kpi-label">Total Mouvements Débit</div><div class="kpi-val">${fmtMoney(totD)}</div></div>
        <div class="kpi-card"><div class="kpi-label">Total Mouvements Crédit</div><div class="kpi-val">${fmtMoney(totC)}</div></div>
        <div class="kpi-card"><div class="kpi-label">Période ${curPer}</div><div class="kpi-val">${isLocked ? "🔒 Verrouillée" : "🟢 Ouverte"}</div></div>
      </div>

      ${HSE_STATE.scfSubTab === "entries" ? `
        <div class="table-card">
          ${renderFilterAndExportBar("HSE_Journaux_SCF", "Journaux Comptables SCF", cols, entries, "date_ecriture", "journal")}
          <table class="frappe-list">
            <thead><tr>${cols.map(c => `<th>${esc(c.label)}</th>`).join("")}<th>Actions SCF</th></tr></thead>
            <tbody>${entries.map(e => `<tr>
              <td><b>${esc(e.name)}</b></td><td><span class="pill gray">${esc(e.journal)}</span></td><td>${esc(e.date_ecriture)}</td>
              <td>${esc(e.libelle)}</td><td>${fmtMoney(e.total_debit)}</td><td>${fmtMoney(e.total_credit)}</td>
              <td><span class="pill ${e.statut === "Validée" ? "green" : (e.statut === "Extournée" ? "red" : "orange")}">${esc(e.statut)}</span></td>
              <td>
                ${canWrite() && e.statut === "Proposition" ? `<button class="btn btn-gold" style="padding:3px 8px;font-size:11px;" onclick="window.__hsePostScfEntry('${esc(e.name)}')">Valider</button>` : ""}
                ${canWrite() && e.statut === "Validée" ? `<button class="btn" style="padding:3px 8px;font-size:11px;color:#dc2626;" onclick="window.__hseReverseScfEntry('${esc(e.name)}')">Extourner</button>` : ""}
              </td>
            </tr>`).join("") || `<tr><td colspan="8" style="padding:18px;text-align:center;">Cliquez sur "⚡ Générer Propositions SCF Automatiques" pour alimenter les journaux depuis vos factures, achats et fiches de paie.</td></tr>`}</tbody>
          </table>
        </div>
      ` : HSE_STATE.scfSubTab === "balance" ? `
        <div class="table-card">
          ${renderFilterAndExportBar("HSE_Balance_SCF", "Balance Générale des Comptes SCF", [
            { key: "code", label: "Compte SCF" },
            { key: "intitule", label: "Intitulé" },
            { key: "debit", label: "Total Débit", money: true },
            { key: "credit", label: "Total Crédit", money: true },
            { key: "solde_debiteur", label: "Solde Débiteur", money: true },
            { key: "solde_crediteur", label: "Solde Créditeur", money: true }
          ], tbRows, null, null)}
          <table class="frappe-list">
            <thead><tr><th>Compte SCF</th><th>Intitulé</th><th>Total Débit</th><th>Total Crédit</th><th>Solde Débiteur</th><th>Solde Créditeur</th></tr></thead>
            <tbody>${tbRows.map(r => `<tr>
              <td><b>${esc(r.code)}</b></td><td>${esc(r.intitule)}</td>
              <td>${fmtMoney(r.debit)}</td><td>${fmtMoney(r.credit)}</td>
              <td>${fmtMoney(r.solde_debiteur)}</td><td>${fmtMoney(r.solde_crediteur)}</td>
            </tr>`).join("") || `<tr><td colspan="6" style="padding:18px;text-align:center;">Aucune écriture validée dans la balance.</td></tr>`}</tbody>
          </table>
        </div>
      ` : `
        <div class="table-card">
          <div class="table-toolbar"><b>📋 Plan Comptable SCF Hôtel Saint Eugène (${(db["SE Plan Comptable SCF"] || []).length} comptes personnalisables)</b></div>
          <table class="frappe-list">
            <thead><tr><th>Code SCF</th><th>Intitulé du Compte</th><th>Classe SCF</th></tr></thead>
            <tbody>${(db["SE Plan Comptable SCF"] || []).map(a => `<tr><td><b>${esc(a.code)}</b></td><td>${esc(a.intitule)}</td><td>Classe ${esc(a.classe)}</td></tr>`).join("")}</tbody>
          </table>
        </div>
      `}
    `;
  }

  // ============================================================================
  // DISPATCHEUR CENTRAL DES MODULES AJOUTÉS + TRILINGUE FR/AR(RTL)/EN & THÈME
  // ============================================================================
  const TAB_META = {
    hotix: "📥 Import Rapports Financiers Hotix HNG (Journalier / Mensuel / Annuel)",
    ocr_expenses: "📄 Scan OCR, Multi-Paiements Partiels & Catégories de Charges",
    conventions: "🤝 Conventions d'Hébergement & Services — Suivi Partenaires",
    cash: "🏧 Caisse Centrale Hôtel & Sessions Caissiers",
    cpa_recon: "🏛️ Relevés Bancaires CPA & Rapprochement Intelligent",
    cheques: "✉️ Registre & Échéancier des Chèques (8 Statuts)",
    payroll_calc: "🧮 Simulateur Légal Paie Algérie (Net ↔ Brut CNAS / IRG)",
    bdl: "🏦 Emprunt BDL (Indépendant du Solde Courant CPA)",
    scf: "📘 Comptabilité Générale SCF Hybride, Balance & Clôture"
  };

  function renderCurrentHseTab() {
    const main = document.getElementById("mainContent");
    if (!main) return;
    const t = HSE_STATE.tab;
    let html = "";
    if (t === "hotix") html = renderHotixView();
    else if (t === "ocr_expenses") html = renderOcrExpensesView();
    else if (t === "conventions") html = renderConventionsView();
    else if (t === "cash") html = renderCashView();
    else if (t === "cpa_recon") html = renderCpaReconView();
    else if (t === "cheques") html = renderChequesView();
    else if (t === "payroll_calc") html = renderPayrollCalcView();
    else if (t === "bdl") html = renderBdlView();
    else if (t === "scf") html = renderScfView();
    main.innerHTML = html;
  }

  window.showHseModule = function (tabName) {
    if (typeof window.toggleMobileSidebar === "function") window.toggleMobileSidebar(false);
    HSE_STATE.tab = tabName || "hotix";
    HSE_STATE.search = "";
    HSE_STATE.catFilter = "";
    const vt = document.getElementById("viewTitle");
    if (vt) vt.textContent = TAB_META[HSE_STATE.tab] || "HSE ERP";
    if (typeof window.renderSidebar === "function") {
      try { window.renderSidebar("hse_" + HSE_STATE.tab); } catch (e) {}
    }
    renderCurrentHseTab();
  };

  // Langue FR / AR (RTL) / EN & Mode Sombre discrets sans altérer le design original
  window.__hseSetLang = function (lang) {
    HSE_STATE.lang = lang;
    localStorage.setItem("se_hse_lang", lang);
    document.documentElement.lang = lang;
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    const badge = document.querySelector(".badge-scf");
    if (badge) {
      badge.textContent = lang === "ar" ? "معايير المحاسبة المالية الجزائرية • د.ج" : (lang === "en" ? "Algerian SCF Standards • DZD" : "Normes SCF Algérie • DZD");
    }
  };

  window.__hseToggleDark = function () {
    HSE_STATE.dark = !HSE_STATE.dark;
    localStorage.setItem("se_hse_dark", HSE_STATE.dark ? "1" : "0");
    let st = document.getElementById("hseDarkOverride");
    if (HSE_STATE.dark) {
      if (!st) {
        st = document.createElement("style");
        st.id = "hseDarkOverride";
        st.textContent = `
          :root { --bg:#0b1120 !important; --card:#131c31 !important; --text:#f1f5f9 !important; --muted:#94a3b8 !important; --border:#2c3b59 !important; }
          .topbar, .table-card, .chart-box, .alerts-panel, .kpi-card { background:#131c31 !important; color:#f1f5f9 !important; border-color:#2c3b59 !important; }
          .topbar-title, .kpi-val, h3, h4 { color:#f8fafc !important; }
          input, select, textarea { background:#0f172a !important; color:#f8fafc !important; border-color:#334155 !important; }
        `;
        document.head.appendChild(st);
      }
    } else if (st) {
      st.remove();
    }
  };

  document.addEventListener("DOMContentLoaded", () => {
    const titleWrap = document.querySelector(".topbar-title");
    if (titleWrap && !document.getElementById("hseLangThemeControls")) {
      const span = document.createElement("span");
      span.id = "hseLangThemeControls";
      span.style.cssText = "display:inline-flex;align-items:center;gap:4px;";
      span.innerHTML = `
        <select onchange="window.__hseSetLang(this.value)" title="Langue Interface (FR / AR / EN)" style="font-size:11px;padding:2px 5px;border-radius:999px;border:1px solid #cbd5e1;font-weight:700;cursor:pointer;">
          <option value="fr" ${HSE_STATE.lang === "fr" ? "selected" : ""}>FR</option>
          <option value="ar" ${HSE_STATE.lang === "ar" ? "selected" : ""}>عربي</option>
          <option value="en" ${HSE_STATE.lang === "en" ? "selected" : ""}>EN</option>
        </select>
        <button type="button" onclick="window.__hseToggleDark()" title="Thème Clair / Sombre" style="font-size:11px;padding:2px 7px;border-radius:999px;border:1px solid #cbd5e1;background:#fff;cursor:pointer;">◐</button>
      `;
      titleWrap.appendChild(span);
    }
    if (HSE_STATE.lang !== "fr") window.__hseSetLang(HSE_STATE.lang);
    if (HSE_STATE.dark) { HSE_STATE.dark = false; window.__hseToggleDark(); }
  });
})();
