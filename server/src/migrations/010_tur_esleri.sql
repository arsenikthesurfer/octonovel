-- Hazır tür listesiyle aynı anlama gelen eski yazımları listedeki ada çevir (ör. "Sci-Fi" → "Bilim Kurgu").
-- Panelden kaydedilen seriler bunu zaten sunucuda yapıyor; bu sadece mevcut kayıtlar için.
UPDATE series SET genres = array_replace(genres, 'Sci-Fi', 'Bilim Kurgu') WHERE 'Sci-Fi' = ANY (genres);
UPDATE series SET genres = array_replace(genres, 'Fantastik', 'Fantezi') WHERE 'Fantastik' = ANY (genres);
UPDATE series SET genres = array_replace(genres, 'Dram', 'Drama') WHERE 'Dram' = ANY (genres);
UPDATE series SET genres = array_replace(genres, 'Isekai', 'Başka Dünya') WHERE 'Isekai' = ANY (genres);
-- Aynı türe iki kez düşen etiketleri teke indir (sıra korunur)
UPDATE series s SET genres = ARRAY(
  SELECT g FROM unnest(s.genres) WITH ORDINALITY AS t(g, i)
  GROUP BY g ORDER BY min(i)
) WHERE cardinality(genres) <> (SELECT count(DISTINCT g) FROM unnest(s.genres) AS g);
