// Yönetim paneli uçları. Çevirmen: sadece üyesi olduğu serilerin bölümleri. Admin: her şey.
import { randomBytes } from 'node:crypto';
import { requireRole, requireSeriesAccess, hashPassword } from '../auth.js';
import { fail, slugify, safeUrl, genreKey } from '../util.js';
import { TUR_GRUPLARI, TUR_ESLERI } from '../turler.js';

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const str = (max) => ({ type: 'string', maxLength: max });
const nullableStr = (max) => ({ type: ['string', 'null'], maxLength: max });

const seriesBody = {
  type: 'object', additionalProperties: false,
  properties: {
    slug: str(80), type: { enum: ['novel', 'manga'] }, title: str(200), author: str(200), artist: nullableStr(200),
    genres: { type: 'array', maxItems: 20, items: str(40) }, status: str(40),
    year: { type: ['integer', 'null'], minimum: 1000, maximum: 3000 },
    synopsis: str(5000), cover: nullableStr(500), banner: nullableStr(500),
    color: nullableStr(7), accent: nullableStr(7), featured: { type: 'boolean' },
  },
};

const chapterBody = {
  type: 'object', additionalProperties: false,
  properties: {
    number: { type: 'number', minimum: 0, maximum: 999999 },
    title: str(300),
    body: str(500_000),
    images: { type: 'array', maxItems: 500, items: str(500) },
    status: { enum: ['draft', 'published'] },
    publishedAt: { type: ['string', 'null'], maxLength: 40 },
  },
};

function cleanSeries(b, partial) {
  const out = {};
  if (b.title !== undefined) { out.title = b.title.trim(); if (!out.title) fail(400, 'Başlık boş olamaz.'); }
  if (!partial && !out.title) fail(400, 'Başlık gerekli.');
  if (b.slug !== undefined || !partial) {
    out.slug = (b.slug || slugify(b.title || '')).trim();
    if (!SLUG_RE.test(out.slug)) fail(400, 'Adres (slug) sadece küçük harf, rakam ve tire içerebilir.');
  }
  for (const k of ['type', 'author', 'status', 'synopsis']) if (b[k] !== undefined) out[k] = typeof b[k] === 'string' ? b[k].trim() : b[k];
  if (b.artist !== undefined) out.artist = b.artist ? b.artist.trim() : null;
  if (b.genres !== undefined) out.genres = [...new Set(b.genres.map((g) => g.trim()).filter(Boolean))];
  if (b.year !== undefined) out.year = b.year;
  if (b.featured !== undefined) out.featured = b.featured;
  if (b.cover !== undefined) { out.cover_url = safeUrl(b.cover); if (b.cover && !out.cover_url) fail(400, 'Kapak adresi geçersiz.'); }
  if (b.banner !== undefined) { out.banner_url = safeUrl(b.banner); if (b.banner && !out.banner_url) fail(400, 'Banner adresi geçersiz.'); }
  for (const k of ['color', 'accent']) {
    if (b[k] !== undefined) { if (b[k] && !COLOR_RE.test(b[k])) fail(400, 'Renk #RRGGBB biçiminde olmalı.'); out[k] = b[k] || null; }
  }
  return out;
}

// Türleri hazır listeye ve sitedeki mevcut yazımlara bağla: "dövüşsanatları" yazılsa da "Dövüş Sanatları",
// "Sci-Fi" yazılsa da "Bilim Kurgu" kullanılır. Aynı anahtara düşen iki tür tek etikete iner.
async function canonicalGenres(sql, genres, excludeId = null) {
  const rows = await sql`
    SELECT g, count(*)::int AS n FROM series, unnest(genres) AS g
    WHERE ${excludeId == null ? sql`true` : sql`id <> ${excludeId}`} GROUP BY g ORDER BY n DESC, g`;
  const known = new Map();
  for (const r of rows) if (!known.has(genreKey(r.g))) known.set(genreKey(r.g), r.g);
  const out = new Map();
  for (const g of genres) {
    const std = TUR_ESLERI.get(genreKey(g));
    const name = std || known.get(genreKey(g)) || g;
    const k = genreKey(name);
    if (!k || out.has(k)) continue;
    out.set(k, name);
  }
  return [...out.values()];
}

