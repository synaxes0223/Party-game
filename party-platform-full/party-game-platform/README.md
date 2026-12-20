# Party Game Platform — LAN Party Games

A LAN party-game platform: one shared room shell hosting several games
(Find the Imposter, Word Wolf, Avalon, Blood on the Clocktower and more).

Host creates a room from a laptop (or any device on the WiFi), players join
from their own phones via browser (no app install), and everyone hears audio
through their own earphones — one player secretly gets a different track.

## What's included

- **Room system**: create/join rooms via 4-letter code, nickname-only players
  (Kahoot-style, no accounts)
- **Game registry**: plug-in style — new games register themselves without
  touching platform code (see `server/games/registry.js`)
- **Audio sync engine**: server tells every client "play at timestamp X" so
  playback starts within ~tens of milliseconds across devices, even though
  each device may be playing a *different* file
- **Punishment wheel** (room-level, not a game): a shared list of punishments
  that the host or any player can add to and the host can prune, available
  in every room regardless of which game, if any, is selected

### Games

- **Find the Imposter** — Everyone hears the same song through their own
  earphones — except one player. Vote them out over multiple rounds before
  only two of you remain.
- **Word Wolf** — Everyone gets the same secret word — except one player, the
  wolf, who gets a related-but-different word. Discuss out loud without
  saying your word, then vote out who you think the wolf is over multiple
  rounds.
- **Who Wrote That?** — Everyone answers a prompt anonymously. Answers appear
  on the big screen one by one — guess who wrote each. Fool your friends for
  bonus points.
- **X People In This Room** — Answer spicy yes/no questions anonymously — the
  screen shows only HOW MANY said yes, never who. Predict the count to score
  points. Then interrogate each other.
- **Pass The Bomb** — A bomb with a hidden fuse circles the group. Say
  something from the category out loud, tap PASS fast. Holding it when it
  blows = boom. Fewest booms wins.
- **Secret Mission Bingo** — Everyone gets 3 secret real-life missions for the
  night. The big screen shows every mission in play — but not whose. Complete
  yours sneakily, catch your friends doing theirs.
- **Slip-Up** — Everyone but you can see your secret word or action to avoid.
  Slip up and the host will catch you — fewest catches wins.
- **Avalon** — Hidden roles, secret missions. Merlin and the loyal servants
  must complete three quests before the minions of Mordred sabotage three of
  them — and even then, the Assassin gets one shot at unmasking Merlin.
- **Blood on the Clocktower** — A human Storyteller runs a game of hidden
  roles, night information, and sequential day voting.

## Project structure

```
server/
  index.js              — Express + Socket.io entry point, wires events to services
  roomService.js         — room lifecycle (create/join/leave), game-agnostic
  lanInfo.js             — LAN join addresses + join QR code (/api/join-info)
  sessionToken.js        — session-token validation for seat reclaim on reconnect
  games/
    registry.js           — list of available games (add new games here)
    findTheImposter.js    — Find the Imposter (song assignment, votes, reveal)
    wordWolf.js           — Word Wolf
    whoWroteThat.js       — Who Wrote That?
    xPeople.js            — X People In This Room
    passTheBomb.js        — Pass The Bomb
    secretMissions.js     — Secret Mission Bingo
    slipUp.js             — Slip-Up
    avalon.js             — Avalon
    botc/                 — Blood on the Clocktower (index.js, characters/, steps/,
                            night order, voting, win conditions)
    wheelLogic.js         — punishment wheel list logic (room-level)
    *Logic.js, promptPacks.js, aiPromptService.js, uploadStore.js
                          — shared helpers used by the game modules
  test/                   — unit tests (*.test.js, run by `npm test`) and
                            end-to-end scripts (e2e-*.js, run individually)
  audio/
    normal-song1.mp3      — placeholder track (440Hz tone)
    imposter-song1.mp3    — placeholder "imposter" track (same tone + tremolo effect)
  public/
    host/                 — host web page (create room, lobby, start game, results)
    player/                — player web page (join, audio-ready, vote, results)
```

## Running it

```bash
cd server
npm install
npm start
```

You'll see output like:

```
Server running on port 3000
Local:  http://localhost:3000
Network: http://192.168.1.42:3000  <-- use this on phones (same WiFi)
```

- **Host**: open `http://localhost:3000/host/` on your laptop
- **Players**: open the **Network** URL shown (e.g. `http://192.168.1.42:3000/player/`)
  on their phones — they must be on the **same WiFi network** as the host machine
- The host page shows a join QR code for the network URL, so players can scan
  it instead of typing the address

## Christmas event (/christmas)

A separate festive page for a Christmas party, with its own points table.

- **Guests** open `http://<server>/christmas/` (the full link is printed when
  the server starts), enter a name and tap Join. They see their points, their
  rank, the live leaderboard and the Christmas mini games.
- **Admin** opens `http://localhost:3000/christmas/admin/` and logs in with the
  admin password. From there you give or take points (+1 / +5 / +10 / −1 or
  any amount, with an optional reason), rename or remove players, and reset.
- **Password**: set `CHRISTMAS_ADMIN_PASSWORD=...` before starting the server,
  or leave it unset and a 6-digit password is generated once and printed in
  the server window at every start.
