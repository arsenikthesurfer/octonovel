import { requireUser } from '../auth.js';
import { fail, rateLimiter } from '../util.js';

const commentBurst = rateLimiter({ limit: 1, windowMs: 5_000 });    // kullanıcı başına 5 saniyede 1 yorum
const commentHourly = rateLimiter({ limit: 30, windowMs: 3600_000 }); // saatte en fazla 30
const reportLimit = rateLimiter({ limit: 20, windowMs: 3600_000 });

async function findTarget(sql, seriesSlug, chapterNumber) {
  const [s] = await sql`SELECT id FROM series WHERE slug = ${seriesSlug}`;
  if (!s) fail(404, 'Seri bulunamadı.');
  if (chapterNumber == null || chapterNumber === '') return { seriesId: s.id, chapterId: null };
  const [c] = await sql`
    SELECT id FROM chapters
    WHERE series_id = ${s.id} AND number = ${Number(chapterNumber)} AND status = 'published' AND published_at <= now()`;
  if (!c) fail(404, 'Bölüm bulunamadı.');
  return { seriesId: s.id, chapterId: c.id };
}

const commentOut = (c, me) => ({
  id: c.id,
  parentId: c.parent_id,
  user: c.deleted ? null : c.username,
  role: c.deleted ? null : c.role,
  body: c.deleted ? '' : c.body,
  spoiler: c.spoiler,
  deleted: c.deleted,
  createdAt: c.created_at,
  editedAt: c.edited_at,
  mine: !!me && me.id === c.user_id,
});

const COMMENT_PAGE = 30;

