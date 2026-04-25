const runBtn = document.getElementById("runBtn");
const debugBtn = document.getElementById("debugBtn");
const pauseBtn = document.getElementById("pauseBtn");
const cancelBtn = document.getElementById("cancelBtn");
const jobControls = document.getElementById("jobControls");
const downloadModeSelect = document.getElementById("downloadMode");
const dateRangeGroup = document.getElementById("dateRangeGroup");
const reelsCountGroup = document.getElementById("reelsCountGroup");
const reelsCountInput = document.getElementById("reelsCount");
const maxScrollPassesInput = document.getElementById("maxScrollPasses");
const speedSelect = document.getElementById("speedSelect");
const modeHint = document.getElementById("modeHint");
const startDateInput = document.getElementById("startDate");
const endDateInput = document.getElementById("endDate");
const downloadFolderInput = document.getElementById("downloadFolder");
const askWhereToSaveInput = document.getElementById("askWhereToSave");
const openLocationBtn = document.getElementById("openLocationBtn");
const selectLocationBtn = document.getElementById("selectLocationBtn");
const statusText = document.getElementById("statusText");
const scanProgressLabel = document.getElementById("scanProgressLabel");
const scanProgressFill = document.getElementById("scanProgressFill");
const downloadProgressLabel = document.getElementById("downloadProgressLabel");
const downloadProgressFill = document.getElementById("downloadProgressFill");
const activityList = document.getElementById("activityList");
const activityEmpty = document.getElementById("activityEmpty");

const MAX_ACTIVITY_ROWS = 20;
let lastRenderedActivity = [];

function setStatus(text, isError = false) {
  statusText.textContent = text;
  statusText.classList.toggle("error", isError);
}

function toPercent(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return 0;
  }

  return Math.max(0, Math.min(100, Math.round(num)));
}

function setScanProgress(percent, label) {
  const value = toPercent(percent);
  scanProgressFill.style.width = `${value}%`;
  scanProgressLabel.textContent = label || `${value}%`;
}

function setDownloadProgress(percent, label) {
  const value = toPercent(percent);
  downloadProgressFill.style.width = `${value}%`;
  downloadProgressLabel.textContent = label || `${value}%`;
}

function addActivity(message) {
  const item = document.createElement("li");
  item.textContent = message;
  activityList.prepend(item);

  while (activityList.children.length > MAX_ACTIVITY_ROWS) {
    activityList.removeChild(activityList.lastChild);
  }
}

function toIsoStart(dateValue) {
  return `${dateValue}T00:00:00.000Z`;
}

function toIsoEnd(dateValue) {
  return `${dateValue}T23:59:59.999Z`;
}

function normalizeFolderName(value) {
  const cleaned = (value || "")
    .replace(/\\/g, "/")
    .replace(/\.{2,}/g, "")
    .replace(/\/+/g, "/")
    .replace(/^\/+|\/+$/g, "")
    .trim();

  return cleaned || "instagram-reels";
}

function normalizeMode(value) {
  return value === "normal-reels" ? "normal-reels" : "dm-range";
}

function normalizeReelsCount(value) {
  const count = Number.parseInt(value, 10);
  if (!Number.isFinite(count)) {
    return 10;
  }

  return Math.max(1, Math.min(500, count));
}

function normalizeMaxScrollPasses(value) {
  const text = String(value || "").trim();
  if (!text) {
    return null;
  }

  const parsed = Number.parseInt(text, 10);
  if (!Number.isFinite(parsed)) {
    return null;
  }

  return Math.max(10, Math.min(3000, parsed));
}

function normalizeSpeed(value) {
  const speed = String(value || "").trim().toLowerCase();
  return ["fast", "balanced", "safe"].includes(speed) ? speed : "balanced";
}

function isReelUrl(urlText) {
  try {
    const url = new URL(urlText);
    if (!url.hostname.endsWith("instagram.com")) {
      return false;
    }

    return /\/(?:reel|reels|p|tv)\//i.test(url.pathname);
  } catch {
    return false;
  }
}

