// Uçtan uca API testleri: gerçek PostgreSQL üzerinde, her çalıştırmada temiz şema.
// Çalıştırma: DB_HOST=/var/run/postgresql DB_USER=... DB_NAME=octonovel_test npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.OCTO_TEST_NO_LIMITS = '1';
process.env.ALLOWED_ORIGINS = 'https://octonovel.com';
const { connect, migrate } = await import('../src/db.js');
const { buildApp } = await import('../src/app.js');

let sql, app;

before(async () => {
  sql = connect({ database: process.env.DB_NAME || 'octonovel_test' });
  await sql.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(sql, () => {});
  app = await buildApp({ sql });
});
after(async () => {
  await app.close();
  await sql.end({ timeout: 5 });
});

// Küçük istemci: çerezi saklar, JSON gönderir
function client() {
  let cookie = '';
  const call = async (method, url, body, headers = {}) => {
    const res = await app.inject({
      method, url,
      headers: { ...(cookie ? { cookie } : {}), ...(body ? { 'content-type': 'application/json' } : {}), ...headers },
      payload: body ? JSON.stringify(body) : undefined,
    });
    const set = res.headers['set-cookie'];
    if (set) {
      const v = (Array.isArray(set) ? set : [set]).find((c) => c.startsWith('octo_sid='));
      if (v) cookie = v.split(';')[0].endsWith('=') ? '' : v.split(';')[0];
    }
    let json = null;
    try { json = res.json(); } catch { /* boş yanıt */ }
    return { status: res.statusCode, body: json };
  };
  return {
    get: (u) => call('GET', u),
    post: (u, b, h) => call('POST', u, b ?? {}, h),
    put: (u, b) => call('PUT', u, b),
    del: (u) => call('DELETE', u),
  };
}

async function newUser(name, role) {
  const c = client();
  const r = await c.post('/api/auth/register', { username: name, password: 'gizli-parola-1' });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  if (role) await sql`UPDATE users SET role = ${role} WHERE username = ${name}`;
  return c;
}

let admin, cevirmen, okur, yabanci, seriesId, ch1, ch2;

test('kayıt ve giriş', async () => {
  const c = client();
  let r = await c.post('/api/auth/register', { username: 'ab', password: '12345678' });
  assert.equal(r.status, 400, 'kısa kullanıcı adı reddedilmeli');
  r = await c.post('/api/auth/register', { username: 'deneme', password: 'kisa' });
  assert.equal(r.status, 400, 'kısa parola reddedilmeli');
  r = await c.post('/api/auth/register', { username: 'deneme', password: 'gizli-parola-1' });
  assert.equal(r.status, 201);
  assert.equal(r.body.user.role, 'reader', 'ilk kullanıcı bile okur olarak başlamalı');
  assert.equal((await c.get('/api/me')).body.user.username, 'deneme');

  r = await client().post('/api/auth/register', { username: 'DENEME', password: 'gizli-parola-1' });
  assert.equal(r.status, 409, 'büyük/küçük harf farkıyla aynı kullanıcı adı alınamamalı');

  await c.post('/api/auth/logout');
  assert.equal((await c.get('/api/me')).body.user, null);
  r = await c.post('/api/auth/login', { login: 'deneme', password: 'yanlis-parola' });
  assert.equal(r.status, 401);
  r = await c.post('/api/auth/login', { login: 'DENEME', password: 'gizli-parola-1' });
  assert.equal(r.status, 200, 'kullanıcı adı büyük/küçük harf duyarsız');
});

test('başka siteden gelen istek reddedilir', async () => {
  const r = await client().post('/api/auth/login', { login: 'deneme', password: 'x' }, { origin: 'https://kotu-site.example' });
  assert.equal(r.status, 403);
  const ok = await client().post('/api/auth/login', { login: 'deneme', password: 'gizli-parola-1' }, { origin: 'https://octonovel.com' });
  assert.equal(ok.status, 200);
});

test('parolalar düz metin saklanmaz', async () => {
  const [u] = await sql`SELECT password_hash FROM users WHERE username = 'deneme'`;
  assert.match(u.password_hash, /^scrypt\$/);
  assert.ok(!u.password_hash.includes('gizli-parola-1'));
});

