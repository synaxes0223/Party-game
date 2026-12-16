# Imposter Music Folder Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Find the Imposter can draw a random normal/imposter song pair from a fixed server folder, skipping songs listed in a persistent `played.txt`, without the host screen ever learning which songs were drawn.

**Architecture:** A new `games/musicLibrary.js` owns the folder: rescans on every call, reads/writes `played.txt`, picks random pairs. `findTheImposter.js` gets the library injected (`setMusicLibrary`), merges folder songs into the existing uploaded-files list, and adds a random-draw entry point that feeds the existing `startRound`. `index.js` serves the folder at `/music/` and adds three host socket events. Host UI adds a random button, a played toggle per folder song, and a reset button.

**Tech Stack:** Node.js (CommonJS), express, socket.io, `node:test`. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-16-imposter-music-folder-design.md`

All paths below are relative to `party-platform-full/party-game-platform/server/`.

## Global Constraints

- Folder: `music/` next to `index.js`; overridable by env var `MUSIC_DIR`.
- Rescan on every use (list request, random draw, played toggle); never cache the file list.
- Exclusion file: `<musicDir>/played.txt`, one relative path per line, forward slashes, UTF-8, persists across restarts.
- Extensions: `.mp3`, `.mp4` (case-insensitive); subfolders scanned recursively; `played.txt` and other files ignored.
- Folder song id format: `"music:" + relPath`. Any id/relPath not in the current scan is rejected (no path traversal).
- Random draw uses folder songs only, never uploaded files; needs ≥ 2 unplayed songs, else error `"Not enough unplayed songs in the music folder (need at least 2)."`
- Both drawn songs are appended to `played.txt` when the round starts. Manual `Use Selected Files` picks that are folder songs are also appended.
- Host-directed socket events about a round (`game:started` etc.) must never contain song names or URLs.
- Existing single-file upload and manual pair selection keep working unchanged.
- `music/` contents are git-ignored.
- New host UI strings get Simplified Chinese entries in `public/shared/i18n/zh-host.js`.
- Never build host DOM from song names via `innerHTML`; use `textContent`.

## Review Focus

- Music folder does not exist → list is empty, random draw returns the "not enough" error, server does not crash. (Task 1 test `scan returns [] when folder missing`)
- File names with spaces, Chinese characters, `#` or `%` → URL plays (each path segment `encodeURIComponent`-encoded). (Task 1 test `url encodes each path segment`; Task 3 e2e fetches the URL and expects 200)
- `played.txt` hand-edited on Windows (CRLF, blank lines, backslashes, trailing spaces) → still matches. (Task 1 test `reads CRLF and backslash played.txt`)
- A song is deleted from disk after the host listed it, then the host selects or toggles it → error message, no crash. (Task 2 test `selecting a vanished folder song returns error`)
- Host socket receives no song name/URL during a random round. (Task 3 e2e assertion)

---

### Task 1: musicLibrary module

**Files:**
- Create: `games/musicLibrary.js`
- Test: `test/musicLibrary.test.js`

**Interfaces:**
- Produces: `createMusicLibrary({ dir: string }) => library` where `library` has:
  - `scan(): Song[]` — `Song = { id: string /* "music:"+relPath */, relPath: string, originalName: string /* basename */, url: string /* "/music/" + encoded segments */, played: boolean }`, sorted by `relPath`.
  - `setPlayed(songId: string, played: boolean): { error?: string }` — unknown id → `{ error: "Unknown song." }`.
  - `markPlayed(relPaths: string[]): void` — appends ones not already listed.
  - `resetPlayed(): void` — empties `played.txt`.
  - `pickRandomPair(): { normal: TrackRef, imposter: TrackRef, relPaths: [string, string] } | { error: string }` where `TrackRef = { sourceType: "upload", audioUrl: string, startSeconds: 0 }` (reuse `"upload"` so the player client needs no change).
  - `dir: string`
- `played.txt` entries for songs not currently on disk are preserved on write (song may be temporarily moved).

- [ ] **Step 1: Write failing tests** in `test/musicLibrary.test.js`, each using a fresh `fs.mkdtempSync(path.join(os.tmpdir(), "music-"))`:
  - `scan returns [] when folder missing` — `createMusicLibrary({ dir: path.join(tmp, "nope") }).scan()` deepEquals `[]`; `pickRandomPair().error` equals the spec error string.
  - `scan finds mp3/mp4 recursively and ignores others` — files `a.mp3`, `B.MP4`, `sub/c.mp3`, `notes.txt`, `played.txt` → relPaths `["B.MP4", "a.mp3", "sub/c.mp3"]` (sorted), ids `"music:sub/c.mp3"` etc.
  - `url encodes each path segment` — `sub dir/歌 #1.mp3` → url `"/music/sub%20dir/" + encodeURIComponent("歌 #1.mp3")`.
  - `pickRandomPair returns two different unplayed songs` — 3 songs, 2 marked played → error; 4 songs, 2 played → over 50 draws, `relPaths` are always the 2 unplayed ones and `normal.audioUrl !== imposter.audioUrl`.
  - `markPlayed persists across instances` — mark `a.mp3`, new library on same dir → `a.mp3` has `played: true`; file contains `a.mp3` once after marking twice.
  - `setPlayed toggles and rejects unknown ids` — `setPlayed("music:a.mp3", false)` clears it; `setPlayed("music:../../index.js", true)` → `{ error: "Unknown song." }` and `played.txt` unchanged.
  - `resetPlayed clears all` — after reset every song `played: false`.
  - `reads CRLF and backslash played.txt` — write `"sub\\c.mp3 \r\n\r\na.mp3\r\n"` to `played.txt` → `sub/c.mp3` and `a.mp3` are played.
  - `keeps entries for songs not on disk` — `played.txt` has `gone.mp3`; `markPlayed(["a.mp3"])` → file still contains `gone.mp3`.

