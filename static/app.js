const state = {
  alertsStatus: null,
  alertsStatusInFlight: false,
  notifySubscribed: false,
  notifyBusy: false,
  notifyMessage: "",
  interval: 1000,
  timer: null,
  statusTimer: null,
  staleTimer: null,
  clientCheckTimer: null,
  clientCheckDebounceTimer: null,
  clientCheckInFlight: false,
  pendingClientCheckOptions: null,
  pendingClientCheckPromise: null,
  pendingClientCheckResolve: null,
  transientStatusTimer: null,
  controlArmedAction: null,
  controlArmTimer: null,
  updatePollTimer: null,
  paused: false,
  stream: null,
  streamFallback: false,
  streamFailures: 0,
  lastStreamAtMS: 0,
  streamReconnects: 0,
  metricsInFlight: false,
  settingsInFlight: false,
  settingsRequestSeq: 0,
  issuesExpanded: false,
  issueMessages: [],
  clientIssueMessages: [],
  displayIssueMessages: [],
  metricIssueMessages: [],
  settingsIssueMessages: [],
  // "fetch" (a GET lost a race and told us nothing) or "update" (a POST the
  // user made did not save). Only the first is safe for the status poll to
  // clear -- see clearSettingsFetchIssue.
  settingsIssueKind: "",
  statusIssueMessages: [],
  alertsExpanded: false,
  alertMessages: [],
  staleDashboardBuild: "",
  // Pairing (see "Pairing" near the end): the last /api/pair/state answer,
  // whether the pairing screen holds the app, and the "Paired devices" panel.
  pairing: null,
  pairingLocked: false,
  // pairingViewOnly: an unpaired browser on the host itself. The agent passes
  // its reads (loopback, no proxy), so it gets the dashboard without a PIN;
  // its controls open the PIN form instead of a request that would 401.
  pairingViewOnly: false,
  // hostLocked: the host in view is a peer refusing this agent (423); its
  // metrics stop until it is paired or left. hostPair is its PIN dialog.
  hostLocked: false,
  hostPair: null,
  hostPairSubmitting: false,
  pairingCheckInFlight: false,
  pairingCheckedAtMS: 0,
  pairingSubmitting: false,
  pairedDevices: [],
  pairedDevicesInFlight: false,
  pairingWindow: null,
  // The PIN a pairing link carried (#pair=123456), taken at load, and
  // whether there was one, which outlives the PIN once it is used.
  pairingLinkPIN: "",
  pairingLinkSeen: false,
  // On iPhone and iPad a browser tab shows the Home Screen card before the
  // PIN form; this is the "Pair this browser instead" choice.
  pairInBrowser: false,
  // The PIN form is filled in and focused once, the first time it shows.
  pairFormReady: false,
  pairingArmedID: "",
  pairingArmTimer: null,
  lastProcesses: null,
  staticRefreshInFlight: false,
  lastMetricsAtMS: 0,
  lastMetricTimestampMS: 0,
  lastCollectionDurationMS: null,
  connectionKind: "loading",
  wakeLock: null,
  wakeWanted: false,
  // updateAvailable is the latest "update available" status from /api/status.
  // updateApplying flips true after a successful POST /api/update (the agent
  // returns 202 and the dashboard waits for the staleness reload).
  updateAvailable: false,
  updateLatestVersion: "",
  updateURL: "",
  updateApplying: false,
  updateMessage: "",
  // updateApplyingFromVersion is the agent version we were running when the
  // apply started. The agent reporting anything else means the swap landed, so
  // the "Updating..." state can be left even if the service-worker reload has
  // not fired yet. updateWatchdogTimer is the always-armed escape hatch.
  updateApplyingFromVersion: "",
  updateWatchdogTimer: null,
  // updateLastApplyAt is the finish time of the Linux root updater's last run
  // (update.last_apply) as last seen, and updateApplyBaseline its value when
  // Update was tapped. A different finish time while applying is this
  // update's own result. Host times compared as strings, never with this
  // device's clock.
  updateLastApplyAt: "",
  updateApplyBaseline: "",
  // updateCheckUnsupported latches once the agent answers the status-strip
  // tap's POST /api/update/check with 404 or 405: an older agent behind a
  // newer cached shell has no such route.
  updateCheckUnsupported: false,
  autoShellRefreshAttempted: false,
  // agentVersion is the running binary's version tag from /api/status, and
  // agentChannel is "release" for a real vX.Y.Z tag or "dev" for an untagged
  // `go build`. A dev build never self-updates, so the channel also decides
  // whether any update UI is shown at all.
  agentVersion: "",
  agentChannel: "",
  // Host metrics history in the agent's 5 s peak buckets ({t, cpu, mem, gpu,
  // net_rx, net_tx}, oldest first). Seeded from /api/history on load, resume
  // and host switch, then extended by every rendered frame.
  historyPoints: [],
  historyStepMS: 5000,
  historyRetentionMS: 900000,
  // Latches off on a 404 (an agent older than the route) until a host switch.
  historySupported: true,
  historyInFlight: false,
  historyRenderedAtMS: 0,
  historyRenderedBucket: 0,
  // quotaSupported starts true (unknown) and latches false on the first
  // /api/quota response that says the host is unconfigured (or 404s). An
  // unconfigured host -- every public-release user -- then stops asking
  // entirely rather than emitting a 404 a minute forever. Trade-off: a host
  // that installs Claude Code mid-session needs a reload to see the page.
  quotaSupported: true,
  quotaInFlight: false,
  quotaPayload: null,
  // quotaReceivedAtMS is when THIS client received that payload. age_seconds in
  // the payload was measured by the agent at fetch time and never moves again,
  // so without a local receipt time a page that has stopped refreshing keeps
  // reporting the freshness it had when it last succeeded.
  quotaReceivedAtMS: 0,
  // Codex usage has its own capability latch because mixed-version agents may
  // support Claude quota but not the newer local Codex transcript route.
  codexUsageSupported: true,
  codexUsageInFlight: false,
  codexUsagePayload: null,
  codexUsageReceivedAtMS: 0,
  // Gemini CLI usage has its own capability latch for mixed-version agents.
  geminiUsageSupported: true,
  geminiUsageInFlight: false,
  geminiUsagePayload: null,
  geminiUsageReceivedAtMS: 0,
  // The shared seven-day token chart: the days drawn, which providers they
  // stack, the newest day's total (the page header's "today"), and the day
  // whose breakdown shows under the chart.
  tokenDays: [],
  tokenProviders: [],
  tokenTodayTotal: null,
  tokenDaySelected: "",
  // Host switching. hostID "" is the agent that served this app (plain /api/*
  // routes); any other id is a peer that agent relays to through
  // /api/hosts/<id>/*. hostGeneration bumps on every switch, so a response
  // that left against the previous host is dropped on arrival.
  hostID: "",
  hostGeneration: 0,
  hosts: [],
  hostsDiscovery: null,
  hostsInFlight: false,
  hostsRetryTimer: null,
  hostSheetOpen: false,
  // A peer's own warn thresholds (host-side config on that machine), applied
  // while viewing it. Dim/shift stay with the serving agent: they describe
  // this display, whichever host is on it.
  hostThresholds: null,
  // The GPU guard alarm hidden by a tap: until when, and for which host id.
  gpuAlarmSnoozedUntilMS: 0,
  gpuAlarmSnoozedHost: null,
  settings: {
    dim: false,
    shift: true,
    panel: "all",
    thresholds: {
      cpu_warn: 70,
      memory_warn: 70,
      disk_warn: 70,
      gpu_warn: 70,
      temp_warn_c: 70,
    },
  },
};

const refreshOptionsMS = [250, 500, 1000, 2000];
const panelOptions = ["all", "performance", "storage", "network", "sensors", "gpu"];
const dashboardBuild = "sysmon-static-v188";
const netRingReferenceBytesPerSecond = 125000000;
const netRingWarnPercent = 90;
// clockRingReferenceMHz is the fallback ceiling for the CPU inner ring when the
// CPU's max/boost clock isn't reported, so the ring still has a sensible 0-100
// scale. ~5 GHz covers current desktop boost clocks.
const clockRingReferenceMHz = 5000;
const defaultThresholds = {
  cpu_warn: 70,
  memory_warn: 70,
  disk_warn: 70,
  gpu_warn: 70,
  temp_warn_c: 70,
};
const thresholdTargets = [
  { key: "cpu_warn", label: "CPU", unit: "%", min: 50, max: 90, step: 5 },
  { key: "memory_warn", label: "RAM", unit: "%", min: 50, max: 90, step: 5 },
  { key: "disk_warn", label: "Disk", unit: "%", min: 50, max: 90, step: 5 },
  { key: "gpu_warn", label: "GPU", unit: "%", min: 50, max: 90, step: 5 },
  { key: "temp_warn_c", label: "Temp", unit: "C", min: 50, max: 90, step: 5 },
];
// Host-control toolbar. Each action maps to a fixed button id (looked up via
// getElementById, never querySelectorAll) so the verifier's DOM mock can wire
// them. Refresh interval + warn thresholds are deliberately NOT here -- they are
// host-side config (CLI flags / env), not touch controls.
const controlButtonIDs = {
  mic_mute: "micCtl",
  camera_toggle: "cameraCtl",
  media_toggle: "mediaCtl",
  volume_mute: "volumeCtl",
  lock_screen: "lockCtl",
};
const controlActionLabels = {
  mic_mute: "Microphones",
  camera_toggle: "Camera",
  media_toggle: "Media",
  volume_mute: "Speaker",
  lock_screen: "Screen",
};
const pendingControlActions = new Set();
let lastAvailableControls = new Set();
// Toggles whose resulting state the host reports on the stream. While one is
// in flight its button shows a busy mark in place of a state, and once the
// host confirms the result, readings sampled before the toggle may not paint
// over it (see controlReadingMayPaint).
const syncedControlActions = new Set(["mic_mute", "camera_toggle", "volume_mute"]);
const controlSync = new Map();
// Latest reading per synced toggle, kept even while it is not painted. A host
// on an older build never reports one, which is how the flow tells it apart.
const hostControlReadings = new Map();
// How long a confirmed result outranks contrary readings. After a toggle the
// agent resamples at once, so agreement normally arrives well inside this.
const controlSettleMS = 4000;
// Above the agent's 8 s control budget plus the relay's extra second: giving
// up earlier reports "timed out" for a toggle that then lands.
const controlRequestTimeoutMS = 10000;
// updateDismissedKey returns the localStorage key for a per-version update
// dismissal. Dismissing vX.Y.Z once keeps the banner quiet across reloads until
// a newer version ships (then the new tag changes the key and the banner
// re-appears, by design, so the user hears about each new release once).
const updateDismissedKeyPrefix = "sysmon:update-dismissed-";
const metricsTimeoutMS = 4500;
// Auxiliary (status/settings/quota/client-check) budget. Deliberately LONGER
// than metricsTimeoutMS: at load these fire as a burst alongside the service
// worker's cache.addAll, so on HTTP/1.1 (plain http://host:9099, six sockets)
// an auxiliary request can sit queued behind /api/metrics. A budget shorter
// than the metrics fetch ahead of it in the queue times out on queueing alone,
// which is what pinned a false "settings unavailable: Request timed out" in
// the issues panel. Also covers a phone resuming the PWA while Tailscale
// re-establishes the tunnel.
const auxiliaryTimeoutMS = 5000;
// Mirrors quotaStaleAfter in quota.go. The agent sets payload.stale from the
// age it measured when it answered; this is the same judgment applied to the
// age the payload has reached while this client has been holding it.
const quotaStaleAfterSeconds = 900;
// Number of consecutive EventSource failures (with no recovery in between)
// before we abandon the live /api/stream and fall back to polling /api/metrics
// for the rest of the session. A successful open/message resets the counter, so
// transient blips that recover never demote us; persistent failure does.
const streamFailureLimit = 3;
// How long an open /api/stream may go silent before the dashboard treats the
// connection as dead and rebuilds it. The sampler publishes a snapshot every
// fast-lane tick (~5 Hz by default), so this is ~75 missed frames -- silence
// this long is a dead socket, never a quiet one. The server's keepalive comments
// are deliberately not a liveness signal here: EventSource never surfaces them
// as message events, so only real data frames can reset this timer.
const streamSilenceLimitMS = 15000;
const clientCheckIntervalMS = 30000;
const clientCheckStaleAfterMS = clientCheckIntervalMS * 3;
const clientCheckDebounceMS = 500;
// controlArmWindowMS is how long the Lock Screen button stays armed after the
// first tap before it auto-disarms. The armed label ("Confirm?") is the
// authoritative affordance; this is short enough that an accidental arm does
// not linger but long enough to land the confirming second tap.
const controlArmWindowMS = 3000;
const collapsedIssueLimit = 5;
// Memory pressure (pressure.go) is measured differently on each OS: Linux
// reports PSI stall time, Windows the commit charge against its commit limit.
// The two are on different scales (a healthy Windows host commits 50-70%, a
// healthy Linux host stalls under 1%), so the dashboard never shows either
// number under the shared name. Each is judged against these fixed limits into
// one level, "Pressure low", "high" or "critical", on both OSs; the reading
// itself is named only in the tooltip and the alert ("commit", "stall some",
// "stall full"). Critical is where the alert fires: commit near its limit is
// when Windows allocations start failing, and a "full" stall means no task
// made progress for that share of the last 10 s. Fixed and high, so neither
// becomes an alert that never clears on a host that simply runs warm.
const commitHighPercent = 80;
const commitCriticalPercent = 90;
const stallSomeHighPercent = 10;
const stallFullCriticalPercent = 10;
const memoryPressureLevels = ["low", "high", "critical"];
const sparklineSampleLimit = 24;
// History shows 15 minutes as 90 bars of two 5 s buckets each.
const historyPanelSlots = 90;
const historyPanelSpan = 2;
const historyKeys = ["cpu", "mem", "gpu", "net_rx", "net_tx", "disk"];
const wakePreferenceKey = "sysmon:wake-wanted";
const hostPreferenceKey = "sysmon:host";
// Mirrors localHostID in peers.go.
const localHostID = "local";
// While the host picker is open and the agent reports a scan still running,
// ask again after this long so the list fills in.
const hostsScanRetryMS = 2500;
const osLabels = { windows: "Windows", linux: "Linux", darwin: "macOS" };

let pagerRefresh = null;
let pagerGoTo = null;

// Per-process "App details" page UI state. Client-only -- not persisted
// server-side -- so a reload returns to the Apps view sorted by CPU. appsView
// is "apps" (grouped by executable) or "processes" (one row per PID); procSort
// drives the client-side re-sort within the server-sent top-N rows.
let appsView = "apps";
// The one row whose detail line is open on the App details page: "app:<name>"
// or "pid:<pid>". Survives re-renders, which happen on every frame.
let expandedProcessKey = "";
// Whether the App details GPU column shows engine utilization (a host that
// reports gpu_percent: Windows, and Linux with an AMD/Intel GPU) or GPU memory. Decided per render from
// the rows, so one column never mixes the two units.
let gpuColumnPercent = false;
let procSort = { col: "cpu", dir: "desc" };

const $ = (id) => document.getElementById(id);

// Script errors: an exception or unhandled rejection anywhere in the dashboard
// shows the #scriptError banner ("Dashboard script error: ... — reload")
// instead of leaving a half-drawn page with no hint. Registered here, before
// the page is wired, so a failure while wiring it is caught too. boot.js
// covers the time before this runs (app.js failing to load or parse) and
// steps back once sysmonScriptErrors is set. One banner: the first message
// stays and later, different ones only add to a count, so an error repeating
// every frame does not flicker or grow the page.
window.sysmonScriptErrors = true;
window.addEventListener("error", (event) => {
  if (!event || (event.target && event.target !== window && event.target.tagName)) {
    // A resource (image, font) that failed to load, not a script error.
    return;
  }
  if (isIgnorableScriptError(event.message, event.error)) {
    return;
  }
  showScriptError(event.message || scriptErrorDetail(event.error));
});
window.addEventListener("unhandledrejection", (event) => {
  const reason = event?.reason;
  if (isIgnorableScriptError("", reason)) {
    return;
  }
  showScriptError(scriptErrorDetail(reason));
});

function scriptErrorDetail(error) {
  if (error && typeof error.message === "string" && error.message) {
    return error.message;
  }
  return String(error || "unknown error").slice(0, 200);
}

// isIgnorableScriptError filters what is not the dashboard's own failure:
// "Script error." is the browser's opaque report of another origin's script
// (an extension), the ResizeObserver note is benign, and a request that failed
// or timed out is the network, which the connection pill already reports.
function isIgnorableScriptError(message, error) {
  const text = String(message || error?.message || "");
  if (text === "Script error." && !error) {
    return true;
  }
  if (text.startsWith("ResizeObserver loop")) {
    return true;
  }
  const name = error?.name || "";
  if (name === "AbortError" || text === "Request timed out") {
    return true;
  }
  return name === "TypeError" && /failed to fetch|networkerror|load failed/i.test(text);
}

function showScriptError(detail) {
  const banner = document.getElementById("scriptError");
  const text = document.getElementById("scriptErrorText");
  if (!banner || !text) {
    return;
  }
  const message = `Dashboard script error: ${detail}`;
  if (!banner.hidden) {
    if (banner.dataset.message !== message) {
      const more = Number(banner.dataset.more || 0) + 1;
      banner.dataset.more = String(more);
      $("scriptErrorMore").textContent = ` (+${more} more)`;
    }
    return;
  }
  banner.dataset.message = message;
  text.textContent = `${message} — `;
  const reload = $("scriptErrorReload");
  if (!reload.dataset.wired) {
    reload.dataset.wired = "1";
    reload.addEventListener("click", () => window.location.reload());
  }
  banner.hidden = false;
}

document.addEventListener("DOMContentLoaded", () => {
  state.pairingLinkPIN = takePairingLinkPIN();
  state.pairingLinkSeen = Boolean(state.pairingLinkPIN);
  $("pauseBtn").addEventListener("click", togglePause);
  $("wakeBtn").addEventListener("click", toggleWakeLock);
  $("dimBtn").addEventListener("click", () => updateSettings({ dim: !state.settings.dim }, "settings_dim"));
  $("shiftBtn").addEventListener("click", () => updateSettings({ shift: !state.settings.shift }, "settings_shift"));
  for (const [action, id] of Object.entries(controlButtonIDs)) {
    const button = $(id);
    button.addEventListener("click", () => sendControl(action, button));
  }
  $("alertsPanel").addEventListener("click", toggleAlertsPanel);
  $("alertsPanel").addEventListener("keydown", handleAlertsPanelKeydown);
  $("alertsChip").addEventListener("click", showAlertDetails);
  $("updateApplyBtn").addEventListener("click", sendUpdate);
  $("updateDismissBtn").addEventListener("click", dismissUpdate);
  $("updatePanel").addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      dismissUpdate();
    }
  });
  $("issuesPanel").addEventListener("click", toggleIssuesPanel);
  $("issuesPanel").addEventListener("keydown", handleIssuesPanelKeydown);
  $("processesViewApps").addEventListener("click", () => setProcessesView("apps"));
  $("processesViewProcs").addEventListener("click", () => setProcessesView("processes"));
  for (const button of document.querySelectorAll(".processes-sort")) {
    button.addEventListener("click", () => setProcSort(button.dataset.procSort));
  }
  $("statusStrip").addEventListener("click", refreshNow);
  $("hostSwitch").addEventListener("click", openHostSheet);
  $("hostSheetClose").addEventListener("click", closeHostSheet);
  $("hostSheetScrim").addEventListener("click", closeHostSheet);
  $("hostRescan").addEventListener("click", () => fetchHosts({ refresh: true }));
  document.addEventListener("keydown", handleHostSheetKeydown);
  // A tap anywhere on the alarm hides it, the button included (its click
  // bubbles here); the button is what keyboard and VoiceOver users reach.
  $("gpuAlarm").addEventListener("click", snoozeGPUAlarm);
  document.addEventListener("keydown", handleGPUAlarmKeydown);
  $("pairForm").addEventListener("submit", submitPairing);
  $("pairInstallBrowser").addEventListener("click", pairThisBrowser);
  $("pairBack").addEventListener("click", leaveViewOnlyPairing);
  $("pairAnotherBtn").addEventListener("click", openPairingWindow);
  $("notifyPushBtn").addEventListener("click", toggleNotifyDevice);
  $("notifyTestBtn").addEventListener("click", sendAlertTest);
  $("hostPairForm").addEventListener("submit", submitHostPair);
  $("hostPairCancel").addEventListener("click", cancelHostPair);
  document.addEventListener("keydown", handleHostPairKeydown);
  setupPager();
  reflectProcSort();

  document.addEventListener("visibilitychange", handleVisibilityChange);
  window.addEventListener("online", refreshVisibleDashboard);
  window.addEventListener("offline", markDashboardOffline);
  window.addEventListener("pagehide", handlePageHide);
  window.addEventListener("pageshow", (event) => {
    if (event?.persisted) {
      syncVisibleTimers();
      refreshVisibleDashboard();
    }
  });
  window.addEventListener("resize", scheduleClientCheck);
  window.addEventListener("orientationchange", scheduleClientCheck);
  window.addEventListener("resize", syncStandaloneViewportGap);
  window.addEventListener("orientationchange", syncStandaloneViewportGap);
  syncStandaloneViewportGap();

  registerServiceWorker();

  restoreWakePreference();
  // Before the first fetch: every host-scoped request below reads hostID.
  restoreHostPreference();
  // Ask first whether this device must pair; the 401s from the fetches below
  // then find that check already under way instead of starting their own.
  const pairingKnown = Promise.resolve(fetchPairingState());
  fetchSettings();
  fetchStatus();
  // One quota fetch at load reveals (or hides) the AI usage page; afterwards the
  // existing 60 s status tick refreshes it. No interval of its own -- quota
  // moves on a minutes cadence and the verifier pins the interval inventory.
  fetchQuota();
  fetchCodexUsage();
  fetchGeminiUsage();
  fetchHosts();
  syncVisibleTimers();
  fetchMetrics();
  fetchHistory();
  // The first client check waits for the pairing state: a browser on the
  // host that turns out view only must not send this write.
  pairingKnown.finally(() => sendClientCheck());
  // The page is wired and its first requests are out: boot.js's watchdog
  // stands down.
  window.sysmonDashboardStarted = true;
});

// Native scroll snap handles swiping. The navigation associates each button
// with a page by ID, so adding or hiding a page cannot shift its destination.
function setupPager() {
  const pager = $("pager");
  const entries = Array.from(document.querySelectorAll("#pageNav [aria-controls]"), (button) => ({
    button,
    page: $(button.getAttribute("aria-controls")),
  }));
  const visibleEntries = () => entries.filter(({ button }) => !button.hidden);
  let active = null;

  function activate(entry) {
    if (!entry || active === entry) return;
    active = entry;
    for (const item of entries) {
      const current = item === active;
      item.button.classList.toggle("active", current);
      item.button.setAttribute("aria-current", current ? "page" : "false");
      item.page.inert = !current;
    }
    active.page.scrollTop = 0;
  }

  function scrollToPage(index, behavior = "auto") {
    const left = pager.clientWidth * index;
    if (typeof pager.scrollTo === "function") {
      pager.scrollTo({ left, behavior });
    } else {
      pager.scrollLeft = left;
      activate(visibleEntries()[index]);
    }
  }

  pagerGoTo = (pageID) => {
    const index = visibleEntries().findIndex(({ page }) => page.id === pageID);
    if (index !== -1) scrollToPage(index);
  };

  for (const { button, page } of entries) {
    button.addEventListener("click", () => pagerGoTo(page.id));
  }
  pager.addEventListener("scroll", () => {
    if (pager.clientWidth > 0) {
      const visible = visibleEntries();
      const index = Math.round(pager.scrollLeft / pager.clientWidth);
      activate(visible[Math.max(0, Math.min(visible.length - 1, index))]);
    }
  });

  let count = visibleEntries().length;
  activate(visibleEntries()[0]);
  pagerRefresh = () => {
    const visible = visibleEntries();
    if (visible.length === count) return;
    count = visible.length;
    // Keep the active page when possible. If the AI page disappears while
    // it's open, select the last available page.
    const index = visible.includes(active) ? visible.indexOf(active) : count - 1;
    activate(visible[index]);
    if (index >= 0) scrollToPage(index, "instant");
  };
}

// iOS Home Screen apps with a black-translucent status bar report innerHeight
// (and 100dvh/100svh) short by the status-bar inset in portrait: an iPhone 13
// Pro Max measures 428x879 on a 926-tall screen, so a 100dvh shell left a
// blank strip along the bottom. Measure the shortfall against the screen and
// let CSS add it back. It is zero in landscape and anywhere the viewport
// already matches the screen, so a WebKit fix turns this into a no-op.
function syncStandaloneViewportGap() {
  const root = document.documentElement;
  if (!root?.style || !root.classList) {
    return;
  }
  let gap = 0;
  if (navigator.standalone === true && window.screen) {
    const long = Math.max(window.screen.width, window.screen.height);
    const short = Math.min(window.screen.width, window.screen.height);
    const screenHeight = window.innerHeight > window.innerWidth ? long : short;
    gap = Math.max(0, Math.min(80, screenHeight - window.innerHeight));
  }
  root.style.setProperty("--standalone-gap", `${gap}px`);
  root.classList.toggle("standalone-gap", gap > 0);
}

function schedulePolling() {
  clearDashboardInterval("timer");
  if (state.paused || state.pairingLocked || state.hostLocked || document.visibilityState !== "visible") {
    closeStream();
    return;
  }
  // Prefer the server-pushed stream: it serves warm sampler snapshots at the
  // host's fast-lane rate, so the dashboard renders live without a poll per
  // tick. Only when streaming is unsupported or has failed out do we set up the
  // periodic /api/metrics fetch.
  if (canUseStream()) {
    openStream();
    return;
  }
  closeStream();
  state.timer = setInterval(() => {
    if (shouldPollMetrics()) {
      fetchMetrics();
    }
  }, state.interval);
}

function shouldPollMetrics() {
  return !state.paused && document.visibilityState === "visible";
}

function canUseStream() {
  return !state.streamFallback && typeof window.EventSource === "function";
}

function openStream() {
  if (state.stream) {
    return;
  }
  let source;
  try {
    source = new EventSource(hostAPIPath("stream"));
  } catch {
    state.streamFallback = true;
    return;
  }
  state.stream = source;
  // Give the fresh connection a full silence window before the watchdog may
  // judge it, so a slow open is never mistaken for a dead socket.
  state.lastStreamAtMS = nowMS();
  source.onopen = () => {
    state.streamFailures = 0;
    state.lastStreamAtMS = nowMS();
  };
  // A frame from a stream that a host switch has already replaced must not
  // paint the previous host onto the new one.
  source.onmessage = (event) => {
    if (state.stream === source) {
      handleStreamMessage(event);
    }
  };
  source.onerror = (event) => {
    if (state.stream === source) {
      handleStreamError(event);
    }
  };
}

function closeStream() {
  if (!state.stream) {
    return;
  }
  try {
    state.stream.close();
  } catch {
  }
  state.stream = null;
}

function handleStreamMessage(event) {
  if (state.paused || document.visibilityState !== "visible") {
    return;
  }
  let metrics;
  try {
    metrics = JSON.parse(event.data);
  } catch {
    return;
  }
  state.streamFailures = 0;
  state.streamReconnects = 0;
  state.lastStreamAtMS = nowMS();
  state.lastMetricsAtMS = nowMS();
  render(metrics);
  setConnectionState("ok", "Live");
}

function handleStreamError(event) {
  // A CLOSED readyState means the browser will not auto-reconnect (server sent a
  // non-2xx, wrong content-type, or the route is absent) -- give up on the
  // stream immediately. A CONNECTING state is a transient blip the browser is
  // already retrying, so we only demote after streamFailureLimit such failures
  // with no successful open/message resetting the counter in between.
  const closed = event?.target?.readyState === 2 ||
    (state.stream && state.stream.readyState === 2);
  state.streamFailures += 1;
  if (!closed && state.streamFailures < streamFailureLimit) {
    if (state.connectionKind === "ok") {
      setConnectionState("warn", "Reconnecting");
    }
    return;
  }
  state.streamFallback = true;
  closeStream();
  if (!state.paused && document.visibilityState === "visible") {
    schedulePolling();
    fetchMetrics();
  }
}

function shouldPollStatus() {
  return document.visibilityState === "visible";
}

function scheduleStatusPolling() {
  clearDashboardInterval("statusTimer");
  if (document.visibilityState !== "visible") {
    return;
  }
  state.statusTimer = setInterval(() => {
    if (shouldPollStatus()) {
      fetchStatus();
      // The quota refresh rides the existing status tick (no new timer): the
      // data is minutes-cadence, and fetchQuota itself stops asking once the
      // host has reported itself unconfigured.
      fetchQuota();
      fetchCodexUsage();
      fetchGeminiUsage();
      // The host list rides the same tick. The agent answers from its cache
      // and rescans in the background only once the list is minutes old.
      fetchHosts();
      // Age the usage footers on the same tick. A fetch that fails leaves the
      // last rendering in place by design; without this it would keep claiming
      // the freshness it had when it last succeeded.
      refreshUsageFreshness();
    }
  }, 60000);
}

function scheduleStalePolling() {
  clearDashboardInterval("staleTimer");
  if (document.visibilityState !== "visible") {
    return;
  }
  state.staleTimer = setInterval(checkDashboardLiveness, 5000);
}

function syncVisibleTimers() {
  if (state.pairingLocked) {
    // Every route but the pairing ones answers 401 until this device pairs.
    return;
  }
  schedulePolling();
  scheduleStatusPolling();
  scheduleStalePolling();
  scheduleClientCheckPolling();
}

function stopVisibleTimers() {
  clearDashboardInterval("timer");
  clearDashboardInterval("statusTimer");
  clearDashboardInterval("staleTimer");
  clearDashboardInterval("clientCheckTimer");
  clearDashboardTimeout("clientCheckDebounceTimer");
  closeStream();
}

function clearDashboardInterval(name) {
  if (!state[name]) {
    return;
  }
  clearInterval(state[name]);
  state[name] = null;
}

function clearDashboardTimeout(name) {
  if (!state[name]) {
    return;
  }
  clearTimeout(state[name]);
  state[name] = null;
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator) || typeof navigator.serviceWorker.register !== "function") {
    return;
  }
  let reloading = false;
  if (typeof navigator.serviceWorker.addEventListener === "function") {
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (reloading) {
        return;
      }
      reloading = true;
      window.location.reload();
    });
  }
  navigator.serviceWorker.register("/sw.js").catch(() => {});
}

function scheduleClientCheckPolling() {
  clearDashboardInterval("clientCheckTimer");
  if (document.visibilityState !== "visible") {
    return;
  }
  state.clientCheckTimer = setInterval(() => {
    if (shouldSendClientCheck()) {
      sendClientCheck();
    }
  }, clientCheckIntervalMS);
}

function scheduleClientCheck() {
  if (state.clientCheckDebounceTimer) {
    clearTimeout(state.clientCheckDebounceTimer);
  }
  state.clientCheckDebounceTimer = setTimeout(() => {
    state.clientCheckDebounceTimer = null;
    if (shouldSendClientCheck()) {
      sendClientCheck();
    }
  }, clientCheckDebounceMS);
}

function shouldSendClientCheck() {
  return document.visibilityState === "visible" && !state.pairingViewOnly;
}

function refreshVisibleDashboard() {
  if (document.visibilityState !== "visible") {
    return;
  }
  if (state.pairingLocked || pairingRequired()) {
    // Locked: find out whether this device was paired meanwhile (it reloads
    // if so). Paired: the device list may have changed while away.
    fetchPairingState();
    if (state.pairingLocked) {
      return;
    }
  }
  if (state.wakeWanted && !state.wakeLock) {
    requestWakeLock();
  }
  sendClientCheck();
  markStaleIfNeeded();
  fetchStatus();
  // The AI usage page owns no timer of its own, so resuming has to refresh it
  // explicitly. Without this, reopening the PWA rendered whatever quota was
  // fetched before the app was backgrounded -- arbitrarily old -- while the
  // gauges beside it were live, and the page's own footer still reported the
  // age the agent measured at that long-past fetch.
  fetchQuota();
  fetchCodexUsage();
  fetchGeminiUsage();
  // The agent kept sampling while this app was in the background; its history
  // is the only record of what happened meanwhile.
  fetchHistory();
  if (!state.paused) {
    fetchMetrics();
  }
}

function handleVisibilityChange() {
  if (document.visibilityState === "hidden") {
    stopVisibleTimers();
    sendClientCheckBeacon();
    return;
  }
  syncVisibleTimers();
  refreshVisibleDashboard();
}

function handlePageHide() {
  stopVisibleTimers();
  sendClientCheckBeacon();
}

function markDashboardOffline() {
  if (state.paused) {
    return;
  }
  setConnectionState("bad", "Offline");
}

async function fetchMetrics() {
  if (state.metricsInFlight) {
    return;
  }
  const generation = state.hostGeneration;
  state.metricsInFlight = true;
  if (state.lastMetricsAtMS === 0 || state.connectionKind === "bad") {
    setConnectionState("loading", "Updating");
  }
  try {
    const response = await fetchWithTimeout(hostAPIPath("metrics"), { cache: "no-store" }, metricsTimeoutMS);
    if (!isCurrentHost(generation)) {
      return;
    }
    if (!response.ok) {
      throw new Error(await responseErrorMessage(response));
    }
    const metrics = await response.json();
    if (!isCurrentHost(generation)) {
      return;
    }
    state.lastMetricsAtMS = nowMS();
    render(metrics);
    if (state.paused) {
      setConnectionState("paused", "Paused");
    } else {
      setConnectionState("ok", "Live");
    }
  } catch (error) {
    if (!isCurrentHost(generation)) {
      return;
    }
    // A relay error names the peer and the cause; that belongs in the issues
    // list, while the status strip only has room for the verdict.
    setConnectionState("bad", state.hostID ? "Unreachable" : (error.message || "Offline"));
    renderMetricError(error);
  } finally {
    if (isCurrentHost(generation)) {
      state.metricsInFlight = false;
    }
  }
}

