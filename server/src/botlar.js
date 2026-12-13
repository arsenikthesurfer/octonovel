// Bot ziyaretleri: hangi arama motoru / önizleme botu siteye ne zaman uğradı.
// User-Agent kolayca taklit edilebildiği için arama motorlarının botları ters DNS ile doğrulanır
// (Google'ın önerdiği yöntem: IP -> ad -> aynı IP). Doğrulanamayanlar ayrı sayılır.
import { reverse, lookup } from 'node:dns/promises';
import { istanbulDay } from './util.js';

// [ad, User-Agent deseni, doğrulama için alan adı sonları (yoksa doğrulanmaz)]
const BOTS = [
  ['Google', /googlebot|google-inspectiontool|googleother|storebot-google|adsbot-google|mediapartners-google|google-extended/i, ['.googlebot.com', '.google.com', '.googleusercontent.com']],
  ['Bing', /bingbot|bingpreview|msnbot/i, ['.search.msn.com']],
  ['Yandex', /yandex(bot|images|mobilebot|webmaster)/i, ['.yandex.ru', '.yandex.net', '.yandex.com']],
  ['Apple', /applebot/i, ['.applebot.apple.com']],
  ['DuckDuckGo', /duckduckbot|duckassistbot/i, null],
  ['Discord önizleme', /discordbot/i, null],
  ['WhatsApp önizleme', /whatsapp/i, null],
  ['Telegram önizleme', /telegrambot/i, null],
  ['X/Twitter önizleme', /twitterbot/i, null],
  ['Facebook önizleme', /facebookexternalhit|facebookcatalog|meta-externalagent/i, null],
];
export const OTHER_BOT = /bot\b|crawl|spider|slurp|scrap/i;

export function botName(ua = '') {
  for (const [name, re] of BOTS) if (re.test(ua)) return name;
  return OTHER_BOT.test(ua) ? 'Diğer botlar' : null;
}

// IP -> doğrulandı mı (1 gün bellekte; diske yazılmaz)
const cache = new Map();
async function verified(name, ip) {
  const suffixes = BOTS.find((b) => b[0] === name)?.[2];
  if (!suffixes) return true;
  if (process.env.OCTO_BOT_DNS === '0') return true; // testler
  const key = `${name}|${ip}`;
  const hit = cache.get(key);
  if (hit && hit.until > Date.now()) return hit.ok;
  let ok = false;
  try {
    const names = await reverse(ip);
    for (const host of names) {
      if (!suffixes.some((s) => host.toLowerCase().endsWith(s))) continue;
      const back = await lookup(host, { all: true });
      if (back.some((a) => a.address === ip)) { ok = true; break; }
    }
  } catch { ok = false; }
  if (cache.size > 5000) cache.clear();
  cache.set(key, { ok, until: Date.now() + 86_400_000 });
  return ok;
}

// İsteği sayar; yanıtı bekletmez, hata olursa sessizce geçer
export function recordBot(sql, req, log) {
  const ua = req.headers['user-agent'] || '';
  const name = botName(ua);
  if (!name) return;
  const path = (req.url || '/').split('?')[0].slice(0, 120);
  const seen = new Date(), day = istanbulDay(seen); // doğrulama sürerken sıra karışmasın: istek anı
  (async () => {
    const bot = (await verified(name, req.ip)) ? name : `${name} (sahte, doğrulanamadı)`;
    await sql`
      INSERT INTO site_bots (day, bot, hits, last_seen, last_path) VALUES (${day}, ${bot}, 1, ${seen}, ${path})
      ON CONFLICT (day, bot) DO UPDATE SET hits = site_bots.hits + 1,
        last_path = CASE WHEN EXCLUDED.last_seen >= site_bots.last_seen THEN EXCLUDED.last_path ELSE site_bots.last_path END,
        last_seen = greatest(site_bots.last_seen, EXCLUDED.last_seen)`;
  })().catch((e) => log && log.warn({ err: e }, 'bot kaydı yazılamadı'));
}
