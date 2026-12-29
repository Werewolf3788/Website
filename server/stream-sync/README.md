# ww-stream-sync

Render service that keeps the stream info in step with what you're playing on PlayStation.
The PlayStation game + status set the Twitch title and category, that same title goes to YouTube and Kick, and YouTube / TikTok / Kick chat comes back into Twitch chat.

While you're **live on Twitch** it checks every 30 seconds and:

| What | Where |
|---|---|
| Fixes the category to the PlayStation game (no more "Games + Demos") | Twitch, Kick |
| Title = PlayStation game status (or game name) + `w/ @friend` for squad members in the same game | Twitch, Kick |
| YouTube title = game name + Twitch title (game name is not repeated when the Twitch title already has it) | YouTube |
| YouTube tags = game name, `base_tags` / `game_tags`, and who is playing (names + YouTube `@handles`) | YouTube |
| YouTube description keeps your text and updates only a `Playing with: @Handle1, @Handle2` line | YouTube |
| Posts the new title as a chat message | YouTube, Kick |
| Sets your tags (`base_tags`, plus `game_tags` for the current game) once per stream | Twitch |
| Posts one "now live" alert | Discord webhook |
| Relays YouTube, TikTok and Kick chat into the other places (as your bot or your own account - your pick) | Twitch, YouTube, Kick |

PlayStation limits how often its API can be called, so the live PSN check is rationed: once when the stream starts, then at most once every `psn_poll_minutes` (default 5), only while live, using your own NPSSO. In between (and if PSN says "too many requests") it reuses the last answer or reads the PlayStation database that the 21-minute GitHub sync writes. Set `psn_poll_minutes` to `0` to never call PSN from here and use only the database.

Render's free plan sleeps after ~15 minutes without visits. The Apps Script **StreamHook** (`server/stream-sync/StreamHook.gs`) visits `/wake` every minute while you're live, so the service runs only during streams.

A title you change by hand stays until the game status or squad changes. The category is always put back to the right game.

## Setup page (any site user)

**https://entertainment-71888.web.app/server/stream-sync/setup** (`setup.html`; `/setup` on the Render service redirects there).

Sign in with the site login, then connect: Twitch (streaming account), Twitch chat bot, YouTube (Google sign-in finds your channel and `@handle`), TikTok (name only - TikTok has no live-chat sign-in), Kick. Pick whether outside chat posts as the site bot (`modem3788`), your own bot, or as you. If you pick your own bot and have not connected one, chat falls back to the site bot. Run `/mod modem3788` in your Twitch chat so Twitch does not block the relayed messages. The site bot token is loaded on the server from the owner's saved bot login and is never sent to other users. Everything else is saved to Firebase under your own user; nothing secret is shown on the page.

Twitch and Kick sign-ins go through this service (`POST /connect/twitch|kick` with the site sign-in token) because they need the app secret; the callback saves the login to the user who started it.

The site owner (`OWNER_KEY` in setup.html) also gets an **App keys** box for the Twitch/Kick client ID + secret and for the YouTube title hook (`youtube_hook_url` / `youtube_hook_secret`, the two lines `setupStreamHook()` prints).

Chat is fanned out and never loops: a message goes to every place except the one it came from, and each line the service posts is remembered for a few minutes, so the copy YouTube or Kick hands back is dropped rather than sent around again. The streamer, the chat bot and the platform's own account are never repeated either. TikTok can be read but not posted to, so TikTok chat goes out to the other three.

Kick chat uses Kick's official chat events: set the webhook URL `https://ww-stream-sync.onrender.com/webhooks/kick` on the Kick app (kick.com/settings/developer) and turn webhooks on. Each streamer is subscribed when they connect Kick.

## Settings: `users/{emailKey}/stream_sync`

Written with starter values for the app owner on first run (`seed-owner.json`). Any site user can have their own.

| Key | Meaning |
|---|---|
| `enabled` | `true` to turn it on |
| `twitch_login` | your Twitch channel |
| `bot_login` | your own chat bot account (optional; without it, **My own bot** uses the site bot `modem3788`) |
| `youtube_handle` / `chat.youtube_handle` | your YouTube `@handle` (from channel `customUrl`, or typed on the setup page) |
| `kick_login` | Kick account (optional) |
| `squad` | `{ "<PSN online ID>": "<Twitch login>" }` - tagged when they're in the same game |
| `base_tags` | tags set every stream (max 10, letters/numbers only) |
| `game_tags` | `{ "<game name>": ["Tag", ...] }` extra tags for one game |
| `category_overrides` | `{ "<PSN game name>": "<category name>" }` when the automatic match is wrong |
| `psn_online_id` | your PSN name (defaults to `psn_username` from Settings) |
| `psn_poll_minutes` | minutes between live PSN checks while live (default 5, `0` = database only) |
| `update_title` | `false` to leave the Twitch title alone |
| `youtube_mode` | `same` (game name + Twitch title), `base_plus_status` (`youtube_base |` that title), or `off` |
| `discord_live_alert` | `false` to skip the Discord alert |
| `announce_title` | `false` to stop posting the title as a chat message in YouTube and Kick (it is posted once each time the title changes) |
| `chat.youtube_channel_id`, `chat.tiktok_username` | chats to relay into Twitch (set by the setup page) |
| `source` | `auto` (default: PlayStation when in a game there, otherwise copy the Twitch title + category to YouTube/Kick), `twitch` (always copy Twitch - PC/OBS streamers), `playstation` |
| `title_format`, `mention_squad` | title shows `status` / `game_status` / `game`; add @friends in the same game |
| `chat.post_as` | `bot` (default: your bot, otherwise the site bot), `site_bot` (`modem3788`), or `streamer` |
| `kick_login`, `kick_user_id` | set when Kick is connected |

