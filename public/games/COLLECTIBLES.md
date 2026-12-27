# Collectibles data format

Collectibles live **inside each game's tracker file**, `public/games/<gameId>.json`, next to that game's trophy list. One file per game carries everything: the PlayStation trophies and the collectible sets. Never use a separate `*-collectibles.json` file.

## Where the data comes from

There are two layers, and they are kept apart on purpose:

- **Trophy list**: pulled from PlayStation by `Playstation/psn.js` and stored in Firestore. `scripts/psn-game-trackers.js` writes it into the tracker file.
- **Collectibles, tips, DLC and update history**: hand-written sources in `games/data/collectibles/<gameId>.json`, merged into the tracker file on every run of `scripts/psn-game-trackers.js` (daily via `.github/workflows/psn-trackers.yml`).

The merge **only ever adds**: a collectible set already in a tracker file is kept, and new source sections are merged in beside it. It never rewrites the trophy list.

## One page per game

A game has **one** page in `public/games/`, even when PlayStation reports it under two
trophy lists. A duplicated page is folded into the surviving page, and its old PSN list is
listed in `FOLDED_PAGES` in `scripts/psn-game-trackers.js` so the daily run never creates
the duplicate again. Two examples:

- `public/games/reddeadredemption2.json` carries both the single-player story and the
  Red Dead Online Collector role. The old Online-only `rdr2.json` stays only as data for
  the catalogue page (`games/rdr2.html`); it is marked `alias_of` and skipped by
  `scripts/sync-games-rtdb.js`, so it is not a second game page.
- `public/games/watchdogslegion.json` carries both Watch Dogs: Legion PSN lists and all
  of its collectibles. The old `wdlegion.json` page is folded in and removed.

Collectible sources still match by `gameId`, and a source must use the surviving page's
`gameId`. A page listed in `FOLDED_PAGES` is skipped if it ever reappears, so the two
lists cannot split the game back into two pages. Look at `alias_of` before treating a
file in `public/games/` as a game page.

## Source shape (`games/data/collectibles/<gameId>.json`)

```
{
  "gameId": "horizonzerodawn",
  "game": "Horizon Zero Dawn",
  "note": "where the counts come from and which guide was used",
  "tips": [ "one useful thing to know per line" ],
  "dlc": [ { "id": "frozen-wilds", "name": "The Frozen Wilds" } ],
  "updates": [ { "id": "1.6", "title": "Update 1.6" } ],
  "collectibles": {
    "metal_flowers": { Section },
    "ancient_vessels": { Section }
  }
}
```

`gameId` must match the `gameId` in `public/games/<gameId>.json`. `game` is matched against the tracker file's `game` name as a fallback. `tips`, `dlc` and `updates` are optional.

## Collectibles: the shape `wildlands.json` uses

`collectibles` is an **object of sections**, one per collectible type (not a flat array):

| field | type | meaning |
| --- | --- | --- |
| `quest_name` | string | display name, e.g. `Dinosaur Bones` |
| `region` | string | the part of the game they are in |
| `description` | string | where they are found and what they unlock |
| `total` | number | how many exist in the game (or in the named DLC) |
| `items` | array | each known spot, `{ name, region, location, guide }` |
| `items_note` | string | says plainly what is still missing, instead of inventing it |
| `trophy_completes` | array | `{ trophy, note }`: the trophy the section completes, with the exact trophy name from the tracker file |

An `item` is `{ name, region, location, guide }`, plus optional `image_url` and `videoUrl`. An item or a whole section that only some platforms have takes `platforms`, a list of `ps`, `xbox`, `steam`, `pc` (e.g. the Wildlands Store packs); without it, every platform shows it. Only write a `location` or `guide` you verified. Leave them out rather than guessing. A wrong location is worse than a missing one.

## Rules

- One source file per game and per mode, named `<gameId>.json`. Never combine several games in one JSON.
- Never invent item names, counts, locations or trophy names. Put what is missing in `items_note` and leave `items` empty.
- `trophy_completes[].trophy` must exactly match a trophy `name` in that game's tracker file, so check the file before linking it.
- `image_url` and `videoUrl` must be real, public links. Otherwise use `null` or leave them out.
- `public/games/` files are generated output. Edit the source in `games/data/collectibles/` instead, unless you are fixing a hand-built set.
