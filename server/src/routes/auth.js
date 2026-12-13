import {
  hashPassword, verifyPassword, createSession, destroySession, setSessionCookie, clearSessionCookie,
  requireUser, USERNAME_RE,
} from '../auth.js';
import { config } from '../config.js';
import { createHash } from 'node:crypto';
import { fail, rateLimiter, failureCounter } from '../util.js';
import QRCode from 'qrcode';
import { newSecret, verifyCode, otpauthUri, newRecoveryCodes, hashRecovery } from '../totp.js';

const registerLimit = rateLimiter({ limit: 5, windowMs: 60 * 60_000 });   // IP başına saatte 5 kayıt
const loginLimit = rateLimiter({ limit: 10, windowMs: 15 * 60_000 });     // IP başına 15 dakikada 10 deneme
// Hesap başına (IP'den bağımsız): çok sayıda farklı IP'den aynı hesaba parola denemesine karşı
const accountFails = failureCounter({ limit: 20, windowMs: 15 * 60_000 });
// İki adımlı kod denemesi: 6 haneli kod tahmin edilemesin diye hesap başına 15 dakikada 5 hata
const codeFails = failureCounter({ limit: 5, windowMs: 15 * 60_000 });

const publicUser = (u) => u && {
  id: u.id, username: u.username, role: u.role,
  twoFactor: !!(u.two_factor ?? u.totp_secret),
};

// Kodu (ya da bir kurtarma kodunu) doğrula; başarılıysa kod tekrar kullanılamaz hâle gelir.
// Dönüş: 'code' | 'recovery' | null
export async function checkSecondFactor(sql, userId, input) {
  const raw = String(input || '').trim();
  if (/^\d{3}\s?\d{3}$/.test(raw)) {
    const [u] = await sql`SELECT totp_secret, totp_last_step FROM users WHERE id = ${userId}`;
    if (!u || !u.totp_secret) return null;
    const step = verifyCode(u.totp_secret, raw, u.totp_last_step);
    if (step == null) return null;
    // Aynı anda iki istekle aynı kod kullanılamasın: sadece daha yeni adım yazılabilir
    const [ok] = await sql`UPDATE users SET totp_last_step = ${step} WHERE id = ${userId} AND totp_last_step < ${step} RETURNING 1`;
    return ok ? 'code' : null;
  }
  if (raw.length >= 10) {
    const h = hashRecovery(raw);
    const [ok] = await sql`
      UPDATE users SET totp_recovery = array_remove(totp_recovery, ${h})
      WHERE id = ${userId} AND ${h} = ANY(totp_recovery) RETURNING 1`;
    return ok ? 'recovery' : null;
  }
  return null;
}