async function refreshNow() {
  if (state.staleDashboardBuild) {
    showTransientStatus(`Refreshing app ${state.staleDashboardBuild}`);
    await refreshStaticAssets();
    return;
  }
  const generation = state.hostGeneration;
  const updateCheck = canCheckForUpdates() ? checkForUpdates() : null;
  showTransientStatus(updateCheck ? "Checking for updates" : "Refreshing");
  const clientCheck = sendClientCheck({ interaction: "status_strip_tap" });
  fetchStatus();
  const metrics = fetchMetrics();
  if (updateCheck) {
    // The metrics landing put the connection state back on the strip; while
    // GitHub is still being asked, say so again.
    let checked = false;
    updateCheck.finally(() => {
      checked = true;
    });
    metrics.finally(() => {
      if (!checked && isCurrentHost(generation)) {
        showTransientStatus("Checking for updates");
      }
    });
  }
  Promise.allSettled([clientCheck, metrics, updateCheck]).then(([clientCheckResult, , updateResult]) => {
    const update = updateResult.status === "fulfilled" ? updateResult.value : null;
    if (update && isCurrentHost(generation)) {
      if (!update.failed) {
        // Asking is the opposite of the banner's ×: a release this browser
        // closed the banner for is offered again when a tap finds it.
        undismissUpdate(update.update);
        // The status poll that went out with the tap may have been answered
        // before the check; this one paints the banner from its result.
        fetchStatus();
      }
      showTransientStatus(updateCheckMessage(update));
      return;
    }
    if (clientCheckResult.status === "fulfilled" && clientCheckResult.value) {
      showTransientStatus(`Client check sent (${acceptedClientCheckModeLabel(clientCheckResult.value)})`);
    }
  });
}

// updateCheckTimeoutMS covers the agent's answer to POST /api/update/check:
// its own 15 s budget for GitHub, plus up to as long again when a check it
// was already making has to finish first, plus the relay's hop for a peer.
const updateCheckTimeoutMS = 45 * 1000;

// canCheckForUpdates says whether a status-strip tap also asks the host in
// view to check for a newer release now: this agent, or a peer through the
// relay (each host checks its own release). Only for a release build (a dev
// build has nothing to compare with), and only for a device that may write: a
// view-only browser on the host would be refused, and a refresh tap must not
// open the PIN form.
function canCheckForUpdates() {
  return (
    !state.pairingViewOnly &&
    state.agentChannel === "release" &&
    !state.updateApplying &&
    !state.updateCheckUnsupported
  );
}

// checkForUpdates posts the tap's update check to the host in view. It
// resolves to null when there is nothing to say (the agent has the check
// turned off, or is too old to have the route), else to { update, asked } or
// { failed, error }.
async function checkForUpdates() {
  try {
    const response = await fetchWithTimeout(
      hostAPIPath("update/check"),
      { method: "POST", headers: { "Content-Type": "application/json" }, body: "" },
      updateCheckTimeoutMS,
    );
    if (response.status === 404 || response.status === 405) {
      state.updateCheckUnsupported = true;
      return null;
    }
    const answer = await response.json().catch(() => ({}));
    if (response.status === 409) {
      return null;
    }
    if (!response.ok) {
      return { failed: true, error: String(answer?.error || `HTTP ${response.status}`) };
    }
    return { update: answer?.update || {}, asked: answer?.asked === true };
  } catch (error) {
    return { failed: true, error: error?.message || "request failed" };
  }
}

// undismissUpdate forgets this browser's dismissal of the release an update
// check found available, so the banner the × closed shows again.
function undismissUpdate(update) {
  const latest = String(update?.latest_version || "").trim();
  if (update?.available !== true || latest === "") {
    return;
  }
  try {
    window.localStorage?.removeItem(updateDismissedKey(latest));
  } catch {
  }
}

// updateDismissedKey names this browser's dismissal of one release on the host
// in view. The agent that served the app keeps the key it always had; a
// peer's adds its id, so closing one host's banner leaves the others' alone.
function updateDismissedKey(latest) {
  return state.hostID ? `${updateDismissedKeyPrefix}${state.hostID}:${latest}` : updateDismissedKeyPrefix + latest;
}

// updateCheckMessage is what the status strip says after the tap's check.
function updateCheckMessage(result) {
  if (result.failed) {
    return "Update check failed";
  }
  const latest = String(result.update?.latest_version || "").trim();
  if (result.update?.available === true && latest !== "") {
    return `Update ${latest.replace(/^v/, "")} available`;
  }
  const running = String(state.agentVersion || "").replace(/^v/, "");
  return running ? `Up to date (${running})` : "Up to date";
}

// checkDashboardLiveness is the periodic health tick: repair a dead stream
// first, then label the data stale if it is. Order matters -- the repair path
// refetches metrics, so labelling first would flag a staleness the same tick is
// already fixing.
function checkDashboardLiveness() {
  reviveStreamIfSilent();
  markStaleIfNeeded();
}

// reviveStreamIfSilent rebuilds a stream that stopped delivering without the
// browser ever firing `error`. An agent restart, a host reboot, a sleep/resume
// or a WiFi roam can leave the EventSource in a zombie OPEN state: the socket is
// dead but no error event ever arrives, so handleStreamError -- the only other
// recovery path -- never runs, and the dashboard sits frozen on its last frame
// until someone taps the status strip. Repeated silent reconnects mean streaming
// does not work on this path at all, so we demote to polling on the same
// threshold handleStreamError uses instead of reconnecting forever.
function reviveStreamIfSilent() {
  if (!state.stream || state.paused || document.visibilityState !== "visible") {
    return;
  }
  if (nowMS() - state.lastStreamAtMS <= streamSilenceLimitMS) {
    return;
  }
  state.streamReconnects += 1;
  if (state.streamReconnects >= streamFailureLimit) {
    state.streamFallback = true;
  }
  closeStream();
  // schedulePolling reopens the stream, or starts the metrics poll once the
  // reconnect budget is spent; the fetch repaints immediately either way rather
  // than leaving the last frame up until the new source delivers.
  schedulePolling();
  fetchMetrics();
}

function markStaleIfNeeded() {
  renderDeviceActivity(lastDeviceActivity);
  refreshMetricAge();
  if (state.paused || state.metricsInFlight || state.lastMetricsAtMS === 0 || state.connectionKind === "bad") {
    return;
  }
  const staleAfterMS = Math.max(10000, state.interval * 4);
  if (nowMS() - state.lastMetricsAtMS > staleAfterMS) {
    setConnectionState("warn", "Stale");
  }
}

async function fetchWithTimeout(path, options, timeoutMS) {
  let controller = null;
  const requestOptions = { ...options };
  if (typeof window.AbortController === "function") {
    controller = new AbortController();
    if ("signal" in controller) {
      requestOptions.signal = controller.signal;
    }
  }

  let timeout;
  let response;
  const deadlineMS = Date.now() + timeoutMS;
  try {
    response = await Promise.race([
      fetch(path, requestOptions),
      new Promise((_, reject) => {
        timeout = setTimeout(() => {
          if (controller && typeof controller.abort === "function") {
            controller.abort();
          }
          reject(new Error("Request timed out"));
        }, timeoutMS);
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
  timeBoundResponseBody(response, controller, deadlineMS, timeoutMS);
  if (response?.status === 401) {
    // An agent that requires pairing refuses an unpaired device with 401;
    // the caller still handles the response as a failure.
    notePairingRequired();
  } else if (response?.status === 423 && state.hostID && String(path).startsWith(`/api/hosts/${encodeURIComponent(state.hostID)}/`)) {
    // The relay's answer for a peer that requires pairing and refuses this
    // agent: ask for that host's PIN.
    noteHostLocked();
  }
  return response;
}

// timeBoundResponseBody keeps fetchWithTimeout's deadline on the body as well
// as the headers. fetch resolves once the headers arrive; a body that then
// stalls would leave response.json() pending forever, and with it a caller's
// in-flight flag (metricsInFlight stops every later poll). So json() and text()
// race what is left of the same deadline: past it they abort the request and
// reject with the same "Request timed out" the header phase uses. The timer is
// armed only when a caller reads the body, so a response nobody reads leaves
// no timer behind.
function timeBoundResponseBody(response, controller, deadlineMS, timeoutMS) {
  if (!response || typeof response !== "object") {
    return;
  }
  for (const method of ["json", "text"]) {
    // A response object handed out twice (a cache, a test double) is
    // re-bound to the newest deadline rather than wrapped again.
    const read = response[method]?.timeBoundRead || response[method];
    if (typeof read !== "function") {
      continue;
    }
    const timeBound = (...args) => {
      let reading;
      try {
        reading = read.apply(response, args);
      } catch (error) {
        return Promise.reject(error);
      }
      const remainingMS = Math.min(timeoutMS, Math.max(0, deadlineMS - Date.now()));
      // One promise rather than a Promise.race: settling it costs the caller's
      // await a single extra tick over awaiting the read directly.
      return new Promise((resolve, reject) => {
        const bodyTimeout = setTimeout(() => {
          if (controller && typeof controller.abort === "function") {
            controller.abort();
          }
          reject(new Error("Request timed out"));
        }, remainingMS);
        (typeof reading?.then === "function" ? reading : Promise.resolve(reading)).then(
          (value) => {
            clearTimeout(bodyTimeout);
            resolve(value);
          },
          (error) => {
            clearTimeout(bodyTimeout);
            reject(error);
          },
        );
      });
    };
    timeBound.timeBoundRead = read;
    response[method] = timeBound;
  }
}

function sendClientCheck(options = {}) {
  if (state.pairingViewOnly) {
    // A client check is a write, which the agent refuses an unpaired browser.
    return Promise.resolve(false);
  }
  const clientCheckOptions = normalizeClientCheckOptions(options);
  if (state.clientCheckInFlight) {
    if (clientCheckOptions.interaction) {
      return queueClientCheck(clientCheckOptions);
    }
    return state.pendingClientCheckPromise || Promise.resolve(false);
  }
  return runClientCheckRequest(clientCheckOptions);
}

function normalizeClientCheckOptions(options = {}) {
  const interaction = String(options.interaction || "").trim();
  return interaction ? { interaction } : {};
}

function queueClientCheck(options) {
  state.pendingClientCheckOptions = mergeClientCheckOptions(state.pendingClientCheckOptions, options);
  if (!state.pendingClientCheckPromise) {
    state.pendingClientCheckPromise = new Promise((resolve) => {
      state.pendingClientCheckResolve = resolve;
    });
  }
  return state.pendingClientCheckPromise;
}

function mergeClientCheckOptions(current = null, next = {}) {
  const interaction = preferredClientCheckInteraction(current?.interaction, next?.interaction);
  return interaction ? { interaction } : {};
}

function preferredClientCheckInteraction(current, next) {
  current = String(current || "").trim();
  next = String(next || "").trim();
  if (!next) {
    return current;
  }
  if (!current || next === "status_strip_tap") {
    return next;
  }
  if (current === "status_strip_tap") {
    return current;
  }
  return next;
}

function clearPendingClientCheck() {
  const pending = {
    options: state.pendingClientCheckOptions,
    resolve: state.pendingClientCheckResolve,
  };
  state.pendingClientCheckOptions = null;
  state.pendingClientCheckPromise = null;
  state.pendingClientCheckResolve = null;
  return pending;
}

function flushPendingClientCheck() {
  const pending = clearPendingClientCheck();
  if (!pending.options || !shouldSendClientCheck()) {
    if (pending.resolve) {
      pending.resolve(false);
    }
    return;
  }
  runClientCheckRequest(pending.options).then((result) => {
    if (pending.resolve) {
      pending.resolve(result);
    }
  });
}

function runClientCheckRequest(options = {}) {
  state.clientCheckInFlight = true;
  const body = JSON.stringify(clientCheckPayload(options));
  return fetchWithTimeout("/api/client-check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    cache: "no-store",
    keepalive: true,
  }, auxiliaryTimeoutMS)
    .then(async (response) => {
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      let accepted = null;
      try {
        accepted = await response.json();
      } catch {
        accepted = {};
      }
      clearClientCheckIssue();
      return accepted || {};
    })
    .catch((error) => {
      renderClientCheckError(error);
      return false;
    })
    .finally(() => {
      state.clientCheckInFlight = false;
      flushPendingClientCheck();
    });
}

function acceptedClientCheckModeLabel(clientCheck) {
  const displayMode = String(clientCheck?.display_mode || "").trim();
  if (displayMode) {
    return clientModeLabel(displayMode);
  }
  if (clientCheck?.standalone === true) {
    return "app";
  }
  return clientModeLabel(currentDisplayMode());
}

function sendClientCheckBeacon() {
  if (state.pairingViewOnly || typeof navigator.sendBeacon !== "function" || typeof Blob !== "function") {
    return false;
  }
  const blob = new Blob([JSON.stringify(clientCheckPayload())], { type: "application/json" });
  return navigator.sendBeacon("/api/client-check", blob);
}

function clientCheckPayload(options = {}) {
  const displayMode = currentDisplayMode();
  const payload = {
    dashboard_build: dashboardBuild,
    viewport_width: positiveInteger(window.innerWidth),
    viewport_height: positiveInteger(window.innerHeight),
    screen_width: positiveInteger(window.screen?.width),
    screen_height: positiveInteger(window.screen?.height),
    device_pixel_ratio: positiveNumber(window.devicePixelRatio, 1),
    touch_points: positiveInteger(navigator.maxTouchPoints),
    display_mode: displayMode,
    standalone: displayMode === "standalone",
    visibility: String(document.visibilityState || ""),
    orientation: currentOrientation(),
  };
  const interaction = String(options.interaction || "").trim();
  if (interaction) {
    payload.interaction = interaction;
  }
  return payload;
}

function currentDisplayMode() {
  if (navigator.standalone) {
    return "standalone";
  }
  if (typeof window.matchMedia !== "function") {
    return "unknown";
  }
  for (const mode of ["standalone", "fullscreen", "minimal-ui", "browser"]) {
    if (window.matchMedia(`(display-mode: ${mode})`).matches) {
      return mode;
    }
  }
  return "unknown";
}

function currentOrientation() {
  const screenOrientation = window.screen?.orientation;
  if (screenOrientation?.type) {
    return String(screenOrientation.type);
  }
  if (typeof window.orientation === "number") {
    return `angle-${window.orientation}`;
  }
  if (window.innerWidth > window.innerHeight) {
    return "landscape";
  }
  if (window.innerHeight > window.innerWidth) {
    return "portrait";
  }
  return "unknown";
}

function positiveInteger(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return 0;
  }
  return Math.round(numeric);
}

function positiveNumber(value, fallback) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return fallback;
  }
  return numeric;
}

async function fetchStatus() {
  const generation = state.hostGeneration;
  try {
    const response = await fetchWithTimeout(hostAPIPath("status"), { cache: "no-store" }, auxiliaryTimeoutMS);
    if (!response.ok) {
      throw new Error(await responseErrorMessage(response));
    }
    const status = await response.json();
    if (isCurrentHost(generation)) {
      renderStatus(status);
    }
  } catch (error) {
    if (!isCurrentHost(generation)) {
      return;
    }
    $("agentMeta").textContent = "status NA";
    renderStatusError(error);
  }
}

function renderStatus(status) {
  if (state.hostID) {
    renderPeerStatus(status);
    return;
  }
  if (status?.settings && !state.settingsInFlight) {
    applySettings(status.settings);
    clearSettingsFetchIssue();
  }
  applyControlCapabilities(status?.controls);
  renderAgentVersion(status);
  renderBuildToken(status);
  renderUpdatePanel(status);
  renderStatusIssues(status);
  renderDisplayModeIssues();
  const uptime = formatDuration(status?.uptime_seconds);
  const persistence = status?.settings_persisted ? "saved" : "memory";
  const viewOnly = state.pairingViewOnly ? "view only / " : "";
  $("agentMeta").textContent = `${viewOnly}up ${uptime} / ${persistence} / ${clientModeLabel(currentDisplayMode())}${clientCheckAgeLabel(statusProofClientCheck(status))}`;
}

function renderStatusIssues(status) {
  const serverBuild = String(status?.dashboard_build || "").trim();
  const messages = [];
  state.staleDashboardBuild = serverBuild && serverBuild !== dashboardBuild ? serverBuild : "";
  if (serverBuild && serverBuild !== dashboardBuild) {
    messages.push(`dashboard build stale: app ${dashboardBuild}, server ${serverBuild}; tap status strip to refresh app or re-add Home Screen app`);
    maybeAutoRefreshStaleShell(serverBuild);
  }
  const clientBuild = String(status?.client_check?.dashboard_build || "").trim();
  if (status?.client_check?.seen && clientBuild && clientBuild !== dashboardBuild) {
    messages.push(`latest client check stale: client ${clientBuild}, app ${dashboardBuild}; reload or re-add Home Screen app`);
  }
  const deviceBuild = String(status?.device_client_check?.dashboard_build || "").trim();
  if (status?.device_client_check?.seen && deviceBuild && deviceBuild !== dashboardBuild && deviceBuild !== clientBuild) {
    messages.push(`latest device check stale: client ${deviceBuild}, app ${dashboardBuild}; reload or re-add Home Screen app`);
  }
  const proofClientCheck = statusProofClientCheck(status);
  const proofLabel = proofClientCheck === status?.device_client_check ? "device" : "client";
  const clientCheckLastSeenMS = clientCheckLastSeenTimeMS(proofClientCheck);
  if (clientCheckLastSeenMS !== null && nowMS() - clientCheckLastSeenMS > clientCheckStaleAfterMS) {
    messages.push(`latest ${proofLabel} check stale: seen ${formatSampleAge(clientCheckLastSeenMS)} ago; tap status strip to refresh client check`);
  }
  state.statusIssueMessages = messages;
  renderIssuesPanel();
}

// renderPeerStatus applies a peer's /api/status. Only what describes that
// host carries over: its controls, its build badge, its warn thresholds and
// its update notice, whose Update tap the relay forwards to it. The app
// shell, display settings and client checks belong to the agent that served
// this app, so the peer's view of them is ignored. A peer on an older build
// is normal and leaves this app's shell alone.
function renderPeerStatus(status) {
  const thresholds = status?.settings?.thresholds;
  state.hostThresholds = thresholds ? normalizeThresholds(thresholds) : null;
  applyControlCapabilities(status?.controls);
  renderAgentVersion(status);
  renderBuildToken(status);
  renderUpdatePanel(status);
  state.staleDashboardBuild = "";
  state.statusIssueMessages = [];
  renderIssuesPanel();
  $("agentMeta").textContent = `up ${formatDuration(status?.uptime_seconds)} / via ${homeHostName()}`;
}

function hideUpdatePanel() {
  const panel = $("updatePanel");
  if (!panel) {
    return;
  }
  panel.hidden = true;
  panel.classList.remove("update-applying", "update-error");
  $("updateAnnouncement").textContent = "";
}

// setUpdateMessage shows the notice's text. `host`, when given, is the peer's
// name in it, set in its own span (.update-host) together with the
// punctuation after it, so the name moves to the next line whole: on a phone
// a name like "living-room-pc" broke at a hyphen. The announcement stays
// plain text.
function setUpdateMessage(message, host = "") {
  const text = $("updateText");
  const announcement = $("updateAnnouncement");
  if (text.textContent !== message) {
    const start = host ? message.indexOf(host) : -1;
    if (start < 0) {
      text.textContent = message;
    } else {
      let end = start + host.length;
      while (end < message.length && message[end] !== " ") {
        end += 1;
      }
      const name = document.createElement("span");
      name.className = "update-host";
      name.textContent = message.slice(start, end);
      text.textContent = "";
      text.append(message.slice(0, start), name, message.slice(end));
    }
  }
  if (announcement.textContent !== message) announcement.textContent = message;
}

// --- Host switching --------------------------------------------------------
// The app is pinned to the agent that served it: an iOS Home Screen app cannot
// leave its origin without dropping into a Safari sheet. So another host is
// viewed THROUGH that agent, which lists the agents it knows at /api/hosts and
// relays metrics, stream, status, usage and controls at /api/hosts/<id>/*.

function hostAPIPath(route) {
  return state.hostID ? `/api/hosts/${encodeURIComponent(state.hostID)}/${route}` : `/api/${route}`;
}

function isCurrentHost(generation) {
  return generation === state.hostGeneration;
}

// responseErrorMessage keeps the local error text exactly as it always was
// ("HTTP 500"), and for a relayed request surfaces the relay's own message,
// which names the peer and why it could not be reached.
async function responseErrorMessage(response) {
  const fallback = `HTTP ${response.status}`;
  if (!state.hostID || typeof response.json !== "function") {
    return fallback;
  }
  try {
    const body = await response.json();
    return String(body?.error || "").trim() || fallback;
  } catch {
    return fallback;
  }
}

function restoreHostPreference() {
  state.hostID = readStoredHostID();
  renderHostSwitch();
}

function readStoredHostID() {
  try {
    const value = String(window.localStorage?.getItem(hostPreferenceKey) || "");
    return /^[a-z0-9-]{1,64}$/.test(value) && value !== localHostID ? value : "";
  } catch {
    return "";
  }
}

function writeStoredHostID(id) {
  try {
    window.localStorage?.setItem(hostPreferenceKey, id || localHostID);
  } catch {
  }
}

async function fetchHosts(options = {}) {
  if (state.hostsInFlight) {
    return;
  }
  state.hostsInFlight = true;
  renderHostSheet();
  try {
    const response = await fetchWithTimeout(options.refresh ? "/api/hosts?refresh=1" : "/api/hosts", { cache: "no-store" }, auxiliaryTimeoutMS);
    if (!response.ok) {
      // An agent without the route has no other host to offer.
      if (response.status === 404) {
        applyHosts({ hosts: [] });
      }
      return;
    }
    applyHosts(await response.json());
  } catch {
    // Keep the last list; the next status tick or picker open asks again.
  } finally {
    state.hostsInFlight = false;
    renderHostSheet();
  }
}

function applyHosts(payload) {
  const hosts = Array.isArray(payload?.hosts)
    ? payload.hosts.filter((host) => host && typeof host.id === "string" && host.id)
    : [];
  state.hosts = hosts;
  state.hostsDiscovery = payload?.discovery && typeof payload.discovery === "object" ? payload.discovery : null;
  if (state.hostPair) {
    updateHostPair(hosts.find((host) => host.id === state.hostPair.id));
  }
  const scanning = state.hostsDiscovery?.scanning === true;
  // A remembered host the agent no longer lists (dropped from -peers, or a
  // tailnet machine it forgot across a restart) falls back to this agent,
  // once the list is complete. A list a scan is still filling proves nothing.
  if (state.hostID && !scanning && hosts.length > 0 && !hosts.some((host) => host.id === state.hostID)) {
    selectHost(localHostID);
  }
  renderHostSwitch();
  if (state.hostSheetOpen && scanning) {
    clearDashboardTimeout("hostsRetryTimer");
    state.hostsRetryTimer = setTimeout(() => {
      state.hostsRetryTimer = null;
      if (state.hostSheetOpen) {
        fetchHosts();
      }
    }, hostsScanRetryMS);
  }
}

function localHostEntry() {
  return state.hosts.find((host) => host.self) || null;
}

function currentHostEntry() {
  return state.hostID ? state.hosts.find((host) => host.id === state.hostID) || null : localHostEntry();
}

function homeHostName() {
  const local = localHostEntry();
  if (local?.name) {
    return local.name;
  }
  const hostname = String(window.location?.hostname || "").split(".")[0];
  return hostname || "this agent";
}

function currentHostLabel() {
  return currentHostEntry()?.name || state.hostID || homeHostName();
}

// The switch is offered when there is somewhere to go: another agent is
// listed, or the tailnet can be scanned for one. A single host with no
// Tailscale (most public installs) gets no dead affordance.
function hostSwitchAvailable() {
  if (state.hosts.some((host) => !host.self)) {
    return true;
  }
  return state.hostsDiscovery?.enabled === true && state.hostsDiscovery?.available === true;
}

function renderHostSwitch() {
  const viewingPeer = Boolean(state.hostID);
  document.body.classList.toggle("host-remote", viewingPeer);
  const button = $("hostSwitch");
  const chevron = $("hostSwitchChevron");
  if (!button || !chevron) {
    return;
  }
  // While a peer is in view the way back stays reachable, even before the
  // host list has loaded.
  const available = viewingPeer || hostSwitchAvailable();
  button.hidden = !available;
  chevron.hidden = !available;
  button.setAttribute("aria-expanded", state.hostSheetOpen ? "true" : "false");
  button.setAttribute("aria-label", viewingPeer
    ? `Switch host. Viewing ${currentHostLabel()} through ${homeHostName()}`
    : `Switch host. Viewing ${currentHostLabel()}`);
}

function openHostSheet() {
  const sheet = $("hostSheet");
  if (!sheet || state.hostSheetOpen) {
    return;
  }
  disarmControl();
  state.hostSheetOpen = true;
  sheet.hidden = false;
  setShellInert(true);
  renderHostSwitch();
  renderHostSheet();
  focusElement(currentHostRow() || $("hostSheetClose"));
  fetchHosts({ refresh: true });
}

function closeHostSheet() {
  const sheet = $("hostSheet");
  if (!sheet || !state.hostSheetOpen) {
    return;
  }
  state.hostSheetOpen = false;
  sheet.hidden = true;
  clearDashboardTimeout("hostsRetryTimer");
  setShellInert(false);
  renderHostSwitch();
  focusElement($("hostSwitch"));
}

// The sheet is a sibling of the shell, so marking the shell inert keeps focus
// and the screen reader inside the sheet while it is open.
function setShellInert(inert) {
  const shell = $("shell");
  if (shell) {
    shell.inert = inert;
  }
}

function focusElement(element) {
  if (element && typeof element.focus === "function") {
    element.focus();
  }
}

function currentHostRow() {
  const list = $("hostList");
  const rows = list ? Array.from(list.children || []) : [];
  return rows.find((row) => row?.getAttribute?.("aria-current") === "true") || null;
}

function handleHostSheetKeydown(event) {
  if (state.hostSheetOpen && event?.key === "Escape") {
    event.preventDefault?.();
    closeHostSheet();
  }
}

function selectHost(id, options = {}) {
  const next = !id || id === localHostID ? "" : String(id);
  closeHostSheet();
  if (next === state.hostID && !options.force) {
    return;
  }
  state.hostID = next;
  state.hostGeneration += 1;
  state.hostLocked = false;
  writeStoredHostID(next);
  resetHostView();
  renderHostSwitch();
  // "Paired devices" lists this agent's devices, so it shows only while this
  // agent is the one viewed.
  renderPairingPanel();
  renderNotifyPanel();
  if (!next && pairingRequired()) {
    fetchPairedDevices();
  }
  schedulePolling();
  fetchStatus();
  fetchQuota();
  fetchCodexUsage();
  fetchGeminiUsage();
  fetchMetrics();
  fetchHistory();
}

// resetHostView drops everything the previous host left on screen. A switch
// must never show one host's numbers under another host's name: the gauges go
// blank, the controls disable until the new host reports what it supports, and
// every per-host latch (stream fallback, usage support) starts over.
function resetHostView() {
  closeStream();
  state.streamFallback = false;
  state.streamFailures = 0;
  state.streamReconnects = 0;
  state.metricsInFlight = false;
  state.lastProcesses = null;
  state.hostThresholds = null;
  // The previous host's alarm leaves with it; the next host's first frame
  // shows its own (renderGPUAlarm).
  $("gpuAlarm").hidden = true;
  state.staleDashboardBuild = "";
  state.statusIssueMessages = [];
  state.quotaSupported = true;
  state.quotaInFlight = false;
  state.codexUsageSupported = true;
  state.codexUsageInFlight = false;
  state.geminiUsageSupported = true;
  state.geminiUsageInFlight = false;
  state.historySupported = true;
  state.historyInFlight = false;
  state.historyPoints = [];
  state.tokenDaySelected = "";
  renderQuota({ configured: false, source: "none", rows: [] });
  renderCodexUsage({ configured: false, source: "none", rows: [], token_days: [] });
  renderGeminiUsage({ configured: false, source: "none", rows: [], token_days: [] });
  renderAgentVersion(null);
  renderBuildToken(null);
  disarmControl();
  pendingControlActions.clear();
  for (const action of [...controlSync.keys()]) endControlSync(action);
  hostControlReadings.clear();
  applyControlCapabilities([]);
  microphoneMuteState = null;
  speakerMuteState = null;
  cameraControlState = "unavailable";
  cameraRestorePending = false;
  paintSpeakerControl();
  setPressed($("micCtl"), false);
  setPressed($("cameraCtl"), false);
  // The update notice and its wait belong to the host being left. An update
  // already sent carries on there; switching back shows how it went.
  endUpdateApplying();
  state.updateLastApplyAt = "";
  state.updateCheckUnsupported = false;
  hideUpdatePanel();
  render({ hostname: currentHostLabel() });
  // A switch is a load: show "--" like the first paint. An empty frame
  // renders "NA", which reads as a failed sensor.
  for (const id of ["cpuValue", "gpuValue", "memValue", "netValue"]) {
    $(id).textContent = "--";
  }
  state.lastMetricsAtMS = 0;
  setConnectionState("loading", "Connecting");
}

function renderHostSheet() {
  const list = $("hostList");
  const summary = $("hostSheetSummary");
  const note = $("hostDiscoveryNote");
  const rescan = $("hostRescan");
  if (!state.hostSheetOpen || !list || !summary || !note || !rescan) {
    return;
  }
  list.textContent = "";
  const hosts = state.hosts.length > 0
    ? state.hosts
    : [{ id: localHostID, name: homeHostName(), self: true, online: true, source: "local" }];
  for (const host of hosts) {
    list.append(hostRow(host));
  }
  const peers = hosts.filter((host) => !host.self);
  const online = peers.filter((host) => host.online).length;
  summary.textContent = peers.length === 0 ? "this agent only" : `${online}/${peers.length} online`;
  if (peers.length === 0) {
    const empty = document.createElement("p");
    empty.className = "host-empty";
    empty.textContent = "No other agents found. Run sysmon-agent on another tailnet machine, or pin one with -peers name=URL.";
    list.append(empty);
  }
  const scanning = state.hostsInFlight || state.hostsDiscovery?.scanning === true;
  rescan.disabled = scanning;
  rescan.textContent = scanning ? "Scanning…" : "Rescan";
  note.textContent = hostDiscoveryNote(state.hostsDiscovery);
}

function hostRow(host) {
  const id = host.self ? localHostID : host.id;
  const current = host.self ? !state.hostID : host.id === state.hostID;
  const row = document.createElement("button");
  row.type = "button";
  row.className = ["host-row", current ? "current" : "", host.online ? "" : "offline"].filter(Boolean).join(" ");
  row.dataset.hostId = id;
  row.setAttribute("aria-current", current ? "true" : "false");

  const dot = document.createElement("span");
  dot.className = `host-row-dot ${host.online ? "ok" : "bad"}`;
  dot.setAttribute("aria-hidden", "true");
  const text = document.createElement("span");
  text.className = "host-row-text";
  const name = document.createElement("span");
  name.className = "host-row-name";
  name.textContent = host.name || id;
  const detail = document.createElement("span");
  detail.className = "host-row-detail";
  detail.textContent = hostRowDetail(host);
  text.append(name, detail);
  row.append(dot, text);
  if (host.self || host.locked) {
    const badge = document.createElement("span");
    badge.className = host.self ? "host-row-badge" : "host-row-badge locked";
    badge.textContent = host.self ? "this agent" : "Locked";
    row.append(badge);
  }
  if (current) {
    const check = makeIcon([["polyline", { points: "5 12.5 10 17.5 19 7" }]]);
    check.setAttribute("class", "host-row-check");
    row.append(check);
  }
  row.title = host.address ? `${host.name} (${host.address})` : (host.name || id);
  // A locked host has nothing to show until this agent is paired with it.
  row.addEventListener("click", () => (host.locked && !host.self ? openHostPair(host) : selectHost(id)));
  return row;
}

// hostRowDetail is the row's second line. Offline is stated in words as well
// as by the hollow dot; a peer on a different build says which.
function hostRowDetail(host) {
  const parts = [];
  if (!host.online) {
    const seenMS = Date.parse(host.last_seen);
    if (Number.isFinite(seenMS)) {
      parts.push(`Offline, seen ${formatSampleAge(seenMS)} ago`);
    } else {
      parts.push(host.error ? `Offline: ${String(host.error).slice(0, 48)}` : "Offline");
    }
  } else if (host.locked) {
    parts.push(host.error ? sentenceStart(String(host.error).slice(0, 48)) : "Needs a PIN");
  }
  const os = osLabels[String(host.os || "").toLowerCase()] || String(host.os || "");
  if (os) {
    parts.push(os);
  }
  parts.push(host.self ? "serves this app" : host.source === "configured" ? "pinned" : "tailnet");
  const build = String(host.dashboard_build || "");
  if (!host.self && build && build !== dashboardBuild) {
    parts.push(`build ${build.replace("sysmon-static-", "")}`);
  }
  return joinDetail(parts);
}

function hostDiscoveryNote(discovery) {
  if (!discovery?.enabled) {
    return "Tailnet scan off · pin hosts with -peers";
  }
  if (discovery.scanning) {
    return "Scanning tailnet…";
  }
  if (!discovery.available) {
    return `Tailnet scan unavailable${discovery.error ? `: ${discovery.error}` : ""}`;
  }
  const scannedMS = Date.parse(discovery.scanned_at);
  return Number.isFinite(scannedMS) ? `Tailnet scanned ${formatSampleAge(scannedMS)} ago` : "Tailnet scan on";
}

// --- Pairing a peer through this agent --------------------------------------
// A peer that requires pairing is listed as locked. Choosing it, or a relayed
// 423 while it is the host in view, asks for that host's PIN. This agent pairs
// with the peer and keeps the token (POST /api/hosts/<id>/pair), so the
// browser never holds it and every device using this dashboard can view the
// peer afterwards. A peer behind its own self-signed certificate shows its
// SHA-256, to compare with what `sysmon-agent -pair` printed on that host.

function noteHostLocked() {
  if (!state.hostID) {
    return;
  }
  if (!state.hostLocked) {
    // Every poll of a locked host costs the peer a refused request.
    state.hostLocked = true;
    schedulePolling();
  }
  if (state.hostPair) {
    return;
  }
  openHostPair(currentHostEntry() || { id: state.hostID, name: currentHostLabel() });
  // The relay has just marked the host locked; the list says over which
  // certificate.
  fetchHosts();
}

function openHostPair(host) {
  if (!host?.id || host.self) {
    return;
  }
  closeHostSheet();
  disarmControl();
  state.hostPair = { id: host.id, name: host.name || host.id, cert: "" };
  updateHostPair(host);
  $("hostPairPin").value = "";
  showHostPairError("");
  setHostPairBusy(false);
  $("hostPairScreen").hidden = false;
  // Nothing behind the dialog may take focus or reach a screen reader.
  setShellInert(true);
  focusElement($("hostPairPin"));
}

// updateHostPair fills the dialog from a host entry; a newer host list
// replaces it while the dialog is open.
function updateHostPair(host) {
  const pair = state.hostPair;
  if (!pair || !host || host.id !== pair.id) {
    return;
  }
  pair.name = host.name || pair.name;
  pair.cert = normalizeCertFingerprint(host.cert_sha256);
  $("hostPairTitle").textContent = `Pair ${pair.name}`;
  $("hostPairHostName").textContent = pair.name;
  $("hostPairCert").hidden = !pair.cert;
  $("hostPairCertValue").textContent = formatCertFingerprint(pair.cert);
  const note = String(host.error || "").trim();
  $("hostPairNote").hidden = !note;
  $("hostPairNote").textContent = note ? `${sentenceStart(note)}. Compare the certificate before pairing again.` : "";
}

function closeHostPair() {
  if (!state.hostPair) {
    return;
  }
  state.hostPair = null;
  $("hostPairScreen").hidden = true;
  setShellInert(false);
}

function cancelHostPair() {
  const pair = state.hostPair;
  if (!pair) {
    return;
  }
  closeHostPair();
  // A locked host has nothing to show: go back to this agent.
  if (state.hostID === pair.id) {
    selectHost(localHostID);
  }
  focusElement($("hostSwitch"));
}

function handleHostPairKeydown(event) {
  if (state.hostPair && event?.key === "Escape") {
    event.preventDefault?.();
    cancelHostPair();
  }
}

async function submitHostPair(event) {
  event?.preventDefault?.();
  const pair = state.hostPair;
  if (!pair || state.hostPairSubmitting) {
    return;
  }
  if (state.pairingViewOnly) {
    // Pairing a peer is a write on this agent too: pair this browser first.
    cancelHostPair();
    openViewOnlyPairing();
    return;
  }
  const pin = String($("hostPairPin").value || "").replace(/\D/g, "");
  if (pin.length !== 6) {
    showHostPairError(`Enter the 6-digit PIN shown on ${pair.name}.`);
    return;
  }
  state.hostPairSubmitting = true;
  setHostPairBusy(true);
  showHostPairError("");
  try {
    const response = await fetchWithTimeout(`/api/hosts/${encodeURIComponent(pair.id)}/pair`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin, cert_sha256: pair.cert }),
    }, auxiliaryTimeoutMS);
    let body = null;
    try {
      body = await response.json();
    } catch {
    }
    if (state.hostPair !== pair) {
      // Cancelled while the PIN was on its way.
      return;
    }
    if (response.ok) {
      closeHostPair();
      // View it from scratch, even when its locked view is already up.
      selectHost(pair.id, { force: true });
      fetchHosts();
      return;
    }
    showHostPairError(pairingErrorText(response.status, body, pair.name));
    if (body?.cert_changed) {
      fetchHosts({ refresh: true });
    }
    if (response.status === 409 || (response.status === 403 && body?.remaining === 0)) {
      $("hostPairPin").value = "";
    }
  } catch (error) {
    showHostPairError(`Could not reach this agent (${error?.message || "request failed"}). Check the connection and try again.`);
  } finally {
    state.hostPairSubmitting = false;
    setHostPairBusy(false);
  }
}

