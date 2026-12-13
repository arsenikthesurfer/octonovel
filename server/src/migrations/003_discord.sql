-- Discord botu (bot/) için durum tabloları. Bot aynı veritabanını kullanır.

-- Sunucu (guild) ayarları: hangi kanala ne gönderilecek
CREATE TABLE discord_settings (
  guild_id         TEXT PRIMARY KEY,
  chapter_channel  TEXT,          -- yeni bölüm duyuruları
  welcome_channel  TEXT,          -- karşılama mesajları
  apply_channel    TEXT,          -- ekip başvuruları (sadece yöneticilerin gördüğü kanal olmalı)
  all_role         TEXT,          -- "Tüm Bölümler" rolü: her duyuruda etiketlenir
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Her seri için takip rolü (bot, ilk takipte oluşturur)
CREATE TABLE discord_series_roles (
  guild_id   TEXT NOT NULL,
  series_id  BIGINT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  role_id    TEXT NOT NULL,
  PRIMARY KEY (guild_id, series_id)
);

-- Duyurusu yapılmış bölümler (aynı bölüm iki kez duyurulmasın)
CREATE TABLE discord_announced (
  chapter_id      BIGINT PRIMARY KEY REFERENCES chapters(id) ON DELETE CASCADE,
  announced_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Bot kurulmadan önce yayınlanmış bölümler duyurulmaz
INSERT INTO discord_announced (chapter_id)
SELECT id FROM chapters WHERE status = 'published' AND published_at <= now();