export default async function authRoutes(app) {
  const sql = app.sql;

  app.post('/api/auth/register', {
    schema: {
      body: {
        type: 'object', required: ['username', 'password'], additionalProperties: false,
        properties: {
          username: { type: 'string', maxLength: 24 },
          email: { type: 'string', maxLength: 254 }, // eski istemciler için kabul edilir, saklanmaz
          password: { type: 'string', maxLength: 200 },
        },
      },
    },
  }, async (req, reply) => {
    if (!registerLimit(req.ip)) fail(429, 'Çok fazla kayıt denemesi. Biraz sonra tekrar dene.');
    const username = req.body.username.trim();
    const { password } = req.body;
    if (!USERNAME_RE.test(username)) fail(400, 'Kullanıcı adı 3-24 karakter olmalı; harf, rakam ve _ kullanabilirsin.');
    if (password.length < 8) fail(400, 'Parola en az 8 karakter olmalı.');

    const [taken] = await sql`SELECT 1 FROM users WHERE lower(username) = lower(${username}) LIMIT 1`;
    if (taken) fail(409, 'Bu kullanıcı adı alınmış.');

    const hash = await hashPassword(password);
    // Herkes okur olarak başlar; admin, sunucuda "node src/cli.js admin KULLANICI" ile atanır
    let user;
    try {
      [user] = await sql`
        INSERT INTO users (username, password_hash)
        VALUES (${username}, ${hash})
        RETURNING id, username, role`;
    } catch (err) {
      if (err.code === '23505') fail(409, 'Bu kullanıcı adı alınmış.'); // eşzamanlı kayıt
      throw err;
    }
    const { token, expires } = await createSession(sql, user.id);
    setSessionCookie(reply, token, expires);
    reply.code(201);
    return { user: publicUser(user) };
  });

  app.post('/api/auth/login', {
    schema: {
      body: {
        type: 'object', required: ['login', 'password'], additionalProperties: false,
        properties: {
          login: { type: 'string', maxLength: 254 },
          password: { type: 'string', maxLength: 200 },
          code: { type: 'string', maxLength: 40 }, // iki adımlı doğrulama kodu ya da kurtarma kodu
        },
      },
    },
  }, async (req, reply) => {
    if (!loginLimit(req.ip)) fail(429, 'Çok fazla giriş denemesi. 15 dakika sonra tekrar dene.');
    const login = req.body.login.trim().toLowerCase();
    if (accountFails.blocked(login)) fail(429, 'Bu hesaba çok fazla hatalı giriş denendi. Güvenlik için 15 dakika sonra tekrar dene.');
    const [user] = await sql`
      SELECT id, username, role, banned, password_hash, totp_secret FROM users
      WHERE lower(username) = ${login} LIMIT 1`;
    // Kullanıcı yoksa da parola doğrulaması kadar bekle (kullanıcı adı tahminini zorlaştırır)
    const ok = await verifyPassword(req.body.password, user ? user.password_hash : 'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA$' + 'A'.repeat(86));
    if (!user || !ok) { accountFails.fail(login); fail(401, 'Kullanıcı adı ya da parola hatalı.'); }
    if (user.banned) fail(403, 'Bu hesap askıya alınmış.');
    if (user.totp_secret) {
      const key = String(user.id);
      if (codeFails.blocked(key)) fail(429, 'Çok fazla hatalı kod girildi. 15 dakika sonra tekrar dene.');
      if (!req.body.code) return reply.code(401).send({ error: 'Doğrulama uygulamandaki 6 haneli kodu gir.', totp: true });
      if (!(await checkSecondFactor(sql, user.id, req.body.code))) {
        codeFails.fail(key);
        return reply.code(401).send({ error: 'Kod hatalı ya da süresi geçmiş. Uygulamadaki güncel kodu gir.', totp: true });
      }
      codeFails.clear(key);
    }
    accountFails.clear(login);
    const { token, expires } = await createSession(sql, user.id);
    setSessionCookie(reply, token, expires);
    return { user: publicUser(user) };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    await destroySession(sql, req.cookies[config.cookieName]);
    clearSessionCookie(reply);
    return { ok: true };
  });

  app.get('/api/me', async (req) => ({ user: publicUser(req.user) }));

  // Hesabı kalıcı olarak sil (KVKK: silme hakkı). Yorumlar, puanlar ve oturumlar da silinir.
  app.post('/api/me/delete', {
    schema: {
      body: {
        type: 'object', required: ['password'], additionalProperties: false,
        properties: { password: { type: 'string', maxLength: 200 } },
      },
    },
  }, async (req, reply) => {
    const me = requireUser(req);
    const [row] = await sql`SELECT password_hash, role FROM users WHERE id = ${me.id}`;
    if (!(await verifyPassword(req.body.password, row.password_hash))) fail(400, 'Parola hatalı.');
    if (row.role === 'admin') {
      const [{ n }] = await sql`SELECT count(*)::int AS n FROM users WHERE role = 'admin'`;
      if (n <= 1) fail(400, 'Sitedeki tek yöneticisin; önce başka birine yönetici rolü ver.');
    }
    await sql`DELETE FROM users WHERE id = ${me.id}`;
    clearSessionCookie(reply);
    return { ok: true };
  });

  app.post('/api/me/password', {
    schema: {
      body: {
        type: 'object', required: ['current', 'next'], additionalProperties: false,
        properties: { current: { type: 'string', maxLength: 200 }, next: { type: 'string', maxLength: 200 } },
      },
    },
  }, async (req, reply) => {
    const me = requireUser(req);
    if (req.body.next.length < 8) fail(400, 'Yeni parola en az 8 karakter olmalı.');
    const [row] = await sql`SELECT password_hash FROM users WHERE id = ${me.id}`;
    if (!(await verifyPassword(req.body.current, row.password_hash))) fail(400, 'Mevcut parola hatalı.');
    await sql`UPDATE users SET password_hash = ${await hashPassword(req.body.next)} WHERE id = ${me.id}`;
    // Diğer cihazlardaki oturumları kapat, bu cihaza yeni oturum ver
    await sql`DELETE FROM sessions WHERE user_id = ${me.id}`;
    const { token, expires } = await createSession(sql, me.id);
    setSessionCookie(reply, token, expires);
    return { ok: true };
  });

  // ---------------------------------------------------------------- iki adımlı doğrulama
  const pwBody = (extra = {}) => ({
    schema: {
      body: {
        type: 'object', additionalProperties: false, required: Object.keys(extra).filter((k) => extra[k].required !== false),
        properties: Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, { type: 'string', maxLength: v.max }])),
      },
    },
  });
  async function checkPassword(userId, password) {
    const [row] = await sql`SELECT password_hash FROM users WHERE id = ${userId}`;
    if (!(await verifyPassword(password || '', row.password_hash))) fail(400, 'Parola hatalı.');
  }

  // 1) Kurulumu başlat: yeni anahtar + QR kod (henüz açılmaz)
  app.post('/api/me/2fa/setup', pwBody({ password: { max: 200 } }), async (req) => {
    const me = requireUser(req);
    await checkPassword(me.id, req.body.password);
    if (me.two_factor) fail(400, 'İki adımlı doğrulama zaten açık.');
    const secret = newSecret();
    await sql`UPDATE users SET totp_pending = ${secret} WHERE id = ${me.id}`;
    const uri = otpauthUri(secret, me.username);
    const qr = await QRCode.toString(uri, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    return { secret, uri, qr };
  });

  // 2) Uygulamadaki ilk kodla onayla: açılır, kurtarma kodları bir kez gösterilir, diğer oturumlar kapanır
  app.post('/api/me/2fa/enable', pwBody({ code: { max: 20 } }), async (req) => {
    const me = requireUser(req);
    const [u] = await sql`SELECT totp_pending, totp_secret FROM users WHERE id = ${me.id}`;
    if (u.totp_secret) fail(400, 'İki adımlı doğrulama zaten açık.');
    if (!u.totp_pending) fail(400, 'Önce kurulumu başlat.');
    if (codeFails.blocked(String(me.id))) fail(429, 'Çok fazla hatalı kod girildi. 15 dakika sonra tekrar dene.');
    const step = verifyCode(u.totp_pending, req.body.code, 0);
    if (step == null) { codeFails.fail(String(me.id)); fail(400, 'Kod hatalı. Uygulamada görünen güncel 6 haneli kodu gir (telefonunun saati doğru olmalı).'); }
    const codes = newRecoveryCodes();
    await sql`
      UPDATE users SET totp_secret = totp_pending, totp_pending = NULL, totp_last_step = ${step},
             totp_recovery = ${codes.map(hashRecovery)}
      WHERE id = ${me.id}`;
    const current = req.cookies[config.cookieName];
    await sql`DELETE FROM sessions WHERE user_id = ${me.id} AND token_hash <> ${createHash('sha256').update(current || '').digest()}`;
    return { ok: true, recoveryCodes: codes };
  });

  // Kapat: parola + güncel kod (ya da kurtarma kodu)
  app.post('/api/me/2fa/disable', pwBody({ password: { max: 200 }, code: { max: 40 } }), async (req) => {
    const me = requireUser(req);
    await checkPassword(me.id, req.body.password);
    if (!me.two_factor) fail(400, 'İki adımlı doğrulama zaten kapalı.');
    if (codeFails.blocked(String(me.id))) fail(429, 'Çok fazla hatalı kod girildi. 15 dakika sonra tekrar dene.');
    if (!(await checkSecondFactor(sql, me.id, req.body.code))) { codeFails.fail(String(me.id)); fail(400, 'Kod hatalı.'); }
    await sql`UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_last_step = 0, totp_recovery = '{}' WHERE id = ${me.id}`;
    return { ok: true };
  });

  // Yeni kurtarma kodları (eskiler geçersiz olur)
  app.post('/api/me/2fa/recovery', pwBody({ password: { max: 200 }, code: { max: 40 } }), async (req) => {
    const me = requireUser(req);
    await checkPassword(me.id, req.body.password);
    if (!me.two_factor) fail(400, 'İki adımlı doğrulama kapalı.');
    if (codeFails.blocked(String(me.id))) fail(429, 'Çok fazla hatalı kod girildi. 15 dakika sonra tekrar dene.');
    if (!(await checkSecondFactor(sql, me.id, req.body.code))) { codeFails.fail(String(me.id)); fail(400, 'Kod hatalı.'); }
    const codes = newRecoveryCodes();
    await sql`UPDATE users SET totp_recovery = ${codes.map(hashRecovery)} WHERE id = ${me.id}`;
    return { recoveryCodes: codes };
  });
}
