import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('./dist', import.meta.url));
const port = Number(process.env.CORDERAGUAS_PORT || 4173);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
};
const host = '127.0.0.1';

createServer(async (request, response) => {
  const headers = {
    'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
  };
  if (!['GET', 'HEAD'].includes(request.method)) {
    response.writeHead(405, { ...headers, Allow: 'GET, HEAD' }).end();
    return;
  }

  try {
    const { pathname, search } = new URL(request.url, 'http://' + host);
    if (pathname.startsWith('/fichas-tecnicas/')) {
      const origin = new URL(process.env.PUBLIC_API_URL || 'http://127.0.0.1:3000');
      if (origin.origin !== (process.env.PUBLIC_API_URL || 'http://127.0.0.1:3000') || (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(origin.hostname)))) throw new Error('Invalid API origin');
      const upstream = await fetch(new URL(pathname + search, origin), { redirect: 'manual', signal: AbortSignal.timeout(5000) });
      const location = upstream.headers.get('location');
      if (upstream.status === 302 && location && new URL(location).protocol === 'https:') response.writeHead(302, { ...headers, 'Cache-Control': 'no-store', Location: location }).end();
      else response.writeHead(upstream.status === 404 ? 404 : 503, { ...headers, 'Cache-Control': 'no-store' }).end();
      return;
    }
    const file = path.resolve(root, '.' + decodeURIComponent(pathname));
    if (file !== root && !file.startsWith(root + path.sep)) {
      response.writeHead(404, headers).end('Página no encontrada');
      return;
    }
    const entry = await stat(file);
    if (entry.isDirectory() && !pathname.endsWith('/')) {
      response.writeHead(302, { ...headers, Location: pathname + '/' + search }).end();
      return;
    }
    const target = entry.isDirectory() ? path.join(file, 'index.html') : file;
    const type = types[path.extname(target)];
    if (!type || !(await stat(target)).isFile()) throw new Error('Archivo no encontrado');
    response.writeHead(200, { ...headers, 'Content-Type': type });
    if (request.method === 'HEAD') response.end();
    else createReadStream(target).on('error', () => response.destroy()).pipe(response);
  } catch {
    response.writeHead(404, { ...headers, 'Content-Type': 'text/plain; charset=utf-8' })
      .end('Página no encontrada');
  }
}).listen(port, host, () => console.log('Catálogo local: http://' + host + ':' + port + '/'));
