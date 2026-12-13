// Panelin "Taslak -> Yayınla" akışı: ön yüzün gönderdiği yükün aynısıyla.
// Çalıştırma: DB_HOST=/var/run/postgresql DB_USER=... DB_NAME=octonovel_test npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.OCTO_TEST_NO_LIMITS = '1';
process.env.ALLOWED_ORIGINS = 'https://octonovel.com';
const { connect, migrate } = await import('../src/db.js');
const { buildApp } = await import('../src/app.js');

let sql, app, cookie = '', seriesId;

const call = async (method, url, body) => {
  const r = await app.inject({
    method, url, payload: body ? JSON.stringify(body) : undefined,
    headers: { ...(cookie ? { cookie } : {}), 'content-type': 'application/json', origin: 'https://octonovel.com' },
  });
  const set = r.headers['set-cookie'];
  if (set) cookie = (Array.isArray(set) ? set : [set])[0].split(';')[0];
  return { status: r.statusCode, body: r.json() };
};
const visible = async () => (await call('GET', '/api/catalog')).body[0].chapters.map((c) => c.number);

before(async () => {
  sql = connect({ database: process.env.DB_NAME || 'octonovel_test' });
  await sql.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(sql, () => {});
  app = await buildApp({ sql });
  await call('POST', '/api/auth/register', { username: 'yonetici', password: 'parola-123456' });
  await sql`UPDATE users SET role = 'admin'`;
  seriesId = (await call('POST', '/api/panel/series', { title: 'Deneme Serisi', author: 'X' })).body.id;
});
after(async () => { await app.close(); await sql.end({ timeout: 5 }); });

test('taslak bölüm "Yayınla" ile hemen görünür', async () => {
  const ch = await call('POST', `/api/panel/series/${seriesId}/chapters`, { number: 1, title: 'Bir', status: 'draft', publishedAt: null, body: 'metin' });
  assert.equal(ch.status, 201);
  assert.deepEqual(await visible(), []);
  // Panelin gönderdiği: tarih boş, sunucu kendi saatini koyar
  const r = await call('PUT', `/api/panel/chapters/${ch.body.id}`, { number: 1, title: 'Bir', status: 'published', publishedAt: null, body: 'metin' });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.ok(new Date(r.body.published_at) <= new Date());
  assert.deepEqual(await visible(), [1]);
});

test('bilgisayarın saati ileride olsa bile zamanlanmış kalmaz', async () => {
  // Eski panel sürümü tarayıcı saatini gönderiyordu: saati 1 saat ileride olan bir bilgisayar
  const ileri = new Date(Date.now() + 3600_000).toISOString();
  const ch = await call('POST', `/api/panel/series/${seriesId}/chapters`, { number: 2, status: 'published', publishedAt: ileri, body: 'metin' });
  assert.equal(ch.status, 201);
  assert.deepEqual(await visible(), [1], 'ileri tarihli bölüm zamanlanmış sayılır');
  // Kullanıcı tekrar "Yayınla" seçer: yeni panel tarihi boş gönderir, hemen yayınlanmalı
  const r = await call('PUT', `/api/panel/chapters/${ch.body.id}`, { number: 2, status: 'published', publishedAt: null, body: 'metin' });
  assert.equal(r.status, 200);
  assert.deepEqual(await visible(), [1, 2]);
});

test('zamanlama ve taslağa geri alma bozulmadı', async () => {
  const ileri = new Date(Date.now() + 86400_000).toISOString();
  const ch = await call('POST', `/api/panel/series/${seriesId}/chapters`, { number: 3, status: 'published', publishedAt: ileri, body: 'metin' });
  assert.equal(new Date(ch.body.published_at).toISOString(), ileri, 'zamanlama tarihi korunur');
  assert.deepEqual(await visible(), [1, 2]);
  const geri = await call('PUT', `/api/panel/chapters/${ch.body.id}`, { status: 'draft', publishedAt: null });
  assert.equal(geri.body.status, 'draft');
  assert.equal(geri.body.published_at, null);
  // Durum değişmeden sadece metin düzenlemek yayın tarihine dokunmaz
  const once = (await call('GET', '/api/panel/chapters/' + (await sql`SELECT id FROM chapters WHERE number = 1`)[0].id)).body.published_at;
  const id1 = (await sql`SELECT id FROM chapters WHERE number = 1`)[0].id;
  await call('PUT', `/api/panel/chapters/${id1}`, { body: 'düzeltilmiş metin' });
  assert.equal((await call('GET', `/api/panel/chapters/${id1}`)).body.published_at, once);
});
