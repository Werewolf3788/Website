// StreamHook.gs  -  replaces Code.gs in the "Youtube Chat to Twitch" Apps Script project.
//
// That project already has the YouTube service turned on and is already deployed
// as a web app, so it is the easiest place for these jobs:
//   1. wakeStreamSync()  every minute: if a channel below is live on Twitch, visit
//      the ww-stream-sync Render service so it wakes up / stays awake.
//   2. doPost()          ww-stream-sync sends the new title here (and tags plus
//      the Playing with: @handles line); this updates the live YouTube broadcast
//      on this Google account. It also sends the title as a chat announcement.
//   3. runPsnSyncOnTime() starts the "PSN Sync and Deploy" GitHub workflow on a timer:
//      every 21 minutes while any tracked player is online on PlayStation, every 60
//      minutes while nobody is online. GitHub's own cron for it only fires every few
//      hours when GitHub is busy. It skips a start if the workflow already ran inside
//      that gap (a push, the Run button, or the cron), so PlayStation is never asked
//      more often than that.
//      "Is anyone online?" is read from Ray's PlayStation database (public read, no
//      password needed): /psn/gamertags/<player>/online, written by each PSN sync run.
//      To see what the timer sees, run testPsnTimer and open the Execution log.
//   4. runPresenceSyncsOnTime() starts the Steam Sync and Xbox Sync workflows every 15 minutes,
//      so friends' "now playing" on the home page stays current. Same token as step 3.
//
// The old chat-to-Twitch code is gone on purpose: ww-stream-sync now posts the
// YouTube/TikTok chat itself, with a Twitch login that refreshes on its own.
// No tokens or webhook links are kept in this file.
//
// SETUP (once):
//   1. Paste this file over Code.gs and save.
//   2. Run setupStreamHook  (approve the permissions it asks for).
//   3. Deploy > Manage deployments > pencil on the existing web app > Version: New version > Deploy.
//      (keeps the same /exec link)
//   4. Open View > Logs (Executions) for setupStreamHook and copy the two lines it printed
//      into Firebase  user_secrets/<your email key>:  youtube_hook_url  and  youtube_hook_secret
//   5. For the PlayStation sync timer (every 21 min while someone is online, every 60
//      min while nobody is): make a GitHub fine-grained token that can ONLY
//      reach Werewolf3788/Website with "Actions: Read and write" (github.com > Settings >
//      Developer settings > Fine-grained tokens). Project Settings > Script Properties >
//      add GITHUB_ACTIONS_TOKEN = that token. (It has to live here: this script needs it
//      to sign in before it could read anything from Firebase.)

const STREAM_HOOK = {
  syncUrl: "https://ww-stream-sync.onrender.com",
  channels: ["werewolf3788"],         // Twitch channels whose going live should wake the service
  repo: "Werewolf3788/Website",
  psnWorkflow: "psn.yml",
  psnEveryMinutes: 60,          // gap while nobody is online (also used if the online status can't be read)
  psnOnlineEveryMinutes: 21,    // gap while at least one tracked player is online
  // Ray's PlayStation database. Each player card has online: true/false from the last PSN sync.
  psnCardsUrl: "https://playstation-stats-default-rtdb.firebaseio.com/psn/gamertags",
  // Steam and Xbox syncs carry friends' "now playing". GitHub's cron for them fires only a few times a day.
  presenceWorkflows: ["steam.yml", "xbox.yml"],
  presenceEveryMinutes: 15
};

// Trigger: every minute. One trigger runs both timers.
function everyMinute() {
  wakeStreamSync();
  runPsnSyncOnTime();
  runPresenceSyncsOnTime();
}

// Starts the Steam and Xbox syncs every presenceEveryMinutes (skipped when one already ran inside that gap).
// Uses the same GITHUB_ACTIONS_TOKEN as the PSN timer.
function runPresenceSyncsOnTime() {
  const p = PropertiesService.getScriptProperties();
  const token = p.getProperty("GITHUB_ACTIONS_TOKEN");
  const now = Date.now(), gap = STREAM_HOOK.presenceEveryMinutes * 60000;
  if (!token || now - Number(p.getProperty("PRESENCE_LAST_CHECK") || 0) < gap) return;
  p.setProperty("PRESENCE_LAST_CHECK", String(now));
  const gh = function (method, path, body) {
    return UrlFetchApp.fetch("https://api.github.com/repos/" + STREAM_HOOK.repo + path, {
      method: method, muteHttpExceptions: true, contentType: "application/json",
      headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json" },
      payload: body ? JSON.stringify(body) : undefined
    });
  };
  STREAM_HOOK.presenceWorkflows.forEach(function (wf) {
    try {
      const runs = gh("get", "/actions/workflows/" + wf + "/runs?per_page=1");
      const latest = runs.getResponseCode() === 200 && JSON.parse(runs.getContentText()).workflow_runs[0];
      if (latest && now - Date.parse(latest.created_at) < gap) return;
      const res = gh("post", "/actions/workflows/" + wf + "/dispatches", { ref: "main" });
      Logger.log("Presence timer: " + wf + (res.getResponseCode() === 204 ? " started." : " start failed (" + res.getResponseCode() + "): " + res.getContentText().substring(0, 200)));
    } catch (err) {
      Logger.log("Presence timer error (" + wf + "): " + err);
    }
  });
}

