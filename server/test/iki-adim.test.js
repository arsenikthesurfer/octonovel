// İki adımlı doğrulama (TOTP) ve hesap başına giriş sınırı.
// Çalıştırma: DB_HOST=/var/run/postgresql DB_USER=... DB_NAME=octonovel_test npm test
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

process.env.OCTO_TEST_NO_LIMITS = '1';
process.env.ALLOWED_ORIGINS = 'https://octonovel.com';
const { connect, migrate } = await import('../src/db.js');
const { buildApp } = await import('../src/app.js');
const { codeAt, STEP, base32Encode } = await import('../src/totp.js');

let sql, app;
const cookies = {};
const call = async (who, method, url, body) => {
  const r = await app.inject({
    method, url, payload: body ? JSON.stringify(body) : undefined,
    headers: { ...(cookies[who] ? { cookie: cookies[who] } : {}), 'content-type': 'application/json', origin: 'https://octonovel.com' },
  });
  const set = r.headers['set-cookie'];
  if (set && who) cookies[who] = (Array.isArray(set) ? set : [set])[0].split(';')[0];
  return { status: r.statusCode, body: r.json() };
};
const step = (offset = 0) => Math.floor(Date.now() / 1000 / STEP) + offset;
const login = (who, username, password, code) => call(who, 'POST', '/api/auth/login', { login: username, password, ...(code ? { code } : {}) });

before(async () => {
  sql = connect({ database: process.env.DB_NAME || 'octonovel_test' });
  await sql.unsafe('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await migrate(sql, () => {});
  app = await buildApp({ sql });
  await call('admin', 'POST', '/api/auth/register', { username: 'yonetici', password: 'parola-123456' });
  await sql`UPDATE users SET role = 'admin'`;
});
after(async () => { await app.close(); await sql.end({ timeout: 5 }); });

test('kod üreteci RFC 6238 örnekleriyle uyumlu', () => {
  const s = base32Encode(Buffer.from('12345678901234567890'));
  assert.equal(codeAt(s, Math.floor(59 / 30)), '287082');
  assert.equal(codeAt(s, Math.floor(1111111109 / 30)), '081804');
  assert.equal(codeAt(s, Math.floor(2000000000 / 30)), '279037');
});

let secret, recovery;
test('kurulum: parola ister, ilk kodla açılır, diğer oturumlar kapanır', async () => {
  await login('ikinci', 'yonetici', 'parola-123456'); // başka cihazdaki oturum
  assert.equal((await call('admin', 'POST', '/api/me/2fa/setup', { password: 'yanlis' })).status, 400);
  const s = await call('admin', 'POST', '/api/me/2fa/setup', { password: 'parola-123456' });
  assert.equal(s.status, 200);
  assert.match(s.body.secret, /^[A-Z2-7]{32}$/);
  assert.match(s.body.uri, /^otpauth:\/\/totp\/Octonovel:yonetici\?secret=/);
  assert.match(s.body.qr, /^<svg/);
  secret = s.body.secret;
  // Henüz açık değil
  assert.equal((await call('admin', 'GET', '/api/me')).body.user.twoFactor, false);
  assert.equal((await call('admin', 'POST', '/api/me/2fa/enable', { code: '000000' })).status, 400);
  const e = await call('admin', 'POST', '/api/me/2fa/enable', { code: codeAt(secret, step()) });
  assert.equal(e.status, 200, JSON.stringify(e.body));
  assert.equal(e.body.recoveryCodes.length, 8);
  recovery = e.body.recoveryCodes;
  assert.equal((await call('admin', 'GET', '/api/me')).body.user.twoFactor, true);
  assert.equal((await call('ikinci', 'GET', '/api/me')).body.user, null, 'diğer cihazın oturumu kapanmalı');
  // Kurtarma kodları düz metin saklanmaz
  const [u] = await sql`SELECT totp_recovery FROM users WHERE username = 'yonetici'`;
  assert.ok(!u.totp_recovery.includes(recovery[0]));
});

test('giriş: parola tek başına yetmez; kod tekrar kullanılamaz', async () => {
  const a = await login('c1', 'yonetici', 'parola-123456');
  assert.equal(a.status, 401);
  assert.equal(a.body.totp, true);
  assert.equal(cookies.c1, undefined, 'kodsuz oturum açılmaz');
  assert.equal((await login('c1', 'yonetici', 'parola-123456', '123456')).body.totp, true);
  const code = codeAt(secret, step(1)); // telefon saati biraz ileride
  const ok = await login('c1', 'yonetici', 'parola-123456', code);
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal(ok.body.user.twoFactor, true);
  // Aynı kod ikinci kez (ör. çalınıp hemen kullanılırsa) geçmez
  assert.equal((await login('c2', 'yonetici', 'parola-123456', code)).status, 401);
  // Parola yanlışsa kod sorulmaz
  assert.equal((await login('c3', 'yonetici', 'yanlis-parola', codeAt(secret, step()))).body.totp, undefined);
});

test('kurtarma kodu bir kez geçer', async () => {
  const r = await login('k1', 'yonetici', 'parola-123456', recovery[0].toUpperCase());
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await login('k2', 'yonetici', 'parola-123456', recovery[0])).status, 401);
  const [u] = await sql`SELECT cardinality(totp_recovery) AS n FROM users WHERE username = 'yonetici'`;
  assert.equal(u.n, 7);
});

test('hatalı kod denemeleri hesap başına sınırlı', async () => {
  await call(null, 'POST', '/api/auth/register', { username: 'cevirmen', password: 'parola-123456' });
  await login('t', 'cevirmen', 'parola-123456');
  const s = (await call('t', 'POST', '/api/me/2fa/setup', { password: 'parola-123456' })).body.secret;
  await call('t', 'POST', '/api/me/2fa/enable', { code: codeAt(s, step(-1)) });
  for (let i = 0; i < 5; i++) assert.equal((await login(null, 'cevirmen', 'parola-123456', '000000')).status, 401);
  const blocked = await login(null, 'cevirmen', 'parola-123456', codeAt(s, step()));
  assert.equal(blocked.status, 429, 'doğru kod bile 15 dakika beklemeli');
  // Yönetici sıfırlayabilir; kullanıcı yalnız parolayla girer
  const id = (await sql`SELECT id FROM users WHERE username = 'cevirmen'`)[0].id;
  const r = await call('c1', 'POST', `/api/panel/users/${id}/reset-2fa`, {});
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await call('c1', 'GET', '/api/panel/users')).body.find((u) => u.username === 'cevirmen').two_factor, false);
  assert.equal((await login(null, 'cevirmen', 'parola-123456')).status, 200);
});

test('hesap başına parola denemesi sınırı (farklı IP\'ler)', async () => {
  await call(null, 'POST', '/api/auth/register', { username: 'hedef', password: 'parola-123456' });
  for (let i = 0; i < 20; i++) assert.equal((await login(null, 'hedef', `yanlis-${i}`)).status, 401);
  assert.equal((await login(null, 'HEDEF', 'parola-123456')).status, 429);
  // Diğer hesaplar etkilenmez
  assert.equal((await login(null, 'yonetici', 'parola-123456', codeAt(secret, step(1)))).status !== 429, true);
});

test('kapatma: parola ve kod ister', async () => {
  assert.equal((await call('c1', 'POST', '/api/me/2fa/disable', { password: 'parola-123456', code: '000000' })).status, 400);
  const r = await call('c1', 'POST', '/api/me/2fa/disable', { password: 'parola-123456', code: recovery[1] });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal((await login(null, 'yonetici', 'parola-123456')).status, 200);
});
