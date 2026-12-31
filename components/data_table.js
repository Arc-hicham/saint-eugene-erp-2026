/* -*- coding: utf-8 -*-
 * HSE ERP — Reusable Enterprise DataTable Component
 * Supports Date Filter, Category/Status Filter, Search, Sorting, Pagination,
 * Detail Modal, Print, CSV Export, Excel (.xlsx) Export, and PDF (.pdf) Export.
 */
(function () {
  "use strict";

  function renderDataTable(container, options) {
    const rows = Array.isArray(options.rows) ? options.rows.slice() : [];
    const columns = options.columns || [];
    const dateField = options.dateField || null;
    const categoryField = options.categoryField || null;
    const exportDataset = options.exportDataset || null;
    const exportExtraParams = options.exportExtraParams || {};
    const pageSize = options.pageSize || 15;
    const rowActions = options.rowActions || [];

    const state = {
      search: "",
      dateFrom: "",
      dateTo: "",
      category: "",
      sortKey: options.defaultSortKey || (columns[0] ? columns[0].key : ""),
      sortAsc: options.defaultSortAsc !== undefined ? options.defaultSortAsc : false,
      page: 1,
    };

    const categories = [];
    if (categoryField) {
      const seen = new Set();
      rows.forEach((r) => {
        const v = r[categoryField];
        if (v && !seen.has(v)) {
          seen.add(v);
          categories.push(v);
        }
      });
    }

    container.innerHTML = "";
    const toolbar = document.createElement("div");
    toolbar.className = "dt-toolbar";

    const filtersBox = document.createElement("div");
    filtersBox.className = "dt-filters";

    const searchInput = document.createElement("input");
    searchInput.type = "search";
    searchInput.placeholder = window.HSEI18n.t("search_placeholder", "Rechercher...");
    searchInput.addEventListener("input", () => {
      state.search = searchInput.value.trim().toLowerCase();
      state.page = 1;
      drawBody();
    });
    filtersBox.appendChild(searchInput);

    if (dateField) {
      const fromIn = document.createElement("input");
      fromIn.type = "date";
      fromIn.title = window.HSEI18n.t("filter_from", "Du");
      fromIn.addEventListener("change", () => {
        state.dateFrom = fromIn.value;
        state.page = 1;
        drawBody();
      });
      const toIn = document.createElement("input");
      toIn.type = "date";
      toIn.title = window.HSEI18n.t("filter_to", "Au");
      toIn.addEventListener("change", () => {
        state.dateTo = toIn.value;
        state.page = 1;
        drawBody();
      });
      filtersBox.appendChild(fromIn);
      filtersBox.appendChild(toIn);
    }

    if (categoryField && categories.length > 0) {
      const catSel = document.createElement("select");
      const allOpt = document.createElement("option");
      allOpt.value = "";
      allOpt.textContent = "Toutes catégories / statuts";
      catSel.appendChild(allOpt);
      categories.forEach((c) => {
        const o = document.createElement("option");
        o.value = c;
        o.textContent = c;
        catSel.appendChild(o);
      });
      catSel.addEventListener("change", () => {
        state.category = catSel.value;
        state.page = 1;
        drawBody();
      });
      filtersBox.appendChild(catSel);
    }

    const actionsBox = document.createElement("div");
    actionsBox.className = "dt-actions";

    const printBtn = document.createElement("button");
    printBtn.type = "button";
    printBtn.className = "btn btn-sm";
    printBtn.textContent = "🖨 " + window.HSEI18n.t("btn_print", "Imprimer");
    printBtn.addEventListener("click", () => window.print());
    actionsBox.appendChild(printBtn);

    if (exportDataset) {
      [
        { fmt: "csv", label: "CSV" },
        { fmt: "xlsx", label: "Excel (.xlsx)" },
        { fmt: "pdf", label: "PDF" },
      ].forEach((ex) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "btn btn-sm";
        b.textContent = "⬇ " + ex.label;
        b.addEventListener("click", () => {
          const qs = new URLSearchParams({ format: ex.fmt, ...exportExtraParams });
          if (state.dateFrom) qs.set("date_from", state.dateFrom);
          if (state.dateTo) qs.set("date_to", state.dateTo);
          window.HSEApi.download(
            "/api/export/" + exportDataset + "?" + qs.toString(),
            "HSE_ERP_" + exportDataset + "." + ex.fmt
          );
        });
        actionsBox.appendChild(b);
      });
    }

    toolbar.appendChild(filtersBox);
    toolbar.appendChild(actionsBox);
    container.appendChild(toolbar);

    const scrollWrap = document.createElement("div");
    scrollWrap.className = "table-scroll";
    const table = document.createElement("table");
    table.className = "hse-table";
    const thead = document.createElement("thead");
    const headTr = document.createElement("tr");

    columns.forEach((col) => {
      const th = document.createElement("th");
      th.textContent = col.label;
      if (col.numeric || col.currency) th.className = "num";
      th.addEventListener("click", () => {
        if (state.sortKey === col.key) {
          state.sortAsc = !state.sortAsc;
        } else {
          state.sortKey = col.key;
          state.sortAsc = true;
        }
        drawBody();
      });
      headTr.appendChild(th);
    });

    const actionHeader = document.createElement("th");
    actionHeader.textContent = "Actions";
    headTr.appendChild(actionHeader);
    thead.appendChild(headTr);
    table.appendChild(thead);

    const tbody = document.createElement("tbody");
    table.appendChild(tbody);
    scrollWrap.appendChild(table);
    container.appendChild(scrollWrap);

    const pager = document.createElement("div");
    pager.className = "dt-pagination";
    container.appendChild(pager);

    function showRowDetail(row) {
      const dl = document.createElement("div");
      dl.className = "table-scroll";
      let html = '<table class="hse-table"><tbody>';
      Object.keys(row).forEach((k) => {
        const val = typeof row[k] === "object" && row[k] !== null ? JSON.stringify(row[k]) : row[k];
        html +=
          "<tr><th>" +
          window.HSEApi.escapeHtml(k) +
          "</th><td>" +
          window.HSEApi.escapeHtml(val) +
          "</td></tr>";
      });
      html += "</tbody></table>";
      dl.innerHTML = html;
      window.HSEApi.openModal(options.detailTitle || "Fiche Détaillée", dl, [
        { label: "Fermer", onClick: () => window.HSEApi.closeModal() },
      ]);
    }

    function getFilteredRows() {
      return rows
        .filter((r) => {
          if (state.category && String(r[categoryField] || "") !== state.category) return false;
          if (dateField && state.dateFrom && String(r[dateField] || "").slice(0, 10) < state.dateFrom) return false;
          if (dateField && state.dateTo && String(r[dateField] || "").slice(0, 10) > state.dateTo) return false;
          if (state.search) {
            const hay = Object.values(r)
              .map((v) => String(v === null || v === undefined ? "" : v))
              .join(" ")
              .toLowerCase();
            if (!hay.includes(state.search)) return false;
          }
          return true;
        })
        .sort((a, b) => {
          if (!state.sortKey) return 0;
          const va = a[state.sortKey];
          const vb = b[state.sortKey];
          const na = Number(va);
          const nb = Number(vb);
          let cmp = 0;
          if (!Number.isNaN(na) && !Number.isNaN(nb) && va !== "" && vb !== "") {
            cmp = na - nb;
          } else {
            cmp = String(va || "").localeCompare(String(vb || ""));
          }
          return state.sortAsc ? cmp : -cmp;
        });
    }

    function drawBody() {
      const filtered = getFilteredRows();
      const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
      if (state.page > totalPages) state.page = totalPages;
      const start = (state.page - 1) * pageSize;
      const slice = filtered.slice(start, start + pageSize);

      tbody.innerHTML = "";
      if (slice.length === 0) {
        const tr = document.createElement("tr");
        const td = document.createElement("td");
        td.colSpan = columns.length + 1;
        td.className = "muted";
        td.textContent = "Aucun enregistrement correspondant.";
        tr.appendChild(td);
        tbody.appendChild(tr);
      } else {
        slice.forEach((row) => {
          const tr = document.createElement("tr");
          columns.forEach((col) => {
            const td = document.createElement("td");
            if (col.numeric || col.currency) td.className = "num";
            if (col.render) {
              const out = col.render(row);
              if (typeof out === "string") td.innerHTML = out;
              else if (out) td.appendChild(out);
            } else if (col.currency) {
              td.textContent = window.HSEI18n.formatDZD(row[col.key]);
            } else {
              td.textContent = row[col.key] === null || row[col.key] === undefined ? "-" : String(row[col.key]);
            }
            tr.appendChild(td);
          });

          const actTd = document.createElement("td");
          actTd.style.whiteSpace = "nowrap";
          const detailBtn = document.createElement("button");
          detailBtn.type = "button";
          detailBtn.className = "btn btn-sm";
          detailBtn.textContent = "Détail";
          detailBtn.addEventListener("click", () => {
            if (options.onDetail) options.onDetail(row);
            else showRowDetail(row);
          });
          actTd.appendChild(detailBtn);

          rowActions.forEach((ra) => {
            if (ra.when && !ra.when(row)) return;
            const b = document.createElement("button");
            b.type = "button";
            b.className = "btn btn-sm " + (ra.className || "");
            b.style.marginInlineStart = "4px";
            b.textContent = typeof ra.label === "function" ? ra.label(row) : ra.label;
            b.addEventListener("click", () => ra.onClick(row));
            actTd.appendChild(b);
          });
          tr.appendChild(actTd);
          tbody.appendChild(tr);
        });
      }

      pager.innerHTML = "";
      const info = document.createElement("span");
      info.textContent =
        filtered.length + " ligne(s) — Page " + state.page + " / " + totalPages;
      const btnGroup = document.createElement("div");
      btnGroup.className = "lang-group";
      const prev = document.createElement("button");
      prev.type = "button";
      prev.className = "btn btn-sm";
      prev.textContent = "◀";
      prev.disabled = state.page <= 1;
      prev.addEventListener("click", () => {
        if (state.page > 1) {
          state.page--;
          drawBody();
        }
      });
      const next = document.createElement("button");
      next.type = "button";
      next.className = "btn btn-sm";
      next.textContent = "▶";
      next.disabled = state.page >= totalPages;
      next.addEventListener("click", () => {
        if (state.page < totalPages) {
          state.page++;
          drawBody();
        }
      });
      btnGroup.appendChild(prev);
      btnGroup.appendChild(next);
      pager.appendChild(info);
      pager.appendChild(btnGroup);
    }

    drawBody();
  }

  window.HSEDataTable = { render: renderDataTable };
})();