- [ ] **Step 2: Run** `node --test test/musicLibrary.test.js` — Expected: FAIL (`Cannot find module '../games/musicLibrary'`).

- [ ] **Step 3: Implement `createMusicLibrary` in `games/musicLibrary.js`** with synchronous `fs` calls (`readdirSync` with `withFileTypes`, recursive walk; missing dir → `[]`). Normalize `played.txt` lines with `trim()` and `replace(/\\/g, "/")`, drop blanks. Write with `"\n"` joins. Random pick: shuffle-free — pick index i, then index j ≠ i from the unplayed list.

- [ ] **Step 4: Run** `node --test test/musicLibrary.test.js` — Expected: all PASS.

- [ ] **Step 5: Commit**
```bash
git add games/musicLibrary.js test/musicLibrary.test.js
git commit -m "feat(imposter): music folder library with persistent played list"
```

### Task 2: Wire library into Find the Imposter + server

**Files:**
- Modify: `games/findTheImposter.js` (`getUploadedFiles` ~line 38, `onSelectUploadPair` ~line 127, exports ~line 355)
- Modify: `index.js` (static mount near line 44; socket handlers near line 360)
- Modify: `.gitignore` (add `music/`)
- Test: `test/findTheImposter.test.js`

**Interfaces:**
- Consumes: Task 1 `createMusicLibrary` and its `Song`/`pickRandomPair` shapes.
- Produces (game module exports):
  - `setMusicLibrary(lib): void`
  - `getUploadedFiles(): Array<{ id, originalName, uploadedAt?, source: "upload" | "folder", played?: boolean }>` — uploads first (`source: "upload"`), then folder songs (`source: "folder"`, `originalName` = relPath, `played`).
  - `onSelectRandomMusic(room, io): { error?: string }` — `pickRandomPair`, `markPlayed(relPaths)` only after `startRound` succeeds, returns startRound's result.
  - `onSetMusicPlayed(room, io, { songId, played }): { error?: string }`
  - `onResetMusicPlayed(room, io): {}`
  - `onSelectUploadPair` now builds its pool from uploads + current folder scan (`{ id, url }`); after a successful start, marks played any chosen folder song (match by `audioUrl`).
- Produces (socket events in `index.js`, all via `withHostGame`):
  - `host:select-random-music { code }` → `game.onSelectRandomMusic`
  - `host:set-music-played { code, songId, played }` → on success emit `game:uploaded-files { files: game.getUploadedFiles() }` to that socket
  - `host:reset-music-played { code }` → same re-emit
- `index.js`: `const MUSIC_DIR = process.env.MUSIC_DIR || path.join(__dirname, "music");` `app.use("/music", express.static(MUSIC_DIR));` `findTheImposter.setMusicLibrary(createMusicLibrary({ dir: MUSIC_DIR }))`; print `🎵 Music folder: <MUSIC_DIR>` at startup.

- [ ] **Step 1: Write failing tests** in `test/findTheImposter.test.js` (temp dir library injected via `game.setMusicLibrary`, `makeRoom` with 3 players):
  - `onSelectRandomMusic starts a round with folder songs and marks them played` — 3 songs → result `{}`; every `game:load-audio` payload `audioUrl` starts with `/music/`; exactly 2 distinct URLs across players; afterwards `getUploadedFiles().filter(f => f.played).length === 2`.
  - `onSelectRandomMusic with fewer than 2 unplayed returns error and starts nothing` — error equals spec string; `room.gameState === null`.
  - `host game:started payload has no song info` — keys of the `game:started` payload are exactly `["playerCount", "round"]` (sorted).
  - `getUploadedFiles lists folder songs with source and played` — one entry `{ id: "music:a.mp3", source: "folder", played: false }` shape.
  - `onSelectUploadPair with folder song ids marks them played` — explicit `normalFileId: "music:a.mp3", imposterFileId: "music:b.mp3"` → both played.
  - `selecting a vanished folder song returns error` — list, then `fs.unlinkSync` the file, then `onSelectUploadPair` with its id → `result.error` truthy, no throw; `onSetMusicPlayed` with that id → `{ error: "Unknown song." }`.
  - `onResetMusicPlayed clears played` — after random round + reset, no song played.

