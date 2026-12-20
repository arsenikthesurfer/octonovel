# Changelog

## 2026-12-20

This update adds a few panel features for teams that publish a lot of chapters, and fixes a long
list of bugs around the library, the reader, comments and the panel. Run `npm run migrate` in
`server/` after pulling (migrations 009 and 010).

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

### API tokens for automation

For scripts that upload chapters (for example a translation pipeline) there are now personal API
tokens (`Authorization: Bearer octo_...`).

- Created and managed from the CLI: `node src/cli.js token-olustur USER NAME` (the token is shown
  once), `token-listele`, `token-sil ID`. Only a hash is stored.
- Tokens only work on a small set of endpoints: listing series and chapters, reading a chapter, and
  bulk-adding chapters. Every other request ignores them.
- Chapters added with a token are always drafts and can never overwrite a published chapter, so
  a person still decides what goes live.
- The token's user has to be a translator (member of the series) or an admin. If the role is taken
  away, the token stops working.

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
- Migration 010 merges duplicate spellings already in the database.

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
