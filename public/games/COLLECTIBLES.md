# Collectibles data format

Collectibles live **inside each game's tracker file**, `public/games/<gameId>.json`, next to that game's trophy list. One file per game carries everything: the PlayStation trophies and the collectible sets.

They are never hand-edited in `public/games/`. The editable source is `games/data/collectibles/<gameId>.json`, and `scripts/psn-game-trackers.js` merges it into the tracker file on every run (daily via `psn-trackers.yml`), adding:

- `collectibles` — the array of sets
- `collectibles_total` — the sum of every `count`

Trophy data is never rewritten by that merge, so a bad collectible source can't damage the trophy list.

## Source shape (`games/data/collectibles/<gameId>.json`)

```
{
  "gameId": "ghostoftsushima",
  "game": "Ghost of Tsushima",
  "note": "where the counts come from",
  "categories": [ Category, ... ]
}
```

`gameId` must match the `gameId` in `public/games/<gameId>.json`. `game` is matched against the tracker file's `game` name as a fallback.

## Category

| field | type | meaning |
| --- | --- | --- |
| `id` | string | stable slug, unique within the game |
| `name` | string | display name, e.g. `Metal Flowers` |
| `count` | number | total in the game (or in the named DLC) |
| `type` | string | one of `collectible`, `lore`, `cosmetic`, `upgrade`, `exploration`, `challenge`, `combat`, `mission`, `destructible`, `legendary`, `treasure` |
| `where` | string | where they are found |
| `howTo` | string | how to earn or pick it up |
| `image` | string or null | absolute URL to a screenshot or icon |
| `videoUrl` | string or null | optional YouTube or other video guide |

## Rules

- One source file per game, named `<gameId>.json`. Never combine several games in one JSON.
- Only put a `count` you can verify against the in-game tracker, PowerPyx or IGN. If sources disagree, use the in-game tracker and mention the range in `where`.
- Keep DLC sets separate and label them in `name`, e.g. `Animal Sanctuaries (Iki)`.
- Leave `image` and `videoUrl` as `null` rather than guessing a URL.
- Files in `games/data/collectibles/` are ignored by the PSN pull and are not published as games; only the merged copy in `public/games/<gameId>.json` reaches the site and RTDB.
