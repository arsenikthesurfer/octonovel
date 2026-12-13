-- Octonovel başlangıç şeması

CREATE TABLE users (
  id            BIGSERIAL PRIMARY KEY,
  username      TEXT NOT NULL,
  email         TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL DEFAULT 'reader' CHECK (role IN ('reader', 'translator', 'admin')),
  banned        BOOLEAN NOT NULL DEFAULT false,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_username_lower ON users (lower(username));
CREATE UNIQUE INDEX users_email_lower ON users (lower(email));

-- Oturumlar: çerezdeki rastgele anahtarın sadece SHA-256 özeti saklanır
CREATE TABLE sessions (
  token_hash  BYTEA PRIMARY KEY,
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at  TIMESTAMPTZ NOT NULL
);
CREATE INDEX sessions_user ON sessions (user_id);
CREATE INDEX sessions_expires ON sessions (expires_at);

CREATE TABLE series (
  id          BIGSERIAL PRIMARY KEY,
  slug        TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  type        TEXT NOT NULL DEFAULT 'novel' CHECK (type IN ('novel', 'manga')),
  title       TEXT NOT NULL,
  author      TEXT NOT NULL DEFAULT '',
  artist      TEXT,
  genres      TEXT[] NOT NULL DEFAULT '{}',
  status      TEXT NOT NULL DEFAULT 'Devam ediyor',
  year        INT,
  synopsis    TEXT NOT NULL DEFAULT '',
  cover_url   TEXT,
  banner_url  TEXT,
  color       TEXT,
  accent      TEXT,
  featured    BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Bir seriye bölüm yükleyebilecek çevirmenler
CREATE TABLE series_members (
  series_id  BIGINT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  user_id    BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (series_id, user_id)
);

CREATE TABLE chapters (
  id            BIGSERIAL PRIMARY KEY,
  series_id     BIGINT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  number        NUMERIC(8, 2) NOT NULL CHECK (number >= 0),
  title         TEXT NOT NULL DEFAULT '',
  body          TEXT NOT NULL DEFAULT '',        -- novel: sade Markdown
  images        TEXT[] NOT NULL DEFAULT '{}',    -- manga: sayfa görselleri
  status        TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  published_at  TIMESTAMPTZ,                     -- gelecekte bir tarihse zamanlanmış yayın
  created_by    BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (series_id, number)
);
CREATE INDEX chapters_published ON chapters (series_id, number) WHERE status = 'published';

CREATE TABLE ratings (
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  series_id   BIGINT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  score       SMALLINT NOT NULL CHECK (score BETWEEN 1 AND 5),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, series_id)
);
CREATE INDEX ratings_series ON ratings (series_id);

CREATE TABLE comments (
  id          BIGSERIAL PRIMARY KEY,
  user_id     BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  series_id   BIGINT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  chapter_id  BIGINT REFERENCES chapters(id) ON DELETE CASCADE,   -- NULL: seri sayfası yorumu
  parent_id   BIGINT REFERENCES comments(id) ON DELETE CASCADE,
  body        TEXT NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  spoiler     BOOLEAN NOT NULL DEFAULT false,
  deleted     BOOLEAN NOT NULL DEFAULT false,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  edited_at   TIMESTAMPTZ
);
CREATE INDEX comments_target ON comments (series_id, chapter_id, created_at);

CREATE TABLE reports (
  id           BIGSERIAL PRIMARY KEY,
  comment_id   BIGINT NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  reporter_id  BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason       TEXT NOT NULL DEFAULT '',
  resolved     BOOLEAN NOT NULL DEFAULT false,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (comment_id, reporter_id)
);

-- Okunma sayıları: günlük toplam + aynı okurun aynı gün tekrar saymaması için kısa ömürlü iz
CREATE TABLE chapter_views (
  chapter_id  BIGINT NOT NULL REFERENCES chapters(id) ON DELETE CASCADE,
  day         DATE NOT NULL,
  count       INT NOT NULL DEFAULT 0,
  PRIMARY KEY (chapter_id, day)
);
CREATE TABLE chapter_view_seen (
  chapter_id  BIGINT NOT NULL,
  day         DATE NOT NULL,
  viewer      BYTEA NOT NULL,
  PRIMARY KEY (chapter_id, day, viewer)
);

CREATE TABLE announcements (
  id          BIGSERIAL PRIMARY KEY,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL DEFAULT '',
  kind        TEXT NOT NULL DEFAULT 'info' CHECK (kind IN ('info', 'important')),
  link        TEXT,
  link_text   TEXT,
  active      BOOLEAN NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE posts (
  id            BIGSERIAL PRIMARY KEY,
  slug          TEXT NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title         TEXT NOT NULL,
  author_name   TEXT NOT NULL DEFAULT '',
  excerpt       TEXT NOT NULL DEFAULT '',
  body          TEXT NOT NULL DEFAULT '',
  draft         BOOLEAN NOT NULL DEFAULT false,
  published_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
