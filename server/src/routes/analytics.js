// Ziyaret istatistikleri: çerezsiz, IP saklamadan günlük toplamlar.
//   POST /api/hit             ön yüz her sayfa geçişinde gönderir
//   GET  /api/panel/analytics yönetici paneli
import { createHash } from 'node:crypto';
import { config } from '../config.js';
import { requireRole } from '../auth.js';
import { rateLimiter, istanbulDay } from '../util.js';

const hitLimit = rateLimiter({ limit: 60, windowMs: 60_000 });
const BOT_RE = /bot|crawl|spider|slurp|scrap|headless|lighthouse|pagespeed|preview|facebookexternalhit|embedly|curl|wget|python|java\/|go-http|okhttp|monitor|uptime/i;
const STATIC = new Set(['', 'seriler', 'blog', 'sss', 'ekibe-katil', 'kutuphane', 'gizlilik', 'cerezler', 'kullanim-kosullari', 'iletisim']);
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const HOST_RE = /^[a-z0-9.-]{1,100}$/;

export const deviceOf = (ua = '') => (/ipad|tablet|kindle|silk/i.test(ua) ? 'tablet' : /mobi|android|iphone/i.test(ua) ? 'mobil' : 'masaustu');

// Sadece bilinen sayfa biçimleri kaydedilir; gerisi "diger". Böylece rastgele adreslerle tablo şişirilemez.
async function normalizePath(sql, raw) {
  const parts = String(raw || '').replace(/^#\/?/, '').split(/[?#]/)[0].split('/').filter(Boolean);
  const [a, b, c] = parts;
  if (parts.length === 0) return '/';
  if (parts.length === 1 && STATIC.has(a)) return `/${a}`;
  if ((a === 'seri' && parts.length === 2) || (a === 'oku' && parts.length === 3 && /^\d{1,5}$/.test(c))) {
    if (!SLUG_RE.test(b || '')) return 'diger';
    const [s] = await sql`SELECT 1 FROM series WHERE slug = ${b}`;
    return s ? `/${a}/${b}` : 'diger'; // bölüm sırası atılır: okumalar seri bazında toplanır
  }
  if (a === 'blog' && parts.length === 2 && SLUG_RE.test(b || '')) {
    const [p] = await sql`SELECT 1 FROM posts WHERE slug = ${b}`;
    return p ? `/blog/${b}` : 'diger';
  }
  return 'diger';
}

function refHost(ref) {
  try {
    const u = new URL(ref);
    if (!/^https?:$/.test(u.protocol)) return null;
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    if (!HOST_RE.test(host)) return null;
    const own = config.origins.map((o) => { try { return new URL(o).hostname.replace(/^www\./, ''); } catch { return ''; } });
    if (own.includes(host) || host === 'localhost') return null;
    return host;
  } catch { return null; }
}

export default async function analyticsRoutes(app) {
  const sql = app.sql;

  app.post('/api/hit', {
    schema: {
      body: {
        type: 'object', required: ['path'], additionalProperties: false,
        properties: { path: { type: 'string', maxLength: 300 }, ref: { type: 'string', maxLength: 500 } },
      },
    },
  }, async (req) => {
    const ua = req.headers['user-agent'] || '';
    if (!ua || BOT_RE.test(ua) || !hitLimit(req.ip)) return { ok: true };
    const day = istanbulDay();
    const path = await normalizePath(sql, req.body.path);
    const host = req.body.ref ? refHost(req.body.ref) : null;
    const visitor = createHash('sha256').update(`${config.viewSalt}|site|${day}|${req.ip}|${ua}`).digest().subarray(0, 16);
    await sql.begin(async (tx) => {
      const fresh = (await tx`
        INSERT INTO site_visitor_seen (day, visitor) VALUES (${day}, ${visitor})
        ON CONFLICT DO NOTHING RETURNING 1`).length > 0;
      await tx`
        INSERT INTO site_daily (day, visitors, pageviews) VALUES (${day}, ${fresh ? 1 : 0}, 1)
        ON CONFLICT (day) DO UPDATE SET visitors = site_daily.visitors + ${fresh ? 1 : 0}, pageviews = site_daily.pageviews + 1`;
      await tx`
        INSERT INTO site_pages (day, path, count) VALUES (${day}, ${path}, 1)
        ON CONFLICT (day, path) DO UPDATE SET count = site_pages.count + 1`;
      if (fresh) {
        await tx`
          INSERT INTO site_devices (day, kind, count) VALUES (${day}, ${deviceOf(ua)}, 1)
          ON CONFLICT (day, kind) DO UPDATE SET count = site_devices.count + 1`;
      }
      if (host) {
        await tx`
          INSERT INTO site_referrers (day, host, count) VALUES (${day}, ${host}, 1)
          ON CONFLICT (day, host) DO UPDATE SET count = site_referrers.count + 1`;
      }
    });
    return { ok: true };
  });

  app.get('/api/panel/analytics', async (req) => {
    requireRole(req, 'admin');
    const days = [7, 30, 90].includes(Number(req.query.days)) ? Number(req.query.days) : 30;
    const today = istanbulDay();
    const daily = await sql`
      SELECT to_char(d, 'YYYY-MM-DD') AS day, coalesce(s.visitors, 0) AS visitors, coalesce(s.pageviews, 0) AS pageviews
      FROM generate_series(${today}::date - ${days - 1}::int, ${today}::date, interval '1 day') d
      LEFT JOIN site_daily s ON s.day = d::date
      ORDER BY d`;
    const since = daily[0].day;
    const pages = await sql`
      SELECT p.path, sum(p.count)::int AS count, s.title AS series
      FROM site_pages p
      LEFT JOIN series s ON p.path LIKE '/seri/%' AND s.slug = split_part(p.path, '/', 3)
                         OR p.path LIKE '/oku/%' AND s.slug = split_part(p.path, '/', 3)
      WHERE p.day >= ${since}
      GROUP BY p.path, s.title ORDER BY count DESC LIMIT 15`;
    const referrers = await sql`
      SELECT host, sum(count)::int AS count FROM site_referrers WHERE day >= ${since}
      GROUP BY host ORDER BY count DESC LIMIT 10`;
    const devices = await sql`
      SELECT kind, sum(count)::int AS count FROM site_devices WHERE day >= ${since}
      GROUP BY kind ORDER BY count DESC`;
    const chapters = await sql`
      SELECT s.title AS series, s.slug, c.number::float8 AS number, sum(v.count)::int AS count
      FROM chapter_views v JOIN chapters c ON c.id = v.chapter_id JOIN series s ON s.id = c.series_id
      WHERE v.day >= ${since}
      GROUP BY s.title, s.slug, c.number ORDER BY count DESC LIMIT 10`;
    const [users] = await sql`
      SELECT count(*)::int AS total, count(*) FILTER (WHERE created_at >= ${since}::date)::int AS recent FROM users`;
    // Botlar: dönemdeki istek sayısı + (dönemden bağımsız) en son ziyaret
    const bots = await sql`
      SELECT b.bot, coalesce(sum(b.hits) FILTER (WHERE b.day >= ${since}), 0)::int AS hits,
             max(b.last_seen) AS last_seen,
             (array_agg(b.last_path ORDER BY b.last_seen DESC))[1] AS last_path
      FROM site_bots b GROUP BY b.bot ORDER BY max(b.last_seen) DESC`;
    return { days, today, daily, pages, referrers, devices, chapters, users, bots };
  });
}
