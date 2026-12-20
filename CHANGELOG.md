# Changelog

## 2026-12-20 · Easier to run your own site

This update removes the last places where one particular site's address was written into the code,
so a fresh install shows your own domain and links everywhere. No migration needed.

### Your address, everywhere

- `robots.txt` is no longer a static file: the server generates it, and the sitemap line uses your
  site's address (`SITE_URL`, or the first entry of `ALLOWED_ORIGINS`). Delete any old copy your web
  server still serves.
- The privacy policy shows the domain the page is opened on.
- The default link-preview image in `index.html` is a relative path; the server already writes the
  full address into every page it renders.
- Without `ALLOWED_ORIGINS` the server now defaults to `http://localhost:3000` instead of a real
  domain.

### Clean defaults in config.js

- The Discord invite and contact e-mail are empty by default; empty links aren't shown, and the
  privacy and contact pages say the address is coming soon.
- The "join the team" and FAQ texts no longer mention a Discord server or bot commands.

### README

- The Caddy example now serves existing files directly and sends everything else to the API, so
  page URLs get their own titles and previews and `robots.txt`, `sitemap.xml` and `rss.xml` work.
- Notes on the environment variables to set in production.

## 2026-12-20 · Manga page uploads and a proper genre list

Two panel features this time: manga chapters can now be uploaded straight from your computer, and
series genres are picked from a ready-made, grouped list instead of being typed by hand. Run
`npm run migrate` in `server/` after pulling (migration 010).

### Uploading manga pages

The manga chapter form has a new "Sayfaları bilgisayardan yükle" (upload pages from your computer)
button, so pages no longer have to be hosted somewhere else first.

- Select many images at once; they're sorted by file name the way a person would expect
  (1, 2, 10 rather than 1, 10, 2) and added to the page list in that order.
- Small thumbnails of the uploaded pages appear under the list.
- The draft-recovery feature keeps working: a restored draft shows its thumbnails again.
- Admins, and translators who are members of the series, can upload. Manga series only.
- JPEG, PNG and WebP, up to 10 MB per page. Files are stored in
  `sayfalar/<series id>/` in the upload directory (`UPLOAD_DIR`) and named by a hash of their content, so re-uploading the same page
  doesn't create a copy.

API: `POST /api/panel/series/:id/pages` with the raw image as the body. The 413 error now reports
the limit of the route that was hit instead of a fixed number. If you run a reverse proxy in front,
give this endpoint a body limit a little above 10 MB.

Deleting a chapter doesn't delete its page files yet.

### Grouped genre list

Genres used to be free text, which led to the same genre spelled three different ways.

- The series form shows about 80 genres as buttons, in four groups: main genres, themes, audience
  (Shounen, Seinen, …) and origin/format (Manhwa, Web Novel, …). Genres already used on the site but
  not in the list are shown too, and anything else can still be typed in.
- A series can have up to 20 genres (was 12); a counter shows how many are selected.
- Common alternative spellings are mapped to the list's name when a series is saved, e.g.
  "Sci-Fi" → "Bilim Kurgu", "Fantastik" → "Fantezi", "Isekai" → "Başka Dünya". The list and the
  aliases live in `server/src/turler.js`.
- Migration 010 converts existing series to the standard names and removes duplicates.

API: `GET /api/panel/genres` now returns `{ groups, other }` instead of a flat array.

## 2026-12-20

This update adds a few panel features for teams that publish a lot of chapters, and fixes a long
list of bugs around the library, the reader, comments and the panel. Run `npm run migrate` in
`server/` after pulling (migration 009).

### Publishing drafts in bulk

The series page in the panel now has a "Taslakları yayınla" (publish drafts) box above the chapter
table.

- Every draft row has a checkbox, and the header checkbox selects or clears all drafts.
- If anything is selected, only those chapters are published, in chapter-number order.
- With nothing selected you can give a range instead ("from chapter X to chapter Y").
- Either publish everything right away, or schedule them: pick the time for the first chapter and
  how many hours apart the rest should go out (e.g. one chapter every 24 hours).
- You get a confirmation with the number of chapters before anything changes.

API: `POST /api/panel/series/:id/chapters/publish` with either `{ ids: [...] }` or
`{ from, to }`, plus optional `publishedAt` and `intervalHours`. IDs that belong to another series or
are already published are ignored. Translators can only do this on series they're a member of.

### Adding chapters in bulk

"Toplu ekle" on a novel's panel page (`/panel/seri/<id>/toplu`) lets you add many chapters at once.

- Drop in multiple files and/or paste text. Lines like `Bölüm 12: Title` split the text into
  chapters; a file without such a line takes its chapter number from the file name.
- Existing chapters can be skipped or overwritten.
- New chapters can be saved as drafts, published immediately, or scheduled N hours apart.
- Any text before the first chapter heading is shown so you can add it to the first chapter or drop it.
- Large uploads are sent in batches (100 chapters / ~1.2 MB each). Each batch is all-or-nothing; if
  one fails, the batches that already went through are reported and removed from the form so you can
  retry the rest.

API: `POST /api/panel/series/:id/chapters/bulk`.

### Library sync

The library format changed (v2) to fix lost or resurrected data when the same account is used on
more than one device.

- Favourites and removed favourites carry timestamps, so removing a favourite on one device no
  longer gets undone by another device.
- "Continue reading" and read chapters are stored by chapter id instead of position, so deleting
  or inserting a chapter doesn't shift your progress to the wrong one.
- The server keeps a revision number. A write based on an old revision gets a 409 with the current
  data; the client merges and retries.
- Pending changes are sent before logging out and when the page is closed.
- Old (v1) data in the browser is converted automatically once the catalog loads.

### Reader

- Reading position is measured against the chapter text itself, not the whole page, so it is saved
  and restored correctly; a pending save is flushed when you leave the chapter.
- The progress bar follows the text.
- Manga reader: keyboard navigation fixed, and the space bar no longer flips pages while a button
  is focused.
- Invalid chapter addresses such as `/oku/x/0` or `/oku/x/12abc` show "not found" instead of a
  random chapter.

### Comments and ratings

- Comments load in pages of 30, newest first, with a "load more" button
  (`GET /api/comments` now returns `{ comments, more, total }`).
- Posting, editing and deleting a comment only touches that comment instead of reloading the list.
- Spoilers are hidden behind a button.
- Rating widgets no longer interfere with each other when the page changes quickly.
- Dialogs (login, report, etc.) are keyboard accessible: focus is trapped inside and goes back where
  it was on close.

### Genres

- Genres are compared ignoring case, Turkish dotless i and accents, so "Dövüş Sanatları" and
  "dovus sanatlari" end up as the same genre. Saving a series links new spellings to the existing one.
- The series form shows the existing genres as buttons (`GET /api/panel/genres`).
- Migration 009 merges duplicate spellings already in the database.

### Panel

- Moving between panel pages quickly no longer lets a slow, older response overwrite the page you're on.
- The chapter and blog editors warn before leaving with unsaved changes, and keep a recovery draft
  in the browser that can be restored after a crash or a closed tab. Drafts are removed on logout.

### Other fixes

- If the catalog can't be loaded, an error with a "try again" button is shown instead of falling
  back to demo content. The static (GitHub Pages) mode is only used when `/api` doesn't exist.
- Error pages (404, offline, server error) have a retry button where it makes sense.
- Search keeps focus while typing; genre filters handle different spellings.
- The top navigation wraps on very narrow screens (320–480 px) instead of overflowing.
- Logging out works even if the session had already expired on the server.
