// Panelden toplu bölüm ekleme (/api/panel/series/:id/chapters/bulk).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.OCTO_TEST_NO_LIMITS = '1';
process.env.ALLOWED_ORIGINS = 'https://octonovel.com';
const { connect, migrate } = await import('../src/db.js');
const { buildApp } = await import('../src/app.js');

let sql, app, seriesId, mangaId;
const jar = {};

const call = async (who, method, url, body) => {
  const r = await app.inject({
    method, url, payload: body ? JSON.stringify(body) : undefined,
    headers: { ...(jar[who] ? { cookie: jar[who] } : {}), 'content-type': 'application/json', origin: 'https://octonovel.com' },
  });
  const set = r.headers['set-cookie'];
  if (set) jar[who] = (Array.isArray(set) ? set : [set])[0].split(';')[0];
  return { status: r.statusCode, body: r.json() };
};
const bulk = (who, body, id = seriesId) => call(who, 'POST', `/api/panel/series/${id}/chapters/bulk`, body);
const pub = async () => ((await call('okur', 'GET', '/api/catalog')).body.find((s) => s.title === 'Toplu Seri')?.chapters || []).map((c) => c.number);
const rows = () => sql`SELECT number::float AS n, title, body, status, published_at FROM chapters WHERE series_id = ${seriesId} ORDER BY number`;

before(async () => {
  sql = connect({ database: process.env.DB_NAME || 'octonovel_test' });
  await sql.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(sql, () => {});
  app = await buildApp({ sql });
  for (const u of ['yonetici', 'cevirmen', 'okur']) await call(u, 'POST', '/api/auth/register', { username: u, password: 'parola-123456' });
  await sql`UPDATE users SET role = 'admin' WHERE username = 'yonetici'`;
  await sql`UPDATE users SET role = 'translator' WHERE username = 'cevirmen'`;
  seriesId = (await call('yonetici', 'POST', '/api/panel/series', { title: 'Toplu Seri', author: 'X' })).body.id;
  mangaId = (await call('yonetici', 'POST', '/api/panel/series', { title: 'Manga Seri', type: 'manga' })).body.id;
});
after(async () => { await app.close(); await sql.end({ timeout: 5 }); });

test('taslak olarak toplu ekler', async () => {
  const r = await bulk('yonetici', { chapters: [{ number: 2, title: 'İki', body: 'b' }, { number: 1, title: 'Bir', body: 'a' }] });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.deepEqual(r.body, { created: [1, 2], replaced: [], skipped: [] });
  const all = await rows();
  assert.deepEqual(all.map((c) => [c.n, c.title, c.status]), [[1, 'Bir', 'draft'], [2, 'İki', 'draft']]);
  assert.deepEqual(await pub(), []);
});

test('var olanları atlar ya da üzerine yazar', async () => {
  let r = await bulk('yonetici', { chapters: [{ number: 2, title: 'Yeni İki', body: 'yeni' }, { number: 3, body: 'c' }] });
  assert.deepEqual(r.body, { created: [3], replaced: [], skipped: [2] });
  assert.equal((await rows()).find((c) => c.n === 2).body, 'b');
  r = await bulk('yonetici', { chapters: [{ number: 2, title: 'Yeni İki', body: 'yeni' }], existing: 'replace', status: 'published' });
  assert.deepEqual(r.body, { created: [], replaced: [2], skipped: [] });
  const two = (await rows()).find((c) => c.n === 2);
  assert.equal(two.body, 'yeni');
  assert.equal(two.status, 'published');
  assert.ok(two.published_at <= new Date());
});

test('zamanlamada bölümler numara sırasıyla aralıklı yayınlanır', async () => {
  const start = new Date(Date.now() + 86400_000);
  const r = await bulk('yonetici', {
    chapters: [{ number: 12, body: 'x' }, { number: 10, body: 'x' }, { number: 11, body: 'x' }],
    status: 'published', publishedAt: start.toISOString(), intervalHours: 6,
  });
  assert.equal(r.status, 201);
  const t = (await rows()).filter((c) => c.n >= 10).map((c) => c.published_at.getTime() - start.getTime());
  assert.deepEqual(t, [0, 6 * 3600_000, 12 * 3600_000]);
  const visible = await pub();
  assert.ok(visible.includes(2), 'yayınlanan 2. bölüm görünmeli');
  assert.ok(!visible.includes(10), 'ileri tarihli bölüm görünmemeli');
});

