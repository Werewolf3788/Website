# Werewolf3788/Website

- Friends' "now playing" (mobile games, PlayStation, Xbox, Steam) is read in ONE place: `assets/now-playing.js` (`WWNowPlaying.read`). Every page that lists friends (home My Friends, profile, mobile games, game tracker) must use it. A new platform or a new friends page goes through it, never a copy of the reads.
- Console/PC status is kept fresh by `.github/workflows/presence.yml` (a loop that re-runs the Steam, Xbox and PSN syncs every few minutes). Self-check: `node scripts/now-playing.test.js`.
- Secrets and API keys go in Firebase RTDB entertainment-71888 `/user_secrets`, never in the repo.
