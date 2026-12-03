# Collectibles data format

`public/games/collectibles.json` is the single file the site can read for collectible information, kept next to the per-game trophy files.

## Shape

```
{
  "schema_version": 1,
  "generated": "2026-12-03",
  "note": "...",
  "games": {
    "<gameId>": {
      "game": "Display name",
      "categories": [ Category, ... ]
    }
  }
}
```

`<gameId>` must match the `gameId` inside the matching `public/games/<game>.json` (for example `ghostoftsushima`, `farcry5`, `rdr2`).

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

- Only put a `count` you can verify against the in-game tracker, PowerPyx or IGN. If sources disagree, use the in-game tracker and mention the range in `where`.
- Keep DLC categories separate and label them in `name`, e.g. `Animal Sanctuaries (Iki)`.
- Leave `image` and `videoUrl` as `null` rather than guessing a URL.
- Games whose file only has trophies today should get a `categories` array here; their trophy list stays in `public/games/<game>.json`.
