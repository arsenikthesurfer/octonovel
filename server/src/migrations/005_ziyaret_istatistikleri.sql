-- Site ziyaret istatistikleri. Çerez yok, IP saklanmaz: yalnızca günlük toplamlar.
-- Aynı ziyaretçiyi gün içinde bir kez saymak için günlük tuzla üretilmiş, geri çevrilemez
-- kısa bir iz tutulur ve ertesi gün silinir (okunma sayacıyla aynı yöntem).
CREATE TABLE site_daily (
  day        DATE PRIMARY KEY,
  visitors   INT NOT NULL DEFAULT 0,     -- günlük tekil ziyaretçi
  pageviews  INT NOT NULL DEFAULT 0      -- sayfa görüntüleme
);
CREATE TABLE site_pages (
  day    DATE NOT NULL,
  path   TEXT NOT NULL,
  count  INT NOT NULL DEFAULT 0,
  PRIMARY KEY (day, path)
);
CREATE TABLE site_referrers (
  day    DATE NOT NULL,
  host   TEXT NOT NULL,
  count  INT NOT NULL DEFAULT 0,
  PRIMARY KEY (day, host)
);
CREATE TABLE site_devices (
  day    DATE NOT NULL,
  kind   TEXT NOT NULL,                  -- mobil | masaustu | tablet
  count  INT NOT NULL DEFAULT 0,
  PRIMARY KEY (day, kind)
);
CREATE TABLE site_visitor_seen (
  day      DATE NOT NULL,
  visitor  BYTEA NOT NULL,
  PRIMARY KEY (day, visitor)
);
