"use strict";
const test = require("node:test");
const assert = require("node:assert");
const B = require("../lib/build");

test("Wildlands PSN name matches the Twitch category, not Games + Demos", () => {
    const list = [
        { id: "66082", name: "Games + Demos" },
        { id: "496000", name: "Tom Clancy's Ghost Recon: Wildlands" },
        { id: "512710", name: "Tom Clancy's Ghost Recon Breakpoint" }
    ];
    const pick = B.pickCategory("Tom Clancy's Ghost Recon\u00AE Wildlands", list, {});
    assert.strictEqual(pick.id, "496000");
});

test("no confident match returns null", () => {
    assert.strictEqual(B.pickCategory("Some Tiny Indie Game", [{ id: "1", name: "Just Chatting" }], {}), null);
});

test("override wins", () => {
    const list = [{ id: "1", name: "Far Cry 5" }, { id: "2", name: "Far Cry New Dawn" }];
    assert.strictEqual(B.pickCategory("FAR CRY\u00AE 5 Gold Edition", list, { "Far Cry 5 Gold Edition": "Far Cry New Dawn" }).id, "2");
});

test("presence parsing", () => {
    const p = B.readPresence({ basicPresence: { primaryPlatformInfo: { onlineStatus: "online", platform: "PS5" },
        gameTitleInfoList: [{ npTitleId: "CUSA05410_00", titleName: "Tom Clancy's Ghost Recon\u00AE Wildlands", gameStatus: "Chapter 1 the Past" }] } });
    assert.deepStrictEqual([p.online, p.title, p.status], [true, "Tom Clancy's Ghost Recon Wildlands", "Chapter 1 the Past"]);
    assert.strictEqual(B.readPresence({ basicPresence: { primaryPlatformInfo: { onlineStatus: "offline" } } }).online, false);
});

test("squad tagging only for friends in the same game", () => {
    const me = { online: true, title: "Wildlands", titleId: "CUSA05410_00" };
    const friends = {
        OneLIVIDMAN: { online: true, title: "Wildlands", titleId: "CUSA05410_00" },
        Darkwing69420: { online: true, title: "Far Cry 5", titleId: "X" }
    };
    assert.deepStrictEqual(B.squadInGame(me, { OneLIVIDMAN: "raymystyro", Darkwing69420: "terrdog420" }, friends), ["raymystyro"]);
});

test("titles", () => {
    assert.strictEqual(B.buildTitle({ status: "Chapter 1 the Past", game: "Wildlands" }), "Chapter 1 the Past");
    assert.strictEqual(B.buildTitle({ status: "", game: "Wildlands", mentions: ["raymystyro", "terrdog420"] }), "Wildlands w/ @raymystyro @terrdog420");
    const long = B.buildTitle({ status: "x".repeat(200), game: "g", mentions: ["raymystyro"] });
    assert.ok(long.length <= 140 && long.endsWith(" w/ @raymystyro"));
    const six = B.buildTitle({ status: "Mission", game: "g", mentions: ["aaaaaaaaaaaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbbbbbbbbbbb", "ccccccccccccccccccccccccc", "dddddddddddddddddddddddd"] });
    assert.ok(six.length <= 140 && six.includes("+3"));
    assert.strictEqual(B.buildTitle({ status: "Ch 1", game: "g", base: "Creating fun", max: 100 }), "Creating fun | Ch 1");
});

test("tags follow Twitch rules", () => {
    assert.deepStrictEqual(B.cleanTags(["English", "friends", "No Disc No Buy!", "english", ""]), ["English", "friends", "NoDiscNoBuy"]);
    assert.strictEqual(B.cleanTags(Array.from({ length: 15 }, (_, i) => "t" + i)).length, 10);
});

test("announcement text fits YouTube live chat", () => {
    assert.strictEqual(B.announceText("Chapter 2"), "\u{1F534} Chapter 2");
    assert.strictEqual(B.announceText("Tom Clancy's Ghost Recon\u00AE Wildlands"), "\u{1F534} Tom Clancy's Ghost Recon Wildlands");
    assert.strictEqual(B.announceText(""), "");
    assert.ok(B.announceText("x".repeat(300)).length <= 190);
});

test("email key matches database rules", () => {
    assert.strictEqual(B.emailKey("RayKevin71888@gmail.com"), "raykevin71888_at_gmail_com");
});