function showHostPairError(message) {
  const error = $("hostPairError");
  error.textContent = message;
  error.hidden = !message;
  $("hostPairPin").setAttribute("aria-invalid", message ? "true" : "false");
}

function setHostPairBusy(busy) {
  $("hostPairSubmit").disabled = busy;
  $("hostPairSubmit").textContent = busy ? "Pairing…" : "Pair";
  $("hostPairForm").setAttribute("aria-busy", busy ? "true" : "false");
}

function normalizeCertFingerprint(value) {
  const hex = String(value || "").replace(/[\s:-]/g, "").toUpperCase();
  return /^[0-9A-F]{64}$/.test(hex) ? hex : "";
}

// formatCertFingerprint prints it the way `sysmon-agent -pair` does.
function formatCertFingerprint(hex) {
  return hex ? hex.match(/.{2}/g).join(":") : "";
}

function sentenceStart(text) {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

// releaseVersionPattern matches a real release tag ("v1.2.3" / "1.2.3", with an
// optional pre-release suffix). Anything else — notably the "dev" placeholder a
// plain `go build` leaves in main.version — is a dev build. This mirrors the
// agent's own parseSemver check so the badge agrees with what the server will
// actually do about updates.
const releaseVersionPattern = /^v?\d+\.\d+\.\d+([-+].*)?$/;

// renderAgentVersion fills the status-strip build badge: "v0.1.4" for a shipped
// release, "dev" for a hand-built binary. Knowing which one a host is running
// is the difference between "why is there no update banner" and a real problem.
function renderAgentVersion(status) {
  // Resolve the channel BEFORE touching the DOM. A service worker can serve a
  // cached index.html without #agentVersion alongside a newer app.js, and if
  // this bailed out on the missing element it would leave state.agentChannel
  // empty — which makes isDevBuild() false and un-suppresses the update panel
  // on a dev build. The channel must not depend on the badge existing.
  const version = String(status?.version || "").trim();
  state.agentVersion = version;
  // Older agents (and pre-update-subsystem builds) report no version at all;
  // treat that as "unknown", not as a release.
  state.agentChannel = version ? (releaseVersionPattern.test(version) ? "release" : "dev") : "";

  const badge = $("agentVersion");
  if (!badge) {
    return;
  }
  if (!state.agentChannel) {
    badge.hidden = true;
    badge.classList.remove("is-release", "is-dev");
    badge.textContent = "";
    return;
  }
  const isRelease = state.agentChannel === "release";
  badge.hidden = false;
  badge.classList.toggle("is-release", isRelease);
  badge.classList.toggle("is-dev", !isRelease);
  // Just the number: the colour already says release or dev, and the strip
  // shares its row with the host name, which a longer badge squeezed.
  badge.textContent = isRelease ? version.replace(/^v/, "") : version;
  badge.title = isRelease
    ? `Running release ${version}`
    : `Running a development build (${version}) - self-update is disabled`;
}

// renderBuildToken shows the in-view host's dashboard build as "v155" beside
// the channel badge, where it tells something: every hand-built binary reads
// "dev", so for those (and agents too old to say) the token is what tells
// which build a host runs, and a host on another build than this app's own
// says so. A release on this app's own build needs no second badge.
function renderBuildToken(status) {
  const badge = $("buildToken");
  if (!badge) {
    return;
  }
  const build = String(status?.dashboard_build || "").trim();
  const match = /^sysmon-static-(v\d+)$/.exec(build);
  const redundant = state.agentChannel === "release" && build === dashboardBuild;
  badge.hidden = !match || redundant;
  badge.textContent = match ? match[1] : "";
  badge.title = !match ? "" : build === dashboardBuild ? `Dashboard build ${build}` :
    `Host dashboard build ${build}; this app is ${dashboardBuild}`;
}

// isDevBuild reports whether the agent is an untagged build. Dev builds cannot
// self-update (the agent refuses, since there is no version to compare), so the
// entire update panel — banner *and* error states — is suppressed for them: the
// "dev" badge in the status strip already says why, and an update notice that
// can never be acted on is just noise.
function isDevBuild() {
  return state.agentChannel === "dev";
}

// Show the update notice as soon as /api/status reports a release the user can
// install. Dismissals are stored per version. Hosts without in-dashboard
// installation can supply a manual command.
function renderUpdatePanel(status) {
  const panel = $("updatePanel");
  if (!panel) {
    return;
  }
  // A dev build never self-updates, so it gets no update UI at all — not a
  // banner, not an error. The "dev" build badge is the explanation.
  if (isDevBuild()) {
    hideUpdatePanel();
    state.updateAvailable = false;
    return;
  }
  const update = status?.update || {};
  const latest = String(update.latest_version || "").trim();
  const available = update.available === true && latest !== "";
  state.updateAvailable = available;
  state.updateLatestVersion = latest;
  state.updateURL = String(update.url || "");

  panel.classList.remove("update-applying", "update-error");
  const applyBtn = $("updateApplyBtn");
  const commandEl = $("updateCommand");
  if (commandEl) commandEl.hidden = true;
  if (applyBtn) applyBtn.hidden = false;
  const lastApply = update.last_apply && typeof update.last_apply === "object" ? update.last_apply : null;
  const lastApplyAt = String(lastApply?.finished_at || "");

  // The Linux root updater records each run. A run that finished after the tap
  // is this update's: a failure is shown now rather than after the watchdog,
  // and a run that installed nothing (no newer release by then) ends the wait.
  if (state.updateApplying && lastApplyAt !== "" && lastApplyAt !== state.updateApplyBaseline) {
    const failed = lastApply.ok !== true;
    endUpdateApplying();
    state.updateLastApplyAt = lastApplyAt;
    if (failed) {
      showUpdateError({ error: lastApply.error || "the updater failed" }, 0);
      return;
    }
  }

  // The agent reporting a version other than the one we started from means the
  // swap landed. Leave the applying state on that signal rather than waiting
  // for the service-worker staleness reload, which may not fire (and never
  // fires at all if the update rolled back to the same version).
  if (
    state.updateApplying &&
    state.agentVersion &&
    state.updateApplyingFromVersion &&
    state.agentVersion !== state.updateApplyingFromVersion
  ) {
    endUpdateApplying();
    // A peer's new version does not reload this app, so say it landed.
    if (state.hostID) {
      showTransientStatus(`${currentHostLabel()} updated to ${state.agentVersion}`);
    }
  }

  if (state.updateApplying) {
    panel.hidden = false;
    if (state.hostID) {
      // The app belongs to the agent that served it, so a peer's update leaves
      // it as it is; the notice closes when the peer reports the new version.
      const host = currentHostLabel();
      setUpdateMessage(latest ? `Updating ${host} to ${latest}.` : `Updating ${host}.`, host);
    } else {
      const message = latest ? `Updating to ${latest}.` : "Updating Sysmon.";
      setUpdateMessage(`${message} The dashboard will reload automatically.`);
    }
    panel.classList.add("update-applying");
    // Only the apply button is disabled. The dismiss × stays live: if the agent
    // never comes back, this box is the user's only way out of it.
    if (applyBtn) applyBtn.disabled = true;
    return;
  }

  state.updateLastApplyAt = lastApplyAt;
  const supported = status?.update_check_supported === true;
  const command = String(status?.update_command || "").trim();
  const dismissed = latest !== "" && readStoredBoolean(updateDismissedKey(latest));
  if (!available || (!supported && command === "") || dismissed) {
    hideUpdatePanel();
    if (applyBtn) applyBtn.disabled = false;
    return;
  }

  panel.hidden = false;
  if (applyBtn) applyBtn.disabled = false;
  const host = state.hostID ? currentHostLabel() : "";
  const forHost = host ? ` for ${host}` : "";
  if (!supported) {
    setUpdateMessage(`Sysmon ${latest} is available${forHost}. Run this command on the host.`, host);
    if (commandEl) {
      commandEl.textContent = command;
      commandEl.hidden = false;
    }
    if (applyBtn) applyBtn.hidden = true;
    return;
  }
  setUpdateMessage(`Sysmon ${latest} is available${forHost}.`, host);
}

// sendUpdate triggers the in-dashboard self-update of the host in view: POST
// /api/update with an empty body, or the relay's /api/hosts/<id>/update for a
// peer, then on 202 flip into the "Updating..." state. For this agent that
// waits for the existing dashboard-build staleness reload (the new binary's
// /api/status reports a new dashboard_build, the service worker evicts the
// cached shell, and the dashboard reloads); for a peer it waits for the
// peer's status to report the new version. Non-202 outcomes are surfaced in
// the banner so the user can see why it refused (501 unsupported, 409
// disabled, 502 network).
async function sendUpdate() {
  if (openViewOnlyPairing()) {
    return;
  }
  if (state.updateApplying) {
    return;
  }
  const applyBtn = $("updateApplyBtn");
  if (applyBtn) applyBtn.disabled = true;
  const generation = state.hostGeneration;
  beginUpdateApplying();
  renderUpdatePanel({ update: { available: true, latest_version: state.updateLatestVersion, url: state.updateURL } });
  try {
    const response = await fetchWithTimeout(
      hostAPIPath("update"),
      { method: "POST", headers: { "Content-Type": "application/json" }, body: "" },
      updateRequestTimeoutMS,
    );
    const decision = await response.json().catch(() => ({}));
    if (!isCurrentHost(generation)) {
      // Another host is in view now; the switch already ended this wait.
      return;
    }
    if (response.status === 202) {
      renderUpdatePanel({ update: { available: true, latest_version: decision?.latest_version || state.updateLatestVersion } });
      scheduleUpdatePoll();
      return;
    }
    endUpdateApplying();
    showUpdateError(decision, response.status);
  } catch (error) {
    if (!isCurrentHost(generation)) {
      return;
    }
    endUpdateApplying();
    showUpdateError({ error: error?.message || "request failed" }, 0);
  }
}

// updateApplyWatchdogMS bounds how long the "Updating..." box may persist. The
// agent stops itself mid-swap, so a failed or rolled-back update can leave the
// dashboard waiting for a reload that never comes.
const updateApplyWatchdogMS = 5 * 60 * 1000;

// updateRequestTimeoutMS covers the agent's own budget for POST /api/update
// (a two-minute download plus the helper start on Windows; on Linux up to 15 s
// for the root updater to take the request), plus the relay's hop for a peer.
// The auxiliary 5 s budget cut a slow download short and reported a failure
// for an update still under way.
const updateRequestTimeoutMS = 150 * 1000;

// beginUpdateApplying enters the applying state and arms the escape hatch. The
// watchdog is armed here rather than in scheduleUpdatePoll so it covers every
// path into this state — including one where the POST succeeds but the poll is
// never scheduled.
function beginUpdateApplying() {
  state.updateApplying = true;
  state.updateApplyingFromVersion = state.agentVersion || "";
  state.updateApplyBaseline = state.updateLastApplyAt || "";
  clearUpdateWatchdog();
  state.updateWatchdogTimer = setTimeout(() => {
    if (!state.updateApplying) {
      return;
    }
    endUpdateApplying();
    showUpdateError(
      { error: "the agent did not come back in time; it may have rolled back to the previous version" },
      0,
    );
  }, updateApplyWatchdogMS);
}

// endUpdateApplying leaves the applying state and tears down both timers. Every
// exit from "Updating..." goes through here so the flag can never be left set
// with no timer still running to clear it.
function endUpdateApplying() {
  state.updateApplying = false;
  state.updateApplyingFromVersion = "";
  clearUpdatePoll();
  clearUpdateWatchdog();
}

function clearUpdateWatchdog() {
  if (state.updateWatchdogTimer) {
    clearTimeout(state.updateWatchdogTimer);
    state.updateWatchdogTimer = null;
  }
}

// scheduleUpdatePoll keeps the /api/status poll warm while the agent swaps +
// restarts so the dashboard notices the new build as soon as it is up. Without
// this the existing poll cadence would still catch it, but we poll more eagerly
// for a short window to surface the reload quickly.
function scheduleUpdatePoll() {
  if (state.updatePollTimer) {
    return;
  }
  state.updatePollTimer = setInterval(() => {
    if (!state.updateApplying) {
      clearUpdatePoll();
      return;
    }
    fetchStatus();
  }, 2000);
  // The timeout that bounds this state lives in beginUpdateApplying so it is
  // armed on every path, not only when the poll happens to be scheduled.
}

function clearUpdatePoll() {
  if (state.updatePollTimer) {
    clearInterval(state.updatePollTimer);
    state.updatePollTimer = null;
  }
}

// showUpdateError renders a refused update as a banner with the agent's reason
// (errUpdateUnsupported -> 501, errUpdateDisabled -> 409, errUpdateNetwork /
// errUpdateChecksum -> 502). The user can dismiss it; a retry re-checks the
// channel via the existing /api/status poll.
function showUpdateError(decision, status) {
  const panel = $("updatePanel");
  if (!panel) {
    return;
  }
  // Unreachable in normal use (a dev build never renders the Update button),
  // but keep the suppression here too so no code path can surface an update
  // failure on a build that was never going to update.
  if (isDevBuild()) {
    hideUpdatePanel();
    return;
  }
  panel.hidden = false;
  panel.classList.add("update-error");
  const commandEl = $("updateCommand");
  if (commandEl) commandEl.hidden = true;
  const reason = String(decision?.error || `HTTP ${status || "?"}`).trim();
  const latest = state.updateLatestVersion || decision?.latest_version || "";
  const prefix = latest ? `${latest} update failed: ` : "Update failed: ";
  setUpdateMessage(prefix + reason);
  const applyBtn = $("updateApplyBtn");
  if (applyBtn) {
    applyBtn.disabled = false;
    applyBtn.hidden = false;
  }
}

// dismissUpdate records a per-version dismissal in localStorage so the banner
// does not nag every load. A newer release ships under a new tag, which changes
// the dismissal key, so the banner re-appears for that release once, and a
// status-strip tap that finds a dismissed release clears its dismissal
// (undismissUpdate), so closing the banner never hides an update for good.
function dismissUpdate() {
  // An explicit dismissal always wins, including out of the "Updating..."
  // state. Without this, renderUpdatePanel's applying branch re-shows the box
  // on every call and the × does nothing — leaving an unclosable panel if the
  // agent never comes back from a swap.
  endUpdateApplying();
  hideUpdatePanel();
  const applyBtn = $("updateApplyBtn");
  if (applyBtn) applyBtn.disabled = false;
  state.updateAvailable = false;
  const latest = state.updateLatestVersion;
  if (latest) {
    writeStoredBoolean(updateDismissedKey(latest), true);
  }
}

// autoShellRefreshKeyPrefix namespaces the once-per-server-build guard below.
const autoShellRefreshKeyPrefix = "sysmon:auto-shell-refresh-";

// maybeAutoRefreshStaleShell reloads the cached PWA shell when the agent is
// serving a newer build than the one running.
//
// Recovering by tapping the status strip has always been possible, but it
// requires knowing to do it — and a stale shell can be actively stuck (an older
// build could get wedged showing an update banner with no working dismiss),
// which is exactly when a user is least able to discover the gesture. So do it
// for them.
//
// Strictly once per server build, because refreshStaticAssets() reloads the
// page: if the reload does not resolve the mismatch, a second attempt would
// loop forever. The guard lives in localStorage (which survives the reload and
// the cache purge); if it cannot be persisted we skip the auto-refresh entirely
// and leave the user with the tap-to-refresh issue message, because an
// unguarded reload loop is far worse than a stale shell.
function maybeAutoRefreshStaleShell(serverBuild) {
  if (!serverBuild || serverBuild === dashboardBuild) {
    return;
  }
  if (state.autoShellRefreshAttempted || state.staticRefreshInFlight) {
    return;
  }
  const key = autoShellRefreshKeyPrefix + serverBuild;
  if (readStoredBoolean(key)) {
    return;
  }
  writeStoredBoolean(key, true);
  if (!readStoredBoolean(key)) {
    // Storage is unavailable or rejected the write; without a durable guard the
    // reloaded page would land right back here.
    return;
  }
  state.autoShellRefreshAttempted = true;
  showTransientStatus(`Updating app to ${serverBuild}`);
  refreshStaticAssets();
}

async function refreshStaticAssets() {
  if (state.staticRefreshInFlight) {
    return;
  }
  state.staticRefreshInFlight = true;
  stopVisibleTimers();
  try {
    await unregisterSysmonServiceWorkers();
    await deleteSysmonStaticCaches();
  } finally {
    window.location.reload();
  }
}

async function unregisterSysmonServiceWorkers() {
  const serviceWorker = navigator.serviceWorker;
  if (!serviceWorker || typeof serviceWorker.getRegistrations !== "function") {
    return;
  }
  const registrations = await serviceWorker.getRegistrations();
  await Promise.all(registrations.map((registration) => (
    registration && typeof registration.unregister === "function"
      ? registration.unregister()
      : false
  )));
}

async function deleteSysmonStaticCaches() {
  if (!window.caches || typeof window.caches.keys !== "function" || typeof window.caches.delete !== "function") {
    return;
  }
  const keys = await window.caches.keys();
  await Promise.all(keys
    .filter((key) => String(key).startsWith("sysmon-static-"))
    .map((key) => window.caches.delete(key)));
}

function renderStatusError(error) {
  const message = String(error?.message || "").trim();
  state.statusIssueMessages = [`status unavailable: ${message || "request failed"}`];
  renderIssuesPanel();
}

function renderDisplayModeIssues() {
  const displayMode = currentDisplayMode();
  state.displayIssueMessages = shouldWarnAboutDisplayMode(displayMode)
    ? [`Display is in ${clientModeLabel(displayMode)} mode; open the installed Home Screen app for final monitor verification`]
    : [];
  renderIssuesPanel();
}

function shouldWarnAboutDisplayMode(displayMode) {
  return isMobileClient() && displayMode !== "standalone";
}

function clientCheckAgeLabel(clientCheck) {
  const parsed = clientCheckLastSeenTimeMS(clientCheck);
  if (parsed === null) {
    return "";
  }
  return ` / seen ${formatSampleAge(parsed)}`;
}

function statusProofClientCheck(status) {
  return status?.device_client_check?.seen ? status.device_client_check : status?.client_check;
}

function clientCheckLastSeenTimeMS(clientCheck) {
  if (!clientCheck?.seen || !clientCheck.last_seen) {
    return null;
  }
  const parsed = Date.parse(clientCheck.last_seen);
  return Number.isFinite(parsed) ? parsed : null;
}

function isMobileClient() {
  const userAgent = String(navigator.userAgent || "");
  return /\b(iPhone|iPad|iPod|Android|Mobile)\b/.test(userAgent);
}

function clientModeLabel(displayMode) {
  switch (displayMode) {
    case "standalone":
      return "app";
    case "fullscreen":
      return "full";
    case "minimal-ui":
      return "mini";
    case "browser":
      return "web";
    default:
      return "mode NA";
  }
}

async function fetchSettings(options = {}) {
  const clearIssueOnSuccess = options.clearIssueOnSuccess !== false;
  const requestSeq = state.settingsRequestSeq;
  try {
    const response = await fetchWithTimeout("/api/settings", { cache: "no-store" }, auxiliaryTimeoutMS);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const settings = await response.json();
    if (requestSeq === state.settingsRequestSeq) {
      applySettings(settings);
      if (clearIssueOnSuccess) {
        clearSettingsIssue();
      }
    }
  } catch (error) {
    if (requestSeq === state.settingsRequestSeq) {
      renderSettingsError("settings unavailable", error, "fetch");
      applySettings(state.settings);
    }
  }
}

async function updateSettings(update, interaction = "") {
  if (openViewOnlyPairing()) {
    return;
  }
  const requestSeq = state.settingsRequestSeq + 1;
  state.settingsRequestSeq = requestSeq;
  state.settingsInFlight = true;
  const previousSettings = state.settings;
  const optimisticSettings = mergeSettings(state.settings, update);
  applySettings(optimisticSettings);
  try {
    const response = await fetchWithTimeout("/api/settings", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(update),
    }, auxiliaryTimeoutMS);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    const settings = await response.json();
    if (requestSeq === state.settingsRequestSeq) {
      applySettings(settings);
      clearSettingsIssue();
      sendSettingsInteraction(interaction);
    }
  } catch (error) {
    if (requestSeq === state.settingsRequestSeq) {
      applySettings(previousSettings);
      renderSettingsError("settings update failed", error, "update");
      showTransientStatus(error.message ? `Settings failed: ${error.message}` : "Settings failed");
      fetchSettings({ clearIssueOnSuccess: false });
    }
  } finally {
    if (requestSeq === state.settingsRequestSeq) {
      state.settingsInFlight = false;
    }
  }
}

function sendSettingsInteraction(interaction) {
  interaction = String(interaction || "").trim();
  if (!interaction) {
    return;
  }
  sendClientCheck({ interaction });
}

function mergeSettings(base, update) {
  const next = { ...base, ...update };
  if (update?.thresholds) {
    next.thresholds = { ...(base.thresholds || defaultThresholds), ...update.thresholds };
  }
  return next;
}

function applySettings(settings) {
  const refreshMS = Number(settings?.refresh_ms);
  const panel = String(settings?.panel || "").toLowerCase();
  state.settings = {
    dim: Boolean(settings?.dim),
    shift: Boolean(settings?.shift),
    refresh_ms: refreshOptionsMS.includes(refreshMS) ? refreshMS : 1000,
    panel: panelOptions.includes(panel) ? panel : "all",
    thresholds: normalizeThresholds(settings?.thresholds),
  };
  state.interval = state.settings.refresh_ms;
  document.body.classList.toggle("dim", state.settings.dim);
  document.body.classList.toggle("shift", state.settings.shift);
  setPressed($("dimBtn"), state.settings.dim);
  setPressed($("shiftBtn"), state.settings.shift);
  schedulePolling();
}

function normalizeThresholds(thresholds) {
  const normalized = { ...defaultThresholds };
  for (const target of thresholdTargets) {
    normalized[target.key] = normalizeThresholdValue(thresholds?.[target.key], defaultThresholds[target.key], target);
  }
  return normalized;
}

function normalizeThresholdValue(value, fallback, target) {
  const numeric = Number(value);
  if (!Number.isInteger(numeric) || numeric < target.min || numeric > target.max) {
    return fallback;
  }
  return numeric;
}

function restoreWakePreference() {
  if (!readStoredBoolean(wakePreferenceKey)) {
    setWakeButtonIdle();
    return;
  }
  state.wakeWanted = true;
  requestWakeLock();
}

function readStoredBoolean(key) {
  try {
    return window.localStorage?.getItem(key) === "1";
  } catch {
    return false;
  }
}

function writeStoredBoolean(key, value) {
  try {
    window.localStorage?.setItem(key, value ? "1" : "0");
  } catch {
  }
}

function render(metrics) {
  renderDeviceActivity(metrics.device_activity, metrics.timestamp);
  $("hostname").textContent = metrics.hostname || "unknown";
  const system = [metrics.os, metrics.arch].filter(Boolean).join(" / ");
  // Viewing a peer says so in words as well as in the accent tint: the
  // control row above every page acts on whatever host this line names.
  renderPlatform(state.hostID ? joinDetail([`via ${homeHostName()}`, system]) : system, metrics.platform);
  renderMetricTimestamp(metrics.timestamp, metrics.collection_duration_ms);
  renderMetricAlerts(metrics);
  renderCollectionErrors(metrics.collection_errors);
  renderGPUAlarm(metrics);

  const cpuMetric = metricPercent(metrics.cpu_percent);
  const memoryMetric = capacityPercent(metrics.memory);
  const primaryGPU = firstAvailableGPU(metrics.gpu);
  const gpuMetric = primaryGPU ? metricPercent(primaryGPU.usage_percent) : unavailable();
  const net = networkTotals(metrics.network);

  recordHistoryFrame(metrics.timestamp, {
    cpu: cpuMetric,
    mem: memoryMetric,
    gpu: gpuMetric,
    net,
    disk: storageThroughput(metrics.storage),
  });

  // CPU: outer ring = utilization, inner ring = core clock (filled against the
  // max/boost clock), center = util %, sub = live/boost GHz -- the pair gives the
  // inner ring's fill a readable scale. Temperature + core/package power show on
  // the detail line below.
  setGauge("cpuGauge", "cpuValue", cpuMetric, "%", thresholdValue("cpu_warn"));
  setInnerRing("cpuGauge", clockRingMetric(metrics.cpu_clock, metrics.cpu_clock_max, metrics.cpu_clock_base));
  const cpuClock = numberMetric(metrics.cpu_clock);
  const cpuClockMax = numberMetric(metrics.cpu_clock_max);
  setGaugeSub("cpuSub", cpuClock.available
    ? (formatClockPair(cpuClock.value, cpuClockMax.available ? cpuClockMax.value : null) || "--")
    : "--");

  // GPU: outer ring = utilization, inner ring = VRAM %, center = util %,
  // sub = used/total VRAM. Temperature + board power show on the detail line.
  const gpuWarn = thresholdValue("gpu_warn");
  setGauge("gpuGauge", "gpuValue", gpuMetric, "%", gpuWarn);
  const gpuVram = primaryGPU ? capacityPercent(primaryGPU.memory) : unavailable();
  setInnerRing("gpuGauge", vramRingMetric(gpuVram, gpuWarn));
  setGaugeSub("gpuSub", gpuVram.available
    ? (formatGibPair(gpuVram.usedBytes, gpuVram.totalBytes) || "--")
    : "--");
  const gpuSubEl = $("gpuSub");
  if (gpuSubEl) {
    gpuSubEl.title = primaryGPU?.memory_kind === "shared"
      ? "Shared GPU memory: the VRAM carve-out plus GTT (system RAM the GPU maps)"
      : "";
  }

  // RAM: outer ring = utilization, inner ring = running speed against the
  // rated EXPO/XMP profile, center = util %, sub = used/total bytes.
  setGauge("memGauge", "memValue", memoryMetric, "%", thresholdValue("memory_warn"));
  setInnerRing("memGauge", memorySpeedRingMetric(metrics.memory_speed));
  setGaugeSub("memSub", memoryMetric.available
    ? (formatBytesPair(memoryMetric.usedBytes, memoryMetric.totalBytes) || "--")
    : "--");

  // NET: outer ring = download, inner ring = upload (both scaled to a 1 Gbps
  // reference), center = download rate, sub = upload rate.
  setNetGauge(net);

  renderPrimaryCardDetails(metrics, primaryGPU);
  state.lastProcesses = metrics.processes || { available: false };
  renderApps(metrics.processes);
  renderStorage(metrics.storage);
  renderGPUEngines(primaryGPU);
  renderDocker(metrics.docker);
}

// renderGPUEngines lists the primary GPU's engines on the Status page
// (gpu_engines.go): which part of the GPU is busy, which the single usage
// figure on the card cannot say. Windows reports every engine; Linux NVIDIA
// reports the video encoder and decoder. Hidden when the host reports none.
const gpuEngineRowLimit = 6;
function renderGPUEngines(gpu) {
  const panel = $("gpuEnginesPanel");
  const list = $("gpuEnginesList");
  const summary = $("gpuEnginesSummary");
  if (!panel || !list || !summary) {
    return;
  }
  const engines = Array.isArray(gpu?.engines) ? gpu.engines.filter((engine) => nonEmptyText(engine?.name)) : [];
  panel.hidden = engines.length === 0;
  list.textContent = "";
  if (engines.length === 0) {
    summary.textContent = "--";
    return;
  }
  summary.textContent = nonEmptyText(gpu.name) || "GPU";
  const warn = thresholdValue("gpu_warn");
  for (const engine of engines.slice(0, gpuEngineRowLimit)) {
    const usage = numberMetric(engine.usage_percent);
    const row = document.createElement("div");
    row.className = "engine-row";
    const name = document.createElement("span");
    name.className = "engine-name";
    name.textContent = engine.name;
    const bar = document.createElement("span");
    bar.className = "engine-bar";
    const fill = document.createElement("span");
    fill.className = "engine-bar-fill";
    if (usage.available) {
      fill.style.setProperty("--w", `${clamp(usage.value, 0, 100)}%`);
      fill.style.setProperty("--c", colorFor(usage.value, warn));
    }
    bar.append(fill);
    const value = document.createElement("span");
    value.className = "engine-value";
    value.textContent = usage.available ? formatProcPercent(usage.value) : "--";
    row.append(name, bar, value);
    list.append(row);
  }
}

// renderDocker lists the host's Docker containers on the Status page
// (docker.go, the agent's -docker). Hidden when the agent does not read
// Docker. The list changes once per agent pass (every 15 s), so the rows are
// rebuilt only when the pass or the CPU threshold changes, not every frame.
function renderDocker(docker) {
  const panel = $("dockerPanel");
  const list = $("dockerList");
  const summary = $("dockerSummary");
  if (!panel || !list || !summary) {
    return;
  }
  if (!docker || typeof docker !== "object") {
    panel.hidden = true;
    if (panel.dataset.docker) {
      delete panel.dataset.docker;
      list.textContent = "";
      summary.textContent = "--";
    }
    return;
  }
  const warn = thresholdValue("cpu_warn");
  const key = [docker.available, docker.endpoint, docker.updated_at, docker.error, docker.note, docker.total, docker.running, warn].join("|");
  panel.hidden = false;
  if (panel.dataset.docker === key) {
    return;
  }
  panel.dataset.docker = key;
  list.textContent = "";
  if (!docker.available) {
    summary.textContent = docker.updated_at ? "unavailable" : "waiting";
    const note = document.createElement("div");
    note.className = "storage-note";
    note.textContent = nonEmptyText(docker.error) || "Docker is unavailable";
    list.append(note);
    return;
  }
  const total = Number(docker.total) || 0;
  const running = Number(docker.running) || 0;
  summary.textContent = `${running}/${total} running`;
  const rows = Array.isArray(docker.containers) ? docker.containers : [];
  for (const container of rows) {
    list.append(dockerRow(container, warn));
  }
  if (rows.length < total) {
    const more = document.createElement("div");
    more.className = "storage-note";
    more.textContent = `${total - rows.length} more not shown`;
    list.append(more);
  }
  if (nonEmptyText(docker.note)) {
    const note = document.createElement("div");
    note.className = "storage-note";
    note.textContent = docker.note;
    list.append(note);
  }
  if (total === 0) {
    const none = document.createElement("div");
    none.className = "storage-note";
    none.textContent = "No containers";
    list.append(none);
  }
}

function dockerRow(container, warn) {
  const running = container?.state === "running";
  const row = document.createElement("div");
  row.className = running ? "docker-row" : "docker-row stopped";

  const head = document.createElement("div");
  head.className = "docker-row-head";
  const name = document.createElement("span");
  name.className = "docker-name";
  name.textContent = nonEmptyText(container?.name) || nonEmptyText(container?.id) || "container";
  const cpu = numberMetric(container?.cpu_percent);
  const cpuEl = document.createElement("span");
  cpuEl.className = "docker-cpu";
  cpuEl.textContent = cpu.available ? formatProcPercent(cpu.value) : "--";
  if (cpu.available) {
    cpuEl.style.color = colorFor(cpu.value, warn);
  } else if (running && cpu.error) {
    cpuEl.title = cpu.error;
  }
  head.append(name, cpuEl);

  const foot = document.createElement("div");
  foot.className = "docker-row-foot";
  const meta = document.createElement("span");
  meta.className = "docker-meta";
  const health = nonEmptyText(container?.health);
  if (health) {
    const healthEl = document.createElement("span");
    healthEl.className = `docker-health ${health}`;
    healthEl.textContent = health;
    meta.append(healthEl, " \u00b7 ");
  }
  // Docker's own status phrase ("Up 6 days", "Exited (0) 2 hours ago"),
  // less the health it repeats.
  const status = nonEmptyText(container?.status).replace(/\s*\((healthy|unhealthy|health: starting)\)/i, "");
  meta.append([status || nonEmptyText(container?.state), nonEmptyText(container?.image)].filter(Boolean).join(" \u00b7 "));
  const mem = capacityPercent(container?.memory);
  const memEl = document.createElement("span");
  memEl.className = "docker-mem";
  memEl.textContent = mem.available ? `${formatBytes(mem.usedBytes)} / ${formatBytes(mem.totalBytes)}` : (running ? "--" : "");
  foot.append(meta, memEl);
  row.append(head, foot);
  return row;
}

