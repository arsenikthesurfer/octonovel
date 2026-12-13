import { buildApp } from './app.js';
import { connect, migrate } from './db.js';
import { config } from './config.js';

const sql = connect();
await migrate(sql);
const app = await buildApp({ sql, logger: { level: config.production ? 'info' : 'debug' } });

// Saatlik temizlik: süresi dolmuş oturumlar ve dünden eski okunma izleri
const cleanup = async () => {
  try {
    await sql`DELETE FROM sessions WHERE expires_at < now()`;
    await sql`DELETE FROM chapter_view_seen WHERE day < current_date - 1`;
    await sql`DELETE FROM site_visitor_seen WHERE day < current_date - 1`;
  } catch (err) { app.log.error(err, 'temizlik başarısız'); }
};
setInterval(cleanup, 3600_000).unref();
cleanup();

const close = async () => {
  await app.close();
  await sql.end({ timeout: 5 });
  process.exit(0);
};
process.on('SIGTERM', close);
process.on('SIGINT', close);

await app.listen({ port: config.port, host: config.host });
