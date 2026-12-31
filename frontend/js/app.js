/* -*- coding: utf-8 -*-
 * HSE ERP — Main Single-Page Application Controller
 * Coordinates Theme (Light/Dark), Languages (FR / AR RTL / EN),
 * First-Run Secure Admin Bootstrap, Authentication, RBAC checks, and Routing.
 */
(function () {
  "use strict";

  const VIEW_TITLES = {
    dashboard: "nav_dashboard",
    hotix: "nav_hotix",
    cash: "nav_cash",
    invoices: "nav_invoices",
    expenses: "nav_expenses",
    banking: "nav_banking",
    cheques: "nav_cheques",
    bdl: "nav_bdl",
    conventions: "nav_conventions",
    hr: "nav_hr",
    accounting: "nav_accounting",
    security: "nav_security",
  };

  const HSEApp = {
    user: null,
    hotel: {},
    permSet: new Set(),
    currentView: "dashboard",

    initTheme() {
      const saved = localStorage.getItem("hse_erp_theme") || "light";
      document.documentElement.setAttribute("data-theme", saved);
    },

    toggleTheme() {
      const cur = document.documentElement.getAttribute("data-theme") || "light";
      const next = cur === "dark" ? "light" : "dark";
      document.documentElement.setAttribute("data-theme", next);
      localStorage.setItem("hse_erp_theme", next);
    },

    can(module, action) {
      if (!this.user) return false;
      if (this.user.role === "ADMINISTRATEUR") return true;
      return this.permSet.has(module + ":" + action);
    },

    setSessionContext(mePayload) {
      this.user = mePayload.user || null;
      this.hotel = mePayload.hotel || {};
      this.permSet = new Set();
      (mePayload.permissions || []).forEach((p) => {
        if (Number(p.allowed) === 1) {
          this.permSet.add(p.module + ":" + p.action);
        }
      });

      document.getElementById("current-user-name").textContent =
        this.user ? this.user.full_name || this.user.username : "-";
      document.getElementById("current-user-role").textContent =
        this.user ? this.user.role : "-";
      document.getElementById("today-badge").textContent =
        "📅 " + window.HSEI18n.todayISO();
      if (this.hotel.raison_sociale) {
        document.getElementById("hotel-meta-line").textContent =
          this.hotel.raison_sociale +
          " (" +
          (this.hotel.forme_juridique || "SARL") +
          ") — NIF : " +
          (this.hotel.nif || "001416099002973");
      }
    },

    async showAuthScreen() {
      document.getElementById("erp-shell").classList.add("hidden");
      document.getElementById("auth-screen").classList.remove("hidden");
      const boot = await window.HSEApi.get("/api/auth/bootstrap-status");
      this.hotel = boot.hotel || {};
      const bootForm = document.getElementById("bootstrap-form");
      const loginForm = document.getElementById("login-form");
      if (boot.needs_bootstrap) {
        bootForm.classList.remove("hidden");
        loginForm.classList.add("hidden");
      } else {
        bootForm.classList.add("hidden");
        loginForm.classList.remove("hidden");
      }
    },

    async enterShell() {
      const me = await window.HSEApi.get("/api/auth/me");
      this.setSessionContext(me);
      document.getElementById("auth-screen").classList.add("hidden");
      document.getElementById("erp-shell").classList.remove("hidden");
      await this.navigate(this.currentView || "dashboard");
    },

    async navigate(view) {
      this.currentView = view;
      document.querySelectorAll("#main-nav .nav-item").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.view === view);
      });
      const titleKey = VIEW_TITLES[view] || "nav_dashboard";
      document.getElementById("view-title").textContent = window.HSEI18n.t(titleKey);

      const container = document.getElementById("view-container");
      container.innerHTML = '<div class="muted">Chargement du module...</div>';
      try {
        const Ops = window.HSEViewsOperations;
        const Fin = window.HSEViewsFinanceAdmin;
        if (view === "dashboard") await Ops.renderDashboard(container);
        else if (view === "hotix") await Ops.renderHotix(container);
        else if (view === "cash") await Ops.renderCash(container);
        else if (view === "invoices") await Ops.renderInvoices(container);
        else if (view === "expenses") await Ops.renderExpenses(container);
        else if (view === "banking") await Fin.renderBanking(container);
        else if (view === "cheques") await Fin.renderCheques(container);
        else if (view === "bdl") await Fin.renderBdl(container);
        else if (view === "conventions") await Fin.renderConventions(container);
        else if (view === "hr") await Fin.renderHr(container);
        else if (view === "accounting") await Fin.renderAccounting(container);
        else if (view === "security") await Fin.renderSecurity(container);
      } catch (err) {
        container.innerHTML =
          '<div class="alert alert-danger">' +
          window.HSEApi.escapeHtml(err.message || "Accès refusé ou erreur module.") +
          "</div>";
      }
    },

    async boot() {
      this.initTheme();
      await window.HSEI18n.load(window.HSEI18n.lang);

      // Theme buttons
      document.getElementById("theme-toggle-btn").addEventListener("click", () => this.toggleTheme());
      document.getElementById("auth-theme-btn").addEventListener("click", () => this.toggleTheme());

      // Sidebar toggle
      document.getElementById("sidebar-toggle-btn").addEventListener("click", () => {
        document.getElementById("sidebar").classList.toggle("collapsed");
      });

      // Language buttons
      document.querySelectorAll(".lang-btn").forEach((btn) => {
        btn.addEventListener("click", async () => {
          await window.HSEI18n.load(btn.dataset.lang);
          if (this.user) {
            await this.navigate(this.currentView);
          }
        });
      });

      // Navigation clicks
      document.querySelectorAll("#main-nav .nav-item").forEach((btn) => {
        btn.addEventListener("click", () => this.navigate(btn.dataset.view));
      });

      // Bootstrap form
      document.getElementById("bootstrap-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = Object.fromEntries(new FormData(e.target).entries());
        const sess = await window.HSEApi.post("/api/auth/setup-admin", fd);
        window.HSEApi.setToken(sess.token);
        e.target.reset();
        window.HSEApi.toast("Compte Administrateur initialisé avec succès.", "success");
        await this.enterShell();
      });

      // Login form
      document.getElementById("login-form").addEventListener("submit", async (e) => {
        e.preventDefault();
        const fd = Object.fromEntries(new FormData(e.target).entries());
        const sess = await window.HSEApi.post("/api/auth/login", fd);
        window.HSEApi.setToken(sess.token);
        e.target.reset();
        await this.enterShell();
      });

      // Logout
      document.getElementById("logout-btn").addEventListener("click", async () => {
        try {
          await window.HSEApi.post("/api/auth/logout", {});
        } catch (_e) {}
        window.HSEApi.setToken("");
        this.user = null;
        await this.showAuthScreen();
      });

      window.addEventListener("hse:unauthorized", () => {
        this.user = null;
        this.showAuthScreen();
      });

      // Restore active session if token valid
      if (window.HSEApi.getToken()) {
        try {
          await this.enterShell();
          return;
        } catch (_e) {
          window.HSEApi.setToken("");
        }
      }
      await this.showAuthScreen();
    },
  };

  window.HSEApp = HSEApp;
  document.addEventListener("DOMContentLoaded", () => HSEApp.boot());
})();
