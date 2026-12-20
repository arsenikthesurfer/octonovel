// Sayfa adresleri (paylaşım önizlemesi), sitemap, RSS, kitaplık eşitleme ve kapak yükleme.
// Çalıştırma: DB_HOST=/var/run/postgresql DB_USER=... DB_NAME=octonovel_test npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

process.env.OCTO_TEST_NO_LIMITS = '1';
process.env.ALLOWED_ORIGINS = 'https://octonovel.com';
const uploadDir = await mkdtemp(path.join(os.tmpdir(), 'octo-yukleme-'));
process.env.UPLOAD_DIR = uploadDir;
const { connect, migrate } = await import('../src/db.js');
const { buildApp } = await import('../src/app.js');

let sql, app;
const cookies = {};

const call = async (who, method, url, body, headers = {}) => {
  const raw = Buffer.isBuffer(body);
  const r = await app.inject({
    method, url, payload: raw ? body : body ? JSON.stringify(body) : undefined,
    headers: {
      ...(cookies[who] ? { cookie: cookies[who] } : {}),
      ...(body && !raw ? { 'content-type': 'application/json' } : {}),
      origin: 'https://octonovel.com', ...headers,
    },
  });
  const set = r.headers['set-cookie'];
  if (set && who) cookies[who] = (Array.isArray(set) ? set : [set])[0].split(';')[0];
  return r;
};
const json = (r) => r.json();

before(async () => {
  sql = connect({ database: process.env.DB_NAME || 'octonovel_test' });
  await sql.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(sql, () => {});
  app = await buildApp({ sql });
  await call('admin', 'POST', '/api/auth/register', { username: 'yonetici', password: 'parola-123456' });
  await sql`UPDATE users SET role = 'admin'`;
  await call('okur', 'POST', '/api/auth/register', { username: 'okur1', password: 'parola-123456' });
  const s = json(await call('admin', 'POST', '/api/panel/series', {
    title: 'Ebedî <Gece>', slug: 'ebedi-gece', author: 'Yazar', synopsis: '**Karanlık** bir dünyada "geçen" hikâye.', cover: 'https://ornek.com/kapak.jpg',
  }));
  for (const n of [1, 2]) {
    await call('admin', 'POST', `/api/panel/series/${s.id}/chapters`, { number: n, title: `Başlık ${n}`, status: 'published', publishedAt: null, body: `# Bölüm ${n}\n\nİlk paragraf ${n}.` });
  }
  await call('admin', 'POST', `/api/panel/series/${s.id}/chapters`, { number: 3, title: 'Taslak', status: 'draft', publishedAt: null, body: 'gizli' });
});
after(async () => { await app.close(); await sql.end({ timeout: 5 }); await rm(uploadDir, { recursive: true, force: true }); });