function applyModeUi(modeValue) {
  const mode = normalizeMode(modeValue);
  const isDmMode = mode === "dm-range";

  dateRangeGroup.style.display = isDmMode ? "block" : "none";
  reelsCountGroup.style.display = isDmMode ? "none" : "block";
  runBtn.textContent = isDmMode ? "Find & Download Reels" : "Scroll & Download Reels";
  modeHint.textContent = isDmMode
    ? "DM mode scans backward through the chat until it reaches your start date."
    : "Normal mode scrolls the reels viewer and downloads the number of reels you set.";
}

async function restoreFolderSetting() {
  const stored = await chrome.storage.local.get([
    "downloadMode",
    "reelsCount",
    "maxScrollPasses",
    "scrollSpeed",
    "downloadFolder",
    "askWhereToSave",
    "startDate",
    "endDate"
  ]);
  const mode = normalizeMode(stored.downloadMode);
  downloadModeSelect.value = mode;
  reelsCountInput.value = String(normalizeReelsCount(stored.reelsCount));
  const storedMaxSteps = normalizeMaxScrollPasses(stored.maxScrollPasses);
  maxScrollPassesInput.value = storedMaxSteps == null ? "" : String(storedMaxSteps);
  speedSelect.value = normalizeSpeed(stored.scrollSpeed);
  const folder = normalizeFolderName(stored.downloadFolder || "instagram-reels");
  downloadFolderInput.value = folder;
  askWhereToSaveInput.checked = Boolean(stored.askWhereToSave);
  startDateInput.value = stored.startDate || "";
  endDateInput.value = stored.endDate || "";
  applyModeUi(mode);
}

restoreFolderSetting().catch(() => {
  downloadModeSelect.value = "dm-range";
  reelsCountInput.value = "10";
  maxScrollPassesInput.value = "";
  speedSelect.value = "balanced";
  downloadFolderInput.value = "instagram-reels";
  askWhereToSaveInput.checked = false;
  applyModeUi("dm-range");
});

downloadModeSelect.addEventListener("change", () => {
  const mode = normalizeMode(downloadModeSelect.value);
  downloadModeSelect.value = mode;
  applyModeUi(mode);
});

setScanProgress(0);
setDownloadProgress(0);

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type !== "JOB_UPDATE") {
    return;
  }

  renderJobState(msg.job || {});
});

function renderActivity(items) {
  const normalized = Array.isArray(items) ? items.slice(0, MAX_ACTIVITY_ROWS) : [];
  activityEmpty.style.display = normalized.length === 0 ? "block" : "none";
  if (JSON.stringify(normalized) === JSON.stringify(lastRenderedActivity)) {
    return;
  }

  lastRenderedActivity = normalized;
  activityList.innerHTML = "";
  for (const line of normalized) {
    const item = document.createElement("li");
    // Detect prefix character for color-coding.
    const text = String(line || "");
    const trimmed = text.replace(/^\d{1,2}:\d{2}:\d{2}\s*·\s*/, "");
    if (trimmed.startsWith("→")) item.classList.add("log-scroll");
    else if (trimmed.startsWith("◎")) item.classList.add("log-found");
    else if (trimmed.startsWith("⚠")) item.classList.add("log-warn");
    else if (trimmed.startsWith("✓")) item.classList.add("log-success");
    else if (trimmed.startsWith("✕")) item.classList.add("log-error");
    else if (trimmed.startsWith("⏸")) item.classList.add("log-pause");
    else if (trimmed.startsWith("▶")) item.classList.add("log-resume");
    item.textContent = line;
    activityList.appendChild(item);
  }
}

