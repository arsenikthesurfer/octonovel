// main dalına yapılan her gönderimde Discord kanalına bir duyuru kartı yollar.
// Webhook adresi depoda tutulmaz: Settings → Secrets and variables → Actions → DISCORD_WEBHOOK.
// Bir gönderimi duyurmamak için son commit mesajına [sessiz] yazılabilir.
import { readFile } from 'node:fs/promises';

const RENK = 0xa3201c;
const EN_FAZLA = 10;

const olay = JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH, 'utf8'));
const commitler = olay.commits || [];

if (olay.deleted || !commitler.length) {
  console.log('Duyurulacak commit yok.');
  process.exit(0);
}
if (/\[sessiz\]/i.test(olay.head_commit?.message || '')) {
  console.log('[sessiz] etiketi var, duyuru atlanıyor.');
  process.exit(0);
}

const depo = olay.repository;
const baslik = (mesaj) => mesaj.split('\n')[0].trim();
const kisa = (sha) => sha.slice(0, 7);
const tekil = commitler.length === 1;

const satirlar = commitler.slice(-EN_FAZLA).map((c) =>
  `[\`${kisa(c.id)}\`](${c.url}) ${baslik(c.message)}`.slice(0, 300));
if (commitler.length > EN_FAZLA) satirlar.unshift(`…ve ${commitler.length - EN_FAZLA} commit daha`);

const degisen = new Set(commitler.flatMap((c) => [...(c.added || []), ...(c.modified || [])]));
const alanlar = [];
if (degisen.has('CHANGELOG.md')) {
  alanlar.push({ name: 'Değişiklik notları', value: `[CHANGELOG.md](${depo.html_url}/blob/${olay.after}/CHANGELOG.md) dosyasında ayrıntılı olarak anlatıldı.` });
}
if ([...degisen].some((f) => f.startsWith('server/src/migrations/'))) {
  alanlar.push({ name: 'Veritabanı', value: 'Yeni bir migrasyon var: güncelledikten sonra `server/` içinde `npm run migrate` çalıştırın.' });
}

const kart = {
  author: { name: olay.sender.login, url: olay.sender.html_url, icon_url: olay.sender.avatar_url },
  title: (tekil ? `Octonovel · ${baslik(commitler[0].message)}` : `Octonovel · ${commitler.length} yeni güncelleme`).slice(0, 256),
  url: tekil ? commitler[0].url : olay.compare,
  description: satirlar.join('\n').slice(0, 4000),
  color: RENK,
  fields: alanlar,
  thumbnail: { url: `https://raw.githubusercontent.com/${depo.full_name}/${olay.after}/favicon.png` },
  footer: { text: 'Kaynak kodu güncellendi' },
  timestamp: olay.head_commit?.timestamp || new Date().toISOString(),
};

const adres = process.env.DISCORD_WEBHOOK;
if (!adres) {
  console.log('DISCORD_WEBHOOK tanımlı değil; gönderilecek kart:\n' + JSON.stringify(kart, null, 2));
  process.exit(0);
}

const yanit = await fetch(adres, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ username: 'Octonovel', embeds: [kart], allowed_mentions: { parse: [] } }),
});
if (!yanit.ok) {
  console.error(`Discord yanıtı: ${yanit.status} ${await yanit.text()}`);
  process.exit(1);
}
console.log('Duyuru gönderildi.');
