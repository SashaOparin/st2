#!/usr/bin/env python3
"""Local preview: serves site/ and proxies /api/ to the local API on 127.0.0.1:8091."""

import os
import sys
import threading
import urllib.error
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

BASE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, BASE)

import server  # noqa: E402

server.DB_PATH = os.path.join(BASE, "dev-players.db")
server.init_db()

api = ThreadingHTTPServer(("127.0.0.1", 8091), server.Handler)
api.daemon_threads = True
threading.Thread(target=api.serve_forever, daemon=True).start()


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=os.path.join(BASE, "site"), **kwargs)

    def proxy(self, method):
        length = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(length) if length else None
        headers = {
            key: value
            for key, value in self.headers.items()
            if key.lower() not in ("host", "connection")
        }
        req = urllib.request.Request(
            "http://127.0.0.1:8091" + self.path,
            data=body,
            method=method,
            headers=headers,
        )
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                status, payload = resp.status, resp.read()
                ctype = resp.headers.get("Content-Type", "application/json")
        except urllib.error.HTTPError as exc:
            status, payload = exc.code, exc.read()
            ctype = exc.headers.get("Content-Type", "application/json")
        except Exception:
            self.send_response(502)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.end_headers()
            self.wfile.write(b'{"error":"API unavailable"}')
            return
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_GET(self):
        if self.path.startswith("/api/"):
            self.proxy("GET")
        else:
            super().do_GET()

    def do_POST(self):
        if self.path.startswith("/api/"):
            self.proxy("POST")
        else:
            super().do_POST()


if __name__ == "__main__":
    print("ST2 local site: http://127.0.0.1:8000")
    print("API: http://127.0.0.1:8091/api/players")
    ThreadingHTTPServer(("127.0.0.1", 8000), Handler).serve_forever()
