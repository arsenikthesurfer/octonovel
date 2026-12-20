import Fastify from 'fastify';
import path from 'node:path';
import { readFile } from 'node:fs/promises';
import cookie from '@fastify/cookie';
import { config } from './config.js';
import { HttpError } from './util.js';
import { userFromToken, userFromApiToken } from './auth.js';
import authRoutes from './routes/auth.js';
import publicRoutes from './routes/public.js';
import communityRoutes from './routes/community.js';
import panelRoutes from './routes/panel.js';
import analyticsRoutes from './routes/analytics.js';
import kitaplikRoutes from './routes/kitaplik.js';
import yuklemeRoutes from './routes/yukleme.js';
import sayfaRoutes from './routes/sayfalar.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
// Otomasyon anahtarının (çeviri botu vb.) kullanabileceği uçlar
const TOKEN_ROUTES = new Set([
  'GET /api/me',
  'GET /api/panel/series',
  'GET /api/panel/series/:id',
  'GET /api/panel/series/:id/chapters',
  'GET /api/panel/chapters/:id',
  'POST /api/panel/series/:id/chapters/bulk',
]);

export async function buildApp({ sql, logger = false } = {}) {
  const app = Fastify({
    logger,
    // Her isteği (IP adresiyle birlikte) günlüğe yazma; sadece hatalar yazılır
    disableRequestLogging: true,
    trustProxy: '127.0.0.1', // Caddy aynı sunucuda; gerçek IP'yi X-Forwarded-For'dan al
    bodyLimit: 2 * 1024 * 1024,
  });
  app.decorate('sql', sql);
  app.decorateRequest('user', null);
  app.decorateRequest('viaToken', false);
  await app.register(cookie);

  app.addHook('onRequest', async (req, reply) => {
    // Sahte istek (CSRF) koruması: değiştiren istekler sadece kendi sitemizden gelebilir
    if (!SAFE_METHODS.has(req.method)) {
      const origin = req.headers.origin;
      if (origin && !config.origins.includes(origin)) throw new HttpError(403, 'Bu istek kabul edilmedi.');
      if (!origin && req.headers['sec-fetch-site'] === 'cross-site') throw new HttpError(403, 'Bu istek kabul edilmedi.');
    }
    req.user = await userFromToken(sql, req.cookies[config.cookieName]);
    // Otomasyon anahtarı (çerez yoksa) sadece TOKEN_ROUTES uçlarında geçerli; diğer isteklerde yok sayılır
    // (anahtarı ekleyen bir vekil sunucu her isteğe koysa bile site normal ziyaretçi gibi davranır).
    if (!req.user && req.headers.authorization && TOKEN_ROUTES.has(`${req.method} ${req.routeOptions.url}`)) {
      const u = await userFromApiToken(sql, req.headers.authorization);
      if (!u) throw new HttpError(401, 'Otomasyon anahtarı geçersiz.');
      req.user = u;
      req.viaToken = true;
    }
    reply.header('Cache-Control', 'no-store');
  });

  app.setErrorHandler((err, req, reply) => {
    if (err.validation) {
      return reply.code(400).send({ error: 'Gönderilen bilgiler geçersiz: ' + err.message });
    }
    if (err.code === 'FST_ERR_CTP_BODY_TOO_LARGE') return reply.code(413).send({ error: 'Gönderilen dosya çok büyük (en fazla 2 MB).' });
    if (err.code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') return reply.code(415).send({ error: 'Bu dosya türü kabul edilmiyor.' });
    const status = err.statusCode || 500;
    if (status >= 500) req.log.error(err);
    reply.code(status).send({ error: status >= 500 ? 'Sunucuda bir hata oluştu.' : err.message });
  });
  // Sadece yerel geliştirmede: SERVE_STATIC=../ ile ön yüz dosyalarını da sun (canlıda Caddy sunar)
  const staticRoot = process.env.SERVE_STATIC ? path.resolve(process.env.SERVE_STATIC) : null;
  const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png' };
  app.setNotFoundHandler(async (req, reply) => {
    if (staticRoot && req.method === 'GET' && !req.url.startsWith('/api/')) {
      const rel = decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html';
      const file = path.resolve(staticRoot, rel);
      if (file.startsWith(staticRoot + path.sep)) {
        try {
          const data = await readFile(file);
          return reply.type(TYPES[path.extname(file)] || 'application/octet-stream').send(data);
        } catch { /* yok */ }
      }
    }
    return reply.code(404).send({ error: 'Bulunamadı.' });
  });

  app.get('/api/health', async () => {
    await sql`SELECT 1`;
    return { ok: true };
  });

  await app.register(authRoutes);
  await app.register(publicRoutes);
  await app.register(communityRoutes);
  await app.register(panelRoutes);
  await app.register(analyticsRoutes);
  await app.register(kitaplikRoutes);
  await app.register(yuklemeRoutes);
  await app.register(sayfaRoutes);
  return app;
}
