# -*- coding: utf-8 -*-
"""
Primary entry point for HSE ERP (Hôtel Saint Eugène).
Supports:
  - Desktop GUI launch (default for Windows EXE `HSE_ERP.exe`)
  - Headless HTTP service (`--headless [--port 8765]`)
  - Built-in non-destructive self-test (`--self-test`) for clean-environment EXE verification
"""
from __future__ import annotations

import argparse
import io
import json
import sys
import threading
import urllib.request
from pathlib import Path

# Guard against None streams in PyInstaller --windowed GUI builds
if sys.stdout is None:
    sys.stdout = io.StringIO()
if sys.stderr is None:
    sys.stderr = io.StringIO()

# Ensure project root is importable when run directly via `python application/main.py`
ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from application.desktop_launcher import run_desktop_shell
from application.server import create_http_server


def _run_self_test(port: int | None) -> int:
    srv, url = create_http_server("127.0.0.1", port)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    try:
        with urllib.request.urlopen(f"{url}/api/health", timeout=10) as resp:
            health = json.loads(resp.read().decode("utf-8"))
        with urllib.request.urlopen(f"{url}/api/auth/bootstrap-status", timeout=10) as resp:
            boot = json.loads(resp.read().decode("utf-8"))
        with urllib.request.urlopen(f"{url}/", timeout=10) as resp:
            html = resp.read().decode("utf-8")
        assert health.get("status") == "ok" and health.get("app") == "HSE ERP"
        assert "HOTEL SAINT EUGENE" in boot.get("hotel", {}).get("raison_sociale", "")
        assert ("Saint Eugène ERP" in html) or ("HSE ERP" in html)
        print(json.dumps({"self_test": "PASSED", "url": url, "health": health, "needs_bootstrap": boot["needs_bootstrap"]}))
        return 0
    finally:
        srv.shutdown()
        srv.server_close()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="HSE ERP — Hôtel Saint Eugène")
    parser.add_argument("--headless", action="store_true", help="Run HTTP backend without opening desktop GUI")
    parser.add_argument("--self-test", action="store_true", help="Verify server startup, SQLite migration, and UI asset serving, then exit")
    parser.add_argument("--host", default=None, help="Bind host (default 127.0.0.1)")
    parser.add_argument("--port", type=int, default=None, help="Bind port (default 8765)")
    args = parser.parse_args(argv)

    if args.self_test:
        return _run_self_test(args.port)

    srv, url = create_http_server(args.host, args.port)
    if args.headless:
        print(f"HSE ERP active on {url} (Press Ctrl+C to stop)")
        try:
            srv.serve_forever()
        except KeyboardInterrupt:
            srv.shutdown()
        return 0

    run_desktop_shell(srv, url)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
