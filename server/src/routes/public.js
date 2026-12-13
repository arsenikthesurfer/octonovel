import { createHash } from 'node:crypto';
import { config } from '../config.js';
import { fail, rateLimiter, istanbulDay } from '../util.js';

const viewLimit = rateLimiter({ limit: 120, windowMs: 60_000 });

// Ön yüzün beklediği seri biçimi
export function seriesOut(r) {
  return {
    id: r.slug,
    dbId: r.id,
    type: r.type,
    title: r.title,
    author: r.author,
    artist: r.artist,
    genres: r.genres,
    status: r.status,
    year: r.year,
    synopsis: r.synopsis,
    cover: r.cover_url,
    banner: r.banner_url,
    palette: [r.color || '#3d405b', r.accent || '#f2cc8f'],
    featured: r.featured,
    rating: r.rating_avg == null ? null : Math.round(r.rating_avg * 10) / 10,
    ratingCount: r.rating_count || 0,
    views: { week: r.views_week || 0, month: r.views_month || 0, total: r.views_total || 0 },
    chapters: r.chapters || [],
    created: r.created_at,
  };
}

export default async function publicRoutes(app) {
  const sql = app.sql;

  // Tüm seriler (henüz bölümü olmayanlar dahil) + yayınlanmış bölüm listesi (metinsiz, bölüm başına
  // toplam okunma ile) + puan + okunma
  app.get('/api/catalog', async () => {
    const rows = await sql`
      WITH pub AS (
        SELECT id, series_id, number, title, published_at
        FROM chapters WHERE status = 'published' AND published_at <= now()
      ),
      cv AS (
        SELECT chapter_id, sum(count)::int AS views FROM chapter_views GROUP BY chapter_id
      ),
      v AS (
        SELECT c.series_id,
               sum(cv.count) FILTER (WHERE cv.day > current_date - 7)  AS views_week,
               sum(cv.count) FILTER (WHERE cv.day > current_date - 30) AS views_month,
               sum(cv.count)                                           AS views_total
        FROM chapter_views cv JOIN chapters c ON c.id = cv.chapter_id
        GROUP BY c.series_id
      ),
      r AS (
        SELECT series_id, avg(score)::float8 AS rating_avg, count(*)::int AS rating_count
        FROM ratings GROUP BY series_id
      )
      SELECT s.*, r.rating_avg, r.rating_count,
             v.views_week::int, v.views_month::int, v.views_total::int,
             coalesce(json_agg(json_build_object('id', p.id, 'number', p.number, 'title', p.title,
                                                 'released', p.published_at, 'views', coalesce(cv.views, 0))
                               ORDER BY p.number) FILTER (WHERE p.id IS NOT NULL), '[]') AS chapters
      FROM series s
      LEFT JOIN pub p ON p.series_id = s.id
      LEFT JOIN cv ON cv.chapter_id = p.id
      LEFT JOIN r ON r.series_id = s.id
      LEFT JOIN v ON v.series_id = s.id
      GROUP BY s.id, r.rating_avg, r.rating_count, v.views_week, v.views_month, v.views_total
      ORDER BY coalesce(max(p.published_at), s.created_at) DESC`;
    return rows.map(seriesOut);
  });

  // Tek bölümün metni. Yayınlanmamışsa sadece o seride yetkisi olan önizleyebilir.
  app.get('/api/series/:slug/chapters/:number', async (req) => {
    const number = Number(req.params.number);
    if (!Number.isFinite(number)) fail(400, 'Geçersiz bölüm numarası.');
    const [c] = await sql`
      SELECT c.id, c.number, c.title, c.body, c.images, c.status, c.published_at, s.id AS series_id, s.slug
      FROM chapters c JOIN series s ON s.id = c.series_id
      WHERE s.slug = ${req.params.slug} AND c.number = ${number}`;
    if (!c) fail(404, 'Bölüm bulunamadı.');
    const visible = c.status === 'published' && c.published_at && new Date(c.published_at) <= new Date();
    if (!visible) {
      const u = req.user;
      let allowed = u && u.role === 'admin';
      if (u && u.role === 'translator') {
        [allowed] = await sql`SELECT 1 FROM series_members WHERE series_id = ${c.series_id} AND user_id = ${u.id}`;
      }
      if (!allowed) fail(404, 'Bölüm bulunamadı.');
    }
    const [nav] = await sql`
      SELECT
        (SELECT max(number) FROM chapters WHERE series_id = ${c.series_id} AND number < ${c.number}
           AND status = 'published' AND published_at <= now()) AS prev,
        (SELECT min(number) FROM chapters WHERE series_id = ${c.series_id} AND number > ${c.number}
           AND status = 'published' AND published_at <= now()) AS next`;
    return {
      id: c.id, series: c.slug, number: c.number, title: c.title, body: c.body, images: c.images,
      released: c.published_at, preview: !visible, prev: nav.prev, next: nav.next,
    };
  });

  // Okunma sayacı: aynı okur aynı bölümü aynı gün bir kez sayılır
  app.post('/api/chapters/:id/view', async (req) => {
    if (!viewLimit(req.ip)) return { ok: false };
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) fail(400, 'Geçersiz bölüm.');
    const day = istanbulDay();
    const who = req.user ? `u${req.user.id}` : `${req.ip}|${req.headers['user-agent'] || ''}`;
    const viewer = createHash('sha256').update(`${config.viewSalt}|${day}|${who}`).digest().subarray(0, 16);
    await sql.begin(async (tx) => {
      const [ch] = await tx`SELECT 1 FROM chapters WHERE id = ${id} AND status = 'published' AND published_at <= now()`;
      if (!ch) return;
      const seen = await tx`
        INSERT INTO chapter_view_seen (chapter_id, day, viewer) VALUES (${id}, ${day}, ${viewer})
        ON CONFLICT DO NOTHING RETURNING 1`;
      if (seen.length) {
        await tx`
          INSERT INTO chapter_views (chapter_id, day, count) VALUES (${id}, ${day}, 1)
          ON CONFLICT (chapter_id, day) DO UPDATE SET count = chapter_views.count + 1`;
      }
    });
    return { ok: true };
  });

  app.get('/api/announcements', async () => {
    const rows = await sql`
      SELECT id, title, body, kind, link, link_text, created_at FROM announcements
      WHERE active ORDER BY created_at DESC LIMIT 10`;
    return rows.map((a) => ({
      id: a.id, title: a.title, text: a.body, kind: a.kind, link: a.link, linkText: a.link_text, date: a.created_at,
    }));
  });

  app.get('/api/posts', async () => {
    return sql`
      SELECT slug, title, author_name AS author, excerpt, published_at AS date FROM posts
      WHERE NOT draft AND published_at <= now() ORDER BY published_at DESC LIMIT 50`;
  });

  app.get('/api/posts/:slug', async (req) => {
    const [p] = await sql`
      SELECT id, slug, title, author_name AS author, excerpt, body, published_at AS date FROM posts
      WHERE slug = ${req.params.slug} AND NOT draft AND published_at <= now()`;
    if (!p) fail(404, 'Yazı bulunamadı.');
    return p;
  });
}
