import postgres from 'postgres';
import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { config } from './config.js';

export function connect(overrides = {}) {
  return postgres({
    ...config.db,
    ...overrides,
    // NUMERIC (bölüm numarası) ve BIGINT değerlerini JS sayısı olarak al
    types: {
      numeric: { to: 1700, from: [1700], serialize: (x) => String(x), parse: (x) => Number(x) },
      bigint: { to: 20, from: [20], serialize: (x) => String(x), parse: (x) => Number(x) },
    },
    connection: { TimeZone: 'Europe/Istanbul' },
    onnotice: () => {},
  });
}

const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');

// Sırayla uygulanmamış .sql dosyalarını çalıştırır; her biri tek bir işlemde.
export async function migrate(sql, log = console.log) {
  await sql`CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`;
  const done = new Set((await sql`SELECT name FROM schema_migrations`).map((r) => r.name));
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    if (done.has(file)) continue;
    const text = await readFile(path.join(MIGRATIONS_DIR, file), 'utf8');
    await sql.begin(async (tx) => {
      await tx.unsafe(text);
      await tx`INSERT INTO schema_migrations (name) VALUES (${file})`;
    });
    log(`migration uygulandı: ${file}`);
  }
}
