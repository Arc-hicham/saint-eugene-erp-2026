# -*- coding: utf-8 -*-
"""
Production threaded HTTP server for HSE ERP.
Serves modular static frontend assets (`frontend/`, `components/`, `assets/`)
and dispatches `/api/*` requests with strict security headers.
"""
from __future__ import annotations

import mimetypes
import socket
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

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
        # Quiet structured log file instead of noisy console spam in GUI EXE mode
        try:
            log_file = load_config().logs_dir / "access.log"
            with log_file.open("a", encoding="utf-8") as fh:
                fh.write(f"{self.address_string()} - {fmt % args}\n")
        except Exception:
            pass

    def _send_security_headers(self, is_api: bool = False) -> None:
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Referrer-Policy", "same-origin")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self';",
        )
        if is_api:
            self.send_header("Cache-Control", "no-store, no-cache, must-revalidate")

    def _serve_static(self, rel_path: str) -> None:
        res_root = load_config().resource_root
        clean = urllib.parse.unquote(rel_path).lstrip("/")
        if not clean or clean == "index.html":
            target = res_root / "frontend" / "index.html"
        elif clean == "hotel_saint_eugene_logo.png" or clean == "assets/hotel_saint_eugene_logo.png":
            target = res_root / "assets" / "hotel_saint_eugene_logo.png"
            if not target.exists():
                target = res_root / "hotel_saint_eugene_logo.png"
        elif clean.startswith("components/"):
            target = (res_root / clean).resolve()
        elif clean.startswith("assets/"):
            target = (res_root / clean).resolve()
        else:
            target = (res_root / "frontend" / clean).resolve()

        # Prevent directory traversal outside resource_root
        if not str(target).startswith(str(res_root.resolve())) or not target.is_file():
            self.send_response(404)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Content-Length", "9")
            self._send_security_headers()
            self.end_headers()
            self.wfile.write(b"Not Found")
            return

        data = target.read_bytes()
        ext = target.suffix.lower()
        ctype = STATIC_MIMES.get(ext) or mimetypes.guess_type(str(target))[0] or "application/octet-stream"
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self._send_security_headers(is_api=False)
        self.end_headers()
        self.wfile.write(data)

    def _handle_api(self, method: str) -> None:
        length = int(self.headers.get("Content-Length", "0") or 0)
        body = self.rfile.read(length) if length > 0 else b""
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
        if self.path.startswith("/api/"):
            self._handle_api("GET")
        else:
            self._serve_static(urllib.parse.urlparse(self.path).path)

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