test('hatalı istekler reddedilir', async () => {
  assert.equal((await bulk('yonetici', { chapters: [{ number: 20, body: 'a' }, { number: 20, body: 'b' }] })).status, 400);
  assert.equal((await bulk('yonetici', { chapters: [{ number: 21, body: '   ' }] })).status, 400);
  assert.equal((await bulk('yonetici', { chapters: [] })).status, 400);
  assert.equal((await bulk('yonetici', { chapters: [{ number: 1, body: 'a' }] }, mangaId)).status, 400);
  const many = Array.from({ length: 101 }, (_, i) => ({ number: 100 + i, body: 'x' }));
  assert.equal((await bulk('yonetici', { chapters: many })).status, 400);
  assert.equal((await rows()).filter((c) => c.n >= 20).length, 0, 'hiçbiri eklenmemeli');
});

test('yetki: okur ve üye olmayan çevirmen ekleyemez, üye çevirmen ekler', async () => {
  assert.equal((await bulk('okur', { chapters: [{ number: 30, body: 'a' }] })).status, 403);
  assert.equal((await bulk('cevirmen', { chapters: [{ number: 30, body: 'a' }] })).status, 403);
  await call('yonetici', 'PUT', `/api/panel/series/${seriesId}/members`, { usernames: ['cevirmen'] });
  const r = await bulk('cevirmen', { chapters: [{ number: 30, body: 'a' }] });
  assert.equal(r.status, 201);
});

// ------------------------------------------------------------ otomasyon anahtarı (çeviri botu)
const { newApiToken } = await import('../src/auth.js');
const withToken = async (token, method, url, body, extra = {}) => {
  const r = await app.inject({
    method, url, payload: body ? JSON.stringify(body) : undefined,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...extra },
  });
  return { status: r.statusCode, body: r.json() };
};
let botToken;

test('otomasyon anahtarı: sadece izinli uçlar, sadece taslak', async () => {
  await call('bot', 'POST', '/api/auth/register', { username: 'ceviri_botu', password: 'parola-123456' });
  const [bot] = await sql`UPDATE users SET role = 'translator' WHERE username = 'ceviri_botu' RETURNING id`;
  await sql`INSERT INTO series_members (series_id, user_id) VALUES (${seriesId}, ${bot.id})`;
  const t = newApiToken();
  await sql`INSERT INTO api_tokens (user_id, name, token_hash) VALUES (${bot.id}, 'test', ${t.hash})`;
  botToken = t.token;

  assert.equal((await withToken(botToken, 'GET', '/api/me')).body.user.username, 'ceviri_botu');
  assert.equal((await withToken(botToken, 'GET', `/api/panel/series/${seriesId}/chapters`)).status, 200);
  let r = await withToken(botToken, 'POST', `/api/panel/series/${seriesId}/chapters/bulk`, { chapters: [{ number: 40, title: 'Kırk', body: 'metin' }] });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  // Yayınlama ve diğer uçlar yasak
  assert.equal((await withToken(botToken, 'POST', `/api/panel/series/${seriesId}/chapters/bulk`, { chapters: [{ number: 41, body: 'x' }], status: 'published' })).status, 403);
  // Diğer uçlarda anahtar yok sayılır: ziyaretçi gibi davranılır (giriş gerekir)
  assert.equal((await withToken(botToken, 'POST', `/api/panel/series/${seriesId}/chapters/publish`, {})).status, 401);
  assert.equal((await withToken(botToken, 'DELETE', `/api/panel/series/${seriesId}`, {})).status, 401);
  assert.equal((await withToken(botToken, 'GET', '/api/panel/users')).status, 401);
  assert.equal((await withToken(botToken, 'GET', '/api/catalog')).status, 200);
  assert.equal((await withToken('octo_' + 'x'.repeat(43), 'GET', '/api/catalog')).status, 200);
  // Yayında olan bölümün üzerine yazamaz, taslağın üzerine yazabilir
  r = await withToken(botToken, 'POST', `/api/panel/series/${seriesId}/chapters/bulk`, {
    chapters: [{ number: 2, body: 'bot yazdı' }, { number: 40, title: 'Kırk (düzeltme)', body: 'yeni metin' }], existing: 'replace',
  });
  assert.deepEqual(r.body, { created: [], replaced: [40], skipped: [2] });
  const all = await rows();
  assert.equal(all.find((c) => c.n === 2).body, 'yeni');
  assert.equal(all.find((c) => c.n === 40).title, 'Kırk (düzeltme)');
  assert.equal(all.find((c) => c.n === 40).status, 'draft');
});

