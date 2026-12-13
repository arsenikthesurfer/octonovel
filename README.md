# Octonovel

Novel ve manga okuma sitesi: düz JavaScript ile yazılmış tek sayfalık bir ön yüz ve
Node.js/PostgreSQL arka ucu. Arayüz Türkçedir.

![Ana sayfa](docs/ekran-goruntuleri/ana-sayfa.webp)

| Seri sayfası | Okuyucu | Mobil |
|---|---|---|
| ![Seri sayfası](docs/ekran-goruntuleri/seri-sayfasi.webp) | ![Okuyucu](docs/ekran-goruntuleri/okuyucu.webp) | <img src="docs/ekran-goruntuleri/mobil.webp" alt="Mobil görünüm" width="200"> |

## Kendi bilgisayarında çalıştırma

Gereksinimler: Node.js 22 ve PostgreSQL.

```sh
cd server
npm install
createdb octonovel_dev
export DB_HOST=/var/run/postgresql DB_NAME=octonovel_dev DB_USER=$USER
npm run migrate                      # veritabanı şemasını oluşturur
node src/cli.js import ../content    # örnek içeriği aktarır (isteğe bağlı)
ALLOWED_ORIGINS=http://localhost:8080 npm start   # 127.0.0.1:3000
```

Ön yüz statik dosyalardan oluşur. Depo kökünü sunan ve `/api/*` isteklerini `127.0.0.1:3000`'e
ileten herhangi bir web sunucusuyla çalışır. Örnek Caddy yapılandırması:

```
:8080 {
	root * .
	handle /api/* {
		reverse_proxy 127.0.0.1:3000
	}
	handle {
		try_files {path} /index.html
		file_server
	}
}
```

Testler için boş bir veritabanı yeterlidir:

```sh
createdb octonovel_test
DB_HOST=/var/run/postgresql DB_NAME=octonovel_test DB_USER=$USER npm --prefix server test
```

Ayarlar ortam değişkenleriyle yapılır; liste `server/src/config.js` dosyasındadır. Site adı ve
bağlantılar `config.js` içindedir.

## Test edildiği ortam

FreeBSD 15, Node.js 22, PostgreSQL 17 ve Caddy 2.

## Lisans

Kaynak kod **AGPL-3.0** ile lisanslıdır (bkz. [`LICENSE`](LICENSE)). "Octonovel" adı ve logosu
lisansa dahil değildir; bkz. [`MARKA.md`](MARKA.md).
