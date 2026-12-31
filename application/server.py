# -*- coding: utf-8 -*-
"""
Production threaded HTTP server for HSE ERP.
Serves the exact original Saint Eugène ERP 2026 interface (with `rh_module.js`,
`hse_extensions.js`, `utilisateurs.js`, `/api/state`, `/api/save`, `/api/delete`, `/print`)
AND dispatches all modular SQLite `/api/*` endpoints seamlessly.
"""
from __future__ import annotations

import json
import mimetypes
import socket
import urllib.parse
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import launch_now
from application.config import load_config
from backend.api_router import dispatch_api_request
from database.migrations_runner import initialize_database

STATIC_MIMES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".png": "image/png",
    ".ico": "image/x-icon",
    ".svg": "image/svg+xml",
}


class HSEERPRequestHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt: str, *args) -> None:
        try:
            log_file = load_config().logs_dir / "access.log"
            with log_file.open("a", encoding="utf-8") as fh:
                fh.write(f"{self.address_string()} - {fmt % args}\n")
        except Exception:
            pass

    def _send_security_headers(self, is_api: bool = False) -> None:
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "SAMEORIGIN")
        self.send_header("Referrer-Policy", "same-origin")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self' https://cdn.jsdelivr.net; img-src 'self' data: blob:; "
            "style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; "
            "connect-src 'self' https://script.google.com https://script.googleusercontent.com;",
        )
        if is_api:
            self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")

    def _write_bytes(self, status: int, content_type: str, body: bytes, is_api: bool = False) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self._send_security_headers(is_api=is_api)
        self.end_headers()
        self.wfile.write(body)

    def _serve_static(self, rel_path: str, query_str: str = "") -> None:
        res_root = load_config().resource_root
        clean = urllib.parse.unquote(rel_path).lstrip("/")

        if not clean or clean == "index.html":
            self._write_bytes(200, "text/html; charset=utf-8", launch_now.HTML_INDEX.encode("utf-8"))
            return

        if clean == "print":
            qs = urllib.parse.parse_qs(query_str)
            dt = qs.get("doctype", [""])[0]
            nm = qs.get("name", [""])[0]
            html = launch_now.render_print_html(launch_now.get_db(), dt, nm).encode("utf-8")
            self._write_bytes(200, "text/html; charset=utf-8", html)
            return

        # Resolve root JS/PNG files (`rh_module.js`, `hse_extensions.js`, `utilisateurs.js`, logo) or `assets/`/`frontend/`
        candidates = [
            (res_root / clean).resolve(),
            (res_root / "assets" / clean).resolve(),
            (res_root / "frontend" / clean).resolve(),
        ]
        for target in candidates:
            if str(target).startswith(str(res_root.resolve())) and target.is_file():
                data = target.read_bytes()
                ctype = STATIC_MIMES.get(target.suffix.lower()) or mimetypes.guess_type(str(target))[0] or "application/octet-stream"
                self._write_bytes(200, ctype, data)
                return

        self._write_bytes(404, "text/plain; charset=utf-8", b"Not Found")

    def _handle_legacy_api_post(self, path: str, body: bytes) -> bool:
        if path not in ("/api/save", "/api/delete"):
            return False
        data = json.loads(body.decode("utf-8")) if body else {}
        user_id = data.get("user_id") or self.headers.get("X-User-Id") or "USR-001"
        user_role = data.get("user_role") or self.headers.get("X-User-Role") or "Administrateur"
        user_nom = data.get("user_nom") or self.headers.get("X-User-Name") or "Hicham Bakir"
        db = launch_now.get_db()

        if path == "/api/delete":
            dt = data["doctype"]
            name = data["name"]
            if user_role != "Administrateur":
                launch_now.add_audit_log(db, user_id, user_nom, user_role, "Tentative Suppression Bloquée", dt, name, "Non autorisé", f"Rejeté pour {user_nom}")
                launch_now.save_db(db)
                self._write_bytes(403, "application/json; charset=utf-8", json.dumps({"error": "Seul un Administrateur peut supprimer."}, ensure_ascii=False).encode("utf-8"), is_api=True)
                return True
            rows = db.setdefault(dt, [])
            db[dt] = [r for r in rows if r.get("name") != name]
            launch_now.add_audit_log(db, user_id, user_nom, user_role, "Suppression", dt, name, f"Enregistrement {name}", f"Suppression par {user_nom}")
            launch_now.save_db(db)
            out = {"schemas": launch_now.SCHEMAS, "db": db, "dashboard": launch_now.compute_dashboard_payload(db)}
            self._write_bytes(200, "application/json; charset=utf-8", json.dumps(out, ensure_ascii=False).encode("utf-8"), is_api=True)
            return True

        # /api/save
        dt = data["doctype"]
        doc = data["doc"]
        is_new = bool(data.get("is_new", False))
        now_str = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        if user_role == "Consultant":
            self._write_bytes(403, "application/json; charset=utf-8", json.dumps({"error": "Consultant en lecture seule."}, ensure_ascii=False).encode("utf-8"), is_api=True)
            return True
        if user_role == "Utilisateur Normal" and dt in ("SE Parametres Hotel", "SE Utilisateur"):
            self._write_bytes(403, "application/json; charset=utf-8", json.dumps({"error": "Accès réservé Administrateur."}, ensure_ascii=False).encode("utf-8"), is_api=True)
            return True
        rows = db.setdefault(dt, [])
        existing_idx = next((i for i, r in enumerate(rows) if r.get("name") == doc.get("name")), None)
        if user_role == "Utilisateur Normal" and not is_new and existing_idx is not None:
            owner = rows[existing_idx].get("cree_par")
            if owner and owner != user_id:
                self._write_bytes(403, "application/json; charset=utf-8", json.dumps({"error": "Modification réservée au créateur."}, ensure_ascii=False).encode("utf-8"), is_api=True)
                return True
        if is_new or existing_idx is None:
            doc["cree_par"] = user_id
            doc["cree_par_nom"] = user_nom
            doc["date_creation"] = doc.get("date_creation") or now_str
            act = "Création"
        else:
            act = "Modification"
        doc["modifie_par"] = user_id
        doc["modifie_par_nom"] = user_nom
        doc["date_modification"] = now_str
        if existing_idx is not None:
            rows[existing_idx] = doc
        else:
            rows.insert(0, doc)
        if dt != "SE Journal Audit":
            launch_now.add_audit_log(db, user_id, user_nom, user_role, act, dt, doc.get("name"), "", f"{act} {doc.get('name')} par {user_nom}")
        launch_now.save_db(db)
        out = {"schemas": launch_now.SCHEMAS, "db": db, "dashboard": launch_now.compute_dashboard_payload(db)}
        self._write_bytes(200, "application/json; charset=utf-8", json.dumps(out, ensure_ascii=False).encode("utf-8"), is_api=True)
        return True

    def _handle_api(self, method: str) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if method == "GET" and parsed.path == "/api/state":
            db = launch_now.get_db()
            payload = {"schemas": launch_now.SCHEMAS, "db": db, "dashboard": launch_now.compute_dashboard_payload(db)}
            self._write_bytes(200, "application/json; charset=utf-8", json.dumps(payload, ensure_ascii=False).encode("utf-8"), is_api=True)
            return

        length = int(self.headers.get("Content-Length", "0") or 0)
        body = self.rfile.read(length) if length > 0 else b""
        if method == "POST" and self._handle_legacy_api_post(parsed.path, body):
            return

        hdrs = {k: v for k, v in self.headers.items()}
        client_ip = self.client_address[0] if self.client_address else "127.0.0.1"
        status, resp_headers, resp_body = dispatch_api_request(method, self.path, body, hdrs, client_ip=client_ip)

        self.send_response(status)
        for k, v in resp_headers.items():
            self.send_header(k, v)
        self.send_header("Content-Length", str(len(resp_body)))
        self._send_security_headers(is_api=True)
        self.end_headers()
        self.wfile.write(resp_body)

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path.startswith("/api/"):
            self._handle_api("GET")
        else:
            self._serve_static(parsed.path, parsed.query)

    def do_POST(self) -> None:
        if self.path.startswith("/api/"):
            self._handle_api("POST")
        else:
            self.send_response(405)
            self.send_header("Content-Length", "0")
            self.end_headers()


def find_available_port(host: str, preferred_port: int) -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        if s.connect_ex((host, preferred_port)) != 0:
            return preferred_port
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind((host, 0))
        return int(s.getsockname()[1])


def create_http_server(host: str | None = None, port: int | None = None) -> tuple[ThreadingHTTPServer, str]:
    initialize_database()
    cfg = load_config()
    bind_host = host or cfg.host
    bind_port = port or find_available_port(bind_host, cfg.port)
    srv = ThreadingHTTPServer((bind_host, bind_port), HSEERPRequestHandler)
    return srv, f"http://{bind_host}:{bind_port}"
