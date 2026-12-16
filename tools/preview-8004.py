import http.server, socketserver
ROOT = "/home/user/Voxelcraft"
TARGET = "/tools/tocha-pavio-carvao.html"
PORT = 8004
class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw): super().__init__(*a, directory=ROOT, **kw)
    def end_headers(self):
        # Sempre servir fresco — não deixar o navegador cachear a prévia.
        self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()
    def do_GET(self):
        if self.path in ("", "/", "/index.html"):
            self.send_response(302); self.send_header("Location", TARGET); self.end_headers(); return
        return super().do_GET()
with socketserver.TCPServer(("0.0.0.0", PORT), Handler) as h:
    print(f"preview na {PORT} -> {TARGET}"); h.serve_forever()