// networkTotals sums RX/TX byte rates across every interface into one aggregate
// pair for the NET gauge. available stays false until at least one interface
// reports a rate (the first poll is always warming up the counters).
function networkTotals(network) {
  if (!network || !network.available || !network.interfaces?.length) {
    return { available: false, rx: 0, tx: 0 };
  }
  let rx = 0;
  let tx = 0;
  let available = false;
  for (const item of network.interfaces) {
    const rxMetric = numberMetric(item.rx_bytes_per_second);
    const txMetric = numberMetric(item.tx_bytes_per_second);
    if (rxMetric.available) { rx += rxMetric.value; available = true; }
    if (txMetric.available) { tx += txMetric.value; available = true; }
  }
  return { available, rx, tx };
}

// netRingPercent scales a byte/second rate to a 0-100 ring fill against a 1 Gbps
// reference so the rings give a rough sense of how saturated the link is.
function netRingPercent(bytesPerSecond) {
  const value = finiteNumber(bytesPerSecond);
  if (value === null || value < 0) {
    return 0;
  }
  return clamp((value / netRingReferenceBytesPerSecond) * 100, 0, 100);
}

// setNetGauge drives the NET card: outer ring + center = download, inner ring +
// sub = upload. Network has no user threshold, so the rings warn against a fixed
// near-saturation mark and a missing sample mutes the gauge like any other.
function setNetGauge(net) {
  const gauge = $("netGauge");
  const value = $("netValue");
  const unit = $("netUnit");
  const upload = $("netSub");
  if (!net.available) {
    gauge.classList.add("unavailable", "hide-inner");
    gauge.style.setProperty("--p", 100);
    gauge.style.setProperty("--c", "#394656");
    value.textContent = "NA";
    unit.hidden = true;
    upload.textContent = "--";
    return;
  }
  gauge.classList.remove("unavailable");
  const down = netRingPercent(net.rx);
  const up = netRingPercent(net.tx);
  gauge.style.setProperty("--p", down);
  gauge.style.setProperty("--c", colorFor(down, netRingWarnPercent));
  setInnerRing("netGauge", { available: true, value: up, color: colorFor(up, netRingWarnPercent) });
  const download = rateParts(net.rx);
  const uploadRate = rateParts(net.tx);
  const downloadUnit = `↓ ${download.unit}/s`;
  if (unit.textContent !== downloadUnit) unit.textContent = downloadUnit;
  unit.hidden = false;
  if (value.textContent !== download.number) value.textContent = download.number;
  const uploadText = `↑${uploadRate.number}${uploadRate.unit}/s`;
  if (upload.textContent !== uploadText) upload.textContent = uploadText;
}

// setInnerRing drives the inner conic ring of a double gauge. Pass a ring with
// { available, value (0-100), color } or an unavailable metric to hide it.
function setInnerRing(gaugeId, ring) {
  const gauge = $(gaugeId);
  if (!gauge) { return; }
  if (!ring || !ring.available) {
    gauge.classList.add("hide-inner");
    return;
  }
  gauge.classList.remove("hide-inner");
  gauge.style.setProperty("--inner-p", clamp(ring.value, 0, 100));
  gauge.style.setProperty("--inner-c", ring.color || "var(--accent)");
}

function setGaugeSub(subId, text) {
  const el = $(subId);
  if (el) { el.textContent = text || "--"; }
}

function vramRingMetric(vram, warnThreshold) {
  if (!vram || !vram.available) {
    return { available: false };
  }
  return { available: true, value: vram.value, color: colorFor(vram.value, warnThreshold) };
}

// clockRingMetric scales the live CPU clock into a 0-100 ring fill so the inner
// ring fills as the CPU ramps toward peak frequency. When both base and max
// (boost ceiling) are reported it scales base->max, so the visible travel spans
// the actual boost headroom instead of 0->max (idle base clock would otherwise
// sit near the bottom). It degrades to clock/max, then to a fixed reference,
// when those aren't reported. A ~5% floor keeps a thin sliver visible whenever
// the CPU is clocking, so the ring is never fully empty at idle. Clock isn't an
// alert metric, so the ring keeps the steady accent colour rather than warning
// by threshold like utilization/temperature do.
function clockRingMetric(clockMetric, maxClockMetric, baseClockMetric) {
  const clock = numberMetric(clockMetric);
  if (!clock.available || clock.value <= 0) {
    return { available: false };
  }
  const max = numberMetric(maxClockMetric);
  const base = numberMetric(baseClockMetric);
  let value;
  if (base.available && base.value > 0 && max.available && max.value > base.value) {
    value = ((clock.value - base.value) / (max.value - base.value)) * 100; // base -> max
  } else if (max.available && max.value > 0) {
    value = (clock.value / max.value) * 100; // degenerate/missing base
  } else {
    value = (clock.value / clockRingReferenceMHz) * 100; // last-resort fixed reference
  }
  return { available: true, value: clamp(Math.max(5, value), 0, 100), color: "var(--accent)" };
}

// memorySpeedRingMetric fills the RAM inner ring with how much of the rated
// overclock the memory is actually running. Unlike the load rings, full is the
// goal here: a full green ring means the EXPO/XMP profile is active, and a
// partial amber one means the board trained below it (profile off in BIOS, or a
// failed training that fell back). It scales JEDEC -> rated, like the CPU clock
// ring scales base -> max, so a kit stuck at JEDEC reads as nearly empty rather
// than 80% full. The same ~5% floor keeps a sliver visible.
function memorySpeedRingMetric(speed) {
  const current = finiteNumber(speed?.configured_mtps);
  const rated = finiteNumber(speed?.rated_mtps);
  if (!speed?.available || current === null || current <= 0 || rated === null || rated <= 0) {
    return { available: false };
  }
  if (current >= rated) {
    return { available: true, value: 100, color: "var(--good)" };
  }
  const jedec = finiteNumber(speed.jedec_mtps);
  const value = jedec !== null && jedec > 0 && rated > jedec
    ? ((current - jedec) / (rated - jedec)) * 100
    : (current / rated) * 100;
  return { available: true, value: clamp(Math.max(5, value), 0, 100), color: "var(--warn)" };
}

// memorySpeedLabel renders the RAM card identity line as running/rated, e.g.
// "DDR5 · 6000/6000 EXPO", so the inner ring's fill has a readable scale. MT/s
// is left implied (that is how DDR speeds are quoted) to keep the line within a
// phone card. Returns "" when the running speed is unknown, so the caller falls
// back to memory_name.
function memorySpeedLabel(speed) {
  const current = finiteNumber(speed?.configured_mtps);
  if (!speed?.available || current === null || current <= 0) {
    return "";
  }
  const rated = finiteNumber(speed.rated_mtps);
  const profile = nonEmptyText(speed.rated_profile);
  const type = nonEmptyText(speed.type);
  const pair = rated !== null && rated > 0
    ? `${current}/${rated}${profile ? ` ${profile}` : ""}`
    : `${current} MT/s`;
  return type ? `${type} · ${pair}` : pair;
}

// memorySpeedTitle spells the comparison out in full for the gauge tooltip.
function memorySpeedTitle(speed) {
  if (!speed) {
    return "";
  }
  if (!speed.available) {
    return nonEmptyText(speed.error) ? `RAM speed unavailable: ${speed.error}` : "";
  }
  const parts = [`Running ${speed.configured_mtps} MT/s`];
  if (speed.rated_mtps > 0) {
    parts.push(`rated ${speed.rated_mtps} MT/s${speed.rated_profile ? ` (${speed.rated_profile})` : ""}`);
  }
  if (speed.jedec_mtps > 0 && speed.rated_profile !== "JEDEC") {
    parts.push(`JEDEC ${speed.jedec_mtps} MT/s`);
  }
  return parts.join(", ");
}

function renderCollectionErrors(errors) {
  state.metricIssueMessages = Array.isArray(errors)
    ? errors.map((message) => String(message || "").trim()).filter(Boolean)
    : [];
  renderIssuesPanel();
}

function renderMetricError(error) {
  const message = String(error?.message || "").trim();
  state.metricIssueMessages = [`metrics unavailable: ${message || "request failed"}`];
  renderIssuesPanel();
}

function renderSettingsError(prefix, error, kind) {
  const message = String(error?.message || "").trim();
  state.settingsIssueMessages = [`${prefix}: ${message || "request failed"}`];
  state.settingsIssueKind = kind;
  renderIssuesPanel();
}

function renderClientCheckError(error) {
  const message = String(error?.message || "").trim();
  state.clientIssueMessages = [`client check unavailable: ${message || "request failed"}`];
  renderIssuesPanel();
}

function clearClientCheckIssue() {
  if (state.clientIssueMessages.length === 0) {
    return;
  }
  state.clientIssueMessages = [];
  renderIssuesPanel();
}

function clearSettingsIssue() {
  if (state.settingsIssueMessages.length === 0) {
    return;
  }
  state.settingsIssueMessages = [];
  state.settingsIssueKind = "";
  renderIssuesPanel();
}

// clearSettingsFetchIssue retires a *read* failure once some other route has
// proved the settings path is reachable. fetchSettings runs exactly once, at
// load, and nothing re-runs it on a timer (a fifth interval would break the
// verifier's interval inventory), so without this a single load-time race
// pinned "settings unavailable" for the whole session -- even though
// /api/status carries the same settings block and renderStatus has been
// applying it every 60 s since. An "update" failure is NOT cleared here: a POST
// that did not save is real news, and the status poll says nothing about it.
function clearSettingsFetchIssue() {
  if (state.settingsIssueKind !== "fetch") {
    return;
  }
  clearSettingsIssue();
}

function renderIssuesPanel() {
  const panel = $("issuesPanel");
  const list = $("issuesList");
  const summary = $("issuesSummary");
  const messages = [
    ...state.statusIssueMessages,
    ...state.displayIssueMessages,
    ...state.settingsIssueMessages,
    ...state.clientIssueMessages,
    ...state.metricIssueMessages,
  ];
  state.issueMessages = messages;
  if (messages.length <= collapsedIssueLimit) {
    state.issuesExpanded = false;
  }
  panel.hidden = messages.length === 0;
  // The "more status" page always shows something: the issue list, or an "all
  // clear" placeholder when there is nothing to report.
  syncStatusPageEmpty();
  panel.classList.toggle("expanded", state.issuesExpanded);
  panel.setAttribute("aria-expanded", state.issuesExpanded ? "true" : "false");
  panel.setAttribute("aria-label", state.issuesExpanded ? "Collapse issue details" : "Expand issue details");
  list.textContent = "";
  if (messages.length === 0) {
    summary.textContent = "--";
    return;
  }

  summary.textContent = `${messages.length} issue${messages.length === 1 ? "" : "s"}`;
  const visibleMessages = state.issuesExpanded ? messages : messages.slice(0, collapsedIssueLimit);
  for (const message of visibleMessages) {
    list.append(issueRow(message));
  }
  if (!state.issuesExpanded && messages.length > collapsedIssueLimit) {
    list.append(issueRow(`${messages.length - collapsedIssueLimit} more`));
  }
}

function renderMetricAlerts(metrics) {
  const panel = $("alertsPanel");
  const list = $("alertsList");
  const summary = $("alertsSummary");
  const messages = metricAlertMessages(metrics);
  state.alertMessages = messages;
  if (messages.length <= collapsedIssueLimit) {
    state.alertsExpanded = false;
  }
  panel.hidden = messages.length === 0;
  panel.classList.toggle("expanded", state.alertsExpanded);
  panel.setAttribute("aria-expanded", state.alertsExpanded ? "true" : "false");
  panel.setAttribute("aria-label", state.alertsExpanded ? "Collapse alert details" : "Expand alert details");
  list.textContent = "";
  if (messages.length === 0) {
    summary.textContent = "--";
    syncAlertsChip(messages);
    syncStatusPageEmpty();
    return;
  }

  summary.textContent = `${messages.length} alert${messages.length === 1 ? "" : "s"}`;
  const visibleMessages = state.alertsExpanded ? messages : messages.slice(0, collapsedIssueLimit);
  for (const message of visibleMessages) {
    list.append(alertRow(message));
  }
  if (!state.alertsExpanded && messages.length > collapsedIssueLimit) {
    list.append(alertRow(`${messages.length - collapsedIssueLimit} more`));
  }
  syncAlertsChip(messages);
  syncStatusPageEmpty();
}

// metricAlertMessages collects the threshold breaches the alerts panel surfaces.
// Readings that already warn on a primary gauge card are deliberately NOT
// repeated here: CPU/GPU/RAM usage lives on the outer rings, CPU die temp on
// the CPU inner ring + detail line, GPU die temp on the GPU detail line, and GPU
// VRAM on the GPU inner ring -- all of them turn red at their threshold, so
// listing them again would just be noise. Only disks (no card), auxiliary
// temperature sensors (board, water, PSU, ...) that are not shown elsewhere,
// and the GPU guard's warn/critical verdict (addGPUGuardAlerts) surface as
// alerts.
function metricAlertMessages(metrics) {
  const messages = [];
  for (const disk of metrics?.disks || []) {
    const label = disk.mountpoint || disk.name || "disk";
    addPercentAlert(messages, `Disk ${label}`, capacityPercent(disk.capacity), thresholdValue("disk_warn"));
  }
  // Drive temperatures are alerted from storage.devices[] rather than from the
  // raw sensor list: the per-device reading is already matched to a drive, so it
  // alerts as "Samsung SSD 990 PRO" instead of an anonymous "nvme Composite"
  // repeated once per drive. isPrimaryCardTemperatureSensor suppresses the raw
  // storage sensors below so the two paths never double-report. The storage
  // panel only COLOURS its temperature, so without this a hot drive would raise
  // no alert at all.
  for (const device of metrics?.storage?.devices || []) {
    const label = String(device?.model || "").trim() || String(device?.name || "").trim() || "drive";
    addTemperatureAlert(messages, label, numberMetric(device.temperature_celsius), thresholdValue("temp_warn_c"));
  }
  for (const sensor of metrics?.temperatures?.sensors || []) {
    if (isPrimaryCardTemperatureSensor(sensor.name)) {
      continue;
    }
    addTemperatureAlert(messages, sensor.name || "sensor", numberMetric(sensor.celsius), thresholdValue("temp_warn_c"));
  }
  const pressure = memoryPressure(metrics);
  if (pressure && pressure.level === "critical") {
    messages.push(`Memory pressure critical (${pressure.critical.join(", ")})`);
  }
  addGPUGuardAlerts(messages, gpuGuardState(metrics));
  addHostAlerts(messages, metrics?.host_alerts);
  return messages;
}

// Host alerts (alerts.go). The agent judges its own rules every 2 s, with or
// without a dashboard open, and sends the notifications itself. Each frame
// carries what is firing as host_alerts; the page lists it like any other
// alert and never re-judges it.
function addHostAlerts(messages, summary) {
  const active = Array.isArray(summary?.active) ? summary.active : [];
  for (const alert of active) {
    const message = nonEmptyText(alert?.message);
    if (message && !messages.includes(message)) {
      messages.push(message);
    }
  }
}

// GPU guard (gpu_guard.go, internal/gpuguard). The agent judges its NVIDIA
// GPU every two seconds, dashboard or not, with hold counts and hysteresis.
// The page shows that verdict and never re-derives it from the raw hotspot,
// so the phone and the host always agree on whether the card is critical.
// The hotspot is not on any card's warn colour, so the warning is listed
// here, which also puts the count on the alerts chip on every page; critical
// adds the full-screen alarm (renderGPUAlarm).
const gpuAlarmSnoozeMS = 60000;
// The guard's defaults (gpuguard.DefaultConfig), used to colour the hotspot
// on a host whose agent publishes no gpu_guard.
const gpuGuardDefaultLines = { warn_c: 90, critical_c: 95 };

function gpuGuardState(metrics) {
  const guard = metrics?.gpu_guard;
  return guard && typeof guard === "object" ? guard : null;
}

function gpuGuardAlarming(guard) {
  return guard?.level === "warn" || guard?.level === "critical";
}

function addGPUGuardAlerts(messages, guard) {
  if (!gpuGuardAlarming(guard)) {
    return;
  }
  const reasons = Array.isArray(guard.reasons) ? guard.reasons : [];
  const deltaWarn = reasons.includes("delta_warn");
  const message = nonEmptyText(guard.message);
  if (message) {
    messages.push(message);
  } else if (!deltaWarn || reasons.length > 1) {
    messages.push(guard.level === "critical" ? "GPU critical temperature" : "GPU temperature warning");
  }
  // The guard's message names the temperature when both are on, so the
  // contact warning needs its own line.
  // Same wording as the guard's own (gpuguard deltaMessage).
  if (deltaWarn && reasons.length > 1) {
    const delta = numberMetric(guard.delta_celsius);
    const line = finiteNumber(guard.thresholds?.delta_warn_c);
    const amount = delta.available ? `${formatTemp(delta.value)} ` : "far ";
    const limit = line !== null ? ` (warning at ${formatTemp(line)})` : "";
    messages.push(`GPU hotspot is ${amount}above the core under load${limit}: poor thermal contact?`);
  }
  // The guard's message names the sensor that leads. When the die leads and
  // the memory junction is over a line too, the memory gets its own line.
  const vramReason = reasons.find((r) => r === "vram_warn" || r === "vram_critical");
  const dieReason = reasons.some((r) => /^(hotspot|core)_(warn|critical)$/.test(r));
  if (vramReason && dieReason) {
    const vram = numberMetric(guard.vram_celsius);
    const lines = gpuGuardVRAMLines(guard);
    const line = vramReason === "vram_critical" ? `critical at ${formatTemp(lines.critical_c)}` : `warning at ${formatTemp(lines.warn_c)}`;
    messages.push(`GPU memory (VRAM) ${vram.available ? formatTemp(vram.value) : "hot"}, ${line}`);
  }
}

// gpuGuardLines are the hotspot's warn and critical lines for colouring.
// Without a guard, a card that publishes its junction's critical limit (AMD,
// hotspot_critical_celsius) is coloured by that: warning 10 degrees under it.
function gpuGuardLines(guard, device) {
  const warn = finiteNumber(guard?.thresholds?.warn_c);
  const crit = finiteNumber(guard?.thresholds?.critical_c);
  const deviceCrit = gpuDeviceCritical(device?.hotspot_critical_celsius);
  return {
    warn_c: warn ?? (deviceCrit !== null ? deviceCrit - 10 : gpuGuardDefaultLines.warn_c),
    critical_c: crit ?? deviceCrit ?? gpuGuardDefaultLines.critical_c,
  };
}

// gpuDetailTitle is the GPU detail line's tooltip: the readings a Linux
// AMD/Intel card adds (clock, fan, power limit), left off the line itself.
function gpuDetailTitle(device) {
  if (!device) { return ""; }
  const parts = [];
  const clock = numberMetric(device.clock_mhz);
  if (clock.available) { parts.push(`Clock ${Math.round(clock.value)} MHz`); }
  const fan = numberMetric(device.fan_rpm);
  if (fan.available) { parts.push(`Fan ${Math.round(fan.value)} RPM`); }
  const limit = numberMetric(device.power_limit_watts);
  if (limit.available) { parts.push(`Power limit ${formatPower(limit.value)}`); }
  if (device.integrated) { parts.push("Integrated GPU"); }
  return parts.join(" · ");
}

// gpuDeviceCritical is a device's published critical temperature, or null.
function gpuDeviceCritical(metric) {
  const critical = numberMetric(metric);
  return critical.available && critical.value > 0 ? critical.value : null;
}

// gpuGuardVRAMLines are the memory junction's lines (gpuguard
// DefaultVRAMWarnC / DefaultVRAMCritC when the guard publishes none).
const gpuGuardDefaultVRAMLines = { warn_c: 100, critical_c: 106 };

function gpuGuardVRAMLines(guard, device) {
  const warn = finiteNumber(guard?.thresholds?.vram_warn_c);
  const crit = finiteNumber(guard?.thresholds?.vram_critical_c);
  const deviceCrit = gpuDeviceCritical(device?.vram_critical_celsius);
  return {
    warn_c: warn ?? (deviceCrit !== null ? deviceCrit - 10 : gpuGuardDefaultVRAMLines.warn_c),
    critical_c: crit ?? deviceCrit ?? gpuGuardDefaultVRAMLines.critical_c,
  };
}

// gpuTempSpan is one extra GPU reading on the card's detail line, coloured
// by its own lines rather than the core's warn colour.
function gpuTempSpan(className, label, value, lines, separated) {
  const span = document.createElement("span");
  span.className = className;
  if (value >= lines.critical_c) {
    span.classList.add("crit");
  } else if (value >= lines.warn_c) {
    span.classList.add("warn");
  }
  span.textContent = `${separated ? " · " : ""}${label} ${formatTemp(value)}`;
  return span;
}

function renderGPUAlarm(metrics) {
  const overlay = $("gpuAlarm");
  if (!overlay) {
    return;
  }
  const guard = gpuGuardState(metrics);
  if (guard?.level !== "critical") {
    // The episode is over: the next one must show at once.
    state.gpuAlarmSnoozedUntilMS = 0;
    overlay.hidden = true;
    return;
  }
  const core = guard.source === "core";
  const reasons = Array.isArray(guard.reasons) ? guard.reasons : [];
  // The memory junction leads when it alone is critical.
  const memory = reasons.includes("vram_critical") && !reasons.includes("hotspot_critical") && !reasons.includes("core_critical");
  const lead = numberMetric(memory ? guard.vram_celsius : core ? guard.core_celsius : guard.hotspot_celsius);
  $("gpuAlarmHost").textContent = nonEmptyText(metrics.hostname) || "This host";
  $("gpuAlarmTitle").textContent = lead.available
    ? `GPU ${memory ? "memory" : core ? "core" : "hotspot"} ${formatTemp(lead.value)}`
    : "GPU overheating";
  const hotTemp = numberMetric(guard.hotspot_celsius);
  const coreTemp = numberMetric(guard.core_celsius);
  const delta = numberMetric(guard.delta_celsius);
  const vramTemp = numberMetric(guard.vram_celsius);
  const power = numberMetric(guard.power_watts);
  $("gpuAlarmReadings").textContent = joinDetail([
    memory && hotTemp.available ? `hotspot ${formatTemp(hotTemp.value)}` : "",
    (memory || !core) && coreTemp.available ? `core ${formatTemp(coreTemp.value)}` : "",
    !memory && !core && delta.available ? `delta ${formatTemp(delta.value)}` : "",
    !memory && vramTemp.available ? `VRAM ${formatTemp(vramTemp.value)}` : "",
    power.available ? formatPower(power.value) : "",
  ]) || "--";
  $("gpuAlarmMessage").textContent = nonEmptyText(guard.message) || "GPU critical temperature";
  $("gpuAlarmAction").textContent = gpuAlarmActionText(guard);
  const snoozed = state.gpuAlarmSnoozedHost === state.hostID && nowMS() < state.gpuAlarmSnoozedUntilMS;
  const wasHidden = overlay.hidden;
  overlay.hidden = snoozed;
  if (wasHidden && !snoozed) {
    focusElement($("gpuAlarmDismiss"));
  }
}

// gpuAlarmActionText says what the host did about it, in the guard's words:
// warn mode only logs what act mode would do (last_action "would_...").
function gpuAlarmActionText(guard) {
  const failed = nonEmptyText(guard.action_error);
  if (failed) {
    return `The guard's action failed: ${failed}`;
  }
  if (guard.mode !== "act") {
    switch (guard.last_action) {
      case "would_stop_apps":
        return "Warn mode: nothing changed. Act mode would end GPU apps now.";
      case "would_limit_power":
        return "Warn mode: nothing changed. Act mode would lower the power limit.";
      default:
        return "Warn mode: nothing changed on the host. Stop the GPU load.";
    }
  }
  switch (guard.action) {
    case "apps_stopped":
      return "Power limit at minimum and GPU apps ended.";
    case "power_limited":
      return "Power limit at minimum. GPU apps end if it stays critical.";
    default:
      return "Stop the GPU load.";
  }
}

function snoozeGPUAlarm() {
  const overlay = $("gpuAlarm");
  if (!overlay || overlay.hidden) {
    return;
  }
  state.gpuAlarmSnoozedUntilMS = nowMS() + gpuAlarmSnoozeMS;
  state.gpuAlarmSnoozedHost = state.hostID;
  overlay.hidden = true;
}

function handleGPUAlarmKeydown(event) {
  if (event?.key === "Escape" && !$("gpuAlarm").hidden) {
    snoozeGPUAlarm();
  }
}

// isPrimaryCardTemperatureSensor reports whether a temperature-sensor name is
// already shown on a primary gauge card: the CPU die reading that feeds the CPU
// card (inner ring + detail line), or a GPU die reading that feeds a GPU card
// detail line. Those carry their own warn colour on the cards, so alerting them
// again here just repeats what the rings already show; auxiliary sensors (board,
// water, PSU, chipset, ...) have no card and stay. Mirrors the Go-side
// pickCPUTemperature/isCPUTemperatureSensor classification in metrics.go.
function isPrimaryCardTemperatureSensor(name) {
  const n = String(name || "").toLowerCase();
  if (!n) {
    return false;
  }
  // GPU die sensors are each carried by a GPU device's temperature_celsius, so
  // any GPU-named sensor is treated as already shown on a GPU card.
  for (const fragment of ["gpu", "nvidia", "geforce", "radeon", "arc"]) {
    if (n.includes(fragment)) {
      return true;
    }
  }
  // Storage die sensors (NVMe/SATA SSD, HDD) are alerted from storage.devices[]
  // in metricAlertMessages, where each reading is already matched to a named
  // drive. Suppressing them here keeps the two paths from double-reporting --
  // the raw list would otherwise emit an anonymous "nvme Composite" per drive.
  for (const fragment of ["hdd", "ssd", "nvme", "disk"]) {
    if (n.includes(fragment)) {
      return true;
    }
  }
  // Reject non-CPU-die sensors (board, water, PSU, RAM) before the CPU
  // name check so e.g. a "CPU VRM"/"board" reading is not mistaken for the die.
  for (const fragment of [
    "dimm", "ram", "memory",
    "water", "ambient", "board", "chipset", "motherboard",
    "psu", "battery",
  ]) {
    if (n.includes(fragment)) {
      return false;
    }
  }
  for (const fragment of ["cpu", "core", "package", "socket", "tctl", "tdie", "tcase", "k10temp", "coretemp", "k8temp", "ryzen", "xeon", "epyc", "threadripper"]) {
    if (n.includes(fragment)) {
      return true;
    }
  }
  return false;
}

function addPercentAlert(messages, label, metric, threshold) {
  if (!metric.available || metric.value < threshold) {
    return;
  }
  messages.push(`${label} ${Math.round(metric.value)}% over ${threshold}%`);
}

function addTemperatureAlert(messages, label, metric, threshold) {
  if (!metric.available || metric.value < threshold) {
    return;
  }
  messages.push(`${label} ${formatTemp(metric.value)} over ${formatTemp(threshold)}`);
}

function toggleIssuesPanel() {
  // If the user is selecting text inside the rows to copy it, do not collapse
  // the panel out from under the selection.
  if (window.getSelection && window.getSelection().toString()) {
    return;
  }
  if (state.issueMessages.length <= collapsedIssueLimit) {
    return;
  }
  state.issuesExpanded = !state.issuesExpanded;
  renderIssuesPanel();
}

function toggleAlertsPanel() {
  if (window.getSelection && window.getSelection().toString()) {
    return;
  }
  if (state.alertMessages.length <= collapsedIssueLimit) {
    return;
  }
  state.alertsExpanded = !state.alertsExpanded;
  renderMetricAlertsFromMessages(state.alertMessages);
}

function renderMetricAlertsFromMessages(messages) {
  const panel = $("alertsPanel");
  const list = $("alertsList");
  const summary = $("alertsSummary");
  panel.hidden = messages.length === 0;
  panel.classList.toggle("expanded", state.alertsExpanded);
  panel.setAttribute("aria-expanded", state.alertsExpanded ? "true" : "false");
  panel.setAttribute("aria-label", state.alertsExpanded ? "Collapse alert details" : "Expand alert details");
  list.textContent = "";
  summary.textContent = messages.length === 0 ? "--" : `${messages.length} alert${messages.length === 1 ? "" : "s"}`;
  const visibleMessages = state.alertsExpanded ? messages : messages.slice(0, collapsedIssueLimit);
  for (const message of visibleMessages) {
    list.append(alertRow(message));
  }
  if (!state.alertsExpanded && messages.length > collapsedIssueLimit) {
    list.append(alertRow(`${messages.length - collapsedIssueLimit} more`));
  }
  syncAlertsChip(messages);
  syncStatusPageEmpty();
}

// showAlertDetails swipes to the page that owns the Alerts panel. No
// stopPropagation needed: the alert chip is a separate button above the
// full-header refresh target, so refreshing never handles this tap.
function showAlertDetails() {
  pagerGoTo?.("statusPage");
}

// syncAlertsChip keeps the one globally-visible trace of an alert in sync. The
// count is the whole point: the panel it links to is a swipe away, so the chip
// has to say how much is over there.
function syncAlertsChip(messages) {
  const chip = $("alertsChip");
  chip.hidden = messages.length === 0;
  $("alertsChipCount").textContent = String(messages.length);
  chip.setAttribute(
    "aria-label",
    `${messages.length} alert${messages.length === 1 ? "" : "s"}; show details`,
  );
}

// syncStatusPageEmpty shows the "All clear" placeholder only when BOTH lists on
// the Status page are empty. The empty state used to key off the issue
// list alone, which was correct while alerts lived on the shell chrome; left
// that way, a host with a hot drive and no collector issues would render
// "All clear" directly beneath a red alert list.
function syncStatusPageEmpty() {
  const empty = $("issuesEmpty");
  if (empty) {
    empty.hidden = state.issueMessages.length !== 0 || state.alertMessages.length !== 0;
  }
}

function handleAlertsPanelKeydown(event) {
  if (event.key !== "Enter" && event.key !== " ") {
    return;
  }
  event.preventDefault();
  toggleAlertsPanel();
}

function handleIssuesPanelKeydown(event) {
  if (event.key !== "Enter" && event.key !== " ") {
    return;
  }
  event.preventDefault();
  toggleIssuesPanel();
}

function setGauge(gaugeId, valueId, metric, unit, warnThreshold = defaultThresholds.cpu_warn) {
  const gauge = $(gaugeId);
  const value = $(valueId);
  const gaugeValue = metric.available ? clamp(metric.value, 0, 100) : 0;
  gauge.classList.toggle("unavailable", !metric.available);
  if (metric.available) {
    gauge.style.setProperty("--p", gaugeValue);
    gauge.style.setProperty("--c", colorFor(gaugeValue, warnThreshold));
  } else {
    gauge.style.setProperty("--p", 100);
    gauge.style.setProperty("--c", "#394656");
  }
  value.textContent = metric.available ? `${Math.round(metric.value)}${unit}` : "NA";
}

// Host metrics history. The agent keeps the last 15 minutes in 5 s buckets,
// each the PEAK of every snapshot inside it (history.go). The dashboard seeds
// from /api/history whenever it loads, resumes or switches host, then folds
// each rendered frame into the same buckets, keyed by the host's own
// timestamps so the two sources line up. Before the agent kept this, the
// sparklines held 24 frames -- about five seconds at the stream's rate -- and
// a PWA reopened after hours in the background showed nothing of what happened
// while it was away.
async function fetchHistory() {
  if (!state.historySupported || state.historyInFlight) {
    return;
  }
  state.historyInFlight = true;
  const generation = state.hostGeneration;
  try {
    const response = await fetchWithTimeout(hostAPIPath("history"), { cache: "no-store" }, auxiliaryTimeoutMS);
    if (!isCurrentHost(generation)) {
      return;
    }
    if (!response.ok) {
      // 404: an agent older than the route. The sparklines still fill from
      // live frames, exactly as they always did.
      if (response.status === 404) {
        state.historySupported = false;
      }
      return;
    }
    const payload = await response.json();
    if (!isCurrentHost(generation)) {
      return;
    }
    applyHistoryPayload(payload);
  } catch {
    // Transient failure: the next resume or host switch asks again.
  } finally {
    if (isCurrentHost(generation)) {
      state.historyInFlight = false;
    }
  }
}

function applyHistoryPayload(payload) {
  const stepSeconds = positiveInteger(payload?.step_seconds);
  const retentionSeconds = positiveInteger(payload?.retention_seconds);
  if (stepSeconds && stepSeconds * 1000 !== state.historyStepMS) {
    // Buckets of another width cannot be merged, and the agent's are the
    // ones with the past in them.
    state.historyStepMS = stepSeconds * 1000;
    state.historyPoints = [];
  }
  if (retentionSeconds) {
    state.historyRetentionMS = retentionSeconds * 1000;
  }
  const byTime = new Map(state.historyPoints.map((point) => [point.t, point]));
  for (const raw of Array.isArray(payload?.points) ? payload.points : []) {
    const t = safeIntegerNumber(raw?.t);
    if (t === null) {
      continue;
    }
    const point = byTime.get(t) || { t };
    for (const key of historyKeys) {
      peakHistory(point, key, historyNumber(raw[key]));
    }
    byTime.set(t, point);
  }
  state.historyPoints = [...byTime.values()].sort((a, b) => a.t - b.t);
  trimHistory();
  renderHistoryViews(true);
}

