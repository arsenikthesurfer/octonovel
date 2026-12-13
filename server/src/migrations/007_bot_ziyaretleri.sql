-- Arama motoru ve bağlantı önizleme botlarının ziyaretleri: günlük toplam, IP saklanmaz.
CREATE TABLE site_bots (
  day        DATE NOT NULL,
  bot        TEXT NOT NULL,
  hits       INTEGER NOT NULL DEFAULT 0,
  last_seen  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_path  TEXT NOT NULL DEFAULT '',
  PRIMARY KEY (day, bot)
);
