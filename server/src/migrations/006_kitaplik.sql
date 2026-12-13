-- Okurun kitaplığı (favoriler, kaldığı yer, okunan bölümler): giriş yapmış okurlar için cihazlar arası eşitleme.
-- Hesap silinince kendiliğinden silinir.
CREATE TABLE user_library (
  user_id     BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data        JSONB NOT NULL DEFAULT '{}',
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
