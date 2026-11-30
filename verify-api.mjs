#!/usr/bin/env node

const defaultBaseURL = process.env.SYSMON_VERIFY_BASE_URL || "http://127.0.0.1:19099";
const args = process.argv.slice(2);
const sampleMode = args.includes("--sample");
const settingsRoundTrip = args.includes("--settings-roundtrip");
const clientCheckRoundTrip = args.includes("--client-check-roundtrip");
// --agent-budget[=cores]: in live mode, fail when the agent's own CPU cost
// (processes.agent.cpu_cores, agent_cost.go) is over budget. Every
// /api/metrics fetch counts as demand, so the slow lane - the expensive half -
// runs while this measures, the condition the 2026-09-10 regression needed.
// SYSMON_AGENT_CPU_BUDGET_CORES overrides the default.
const agentBudgetArg = args.find((arg) => arg === "--agent-budget" || arg.startsWith("--agent-budget="));
const agentBudgetCores = agentBudgetArg ? parseAgentBudget(agentBudgetArg) : null;
const baseURL = normalizeBaseURL(args.find((arg) => !arg.startsWith("--")) || defaultBaseURL);
const timeoutMS = 5000;
// A host that requires pairing answers its API only to a paired device, or to
// a read from its own loopback. SYSMON_TOKEN, a token from
// `sysmon-agent -pair-token <name>`, is sent as a bearer token when set.
const pairingToken = String(process.env.SYSMON_TOKEN || "").trim();
const authHeaders = pairingToken ? { Authorization: `Bearer ${pairingToken}` } : {};
const dashboardBuild = "sysmon-static-v186";
const deviceUserAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";
const roundTripSettings = {
  dim: true,
  shift: true,
  refresh_ms: 2000,
  panel: "gpu",
  update_check_enabled: false,
  thresholds: {
    cpu_warn: 80,
    memory_warn: 75,
    disk_warn: 85,
    gpu_warn: 80,
    temp_warn_c: 75,
  },
};
const clientCheckPayload = {
  dashboard_build: dashboardBuild,
  interaction: "status_strip_tap",
  viewport_width: 390,
  viewport_height: 844,
  screen_width: 390,
  screen_height: 844,
  device_pixel_ratio: 3,
  touch_points: 5,
  display_mode: "standalone",
  standalone: true,
  visibility: "visible",
  orientation: "portrait-primary",
};

if (sampleMode) {
  validateHealth({ status: "ok" });
  validatePairState(samplePairState("required"));
  validatePairState(samplePairState("off"));
  validateReadiness(sampleReadiness());
  validateStatus(sampleStatus());
  validateMetrics(sampleMetrics());
  validateSettings(sampleSettings());
  validateClientCheck(sampleClientCheck(false));
  validateClientCheckHistory(sampleClientCheckHistory(false));
  validateQuota(sampleQuotaUnconfigured());
  validateQuota(sampleQuotaConfigured());
  validateCodexUsage(sampleCodexUsageUnconfigured());
  validateCodexUsage(sampleCodexUsageConfigured());
  validateCodexUsage({ ...sampleCodexUsageConfigured(), source: "live" });
  validateGeminiUsage(sampleGeminiUsageUnconfigured());
  validateGeminiUsage(sampleGeminiUsageConfigured());
  validateGeminiUsage({ ...sampleGeminiUsageConfigured(), source: "snapshot" });
  validateGeminiUsage({ ...sampleGeminiUsageConfigured(), source: "live" });
  validateHistory(sampleHistory());
  if (settingsRoundTrip) {
    validateSettings(roundTripSampleSettings(), roundTripSettings);
    validateStatus(sampleStatus(roundTripSampleSettings()), roundTripSettings);
  }
  if (clientCheckRoundTrip) {
    validateClientCheck(sampleClientCheck(true), clientCheckPayload);
    validateDeviceClientCheck(sampleClientCheck(true), clientCheckPayload);
    validateClientCheckHistory(sampleClientCheckHistory(true), clientCheckPayload);
  }
  console.log("ok: API schema sample validation passed");
} else {
  const health = await fetchJSON("/healthz");
  validateHealth(health);

  const pairState = await fetchJSON("/api/pair/state");
  validatePairState(pairState);
  const paired = pairState.pairing !== "required" || pairState.paired;
  if (pairingToken && !pairState.paired) {
    throw new Error(`${baseURL} does not accept SYSMON_TOKEN: no paired device there has that token`);
  }
  if (!paired && !pairState.local) {
    throw new Error(`${baseURL} requires pairing: set SYSMON_TOKEN to a token from \`sysmon-agent -pair-token verify\`, run on that host`);
  }

  const readiness = await fetchJSON("/readyz");
  validateReadiness(readiness);

  const status = await fetchJSON("/api/status");
  validateStatus(status);

  const metrics = await fetchJSON("/api/metrics");
  validateMetrics(metrics);

  const settings = await fetchJSON("/api/settings");
  validateSettings(settings);

  const clientCheck = await fetchJSON("/api/client-check");
  validateClientCheck(clientCheck);

  const clientCheckHistory = await fetchJSON("/api/client-checks");
  validateClientCheckHistory(clientCheckHistory);

  const quota = await fetchJSON("/api/quota");
  validateQuota(quota);

  const codexUsage = await fetchJSON("/api/codex-usage");
  validateCodexUsage(codexUsage);

  const geminiUsage = await fetchJSON("/api/gemini-usage");
  validateGeminiUsage(geminiUsage);

  const history = await fetchJSON("/api/history");
  validateHistory(history);

  if (agentBudgetCores !== null) {
    await assertAgentCostWithinBudget(agentBudgetCores);
  }

  const writes = [settingsRoundTrip && "settings", clientCheckRoundTrip && "client-check"].filter(Boolean);
  if (!paired && writes.length > 0) {
    console.log(`skip: ${writes.join(" and ")} round trip: ${baseURL} requires pairing and lets this machine only read; set SYSMON_TOKEN to run it`);
  }

  if (settingsRoundTrip && paired) {
    await assertSettingsRejectsMissingOrigin();

    const updatedSettings = await fetchJSON("/api/settings", {
      method: "POST",
      headers: browserPostHeaders(),
      body: JSON.stringify(roundTripSettings),
    });
    validateSettings(updatedSettings, roundTripSettings);

    const readbackSettings = await fetchJSON("/api/settings");
    validateSettings(readbackSettings, roundTripSettings);

    const statusAfterSettings = await fetchJSON("/api/status");
    validateStatus(statusAfterSettings, roundTripSettings);
  }

  if (clientCheckRoundTrip && paired) {
    await assertClientCheckRejectsMissingOrigin();

    const recordedClientCheck = await fetchJSON("/api/client-check", {
      method: "POST",
      headers: browserPostHeaders(),
      body: JSON.stringify(clientCheckPayload),
    });
    validateClientCheck(recordedClientCheck, clientCheckPayload);

    const readbackClientCheck = await fetchJSON("/api/client-check");
    validateClientCheck(readbackClientCheck, clientCheckPayload);

    const readbackClientCheckHistory = await fetchJSON("/api/client-checks");
    validateClientCheckHistory(readbackClientCheckHistory, clientCheckPayload);

    const statusAfterClientCheck = await fetchJSON("/api/status");
    validateStatus(statusAfterClientCheck);
    validateClientCheck(statusAfterClientCheck.client_check, clientCheckPayload);
    validateDeviceClientCheck(statusAfterClientCheck.device_client_check, clientCheckPayload);
  }

  console.log(`ok: API schema validation passed for ${baseURL}`);
}

function normalizeBaseURL(value) {
  return String(value || "").replace(/\/+$/, "");
}