// historyNumber reads one JSON field: null is a gap, and must not become 0.
function historyNumber(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function recordHistoryFrame(timestamp, frame) {
  const at = Date.parse(timestamp || "");
  if (Number.isFinite(at)) {
    const point = historyPointFor(at - (at % state.historyStepMS));
    peakHistory(point, "cpu", frame.cpu?.available ? frame.cpu.value : null);
    peakHistory(point, "mem", frame.mem?.available ? frame.mem.value : null);
    peakHistory(point, "gpu", frame.gpu?.available ? frame.gpu.value : null);
    peakHistory(point, "net_rx", frame.net?.available ? frame.net.rx : null);
    peakHistory(point, "net_tx", frame.net?.available ? frame.net.tx : null);
    peakHistory(point, "disk", frame.disk?.available ? frame.disk.value : null);
  }
  renderHistoryViews();
}

// historyPointFor returns the bucket a live frame belongs to. Frames carry the
// host's current time, so one older than the newest bucket that is not already
// in the list means the host clock stepped backwards: start over, as the agent
// does, instead of parking new readings behind stale ones.
function historyPointFor(bucket) {
  const points = state.historyPoints;
  const last = points[points.length - 1];
  if (last && last.t === bucket) {
    return last;
  }
  if (last && bucket < last.t) {
    const existing = points.find((point) => point.t === bucket);
    if (existing) {
      return existing;
    }
    state.historyPoints = [];
  }
  const point = { t: bucket };
  state.historyPoints.push(point);
  trimHistory();
  return point;
}

function peakHistory(point, key, value) {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return;
  }
  const current = point[key];
  point[key] = typeof current === "number" && Number.isFinite(current) ? Math.max(current, value) : value;
}

function trimHistory() {
  const points = state.historyPoints;
  if (points.length === 0) {
    return;
  }
  const oldest = points[points.length - 1].t - state.historyRetentionMS;
  const keepFrom = points.findIndex((point) => point.t > oldest);
  if (keepFrom > 0) {
    points.splice(0, keepFrom);
  }
}

// historySeries returns `count` values, oldest first, ending at endBucket. Each
// value is the peak over `span` consecutive buckets, or null when none of them
// holds a reading. Slots are placed by time, so a stretch the agent did not
// record shows as a gap instead of squeezing the bars together.
function historySeries(key, endBucket, count, span = 1) {
  if (!endBucket) {
    return Array(count).fill(null);
  }
  const byTime = new Map(state.historyPoints.map((point) => [point.t, point]));
  const step = state.historyStepMS;
  const series = [];
  for (let slot = count - 1; slot >= 0; slot -= 1) {
    let value = null;
    for (let i = span - 1; i >= 0; i -= 1) {
      const sample = byTime.get(endBucket - (slot * span + i) * step)?.[key];
      if (typeof sample === "number" && Number.isFinite(sample)) {
        value = value === null ? sample : Math.max(value, sample);
      }
    }
    series.push(value);
  }
  return series;
}

function netRingSample(value) {
  return value === null ? null : netRingPercent(value);
}

function renderHistoryViews(force = false) {
  const newest = state.historyPoints[state.historyPoints.length - 1];
  const endBucket = newest ? newest.t : 0;
  // The card sparklines are the last two minutes; CPU's slot holds the
  // per-core grid instead (renderCoreGrid).
  renderSparkline("memTrend", historySeries("mem", endBucket, sparklineSampleLimit), thresholdValue("memory_warn"));
  renderSparkline("gpuTrend", historySeries("gpu", endBucket, sparklineSampleLimit), thresholdValue("gpu_warn"));
  renderSparkline("netTrend", historySeries("net_rx", endBucket, sparklineSampleLimit).map(netRingSample), netRingWarnPercent);
  // The panel's 360 bars are rebuilt at most once a second, or when a new
  // bucket opens, instead of on every 5 Hz frame.
  const now = nowMS();
  if (force || endBucket !== state.historyRenderedBucket || now - state.historyRenderedAtMS >= 1000) {
    state.historyRenderedBucket = endBucket;
    state.historyRenderedAtMS = now;
    renderHistoryPanel(endBucket);
  }
}

const historyPanelRows = [
  { key: "cpu", label: "CPU", warn: () => thresholdValue("cpu_warn"), scale: (v) => v, format: (v) => `${Math.round(v)}%` },
  { key: "mem", label: "RAM", warn: () => thresholdValue("memory_warn"), scale: (v) => v, format: (v) => `${Math.round(v)}%` },
  { key: "gpu", label: "GPU", warn: () => thresholdValue("gpu_warn"), scale: (v) => v, format: (v) => `${Math.round(v)}%` },
  { key: "net_rx", label: "NET ↓", warn: () => netRingWarnPercent, scale: netRingPercent, format: (v) => `${formatRateCompact(v)}/s` },
  // Disk throughput spans six orders of magnitude, so its bars are log-scaled
  // (diskActivityPercent) and drawn in the accent colour: a busy disk is not a
  // warning in itself.
  { key: "disk", label: "DISK", warn: () => null, neutral: true, scale: diskActivityPercent, format: (v) => `${formatRateCompact(v)}/s` },
];

// diskActivityPercent maps a byte rate onto a 0-100 bar on a log scale: 1 KB/s
// is about a sixth of the bar, 1 MB/s half, 1 GB/s full.
function diskActivityPercent(bytesPerSecond) {
  const value = finiteNumber(bytesPerSecond);
  if (value === null || value <= 0) {
    return 0;
  }
  return clamp((Math.log10(1 + value / 1000) / 6) * 100, 0, 100);
}

// renderHistoryPanel draws the last 15 minutes on the History page: one
// strip per metric with the window's peak beside it. Hidden until the agent
// (or the live stream) has produced a single bucket.
function renderHistoryPanel(endBucket) {
  const panel = $("historyPanel");
  const list = $("historyList");
  const summary = $("historySummary");
  if (!panel || !list || !summary) {
    return;
  }
  const points = state.historyPoints;
  panel.hidden = points.length === 0;
  list.textContent = "";
  if (points.length === 0) {
    summary.textContent = "--";
    return;
  }
  const coveredMS = points[points.length - 1].t - points[0].t + state.historyStepMS;
  const minutes = Math.max(1, Math.round(coveredMS / 60000));
  summary.textContent = `last ${minutes} min · peaks`;
  for (const row of historyPanelRows) {
    const series = historySeries(row.key, endBucket, historyPanelSlots, historyPanelSpan);
    const element = document.createElement("div");
    element.className = "history-row";
    const label = document.createElement("span");
    label.className = "history-label";
    label.textContent = row.label;
    const strip = document.createElement("span");
    strip.className = "history-strip";
    const warn = row.warn();
    let windowPeak = null;
    for (const value of series) {
      if (value !== null) {
        windowPeak = windowPeak === null ? value : Math.max(windowPeak, value);
      }
      const bar = sparklineBar(value === null ? null : row.scale(value), warn);
      if (row.neutral && value !== null) {
        bar.style.setProperty("--c", "var(--accent)");
      }
      strip.append(bar);
    }
    const peakText = document.createElement("span");
    peakText.className = "history-peak";
    peakText.textContent = windowPeak === null ? "--" : row.format(windowPeak);
    element.append(label, strip, peakText);
    list.append(element);
  }
}

function renderSparkline(id, samples, warnThreshold) {
  const container = $(id);
  const recentSamples = (samples || []).slice(-sparklineSampleLimit);
  const paddedSamples = [
    ...Array(Math.max(0, sparklineSampleLimit - recentSamples.length)).fill(null),
    ...recentSamples,
  ];
  container.textContent = "";
  for (const sample of paddedSamples) {
    container.append(sparklineBar(sample, warnThreshold));
  }
}

function sparklineBar(sample, warnThreshold) {
  const bar = document.createElement("span");
  bar.className = "sparkline-bar";
  if (sample === null || !Number.isFinite(sample)) {
    bar.classList.add("unavailable");
    return bar;
  }
  const value = clamp(sample, 0, 100);
  bar.style.setProperty("--h", `${Math.max(6, Math.round(value))}%`);
  bar.style.setProperty("--c", colorFor(value, warnThreshold));
  return bar;
}

// renderCoreGrid fills the CPU card's per-core strip from metrics.cpu_cores:
// one thin bar per logical core (bar height = that core's busy %, highlighted
// when at/above the busy threshold), with the "Busy Threads N/M" count on the
// card's note row above it. It answers "single- or multi-threaded?" -- a
// question the averaged cpu_percent hides. Both are left empty when per-core
// data is unavailable; the rows keep their height, so the cards stay aligned.
function renderCoreGrid(cores) {
  const el = $("cpuCores");
  const note = $("cpuNote");
  if (!el) { return; }
  el.textContent = "";
  if (note) {
    note.textContent = "";
    note.classList.remove("busy");
  }
  if (!cores || !cores.available || !Array.isArray(cores.cores) || cores.cores.length === 0) {
    return;
  }
  const count = Number.isFinite(cores.count) ? cores.count : cores.cores.length;
  const busy = Number.isFinite(cores.busy) ? cores.busy : 0;
  const threshold = finiteNumber(cores.busy_threshold);

  if (note) {
    note.textContent = `Busy Threads ${busy}/${count}`;
    if (busy > 0) { note.classList.add("busy"); }
  }

  const bars = document.createElement("span");
  bars.className = "core-grid-bars";
  for (const raw of cores.cores) {
    const bar = document.createElement("span");
    bar.className = "core-bar";
    const value = clamp(raw, 0, 100);
    bar.style.setProperty("--h", `${Math.max(8, Math.round(value))}%`);
    if (threshold !== null && value >= threshold) { bar.classList.add("busy"); }
    bars.append(bar);
  }
  el.append(bars);
}

// renderPrimaryCardDetails fills the two rows under each card's identity line
// with the readings NOT already shown by the rings/center labels. The detail
// row holds the main reading: CPU/GPU temperature and power draw, RAM swap,
// and internet latency on NET. The note row below it holds the second one:
// busy threads, GPU hotspot/VRAM, RAM pressure, and Tailscale (online +
// exit-node state). Each row is a single line, so the four cards keep the same
// rows at the same height. The detail row is colour-coded by the temperature
// threshold for the CPU and GPU cards.
function renderPrimaryCardDetails(metrics, primaryGPU) {
  const tempWarn = thresholdValue("temp_warn_c");

  renderCardIdentities(metrics, primaryGPU);

  const cpuTemp = numberMetric(metrics.cpu_temperature);
  const cpuPower = numberMetric(metrics.cpu_power);
  // Both power figures matter -- the cores-only rail is what AMD Adrenalin and
  // Ryzen Master call "CPU power", while the package figure is what the socket
  // actually draws (~30 W more on a chiplet part, which includes the IO die and
  // misc rails). They render as a "core / package" pair rather than two labelled
  // segments so the whole detail line stays on one row of the CPU card. The pair
  // is AMD-only and collapses to the package figure alone elsewhere.
  const cpuCorePower = numberMetric(metrics.cpu_core_power);
  setCardDetail("cpuDetail", joinDetail([
    cpuTemp.available ? formatTemp(cpuTemp.value) : "",
    formatPowerPair(cpuPower, cpuCorePower),
  ]), cpuTemp, tempWarn);
  renderCoreGrid(metrics.cpu_cores);

  const gpuTemp = primaryGPU ? numberMetric(primaryGPU.temperature_celsius) : unavailable();
  const gpuHotspot = primaryGPU ? numberMetric(primaryGPU.hotspot_temperature_celsius) : unavailable();
  const gpuPower = primaryGPU ? numberMetric(primaryGPU.power_watts) : unavailable();
  setCardDetail("gpuDetail", joinDetail([
    gpuTemp.available ? formatTemp(gpuTemp.value) : "",
    gpuPower.available ? formatPower(gpuPower.value) : "",
  ]), gpuTemp, tempWarn);
  // Hotspot and VRAM sit on the note row, each coloured by the GPU guard's
  // lines, apart from the core's warn colour on the detail row: different
  // sensors, different limits.
  const gpuVRAM = primaryGPU ? numberMetric(primaryGPU.vram_temperature_celsius) : unavailable();
  const gpuNote = $("gpuNote");
  gpuNote.textContent = "";
  if (gpuHotspot.available) {
    gpuNote.append(gpuTempSpan("gpu-hotspot-detail", "Hotspot", gpuHotspot.value, gpuGuardLines(gpuGuardState(metrics), primaryGPU), false));
  }
  if (gpuVRAM.available) {
    gpuNote.append(gpuTempSpan("gpu-vram-detail", "VRAM", gpuVRAM.value, gpuGuardVRAMLines(gpuGuardState(metrics), primaryGPU), gpuHotspot.available));
  }
  $("gpuDetail").title = gpuDetailTitle(primaryGPU);

  const swap = capacityPercent(metrics.memory_swap);
  setCardDetail("memDetail", swap.available ? `${formatBytes(swap.usedBytes)} swap` : "no swap", null, null);
  const memNote = $("memNote");
  const pressure = memoryPressure(metrics);
  memNote.classList.remove("warn", "crit");
  if (pressure && pressure.level !== "low") {
    memNote.classList.add(pressure.level === "critical" ? "crit" : "warn");
  }
  memNote.textContent = pressure ? `Pressure ${pressure.level}` : "";
  memNote.title = pressure ? pressure.title : "";

  renderNetLatency(metrics.network && metrics.network.latency);
  renderTailscaleNote(metrics.tailscale);
}

// memoryPressure is the RAM card's answer to "is anything short of memory",
// the same on every OS: { level, critical, title }, or null when the host
// reports no pressure reading. level ("low", "high", "critical") is the worse
// of the readings present: Linux PSI memory stall (high from 10% "some", the
// share of the last 10 s in which at least one task waited on memory; critical
// from 10% "full", in which every task did), Windows commit charge (high from
// 80% of the commit limit, critical from 90%). critical names each reading at
// its critical limit for the alert; title names every reading and its limits.
function memoryPressure(metrics) {
  let rank = -1;
  const critical = [];
  const title = [];
  const pressure = metrics?.pressure;
  const some = numberMetric(pressure?.memory_some);
  const full = numberMetric(pressure?.memory_full);
  if (some.available || full.available) {
    let stallRank = 0;
    if (some.available && some.value >= stallSomeHighPercent) {
      stallRank = 1;
    }
    if (full.available && full.value >= stallFullCriticalPercent) {
      stallRank = 2;
      critical.push(`stall full ${formatPressure(full.value)}`);
    }
    rank = Math.max(rank, stallRank);
    title.push(`Stall ${stallPair(some, full)} (10 s average). High from stall some ${stallSomeHighPercent}%, critical from stall full ${stallFullCriticalPercent}%.`);
    const cpu = stallPair(pressure?.cpu_some);
    const io = stallPair(pressure?.io_some, pressure?.io_full);
    if (cpu) {
      title.push(`CPU stall ${cpu}.`);
    }
    if (io) {
      title.push(`IO stall ${io}.`);
    }
  }
  const commit = capacityPercent(metrics?.memory_commit);
  if (commit.available) {
    let commitRank = 0;
    if (commit.value >= commitHighPercent) {
      commitRank = 1;
    }
    if (commit.value >= commitCriticalPercent) {
      commitRank = 2;
      critical.push(`commit ${Math.round(commit.value)}%`);
    }
    rank = Math.max(rank, commitRank);
    title.push(`Commit ${Math.round(commit.value)}%: ${formatBytes(commit.usedBytes)} of the ${formatBytes(commit.totalBytes)} commit limit (RAM plus page files). High from commit ${commitHighPercent}%, critical from commit ${commitCriticalPercent}%.`);
  }
  if (rank < 0) {
    return null;
  }
  return { level: memoryPressureLevels[rank], critical, title: title.join(" ") };
}

// stallPair formats a PSI some/full pair as "some 0.4%, full 0.0%", leaving
// out a half the host does not report; empty when it reports neither.
function stallPair(some, full) {
  const s = numberMetric(some);
  const f = numberMetric(full);
  return [s.available ? `some ${formatPressure(s.value)}` : "", f.available ? `full ${formatPressure(f.value)}` : ""].filter(Boolean).join(", ");
}

function formatPressure(value) {
  return `${value < 10 ? value.toFixed(1) : Math.round(value)}%`;
}

// renderApps drives the App details page: the Apps view (processes grouped by
// executable) and the Processes view (one row per PID), each with a client-side
// re-sort. It degrades to a graceful message when the platform cannot enumerate
// processes; unavailable per-field cells render as an em dash.
function renderApps(processes) {
  const body = $("processesBody");
  const summary = $("processesSummary");
  const panel = $("processesPanel");
  if (!body) {
    return;
  }
  body.textContent = "";
  if (!processes || !processes.available) {
    renderAgentCost(null);
    summary.textContent = processes?.error ? "unavailable" : "--";
    if (panel) {
      panel.classList.add("processes-unavailable");
    }
    body.append(processesMessage(processes?.error ? processes.error : "process metrics unavailable"));
    return;
  }
  if (panel) {
    panel.classList.remove("processes-unavailable");
  }
  summary.textContent = `${processes.total || 0} process${processes.total === 1 ? "" : "es"}`;
  renderAgentCost(processes.agent);
  const rows = appsView === "processes" ? processes.processes || [] : processes.apps || [];
  if (rows.length === 0) {
    body.append(processesMessage("no processes reported"));
    return;
  }
  gpuColumnPercent = rows.some((row) => numberMetric(row.gpu_percent).available);
  reflectGPUColumn();
  const sorted = sortProcessRows(rows, procSort);
  for (const row of sorted) {
    body.append(processRow(row, appsView));
  }
}

// setProcessesView toggles the Apps/Processes view and re-renders from the last
// metrics payload. Re-rendering rather than waiting for the next poll keeps the
// toggle snappy and lets the client-side sort apply immediately.
function setProcessesView(view) {
  if (view !== "apps" && view !== "processes") {
    return;
  }
  if (appsView === view) {
    return;
  }
  appsView = view;
  expandedProcessKey = "";
  $("processesViewApps").classList.toggle("active", view === "apps");
  $("processesViewApps").setAttribute("aria-selected", view === "apps" ? "true" : "false");
  $("processesViewProcs").classList.toggle("active", view === "processes");
  $("processesViewProcs").setAttribute("aria-selected", view === "processes" ? "true" : "false");
  renderApps(lastProcessSet());
}

// renderStorage drives the per-drive Storage page: one row per
// physical device with model/name/size + temperature up top, a horizontal fill
// bar (coloured by the disk_warn threshold), and used/total + mountpoints below.
// A drive with no mounted filesystem (e.g. an unmounted NTFS drive) renders its
// temperature and a "\u2014" capacity rather than a bogus 0%. Hidden when the
// whole set is unavailable, mirroring the GPU/process panels.
function renderStorage(storage) {
  const panel = $("storagePanel");
  const list = $("storageList");
  const summary = $("storageSummary");
  if (!panel || !list || !summary) {
    return;
  }
  list.textContent = "";
  if (!storage || !storage.available || !Array.isArray(storage.devices) || storage.devices.length === 0) {
    panel.hidden = true;
    summary.textContent = "--";
    return;
  }
  panel.hidden = false;
  summary.textContent = `${storage.devices.length} drive${storage.devices.length === 1 ? "" : "s"}`;
  const diskWarn = thresholdValue("disk_warn");
  const tempWarn = thresholdValue("temp_warn_c");
  for (const device of storage.devices) {
    list.append(storageRow(device, diskWarn, tempWarn));
  }
}

// storageThroughput sums every drive's read+write rate, matching the agent's
// history field; unavailable until some drive reports a rate.
function storageThroughput(storage) {
  let total = 0;
  let available = false;
  for (const device of storage?.available ? storage.devices || [] : []) {
    for (const metric of [device?.read_bytes_per_second, device?.write_bytes_per_second]) {
      const rate = numberMetric(metric);
      if (rate.available) {
        total += rate.value;
        available = true;
      }
    }
  }
  return available ? { available: true, value: total } : unavailable();
}

function storageRow(device, diskWarn, tempWarn) {
  const row = document.createElement("div");
  row.className = "storage-row";

  const head = document.createElement("div");
  head.className = "storage-row-head";
  const model = document.createElement("span");
  model.className = "storage-model";
  model.textContent = storageDeviceLabel(device);
  const temp = numberMetric(device.temperature_celsius);
  const tempEl = document.createElement("span");
  tempEl.className = "storage-temp";
  tempEl.textContent = temp.available ? formatTemp(temp.value) : "--";
  if (temp.available) {
    tempEl.style.color = colorFor(temp.value, tempWarn);
  }
  head.append(model, tempEl);
  row.append(head);

  const cap = capacityPercent(device.capacity);
  const bar = document.createElement("div");
  bar.className = "storage-bar";
  const fill = document.createElement("span");
  fill.className = "storage-bar-fill";
  if (cap.available) {
    fill.style.setProperty("--w", `${clamp(cap.value, 0, 100)}%`);
    fill.style.setProperty("--c", colorFor(cap.value, diskWarn));
  } else {
    fill.classList.add("unavailable");
  }
  bar.append(fill);
  row.append(bar);

  const foot = document.createElement("div");
  foot.className = "storage-row-foot";
  const left = document.createElement("span");
  left.className = "storage-mounts";
  left.textContent = storageFootLeft(device, cap);
  const capText = document.createElement("span");
  capText.className = "storage-cap";
  capText.textContent = cap.available
    ? `${formatBytes(cap.usedBytes)} / ${formatBytes(cap.totalBytes)}`
    : "\u2014";
  foot.append(left, capText);
  row.append(foot);

  // Throughput over the last slow-lane pass (storage_rates.go). Absent while
  // the counters warm up, so a fresh page does not flash zeros.
  const read = numberMetric(device.read_bytes_per_second);
  const write = numberMetric(device.write_bytes_per_second);
  if (read.available || write.available) {
    const io = document.createElement("div");
    io.className = "storage-io";
    io.textContent = `read ${read.available ? formatRateCompact(read.value) : "--"}/s · write ${write.available ? formatRateCompact(write.value) : "--"}/s`;
    row.append(io);
  }

  // A drive with no temperature says why on its own row. For the expected
  // cases (USB bridge, virtual disk) this is the only place the reason shows:
  // the agent lists them under collection_notes and the issues panel skips them.
  if (!temp.available && temp.error) {
    const note = document.createElement("div");
    note.className = "storage-note";
    note.textContent = `No temperature: ${temp.error}`;
    row.append(note);
  }

  return row;
}

// storageDeviceLabel renders the row's identity line: model + short name +
// physical size (e.g. "Samsung 990 PRO 2TB \u00b7 nvme1n1 \u00b7 2.0 TB"),
// falling back to "drive" when nothing is reported.
function storageDeviceLabel(device) {
  const parts = [];
  const model = String(device?.model || "").trim();
  const name = String(device?.name || "").trim();
  if (model) {
    parts.push(model);
  }
  if (name) {
    parts.push(name);
  }
  const sizeBytes = safeIntegerNumber(device?.size_bytes);
  if (sizeBytes !== null && sizeBytes > 0) {
    parts.push(formatBytes(sizeBytes));
  }
  return parts.length > 0 ? parts.join(" \u00b7 ") : "drive";
}

// storageFootLeft renders the bar's caption: the device's mountpoints when it
// has mounted filesystems, otherwise the capacity error ("no mounted
// filesystems") so an unmounted drive explains itself rather than looking
// broken.
function storageFootLeft(device, cap) {
  const mounts = Array.isArray(device?.mountpoints) ? device.mountpoints.filter((m) => m) : [];
  if (mounts.length > 0) {
    return mounts.join(" \u00b7 ");
  }
  if (!cap.available) {
    return cap.error || "not mounted";
  }
  return "";
}

// fetchQuota refreshes the Claude provider on the AI usage page from
// /api/quota. It deliberately owns NO timer of its own: one fetch at load, then
// the existing 60 s status tick. A definitive "not configured" (configured:false
// or 404 from an older agent) latches quotaSupported off so an unconfigured
// host -- every public-release user -- stops asking entirely rather than
// emitting a 404 a minute forever. Trade-off: a host that installs Claude Code
// mid-session needs a reload to see the page.
async function fetchQuota() {
  if (!state.quotaSupported || state.quotaInFlight) {
    return;
  }
  state.quotaInFlight = true;
  const generation = state.hostGeneration;
  try {
    const response = await fetchWithTimeout(hostAPIPath("quota"), { cache: "no-store" }, auxiliaryTimeoutMS);
    if (!isCurrentHost(generation)) {
      return;
    }
    if (!response.ok) {
      // Handle !ok explicitly: the verifier's fetch stub resolves unknown
      // paths to 404, and an unhandled rejection inside node:vm would fail the
      // whole dashboard step. 404 means "agent without the route" -- treat it
      // exactly like an unconfigured host (hide + latch off). Other failures
      // (e.g. a transient 500) leave the page and the latch as-is.
      if (response.status === 404) {
        state.quotaSupported = false;
        renderQuota({ configured: false, source: "none", rows: [] });
      }
      return;
    }
    const payload = await response.json();
    if (!isCurrentHost(generation)) {
      return;
    }
    if (!payload || payload.configured !== true) {
      state.quotaSupported = false;
    }
    renderQuota(payload || {});
  } catch {
    // Transient network failure: leave the page (and the latch) as-is. The
    // next status tick retries.
  } finally {
    if (isCurrentHost(generation)) {
      state.quotaInFlight = false;
    }
  }
}

// fetchCodexUsage reads the local-session summary endpoint on the same cadence
// as Claude quota. It owns no timer and latches independently, so an older agent
// can keep serving Claude's half of the page without polling a missing route.
async function fetchCodexUsage() {
  if (!state.codexUsageSupported || state.codexUsageInFlight) {
    return;
  }
  state.codexUsageInFlight = true;
  const generation = state.hostGeneration;
  try {
    const response = await fetchWithTimeout(hostAPIPath("codex-usage"), { cache: "no-store" }, auxiliaryTimeoutMS);
    if (!isCurrentHost(generation)) {
      return;
    }
    if (!response.ok) {
      if (response.status === 404) {
        state.codexUsageSupported = false;
        renderCodexUsage({ configured: false, source: "none", rows: [], token_days: [] });
      }
      return;
    }
    const payload = await response.json();
    if (!isCurrentHost(generation)) {
      return;
    }
    if (!payload || payload.configured !== true) {
      state.codexUsageSupported = false;
    }
    renderCodexUsage(payload || {});
  } catch {
    // Preserve the last good rendering and retry on the next status tick.
  } finally {
    if (isCurrentHost(generation)) {
      state.codexUsageInFlight = false;
    }
  }
}

// fetchGeminiUsage reads the Gemini CLI usage endpoint on the same cadence as
// Claude quota and Codex usage. It owns no timer and latches independently so
// older agents keep serving the providers they support without 404 churn.
async function fetchGeminiUsage() {
  if (!state.geminiUsageSupported || state.geminiUsageInFlight) {
    return;
  }
  state.geminiUsageInFlight = true;
  const generation = state.hostGeneration;
  try {
    const response = await fetchWithTimeout(hostAPIPath("gemini-usage"), { cache: "no-store" }, auxiliaryTimeoutMS);
    if (!isCurrentHost(generation)) {
      return;
    }
    if (!response.ok) {
      if (response.status === 404) {
        state.geminiUsageSupported = false;
        renderGeminiUsage({ configured: false, source: "none", rows: [], token_days: [] });
      }
      return;
    }
    const payload = await response.json();
    if (!isCurrentHost(generation)) {
      return;
    }
    if (!payload || payload.configured !== true) {
      state.geminiUsageSupported = false;
    }
    renderGeminiUsage(payload || {});
  } catch {
    // Preserve the last good rendering and retry on the next status tick.
  } finally {
    if (isCurrentHost(generation)) {
      state.geminiUsageInFlight = false;
    }
  }
}

// The AI usage page has one column per provider (its fullest window as a large
// percentage, one thin bar per window, the soonest reset and the data's age)
// and one stacked seven-day token chart for all of them. Each provider's colour
// is its identity in the chart, the legend and the column titles; the quota
// bars keep the status colours (quotaColorFor), so the two never share a hue.
const usageProviderMeta = {
  claude: {
    label: "Claude",
    sectionID: "claudeUsage",
    listID: "quotaList",
    peakID: "claudeUsagePeak",
    peakLabelID: "claudeUsagePeakLabel",
    resetID: "claudeUsageReset",
    footerID: "quotaFooter",
    emptyID: "quotaEmpty",
    legendID: "claudeTokenLegend",
    totalID: "claudeTokenTotal",
    payloadKey: "quotaPayload",
    receivedKey: "quotaReceivedAtMS",
  },
  codex: {
    label: "Codex",
    sectionID: "codexUsage",
    listID: "codexQuotaList",
    peakID: "codexUsagePeak",
    peakLabelID: "codexUsagePeakLabel",
    resetID: "codexUsageReset",
    footerID: "codexQuotaFooter",
    emptyID: "codexQuotaEmpty",
    legendID: "codexTokenLegend",
    totalID: "codexTokenTotal",
    payloadKey: "codexUsagePayload",
    receivedKey: "codexUsageReceivedAtMS",
  },
  gemini: {
    label: "Gemini",
    sectionID: "geminiUsage",
    listID: "geminiQuotaList",
    peakID: "geminiUsagePeak",
    peakLabelID: "geminiUsagePeakLabel",
    resetID: "geminiUsageReset",
    footerID: "geminiQuotaFooter",
    emptyID: "geminiQuotaEmpty",
    legendID: "geminiTokenLegend",
    totalID: "geminiTokenTotal",
    payloadKey: "geminiUsagePayload",
    receivedKey: "geminiUsageReceivedAtMS",
  },
};

// renderQuota, renderCodexUsage, and renderGeminiUsage update one provider's
// column, then redraw the shared token chart and derive page visibility from
// all three. The page stays visible while any local tool is configured.
function renderQuota(payload) {
  state.quotaPayload = payload || {};
  state.quotaReceivedAtMS = nowMS();
  renderUsageProvider("claude", state.quotaPayload);
  renderTokenChart();
  refreshUsagePageVisibility();
}

function renderCodexUsage(payload) {
  state.codexUsagePayload = payload || {};
  state.codexUsageReceivedAtMS = nowMS();
  renderUsageProvider("codex", state.codexUsagePayload);
  renderTokenChart();
  refreshUsagePageVisibility();
}

function renderGeminiUsage(payload) {
  state.geminiUsagePayload = payload || {};
  state.geminiUsageReceivedAtMS = nowMS();
  renderUsageProvider("gemini", state.geminiUsagePayload);
  renderTokenChart();
  refreshUsagePageVisibility();
}

// refreshUsageFreshness redraws the columns from the payloads already on
// screen, so ages, countdowns and expiry advance between successful fetches.
// It owns no timer: the 60 s status tick calls it (the verifier pins the
// interval inventory, and a fifth interval would fail those counts).
function refreshUsageFreshness() {
  for (const [provider, meta] of Object.entries(usageProviderMeta)) {
    const payload = state[meta.payloadKey];
    if (payload?.configured === true) {
      renderUsageProvider(provider, payload);
    }
  }
}

function renderUsageProvider(provider, payload) {
  const meta = usageProviderMeta[provider];
  if (!meta) {
    return;
  }
  const section = $(meta.sectionID);
  const list = $(meta.listID);
  const peak = $(meta.peakID);
  const peakLabel = $(meta.peakLabelID);
  const reset = $(meta.resetID);
  const footer = $(meta.footerID);
  const empty = $(meta.emptyID);
  if (!section || !list || !peak || !peakLabel || !reset || !footer || !empty) {
    return;
  }
  list.textContent = "";
  if (!payload || payload.configured !== true) {
    section.hidden = true;
    empty.hidden = true;
    peak.textContent = "--";
    peak.style.color = "";
    peakLabel.textContent = "";
    reset.textContent = "";
    reset.hidden = true;
    footer.textContent = "--";
    return;
  }
  const rows = Array.isArray(payload.rows) ? payload.rows : [];
  const shown = rows.filter((row) => !quotaRowUnused(row));
  let fullest = null;
  let fullestPercent = null;
  let next = null;
  let nextAt = Infinity;
  for (const row of shown) {
    list.append(quotaRowElement(row, meta.label));
    const percent = quotaRowPercent(row);
    if (percent !== null && (fullestPercent === null || percent > fullestPercent)) {
      fullest = row;
      fullestPercent = percent;
    }
    const resetAt = Date.parse(String(row?.resets_at || ""));
    if (Number.isFinite(resetAt) && resetAt > nowMS() && resetAt < nextAt) {
      next = row;
      nextAt = resetAt;
    }
  }
  empty.hidden = rows.length > 0;
  if (fullestPercent === null && rows.length > 0 && shown.length === 0) {
    // Every window was left out as unused: nothing is used at all.
    fullestPercent = 0;
  }
  peak.textContent = fullestPercent === null ? "--" : `${Math.round(fullestPercent)}%`;
  peak.style.color = fullestPercent === null ? "" : quotaColorFor(fullestPercent);
  peakLabel.textContent = fullest ? quotaShortLabel(fullest, meta.label) : "";
  reset.textContent = next ? `${quotaShortLabel(next, meta.label)} ${quotaResetLabel(next.resets_at)}` : "";
  reset.hidden = !next;
  footer.textContent = quotaFooterLabel(payload, state[meta.receivedKey]);
  section.hidden = false;
}

function refreshUsagePageVisibility() {
  const page = $("quotaPage");
  const dot = $("quotaPageButton");
  const summary = $("aiUsageSummary");
  const claude = $("claudeUsage");
  const codex = $("codexUsage");
  const gemini = $("geminiUsage");
  if (!page || !dot || !summary || !claude || !codex || !gemini) {
    return;
  }
  const count = Number(!claude.hidden) + Number(!codex.hidden) + Number(!gemini.hidden);
  if (count === 0) {
    summary.textContent = "--";
  } else if (state.tokenTodayTotal !== null) {
    summary.textContent = `${formatTokenCount(state.tokenTodayTotal)} today`;
  } else {
    summary.textContent = `${count} provider${count === 1 ? "" : "s"}`;
  }
  page.hidden = count === 0;
  dot.hidden = count === 0;
  pagerRefresh?.();
}

