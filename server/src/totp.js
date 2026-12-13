// İki adımlı doğrulama: zamana dayalı tek kullanımlık kod (TOTP, RFC 6238).
// Google Authenticator, Microsoft Authenticator, Aegis, 2FAS, 1Password vb. ile uyumlu:
// SHA-1, 6 hane, 30 saniye.
import { createHmac, createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const STEP = 30;

export function base32Encode(buf) {
  let bits = 0, value = 0, out = '';
  for (const b of buf) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function base32Decode(str) {
  const s = String(str).toUpperCase().replace(/[\s=-]/g, '');
  let bits = 0, value = 0;
  const out = [];
  for (const ch of s) {
    const i = B32.indexOf(ch);
    if (i < 0) throw new Error('geçersiz base32');
    value = (value << 5) | i; bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

export const newSecret = () => base32Encode(randomBytes(20)); // 160 bit

export function codeAt(secret, step) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', base32Decode(secret)).update(msg).digest();
  const off = h[h.length - 1] & 15;
  const n = (h.readUInt32BE(off) & 0x7fffffff) % 1_000_000;
  return String(n).padStart(6, '0');
}

// Kod doğruysa kullanılan zaman adımını döner (tekrar kullanımı engellemek için saklanır), değilse null.
// Saat farkına karşı bir önceki ve bir sonraki 30 saniye de kabul edilir.
export function verifyCode(secret, code, lastStep = 0, now = Date.now()) {
  const c = String(code || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const cur = Math.floor(now / 1000 / STEP);
  for (const step of [cur - 1, cur, cur + 1]) {
    if (step <= Number(lastStep || 0)) continue; // aynı kod ikinci kez kullanılamaz
    if (timingSafeEqual(Buffer.from(codeAt(secret, step)), Buffer.from(c))) return step;
  }
  return null;
}

export const otpauthUri = (secret, username, issuer = 'Octonovel') =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(username)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=${STEP}`;

// Kurtarma kodları: telefon kaybolursa bir kez kullanılır. Veritabanında sadece özetleri durur.
const RC = 'abcdefghjkmnpqrstuvwxyz23456789'; // karışan harfler yok (0/o, 1/l/i)
export function newRecoveryCodes(n = 8) {
  return Array.from({ length: n }, () => {
    let s = '';
    for (let i = 0; i < 10; i++) s += RC[randomInt(RC.length)];
    return `${s.slice(0, 5)}-${s.slice(5)}`;
  });
}
export const normRecovery = (c) => String(c || '').toLowerCase().replace(/[^a-z0-9]/g, '');
export const hashRecovery = (c) => createHash('sha256').update(normRecovery(c)).digest('hex');
