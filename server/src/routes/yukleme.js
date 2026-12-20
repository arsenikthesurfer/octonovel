// Panelden görsel yükleme.
//   POST /api/panel/upload             kapak / banner (sadece yönetici), en fazla 2 MB
//   POST /api/panel/series/:id/pages   manga bölüm sayfası (yönetici ya da serinin çevirmeni), en fazla 10 MB;
//                                      /yuklemeler/sayfalar/<seri no>/<ad> altına kaydedilir
// Gövde: görselin kendisi (Content-Type: image/jpeg | image/png | image/webp).
// Dosya içeriğinin özetiyle adlandırılır (aynı görsel iki kez yüklenirse tek dosya olur) ve
// /yuklemeler/<ad> adresinden sunulur. Dosya türü uzantıya değil, dosyanın ilk baytlarına bakılarak belirlenir.
import { createHash } from 'node:crypto';
import { mkdir, writeFile, rename, access } from 'node:fs/promises';
import path from 'node:path';
import { config } from '../config.js';
import { requireRole, requireSeriesAccess } from '../auth.js';
import { fail } from '../util.js';

export const MAX_UPLOAD = 2 * 1024 * 1024;
export const MAX_PAGE = 10 * 1024 * 1024;

export function imageType(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

export default async function yuklemeRoutes(app) {
  // Sadece bu eklentide: görsel gövdeleri ham bayt olarak al
  app.addContentTypeParser(['image/jpeg', 'image/png', 'image/webp'], { parseAs: 'buffer', bodyLimit: MAX_PAGE },
    (req, body, done) => done(null, body));

  // Görseli içerik özetiyle adlandırıp dir altına yazar (aynı dosya zaten varsa dokunmaz); dosya adını döner
  async function store(buf, dir) {
    if (!Buffer.isBuffer(buf) || !buf.length) fail(400, 'Görsel gönderilmedi.');
    const ext = imageType(buf);
    if (!ext) fail(415, 'Sadece JPEG, PNG veya WebP görsel yüklenebilir.');
    const name = `${createHash('sha256').update(buf).digest('hex').slice(0, 24)}.${ext}`;
    const file = path.join(dir, name);
    await mkdir(dir, { recursive: true });
    try { await access(file); } catch {
      const tmp = `${file}.${process.pid}.tmp`;
      await writeFile(tmp, buf, { mode: 0o644 });
      await rename(tmp, file);
    }
    return name;
  }

  app.post('/api/panel/upload', { bodyLimit: MAX_UPLOAD }, async (req) => {
    requireRole(req, 'admin');
    const name = await store(req.body, config.uploadDir);
    return { url: `/yuklemeler/${name}` };
  });

  app.post('/api/panel/series/:id/pages', { bodyLimit: MAX_PAGE }, async (req) => {
    const seriesId = Number(req.params.id);
    if (!Number.isInteger(seriesId) || seriesId <= 0) fail(404, 'Seri bulunamadı.');
    const [s] = await app.sql`SELECT type FROM series WHERE id = ${seriesId}`;
    if (!s) fail(404, 'Seri bulunamadı.');
    await requireSeriesAccess(app.sql, req, seriesId);
    if (s.type !== 'manga') fail(400, 'Sayfa görseli sadece manga serilerine yüklenebilir.');
    const name = await store(req.body, path.join(config.uploadDir, 'sayfalar', String(seriesId)));
    return { url: `/yuklemeler/sayfalar/${seriesId}/${name}` };
  });
}
