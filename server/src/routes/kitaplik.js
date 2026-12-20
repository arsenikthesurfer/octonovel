// Okur kitaplığının hesapla eşitlenmesi (giriş yapmış okurlar).
//   GET /api/me/library   kayıtlı kitaplık ve sürümü: { data, rev }
//   PUT /api/me/library   { data, rev }: rev, istemcinin son gördüğü sürüm. Arada başka cihaz yazdıysa
//                         409 + güncel { data, rev } döner; istemci birleştirip yeniden gönderir.
// Biçim (v: 2): favoriler ve silinen favoriler zaman damgalı (silme başka cihazdan geri gelmesin),
// kaldığın yer ve okunanlar bölümün kalıcı kimliğiyle (sıra değil) tutulur.
import { requireUser } from '../auth.js';
import { fail, rateLimiter } from '../util.js';

const MAX_BYTES = 256 * 1024;
const putLimit = rateLimiter({ limit: 60, windowMs: 60_000 });
const SERIES_ID = '^[A-Za-z0-9_-]{1,120}$';
const stamp = { type: 'number', minimum: 0, maximum: 1e14 };
const chapterKey = { type: 'number', minimum: 0, maximum: 1e10 };
const bySeries = (schema, max = 1000) => ({
  type: 'object', maxProperties: max, propertyNames: { pattern: SERIES_ID }, additionalProperties: schema,
});

const libraryBody = {
  type: 'object', required: ['data', 'rev'], additionalProperties: false,
  properties: {
    rev: { type: 'integer', minimum: 0 },
    data: {
      type: 'object', required: ['v'], additionalProperties: false,
      properties: {
        v: { const: 2 },
        favs: bySeries(stamp),     // { seri: eklenme zamanı }
        unfav: bySeries(stamp),    // { seri: kaldırılma zamanı }
        progress: bySeries({       // { seri: { c: bölüm kimliği, pos, t } }
          type: 'object', required: ['c'], additionalProperties: false,
          properties: { c: chapterKey, pos: { type: 'number', minimum: 0, maximum: 1e9 }, t: stamp },
        }),
        read: bySeries({ type: 'array', maxItems: 5000, items: chapterKey }),  // { seri: [bölüm kimlikleri] }
      },
    },
  },
};

export default async function kitaplikRoutes(app) {
  const sql = app.sql;

  app.get('/api/me/library', async (req) => {
    const me = requireUser(req);
    const [r] = await sql`SELECT data, rev, updated_at FROM user_library WHERE user_id = ${me.id}`;
    return r ? { data: r.data, rev: r.rev, updated: r.updated_at } : { data: null, rev: 0, updated: null };
  });

  app.put('/api/me/library', { schema: { body: libraryBody } }, async (req, reply) => {
    const me = requireUser(req);
    if (!putLimit(String(me.id))) fail(429, 'Çok sık kaydediliyor; biraz sonra tekrar denenecek.');
    const b = req.body.data;
    const data = {
      v: 2,
      favs: b.favs || {},
      unfav: b.unfav || {},
      progress: b.progress || {},
      read: Object.fromEntries(Object.entries(b.read || {}).map(([k, v]) => [k, [...new Set(v)].sort((x, y) => x - y)])),
    };
    if (Buffer.byteLength(JSON.stringify(data)) > MAX_BYTES) fail(413, 'Kitaplık çok büyük.');
    const base = req.body.rev;
    // Sürüm eşleşirse yaz (kayıt yoksa ve rev 0 ise oluştur); değilse güncel hali döndür
    const [r] = await sql`
      INSERT INTO user_library (user_id, data, rev) VALUES (${me.id}, ${sql.json(data)}, 1)
      ON CONFLICT (user_id) DO UPDATE SET data = EXCLUDED.data, rev = user_library.rev + 1, updated_at = now()
        WHERE user_library.rev = ${base}
      RETURNING rev, updated_at`;
    if (r) return { ok: true, rev: r.rev, updated: r.updated_at };
    const [cur] = await sql`SELECT data, rev FROM user_library WHERE user_id = ${me.id}`;
    reply.code(409);
    return { error: 'Kitaplık başka bir cihazdan değişti.', data: cur ? cur.data : null, rev: cur ? cur.rev : 0 };
  });
}
