/* Octonovel — yasal sayfalar: Gizlilik (KVKK aydınlatma), Çerezler, Kullanım Koşulları, İletişim & Telif.
   Metinler sitenin gerçekte ne yaptığına göre yazıldı; site sahibi bilgileri config.js içindeki
   SITE.legal ve SITE.contact alanlarından gelir. Uygulamaya yeni bir veri işleme eklenirse
   (ör. analiz aracı, reklam, e-posta bülteni) bu metinlerin de güncellenmesi gerekir. */
(function () {
  const O = window.Octo;
  if (!O) return;
  const { SITE, esc, app } = O;
  const L = Object.assign({ owner: "", updated: "7 Aralık 2026" }, SITE.legal || {});
  const owner = () => esc(L.owner || `${SITE.name} yönetimi`);
  const mail = () => SITE.contact
    ? `<a href="mailto:${esc(SITE.contact)}">${esc(SITE.contact)}</a>`
    : `<i>(iletişim adresi yakında eklenecek)</i>`;

  function page(title, body) {
    document.title = `${title} — ${SITE.name}`;
    app.innerHTML = `<div class="wrap narrow-page legal">
      <h1 class="serif-title page"><span>${title}</span></h1>
      <p class="muted small">Son güncelleme: ${esc(L.updated)}</p>
      ${body}
      <nav class="legal-nav"><a href="/gizlilik">Gizlilik Politikası</a> · <a href="/cerezler">Çerez Politikası</a> · <a href="/kullanim-kosullari">Kullanım Koşulları</a> · <a href="/iletisim">İletişim &amp; Telif</a></nav>
    </div>`;
  }

  O.routes["gizlilik"] = () => page("Gizlilik Politikası", `
    <p>Bu metin, 6698 sayılı Kişisel Verilerin Korunması Kanunu (KVKK) kapsamında, ${esc(SITE.name)} sitesini
    (${esc(location.host)}) kullanırken hangi kişisel verilerinin işlendiğini açıklar. Veri sorumlusu: <b>${owner()}</b>,
    iletişim: ${mail()}.</p>

    <h2>Hangi verileri işliyoruz?</h2>
    <ul>
      <li><b>Hesap bilgileri:</b> Kayıt olursan yalnızca kullanıcı adın ve parolan. E-posta adresi
      istemiyoruz. Parolan geri çevrilemeyecek şekilde şifrelenerek (scrypt) saklanır; biz de göremeyiz.
      İki adımlı doğrulamayı açarsan doğrulama uygulamanla paylaşılan anahtar ve kurtarma kodlarının geri
      çevrilemeyen özetleri de saklanır; kapatınca silinir.</li>
      <li><b>Paylaştıkların:</b> Yazdığın yorumlar, verdiğin puanlar ve yaptığın şikâyet bildirimleri.</li>
      <li><b>Oturum bilgisi:</b> Giriş yaptığında tarayıcına bir oturum çerezi bırakılır (ayrıntısı
      <a href="/cerezler">Çerez Politikası</a>'nda).</li>
      <li><b>Okunma sayısı:</b> Bir bölümün kaç kez okunduğunu sayarken aynı kişiyi aynı gün iki kez saymamak için
      IP adresin ve tarayıcı bilginden tek yönlü bir özet (hash) oluşturulur. IP adresin bu şekilde saklanmaz ve
      özet en geç iki gün içinde silinir.</li>
      <li><b>Ziyaret istatistikleri:</b> Sitenin kaç kişi tarafından ziyaret edildiğini görmek için hangi sayfaların
      açıldığı, cihaz türü (telefon/bilgisayar/tablet) ve varsa geldiğin sitenin adı (ör. google.com) yalnızca
      <i>günlük toplam sayılar</i> olarak tutulur. Aynı kişiyi aynı gün bir kez saymak için yukarıdaki gibi tek yönlü
      bir özet kullanılır ve en geç iki gün içinde silinir. Çerez kullanılmaz, IP adresin saklanmaz, kimseyle
      paylaşılmaz. Tarayıcında "izlenme" tercihini (Do Not Track / Global Privacy Control) kapattıysan hiç sayılmazsın.</li>
      <li><b>Kötüye kullanım koruması:</b> Çok sayıda hatalı giriş ya da kayıt denemesini engellemek için IP adresin
      kısa bir süre yalnızca sunucunun belleğinde tutulur; diske yazılmaz.</li>
      <li><b>Kitaplığın:</b> Favorilerin, kaldığın yer ve okuduğun bölümler tarayıcında saklanır. Giriş yaptıysan
      başka cihazlarında da görebilmen için hesabına da kaydedilir; çıkış yapınca o tarayıcıdan silinir, hesabını
      silince sunucudan da silinir. Giriş yapmadıysan bize gönderilmez.</li>
      <li><b>Cihazındaki ayarlar:</b> Okuma ayarların (yazı boyutu, sayfa rengi) ve tema tercihin yalnızca
      tarayıcında saklanır; bize gönderilmez.</li>
    </ul>

    <p>Bu veriler, siteyi kullanırken elektronik ortamda, kısmen otomatik yollarla (formlar ve sunucu işlemleri) toplanır.</p>

    <h2>Neden işliyoruz? (Amaç ve hukuki sebep)</h2>
    <ul>
      <li>Hesabını oluşturmak, giriş yapmanı sağlamak, yorum ve puan özelliklerini sunmak
      (KVKK m. 5/2-c: sözleşmenin kurulması ve ifası).</li>
      <li>Siteyi güvenli tutmak, kötüye kullanımı ve hukuka aykırı içerikleri önlemek
      (KVKK m. 5/2-f: meşru menfaat; m. 5/2-ç: hukuki yükümlülük).</li>
    </ul>
    <p>Verilerini reklam, profil çıkarma ya da pazarlama için kullanmıyoruz; üçüncü kişilere satmıyoruz.
    Sitede analiz aracı, reklam ya da sosyal medya takip kodu yoktur. Yazı tipleri dahil tüm dosyalar kendi
    sunucumuzdan sunulur.</p>

    <h2>Veriler nerede ve ne kadar süre saklanır?</h2>
    <ul>
      <li>Veriler Türkiye'deki sunucumuzda tutulur; yurt dışına aktarılmaz.</li>
      <li>Hesap bilgilerin ve paylaştıkların, hesabını silene kadar saklanır.</li>
      <li>Oturumlar en fazla 30 gün sürer; süresi dolan oturumlar otomatik silinir.</li>
      <li>Sunucunun güvenlik yedekleri 14 gün tutulur. Hesabını sildiğinde verilerin hemen siteden kaldırılır;
      yedeklerden de en geç 14 gün içinde kendiliğinden silinir.</li>
    </ul>

    <h2>Kimlerle paylaşılır?</h2>
    <p>Yorumların ve kullanıcı adın sitede herkese açık görünür.
    Verilerin, yalnızca kanunen yetkili kurumların usulüne uygun talebi olursa onlarla paylaşılır.</p>

    <h2>Hakların (KVKK m. 11)</h2>
    <p>Verilerinin işlenip işlenmediğini öğrenme, bilgi isteme, düzeltilmesini ya da silinmesini isteme, itiraz
    etme ve zarara uğradıysan giderilmesini talep etme hakkın vardır. Başvuruna yanıt alamazsan ya da yanıtı
    yeterli bulmazsan Kişisel Verileri Koruma Kurulu'na şikâyette bulunabilirsin.</p>
    <ul>
      <li>Hesabını istediğin zaman kendin silebilirsin: kullanıcı menüsü → <b>Hesabımı sil</b>.</li>
      <li>Diğer talepler için ${mail()} adresine yaz; en geç 30 gün içinde yanıtlarız.</li>
    </ul>

    <h2>Yaş sınırı</h2>
    <p>Hesap açmak için en az 13 yaşında olmalısın. Daha küçüksen bir velinin izniyle kayıt olabilirsin.</p>

    <h2>Değişiklikler</h2>
    <p>Bu politikayı güncellersek değişiklik tarihini sayfanın başında belirtiriz. Önemli değişiklikleri
    duyurular bölümünden de paylaşırız.</p>`);

  O.routes["cerezler"] = () => page("Çerez Politikası", `
    <p>${esc(SITE.name)} yalnızca sitenin çalışması için <b>zorunlu</b> olan bir çerez kullanır. Reklam, analiz ya da
    takip çerezi kullanmıyoruz; bu yüzden çerez izni penceresi göstermiyoruz.</p>
    <table class="legal-table">
      <thead><tr><th>Ad</th><th>Tür</th><th>Amaç</th><th>Süre</th></tr></thead>
      <tbody>
        <tr><td><code>octo_sid</code></td><td>Çerez (zorunlu)</td><td>Giriş yaptığında oturumunu açık tutar. Sadece giriş yapınca oluşur; JavaScript tarafından okunamaz, yalnızca HTTPS üzerinden gönderilir.</td><td>30 gün ya da çıkış yapana kadar</td></tr>
        <tr><td><code>kitaplik:theme</code></td><td>Tarayıcı deposu</td><td>Açık/koyu tema tercihin</td><td>Sen silene kadar</td></tr>
        <tr><td><code>kitaplik:progress</code>, <code>kitaplik:read</code></td><td>Tarayıcı deposu</td><td>Okuma geçmişin ve kaldığın yer</td><td>Sen silene kadar</td></tr>
        <tr><td><code>kitaplik:favs</code></td><td>Tarayıcı deposu</td><td>Kütüphanene eklediğin seriler</td><td>Sen silene kadar</td></tr>
        <tr><td><code>kitaplik:novel</code>, <code>kitaplik:manga</code></td><td>Tarayıcı deposu</td><td>Okuma ayarların (yazı boyutu, sayfa rengi vb.)</td><td>Sen silene kadar</td></tr>
      </tbody>
    </table>
    <p>Ziyaret istatistikleri için çerez ya da tarayıcı deposu kullanılmaz; ayrıntısı Gizlilik Politikası'nda.</p>
    <p>Tarayıcı deposundaki bilgiler (localStorage) senin cihazında kalır. Tek istisna: giriş yaptıysan
    favorilerin, kaldığın yer ve okuduğun bölümler cihazların arasında eşitlenmesi için hesabına da kaydedilir.
    Hepsini tarayıcının "site verilerini temizle" seçeneğiyle silebilirsin; bu durumda okuma geçmişin sıfırlanır
    ve oturumun kapanır.</p>`);

  O.routes["kullanim-kosullari"] = () => page("Kullanım Koşulları", `
    <p>${esc(SITE.name)}'i kullanarak aşağıdaki koşulları kabul etmiş olursun.</p>
    <h2>Hesap</h2>
    <ul>
      <li>Parolanı kimseyle paylaşma; hesabından yapılan işlemlerden sen sorumlusun. E-posta
      istemediğimiz için parolanı unutursan hesabını ancak yöneticiler, kimliğini makul biçimde doğrulayabildikleri
      sürece geçici parolayla geri açabilir.</li>
      <li>Başkasının adını taşıyan, yanıltıcı ya da hakaret içeren kullanıcı adları kullanılamaz.</li>
    </ul>
    <h2>Yorumlar ve davranış</h2>
    <ul>
      <li>Hakaret, nefret söylemi, taciz, kişisel bilgi paylaşımı, reklam/spam ve yasa dışı içerik yasaktır.</li>
      <li>Sonraki bölümleri ele veren yorumlarda "spoiler" seçeneğini işaretle.</li>
      <li>Kurallara uymayan yorumlar uyarı yapılmadan kaldırılabilir; tekrarlayan ihlallerde hesap kapatılabilir.
      Uygunsuz bulduğun yorumları "Şikâyet et" ile bildirebilirsin.</li>
    </ul>
    <h2>İçerik ve telif hakları</h2>
    <ul>
      <li>Sitedeki eserler hak sahiplerinin izniyle ya da kamu malı olarak yayınlanır. Çevirilerin ve sitenin
      tasarımının hakları ${esc(SITE.name)}'e ve ilgili çevirmenlere aittir; izinsiz kopyalanıp başka yerde
      yayınlanamaz.</li>
      <li>Bir içeriğin hakkının sana ait olduğunu ve izinsiz yayınlandığını düşünüyorsan
      <a href="/iletisim">İletişim &amp; Telif</a> sayfasındaki adımları izle.</li>
      <li>Yazdığın yorumların sorumluluğu sana aittir. Yorumlarını sitede gösterebilmemiz için bize ücretsiz ve
      süresiz bir kullanım izni vermiş olursun; hesabını sildiğinde yorumların da silinir.</li>
    </ul>
    <h2>Sorumluluk</h2>
    <p>Site "olduğu gibi" sunulur; kesintisiz ya da hatasız çalışacağını garanti edemeyiz. Hizmeti, önceden haber
    vererek ya da zorunlu hâllerde haber vermeden değiştirebilir veya durdurabiliriz.</p>
    <h2>Uygulanacak hukuk</h2>
    <p>Bu koşullar Türkiye Cumhuriyeti hukukuna tabidir.</p>`);

  O.routes["iletisim"] = () => page("İletişim &amp; Telif", `
    <p>Soru, öneri ve KVKK talepleri için: ${mail()}</p>
    <h2>Telif hakkı bildirimi</h2>
    <p>Sitede yayınlanan bir eserin hakkı sana aitse ve izinsiz yayınlandığını düşünüyorsan, aşağıdaki bilgilerle
    ${mail()} adresine yaz:</p>
    <ol>
      <li>Hak sahibi olduğun eserin adı ve hak sahipliğini gösteren bilgi (yayınevi, sözleşme, yazar sayfası vb.)</li>
      <li>Sitemizdeki ilgili sayfanın bağlantısı</li>
      <li>Adın ve sana ulaşabileceğimiz iletişim bilgisi</li>
    </ol>
    <p>Bildirimini aldıktan sonra içerik incelenir ve haklı bulunursa en geç 3 iş günü içinde yayından kaldırılır.</p>`);

  // Alt bilgi bağlantıları her sayfada hazır
  const links = document.querySelector(".footer-links");
  if (links && !links.querySelector("[href='/gizlilik']")) {
    links.insertAdjacentHTML("beforeend",
      `<a href="/gizlilik">Gizlilik</a><a href="/cerezler">Çerezler</a><a href="/kullanim-kosullari">Kullanım Koşulları</a><a href="/iletisim">İletişim &amp; Telif</a>`);
  }
})();