// Reads who is online on PlayStation from the last PSN sync (public read).
// Returns { ok, anyOnline, online: [names], offline: [names], error }.
function readPsnOnlineStatus_() {
  const base = STREAM_HOOK.psnCardsUrl;
  try {
    const res = UrlFetchApp.fetch(base + ".json?shallow=true", { muteHttpExceptions: true });
    if (res.getResponseCode() !== 200) return { ok: false, error: "player list HTTP " + res.getResponseCode() };
    const keys = JSON.parse(res.getContentText() || "null");
    if (!keys || typeof keys !== "object") return { ok: false, error: "player list is empty" };
    const names = Object.keys(keys);
    const responses = UrlFetchApp.fetchAll(names.map(function (k) {
      return { url: base + "/" + encodeURIComponent(k) + "/online.json", muteHttpExceptions: true };
    }));
    const online = [], offline = [];
    for (let i = 0; i < names.length; i++) {
      if (responses[i].getResponseCode() !== 200) return { ok: false, error: names[i] + " HTTP " + responses[i].getResponseCode() };
      if (JSON.parse(responses[i].getContentText() || "null") === true) online.push(names[i]);
      else offline.push(names[i]);
    }
    return { ok: true, anyOnline: online.length > 0, online: online, offline: offline };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

// 21 minutes if the last sync saw someone online, otherwise 60 (also 60 if the status couldn't be read).
function psnGapMinutes_(status) {
  return status && status.ok && status.anyOnline ? STREAM_HOOK.psnOnlineEveryMinutes : STREAM_HOOK.psnEveryMinutes;
}

function describePsnStatus_(status) {
  if (!status.ok) return "could not be read (" + status.error + ") - using the " + STREAM_HOOK.psnEveryMinutes + "-minute gap";
  return status.anyOnline ? "ONLINE: " + status.online.join(", ") + (status.offline.length ? " | offline: " + status.offline.join(", ") : "")
                          : "nobody online (" + status.offline.join(", ") + ")";
}

function psnTimeText_(ms) {
  if (!ms) return "never";
  return Utilities.formatDate(new Date(ms), "America/New_York", "MMM d, h:mm a") + " ET (" + Math.round((Date.now() - ms) / 60000) + " min ago)";
}

function runPsnSyncOnTime() {
  const p = PropertiesService.getScriptProperties();
  const token = p.getProperty("GITHUB_ACTIONS_TOKEN");
  if (!token) {
    // say so once an hour instead of every minute
    const warned = Number(p.getProperty("PSN_NO_TOKEN_LOGGED") || 0);
    if (Date.now() - warned > 3600000) {
      Logger.log("PSN timer: no GITHUB_ACTIONS_TOKEN in Script Properties, so the PlayStation sync can't be started. See setup step 5.");
      p.setProperty("PSN_NO_TOKEN_LOGGED", String(Date.now()));
    }
    return;
  }
  const now = Date.now();
  const lastCheck = Number(p.getProperty("PSN_LAST_CHECK") || 0);
  // cheap local check first: nothing can be due before the shortest gap (21 minutes)
  if (now - lastCheck < STREAM_HOOK.psnOnlineEveryMinutes * 60000) return;

  const status = readPsnOnlineStatus_();
  const gapMinutes = psnGapMinutes_(status);
  const gap = gapMinutes * 60000;
  if (now - lastCheck < gap) return;   // nobody online (or status unreadable): wait for the 60-minute gap

  const gh = function (method, path, body) {
    return UrlFetchApp.fetch("https://api.github.com/repos/" + STREAM_HOOK.repo + path, {
      method: method, muteHttpExceptions: true, contentType: "application/json",
      headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json" },
      payload: body ? JSON.stringify(body) : undefined
    });
  };
  try {
    const runsRes = gh("get", "/actions/workflows/" + STREAM_HOOK.psnWorkflow + "/runs?per_page=1");
    if (runsRes.getResponseCode() !== 200) {
      Logger.log("PSN timer: GitHub refused the run list (" + runsRes.getResponseCode() + "): " + runsRes.getContentText().substring(0, 300) +
        " - check the token (Actions: Read and write on Werewolf3788/Website, not expired).");
      p.setProperty("PSN_LAST_CHECK", String(now));
      return;
    }
    const runs = JSON.parse(runsRes.getContentText());
    const latest = runs.workflow_runs && runs.workflow_runs[0];
    const lastStart = latest ? Date.parse(latest.created_at) : 0;
    if (now - lastStart < gap) {                       // it already ran recently - wait out the rest
      p.setProperty("PSN_LAST_CHECK", String(lastStart));
      Logger.log("PSN timer: " + describePsnStatus_(status) + ". Gap " + gapMinutes + " min. Last run " + psnTimeText_(lastStart) + " - not due yet.");
      return;
    }
    const res = gh("post", "/actions/workflows/" + STREAM_HOOK.psnWorkflow + "/dispatches", { ref: "main", inputs: { mode: "scheduled" } });
    if (res.getResponseCode() === 204) {
      Logger.log("PSN timer: started PSN Sync and Deploy. " + describePsnStatus_(status) + ". Gap " + gapMinutes + " min. Previous run " + psnTimeText_(lastStart) + ".");
    } else {
      Logger.log("PSN sync start failed (" + res.getResponseCode() + "): " + res.getContentText().substring(0, 300));
    }
    p.setProperty("PSN_LAST_CHECK", String(now));
  } catch (err) {
    Logger.log("PSN sync timer error: " + err);
  }
}

// Run by hand to see what the PlayStation timer sees. Does NOT start the workflow.
function testPsnTimer() {
  const p = PropertiesService.getScriptProperties();
  const token = p.getProperty("GITHUB_ACTIONS_TOKEN");
  Logger.log("1. GITHUB_ACTIONS_TOKEN: " + (token ? "set (" + token.length + " characters)" : "MISSING - add it in Project Settings > Script Properties"));

  const timerTriggers = ScriptApp.getProjectTriggers().filter(function (t) { return t.getHandlerFunction() === "everyMinute"; });
  Logger.log("2. everyMinute trigger: " + (timerTriggers.length ? "installed" : "NOT installed - run setupStreamHook once"));

  const status = readPsnOnlineStatus_();
  Logger.log("3. PlayStation online status (from the last PSN sync): " + describePsnStatus_(status));
  const gapMinutes = psnGapMinutes_(status);
  Logger.log("4. Chosen gap: " + gapMinutes + " minutes");

  const lastCheck = Number(p.getProperty("PSN_LAST_CHECK") || 0);
  Logger.log("5. Timer's own last check: " + psnTimeText_(lastCheck));

  if (!token) { Logger.log("6. Last GitHub run: can't check without the token."); return; }
  try {
    const res = UrlFetchApp.fetch("https://api.github.com/repos/" + STREAM_HOOK.repo + "/actions/workflows/" + STREAM_HOOK.psnWorkflow + "/runs?per_page=5", {
      muteHttpExceptions: true,
      headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json" }
    });
    if (res.getResponseCode() !== 200) {
      Logger.log("6. GitHub refused the run list (" + res.getResponseCode() + "): " + res.getContentText().substring(0, 300));
      return;
    }
    const runs = JSON.parse(res.getContentText()).workflow_runs || [];
    if (!runs.length) { Logger.log("6. GitHub shows no runs of PSN Sync and Deploy."); return; }
    runs.forEach(function (r, i) {
      Logger.log((i === 0 ? "6. Last GitHub run: " : "   earlier run:    ") + psnTimeText_(Date.parse(r.created_at)) +
        " - started by " + r.event + " - " + (r.conclusion || r.status));
    });
    const age = Date.now() - Date.parse(runs[0].created_at);
    Logger.log("7. Next start: " + (age >= gapMinutes * 60000 ? "due now (within a minute)" : "in about " + Math.ceil((gapMinutes * 60000 - age) / 60000) + " min") +
      (timerTriggers.length ? "" : " - BUT the timer can't run until the everyMinute trigger is installed"));
  } catch (err) {
    Logger.log("6. GitHub check error: " + err);
  }
}

function isTwitchLive_(channel) {
  try {
    const res = UrlFetchApp.fetch("https://decapi.me/twitch/uptime/" + encodeURIComponent(channel), { muteHttpExceptions: true });
    const t = res.getContentText().toLowerCase();
    return res.getResponseCode() === 200 && t.indexOf("offline") === -1 && t.indexOf("error") === -1;
  } catch (err) {
    return false;
  }
}

// Trigger: every minute.
function wakeStreamSync() {
  const live = STREAM_HOOK.channels.some(isTwitchLive_);
  if (!live) return;
  try {
    UrlFetchApp.fetch(STREAM_HOOK.syncUrl + "/wake", { muteHttpExceptions: true });
  } catch (err) {
    Logger.log("Wake failed (service still starting?): " + err);
  }
}

// Called by ww-stream-sync: {"type":"youtube_title","secret":"...","title":"...","video_id":"...","tags":[...],"playing_with":["@Handle"]}
function doPost(e) {
  const out = function (s) { return ContentService.createTextOutput(s).setMimeType(ContentService.MimeType.TEXT); };
  let data;
  try { data = JSON.parse((e && e.postData && e.postData.contents) || "{}"); } catch (err) { return out("bad json"); }
  const secret = PropertiesService.getScriptProperties().getProperty("STREAM_HOOK_SECRET");
  if (!secret || data.secret !== secret) return out("denied");
  if (data.type === "youtube_title") return out(setYouTubeLive_(data));
  if (data.type === "youtube_chat") return out(postYouTubeChat_(String(data.text || "")));
  return out("unknown type");
}

function doGet() {
  return ContentService.createTextOutput("StreamHook running").setMimeType(ContentService.MimeType.TEXT);
}

// The live broadcast on this Google account's channel. "active" alone missed some
// streams started from streaming software, so all of mine are checked too.
function liveBroadcast_() {
  const active = YouTube.LiveBroadcasts.list("id,snippet,status", { broadcastStatus: "active", broadcastType: "all", maxResults: 5 });
  if (active && active.items && active.items.length) return active.items[0];
  const mine = YouTube.LiveBroadcasts.list("id,snippet,status", { mine: true, broadcastType: "all", maxResults: 25 });
  const live = ((mine && mine.items) || []).filter(function (b) { return b.status && /^(live|liveStarting|testing)$/.test(b.status.lifeCycleStatus); });
  return live[0] || null;
}

function playingWithLine_(handles) {
  const seen = {}, out = [];
  (handles || []).forEach(function (h) {
    let s = String(h || "").trim();
    if (!s) return;
    if (s.charAt(0) !== "@") s = "@" + s.replace(/^@/, "");
    const key = s.toLowerCase();
    if (seen[key]) return;
    seen[key] = true;
    out.push(s);
  });
  return out.length ? "Playing with: " + out.join(", ") : "";
}

// Keep the streamer's own description; add, replace, or remove only the Playing with: line.
function withPlayingWith_(description, handles) {
  const kept = String(description || "").replace(/[<>]/g, "").split(/\r?\n/).filter(function (line) {
    return !/^Playing with:/i.test(String(line || "").trim());
  });
  while (kept.length && !String(kept[kept.length - 1]).trim()) kept.pop();
  const line = playingWithLine_(handles);
  if (line) {
    if (kept.length) kept.push("");
    kept.push(line);
  }
  return kept.join("\n").substring(0, 5000);
}

function youtubeTagCost_(tag, first) {
  const t = String(tag || "");
  return (/\s/.test(t) ? t.length + 2 : t.length) + (first ? 0 : 1);
}

function cleanYouTubeTags_(list) {
  const seen = {}, out = [];
  let used = 0;
  const src = list || [];
  for (let i = 0; i < src.length; i++) {
    const v = String(src[i] || "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().substring(0, 100);
    if (!v) continue;
    if (v.length === 1 && v.charCodeAt(0) <= 255) continue;
    const key = v.toLowerCase();
    if (seen[key]) continue;
    const cost = youtubeTagCost_(v, out.length === 0);
    if (used + cost > 500) break;
    seen[key] = true;
    out.push(v);
    used += cost;
  }
  return out;
}

function sameTagList_(a, b) {
  const x = (a || []).map(function (t) { return String(t).toLowerCase(); }).join("|");
  const y = (b || []).map(function (t) { return String(t).toLowerCase(); }).join("|");
  return x === y;
}

// videoId comes from ww-stream-sync (the live video its chat reader found); without it the broadcast is looked up here.
// Applies title, and when sent, tags plus the Playing with: description line. categoryId and other snippet fields stay.
function setYouTubeLive_(data) {
  data = data || {};
  const title = String(data.title || "").replace(/[<>]/g, "").trim().substring(0, 100);   // YouTube refuses < and > in titles
  if (!title) return "empty title";
  let videoId = String(data.video_id || "");
  try {
    if (!videoId) {
      const b = liveBroadcast_();
      if (!b) return "no live YouTube broadcast on " + channelName_() + " (is this script on the Google account that owns the channel?)";
      videoId = b.id;
    }
    const vids = YouTube.Videos.list("id,snippet", { id: videoId });
    if (!vids.items || !vids.items.length) return "video " + videoId + " not found";
    const v = vids.items[0];
    const snippet = v.snippet || {};
    if (!snippet.categoryId) return "error: video snippet is missing categoryId";
    const nextTags = data.tags != null ? cleanYouTubeTags_(data.tags) : snippet.tags;
    const nextDesc = data.playing_with != null ? withPlayingWith_(snippet.description, data.playing_with) : snippet.description;
    const sameTitle = snippet.title === title;
    const sameTags = data.tags == null || sameTagList_(snippet.tags, nextTags);
    const sameDesc = data.playing_with == null || String(snippet.description || "") === String(nextDesc || "");
    if (sameTitle && sameTags && sameDesc) return "ok same";
    snippet.title = title;
    if (data.tags != null) snippet.tags = nextTags;
    if (data.playing_with != null) snippet.description = nextDesc;
    YouTube.Videos.update({ id: v.id, snippet: snippet }, "snippet");   // 50 quota units, only when something changed
    return "ok updated";
  } catch (err) {
    Logger.log("YouTube title error: " + err);
    return "error: " + err + (/forbidden|permission|403/i.test(String(err)) ? " - this script's Google account (" + channelName_() + ") can't edit that video; deploy it from the account that owns the channel" : "");
  }
}

function setYouTubeTitle_(title, videoId) {
  return setYouTubeLive_({ title: title, video_id: videoId });
}

function channelName_() {
  try { const c = YouTube.Channels.list("snippet", { mine: true }); return c.items && c.items.length ? c.items[0].snippet.title : "no channel"; }
  catch (err) { return "unknown channel"; }
}

// Called by ww-stream-sync: {"type":"youtube_chat","secret":"...","text":"..."}
// Posts one message in the live chat of the active broadcast.
function postYouTubeChat_(text) {
  text = String(text || "").trim().substring(0, 200);
  if (!text) return "empty message";
  try {
    const b = liveBroadcast_();
    if (!b) return "no live YouTube broadcast on " + channelName_();
    const chatId = b.snippet && b.snippet.liveChatId;
    if (!chatId) return "no live chat on the broadcast";
    YouTube.LiveChatMessages.insert({
      snippet: { liveChatId: chatId, type: "textMessageEvent", textMessageDetails: { messageText: text } }
    }, "snippet");
    return "ok updated";
  } catch (err) {
    Logger.log("YouTube chat error: " + err);
    return "error: " + err;
  }
}

// Run ONCE by hand.
function setupStreamHook() {
  const p = PropertiesService.getScriptProperties();
  let secret = p.getProperty("STREAM_HOOK_SECRET");
  if (!secret) {
    secret = Utilities.getUuid().replace(/-/g, "") + Utilities.getUuid().replace(/-/g, "");
    p.setProperty("STREAM_HOOK_SECRET", secret);
  }
  // Old copies of the Twitch token / Discord link are no longer used.
  ["LAST_STREAM_STATE", "LAST_STREAM_TITLE", "LAST_STREAM_GAME"].forEach(function (k) { p.deleteProperty(k); });

  ScriptApp.getProjectTriggers().forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger("everyMinute").timeBased().everyMinutes(1).create();

  Logger.log("youtube_hook_url    = " + (ScriptApp.getService().getUrl() || "(deploy the web app first, then run this again)"));
  Logger.log("youtube_hook_secret = " + secret);
  Logger.log("Copy both into Firebase user_secrets/<your email key>. Trigger everyMinute created.");
  Logger.log(p.getProperty("GITHUB_ACTIONS_TOKEN") ? "GitHub token found: PlayStation sync will start every " + STREAM_HOOK.psnOnlineEveryMinutes + " minutes while someone is online, every " + STREAM_HOOK.psnEveryMinutes + " minutes while nobody is." : "No GITHUB_ACTIONS_TOKEN yet: add it (step 5) to turn on the PlayStation sync timer.");
}

// Optional: run by hand while live to test the YouTube side.
function testYouTubeTitle() {
  Logger.log("Script channel: " + channelName_());
  Logger.log(setYouTubeLive_({ title: "Test title from StreamHook", video_id: "", tags: ["StreamHook", "test"], playing_with: [] }));
}

// Optional: run by hand while live to check the chat announcement.
function testYouTubeChat() {
  Logger.log(postYouTubeChat_("Test message from StreamHook"));
}
