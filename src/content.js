function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Scan control flags – set by the SCAN_CONTROL message handler or overlay buttons.
const scanControl = { paused: false, cancelled: false };
const userInputState = { attached: false, lastIntentAt: 0 };

const OVERLAY_ID = "igdm-reel-scan-overlay";
const REEL_BIN_ID = "igdm-reel-bin";

function ensureScanOverlay() {
  let root = document.getElementById(OVERLAY_ID);
  if (root) {
    return root;
  }

  root = document.createElement("div");
  root.id = OVERLAY_ID;
  root.style.cssText = [
    "position:fixed", "right:16px", "bottom:16px", "width:310px",
    "z-index:2147483647", "background:#0a1323", "border:1px solid #2e456e",
    "border-radius:10px", "padding:10px", "box-shadow:0 8px 24px rgba(0,0,0,0.45)",
    "color:#eaf2ff", "font-family:Segoe UI,Tahoma,sans-serif"
  ].join(";");

  const btnStyle = [
    "background:#1b2a45", "border:1px solid #37547d", "border-radius:6px",
    "color:#eaf2ff", "font-size:11px", "cursor:pointer", "padding:2px 7px",
    "line-height:1.4"
  ].join(";");

  root.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;">
      <span id="igdm-reel-scan-title" style="font-size:12px;font-weight:700;">DM Reel Scan</span>
      <span style="display:flex;gap:5px;">
        <button id="igdm-pause-btn" style="${btnStyle}">⏸ Pause</button>
        <button id="igdm-cancel-btn" style="${btnStyle};color:#f87171;border-color:#7f1d1d;">✕ Cancel</button>
      </span>
    </div>
    <div id="igdm-reel-scan-text" style="font-size:11px;color:#b3c6e6;margin-bottom:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Starting...</div>
    <div id="igdm-reel-scan-detail" style="font-size:10px;color:#637fa8;font-family:monospace;margin-bottom:6px;min-height:13px;"></div>
    <div style="height:8px;background:#08101d;border:1px solid #203355;border-radius:999px;overflow:hidden;">
      <div id="igdm-reel-scan-fill" style="height:100%;width:0%;background:linear-gradient(90deg,#2dd4bf,#facc15);transition:width 0.25s ease;"></div>
    </div>
    <ul id="igdm-reel-scan-log" style="list-style:none;margin:7px 0 0;padding:0;max-height:80px;overflow:hidden;"></ul>
  `;

  const pauseBtn = root.querySelector("#igdm-pause-btn");
  const cancelBtn = root.querySelector("#igdm-cancel-btn");

  pauseBtn.addEventListener("click", () => {
    scanControl.paused = !scanControl.paused;
    pauseBtn.textContent = scanControl.paused ? "▶ Resume" : "⏸ Pause";
    chrome.runtime.sendMessage({ type: scanControl.paused ? "PAUSE_JOB" : "RESUME_JOB" }).catch(() => {});
  });

  cancelBtn.addEventListener("click", () => {
    scanControl.cancelled = true;
    cancelBtn.disabled = true;
    chrome.runtime.sendMessage({ type: "CANCEL_JOB" }).catch(() => {});
  });

  document.documentElement.appendChild(root);
  return root;
}

function overlayLog(text, color) {
  const log = document.getElementById("igdm-reel-scan-log");
  if (!log) return;
  const li = document.createElement("li");
  li.style.cssText = `font-size:10px;color:${color || "#8aafd4"};padding:1px 0;border-bottom:1px solid #111e33;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;`;
  li.textContent = text;
  log.prepend(li);
  while (log.children.length > 5) {
    log.removeChild(log.lastChild);
  }
}

function ensureReelBin() {
  let bin = document.getElementById(REEL_BIN_ID);
  if (bin) {
    return bin;
  }

  const overlay = ensureScanOverlay();
  bin = document.createElement("div");
  bin.id = REEL_BIN_ID;
  bin.style.cssText = [
    "position:absolute", "right:-64px", "bottom:6px", "width:56px", "height:56px",
    "border-radius:14px", "background:linear-gradient(145deg,#111d33,#0a1323)",
    "border:1px solid #2e456e", "z-index:2147483646", "display:flex",
    "align-items:center", "justify-content:center", "box-shadow:0 8px 24px rgba(0,0,0,0.35)",
    "user-select:none", "pointer-events:none"
  ].join(";");

  bin.innerHTML = `
    <span style="font-size:22px;line-height:1;">🗂️</span>
    <span id="igdm-reel-bin-count" style="position:absolute;top:-6px;right:-6px;min-width:18px;height:18px;padding:0 4px;border-radius:999px;background:#2dd4bf;color:#04111b;font-size:10px;font-weight:700;display:flex;align-items:center;justify-content:center;">0</span>
  `;

  overlay.appendChild(bin);
  return bin;
}

function updateReelBinCount(count) {
  const bin = ensureReelBin();
  const badge = bin.querySelector("#igdm-reel-bin-count");
  if (badge) {
    badge.textContent = String(Math.max(0, Number(count) || 0));
  }
}

function getVisualTargetNode(node) {
  if (!node || !(node instanceof Element)) {
    return null;
  }

  return node.closest("div[role='group'], div[role='button'], li, article") || node;
}

function animateHighlightPulse(node, color, duration = 950) {
  const target = getVisualTargetNode(node);
  if (!target || typeof target.getBoundingClientRect !== "function") {
    return;
  }

  const rect = target.getBoundingClientRect();
  if (rect.width < 14 || rect.height < 14 || rect.bottom < 0 || rect.top > window.innerHeight) {
    return;
  }

  const pulse = document.createElement("div");
  pulse.style.cssText = [
    "position:fixed",
    `left:${Math.max(6, rect.left - 4)}px`,
    `top:${Math.max(6, rect.top - 4)}px`,
    `width:${Math.max(16, rect.width + 8)}px`,
    `height:${Math.max(16, rect.height + 8)}px`,
    "border-radius:10px",
    `border:3px solid ${color}`,
    "box-shadow:0 0 0 2px rgba(0,0,0,0.22),0 0 18px rgba(250,204,21,0.35)",
    "pointer-events:none",
    "z-index:2147483647",
    "opacity:0.97",
    "transform:scale(1)",
    "transition:transform 0.9s ease, opacity 0.9s ease"
  ].join(";");

  document.documentElement.appendChild(pulse);
  window.requestAnimationFrame(() => {
    pulse.style.transform = "scale(1.04)";
    pulse.style.opacity = "0.08";
  });

  window.setTimeout(() => {
    pulse.remove();
  }, duration);
}

function animateThrowToBin(fromNode) {
  const bin = ensureReelBin();
  const sourceNode = getVisualTargetNode(fromNode);
  if (!sourceNode || !(sourceNode instanceof Element)) {
    return;
  }

  const from = sourceNode.getBoundingClientRect();
  const to = bin.getBoundingClientRect();
  if (from.width <= 0 || from.height <= 0) {
    return;
  }

  const chip = document.createElement("div");
  chip.style.cssText = [
    "position:fixed", `left:${from.left + from.width / 2 - 10}px`, `top:${from.top + from.height / 2 - 10}px`,
    "width:20px", "height:20px", "border-radius:999px", "background:radial-gradient(circle,#facc15,#2dd4bf)",
    "box-shadow:0 0 0 3px rgba(250,204,21,0.28)", "z-index:2147483647", "pointer-events:none",
    "transform:translate(0,0) scale(1)", "opacity:1", "transition:transform 0.58s cubic-bezier(.2,.8,.2,1), opacity 0.58s ease"
  ].join(";");

  document.documentElement.appendChild(chip);

  const dx = (to.left + to.width / 2) - (from.left + from.width / 2);
  const dy = (to.top + to.height / 2) - (from.top + from.height / 2);
  window.requestAnimationFrame(() => {
    chip.style.transform = `translate(${dx}px, ${dy}px) scale(0.2)`;
    chip.style.opacity = "0.12";
  });

  window.setTimeout(() => {
    chip.remove();
  }, 640);
}