- A guest who opens the page in another browser or on another phone is a
  new device, so their old name shows as taken. They join with another name
  (e.g. "Alice 2"); on that row the admin taps **Merge…** and types the old
  name, which moves the old points and name onto the new device.
- Players and points are saved to `server/data/christmas.json`, so restarting
  the server keeps the scores. Delete that file to start a fresh event.
- **Game 2 songs** (Find the Imposter tab → Song library): sort songs into
  categories (e.g. fast dance, slow). Each song is an uploaded MP3 (pick
  several at once) or a YouTube link (YouTube needs internet at the party),
  with an optional start second to skip intros. Every group's host screen
  (Host this group) opens on a "Christmas songs" tab listing the categories;
  tapping one draws two different songs from it at random, preferring ones
  that room hasn't played: one for everyone, one for the imposter. Song names
  are hidden on both the admin and host screens until you press 👁, since
  the admin usually plays too. Uploaded files live in `server/uploads/`.
  Songs can also be copied straight into the music folder (`server/music/`,
  or `MUSIC_DIR`): each sub-folder is a category, e.g.
  `music/Fast dance/Jingle Bell Rock.mp3`, pooled with library songs of the
  same category name; songs directly in `music/` are "Uncategorized". Folder
  songs already in `music/played.txt` are drawn last, and the songs a game
  draws are added to it when that game ends.
- **Game 2 groups** (Find the Imposter tab → Groups): tick who plays, then
  **Spin the wheel**. The server makes 5 rounds where every picked player
  plays every round, in groups of 4 (pick 4, 8, 12… for exact fours), mixed
  so people play with as many others as possible; a full-screen wheel then
  draws each round's groups name by name. **Who plays when** below the group
  cards lists each player's group per round, games played and how many of the
  others they shared a group with.
- **Points are secret by default**: guests' phones show no points, ranks or
  leaderboard (the server doesn't send them) until the admin reveals them.
  On the Overall tab, **Reveal on the big screen** steps through the
  standings from the bottom up on a full-screen view (drumroll and confetti
  for first place); reaching first place also shows everyone their points.
  **Reveal to everyone / Hide again** switches it directly.
- **Vote tab**: start a vote with a title (e.g. "Tonight's MVP"); guests pick
  one other guest on their phones and may change their pick until it ends.
  Only the number of voters shows while it runs. **End voting & reveal**
  plays the results on a full-screen reveal; phones get the ranking once the
  winner is shown. Ballots stay secret, and votes don't add points.

## Swapping in real songs

Replace the placeholder files in `server/audio/` with real MP3s, then update
`SONG_PAIRS` in `server/games/findTheImposter.js`:

```js
const SONG_PAIRS = [
  {
    id: "pair1",
    label: "Some Song Name",
    normalUrl: "/audio/normal-song1.mp3",
    imposterUrl: "/audio/imposter-song1.mp3",
  },
  // add more pairs — one gets picked at random each round
];
```

Design tip carried over from our discussion: the imposter track works best as
a **subtle** variation (different instrument mixed out, slight pitch/tempo
shift, added filter) rather than a completely different song — makes the
guessing genuinely fun instead of obvious.

**Note on copyrighted music**: for a private party this is generally fine,
but if you ever plan to distribute this platform publicly or use it
commercially, using copyrighted songs would need proper licensing.

## Known limitations (prototype-stage, by design)

- **iOS Safari audio autoplay** (Find the Imposter): handled via the
  "I'm Ready" tap-to-prime step before sync playback — required for iOS to
  allow the later timed `play()` call to succeed without another user gesture
- **Sync precision** (Find the Imposter): ~1.5s buffer before playback start
  to smooth out network jitter across devices; fine for casual party use, not
  frame-accurate
- **Join QR code**: the host page shows a QR code for the best-guess LAN join
  URL (built by `server/lanInfo.js` and served from `/api/join-info`).
  The address is guessed from the host's network interfaces, so on machines
  with several interfaces (e.g. WiFi client + hotspot) the QR may point at
  an unreachable address and players have to use one of the other listed URLs
- **One built-in song pair only** (Find the Imposter): add more to
  `SONG_PAIRS` for variety across rounds, or use a pasted YouTube pair or
  uploaded files instead
- **Reconnects are token-based**: each browser keeps a session token in
  `localStorage`. A player who drops WiFi and comes back with the same token
  reclaims their seat, even mid-game, and a returning host reclaims the
  room. Players who clear storage or switch browser/device get a new token
  and can only join as new players while the room is still in the lobby.
  Rooms where nobody is connected are deleted after about 10 minutes

## Extending the platform with a new game

1. Create `server/games/yourGame.js` exporting a `meta` object (`id`, `name`,
   `description`, `minPlayers`, `maxPlayers`, …) plus whatever game logic it
   needs — there is no shared `onStart`/`onPlayerAction` interface
2. Register it in `server/games/registry.js`
3. Wire its socket events in `server/index.js` — each game module owns its
   own event contract (see the header comment in `registry.js`)

This plug-in structure is the main architectural bet of the prototype: the
room/lobby/player system stays generic, and each game is a self-contained
module.