test('roller: seri oluşturma sadece admin', async () => {
  admin = await newUser('yonetici', 'admin');
  cevirmen = await newUser('cevirmen', 'translator');
  okur = await newUser('okur');
  yabanci = await newUser('yabanci', 'translator');

  assert.equal((await okur.post('/api/panel/series', { title: 'X' })).status, 403);
  assert.equal((await cevirmen.post('/api/panel/series', { title: 'X' })).status, 403);
  assert.equal((await client().post('/api/panel/series', { title: 'X' })).status, 401);

  const r = await admin.post('/api/panel/series', {
    title: 'Gök Köşkü\'nün Sırrı', author: 'Yazar', genres: ['Fantastik', 'Macera'], color: '#112233',
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.slug, 'gok-kosku-nun-sirri', 'Türkçe karakterli başlıktan adres üretilmeli');
  seriesId = r.body.id;
  assert.equal((await admin.post('/api/panel/series', { title: 'Başka', slug: 'gok-kosku-nun-sirri' })).status, 409);
  assert.equal((await admin.post('/api/panel/series', { title: 'Kötü renk', color: 'red' })).status, 400);
  assert.equal((await admin.post('/api/panel/series', { title: 'Kötü kapak', cover: 'javascript:alert(1)' })).status, 400);
});

test('çevirmen sadece atandığı seride bölüm yükler', async () => {
  assert.equal((await cevirmen.post(`/api/panel/series/${seriesId}/chapters`, { number: 1 })).status, 403);
  let r = await admin.put(`/api/panel/series/${seriesId}/members`, { usernames: ['okur'] });
  assert.equal(r.status, 400, 'okur rolündeki kullanıcı atanamamalı');
  r = await admin.put(`/api/panel/series/${seriesId}/members`, { usernames: ['Cevirmen'] });
  assert.equal(r.status, 200);

  r = await cevirmen.post(`/api/panel/series/${seriesId}/chapters`, {
    number: 1, title: 'Başlangıç', body: 'İlk paragraf **kalın**.\r\n\r\nİkinci paragraf.', status: 'draft',
  });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  ch1 = r.body.id;
  assert.ok(!r.body.body.includes('\r'), 'satır sonları normalize edilmeli');
  assert.equal((await yabanci.post(`/api/panel/series/${seriesId}/chapters`, { number: 2 })).status, 403);
  assert.equal((await yabanci.put(`/api/panel/chapters/${ch1}`, { title: 'hack' })).status, 403);
  assert.equal((await cevirmen.post(`/api/panel/series/${seriesId}/chapters`, { number: 1 })).status, 409);
  assert.equal((await cevirmen.put(`/api/panel/series/${seriesId}`, { title: 'Değişmesin' })).status, 403, 'seri bilgisini sadece admin değiştirir');
});

test('taslak bölüm gizli, yayınlanınca görünür, zamanlanmış bölüm vakti gelince', async () => {
  let cat = (await client().get('/api/catalog')).body;
  assert.equal(cat.length, 1, 'bölümü yayınlanmamış seri de katalogda görünmeli');
  assert.deepEqual(cat[0].chapters, [], 'taslak bölüm listelenmemeli');
  assert.equal((await okur.get('/api/series/gok-kosku-nun-sirri/chapters/1')).status, 404, 'okur taslağı görememeli');
  const pv = await cevirmen.get('/api/series/gok-kosku-nun-sirri/chapters/1');
  assert.equal(pv.status, 200, 'çevirmen kendi taslağını önizleyebilmeli');
  assert.equal(pv.body.preview, true);

  let r = await cevirmen.put(`/api/panel/chapters/${ch1}`, { status: 'published' });
  assert.equal(r.status, 200);
  assert.ok(r.body.published_at, 'yayınlanınca tarih atanmalı');

  const ileri = new Date(Date.now() + 86400_000).toISOString();
  r = await cevirmen.post(`/api/panel/series/${seriesId}/chapters`, { number: 2, title: 'Yarın', body: 'Sonra', status: 'published', publishedAt: ileri });
  assert.equal(r.status, 201);
  ch2 = r.body.id;

  cat = (await client().get('/api/catalog')).body;
  assert.equal(cat.length, 1);
  assert.deepEqual(cat[0].chapters.map((c) => c.number), [1], 'zamanlanmış bölüm henüz görünmemeli');
  assert.deepEqual(cat[0].genres, ['Fantezi', 'Macera']); // "Fantastik" hazır listedeki "Fantezi"ye bağlanır
  const c1 = (await client().get('/api/series/gok-kosku-nun-sirri/chapters/1')).body;
  assert.equal(c1.next, null, 'zamanlanmış bölüm "sonraki" olarak gösterilmemeli');

  await sql`UPDATE chapters SET published_at = now() - interval '1 minute' WHERE id = ${ch2}`;
  cat = (await client().get('/api/catalog')).body;
  assert.deepEqual(cat[0].chapters.map((c) => c.number), [1, 2]);
});

test('okunma sayısı: aynı okur aynı gün bir kez sayılır', async () => {
  const misafir = client();
  for (let i = 0; i < 3; i++) await misafir.post(`/api/chapters/${ch1}/view`);
  await okur.post(`/api/chapters/${ch1}/view`);
  await okur.post(`/api/chapters/${ch1}/view`);
  const [v] = await sql`SELECT sum(count)::int AS n FROM chapter_views WHERE chapter_id = ${ch1}`;
  assert.equal(v.n, 2);
  const cat = (await client().get('/api/catalog')).body;
  assert.equal(cat[0].views.total, 2);
  assert.equal(cat[0].views.week, 2);
  assert.deepEqual(cat[0].chapters.map((c) => [c.number, c.views]), [[1, 2], [2, 0]], 'bölüm başına okunma');
});

test('puanlama', async () => {
  assert.equal((await client().put('/api/series/gok-kosku-nun-sirri/rating', { score: 5 })).status, 401);
  assert.equal((await okur.put('/api/series/gok-kosku-nun-sirri/rating', { score: 6 })).status, 400);
  await okur.put('/api/series/gok-kosku-nun-sirri/rating', { score: 5 });
  const r = await cevirmen.put('/api/series/gok-kosku-nun-sirri/rating', { score: 4 });
  assert.equal(r.body.rating, 4.5);
  await okur.put('/api/series/gok-kosku-nun-sirri/rating', { score: 3 }); // güncelleme, yeni oy değil
  const cat = (await client().get('/api/catalog')).body;
  assert.equal(cat[0].rating, 3.5);
  assert.equal(cat[0].ratingCount, 2);
  assert.equal((await okur.get('/api/series/gok-kosku-nun-sirri/my-rating')).body.score, 3);
});

test('yorumlar: yazma, yanıt, düzenleme, silme, şikâyet', async () => {
  const hedef = { series: 'gok-kosku-nun-sirri', chapter: 1 };
  assert.equal((await client().post('/api/comments', { ...hedef, body: 'merhaba' })).status, 401);
  assert.equal((await okur.post('/api/comments', { ...hedef, body: '   ' })).status, 400);

  const ana = await okur.post('/api/comments', { ...hedef, body: 'Harika bölüm! <script>alert(1)</script>' });
  assert.equal(ana.status, 201);
  const yanit = await cevirmen.post('/api/comments', { ...hedef, body: 'Teşekkürler', parentId: ana.body.id });
  const yanitaYanit = await okur.post('/api/comments', { ...hedef, body: 'Rica ederim', parentId: yanit.body.id, spoiler: true });
  assert.equal(yanitaYanit.body.parentId, ana.body.id, 'yanıtlar tek seviyeli olmalı');

  assert.equal((await okur.post('/api/comments', { series: 'gok-kosku-nun-sirri', body: 'yanlış hedef', parentId: ana.body.id })).status, 400,
    'başka sayfadaki yoruma yanıt verilememeli');
  await okur.post('/api/comments', { series: 'gok-kosku-nun-sirri', body: 'Seri sayfası yorumu' });

  let list = (await okur.get('/api/comments?series=gok-kosku-nun-sirri&chapter=1')).body.comments;
  assert.equal(list.length, 3);
  assert.equal(list[0].mine, true);
  assert.equal(list[1].role, 'translator');
  assert.equal((await client().get('/api/comments?series=gok-kosku-nun-sirri')).body.comments.length, 1, 'seri ve bölüm yorumları ayrı');

  assert.equal((await cevirmen.put(`/api/comments/${ana.body.id}`, { body: 'değiştirdim' })).status, 404, 'başkasının yorumu düzenlenemez');
  const ed = await okur.put(`/api/comments/${ana.body.id}`, { body: 'Harika bölüm!' });
  assert.ok(ed.body.editedAt);

  assert.equal((await yabanci.post(`/api/comments/${ana.body.id}/report`, { reason: 'deneme' })).status, 200);
  const reps = (await admin.get('/api/panel/reports')).body;
  assert.equal(reps.length, 1);
  assert.equal((await okur.get('/api/panel/reports')).status, 403);
  await admin.post(`/api/panel/reports/${reps[0].id}/resolve`, { deleteComment: true });
  list = (await client().get('/api/comments?series=gok-kosku-nun-sirri&chapter=1')).body.comments;
  assert.equal(list[0].deleted, true);
  assert.equal(list[0].body, '', 'silinen yorumun metni gönderilmemeli');
  assert.equal(list[0].user, null);
  assert.equal(list.length, 3, 'yanıtlar kalmalı');

  assert.equal((await cevirmen.del(`/api/comments/${yanitaYanit.body.id}`)).status, 404, 'başkasının yorumu silinemez');
  assert.equal((await okur.del(`/api/comments/${yanitaYanit.body.id}`)).status, 200);
});

test('duyurular ve blog', async () => {
  assert.equal((await okur.post('/api/panel/announcements', { title: 'x' })).status, 403);
  const a = await admin.post('/api/panel/announcements', { title: 'Yeni bölüm!', kind: 'important', link: '#/seri/gok-kosku-nun-sirri' });
  assert.equal(a.status, 201);
  assert.equal((await admin.post('/api/panel/announcements', { title: 'x', link: 'javascript:alert(1)' })).status, 400);
  await admin.put(`/api/panel/announcements/${a.body.id}`, { active: false });
  assert.equal((await client().get('/api/announcements')).body.length, 0, 'pasif duyuru görünmemeli');

  const p = await admin.post('/api/panel/posts', { title: 'Taslak yazı', body: 'metin', draft: true });
  assert.equal(p.status, 201);
  assert.equal(p.body.author_name, 'yonetici');
  assert.equal((await client().get('/api/posts')).body.length, 0);
  assert.equal((await client().get(`/api/posts/${p.body.slug}`)).status, 404);
  await admin.put(`/api/panel/posts/${p.body.id}`, { draft: false });
  assert.equal((await client().get(`/api/posts/${p.body.slug}`)).body.body, 'metin');
});

test('kullanıcı yönetimi: rol, askıya alma', async () => {
  const list = (await admin.get('/api/panel/users?q=oku')).body;
  assert.equal(list.length, 1);
  const okurId = list[0].id;
  const [me] = await sql`SELECT id FROM users WHERE username = 'yonetici'`;
  assert.equal((await admin.put(`/api/panel/users/${me.id}`, { role: 'reader' })).status, 400, 'admin kendini düşüremez');

  await admin.put(`/api/panel/users/${okurId}`, { banned: true });
  assert.equal((await okur.get('/api/me')).body.user, null, 'askıya alınınca oturum kapanmalı');
  const r = await client().post('/api/auth/login', { login: 'okur', password: 'gizli-parola-1' });
  assert.equal(r.status, 403);

  // Çevirmen okura düşürülünce seri yetkisi kalkmalı
  const [cv] = await sql`SELECT id FROM users WHERE username = 'cevirmen'`;
  await admin.put(`/api/panel/users/${cv.id}`, { role: 'reader' });
  const [m] = await sql`SELECT count(*)::int AS n FROM series_members WHERE user_id = ${cv.id}`;
  assert.equal(m.n, 0);
});

test('parola değiştirme diğer oturumları kapatır', async () => {
  const a = client();
  const b = client();
  await a.post('/api/auth/register', { username: 'ikicihaz', password: 'eski-parola-1' });
  await b.post('/api/auth/login', { login: 'ikicihaz', password: 'eski-parola-1' });
  assert.equal((await a.post('/api/me/password', { current: 'yanlis', next: 'yeni-parola-1' })).status, 400);
  assert.equal((await a.post('/api/me/password', { current: 'eski-parola-1', next: 'yeni-parola-1' })).status, 200);
  assert.equal((await a.get('/api/me')).body.user.username, 'ikicihaz', 'bu cihaz açık kalmalı');
  assert.equal((await b.get('/api/me')).body.user, null, 'diğer cihaz kapanmalı');
});

test('seri silinince bölümleri ve yorumları da silinir', async () => {
  assert.equal((await admin.del(`/api/panel/series/${seriesId}`)).status, 200);
  const [n] = await sql`SELECT (SELECT count(*) FROM chapters)::int AS c, (SELECT count(*) FROM comments)::int AS y`;
  assert.deepEqual(n, { c: 0, y: 0 });
});

test('hesap silme: parola ister, son yöneticiyi korur, verileri siler', async () => {
  const u = client();
  let r = await u.post('/api/auth/register', { username: 'silinecek', password: 'parola-123456' });
  assert.equal(r.status, 201);
  r = await u.post('/api/me/delete', { password: 'yanlis-parola' });
  assert.equal(r.status, 400);
  r = await u.post('/api/me/delete', { password: 'parola-123456' });
  assert.equal(r.status, 200);
  r = await u.get('/api/me');
  assert.equal(r.body.user, null);
  const rows = await sql`SELECT 1 FROM users WHERE username = 'silinecek'`;
  assert.equal(rows.length, 0);
  // tek yönetici kendini silemez
  const a = client();
  await a.post('/api/auth/register', { username: 'tekyonetici', password: 'parola-123456' });
  await sql`UPDATE users SET role = 'reader' WHERE role = 'admin'`;
  await sql`UPDATE users SET role = 'admin' WHERE username = 'tekyonetici'`;
  r = await a.post('/api/me/delete', { password: 'parola-123456' });
  assert.equal(r.status, 400);
});

test('e-postasız kayıt; yönetici parola sıfırlar', async () => {
  const u = client();
  let r = await u.post('/api/auth/register', { username: 'unutkan', password: 'ilk-parola-123' });
  assert.equal(r.status, 201);
  const [row] = await sql`SELECT email FROM users WHERE username = 'unutkan'`;
  assert.equal(row.email, null, 'e-posta saklanmamalı');
  // eski istemci e-posta gönderse bile saklanmaz
  r = await client().post('/api/auth/register', { username: 'eskiistemci', email: 'x@y.com', password: 'ilk-parola-123' });
  assert.equal(r.status, 201);
  assert.equal((await sql`SELECT email FROM users WHERE username = 'eskiistemci'`)[0].email, null);

  const admin = await newUser('sifirlayan', 'admin');
  const { id } = (await sql`SELECT id FROM users WHERE username = 'unutkan'`)[0];
  r = await u.post(`/api/panel/users/${id}/reset-password`);
  assert.equal(r.status, 403, 'okur sıfırlayamaz');
  r = await admin.post(`/api/panel/users/${id}/reset-password`);
  assert.equal(r.status, 200);
  assert.equal(r.body.username, 'unutkan');
  const temp = r.body.password;
  assert.equal((await u.get('/api/me')).body.user, null, 'eski oturum kapanmalı');
  r = await client().post('/api/auth/login', { login: 'unutkan', password: 'ilk-parola-123' });
  assert.equal(r.status, 401);
  r = await client().post('/api/auth/login', { login: 'unutkan', password: temp });
  assert.equal(r.status, 200);
});

test('ziyaret istatistikleri: tekil ziyaretçi, sayfalar, kaynak, botlar', async () => {
  const tel = { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile/15E148' };
  const pc = { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0' };
  await sql`INSERT INTO series (slug, title) VALUES ('istatistik-serisi', 'İstatistik Serisi')`;
  const z = client();
  await z.post('/api/hit', { path: '#/', ref: 'https://www.google.com/search?q=x' }, tel);
  await z.post('/api/hit', { path: '#/seri/istatistik-serisi' }, tel);
  await z.post('/api/hit', { path: '#/oku/istatistik-serisi/2' }, tel);
  await z.post('/api/hit', { path: '#/oku/yok-boyle-seri/1' }, tel);
  await z.post('/api/hit', { path: '#/../../etc/passwd' }, tel);
  await z.post('/api/hit', { path: '#/seriler', ref: 'https://octonovel.com/' }, pc);
  await z.post('/api/hit', { path: '#/' }, { 'user-agent': 'Googlebot/2.1 (+http://www.google.com/bot.html)' });

  assert.equal((await client().get('/api/panel/analytics')).status, 401);
  assert.equal((await cevirmen.get('/api/panel/analytics')).status, 403);
  const yonetici = await newUser('istatistikci', 'admin');
  const r = await yonetici.get('/api/panel/analytics?days=7');
  assert.equal(r.status, 200);
  const a = r.body;
  assert.equal(a.daily.length, 7);
  const t = a.daily.at(-1);
  assert.deepEqual([t.visitors, t.pageviews], [2, 6], 'iki tekil ziyaretçi, altı görüntüleme (bot hariç)');
  const pages = Object.fromEntries(a.pages.map((p) => [p.path, p.count]));
  assert.equal(pages['/'], 1);
  assert.equal(pages['/oku/istatistik-serisi'], 1, 'bölüm sırası atılır');
  assert.equal(pages.diger, 2, 'bilinmeyen adresler tek satırda');
  assert.equal(a.pages.find((p) => p.path === '/seri/istatistik-serisi').series, 'İstatistik Serisi');
  assert.deepEqual(a.referrers, [{ host: 'google.com', count: 1 }], 'kendi sitemiz kaynak sayılmaz');
  assert.deepEqual(Object.fromEntries(a.devices.map((d) => [d.kind, d.count])), { mobil: 1, masaustu: 1 });
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM site_visitor_seen`;
  assert.equal(n, 2);
});

test('yorumlar en yeniden sayfalanır; 500 üstü yorumlar da görünür', async () => {
  const yon = await newUser('sayfayonetici', 'admin');
  await yon.post('/api/panel/series', { title: 'Sayfa Serisi', slug: 'sayfa-serisi' });
  const [s] = await sql`SELECT id FROM series WHERE slug = 'sayfa-serisi'`;
  const [u] = await sql`SELECT id FROM users WHERE username = 'sayfayonetici'`;
  for (let i = 1; i <= 501; i++) await sql`INSERT INTO comments (user_id, series_id, body) VALUES (${u.id}, ${s.id}, ${'yorum ' + i})`;
  const [son] = await sql`SELECT id FROM comments WHERE series_id = ${s.id} AND body = 'yorum 501'`;
  await sql`INSERT INTO comments (user_id, series_id, parent_id, body) VALUES (${u.id}, ${s.id}, ${son.id}, 'yanıt')`;
  const p1 = (await client().get('/api/comments?series=sayfa-serisi')).body;
  assert.equal(p1.total, 502);
  assert.equal(p1.more, true);
  assert.equal(p1.comments[0].body, 'yorum 501', '501. yorum ilk sayfada');
  assert.ok(p1.comments.some((c) => c.body === 'yanıt'), 'yanıtlar ana yorumla gelir');
  const roots = p1.comments.filter((c) => !c.parentId);
  assert.equal(roots.length, 30);
  const p2 = (await client().get(`/api/comments?series=sayfa-serisi&before=${roots.at(-1).id}`)).body;
  assert.equal(p2.comments[0].body, 'yorum 471');
  assert.equal(p2.total, undefined);
  let cur = p2, n = 30 + p2.comments.length;
  while (cur.more) {
    cur = (await client().get(`/api/comments?series=sayfa-serisi&before=${cur.comments.filter((c) => !c.parentId).at(-1).id}`)).body;
    n += cur.comments.length;
  }
  assert.equal(n, 501);
  assert.equal((await client().get('/api/comments?series=sayfa-serisi&before=abc')).status, 400);
});

test('türler var olan yazıma bağlanır', async () => {
  const turcu = await newUser('turyonetici', 'admin');
  const a = await turcu.post('/api/panel/series', { title: 'Tür A', genres: ['Dövüş Sanatları', 'Macera'] });
  assert.equal(a.status, 201);
  const b = await turcu.post('/api/panel/series', { title: 'Tür B', genres: ['Dövüşsanatları', 'MACERA', 'dövüş sanatları'] });
  assert.deepEqual(b.body.genres, ['Dövüş Sanatları', 'Macera']);
  // Hazır listedeki yazımlara bağlanır: Sci-Fi → Bilim Kurgu, isekai → Başka Dünya; listede olmayan tür olduğu gibi kalır
  const c = await turcu.post('/api/panel/series', { title: 'Tür C', genres: ['Sci-Fi', 'isekai', 'Bilim Kurgu', 'Kedi Kafe', 'kedikafe'] });
  assert.deepEqual(c.body.genres, ['Bilim Kurgu', 'Başka Dünya', 'Kedi Kafe']);
  const list = (await turcu.get('/api/panel/genres')).body;
  const std = list.groups.flatMap((g) => g.genres);
  assert.ok(std.includes('Dövüş Sanatları') && std.includes('Shounen') && std.includes('One-shot') && !std.includes('Dövüşsanatları'));
  assert.ok(std.length > 60);
  assert.equal(new Set(std).size, std.length);
  // Listede olmayan, sitede kullanılan türler ayrıca gelir; hazır listedekiler tekrar etmez
  assert.deepEqual(list.other, ['Kedi Kafe']);
  // Bir seriye en fazla 20 tür
  assert.equal((await turcu.post('/api/panel/series', { title: 'Tür D', genres: std.slice(0, 21) })).status, 400);
  assert.equal((await turcu.post('/api/panel/series', { title: 'Tür E', genres: std.slice(0, 20) })).status, 201);
  assert.equal((await (await newUser('turokur', 'reader')).get('/api/panel/genres')).status, 403);
});