// renderTokenChart draws one stacked column per day for every configured
// provider, on one scale, so a day's providers and the days themselves compare
// directly. token_days always ends on the agent's today, so the newest day is
// still filling up: it is labelled "today" and drawn hatched. Tapping a day (or
// Enter on a focused one) writes its breakdown under the chart, because a title
// tooltip never shows on a phone; each column's accessible name carries the
// same breakdown.
function renderTokenChart() {
  const section = $("tokenHistory");
  const chart = $("tokenChart");
  const total = $("tokenHistoryTotal");
  if (!section || !chart || !total) {
    return;
  }
  chart.textContent = "";
  const providers = [];
  const byDate = new Map();
  for (const [provider, meta] of Object.entries(usageProviderMeta)) {
    const payload = state[meta.payloadKey];
    const legend = $(meta.legendID);
    const legendTotal = $(meta.totalID);
    const providerDays = payload?.configured === true && Array.isArray(payload.token_days) ? payload.token_days.slice(-7) : [];
    let sum = 0;
    for (const day of providerDays) {
      const date = nonEmptyText(day?.date);
      if (!date) {
        continue;
      }
      const tokens = Math.max(0, safeIntegerNumber(day?.tokens) ?? 0);
      const parts = byDate.get(date) || {};
      parts[provider] = (parts[provider] || 0) + tokens;
      byDate.set(date, parts);
      sum += tokens;
    }
    if (providerDays.length > 0) {
      providers.push(provider);
    }
    if (legend) {
      legend.hidden = providerDays.length === 0;
    }
    if (legendTotal) {
      legendTotal.textContent = providerDays.length > 0 ? formatTokenCount(sum) : "--";
    }
  }
  const days = [...byDate.keys()].sort().slice(-7).map((date) => {
    const parts = byDate.get(date);
    return { date, parts, total: providers.reduce((value, provider) => value + (parts[provider] || 0), 0) };
  });
  state.tokenDays = days;
  state.tokenProviders = providers;
  state.tokenTodayTotal = days.length > 0 ? days[days.length - 1].total : null;
  if (days.length === 0) {
    section.hidden = true;
    total.textContent = "--";
    chart.setAttribute("aria-label", "Token usage unavailable");
    renderTokenDayDetail();
    return;
  }
  const max = days.reduce((value, day) => Math.max(value, day.total), 0);
  const grand = days.reduce((value, day) => value + day.total, 0);
  const today = days[days.length - 1].date;
  if (!days.some((day) => day.date === state.tokenDaySelected)) {
    state.tokenDaySelected = today;
  }
  total.textContent = `${formatTokenCount(grand)} total`;
  chart.setAttribute("aria-label", `Token usage for the last seven days, ${formatTokenCount(grand)} total`);
  for (const day of days) {
    const isToday = day.date === today;
    const column = document.createElement("button");
    column.type = "button";
    column.className = isToday ? "token-day token-day-today" : "token-day";
    column.dataset.date = day.date;
    column.setAttribute("aria-pressed", day.date === state.tokenDaySelected ? "true" : "false");
    column.setAttribute("aria-label", tokenDayDescription(day, providers, isToday));

    const value = document.createElement("span");
    value.className = "token-day-value";
    value.textContent = formatTokenCount(day.total);

    const track = document.createElement("span");
    track.className = "token-day-track";
    const stack = document.createElement("span");
    stack.className = "token-stack";
    stack.style.setProperty("--h", max > 0 ? `${(day.total / max) * 100}%` : "0%");
    for (const provider of providers) {
      const tokens = day.parts[provider] || 0;
      if (tokens <= 0) {
        continue;
      }
      const segment = document.createElement("span");
      segment.className = `token-seg token-seg-${provider}`;
      segment.style.setProperty("--share", String(tokens / day.total));
      stack.append(segment);
    }
    track.append(stack);

    const label = document.createElement("span");
    label.className = "token-day-label";
    label.textContent = isToday ? "today" : tokenDateLabel(day.date, false);
    column.append(value, track, label);
    column.addEventListener("click", () => selectTokenDay(day.date));
    chart.append(column);
  }
  renderTokenDayDetail();
  section.hidden = false;
}

// selectTokenDay moves the selection without rebuilding the columns, so a
// keyboard user keeps focus on the day they chose.
function selectTokenDay(date) {
  state.tokenDaySelected = date;
  const chart = $("tokenChart");
  for (const column of chart ? Array.from(chart.children) : []) {
    if (column && typeof column === "object" && column.dataset) {
      column.setAttribute("aria-pressed", column.dataset.date === date ? "true" : "false");
    }
  }
  renderTokenDayDetail();
}

// renderTokenDayDetail writes the selected day under the chart: the day, its
// total, and each provider's share with its swatch.
function renderTokenDayDetail() {
  const detail = $("tokenDayDetail");
  if (!detail) {
    return;
  }
  detail.textContent = "";
  const days = Array.isArray(state.tokenDays) ? state.tokenDays : [];
  const day = days.find((candidate) => candidate.date === state.tokenDaySelected);
  if (!day) {
    return;
  }
  const head = document.createElement("strong");
  const when = day === days[days.length - 1] ? "Today so far" : tokenDateLabel(day.date, true);
  head.textContent = `${when} \u00b7 ${formatTokenCount(day.total)}`;
  detail.append(head);
  for (const provider of state.tokenProviders) {
    const item = document.createElement("span");
    item.className = "token-detail-item";
    const swatch = document.createElement("span");
    swatch.className = `usage-swatch usage-swatch-${provider}`;
    swatch.setAttribute("aria-hidden", "true");
    item.append(swatch, `${usageProviderMeta[provider].label} ${formatTokenCount(day.parts[provider] || 0)}`);
    detail.append(" ", item);
  }
}

function tokenDayDescription(day, providers, isToday) {
  const when = `${tokenDateLabel(day.date, true)}${isToday ? ", today so far" : ""}`;
  const parts = providers.map((provider) => `${usageProviderMeta[provider].label} ${(day.parts[provider] || 0).toLocaleString()}`);
  return `${when}: ${day.total.toLocaleString()} tokens${parts.length > 1 ? `; ${parts.join(", ")}` : ""}`;
}

function formatTokenCount(value) {
  const numeric = Math.max(0, safeIntegerNumber(value) ?? 0);
  if (numeric < 1000) {
    return String(numeric);
  }
  if (numeric < 1000000) {
    return `${(numeric / 1000).toFixed(numeric < 100000 ? 1 : 0)}k`;
  }
  if (numeric < 1000000000) {
    return `${(numeric / 1000000).toFixed(numeric < 100000000 ? 1 : 0)}M`;
  }
  return `${(numeric / 1000000000).toFixed(numeric < 10000000000 ? 1 : 0)}B`;
}

function tokenDateLabel(value, long) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ""));
  if (!match) {
    return long ? "unknown date" : "--";
  }
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  if (!Number.isFinite(date.getTime())) {
    return long ? value : value.slice(5);
  }
  if (long) {
    return date.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" });
  }
  return `${Number(match[2])}/${Number(match[3])}`;
}

// quotaRowUnused is a window the page leaves out: at 0% with no reset time, so
// nothing has been used and nothing is counting down (Gemini lists per-model
// buckets such as 3P that way).
function quotaRowUnused(row) {
  const percent = finiteNumber(row?.percent);
  return percent !== null && Math.round(percent) === 0 && !Number.isFinite(Date.parse(String(row?.resets_at || "")));
}

// quotaShortLabel names a window in the few characters a column has: "5h",
// "7d", "7d Fable", "credits", "5h 3P". A model named like the column's own
// provider is dropped (Antigravity's "Gemini (5h)" reads "5h" under Gemini).
// The full label stays in the bar's accessible name and the label's title.
function quotaShortLabel(row, provider = "") {
  const id = String(row?.id || "");
  const label = nonEmptyText(row?.label) || "quota";
  if (id === "credits" || /credit/i.test(label)) {
    return "credits";
  }
  const named = (span, model) => {
    const name = String(model || "").trim();
    const lower = name.toLowerCase();
    return name && lower !== "all" && lower !== String(provider).toLowerCase() ? `${span} ${name}` : span;
  };
  let match = /^Weekly(?:\s*\(([^)]*)\))?$/i.exec(label);
  if (match) {
    return named("7d", match[1]);
  }
  match = /^Session\s*\((\d+[mhd])\)$/i.exec(label);
  if (match) {
    return match[1];
  }
  match = /^(.+?)\s*\((\d+[mhd])\)$/.exec(label);
  if (match) {
    return named(match[2], match[1]);
  }
  match = /^(\d+)-(minute|hour|day)$/i.exec(label);
  if (match) {
    return `${match[1]}${match[2][0].toLowerCase()}`;
  }
  return label;
}

// quotaRowElement builds one window in a provider column: the short label and
// percentage (warn/critical colour at the 60%/85% marks the CLI and widget
// use), then a thin bar. Under the bar only what needs attention: an expired
// window, or a pace forecast that is amber or red. The full label, the reset
// countdown, any note (credit spend, "as of 5m ago") and the calm forecasts go
// into the bar's accessible value and the label's title, since a column is too
// narrow to print them all.
function quotaRowElement(row, provider = "") {
  const el = document.createElement("div");
  el.className = "quota-row";

  const percent = quotaRowPercent(row);
  const expired = quotaWindowExpired(row);
  const fullLabel = nonEmptyText(row?.label) || "quota";
  const resetText = quotaResetLabel(row?.resets_at);
  const note = nonEmptyText(row?.note);
  const pace = quotaPace(row);

  const head = document.createElement("div");
  head.className = "quota-row-head";
  const label = document.createElement("span");
  label.className = "quota-label";
  label.textContent = quotaShortLabel(row, provider);
  label.setAttribute("title", [fullLabel, resetText, note].filter(Boolean).join(" \u00b7 "));
  const pct = document.createElement("span");
  pct.className = "quota-pct";
  if (percent !== null) {
    pct.textContent = `${Math.round(percent)}%`;
    pct.style.color = quotaColorFor(percent);
  } else {
    pct.textContent = "--";
  }
  head.append(label, pct);
  el.append(head);

  const bar = document.createElement("div");
  bar.className = "quota-bar";
  const fill = document.createElement("span");
  fill.className = "quota-bar-fill";
  const spoken = [percent !== null ? `${Math.round(percent)}%` : expired ? "awaiting refresh" : "no reading", resetText, pace?.text, note]
    .filter(Boolean)
    .join(", ");
  if (percent !== null) {
    fill.style.setProperty("--w", `${clamp(percent, 0, 100)}%`);
    fill.style.setProperty("--c", quotaColorFor(percent));
    bar.setAttribute("role", "meter");
    bar.setAttribute("aria-valuemin", "0");
    bar.setAttribute("aria-valuemax", "100");
    bar.setAttribute("aria-valuenow", String(Math.round(percent)));
    bar.setAttribute("aria-valuetext", spoken);
    bar.setAttribute("aria-label", fullLabel);
  } else {
    bar.setAttribute("role", "img");
    bar.setAttribute("aria-label", `${fullLabel}: ${spoken}`);
  }
  bar.append(fill);
  el.append(bar);

  if (expired) {
    const expiredNote = document.createElement("div");
    expiredNote.className = "quota-note";
    expiredNote.textContent = resetText;
    el.append(expiredNote);
  } else if (pace && (pace.tone === "warn" || pace.tone === "bad")) {
    const paceNote = document.createElement("div");
    paceNote.className = `quota-note quota-pace quota-pace-${pace.tone}`;
    paceNote.textContent = pace.text;
    paceNote.setAttribute("title", pace.title);
    el.append(paceNote);
  }
  return el;
}

function quotaRowPercent(row) {
  if (quotaWindowExpired(row)) {
    return null;
  }
  const numeric = finiteNumber(row?.percent);
  return numeric === null ? null : clamp(numeric, 0, 100);
}

function quotaWindowExpired(row) {
  const resetAt = Date.parse(String(row?.resets_at || ""));
  return Number.isFinite(resetAt) && resetAt <= nowMS();
}

// quotaColorFor matches the CLI/widget thresholds: yellow from 60%, red from
// 85% -- NOT the metric thresholds (colorFor), whose warn+15 critical step
// would disagree with every other quota surface.
function quotaColorFor(percent) {
  const value = finiteNumber(percent);
  if (value === null) {
    return "var(--good)";
  }
  if (value >= 85) {
    return "var(--bad)";
  }
  if (value >= 60) {
    return "var(--warn)";
  }
  return "var(--good)";
}

// quotaResetLabel renders an RFC3339 reset time as a countdown, mirroring the
// CLI's formatReset: "resets in 42m", "resets in 3h07m", "resets in 2d",
// "window expired" once it has passed.
function quotaResetLabel(resetsAt) {
  const parsed = Date.parse(String(resetsAt || ""));
  if (!Number.isFinite(parsed)) {
    return "";
  }
  if (parsed <= nowMS()) {
    return "window expired";
  }
  const mins = Math.max(1, Math.round((parsed - nowMS()) / 60000));
  if (mins < 60) {
    return `resets in ${mins}m`;
  }
  const hours = Math.floor(mins / 60);
  if (hours < 48) {
    return `resets in ${hours}h${String(mins % 60).padStart(2, "0")}m`;
  }
  return `resets in ${Math.round(hours / 24)}d`;
}

// quotaWindowSeconds is the length of the window a row's percentage counts
// against. Current agents send window_seconds; for older ones (a peer reached
// through the host picker) it is inferred from the id or label, and a row
// that is not a time window (credits) has none.
function quotaWindowSeconds(row) {
  const explicit = finiteNumber(row?.window_seconds);
  if (explicit !== null && explicit > 0) {
    return explicit;
  }
  const id = String(row?.id || "");
  const label = String(row?.label || "");
  if (id === "five_hour" || label.includes("(5h)")) {
    return 5 * 3600;
  }
  if (id.startsWith("seven_day") || id.startsWith("weekly_") || /^Weekly\b/.test(label)) {
    return 7 * 86400;
  }
  return null;
}

// quotaDurationLabel formats a span the way quotaResetLabel does: "42m",
// "3h07m" under two days, then "2d".
function quotaDurationLabel(ms) {
  const mins = Math.max(1, Math.round(ms / 60000));
  if (mins < 60) {
    return `${mins}m`;
  }
  const hours = Math.floor(mins / 60);
  if (hours < 48) {
    return `${hours}h${String(mins % 60).padStart(2, "0")}m`;
  }
  return `${Math.round(hours / 24)}d`;
}

// quotaPace forecasts a window linearly from how much of it has been used in
// how much of it has passed. It returns null (say nothing) when the row has
// no percentage, reset time or window length, when the window has expired or
// its reset is further out than the window is long, and early on -- the first
// 4% of the window or under 1% used -- where a projection would only be
// noise. Otherwise:
//   - 100% or more: "limit reached";
//   - on course to reach 100% before the reset: "full in 1h20m" (warn). Being
//     ahead of an even pace and filling up before the reset are the same
//     thing under a linear projection, so this IS the "ahead of pace" case,
//     with the useful number attached;
//   - projected to end at 80-100%: "on pace";
//   - below that: "plenty left".
// Pure (now is a parameter) so verify-dashboard.mjs can pin every branch.
function quotaPace(row, now = nowMS()) {
  const percent = finiteNumber(row?.percent);
  const resetAt = Date.parse(String(row?.resets_at || ""));
  const windowSeconds = quotaWindowSeconds(row);
  if (percent === null || !Number.isFinite(resetAt) || windowSeconds === null) {
    return null;
  }
  const windowMS = windowSeconds * 1000;
  const leftMS = resetAt - now;
  if (leftMS <= 0 || leftMS > windowMS * 1.02) {
    return null;
  }
  if (percent >= 100) {
    return { tone: "bad", text: "limit reached", title: "This window is used up until it resets." };
  }
  const elapsed = clamp(1 - leftMS / windowMS, 0, 1);
  if (elapsed < 0.04 || percent < 1) {
    return null;
  }
  const projected = percent / elapsed;
  if (projected >= 100) {
    // At the average rate so far, (100 - percent) more takes this long.
    const fullInMS = ((100 - percent) / percent) * elapsed * windowMS;
    return {
      tone: "warn",
      text: `full in ${quotaDurationLabel(fullInMS)}`,
      title: "At the rate used so far, this window fills up before it resets.",
    };
  }
  const ending = `At the rate used so far, about ${Math.round(projected)}% by the reset.`;
  if (projected >= 80) {
    return { tone: "ok", text: "on pace", title: ending };
  }
  return { tone: "calm", text: "plenty left", title: ending };
}

// quotaFooterLabel composes the page footer: source + successful-check age
// ("snapshot · 2m ago"), a stale marker, the optional quota-event age, and any
// error the agent reported alongside rows.
// Every age below is carried forward by the time this client has been holding
// the payload. The agent measures age_seconds when it answers and it cannot
// move afterwards, so a page that stopped refreshing -- backgrounded on a
// phone, or fetching into a network failure -- would otherwise render
// hours-old percentages under a footer that reads "0s ago".
function quotaFooterLabel(payload, receivedAtMS) {
  const parts = [];
  const source = nonEmptyText(payload?.source);
  if (source && source !== "none") {
    const held = heldSeconds(receivedAtMS);
    const ageSeconds = addHeldSeconds(payload?.age_seconds, held);
    const age = quotaAgeLabel(ageSeconds);
    parts.push(age ? `${source} \u00b7 ${age}` : source);
    if (payload?.stale === true || (ageSeconds !== null && ageSeconds > quotaStaleAfterSeconds)) {
      parts.push("stale");
    }
    const quotaAgeSeconds = addHeldSeconds(payload?.quota_age_seconds, held);
    if (quotaAgeSeconds !== null && quotaAgeSeconds >= 60) {
      parts.push(`quota as of ${quotaAgeLabel(quotaAgeSeconds)}`);
    }
  }
  const error = nonEmptyText(payload?.error);
  if (error) {
    parts.push(error);
  }
  return parts.length > 0 ? parts.join(" \u00b7 ") : "--";
}

// heldSeconds is how long this client has held the payload being rendered. It
// returns 0 for an unknown or future receipt time so a missing timestamp can
// only ever under-report age, never invent it.
function heldSeconds(receivedAtMS) {
  const received = finiteNumber(receivedAtMS);
  if (received === null || received <= 0) {
    return 0;
  }
  return Math.max(0, (nowMS() - received) / 1000);
}

function addHeldSeconds(seconds, held) {
  const value = finiteNumber(seconds);
  if (value === null || value < 0) {
    return null;
  }
  return value + held;
}

function quotaAgeLabel(seconds) {
  const value = finiteNumber(seconds);
  if (value === null || value < 0) {
    return "";
  }
  const total = Math.floor(value);
  if (total < 60) {
    return `${total}s ago`;
  }
  if (total < 3600) {
    return `${Math.floor(total / 60)}m ago`;
  }
  if (total < 86400) {
    return `${Math.floor(total / 3600)}h ago`;
  }
  return `${Math.floor(total / 86400)}d ago`;
}

// setProcSort re-sorts the process rows by a column. Tapping the active column
// flips the direction; tapping a new column defaults to descending (ascending
// for the name column).
function setProcSort(col) {
  if (!procColumnKey(col)) {
    return;
  }
  if (procSort.col === col) {
    procSort = { col, dir: procSort.dir === "asc" ? "desc" : "asc" };
  } else {
    procSort = { col, dir: col === "name" ? "asc" : "desc" };
  }
  reflectProcSort();
  renderApps(lastProcessSet());
}

// lastProcessSet returns the processes block from the most recent metrics
// render so view/sort changes can re-render without a fresh fetch. The render
// path stashes it in state.lastProcesses.
function lastProcessSet() {
  return state.lastProcesses || { available: false };
}

// reflectProcSort marks the active sort column + direction on the header buttons
// so the CSS can show an indicator. Tolerates a missing header (layout-less
// verifier) by no-oping.
function reflectProcSort() {
  for (const button of document.querySelectorAll(".processes-sort")) {
    const active = button.dataset.procSort === procSort.col;
    button.classList.toggle("sorted", active);
    button.dataset.procDir = active ? procSort.dir : "";
  }
}

function sortProcessRows(rows, sort) {
  const key = procColumnKey(sort.col) || "cpu";
  const dir = sort.dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    // Name sorts lexicographically, with PID as a stable tiebreaker. Handled up
    // front because procRowValue collapses names to a constant, so routing the
    // name column through the numeric path below would only ever hit the
    // tiebreaker (sorting by PID, not name).
    if (key === "name") {
      const nameCmp = String(a.name || "").localeCompare(String(b.name || ""));
      return (nameCmp || (a.pid || 0) - (b.pid || 0)) * dir;
    }
    const av = procRowValue(a, key);
    const bv = procRowValue(b, key);
    if (av === bv) {
      // Stable tiebreaker: name, then PID (processes view only).
      const nameCmp = String(a.name || "").localeCompare(String(b.name || ""));
      if (nameCmp !== 0) {
        return nameCmp;
      }
      return ((a.pid || 0) - (b.pid || 0)) * dir;
    }
    return (av - bv) * dir;
  });
}

function procColumnKey(col) {
  switch (col) {
    case "name":
    case "cpu":
    case "memory":
    case "gpu":
    case "disk":
      return col;
    default:
      return null;
  }
}

// procRowValue extracts a comparable numeric magnitude for one row + column.
// Unavailable fields sort as -1 so they sink below available values in desc
// order (and rise above in asc), and the disk column sums read+write.
function procRowValue(row, key) {
  switch (key) {
    case "name":
      return 0;
    case "cpu":
      return procMagnitude(row.cpu_percent);
    case "memory":
      return procMagnitude(row.memory_bytes);
    case "gpu":
      return procMagnitude(gpuColumnPercent ? row.gpu_percent : row.gpu_memory);
    case "disk":
      return procMagnitude(row.disk_read) + procMagnitude(row.disk_write);
    default:
      return -1;
  }
}

function procMagnitude(metric) {
  const value = numberMetric(metric);
  return value.available ? value.value : -1;
}

// processRow builds one row element for the Apps or Processes view. The leading
// cell carries the name (plus a per-app PID count or a per-process PID), and the
// trailing cells carry CPU/RAM/GPU/Disk with per-cell heat colour.
function processRow(row, view) {
  const el = document.createElement("div");
  el.className = "processes-row expandable";
  el.setAttribute("role", "row");
  // A tap opens the row's place in the process tree (process_tree.go): what an
  // app row merged, or a process's parent, children and launcher.
  const key = view === "apps" ? `app:${row.name}` : `pid:${row.pid}`;
  const expanded = expandedProcessKey === key;
  el.tabIndex = 0;
  el.setAttribute("aria-expanded", expanded ? "true" : "false");
  el.addEventListener("click", () => toggleProcessRow(key));
  el.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault?.();
      toggleProcessRow(key);
    }
  });

  const name = document.createElement("div");
  name.className = "processes-cell processes-name";
  name.textContent = view === "apps" ? procAppLabel(row) : procProcLabel(row);
  el.append(name);
  el.append(procCell(row.cpu_percent, formatProcPercent, thresholdValue("cpu_warn"), "cpu"));
  el.append(procCell(row.memory_bytes, (v) => formatBytes(v), null, "memory"));
  el.append(gpuColumnPercent
    ? procCell(row.gpu_percent, formatProcPercent, thresholdValue("gpu_warn"), "gpu")
    : procCell(row.gpu_memory, (v) => formatBytes(v), null, "gpu"));
  const diskRead = numberMetric(row.disk_read);
  const diskWrite = numberMetric(row.disk_write);
  const diskValue = (diskRead.available ? diskRead.value : 0) + (diskWrite.available ? diskWrite.value : 0);
  el.append(procCell({
    available: diskRead.available || diskWrite.available,
    value: diskValue,
    unit: "B/s",
  }, formatRateCompact, null, "disk"));
  if (expanded) {
    el.classList.add("expanded");
    const detail = document.createElement("div");
    detail.className = "processes-detail";
    detail.textContent = view === "apps" ? appRowDetail(row) : processRowDetail(row);
    el.append(detail);
  }
  return el;
}

// renderAgentCost shows what the agent itself costs (agent_cost.go): its own
// process, its live children, and children that exited since the last pass.
// Cores is the figure that compares across hosts with different core counts.
function renderAgentCost(agent) {
  const el = $("agentCost");
  if (!el) {
    return;
  }
  if (!agent || !agent.available) {
    el.hidden = true;
    el.textContent = "";
    return;
  }
  const cpu = numberMetric(agent.cpu_percent);
  const cores = numberMetric(agent.cpu_cores);
  const memory = numberMetric(agent.memory_bytes);
  const count = positiveInteger(agent.processes) || 1;
  const parts = [
    cpu.available ? `${cpu.value < 10 ? cpu.value.toFixed(1) : Math.round(cpu.value)}% CPU` : "CPU warming up",
    cores.available ? `${cores.value.toFixed(2)} cores` : "",
    memory.available ? formatBytes(memory.value) : "",
    `${count} process${count === 1 ? "" : "es"}`,
  ];
  el.hidden = false;
  el.textContent = `This agent: ${joinDetail(parts)}`;
  const members = Array.isArray(agent.members) ? agent.members.map((member) => member?.name).filter(Boolean) : [];
  el.title = members.length ? `Includes ${members.join(", ")}` : "";
}

// reflectGPUColumn names the GPU column after what it shows. A no-op in the
// layout-less verifier, whose querySelectorAll returns nothing here.
function reflectGPUColumn() {
  for (const button of document.querySelectorAll(".processes-sort")) {
    if (button.dataset.procSort !== "gpu") {
      continue;
    }
    button.textContent = gpuColumnPercent ? "GPU" : "VRAM";
    button.setAttribute("aria-label", gpuColumnPercent ? "Sort by GPU utilization" : "Sort by GPU memory");
  }
}

function toggleProcessRow(key) {
  expandedProcessKey = expandedProcessKey === key ? "" : key;
  renderApps(lastProcessSet());
}

// appRowDetail says what an app row merged: "14 processes: node ×6 · bash ×5"
// (members, most numerous first). An agent older than the process tree sends
// no members, so the line falls back to the count.
function appRowDetail(row) {
  const count = positiveInteger(row.count) || 1;
  const head = `${count} process${count === 1 ? "" : "es"}`;
  const members = Array.isArray(row.members) ? row.members.filter((member) => nonEmptyText(member?.name)) : [];
  if (members.length === 0) {
    return head;
  }
  let listed = 0;
  const parts = members.map((member) => {
    const n = positiveInteger(member.count) || 1;
    listed += n;
    return n > 1 ? `${member.name} \u00d7${n}` : member.name;
  });
  if (count > listed) {
    parts.push(`+${count - listed} more`);
  }
  return `${head}: ${parts.join(" \u00b7 ")}`;
}

// processRowDetail places one PID in the tree: its parent, how many children
// it has, and which program the Apps view counts it under when that is not
// the process itself.
function processRowDetail(row) {
  const parts = [];
  const ppid = positiveInteger(row.ppid);
  parts.push(ppid ? `parent ${nonEmptyText(row.parent_name) || "?"} \u00b7 ${ppid}` : "no live parent");
  const children = Number.isInteger(row.children) ? row.children : null;
  if (children !== null) {
    parts.push(`${children} child${children === 1 ? "" : "ren"}`);
  }
  const launcherPID = positiveInteger(row.launcher_pid);
  if (launcherPID && launcherPID !== row.pid && nonEmptyText(row.launcher)) {
    parts.push(`under ${row.launcher} \u00b7 ${launcherPID}`);
  }
  // The GPU column shows one of utilization and memory; the detail line
  // carries whichever is not on screen, plus the busiest engine's name.
  const gpu = numberMetric(row.gpu_percent);
  if (gpu.available && gpu.value > 0) {
    parts.push(`GPU ${formatProcPercent(gpu.value)}${nonEmptyText(row.gpu_engine) ? ` ${row.gpu_engine}` : ""}`);
  }
  const vram = numberMetric(row.gpu_memory);
  if (vram.available && gpuColumnPercent) {
    parts.push(`VRAM ${formatBytes(vram.value)}`);
  }
  return parts.join(" \u00b7 ");
}

function procAppLabel(row) {
  const name = nonEmptyText(row.name) || "unknown";
  if (row.count && row.count > 1) {
    return `${name} · ${row.count}`;
  }
  return name;
}

function procProcLabel(row) {
  const name = nonEmptyText(row.name) || `pid ${row.pid}`;
  return `${name} · ${row.pid}`;
}

// procCell builds one numeric cell. Available values are formatted + heat-
// coloured against an optional warn threshold (CPU only); unavailable cells
// render an em dash with the muted colour so the row never fails on one sensor.
function procCell(metric, format, warnThreshold, column) {
  const cell = document.createElement("div");
  cell.className = `processes-cell processes-value processes-${column}`;
  const value = numberMetric(metric);
  if (!value.available) {
    cell.textContent = "—";
    cell.classList.add("unavailable");
    return cell;
  }
  cell.textContent = format(value.value);
  if (warnThreshold !== null) {
    const pct = column === "cpu" || column === "gpu" ? value.value : null;
    if (pct !== null) {
      cell.style.setProperty("--c", colorFor(pct, warnThreshold));
    }
  }
  return cell;
}

function formatProcPercent(value) {
  return `${Math.round(value)}%`;
}

function processesMessage(text) {
  const el = document.createElement("div");
  el.className = "processes-message";
  el.textContent = text;
  return el;
}

// renderCardIdentities fills each card's identity line: CPU model, GPU model,
// RAM type + running/rated speed (falling back to memory_name, then to total
// size when the speed isn't readable, e.g. a user-session service without the
// DMI snapshot unit), and the active network (Wi-Fi SSID or
// wired link). Missing values leave the line blank; its reserved height keeps all
// four cards aligned.
function renderCardIdentities(metrics, primaryGPU) {
  setCardId("cpuName", metrics.cpu_name);
  setCardId("gpuName", primaryGPU ? primaryGPU.name : "");

  const memory = capacityPercent(metrics.memory);
  const memName = memorySpeedLabel(metrics.memory_speed)
    || nonEmptyText(metrics.memory_name)
    || (memory.available ? formatBytes(memory.totalBytes) : "");
  setCardId("memName", memName);
  const memGauge = $("memGauge");
  if (memGauge) { memGauge.title = memorySpeedTitle(metrics.memory_speed); }

  renderNetName(metrics.network && metrics.network.uplink);
}

// uplinkDisplay describes the active network identity: an icon for the link kind
// (so the NET card shows at a glance how the host is connected) and a name, the
// SSID on Wi-Fi or "Ethernet [+ link speed]" when wired. A degraded/absent uplink
// is blank, and a known kind with no resolved name falls back to the kind.
function uplinkDisplay(uplink) {
  if (!uplink || !uplink.available) {
    return { icon: "", text: "" };
  }
  const name = nonEmptyText(uplink.name);
  if (uplink.kind === "wifi") {
    const band = nonEmptyText(uplink.wifi_band);
    const channel = Number.isInteger(uplink.wifi_channel) && uplink.wifi_channel > 0 ? `Ch ${uplink.wifi_channel}` : "";
    return { icon: "wifi", text: name || "Wi-Fi", details: [band, channel].filter(Boolean).join("/") };
  }
  if (uplink.kind === "ethernet") {
    return { icon: "ethernet", text: name || "Ethernet" };
  }
  return { icon: "", text: name };
}

// Leave the radio reading visible when a long SSID has to truncate. This is
// a live region updated from every frame, so skip unchanged readings.
function renderNetName(uplink) {
  const el = $("netName");
  if (!el) { return; }
  const { icon, text, details = "" } = uplinkDisplay(uplink);
  const key = JSON.stringify([icon, text, details]);
  if (el.dataset.uplink === key) { return; }
  el.dataset.uplink = key;
  el.title = details ? `${text} · ${details}` : text;
  el.textContent = "";
  if (!text) { return; }
  if (icon) { el.append(iconElement(icon)); }
  const name = document.createElement("span");
  name.className = "net-uplink-name";
  name.textContent = text;
  el.append(name);
  if (details) {
    const radio = document.createElement("span");
    radio.className = "net-wifi-details";
    radio.textContent = ` ${details}`;
    el.append(radio);
  }
}

// renderNetLatency paints the NET card's detail row with the internet latency
// prober's newest connect time (net_latency.go), coloured warn/crit, with the
// 5-minute window in its tooltip. Before the first probe, and with the prober
// off, the row reads "--" like any other missing reading. The row is an
// aria-live region, so an unchanged reading leaves the DOM alone. Only a
// reading with packet loss appended is too wide for the shared detail size,
// so only that one takes the smaller cap (net-latency-loss).
function renderNetLatency(latency) {
  const el = $("netDetail");
  if (!el) { return; }
  const lat = latencyDisplay(latency) || { text: "--", level: "", title: "" };
  const key = `${lat.text}|${lat.level}|${lat.title}`;
  if (el.dataset.latency === key) { return; }
  el.dataset.latency = key;
  el.classList.remove("warn", "crit");
  if (lat.level) { el.classList.add(lat.level); }
  el.title = lat.title;
  const reading = document.createElement("span");
  reading.className = lat.loss ? "net-latency net-latency-loss" : "net-latency";
  reading.textContent = lat.text;
  el.textContent = "";
  el.append(reading);
}

// latencyDisplay turns metrics.network.latency into the NET detail row's label
// ("Ping 12ms", "Ping 12ms · 5% loss", "Ping · no reply"), with colour and a tooltip
// with the window. null when the prober is off or has not probed yet.
function latencyDisplay(latency) {
  if (!latency || !latency.available) {
    return null;
  }
  const last = numberMetric(latency.last_ms);
  const avg = numberMetric(latency.avg_ms);
  const min = numberMetric(latency.min_ms);
  const max = numberMetric(latency.max_ms);
  const loss = numberMetric(latency.loss_percent);
  const lossValue = loss.available ? loss.value : 0;
  let text = last.available ? `Ping ${formatLatencyMS(last.value)}ms` : "Ping · no reply";
  const showsLoss = last.available && lossValue > 0;
  if (showsLoss) {
    text += ` \u00b7 ${formatLossPercent(lossValue)}% loss`;
  }
  let level = "";
  if (!last.available || lossValue >= 20) {
    level = "crit";
  } else if (lossValue > 0 || last.value >= 150) {
    level = "warn";
  }
  const minutes = Math.round((Number(latency.window_seconds) || 300) / 60);
  const lines = [`Internet latency: TCP connect to ${nonEmptyText(latency.target) || "the target"}`];
  lines.push(last.available ? `Last ${formatLatencyMS(last.value)} ms` : `Last probe failed: ${last.error || "no reply"}`);
  if (avg.available && min.available && max.available) {
    lines.push(`Last ${minutes} min: avg ${formatLatencyMS(avg.value)} ms, min ${formatLatencyMS(min.value)}, max ${formatLatencyMS(max.value)}`);
  }
  const probes = Number(latency.probes) || 0;
  lines.push(`Loss ${formatLossPercent(lossValue)}% of ${probes} probe${probes === 1 ? "" : "s"}`);
  return { text, level, title: lines.join("\n"), loss: showsLoss };
}

function formatLatencyMS(value) {
  return value < 10 ? value.toFixed(1) : String(Math.round(value));
}

function formatLossPercent(value) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function setCardId(id, text) {
  const el = $(id);
  if (!el) { return; }
  el.textContent = nonEmptyText(text);
}

function nonEmptyText(value) {
  return typeof value === "string" ? value.trim() : "";
}

