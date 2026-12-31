/* -*- coding: utf-8 -*-
 * HSE ERP — Authenticated REST API Client, File Readers, Downloads & Modal Helpers
 */
(function () {
  "use strict";

  const TOKEN_KEY = "hse_erp_session_token";

  const HSEApi = {
    getToken() {
      return sessionStorage.getItem(TOKEN_KEY) || "";
    },

    setToken(token) {
      if (token) {
        sessionStorage.setItem(TOKEN_KEY, token);
      } else {
        sessionStorage.removeItem(TOKEN_KEY);
      }
    },

    toast(message, type) {
      const box = document.getElementById("toast-container");
      if (!box) return;
      const el = document.createElement("div");
      el.className = "toast " + (type || "info");
      el.textContent = message;
      box.appendChild(el);
      setTimeout(() => {
        if (el.parentNode) el.parentNode.removeChild(el);
      }, 4200);
    },

    async request(method, path, bodyObj) {
      const headers = { Accept: "application/json" };
      const token = this.getToken();
      if (token) headers.Authorization = "Bearer " + token;
      const opts = { method, headers };
      if (bodyObj !== undefined && bodyObj !== null) {
        headers["Content-Type"] = "application/json";
        opts.body = JSON.stringify(bodyObj);
      }
      const resp = await fetch(path, opts);
      let data = {};
      try {
        data = await resp.json();
      } catch (_e) {
        data = {};
      }
      if (!resp.ok) {
        if (resp.status === 401 && path !== "/api/auth/login" && path !== "/api/auth/me") {
          this.setToken("");
          window.dispatchEvent(new CustomEvent("hse:unauthorized"));
        }
        const errMsg = data.error || ("Erreur HTTP " + resp.status);
        this.toast(errMsg, "error");
        throw new Error(errMsg);
      }
      return data;
    },

    get(path) {
      return this.request("GET", path);
    },

    post(path, payload) {
      return this.request("POST", path, payload || {});
    },

    async download(path, fallbackFilename) {
      const headers = {};
      const token = this.getToken();
      if (token) headers.Authorization = "Bearer " + token;
      const resp = await fetch(path, { method: "GET", headers });
      if (!resp.ok) {
        let msg = "Téléchargement refusé (" + resp.status + ")";
        try {
          const j = await resp.json();
          if (j.error) msg = j.error;
        } catch (_e) {}
        this.toast(msg, "error");
        throw new Error(msg);
      }
      const blob = await resp.blob();
      let filename = fallbackFilename || "HSE_ERP_Export";
      const disp = resp.headers.get("Content-Disposition") || "";
      const match = disp.match(/filename="?([^"]+)"?/i);
      if (match && match[1]) filename = match[1];

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    },

    readFileAsBase64(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("Impossible de lire le fichier local."));
        reader.readAsDataURL(file);
      });
    },

    openModal(title, bodyNodeOrHtml, footerButtons) {
      const backdrop = document.getElementById("modal-backdrop");
      const titleEl = document.getElementById("modal-title");
      const bodyEl = document.getElementById("modal-body");
      const footerEl = document.getElementById("modal-footer");
      titleEl.textContent = title;
      bodyEl.innerHTML = "";
      if (typeof bodyNodeOrHtml === "string") {
        bodyEl.innerHTML = bodyNodeOrHtml;
      } else if (bodyNodeOrHtml) {
        bodyEl.appendChild(bodyNodeOrHtml);
      }
      footerEl.innerHTML = "";
      (footerButtons || []).forEach((b) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "btn " + (b.className || "");
        btn.textContent = b.label;
        btn.addEventListener("click", () => b.onClick && b.onClick());
        footerEl.appendChild(btn);
      });
      backdrop.classList.remove("hidden");
    },

    closeModal() {
      const backdrop = document.getElementById("modal-backdrop");
      if (backdrop) backdrop.classList.add("hidden");
    },

    confirmAction(message, confirmLabel, onConfirm) {
      const msg = message || "Êtes-vous sûr de vouloir supprimer cet élément ? Cette action peut être irréversible.";
      const p = document.createElement("p");
      p.textContent = msg;
      this.openModal("Confirmation Requise", p, [
        { label: "Annuler", className: "", onClick: () => this.closeModal() },
        {
          label: confirmLabel || "Supprimer",
          className: "btn-danger",
          onClick: async () => {
            this.closeModal();
            await onConfirm();
          },
        },
      ]);
    },

    escapeHtml(val) {
      return String(val === null || val === undefined ? "" : val)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
    },
  };

  document.addEventListener("DOMContentLoaded", () => {
    const closeBtn = document.getElementById("modal-close-btn");
    if (closeBtn) closeBtn.addEventListener("click", () => HSEApi.closeModal());
  });

  window.HSEApi = HSEApi;
})();