export default async function communityRoutes(app) {
  const sql = app.sql;

  // ?series=slug  veya  ?series=slug&chapter=3  (&before=<yorum no>: daha eski sayfa)
  // Ana yorumlar en yeniden eskiye COMMENT_PAGE'lik sayfalarla, yanıtlarıyla birlikte gelir.
  app.get('/api/comments', async (req) => {
    const { series, chapter } = req.query;
    if (!series) fail(400, 'Seri belirtilmeli.');
    const before = req.query.before != null ? Number(req.query.before) : null;
    if (before != null && !Number.isInteger(before)) fail(400, 'Geçersiz sayfa.');
    const t = await findTarget(sql, String(series), chapter);
    const where = sql`c.series_id = ${t.seriesId}
      AND ${t.chapterId === null ? sql`c.chapter_id IS NULL` : sql`c.chapter_id = ${t.chapterId}`}`;
    const roots = await sql`
      SELECT c.*, u.username, u.role FROM comments c JOIN users u ON u.id = c.user_id
      WHERE ${where} AND c.parent_id IS NULL ${before != null ? sql`AND c.id < ${before}` : sql``}
      ORDER BY c.id DESC LIMIT ${COMMENT_PAGE + 1}`;
    const more = roots.length > COMMENT_PAGE;
    if (more) roots.pop();
    const replies = roots.length ? await sql`
      SELECT c.*, u.username, u.role FROM comments c JOIN users u ON u.id = c.user_id
      WHERE c.parent_id IN ${sql(roots.map((r) => r.id))}
      ORDER BY c.id ASC LIMIT 5000` : [];
    const out = { comments: [...roots, ...replies].map((c) => commentOut(c, req.user)), more };
    if (before == null) {
      const [n] = await sql`SELECT count(*) FILTER (WHERE NOT c.deleted)::int AS n FROM comments c WHERE ${where}`;
      out.total = n.n;
    }
    return out;
  });

  app.post('/api/comments', {
    schema: {
      body: {
        type: 'object', required: ['series', 'body'], additionalProperties: false,
        properties: {
          series: { type: 'string', maxLength: 100 },
          chapter: { type: ['number', 'null'] },
          parentId: { type: ['integer', 'null'] },
          body: { type: 'string', maxLength: 2000 },
          spoiler: { type: 'boolean' },
        },
      },
    },
  }, async (req, reply) => {
    const me = requireUser(req);
    const body = req.body.body.trim();
    if (!body) fail(400, 'Yorum boş olamaz.');
    if (!commentBurst(me.id) || !commentHourly(me.id)) fail(429, 'Biraz yavaş: birkaç saniye bekleyip tekrar dene.');
    const t = await findTarget(sql, req.body.series, req.body.chapter);
    let parentId = req.body.parentId || null;
    if (parentId) {
      const [p] = await sql`SELECT series_id, chapter_id, parent_id FROM comments WHERE id = ${parentId}`;
      if (!p || p.series_id !== t.seriesId || (p.chapter_id ?? null) !== t.chapterId) fail(400, 'Yanıtlanan yorum bulunamadı.');
      if (p.parent_id) parentId = p.parent_id; // yanıtlar tek seviye: yanıta yanıt ana yoruma bağlanır
    }
    const [c] = await sql`
      INSERT INTO comments (user_id, series_id, chapter_id, parent_id, body, spoiler)
      VALUES (${me.id}, ${t.seriesId}, ${t.chapterId}, ${parentId}, ${body}, ${!!req.body.spoiler})
      RETURNING *`;
    reply.code(201);
    return commentOut({ ...c, username: me.username, role: me.role }, me);
  });

  app.put('/api/comments/:id', {
    schema: {
      body: {
        type: 'object', required: ['body'], additionalProperties: false,
        properties: { body: { type: 'string', maxLength: 2000 }, spoiler: { type: 'boolean' } },
      },
    },
  }, async (req) => {
    const me = requireUser(req);
    const body = req.body.body.trim();
    if (!body) fail(400, 'Yorum boş olamaz.');
    const [c] = await sql`
      UPDATE comments SET body = ${body}, spoiler = coalesce(${req.body.spoiler ?? null}::boolean, spoiler), edited_at = now()
      WHERE id = ${Number(req.params.id)} AND user_id = ${me.id} AND NOT deleted
      RETURNING *`;
    if (!c) fail(404, 'Yorum bulunamadı.');
    return commentOut({ ...c, username: me.username, role: me.role }, me);
  });

  // Kendi yorumunu ya da admin herhangi bir yorumu silebilir (içerik gizlenir, yanıtlar kalır)
  app.delete('/api/comments/:id', async (req) => {
    const me = requireUser(req);
    const [c] = await sql`
      UPDATE comments SET deleted = true
      WHERE id = ${Number(req.params.id)} AND (user_id = ${me.id} OR ${me.role === 'admin'})
      RETURNING id`;
    if (!c) fail(404, 'Yorum bulunamadı.');
    return { ok: true };
  });

  app.post('/api/comments/:id/report', {
    schema: {
      body: {
        type: 'object', additionalProperties: false,
        properties: { reason: { type: 'string', maxLength: 500 } },
      },
    },
  }, async (req) => {
    const me = requireUser(req);
    if (!reportLimit(me.id)) fail(429, 'Çok fazla şikâyet gönderdin.');
    const [c] = await sql`SELECT id FROM comments WHERE id = ${Number(req.params.id)} AND NOT deleted`;
    if (!c) fail(404, 'Yorum bulunamadı.');
    await sql`
      INSERT INTO reports (comment_id, reporter_id, reason) VALUES (${c.id}, ${me.id}, ${(req.body?.reason || '').trim()})
      ON CONFLICT (comment_id, reporter_id) DO NOTHING`;
    return { ok: true };
  });

  // Puan: 1-5 yıldız
  app.get('/api/series/:slug/my-rating', async (req) => {
    if (!req.user) return { score: null };
    const [r] = await sql`
      SELECT r.score FROM ratings r JOIN series s ON s.id = r.series_id
      WHERE s.slug = ${req.params.slug} AND r.user_id = ${req.user.id}`;
    return { score: r ? r.score : null };
  });

  app.put('/api/series/:slug/rating', {
    schema: {
      body: {
        type: 'object', required: ['score'], additionalProperties: false,
        properties: { score: { type: 'integer', minimum: 1, maximum: 5 } },
      },
    },
  }, async (req) => {
    const me = requireUser(req);
    const [s] = await sql`SELECT id FROM series WHERE slug = ${req.params.slug}`;
    if (!s) fail(404, 'Seri bulunamadı.');
    await sql`
      INSERT INTO ratings (user_id, series_id, score) VALUES (${me.id}, ${s.id}, ${req.body.score})
      ON CONFLICT (user_id, series_id) DO UPDATE SET score = EXCLUDED.score, updated_at = now()`;
    const [agg] = await sql`SELECT avg(score)::float8 AS avg, count(*)::int AS n FROM ratings WHERE series_id = ${s.id}`;
    return { score: req.body.score, rating: Math.round(agg.avg * 10) / 10, ratingCount: agg.n };
  });

  app.delete('/api/series/:slug/rating', async (req) => {
    const me = requireUser(req);
    await sql`
      DELETE FROM ratings r USING series s
      WHERE r.series_id = s.id AND s.slug = ${req.params.slug} AND r.user_id = ${me.id}`;
    return { ok: true };
  });
}