function cleanChapter(b) {
  const out = {};
  if (b.number !== undefined) out.number = Math.round(b.number * 100) / 100;
  if (b.title !== undefined) out.title = b.title.trim();
  if (b.body !== undefined) out.body = b.body.replace(/\r\n/g, '\n');
  if (b.images !== undefined) {
    out.images = b.images.map(safeUrl);
    if (out.images.some((x) => !x)) fail(400, 'Sayfa görseli adreslerinden biri geçersiz.');
  }
  if (b.status !== undefined) out.status = b.status;
  if (b.publishedAt !== undefined) {
    if (b.publishedAt === null || b.publishedAt === '') out.published_at = null;
    else {
      const d = new Date(b.publishedAt);
      if (Number.isNaN(d.getTime())) fail(400, 'Yayın tarihi geçersiz.');
      out.published_at = d;
    }
  }
  return out;
}

const uniqueViolation = (err, msg) => { if (err.code === '23505') fail(409, msg); throw err; };

export default async function panelRoutes(app) {
  const sql = app.sql;

  // ---------------------------------------------------------------- seriler
  app.get('/api/panel/series', async (req) => {
    const me = requireRole(req, 'translator', 'admin');
    return sql`
      SELECT s.id, s.slug, s.title, s.type, s.status, s.featured, s.updated_at,
             count(c.id)::int AS chapter_count,
             count(c.id) FILTER (WHERE c.status = 'draft')::int AS draft_count
      FROM series s LEFT JOIN chapters c ON c.series_id = s.id
      WHERE ${me.role === 'admin'} OR s.id IN (SELECT series_id FROM series_members WHERE user_id = ${me.id})
      GROUP BY s.id ORDER BY s.updated_at DESC`;
  });

  app.get('/api/panel/series/:id', async (req) => {
    const id = Number(req.params.id);
    await requireSeriesAccess(sql, req, id);
    const [s] = await sql`SELECT * FROM series WHERE id = ${id}`;
    if (!s) fail(404, 'Seri bulunamadı.');
    return s;
  });

  // Panelde tür seçimi: hazır gruplar + sitede kullanılıp listede olmayan türler (çoktan aza)
  app.get('/api/panel/genres', async (req) => {
    requireRole(req, 'translator', 'admin');
    const rows = await sql`SELECT g, count(*)::int AS n FROM series, unnest(genres) AS g GROUP BY g ORDER BY n DESC, g`;
    const seen = new Set();
    const other = [];
    for (const r of rows) {
      const k = genreKey(r.g);
      if (TUR_ESLERI.has(k) || seen.has(k)) continue;
      seen.add(k);
      other.push(r.g);
    }
    return { groups: TUR_GRUPLARI, other };
  });

  app.post('/api/panel/series', { schema: { body: { ...seriesBody, required: ['title'] } } }, async (req, reply) => {
    requireRole(req, 'admin');
    const s = cleanSeries(req.body, false);
    if (s.genres) s.genres = await canonicalGenres(sql, s.genres);
    try {
      const [row] = await sql`INSERT INTO series ${sql(s)} RETURNING *`;
      reply.code(201);
      return row;
    } catch (err) { uniqueViolation(err, 'Bu adresle (slug) bir seri zaten var.'); }
  });

  app.put('/api/panel/series/:id', { schema: { body: seriesBody } }, async (req) => {
    requireRole(req, 'admin');
    const s = cleanSeries(req.body, true);
    if (!Object.keys(s).length) fail(400, 'Değişiklik yok.');
    if (s.genres) s.genres = await canonicalGenres(sql, s.genres, Number(req.params.id));
    try {
      const [row] = await sql`UPDATE series SET ${sql(s)}, updated_at = now() WHERE id = ${Number(req.params.id)} RETURNING *`;
      if (!row) fail(404, 'Seri bulunamadı.');
      return row;
    } catch (err) { if (err.statusCode) throw err; uniqueViolation(err, 'Bu adresle (slug) bir seri zaten var.'); }
  });

  app.delete('/api/panel/series/:id', async (req) => {
    requireRole(req, 'admin');
    const [row] = await sql`DELETE FROM series WHERE id = ${Number(req.params.id)} RETURNING id`;
    if (!row) fail(404, 'Seri bulunamadı.');
    return { ok: true };
  });

  // Seriye çevirmen atama: { usernames: ["ali", "ayse"] }
  app.get('/api/panel/series/:id/members', async (req) => {
    requireRole(req, 'admin');
    return sql`
      SELECT u.id, u.username, u.role FROM series_members m JOIN users u ON u.id = m.user_id
      WHERE m.series_id = ${Number(req.params.id)} ORDER BY u.username`;
  });

  app.put('/api/panel/series/:id/members', {
    schema: { body: { type: 'object', required: ['usernames'], additionalProperties: false, properties: { usernames: { type: 'array', maxItems: 50, items: str(24) } } } },
  }, async (req) => {
    requireRole(req, 'admin');
    const seriesId = Number(req.params.id);
    const names = [...new Set(req.body.usernames.map((n) => n.trim().toLowerCase()).filter(Boolean))];
    const users = names.length ? await sql`SELECT id, username, role FROM users WHERE lower(username) IN ${sql(names)}` : [];
    if (users.length !== names.length) {
      const found = new Set(users.map((u) => u.username.toLowerCase()));
      fail(400, 'Bulunamayan kullanıcı: ' + names.filter((n) => !found.has(n)).join(', '));
    }
    const notTranslator = users.filter((u) => u.role === 'reader');
    if (notTranslator.length) fail(400, 'Önce çevirmen rolü verilmeli: ' + notTranslator.map((u) => u.username).join(', '));
    await sql.begin(async (tx) => {
      await tx`DELETE FROM series_members WHERE series_id = ${seriesId}`;
      for (const u of users) await tx`INSERT INTO series_members (series_id, user_id) VALUES (${seriesId}, ${u.id})`;
    });
    return users;
  });

  // ---------------------------------------------------------------- bölümler
  app.get('/api/panel/series/:id/chapters', async (req) => {
    const id = Number(req.params.id);
    await requireSeriesAccess(sql, req, id);
    return sql`
      SELECT c.id, c.number, c.title, c.status, c.published_at, c.updated_at,
             char_length(c.body) AS length, cardinality(c.images) AS image_count, u.username AS created_by
      FROM chapters c LEFT JOIN users u ON u.id = c.created_by
      WHERE c.series_id = ${id} ORDER BY c.number DESC`;
  });

  async function chapterWithAccess(req) {
    const [c] = await sql`SELECT * FROM chapters WHERE id = ${Number(req.params.id)}`;
    if (!c) fail(404, 'Bölüm bulunamadı.');
    await requireSeriesAccess(sql, req, c.series_id);
    return c;
  }

  app.get('/api/panel/chapters/:id', async (req) => chapterWithAccess(req));

  app.post('/api/panel/series/:id/chapters', { schema: { body: { ...chapterBody, required: ['number'] } } }, async (req, reply) => {
    const seriesId = Number(req.params.id);
    const me = await requireSeriesAccess(sql, req, seriesId);
    const c = cleanChapter(req.body);
    c.series_id = seriesId;
    c.created_by = me.id;
    // "Yayınla" denip tarih verilmediyse hemen yayınla
    if (c.status === 'published' && !c.published_at) c.published_at = new Date();
    try {
      const [row] = await sql`INSERT INTO chapters ${sql(c)} RETURNING *`;
      await sql`UPDATE series SET updated_at = now() WHERE id = ${seriesId}`;
      reply.code(201);
      return row;
    } catch (err) { uniqueViolation(err, `${c.number}. bölüm bu seride zaten var.`); }
  });

  // Toplu bölüm ekleme: { chapters: [{ number, title, body }], status, publishedAt?, intervalHours?, existing: 'skip'|'replace' }
  // status 'published' + publishedAt verilirse ilk bölüm o zamanda, sonrakiler intervalHours arayla yayınlanır
  // (0 ya da boşsa hepsi aynı anda). Var olan bölüm numaraları atlanır ya da (replace) üzerine yazılır.
  // İstemci büyük işleri parçalara bölerek gönderir (istek başına en fazla 100 bölüm).
  app.post('/api/panel/series/:id/chapters/bulk', {
    schema: {
      body: {
        type: 'object', required: ['chapters'], additionalProperties: false,
        properties: {
          chapters: {
            type: 'array', minItems: 1, maxItems: 100,
            items: {
              type: 'object', required: ['number', 'body'], additionalProperties: false,
              properties: { number: chapterBody.properties.number, title: str(300), body: str(500_000) },
            },
          },
          status: { enum: ['draft', 'published'] },
          publishedAt: { type: ['string', 'null'], maxLength: 40 },
          intervalHours: { type: 'number', minimum: 0, maximum: 24 * 30 },
          existing: { enum: ['skip', 'replace'] },
        },
      },
    },
  }, async (req, reply) => {
    const seriesId = Number(req.params.id);
    const me = await requireSeriesAccess(sql, req, seriesId);
    const [s] = await sql`SELECT type FROM series WHERE id = ${seriesId}`;
    if (!s) fail(404, 'Seri bulunamadı.');
    if (s.type === 'manga') fail(400, 'Toplu ekleme sadece novel serileri için.');
    const status = req.body.status || 'draft';
    const replace = req.body.existing === 'replace';
    const list = req.body.chapters.map((x) => cleanChapter({ number: x.number, title: x.title ?? '', body: x.body }));
    const seen = new Set();
    for (const c of list) {
      if (!c.body.trim()) fail(400, `${c.number}. bölümün metni boş.`);
      if (seen.has(c.number)) fail(400, `${c.number}. bölüm listede birden fazla kez geçiyor.`);
      seen.add(c.number);
    }
    // Yayın zamanları: verilen ilk zamandan (yoksa şimdi) bölüm numarası sırasıyla, aralıklı
    let start = null;
    if (status === 'published') {
      start = req.body.publishedAt ? cleanChapter({ publishedAt: req.body.publishedAt }).published_at : new Date();
    }
    const step = (req.body.intervalHours || 0) * 3600_000;
    const order = [...list].sort((a, b) => a.number - b.number);
    order.forEach((c, i) => {
      c.status = status;
      c.published_at = start ? new Date(start.getTime() + i * step) : null;
    });

    const result = { created: [], replaced: [], skipped: [] };
    await sql.begin(async (tx) => {
      const nums = order.map((c) => c.number);
      const existing = await tx`SELECT id, number, status FROM chapters WHERE series_id = ${seriesId} AND number IN ${tx(nums)}`;
      const byNum = new Map(existing.map((r) => [Number(r.number), r]));
      for (const c of order) {
        const old = byNum.get(c.number);
        const oldId = old && old.id;
        if (oldId && !replace) { result.skipped.push(c.number); continue; }
        if (oldId) {
          await tx`UPDATE chapters SET title = ${c.title}, body = ${c.body}, status = ${c.status},
                   published_at = ${c.published_at}, updated_at = now() WHERE id = ${oldId}`;
          result.replaced.push(c.number);
        } else {
          await tx`INSERT INTO chapters ${tx({ ...c, series_id: seriesId, created_by: me.id })}`;
          result.created.push(c.number);
        }
      }
      if (result.created.length || result.replaced.length) await tx`UPDATE series SET updated_at = now() WHERE id = ${seriesId}`;
    });
    reply.code(result.created.length ? 201 : 200);
    return result;
  });

  // Taslakları toplu yayınla / zamanla: { from?, to? | ids?, publishedAt?, intervalHours? }
  // ids verilirse yalnızca o taslaklar, yoksa seçilen aralıktaki taslaklar numara sırasıyla; publishedAt yoksa hepsi şimdi (aralık verilirse şimdiden başlar).
  app.post('/api/panel/series/:id/chapters/publish', {
    schema: {
      body: {
        type: 'object', additionalProperties: false,
        properties: {
          from: { type: 'number', minimum: 0 }, to: { type: 'number', minimum: 0 },
          publishedAt: { type: ['string', 'null'], maxLength: 40 },
          intervalHours: { type: 'number', minimum: 0, maximum: 24 * 30 },
          ids: { type: 'array', items: { type: 'integer', minimum: 1 }, minItems: 1, maxItems: 5000 },
        },
      },
    },
  }, async (req) => {
    const seriesId = Number(req.params.id);
    await requireSeriesAccess(sql, req, seriesId);
    const { from = 0, to = 999999, ids } = req.body;
    const start = req.body.publishedAt ? cleanChapter({ publishedAt: req.body.publishedAt }).published_at : new Date();
    const step = (req.body.intervalHours || 0) * 3600_000;
    const rows = await sql.begin(async (tx) => {
      const drafts = await tx`
        SELECT id, number FROM chapters
        WHERE series_id = ${seriesId} AND status = 'draft'
          AND ${ids ? sql`id IN ${sql(ids)}` : sql`number >= ${from} AND number <= ${to}`}
        ORDER BY number FOR UPDATE`;
      for (const [i, c] of drafts.entries()) {
        await tx`UPDATE chapters SET status = 'published', published_at = ${new Date(start.getTime() + i * step)}, updated_at = now() WHERE id = ${c.id}`;
      }
      if (drafts.length) await tx`UPDATE series SET updated_at = now() WHERE id = ${seriesId}`;
      return drafts;
    });
    return { published: rows.map((r) => Number(r.number)) };
  });

  app.put('/api/panel/chapters/:id', { schema: { body: chapterBody } }, async (req) => {
    const old = await chapterWithAccess(req);
    const c = cleanChapter(req.body);
    if (!Object.keys(c).length) fail(400, 'Değişiklik yok.');
    // "Şimdi yayınla": tarih gönderilmemişse ya da açıkça boş gönderildiyse sunucunun saati kullanılır.
    // (Tarayıcının saati ileride olabilir; o zaman bölüm yanlışlıkla "zamanlanmış" kalırdı.)
    if ((c.status ?? old.status) === 'published' && (c.published_at === null || !(c.published_at ?? old.published_at))) {
      c.published_at = new Date();
    }
    try {
      const [row] = await sql`UPDATE chapters SET ${sql(c)}, updated_at = now() WHERE id = ${old.id} RETURNING *`;
      await sql`UPDATE series SET updated_at = now() WHERE id = ${old.series_id}`;
      return row;
    } catch (err) { uniqueViolation(err, `${c.number}. bölüm bu seride zaten var.`); }
  });

  app.delete('/api/panel/chapters/:id', async (req) => {
    const old = await chapterWithAccess(req);
    await sql`DELETE FROM chapters WHERE id = ${old.id}`;
    return { ok: true };
  });

  // ---------------------------------------------------------------- duyurular (admin)
  const annBody = {
    type: 'object', additionalProperties: false,
    properties: {
      title: str(200), body: str(2000), kind: { enum: ['info', 'important'] },
      link: nullableStr(500), linkText: nullableStr(60), active: { type: 'boolean' },
    },
  };
  const cleanAnn = (b) => {
    const o = {};
    if (b.title !== undefined) { o.title = b.title.trim(); if (!o.title) fail(400, 'Başlık boş olamaz.'); }
    if (b.body !== undefined) o.body = b.body.trim();
    if (b.kind !== undefined) o.kind = b.kind;
    if (b.link !== undefined) { o.link = safeUrl(b.link); if (b.link && !o.link) fail(400, 'Bağlantı geçersiz.'); }
    if (b.linkText !== undefined) o.link_text = b.linkText || null;
    if (b.active !== undefined) o.active = b.active;
    return o;
  };
  app.get('/api/panel/announcements', async (req) => {
    requireRole(req, 'admin');
    return sql`SELECT * FROM announcements ORDER BY created_at DESC`;
  });
  app.post('/api/panel/announcements', { schema: { body: { ...annBody, required: ['title'] } } }, async (req, reply) => {
    requireRole(req, 'admin');
    const [row] = await sql`INSERT INTO announcements ${sql(cleanAnn(req.body))} RETURNING *`;
    reply.code(201);
    return row;
  });
  app.put('/api/panel/announcements/:id', { schema: { body: annBody } }, async (req) => {
    requireRole(req, 'admin');
    const o = cleanAnn(req.body);
    if (!Object.keys(o).length) fail(400, 'Değişiklik yok.');
    const [row] = await sql`UPDATE announcements SET ${sql(o)} WHERE id = ${Number(req.params.id)} RETURNING *`;
    if (!row) fail(404, 'Duyuru bulunamadı.');
    return row;
  });
  app.delete('/api/panel/announcements/:id', async (req) => {
    requireRole(req, 'admin');
    await sql`DELETE FROM announcements WHERE id = ${Number(req.params.id)}`;
    return { ok: true };
  });

  // ---------------------------------------------------------------- blog (admin)
  const postBody = {
    type: 'object', additionalProperties: false,
    properties: {
      slug: str(80), title: str(200), author: str(100), excerpt: str(500), body: str(200_000),
      draft: { type: 'boolean' }, publishedAt: { type: ['string', 'null'], maxLength: 40 },
    },
  };
  const cleanPost = (b, partial) => {
    const o = {};
    if (b.title !== undefined) { o.title = b.title.trim(); if (!o.title) fail(400, 'Başlık boş olamaz.'); }
    if (!partial && !o.title) fail(400, 'Başlık gerekli.');
    if (b.slug !== undefined || !partial) {
      o.slug = (b.slug || slugify(b.title || '')).trim();
      if (!SLUG_RE.test(o.slug)) fail(400, 'Adres (slug) sadece küçük harf, rakam ve tire içerebilir.');
    }
    if (b.author !== undefined) o.author_name = b.author.trim();
    if (b.excerpt !== undefined) o.excerpt = b.excerpt.trim();
    if (b.body !== undefined) o.body = b.body.replace(/\r\n/g, '\n');
    if (b.draft !== undefined) o.draft = b.draft;
    if (b.publishedAt) {
      const d = new Date(b.publishedAt);
      if (Number.isNaN(d.getTime())) fail(400, 'Yayın tarihi geçersiz.');
      o.published_at = d;
    }
    return o;
  };
  app.get('/api/panel/posts', async (req) => {
    requireRole(req, 'admin');
    return sql`SELECT id, slug, title, author_name, excerpt, draft, published_at, created_at FROM posts ORDER BY published_at DESC`;
  });
  app.get('/api/panel/posts/:id', async (req) => {
    requireRole(req, 'admin');
    const [p] = await sql`SELECT * FROM posts WHERE id = ${Number(req.params.id)}`;
    if (!p) fail(404, 'Yazı bulunamadı.');
    return p;
  });
  app.post('/api/panel/posts', { schema: { body: { ...postBody, required: ['title'] } } }, async (req, reply) => {
    const me = requireRole(req, 'admin');
    const o = cleanPost(req.body, false);
    if (!o.author_name) o.author_name = me.username;
    try {
      const [row] = await sql`INSERT INTO posts ${sql(o)} RETURNING *`;
      reply.code(201);
      return row;
    } catch (err) { uniqueViolation(err, 'Bu adresle (slug) bir yazı zaten var.'); }
  });
  app.put('/api/panel/posts/:id', { schema: { body: postBody } }, async (req) => {
    requireRole(req, 'admin');
    const o = cleanPost(req.body, true);
    if (!Object.keys(o).length) fail(400, 'Değişiklik yok.');
    try {
      const [row] = await sql`UPDATE posts SET ${sql(o)} WHERE id = ${Number(req.params.id)} RETURNING *`;
      if (!row) fail(404, 'Yazı bulunamadı.');
      return row;
    } catch (err) { if (err.statusCode) throw err; uniqueViolation(err, 'Bu adresle (slug) bir yazı zaten var.'); }
  });
  app.delete('/api/panel/posts/:id', async (req) => {
    requireRole(req, 'admin');
    await sql`DELETE FROM posts WHERE id = ${Number(req.params.id)}`;
    return { ok: true };
  });

  // ---------------------------------------------------------------- kullanıcılar (admin)
  app.get('/api/panel/users', async (req) => {
    requireRole(req, 'admin');
    const q = String(req.query.q || '').trim().toLowerCase();
    return sql`
      SELECT id, username, role, banned, created_at, (totp_secret IS NOT NULL) AS two_factor,
             (SELECT count(*)::int FROM comments c WHERE c.user_id = users.id) AS comment_count
      FROM users
      WHERE ${q === ''} OR lower(username) LIKE ${'%' + q + '%'}
      ORDER BY created_at DESC LIMIT 100`;
  });

  app.put('/api/panel/users/:id', {
    schema: {
      body: {
        type: 'object', additionalProperties: false,
        properties: { role: { enum: ['reader', 'translator', 'admin'] }, banned: { type: 'boolean' } },
      },
    },
  }, async (req) => {
    const me = requireRole(req, 'admin');
    const id = Number(req.params.id);
    if (id === me.id) fail(400, 'Kendi rolünü ya da durumunu değiştiremezsin.');
    const o = {};
    if (req.body.role !== undefined) o.role = req.body.role;
    if (req.body.banned !== undefined) o.banned = req.body.banned;
    if (!Object.keys(o).length) fail(400, 'Değişiklik yok.');
    const [u] = await sql`UPDATE users SET ${sql(o)} WHERE id = ${id} RETURNING id, username, role, banned`;
    if (!u) fail(404, 'Kullanıcı bulunamadı.');
    if (u.banned) await sql`DELETE FROM sessions WHERE user_id = ${id}`;
    if (u.role === 'reader') await sql`DELETE FROM series_members WHERE user_id = ${id}`;
    return u;
  });

  // Parolasını unutan kullanıcıya geçici parola (yönetici kullanıcıya iletir)
  app.post('/api/panel/users/:id/reset-password', async (req) => {
    const me = requireRole(req, 'admin');
    const id = Number(req.params.id);
    if (id === me.id) fail(400, 'Kendi parolanı menüdeki "Parolamı değiştir" ile değiştir.');
    const temp = randomBytes(9).toString('base64url'); // 12 karakter
    const [u] = await sql`UPDATE users SET password_hash = ${await hashPassword(temp)} WHERE id = ${id} RETURNING id, username`;
    if (!u) fail(404, 'Kullanıcı bulunamadı.');
    await sql`DELETE FROM sessions WHERE user_id = ${id}`;
    return { username: u.username, password: temp };
  });

  // Telefonunu kaybeden ve kurtarma kodu da olmayan kullanıcının iki adımlı doğrulamasını kapat
  app.post('/api/panel/users/:id/reset-2fa', async (req) => {
    const me = requireRole(req, 'admin');
    const id = Number(req.params.id);
    if (id === me.id) fail(400, 'Kendi iki adımlı doğrulamanı menüden kapatabilirsin.');
    const [u] = await sql`
      UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_last_step = 0, totp_recovery = '{}'
      WHERE id = ${id} RETURNING id, username`;
    if (!u) fail(404, 'Kullanıcı bulunamadı.');
    await sql`DELETE FROM sessions WHERE user_id = ${id}`;
    return { username: u.username };
  });

  // ---------------------------------------------------------------- şikâyetler (admin)
  app.get('/api/panel/reports', async (req) => {
    requireRole(req, 'admin');
    return sql`
      SELECT r.id, r.reason, r.created_at, c.id AS comment_id, c.body, c.deleted, cu.username AS author,
             ru.username AS reporter, s.slug AS series, ch.number AS chapter
      FROM reports r
      JOIN comments c ON c.id = r.comment_id
      JOIN users cu ON cu.id = c.user_id
      JOIN users ru ON ru.id = r.reporter_id
      JOIN series s ON s.id = c.series_id
      LEFT JOIN chapters ch ON ch.id = c.chapter_id
      WHERE NOT r.resolved ORDER BY r.created_at ASC LIMIT 200`;
  });

  app.post('/api/panel/reports/:id/resolve', {
    schema: { body: { type: 'object', additionalProperties: false, properties: { deleteComment: { type: 'boolean' } } } },
  }, async (req) => {
    requireRole(req, 'admin');
    const [r] = await sql`UPDATE reports SET resolved = true WHERE id = ${Number(req.params.id)} RETURNING comment_id`;
    if (!r) fail(404, 'Şikâyet bulunamadı.');
    if (req.body?.deleteComment) {
      await sql`UPDATE comments SET deleted = true WHERE id = ${r.comment_id}`;
      await sql`UPDATE reports SET resolved = true WHERE comment_id = ${r.comment_id}`;
    }
    return { ok: true };
  });

  app.get('/api/panel/stats', async (req) => {
    requireRole(req, 'admin');
    const [s] = await sql`
      SELECT (SELECT count(*)::int FROM users) AS users,
             (SELECT count(*)::int FROM series) AS series,
             (SELECT count(*)::int FROM chapters WHERE status = 'published') AS chapters,
             (SELECT count(*)::int FROM comments WHERE NOT deleted) AS comments,
             (SELECT count(*)::int FROM reports WHERE NOT resolved) AS open_reports,
             (SELECT coalesce(sum(count), 0)::int FROM chapter_views WHERE day = current_date) AS views_today`;
    return s;
  });
}