// renderTailscaleNote fills the NET card's note row with a "Tailscale" label
// followed by two connectivity icons -- a mesh icon (online/offline) and an
// exit-node icon (on/off). The icons carry no text of their own; their state is
// the colour plus an aria-label, and the leading label names what they describe.
function renderTailscaleNote(tailscale) {
  const el = $("netNote");
  if (!el) { return; }
  el.textContent = "";
  if (!tailscale || !tailscale.available) {
    el.textContent = "--";
    return;
  }
  const label = document.createElement("span");
  label.className = "ts-label";
  label.textContent = "Tailscale";
  el.append(
    label,
    statusPill(meshIcon(), tailscale.online ? "Tailscale online" : "Tailscale offline", tailscale.online ? "on" : "bad"),
    statusPill(exitNodeIcon(), tailscale.exit_node_enabled ? "Exit node on" : "Exit node off", tailscale.exit_node_enabled ? "on" : "dim"),
  );
}

// statusPill wraps a status icon in a colour-coded span. The icon inherits the
// pill's colour via currentColor; the visible state is the colour, and the
// spoken state is the aria-label/title (there is no visible text).
function statusPill(icon, label, state) {
  const span = document.createElement("span");
  span.className = `ts-pill ts-${state}`;
  span.setAttribute("role", "img");
  span.setAttribute("aria-label", label);
  span.title = label;
  span.append(icon);
  return span;
}

const SVG_ICON_NS = "http://www.w3.org/2000/svg";

// makeIcon builds an inline 24x24 SVG line-art icon (stroke = currentColor,
// fill = none) entirely through the DOM so it is XSS-safe and inherits the
// pill's status colour. children is a list of [tag, attrs] pairs.
function makeIcon(children) {
  const svg = document.createElementNS(SVG_ICON_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  for (const [tag, attrs] of children) {
    const node = document.createElementNS(SVG_ICON_NS, tag);
    for (const [name, value] of Object.entries(attrs)) {
      node.setAttribute(name, value);
    }
    svg.append(node);
  }
  return svg;
}

// meshIcon -- three nodes joined in a triangle (a network mesh): the mark for
// the Tailscale connectivity pill.
function meshIcon() {
  return makeIcon([
    ["path", { d: "M12 7 L6.5 17.5 L17.5 17.5 Z" }],
    ["circle", { cx: 12, cy: 7, r: 2.3, fill: "currentColor", stroke: "none" }],
    ["circle", { cx: 6.5, cy: 17.5, r: 2.3, fill: "currentColor", stroke: "none" }],
    ["circle", { cx: 17.5, cy: 17.5, r: 2.3, fill: "currentColor", stroke: "none" }],
  ]);
}

// iconElement returns an inline <svg> drawing a symbol from the sprite in
// index.html. Icons are never text: the bundled font is a Latin subset, so any
// other glyph depends on the fonts of the device viewing the dashboard.
function iconElement(name) {
  const svg = document.createElementNS(SVG_ICON_NS, "svg");
  svg.setAttribute("class", "icon");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(SVG_ICON_NS, "use");
  use.setAttribute("href", `#icon-${name}`);
  svg.append(use);
  return svg;
}

// shownIcon names the sprite symbol el currently starts with, "" if none.
function shownIcon(el) {
  const href = el.children[0]?.children[0]?.getAttribute("href") ?? "";
  return href.replace("#icon-", "");
}

function setIcon(el, name) {
  if (shownIcon(el) === name) { return; }
  el.textContent = "";
  el.append(iconElement(name));
}

// exitNodeIcon -- a doorway with an arrow leaving through it (egress): the mark
// for the Tailscale exit-node pill.
function exitNodeIcon() {
  return makeIcon([
    ["path", { d: "M10 21H6a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" }],
    ["polyline", { points: "16 17 21 12 16 7" }],
    ["line", { x1: 21, y1: 12, x2: 9, y2: 12 }],
  ]);
}

// joinDetail joins the non-empty parts of a detail line with a thin separator.
function joinDetail(parts) {
  return parts.filter(Boolean).join(" · ");
}

// renderPlatform writes the line under the host name as two lines, each cut
// short on its own: the system and architecture, then the kernel or OS build.
// On one line a phone's header hid the build behind the alerts and actions.
// The build drops Windows' "Microsoft ", which the first line already says.
function renderPlatform(system, build) {
  const el = $("platform");
  el.textContent = "";
  for (const text of [system, String(build || "").replace(/^Microsoft\s+/i, "")]) {
    if (!text) {
      continue;
    }
    const line = document.createElement("span");
    line.className = "platform-line";
    line.textContent = text;
    el.append(line);
  }
}

function setCardDetail(id, text, tempMetric, warnThreshold) {
  const el = $(id);
  if (!el) { return; }
  el.textContent = text || "--";
  el.classList.remove("warn", "crit");
  if (tempMetric && tempMetric.available) {
    const warn = finiteNumber(warnThreshold);
    if (warn !== null && tempMetric.value >= warn + 15) {
      el.classList.add("crit");
    } else if (warn !== null && tempMetric.value >= warn) {
      el.classList.add("warn");
    }
  }
}

function metricPercent(metric) {
  return numberMetric(metric);
}

function capacityPercent(capacity) {
  if (!capacity) {
    return unavailable("capacity unavailable");
  }
  if (!capacity.available) {
    return unavailable(capacity.error || "capacity unavailable");
  }
  const usedBytes = safeIntegerNumber(capacity.used_bytes);
  const totalBytes = safeIntegerNumber(capacity.total_bytes);
  const value = finiteNumber(capacity.percent);
  if (value === null || value < 0 || value > 100) {
    return unavailable(capacity.error || "invalid capacity value");
  }
  if (usedBytes === null || totalBytes === null || usedBytes < 0 || totalBytes <= 0 || usedBytes > totalBytes) {
    return unavailable(capacity.error || "invalid capacity counters");
  }
  return { available: true, value, usedBytes, totalBytes };
}

function numberMetric(metric) {
  if (!metric) {
    return unavailable("metric unavailable");
  }
  if (!metric.available) {
    return unavailable(metric.error || "metric unavailable");
  }
  const value = finiteNumber(metric.value);
  return value === null ? unavailable(metric.error || "invalid numeric value") : { available: true, value };
}

function unavailable(error = "") {
  return { available: false, value: 0, error };
}

function firstAvailableGPU(gpu) {
  if (!gpu || !gpu.available || !gpu.devices?.length) {
    return null;
  }
  return gpu.devices.find((device) => device.usage_percent?.available) || gpu.devices[0];
}

function issueRow(message) {
  const row = document.createElement("div");
  row.className = "row issue-row";
  row.textContent = message;
  return row;
}

function alertRow(message) {
  const row = document.createElement("div");
  row.className = "row alert-row";
  row.textContent = message;
  return row;
}

function setConnectionState(kind, text) {
  if (kind === "bad" || kind === "paused" || kind === "loading") renderDeviceActivity(null);
  clearTransientStatus();
  state.connectionKind = kind;
  state.connectionText = text;
  const dot = $("statusDot");
  dot.classList.toggle("ok", kind === "ok");
  dot.classList.toggle("bad", kind === "bad");
  dot.classList.toggle("paused", kind === "paused");
  dot.classList.toggle("warn", kind === "warn" || kind === "loading");
  $("statusText").textContent = text;
}

function showTransientStatus(text) {
  clearTransientStatus();
  $("statusText").textContent = text;
  state.transientStatusTimer = setTimeout(() => {
    state.transientStatusTimer = null;
    $("statusText").textContent = state.connectionText || "Updating";
  }, 3500);
}

function clearTransientStatus() {
  if (!state.transientStatusTimer) {
    return;
  }
  clearTimeout(state.transientStatusTimer);
  state.transientStatusTimer = null;
}

function thresholdValue(key) {
  return state.hostThresholds?.[key] ?? state.settings.thresholds?.[key] ?? defaultThresholds[key] ?? defaultThresholds.cpu_warn;
}

// applyControlCapabilities enables/disables the host-control buttons from the
// /api/status `controls` array. A partial status without `controls` (or a
// non-array) is a no-op, so the buttons keep whatever state they last had.
function applyControlCapabilities(controls) {
  if (!Array.isArray(controls)) {
    return;
  }
  const available = new Set();
  for (const capability of controls) {
    if (capability && capability.available) {
      available.add(capability.action);
    }
  }
  for (const [action, id] of Object.entries(controlButtonIDs)) {
    const button = $(id);
    button.disabled = !available.has(action);
    if (pendingControlActions.has(action) || controlBusy(action)) button.disabled = true;
  }
  lastAvailableControls = available;
}

// sendControl POSTs one host-control action and reflects the outcome. mic/volume
// are mute toggles whose `state` ("muted"/"unmuted") drives the pressed glyph;
// media/lock just confirm they were applied. Any failure degrades to a transient
// status line -- it never throws.
async function sendControl(action, button) {
  if (!button || button.disabled || pendingControlActions.has(action)) {
    return;
  }
  if (openViewOnlyPairing()) {
    return;
  }
  // Lock Screen is destructive enough to require an arm-then-confirm: the first
  // tap arms the button (label flips to "Confirm?"), and only a second tap
  // within controlArmWindowMS POSTs. Any other control button disarms it so a
  // stray arm never lingers. applyControlCapabilities rewrites .disabled on
  // every status poll, so the armed state lives in a CSS class, not disabled.
  if (action === "lock_screen" && state.controlArmedAction !== "lock_screen") {
    disarmControl();
    armLockControl(button);
    return;
  }
  disarmControl();
  const label = controlActionLabels[action] || "Control";
  const generation = state.hostGeneration;
  pendingControlActions.add(action);
  button.disabled = true;
  const sync = syncedControlActions.has(action) ? beginControlSync(action, button) : null;
  try {
    const response = await fetchWithTimeout(
      hostAPIPath("control"),
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      },
      controlRequestTimeoutMS,
    );
    if (!response.ok) {
      throw new Error(await responseErrorMessage(response));
    }
    const result = await response.json();
    // The action landed on the host that was in view when it was sent; its
    // result says nothing about the buttons of the host in view now.
    if (!isCurrentHost(generation)) {
      return;
    }
    if (result?.applied === true) {
      if (sync) confirmControlSync(action, sync, result);
      reflectControlResult(action, result, label);
      return;
    }
    // A camera toggle that failed part way still reports where it stopped.
    if (action === "camera_toggle" && result?.camera_control && controlSync.get(action) === sync) {
      endControlSync(action);
      setCameraControlState(result.camera_control);
    }
    const reason = String(result?.error || result?.message || "unavailable").trim();
    showTransientStatus(`${label}: ${reason || "unavailable"}`);
  } catch (error) {
    showTransientStatus(`${label}: ${controlErrorText(error)}`);
  } finally {
    pendingControlActions.delete(action);
    // Still "sending" means no confirmed result: show what the host reports.
    if (sync && sync.phase === "sending" && controlSync.get(action) === sync) {
      endControlSync(action, { replay: true });
    }
    button.disabled = !lastAvailableControls.has(action) || controlBusy(action);
  }
}

// beginControlSync marks a toggle as in flight: the button stays disabled
// without dimming, its state text becomes a busy mark, and streamed readings
// are recorded but not painted until the host answers.
function beginControlSync(action, button) {
  endControlSync(action);
  const sync = { phase: "sending", from: shownControlState(action), expected: null, timer: null };
  controlSync.set(action, sync);
  button.classList.add("pending");
  button.setAttribute("aria-busy", "true");
  repaintControl(action);
  return sync;
}

// confirmControlSync applies the host's answer to a toggle. A result naming
// the new state is shown at once and then outranks contrary readings for
// controlSettleMS, since the stream can still carry a sample from before the
// toggle. A result without one ("toggled") keeps the busy mark until the
// stream shows the state change.
function confirmControlSync(action, sync, result) {
  if (controlSync.get(action) !== sync) return;
  const reports = hostControlReadings.has(action);
  let expected = expectedControlState(action, result);
  if (expected === null && !reports && action !== "camera_toggle") {
    // A host on an older build reports the state nowhere: assume the flip.
    expected = sync.from === "muted" ? "unmuted" : "muted";
  }
  if (expected === null) {
    sync.phase = "confirming";
  } else {
    sync.phase = "holding";
    sync.expected = expected;
    setControlBusyMark(action, false);
    if (action === "camera_toggle") setCameraControlState(result.camera_control);
    else applyMuteState(action, expected);
    // Nothing will confirm it, or the stream already has.
    if (!reports || controlReadingKey(action, hostControlReadings.get(action)) === expected) {
      endControlSync(action);
      return;
    }
  }
  sync.timer = setTimeout(() => {
    if (controlSync.get(action) === sync) endControlSync(action, { replay: true });
  }, controlSettleMS);
}

// endControlSync clears a toggle's in-flight state. With replay it then shows
// the host's latest reading, which is the truth once no result outranks it.
function endControlSync(action, options = {}) {
  const sync = controlSync.get(action);
  if (!sync) return;
  controlSync.delete(action);
  if (sync.timer) clearTimeout(sync.timer);
  setControlBusyMark(action, false);
  const button = $(controlButtonIDs[action]);
  if (button && !pendingControlActions.has(action)) button.disabled = !lastAvailableControls.has(action);
  if (options.replay && hostControlReadings.has(action)) {
    applyControlReading(action, hostControlReadings.get(action));
  } else {
    repaintControl(action);
  }
}

// controlReadingMayPaint decides whether a streamed reading may replace what a
// toggle shows. While the request is in flight none may. After the host has
// confirmed a state, only a reading that agrees with it may, or any reading
// once it differs from the pre-toggle state when the result named none. A
// reading that ends the wait ends the sync; the caller then paints it.
function controlReadingMayPaint(action, reading) {
  const sync = controlSync.get(action);
  if (!sync) return true;
  if (sync.phase === "sending") return false;
  const key = controlReadingKey(action, reading);
  if (sync.phase === "holding" ? key !== sync.expected : key === sync.from) return false;
  endControlSync(action);
  return true;
}

// streamControlReading records a host-reported toggle state and paints it
// unless a toggle in flight says otherwise.
function streamControlReading(action, reading) {
  hostControlReadings.set(action, reading);
  if (controlReadingMayPaint(action, reading)) applyControlReading(action, reading);
}

function applyControlReading(action, reading) {
  if (action === "camera_toggle") setCameraControlState(reading);
  else applyMuteState(action, reading);
}

// controlReadingKey reduces a reading to the state a toggle flips: a mute
// state string, or the camera control's state.
function controlReadingKey(action, reading) {
  if (action === "camera_toggle") {
    const value = reading?.state;
    return value === "enabled" || value === "disabled" || value === "mixed" ? value : null;
  }
  return reading ?? null;
}

function expectedControlState(action, result) {
  if (action === "camera_toggle") return controlReadingKey(action, result?.camera_control);
  return muteStateValue(result?.state);
}

function muteStateValue(value) {
  const text = String(value || "").toLowerCase();
  return text === "muted" || text === "unmuted" || text === "mixed" ? text : null;
}

function shownControlState(action) {
  if (action === "mic_mute") return microphoneMuteState;
  if (action === "volume_mute") return speakerMuteState;
  return controlReadingKey(action, { state: cameraControlState });
}

function controlBusy(action) {
  const phase = controlSync.get(action)?.phase;
  return phase === "sending" || phase === "confirming";
}

function setControlBusyMark(action, busy) {
  const button = $(controlButtonIDs[action]);
  if (!button) return;
  button.classList.toggle("pending", busy);
  button.setAttribute("aria-busy", busy ? "true" : "false");
}

function repaintControl(action) {
  if (action === "volume_mute") paintSpeakerControl();
  else if (action === "mic_mute") updateDeviceControlLabel("microphone");
  else if (action === "camera_toggle") updateDeviceControlLabel("camera");
}

// armLockControl arms the Lock Screen button for the confirm window: it flips
// the label to "Confirm?", adds the armed CSS class, hints via the status strip,
// and starts the auto-disarm timer. The second tap (within the window) is what
// actually POSTs /api/control; the first tap only arms.
function armLockControl(button) {
  state.controlArmedAction = "lock_screen";
  button.classList.add("armed");
  const labelEl = $("lockCtlLabel");
  if (labelEl) {
    labelEl.textContent = "Confirm?";
  }
  showTransientStatus(state.hostID ? `Tap again to lock ${currentHostLabel()}` : "Tap again to lock");
  clearDashboardTimeout("controlArmTimer");
  state.controlArmTimer = setTimeout(disarmControl, controlArmWindowMS);
}

// disarmControl clears any armed Lock Screen state: removes the armed class,
// restores the label, and cancels the timer. Safe to call when not armed.
function disarmControl() {
  const wasArmed = state.controlArmedAction;
  state.controlArmedAction = null;
  clearDashboardTimeout("controlArmTimer");
  if (wasArmed !== "lock_screen") {
    return;
  }
  const button = controlButtonIDs.lock_screen ? $(controlButtonIDs.lock_screen) : null;
  if (button) {
    button.classList.remove("armed");
  }
  const labelEl = $("lockCtlLabel");
  if (labelEl) {
    labelEl.textContent = "Lock";
  }
}

// reflectControlResult announces an applied control in the status strip. The
// buttons themselves follow confirmControlSync.
function reflectControlResult(action, result, label) {
  const resultState = String(result?.state || "").toLowerCase();
  if (action === "camera_toggle") {
    showTransientStatus(`Camera ${resultState}${result.message ? `: ${result.message}` : ""}`);
    return;
  }
  if (action === "mic_mute" || action === "volume_mute") {
    const known = muteStateValue(resultState) || shownControlState(action);
    showTransientStatus(known === "muted" ? `${label} muted` : known === "unmuted" ? `${label} on` : `${label} toggled`);
    return;
  }
  if (action === "media_toggle") {
    showTransientStatus("Media play/pause");
    return;
  }
  if (action === "lock_screen") {
    showTransientStatus("Screen locked");
    return;
  }
  showTransientStatus(`${label} done`);
}

function setControlMuted(action, button, muted) {
  applyMuteState(action, muted ? "muted" : "unmuted");
}

// applyMuteState shows a mic or speaker mute state: "muted", "unmuted",
// "mixed" (some microphones muted) or null for unknown.
function applyMuteState(action, value) {
  const muteState = muteStateValue(value);
  if (action === "mic_mute") {
    microphoneMuteState = muteState;
    setPressed($("micCtl"), muteState === "muted");
    updateDeviceControlLabel("microphone");
    return;
  }
  if (action === "volume_mute") {
    speakerMuteState = muteState;
    paintSpeakerControl();
  }
}

function paintSpeakerControl() {
  const button = $("volumeCtl");
  if (!button) return;
  const muted = speakerMuteState === "muted";
  const busy = controlBusy("volume_mute");
  setPressed(button, muted);
  setIcon($("volumeCtlGlyph"), muted ? "speaker-muted" : "speaker");
  $("volumeCtlLabel").textContent = busy ? "…" : muted ? "Muted" : "Speaker";
  button.setAttribute("aria-label", busy ? "Speaker mute is changing" :
    muted ? "Unmute speaker; currently muted" :
    speakerMuteState === "unmuted" ? "Mute speaker; currently on" : "Mute speaker");
}

let microphoneMuteState = null;
let speakerMuteState = null;
let lastDeviceActivity = null;
let cameraControlState = "unavailable";
let cameraRestorePending = false;

function setCameraControlState(control) {
  if (!control) return;
  cameraControlState = control.state || "unavailable";
  cameraRestorePending = control.restore_pending === true;
  const button = $("cameraCtl");
  if (!button) return;
  if (control.available === true) lastAvailableControls.add("camera_toggle");
  else lastAvailableControls.delete("camera_toggle");
  button.disabled = control.available !== true || pendingControlActions.has("camera_toggle") || controlBusy("camera_toggle");
  setPressed(button, cameraControlState === "disabled");
  const outside = control.unsupported > 0 ? `; ${control.unsupported} virtual or other cameras are not controlled` : "";
  button.title = (control.error || "Controls supported local cameras; restores only cameras disabled by Sysmon") + outside;
  updateDeviceControlLabel("camera");
}

// deviceAppsSummary names who holds an active device from the reading's
// apps list (names only; the agent never sends command lines). short fits the
// control ("Zoom", "Zoom +2"); long reads in titles and announcements. A
// sound server listed alone means the client behind it is not known.
function deviceAppsSummary(kind) {
  const apps = Array.isArray(lastDeviceActivity?.[kind]?.apps) ?
    lastDeviceActivity[kind].apps.filter((app) => typeof app?.name === "string" && app.name.trim()) : [];
  if (!apps.length) return null;
  const names = apps.map((app) => app.name.trim());
  const short = names.length > 1 ? `${names[0]} +${names.length - 1}` : names[0];
  if (apps.every((app) => app.sound_server === true)) {
    return { short, long: `in use through ${names.join(", ")}; the app behind it is not identified` };
  }
  return { short, long: `in use by ${names.join(", ")}` };
}

function updateDeviceControlLabel(kind) {
  const mic = kind === "microphone";
  const button = $(mic ? "micCtl" : "cameraCtl");
  const label = $(mic ? "micCtlLabel" : "cameraCtlLabel");
  if (!button || !label) return;
  const active = button.classList.contains("activity-active");
  const busy = controlBusy(mic ? "mic_mute" : "camera_toggle");
  const muted = microphoneMuteState === "muted";
  // While a toggle is in flight the state is neither the old one nor known
  // to be the new one, so it shows a busy mark.
  const deviceState = busy ? "…" : mic ?
    (muted ? "Off" : microphoneMuteState === "unmuted" ? "On" : microphoneMuteState === "mixed" ? "Mix" : "—") :
    cameraControlState === "disabled" ? "Off" : cameraControlState === "enabled" ? "On" :
    cameraControlState === "mixed" ? "Mix" : "—";
  const idle = button.classList.contains("activity-idle");
  const apps = active ? deviceAppsSummary(kind) : null;
  const activity = active ? (apps ? apps.short : "Busy") : idle ? "Idle" : "—";
  const stateDescription = busy ? (mic ? "mute state changing" : "camera state changing") : mic ?
    (muted ? "muted" : microphoneMuteState === "unmuted" ? "unmuted" :
      microphoneMuteState === "mixed" ? "some microphones muted" : "mute state unknown") :
    cameraControlState === "disabled" ? "supported cameras disabled" :
    cameraControlState === "enabled" ? "supported cameras enabled" :
    cameraControlState === "mixed" ? "supported cameras partly enabled" : "camera state unknown";
  const activityDescription = active ? (apps ? apps.long : "in use") : idle ? "no use detected" : "usage unknown";
  const stateLabel = $(mic ? "micCtlState" : "cameraCtlState");
  const usageLabel = $(mic ? "micCtlUsage" : "cameraCtlUsage");
  if (stateLabel) {
    stateLabel.textContent = deviceState;
    stateLabel.title = stateDescription;
  }
  if (usageLabel) {
    usageLabel.textContent = activity;
    usageLabel.title = activityDescription;
  }
  button.classList.toggle("device-on", deviceState === "On");
  const operation = mic ? (muted ? "Unmute all microphones" :
    microphoneMuteState === "mixed" ? "Toggle mute on all microphones" : "Mute all microphones") :
    cameraRestorePending ? "Restore cameras disabled by Sysmon" : "Disable supported local cameras";
  const explanation = mic ? "; mute silences audio while apps can keep a capture session open" :
    "; activity may include cameras outside this control's coverage";
  button.setAttribute("aria-label", `${operation}; currently ${stateDescription}; ${activityDescription}${explanation}`);
}

let deviceActivityReceivedAt = 0;
let deviceActivityInitialAges = {};

function deviceActivityElapsedMS() {
  return typeof window.__sysmonNow === "function" ? nowMS() : performance.now();
}

function renderDeviceActivity(activity, metricsTimestamp) {
  // Compare timestamps from the same host. A viewing device's wall clock can
  // differ by seconds or minutes; use monotonic elapsed time after reception.
  if (metricsTimestamp !== undefined || activity !== lastDeviceActivity) {
    const sampledAt = Date.parse(metricsTimestamp);
    deviceActivityReceivedAt = deviceActivityElapsedMS();
    deviceActivityInitialAges = Object.fromEntries(["microphone", "camera"].map((kind) =>
      [kind, sampledAt - Date.parse(activity?.[kind]?.observed_at)]));
  }
  lastDeviceActivity = activity || null;
  if (activity?.camera_control) streamControlReading("camera_toggle", activity.camera_control);
  // Hosts on builds before v155 report no mute state; theirs stays as the
  // last toggle result left it.
  if (activity?.microphone_mute) streamControlReading("mic_mute", muteStateValue(activity.microphone_mute.state));
  if (activity?.speaker_mute) streamControlReading("volume_mute", muteStateValue(activity.speaker_mute.state));
  for (const kind of ["microphone", "camera"]) {
    const button = $(kind === "microphone" ? "micCtl" : "cameraCtl");
    if (!button) continue;
    const reading = activity?.[kind];
    const age = deviceActivityInitialAges[kind] + Math.max(0, deviceActivityElapsedMS() - deviceActivityReceivedAt);
    const fresh = !state.paused && Number.isFinite(age) && age >= -2000 && age <= 10000;
    button.classList.toggle("activity-active", fresh && reading?.state === "active");
    button.classList.toggle("activity-idle", fresh && reading?.state === "idle");
    const holders = button.classList.contains("activity-active") ? deviceAppsSummary(kind) : null;
    if (reading) button.title = [holders ? holders.long.replace(/^in use/, "In use") : "", reading.coverage, reading.error, kind === "camera" ? activity?.camera_control?.error : ""].filter(Boolean).join("; ");
    updateDeviceControlLabel(kind);
  }
  const status = $("deviceActivityStatus");
  if (status) {
    const text = ["microphone", "camera"].map((kind) => {
      const button = $(kind === "microphone" ? "micCtl" : "cameraCtl");
      const active = button?.classList.contains("activity-active");
      const activity = active ? (deviceAppsSummary(kind)?.long || "in use") : button?.classList.contains("activity-idle") ? "no use detected" : "usage unknown";
      return `${kind === "microphone" ? "Microphone" : "Camera"}: ${activity}`;
    }).join(". ");
    if (status.textContent !== text) status.textContent = text;
  }
}

function controlErrorText(error) {
  if (error?.name === "AbortError") {
    return "timed out";
  }
  return "request failed";
}

function togglePause() {
  state.paused = !state.paused;
  const button = $("pauseBtn");
  setIconButton(button, state.paused ? "play" : "pause", state.paused ? "Resume updates" : "Pause updates");
  setPressed(button, state.paused);
  if (state.paused) {
    schedulePolling();
    setConnectionState("paused", "Paused");
    return;
  }
  setConnectionState("loading", "Updating");
  schedulePolling();
  fetchMetrics();
}

async function toggleWakeLock() {
  state.wakeWanted = !state.wakeWanted;
  writeStoredBoolean(wakePreferenceKey, state.wakeWanted);
  if (!state.wakeWanted) {
    const lock = state.wakeLock;
    state.wakeLock = null;
    setWakeButtonIdle();
    if (lock) {
      try {
        await lock.release();
      } catch {
      }
    }
    return;
  }
  await requestWakeLock();
}

async function requestWakeLock() {
  const button = $("wakeBtn");
  if (!("wakeLock" in navigator)) {
    state.wakeWanted = false;
    writeStoredBoolean(wakePreferenceKey, false);
    setIconButton(button, "close", "Wake lock unavailable");
    setPressed(button, false);
    return;
  }
  try {
    const lock = await navigator.wakeLock.request("screen");
    state.wakeLock = lock;
    setIconButton(button, "wake", "Screen awake");
    setPressed(button, true);
    lock.addEventListener("release", () => handleWakeLockRelease(lock));
  } catch {
    state.wakeWanted = false;
    writeStoredBoolean(wakePreferenceKey, false);
    setIconButton(button, "close", "Wake lock denied");
    setPressed(button, false);
  }
}

function handleWakeLockRelease(lock) {
  if (state.wakeLock !== lock) {
    return;
  }
  state.wakeLock = null;
  if (!state.wakeWanted) {
    setWakeButtonIdle();
    return;
  }
  const button = $("wakeBtn");
  setIconButton(button, "wake", "Wake lock retrying");
  setPressed(button, false);
  if (document.visibilityState === "visible") {
    requestWakeLock();
  }
}

function setWakeButtonIdle() {
  const button = $("wakeBtn");
  setIconButton(button, "wake", "Keep screen awake");
  setPressed(button, false);
}

function setIconButton(button, icon, label) {
  setIcon(button, icon);
  button.title = label;
  button.setAttribute("aria-label", label);
}

function setPressed(button, pressed) {
  button.classList.toggle("active", pressed);
  button.setAttribute("aria-pressed", pressed ? "true" : "false");
}

function formatBytes(bytes) {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = finiteNumber(bytes);
  if (value === null || value < 0) {
    value = 0;
  }
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

// rateParts splits a byte/second rate into a short number and its unit. Rates are
// bytes, so the unit keeps its capital B: the link speed printed beside them is
// in bits ("2.5 Gb/s"). Decimal (1000) base matches how link speeds are quoted.
function rateParts(bytesPerSecond) {
  const value = finiteNumber(bytesPerSecond);
  if (value === null || value < 0) {
    return { number: "0", unit: "B" };
  }
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = value;
  let u = 0;
  while (v >= 1000 && u < units.length - 1) {
    v /= 1000;
    u += 1;
  }
  return { number: v >= 100 || u === 0 ? v.toFixed(0) : v.toFixed(1), unit: units[u] };
}

// formatRateCompact renders a byte/second rate without the "/s", e.g. "12MB",
// "8.4MB", "940KB".
function formatRateCompact(bytesPerSecond) {
  const { number, unit } = rateParts(bytesPerSecond);
  return `${number}${unit}`;
}

function formatPower(watts) {
  const value = finiteNumber(watts);
  if (value === null || value < 0) {
    return "NA";
  }
  if (value >= 1000) {
    return `${(value / 1000).toFixed(2)} kW`;
  }
  return `${value >= 100 ? value.toFixed(0) : value.toFixed(1)} W`;
}

// formatTemp renders a Celsius reading as a rounded "NN°C" string, matching the
// CPU/GPU card detail lines and temperature alert messages.
function formatTemp(celsius) {
  const value = finiteNumber(celsius);
  if (value === null) {
    return "--°C";
  }
  return `${Math.round(value)}°C`;
}

// formatPowerPair renders the CPU detail line's power segment. With both rails
// it is a compact "48 / 84 W" -- cores-only against whole-socket package power,
// the same part/whole idiom the GPU and RAM gauge subs use for used/total. Both
// sides are rounded to whole watts: formatPower's sub-100 W decimal buys no real
// precision on a rail that moves several watts between samples, and this segment
// shares one line with the temperature. Falls back to the single package figure
// (with its usual formatting) when the cores-only rail is unavailable, which is
// the permanent state on Intel and Linux.
function formatPowerPair(packageMetric, coreMetric) {
  if (!packageMetric || !packageMetric.available) {
    return "";
  }
  if (!coreMetric || !coreMetric.available) {
    return formatPower(packageMetric.value);
  }
  const core = finiteNumber(coreMetric.value);
  const total = finiteNumber(packageMetric.value);
  if (core === null || total === null || core < 0 || total < 0) {
    return formatPower(packageMetric.value);
  }
  // Unit is appended directly rather than via formatPower, which would re-apply
  // its sub-100 W decimal and undo the rounding ("48 / 84.0 W").
  return `${Math.round(core)} / ${Math.round(total)} W`;
}

// The gauge subs below share one compact style with the NET gauge's "↑1.4M":
// used/total with no spaces and a single trailing unit. Every character costs
// sub size -- the font is monospace and the widest sub must fit the ring hole
// (see .gauge in styles.css, sized for 10 characters) -- so "4.4 / 5.4 GHz"
// became "4.4/5.4GHz".

// formatClockPair renders the CPU gauge sub as "4.4/5.4GHz" -- the live clock
// against the boost ceiling, which is what the gauge's inner ring is filled
// against, so the sub explains the ring instead of just repeating one end of it.
// One decimal per side (formatClock uses two) keeps the pair inside the gauge
// circle. Falls back to the single live value when the boost ceiling is missing
// or reads below the live clock -- a max under the current clock is a bad
// reading, and rendering "5.5/5.4" would look broken.
function formatClockPair(currentMhz, maxMhz) {
  const current = finiteNumber(currentMhz);
  const max = finiteNumber(maxMhz);
  if (current === null || current <= 0) {
    return null;
  }
  if (max === null || max <= 0 || max < current || current < 1000) {
    return formatClock(current);
  }
  return `${(current / 1000).toFixed(1)}/${(max / 1000).toFixed(1)}GHz`;
}

// formatClock renders a CPU clock reading (MHz from the API) as a compact GHz
// value, falling back to MHz for sub-GHz readings (rare on modern CPUs).
function formatClock(mhz) {
  const value = finiteNumber(mhz);
  if (value === null || value <= 0) {
    return null;
  }
  if (value >= 1000) {
    return `${(value / 1000).toFixed(2)}GHz`;
  }
  return `${Math.round(value)}MHz`;
}

// formatGib renders a byte count as gibibytes with one decimal, unitless.
// Used for GPU VRAM where percentage is less meaningful than the absolute
// used/total budget.
function formatGib(bytes) {
  const value = finiteNumber(bytes);
  if (value === null || value < 0) {
    return null;
  }
  const gib = value / (1024 ** 3);
  return gib >= 100 ? gib.toFixed(0) : gib.toFixed(1);
}

// formatGibPair renders a VRAM used/total pair as "2.0/8.0G". formatGib never
// switches unit, so one trailing "G" covers both sides.
function formatGibPair(usedBytes, totalBytes) {
  const used = formatGib(usedBytes);
  const total = formatGib(totalBytes);
  if (used === null || total === null) {
    return null;
  }
  return `${used}/${total}G`;
}

// formatBytesPair renders the RAM gauge sub as "29/64G". Both sides are scaled
// to the total's unit, so one trailing letter is right for the pair even when
// formatBytes would pick a smaller unit for the used side: 900 MB of 16 GB reads
// "0.9/16G". Same rounding as formatBytes (whole numbers from 10 up).
function formatBytesPair(usedBytes, totalBytes) {
  const units = ["B", "K", "M", "G", "T"];
  let used = finiteNumber(usedBytes);
  let total = finiteNumber(totalBytes);
  if (used === null || used < 0 || total === null || total <= 0) {
    return null;
  }
  let unit = 0;
  while (total >= 1024 && unit < units.length - 1) {
    total /= 1024;
    used /= 1024;
    unit += 1;
  }
  const side = (value) => (value >= 10 || unit === 0 ? value.toFixed(0) : value.toFixed(1));
  return `${side(used)}/${side(total)}${units[unit]}`;
}

function formatTime(timestamp) {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) {
    return "--";
  }
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

function renderMetricTimestamp(timestamp, durationMS) {
  const parsed = Date.parse(timestamp);
  if (!Number.isFinite(parsed)) {
    state.lastMetricTimestampMS = 0;
    state.lastCollectionDurationMS = null;
    $("updatedAt").textContent = "--";
    return;
  }
  state.lastMetricTimestampMS = parsed;
  state.lastCollectionDurationMS = normalizedDurationMS(durationMS);
  refreshMetricAge();
}

function refreshMetricAge() {
  if (!state.lastMetricTimestampMS) {
    return;
  }
  const durationLabel = state.lastCollectionDurationMS === null ? "" : ` / ${formatDurationMS(state.lastCollectionDurationMS)}`;
  $("updatedAt").textContent = `${formatTime(state.lastMetricTimestampMS)} / ${formatSampleAge(state.lastMetricTimestampMS)}${durationLabel}`;
}

function formatSampleAge(timestampMS) {
  const ageSeconds = Math.max(0, Math.floor((nowMS() - timestampMS) / 1000));
  if (ageSeconds < 60) {
    return `${ageSeconds}s`;
  }
  const ageMinutes = Math.floor(ageSeconds / 60);
  if (ageMinutes < 60) {
    return `${ageMinutes}m`;
  }
  return `${Math.floor(ageMinutes / 60)}h`;
}

function normalizedDurationMS(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric < 0) {
    return null;
  }
  return Math.round(numeric);
}

