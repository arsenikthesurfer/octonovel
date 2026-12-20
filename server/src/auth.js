import { scrypt, randomBytes, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { config } from './config.js';
import { fail } from './util.js';

const scryptAsync = promisify(scrypt);
const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEYLEN = 64;

// Biçim: scrypt$N$r$p$tuz$özet (base64url)
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, KEYLEN, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64url'), key.toString('base64url')].join('$');
}

export async function verifyPassword(password, stored) {
  const parts = String(stored).split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, N, r, p, saltB64, keyB64] = parts;
  const expected = Buffer.from(keyB64, 'base64url');
  const key = await scryptAsync(password, Buffer.from(saltB64, 'base64url'), expected.length, {
    N: Number(N), r: Number(r), p: Number(p), maxmem: SCRYPT.maxmem,
  });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

const sha256 = (s) => createHash('sha256').update(s).digest();

export async function createSession(sql, userId) {
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + config.sessionDays * 86400_000);
  await sql`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (${sha256(token)}, ${userId}, ${expires})`;
  return { token, expires };
}

export async function destroySession(sql, token) {
  if (token) await sql`DELETE FROM sessions WHERE token_hash = ${sha256(token)}`;
}

export async function userFromToken(sql, token) {
  if (!token || token.length > 100) return null;
  const [u] = await sql`
    SELECT u.id, u.username, u.email, u.role, u.banned, (u.totp_secret IS NOT NULL) AS two_factor
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ${sha256(token)} AND s.expires_at > now()`;
  if (!u || u.banned) return null;
  return u;
}

// Otomasyon anahtarı: "Authorization: Bearer octo_..." (bkz. cli.js token-olustur)
export const API_TOKEN_PREFIX = 'octo_';
export function newApiToken() {
  const token = API_TOKEN_PREFIX + randomBytes(32).toString('base64url');
  return { token, hash: sha256(token) };
}
export async function userFromApiToken(sql, header) {
  const m = /^Bearer\s+(octo_[A-Za-z0-9_-]{20,80})$/.exec(String(header || ''));
  if (!m) return null;
  const [u] = await sql`
    UPDATE api_tokens t SET last_used_at = now() FROM users u
    WHERE t.token_hash = ${sha256(m[1])} AND u.id = t.user_id
    RETURNING u.id, u.username, u.email, u.role, u.banned, (u.totp_secret IS NOT NULL) AS two_factor, t.id AS token_id`;
  if (!u || u.banned || !['translator', 'admin'].includes(u.role)) return null;
  return u;
}

export function setSessionCookie(reply, token, expires) {
  reply.setCookie(config.cookieName, token, {
    path: '/', httpOnly: true, sameSite: 'lax', secure: config.production, expires,
  });
}
export function clearSessionCookie(reply) {
  reply.clearCookie(config.cookieName, { path: '/' });
}

// Yetki yardımcıları (route içinde çağrılır)
export function requireUser(req) {
  if (!req.user) fail(401, 'Bu işlem için giriş yapmalısın.');
  return req.user;
}
export function requireRole(req, ...roles) {
  const u = requireUser(req);
  if (!roles.includes(u.role)) fail(403, 'Bu işlem için yetkin yok.');
  return u;
}

// Çevirmen sadece üyesi olduğu seride çalışabilir; admin her yerde
export async function requireSeriesAccess(sql, req, seriesId) {
  const u = requireRole(req, 'translator', 'admin');
  if (u.role === 'admin') return u;
  const [m] = await sql`SELECT 1 FROM series_members WHERE series_id = ${seriesId} AND user_id = ${u.id}`;
  if (!m) fail(403, 'Bu seride çalışma yetkin yok.');
  return u;
}

export const USERNAME_RE = /^[A-Za-z0-9_]{3,24}$/;
