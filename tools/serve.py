# 本機測試伺服器（停用快取，改完程式即刻見到）：python tools/serve.py
import http.server, functools, os
class H(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
http.server.ThreadingHTTPServer(('', 5517), functools.partial(H, directory=root)).serve_forever()
