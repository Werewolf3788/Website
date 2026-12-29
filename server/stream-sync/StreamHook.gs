// StreamHook.gs  -  replaces Code.gs in the "Youtube Chat to Twitch" Apps Script project.
//
// That project already has the YouTube service turned on and is already deployed
// as a web app, so it is the easiest place for these jobs:
//   1. wakeStreamSync()  every minute: if a channel below is live on Twitch, visit
//      the ww-stream-sync Render service so it wakes up / stays awake.
//   2. doPost()          ww-stream-sync sends the new title, tags and squad
//      @handles here; this updates the live YouTube broadcast/video on this
//      Google account (title, tags, and the "Playing with:" description line)
//      without wiping category or the streamer's own description. It also sends
//      the title as a chat announcement, which is posted in the live chat.
//   3. runPsnSyncOnTime() starts the "PSN Sync and Deploy" GitHub workflow every 60
//      minutes. GitHub's own cron for it only fires every few hours when GitHub is busy.
//      It skips a start if the workflow already ran in the last 60 minutes (a push,
//      the Run button, or the cron), so PlayStation is never asked more often than that.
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
//   5. For the hourly PlayStation sync: make a GitHub fine-grained token that can ONLY
//      reach Werewolf3788/Website with "Actions: Read and write" (github.com > Settings >
//      Developer settings > Fine-grained tokens). Project Settings > Script Properties >
//      add GITHUB_ACTIONS_TOKEN = that token. (It has to live here: this script needs it
//      to sign in before it could read anything from Firebase.)

const STREAM_HOOK = {
  syncUrl: "https://ww-stream-sync.onrender.com",
  channels: ["werewolf3788"],         // Twitch channels whose going live should wake the service
  repo: "Werewolf3788/Website",
  psnWorkflow: "psn.yml",
  psnEveryMinutes: 60
};

// Trigger: every minute. One trigger runs both timers.
function everyMinute() {
  wakeStreamSync();
  runPsnSyncOnTime();
}

