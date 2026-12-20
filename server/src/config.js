// Ayarlar ortam değişkenlerinden okunur. Varsayılanlar FreeBSD sunucusuna göredir.
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const env = process.env;

export const config = {
  port: Number(env.PORT || 3000),
  host: env.HOST || '127.0.0.1',
  production: env.NODE_ENV === 'production',

  // PostgreSQL: FreeBSD'de soket /tmp altında; giriş "peer" (şifresiz, işletim sistemi kullanıcısı)
  db: {
    host: env.DB_HOST || '/tmp',
    port: Number(env.DB_PORT || 5432),
    database: env.DB_NAME || 'octonovel',
    username: env.DB_USER || 'octonovel',
    password: env.DB_PASSWORD || undefined,
    max: Number(env.DB_POOL || 10),
  },

  // Sitenin adresi: değiştiren istekler (POST/PUT/DELETE) sadece buradan gelebilir
  origins: (env.ALLOWED_ORIGINS || 'http://localhost:3000').split(',').map((s) => s.trim()).filter(Boolean),

  // Okunma sayacında okurları ayırt etmek için gizli tuz. Sunucu yeniden başlayınca
  // değişirse aynı gün aynı okur bir kez daha sayılabilir; bu kabul edilebilir.
  viewSalt: env.VIEW_SALT || randomBytes(16).toString('hex'),

  // Sitenin kendi adresi (sitemap, RSS, paylaşım önizlemeleri)
  siteUrl: env.SITE_URL || '',

  // Panelden yüklenen kapak/banner/sayfa görselleri. Varsayılan: uygulama klasörünün yanındaki
  // yuklemeler/; web sunucusu /yuklemeler/ adresinden sunar.
  uploadDir: env.UPLOAD_DIR || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../yuklemeler'),

  sessionDays: Number(env.SESSION_DAYS || 30),
  cookieName: 'octo_sid',
};