- [ ] **Step 2: Run** `node --test test/findTheImposter.test.js` — Expected: new tests FAIL (`setMusicLibrary is not a function`).

- [ ] **Step 3: Implement** the exports above in `games/findTheImposter.js`; when no library is injected, folder features behave as an empty folder. Add the `index.js` mount, injection, startup line and three socket handlers; add `music/` to `.gitignore`.

- [ ] **Step 4: Run** `node --test test/*.test.js` — Expected: all pass (baseline 408 + Task 1 + Task 2 tests), 0 fail.

- [ ] **Step 5: Commit**
```bash
git add games/findTheImposter.js index.js .gitignore test/findTheImposter.test.js
git commit -m "feat(imposter): random draw from music folder, played toggles over socket"
```

### Task 3: Host UI, translations, e2e

**Files:**
- Modify: `public/host/index.html` (`#tab-upload`, ~line 77)
- Modify: `public/host/host.js` (`renderUploadFileList` ~line 1116, add handlers after ~line 1167)
- Modify: `public/host/style.css` (only if needed for the played badge)
- Modify: `public/shared/i18n/zh-host.js`
- Create: `test/e2e-music-folder.js`; Modify: `package.json` (script `"test:e2e-music-folder": "node test/e2e-music-folder.js"`)

**Interfaces:**
- Consumes: Task 2 socket events and `getUploadedFiles` entry shape.

- [ ] **Step 1: Write failing e2e** `test/e2e-music-folder.js`, modeled on `test/e2e-audio-sources.js` (port 3097): before requiring `../index.js`, create a temp dir with 4 small mp3 files (copy an existing `public/audio/*.mp3`, two named with spaces/Chinese, e.g. `歌 1.mp3`), set `process.env.MUSIC_DIR`. Flow: create room, join 3 players, select `find-the-imposter`, collect every event the host socket receives (`host.onAny`), emit `host:select-random-music`. Assert:
  - each player gets `game:load-audio` with `/music/` URL; exactly 2 distinct URLs; `fetch(URL + audioUrl)` status 200 for both
  - `played.txt` in the temp dir has 2 lines
  - `JSON.stringify` of all host-received events since the draw contains neither drawn URL nor either file's basename
  - `host:reset-music-played` → host gets `game:uploaded-files` where every folder entry has `played: false`
  - print `ALL PASSED` and exit 0; on failure exit 1.

- [ ] **Step 2: Run** `node test/e2e-music-folder.js` — Expected: FAIL (host UI not needed; should fail only if Task 2 is incomplete — if it passes already, proceed; the UI steps below have no automated test).

- [ ] **Step 3: Update host UI.**
  - In `#tab-upload`, above the upload input: a `<button id="btn-random-music" class="btn-primary">🎲 Random songs from music folder</button>`, hint `<p class="hint">Drop MP3s into the server's music folder. Songs already played are skipped.</p>`, and `<button id="btn-reset-music-played" class="btn-secondary">Reset played songs</button>`.
  - `btn-random-music` → clear `#track-select-error`, emit `host:select-random-music { code: roomCode }`. Show nothing about which songs were drawn.
  - `renderUploadFileList`: build rows with `textContent`; folder songs prefixed `📁 `; folder rows get a checkbox labeled `Played` bound to `f.played` that emits `host:set-music-played { code, songId: f.id, played: checkbox.checked }`; played rows get class `played` (dimmed). Keep existing Normal/Imposter slot buttons and selection re-highlight logic.
  - `btn-reset-music-played` → emit `host:reset-music-played { code: roomCode }`.
  - zh-host.js entries: `"🎲 Random songs from music folder": "🎲 从音乐文件夹随机抽歌"`, `"Drop MP3s into the server's music folder. Songs already played are skipped.": "把 MP3 放进服务器的 music 文件夹，已经玩过的歌会跳过。"`, `"Reset played songs": "清空已玩记录"`, `"Played": "已玩过"`, `"Not enough unplayed songs in the music folder (need at least 2).": "音乐文件夹里没玩过的歌不够了（至少要 2 首）。"`, `"Unknown song.": "找不到这首歌。"` (put the two server error strings in `zh-server.js` if that is where server errors are translated — check how `tr(data.error)` resolves).

- [ ] **Step 4: Verify.**
  - `node test/e2e-music-folder.js` → `ALL PASSED`
  - `node --test test/*.test.js` → 0 fail
  - `node test/e2e-audio-sources.js` and `node test/e2e-rounds.js` → `ALL PASSED` (existing flows unchanged)
  - Manual: start server with 3+ mp3s in `music/`, open `/host/`, choose Find the Imposter, Uploaded Files tab shows 📁 songs, random button starts a round, played checkboxes tick after the round, reset clears them.

- [ ] **Step 5: Commit**
```bash
git add public/host/index.html public/host/host.js public/host/style.css public/shared/i18n/zh-host.js public/shared/i18n/zh-server.js test/e2e-music-folder.js package.json
git commit -m "feat(imposter): host UI for music folder random draw and played list"
```
