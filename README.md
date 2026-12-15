# Collection Sorter

Review-first sorter for a large art, photo and video collection. It reads every file in your source folders, tags it with a local AI model, learns from your example folders and your corrections, and suggests where each file belongs. Nothing moves until you approve it, and every move can be undone.

## For users

1. Download `CollectionSorter-v<version>-win-x64.zip` from the latest release and unzip it into, for example, `E:\Pictures`. The program is `E:\Pictures\Collection Sorter\App\Collection Sorter.exe`. No install needed.
2. On **Setup** (its sections are listed on the left): add your source folders, set the destination folder, download the models once (about 1.3 GB with the default Haruka tagger), and add **Scan & tag files** to the queue.
3. Review on the Review screens. **Approve** (A) moves a file at once; **Reject** (R) keeps it where it is. Ctrl+Z undoes the last move, and **Undo** puts back anything. Press **K** for every shortcut.

`READ ME FIRST.txt` in the zip has the same steps, plus where everything is stored.

## The screens

- **Side menu:** Setup, the Review screens (Review, Real, Tags, Duplicates, Sets), Examples, What it knows, Rules, Undo; then Look, Settings, Keys and Log at the bottom. Drag its edge to resize it, or collapse it to icons.
- **Title bar:** the screen name, and pills for anything running. A pill shows its full text when there's room; when it's cut short, click it for everything.
- **Status bar:** what's running (bar, %, time taken, time left), the GPU load, Pause and Stop, and **Finished: …** with the next step when a job ends. Jobs queue: adding one while another runs puts it in line.
- **Review views:** Grid, Masonry, Cards and List (sortable columns). The viewer has no overlays: the panel on the right holds the details, folder, rating and Approve/Reject.
- **Look:** **Sizes** (a preset, an overall size, and separate sizes for the text, screen titles, menu text and icons, the logo, other icons, buttons and fields, and rows; Ctrl + = / − / 0 anywhere), themes (save, rename, duplicate, export, import), background and accent colours, fonts (bundled, system or your own), corners, buttons and outlines. Sizes stay the same whichever theme you pick.
- **Settings:** every option, **Storage** (each location with its size: open, move, clear), **GPU** (Auto, GPU, CPU), **Diagnose and repair**, and resets.
- **Log (Ctrl+L):** opens a drawer with the live log; it opens itself on an error.
- **Taggers:** Haruka (default), PixAI v1.0, Camie v2 and three WD v3 models. Each tagger's tags are kept separately, so tagging again with another one loses nothing. Setup → AI models chooses the one the sorting uses and downloads the others; **Tag again** (in the bar, the right-click menu and the viewer) re-tags all files, the selection or one file. The Tags screen and the viewer show every tagger's tags (a chooser and tabs). Real-life photos and videos are sorted with JoyTag's tags.
- **Look Up (L)** moves files to the Look Up folder (`…\Sort\Look Up`, with NSFW / Very, Videos, and Real\Images / Real\Videos subfolders). **Find HQ (Q)** marks a file so that, once approved, it goes to `…\Sort\Find Higher Quality\<its folder>\<NSFW / Very>`. Both folders are set in Setup → Destination.
- **Delete** (key or button) sends files to the Recycle Bin through Windows; it never deletes permanently, and shows an error if the Recycle Bin can't take them.
- **G / N / V** set General, NSFW or Very (green, orange, red).
- **Version & updates:** the version is shown under the side menu (and in the phone's menu, for both apps). At start, and twice a day, the app asks GitHub for the newest release; when there is one, a small card says so, and **Update** opens the download page in your browser (nothing is downloaded or installed for you). **✕** hides it until the next version. Settings → **Version & updates** shows the versions, **Check now** and the download page.
- **Phone app (Android):** Settings → Phone turns on access from your home Wi-Fi and pairs a phone (QR code or 6-digit code). The phone shows its own touch screens, served by the PC, drawn edge to edge: thumbnails as a grid or masonry (pinch to change their size; press, hold and drag to select a run of them), a full-screen viewer that covers the camera cut-out (swipe for the next one, swipe up for the details and every action, pinch or double-tap to zoom, tap to hide the buttons, pull down to close) with General / NSFW / Very, Reject and Approve, sheets for folders, filters and tags, small snackbars, and every other screen in one column. View → Full screen hides the phone's bars. The phone has its own look (Look on the phone changes only the phone's colours, fonts and sizes; it starts from the PC's colours). Unfolded, the picture opens beside the thumbnails (with a button to go full screen). Delete from the phone also goes to the PC's Recycle Bin. Closing the PC window keeps the app in the tray so the phone can still connect (Quit from the tray icon).

## Changing folders (for example from test files to the real ones)

Setup → Destination → **Change folders…** picks the new destination and the folders to sort, then shows what carries over before anything changes. The app keeps everything it knows about a destination folder under the folder's name, so a destination with the same layout carries straight on: the rules and priority order, which examples teach which folder, what it knows about each folder, the series assignments, the examples-folder mappings and what it learned about NSFW, Very and art or real. Names that differ only in capitals are matched automatically; for a folder the new destination doesn't have, you choose what it became, forget it, or keep it (it's made when first needed).

It can also forget the old setup: the old files' records, thumbnails, previews, duplicates, sets, suggestions and move history (nothing on disk is touched; those moves can't be undone from the app afterwards). Your approvals in the old destination can be kept as learned examples, so what they taught the app isn't lost.

## Where things are stored

| What | Where | Change it in |
|---|---|---|
| Settings, learned data, history, appearance, small thumbnails, logs | `%LOCALAPPDATA%\Collection Sorter` | Settings → Storage |
| AI models | `<folder above App>\Models` | Settings → Storage |
| Cache (contact sheets) | `<folder above App>\Cache` | Settings → Storage |

Updating means unzipping the new version over the old `App` folder; nothing else is touched.

## For developers

- `npm install`, then `npm start` (Electron) or `npm run engine` (engine only, http://127.0.0.1:…).
- `npm test` runs the Node unit tests. The end-to-end tests are Python + Playwright against the engine: `python3 tests/e2e17.py` (see each file's header).
- `npm run dist` builds `dist/CollectionSorter-v<version>-win-x64.zip` on Windows or Linux.
- Self-test: `CS_SELFTEST=<dir>` makes the app open every screen, save screenshots and `selftest.log`, and exit non-zero on a problem. `CS_DATA` and `CS_ROOT` point the data and root folders somewhere else.
- **Releases:** every push to `main` builds on `windows-latest`, runs the tests and the self-test, and publishes `v<version>` from `package.json` as a GitHub release with the zip. Bump the version for a new release.

Design and engineering rules: [DESIGN.md](DESIGN.md) and [STANDARDS.md](STANDARDS.md) (copies of Sezekai/app-standards, with this app's own choices at the end). Product context: [PRODUCT.md](PRODUCT.md).