function renderJobState(job) {
  const scan = job.scan || {};
  const download = job.download || {};

  const scanFound = Number(scan.foundCount || 0);
  const detectedCount = Number(scan.detectedCount || 0);
  const pass = Number(scan.pass || 0);
  const maxPasses = Number(scan.maxPasses || 0);
  const phase = scan.phase ? String(scan.phase) : "";
  const passLabel = maxPasses > 0 ? ` · pass ${Math.min(pass + 1, maxPasses)}/${maxPasses}` : "";
  const phaseLabel = phase && !["idle", "start"].includes(phase) ? ` · ${phase}` : "";
  const scanLabel = `${toPercent(scan.percent)}% (${scanFound} matched / ${detectedCount} detected${passLabel}${phaseLabel})`;
  setScanProgress(scan.percent || 0, scanLabel);

  const completed = Number(download.completed || 0);
  const total = Number(download.total || 0);
  const downloadLabel = `${toPercent(download.percent)}% (${completed}/${total})`;
  setDownloadProgress(download.percent || 0, downloadLabel);

  if (job.statusText) {
    setStatus(job.statusText, Boolean(job.error));
  }

  renderActivity(job.activity || []);
  const isRunning = Boolean(job.running);
  const isPaused = Boolean(job.paused);
  runBtn.disabled = isRunning;
  jobControls.style.display = isRunning ? "grid" : "none";
  pauseBtn.textContent = isPaused ? "▶ Resume" : "⏸ Pause";
  pauseBtn.classList.toggle("resumeBtn", isPaused);
}

async function refreshJobState() {
  const res = await chrome.runtime.sendMessage({ type: "GET_JOB_STATUS" });
  if (res?.ok) {
    renderJobState(res.job || {});
  }
}

refreshJobState().catch(() => {
  // Ignore. Background may not be ready during extension reload.
});

pauseBtn.addEventListener("click", async () => {
  try {
    const res = await chrome.runtime.sendMessage({ type: pauseBtn.textContent.includes("Resume") ? "RESUME_JOB" : "PAUSE_JOB" });
    if (!res?.ok) throw new Error(res?.error || "Could not toggle pause.");
  } catch (error) {
    setStatus(error.message || String(error), true);
  }
});

cancelBtn.addEventListener("click", async () => {
  try {
    const res = await chrome.runtime.sendMessage({ type: "CANCEL_JOB" });
    if (!res?.ok) throw new Error(res?.error || "Could not cancel.");
  } catch (error) {
    setStatus(error.message || String(error), true);
  }
});

openLocationBtn.addEventListener("click", async () => {
  try {
    if (typeof chrome.downloads.showDefaultFolder === "function") {
      chrome.downloads.showDefaultFolder();
      setStatus("Opened your Downloads location.");
      return;
    }

    await chrome.tabs.create({ url: "chrome://settings/downloads" });
    setStatus("Opened Chrome Downloads settings.");
  } catch (error) {
    setStatus(error.message || String(error), true);
  }
});

selectLocationBtn.addEventListener("click", async () => {
  try {
    await chrome.tabs.create({ url: "chrome://settings/downloads" });
    setStatus("Change your main download location in the opened settings tab.");
  } catch (error) {
    setStatus(error.message || String(error), true);
  }
});

async function getActiveInstagramTab(mode) {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  const activeTab = tabs[0];

  if (!activeTab?.id || !activeTab.url) {
    throw new Error("Could not find active tab.");
  }

  if (mode === "normal-reels") {
    if (!isReelUrl(activeTab.url)) {
      throw new Error("Open an Instagram reel page first (for example: /reels/<id>)." );
    }
    return activeTab;
  }

  if (!activeTab.url.startsWith("https://www.instagram.com/direct/")) {
    throw new Error("Open an Instagram DM thread tab first.");
  }

  return activeTab;
}

async function sendMessage(tabId, type, payload = {}) {
  try {
    return await chrome.tabs.sendMessage(tabId, { type, ...payload });
  } catch (error) {
    const message = error?.message || String(error);
    const missingReceiver =
      message.includes("Receiving end does not exist") ||
      message.includes("Could not establish connection");

    if (!missingReceiver) {
      throw error;
    }

    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["src/content.js"]
    });

    await new Promise((resolve) => setTimeout(resolve, 120));
    return chrome.tabs.sendMessage(tabId, { type, ...payload });
  }
}

