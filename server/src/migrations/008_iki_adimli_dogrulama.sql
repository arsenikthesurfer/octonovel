-- İki adımlı doğrulama (TOTP). totp_pending: kurulumu başlatılmış ama henüz kodla onaylanmamış anahtar.
ALTER TABLE users
  ADD COLUMN totp_secret     TEXT,
  ADD COLUMN totp_pending    TEXT,
  ADD COLUMN totp_last_step  BIGINT NOT NULL DEFAULT 0,
  ADD COLUMN totp_recovery   TEXT[] NOT NULL DEFAULT '{}';