test("OAuth state signing", () => {
    const { sign, verify } = require("../server");
    const s = sign({ p: "twitch", role: "bot" });
    assert.strictEqual(verify(s).role, "bot");
    assert.strictEqual(verify(s.replace(/.$/, (c) => (c === "A" ? "B" : "A"))), null);
});

test("title formats", () => {
    const a = { status: "Chapter 2", game: "Ghost Recon\u00AE Wildlands", mentions: ["ray"] };
    assert.strictEqual(B.buildTitle({ ...a }), "Chapter 2 w/ @ray");
    assert.strictEqual(B.buildTitle({ ...a, format: "game_status" }), "Ghost Recon Wildlands - Chapter 2 w/ @ray");
    assert.strictEqual(B.buildTitle({ ...a, format: "game" }), "Ghost Recon Wildlands w/ @ray");
    assert.strictEqual(B.buildTitle({ ...a, status: "", format: "game_status" }), "Ghost Recon Wildlands w/ @ray");
});

test("YouTube live title is game name + Twitch title, without repeating the game", () => {
    assert.strictEqual(B.youtubeLiveTitle({ game: "Ghost Recon Wildlands", twitchTitle: "Chapter 2" }), "Ghost Recon Wildlands - Chapter 2");
    assert.strictEqual(B.youtubeLiveTitle({ game: "Elden Ring", twitchTitle: "PC grind night | Elden Ring" }), "PC grind night | Elden Ring");
    assert.strictEqual(B.youtubeLiveTitle({ game: "Wildlands", twitchTitle: "" }), "Wildlands");
    const long = B.youtubeLiveTitle({ game: "Tom Clancy's Ghost Recon Wildlands", twitchTitle: "x".repeat(90) });
    assert.ok(long.length <= 100);
    assert.ok(!/[<>]/.test(B.youtubeLiveTitle({ game: "A<B>", twitchTitle: "C>D" })));
});

test("YouTube handles, tags, and Playing with line", () => {
    assert.strictEqual(B.youtubeHandle("Monopoly_God"), "@Monopoly_God");
    assert.strictEqual(B.youtubeHandle("@Monopoly_God"), "@Monopoly_God");
    assert.strictEqual(B.youtubeHandle("https://www.youtube.com/@Monopoly_God"), "@Monopoly_God");
    assert.strictEqual(B.youtubeHandle(""), "");
    const tags = B.youtubeLiveTags({
        game: "Ghost Recon Wildlands",
        baseTags: ["English", "friends"],
        gameTags: ["Wildlands"],
        players: [{ name: "Ray", login: "raymystyro", handle: "@Monopoly_God" }, { name: "Werewolf", login: "werewolf3788", handle: "Werewolf3788" }]
    });
    assert.ok(tags.includes("Ghost Recon Wildlands"));
    assert.ok(tags.includes("English"));
    assert.ok(tags.includes("@Monopoly_God"));
    assert.ok(tags.includes("Ray"));
    const packed = B.youtubeTags(["a".repeat(80), "b".repeat(80), "c".repeat(80), "d".repeat(80), "e".repeat(80), "f".repeat(80), "g".repeat(80)]);
    const cost = packed.reduce((n, t, i) => n + B.youtubeTagCost(t, i === 0), 0);
    assert.ok(cost <= 500);
    const desc = B.withPlayingWith("Come hang out.\nPlaying with: @OldHandle\n", ["@Monopoly_God", "Werewolf3788"]);
    assert.strictEqual(desc, "Come hang out.\n\nPlaying with: @Monopoly_God, @Werewolf3788");
    assert.strictEqual(B.withPlayingWith(desc, ["@Monopoly_God", "@Werewolf3788"]), desc);
    assert.strictEqual(B.withPlayingWith(desc, []), "Come hang out.");
});

test("live players pick up YouTube handles from site profiles", () => {
    const users = {
        ray: { username: "Ray", twitch_username: "raymystyro", youtube_handle: "@Monopoly_God", stream_sync: { twitch_login: "raymystyro" } }
    };
    const players = B.livePlayers({
        cfg: { twitch_login: "werewolf3788", squad: { OneLIVIDMAN: "raymystyro" }, chat: { youtube_handle: "@Werewolf3788" } },
        user: { username: "Werewolf" },
        playingWith: ["raymystyro"],
        users
    });
    assert.deepStrictEqual(B.playingWithHandles(players), ["@Werewolf3788", "@Monopoly_God"]);
    assert.strictEqual(players[1].name, "Ray");
});
