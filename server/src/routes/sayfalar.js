// Site sayfaları (API dışındaki adresler): Caddy dosya olarak bulamadığı her isteği buraya yollar.
//   /seri/<slug>, /oku/<slug>/<sıra>, /blog/<slug> ...  index.html, sayfaya özel başlık/açıklama/kapak ile
//   /sitemap.xml   arama motorları için adres listesi
//   /rss.xml       yeni bölümler ve blog yazıları
// Sayfanın kendisini yine tarayıcıdaki uygulama (app.js) çizer; burada sadece <head> doldurulur.
import path from 'node:path';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { config } from '../config.js';
import { recordBot } from '../botlar.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const SITE_NAME = 'Octonovel';
const DEFAULT_TITLE = 'Octonovel — Novel Okuma';
const DEFAULT_DESC = 'Xuanhuan ve fantastik novelleri Türkçe okuyabileceğin kütüphane.';

const STATIC_PAGES = {
  seriler: 'Seriler',
  blog: 'Blog',
  sss: 'Sıkça Sorulan Sorular',
  'ekibe-katil': 'Ekibe Katıl',
  gizlilik: 'Gizlilik Politikası',
  cerezler: 'Çerez Politikası',
  'kullanim-kosullari': 'Kullanım Koşulları',
  iletisim: 'İletişim & Telif',
};
const PRIVATE_PAGES = new Set(['kutuphane', 'panel']); // arama motorlarına kapalı

