function sanitizeName(value) {
  return value.replace(/[^a-z0-9-_]/gi, "_").slice(0, 80);
}

const jobState = {
  running: false,
  paused: false,
  tabId: null,
  chatLabel: "",
  statusText: "Idle",
  error: null,
  activity: [],
  scan: {
    percent: 0,
    foundCount: 0,
    detectedCount: 0,
    pass: 0,
    maxPasses: 0,
    phase: "idle",
    _lastFound: 0,
    _lastStall: 0
  },
  download: {
    percent: 0,
    completed: 0,
    total: 0,
    started: 0,
    skipped: 0,
    failed: 0
  },
  result: null
};

// Activity entry prefixes used for color-coding in the popup:
// "→ " scroll/progress  "◎ " found  "⚠ " warning  "✓ " success  "✕ " error/cancel  "⏸ " pause  "▶ " resume
function pushActivity(text) {
  const stamp = new Date().toLocaleTimeString();
  jobState.activity = [`${stamp} · ${text}`, ...jobState.activity].slice(0, 20);
}

function broadcastJobState() {
  chrome.runtime.sendMessage({
    type: "JOB_UPDATE",
    job: jobState
  }).catch(() => {
    // Popup may be closed. Ignore when no listeners are active.
  });
}

function setJobStatus(statusText, error = null) {
  jobState.statusText = statusText;
  jobState.error = error;
  broadcastJobState();
}

function sanitizeFolderPath(value) {
  const normalized = String(value || "instagram-reels")
    .replace(/\\/g, "/")
    .replace(/\.{2,}/g, "")
    .replace(/\/+/g, "/")
    .replace(/^\/+|\/+$/g, "");

  const safe = normalized
    .split("/")
    .map((part) => sanitizeName(part))
    .filter(Boolean)
    .join("/");

  return safe || "instagram-reels";
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

function buildSessionFolder(baseFolder, modeTag) {
  const now = new Date();
  const stamp = [
    now.getFullYear(),
    pad2(now.getMonth() + 1),
    pad2(now.getDate())
  ].join("") + "_" + [
    pad2(now.getHours()),
    pad2(now.getMinutes()),
    pad2(now.getSeconds())
  ].join("");

  const modePrefix = modeTag === "normal-reels" ? "normal" : "dm";
  return `${baseFolder}/${modePrefix}_session_${stamp}`;
}

async function sendMessageToTab(tabId, message) {
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch (error) {
    const text = error?.message || String(error);
    const missingReceiver =
      text.includes("Receiving end does not exist") ||
      text.includes("Could not establish connection");

    if (!missingReceiver) {
      throw error;
    }

    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["src/content.js"]
    });

    await new Promise((resolve) => setTimeout(resolve, 120));
    return chrome.tabs.sendMessage(tabId, message);
  }
}

