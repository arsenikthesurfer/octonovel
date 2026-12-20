// Octonovel komut satırı aracı
//   node src/cli.js migrate                    -> veritabanı şemasını güncelle
//   node src/cli.js role KULLANICI admin       -> rol ver (reader | translator | admin)
//   node src/cli.js import KLASOR              -> content/ klasöründeki Markdown içeriği aktar
//   node src/cli.js password KULLANICI         -> geçici parola üret (unutulan parola için)
//   node src/cli.js 2fa-kapat KULLANICI        -> iki adımlı doğrulamayı kapat (telefon ve kurtarma kodları kaybolduysa)
//   node src/cli.js token-olustur KULLANICI AD -> otomasyon anahtarı (çeviri botu); token-listele, token-sil NUMARA
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import YAML from 'yaml';
import { randomBytes } from 'node:crypto';
import { hashPassword, newApiToken } from './auth.js';
import { connect, migrate } from './db.js';

const [cmd, ...args] = process.argv.slice(2);
const sql = connect();

function frontmatter(text) {
  const m = text.replace(/^﻿/, '').replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return null;
  return { data: YAML.parse(m[1]) || {}, body: m[2].trim() };
}

async function readDir(dir) {
  let files = [];
  try { files = (await readdir(dir)).filter((f) => f.endsWith('.md')).sort(); } catch { return []; }
  const out = [];
  for (const f of files) {
    const parsed = frontmatter(await readFile(path.join(dir, f), 'utf8'));
    if (parsed) out.push({ file: f, ...parsed });
    else console.warn(`atlandı (frontmatter yok): ${f}`);
  }
  return out;
}

const date = (v) => (v ? new Date(v) : null);

async function importContent(root) {
  const series = await readDir(path.join(root, '_series'));
  const chapters = await readDir(path.join(root, '_chapters'));
  const anns = await readDir(path.join(root, '_announcements'));
  const posts = await readDir(path.join(root, '_blog'));
  const ids = new Map();

  await sql.begin(async (tx) => {
    for (const { file, data } of series) {
      const slug = file.replace(/\.md$/, '');
      const row = {
        slug, type: data.type === 'manga' ? 'manga' : 'novel', title: String(data.title || slug),
        author: String(data.author || ''), artist: data.artist ? String(data.artist) : null,
        genres: [].concat(data.genres || []).map(String), status: String(data.status || 'Devam ediyor'),
        year: data.year ? Number(data.year) : null, synopsis: String(data.synopsis || ''),
        cover_url: data.cover || null, banner_url: data.banner || null,
        color: data.color || null, accent: data.accent || null, featured: !!data.featured,
      };
      const [s] = await tx`
        INSERT INTO series ${tx(row)}
        ON CONFLICT (slug) DO UPDATE SET ${tx(row, Object.keys(row).filter((k) => k !== 'slug'))}, updated_at = now()
        RETURNING id`;
      ids.set(slug, s.id);
    }
    let n = 0;
    for (const { file, data, body } of chapters) {
      const sid = ids.get(String(data.series));
      if (!sid) { console.warn(`atlandı (seri yok): ${file}`); continue; }
      const row = {
        series_id: sid, number: Number(data.number), title: String(data.title || ''), body,
        images: [].concat(data.pages || []).map((p) => (typeof p === 'string' ? p : p && p.image)).filter(Boolean),
        status: data.draft ? 'draft' : 'published',
        published_at: data.draft ? null : (date(data.released) || new Date()),
      };
      await tx`
        INSERT INTO chapters ${tx(row)}
        ON CONFLICT (series_id, number) DO UPDATE SET ${tx(row, ['title', 'body', 'images', 'status', 'published_at'])}, updated_at = now()`;
      n += 1;
    }
    for (const { data, body } of anns) {
      const [exists] = await tx`SELECT 1 FROM announcements WHERE title = ${String(data.title)}`;
      if (exists) continue;
      await tx`INSERT INTO announcements ${tx({
        title: String(data.title), body, kind: data.kind === 'important' ? 'important' : 'info',
        link: data.link || null, link_text: data.link_text || null, active: data.active !== false,
        created_at: date(data.date) || new Date(),
      })}`;
    }
    for (const { file, data, body } of posts) {
      const slug = file.replace(/\.md$/, '').replace(/^\d{4}-\d{2}-\d{2}-/, '');
      const row = {
        slug, title: String(data.title || slug), author_name: String(data.author || ''),
        excerpt: String(data.excerpt_text || ''), body, draft: !!data.draft, published_at: date(data.date) || new Date(),
      };
      await tx`INSERT INTO posts ${tx(row)} ON CONFLICT (slug) DO UPDATE SET ${tx(row, ['title', 'author_name', 'excerpt', 'body', 'draft', 'published_at'])}`;
    }
    // Bir kez aktarıldığını işaretle: sonradan silinen örnek içerik güncellemelerde geri gelmesin
    await tx`INSERT INTO schema_migrations (name) VALUES ('icerik-aktarimi') ON CONFLICT (name) DO NOTHING`;
    console.log(`aktarıldı: ${series.length} seri, ${n} bölüm, ${anns.length} duyuru, ${posts.length} blog yazısı`);
  });
}

