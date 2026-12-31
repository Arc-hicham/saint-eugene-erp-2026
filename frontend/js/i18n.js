/* -*- coding: utf-8 -*-
 * HSE ERP — Trilingual Localization (FR / AR RTL / EN) & Algerian DZD Formatting
 */
(function () {
  "use strict";

  const HSEI18n = {
    lang: localStorage.getItem("hse_erp_lang") || "fr",
    rtl: false,
    strings: {},

    async load(lang) {
      const chosen = ["fr", "ar", "en"].includes(lang) ? lang : "fr";
      const res = await window.HSEApi.get("/api/i18n/" + chosen);
      this.lang = res.lang || chosen;
      this.rtl = Boolean(res.rtl);
      this.strings = res.strings || {};
      localStorage.setItem("hse_erp_lang", this.lang);

      document.documentElement.lang = this.lang;
      document.documentElement.dir = this.rtl ? "rtl" : "ltr";
      this.applyDomTranslations();
      document.querySelectorAll(".lang-btn").forEach((btn) => {
        btn.classList.toggle("active", btn.dataset.lang === this.lang);
      });
    },

    t(key, fallback) {
      return this.strings[key] || fallback || key;
    },

    applyDomTranslations() {
      document.querySelectorAll("[data-i18n]").forEach((el) => {
        const key = el.getAttribute("data-i18n");
        if (this.strings[key]) {
          el.textContent = this.strings[key];
        }
      });
    },

    formatDZD(amount) {
      const n = Number(amount || 0);
      const locale = this.lang === "en" ? "en-US" : "fr-DZ";
      return (
        n.toLocaleString(locale, {
          minimumFractionDigits: 2,
          maximumFractionDigits: 2,
        }) + " DA"
      );
    },

    todayISO() {
      const now = new Date();
      const y = now.getFullYear();
      const m = String(now.getMonth() + 1).padStart(2, "0");
      const d = String(now.getDate()).padStart(2, "0");
      return y + "-" + m + "-" + d;
    },

    currentMonthISO() {
      return this.todayISO().slice(0, 7);
    },
  };

  window.HSEI18n = HSEI18n;
})();
