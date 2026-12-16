// Servidor de preview dedicado (porta fixa 8003).
// - A RAIZ (/) serve DIRETAMENTE o HTML do preview atual (sem redirect), com no-cache.
// - Serve a raiz do repositório (vendor, tools, etc.) para qualquer outro caminho.
//   Para trocar o exemplo exibido, edite tools/preview-current.txt — não precisa reiniciar.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url)); // .../tools
const ROOT_DIR = path.dirname(__dirname);                       // raiz do repositório
const PORT = Number(process.env.PREVIEW_PORT || 8003);
const CURRENT_FILE = path.join(__dirname, 'preview-current.txt');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.glsl': 'text/plain; charset=utf-8',
};

const NO_CACHE = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store, no-cache, must-revalidate',
  'Pragma': 'no-cache',
  'Expires': '0',
};

function currentPreview() {
  try {
    return fs.readFileSync(CURRENT_FILE, 'utf-8').trim();
  } catch {
    return '';
  }
}

function listPreviews() {
  try {
    return fs.readdirSync(__dirname)
      .filter(f => f.endsWith('.html'))
      .sort();
  } catch {
    return [];
  }
}

function send(res, status, body, type = 'text/plain; charset=utf-8', extraHeaders = {}) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store, no-cache, must-revalidate', ...extraHeaders });
  res.end(body);
}

function logReq(req, status, pathname) {
  const ts = new Date().toISOString().slice(11, 19);
  console.log(`${ts} ${req.method} ${pathname} -> ${status}`);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  const pathname = decodeURIComponent(url.pathname);
  // Log de cada resposta (método, caminho, status).
  const origEnd = res.end.bind(res);
  res.end = (...args) => { logReq(req, res.statusCode, pathname); return origEnd(...args); };

  // RAIZ: serve o HTML do preview atual DIRETAMENTE (sem redirect).
  if (pathname === '/' || pathname === '/index.html') {
    const cur = currentPreview();
    if (cur && listPreviews().includes(cur)) {
      const filePath = path.join(__dirname, cur);
      try {
        const html = fs.readFileSync(filePath);
        res.writeHead(200, NO_CACHE);
        res.end(html);
        return;
      } catch (e) {
        send(res, 500, `Read Error: ${e.message}`);
        return;
      }
    }
    const items = listPreviews();
    const list = items.length
      ? items.map(f => `<li><a href="/tools/${f}">${f}</a></li>`).join('')
      : '<li>(nenhum preview encontrado)</li>';
    res.writeHead(200, NO_CACHE);
    res.end(`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<title>Voxelcraft — Preview</title>
<style>body{font:15px/1.5 system-ui,sans-serif;background:#171f18;color:#eef4ec;padding:32px}
a{color:#9fe092}ul{list-style:none;padding:0}li{margin:6px 0}</style></head>
<body><h1>Preview</h1><p>Nenhum preview atual definido em <code>preview-current.txt</code>.</p>
<ul>${list}</ul></body></html>`);
    return;
  }

  // Servindo arquivos da raiz do repositório (vendor, tools, etc.)
  const rel = pathname.replace(/^\//, '');
  const filePath = path.join(ROOT_DIR, rel);
  if (!filePath.startsWith(ROOT_DIR)) {
    send(res, 403, 'Forbidden');
    return;
  }
  fs.stat(filePath, (err, stat) => {
    if (err || !stat.isFile()) {
      send(res, 404, 'Not Found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    fs.readFile(filePath, (e, data) => {
      if (e) { send(res, 500, 'Read Error'); return; }
      send(res, 200, data, MIME[ext] || 'application/octet-stream');
    });
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Preview server on http://0.0.0.0:${PORT}`);
  console.log(`Root: ${ROOT_DIR}`);
  console.log(`Current preview: ${currentPreview() || '(nenhum)'}`);
});
