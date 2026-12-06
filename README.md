<img src="assets/readme/icon.png" align="left" style="margin-right: 1rem;" alt="logo">

## とく Ebook Reader

とく Ebook Reader is a customized browser ebook reader for multilanguage reading, progress tracking, and dictionary lookup workflows. It is based on [TTU Reader](https://github.com/ttu-ttu/ebook-reader) and keeps compatibility with TTU-style book data and the default `ttu-reader-data` storage root.

The app runs fully in the browser (can be used offline), can be installed as a PWA, and is designed to work well with extensions such as Yomitan, DeepL, and Read Aloud. Now with reader reference layer, so that you have functioning search and a Table of Contents that fully respects the hierarchy of the EPUB's original table of contents, so this isn't just some fancy light novel slop funnel. Enjoy, king. Please don't attempt to upgrade to Svelte 5.

## Features

- Import EPUB, HTMLZ, and plain text books from files or folders.
- Read in continuous or paginated mode with horizontal or vertical writing.
- Navigate with keyboard, swipe, wheel, tap-to-flip margins, table of contents, chapter jumps, bookmarks, and character-position jumps.
- Use auto-scroll in continuous mode and glide or instant page transitions in paginated mode.
- Customize themes, custom themes, bundled Japanese fonts, user-uploaded fonts, font size, line height, paragraph spacing, page columns, reader margins, vertical kerning, VPAL, text orientation, justification, and pretty wrapping.
- Tune Japanese and Korean learning behavior with furigana/ruby text hiding modes, spoiler image blur, hover focus, custom reading points, selection-to-bookmark, avoid-page-break pagination, and a character counter.
- Highlight selected text with color-coded annotations, optional comments, an annotation list, jump-to-highlight, edit, delete, and export/sync support.
- Track reading time, characters read, speed, completion, session history, freeze positions, idle rollback, skip thresholds, dictionary popup detection, reading goals, and completion behavior.
- Search for text within the book
- Footnotes are fully navigable and even provide a preview popup so you don't have to jump to the actual note (depends on the book however, some books are just made special, you can always add regex in settings Data tab if I forgot one)
- Review statistics with date ranges, title filters, overview charts, summaries, heatmaps, aggregation modes, copy/export actions, and selective deletion.
- Manage a local library with covers, progress, sorting, selection, deletion, import/export, external placeholders, and bug-report logs.
- Import, export, and sync book data, bookmarks, annotations, statistics, reading goals, audiobook progress, and subtitles.
- Store data in the browser, ZIP backups, Google Drive, OneDrive, any WebDAV server, or a browser-supported filesystem source.
- Sync between devices through your own server with the bundled lightweight sync server (see [Self-Hosted Sync Server](#self-hosted-sync-server)).
- Tap a Japanese word to look it up, on phones too, without Yomitan: the sync server serves any Yomitan dictionary (e.g. Jitendex, plus pitch accents), and conjugations are traced back to the dictionary form. Long press still selects text for highlights.
- Keep your books in a folder on the sync server and import them from any device.
- Highlight deletions sync too: deleted highlights stay deleted on every device instead of coming back on the next sync.
- Configure automatic import/export up, down, or both ways with new-only or overwrite behavior.
- Request persistent browser storage, use offline/installable PWA support, and optionally keep the screen awake while reading.

## Usage

Open the app and import books from the manager by selecting files, selecting a folder on supported desktop browsers, or dragging files/folders onto the page. The manager stores local books in the browser database unless you import from or open an external source.

Reader controls are available from the reader header and footer. The header includes table of contents, bookmarks, completion, statistics, image gallery, settings, and library actions. The footer shows tracker state, sync state, and reading progress.

For EPUBs with malformed HTML, enable `Settings -> Data -> Epub Import Fixes` and reimport the book (use this if all the text looks clickable for some reason). Plain text imports use the file name as the title, split paragraphs around Japanese punctuation, and split sections around 10,000 characters.

Most reading data is local-first. Export or configure sync if you want a backup or want to move between devices.

## Keybinds

Keys are bound by physical key code where available.

| Key                                     | Action                         |
| --------------------------------------- | ------------------------------ |
| <kbd>Space</kbd>                        | Toggle auto-scroll             |
| <kbd>A</kbd> / <kbd>D</kbd>             | Change auto-scroll speed       |
| <kbd>B</kbd>                            | Save bookmark                  |
| <kbd>R</kbd>                            | Return to bookmark             |
| <kbd>T</kbd>                            | Select custom reading point    |
| <kbd>P</kbd>                            | Toggle tracker                 |
| <kbd>F</kbd>                            | Toggle tracker freeze position |
| <kbd>PageDown</kbd> / <kbd>PageUp</kbd> | Next or previous page/image    |
| <kbd>N</kbd> / <kbd>M</kbd>             | Previous or next chapter       |
| <kbd>Esc</kbd>                          | Close image gallery            |

## Storage And Sync

Available targets:

- Browser database for the local library.
- ZIP backup files for portable import/export.
- Google Drive and OneDrive through OAuth.
- Filesystem storage on browsers that support the File System Access API.
- WebDAV (self-hosted): your own sync server, Nextcloud, `rclone serve webdav` or any other WebDAV server. Enter the server URL, username and password when adding the storage source.

Exports can include:

- Book data
- Bookmarks/progress
- Annotations
- Statistics
- Reading goals
- Audiobook playback positions for [ttu-whispersync](https://github.com/Renji-XD/ttu-whispersync)
- Persisted subtitles from compatible audiobook workflows

Automatic import/export can run when opening or reading books. Opening a book pulls its progress and highlights. Reading, highlighting, editing notes and deleting highlights push changes, batched about once a minute (tap the cloud icon in the reader footer to sync right away). `New Only` uses modification times, so keep device clocks reasonably aligned when syncing across devices.

## Security

The app itself has no backend; the optional sync server only stores files behind a username and password, so always run it behind HTTPS. External storage credentials and refresh tokens are stored locally in the browser. For custom Google Drive, OneDrive or WebDAV sources, the app can encrypt source data with a password that is not stored. Losing that password means the source cannot be recovered.

The browser password manager option is convenient but shifts trust to the browser and any software that can trigger credential requests. The safest setup is to keep local encryption enabled and enter the password only when storage actions need it.

Browser storage can still be evicted by the browser or operating system. Enable persistent storage where supported, and keep backups or sync targets for data you care about.

## Local Development

Requirements: Node.js and pnpm.
cd into the main folder and run:

```sh
pnpm install
pnpm dev
```

The dev server runs the web app from `apps/web`.

Useful checks:

```sh
pnpm --dir apps/web check
pnpm check
pnpm check:pretty
```

Build the static app:

```sh
pnpm build
```

The production build is written to `apps/web/build`.

## Self Hosting

### Docker

```sh
docker build -t toku-ebook-reader -f apps/web/Dockerfile .
docker run --name toku-ebook-reader -d -p 8080:80 toku-ebook-reader
```

Open [http://localhost:8080](http://localhost:8080).

### Docker Compose

```sh
docker-compose up
```

Open [http://localhost:9010](http://localhost:9010).

### Static Hosting

```sh
pnpm install
pnpm build
```

Serve `apps/web/build` with any static HTTP server. Then cd into apps/web and run:

```sh
pnpm preview
```

Alternatively you can also use:

```sh
npx serve apps/web/build
```

### Self-Hosted Sync Server

`apps/sync-server` is a small Go server (one ~6 MB binary, a few MB of RAM, ~100 MB with a dictionary) that serves a password-protected WebDAV share for syncing and, optionally, the reader itself on the same address. It fits on a cheap VPS.

```sh
git clone https://github.com/storchdev/tek-custom-ebook-reader.git
cd tek-custom-ebook-reader
corepack enable && pnpm install
(cd apps/web && pnpm build)
(cd apps/sync-server && CGO_ENABLED=0 go build -ldflags="-s -w" -o ttu-sync .)
TTU_USER=me TTU_PASS=change-me apps/sync-server/ttu-sync -app apps/web/build -data ./sync-data
```

Then on each device: Settings → Data → Storage Sources → Add → **WebDAV (self-hosted)**, with server URL `https://your-server/dav/`, and tick **Is Sync Target** and **Is Source Default**. Set **Auto Import/Export** to `All`.

Add `-dict path/to/jitendex-yomitan.zip` for tap-to-look-up in the reader and `-library path/to/books` to import books from the server on any device.

See [apps/sync-server/README.md](apps/sync-server/README.md) for the full VPS setup (systemd, HTTPS with Caddy or nginx, hosting under a path like `/reader`, updating, CORS).

## Environment

For self-hosted external storage, create OAuth apps with redirect URLs that match your deployment, then set the needed values in `apps/web/.env.local`.

```sh
VITE_BASE_PATH="https://your-reader.example"
VITE_STORAGE_ROOT_NAME="ttu-reader-data"

VITE_GDRIVE_CLIENT_ID=""
VITE_GDRIVE_CLIENT_SECRET=""
VITE_GDRIVE_AUTH_ENDPOINT="https://accounts.google.com/o/oauth2/v2/auth"
VITE_GDRIVE_TOKEN_ENDPOINT="https://oauth2.googleapis.com/token"
VITE_GDRIVE_REFRESH_ENDPOINT="https://oauth2.googleapis.com/token"
VITE_GDRIVE_REVOKE_ENDPOINT="https://oauth2.googleapis.com/revoke"
VITE_GDRIVE_SCOPE="https://www.googleapis.com/auth/drive.file"

VITE_ONEDRIVE_CLIENT_ID=""
VITE_ONEDRIVE_CLIENT_SECRET=""
VITE_ONEDRIVE_AUTH_ENDPOINT="https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize"
VITE_ONEDRIVE_TOKEN_ENDPOINT="https://login.microsoftonline.com/consumers/oauth2/v2.0/token"
VITE_ONEDRIVE_DISCOVERY="https://login.microsoftonline.com/consumers/v2.0/.well-known/openid-configuration"
VITE_ONEDRIVE_SCOPE="files.readwrite"
```

Google Drive and OneDrive sources are scoped to the OAuth client that created them, so data created with one client may not be visible to another.

## License

BSD-3-Clause. See [LICENSE](LICENSE).
