import json
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent


class FakeServer:
    """Tiny HTTP server: ``routes[(method, path)] = (status, body)`` or a callable(req) -> (status, body)."""

    def __init__(self):
        self.routes = {}
        self.requests = []
        outer = self

        class H(BaseHTTPRequestHandler):
            def log_message(self, *a):
                pass

            def _handle(self, method):
                path, _, query = self.path.partition("?")
                length = int(self.headers.get("Content-Length") or 0)
                body = self.rfile.read(length) if length else b""
                req = {"method": method, "path": path, "query": query, "headers": dict(self.headers),
                       "body": json.loads(body) if body else None}
                outer.requests.append(req)
                route = outer.routes.get((method, path))
                if route is None:
                    status, payload = 404, {"error": "not found"}
                elif callable(route):
                    status, payload = route(req)
                else:
                    status, payload = route
                if isinstance(payload, (bytes, bytearray)):
                    data, ctype = bytes(payload), "application/octet-stream"
                else:
                    data, ctype = json.dumps(payload).encode(), "application/json"
                self.send_response(status)
                self.send_header("Content-Type", ctype)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)

            def do_GET(self):
                self._handle("GET")

            def do_POST(self):
                self._handle("POST")

        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.url = f"http://127.0.0.1:{self.httpd.server_address[1]}"
        self.thread = threading.Thread(target=self.httpd.serve_forever, daemon=True)
        self.thread.start()

    def close(self):
        self.httpd.shutdown()
        self.httpd.server_close()


@pytest.fixture
def fake_server():
    s = FakeServer()
    yield s
    s.close()


def model_cached() -> bool:
    try:
        from fia_align.model import checkpoint_path

        return checkpoint_path().is_file()
    except Exception:
        return False


requires_model = pytest.mark.skipif(not model_cached(), reason="MMS_FA checkpoint not cached")
