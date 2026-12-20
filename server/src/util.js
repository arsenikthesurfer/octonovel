// Ortak yardımcılar

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.statusCode = status;
  }
}
export const fail = (status, message) => { throw new HttpError(status, message); };

// "Ay Bekçisi: Fener!" -> "ay-bekcisi-fener"
const TR = { ç: 'c', ğ: 'g', ı: 'i', i: 'i', ö: 'o', ş: 's', ü: 'u', â: 'a', î: 'i', û: 'u' };
export function slugify(text) {
  return String(text)
    .toLocaleLowerCase('tr')
    .replace(/[çğıiöşüâîû]/g, (c) => TR[c] || c)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

// Tür etiketlerinin karşılaştırma anahtarı: "Dövüş Sanatları" = "Dövüşsanatları" = "dovus sanatlari"
export const genreKey = (g) => String(g).toLocaleLowerCase('tr').replace(/ı/g, 'i')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');

// Sadece http(s) ve site içi (#/ veya /) bağlantılara izin ver
export function safeUrl(u) {
  if (u == null || u === '') return null;
  const s = String(u).trim();
  if (/^https?:\/\//i.test(s) || /^#\//.test(s) || /^\/(?!\/)/.test(s)) return s.slice(0, 500);
  return null;
}

// Basit, bellek içi istek sınırlayıcı (tek sunucu için yeterli)
export function rateLimiter({ limit, windowMs }) {
  // Sadece otomatik testlerde kapatılır (OCTO_TEST_NO_LIMITS=1)
  if (process.env.OCTO_TEST_NO_LIMITS === '1') return () => true;
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  }, windowMs).unref();
  return (key) => {
    const now = Date.now();
    let h = hits.get(key);
    if (!h || h.reset < now) { h = { n: 0, reset: now + windowMs }; hits.set(key, h); }
    h.n += 1;
    return h.n <= limit;
  };
}

// Sadece başarısız denemeleri sayan sınırlayıcı (hesap başına giriş denemesi için).
// Testlerde de açıktır; anahtar başına `limit` hata, `windowMs` boyunca.
export function failureCounter({ limit, windowMs }) {
  const fails = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of fails) if (v.reset < now) fails.delete(k);
  }, windowMs).unref();
  const get = (key) => { const f = fails.get(key); return f && f.reset >= Date.now() ? f : null; };
  return {
    blocked: (key) => (get(key)?.n || 0) >= limit,
    fail(key) {
      let f = get(key);
      if (!f) { f = { n: 0, reset: Date.now() + windowMs }; fails.set(key, f); }
      f.n += 1;
    },
    clear: (key) => fails.delete(key),
  };
}

export const istanbulDay = (d = new Date()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(d); // YYYY-MM-DD
