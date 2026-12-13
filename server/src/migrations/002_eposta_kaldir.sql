-- Kayıt artık sadece kullanıcı adı + parola ile. E-posta toplanmıyor; daha önce toplananlar da
-- (hiçbir işte kullanılmadıkları için, KVKK "veri minimizasyonu") silinir. Sütun, ileride isteğe
-- bağlı e-posta (parola sıfırlama) eklenirse diye boş olarak kalır.
ALTER TABLE users ALTER COLUMN email DROP NOT NULL;
UPDATE users SET email = NULL;
