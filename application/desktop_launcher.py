# -*- coding: utf-8 -*-
"""
Desktop application shell & launcher for HSE ERP on Windows.
Opens the application in dedicated Edge/Chrome App Mode window (zero address bar, native
desktop look) with a compact Tkinter control console for status, data folder access, and clean shutdown.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import threading
import webbrowser
from http.server import ThreadingHTTPServer

from application import APP_NAME, APP_ORGANIZATION, APP_VERSION
from application.config import load_config


def open_app_window(url: str) -> None:
    """Launch Microsoft Edge or Chrome in dedicated native `--app=` window mode if available."""
    candidates = [
        shutil.which("msedge"),
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        shutil.which("chrome"),
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    ]
    for exe in candidates:
        if exe and os.path.isfile(exe):
            try:
                subprocess.Popen([exe, f"--app={url}", "--window-size=1440,900"], close_fds=True)
                return
            except Exception:
                pass
    webbrowser.open(url)


def run_desktop_shell(server: ThreadingHTTPServer, url: str) -> None:
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    open_app_window(url)

    try:
        import tkinter as tk
        from tkinter import messagebox

        cfg = load_config()
        root = tk.Tk()
        root.title(f"{APP_NAME} v{APP_VERSION} — {APP_ORGANIZATION}")
        root.geometry("460x230")
        root.resizable(False, False)
        root.configure(bg="#0f172a")

        ico_path = cfg.resource_root / "assets" / "hse_erp.ico"
        if ico_path.exists():
            try:
                root.iconbitmap(str(ico_path))
            except Exception:
                pass

        tk.Label(root, text="HÔTEL SAINT EUGÈNE 4★ — HSE ERP", fg="#f8fafc", bg="#0f172a", font=("Segoe UI", 13, "bold")).pack(pady=(16, 4))
        tk.Label(root, text=f"Moteur Financier & Comptable SCF Actif ({url})", fg="#94a3b8", bg="#0f172a", font=("Segoe UI", 9)).pack(pady=(0, 6))
        tk.Label(root, text=f"Données SQLite : {cfg.db_path}", fg="#64748b", bg="#0f172a", font=("Segoe UI", 8), wraplength=420).pack(pady=(0, 14))

        btn_frame = tk.Frame(root, bg="#0f172a")
        btn_frame.pack(pady=6)

        tk.Button(
            btn_frame,
            text="Ouvrir HSE ERP",
            command=lambda: open_app_window(url),
            bg="#b45309",
            fg="#ffffff",
            font=("Segoe UI", 9, "bold"),
            padx=14,
            pady=6,
            relief="flat",
        ).pack(side="left", padx=6)

        tk.Button(
            btn_frame,
            text="Dossier Données",
            command=lambda: os.startfile(str(cfg.runtime_dir)) if hasattr(os, "startfile") else None,
            bg="#1e293b",
            fg="#e2e8f0",
            font=("Segoe UI", 9),
            padx=12,
            pady=6,
            relief="flat",
        ).pack(side="left", padx=6)

        def _on_quit() -> None:
            if messagebox.askokcancel("Quitter HSE ERP", "Arrêter le moteur local HSE ERP ? Vos données SQLite sont sauvegardées."):
                server.shutdown()
                root.destroy()

        tk.Button(
            btn_frame,
            text="Arrêter",
            command=_on_quit,
            bg="#991b1b",
            fg="#ffffff",
            font=("Segoe UI", 9),
            padx=12,
            pady=6,
            relief="flat",
        ).pack(side="left", padx=6)

        root.protocol("WM_DELETE_WINDOW", _on_quit)
        root.mainloop()
    except Exception:
        # Headless fallback if display is unavailable
        t.join()