test('otomasyon anahtarı: geçersiz, silinmiş ya da yetkisi alınmış anahtar reddedilir', async () => {
  assert.equal((await withToken('octo_' + 'x'.repeat(43), 'GET', '/api/me')).status, 401);
  assert.equal((await withToken('rastgele', 'GET', '/api/me')).status, 401);
  await sql`UPDATE users SET role = 'reader' WHERE username = 'ceviri_botu'`;
  assert.equal((await withToken(botToken, 'GET', '/api/me')).status, 401);
  await sql`UPDATE users SET role = 'translator' WHERE username = 'ceviri_botu'`;
  assert.equal((await withToken(botToken, 'GET', '/api/me')).status, 200);
  await sql`DELETE FROM api_tokens`;
  assert.equal((await withToken(botToken, 'GET', '/api/me')).status, 401);
});

test('taslakları toplu yayınla: aralık ve zamanlama', async () => {
  await bulk('yonetici', { chapters: [50, 51, 52, 53].map((n) => ({ number: n, body: 'x' })) });
  const start = new Date(Date.now() + 3600_000);
  let r = await call('yonetici', 'POST', `/api/panel/series/${seriesId}/chapters/publish`, { from: 51, to: 52, publishedAt: start.toISOString(), intervalHours: 2 });
  assert.deepEqual(r.body, { published: [51, 52] });
  const all = await rows();
  assert.equal(all.find((c) => c.n === 50).status, 'draft');
  assert.equal(all.find((c) => c.n === 52).published_at.getTime() - start.getTime(), 2 * 3600_000);
  r = await call('yonetici', 'POST', `/api/panel/series/${seriesId}/chapters/publish`, { from: 53, to: 53 });
  assert.deepEqual(r.body, { published: [53] });
  assert.ok((await pub()).includes(53));
  assert.equal((await call('okur', 'POST', `/api/panel/series/${seriesId}/chapters/publish`, {})).status, 403);
});

test('taslakları toplu yayınla: seçilen bölümler (ids)', async () => {
  await bulk('yonetici', { chapters: [60, 61, 62].map((n) => ({ number: n, body: 'x' })) });
  const ids = Object.fromEntries((await sql`SELECT id, number::float AS n FROM chapters WHERE series_id = ${seriesId}`).map((c) => [c.n, c.id]));
  // 61 seçilmedi; 53 zaten yayında; başka bir serinin bölüm kimliği de yok sayılır
  const [other] = await sql`SELECT id FROM chapters WHERE series_id <> ${seriesId} LIMIT 1`;
  const r = await call('yonetici', 'POST', `/api/panel/series/${seriesId}/chapters/publish`, {
    ids: [ids[62], ids[60], ids[53], ...(other ? [other.id] : [])],
  });
  assert.deepEqual(r.body, { published: [60, 62] });
  const all = await rows();
  assert.equal(all.find((c) => c.n === 61).status, 'draft');
  assert.equal((await call('yonetici', 'POST', `/api/panel/series/${seriesId}/chapters/publish`, { ids: [] })).status, 400);
});
