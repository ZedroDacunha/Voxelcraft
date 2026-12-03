#!/usr/bin/env python3
import http.server, socketserver, os

ROOT = "/home/user/Voxelcraft"
PORT = 8008

os.chdir(ROOT)

class Handler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def do_GET(self):
        if self.path in ("/", ""):
            self.send_response(302)
            self.send_header("Location", "/tools/tocha-comparacao-fogo.html")
            self.end_headers()
            return
        return super().do_GET()

socketserver.TCPServer.allow_reuse_address = True
with socketserver.TCPServer(("0.0.0.0", PORT), Handler) as httpd:
    print(f"preview-8008 serving {ROOT} on http://0.0.0.0:{PORT}")
    httpd.serve_forever()
