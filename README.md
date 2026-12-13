# Octonovel

A reading site for web novels and manga. The frontend is a single-page app in plain JavaScript,
the backend is Node.js with PostgreSQL. The UI is in Turkish.

![Home page](docs/ekran-goruntuleri/ana-sayfa.webp)

| Series page | Reader | Mobile |
|---|---|---|
| ![Series page](docs/ekran-goruntuleri/seri-sayfasi.webp) | ![Reader](docs/ekran-goruntuleri/okuyucu.webp) | <img src="docs/ekran-goruntuleri/mobil.webp" alt="Mobile" width="200"> |

## Running it locally

You need Node.js 22 and PostgreSQL.

```sh
cd server
npm install
createdb octonovel_dev
export DB_HOST=/var/run/postgresql DB_NAME=octonovel_dev DB_USER=$USER
npm run migrate                      # create the schema
node src/cli.js import ../content    # load the sample content (optional)
ALLOWED_ORIGINS=http://localhost:8080 npm start
```

The API listens on 127.0.0.1:3000. The frontend is just static files, so any web server that
serves the repo root and proxies `/api/*` to the API will do. With Caddy:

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

Then open http://localhost:8080. To make yourself an admin, sign up on the site and run
`node src/cli.js role YOUR_USERNAME admin` in `server/`.

Tests need an empty database:

```sh
createdb octonovel_test
DB_HOST=/var/run/postgresql DB_NAME=octonovel_test DB_USER=$USER npm --prefix server test
```

Server settings come from environment variables, see `server/src/config.js`. The site name and
links are in `config.js`.

## Tested on

FreeBSD 15, Node.js 22, PostgreSQL 17 and Caddy 2.

## License

AGPL-3.0, see [LICENSE](LICENSE). The name and logo aren't part of the license, see
[TRADEMARKS.md](TRADEMARKS.md).
