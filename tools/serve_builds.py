"""Serve the portal build folder on localhost so the portal's own page can fetch the
zips and thumbnails and upload them (CORS for that one origin only, GET only).

Usage: python tools/serve_builds.py DIR [PORT] [ORIGIN]
"""
import functools
import sys
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

DIR = sys.argv[1]
PORT = int(sys.argv[2]) if len(sys.argv) > 2 else 8767
ORIGIN = sys.argv[3] if len(sys.argv) > 3 else "https://gamemonetize.com"


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", ORIGIN)
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "GET")
        self.end_headers()


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", PORT), functools.partial(Handler, directory=DIR))
    print(f"serving {DIR} on http://localhost:{PORT} for {ORIGIN}", flush=True)
    server.serve_forever()
