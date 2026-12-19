# 本機測試用的伺服器：每次都要求瀏覽器重新抓檔案（不快取），改完程式重新整理就看得到。
# 用法（在專案根目錄）：python tools/serve.py   → http://localhost:8765/
import functools
import http.server
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8765


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store, must-revalidate')
        self.send_header('Expires', '0')
        super().end_headers()


if __name__ == '__main__':
    handler = functools.partial(NoCacheHandler, directory=ROOT)
    with http.server.ThreadingHTTPServer(('127.0.0.1', PORT), handler) as httpd:
        print(f'serving {ROOT} at http://localhost:{PORT}/ (no-cache)')
        httpd.serve_forever()
