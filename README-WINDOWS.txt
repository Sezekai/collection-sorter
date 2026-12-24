COLLECTION SORTER (portable)

1. Unzip into the folder you want it in, for example E:\Pictures. You get:
     E:\Pictures\Collection Sorter\App\Collection Sorter.exe   <- the program
   The AI models (Models\) and the cache (Cache\) are made beside App\ the first time they're needed.
2. Double-click "Collection Sorter.exe" (in App\).
   If Windows SmartScreen warns about an unknown app, choose "More info" -> "Run anyway" (the app is not code-signed).
3. On the Setup screen:
   - add the folder(s) you want sorted (sources),
   - set the destination folder (test: E:\Pictures\Sorting Test),
   - download the models once (about 1.3 GB with the default Haruka tagger; PixAI, Camie and the WD taggers can be
     downloaded too, and Tag again re-tags with any of them, keeping every tagger's tags),
   - set the Look Up and Find Higher Quality folders (E:\Pictures\IMGs\Sort\Look Up and ...\Find Higher Quality),
   - add "Scan & tag files" to the queue. You can add more jobs while one runs; they wait their turn.
   Moving from test folders to your real ones later: Setup > Destination > "Change folders...". It keeps the rules, the
   priority order, the examples and what the app knows about each folder, and can forget the test files and their history.
4. Review on the Review screens. Approving a picture (A) MOVES IT AT ONCE; Ctrl+Z puts the last one back, and the
   Undo screen puts anything back. Press K anywhere for the keyboard shortcuts.

WHERE THINGS ARE
- Settings, learned data, move history and appearance: %LOCALAPPDATA%\Collection Sorter (small thumbnails too).
- AI models: E:\Pictures\Collection Sorter\Models.  Cache (contact sheets): E:\Pictures\Collection Sorter\Cache.
- Settings > Storage shows every location with its size, and can open, move or clear each one.
- Look (in the side menu) changes the sizes (Ctrl + plus / minus / 0 too), theme, colours, fonts and corners; themes can be exported and imported.

THE PHONE APP (Android)
1. On the PC: Settings > Phone, turn on "Let my phone connect". Windows asks about the network: allow it on private networks.
2. On the phone, download CollectionSorter-v<version>-android.apk from the same release page as this zip and install it
   (Android asks once to allow installing from your browser or Files app).
3. Open it, tap "Scan the code" and point it at the QR code from Settings > Phone > Pair a phone
   (or pick your PC from the list and type the 6-digit code).
- The phone works while it is on the same Wi-Fi as the PC and Collection Sorter is running. Closing the window keeps it
  running in the tray (right-click the tray icon > Quit to stop it); Settings > Phone can make closing quit instead.
- Settings > Phone lists the paired phones and removes them.
- Updates: press Update on the phone. It downloads the new APK, checks it and opens Android's installer (the first
  time, Android asks to allow installing from Collection Sorter). Keep the phone and PC apps on the same version.
- Building the APK yourself needs two repo secrets: ANDROID_KEYSTORE (the .jks file as base64) and
  ANDROID_KEYSTORE_PASSWORD - the same key as Shiori's works.

UPDATING
Press Update. When a newer version is out, a card at the bottom right and a chip in the status bar say so
(and Settings > About & updates). Update shows the size and what's new, downloads it with full progress (and Stop),
checks it, then "Restart now" or "When I quit" swaps in the new App folder and opens the app again.
Settings, models and everything you've taught it stay. If anything goes wrong the old version is put back.
Tether can do the same from your phone.
By hand: unzip the new version over the old one (replace App\).

IF SOMETHING GOES WRONG
- Press Ctrl+L for the log, or open Settings > "Diagnose and repair": it checks the models, folders and graphics card,
  explains what it found and can repair most of it.
- Log files (and crash reports) are in %LOCALAPPDATA%\Collection Sorter\logs. The last 5 runs are kept.
- If the app crashes twice in a row it starts in safe mode (no graphics card); Settings says so and has a button to leave it.
- The app uses your graphics card through DirectML (any DirectX 12 GPU) and falls back to the processor automatically.
