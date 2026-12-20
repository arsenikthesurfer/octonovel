// Panelde seçilebilen hazır türler (manga ve novel). Seriye bunların dışında elle tür de yazılabilir.
// Sitede zaten kullanılan yazımlarla uyumlu tutulur ("Drama", "Fantezi"); aynı türün başka yazımları
// TUR_ESLERI ile buradaki ada bağlanır ("Sci-Fi" → "Bilim Kurgu").
import { genreKey } from './util.js';

export const TUR_GRUPLARI = [
  { name: 'Ana türler', genres: [
    'Aksiyon', 'Macera', 'Komedi', 'Drama', 'Romantik', 'Fantezi', 'Bilim Kurgu', 'Korku', 'Gerilim', 'Gizem',
    'Psikolojik', 'Trajedi', 'Doğaüstü', 'Gündelik Hayat', 'Spor', 'Tarihî', 'Suç', 'Felsefi', 'Mecha',
  ] },
  { name: 'Temalar', genres: [
    'Okul Hayatı', 'Dövüş Sanatları', 'Büyü', 'Süper Güç', 'Kültivasyon', 'Sistem', 'Oyun', 'Sanal Gerçeklik',
    'Reenkarnasyon', 'Başka Dünya', 'Zaman Yolculuğu', 'Hayatta Kalma', 'İntikam', 'Kıyamet Sonrası', 'Distopya',
    'Askerî', 'Uzay', 'Süper Kahraman', 'Dedektif', 'Mafya', 'Ninja', 'Samuray', 'Canavarlar', 'İblisler',
    'Vampirler', 'Zombiler', 'Hayaletler', 'Tanrılar', 'Ejderhalar', 'Soylular', 'Saray Entrikası', 'Kötü Kadın',
    'Harem', 'Ters Harem', 'Yuri', 'BL', 'Cinsiyet Değişimi', 'Aile', 'Arkadaşlık', 'İş Hayatı', 'Müzik', 'Yemek',
    'Tıp', 'Kumar',
  ] },
  { name: 'Hedef kitle', genres: ['Shounen', 'Shoujo', 'Seinen', 'Josei'] },
  { name: 'Köken ve biçim', genres: [
    'Manhwa', 'Manhua', 'Webtoon', 'One-shot', 'Antoloji', 'Renkli', 'Uyarlama', 'Light Novel', 'Web Novel',
    'Xianxia', 'Wuxia', 'Xuanhuan',
  ] },
];

// Aynı türün başka yazımları (anahtar → buradaki ad)
const ESLER = {
  'Bilim Kurgu': ['Sci-Fi', 'Science Fiction', 'Bilimkurgu'],
  'Fantezi': ['Fantastik', 'Fantasy'],
  'Drama': ['Dram'],
  'Gündelik Hayat': ['Slice of Life', 'Hayattan Kesitler'],
  'Başka Dünya': ['Isekai'],
  'Okul Hayatı': ['School Life', 'Okul'],
  'Doğaüstü': ['Supernatural'],
  'Dövüş Sanatları': ['Martial Arts'],
  'Romantik': ['Romantizm', 'Romance', 'Aşk'],
  'Komedi': ['Comedy'],
  'Aksiyon': ['Action'],
  'Macera': ['Adventure'],
  'Korku': ['Horror'],
  'Gizem': ['Mystery'],
  'Psikolojik': ['Psychological'],
  'Trajedi': ['Tragedy'],
  'Tarihî': ['Tarihi', 'Historical'],
  'Kültivasyon': ['Cultivation', 'Yetişim'],
  'One-shot': ['Oneshot', 'Tek Bölüm'],
  'Kötü Kadın': ['Villainess'],
  'Shounen': ['Shonen'],
  'Shoujo': ['Shojo'],
};

export const TUR_ESLERI = new Map();
for (const g of TUR_GRUPLARI.flatMap((x) => x.genres)) TUR_ESLERI.set(genreKey(g), g);
for (const [ad, esler] of Object.entries(ESLER)) for (const e of esler) TUR_ESLERI.set(genreKey(e), ad);
