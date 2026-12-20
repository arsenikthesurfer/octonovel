-- Otomasyon anahtarları (ör. çeviri botu). Anahtarın kendisi saklanmaz, sadece SHA-256 özeti.
-- Anahtarla gelen istekler sadece bölüm listeleme ve toplu ekleme yapabilir; eklenenler her zaman taslaktır.
CREATE TABLE api_tokens (
  id            BIGSERIAL PRIMARY KEY,
  user_id       BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name          TEXT NOT NULL,
  token_hash    BYTEA NOT NULL UNIQUE,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_used_at  TIMESTAMPTZ
);
CREATE INDEX api_tokens_user ON api_tokens(user_id);