function cueReelVisuals(target, queuedCount) {
  const dateTarget = target?.dateNode || target?.reelNode;
  if (target?.reelNode) {
    animateHighlightPulse(target.reelNode, "#facc15", 1300);
  }
  if (dateTarget) {
    animateHighlightPulse(dateTarget, "#2dd4bf", 1100);
  }
  animateThrowToBin(target?.reelNode || dateTarget);
  updateReelBinCount(queuedCount);
}

function updateScanOverlay(status, percent, extra = {}) {
  const root = ensureScanOverlay();
  ensureReelBin();
  const titleNode = root.querySelector("#igdm-reel-scan-title");
  const textNode = root.querySelector("#igdm-reel-scan-text");
  const fillNode = root.querySelector("#igdm-reel-scan-fill");
  const detailNode = root.querySelector("#igdm-reel-scan-detail");

  if (titleNode) {
    const mode = String(extra.scanMode || "").toLowerCase();
    titleNode.textContent = mode === "normal-reels" ? "Normal Reel Scan" : "DM Reel Scan";
  }

  if (textNode && status) {
    textNode.textContent = status;
  }
  if (fillNode) {
    const p = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)));
    fillNode.style.width = `${p}%`;
  }
  if (detailNode) {
    const parts = [];
    if (extra.pass != null) parts.push(`Pass ${extra.pass + 1}`);
    if (extra.stallCount != null) parts.push(`Stall ${extra.stallCount}/${extra.maxStalls || 5}`);
    if (extra.detectedCount != null) parts.push(`${extra.detectedCount} detected`);
    if (extra.foundCount != null) parts.push(`${extra.foundCount} matched`);
    if (extra.oldestDate) parts.push(`Oldest: ${extra.oldestDate}`);
    detailNode.textContent = parts.join(" · ");
  }
}

function hideScanOverlay(delayMs = 1200) {
  window.setTimeout(() => {
    const root = document.getElementById(OVERLAY_ID);
    const bin = document.getElementById(REEL_BIN_ID);
    if (root) {
      root.remove();
    }
    if (bin) {
      bin.remove();
    }
  }, delayMs);
}