runBtn.addEventListener("click", async () => {
  setStatus("Starting...");
  setScanProgress(0, "0%");
  setDownloadProgress(0, "0%");
  activityList.innerHTML = "";
  lastRenderedActivity = [];
  addActivity("Preparing job...");
  runBtn.disabled = true;

  try {
    const mode = normalizeMode(downloadModeSelect.value);
    const startDate = startDateInput.value;
    const endDate = endDateInput.value;
    const reelsCount = normalizeReelsCount(reelsCountInput.value);
    const maxScrollPasses = normalizeMaxScrollPasses(maxScrollPassesInput.value);
    const scrollSpeed = normalizeSpeed(speedSelect.value);
    const downloadFolder = normalizeFolderName(downloadFolderInput.value);
    const askWhereToSave = askWhereToSaveInput.checked;

    if (mode === "dm-range") {
      if (!startDate || !endDate) {
        throw new Error("Please choose both start and end date.");
      }

      if (new Date(startDate) > new Date(endDate)) {
        throw new Error("Start date must be on or before end date.");
      }
    }

    if (mode === "normal-reels" && (!Number.isFinite(reelsCount) || reelsCount < 1)) {
      throw new Error("Enter a valid number of reels to download.");
    }

    const tab = await getActiveInstagramTab(mode);

    await chrome.storage.local.set({
      downloadMode: mode,
      startDate,
      endDate,
      reelsCount,
      maxScrollPasses,
      scrollSpeed,
      downloadFolder,
      askWhereToSave
    });

    const startRes = await chrome.runtime.sendMessage({
      type: "START_JOB",
      mode,
      tabId: tab.id,
      startIso: mode === "dm-range" ? toIsoStart(startDate) : null,
      endIso: mode === "dm-range" ? toIsoEnd(endDate) : null,
      targetCount: mode === "normal-reels" ? reelsCount : null,
      maxScrollPasses: mode === "normal-reels" ? maxScrollPasses : null,
      scrollSpeed: mode === "normal-reels" ? scrollSpeed : null,
      folderName: downloadFolder,
      saveAs: askWhereToSave
    });

    if (!startRes?.ok) {
      throw new Error(startRes?.error || "Could not start job.");
    }

    setStatus(
      mode === "dm-range"
        ? "DM job started. You can close popup; it will continue in background."
        : "Normal reels job started. Keep the reels tab open while it scrolls and queues downloads."
    );
    await refreshJobState();
  } catch (error) {
    setStatus(error.message || String(error), true);
    runBtn.disabled = false;
  }
});

debugBtn.addEventListener("click", async () => {
  debugBtn.disabled = true;
  setStatus("Collecting debug snapshot...");

  try {
    const tab = await getActiveInstagramTab();
    const res = await sendMessage(tab.id, "DEBUG_SCAN_SNAPSHOT");

    if (!res?.ok) {
      throw new Error(res?.error || "Debug snapshot failed.");
    }

    const lines = [
      `Debug chat: ${res.chatLabel || "unknown"}`,
      `Root: ${res.messageRootSource}`,
      `Candidates: ${res.candidateCount}`,
      `By source: ${JSON.stringify(res.candidateSources || {})}`,
      `Normalized keys: ${res.normalizedCount}`,
      `With timestamp: ${res.withTimestamp}`,
      `Without timestamp: ${res.withoutTimestamp}`,
      `Time nodes: ${res.timeNodes}`,
      `Sample keys: ${(res.sampleKeys || []).slice(0, 3).join(" | ") || "none"}`
    ];

    setStatus(lines.join("\n"));
    addActivity("Debug snapshot captured.");
  } catch (error) {
    setStatus(error.message || String(error), true);
  } finally {
    debugBtn.disabled = false;
  }
});
