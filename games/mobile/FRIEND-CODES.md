# Friend codes and where player data lives

Read this before touching sign-in, friends, saves, history, progress or presence in any mobile game.
Source of truth is `games/mobile/js/common.js` (the `WW` object). Use its helpers; don't write these paths by hand.

## The friend code
- 8 characters from `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (no 0/O, 1/I), always UPPERCASE.
- One code per Google account, shared with the Game Tracker (`games/Universal.js`), profile and settings pages. Never make a second one.
- `WW.ensureFriendCode(user)` reuses `users/{emailKey}/friend_code`; it only makes a new code if there is none, after checking it is free.
- `WW.friendCode` is set once sign-in finishes (`WW.onReady(cb)` gives `cb(user, friendCode)`). It is `null` for guests.

## Realtime Database (who owns a code, friends, live stuff)
| Path | What it holds |
|---|---|
| `users/{emailKey}/friend_code` | The player's code. `emailKey` = `WW.emailKey(email)`: lowercase, `@` → `_at_`, `.` → `_`. |
| `accounts/friend_codes/{CODE}` | Who owns the code. Newer records: the owner's `emailKey` as text. Older records: an object (look for `user_key`, `email_key`, `email`, `uid`...). Resolve either shape with `ownerKeyOfCode` in `common.js` or `WW.ownerKeyOfCode(code)` in `assets/ww-social.js`. Rules: anyone signed in can read; only the owner can write. |
| `users/{emailKey}/friends/{CODE}` | Friends list, keyed by the friend's code: `{ friend_code, username, avatar_url, added_at, close_friend? }`. Added in `assets/ww-social.js` / `security/setting.html`. |
| `accounts/friend_requests/{emailKey}/{CODE}` | Pending friend requests. |
| `mobilegames/rooms/presence/{CODE}` | "Playing now" status friends see. Mirrored to `users/{emailKey}/now_playing` for older readers. Read it (and PlayStation/Xbox/Steam status) only through `assets/now-playing.js`. |
| `mobilegames/rooms/{game}/{CODE}` | Live tables / rooms. The host's friend code is the room code. |
| `mobilegames/leaders/{game}/{uid}` | Shared leaderboards (keyed by Firebase uid, not code). |
| `mobilegames/saves/{uid}/{game}` | OLD save location. Read once as a fallback and moved to Firestore on the next save. Don't write here. |

## Firestore (the player's own saved data), keyed by FRIEND CODE
Every mobile game uses one document per game:

```
user/{CODE}/platform/mobile/game/{game}
  save:     "<JSON text>"   // whole save, stringified so any shape fits
  saveAt:   number          // ms timestamp of that save
  progress: { title, icon, line, ...stats, t }   // summary shown on the profile page
  history:  { {resultKey}: { game, result: 'win'|'loss', opp: [...], t, ... } }   // last 200 finished games
```

- Get the doc with `WW.mobileDoc(game, code?)` (code defaults to yours, is uppercased, and `game` is cleaned to `[A-Za-z0-9_-]`).
- Saves: `WW.loadSave(game)` / `WW.writeSave(game, data)`. Writes go to the device right away (`localStorage` `ww_save_{CODE}_{game}`) and to Firestore at most once per 30 s per game, plus a flush when the page is hidden or closed. Keep that limit; it keeps Firestore in the free plan.
- Progress: `WW.publishProgress(game, info)` (at most once a minute, only when it changed). `game` must match `^[a-z0-9_-]{2,24}$`.
- History: `WW.recordResult(key, rec)` / `WW.loadHistory()`.
- Multiplayer farm saves use their own doc id, e.g. `farm_mp_{HOSTCODE}`.
- Other site pages use the same tree with other platforms: `user/{CODE}/platform/{ps|xbox|steam|all|...}/game/{game}` (Game Tracker, `profile.html`, `overlay/stream.html`). Don't reuse `mobile` for non-mobile data.
- There is no Firestore rules file in this repo; rules are set in the Firebase console (project `entertainment-71888`).

## Guests (signed out)
No friend code, so nothing goes to Firestore. `WW.mode` is `'local'` and saves go to a per-browser store (`games_saves/local/...`).

## Rules to keep
- Key player data by friend code, never by email or display name.
- A friend joining a multiplayer game always gets a fresh game.
- Every game change needs an entry in `games/mobile/changelog.json`.
- Never put API keys or secrets in the repo; they live in RTDB `/user_secrets`.