function reelIdFromUrl(url) {
  const clipMatch = url.match(/^igdm:\/\/clip\/(.+)$/i);
  if (clipMatch?.[1]) {
    return `clip_${sanitizeName(clipMatch[1])}`;
  }

  const match = url.match(/\/(?:reel|p|tv)\/([^/?#]+)/i);
  return match ? match[1] : `reel_${Date.now()}`;
}

function decodeBase64Text(text) {
  try {
    return atob(text);
  } catch {
    return null;
  }
}

function mediaIdFromIgCacheKey(cacheKey) {
  const firstPart = String(cacheKey || "").split(".")[0];
  if (!firstPart) {
    return null;
  }

  const decoded = decodeBase64Text(firstPart);
  if (!decoded) {
    return null;
  }

  const match = decoded.match(/^(\d+)/);
  return match ? match[1] : null;
}

async function fetchWithCredentials(url) {
  const response = await fetch(url, {
    credentials: "include"
  });

  if (!response.ok) {
    throw new Error(`Failed to fetch reel page (${response.status}).`);
  }

  return response.text();
}

async function fetchJsonWithCredentials(url) {
  const response = await fetch(url, {
    credentials: "include",
    headers: {
      "x-requested-with": "XMLHttpRequest",
      "x-ig-app-id": "936619743392459"
    }
  });

  if (!response.ok) {
    throw new Error(`Failed API request (${response.status}).`);
  }

  return response.json();
}

function extractVideoUrlFromHtml(html) {
  const ogVideo = html.match(/<meta property="og:video" content="([^"]+)"/i);
  if (ogVideo?.[1]) {
    return ogVideo[1].replace(/&amp;/g, "&");
  }

  const contentUrl = html.match(/"contentUrl":"(https:[^"]+\.mp4[^"]*)"/i);
  if (contentUrl?.[1]) {
    return contentUrl[1]
      .replace(/\\u0026/g, "&")
      .replace(/\\\//g, "/");
  }

  const jsonVideo = html.match(/"video_url":"(https:[^\"]+)"/i);
  if (jsonVideo?.[1]) {
    return jsonVideo[1]
      .replace(/\\u0026/g, "&")
      .replace(/\\\//g, "/");
  }

  return null;
}

function shortcodeFromReelUrl(reelUrl) {
  const match = String(reelUrl || "").match(/\/(?:reel|reels|share\/reel)\/([^/?#]+)/i);
  return match?.[1] || null;
}

function mediaIdFromShortcode(shortcode) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const value = String(shortcode || "").trim();
  if (!value) {
    return null;
  }

  let total = 0n;
  for (const ch of value) {
    const idx = alphabet.indexOf(ch);
    if (idx < 0) {
      return null;
    }
    total = (total * 64n) + BigInt(idx);
  }

  const result = total.toString(10);
  return result && result !== "0" ? result : null;
}

function parseLooseJson(text) {
  if (!text) {
    return null;
  }

  const cleaned = String(text).replace(/^\s*for\s*\(;;\);\s*/, "").trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
}

function extractVideoUrlFromJsonPayload(payload) {
  const graphVideo = payload?.graphql?.shortcode_media?.video_url;
  if (graphVideo) {
    return graphVideo;
  }

  const item = Array.isArray(payload?.items) ? payload.items[0] : null;
  const candidate =
    item?.video_versions?.[0]?.url ||
    item?.video_url ||
    item?.clips_metadata?.original_sound_info?.progressive_download_url;

  return candidate || null;
}

function extractTitleFromJsonPayload(payload) {
  const graphCaption =
    payload?.graphql?.shortcode_media?.edge_media_to_caption?.edges?.[0]?.node?.text || "";
  if (graphCaption) {
    return graphCaption;
  }

  const item = Array.isArray(payload?.items) ? payload.items[0] : null;
  return item?.caption?.text || item?.user?.username || item?.user?.full_name || null;
}

async function resolveReelFromShortcode(shortcode) {
  if (!shortcode) {
    return null;
  }

  const jsonUrl = `https://www.instagram.com/reel/${shortcode}/?__a=1&__d=dis`;
  try {
    const jsonText = await fetchWithCredentials(jsonUrl);
    const payload = parseLooseJson(jsonText);
    const videoUrl = extractVideoUrlFromJsonPayload(payload);
    if (!videoUrl) {
      return null;
    }

    return {
      videoUrl,
      title: extractTitleFromJsonPayload(payload)
    };
  } catch {
    return null;
  }
}

async function resolveReelViaMediaInfoFromShortcode(shortcode) {
  const mediaId = mediaIdFromShortcode(shortcode);
  if (!mediaId) {
    return null;
  }

  try {
    const info = await fetchJsonWithCredentials(`https://www.instagram.com/api/v1/media/${mediaId}/info/`);
    const item = Array.isArray(info?.items) ? info.items[0] : null;
    const videoUrl =
      item?.video_versions?.[0]?.url ||
      item?.video_url ||
      item?.clips_metadata?.original_sound_info?.progressive_download_url;

    if (!videoUrl) {
      return null;
    }

    const title = item?.caption?.text || item?.user?.username || item?.user?.full_name || null;
    return {
      videoUrl,
      title
    };
  } catch {
    return null;
  }
}

function extractReelTitleFromHtml(html) {
  const ogTitle = html.match(/<meta property="og:title" content="([^"]+)"/i);
  if (ogTitle?.[1]) {
    return ogTitle[1].replace(/&amp;/g, "&").trim();
  }

  const titleTag = html.match(/<title>([^<]+)<\/title>/i);
  if (titleTag?.[1]) {
    return titleTag[1].replace(/\s*\|\s*Instagram\s*$/i, "").trim();
  }

  return null;
}

async function resolveReelVideoUrl(reelUrl) {
  const clipMatch = String(reelUrl || "").match(/^igdm:\/\/clip\/(.+)$/i);
  if (clipMatch?.[1]) {
    const mediaId = mediaIdFromIgCacheKey(clipMatch[1]);
    if (!mediaId) {
      throw new Error("Could not decode reel media ID from chat clip card.");
    }

    const info = await fetchJsonWithCredentials(`https://www.instagram.com/api/v1/media/${mediaId}/info/`);
    const item = Array.isArray(info?.items) ? info.items[0] : null;
    const candidate =
      item?.video_versions?.[0]?.url ||
      item?.video_url ||
      item?.clips_metadata?.original_sound_info?.progressive_download_url;

    const captionText = item?.caption?.text || "";
    const ownerName = item?.user?.username || item?.user?.full_name || "";
    const rawTitle = (captionText || ownerName || "").trim();

    if (!candidate) {
      throw new Error("Could not resolve clip media to downloadable video URL.");
    }

    return {
      videoUrl: candidate,
      title: rawTitle || null
    };
  }

  const html = await fetchWithCredentials(reelUrl);
  let videoUrl = extractVideoUrlFromHtml(html);
  const reelTitle = extractReelTitleFromHtml(html);

  if (!videoUrl) {
    const shortcode = shortcodeFromReelUrl(reelUrl);
    const fromApi = await resolveReelViaMediaInfoFromShortcode(shortcode);
    if (fromApi?.videoUrl) {
      return {
        videoUrl: fromApi.videoUrl,
        title: fromApi.title || reelTitle || null
      };
    }

    const fromJson = await resolveReelFromShortcode(shortcode);
    if (fromJson?.videoUrl) {
      return {
        videoUrl: fromJson.videoUrl,
        title: fromJson.title || reelTitle || null
      };
    }
  }

  if (!videoUrl) {
    throw new Error("Could not extract video URL. Reel may be unavailable.");
  }

  return {
    videoUrl,
    title: reelTitle
  };
}

async function startDownload(videoUrl, filename, saveAs = false) {
  await chrome.downloads.download({
    url: videoUrl,
    filename,
    saveAs,
    conflictAction: "uniquify"
  });
}

function emitDownloadProgress(payload) {
  jobState.download.percent = payload.percent || 0;
  jobState.download.completed = payload.completed || 0;
  jobState.download.total = payload.total || 0;
  jobState.download.started = payload.started || 0;
  jobState.download.skipped = payload.skipped || 0;
  jobState.download.failed = payload.failed || 0;

  pushActivity(
    `Downloads ${jobState.download.completed}/${jobState.download.total} | ok ${jobState.download.started} | fail ${jobState.download.failed}`
  );
  broadcastJobState();

  chrome.runtime.sendMessage({
    type: "DOWNLOAD_PROGRESS",
    ...payload
  }).catch(() => {
    // Popup may be closed. Ignore when no listeners are active.
  });
}

let activeDownloadController = null;

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function createDownloadController(folder, saveAs) {
  return {
    folder,
    saveAs,
    queue: [],
    seen: new Set(),
    processing: false,
    cancelled: false,
    discoveredTotal: 0,
    completed: 0,
    started: 0,
    skipped: 0,
    failed: 0
  };
}

function emitControllerProgress(controller) {
  const total = controller.discoveredTotal;
  const completed = controller.completed;
  emitDownloadProgress({
    percent: total > 0 ? (completed / total) * 100 : 0,
    completed,
    total,
    started: controller.started,
    skipped: controller.skipped,
    failed: controller.failed
  });
}

function enqueueReelsForDownload(controller, reels) {
  const list = Array.isArray(reels) ? reels : [];
  let added = 0;

  for (const item of list) {
    const url = item?.reelUrl;
    if (!url || controller.seen.has(url)) {
      continue;
    }

    controller.seen.add(url);
    controller.queue.push(item);
    controller.discoveredTotal += 1;
    added += 1;
  }

  if (added > 0) {
    emitControllerProgress(controller);
  }

  return added;
}

async function processDownloadQueue(controller) {
  if (!controller || controller.processing) {
    return;
  }

  controller.processing = true;
  try {
    while (controller.queue.length > 0) {
      if (controller.cancelled) {
        break;
      }

      const item = controller.queue.shift();
      try {
        if (!item?.reelUrl) {
          controller.skipped += 1;
        } else {
          const resolved = await resolveReelVideoUrl(item.reelUrl);
          const videoUrl = resolved?.videoUrl;
          if (!videoUrl) {
            throw new Error("No downloadable video URL found.");
          }

          const reelId = sanitizeName(reelIdFromUrl(item.reelUrl));
          const rawTitle = String(item?.reelTitle || resolved?.title || "").trim();
          const titleStem = sanitizeName(rawTitle).replace(/^_+|_+$/g, "").slice(0, 52);
          const stamp = sanitizeName(item.messageTime || new Date().toISOString());
          const suffix = titleStem || reelId;
          const filename = `${controller.folder}/${stamp}_${suffix}.mp4`;
          await startDownload(videoUrl, filename, controller.saveAs);
          controller.started += 1;
        }
      } catch (error) {
        controller.failed += 1;
        if (controller.failed <= 6) {
          const reason = error?.message || String(error);
          const shortUrl = String(item?.reelUrl || "").replace(/^https?:\/\/www\.instagram\.com\//i, "");
          pushActivity(`⚠ Download failed (${shortUrl || "unknown"}): ${reason}`);
        }
      }

      controller.completed += 1;
      emitControllerProgress(controller);
    }
  } finally {
    controller.processing = false;
  }
}

function startNewJobSnapshot() {
  jobState.running = true;
  jobState.paused = false;
  jobState.tabId = null;
  jobState.chatLabel = "";
  jobState.error = null;
  jobState.result = null;
  jobState.activity = [];
  jobState.scan = {
    percent: 0,
    foundCount: 0,
    detectedCount: 0,
    pass: 0,
    maxPasses: 0,
    phase: "idle",
    _lastFound: 0,
    _lastStall: 0
  };
  jobState.download = {
    percent: 0,
    completed: 0,
    total: 0,
    started: 0,
    skipped: 0,
    failed: 0
  };
}

async function runJob(params) {
  const {
    tabId,
    mode,
    startIso,
    endIso,
    targetCount,
    maxScrollPasses,
    scrollSpeed,
    folderName,
    saveAs
  } = params;

  const isNormalReelsMode = mode === "normal-reels";

  startNewJobSnapshot();
  jobState.tabId = tabId;
  setJobStatus(isNormalReelsMode ? "Scanning reels feed..." : "Scanning messages...");
  pushActivity("Job started.");
  broadcastJobState();

  const folder = sanitizeFolderPath(folderName);
  const sessionFolder = buildSessionFolder(folder, mode);
  const askSaveAs = Boolean(saveAs);
  const controller = createDownloadController(sessionFolder, askSaveAs);
  activeDownloadController = controller;
  emitControllerProgress(controller);
  pushActivity(`Session folder: Downloads/${sessionFolder}`);

  try {
    const collectResult = await sendMessageToTab(
      tabId,
      isNormalReelsMode
        ? {
            type: "COLLECT_NORMAL_REELS",
            targetCount,
            maxScrollPasses,
            scrollSpeed
          }
        : {
            type: "COLLECT_REELS",
            startIso,
            endIso,
            maxScrollPasses
          }
    );

    if (!collectResult?.ok) {
      throw new Error(collectResult?.error || "Failed to scan messages.");
    }

    const reels = Array.isArray(collectResult.reels) ? collectResult.reels : [];

    if (collectResult.cancelled || controller.cancelled) {
      jobState.running = false;
      jobState.paused = false;
      controller.cancelled = true;
      controller.queue.length = 0;
      pushActivity(`✕ Cancelled – ${controller.completed} reel${controller.completed !== 1 ? "s" : ""} processed before stop.`);
      setJobStatus(`Cancelled. ${controller.completed} reel${controller.completed !== 1 ? "s" : ""} processed before stopping.`);
      broadcastJobState();
      activeDownloadController = null;
      return;
    }

    if (collectResult.chatLabel) {
      jobState.chatLabel = collectResult.chatLabel;
    }
    jobState.scan.percent = 100;
    jobState.scan.foundCount = reels.length;
    jobState.scan.detectedCount = Number(collectResult?.diagnostics?.totalReelLinksSeen || reels.length || 0);
    pushActivity(
      isNormalReelsMode
        ? `Scan complete in reels view. Queued ${reels.length} reel${reels.length !== 1 ? "s" : ""}.`
        : `Scan complete in ${jobState.chatLabel || "chat"}. Found ${reels.length} reels.`
    );
    broadcastJobState();

    const usedUnknownFallback = Boolean(collectResult?.diagnostics?.unknownFallbackUsed);
    const usedOutOfRangeFallback = Boolean(collectResult?.diagnostics?.outOfRangeFallbackUsed);
    if (!isNormalReelsMode && usedOutOfRangeFallback) {
      const count = Number(collectResult?.diagnostics?.outOfRangeFallbackCount || reels.length || 0);
      pushActivity(`No reels in selected dates; using ${count} detected reels outside range.`);
      setJobStatus(
        `No reels matched selected dates in ${jobState.chatLabel || "this chat"}. Continuing with ${count} detected reels outside range.`
      );
    }

    if (!isNormalReelsMode && usedUnknownFallback) {
      pushActivity("Timestamps missing for reel messages; using fallback links.");
      setJobStatus(
        `Timestamps missing in ${jobState.chatLabel || "this chat"}. Continuing with ${reels.length} reel links.`
      );
    }

    const queuedAtEnd = enqueueReelsForDownload(controller, reels);
    if (queuedAtEnd > 0) {
      pushActivity(`◎ Queued ${queuedAtEnd} additional reel${queuedAtEnd !== 1 ? "s" : ""} from final scan snapshot.`);
    }

    await processDownloadQueue(controller);

    while (controller.processing || controller.queue.length > 0) {
      if (controller.cancelled) {
        break;
      }
      await wait(120);
      await processDownloadQueue(controller);
    }

    if (controller.cancelled) {
      jobState.running = false;
      jobState.paused = false;
      pushActivity(`✕ Cancelled – ${controller.completed} reel${controller.completed !== 1 ? "s" : ""} processed before stop.`);
      setJobStatus(`Cancelled. ${controller.completed} reel${controller.completed !== 1 ? "s" : ""} processed before stopping.`);
      broadcastJobState();
      activeDownloadController = null;
      return;
    }

    if (controller.discoveredTotal === 0 && reels.length === 0) {
      jobState.running = false;
      if (isNormalReelsMode) {
        setJobStatus("No reel links were detected in the current reels view.");
        pushActivity("Open a reel page and try again.");
      } else {
        const d = collectResult.diagnostics || {};
        setJobStatus(
          `No reels matched date range in ${jobState.chatLabel || "this chat"}. Seen: ${d.totalReelLinksSeen || 0}, in range: ${d.reelLinksInRange || 0}, missing timestamp: ${d.reelLinksWithoutTimestamp || 0}.`
        );
        pushActivity("Try widening the date range if older messages were not meant to be excluded.");
      }
      activeDownloadController = null;
      return;
    }

    jobState.running = false;
    jobState.result = {
      started: controller.started,
      skipped: controller.skipped,
      failed: controller.failed,
      folder: sessionFolder
    };
    setJobStatus(
      `Done. Started ${controller.started}, skipped ${controller.skipped}, failed ${controller.failed}. Saved in Downloads/${sessionFolder}.`
    );
    pushActivity("Job completed.");
    broadcastJobState();
    activeDownloadController = null;
  } catch (error) {
    jobState.running = false;
    setJobStatus(error.message || String(error), error.message || String(error));
    pushActivity("Job failed.");
    broadcastJobState();
    activeDownloadController = null;
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === "GET_JOB_STATUS") {
    sendResponse({ ok: true, job: jobState });
    return;
  }

  if (msg.type === "PAUSE_JOB" || msg.type === "RESUME_JOB") {
    const nowPaused = msg.type === "PAUSE_JOB";
    jobState.paused = nowPaused;
    pushActivity(nowPaused ? "⏸ Scan paused." : "▶ Scan resumed.");
    setJobStatus(nowPaused ? "Paused." : "Resumed scanning...");
    if (jobState.tabId) {
      chrome.tabs.sendMessage(jobState.tabId, {
        type: "SCAN_CONTROL",
        paused: nowPaused,
        cancelled: false
      }).catch(() => {});
    }
    sendResponse?.({ ok: true });
    return;
  }

  if (msg.type === "CANCEL_JOB") {
    jobState.paused = false;
    pushActivity("✕ Cancel requested.");
    setJobStatus("Cancelling...");
    if (activeDownloadController) {
      activeDownloadController.cancelled = true;
      activeDownloadController.queue.length = 0;
    }
    if (jobState.tabId) {
      chrome.tabs.sendMessage(jobState.tabId, {
        type: "SCAN_CONTROL",
        paused: false,
        cancelled: true
      }).catch(() => {});
    }
    sendResponse?.({ ok: true });
    return;
  }

  if (msg.type === "SCAN_REELS_BATCH") {
    if (!jobState.running || !activeDownloadController) {
      sendResponse?.({ ok: false, ignored: true });
      return;
    }

    const added = enqueueReelsForDownload(activeDownloadController, msg.reels);
    if (added > 0) {
      const pass = Number.isFinite(msg.pass) ? msg.pass + 1 : null;
      pushActivity(
        pass
          ? `◎ Queued ${added} reel${added !== 1 ? "s" : ""} from pass ${pass}.`
          : `◎ Queued ${added} new reel${added !== 1 ? "s" : ""}.`
      );
      setJobStatus(`Scanning and downloading... ${activeDownloadController.discoveredTotal} queued so far.`);
      processDownloadQueue(activeDownloadController).catch(() => {});
    }

    sendResponse?.({ ok: true, added });
    return;
  }

  if (msg.type === "SCAN_PROGRESS") {
    if (msg.chatLabel) {
      jobState.chatLabel = msg.chatLabel;
    }
    jobState.scan.percent = msg.percent || 0;
    jobState.scan.foundCount = msg.foundCount || 0;
    jobState.scan.detectedCount = msg.detectedCount || 0;
    jobState.scan.pass = Number.isFinite(msg.pass) ? msg.pass : jobState.scan.pass;
    jobState.scan.maxPasses = Number.isFinite(msg.maxPasses) ? msg.maxPasses : jobState.scan.maxPasses;
    jobState.scan.phase = msg.phase || jobState.scan.phase;
    if (msg.status) {
      jobState.statusText = msg.status;
    }

    // Build rich per-pass activity entries from the canonical after-scroll snapshot.
    if (msg.phase === "after-scroll" && msg.newContent) {
      const oldest = msg.oldestDate ? ` · oldest: ${msg.oldestDate}` : "";
      pushActivity(`→ Pass ${(msg.pass || 0) + 1} – loaded messages${oldest}`);
      jobState.scan._lastStall = 0;
    } else if (msg.phase === "after-scroll" && msg.stallCount > 0 && msg.stallCount !== jobState.scan._lastStall) {
      pushActivity(`⚠ Stall ${msg.stallCount}/${msg.maxStalls || 5} at pass ${(msg.pass || 0) + 1}`);
      jobState.scan._lastStall = msg.stallCount;
    } else if (msg.phase === "after-scroll" && msg.foundCount > (jobState.scan._lastFound || 0)) {
      pushActivity(`◎ ${msg.foundCount} reel${msg.foundCount !== 1 ? "s" : ""} matched so far`);
      jobState.scan._lastFound = msg.foundCount;
    }

    broadcastJobState();
    return;
  }

  if (msg.type !== "START_JOB") {
    return;
  }

  if (jobState.running) {
    sendResponse({ ok: false, error: "A job is already running." });
    return;
  }

  sendResponse({ ok: true });
  runJob(msg);

});