test('seri sayfası kendi başlığı, açıklaması ve kapağıyla döner', async () => {
  const r = await call(null, 'GET', '/seri/ebedi-gece');
  assert.equal(r.statusCode, 200);
  assert.match(r.headers['content-type'], /text\/html/);
  const h = r.body;
  assert.match(h, /<title>Ebedî &lt;Gece&gt; — Octonovel<\/title>/);
  assert.match(h, /<meta property="og:image" content="https:\/\/ornek.com\/kapak.jpg">/);
  assert.match(h, /<meta name="description" content="Karanlık bir dünyada &quot;geçen&quot; hikâye.">/);
  assert.match(h, /<link rel="canonical" href="https:\/\/octonovel.com\/seri\/ebedi-gece">/);
  assert.match(h, /application\/ld\+json/);
  assert.doesNotMatch(h, /<\/script><script/); // JSON-LD dışarı taşamaz
  assert.equal((h.match(/<title>/g) || []).length, 1);
  assert.match(h, /<script src="\/app.js/); // sayfanın geri kalanı aynı
});

test('bölüm sayfası, sıra numarasıyla; taslak ve olmayan sayfalar 404', async () => {
  const r = await call(null, 'GET', '/oku/ebedi-gece/2');
  assert.equal(r.statusCode, 200);
  assert.match(r.body, /<title>Ebedî &lt;Gece&gt; — Bölüm 2: Başlık 2 — Octonovel<\/title>/);
  assert.match(r.body, /content="Bölüm 2 İlk paragraf 2."/);
  for (const u of ['/oku/ebedi-gece/3', '/seri/yok', '/blog/yok', '/rastgele/adres']) {
    const x = await call(null, 'GET', u);
    assert.equal(x.statusCode, 404, u);
    assert.match(x.body, /noindex/);
  }
  assert.equal((await call(null, 'GET', '/eski-dosya.png')).statusCode, 404);
  // Ana sayfa ve sabit sayfalar
  assert.equal((await call(null, 'GET', '/')).statusCode, 200);
  assert.match((await call(null, 'GET', '/sss')).body, /<title>Sıkça Sorulan Sorular — Octonovel<\/title>/);
  assert.match((await call(null, 'GET', '/panel/seriler')).body, /noindex/);
  // API adresleri sayfaya dönüşmez
  const api = await call(null, 'GET', '/api/olmayan');
  assert.equal(api.statusCode, 404);
  assert.match(api.headers['content-type'], /json/);
});

test('sitemap ve RSS sadece yayınlanmış içeriği listeler', async () => {
  const rb = await call(null, 'GET', '/robots.txt');
  assert.equal(rb.statusCode, 200);
  assert.match(rb.body, /Disallow: \/api\/\n/);
  assert.match(rb.body, /Sitemap: https:\/\/octonovel.com\/sitemap.xml/);
  const sm = await call(null, 'GET', '/sitemap.xml');
  assert.equal(sm.statusCode, 200);
  assert.match(sm.headers['content-type'], /xml/);
  assert.match(sm.body, /<loc>https:\/\/octonovel.com\/seri\/ebedi-gece<\/loc>/);
  assert.match(sm.body, /\/oku\/ebedi-gece\/2</);
  assert.doesNotMatch(sm.body, /\/oku\/ebedi-gece\/3</);
  const rss = await call(null, 'GET', '/rss.xml');
  assert.equal(rss.statusCode, 200);
  assert.match(rss.body, /<rss version="2.0"/);
  assert.match(rss.body, /<link>https:\/\/octonovel.com\/oku\/ebedi-gece\/1<\/link>/);
  assert.doesNotMatch(rss.body, /gizli/);
  assert.match(rss.body, /Ebedî &lt;Gece&gt; — Bölüm 2: Başlık 2/);
});

test('kitaplık hesapla eşitlenir; başkası göremez; sürüm çakışması 409', async () => {
  assert.equal((await call(null, 'GET', '/api/me/library')).statusCode, 401);
  const bos = json(await call('okur', 'GET', '/api/me/library'));
  assert.deepEqual([bos.data, bos.rev], [null, 0]);
  const data = { v: 2, favs: { 'ebedi-gece': 5 }, unfav: { 'baska': 7 }, progress: { 'ebedi-gece': { c: 12, pos: 0.4, t: 1765000000000 } }, read: { 'ebedi-gece': [12, 11, 12] } };
  const put = await call('okur', 'PUT', '/api/me/library', { data, rev: 0 });
  assert.equal(put.statusCode, 200, put.body);
  assert.equal(json(put).rev, 1);
  const got = json(await call('okur', 'GET', '/api/me/library'));
  assert.equal(got.rev, 1);
  assert.deepEqual(got.data, { ...data, read: { 'ebedi-gece': [11, 12] } });
  // Eski sürümle yazmak reddedilir, güncel veri döner (iki cihaz)
  const eski = await call('okur', 'PUT', '/api/me/library', { data: { v: 2, favs: { x: 1 } }, rev: 0 });
  assert.equal(eski.statusCode, 409);
  assert.equal(json(eski).rev, 1);
  assert.deepEqual(json(eski).data.favs, { 'ebedi-gece': 5 });
  assert.equal(json(await call('okur', 'PUT', '/api/me/library', { data: { v: 2, favs: { x: 1 } }, rev: 1 })).rev, 2);
  assert.equal(json(await call('admin', 'GET', '/api/me/library')).data, null);
  // Geçersiz ya da eski biçim reddedilir
  assert.equal((await call('okur', 'PUT', '/api/me/library', { data: { v: 2, favs: { '<script>': 1 } }, rev: 2 })).statusCode, 400);
  assert.equal((await call('okur', 'PUT', '/api/me/library', { data: { v: 2, progress: { x: { c: -1 } } }, rev: 2 })).statusCode, 400);
  assert.equal((await call('okur', 'PUT', '/api/me/library', { favs: ['ebedi-gece'] })).statusCode, 400, 'eski biçim');
  // Hesap silinince kitaplık da silinir
  await call('okur', 'POST', '/api/me/delete', { password: 'parola-123456' });
  assert.equal((await sql`SELECT count(*)::int AS n FROM user_library`)[0].n, 0);
});

test('kapak yükleme: sadece yönetici, sadece gerçek görsel', async () => {
  const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000010806000000', 'hex');
  const r = await call('admin', 'POST', '/api/panel/upload', png, { 'content-type': 'image/png' });
  assert.equal(r.statusCode, 200, r.body);
  const { url } = json(r);
  assert.match(url, /^\/yuklemeler\/[0-9a-f]{24}\.png$/);
  assert.deepEqual(await readFile(path.join(uploadDir, path.basename(url))), png);
  // Aynı görsel aynı adı alır
  assert.equal(json(await call('admin', 'POST', '/api/panel/upload', png, { 'content-type': 'image/png' })).url, url);
  // Görsel gibi gösterilen HTML reddedilir
  const fake = await call('admin', 'POST', '/api/panel/upload', Buffer.from('<html><script>alert(1)</script>'), { 'content-type': 'image/png' });
  assert.equal(fake.statusCode, 415);
  // SVG gibi diğer türler kabul edilmez
  assert.equal((await call('admin', 'POST', '/api/panel/upload', Buffer.from('<svg/>'), { 'content-type': 'image/svg+xml' })).statusCode, 415);
  // Okur yükleyemez
  await call('okur2', 'POST', '/api/auth/register', { username: 'okur2', password: 'parola-123456' });
  assert.equal((await call('okur2', 'POST', '/api/panel/upload', png, { 'content-type': 'image/png' })).statusCode, 403);
  // 2 MB sınırı
  const big = Buffer.concat([png, Buffer.alloc(2 * 1024 * 1024)]);
  const tooBig = await call('admin', 'POST', '/api/panel/upload', big, { 'content-type': 'image/png' });
  assert.equal(tooBig.statusCode, 413);
  assert.match(json(tooBig).error, /2 MB/);
  // Yüklenen adres seri kapağı olarak kaydedilebilir
  const [s] = await sql`SELECT id FROM series LIMIT 1`;
  const put = await call('admin', 'PUT', `/api/panel/series/${s.id}`, { cover: url });
  assert.equal(put.statusCode, 200, put.body);
  assert.match((await call(null, 'GET', '/seri/ebedi-gece')).body, new RegExp(`og:image" content="https://octonovel.com${url}"`));
});

test('manga sayfası yükleme: serinin çevirmeni ya da yönetici, sadece manga serisine', async () => {
  const png = Buffer.from('89504e470d0a1a0a0000000d4948445200000001000000020806000000', 'hex');
  const m = json(await call('admin', 'POST', '/api/panel/series', { title: 'Tek Atış', slug: 'tek-atis', type: 'manga' }));
  const [novel] = await sql`SELECT id FROM series WHERE type = 'novel' LIMIT 1`;
  const r = await call('admin', 'POST', `/api/panel/series/${m.id}/pages`, png, { 'content-type': 'image/png' });
  assert.equal(r.statusCode, 200, r.body);
  const { url } = json(r);
  assert.equal(url, `/yuklemeler/sayfalar/${m.id}/${url.split('/').pop()}`);
  assert.match(url, /\/[0-9a-f]{24}\.png$/);
  assert.deepEqual(await readFile(path.join(uploadDir, 'sayfalar', String(m.id), path.basename(url))), png);
  // Novel serisine sayfa yüklenmez; olmayan seri 404
  assert.equal((await call('admin', 'POST', `/api/panel/series/${novel.id}/pages`, png, { 'content-type': 'image/png' })).statusCode, 400);
  assert.equal((await call('admin', 'POST', '/api/panel/series/999999/pages', png, { 'content-type': 'image/png' })).statusCode, 404);
  // Sahte görsel reddedilir
  assert.equal((await call('admin', 'POST', `/api/panel/series/${m.id}/pages`, Buffer.from('<html>'), { 'content-type': 'image/png' })).statusCode, 415);
  // Üye olmayan çevirmen yükleyemez, üye olunca yükler
  await call('cev', 'POST', '/api/auth/register', { username: 'cevirmen9', password: 'parola-123456' });
  const [u] = await sql`UPDATE users SET role = 'translator' WHERE username = 'cevirmen9' RETURNING id`;
  assert.equal((await call('cev', 'POST', `/api/panel/series/${m.id}/pages`, png, { 'content-type': 'image/png' })).statusCode, 403);
  await sql`INSERT INTO series_members (series_id, user_id) VALUES (${m.id}, ${u.id})`;
  assert.equal((await call('cev', 'POST', `/api/panel/series/${m.id}/pages`, png, { 'content-type': 'image/png' })).statusCode, 200);
  // 10 MB'a kadar kabul, üstü reddedilir (kapak sınırı 2 MB burada geçerli değil)
  const mid = Buffer.concat([png, Buffer.alloc(5 * 1024 * 1024)]);
  assert.equal((await call('admin', 'POST', `/api/panel/series/${m.id}/pages`, mid, { 'content-type': 'image/png' })).statusCode, 200);
  const big = Buffer.concat([png, Buffer.alloc(10 * 1024 * 1024)]);
  const tooBig = await call('admin', 'POST', `/api/panel/series/${m.id}/pages`, big, { 'content-type': 'image/png' });
  assert.equal(tooBig.statusCode, 413);
  assert.match(json(tooBig).error, /10 MB/);
  // Kapak ucu hâlâ 2 MB ile sınırlı
  assert.equal((await call('admin', 'POST', '/api/panel/upload', mid, { 'content-type': 'image/png' })).statusCode, 413);
  // Yüklenen adres bölüm sayfası olarak kaydedilir
  const ch = await call('admin', 'POST', `/api/panel/series/${m.id}/chapters`, { number: 1, status: 'draft', publishedAt: null, images: [url] });
  assert.equal(ch.statusCode, 201, ch.body);
  assert.deepEqual(json(ch).images, [url]);
});

test('bot ziyaretleri sayılır, sahte Googlebot ayrılır, insanlar sayılmaz', async () => {
  const G = 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)';
  // Test isteği 127.0.0.1'den: ters DNS Google'a çıkmaz, "sahte" sayılmalı
  await call(null, 'GET', '/seri/ebedi-gece', null, { 'user-agent': G });
  await call(null, 'GET', '/sitemap.xml', null, { 'user-agent': G });
  await call(null, 'GET', '/oku/ebedi-gece/1', null, { 'user-agent': 'Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)' });
  await call(null, 'GET', '/seri/ebedi-gece', null, { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0) Chrome/130' });
  await new Promise((r) => setTimeout(r, 300)); // kayıt yanıtı bekletmeden yazılıyor
  const rows = await sql`SELECT bot, hits, last_path FROM site_bots ORDER BY bot`;
  assert.deepEqual(rows.map((r) => [r.bot, r.hits, r.last_path]), [
    ['Discord önizleme', 1, '/oku/ebedi-gece/1'],
    ['Google (sahte, doğrulanamadı)', 2, '/sitemap.xml'],
  ]);
  // Doğrulama kapalıyken (OCTO_BOT_DNS=0) gerçek sayılır
  process.env.OCTO_BOT_DNS = '0';
  await call(null, 'GET', '/', null, { 'user-agent': G });
  await new Promise((r) => setTimeout(r, 200));
  delete process.env.OCTO_BOT_DNS;
  const a = json(await call('admin', 'GET', '/api/panel/analytics?days=7'));
  const google = a.bots.find((b) => b.bot === 'Google');
  assert.equal(google.hits, 1);
  assert.equal(google.last_path, '/');
  assert.equal(a.bots.length, 3);
});