try {
  if (cmd === 'migrate') {
    await migrate(sql);
    console.log('veritabanı güncel');
  } else if (cmd === 'role') {
    const [username, role] = args;
    if (!username || !['reader', 'translator', 'admin'].includes(role)) throw new Error('kullanım: role KULLANICI reader|translator|admin');
    const [u] = await sql`UPDATE users SET role = ${role} WHERE lower(username) = lower(${username}) RETURNING username, role`;
    if (!u) throw new Error(`kullanıcı bulunamadı: ${username} (önce sitede kayıt olmalı)`);
    console.log(`${u.username} artık: ${u.role}`);
  } else if (cmd === 'password') {
    const [username] = args;
    if (!username) throw new Error('kullanım: password KULLANICI');
    const temp = randomBytes(9).toString('base64url'); // 12 karakter
    const [u] = await sql`
      UPDATE users SET password_hash = ${await hashPassword(temp)}
      WHERE lower(username) = lower(${username})
      RETURNING id, username`;
    if (!u) throw new Error(`kullanıcı bulunamadı: ${username}`);
    await sql`DELETE FROM sessions WHERE user_id = ${u.id}`;
    console.log(`${u.username} için geçici parola: ${temp}`);
    console.log('Bu parolayla giriş yap, sonra menüden "Parolamı değiştir" ile değiştir.');
  } else if (cmd === '2fa-kapat') {
    const [username] = args;
    if (!username) throw new Error('kullanım: 2fa-kapat KULLANICI');
    const [u] = await sql`
      UPDATE users SET totp_secret = NULL, totp_pending = NULL, totp_last_step = 0, totp_recovery = '{}'
      WHERE lower(username) = lower(${username}) RETURNING id, username`;
    if (!u) throw new Error(`kullanıcı bulunamadı: ${username}`);
    await sql`DELETE FROM sessions WHERE user_id = ${u.id}`;
    console.log(`${u.username} için iki adımlı doğrulama kapatıldı. Giriş yapınca menüden yeniden açmalı.`);
  } else if (cmd === 'token-olustur') {
    // Otomasyon anahtarı (ör. çeviri botu). Anahtar sadece bir kez gösterilir.
    const [username, ...nameParts] = args;
    const name = nameParts.join(' ').trim() || 'otomasyon';
    if (!username) throw new Error('kullanım: token-olustur KULLANICI [AD]');
    const [u] = await sql`SELECT id, username, role FROM users WHERE lower(username) = lower(${username})`;
    if (!u) throw new Error(`kullanıcı bulunamadı: ${username}`);
    if (!['translator', 'admin'].includes(u.role)) throw new Error(`${u.username} çevirmen ya da yönetici değil (önce: role ${u.username} translator)`);
    const { token, hash } = newApiToken();
    const [t] = await sql`INSERT INTO api_tokens (user_id, name, token_hash) VALUES (${u.id}, ${name}, ${hash}) RETURNING id`;
    console.log(`Anahtar #${t.id} (${u.username}, "${name}") oluşturuldu. Sadece bu kez gösterilir; kimseyle sohbette paylaşma:`);
    console.log(token);
  } else if (cmd === 'token-listele') {
    const rows = await sql`SELECT t.id, u.username, t.name, t.created_at, t.last_used_at FROM api_tokens t JOIN users u ON u.id = t.user_id ORDER BY t.id`;
    if (!rows.length) console.log('Otomasyon anahtarı yok.');
    for (const r of rows) console.log(`#${r.id}  ${r.username}  "${r.name}"  oluşturma: ${r.created_at.toISOString().slice(0, 16)}  son kullanım: ${r.last_used_at ? r.last_used_at.toISOString().slice(0, 16) : '—'}`);
  } else if (cmd === 'token-sil') {
    const id = Number(args[0]);
    if (!id) throw new Error('kullanım: token-sil NUMARA (bkz. token-listele)');
    const [t] = await sql`DELETE FROM api_tokens WHERE id = ${id} RETURNING id`;
    if (!t) throw new Error(`anahtar bulunamadı: #${id}`);
    console.log(`Anahtar #${id} silindi; artık çalışmaz.`);
  } else if (cmd === 'import') {
    await migrate(sql);
    await importContent(path.resolve(args[0] || '../content'));
  } else {
    console.log('komutlar: migrate | role KULLANICI ROL | password KULLANICI | 2fa-kapat KULLANICI | token-olustur KULLANICI [AD] | token-listele | token-sil NUMARA | import KLASOR');
    process.exitCode = 1;
  }
} catch (err) {
  console.error('HATA:', err.message);
  process.exitCode = 1;
} finally {
  await sql.end({ timeout: 5 });
}
