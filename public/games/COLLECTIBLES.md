# Collectibles data format

Each game gets its own collectibles file, named `<gameId>-collectibles.json`, sitting next to its trophy file in `public/games/`. For example `public/games/ghostoftsushima.json` (trophies) and `public/games/ghostoftsushima-collectibles.json` (collectibles).

## Shape

```
{
  "schema_version": 1,
  "gameId": "ghostoftsushima",
  "game": "Ghost of Tsushima",
  "image": null,
  "note": "...",
  "categories": [ Category, ... ]
}
```

`gameId` must match the `gameId` inside the matching `public/games/<game>.json`, and the filename prefix must match `gameId` too.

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

- One file per game. Never combine several games in one JSON.
- Only put a `count` you can verify against the in-game tracker, PowerPyx or IGN. If sources disagree, use the in-game tracker and mention the range in `where`.
- Keep DLC categories separate and label them in `name`, e.g. `Animal Sanctuaries (Iki)`.
- Leave `image` and `videoUrl` as `null` rather than guessing a URL.