async function fetchJSON(path, options = {}) {
  if (!("fetch" in globalThis)) {
    throw new Error("Node fetch API is unavailable; use Node 18 or newer");
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMS);
  try {
    const response = await fetch(`${baseURL}${path}`, {
      cache: "no-store",
      ...options,
      headers: { ...authHeaders, ...(options.headers || {}) },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`${path} returned HTTP ${response.status}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchStatus(path, options = {}) {
  if (!("fetch" in globalThis)) {
    throw new Error("Node fetch API is unavailable; use Node 18 or newer");
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMS);
  try {
    const response = await fetch(`${baseURL}${path}`, {
      cache: "no-store",
      ...options,
      headers: { ...authHeaders, ...(options.headers || {}) },
      signal: controller.signal,
    });
    return response.status;
  } finally {
    clearTimeout(timeout);
  }
}

function browserPostHeaders() {
  return {
    "Content-Type": "application/json",
    "Origin": baseURL,
    "User-Agent": deviceUserAgent,
  };
}

async function assertClientCheckRejectsMissingOrigin() {
  const status = await fetchStatus("/api/client-check", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(clientCheckPayload),
  });
  assert(status === 403, `client-check without Origin returned HTTP ${status}, want 403`);
}

async function assertSettingsRejectsMissingOrigin() {
  const status = await fetchStatus("/api/settings", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(roundTripSettings),
  });
  assert(status === 403, `settings without Origin returned HTTP ${status}, want 403`);
}

function parseAgentBudget(arg) {
  const raw = process.env.SYSMON_AGENT_CPU_BUDGET_CORES || (arg.includes("=") ? arg.slice(arg.indexOf("=") + 1) : "0.5");
  const cores = Number(raw);
  if (!Number.isFinite(cores) || cores <= 0) {
    console.error(`agent CPU budget must be a positive number of cores, got ${JSON.stringify(raw)}`);
    process.exit(2);
  }
  return cores;
}

// assertAgentCostWithinBudget takes the median of three readings two seconds
// apart (a pass in which a long-lived child exits charges its whole lifetime
// at once, so one reading can spike) and compares it with the budget.
async function assertAgentCostWithinBudget(budget) {
  const readings = [];
  const deadline = Date.now() + 30000;
  while (readings.length < 3 && Date.now() < deadline) {
    const metrics = await fetchJSON("/api/metrics");
    const agent = metrics?.processes?.agent;
    if (agent?.available && agent.cpu_cores?.available) {
      readings.push({ cores: agent.cpu_cores.value, members: agent.members || [] });
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  assert(readings.length > 0, "processes.agent.cpu_cores never became available; is the agent older than agent_cost.go?");
  const sorted = [...readings].sort((a, b) => a.cores - b.cores);
  const median = sorted[Math.floor(sorted.length / 2)];
  const names = median.members.map((member) => `${member.name}${member.count > 1 ? ` x${member.count}` : ""}`).join(", ");
  assert(
    median.cores <= budget,
    `agent costs ${median.cores.toFixed(3)} cores (median of ${readings.length}), over the ${budget}-core budget; its processes: ${names || "unknown"}`,
  );
  console.log(`ok: agent cost ${median.cores.toFixed(3)} cores, median of ${readings.length} (budget ${budget})`);
}

// validateHistory checks GET /api/history (history.go): oldest-first 5 s
// buckets on the host clock, each field a number or an explicit null gap.
function validateHistory(history) {
  assertObject(history, "history");
  assertInteger(history.step_seconds, "history.step_seconds", { min: 1 });
  assertInteger(history.retention_seconds, "history.retention_seconds", { min: history.step_seconds });
  assert(Array.isArray(history.points), "history.points must be an array");
  let previous = -Infinity;
  history.points.forEach((point, index) => {
    const name = `history.points[${index}]`;
    assertObject(point, name);
    assertInteger(point.t, `${name}.t`, { min: 0 });
    assert(point.t % (history.step_seconds * 1000) === 0, `${name}.t is not on a bucket boundary`);
    assert(point.t > previous, `${name}.t is not after the previous point`);
    previous = point.t;
    for (const key of ["cpu", "mem", "gpu", "net_rx", "net_tx", "disk"]) {
      assert(key in point, `${name}.${key} must be present (null for a gap)`);
      const value = point[key];
      assert(value === null || (typeof value === "number" && Number.isFinite(value) && value >= 0), `${name}.${key} must be null or a non-negative number`);
    }
    for (const key of ["cpu", "mem", "gpu"]) {
      assert(point[key] === null || point[key] <= 100, `${name}.${key} must be 0-100`);
    }
  });
}

function sampleHistory() {
  const now = Date.now();
  const bucket = now - (now % 5000);
  return {
    step_seconds: 5,
    retention_seconds: 900,
    points: [
      { t: bucket - 5000, cpu: 12.5, mem: 40.1, gpu: null, net_rx: null, net_tx: null, disk: null },
      { t: bucket, cpu: 95, mem: 40.2, gpu: 31, net_rx: 2048, net_tx: 512, disk: 4_194_304 },
    ],
  };
}

function validateHealth(health) {
  assertObject(health, "health");
  assert(health.status === "ok", "health.status must be ok");
}

function validatePairState(state) {
  assertObject(state, "pair state");
  assert(["off", "required"].includes(state.pairing), `pair state.pairing must be off or required, got ${state.pairing}`);
  for (const key of ["paired", "local", "secure", "window_open"]) {
    assert(typeof state[key] === "boolean", `pair state.${key} must be a boolean`);
  }
  assert(state.pairing === "required" || state.paired, "pair state.paired must be true when pairing is off");
  assert(state.dashboard_build === dashboardBuild, `pair state.dashboard_build must be ${dashboardBuild}`);
  assert(!("hostname" in state), "pair state must not name the host");
}

function validateReadiness(readiness) {
  assertObject(readiness, "readiness");
  assert(readiness.status === "ok", "readiness.status must be ok");
  assert(readiness.metrics === true, "readiness.metrics must be true");
  assertNonEmptyString(readiness.hostname, "readiness.hostname");
  assertTimestamp(readiness.timestamp, "readiness.timestamp", { allowStale: false });
  validateCollectionErrors(readiness.collection_errors, "readiness.collection_errors");
}

function validateStatus(status, expectedSettings = {}) {
  assertObject(status, "status");
  assert(status.status === "ok", "status.status must be ok");
  assert(status.dashboard_build === dashboardBuild, `status.dashboard_build = ${status.dashboard_build}, want ${dashboardBuild}`);
  assertTimestamp(status.started_at, "status.started_at", { allowStale: true });
  assertInteger(status.uptime_seconds, "status.uptime_seconds", { min: 0 });
  assertNonEmptyString(status.os, "status.os");
  assertNonEmptyString(status.arch, "status.arch");
  assert(typeof status.settings_persisted === "boolean", "status.settings_persisted must be boolean");
  assertArrayIncludes(status.refresh_options_ms, [250, 500, 1000, 2000], "status.refresh_options_ms");
  assertArrayIncludes(status.panel_options, ["all", "performance", "storage", "network", "sensors", "gpu"], "status.panel_options");
  validateSettings(status.settings, expectedSettings);
  assertNonEmptyString(status.version, "status.version");
  validateUpdateBlock(status.update);
  assert(typeof status.update_check_supported === "boolean", "status.update_check_supported must be boolean");
  // The command to run on the host, given only where the dashboard cannot
  // update it (Linux before -update-setup).
  if (status.update_command !== undefined) {
    assertNonEmptyString(status.update_command, "status.update_command");
    assert(!status.update_check_supported, "status.update_command is only for a host without dashboard updates");
  }
  validateClientCheck(status.client_check);
  validateClientCheck(status.device_client_check);
}

function validateUpdateBlock(update) {
  assertObject(update, "status.update");
  assert(typeof update.available === "boolean", "status.update.available must be boolean");
  if (update.available) {
    assertNonEmptyString(update.latest_version, "status.update.latest_version");
  }
  if (update.checked_at !== undefined && update.checked_at !== null) {
    assertTimestamp(update.checked_at, "status.update.checked_at", { allowStale: true });
  }
  // The Linux root updater's last result.
  if (update.last_apply !== undefined) {
    assertObject(update.last_apply, "status.update.last_apply");
    assert(typeof update.last_apply.ok === "boolean", "status.update.last_apply.ok must be boolean");
    assertTimestamp(update.last_apply.finished_at, "status.update.last_apply.finished_at", { allowStale: true });
    if (!update.last_apply.ok) {
      assertNonEmptyString(update.last_apply.error, "status.update.last_apply.error");
    }
  }
}

function validateMetrics(metrics) {
  assertObject(metrics, "metrics");
  assertNonEmptyString(metrics.hostname, "metrics.hostname");
  assertNonEmptyString(metrics.os, "metrics.os");
  assertNonEmptyString(metrics.arch, "metrics.arch");
  assertTimestamp(metrics.timestamp, "metrics.timestamp", { allowStale: false });
  assertInteger(metrics.collection_duration_ms, "metrics.collection_duration_ms", { min: 0 });
  validateNumberMetric(metrics.cpu_percent, "metrics.cpu_percent", { unit: "%", allowUnavailable: false, min: 0, max: 100 });
  validateCPUCores(metrics.cpu_cores);
  validateCapacityMetric(metrics.memory, "metrics.memory", { allowUnavailable: false });
  // Commit charge (Windows) and pressure stall information (Linux); each OS
  // reports the other's as unavailable (pressure.go).
  if (metrics.memory_commit !== undefined) {
    validateCapacityMetric(metrics.memory_commit, "metrics.memory_commit", { allowUnavailable: true });
  }
  if (metrics.pressure !== undefined) {
    assertObject(metrics.pressure, "metrics.pressure");
    assert(typeof metrics.pressure.available === "boolean", "metrics.pressure.available must be boolean");
    for (const key of ["cpu_some", "memory_some", "memory_full", "io_some", "io_full"]) {
      if (metrics.pressure[key] !== undefined) {
        validateProcessNumberMetric(metrics.pressure[key], `metrics.pressure.${key}`, "%", 0, 100);
      }
    }
  }

  assert(Array.isArray(metrics.disks) && metrics.disks.length > 0, "metrics.disks must include at least one item");
  metrics.disks.forEach((disk, index) => {
    assertObject(disk, `metrics.disks[${index}]`);
    assert(
      nonEmptyString(disk.name) || nonEmptyString(disk.mountpoint),
      `metrics.disks[${index}] must include name or mountpoint`,
    );
    validateCapacityMetric(disk.capacity, `metrics.disks[${index}].capacity`, { allowUnavailable: true });
  });

  validateNetwork(metrics.network);
  validateTemperatures(metrics.temperatures);
  validateGPU(metrics.gpu);
  validateStorage(metrics.storage);
  validateProcesses(metrics.processes);
  validateCollectionErrors(metrics.collection_errors);
  validateCollectionErrors(metrics.collection_notes, "metrics.collection_notes");
  if (metrics.gpu_guard !== undefined) {
    validateGPUGuard(metrics.gpu_guard);
  }
  if (metrics.network?.latency !== undefined) {
    validateNetworkLatency(metrics.network.latency);
  }
  if (metrics.docker !== undefined) {
    validateDocker(metrics.docker);
  }
  if (metrics.host_alerts !== undefined) {
    validateHostAlerts(metrics.host_alerts);
  }
}

// validateNetworkLatency checks the internet latency window (net_latency.go),
// present unless the agent runs with -latency-target off. It is unavailable
// only before the first probe; a failed probe is loss, not unavailability.
function validateNetworkLatency(latency) {
  const path = "metrics.network.latency";
  assertObject(latency, path);
  assert(typeof latency.available === "boolean", `${path}.available must be boolean`);
  assertNonEmptyString(latency.target, `${path}.target`);
  assert(latency.method === "tcp-connect", `${path}.method = ${latency.method}, want tcp-connect`);
  assertInteger(latency.interval_seconds, `${path}.interval_seconds`, { min: 1 });
  assertInteger(latency.window_seconds, `${path}.window_seconds`, { min: 1 });
  assertInteger(latency.probes, `${path}.probes`, { min: 0 });
  assertInteger(latency.failures, `${path}.failures`, { min: 0, max: latency.probes });
  for (const key of ["last_ms", "avg_ms", "min_ms", "max_ms"]) {
    validateNumberMetric(latency[key], `${path}.${key}`, { unit: "ms", allowUnavailable: true, min: 0 });
  }
  validateNumberMetric(latency.loss_percent, `${path}.loss_percent`, { unit: "%", allowUnavailable: true, min: 0, max: 100 });
  if (!latency.available) {
    assertNonEmptyString(latency.error, `${path}.error`);
    assert(latency.probes === 0, `${path} is unavailable with ${latency.probes} probes`);
    return;
  }
  assert(latency.probes > 0, `${path} is available with no probes`);
  assert(latency.loss_percent.available, `${path}.loss_percent must be available once probed`);
  assertTimestamp(latency.updated_at, `${path}.updated_at`, { allowStale: true });
  if (latency.min_ms.available && latency.max_ms.available) {
    assert(latency.min_ms.value <= latency.max_ms.value, `${path}.min_ms exceeds max_ms`);
  }
}

// validateDocker checks the container list (docker.go), present only when the
// agent runs with -docker. A set that cannot read Docker says why.
function validateDocker(docker) {
  const path = "metrics.docker";
  assertObject(docker, path);
  assert(typeof docker.available === "boolean", `${path}.available must be boolean`);
  assertInteger(docker.total, `${path}.total`, { min: 0 });
  assertInteger(docker.running, `${path}.running`, { min: 0, max: docker.total });
  if (!docker.available) {
    assertNonEmptyString(docker.error, `${path}.error`);
    return;
  }
  assertTimestamp(docker.updated_at, `${path}.updated_at`, { allowStale: true });
  const containers = docker.containers ?? [];
  assert(Array.isArray(containers), `${path}.containers must be an array`);
  assert(containers.length <= docker.total, `${path}.containers lists more than total`);
  containers.forEach((container, index) => {
    const row = `${path}.containers[${index}]`;
    assertObject(container, row);
    assertNonEmptyString(container.id, `${row}.id`);
    assertNonEmptyString(container.name, `${row}.name`);
    assertNonEmptyString(container.state, `${row}.state`);
    assert(typeof container.image === "string" && typeof container.status === "string", `${row}.image and .status must be strings`);
    if (container.health !== undefined) {
      assert(["healthy", "unhealthy", "starting"].includes(container.health), `${row}.health = ${container.health}`);
    }
    if (container.uptime_seconds !== undefined) {
      assertInteger(container.uptime_seconds, `${row}.uptime_seconds`, { min: 0 });
    }
    validateNumberMetric(container.cpu_percent, `${row}.cpu_percent`, { unit: "%", allowUnavailable: true, min: 0, max: 100 });
    validateCapacityMetric(container.memory, `${row}.memory`, { allowUnavailable: true });
  });
}

// validateHostAlerts checks what is firing on the agent's own alert rules
// (alerts.go HostAlertsSummary), present while host alerts are on.
function validateHostAlerts(summary) {
  const path = "metrics.host_alerts";
  assertObject(summary, path);
  assert(Array.isArray(summary.active), `${path}.active must be an array`);
  summary.active.forEach((alert, index) => {
    const at = `${path}.active[${index}]`;
    assertObject(alert, at);
    assertNonEmptyString(alert.rule, `${at}.rule`);
    assertNonEmptyString(alert.metric, `${at}.metric`);
    assert(["firing", "releasing"].includes(alert.state), `${at}.state = ${alert.state}, want firing or releasing`);
    assert(["above", "below"].includes(alert.direction), `${at}.direction = ${alert.direction}`);
    assert(typeof alert.known === "boolean", `${at}.known must be boolean`);
    assertFiniteNumber(alert.value, `${at}.value`);
    assertFiniteNumber(alert.threshold, `${at}.threshold`);
    assertNonEmptyString(alert.message, `${at}.message`);
  });
  assert(typeof summary.updated_at === "string", `${path}.updated_at must be a string`);
}

// validateGPUGuard checks the GPU guard's state (internal/gpuguard State),
// present when the agent runs with -gpu-guard warn or act.
function validateGPUGuard(guard) {
  const path = "metrics.gpu_guard";
  assertObject(guard, path);
  assert(["warn", "act"].includes(guard.mode), `${path}.mode = ${guard.mode}, want warn or act`);
  assert(["ok", "warn", "critical", "unknown"].includes(guard.level), `${path}.level = ${guard.level}`);
  assert(["hotspot", "core", "none"].includes(guard.source), `${path}.source = ${guard.source}`);
  assert(["none", "power_limited", "apps_stopped"].includes(guard.action), `${path}.action = ${guard.action}`);
  for (const [key, unit, max] of [["hotspot_celsius", "C", 150], ["core_celsius", "C", 150], ["delta_celsius", "C", 150], ["power_watts", "W", 2000]]) {
    if (guard[key]?.available) {
      validateNumberMetric(guard[key], `${path}.${key}`, { unit, allowUnavailable: true, min: key === "delta_celsius" ? -50 : 0, max });
    }
  }
  assertObject(guard.thresholds, `${path}.thresholds`);
  for (const key of ["warn_c", "critical_c", "delta_warn_c"]) {
    assert(typeof guard.thresholds[key] === "number" && guard.thresholds[key] > 0, `${path}.thresholds.${key} must be a positive number`);
  }
  assert(guard.thresholds.critical_c > guard.thresholds.warn_c, `${path}.thresholds.critical_c must be above warn_c`);
  if (guard.reasons !== undefined) {
    assert(Array.isArray(guard.reasons), `${path}.reasons must be an array`);
  }
  assertTimestamp(guard.updated_at, `${path}.updated_at`, { allowStale: false });
}

// validateCPUCores checks the optional per-core utilization set. It degrades as
// a whole (available:false on hosts/platforms that cannot read it), so an
// unavailable set is accepted; an available one must carry one busy percent per
// core with a consistent busy count and threshold.
function validateCPUCores(cores) {
  assertObject(cores, "metrics.cpu_cores");
  assert(typeof cores.available === "boolean", "metrics.cpu_cores.available must be boolean");
  if (!cores.available) {
    assertNonEmptyString(cores.error, "metrics.cpu_cores.error");
    return;
  }
  assert(Array.isArray(cores.cores) && cores.cores.length > 0, "metrics.cpu_cores.cores must be a non-empty array when available");
  assertInteger(cores.count, "metrics.cpu_cores.count", { min: 1 });
  assert(cores.count === cores.cores.length, `metrics.cpu_cores.count = ${cores.count}, want ${cores.cores.length}`);
  assert(typeof cores.busy_threshold === "number" && cores.busy_threshold > 0, "metrics.cpu_cores.busy_threshold must be a positive number");
  assertInteger(cores.busy, "metrics.cpu_cores.busy", { min: 0, max: cores.count });
  let busy = 0;
  cores.cores.forEach((percent, index) => {
    assert(typeof percent === "number" && percent >= 0 && percent <= 100, `metrics.cpu_cores.cores[${index}] must be 0-100`);
    if (percent >= cores.busy_threshold) {
      busy += 1;
    }
  });
  assert(busy === cores.busy, `metrics.cpu_cores.busy = ${cores.busy}, want ${busy} (cores at/above ${cores.busy_threshold}%)`);
}

function validateSettings(settings, expected = {}) {
  assertObject(settings, "settings");
  assert(typeof settings.dim === "boolean", "settings.dim must be boolean");
  assert(typeof settings.shift === "boolean", "settings.shift must be boolean");
  assert([250, 500, 1000, 2000].includes(settings.refresh_ms), "settings.refresh_ms must be one of 250, 500, 1000, 2000");
  assert(["all", "performance", "storage", "network", "sensors", "gpu"].includes(settings.panel), "settings.panel is invalid");
  assert(typeof settings.update_check_enabled === "boolean", "settings.update_check_enabled must be boolean");
  validateThresholds(settings.thresholds, expected.thresholds || {});
  assertTimestamp(settings.updated_at, "settings.updated_at", { allowStale: true });
  for (const [key, value] of Object.entries(expected)) {
    if (key === "thresholds") {
      continue;
    }
    // The settings update endpoint accepts partial updates; round-trip
    // expectations are written into the persisted settings only when the key
    // was actually included in the update payload. update_check_enabled here
    // is asserted only for the round-trip path.
    if (key === "update_check_enabled") {
      assert(settings.update_check_enabled === value, `settings.update_check_enabled = ${settings.update_check_enabled}, want ${value}`);
      continue;
    }
    assert(settings[key] === value, `settings.${key} = ${settings[key]}, want ${value}`);
  }
}

function validateThresholds(thresholds, expected = {}) {
  assertObject(thresholds, "settings.thresholds");
  for (const key of ["cpu_warn", "memory_warn", "disk_warn", "gpu_warn", "temp_warn_c"]) {
    assertInteger(thresholds[key], `settings.thresholds.${key}`, { min: 50, max: 90 });
    if (Object.prototype.hasOwnProperty.call(expected, key)) {
      assert(thresholds[key] === expected[key], `settings.thresholds.${key} = ${thresholds[key]}, want ${expected[key]}`);
    }
  }
}

function validateClientCheck(clientCheck, expected = {}) {
  assertObject(clientCheck, "clientCheck");
  assert(typeof clientCheck.seen === "boolean", "clientCheck.seen must be boolean");
  if (!clientCheck.seen) {
    assert(
      Object.keys(expected).length === 0,
      "clientCheck.seen must be true when expected metadata is provided",
    );
    return;
  }
  assertTimestamp(clientCheck.last_seen, "clientCheck.last_seen", { allowStale: true });
  if ("user_agent" in clientCheck) {
    assert(typeof clientCheck.user_agent === "string", "clientCheck.user_agent must be a string");
  }
  if ("dashboard_build" in clientCheck) {
    assert(typeof clientCheck.dashboard_build === "string", "clientCheck.dashboard_build must be a string");
    assert(clientCheck.dashboard_build.length <= 64, "clientCheck.dashboard_build is too long");
  }
  if ("interaction" in clientCheck) {
    assert(typeof clientCheck.interaction === "string", "clientCheck.interaction must be a string");
    assert(clientCheck.interaction.length <= 64, "clientCheck.interaction is too long");
  }
  assertInteger(clientCheck.viewport_width, "clientCheck.viewport_width", { min: 0 });
  assertInteger(clientCheck.viewport_height, "clientCheck.viewport_height", { min: 0 });
  assert(clientCheck.viewport_width <= 10000, "clientCheck.viewport_width out of range");
  assert(clientCheck.viewport_height <= 10000, "clientCheck.viewport_height out of range");
  if ("screen_width" in clientCheck) {
    assertInteger(clientCheck.screen_width, "clientCheck.screen_width", { min: 0 });
    assert(clientCheck.screen_width <= 10000, "clientCheck.screen_width out of range");
  }
  if ("screen_height" in clientCheck) {
    assertInteger(clientCheck.screen_height, "clientCheck.screen_height", { min: 0 });
    assert(clientCheck.screen_height <= 10000, "clientCheck.screen_height out of range");
  }
  assertFiniteNumber(clientCheck.device_pixel_ratio, "clientCheck.device_pixel_ratio");
  assert(clientCheck.device_pixel_ratio >= 0 && clientCheck.device_pixel_ratio <= 16, "clientCheck.device_pixel_ratio out of range");
  if ("touch_points" in clientCheck) {
    assertInteger(clientCheck.touch_points, "clientCheck.touch_points", { min: 0 });
    assert(clientCheck.touch_points <= 20, "clientCheck.touch_points out of range");
  }
  if ("display_mode" in clientCheck) {
    assert(typeof clientCheck.display_mode === "string", "clientCheck.display_mode must be a string");
    assert(clientCheck.display_mode.length <= 32, "clientCheck.display_mode is too long");
  }
  assert(typeof clientCheck.standalone === "boolean", "clientCheck.standalone must be boolean");
  if ("visibility" in clientCheck) {
    assert(typeof clientCheck.visibility === "string", "clientCheck.visibility must be a string");
  }
  if ("orientation" in clientCheck) {
    assert(typeof clientCheck.orientation === "string", "clientCheck.orientation must be a string");
  }
  for (const [key, value] of Object.entries(expected)) {
    assert(clientCheck[key] === value, `clientCheck.${key} = ${clientCheck[key]}, want ${value}`);
  }
}

function validateDeviceClientCheck(clientCheck, expected = {}) {
  validateClientCheck(clientCheck, expected);
  assert(clientCheck.seen === true, "device clientCheck must be seen");
  assert(clientCheck.viewport_width > 0, "device clientCheck.viewport_width must be positive");
  assert(clientCheck.viewport_height > 0, "device clientCheck.viewport_height must be positive");
  assert(typeof clientCheck.user_agent === "string", "device clientCheck.user_agent must be a string");
  assert(
    clientCheck.user_agent.includes("Mobile") ||
      clientCheck.user_agent.includes("Android") ||
      clientCheck.user_agent.includes("iPhone") ||
      clientCheck.user_agent.includes("iPad") ||
      clientCheck.user_agent.includes("iPod"),
    "device clientCheck.user_agent must identify a mobile device",
  );
}

function validateClientCheckHistory(history, expectedLatest = {}) {
  assertObject(history, "clientCheckHistory");
  assert(Array.isArray(history.checks), "clientCheckHistory.checks must be an array");
  assert(history.checks.length <= 16, "clientCheckHistory.checks has too many entries");
  let previousLastSeen = Number.POSITIVE_INFINITY;
  history.checks.forEach((check, index) => {
    validateClientCheck(check, index === 0 ? expectedLatest : {});
    assert(check.seen, `clientCheckHistory.checks[${index}].seen must be true`);
    const lastSeen = Date.parse(check.last_seen);
    assert(lastSeen <= previousLastSeen, "clientCheckHistory.checks must be newest first");
    previousLastSeen = lastSeen;
  });
}

// validateQuota checks the /api/quota shape. The route is always 200 with a
// well-formed body: configured:false is the feature-off state a public-release
// host serves (and the dashboard latches on to hide the page), while a
// configured host carries per-window rows merged from the local quota files.
function validateQuota(quota) {
  assertObject(quota, "quota");
  assert(typeof quota.configured === "boolean", "quota.configured must be a boolean");
  assertNonEmptyString(quota.source, "quota.source");
  assert(
    ["live", "cache", "snapshot", "none"].includes(quota.source),
    `quota.source = ${quota.source}, want live|cache|snapshot|none`,
  );
  assert(Array.isArray(quota.rows), "quota.rows must be an array");
  if ("token_days" in quota) {
    validateTokenDays(quota.token_days, "quota.token_days");
  }
  if (quota.rows.length > 0) {
    assert(quota.configured, "quota.rows must be empty while unconfigured");
    assert(quota.source !== "none", "quota.source must not be none while rows exist");
  }
  const ids = new Set();
  quota.rows.forEach((row, index) => {
    assertObject(row, `quota.rows[${index}]`);
    assertNonEmptyString(row.id, `quota.rows[${index}].id`);
    assert(!ids.has(row.id), `quota.rows[${index}].id ${row.id} is duplicated`);
    ids.add(row.id);
    assertNonEmptyString(row.label, `quota.rows[${index}].label`);
    assertFiniteNumber(row.percent, `quota.rows[${index}].percent`);
    assert(row.percent >= 0 && row.percent <= 100, `quota.rows[${index}].percent out of range`);
    if ("resets_at" in row && row.resets_at !== "" && row.resets_at !== undefined && row.resets_at !== null) {
      assert(typeof row.resets_at === "string", `quota.rows[${index}].resets_at must be a string`);
      assert(Number.isFinite(Date.parse(row.resets_at)), `quota.rows[${index}].resets_at is not RFC3339`);
    }
    if ("note" in row && row.note !== undefined && row.note !== null) {
      assert(typeof row.note === "string", `quota.rows[${index}].note must be a string`);
    }
  });
  if ("fetched_at" in quota && quota.fetched_at !== undefined && quota.fetched_at !== null) {
    assertTimestamp(quota.fetched_at, "quota.fetched_at", { allowStale: true });
  }
  if ("age_seconds" in quota && quota.age_seconds !== undefined && quota.age_seconds !== null) {
    assertInteger(quota.age_seconds, "quota.age_seconds", { min: 0 });
  }
  assert(typeof quota.stale === "boolean", "quota.stale must be a boolean");
  if ("error" in quota && quota.error !== undefined && quota.error !== null) {
    assert(typeof quota.error === "string", "quota.error must be a string");
  }
}

function validateCodexUsage(usage) {
  validateProviderUsage(usage, "codexUsage", ["sessions", "live", "none"]);
}

function validateGeminiUsage(usage) {
  validateProviderUsage(usage, "geminiUsage", ["sessions", "snapshot", "live", "none"]);
}

function validateProviderUsage(usage, label, allowedSources) {
  assertObject(usage, label);
  assert(typeof usage.configured === "boolean", `${label}.configured must be a boolean`);
  assert(allowedSources.includes(usage.source), `${label}.source = ${usage.source}, want ${allowedSources.join("|")}`);
  assert(Array.isArray(usage.rows), `${label}.rows must be an array`);
  validateTokenDays(usage.token_days, `${label}.token_days`, usage.configured ? 7 : 0);
  usage.rows.forEach((row, index) => {
    assertObject(row, `${label}.rows[${index}]`);
    assertNonEmptyString(row.id, `${label}.rows[${index}].id`);
    assertNonEmptyString(row.label, `${label}.rows[${index}].label`);
    assertFiniteNumber(row.percent, `${label}.rows[${index}].percent`);
    assert(row.percent >= 0 && row.percent <= 100, `${label}.rows[${index}].percent out of range`);
    if (row.resets_at) {
      assert(Number.isFinite(Date.parse(row.resets_at)), `${label}.rows[${index}].resets_at is not RFC3339`);
    }
  });
  if (usage.fetched_at) {
    assertTimestamp(usage.fetched_at, `${label}.fetched_at`, { allowStale: true });
  }
  if ("age_seconds" in usage) {
    assertInteger(usage.age_seconds, `${label}.age_seconds`, { min: 0 });
  }
  assert(typeof usage.stale === "boolean", `${label}.stale must be a boolean`);
  if ("error" in usage) {
    assert(typeof usage.error === "string", `${label}.error must be a string`);
  }
}

function validateTokenDays(days, label, expectedLength = 7) {
  assert(Array.isArray(days), `${label} must be an array`);
  assert(days.length === expectedLength, `${label} must contain ${expectedLength} days`);
  let previous = "";
  days.forEach((day, index) => {
    assertObject(day, `${label}[${index}]`);
    assert(/^\d{4}-\d{2}-\d{2}$/.test(day.date), `${label}[${index}].date must be YYYY-MM-DD`);
    assertInteger(day.tokens, `${label}[${index}].tokens`, { min: 0 });
    assert(previous === "" || day.date > previous, `${label} must be oldest first`);
    previous = day.date;
  });
}

function validateNetwork(network) {
  assertObject(network, "metrics.network");
  if (!network.available) {
    assertNonEmptyString(network.error, "metrics.network.error");
    return;
  }
  assert(Array.isArray(network.interfaces) && network.interfaces.length > 0, "metrics.network.interfaces must be non-empty");
  network.interfaces.forEach((iface, index) => {
    assertObject(iface, `metrics.network.interfaces[${index}]`);
    assertNonEmptyString(iface.name, `metrics.network.interfaces[${index}].name`);
    validateNumberMetric(iface.rx_bytes_per_second, `metrics.network.interfaces[${index}].rx_bytes_per_second`, {
      unit: "B/s",
      allowUnavailable: true,
      min: 0,
    });
    validateNumberMetric(iface.tx_bytes_per_second, `metrics.network.interfaces[${index}].tx_bytes_per_second`, {
      unit: "B/s",
      allowUnavailable: true,
      min: 0,
    });
  });
  validateNetworkUplink(network.uplink);
}

// validateNetworkUplink checks the optional active-network identity. It degrades
// (available:false) when there is no default route or the SSID can't be read, so
// an unavailable uplink is accepted; an available one must name a kind + label.
function validateNetworkUplink(uplink) {
  if (uplink === undefined) {
    return;
  }
  assertObject(uplink, "metrics.network.uplink");
  assert(typeof uplink.available === "boolean", "metrics.network.uplink.available must be boolean");
  if (!uplink.available) {
    assertNonEmptyString(uplink.error, "metrics.network.uplink.error");
    return;
  }
  assert(["wifi", "ethernet"].includes(uplink.kind), `metrics.network.uplink.kind = ${uplink.kind}, want wifi or ethernet`);
  assertNonEmptyString(uplink.name, "metrics.network.uplink.name");
}

function validateTemperatures(temperatures) {
  assertObject(temperatures, "metrics.temperatures");
  if (!temperatures.available) {
    assertNonEmptyString(temperatures.error, "metrics.temperatures.error");
    return;
  }
  assert(Array.isArray(temperatures.sensors) && temperatures.sensors.length > 0, "metrics.temperatures.sensors must be non-empty");
  temperatures.sensors.forEach((sensor, index) => {
    assertObject(sensor, `metrics.temperatures.sensors[${index}]`);
    assertNonEmptyString(sensor.name, `metrics.temperatures.sensors[${index}].name`);
    validateNumberMetric(sensor.celsius, `metrics.temperatures.sensors[${index}].celsius`, {
      unit: "C",
      allowUnavailable: true,
      min: -50,
      max: 150,
    });
  });
}

function validateGPU(gpu) {
  assertObject(gpu, "metrics.gpu");
  if (!gpu.available) {
    assertNonEmptyString(gpu.error, "metrics.gpu.error");
    return;
  }
  assert(Array.isArray(gpu.devices) && gpu.devices.length > 0, "metrics.gpu.devices must be non-empty");
  gpu.devices.forEach((device, index) => {
    assertObject(device, `metrics.gpu.devices[${index}]`);
    assertNonEmptyString(device.name, `metrics.gpu.devices[${index}].name`);
    validateNumberMetric(device.usage_percent, `metrics.gpu.devices[${index}].usage_percent`, {
      unit: "%",
      allowUnavailable: true,
      min: 0,
      max: 100,
    });
    validateCapacityMetric(device.memory, `metrics.gpu.devices[${index}].memory`, { allowUnavailable: true });
    if (device.hotspot_temperature_celsius !== undefined) {
      validateNumberMetric(device.hotspot_temperature_celsius, `metrics.gpu.devices[${index}].hotspot_temperature_celsius`, {
        unit: "C", allowUnavailable: true, min: -50, max: 150,
      });
    }
    validateNumberMetric(device.temperature_celsius, `metrics.gpu.devices[${index}].temperature_celsius`, {
      unit: "C",
      allowUnavailable: true,
      min: -50,
      max: 150,
    });
    // Engine types (gpu_engines.go), busiest first; absent when none reported.
    if (device.engines !== undefined) {
      assert(Array.isArray(device.engines), `metrics.gpu.devices[${index}].engines must be an array`);
      let previous = Infinity;
      device.engines.forEach((engine, e) => {
        const name = `metrics.gpu.devices[${index}].engines[${e}]`;
        assertNonEmptyString(engine?.name, `${name}.name`);
        validateProcessNumberMetric(engine.usage_percent, `${name}.usage_percent`, "%", 0, 100);
        const value = engine.usage_percent.available ? engine.usage_percent.value : 0;
        assert(value <= previous, `${name} is busier than the engine before it`);
        previous = value;
      });
    }
    // Linux AMD/Intel extras (gpu_drm_linux.go), absent where not reported.
    for (const [key, unit, max] of [
      ["power_limit_watts", "W", 5000],
      ["clock_mhz", "MHz", 10000],
      ["fan_rpm", "RPM", 20000],
      ["hotspot_critical_celsius", "C", 200],
      ["vram_critical_celsius", "C", 200],
    ]) {
      if (device[key] !== undefined) {
        validateNumberMetric(device[key], `metrics.gpu.devices[${index}].${key}`, { unit, allowUnavailable: false, min: 0, max });
      }
    }
    if (device.memory_kind !== undefined) {
      assert(device.memory_kind === "shared", `metrics.gpu.devices[${index}].memory_kind = ${device.memory_kind}, want shared`);
    }
    if (device.integrated !== undefined) {
      assert(typeof device.integrated === "boolean", `metrics.gpu.devices[${index}].integrated must be boolean`);
    }
  });
}

// validateStorage tolerantly shape-checks the optional per-drive storage set,
// mirroring validateProcesses: storage degrades as a whole on warmup and on
// platforms that cannot enumerate block devices, so an unavailable set is
// accepted (it need not carry an error). When available, each device's capacity
// and temperature are allowed to be unavailable per-field (a drive with no
// mounted filesystem degrades only capacity, not temperature); only a name/model
// presence is required.
function validateStorage(storage) {
  if (storage === undefined) {
    return;
  }
  assertObject(storage, "metrics.storage");
  assert(typeof storage.available === "boolean", "metrics.storage.available must be boolean");
  if (!storage.available) {
    return;
  }
  assert(Array.isArray(storage.devices) && storage.devices.length > 0, "metrics.storage.devices must be non-empty when available");
  storage.devices.forEach((device, index) => {
    assertObject(device, `metrics.storage.devices[${index}]`);
    assert(
      nonEmptyString(device.name) || nonEmptyString(device.model),
      `metrics.storage.devices[${index}] must include name or model`,
    );
    assertInteger(device.size_bytes, `metrics.storage.devices[${index}].size_bytes`, { min: 0 });
    validateCapacityMetric(device.capacity, `metrics.storage.devices[${index}].capacity`, { allowUnavailable: true });
    validateNumberMetric(device.temperature_celsius, `metrics.storage.devices[${index}].temperature_celsius`, {
      unit: "C",
      allowUnavailable: true,
      min: -50,
      max: 150,
    });
    // Throughput (storage_rates.go); absent from agents older than it.
    for (const key of ["read_bytes_per_second", "write_bytes_per_second"]) {
      if (device[key] !== undefined) {
        validateProcessNumberMetric(device[key], `metrics.storage.devices[${index}].${key}`, "B/s", 0);
      }
    }
  });
}

// validateProcesses tolerantly shape-checks the optional per-process set,
// mirroring the GPU set validator. It degrades as a whole on platforms that
// cannot enumerate processes, so an unavailable set is accepted (it need not
// carry an error -- the field is optional). When available, each row's numeric
// fields are allowed to be unavailable (per-field degradation is the point) and
// are range-checked; only name/pid presence is required.
function validateProcesses(processes) {
  if (processes === undefined) {
    return;
  }
  assertObject(processes, "metrics.processes");
  assert(typeof processes.available === "boolean", "metrics.processes.available must be boolean");
  if (!processes.available) {
    return;
  }
  assertInteger(processes.total, "metrics.processes.total", { min: 0 });
  if (processes.agent !== undefined) {
    const agent = processes.agent;
    assertObject(agent, "metrics.processes.agent");
    assert(typeof agent.available === "boolean", "metrics.processes.agent.available must be boolean");
    validateProcessNumberMetric(agent.cpu_percent, "metrics.processes.agent.cpu_percent", "%", 0, 100);
    validateProcessNumberMetric(agent.cpu_cores, "metrics.processes.agent.cpu_cores", "cores", 0);
    validateProcessNumberMetric(agent.memory_bytes, "metrics.processes.agent.memory_bytes", "B", 0);
    if (agent.available) {
      assertInteger(agent.pid, "metrics.processes.agent.pid", { min: 1 });
      assertInteger(agent.processes, "metrics.processes.agent.processes", { min: 1 });
    } else {
      assertNonEmptyString(agent.error, "metrics.processes.agent.error");
    }
  }
  (processes.apps || []).forEach((app, index) => {
    assertObject(app, `metrics.processes.apps[${index}]`);
    assertNonEmptyString(app.name, `metrics.processes.apps[${index}].name`);
    assertInteger(app.count, `metrics.processes.apps[${index}].count`, { min: 1 });
    if (app.members !== undefined) {
      assert(Array.isArray(app.members), `metrics.processes.apps[${index}].members must be an array`);
      let merged = 0;
      app.members.forEach((member, m) => {
        assertNonEmptyString(member?.name, `metrics.processes.apps[${index}].members[${m}].name`);
        assertInteger(member.count, `metrics.processes.apps[${index}].members[${m}].count`, { min: 1 });
        merged += member.count;
      });
      assert(merged <= app.count, `metrics.processes.apps[${index}].members count more processes than the row merged`);
    }
    validateProcessNumberMetric(app.cpu_percent, `metrics.processes.apps[${index}].cpu_percent`, "%", 0, 100);
    validateProcessNumberMetric(app.memory_bytes, `metrics.processes.apps[${index}].memory_bytes`, "B", 0);
    if (app.gpu_percent !== undefined) {
      validateProcessNumberMetric(app.gpu_percent, `metrics.processes.apps[${index}].gpu_percent`, "%", 0, 100);
    }
    validateProcessNumberMetric(app.gpu_memory, `metrics.processes.apps[${index}].gpu_memory`, "B", 0);
    validateProcessNumberMetric(app.disk_read, `metrics.processes.apps[${index}].disk_read`, "B/s", 0);
    validateProcessNumberMetric(app.disk_write, `metrics.processes.apps[${index}].disk_write`, "B/s", 0);
  });
  (processes.processes || []).forEach((proc, index) => {
    assertObject(proc, `metrics.processes.processes[${index}]`);
    assertInteger(proc.pid, `metrics.processes.processes[${index}].pid`, { min: 1 });
    assertNonEmptyString(proc.name, `metrics.processes.processes[${index}].name`);
    // Process tree fields (process_tree.go); absent from agents older than it.
    if (proc.ppid !== undefined) {
      assertInteger(proc.ppid, `metrics.processes.processes[${index}].ppid`, { min: 0 });
      assert(proc.ppid !== proc.pid, `metrics.processes.processes[${index}] is its own parent`);
      assertInteger(proc.children, `metrics.processes.processes[${index}].children`, { min: 0 });
    }
    validateProcessNumberMetric(proc.cpu_percent, `metrics.processes.processes[${index}].cpu_percent`, "%", 0, 100);
    validateProcessNumberMetric(proc.memory_bytes, `metrics.processes.processes[${index}].memory_bytes`, "B", 0);
    if (proc.gpu_percent !== undefined) {
      validateProcessNumberMetric(proc.gpu_percent, `metrics.processes.processes[${index}].gpu_percent`, "%", 0, 100);
    }
    validateProcessNumberMetric(proc.gpu_memory, `metrics.processes.processes[${index}].gpu_memory`, "B", 0);
    validateProcessNumberMetric(proc.disk_read, `metrics.processes.processes[${index}].disk_read`, "B/s", 0);
    validateProcessNumberMetric(proc.disk_write, `metrics.processes.processes[${index}].disk_write`, "B/s", 0);
  });
}

// validateProcessNumberMetric is the per-field NumberMetric check used inside
// validateProcesses. Every process/app field may be unavailable (per-field
// degradation), so it accepts an unavailable value and only range-checks
// available ones.
function validateProcessNumberMetric(metric, name, unit, min, max = Number.POSITIVE_INFINITY) {
  assertObject(metric, name);
  assert(metric.unit === unit, `${name}.unit must be ${unit}`);
  assert(typeof metric.available === "boolean", `${name}.available must be boolean`);
  if (!metric.available) {
    return;
  }
  assertFiniteNumber(metric.value, `${name}.value`);
  assert(metric.value >= min && metric.value <= max, `${name}.value out of range: ${metric.value}`);
}

function validateCollectionErrors(errors, name = "metrics.collection_errors") {
  if (errors === undefined) {
    return;
  }
  assert(Array.isArray(errors), `${name} must be an array`);
  errors.forEach((message, index) => {
    assertNonEmptyString(message, `${name}[${index}]`);
  });
}

function validateNumberMetric(metric, name, { unit, allowUnavailable, min = Number.NEGATIVE_INFINITY, max = Number.POSITIVE_INFINITY }) {
  assertObject(metric, name);
  assert(metric.unit === unit, `${name}.unit must be ${unit}`);
  assert(typeof metric.available === "boolean", `${name}.available must be boolean`);
  if (!metric.available) {
    assert(allowUnavailable, `${name} is unavailable: ${metric.error || ""}`);
    assertNonEmptyString(metric.error, `${name}.error`);
    return;
  }
  assertFiniteNumber(metric.value, `${name}.value`);
  assert(metric.value >= min && metric.value <= max, `${name}.value out of range: ${metric.value}`);
}

function validateCapacityMetric(metric, name, { allowUnavailable }) {
  assertObject(metric, name);
  assert(typeof metric.available === "boolean", `${name}.available must be boolean`);
  if (!metric.available) {
    assert(allowUnavailable, `${name} is unavailable: ${metric.error || ""}`);
    assertNonEmptyString(metric.error, `${name}.error`);
    return;
  }
  assertInteger(metric.used_bytes, `${name}.used_bytes`, { min: 0 });
  assertInteger(metric.total_bytes, `${name}.total_bytes`, { min: 1 });
  assert(metric.used_bytes <= metric.total_bytes, `${name}.used_bytes exceeds total_bytes`);
  assertFiniteNumber(metric.percent, `${name}.percent`);
  assert(metric.percent >= 0 && metric.percent <= 100, `${name}.percent out of range: ${metric.percent}`);
}

function assertTimestamp(value, name, { allowStale }) {
  assertNonEmptyString(value, name);
  const timestamp = Date.parse(value);
  assert(Number.isFinite(timestamp), `${name} must be an ISO timestamp`);
  const ageMS = Date.now() - timestamp;
  assert(ageMS > -5000, `${name} is too far in the future`);
  if (!allowStale) {
    assert(ageMS < 60000, `${name} is stale`);
  }
}

function assertArrayIncludes(values, required, name) {
  assert(Array.isArray(values), `${name} must be an array`);
  for (const item of required) {
    assert(values.includes(item), `${name} must include ${item}`);
  }
}

function assertObject(value, name) {
  assert(value && typeof value === "object" && !Array.isArray(value), `${name} must be an object`);
}

function assertNonEmptyString(value, name) {
  assert(nonEmptyString(value), `${name} must be a non-empty string`);
}

function nonEmptyString(value) {
  return typeof value === "string" && value.trim() !== "";
}

function assertInteger(value, name, { min, max }) {
  assert(Number.isInteger(value), `${name} must be an integer`);
  assert(value >= min, `${name} must be >= ${min}`);
  if (max !== undefined) {
    assert(value <= max, `${name} must be <= ${max}`);
  }
}

function assertFiniteNumber(value, name) {
  assert(typeof value === "number" && Number.isFinite(value), `${name} must be a finite number`);
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function sampleStatus(settings = sampleSettings()) {
  return {
    status: "ok",
    dashboard_build: dashboardBuild,
    started_at: new Date(Date.now() - 3600_000).toISOString(),
    uptime_seconds: 3600,
    os: "linux",
    arch: "amd64",
    settings_persisted: true,
    refresh_options_ms: [250, 500, 1000, 2000],
    panel_options: ["all", "gpu", "network", "performance", "sensors", "storage"],
    settings,
    version: "v0.1.4",
    update: {
      available: true,
      latest_version: "v0.2.0",
      url: "https://github.com/vantuan5644/sysmon-agent/releases/tag/v0.2.0",
      published_at: new Date(Date.now() - 86400_000).toISOString(),
      checked_at: new Date().toISOString(),
    },
    update_check_supported: true,
    client_check: sampleClientCheck(false),
    device_client_check: sampleClientCheck(false),
  };
}

function samplePairState(pairing) {
  return {
    pairing,
    paired: pairing === "off",
    local: false,
    secure: true,
    window_open: false,
    dashboard_build: dashboardBuild,
  };
}

function sampleReadiness() {
  return {
    status: "ok",
    metrics: true,
    hostname: "labbox",
    timestamp: new Date().toISOString(),
    collection_errors: [
      "temperatures: no supported temperature sensors found",
      "gpu: nvidia-smi not found",
    ],
  };
}

function sampleMetrics() {
  return {
    hostname: "labbox",
    os: "linux",
    arch: "amd64",
    platform: "6.8.0-homelab",
    timestamp: new Date().toISOString(),
    collection_duration_ms: 142,
    cpu_name: "AMD Ryzen 9 7950X",
    memory_name: "DDR5 · 6000 MT/s",
    memory_speed: { available: true, type: "DDR5", configured_mtps: 6000, jedec_mtps: 4800, rated_mtps: 6000, rated_profile: "EXPO" },
    cpu_percent: { available: true, value: 37, unit: "%" },
    cpu_power: { available: false, unit: "W", error: "no CPU package power counters found" },
    psu_output_power: { available: false, unit: "W", error: "no PSU output power sensor exposed on Linux" },
    // The four clock fields are distinct measurements, not aliases -- see the
    // Metrics clock-field comment. When no clock source is readable at all they
    // degrade together, except cpu_clock_max, which reports that it has nothing
    // to peak-hold yet rather than that a sysfs node is missing.
    cpu_clock: { available: false, unit: "MHz", error: "CPU clock frequency not exposed" },
    cpu_clock_peak_core: { available: false, unit: "MHz", error: "per-core CPU clock frequency not exposed" },
    cpu_clock_max: { available: false, unit: "MHz", error: "CPU boost ceiling not yet observed" },
    cpu_clock_rated: { available: false, unit: "MHz", error: "CPU rated max clock frequency not exposed" },
    cpu_clock_base: { available: false, unit: "MHz", error: "CPU base clock frequency not exposed" },
    cpu_temperature: { available: false, unit: "C", error: "no CPU temperature sensor reported" },
    cpu_cores: { available: true, cores: [95, 12, 88, 4], count: 4, busy: 2, busy_threshold: 80 },
    memory: { available: true, used_bytes: 8_589_934_592, total_bytes: 17_179_869_184, percent: 50 },
    memory_commit: { available: false, used_bytes: 0, total_bytes: 0, percent: 0, error: "Linux overcommits by default, so commit charge has no enforced limit; see pressure" },
    pressure: {
      available: true,
      cpu_some: { available: true, value: 1.25, unit: "%" },
      memory_some: { available: true, value: 0.4, unit: "%" },
      memory_full: { available: true, value: 0, unit: "%" },
      io_some: { available: true, value: 12, unit: "%" },
      io_full: { available: true, value: 3.5, unit: "%" },
    },
    disks: [{
      name: "root",
      mountpoint: "/",
      fs_type: "ext4",
      capacity: { available: true, used_bytes: 50_000_000_000, total_bytes: 100_000_000_000, percent: 50 },
    }],
    storage: {
      available: true,
      devices: [
        {
          name: "nvme0n1",
          model: "CT4000T705SSD3",
          size_bytes: 4_000_787_030_016,
          mountpoints: ["/"],
          capacity: { available: true, used_bytes: 50_000_000_000, total_bytes: 100_000_000_000, percent: 50 },
          temperature_celsius: { available: true, value: 46, unit: "C" },
          read_bytes_per_second: { available: true, value: 2_500_000, unit: "B/s" },
          write_bytes_per_second: { available: false, unit: "B/s", error: "disk I/O sampler is warming up" },
        },
        {
          name: "nvme2n1",
          model: "CT4000T710SSD8",
          size_bytes: 4_000_787_030_016,
          mountpoints: [],
          capacity: { available: false, error: "no mounted filesystems" },
          temperature_celsius: { available: true, value: 41, unit: "C" },
        },
      ],
    },
    network: {
      available: true,
      uplink: { available: true, kind: "wifi", name: "BiBi-Pro-Max" },
      latency: {
        available: true,
        target: "1.1.1.1:443",
        method: "tcp-connect",
        interval_seconds: 5,
        window_seconds: 300,
        last_ms: { available: true, value: 12.11, unit: "ms" },
        avg_ms: { available: true, value: 13.4, unit: "ms" },
        min_ms: { available: true, value: 11.02, unit: "ms" },
        max_ms: { available: true, value: 21.7, unit: "ms" },
        loss_percent: { available: true, value: 1.7, unit: "%" },
        probes: 60,
        failures: 1,
        updated_at: new Date().toISOString(),
      },
      interfaces: [{
        name: "tailscale0",
        rx_bytes_total: 1000,
        tx_bytes_total: 500,
        rx_bytes_per_second: { available: true, value: 2048, unit: "B/s" },
        tx_bytes_per_second: { available: true, value: 1024, unit: "B/s" },
      }],
    },
    temperatures: {
      available: false,
      sensors: [],
      error: "no supported temperature sensors found",
    },
    gpu: {
      available: true,
      devices: [{
        name: "Intel GPU card1",
        usage_percent: { available: false, unit: "%", error: "DRM GPU usage not exposed" },
        power_watts: { available: false, unit: "W", error: "DRM GPU power not exposed" },
        memory: { available: false, error: "DRM VRAM usage not exposed" },
        temperature_celsius: { available: true, value: 49, unit: "C" },
        engines: [
          { name: "Video Encode", usage_percent: { available: true, value: 12, unit: "%" } },
          { name: "Video Decode", usage_percent: { available: true, value: 0, unit: "%" } },
        ],
        clock_mhz: { available: true, value: 1300, unit: "MHz" },
        integrated: true,
      }, {
        name: "AMD Radeon RX 7900 XTX",
        usage_percent: { available: true, value: 42, unit: "%" },
        power_watts: { available: true, value: 251, unit: "W" },
        memory: { available: true, used_bytes: 2_147_483_648, total_bytes: 25_769_803_776, percent: 8.33 },
        temperature_celsius: { available: true, value: 51, unit: "C" },
        hotspot_temperature_celsius: { available: true, value: 73, unit: "C" },
        vram_temperature_celsius: { available: true, value: 82, unit: "C" },
        power_limit_watts: { available: true, value: 303, unit: "W" },
        clock_mhz: { available: true, value: 2482, unit: "MHz" },
        fan_rpm: { available: true, value: 1250, unit: "RPM" },
        hotspot_critical_celsius: { available: true, value: 110, unit: "C" },
        vram_critical_celsius: { available: true, value: 105, unit: "C" },
      }],
      error: "nvidia-smi not found",
    },
    processes: {
      available: true,
      total: 142,
      agent: {
        available: true,
        pid: 4242,
        cpu_percent: { available: true, value: 0.21, unit: "%" },
        cpu_cores: { available: true, value: 0.07, unit: "cores" },
        memory_bytes: { available: true, value: 245_366_784, unit: "B" },
        processes: 3,
        members: [{ name: "sysmon-agent", count: 1 }, { name: "pwsh", count: 1 }, { name: "conhost", count: 1 }],
      },
      apps: [{
        name: "chrome",
        count: 12,
        members: [{ name: "chrome", count: 11 }, { name: "crashpad_handler", count: 1 }],
        cpu_percent: { available: true, value: 23.5, unit: "%" },
        memory_bytes: { available: true, value: 4_294_967_296, unit: "B" },
        gpu_memory: { available: true, value: 536_870_912, unit: "B" },
        disk_read: { available: true, value: 1024, unit: "B/s" },
        disk_write: { available: false, unit: "B/s", error: "no process reported this field" },
      }],
      processes: [{
        pid: 4321,
        name: "chrome",
        ppid: 1,
        parent_name: "systemd",
        children: 3,
        launcher: "chrome",
        launcher_pid: 4321,
        cpu_percent: { available: true, value: 18.2, unit: "%" },
        memory_bytes: { available: true, value: 805_306_368, unit: "B" },
        gpu_percent: { available: true, value: 41.6, unit: "%" },
        gpu_engine: "Video Encode",
        gpu_memory: { available: false, unit: "B", error: "not a CUDA/compute process" },
        disk_read: { available: false, unit: "B/s", error: "insufficient privilege or warming up" },
        disk_write: { available: false, unit: "B/s", error: "insufficient privilege or warming up" },
      }],
    },
    collection_errors: [
      "cpu_power: no CPU package power counters found",
      "psu_output_power: no PSU output power sensor exposed on Linux",
      "cpu_clock: CPU clock frequency not exposed",
      "cpu_temperature: no CPU temperature sensor reported",
      "temperatures: no supported temperature sensors found",
      "gpu: nvidia-smi not found",
      "gpu Intel GPU card1 usage: DRM GPU usage not exposed",
      "gpu Intel GPU card1 power: DRM GPU power not exposed",
      "gpu Intel GPU card1 memory: DRM VRAM usage not exposed",
    ],
    collection_notes: [
      "storage CT4000T710SSD8 capacity: no mounted filesystems",
    ],
    gpu_guard: {
      mode: "warn",
      level: "ok",
      source: "hotspot",
      gpu: "NVIDIA GeForce RTX 4090",
      hotspot_celsius: { available: true, value: 62.6, unit: "C" },
      core_celsius: { available: true, value: 51, unit: "C" },
      delta_celsius: { available: true, value: 11.6, unit: "C" },
      power_watts: { available: true, value: 51.3, unit: "W" },
      thresholds: { warn_c: 90, critical_c: 95, delta_warn_c: 25 },
      action: "none",
      updated_at: new Date().toISOString(),
    },
    docker: {
      available: true,
      endpoint: "unix:///var/run/docker.sock",
      total: 3,
      running: 2,
      updated_at: new Date().toISOString(),
      containers: [
        {
          id: "0123456789ab", name: "db", image: "postgres:17", state: "running", status: "Up About a minute (health: starting)",
          health: "starting", uptime_seconds: 60,
          cpu_percent: { available: false, unit: "%", error: "CPU is warming up" },
          memory: { available: true, used_bytes: 52428800, total_bytes: 2147483648, percent: 2.44 },
        },
        {
          id: "123456789abc", name: "web", image: "nginx:latest", state: "running", status: "Up 6 days (healthy)",
          health: "healthy", uptime_seconds: 518400,
          cpu_percent: { available: true, value: 2.5, unit: "%" },
          memory: { available: true, used_bytes: 209715200, total_bytes: 1073741824, percent: 19.53 },
        },
        {
          id: "23456789abcd", name: "old", image: "busybox", state: "exited", status: "Exited (0) 2 hours ago",
          cpu_percent: { available: false, unit: "%", error: "container is exited" },
          memory: { available: false, error: "container is exited" },
        },
      ],
    },
  };
}

function sampleSettings() {
  return {
    dim: false,
    shift: true,
    refresh_ms: 1000,
    panel: "gpu",
    update_check_enabled: true,
    thresholds: {
      cpu_warn: 70,
      memory_warn: 70,
      disk_warn: 70,
      gpu_warn: 70,
      temp_warn_c: 70,
    },
    updated_at: new Date().toISOString(),
  };
}

function roundTripSampleSettings() {
  return {
    ...roundTripSettings,
    updated_at: new Date().toISOString(),
  };
}

function sampleClientCheck(seen) {
  if (!seen) {
    return { seen: false, standalone: false };
  }
  return {
    seen: true,
    last_seen: new Date().toISOString(),
    user_agent: deviceUserAgent,
    ...clientCheckPayload,
  };
}

function sampleClientCheckHistory(seen) {
  if (!seen) {
    return { checks: [] };
  }
  return { checks: [sampleClientCheck(true)] };
}

// sampleQuotaUnconfigured is what an agent without a Claude config dir serves:
// the feature-off body the dashboard latches on.
function sampleQuotaUnconfigured() {
  return { configured: false, source: "none", rows: [], stale: false };
}

// sampleQuotaConfigured mirrors the merged body a real host produces: fresh
// 5h/weekly from the snapshot plus cache-carried per-model weekly + credits.
function sampleQuotaConfigured() {
  return {
    configured: true,
    source: "snapshot",
    rows: [
      { id: "five_hour", label: "Session (5h)", percent: 12, resets_at: "2026-08-19T06:39:59Z" },
      { id: "seven_day", label: "Weekly (all)", percent: 41, resets_at: "2026-08-22T16:00:00Z" },
      { id: "weekly_fable", label: "Weekly (Fable)", percent: 29, resets_at: "2026-08-22T16:00:00Z", note: "as of 5m ago" },
      { id: "credits", label: "Usage credits", percent: 10, note: "$5.00 of $50.00 used · as of 5m ago" },
    ],
    token_days: sampleTokenDays(),
    fetched_at: new Date(Date.now() - 10_000).toISOString(),
    age_seconds: 10,
    stale: false,
  };
}

function sampleCodexUsageUnconfigured() {
  return { configured: false, source: "none", rows: [], token_days: [], stale: false };
}

function sampleCodexUsageConfigured() {
  return {
    configured: true,
    source: "sessions",
    rows: [{ id: "primary", label: "Weekly", percent: 18, resets_at: "2026-08-22T16:00:00Z" }],
    token_days: sampleTokenDays(),
    fetched_at: new Date(Date.now() - 10_000).toISOString(),
    age_seconds: 10,
    stale: false,
  };
}

function sampleGeminiUsageUnconfigured() {
  return { configured: false, source: "none", rows: [], token_days: [], stale: false };
}

function sampleGeminiUsageConfigured() {
  return {
    configured: true,
    source: "sessions",
    rows: [{ id: "pro", label: "Pro", percent: 25, resets_at: "2026-08-20T00:00:00Z", window_seconds: 86400 }],
    token_days: sampleTokenDays(),
    fetched_at: new Date(Date.now() - 10_000).toISOString(),
    age_seconds: 10,
    stale: false,
  };
}

function sampleTokenDays() {
  return [
    { date: "2026-08-13", tokens: 0 },
    { date: "2026-08-14", tokens: 1200 },
    { date: "2026-08-15", tokens: 2500 },
    { date: "2026-08-16", tokens: 0 },
    { date: "2026-08-17", tokens: 4200 },
    { date: "2026-08-18", tokens: 1800 },
    { date: "2026-08-19", tokens: 700 },
  ];
}