function formatDurationMS(milliseconds) {
  if (milliseconds < 1000) {
    return `${milliseconds}ms`;
  }
  return `${(milliseconds / 1000).toFixed(milliseconds < 10000 ? 1 : 0)}s`;
}

function formatDuration(seconds) {
  const numeric = finiteNumber(seconds);
  let value = Math.max(0, Math.floor(numeric === null ? 0 : numeric));
  const days = Math.floor(value / 86400);
  value %= 86400;
  const hours = Math.floor(value / 3600);
  value %= 3600;
  const minutes = Math.floor(value / 60);

  if (days > 0) {
    return `${days}d ${hours}h`;
  }
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  return `${minutes}m`;
}

function colorFor(percent, warnThreshold = defaultThresholds.cpu_warn) {
  const value = finiteNumber(percent);
  if (value === null) {
    return "var(--good)";
  }
  const warn = finiteNumber(warnThreshold) ?? defaultThresholds.cpu_warn;
  const critical = Math.min(100, warn + 15);
  if (value >= critical) {
    return "var(--bad)";
  }
  if (value >= warn) {
    return "var(--warn)";
  }
  return "var(--good)";
}

function clamp(value, min, max) {
  const numeric = finiteNumber(value);
  if (numeric === null) {
    return min;
  }
  return Math.max(min, Math.min(max, numeric));
}

function finiteNumber(value) {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function safeIntegerNumber(value) {
  const numeric = finiteNumber(value);
  return numeric !== null && Number.isSafeInteger(numeric) ? numeric : null;
}

function nowMS() {
  if (typeof window.__sysmonNow === "function") {
    return window.__sysmonNow();
  }
  return Date.now();
}

// --- Pairing ---------------------------------------------------------------
// An agent started with pairing required answers 401 pairing_required to every
// data and control route until this device is paired (docs/plans/pairing.md).
// Every request goes through fetchWithTimeout, so that is where a 401 is
// noticed; a refused EventSource cannot show a status code, but it closes and
// falls back to fetchMetrics, which lands there too. The open /api/pair/state
// route then decides, because a peer behind the relay can answer 401 about
// itself and that must not lock this agent's screen.
//
// The pairing cookie is HttpOnly and set by the agent, so nothing here reads
// or stores a token: fetch, EventSource and the service worker send it.

const pairingRecheckMS = 10000;
const pairingArmMS = 4000;
const pairedKindLabels = { browser: "Browser", token: "Token" };

function notePairingRequired() {
  if (state.pairingLocked) {
    return;
  }
  // A locked peer behind the relay answers 401 on every poll; the local
  // answer does not change that often.
  if (state.pairingCheckedAtMS && nowMS() - state.pairingCheckedAtMS < pairingRecheckMS) {
    return;
  }
  fetchPairingState();
}

async function fetchPairingState() {
  if (state.pairingCheckInFlight) {
    return;
  }
  state.pairingCheckInFlight = true;
  state.pairingCheckedAtMS = nowMS();
  try {
    const response = await fetchWithTimeout("/api/pair/state", { cache: "no-store" }, auxiliaryTimeoutMS);
    if (!response.ok) {
      // 404 is an agent older than pairing: nothing to show.
      return;
    }
    applyPairingState(await response.json());
  } catch {
    // Offline: the connection state already says so.
  } finally {
    state.pairingCheckInFlight = false;
  }
}

function pairingRequired() {
  return state.pairing?.pairing === "required";
}

function applyPairingState(pairing) {
  state.pairing = pairing && typeof pairing === "object" ? pairing : null;
  if (pairingRequired() && state.pairing.paired === false) {
    if (state.pairing.local === true) {
      enterViewOnly();
      return;
    }
    showPairingScreen();
    return;
  }
  if (state.pairingLocked || state.pairingViewOnly) {
    // Paired meanwhile (another tab, or the same app after a resume): start
    // over, so every route is fetched again with the cookie.
    window.location.reload();
    return;
  }
  if (!state.pairing?.window_open) {
    state.pairingWindow = null;
  }
  renderPairingPanel();
  if (pairingRequired() && !state.hostID) {
    fetchPairedDevices();
  }
  fetchAlertsStatus();
}

// takePairingLinkPIN reads the PIN a pairing link carries, from the QR code
// that -pair and Pair another device show, and takes it out of the address
// bar so it stays out of the history and a Home Screen app's address. With no
// link it falls back to the PIN a browser tab left for the Home Screen app.
function takePairingLinkPIN() {
  const match = /^#pair=(\d{6})$/.exec(String(window.location?.hash || ""));
  if (!match) {
    return readPairingCarryPIN();
  }
  try {
    window.history?.replaceState?.(null, "", `${window.location?.pathname || "/"}${window.location?.search || ""}`);
  } catch {
  }
  return match[1];
}

// iPhone and iPad give an app added to the Home Screen its own cookies, apart
// from the browser's, so a device paired in the browser is not paired in the
// app made from it, and pairing both took two PINs. A browser tab there shows
// the Home Screen card instead of the PIN form and leaves the PIN in a
// short-lived cookie: if iOS copies the browser's cookies into the new app,
// the app finds the PIN filled in; if not, the card shows it for typing. The
// cookie holds a PIN this device already has, readable only by this origin,
// and the agent ignores it (its own cookie is sysmon_device).
const pairingCarryCookie = "sysmon_pair_pin";
const pairingCarrySeconds = 600;

function readPairingCarryPIN() {
  let cookies = "";
  try {
    cookies = String(window.document?.cookie || "");
  } catch {
    return "";
  }
  const match = new RegExp(`(?:^|;\\s*)${pairingCarryCookie}=(\\d{6})(?:;|$)`).exec(cookies);
  if (!match) {
    return "";
  }
  if (isStandaloneDisplay()) {
    // The app has it now; a later launch must not find it again.
    writePairingCarryPIN("");
  }
  return match[1];
}

function writePairingCarryPIN(pin) {
  const value = pin ? `${pin}; Max-Age=${pairingCarrySeconds}` : "; Max-Age=0";
  const secure = window.location?.protocol === "https:" ? "; Secure" : "";
  try {
    window.document.cookie = `${pairingCarryCookie}=${value}; Path=/; SameSite=Strict${secure}`;
  } catch {
  }
}

function isAppleMobileBrowserTab() {
  if (isStandaloneDisplay()) {
    return false;
  }
  const ua = String(window.navigator?.userAgent || "");
  const touch = Number(window.navigator?.maxTouchPoints || 0) > 1;
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touch);
}

function appleMobileBrowserName() {
  const ua = String(window.navigator?.userAgent || "");
  if (/CriOS\//.test(ua)) return "Chrome";
  if (/FxiOS\//.test(ua)) return "Firefox";
  if (/EdgiOS\//.test(ua)) return "Edge";
  return "Safari";
}

function formatPairingPIN(pin) {
  return `${pin.slice(0, 3)} ${pin.slice(3)}`;
}

// renderPairingInstall fills the Home Screen card. The PIN shows only while
// the window it belongs to is open; once it is used (by the app, most
// likely) or expires, the card says so and the cookie goes.
function renderPairingInstall() {
  const browser = appleMobileBrowserName();
  const pin = state.pairing?.window_open ? state.pairingLinkPIN : "";
  $("pairInstallIntro").textContent = `On iPhone and iPad, an app on the Home Screen keeps its own pairing, apart from ${browser}'s. Pair inside the app, and this device pairs once.`;
  $("pairInstallBrowser").textContent = `Pair ${browser} instead`;
  $("pairInstallPin").hidden = !pin;
  writePairingCarryPIN(pin);
  if (pin) {
    $("pairInstallPin").textContent = formatPairingPIN(pin);
    $("pairInstallPinStep").textContent = "Pair there with this PIN. It may be filled in already.";
    $("pairInstallNote").textContent = "The PIN works for one device.";
    return;
  }
  $("pairInstallPinStep").textContent = "Pair there with the PIN from the host.";
  if (state.pairingLinkSeen) {
    $("pairInstallNote").textContent = "The PIN from the link has been used or has expired. If Sysmon on the Home Screen shows the dashboard, it is paired and this tab can be closed. If not, get a new PIN on the host.";
  } else if (state.pairing?.window_open) {
    $("pairInstallNote").textContent = "A PIN is open on the host.";
  } else {
    $("pairInstallNote").textContent = "To get a PIN: on Windows, type sysmon in Start and choose Pair a device; on Linux, run sysmon-agent -pair; or choose Pair another device on a paired dashboard.";
  }
}

function pairThisBrowser() {
  state.pairInBrowser = true;
  // The PIN is for this tab now; the app must not find it later.
  writePairingCarryPIN("");
  showPairingScreen();
}

function pairingWaitingText() {
  if (state.pairing?.window_open) {
    return state.pairingLinkPIN
      ? "PIN filled in from the link. Check the device name, then press Pair."
      : "A PIN is open on the host.";
  }
  return "No PIN is open yet.";
}

function showPairingScreen() {
  const screen = $("pairScreen");
  const firstShow = screen.hidden;
  if (firstShow && state.pairingLinkPIN && !state.pairing?.window_open) {
    // The window the link was made for has closed, and its PIN with it.
    state.pairingLinkPIN = "";
  }
  state.pairingLocked = true;
  stopVisibleTimers();
  setConnectionState("warn", "Not paired");
  const serverBuild = String(state.pairing?.dashboard_build || "").trim();
  if (serverBuild && serverBuild !== dashboardBuild) {
    // The usual stale-shell check rides /api/status, which is closed to an
    // unpaired device, so the pairing state carries the build instead.
    maybeAutoRefreshStaleShell(serverBuild);
  }
  // Plain HTTP across the network: the agent refuses to pair over it, so say
  // why up front rather than after a PIN has been typed.
  const insecure = state.pairing?.secure === false && state.pairing?.local === false;
  $("pairInsecure").hidden = !insecure;
  if (insecure) {
    $("pairSecureLink").href = `https://${window.location?.host || ""}${window.location?.pathname || "/"}`;
  }
  $("pairPin").disabled = insecure;
  $("pairName").disabled = insecure;
  $("pairSubmit").disabled = insecure;
  // On the host itself, say first where this machine's PIN comes from; the
  // list for other devices below would only bury it.
  const onHost = state.pairing?.local === true;
  $("pairIntro").textContent = state.pairingViewOnly ? pairIntroViewOnly : pairIntroDefault;
  $("pairBack").hidden = !state.pairingViewOnly;
  $("pairHost").hidden = !onHost;
  $("pairHowTitle").hidden = onHost;
  $("pairHow").hidden = onHost;
  if (onHost) {
    $("pairHost").textContent = hostPairingHint();
  }
  $("pairWaiting").textContent = pairingWaitingText();
  // Plain HTTP cannot pair the app either, so its notice wins over the card.
  const installFirst = !insecure && !state.pairInBrowser && isAppleMobileBrowserTab();
  $("pairInstall").hidden = !installFirst;
  $("pairForm").hidden = installFirst;
  screen.setAttribute("aria-labelledby", installFirst ? "pairInstallTitle" : "pairTitle");
  screen.setAttribute("aria-describedby", installFirst ? "pairInstallIntro" : onHost ? "pairIntro pairHost" : "pairIntro");
  if (installFirst) {
    renderPairingInstall();
  }
  screen.hidden = false;
  // Nothing behind the screen may take focus or reach a screen reader.
  closeHostSheet();
  setShellInert(true);
  if (!installFirst && !state.pairFormReady) {
    state.pairFormReady = true;
    if (!$("pairName").value) {
      $("pairName").value = guessDeviceName();
    }
    const linkPIN = state.pairing?.window_open ? state.pairingLinkPIN : "";
    if (linkPIN && !$("pairPin").value) {
      $("pairPin").value = formatPairingPIN(linkPIN);
    }
    if (!insecure) {
      focusElement(linkPIN ? $("pairSubmit") : $("pairPin"));
    }
  }
}

const pairIntroDefault = "This agent shows its data only to devices paired with it. Enter the PIN from the host to pair this one.";
const pairIntroViewOnly = "This browser runs on the host, so it shows the dashboard without a PIN. Its controls and settings need one: enter the PIN from the host to pair it.";

// enterViewOnly keeps an unpaired browser on the host on the dashboard. The
// agent answers its reads (loopback, no proxy header) and refuses its writes,
// so nothing here needs a PIN until a control is used. Pairing reloads, as
// from the PIN screen, and turns the controls on.
function enterViewOnly() {
  const first = !state.pairingViewOnly;
  state.pairingViewOnly = true;
  if (first) {
    // The status may have landed first; redraw its meta line as view only.
    fetchStatus();
  }
}

// openViewOnlyPairing opens the PIN form for a control used in view-only
// mode, and reports whether it did, so the caller sends nothing.
function openViewOnlyPairing() {
  if (!state.pairingViewOnly) {
    return false;
  }
  showPairingScreen();
  return true;
}

// leaveViewOnlyPairing is the PIN form's "Back to the dashboard": the
// timers the form stopped start again and the data refreshes at once.
function leaveViewOnlyPairing() {
  if (!state.pairingViewOnly) {
    return;
  }
  $("pairScreen").hidden = true;
  setShellInert(false);
  state.pairingLocked = false;
  showPairingError("");
  syncVisibleTimers();
  refreshVisibleDashboard();
}

// hostPairingHint tells a browser on the host how to get a PIN there. A
// local request comes from this machine, so the browser's own platform is
// the host's.
function hostPairingHint() {
  const platform = String(window.navigator?.userAgentData?.platform || window.navigator?.userAgent || "");
  const how = /windows/i.test(platform)
    ? "type sysmon in Start and choose Pair a device"
    : "run sysmon-agent -pair as the agent's user, with its -settings path";
  return `This is the host. For a PIN, ${how}, or choose Pair another device on a dashboard that is already paired. Then enter it here.`;
}

async function submitPairing(event) {
  event?.preventDefault?.();
  if (state.pairingSubmitting) {
    return;
  }
  const pin = String($("pairPin").value || "").replace(/\D/g, "");
  if (pin.length !== 6) {
    showPairingError("Enter the 6-digit PIN shown on the host.");
    return;
  }
  state.pairingSubmitting = true;
  setPairingBusy(true);
  showPairingError("");
  let paired = false;
  try {
    const response = await fetchWithTimeout("/api/pair", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin, name: String($("pairName").value || "").trim() }),
    }, auxiliaryTimeoutMS);
    let body = null;
    try {
      body = await response.json();
    } catch {
    }
    if (response.ok) {
      paired = true;
      writePairingCarryPIN("");
      $("pairSubmit").textContent = "Paired";
      window.location.reload();
      return;
    }
    showPairingError(pairingErrorText(response.status, body));
    state.pairingLinkPIN = "";
    // The note under the button came from the state at load; the answer to a
    // try is newer news about whether a PIN is open.
    if (response.status === 409 || (response.status === 403 && body?.remaining === 0)) {
      $("pairPin").value = "";
      $("pairWaiting").textContent = "No PIN is open yet.";
    } else if (response.status === 403 && Number(body?.remaining) > 0) {
      $("pairWaiting").textContent = "A PIN is open on the host.";
    }
  } catch (error) {
    showPairingError(`Could not reach the agent (${error?.message || "request failed"}). Check the connection and try again.`);
  } finally {
    state.pairingSubmitting = false;
    if (!paired) {
      setPairingBusy(false);
    }
  }
}

// pairingErrorText words the pairing route's answer. host names a peer being
// paired through this agent, whose own answers the relay passes through.
function pairingErrorText(status, body, host = "") {
  const remaining = Number(body?.remaining);
  if (status === 403 && body && "remaining" in body && Number.isFinite(remaining)) {
    if (remaining > 0) {
      return `Wrong PIN. ${remaining} ${remaining === 1 ? "try" : "tries"} left before this PIN closes.`;
    }
    return `Wrong PIN. This PIN is now closed; get a new one on ${host || "the host"}.`;
  }
  if (status === 409 && /too many paired/i.test(String(body?.error || ""))) {
    return host
      ? `${host} has as many paired devices as it allows. Remove one there first.`
      : "This agent has as many paired devices as it allows. Remove one from a paired dashboard first.";
  }
  if (status === 409) {
    return `No PIN is open on ${host || "the host"}, or it expired. Get a new one and try again.`;
  }
  if (status === 429) {
    return "Too many tries at once. Wait a second and try again.";
  }
  return String(body?.error || "").trim() || `Pairing failed (HTTP ${status}).`;
}

function showPairingError(message) {
  const error = $("pairError");
  error.textContent = message;
  error.hidden = !message;
  $("pairPin").setAttribute("aria-invalid", message ? "true" : "false");
}

function setPairingBusy(busy) {
  $("pairSubmit").disabled = busy;
  $("pairSubmit").textContent = busy ? "Pairing…" : "Pair";
  $("pairForm").setAttribute("aria-busy", busy ? "true" : "false");
}

// guessDeviceName prefills the name field so the paired-devices list says
// which device is which; the owner can change it before pairing.
function guessDeviceName() {
  const ua = String(window.navigator?.userAgent || "");
  const touch = Number(window.navigator?.maxTouchPoints || 0) > 1;
  let device = "";
  if (/iPhone/.test(ua)) device = "iPhone";
  else if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touch)) device = "iPad";
  else if (/Android/.test(ua)) device = "Android";
  else if (/Macintosh/.test(ua)) device = "Mac";
  else if (/Windows/.test(ua)) device = "Windows";
  else if (/CrOS/.test(ua)) device = "Chromebook";
  else if (/Linux|X11/.test(ua)) device = "Linux";
  let app = "";
  if (isStandaloneDisplay()) app = "app";
  else if (/Edg\//.test(ua)) app = "Edge";
  else if (/Firefox\//.test(ua)) app = "Firefox";
  else if (/Chrome\//.test(ua)) app = "Chrome";
  else if (/Safari\//.test(ua)) app = "Safari";
  return [device, app].filter(Boolean).join(" ");
}

function isStandaloneDisplay() {
  if (window.navigator?.standalone === true) {
    return true;
  }
  return typeof window.matchMedia === "function" && Boolean(window.matchMedia("(display-mode: standalone)")?.matches);
}

async function fetchPairedDevices() {
  if (state.pairedDevicesInFlight) {
    return;
  }
  state.pairedDevicesInFlight = true;
  try {
    const response = await fetchWithTimeout("/api/pair/devices", { cache: "no-store" }, auxiliaryTimeoutMS);
    if (!response.ok) {
      return;
    }
    const body = await response.json();
    state.pairedDevices = Array.isArray(body?.devices) ? body.devices : [];
    renderPairingPanel();
  } catch {
  } finally {
    state.pairedDevicesInFlight = false;
  }
}

// renderPairingPanel draws "Paired devices" on the Status page. It lists
// the devices paired with the agent that served this app, so it hides while a
// peer is being viewed: that peer keeps its own list.
function renderPairingPanel() {
  const panel = $("pairingPanel");
  const show = pairingRequired() && state.pairing?.paired === true && !state.hostID;
  panel.hidden = !show;
  if (!show) {
    return;
  }
  const devices = state.pairedDevices;
  $("pairingSummary").textContent = devices.length === 1 ? "1 device" : `${devices.length} devices`;
  const list = $("pairedList");
  list.textContent = "";
  list.append(...devices.map(pairedDeviceRow));
  const pinBox = $("pairingWindowBox");
  const pinWindow = state.pairingWindow;
  const expiresMS = pinWindow ? Date.parse(pinWindow.expires_at) : NaN;
  if (pinWindow && Number.isFinite(expiresMS) && expiresMS > Date.now()) {
    pinBox.hidden = false;
    $("pairingWindowPin").textContent = pinWindow.pin_display || pinWindow.pin || "--";
    const until = formatClockTime(expiresMS);
    // A code that opens the host's .local name comes with the LAN address
    // the name answered with, for a device that cannot look the name up.
    const address = typeof pinWindow.address === "string" ? pinWindow.address.replace(/\/$/, "") : "";
    $("pairingWindowNote").textContent = renderPairingQR($("pairingWindowQr"), pinWindow.qr)
      ? `For one device, until ${until}. Scan the code with that device's camera, or enter the PIN on its pairing screen.${address ? ` If the code does not open on that device, go to ${address} there.` : ""}`
      : `For one device, until ${until}. Enter it on that device's pairing screen.`;
    $("pairAnotherBtn").textContent = "New PIN";
  } else {
    state.pairingWindow = null;
    pinBox.hidden = true;
    $("pairAnotherBtn").textContent = "Pair another device";
  }
  // A paired browser tab on iPhone or iPad: its Home Screen app is a device of
  // its own, and this is how it gets a PIN without a trip to the host.
  const appHint = $("pairingAppHint");
  appHint.hidden = !isAppleMobileBrowserTab();
  if (!appHint.hidden) {
    appHint.textContent = `An app on the Home Screen keeps its own pairing, apart from ${appleMobileBrowserName()}'s. To add one: choose Pair another device, then Share, Add to Home Screen, open the app and pair it with the PIN.`;
  }
}

// renderPairingQR draws the agent's QR code (one string per module row, "1"
// for dark) as a single SVG path on white, with a four-module quiet zone. It
// hides the box and returns false for anything that is not a square of rows.
function renderPairingQR(box, rows) {
  box.textContent = "";
  const size = Array.isArray(rows) ? rows.length : 0;
  if (size < 21 || !rows.every((row) => typeof row === "string" && row.length === size && /^[01]+$/.test(row))) {
    box.hidden = true;
    return false;
  }
  const quiet = 4;
  let path = "";
  rows.forEach((row, y) => {
    for (let x = 0; x < size; x += 1) {
      if (row[x] !== "1") {
        continue;
      }
      let end = x;
      while (end < size && row[end] === "1") {
        end += 1;
      }
      path += `M${x + quiet} ${y + quiet}h${end - x}v1h${x - end}z`;
      x = end;
    }
  });
  const side = size + quiet * 2;
  const svg = document.createElementNS(SVG_ICON_NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${side} ${side}`);
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "QR code that opens this dashboard with the PIN filled in");
  svg.setAttribute("shape-rendering", "crispEdges");
  const ground = document.createElementNS(SVG_ICON_NS, "rect");
  ground.setAttribute("width", String(side));
  ground.setAttribute("height", String(side));
  ground.setAttribute("fill", "#fff");
  const modules = document.createElementNS(SVG_ICON_NS, "path");
  modules.setAttribute("d", path);
  modules.setAttribute("fill", "#000");
  svg.append(ground, modules);
  box.append(svg);
  box.hidden = false;
  return true;
}

function pairedDeviceRow(device) {
  const row = document.createElement("div");
  row.className = "paired-row";
  const text = document.createElement("div");
  text.className = "paired-text";
  const title = document.createElement("div");
  title.className = "paired-title";
  const name = document.createElement("span");
  name.className = "paired-name";
  name.textContent = String(device?.name || "").trim() || "Unnamed device";
  title.append(name);
  if (device?.current) {
    const tag = document.createElement("span");
    tag.className = "paired-current";
    tag.textContent = "this device";
    title.append(tag);
  }
  const meta = document.createElement("span");
  meta.className = "paired-meta";
  const parts = [pairedKindLabels[device?.kind] || String(device?.kind || "")];
  const created = Date.parse(device?.created);
  if (Number.isFinite(created)) {
    parts.push(`paired ${formatCalendarDate(created)}`);
  }
  const seen = Date.parse(device?.last_seen);
  if (Number.isFinite(seen)) {
    parts.push(`seen ${formatSampleAge(seen)} ago`);
  }
  meta.textContent = parts.filter(Boolean).join(" · ");
  text.append(title, meta);
  const button = document.createElement("button");
  button.type = "button";
  button.className = "paired-remove";
  const armed = state.pairingArmedID === device?.id;
  button.classList.toggle("armed", armed);
  const verb = device?.current ? "Unpair" : "Remove";
  button.textContent = armed ? "Confirm" : verb;
  button.setAttribute("aria-label", armed ? `Confirm: ${verb.toLowerCase()} ${name.textContent}` : `${verb} ${name.textContent}`);
  button.addEventListener("click", () => removePairedDevice(device));
  row.append(text, button);
  return row;
}

// removePairedDevice takes two taps: the first arms the button for a few
// seconds, the second removes. A kiosk has no good place for a blocking
// confirm dialog, and a stray tap must not unpair a device.
async function removePairedDevice(device) {
  const id = String(device?.id || "");
  if (!id) {
    return;
  }
  if (state.pairingArmedID !== id) {
    state.pairingArmedID = id;
    clearDashboardTimeout("pairingArmTimer");
    state.pairingArmTimer = setTimeout(() => {
      state.pairingArmTimer = null;
      state.pairingArmedID = "";
      renderPairingPanel();
    }, pairingArmMS);
    renderPairingPanel();
    return;
  }
  clearDashboardTimeout("pairingArmTimer");
  state.pairingArmedID = "";
  showPairingPanelError("");
  try {
    const response = await fetchWithTimeout(`/api/pair/devices/${encodeURIComponent(id)}`, { method: "DELETE" }, auxiliaryTimeoutMS);
    if (!response.ok) {
      let body = null;
      try {
        body = await response.json();
      } catch {
      }
      throw new Error(String(body?.error || "").trim() || `HTTP ${response.status}`);
    }
    if (device.current) {
      // This device is no longer paired; the reload lands on the pairing screen.
      window.location.reload();
      return;
    }
    state.pairedDevices = state.pairedDevices.filter((entry) => entry?.id !== id);
    renderPairingPanel();
    fetchPairedDevices();
  } catch (error) {
    showPairingPanelError(`Could not remove ${String(device?.name || "the device")}: ${error?.message || "request failed"}`);
    renderPairingPanel();
  }
}

async function openPairingWindow() {
  const button = $("pairAnotherBtn");
  if (button.disabled) {
    return;
  }
  button.disabled = true;
  showPairingPanelError("");
  try {
    const response = await fetchWithTimeout("/api/pair/window", { method: "POST", headers: { "Content-Type": "application/json" }, body: "" }, auxiliaryTimeoutMS);
    let body = null;
    try {
      body = await response.json();
    } catch {
    }
    if (!response.ok) {
      throw new Error(String(body?.error || "").trim() || `HTTP ${response.status}`);
    }
    state.pairingWindow = body;
    if (isAppleMobileBrowserTab() && /^\d{6}$/.test(String(body?.pin || ""))) {
      // For the Home Screen app made from this tab next, if iOS copies cookies.
      writePairingCarryPIN(body.pin);
    }
    renderPairingPanel();
  } catch (error) {
    showPairingPanelError(`Could not open a pairing PIN: ${error?.message || "request failed"}`);
  } finally {
    button.disabled = false;
  }
}

function showPairingPanelError(message) {
  const error = $("pairingPanelError");
  error.textContent = message;
  error.hidden = !message;
}

function formatClockTime(timestampMS) {
  const date = new Date(timestampMS);
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function formatCalendarDate(timestampMS) {
  const date = new Date(timestampMS);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()}`;
}

// ---- Host alerts panel ----
//
// "Host alerts" on the Status page belongs to the agent that served this
// app, like "Paired devices": it hides while a peer is viewed and for a view
// only browser. It is fetched when the pairing state lands and after each
// action here, never on a timer.

async function fetchAlertsStatus() {
  if (state.hostID || state.alertsStatusInFlight) {
    return;
  }
  state.alertsStatusInFlight = true;
  try {
    const response = await fetchWithTimeout("/api/alerts", { cache: "no-store" }, auxiliaryTimeoutMS);
    if (!response.ok) {
      // 404: an agent older than host alerts. 401: not paired yet.
      return;
    }
    const body = await response.json();
    state.alertsStatus = body && typeof body === "object" ? body : null;
    if (state.alertsStatus?.targets?.web_push && webPushSupported()) {
      state.notifySubscribed = Boolean(await currentPushSubscription());
    }
  } catch {
  } finally {
    state.alertsStatusInFlight = false;
    renderNotifyPanel();
  }
}

function webPushSupported() {
  return (
    window.isSecureContext === true &&
    Boolean(window.navigator?.serviceWorker) &&
    typeof window.PushManager === "function" &&
    typeof window.Notification === "function"
  );
}

async function currentPushSubscription() {
  try {
    const registration = await window.navigator.serviceWorker.getRegistration();
    return registration ? await registration.pushManager.getSubscription() : null;
  } catch {
    return null;
  }
}

function renderNotifyPanel() {
  const panel = $("notifyPanel");
  const status = state.alertsStatus;
  const show = status?.enabled === true && !state.hostID && !state.pairingViewOnly;
  panel.hidden = !show;
  if (!show) {
    return;
  }
  const rules = Array.isArray(status.rules) ? status.rules : [];
  const alerts = Array.isArray(status.alerts) ? status.alerts : [];
  const firing = alerts.filter((alert) => alert?.state === "firing" || alert?.state === "releasing").length;
  $("notifySummary").textContent = firing > 0 ? `${firing} firing` : rules.length === 1 ? "1 rule" : `${rules.length} rules`;
  const targets = [];
  const push = status.targets?.web_push;
  for (const [name, target] of [["ntfy", status.targets?.ntfy], ["webhook", status.targets?.webhook]]) {
    if (target) {
      targets.push(target.host ? `${name} (${target.host})` : name);
    }
  }
  if (push) {
    const count = Number(push.subscriptions) || 0;
    targets.push(count === 1 ? "1 device" : `${count} devices`);
  }
  $("notifyTargets").textContent = targets.length > 0 ? `Notifies ${targets.join(", ")}.` : "No notification target: alerts show on this page only.";
  const pushBtn = $("notifyPushBtn");
  pushBtn.hidden = !(push && push.public_key && webPushSupported());
  pushBtn.textContent = state.notifySubscribed ? "Stop notifying this device" : "Notify this device";
  pushBtn.disabled = state.notifyBusy;
  const testBtn = $("notifyTestBtn");
  testBtn.hidden = targets.length === 0;
  testBtn.disabled = state.notifyBusy;
  const note = $("notifyMessage");
  note.hidden = !state.notifyMessage;
  note.textContent = state.notifyMessage;
}

function base64URLBytes(text) {
  const base64 = String(text || "").replace(/-/g, "+").replace(/_/g, "/");
  const binary = window.atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function postAlertsJSON(path, body) {
  return fetchWithTimeout(
    path,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: body === undefined ? "" : JSON.stringify(body) },
    auxiliaryTimeoutMS,
  );
}

async function alertsResponseError(response) {
  const body = await response.json().catch(() => ({}));
  return nonEmptyText(body?.error) || `HTTP ${response.status}`;
}

// toggleNotifyDevice subscribes this browser to the agent's Web Push, or
// stops it. The permission prompt comes first, inside the tap, because
// Safari shows it only in direct answer to one.
async function toggleNotifyDevice() {
  if (openViewOnlyPairing() || state.notifyBusy || !webPushSupported()) {
    return;
  }
  const subscribing = !state.notifySubscribed;
  const permission = subscribing ? window.Notification.requestPermission() : null;
  state.notifyBusy = true;
  state.notifyMessage = "";
  renderNotifyPanel();
  try {
    const registration = await window.navigator.serviceWorker.getRegistration();
    if (!registration) {
      throw new Error("the service worker is not running; reload the app");
    }
    if (!subscribing) {
      const existing = await registration.pushManager.getSubscription();
      if (existing) {
        const endpoint = existing.endpoint;
        await existing.unsubscribe().catch(() => false);
        const response = await postAlertsJSON("/api/alerts/push/unsubscribe", { endpoint });
        if (!response.ok) {
          throw new Error(await alertsResponseError(response));
        }
      }
      state.notifySubscribed = false;
      state.notifyMessage = "This device no longer gets alert notifications.";
      return;
    }
    if ((await permission) !== "granted") {
      state.notifyMessage = "Notifications are blocked for this dashboard in the browser's settings.";
      return;
    }
    const key = state.alertsStatus?.targets?.web_push?.public_key;
    const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64URLBytes(key) });
    const json = subscription.toJSON();
    const response = await postAlertsJSON("/api/alerts/push/subscribe", {
      endpoint: json.endpoint,
      expirationTime: json.expirationTime ?? null,
      keys: { p256dh: json.keys?.p256dh || "", auth: json.keys?.auth || "" },
    });
    if (!response.ok) {
      const message = await alertsResponseError(response);
      await subscription.unsubscribe().catch(() => false);
      throw new Error(message);
    }
    state.notifySubscribed = true;
    state.notifyMessage = "This device gets alert notifications now.";
  } catch (error) {
    state.notifyMessage = `Notifications: ${error?.message || "request failed"}`;
  } finally {
    state.notifyBusy = false;
    renderNotifyPanel();
    fetchAlertsStatus();
  }
}

async function sendAlertTest() {
  if (openViewOnlyPairing() || state.notifyBusy) {
    return;
  }
  state.notifyBusy = true;
  state.notifyMessage = "";
  renderNotifyPanel();
  try {
    const response = await postAlertsJSON("/api/alerts/test");
    state.notifyMessage = response.status === 202 ? "Test notification sent." : `Test not sent: ${await alertsResponseError(response)}`;
  } catch (error) {
    state.notifyMessage = `Test not sent: ${error?.message || "request failed"}`;
  } finally {
    state.notifyBusy = false;
    renderNotifyPanel();
    fetchAlertsStatus();
  }
}
