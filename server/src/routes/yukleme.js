// Panelden kapak / banner görseli yükleme (sadece yönetici).
//   POST /api/panel/upload   gövde: görselin kendisi (Content-Type: image/jpeg | image/png | image/webp)
// Dosya içeriğinin özetiyle adlandırılır (aynı görsel iki kez yüklenirse tek dosya olur) ve
// /yuklemeler/<ad> adresinden sunulur. Dosya türü uzantıya değil, dosyanın ilk baytlarına bakılarak belirlenir.
import { createHash } from 'node:crypto';
import { mkdir, writeFile, rename, access } from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { requireRole } from '../auth.js';
import { fail } from '../util.js';

export const MAX_UPLOAD = 2 * 1024 * 1024;

export function imageType(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

export default async function yuklemeRoutes(app) {
  // Sadece bu eklentide: görsel gövdeleri ham bayt olarak al
  app.addContentTypeParser(['image/jpeg', 'image/png', 'image/webp'], { parseAs: 'buffer', bodyLimit: MAX_UPLOAD },
    (req, body, done) => done(null, body));

  app.post('/api/panel/upload', { bodyLimit: MAX_UPLOAD }, async (req) => {
    requireRole(req, 'admin');
    const buf = req.body;
    if (!Buffer.isBuffer(buf) || !buf.length) fail(400, 'Görsel gönderilmedi.');
    const ext = imageType(buf);
    if (!ext) fail(415, 'Sadece JPEG, PNG veya WebP görsel yüklenebilir.');
    const name = `${createHash('sha256').update(buf).digest('hex').slice(0, 24)}.${ext}`;
    const file = path.join(config.uploadDir, name);
    await mkdir(config.uploadDir, { recursive: true });
    try { await access(file); } catch {
      const tmp = `${file}.${process.pid}.tmp`;
      await writeFile(tmp, buf, { mode: 0o644 });
      await rename(tmp, file);
    }
    return { url: `/yuklemeler/${name}` };
  });
}