function parseIso(iso) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseAbsoluteDateLabel(text) {
  const raw = String(text || "")
    .replace(/[\u200e\u200f\u202a-\u202e]/g, "")
    .replace(/[\u00a0\u202f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!raw) {
    return null;
  }

  const looksAbsoluteDate = /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\s+\d{1,2},\s+\d{4},\s+\d{1,2}:\d{2}\s*(am|pm)$/i;
  if (!looksAbsoluteDate.test(raw)) {
    return null;
  }

  const date = new Date(raw);
  return Number.isNaN(date.getTime()) ? null : date;
}

function relativeLabelToDate(label, now = new Date()) {
  const raw = String(label || "").trim().toLowerCase();
  if (!raw) {
    return null;
  }

  if (raw === "now" || raw === "just now") {
    return new Date(now.getTime());
  }

  if (raw === "yesterday") {
    return new Date(now.getTime() - 24 * 60 * 60 * 1000);
  }

  const compact = raw.match(/^(\d+)\s*([smhdwy])$/i);
  if (compact) {
    const amount = Number.parseInt(compact[1], 10);
    const unit = compact[2].toLowerCase();
    const multipliers = {
      s: 1000,
      m: 60 * 1000,
      h: 60 * 60 * 1000,
      d: 24 * 60 * 60 * 1000,
      w: 7 * 24 * 60 * 60 * 1000,
      y: 365 * 24 * 60 * 60 * 1000
    };

    if (!Number.isFinite(amount) || amount <= 0 || !multipliers[unit]) {
      return null;
    }

    return new Date(now.getTime() - amount * multipliers[unit]);
  }

  const long = raw.match(/^(a|an|\d+)\s+(second|minute|hour|day|week|month|year)s?\s+ago$/i);
  if (!long) {
    return null;
  }

  const amountRaw = long[1];
  const amount = amountRaw === "a" || amountRaw === "an" ? 1 : Number.parseInt(amountRaw, 10);
  const unit = long[2].toLowerCase();
  const unitDays = {
    second: 1 / (24 * 60 * 60),
    minute: 1 / (24 * 60),
    hour: 1 / 24,
    day: 1,
    week: 7,
    month: 30,
    year: 365
  };

  if (!Number.isFinite(amount) || amount <= 0 || !unitDays[unit]) {
    return null;
  }

  return new Date(now.getTime() - amount * unitDays[unit] * 24 * 60 * 60 * 1000);
}

function isScrollable(node) {
  if (!node || node === document.body || node === document.documentElement) {
    return false;
  }

  const style = window.getComputedStyle(node);
  const overflowY = style.overflowY;
  const canScroll = ["auto", "scroll", "overlay"].includes(overflowY);
  return canScroll && node.scrollHeight > node.clientHeight + 20;
}

function isElementVisible(node) {
  if (!node || typeof node.getBoundingClientRect !== "function") {
    return false;
  }

  const rect = node.getBoundingClientRect();
  return rect.width > 40 && rect.height > 80 && rect.bottom > 0 && rect.top < window.innerHeight;
}

function messageDensity(node) {
  if (!node || typeof node.querySelectorAll !== "function") {
    return 0;
  }

  return node.querySelectorAll("div[role='group'], div[role='button'], li, article").length;
}

function findScrollableContainer() {
  return getScrollableContainers()[0] || document.scrollingElement || document.documentElement;
}

function containerDebugName(node) {
  if (!node) {
    return "none";
  }

  if (node === document.scrollingElement || node === document.documentElement || node === document.body) {
    return "document";
  }

  const id = node.id ? `#${node.id}` : "";
  const cls = typeof node.className === "string"
    ? `.${node.className.split(/\s+/).filter(Boolean).slice(0, 2).join(".")}`
    : "";
  return `${node.tagName.toLowerCase()}${id}${cls}`;
}

function getScrollableContainers() {
  const rootInfo = getMessageRootInfo();
  const root = rootInfo.root;
  const collected = [];

  // Search DOWNWARD inside the message root first.
  // In Instagram DMs the scrollable message list container is a descendant of
  // the message root, not an ancestor — walking upward would miss it entirely.
  if (root !== document && root !== document.documentElement && root !== document.body) {
    const descendants = Array.from(root.querySelectorAll("div"));
    const scrollableDescendants = descendants
      .filter((node) => isScrollable(node) && isElementVisible(node))
      .sort((a, b) => {
        const messageDelta = messageDensity(b) - messageDensity(a);
        if (messageDelta !== 0) {
          return messageDelta;
        }

        return b.scrollHeight - a.scrollHeight;
      })
      .slice(0, 3);
    for (const node of scrollableDescendants) {
      collected.push(node);
    }
  }

  // Walk upward from the message root as a secondary check
  // (handles cases where the root is itself inside the scroller).
  let cursor = root;
  while (cursor && cursor !== document.body) {
    if (isScrollable(cursor) && !collected.includes(cursor)) {
      collected.push(cursor);
    }
    cursor = cursor.parentElement;
  }

  // Only fall back to a page-wide div scan when the scoped searches found nothing.
  // Unconditionally scanning all large divs can include the conversation sidebar,
  // causing reels from other threads to be scrolled into view and collected.
  if (collected.length === 0) {
    const candidates = Array.from(document.querySelectorAll("div"));
    const best = candidates
      .filter((node) => isScrollable(node) || node.scrollHeight > node.clientHeight + 20)
      .sort((a, b) => b.scrollHeight - a.scrollHeight)
      .slice(0, 4);

    for (const node of best) {
      if (!collected.includes(node)) {
        collected.push(node);
      }
    }
  }

  const docScroller = document.scrollingElement || document.documentElement;
  if (docScroller && !collected.includes(docScroller)) {
    collected.push(docScroller);
  }

  return collected;
}

function cleanLabel(text) {
  const value = String(text || "").replace(/\s+/g, " ").trim();
  if (!value) {
    return "";
  }

  const deCounted = value.replace(/^\(\d+\)\s*/, "").trim();
  if (!deCounted) {
    return "";
  }

  const blocked = [
    "instagram",
    "messages",
    "direct",
    "search",
    "new message"
  ];

  const lower = deCounted.toLowerCase();
  if (blocked.includes(lower)) {
    return "";
  }

  const normalized = lower
    .replace(/[|\-•,:;]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  const genericLabels = [
    "instagram messages",
    "messages instagram",
    "instagram direct",
    "direct instagram",
    "instagram dm",
    "dm instagram",
    "instagram"
  ];

  if (genericLabels.includes(normalized)) {
    return "";
  }

  // Reject labels that are only combinations of generic words.
  const tokens = normalized.split(" ").filter(Boolean);
  if (tokens.length > 0 && tokens.every((t) => ["instagram", "messages", "direct", "dm"].includes(t))) {
    return "";
  }

  return deCounted;
}

function threadIdFromPath() {
  const match = window.location.pathname.match(/\/direct\/t\/([^/]+)/i);
  return match?.[1] || "";
}

function getChatLabel() {
  const selectors = [
    "[data-pagelet='IGDInboxHeaderOffMsys'] h2 span[title]",
    "[data-pagelet='IGDInboxHeaderOffMsys'] h2 span",
    "div[aria-label^='Conversation with ']",
    "a[aria-label^='Open the profile page of '][href*='instagram.com/']",
    "header [role='link'][href*='/']",
    "header [dir='auto']",
    "header [role='heading']",
    "header h2",
    "header h1",
    "header a[role='link'] span",
    "header span[dir='auto']",
    "main header span",
    "main header a"
  ];

  for (const selector of selectors) {
    const nodes = Array.from(document.querySelectorAll(selector));
    for (const node of nodes) {
      let text = cleanLabel(node?.textContent);
      const aria = cleanLabel(node?.getAttribute?.("aria-label"));

      if (!text && aria) {
        text = aria
          .replace(/^Conversation with\s+/i, "")
          .replace(/^Open the profile page of\s+/i, "")
          .trim();
      }

      if (!text && selector.includes("Open the profile page of")) {
        const href = node?.getAttribute?.("href") || "";
        const userMatch = href.match(/instagram\.com\/([^/?#]+)/i);
        if (userMatch?.[1]) {
          text = cleanLabel(userMatch[1]);
        }
      }

      if (text) {
        return text;
      }
    }
  }

  const avatarAlt = cleanLabel(
    document.querySelector("header img[alt]")?.getAttribute("alt")
  );
  if (avatarAlt) {
    return avatarAlt.replace(/\s*'?s profile picture\s*$/i, "").trim();
  }

  const title = document.title || "";
  const fromTitle = title
    .replace(/\s*\(?\d+\)?\s*/g, " ")
    .replace(/[|\-•,:;]+/g, " ")
    .replace(/\s*\|\s*Instagram\s*$/i, "")
    .replace(/\s*Instagram\s*$/i, "")
    .replace(/\s*Direct\s*$/i, "")
    .replace(/\s*Messages\s*$/i, "")
    .trim();
  const cleanTitle = cleanLabel(fromTitle);
  if (cleanTitle) {
    return cleanTitle;
  }

  const threadId = threadIdFromPath();
  if (threadId) {
    return `thread ${threadId}`;
  }

  return "unknown chat";
}

function buildTimeNodes(now = new Date(), root = null) {
  const list = [];
  // Scope to the message root so sidebar timestamps are excluded.
  const scope = root || getMessageRootInfo().root || document;

  const timeNodes = Array.from(scope.querySelectorAll("time[datetime]"));
  for (const node of timeNodes) {
    const date = parseIso(node.getAttribute("datetime"));
    if (date) {
      list.push({ node, date });
    }
  }

  const abbrNodes = Array.from(scope.querySelectorAll("abbr[aria-label]"));
  for (const node of abbrNodes) {
    const date = relativeLabelToDate(node.getAttribute("aria-label"), now);
    if (date) {
      list.push({ node, date });
    }
  }

  const spanNodes = Array.from(scope.querySelectorAll("span, div"));
  for (const node of spanNodes) {
    const text = node.textContent;
    const date = parseAbsoluteDateLabel(text);
    if (date) {
      list.push({ node, date });
    }
  }

  return list;
}

function nearestTimestampInfo(element, timeNodes) {
  let cursor = element;
  let depth = 0;

  while (cursor && depth < 10) {
    const localTime = cursor.querySelector("time[datetime]");
    if (localTime) {
      const localDate = parseIso(localTime.getAttribute("datetime"));
      if (localDate) {
        return { date: localDate, node: localTime };
      }
    }

    const localAbbr = cursor.querySelector("abbr[aria-label]");
    if (localAbbr) {
      const approxDate = relativeLabelToDate(localAbbr.getAttribute("aria-label"));
      if (approxDate) {
        return { date: approxDate, node: localAbbr };
      }
    }

    const datedTextNode = Array.from(cursor.querySelectorAll("span, div"))
      .map((node) => ({ node, date: parseAbsoluteDateLabel(node.textContent) }))
      .find((entry) => Boolean(entry.date));
    if (datedTextNode?.date) {
      return datedTextNode;
    }

    cursor = cursor.parentElement;
    depth += 1;
  }

  // Fallback: match by document order to nearest previous time marker.
  let best = null;
  for (const entry of timeNodes) {
    if (entry.node === element) {
      best = entry;
      continue;
    }

    const relation = entry.node.compareDocumentPosition(element);
    if (relation & Node.DOCUMENT_POSITION_FOLLOWING) {
      best = entry;
    }
  }

  return { date: best?.date || null, node: best?.node || null };
}

function nearestTimestamp(element, timeNodes) {
  return nearestTimestampInfo(element, timeNodes).date;
}

function rememberVisualTarget(observed, key, reelNode, dateNode) {
  if (!key || !observed?.visualTargets) {
    return;
  }

  const existing = observed.visualTargets.get(key);
  if (!existing) {
    observed.visualTargets.set(key, {
      reelNode: reelNode instanceof Element ? reelNode : null,
      dateNode: dateNode instanceof Element ? dateNode : null
    });
    return;
  }

  if (!existing.reelNode && reelNode instanceof Element) {
    existing.reelNode = reelNode;
  }
  if (!existing.dateNode && dateNode instanceof Element) {
    existing.dateNode = dateNode;
  }
}

function candidateLooksLikeClip(candidate) {
  if (!candidate) {
    return false;
  }

  if (candidate.type === "clip-card" || candidate.igCacheKey) {
    return true;
  }

  const node = candidate.node;
  if (!node || typeof node.querySelector !== "function") {
    return false;
  }

  return Boolean(
    node.querySelector("svg[aria-label='Clip']") ||
    Array.from(node.querySelectorAll("title")).some((title) => (title.textContent || "").trim().toLowerCase() === "clip") ||
    node.querySelector("img[src*='ig_cache_key=']")
  );
}

function normalizeReelUrl(url, candidate = null) {
  try {
    const parsed = new URL(url, window.location.origin);
    let target = parsed;

    // Instagram often wraps outbound links as l.instagram.com/?u=<encoded_url>.
    if (parsed.hostname === "l.instagram.com") {
      const encoded = parsed.searchParams.get("u");
      if (encoded) {
        target = new URL(decodeURIComponent(encoded));
      }
    }

    if (!target.hostname.includes("instagram.com")) {
      return null;
    }

    const path = target.pathname.toLowerCase();
    const segments = path.split("/").filter(Boolean);
    const first = segments[0] || "";
    const second = segments[1] || "";

    const isConcreteReelPath =
      (first === "reel" && Boolean(second)) ||
      (first === "reels" && Boolean(second) && !["audio", "videos", "channels"].includes(second));

    const isShareReelPath = path.includes("/share/reel/");
    const isReelPath = isConcreteReelPath || isShareReelPath;

    const isClipPostPath =
      (path.startsWith("/p/") || path.startsWith("/tv/")) &&
      candidateLooksLikeClip(candidate);

    if (!isReelPath && !isClipPostPath) {
      return null;
    }

    // Ignore global reels tab links and section links.
    if (!isReelPath || path === "/reels/" || path === "/reels") {
      return null;
    }

    target.search = "";
    return target.toString();
  } catch {
    return null;
  }
}

function getMessageRoot() {
  return getMessageRootInfo().root;
}

function getMessageRootInfo() {
  const exact = document.querySelector("[data-pagelet='IGDMessagesList']");
  if (exact) {
    return { root: exact, source: "data-pagelet=IGDMessagesList" };
  }

  const partial = document.querySelector("[data-pagelet*='MessagesList']");
  if (partial) {
    return { root: partial, source: "data-pagelet*=MessagesList" };
  }

  const aria = document.querySelector("[aria-label='Direct messaging']");
  if (aria) {
    return { root: aria, source: "aria-label=Direct messaging" };
  }

  // Prefer the main content landmark over falling back to the entire document,
  // which would also include the nav bar and conversation sidebar.
  const main = document.querySelector("[role='main']");
  if (main) {
    return { root: main, source: "role=main" };
  }

  return { root: document, source: "document" };
}

function extractIgCacheKey(urlText) {
  try {
    const parsed = new URL(urlText, window.location.origin);
    const raw = parsed.searchParams.get("ig_cache_key");
    return raw ? decodeURIComponent(raw) : "";
  } catch {
    return "";
  }
}

function isLikelyReelThumbnail(urlText) {
  const lower = String(urlText || "").toLowerCase();
  if (!lower.includes("ig_cache_key=")) {
    return false;
  }

  // IG DM reel cards commonly include CLIPS markers in media params.
  if (lower.includes("dtelquy") || lower.includes("clips")) {
    return true;
  }

  return lower.includes("_nc_sid=18de74") || lower.includes("t51.71878-15");
}

function extractReelCandidates(root) {
  const candidates = [];

  // Real links if present in chat content.
  const links = Array.from(root.querySelectorAll("a[href]"));
  for (const link of links) {
    candidates.push({ type: "link", node: link, href: link.href });
  }

  // Strong fallback from DM media thumbnails carrying ig_cache_key.
  const thumbs = Array.from(root.querySelectorAll("img[src*='ig_cache_key=']"));
  for (const img of thumbs) {
    const src = img.getAttribute("src") || "";
    if (!isLikelyReelThumbnail(src)) {
      continue;
    }

    const igCacheKey = extractIgCacheKey(src);
    if (!igCacheKey) {
      continue;
    }

    const card = img.closest("div[role='group'], div[role='button'], article, li, div");
    candidates.push({
      type: "clip-card",
      node: card || img,
      href: "",
      igCacheKey
    });
  }

  // Fallback for Instagram reel attachment cards in DMs (no direct reel anchor).
  const clipIcons = Array.from(root.querySelectorAll("svg[aria-label='Clip'], svg title"));
  for (const node of clipIcons) {
    const isClipTitle = node.tagName.toLowerCase() === "title" && (node.textContent || "").trim().toLowerCase() === "clip";
    const isClipIcon = node.getAttribute?.("aria-label") === "Clip";
    if (!isClipTitle && !isClipIcon) {
      continue;
    }

    const card = node.closest("div[role='button'], div[role='group'], div");
    const profileLink = card?.querySelector("a[href*='instagram.com/']");
    const thumb = card?.querySelector("img[src*='ig_cache_key'], img[src*='scontent.cdninstagram.com']");
    const src = thumb?.getAttribute("src") || "";
    const keyMatch = src.match(/[?&]ig_cache_key=([^&]+)/i);
    const igCacheKey = keyMatch ? decodeURIComponent(keyMatch[1]) : "";

    if (profileLink || igCacheKey) {
      candidates.push({
        type: "clip-card",
        node: card || node,
        href: profileLink?.href || "",
        igCacheKey
      });
    }
  }

  // Dedupe candidates by url/cache key.
  const uniq = new Map();
  for (const c of candidates) {
    const key = c.href || c.igCacheKey || String(Math.random());
    if (!uniq.has(key)) {
      uniq.set(key, c);
    }
  }

  return Array.from(uniq.values());
}

function collectVisibleReels(startDate, endDate, timeNodes, observed) {
  const rootInfo = getMessageRootInfo();
  const root = rootInfo.root;
  const links = extractReelCandidates(root);

  observed.rootSource = rootInfo.source;
  observed.candidatesTotal = links.length;
  for (const candidate of links) {
    const key = candidate.type || "unknown";
    observed.bySource[key] = (observed.bySource[key] || 0) + 1;
  }

  const map = new Map();

  for (const link of links) {
    const url = normalizeReelUrl(link.href, link);
    if (!url) {
      if (link.type === "clip-card" && link.igCacheKey) {
        const synthetic = `igdm://clip/${link.igCacheKey}`;
        observed.totalUrls.add(synthetic);

        const tsInfo = nearestTimestampInfo(link.node, timeNodes);
        const timestamp = tsInfo.date;
        rememberVisualTarget(observed, synthetic, link.node, tsInfo.node);
        if (!timestamp) {
          observed.missingTimestamp.add(synthetic);
          if (!observed.unknownCandidates.has(synthetic)) {
            observed.unknownCandidates.set(synthetic, {
              reelUrl: synthetic,
              messageTime: null,
              timestampEstimated: true,
              source: "clip-card"
            });
          }
          continue;
        }

        observed.withTimestamp.add(synthetic);
        if (timestamp < startDate || timestamp > endDate) {
          observed.outOfRange.add(synthetic);
          if (!observed.outOfRangeCandidates.has(synthetic)) {
            observed.outOfRangeCandidates.set(synthetic, {
              reelUrl: synthetic,
              messageTime: timestamp.toISOString(),
              timestampEstimated: false,
              source: "clip-card",
              outOfRange: true
            });
          }
          continue;
        }

        observed.inRange.add(synthetic);
        if (!map.has(synthetic)) {
          map.set(synthetic, {
            reelUrl: synthetic,
            messageTime: timestamp.toISOString(),
            timestampEstimated: false,
            source: "clip-card"
          });
        }
      }
      continue;
    }

    observed.totalUrls.add(url);

    const tsInfo = nearestTimestampInfo(link.node || link, timeNodes);
    const timestamp = tsInfo.date;
    rememberVisualTarget(observed, url, link.node || link, tsInfo.node);
    if (!timestamp) {
      observed.missingTimestamp.add(url);
      if (!observed.unknownCandidates.has(url)) {
        observed.unknownCandidates.set(url, {
          reelUrl: url,
          messageTime: null,
          timestampEstimated: true
        });
      }
      continue;
    }

    observed.withTimestamp.add(url);

    if (timestamp < startDate || timestamp > endDate) {
      observed.outOfRange.add(url);
      if (!observed.outOfRangeCandidates.has(url)) {
        observed.outOfRangeCandidates.set(url, {
          reelUrl: url,
          messageTime: timestamp.toISOString(),
          outOfRange: true
        });
      }
      continue;
    }

    observed.inRange.add(url);

    if (!map.has(url)) {
      map.set(url, {
        reelUrl: url,
        messageTime: timestamp.toISOString()
      });
    }
  }

  return map;
}

function getOldestVisibleDate() {
  const timeNodes = buildTimeNodes(new Date(), getMessageRootInfo().root);
  let oldest = null;

  for (const entry of timeNodes) {
    const date = entry.date;
    if (!date) {
      continue;
    }

    if (!oldest || date < oldest) {
      oldest = date;
    }
  }

  return oldest;
}

// Wait for Instagram to prepend new message nodes into the DOM.
// Starts listening BEFORE the scroll trigger so fast mutations aren't missed.
// Returns true if any child nodes were added within the timeout window.
// Resolves false immediately if the scan is cancelled or paused.
function waitForNewContent(root, timeoutMs) {
  return new Promise((resolve) => {
    let timer;
    let pollTimer;

    function finish(result) {
      clearTimeout(timer);
      clearInterval(pollTimer);
      observer.disconnect();
      resolve(result);
    }

    const observer = new MutationObserver((mutations) => {
      if (mutations.some((m) => m.addedNodes.length > 0)) {
        finish(true);
      }
    });
    observer.observe(root, { childList: true, subtree: true });

    // Poll every 100 ms so cancel/pause can abort the wait early.
    pollTimer = setInterval(() => {
      if (scanControl.cancelled || scanControl.paused) {
        finish(false);
      }
    }, 100);

    timer = setTimeout(() => finish(false), timeoutMs);
  });
}

// Spin-wait while paused; exits immediately on cancel.
async function waitWhilePaused() {
  while (scanControl.paused && !scanControl.cancelled) {
    await sleep(150);
  }
}

function dispatchPageUpKey(target) {
  if (!target || typeof target.dispatchEvent !== "function") {
    return;
  }

  const init = {
    key: "PageUp",
    code: "PageUp",
    keyCode: 33,
    which: 33,
    bubbles: true,
    cancelable: true
  };

  target.dispatchEvent(new KeyboardEvent("keydown", init));
  target.dispatchEvent(new KeyboardEvent("keyup", init));
}

function pulseScrollTarget(node) {
  if (!node || node === document || node === document.documentElement || node === document.body) {
    return;
  }

  const prevOutline = node.style.outline;
  const prevOffset = node.style.outlineOffset;
  node.style.outline = "2px solid #2dd4bf";
  node.style.outlineOffset = "-2px";
  window.setTimeout(() => {
    node.style.outline = prevOutline;
    node.style.outlineOffset = prevOffset;
  }, 520);
}

function ensureUserInputWatchers() {
  if (userInputState.attached) {
    return;
  }

  const markIntent = (event) => {
    if (event && event.isTrusted) {
      userInputState.lastIntentAt = Date.now();
    }
  };

  window.addEventListener("wheel", markIntent, { capture: true, passive: true });
  window.addEventListener("touchmove", markIntent, { capture: true, passive: true });
  window.addEventListener("pointerdown", markIntent, { capture: true, passive: true });
  window.addEventListener("keydown", (event) => {
    const key = String(event?.key || "");
    if (["PageUp", "PageDown", "ArrowUp", "ArrowDown", "Home", "End", " "].includes(key) && event.isTrusted) {
      userInputState.lastIntentAt = Date.now();
    }
  }, true);

  userInputState.attached = true;
}

async function triggerScrollToTop(container, pass) {
  ensureUserInputWatchers();

  // Don't fight with real user interaction; this avoids the "manual scroll snaps down" issue.
  if (Date.now() - userInputState.lastIntentAt < 1200) {
    overlayLog("User scrolling detected – auto-scroll briefly paused", "#60a5fa");
    return false;
  }

  const isDocScroller =
    container === document.scrollingElement ||
    container === document.documentElement ||
    container === document.body;

  const step = Math.max(240, Math.floor((container.clientHeight || window.innerHeight || 800) * 0.72));
  const bursts = Math.min(3 + Math.floor(pass / 30), 6);
  let visiblyMoved = false;

  pulseScrollTarget(container);

  // Mimic manual scrolling up in multiple bursts so Instagram behaves the same
  // as when the user scrolls with mouse wheel/page up.
  for (let i = 0; i < bursts; i += 1) {
    if (scanControl.cancelled || scanControl.paused) {
      break;
    }

    if (isDocScroller) {
      const before = window.scrollY || document.documentElement.scrollTop || 0;
      window.scrollBy({ top: -step, behavior: "smooth" });
      window.dispatchEvent(new WheelEvent("wheel", { deltaY: -step, bubbles: true, cancelable: true }));
      dispatchPageUpKey(document);
      await sleep(220);
      const after = window.scrollY || document.documentElement.scrollTop || 0;
      if (after < before - 1) {
        visiblyMoved = true;
      }
    } else {
      if (typeof container.focus === "function") {
        if (!container.hasAttribute("tabindex")) {
          container.setAttribute("tabindex", "-1");
        }
        try {
          container.focus({ preventScroll: true });
        } catch {
          container.focus();
        }
      }

      const beforeTop = container.scrollTop;
      if (typeof container.scrollBy === "function") {
        container.scrollBy({ top: -step, behavior: "smooth" });
      } else {
        container.scrollTop = Math.max(0, container.scrollTop - step);
      }
      container.dispatchEvent(new Event("scroll", { bubbles: true }));
      container.dispatchEvent(new WheelEvent("wheel", { deltaY: -step, bubbles: true, cancelable: true }));
      dispatchPageUpKey(container);
      if (document.activeElement && document.activeElement !== container) {
        dispatchPageUpKey(document.activeElement);
      }

      await sleep(220);
      if (container.scrollTop < beforeTop - 1) {
        visiblyMoved = true;
      } else {
        // Fallback: if the inner pane appears static, nudge the viewport upward
        // to provide visible movement and trigger global scroll listeners.
        const winBefore = window.scrollY || document.documentElement.scrollTop || 0;
        window.scrollBy({ top: -Math.max(120, Math.floor(step * 0.45)), behavior: "smooth" });
        await sleep(180);
        const winAfter = window.scrollY || document.documentElement.scrollTop || 0;
        if (winAfter < winBefore - 1) {
          visiblyMoved = true;
        }
      }
    }

    await sleep(160 + Math.min(pass * 8, 220));
  }

  return visiblyMoved;
}

async function scrollUpForHistory(container, pass) {
  const messageRoot = getMessageRoot();

  // Pass drives the patience window: early passes get 1.5 s, later passes up
  // to 4.5 s, because a long thread needs more time per network request.
  const waitMs = 1500 + Math.min(pass * 100, 3000);

  // Start observing BEFORE triggering so fast prepend events aren't missed.
  const contentLoadedPromise = waitForNewContent(messageRoot, waitMs);
  const visuallyMoved = await triggerScrollToTop(container, pass);
  let loaded = await contentLoadedPromise;

  // Retry once with a slightly longer wait to match manual "scroll again" behavior.
  if (!loaded && !scanControl.cancelled && !scanControl.paused && visuallyMoved) {
    const retryWait = 900 + Math.min(pass * 80, 1800);
    const retryPromise = waitForNewContent(messageRoot, retryWait);
    await triggerScrollToTop(container, pass + 1);
    loaded = await retryPromise;
  }

  return loaded;
}

async function scrollAnyContainer(containers, pass) {
  // Try each candidate container in priority order. Stop at the first one
  // that causes Instagram to load new content (MutationObserver fires).
  // Continuing to scroll additional containers after a successful load would
  // fight the message list and reset the scroll position mid-load.
  for (const container of containers) {
    const loaded = await scrollUpForHistory(container, pass);
    if (loaded) {
      return { moved: true, movedNames: [containerDebugName(container)] };
    }
  }

  return { moved: false, movedNames: [] };
}

function computeScanPercent(oldestVisibleDate, startDate, endDate, iteration, maxIterations) {
  if (oldestVisibleDate && startDate && endDate) {
    const span = endDate.getTime() - startDate.getTime();
    if (span > 0) {
      const covered = endDate.getTime() - oldestVisibleDate.getTime();
      const ratio = covered / span;
      return Math.max(1, Math.min(99, Math.round(ratio * 100)));
    }
  }

  return Math.max(1, Math.min(99, Math.round(((iteration + 1) / maxIterations) * 100)));
}

function emitScanProgress(payload) {
  updateScanOverlay(payload.status, payload.percent, payload);
  if (payload.phase === "after-scroll" && payload.newContent) {
    overlayLog(`→ Pass ${(payload.pass || 0) + 1} – loaded new messages | oldest: ${payload.oldestDate || "unknown"}`, "#8aafd4");
  } else if (payload.phase === "after-scroll" && payload.stallCount > 0) {
    overlayLog(`⚠ Pass ${(payload.pass || 0) + 1} – stall ${payload.stallCount}/${payload.maxStalls || 5}`, "#facc15");
  }
  chrome.runtime.sendMessage({
    type: "SCAN_PROGRESS",
    ...payload
  }).catch(() => {
    // Popup may be closed. Ignore when no listeners are active.
  });
}

function normalizeCurrentReelUrl() {
  return normalizeReelUrl(window.location.href, { type: "page", node: document.body }) || null;
}

function collectVisibleNormalReelUrls() {
  const urls = new Set();
  const current = normalizeCurrentReelUrl();
  if (current) {
    urls.add(current);
  }

  const activeVideo = getMostVisibleReelVideo();
  const localRoot = activeVideo?.closest?.("article, main, section, [role='main']");
  const scopedAnchors = localRoot
    ? Array.from(localRoot.querySelectorAll("a[href*='/reel/'], a[href*='/reels/'], a[href*='/p/'], a[href*='/tv/']"))
    : [];

  const fallbackAnchors = scopedAnchors.length > 0
    ? []
    : Array.from(document.querySelectorAll("a[href*='/reel/'], a[href*='/reels/'], a[href*='/p/'], a[href*='/tv/']"));

  const anchors = [...scopedAnchors, ...fallbackAnchors];

  for (const anchor of anchors) {
    const normalized = normalizeReelUrl(anchor.href, { type: "link", node: anchor });
    if (normalized) {
      urls.add(normalized);
    }
  }

  return Array.from(urls);
}

function clickNextReelButton() {
  const selectors = ["button", "[role='button']"];
  const nextPattern = /(next|التالي|suivant|weiter|siguiente|prossimo|sonraki|seguinte|avanti|dalej)/i;

  for (const selector of selectors) {
    const candidates = Array.from(document.querySelectorAll(selector));
    for (const btn of candidates) {
      const aria = btn.getAttribute?.("aria-label") || "";
      const title = btn.querySelector("title")?.textContent || "";
      const text = `${aria} ${title}`.trim();
      if (!text || !nextPattern.test(text)) {
        continue;
      }

      if (typeof btn.click === "function") {
        btn.click();
        return true;
      }
    }
  }

  return false;
}

function dispatchNextReelKeys() {
  const targets = [document.activeElement, document.body, document.documentElement, document].filter(Boolean);
  for (const target of targets) {
    if (!target || typeof target.dispatchEvent !== "function") {
      continue;
    }

    target.dispatchEvent(new KeyboardEvent("keydown", {
      key: "ArrowDown",
      code: "ArrowDown",
      keyCode: 40,
      which: 40,
      bubbles: true,
      cancelable: true
    }));
    target.dispatchEvent(new KeyboardEvent("keyup", {
      key: "ArrowDown",
      code: "ArrowDown",
      keyCode: 40,
      which: 40,
      bubbles: true,
      cancelable: true
    }));
    target.dispatchEvent(new KeyboardEvent("keydown", {
      key: "PageDown",
      code: "PageDown",
      keyCode: 34,
      which: 34,
      bubbles: true,
      cancelable: true
    }));
    target.dispatchEvent(new KeyboardEvent("keyup", {
      key: "PageDown",
      code: "PageDown",
      keyCode: 34,
      which: 34,
      bubbles: true,
      cancelable: true
    }));
  }
}

function getMostVisibleReelVideo() {
  const videos = Array.from(document.querySelectorAll("video"));
  let best = null;
  let bestArea = 0;

  for (const video of videos) {
    const rect = video.getBoundingClientRect();
    const visibleW = Math.max(0, Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0));
    const visibleH = Math.max(0, Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0));
    const area = visibleW * visibleH;
    if (area > bestArea) {
      bestArea = area;
      best = video;
    }
  }

  return best;
}

function findReelScrollTarget() {
  const activeVideo = getMostVisibleReelVideo();
  let node = activeVideo;

  while (node && node !== document.body) {
    if (isScrollable(node)) {
      return node;
    }

    const role = node.getAttribute?.("role") || "";
    if (role === "group" || role === "presentation") {
      const container = node.closest("div");
      if (container && typeof container.scrollBy === "function") {
        return container;
      }
    }

    node = node.parentElement;
  }

  const scrollers = getScrollableContainers();
  return scrollers[0] || document.scrollingElement || document.documentElement;
}

function getActiveReelSignature() {
  const pageUrl = normalizeCurrentReelUrl() || window.location.href;
  const activeVideo = getMostVisibleReelVideo();
  const videoSrc = activeVideo?.currentSrc || activeVideo?.src || "";
  const player = activeVideo?.closest?.("[data-instancekey], [aria-label='Video player']");
  const playerKey = player?.getAttribute?.("data-instancekey") || "";
  return `${pageUrl}|${videoSrc}|${playerKey}`;
}

function nudgeReelDown(target) {
  const delta = Math.max(260, Math.floor(window.innerHeight * 0.7));
  const eventInit = { deltaY: delta, bubbles: true, cancelable: true };

  if (target && typeof target.scrollBy === "function") {
    target.scrollBy({ top: delta, behavior: "auto" });
    target.dispatchEvent(new WheelEvent("wheel", eventInit));
    target.dispatchEvent(new Event("scroll", { bubbles: true }));
  }

  window.scrollBy({ top: Math.max(160, Math.floor(delta * 0.45)), behavior: "auto" });
  window.dispatchEvent(new WheelEvent("wheel", eventInit));
}

function extractCurrentPageTitle() {
  const ogTitle = document.querySelector("meta[property='og:title']")?.getAttribute("content") || "";
  if (ogTitle.trim()) {
    return ogTitle.replace(/&amp;/g, "&").trim();
  }

  const titleTag = document.querySelector("title")?.textContent || "";
  const cleaned = titleTag.replace(/\s*\|\s*Instagram\s*$/i, "").trim();
  return cleaned || null;
}

async function moveToNextReel(previousUrl, speedLevel = "balanced") {
  const speedConfig = {
    fast: { timeout: 1200, pollInterval: 50, interStepSleep: 30 },
    balanced: { timeout: 1800, pollInterval: 70, interStepSleep: 60 },
    safe: { timeout: 2800, pollInterval: 120, interStepSleep: 150 }
  };

  const config = speedConfig[speedLevel] || speedConfig.balanced;
  const previousSignature = getActiveReelSignature();
  const target = findReelScrollTarget();
  const clicked = clickNextReelButton();
  dispatchNextReelKeys();
  nudgeReelDown(target);

  if (!clicked) {
    // Retry nudges to mimic manual wheel scrolling in reels feed.
    nudgeReelDown(target);
  }

  const timeoutAt = Date.now() + config.timeout;
  while (Date.now() < timeoutAt) {
    if (scanControl.cancelled || scanControl.paused) {
      return false;
    }

    const current = normalizeCurrentReelUrl();
    const signature = getActiveReelSignature();
    if ((current && current !== previousUrl) || (signature && signature !== previousSignature)) {
      return true;
    }

    await sleep(config.pollInterval);
  }

  return false;
}

async function collectNormalReels(targetCountRaw, maxStepsRaw, speedLevel = "balanced") {
  const speedConfig = {
    fast: { timeout: 1200, pollInterval: 50, interStepSleep: 30 },
    balanced: { timeout: 1800, pollInterval: 70, interStepSleep: 60 },
    safe: { timeout: 2800, pollInterval: 120, interStepSleep: 150 }
  };

  const config = speedConfig[speedLevel] || speedConfig.balanced;
  const targetCount = Math.max(1, Math.min(500, Number.parseInt(targetCountRaw, 10) || 10));
  const requestedSteps = Number.parseInt(maxStepsRaw, 10);
  const maxSteps = Number.isFinite(requestedSteps) && requestedSteps > 0
    ? Math.min(2200, requestedSteps)
    : Math.min(2200, Math.max(60, targetCount * 14));

  const reels = new Map();
  const streamed = new Set();
  let stallCount = 0;
  const maxStalls = 8;

  for (let step = 0; step < maxSteps; step += 1) {
    if (scanControl.paused) {
      emitScanProgress({
        percent: Math.min(99, Math.round((reels.size / targetCount) * 100)),
        foundCount: reels.size,
        detectedCount: reels.size,
        pass: step,
        maxPasses: maxSteps,
        phase: "paused",
        status: `Paused while collecting reels (${reels.size}/${targetCount})`
      });
      await waitWhilePaused();
    }

    if (scanControl.cancelled) {
      break;
    }

    let added = 0;
    const visualTarget = document.querySelector("article, main, section") || document.body;
    const currentUrl = normalizeCurrentReelUrl();
    const currentTitle = extractCurrentPageTitle();
    const visibleUrls = collectVisibleNormalReelUrls();
    for (const url of visibleUrls) {
      if (reels.size >= targetCount) {
        break;
      }

      if (!reels.has(url)) {
        const index = reels.size + 1;
        reels.set(url, {
          reelUrl: url,
          messageTime: `normal_${String(index).padStart(4, "0")}`,
          reelTitle: url === currentUrl ? currentTitle : null,
          source: "normal-reels"
        });
        added += 1;
        cueReelVisuals({ reelNode: visualTarget, dateNode: null }, reels.size);
      }
    }

    const batchToStream = [];
    for (const [url, reel] of reels.entries()) {
      if (streamed.has(url)) {
        continue;
      }

      streamed.add(url);
      batchToStream.push(reel);
    }

    if (batchToStream.length > 0) {
      chrome.runtime.sendMessage({
        type: "SCAN_REELS_BATCH",
        pass: step,
        chatLabel: "reels feed",
        reels: batchToStream
      }).catch(() => {
        // Ignore if background listener is transiently unavailable.
      });
    }

    const progress = Math.min(99, Math.round((reels.size / targetCount) * 100));
    emitScanProgress({
      percent: progress,
      foundCount: reels.size,
      detectedCount: reels.size,
      pass: step,
      maxPasses: maxSteps,
      phase: "normal-reels",
      stallCount,
      maxStalls,
      status: `Collected ${reels.size}/${targetCount} reels${added > 0 ? ` (+${added})` : ""}...`
    });

    if (reels.size >= targetCount) {
      break;
    }

    const before = normalizeCurrentReelUrl();
    const moved = await moveToNextReel(before, speedLevel);
    stallCount = moved ? 0 : stallCount + 1;

    if (moved) {
      const afterUrl = normalizeCurrentReelUrl();
      const afterTitle = extractCurrentPageTitle();
      if (afterUrl && reels.has(afterUrl) && afterTitle && !reels.get(afterUrl).reelTitle) {
        reels.get(afterUrl).reelTitle = afterTitle;
      }
    }

    emitScanProgress({
      percent: progress,
      foundCount: reels.size,
      detectedCount: reels.size,
      pass: step,
      maxPasses: maxSteps,
      phase: "after-scroll",
      newContent: moved,
      stallCount,
      maxStalls,
      oldestDate: normalizeCurrentReelUrl() || "reels",
      status: moved
        ? `Step ${step + 1}/${maxSteps} · moved to next reel · ${reels.size}/${targetCount} queued`
        : `Step ${step + 1}/${maxSteps} · waiting · stall ${stallCount}/${maxStalls} · ${reels.size}/${targetCount} queued`
    });

    if (stallCount >= maxStalls) {
      overlayLog(`Stall while moving to next reel (${stallCount}/${maxStalls})`, "#facc15");
      break;
    }

    await sleep(config.interStepSleep);
  }

  return {
    reels: Array.from(reels.values()).slice(0, targetCount),
    stalled: stallCount >= maxStalls,
    requestedCount: targetCount
  };
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg.type === "SCAN_CONTROL") {
    scanControl.paused = Boolean(msg.paused);
    scanControl.cancelled = Boolean(msg.cancelled);
    // Update the overlay pause button label to stay in sync with popup.
    const pauseBtn = document.getElementById("igdm-pause-btn");
    if (pauseBtn) {
      pauseBtn.textContent = scanControl.paused ? "▶ Resume" : "⏸ Pause";
    }
    sendResponse({ ok: true });
    return;
  }

  if (msg.type === "DEBUG_SCAN_SNAPSHOT") {
    try {
      const now = new Date();
      const rootInfo = getMessageRootInfo();
      const timeNodes = buildTimeNodes(now, rootInfo.root);
      const candidates = extractReelCandidates(rootInfo.root);

      const bySource = {};
      const sample = [];
      let normalizedCount = 0;
      let withTimestamp = 0;
      let withoutTimestamp = 0;

      for (const candidate of candidates) {
        const key = candidate.type || "unknown";
        bySource[key] = (bySource[key] || 0) + 1;

        const url = normalizeReelUrl(candidate.href, candidate);
        const synthetic = candidate.igCacheKey ? `igdm://clip/${candidate.igCacheKey}` : "";
        const normalized = url || synthetic;
        if (!normalized) {
          continue;
        }

        normalizedCount += 1;
        const ts = nearestTimestamp(candidate.node || candidate, timeNodes);
        if (ts) {
          withTimestamp += 1;
        } else {
          withoutTimestamp += 1;
        }

        if (sample.length < 10) {
          sample.push(normalized);
        }
      }

      sendResponse({
        ok: true,
        chatLabel: getChatLabel(),
        messageRootSource: rootInfo.source,
        candidateCount: candidates.length,
        candidateSources: bySource,
        normalizedCount,
        withTimestamp,
        withoutTimestamp,
        timeNodes: timeNodes.length,
        sampleKeys: sample
      });
    } catch (error) {
      sendResponse({ ok: false, error: error.message || String(error) });
    }
    return;
  }

  if (msg.type !== "COLLECT_REELS") {
    if (msg.type !== "COLLECT_NORMAL_REELS") {
      return;
    }

    (async () => {
      try {
        scanControl.paused = false;
        scanControl.cancelled = false;

        const initialUrl = normalizeCurrentReelUrl();
        if (!initialUrl) {
          throw new Error("Open a concrete Instagram reel URL first (for example /reels/<id>)."
          );
        }

        const targetCount = Math.max(1, Math.min(500, Number.parseInt(msg.targetCount, 10) || 10));

        emitScanProgress({
          percent: 0,
          foundCount: 0,
          detectedCount: 0,
          scanMode: "normal-reels",
          pass: 0,
          maxPasses: Math.min(2200, Math.max(60, targetCount * 14)),
          phase: "start",
          status: `Scanning reels feed for ${targetCount} reel${targetCount !== 1 ? "s" : ""}...`
        });

        const collected = await collectNormalReels(targetCount, msg.maxScrollPasses, msg.scrollSpeed);

        if (scanControl.cancelled) {
          emitScanProgress({
            percent: 100,
            foundCount: collected.reels.length,
            detectedCount: collected.reels.length,
            scanMode: "normal-reels",
            phase: "cancelled",
            status: `Cancelled – ${collected.reels.length} reel${collected.reels.length !== 1 ? "s" : ""} collected.`
          });
          sendResponse({
            ok: true,
            cancelled: true,
            chatLabel: "reels feed",
            diagnostics: {
              totalReelLinksSeen: collected.reels.length,
              requestedCount: collected.requestedCount,
              stalled: collected.stalled
            },
            reels: collected.reels
          });
          hideScanOverlay(700);
          return;
        }

        emitScanProgress({
          percent: 100,
          foundCount: collected.reels.length,
          detectedCount: collected.reels.length,
          scanMode: "normal-reels",
          phase: collected.stalled ? "stalled" : "completed",
          status: collected.stalled
            ? `Stopped after reaching end/duplicate zone. Collected ${collected.reels.length} reel${collected.reels.length !== 1 ? "s" : ""}.`
            : `Scan complete. Collected ${collected.reels.length} reel${collected.reels.length !== 1 ? "s" : ""}.`
        });

        sendResponse({
          ok: true,
          chatLabel: "reels feed",
          diagnostics: {
            totalReelLinksSeen: collected.reels.length,
            requestedCount: collected.requestedCount,
            stalled: collected.stalled
          },
          reels: collected.reels
        });
        hideScanOverlay();
      } catch (error) {
        updateScanOverlay(error.message || String(error), 100);
        hideScanOverlay(1600);
        sendResponse({ ok: false, error: error.message || String(error) });
      }
    })();

    return true;
  }

  (async () => {
    try {
      // Reset control flags at the start of every new job.
      scanControl.paused = false;
      scanControl.cancelled = false;

      const startDate = parseIso(msg.startIso);
      const endDate = parseIso(msg.endIso);
      const maxIterations = 400;
      const maxStalls = 5;

      if (!startDate || !endDate) {
        throw new Error("Invalid date range.");
      }

      const containers = getScrollableContainers();
      const found = new Map();
      const chatLabel = getChatLabel();
      const observed = {
        totalUrls: new Set(),
        withTimestamp: new Set(),
        missingTimestamp: new Set(),
        outOfRange: new Set(),
        outOfRangeCandidates: new Map(),
        inRange: new Set(),
        unknownCandidates: new Map(),
        visualTargets: new Map(),
        rootSource: "",
        candidatesTotal: 0,
        bySource: {}
      };
      const now = new Date();
      const rootInfo = getMessageRootInfo();

      emitScanProgress({
        percent: 0,
        foundCount: 0,
        detectedCount: 0,
        chatLabel,
        scanMode: "dm-range",
        pass: 0,
        maxPasses: maxIterations,
        phase: "start",
        status: `Scanning ${chatLabel}… (${containers.length} container${containers.length !== 1 ? "s" : ""} found)`
      });

      let stallCount = 0;
      let lastSignature = "";
      let progressFloor = 0;
      const streamedUrls = new Set();

      for (let iteration = 0; iteration < maxIterations; iteration += 1) {
        // Pause – hold here until resumed or cancelled.
        if (scanControl.paused) {
          emitScanProgress({
            percent: progressFloor,
            foundCount: streamedUrls.size,
            detectedCount: observed.totalUrls.size,
            chatLabel,
            pass: iteration,
            maxPasses: maxIterations,
            phase: "paused",
            stallCount,
            maxStalls,
            status: `⏸ Paused at pass ${iteration + 1}…`
          });
          await waitWhilePaused();
          emitScanProgress({
            percent: progressFloor,
            foundCount: streamedUrls.size,
            detectedCount: observed.totalUrls.size,
            chatLabel,
            pass: iteration,
            maxPasses: maxIterations,
            phase: "resumed",
            stallCount,
            maxStalls,
            status: `▶ Resumed at pass ${iteration + 1}…`
          });
        }

        if (scanControl.cancelled) {
          break;
        }

        const timeNodes = buildTimeNodes(now, rootInfo.root);
        const visible = collectVisibleReels(startDate, endDate, timeNodes, observed);
        for (const [key, value] of visible.entries()) {
          if (!found.has(key)) {
            found.set(key, value);
          }
        }

        // Stream reels incrementally while scanning:
        // 1) in-range reels (found map)
        // 2) unknown-timestamp reels (fallback candidates) so the user can
        //    still download one-by-one even when IG omits message time labels.
        const batchToStream = [];
        for (const [key, value] of found.entries()) {
          if (!streamedUrls.has(key)) {
            streamedUrls.add(key);
            batchToStream.push(value);
          }
        }
        for (const [key, value] of observed.unknownCandidates.entries()) {
          if (!streamedUrls.has(key)) {
            streamedUrls.add(key);
            batchToStream.push(value);
          }
        }

        if (batchToStream.length > 0) {
          const newCount = streamedUrls.size;
          for (const item of batchToStream.slice(0, 6)) {
            const key = item?.reelUrl;
            const target = key ? observed.visualTargets.get(key) : null;
            cueReelVisuals(target, newCount);
          }

          chrome.runtime.sendMessage({
            type: "SCAN_REELS_BATCH",
            pass: iteration,
            chatLabel,
            reels: batchToStream
          }).catch(() => {
            // Ignore if background/popup listener is transiently unavailable.
          });
        }

        const oldestVisibleDate = getOldestVisibleDate();
        const detectedCount = observed.totalUrls.size;
        const computedProgress = computeScanPercent(oldestVisibleDate, startDate, endDate, iteration, maxIterations);
        const progress = Math.max(progressFloor, computedProgress);
        progressFloor = progress;
        const oldestDate = oldestVisibleDate ? oldestVisibleDate.toLocaleDateString() : null;

        if (oldestVisibleDate && oldestVisibleDate <= startDate) {
          emitScanProgress({
            percent: 99,
            foundCount: streamedUrls.size,
            detectedCount,
            chatLabel,
            pass: iteration,
            maxPasses: maxIterations,
            phase: "reached-start-date",
            stallCount: 0,
            maxStalls,
            oldestDate,
            status: `Reached start date in ${chatLabel}. Finishing…`
          });
          break;
        }

        const signature = [
          observed.totalUrls.size,
          found.size,
          timeNodes.length,
          oldestVisibleDate ? oldestVisibleDate.toISOString() : "none"
        ].join("|");

        const scrollResult = await scrollAnyContainer(containers, iteration);

        // Stall only when the scroll triggered no DOM additions AND the
        // visible state is identical to last iteration.
        if (!scrollResult.moved && signature === lastSignature) {
          stallCount += 1;
        } else {
          stallCount = 0;
        }

        emitScanProgress({
          percent: progress,
          foundCount: streamedUrls.size,
          detectedCount,
          chatLabel,
          pass: iteration,
          maxPasses: maxIterations,
          phase: "after-scroll",
          stallCount,
          maxStalls,
          oldestDate,
          newContent: scrollResult.moved,
          status: scrollResult.moved
            ? `Pass ${iteration + 1}/${maxIterations} · loaded older messages · ${detectedCount} detected · ${streamedUrls.size} queued`
            : `Pass ${iteration + 1}/${maxIterations} · waiting · stall ${stallCount}/${maxStalls} · ${detectedCount} detected · ${streamedUrls.size} queued`
        });

        lastSignature = signature;
        if (stallCount >= maxStalls) {
          emitScanProgress({
            percent: 99,
            foundCount: streamedUrls.size,
            detectedCount,
            chatLabel,
            pass: iteration,
            maxPasses: maxIterations,
            phase: "stalled",
            stallCount,
            maxStalls,
            oldestDate,
            status: `Reached end of history in ${chatLabel}. Finishing…`
          });
          break;
        }
      }

      let reels = Array.from(found.values()).sort((a, b) => {
        const aTime = a.messageTime || "";
        const bTime = b.messageTime || "";
        return aTime.localeCompare(bTime);
      });

      const unknownFallbackUsed = reels.length === 0 && observed.unknownCandidates.size > 0;
      const outOfRangeFallbackUsed = reels.length === 0 && observed.outOfRangeCandidates.size > 0;

      if (outOfRangeFallbackUsed) {
        reels = Array.from(observed.outOfRangeCandidates.values());
      } else if (unknownFallbackUsed) {
        reels = Array.from(observed.unknownCandidates.values());
      }

      // If cancelled, surface what was already found rather than discarding.
      if (scanControl.cancelled) {
        overlayLog(`\u2715 Cancelled \u2013 returning ${reels.length} reels collected so far`, "#f87171");
        emitScanProgress({ percent: 100, foundCount: streamedUrls.size, detectedCount: observed.totalUrls.size, chatLabel, phase: "cancelled", status: `Cancelled \u2013 ${streamedUrls.size} queued so far.` });
        sendResponse({ ok: true, cancelled: true, chatLabel, diagnostics: {}, reels });
        hideScanOverlay(800);
        return;
      }

      emitScanProgress({
        percent: 100,
        foundCount: streamedUrls.size,
        detectedCount: observed.totalUrls.size,
        chatLabel,
        phase: "completed",
        status: outOfRangeFallbackUsed
          ? `No reels in date range. Using ${reels.length} detected reels outside range in ${chatLabel}.`
          : unknownFallbackUsed
            ? `Scan complete in ${chatLabel}. Found ${reels.length} reels with missing timestamps.`
            : `Scan complete in ${chatLabel}. Found ${reels.length} reels in range.`
      });

      sendResponse({
        ok: true,
        chatLabel,
        diagnostics: {
          messageRootSource: observed.rootSource,
          candidatesTotal: observed.candidatesTotal,
          candidateSources: observed.bySource,
          totalReelLinksSeen: observed.totalUrls.size,
          reelLinksWithTimestamp: observed.withTimestamp.size,
          reelLinksWithoutTimestamp: observed.missingTimestamp.size,
          reelLinksOutOfRange: observed.outOfRange.size,
          reelLinksInRange: observed.inRange.size,
          outOfRangeFallbackUsed,
          outOfRangeFallbackCount: observed.outOfRangeCandidates.size,
          unknownFallbackUsed,
          unknownFallbackCount: observed.unknownCandidates.size
        },
        reels
      });
      hideScanOverlay();
    } catch (error) {
      updateScanOverlay(error.message || String(error), 100);
      hideScanOverlay(1800);
      sendResponse({
        ok: false,
        error: error.message || String(error)
      });
    }
  })();

  return true;
});