Firebase keys can't contain `.` `#` `$` `[` `]` `/` - leave those characters out of game names in `game_tags` / `category_overrides` (matching ignores punctuation).

## Secrets: `user_secrets/{emailKey}`

| Key | Who | How it gets there |
|---|---|---|
| `twitch_client_id`, `twitch_client_secret` | app owner | App keys box on the setup page (from dev.twitch.tv) |
| `kick_client_id`, `kick_client_secret` | app owner (optional) | App keys box on the setup page (from kick.com/settings/developer) |
| `twitch_broadcaster_refresh`, `twitch_bot_refresh`, `kick_refresh` | each streamer | saved by the setup page sign-ins |
| `twitch_bot_refresh` (site bot) | app owner only | other streamers can post as `modem3788` through the server; the token is never copied to their secrets |
| `psn_npsso` | each streamer (optional) | already saved from Settings; without it the PlayStation database is used |
| `discord_webhook` | each streamer (optional) | paste a Discord channel webhook URL |
| `youtube_hook_url`, `youtube_hook_secret` | each streamer (optional) | printed by `setupStreamHook()` in StreamHook.gs; paste them into the setup page's owner box (or straight into Firebase) |

The service sends the hook the live video ID that the YouTube chat reader found on your channel page, so the hook updates that exact video (title, tags, and the `Playing with:` description line). Without one, the hook looks for the live broadcast on its own Google account. That account must own the YouTube channel. If the title still doesn't change, check the `youtube` line under Last pass on the setup page while you're live. It names the channel the script sees and the reason. After changing StreamHook.gs, deploy it again as a new version.

The same hook also posts the title announcement into the YouTube live chat (`youtube_chat`). That needs the current StreamHook.gs (the one with `postYouTubeChat_`) redeployed as a new version, and the script's permissions approved again (`YouTube.LiveChatMessages.insert` needs `youtube.force-ssl`). Kick chat posting needs the `chat:write` permission, so a Kick account connected before that was added has to be reconnected on the setup page once.

## Render

Env vars: `FIREBASE_SERVICE_ACCOUNT` (service-account JSON for **entertainment-71888**, same as ww-discord-auth - needed to read your locked secrets and save sign-ins while nobody is on the page), `STREAM_SYNC_APP_OWNER_KEY`, `PUBLIC_URL`, `STATE_SECRET`, optional `SETUP_PAGE_URL`.

Pages: `/setup` (redirects to the site page), `/status?key=<your user key>` (last pass for that user only, JSON; no key returns nothing), `/site-bot` (whether the shared `modem3788` bot is connected, and its login name only), `/wake`, `/health`, `POST /webhooks/kick`. The user key is the email with `.` -> `_` and `@` -> `_at_`, the same one used under `users/{key}`.

Twitch redirect URL: `https://ww-stream-sync.onrender.com/auth/twitch/callback`
Kick redirect URL: `https://ww-stream-sync.onrender.com/auth/kick/callback`

Tests: `npm test`.

## Werewolf Twitch extension (`lib/extension.js`, `lib/extcard.js`, `lib/extapi.js`)

This service also runs the Werewolf Twitch extension (front end: `overlay/extension/`). For every channel that installed it,
it builds a small **card** (game, status, poster, profile picture, tracker, allies, watermark) and pushes it to that
channel's viewers through Twitch Extension PubSub, and saves it in Twitch's broadcaster config so new viewers see it at
once. Viewers never call this service or Firebase.

- Tiers come from Firestore `overlay_pro/{twitch login}` (same passes as Overlay Studio, see `server/discord-auth/tiers.js`);
  allies (owner's friends list) are Tier 3.
- `POST /ext/register` — the extension's config page (broadcaster token) registers the channel and gets its pair code.
- `GET /ext/pair/:code`, `POST /ext/pair` — Overlay Studio links the channel to a site account (friend code, PSN name).
- `POST /webhooks/twitch-eventsub` — stream.online/offline, channel.update, channel.shared_chat.* (also wakes Render).
  Its secret `twitch_eventsub_secret` is created and saved to the owner's Key Vault the first time.
- Keys (Keys sheet → `user_secrets/{STREAM_SYNC_APP_OWNER_KEY}`): `twitch_ext_client_id`, `twitch_ext_secret` (base64),
  `twitch_ext_owner_id`.
- Firestore `ext_channels/{channelId}` holds pairing, the last card and the watermark clock.
