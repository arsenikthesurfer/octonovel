// Okur kitaplığının hesapla eşitlenmesi (giriş yapmış okurlar).
//   GET /api/me/library   kayıtlı kitaplık
//   PUT /api/me/library   kitaplığın tamamını kaydet (birleştirmeyi tarayıcı yapar)
import { requireUser } from '../auth.js';
import { fail, rateLimiter } from '../util.js';

const MAX_BYTES = 256 * 1024;
const putLimit = rateLimiter({ limit: 60, windowMs: 60_000 });
const SERIES_ID = '^[A-Za-z0-9_-]{1,120}$';

const libraryBody = {
  type: 'object', additionalProperties: false,
  properties: {
    favs: { type: 'array', maxItems: 1000, items: { type: 'string', pattern: SERIES_ID } },
    // { seri: { ch, pos, t } }
    progress: {
      type: 'object', maxProperties: 1000,
      propertyNames: { pattern: SERIES_ID },
      additionalProperties: {
        type: 'object', additionalProperties: false,
        properties: {
          ch: { type: 'integer', minimum: 0, maximum: 100000 },
          pos: { type: 'number', minimum: 0, maximum: 1e9 },
          t: { type: 'number', minimum: 0, maximum: 1e14 },
        },
      },
    },
    // { seri: [okunan bölüm sıraları] }
    read: {
      type: 'object', maxProperties: 1000,
      propertyNames: { pattern: SERIES_ID },
      additionalProperties: { type: 'array', maxItems: 5000, items: { type: 'integer', minimum: 0, maximum: 100000 } },
    },
  },
};

export default async function kitaplikRoutes(app) {
  const sql = app.sql;

  app.get('/api/me/library', async (req) => {
    const me = requireUser(req);
    const [r] = await sql`SELECT data, updated_at FROM user_library WHERE user_id = ${me.id}`;
    return r ? { data: r.data, updated: r.updated_at } : { data: null, updated: null };
  });

  app.put('/api/me/library', { schema: { body: libraryBody } }, async (req) => {
    const me = requireUser(req);
    if (!putLimit(String(me.id))) fail(429, 'Çok sık kaydediliyor; biraz sonra tekrar denenecek.');
    const data = {
      favs: [...new Set(req.body.favs || [])],
      progress: req.body.progress || {},
      read: Object.fromEntries(Object.entries(req.body.read || {}).map(([k, v]) => [k, [...new Set(v)].sort((a, b) => a - b)])),
    };
    if (Buffer.byteLength(JSON.stringify(data)) > MAX_BYTES) fail(413, 'Kitaplık çok büyük.');
    const [r] = await sql`
      INSERT INTO user_library (user_id, data) VALUES (${me.id}, ${sql.json(data)})
      ON CONFLICT (user_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()
      RETURNING updated_at`;
    return { ok: true, updated: r.updated_at };
  });
}