const escAttr = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const escXml = escAttr;
// Markdown işaretlerini ve fazla boşlukları at, kısalt
export function plain(text, max = 200) {
  const t = String(text || '')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/[*_`>]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return t.length > max ? t.slice(0, max - 1).replace(/\s+\S*$/, '') + '…' : t;
}

export const siteUrl = () => (config.siteUrl || config.origins[0] || 'http://localhost:3000').replace(/\/+$/, '');
// Göreli kapak adresini tam adrese çevir; sadece http(s) kabul
function absUrl(u) {
  if (!u) return null;
  if (/^https?:\/\//i.test(u)) return u;
  if (/^[a-z]+:/i.test(u)) return null;
  return siteUrl() + '/' + String(u).replace(/^\/+/, '');
}

let cache = { mtime: 0, html: '' };
async function indexHtml() {
  const file = path.join(ROOT, 'index.html');
  const st = await stat(file);
  if (st.mtimeMs !== cache.mtime) cache = { mtime: st.mtimeMs, html: await readFile(file, 'utf8') };
  return cache.html;
}

// index.html'deki <!--meta--> ... <!--/meta--> bloğunu sayfaya özel etiketlerle değiştir
export function renderHead(html, m) {
  const title = m.title ? `${m.title} — ${SITE_NAME}` : DEFAULT_TITLE;
  const desc = m.description || DEFAULT_DESC;
  const url = m.url ? siteUrl() + m.url : null;
  const image = absUrl(m.image) || siteUrl() + '/og.png';
  const tags = [
    `<title>${escAttr(title)}</title>`,
    `<meta name="description" content="${escAttr(desc)}">`,
    m.noindex ? `<meta name="robots" content="noindex">` : '',
    url ? `<link rel="canonical" href="${escAttr(url)}">` : '',
    `<meta property="og:type" content="${m.type || 'website'}">`,
    `<meta property="og:site_name" content="${SITE_NAME}">`,
    `<meta property="og:locale" content="tr_TR">`,
    `<meta property="og:title" content="${escAttr(m.title || DEFAULT_TITLE)}">`,
    `<meta property="og:description" content="${escAttr(desc)}">`,
    url ? `<meta property="og:url" content="${escAttr(url)}">` : '',
    `<meta property="og:image" content="${escAttr(image)}">`,
    `<meta name="twitter:card" content="${m.image ? 'summary' : 'summary_large_image'}">`,
    m.jsonld ? `<script type="application/ld+json">${JSON.stringify(m.jsonld).replace(/</g, '\\u003c')}</script>` : '',
  ].filter(Boolean).join('\n  ');
  return html.replace(/<!--meta-->[\s\S]*?<!--\/meta-->/, `<!--meta-->\n  ${tags}\n  <!--/meta-->`);
}

const pubChapters = (sql, seriesId) => sql`
  SELECT id, number, title, body, published_at FROM chapters
  WHERE series_id = ${seriesId} AND status = 'published' AND published_at <= now()
  ORDER BY number`;

// Adrese göre sayfa bilgisi; null = böyle bir sayfa yok (404)
async function pageMeta(sql, parts) {
  const [a, b, c] = parts;
  if (!parts.length) return { url: '/' };
  if (parts.length === 1 && STATIC_PAGES[a]) return { title: STATIC_PAGES[a], url: `/${a}` };
  if (PRIVATE_PAGES.has(a)) return { title: a === 'panel' ? 'Yönetim paneli' : 'Kütüphanem', noindex: true };
  if (a === 'seri' && parts.length === 2) {
    const [s] = await sql`SELECT id, slug, title, author, synopsis, cover_url, genres, status FROM series WHERE slug = ${b}`;
    if (!s) return null;
    return {
      title: s.title,
      description: plain(s.synopsis) || `${s.title} Türkçe oku.`,
      image: s.cover_url,
      url: `/seri/${s.slug}`,
      type: 'book',
      jsonld: {
        '@context': 'https://schema.org', '@type': 'Book', name: s.title,
        ...(s.author ? { author: { '@type': 'Person', name: s.author } } : {}),
        ...(s.genres?.length ? { genre: s.genres } : {}),
        inLanguage: 'tr', url: `${siteUrl()}/seri/${s.slug}`,
        ...(absUrl(s.cover_url) ? { image: absUrl(s.cover_url) } : {}),
      },
    };
  }
  if (a === 'oku' && parts.length === 3 && /^\d{1,5}$/.test(c)) {
    const [s] = await sql`SELECT id, slug, title, cover_url FROM series WHERE slug = ${b}`;
    if (!s) return null;
    const chs = await pubChapters(sql, s.id);
    const ch = chs[Number(c) - 1];
    if (!ch) return null;
    const name = ch.title ? `Bölüm ${ch.number}: ${ch.title}` : `Bölüm ${ch.number}`;
    return {
      title: `${s.title} — ${name}`,
      description: plain(ch.body, 180) || `${s.title} ${name} Türkçe oku.`,
      image: s.cover_url,
      url: `/oku/${s.slug}/${Number(c)}`,
      type: 'article',
    };
  }
  if (a === 'blog' && parts.length === 2) {
    const [p] = await sql`SELECT slug, title, excerpt, body FROM posts WHERE slug = ${b} AND NOT draft AND published_at <= now()`;
    if (!p) return null;
    return { title: p.title, description: plain(p.excerpt) || plain(p.body), url: `/blog/${p.slug}`, type: 'article' };
  }
  return null;
}

function pathParts(url) {
  try {
    return decodeURIComponent(url.split(/[?#]/)[0]).split('/').filter(Boolean);
  } catch { return null; }
}

export default async function sayfaRoutes(app) {
  const sql = app.sql;

  // Arama motoru / önizleme botlarının ziyaretlerini say (sadece bu eklentinin adresleri: sayfalar, sitemap, rss)
  app.addHook('onResponse', async (req) => { if (req.method === 'GET') recordBot(sql, req, req.log); });

  // Sayfalar herkese aynı; kısa süre önbelleğe alınabilir (oturum bilgisi içermez)
  const cacheable = (reply, secs) => reply.header('Cache-Control', `public, max-age=${secs}`);

  // Arama motorları: API ve panel taranmaz; site haritası sitenin kendi adresiyle
  app.get('/robots.txt', async (req, reply) => {
    cacheable(reply.type('text/plain; charset=utf-8'), 3600);
    return `User-agent: *\nDisallow: /api/\nDisallow: /panel\n\nSitemap: ${siteUrl()}/sitemap.xml\n`;
  });

  app.get('/sitemap.xml', async (req, reply) => {
    const base = siteUrl();
    const series = await sql`
      SELECT s.slug, greatest(s.updated_at, max(c.published_at)) AS mod,
             array_agg(c.number ORDER BY c.number) FILTER (WHERE c.id IS NOT NULL) AS nums
      FROM series s
      LEFT JOIN chapters c ON c.series_id = s.id AND c.status = 'published' AND c.published_at <= now()
      GROUP BY s.id ORDER BY s.slug`;
    const posts = await sql`SELECT slug, published_at AS mod FROM posts WHERE NOT draft AND published_at <= now() ORDER BY published_at DESC`;
    const url = (loc, mod) => `<url><loc>${escXml(base + loc)}</loc>${mod ? `<lastmod>${new Date(mod).toISOString().slice(0, 10)}</lastmod>` : ''}</url>`;
    const urls = [url('/'), url('/seriler'), url('/blog')];
    for (const s of series) {
      urls.push(url(`/seri/${s.slug}`, s.mod));
      (s.nums || []).forEach((_, i) => urls.push(url(`/oku/${s.slug}/${i + 1}`)));
    }
    for (const p of posts) urls.push(url(`/blog/${p.slug}`, p.mod));
    cacheable(reply, 600).type('application/xml; charset=utf-8');
    return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
  });

  app.get('/rss.xml', async (req, reply) => {
    const base = siteUrl();
    // Bölümün sıra numarası (okuma adresindeki) için seri içindeki yerini de hesapla
    const chapters = await sql`
      SELECT * FROM (
        SELECT c.number, c.title, c.body, c.published_at, s.slug, s.title AS series_title,
               row_number() OVER (PARTITION BY c.series_id ORDER BY c.number) AS idx
        FROM chapters c JOIN series s ON s.id = c.series_id
        WHERE c.status = 'published' AND c.published_at <= now()
      ) x ORDER BY published_at DESC LIMIT 50`;
    const posts = await sql`SELECT slug, title, excerpt, body, published_at FROM posts WHERE NOT draft AND published_at <= now() ORDER BY published_at DESC LIMIT 20`;
    const items = [
      ...chapters.map((c) => ({
        title: `${c.series_title} — Bölüm ${c.number}${c.title ? `: ${c.title}` : ''}`,
        link: `${base}/oku/${c.slug}/${c.idx}`, date: c.published_at, desc: plain(c.body, 300), cat: c.series_title,
      })),
      ...posts.map((p) => ({ title: p.title, link: `${base}/blog/${p.slug}`, date: p.published_at, desc: plain(p.excerpt, 300) || plain(p.body, 300), cat: 'Blog' })),
    ].sort((x, y) => new Date(y.date) - new Date(x.date)).slice(0, 50);
    const xmlItems = items.map((i) => `    <item>
      <title>${escXml(i.title)}</title>
      <link>${escXml(i.link)}</link>
      <guid isPermaLink="true">${escXml(i.link)}</guid>
      <pubDate>${new Date(i.date).toUTCString()}</pubDate>
      <category>${escXml(i.cat)}</category>
      <description>${escXml(i.desc)}</description>
    </item>`).join('\n');
    cacheable(reply, 600).type('application/rss+xml; charset=utf-8');
    return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
  <channel>
    <title>${SITE_NAME}</title>
    <link>${base}/</link>
    <atom:link href="${base}/rss.xml" rel="self" type="application/rss+xml"/>
    <description>${escXml(DEFAULT_DESC)}</description>
    <language>tr</language>
${xmlItems}
  </channel>
</rss>
`;
  });

  // Uygulama sayfaları. /api ve dosyalar buraya gelmez (Caddy ayırır).
  app.get('/*', async (req, reply) => {
    if (req.url.startsWith('/api/')) return reply.callNotFound();
    const parts = pathParts(req.url);
    // Dosya gibi görünen ama bulunmayan adresler (ör. /eski.png): düz 404
    if (!parts || (parts.length && /\.[a-z0-9]{1,5}$/i.test(parts[parts.length - 1]))) return reply.callNotFound();
    const meta = await pageMeta(sql, parts);
    const html = renderHead(await indexHtml(), meta || { title: 'Sayfa bulunamadı', noindex: true });
    if (!meta) reply.code(404);
    else if (!meta.noindex) cacheable(reply, 60);
    return reply.type('text/html; charset=utf-8').send(html);
  });
}