function runPsnSyncOnTime() {
  const token = PropertiesService.getScriptProperties().getProperty("GITHUB_ACTIONS_TOKEN");
  if (!token) return;
  const p = PropertiesService.getScriptProperties();
  const now = Date.now();
  const gap = STREAM_HOOK.psnEveryMinutes * 60000;
  // cheap local check first so GitHub is only asked about once an hour
  if (now - Number(p.getProperty("PSN_LAST_CHECK") || 0) < gap) return;
  const gh = function (method, path, body) {
    return UrlFetchApp.fetch("https://api.github.com/repos/" + STREAM_HOOK.repo + path, {
      method: method, muteHttpExceptions: true, contentType: "application/json",
      headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json" },
      payload: body ? JSON.stringify(body) : undefined
    });
  };
  try {
    const runs = JSON.parse(gh("get", "/actions/workflows/" + STREAM_HOOK.psnWorkflow + "/runs?per_page=1").getContentText());
    const latest = runs.workflow_runs && runs.workflow_runs[0];
    const lastStart = latest ? Date.parse(latest.created_at) : 0;
    if (now - lastStart < gap) {                       // it already ran recently - wait out the rest
      p.setProperty("PSN_LAST_CHECK", String(lastStart));
      return;
    }
    const res = gh("post", "/actions/workflows/" + STREAM_HOOK.psnWorkflow + "/dispatches", { ref: "main", inputs: { mode: "scheduled" } });
    if (res.getResponseCode() !== 204) Logger.log("PSN sync start failed (" + res.getResponseCode() + "): " + res.getContentText());
    p.setProperty("PSN_LAST_CHECK", String(now));
  } catch (err) {
    Logger.log("PSN sync timer error: " + err);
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

// Called by ww-stream-sync: {"type":"youtube_title","secret":"...","title":"...","tags":[...],"playing_with":["@Handle"]}
function doPost(e) {
  const out = function (s) { return ContentService.createTextOutput(s).setMimeType(ContentService.MimeType.TEXT); };
  let data;
  try { data = JSON.parse((e && e.postData && e.postData.contents) || "{}"); } catch (err) { return out("bad json"); }
  const secret = PropertiesService.getScriptProperties().getProperty("STREAM_HOOK_SECRET");
  if (!secret || data.secret !== secret) return out("denied");
  if (data.type === "youtube_title") return out(setYouTubeMeta_(data));
  if (data.type === "youtube_chat") return out(postYouTubeChat_(String(data.text || "")));
  return out("unknown type");
}

function doGet() {
  return ContentService.createTextOutput("StreamHook running").setMimeType(ContentService.MimeType.TEXT);
}

function ytHandle_(raw) {
  var s = String(raw || "").trim();
  if (!s) return "";
  s = s.replace(/^https?:\/\/(www\.)?youtube\.com\//i, "").replace(/^(channel|c|user)\//i, "");
  s = s.replace(/^@/, "").split(/[\/?#]/)[0];
  return /^[\w.-]{3,30}$/.test(s) ? "@" + s : "";
}

function withPlayingWith_(description, handles) {
  var list = [];
  var seen = {};
  (handles || []).forEach(function (h) {
    var v = ytHandle_(h);
    if (v && !seen[v.toLowerCase()]) { seen[v.toLowerCase()] = true; list.push(v); }
  });
  var line = list.length ? "Playing with: " + list.join(", ") : "";
  var desc = String(description || "").replace(/\r\n/g, "\n");
  var re = /^Playing with:.*$/m;
  if (re.test(desc)) {
    desc = line ? desc.replace(re, line) : desc.replace(re, "").replace(/\n{3,}/g, "\n\n");
  } else if (line) {
    desc = desc.replace(/\s+$/, "") ? desc.replace(/\s+$/, "") + "\n\n" + line : line;
  }
  if (desc.length > 5000) desc = desc.substring(0, 4999) + "\u2026";
  return desc.replace(/^\s+|\s+$/g, "");
}

function sameTags_(a, b) {
  var x = (a || []).map(function (t) { return String(t).toLowerCase(); }).sort().join("|");
  var y = (b || []).map(function (t) { return String(t).toLowerCase(); }).sort().join("|");
  return x === y;
}

function clipTags_(tags) {
  var out = [], used = 0, seen = {};
  (tags || []).forEach(function (t) {
    var v = String(t || "").replace(/[<>]/g, "").trim().substring(0, 100);
    if (!v) return;
    var k = v.toLowerCase();
    if (seen[k]) return;
    var extra = (out.length ? 1 : 0) + v.length + (/\s/.test(v) ? 2 : 0);
    if (used + extra > 500) return;
    seen[k] = true;
    out.push(v);
    used += extra;
  });
  return out;
}

function setYouTubeMeta_(data) {
  var title = String((data && data.title) || "").trim().substring(0, 100);
  var tags = Array.isArray(data && data.tags) ? clipTags_(data.tags) : null;
  var playing = Array.isArray(data && data.playing_with) ? data.playing_with : null;
  if (!title && !tags && !playing) return "empty title";
  try {
    const list = YouTube.LiveBroadcasts.list("id,snippet", { broadcastStatus: "active", broadcastType: "all", maxResults: 5 });
    const items = (list && list.items) || [];
    if (!items.length) return "no active YouTube broadcast";
    const broadcast = items[0];
    const vids = YouTube.Videos.list("id,snippet", { id: broadcast.id });
    if (!vids.items || !vids.items.length) return "broadcast video not found";
    const v = vids.items[0];
    const sn = v.snippet || {};
    var changed = false;
    if (title && sn.title !== title) { sn.title = title; changed = true; }
    if (tags && !sameTags_(sn.tags, tags)) { sn.tags = tags; changed = true; }
    if (playing) {
      var nextDesc = withPlayingWith_(sn.description || "", playing);
      if (nextDesc !== String(sn.description || "")) { sn.description = nextDesc; changed = true; }
    }
    if (!sn.categoryId) sn.categoryId = "20";   // Gaming; keep whatever the video already has
    if (!changed) return "ok same";
    v.snippet = sn;
    YouTube.Videos.update({ id: v.id, snippet: sn }, "snippet");   // 50 quota units, only when something changed
    try {
      if (title && broadcast.snippet && broadcast.snippet.scheduledStartTime) {
        YouTube.LiveBroadcasts.update({
          id: broadcast.id,
          snippet: { title: title, scheduledStartTime: broadcast.snippet.scheduledStartTime, description: sn.description }
        }, "snippet");
      }
    } catch (broadcastErr) {
      Logger.log("YouTube broadcast title error: " + broadcastErr);
    }
    return "ok updated";
  } catch (err) {
    Logger.log("YouTube title error: " + err);
    return "error: " + err;
  }
}

function setYouTubeTitle_(title) {
  return setYouTubeMeta_({ title: title });
}

// Called by ww-stream-sync: {"type":"youtube_chat","secret":"...","text":"..."}
// Posts one message in the live chat of the active broadcast.
function postYouTubeChat_(text) {
  text = String(text || "").trim().substring(0, 200);
  if (!text) return "empty message";
  try {
    const list = YouTube.LiveBroadcasts.list("id,snippet", { broadcastStatus: "active", broadcastType: "all", maxResults: 5 });
    const items = (list && list.items) || [];
    if (!items.length) return "no active YouTube broadcast";
    const chatId = items[0].snippet && items[0].snippet.liveChatId;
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
  Logger.log(p.getProperty("GITHUB_ACTIONS_TOKEN") ? "GitHub token found: PlayStation sync will start every " + STREAM_HOOK.psnEveryMinutes + " minutes." : "No GITHUB_ACTIONS_TOKEN yet: add it (step 5) to turn on the hourly PlayStation sync.");
}

// Optional: run by hand while live to test the YouTube side.
function testYouTubeTitle() {
  Logger.log(setYouTubeMeta_({ title: "Test title from StreamHook", tags: ["Test"], playing_with: [] }));
}

// Optional: run by hand while live to check the chat announcement.
function testYouTubeChat() {
  Logger.log(postYouTubeChat_("Test message from StreamHook"));
}
