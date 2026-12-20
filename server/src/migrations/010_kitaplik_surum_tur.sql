-- Kitaplık eşitlemesinde çakışma kontrolü: her kayıtta artan sürüm numarası.
-- İstemci okuduğu sürümü gönderir; arada başka cihaz yazdıysa 409 alır, birleştirip yeniden dener.
ALTER TABLE user_library ADD COLUMN rev INTEGER NOT NULL DEFAULT 0;

-- Aynı türün iki yazımı tek etikette birleşsin (filtrede iki ayrı tür görünüyordu)
UPDATE series
SET genres = ARRAY(
  SELECT DISTINCT ON (k) g FROM (
    SELECT CASE WHEN lower(replace(x, ' ', '')) IN ('dövüşsanatları', 'dovussanatlari') THEN 'Dövüş Sanatları' ELSE x END AS g,
           ord
    FROM unnest(genres) WITH ORDINALITY AS t(x, ord)
  ) y, LATERAL (SELECT lower(replace(g, ' ', '')) AS k) z
  ORDER BY k, ord
)
WHERE EXISTS (SELECT 1 FROM unnest(genres) x WHERE lower(replace(x, ' ', '')) IN ('dövüşsanatları', 'dovussanatlari'));
