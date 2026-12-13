// Site ayarları. Boş bırakılan bağlantılar sitede gösterilmez.
window.SITE = {
  name: "Octonovel",
  tagline: "Novel okuma",
  discord: "https://discord.gg/F5D9vVrcbj",        // ör. "https://discord.gg/davet-kodu"
  twitter: "",          // ör. "https://x.com/kullanici"
  instagram: "",        // ör. "https://instagram.com/kullanici"
  donate: "",           // ör. Patreon / Kreosus / Buy Me a Coffee bağlantısı
  contact: "iletisim@octonovel.com",        // telif ve iletişim e-postası, ör. "iletisim@octonovel.com"
  source: "https://github.com/arsenikthesurfer/octonovel",           // açık kaynak deposu (AGPL-3.0), ör. "https://github.com/KULLANICI/octonovel"

  // Gizlilik Politikası'ndaki "veri sorumlusu" (site sahibinin adı ya da ekip adı)
  legal: {
    owner: "",          // boşsa "Octonovel yönetimi" yazar
    updated: "9 Aralık 2026"
  },

  // "Ekibe Katıl!" sayfası
  join: {
    url: "",            // başvuru formu (ör. Google Form) veya Discord daveti
    text: "Çeviri, editörlük ve redaksiyon için gönüllü ekip arkadaşları arıyoruz. Deneyim şart değil; öğrenmeye istekli olman yeterli. Başvurmak için Discord sunucumuza katıl ve /basvuru komutunu yaz.",
    roles: [
      { name: "Çevirmen", desc: "Çince ya da İngilizceden Türkçeye bölüm çevirisi." },
      { name: "Editör", desc: "Çevirilerin akıcılık, terim ve isim tutarlılığı kontrolü." },
      { name: "Redaktör", desc: "Yayın öncesi imla, noktalama ve anlatım düzeltmeleri." }
    ]
  },

  // Sıkça Sorulan Sorular sayfası
  faq: [
    { q: "Yeni bölümler ne zaman çıkıyor?", a: "Belirli bir takvimimiz yok; bölümler hazır oldukça yayınlanır. Duyurular kutusunu ve Discord sunucumuzu takip edebilirsin." },
    { q: "Okuma geçmişim nerede saklanıyor?", a: "Giriş yapmadıysan okuma geçmişin ve favorilerin yalnızca bu tarayıcıda saklanır. Giriş yaptıysan hesabına da kaydedilir; telefonda kaldığın yerden bilgisayarda devam edebilirsin. Giriş yapmadan tarayıcı verilerini silersen veya başka cihaza geçersen sıfırlanır. Ayrıntılar Gizlilik Politikası'nda." },
    { q: "Kayıt için e-posta gerekiyor mu? Parolamı unutursam ne olur?", a: "Hayır, sadece kullanıcı adı ve parola yeterli. Parolanı unutursan Discord sunucumuzdan ya da İletişim sayfasından yöneticilere yaz; hesabın sana ait olduğunu doğruladıktan sonra geçici bir parola verirler." },
    { q: "Ekibe nasıl katılabilirim?", a: "Üst menüdeki \"Ekibe Katıl!\" butonundan başvuru sayfasına ulaşabilirsin." },
    { q: "Bir içeriğin hakları bana ait, ne yapmalıyım?", a: "İletişim & Telif sayfasındaki bilgilerle bize yaz; bildirimin incelenir ve haklı bulunursa içerik en geç 3 iş günü içinde kaldırılır." }
  ],

  // Yorumlar: GitHub Discussions tabanlı Giscus (https://giscus.app).
  // Kurulum adımları README'de. Dört alan da doluysa yorumlar açılır.
  giscus: {
    repo: "KULLANICI/DEPO",
    repoId: "",
    category: "Yorumlar",
    categoryId: ""
  }
};
