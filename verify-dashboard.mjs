#!/usr/bin/env node
import { readFileSync } from "node:fs";
import vm from "node:vm";

class ClassList {
  constructor(element) {
    this.element = element;
    this.values = new Set();
  }

  // Like the DOM's, add and remove take any number of class names.
  add(...names) {
    for (const name of names) this.values.add(name);
    this.sync();
  }

  remove(...names) {
    for (const name of names) this.values.delete(name);
    this.sync();
  }

  contains(name) {
    return this.values.has(name);
  }

  toggle(name, force) {
    const shouldAdd = force === undefined ? !this.values.has(name) : Boolean(force);
    if (shouldAdd) {
      this.values.add(name);
    } else {
      this.values.delete(name);
    }
    this.sync();
    return shouldAdd;
  }

  sync() {
    this.element._className = [...this.values].join(" ");
  }
}

class Element {
  constructor(tagName = "div") {
    this.tagName = tagName.toUpperCase();
    this.children = [];
    this.dataset = {};
    this.listeners = {};
    this.attributes = {};
    this.parentNode = null;
    this.hidden = false;
    this.style = {
      values: new Map(),
      setProperty: (name, value) => {
        this.style.values.set(name, String(value));
      },
    };
    this.classList = new ClassList(this);
    this._textContent = "";
    this._className = "";
  }

  get className() {
    return this._className;
  }

  set className(value) {
    this._className = String(value || "");
    this.classList.values = new Set(this._className.split(/\s+/).filter(Boolean));
  }

  get textContent() {
    if (this.children.length === 0) {
      return this._textContent;
    }
    // Real browsers concatenate every descendant's text; mirror that so
    // detail lines built from child spans (e.g. the NET Tailscale pills)
    // read back as a single string.
    let text = this._textContent;
    for (const child of this.children) {
      text += child && typeof child === "object" ? (child.textContent ?? "") : String(child);
    }
    return text;
  }

  set textContent(value) {
    this._textContent = String(value);
    this.children = [];
  }

  addEventListener(name, callback) {
    this.listeners[name] ??= [];
    this.listeners[name].push(callback);
  }

  setAttribute(name, value) {
    this.attributes[name] = String(value);
  }

  getAttribute(name) {
    return this.attributes[name] || null;
  }

  append(...children) {
    for (const child of children) {
      if (child && typeof child === "object") {
        child.parentNode = this;
      }
      this.children.push(child);
    }
  }

  async click() {
    const callbacks = this.listeners.click || [];
    await Promise.all(callbacks.map((callback) => callback({ target: this })));
  }

  async dispatch(name, event = {}) {
    const callbacks = this.listeners[name] || [];
    const payload = {
      target: this,
      preventDefault: () => {
        payload.defaultPrevented = true;
      },
      defaultPrevented: false,
      ...event,
    };
    await Promise.all(callbacks.map((callback) => callback(payload)));
    return payload;
  }
}

class Document {
  constructor(html) {
    this.listeners = {};
    this.body = new Element("body");
    this.elements = new Map();
    this.visibilityState = "visible";
    this.intervalButtons = extractDataElements(html, "interval");
    this.panelButtons = extractDataElements(html, "panel");
    this.panelJumpTargets = extractDataElements(html, "panel-jump");

    for (const [, id] of html.matchAll(/\bid="([^"]+)"/g)) {
      const element = new Element();
      element.id = id;
      this.elements.set(id, element);
    }
    this.pageLinks = [...html.matchAll(/<button[^>]*class="page-link[^"]*"[^>]*>/g)].map(([tag]) => {
      const id = /\bid="([^"]+)"/.exec(tag)?.[1];
      const button = id ? this.getElementById(id) : new Element("button");
      button.setAttribute("aria-controls", /aria-controls="([^"]+)"/.exec(tag)[1]);
      button.hidden = /\shidden>/.test(tag);
      return button;
    });
    const pager = this.getElementById("pager");
    pager.clientWidth = 100;
    pager.scrollTo = ({ left }) => {
      pager.scrollLeft = left;
      pager.dispatch("scroll");
    };
  }

  addEventListener(name, callback) {
    this.listeners[name] ??= [];
    this.listeners[name].push(callback);
  }

  createElement(tagName) {
    return new Element(tagName);
  }

  createElementNS(_ns, tagName) {
    return new Element(tagName);
  }

  getElementById(id) {
    const element = this.elements.get(id);
    if (!element) {
      throw new Error(`missing fixture element #${id}`);
    }
    return element;
  }

  querySelectorAll(selector) {
    if (selector === "#pageNav [aria-controls]") {
      return this.pageLinks;
    }
    if (selector === "[data-interval]") {
      return this.intervalButtons;
    }
    if (selector === "[data-panel]") {
      return this.panelButtons;
    }
    if (selector === "[data-panel-jump]") {
      return this.panelJumpTargets;
    }
    return [];
  }

  dispatch(name) {
    for (const callback of this.listeners[name] || []) {
      callback();
    }
  }
}

function extractDataElements(html, name) {
  const datasetKey = name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
  return [...html.matchAll(new RegExp(`<[^>]+data-${name}="([^"]+)"[^>]*>`, "g"))].map((match) => {
    const element = new Element();
    element.dataset[datasetKey] = match[1];
    return element;
  });
}

function response(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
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
    memory_name: "DDR5 · 5600 MT/s",
    // Trained below its EXPO profile, so the RAM inner ring must be partial and
    // amber: (5600 - 4800) / (6000 - 4800) of the JEDEC -> rated span.
    memory_speed: { available: true, type: "DDR5", configured_mtps: 5600, jedec_mtps: 4800, rated_mtps: 6000, rated_profile: "EXPO" },
    cpu_percent: { available: true, value: 37, unit: "%" },
    cpu_power: { available: true, value: 88.5, unit: "W" },
    // AMD SMU per-rail breakdown. cpu_core_power is the cores-only rail AMD
    // Adrenalin labels "CPU power"; it is deliberately well below cpu_power so
    // the detail-line assertion below would catch the two being confused.
    cpu_core_power: { available: true, value: 54.1, unit: "W" },
    cpu_soc_power: { available: true, value: 20.7, unit: "W" },
    cpu_misc_power: { available: true, value: 10.4, unit: "W" },
    psu_output_power: { available: true, value: 312.5, unit: "W" },
    cpu_clock: { available: true, value: 3600, unit: "MHz" },
    cpu_clock_max: { available: true, value: 5200, unit: "MHz" },
    cpu_temperature: { available: true, value: 52.0, unit: "C" },
    cpu_cores: { available: true, cores: [95, 12, 88, 4, 70, 3, 2, 1], count: 8, busy: 2, busy_threshold: 80 },
    memory: { available: true, used_bytes: 8589934592, total_bytes: 17179869184, percent: 50 },
    memory_swap: { available: true, used_bytes: 2147483648, total_bytes: 8589934592, percent: 25 },
    // A Linux host: PSI present, commit not meaningful (pressure.go).
    memory_commit: { available: false, error: "Linux overcommits by default, so commit charge has no enforced limit; see pressure" },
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
      capacity: { available: true, used_bytes: 500, total_bytes: 1000, percent: 50 },
    }],
    storage: {
      available: true,
      devices: [
        {
          name: "nvme0n1",
          model: "CT4000T705SSD3",
          size_bytes: 4000787030016,
          mountpoints: ["/"],
          capacity: { available: true, used_bytes: 250, total_bytes: 1000, percent: 25 },
          temperature_celsius: { available: true, value: 46, unit: "C" },
          read_bytes_per_second: { available: true, value: 2500000, unit: "B/s" },
          write_bytes_per_second: { available: true, value: 125000, unit: "B/s" },
        },
        {
          name: "nvme2n1",
          model: "CT4000T710SSD8",
          size_bytes: 4000787030016,
          mountpoints: [],
          capacity: { available: false, error: "no mounted filesystems" },
          temperature_celsius: { available: true, value: 41, unit: "C" },
        },
        {
          name: "sdb",
          model: "Realtek RTL9210 NVME",
          size_bytes: 1000204886016,
          mountpoints: ["/mnt/usb"],
          capacity: { available: true, used_bytes: 100, total_bytes: 1000, percent: 10 },
          temperature_celsius: { available: false, unit: "C", error: "USB enclosure: bridge does not expose live SMART temperature" },
        },
      ],
    },
    // Expected, permanent conditions the agent lists as notes, never as issues.
    collection_notes: [
      "storage CT4000T710SSD8 capacity: no mounted filesystems",
      "storage Realtek RTL9210 NVME temperature: USB enclosure: bridge does not expose live SMART temperature",
    ],
    network: {
      available: true,
      uplink: { available: true, kind: "wifi", name: "BiBi-Pro-Max" },
      interfaces: [{
        name: "eth0",
        rx_bytes_total: 100000,
        tx_bytes_total: 50000,
        rx_bytes_per_second: { available: true, value: 2048, unit: "B/s" },
        tx_bytes_per_second: { available: true, value: 1024, unit: "B/s" },
      }],
    },
    tailscale: { available: true, online: true, exit_node_enabled: false },
    temperatures: {
      available: true,
      sensors: [
        { name: "CPU", celsius: { available: true, value: 52, unit: "C" } },
        { name: "Chipset", celsius: { available: true, value: 68, unit: "C" } },
        { name: "Ambient", celsius: { available: true, value: 31, unit: "C" } },
        { name: "Mystery", celsius: { available: false, error: "sensor unavailable" } },
      ],
    },
    gpu: {
      available: true,
      devices: [{
        name: "GPU 0",
        usage_percent: { available: true, value: 25, unit: "%" },
        power_watts: { available: true, value: 112.0, unit: "W" },
        memory: { available: true, used_bytes: 2147483648, total_bytes: 8589934592, percent: 25 },
        temperature_celsius: { available: true, value: 49, unit: "C" },
        engines: [
          { name: "3D", usage_percent: { available: true, value: 22, unit: "%" } },
          { name: "Video Encode", usage_percent: { available: true, value: 12, unit: "%" } },
        ],
      }],
    },
    processes: {
      available: true,
      total: 87,
      agent: {
        available: true,
        pid: 4242,
        cpu_percent: { available: true, value: 0.21, unit: "%" },
        cpu_cores: { available: true, value: 0.07, unit: "cores" },
        memory_bytes: { available: true, value: 245366784, unit: "B" },
        processes: 3,
        members: [{ name: "sysmon-agent", count: 1 }, { name: "pwsh", count: 1 }, { name: "conhost", count: 1 }],
      },
      apps: [
        { name: "chrome", count: 3, members: [{ name: "chrome", count: 2 }, { name: "crashpad", count: 1 }], cpu_percent: { available: true, value: 24, unit: "%" }, memory_bytes: { available: true, value: 1610612736, unit: "B" }, gpu_memory: { available: true, value: 536870912, unit: "B" }, disk_read: { available: true, value: 4096, unit: "B/s" }, disk_write: { available: false, unit: "B/s", error: "no process reported this field" } },
        { name: "blender", count: 1, cpu_percent: { available: true, value: 60, unit: "%" }, memory_bytes: { available: true, value: 2147483648, unit: "B" }, gpu_memory: { available: true, value: 2147483648, unit: "B" }, disk_read: { available: false, unit: "B/s", error: "warming up" }, disk_write: { available: false, unit: "B/s", error: "warming up" } },
        { name: "systemd", count: 1, cpu_percent: { available: true, value: 1, unit: "%" }, memory_bytes: { available: true, value: 10485760, unit: "B" }, gpu_memory: { available: false, unit: "B", error: "not a CUDA/compute process" }, disk_read: { available: false, unit: "B/s", error: "insufficient privilege" }, disk_write: { available: false, unit: "B/s", error: "insufficient privilege" } },
      ],
      processes: [
        { pid: 101, name: "chrome", ppid: 1, parent_name: "systemd", children: 2, launcher: "chrome", launcher_pid: 101, cpu_percent: { available: true, value: 20, unit: "%" }, memory_bytes: { available: true, value: 805306368, unit: "B" }, gpu_memory: { available: true, value: 268435456, unit: "B" }, disk_read: { available: true, value: 2048, unit: "B/s" }, disk_write: { available: false, unit: "B/s", error: "warming up" } },
        { pid: 202, name: "blender", ppid: 150, parent_name: "zsh", children: 0, launcher: "kitty-session", launcher_pid: 140, cpu_percent: { available: true, value: 60, unit: "%" }, memory_bytes: { available: true, value: 2147483648, unit: "B" }, gpu_memory: { available: true, value: 2147483648, unit: "B" }, disk_read: { available: false, unit: "B/s", error: "warming up" }, disk_write: { available: false, unit: "B/s", error: "warming up" } },
      ],
    },
  };
}

function degradedMetrics() {
  const metrics = sampleMetrics();
  metrics.cpu_temperature = { available: false, error: "no CPU temperature sensor reported" };
  metrics.disks = [{
    name: "backup",
    mountpoint: "/backup",
    fs_type: "ext4",
    capacity: { available: false, error: "statfs denied" },
  }];
  metrics.network = { available: false, error: "no non-loopback network interfaces found" };
  metrics.temperatures = { available: false, error: "no supported temperature sensors found" };
  metrics.gpu = { available: false, error: "nvidia-smi not found" };
  metrics.collection_errors = [
    "disk /backup: statfs denied",
    "network: no non-loopback network interfaces found",
    "temperatures: no supported temperature sensors found",
    "gpu: nvidia-smi not found",
  ];
  return metrics;
}

function manyIssueMetrics() {
  const metrics = degradedMetrics();
  metrics.collection_errors = [
    "disk /backup: statfs denied",
    "network: no non-loopback network interfaces found",
    "temperatures: no supported temperature sensors found",
    "gpu: nvidia-smi not found",
    "gpu Intel usage: DRM GPU usage not exposed",
    "gpu Intel memory: DRM VRAM usage not exposed",
    "gpu Intel temperature: no hwmon temperature exposed",
  ];
  return metrics;
}

function alertMetrics() {
  const metrics = sampleMetrics();
  // Primary-gauge readings are pushed high on purpose: CPU/RAM/GPU usage and
  // the CPU/GPU die temperatures already turn their own rings/detail lines red,
  // so they must NOT also flood the alerts panel. Only disk usage and auxiliary
  // temperature sensors (board, water, PSU) -- none of which have a card --
  // should surface as alerts here.
  metrics.cpu_percent = { available: true, value: 86, unit: "%" };
  metrics.cpu_temperature = { available: true, value: 82, unit: "C" };
  metrics.memory = { available: true, used_bytes: 80, total_bytes: 100, percent: 80 };
  metrics.gpu.devices[0].usage_percent = { available: true, value: 92, unit: "%" };
  metrics.gpu.devices[0].memory = { available: true, used_bytes: 90, total_bytes: 100, percent: 90 };
  metrics.gpu.devices[0].temperature_celsius = { available: true, value: 82, unit: "C" };
  metrics.disks = [
    {
      name: "root",
      mountpoint: "/",
      fs_type: "ext4",
      capacity: { available: true, used_bytes: 92, total_bytes: 100, percent: 92 },
    },
    {
      name: "backup",
      mountpoint: "/backup",
      fs_type: "ext4",
      capacity: { available: true, used_bytes: 91, total_bytes: 100, percent: 91 },
    },
    {
      name: "media",
      mountpoint: "/media",
      fs_type: "ext4",
      capacity: { available: true, used_bytes: 90, total_bytes: 100, percent: 90 },
    },
    {
      name: "photos",
      mountpoint: "/photos",
      fs_type: "ext4",
      capacity: { available: true, used_bytes: 89, total_bytes: 100, percent: 89 },
    },
  ];
  metrics.temperatures.sensors = [
    { name: "CPU Package", celsius: { available: true, value: 82, unit: "C" } },
    { name: "GPU Core", celsius: { available: true, value: 82, unit: "C" } },
    { name: "Motherboard", celsius: { available: true, value: 75, unit: "C" } },
    { name: "Water In", celsius: { available: true, value: 74, unit: "C" } },
    { name: "PSU", celsius: { available: true, value: 73, unit: "C" } },
  ];
  return metrics;
}

function unavailableWarmingNetworkMetrics() {
  const metrics = sampleMetrics();
  metrics.network = { available: false, error: "network sampler is warming up" };
  return metrics;
}

function warmingNetworkMetrics() {
  const metrics = sampleMetrics();
  metrics.network = {
    available: true,
    interfaces: [{
      name: "wlan0",
      rx_bytes_total: 100,
      tx_bytes_total: 200,
      rx_bytes_per_second: { available: false, unit: "B/s", error: "interface is warming up" },
      tx_bytes_per_second: { available: false, unit: "B/s", error: "interface is warming up" },
    }],
  };
  return metrics;
}

function resetNetworkMetrics() {
  const metrics = sampleMetrics();
  metrics.network = {
    available: true,
    interfaces: [{
      name: "eth0",
      rx_bytes_total: 400,
      tx_bytes_total: 900,
      rx_bytes_per_second: { available: false, unit: "B/s", error: "network counter reset" },
      tx_bytes_per_second: { available: false, unit: "B/s", error: "network counter reset" },
    }],
  };
  return metrics;
}

function malformedNumericMetrics() {
  const metrics = sampleMetrics();
  metrics.cpu_percent = { available: true, value: Number.NaN, unit: "%" };
  metrics.cpu_clock = { available: true, value: Number.NaN, unit: "MHz" };
  metrics.cpu_temperature = { available: true, value: Number.NaN, unit: "C" };
  metrics.memory = { available: true, used_bytes: "bad", total_bytes: Number.POSITIVE_INFINITY, percent: Number.POSITIVE_INFINITY };
  metrics.disks = [{
    name: "root",
    mountpoint: "/",
    fs_type: "ext4",
    capacity: { available: true, used_bytes: Number.NaN, total_bytes: "bad", percent: "not-a-number" },
  }];
  metrics.network = {
    available: true,
    interfaces: [{
      name: "eth0",
      rx_bytes_total: 1,
      tx_bytes_total: 2,
      rx_bytes_per_second: { available: true, value: "bad", unit: "B/s" },
      tx_bytes_per_second: { available: true, value: Number.POSITIVE_INFINITY, unit: "B/s" },
    }],
  };
  metrics.temperatures = {
    available: true,
    sensors: [{ name: "CPU", celsius: { available: true, value: Number.NaN, unit: "C" } }],
  };
  metrics.gpu = {
    available: true,
    devices: [{
      name: "GPU 0",
      usage_percent: { available: true, value: Number.NaN, unit: "%" },
      memory: { available: true, used_bytes: 100, total_bytes: 400, percent: "bad" },
      temperature_celsius: { available: true, value: Number.POSITIVE_INFINITY, unit: "C" },
    }],
  };
  return metrics;
}

function malformedCapacityCountersMetrics() {
  const metrics = sampleMetrics();
  metrics.memory = { available: true, used_bytes: "bad", total_bytes: 17179869184, percent: 50 };
  metrics.disks = [{
    name: "root",
    mountpoint: "/",
    fs_type: "ext4",
    capacity: { available: true, used_bytes: 900, total_bytes: 100, percent: 90 },
  }];
  metrics.gpu.devices[0].memory = { available: true, used_bytes: 100, total_bytes: 0, percent: 25 };
  return metrics;
}

function unsafeCapacityCountersMetrics() {
  const metrics = sampleMetrics();
  const unsafeTotal = Number.MAX_SAFE_INTEGER + 1;
  metrics.memory = { available: true, used_bytes: 100, total_bytes: unsafeTotal, percent: 1 };
  metrics.disks = [{
    name: "huge",
    mountpoint: "/huge",
    fs_type: "ext4",
    capacity: { available: true, used_bytes: 100, total_bytes: unsafeTotal, percent: 1 },
  }];
  metrics.gpu.devices[0].memory = { available: true, used_bytes: 100, total_bytes: unsafeTotal, percent: 1 };
  return metrics;
}

function partialGPUFallbackMetrics() {
  const metrics = sampleMetrics();
  metrics.gpu = {
    available: true,
    devices: [{
      name: "Integrated GPU",
      usage_percent: { available: false, unit: "%", error: "GPU usage requires vendor tools" },
      memory: { available: false, error: "GPU memory usage unavailable" },
      temperature_celsius: { available: false, unit: "C", error: "GPU temperature requires vendor tools" },
    }],
  };
  return metrics;
}

function sampleStatus() {
  return {
    status: "ok",
    dashboard_build: "sysmon-static-v188",
    started_at: new Date(Date.now() - 3720 * 1000).toISOString(),
    uptime_seconds: 3720,
    os: "linux",
    arch: "amd64",
    settings_persisted: true,
    refresh_options_ms: [250, 500, 1000, 2000],
    panel_options: ["all", "gpu", "network", "performance", "sensors", "storage"],
    settings,
    client_check: { seen: false, standalone: false },
    device_client_check: { seen: false, standalone: false },
  };
}

function sampleObservedStatus(clientCheck = {}) {
  const check = {
    seen: true,
    last_seen: new Date(fakeNow - 12_000).toISOString(),
    dashboard_build: "sysmon-static-v188",
    user_agent: "Mozilla/5.0 iPhone Mobile Safari",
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
    ...clientCheck,
  };
  return {
    ...sampleStatus(),
    client_check: check,
    device_client_check: check,
  };
}

// sampleQuotaConfigured is a configured /api/quota body with the row set the
// merge produces on a real host: fresh 5h/weekly from the snapshot plus
// cache-carried per-model weekly (Fable) and credits, annotated with their own
// sample age.
function sampleQuotaConfigured() {
  return {
    configured: true,
    source: "snapshot",
    rows: [
      { id: "five_hour", label: "Session (5h)", percent: 12, resets_at: "2026-08-19T06:39:59Z" },
      { id: "seven_day", label: "Weekly (all)", percent: 41, resets_at: "2026-08-22T16:00:00Z" },
      { id: "weekly_fable", label: "Weekly (Fable)", percent: 29, resets_at: "2026-08-22T16:00:00Z", note: "as of 5m ago" },
      { id: "credits", label: "Usage credits", percent: 10, note: "$5.00 of $50.00 used \u00b7 as of 5m ago" },
    ],
    token_days: sampleTokenDays(),
    fetched_at: new Date(fakeNow - 10_000).toISOString(),
    age_seconds: 10,
    stale: false,
  };
}

function sampleCodexUsageConfigured() {
  return {
    configured: true,
    source: "sessions",
    rows: [{ id: "primary", label: "Weekly", percent: 18, resets_at: "2026-08-22T16:00:00Z" }],
    token_days: sampleTokenDays(2),
    fetched_at: new Date(fakeNow - 10_000).toISOString(),
    age_seconds: 10,
    stale: false,
    quota_age_seconds: 7200,
  };
}

function sampleGeminiUsageConfigured() {
  return {
    configured: true,
    source: "live",
    rows: [
      { id: "pro", label: "Pro", percent: 25, resets_at: "2026-08-20T00:00:00Z", window_seconds: 86400 },
      { id: "flash", label: "Flash", percent: 10, resets_at: "2026-08-20T00:00:00Z", window_seconds: 86400 },
    ],
    token_days: sampleTokenDays(0).map((day) => (day.date === "2026-08-19" ? { ...day, tokens: 300 } : day)),
    fetched_at: new Date(fakeNow - 10_000).toISOString(),
    age_seconds: 10,
    stale: false,
  };
}

// sampleTokenDays is seven days ending on the agent's today (08-19). Claude
// sends them as is, Codex twice over, Gemini only 300 today, so the stacked
// chart's days are 0, 3.6k, 7.5k, 0, 12.6k, 5.4k and 2.4k (31.5k in all).
function sampleTokenDays(scale = 1) {
  return [
    { date: "2026-08-13", tokens: 0 },
    { date: "2026-08-14", tokens: 1200 * scale },
    { date: "2026-08-15", tokens: 2500 * scale },
    { date: "2026-08-16", tokens: 0 },
    { date: "2026-08-17", tokens: 4200 * scale },
    { date: "2026-08-18", tokens: 1800 * scale },
    { date: "2026-08-19", tokens: 700 * scale },
  ];
}

const defaultThresholds = {
  cpu_warn: 70,
  memory_warn: 70,
  disk_warn: 70,
  gpu_warn: 70,
  temp_warn_c: 70,
};

function defaultSettings() {
  return {
    dim: false,
    shift: false,
    refresh_ms: 2000,
    panel: "gpu",
    thresholds: { ...defaultThresholds },
  };
}

function mergeDashboardSettings(current, update) {
  const next = { ...current, ...update };
  if (update.thresholds) {
    next.thresholds = { ...(current.thresholds || defaultThresholds), ...update.thresholds };
  }
  return next;
}

// iconOf names the sprite symbol an element draws, and fails when the sprite
// has no such symbol: a mistyped icon name renders an empty button, not an error.
function iconOf(element) {
  const href = element.children[0]?.children[0]?.getAttribute("href") ?? "";
  assert(href.startsWith("#icon-") && html.includes(`id="${href.slice(1)}"`), `icon ${JSON.stringify(href)} is not in the sprite`);
  return href.slice("#icon-".length);
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function flushMicrotasks() {
  for (let i = 0; i < 8; i += 1) {
    await Promise.resolve();
  }
}

function rowTitle(listId, index) {
  return document.getElementById(listId).children[index].children[0].children[0].textContent;
}

function rowSubtitle(listId, index) {
  return document.getElementById(listId).children[index].children[0].children[1]?.textContent || "";
}

function rowValue(listId, index) {
  return document.getElementById(listId).children[index].children[1].textContent;
}

function rowBar(listId, index) {
  return document.getElementById(listId).children[index].children[2];
}

function sparklineBars(id) {
  return document.getElementById(id).children;
}

function lastSparklineBar(id) {
  const bars = sparklineBars(id);
  return bars[bars.length - 1];
}

function deferredResponse(body, status = 200) {
  let resolve;
  const promise = new Promise((done) => {
    resolve = () => done(response(body, status));
  });
  return { promise, resolve };
}

const html = readFileSync(new URL("./static/index.html", import.meta.url), "utf8");
const app = readFileSync(new URL("./static/app.js", import.meta.url), "utf8");
const document = new Document(html);
let settings = defaultSettings();
let fakeNow = 1000;
let metricsRequests = 0;
let historyRequests = 0;
// sampleHistory is an /api/history body aligned to the real clock the sample
// metrics stamp themselves with: three closed 5 s buckets before the current
// one, the oldest carrying a CPU spike and a GPU gap (slow lane parked).
function sampleHistory() {
  const now = Date.now();
  const bucket = now - (now % 5000);
  return {
    step_seconds: 5,
    retention_seconds: 900,
    points: [
      { t: bucket - 15000, cpu: 95, mem: 40, gpu: null, net_rx: 2048, net_tx: 10, disk: null },
      { t: bucket - 10000, cpu: 20, mem: 41, gpu: 30, net_rx: 1024, net_tx: 10, disk: 1048576 },
      { t: bucket - 5000, cpu: 18, mem: 42, gpu: 31, net_rx: 512, net_tx: 10, disk: 4096 },
    ],
  };
}
let statusRequests = 0;
let quotaRequests = 0;
// quotaMode steers the main fetch stub's /api/quota branch: "rows" (default,
// configured with rows), "empty" (configured, no rows), "unconfigured"
// (configured:false), or "404" (older agent without the route).
let quotaMode = "rows";
let codexUsageRequests = 0;
let codexUsageMode = "rows";
let geminiUsageRequests = 0;
let geminiUsageMode = "rows";
let clientCheckRequests = 0;
let beaconRequests = 0;
let lastClientCheck = null;
let lastBeaconPath = "";
let lastBeaconBody = null;
let reloadCount = 0;
let unregisterCount = 0;
const deletedCacheKeys = [];
let nextTimeoutId = 1;
let nextIntervalId = 1;
const timeoutCallbacks = new Map();
const intervalCallbacks = new Map();
const windowListeners = new Map();
const localStorageValues = new Map();

function runTimeouts() {
	const callbacks = [...timeoutCallbacks.values()];
	timeoutCallbacks.clear();
	for (const callback of callbacks) {
		callback();
	}
}

function runIntervalsForDelay(delay) {
	for (const entry of intervalCallbacks.values()) {
		if (entry.delay === delay) {
			entry.callback();
		}
	}
}

function intervalCountForDelay(delay) {
	let count = 0;
	for (const entry of intervalCallbacks.values()) {
		if (entry.delay === delay) {
			count += 1;
		}
	}
	return count;
}

const context = {
	AbortController,
	Blob,
	console,
	document,
	  navigator: {
	    serviceWorker: {
	      addEventListener: () => {},
	      getRegistrations: async () => [{
	        unregister: async () => {
	          unregisterCount += 1;
	          return true;
	        },
	      }],
	      register: async () => ({}),
	    },
	    maxTouchPoints: 5,
	    sendBeacon: (path, body) => {
	      beaconRequests += 1;
	      lastBeaconPath = path;
	      lastBeaconBody = body;
	      return true;
	    },
	  },
  localStorage: {
    getItem: (key) => localStorageValues.get(key) ?? null,
    setItem: (key, value) => {
      localStorageValues.set(key, String(value));
    },
    removeItem: (key) => {
      localStorageValues.delete(key);
    },
  },
  caches: {
    keys: async () => ["sysmon-static-v90", "other-cache"],
    delete: async (key) => {
      deletedCacheKeys.push(key);
      return true;
    },
  },
  location: {
    reload: () => {
      reloadCount += 1;
    },
  },
  innerWidth: 390,
	innerHeight: 844,
	devicePixelRatio: 3,
  screen: {
    width: 390,
    height: 844,
    orientation: { type: "portrait-primary" },
  },
	matchMedia: (query) => ({ matches: query === "(display-mode: standalone)" }),
	addEventListener: (name, callback) => {
		if (!windowListeners.has(name)) {
			windowListeners.set(name, []);
		}
		windowListeners.get(name).push(callback);
	},
	dispatchWindow: (name, event = {}) => {
		for (const callback of windowListeners.get(name) || []) {
			callback(event);
		}
	},
	fetch: async (path, options = {}) => {
    if (path === "/api/metrics") {
      metricsRequests += 1;
      return response(sampleMetrics());
    }
    if (path === "/api/status") {
      statusRequests += 1;
      return response(sampleStatus());
    }
    if (path === "/api/history") {
      historyRequests += 1;
      return response(sampleHistory());
    }
    if (path === "/api/quota") {
      quotaRequests += 1;
      if (quotaMode === "404") {
        return response({ error: "not found" }, 404);
      }
      if (quotaMode === "unconfigured") {
        return response({ configured: false, source: "none", rows: [], stale: false });
      }
      if (quotaMode === "empty") {
        return response({ configured: true, source: "cache", rows: [], stale: true, error: "quota.json: not found" });
      }
      return response(sampleQuotaConfigured());
    }
    if (path === "/api/codex-usage") {
      codexUsageRequests += 1;
      if (codexUsageMode === "404") {
        return response({ error: "not found" }, 404);
      }
      if (codexUsageMode === "unconfigured") {
        return response({ configured: false, source: "none", rows: [], token_days: [], stale: false });
      }
      return response(sampleCodexUsageConfigured());
    }
    if (path === "/api/gemini-usage") {
      geminiUsageRequests += 1;
      if (geminiUsageMode === "404") {
        return response({ error: "not found" }, 404);
      }
      if (geminiUsageMode === "unconfigured") {
        return response({ configured: false, source: "none", rows: [], token_days: [], stale: false });
      }
      return response(sampleGeminiUsageConfigured());
    }
    if (path === "/api/settings" && options.method === "POST") {
      settings = mergeDashboardSettings(settings, JSON.parse(options.body));
      return response(settings);
    }
    if (path === "/api/settings") {
      return response(settings);
    }
    if (path === "/api/client-check" && options.method === "POST") {
      clientCheckRequests += 1;
      lastClientCheck = JSON.parse(options.body);
      return response({ seen: true, last_seen: new Date().toISOString(), ...lastClientCheck });
    }
    return response({ error: "not found" }, 404);
  },
	setInterval: (callback, delay) => {
		const id = nextIntervalId;
		nextIntervalId += 1;
		intervalCallbacks.set(id, { callback, delay });
		return id;
	},
	clearInterval: (id) => {
		intervalCallbacks.delete(id);
	},
  setTimeout: (callback) => {
    const id = nextTimeoutId;
    nextTimeoutId += 1;
    timeoutCallbacks.set(id, callback);
    return id;
  },
	clearTimeout: (id) => {
		timeoutCallbacks.delete(id);
	},
  runIntervalsForDelay,
	intervalCountForDelay,
	totalIntervalCount: () => intervalCallbacks.size,
  reloadCount: () => reloadCount,
  unregisterCount: () => unregisterCount,
  deletedCacheKeys: () => [...deletedCacheKeys],
	__sysmonNow: () => fakeNow,
};
context.window = context;

vm.runInNewContext(app, context, { filename: "static/app.js" });
document.dispatch("DOMContentLoaded");
await flushMicrotasks();
const initialPassiveClientCheck = { ...lastClientCheck };
const initialClientCheckRequestCount = clientCheckRequests;

const pageLink = (id) => document.pageLinks.find((button) => button.getAttribute("aria-controls") === id);
for (const [index, id] of ["livePage", "historyPage", "storagePage", "statusPage"].entries()) {
  await pageLink(id).click();
  assert(document.getElementById("pager").scrollLeft === index * 100, `navigation did not scroll to ${id}`);
  assert(pageLink(id).getAttribute("aria-current") === "page", `${id} was not marked current`);
  assert(document.getElementById(id).inert === false, `${id} stayed inert on activation`);
}
const pager = document.getElementById("pager");
pager.scrollLeft = 0;
await pager.dispatch("scroll");
assert(pageLink("livePage").getAttribute("aria-current") === "page", "swiping back did not select Live");
assert(document.getElementById("statusPage").inert === true, "off-screen status page stayed focusable");

// History: the agent's buckets seed the card sparklines and the History panel
// on the first paint, so a reopened app shows what happened while it was away.
assert(historyRequests === 1, `initial load fetched /api/history ${historyRequests} times, want 1`);
assert(document.getElementById("historyPanel").hidden === false, "history panel stayed hidden with agent history available");
assert(document.getElementById("historySummary").textContent === "last 1 min · peaks", "history summary did not describe the covered window");
{
  const rows = document.getElementById("historyList").children;
  assert(rows.length === 5, "history panel did not render one row per metric");
  assert(rows[0].children[0].textContent === "CPU", "history panel first row is not CPU");
  assert(rows[0].children[1].children.length === 90, "history strip did not render 90 slots");
  assert(rows[0].children[2].textContent === "95%", "history panel did not report the CPU spike as the window peak");
  assert(rows[3].children[2].textContent === "2.0KB/s", "history panel did not report the network peak rate");
  // DISK is log-scaled and never warning-coloured; its peak includes the live
  // frame (2.5MB/s + 125KB/s on nvme0n1), which outranks the agent's buckets.
  assert(rows[4].children[0].textContent === "DISK", "history panel last row is not DISK");
  assert(rows[4].children[2].textContent === "2.6MB/s", `history disk peak = ${rows[4].children[2].textContent}`);
  const diskBars = rows[4].children[1].children;
  const lastDisk = diskBars[diskBars.length - 1];
  assert(lastDisk.style.values.get("--c") === "var(--accent)", "disk history bar was not drawn in the neutral accent colour");
  // Bucket -15 s sits three slots before the newest, live one (four if the
  // live frame crossed a 5 s boundary after the history was built), so find
  // it by value and check its neighbours by position.
  const seeded = sparklineBars("memTrend").findIndex((bar) => bar.style.values.get("--h") === "40%");
  assert(seeded >= 19 && seeded <= 20, `memory sparkline was not seeded from agent history (slot ${seeded})`);
  assert(sparklineBars("gpuTrend")[seeded].classList.contains("unavailable"), "a gap in agent history did not render as a muted bar");
  assert(sparklineBars("gpuTrend")[seeded + 1].style.values.get("--h") === "30%", "GPU sparkline was not seeded from agent history");
}

assert(document.getElementById("hostname").textContent === "labbox", "hostname did not render");
assert(document.getElementById("cpuValue").textContent === "37%", "CPU gauge did not render");
assert(document.getElementById("cpuSub").textContent === "3.6/5.2GHz", "CPU gauge sub did not render live/boost clock pair");
assert(!document.getElementById("cpuGauge").classList.contains("hide-inner"), "available CPU clock did not show the inner ring");
assert(document.getElementById("cpuGauge").style.values.get("--inner-p") === String(3600 / 5200 * 100), "CPU clock inner ring fill did not scale clock against max clock");
assert(document.getElementById("cpuGauge").style.values.get("--inner-c") === "var(--accent)", "CPU clock inner ring did not use the steady accent color");
assert(document.getElementById("cpuDetail").textContent === "52°C · 54 / 89 W", "CPU card detail did not render temp + core/package power pair");
assert(document.getElementById("cpuNote").textContent === "Busy Threads 2/8", "CPU note row did not render the busy count");
assert(document.getElementById("cpuNote").classList.contains("busy"), "busy threads did not colour the CPU note row");
assert(document.getElementById("cpuCores").children.length === 1 && document.getElementById("cpuCores").children[0].children.length === 8, "CPU core grid did not render one bar per core");
assert(document.getElementById("memValue").textContent === "50%", "memory gauge did not render");
assert(document.getElementById("memSub").textContent === "8.0/16G", "memory gauge sub did not render used/total");
assert(!document.getElementById("memGauge").classList.contains("hide-inner"), "available RAM speed did not show the inner ring");
assert(document.getElementById("memGauge").style.values.get("--inner-p") === String((5600 - 4800) / (6000 - 4800) * 100), "RAM speed inner ring did not scale JEDEC -> rated");
assert(document.getElementById("memGauge").style.values.get("--inner-c") === "var(--warn)", "RAM running below its rated profile did not warn");
assert(document.getElementById("memDetail").textContent === "2.0 GB swap", "memory card detail did not render swap");
// Memory pressure reads "Pressure <level>" on every OS; only the tooltip and
// the alert name the reading behind it (Linux stall, Windows commit).
assert(document.getElementById("memNote").textContent === "Pressure low", "memory card note did not render the pressure level");
assert(!document.getElementById("memNote").classList.contains("warn") && !document.getElementById("memNote").classList.contains("crit"), "low memory pressure was coloured");
assert(document.getElementById("memNote").title === "Stall some 0.4%, full 0.0% (10 s average). High from stall some 10%, critical from stall full 10%. CPU stall some 1.3%. IO stall some 12%, full 3.5%.", `memory pressure title = ${document.getElementById("memNote").title}`);
{
  const memNote = () => document.getElementById("memNote");
  const firstAlert = () => document.getElementById("alertsList").children[0]?.textContent;
  // A Windows host: no PSI, so the level comes from commit charge.
  const windowsHost = (percent) => {
    const metrics = sampleMetrics();
    metrics.pressure = { available: false, error: "Windows keeps no pressure stall accounting; see memory_commit" };
    metrics.memory_commit = { available: true, used_bytes: Math.round(64424509440 * percent / 100), total_bytes: 64424509440, percent };
    return metrics;
  };
  context.render(windowsHost(63));
  assert(memNote().textContent === "Pressure low", "a Windows host at 63% commit did not read Pressure low");
  assert(memNote().title === "Commit 63%: 38 GB of the 60 GB commit limit (RAM plus page files). High from commit 80%, critical from commit 90%.", `commit title = ${memNote().title}`);
  assert(document.getElementById("alertsChip").hidden === true, "low commit raised an alert");
  context.render(windowsHost(85));
  assert(memNote().textContent === "Pressure high" && memNote().classList.contains("warn") && !memNote().classList.contains("crit"), "85% commit did not read Pressure high in the warning colour");
  assert(document.getElementById("alertsChip").hidden === true, "high (not critical) commit raised an alert");
  context.render(windowsHost(93.33));
  assert(memNote().textContent === "Pressure critical" && memNote().classList.contains("crit") && !memNote().classList.contains("warn"), "93% commit did not read Pressure critical in the critical colour");
  assert(document.getElementById("alertsChip").hidden === false, "commit near its limit did not raise an alert");
  assert(firstAlert() === "Memory pressure critical (commit 93%)", `commit alert = ${firstAlert()}`);
  // A Linux host: a "some" stall makes it high, a "full" stall critical.
  const someStall = sampleMetrics();
  someStall.pressure.memory_some = { available: true, value: 12.5, unit: "%" };
  context.render(someStall);
  assert(memNote().textContent === "Pressure high" && memNote().classList.contains("warn"), "a 12.5% some stall did not read Pressure high");
  assert(document.getElementById("alertsChip").hidden === true, "a some stall raised an alert");
  const stalled = sampleMetrics();
  stalled.pressure.memory_some = { available: true, value: 20, unit: "%" };
  stalled.pressure.memory_full = { available: true, value: 14.2, unit: "%" };
  context.render(stalled);
  assert(memNote().textContent === "Pressure critical" && memNote().classList.contains("crit"), "a 14% full stall did not read Pressure critical");
  assert(firstAlert() === "Memory pressure critical (stall full 14%)", `stall alert = ${firstAlert()}`);
  // A host reporting neither leaves the row empty.
  const neither = sampleMetrics();
  neither.pressure = { available: false, error: "kernel exposes no /proc/pressure (CONFIG_PSI off)" };
  context.render(neither);
  assert(memNote().textContent === "" && memNote().title === "" && !memNote().classList.contains("warn") && !memNote().classList.contains("crit"), "a host with no pressure reading left text or colour in the RAM note");
  context.render(sampleMetrics());
  assert(document.getElementById("alertsChip").hidden === true, "pressure alerts did not clear");
  assert(memNote().textContent === "Pressure low" && !memNote().classList.contains("crit"), "pressure did not return to low");
}
assert(document.getElementById("gpuValue").textContent === "25%", "GPU gauge did not render");
assert(document.getElementById("gpuSub").textContent === "2.0/8.0G", "GPU gauge sub did not render VRAM used/total");
assert(document.getElementById("gpuDetail").textContent === "49°C · 112 W", "GPU card detail did not render temp + power");
const hotspotMetrics = sampleMetrics();
hotspotMetrics.gpu.devices[0].hotspot_temperature_celsius = { available: true, value: 82, unit: "C" };
context.render(hotspotMetrics);
assert(document.getElementById("gpuDetail").textContent === "49\u00b0C \u00b7 112 W", "the hotspot left the GPU detail row");
assert(document.getElementById("gpuNote").textContent === "Hotspot 82\u00b0C", "GPU hotspot was not labeled on the note row");
assert(document.getElementById("gpuNote").children[0].className === "gpu-hotspot-detail", "hotspot below the guard's warn line did not use neutral styling");
assert(!document.getElementById("gpuDetail").classList.contains("warn"), "hotspot added a core temperature warning");
// The hotspot colours by the guard's lines (defaults 90/95 without gpu_guard),
// and only its own span: the core reading beside it is a different sensor.
hotspotMetrics.gpu.devices[0].hotspot_temperature_celsius = { available: true, value: 91, unit: "C" };
context.render(hotspotMetrics);
assert(document.getElementById("gpuNote").children[0].className === "gpu-hotspot-detail warn", "hotspot over the default warn line was not coloured warn");
assert(!document.getElementById("gpuDetail").classList.contains("warn"), "a hot hotspot coloured the core reading");
hotspotMetrics.gpu.devices[0].hotspot_temperature_celsius = { available: true, value: 96, unit: "C" };
context.render(hotspotMetrics);
assert(document.getElementById("gpuNote").children[0].className === "gpu-hotspot-detail crit", "hotspot over the default critical line was not coloured critical");
hotspotMetrics.gpu_guard = { mode: "warn", level: "ok", source: "hotspot", thresholds: { warn_c: 85, critical_c: 97, delta_warn_c: 25 } };
context.render(hotspotMetrics);
assert(document.getElementById("gpuNote").children[0].className === "gpu-hotspot-detail warn", "hotspot colour did not follow the guard's own lines");
delete hotspotMetrics.gpu_guard;
hotspotMetrics.gpu.devices[0].hotspot_temperature_celsius = { available: false, unit: "C" };
context.render(hotspotMetrics);
assert(document.getElementById("gpuNote").textContent === "", "missing hotspot stayed visible");
// VRAM (memory junction) sits after the hotspot, coloured by its own lines
// (defaults 100/106 without gpu_guard).
hotspotMetrics.gpu.devices[0].hotspot_temperature_celsius = { available: true, value: 82, unit: "C" };
hotspotMetrics.gpu.devices[0].vram_temperature_celsius = { available: true, value: 94, unit: "C" };
context.render(hotspotMetrics);
assert(document.getElementById("gpuNote").textContent === "Hotspot 82\u00b0C \u00b7 VRAM 94\u00b0C", "GPU VRAM was not labeled after the hotspot");
assert(document.getElementById("gpuNote").children[1].className === "gpu-vram-detail", "VRAM below its warn line did not use neutral styling");
hotspotMetrics.gpu.devices[0].vram_temperature_celsius = { available: true, value: 101, unit: "C" };
context.render(hotspotMetrics);
assert(document.getElementById("gpuNote").children[1].className === "gpu-vram-detail warn", "VRAM over the default warn line was not coloured warn");
assert(document.getElementById("gpuNote").children[0].className === "gpu-hotspot-detail", "a hot VRAM coloured the hotspot");
hotspotMetrics.gpu_guard = { mode: "warn", level: "ok", source: "hotspot", thresholds: { warn_c: 90, critical_c: 95, delta_warn_c: 20, vram_warn_c: 96, vram_critical_c: 100 } };
context.render(hotspotMetrics);
assert(document.getElementById("gpuNote").children[1].className === "gpu-vram-detail crit", "VRAM colour did not follow the guard's own lines");
delete hotspotMetrics.gpu_guard;
hotspotMetrics.gpu.devices[0].hotspot_temperature_celsius = { available: false, unit: "C" };
context.render(hotspotMetrics);
assert(document.getElementById("gpuNote").textContent === "VRAM 101\u00b0C", "VRAM without a hotspot did not render alone");
assert(document.getElementById("gpuDetail").textContent === "49\u00b0C \u00b7 112 W", "GPU detail row changed with the note row");
context.render(sampleMetrics());

{
  // GPU guard: warn lists the guard's message (so the chip shows on every
  // page); critical also raises the full-screen alarm, which a tap hides for
  // a minute while the host stays critical.
  const guardFrame = (guard) => {
    const metrics = sampleMetrics();
    metrics.gpu_guard = {
      mode: "warn",
      source: "hotspot",
      gpu: "NVIDIA GeForce RTX 4090",
      hotspot_celsius: { available: true, value: 96.4, unit: "C" },
      core_celsius: { available: true, value: 70, unit: "C" },
      delta_celsius: { available: true, value: 26.4, unit: "C" },
      power_watts: { available: true, value: 431.2, unit: "W" },
      thresholds: { warn_c: 90, critical_c: 95, delta_warn_c: 25 },
      action: "none",
      updated_at: new Date(fakeNow).toISOString(),
      ...guard,
    };
    return metrics;
  };
  const alarm = document.getElementById("gpuAlarm");
  const alertTexts = () => Array.from(document.getElementById("alertsList").children).map((row) => row.textContent);

  context.render(guardFrame({ level: "ok" }));
  assert(alarm.hidden === true, "an ok guard showed the alarm");
  assert(document.getElementById("alertsChip").hidden === true, "an ok guard raised an alert");

  context.render(guardFrame({ level: "warn", reasons: ["hotspot_warn"], message: "GPU hotspot 91\u00b0C, warning at 90\u00b0C", hotspot_celsius: { available: true, value: 91, unit: "C" } }));
  assert(alarm.hidden === true, "a guard warning showed the full-screen alarm");
  assert(document.getElementById("alertsChip").hidden === false, "a guard warning did not raise the alerts chip");
  assert(alertTexts()[0] === "GPU hotspot 91\u00b0C, warning at 90\u00b0C", `guard warning alert = ${alertTexts()[0]}`);

  context.render(guardFrame({ level: "warn", reasons: ["delta_warn"], message: "GPU hotspot is 26\u00b0C above the core under load (warning at 25\u00b0C): poor thermal contact?" }));
  assert(alertTexts().length === 1 && alertTexts()[0].endsWith("poor thermal contact?"), `contact-only warning = ${alertTexts()}`);

  context.render(guardFrame({ level: "warn", reasons: ["hotspot_warn", "delta_warn"], message: "GPU hotspot 92\u00b0C, warning at 90\u00b0C" }));
  assert(alertTexts().length === 2, `hotspot + contact warning listed ${alertTexts().length} rows`);
  assert(alertTexts()[1] === "GPU hotspot is 26\u00b0C above the core under load (warning at 25\u00b0C): poor thermal contact?", `contact warning beside a hot hotspot = ${alertTexts()[1]}`);

  const critical = { level: "critical", reasons: ["hotspot_critical"], message: "GPU hotspot 96\u00b0C, critical at 95\u00b0C", last_action: "would_limit_power" };
  context.render(guardFrame(critical));
  assert(alarm.hidden === false, "a critical guard did not show the alarm");
  assert(document.getElementById("gpuAlarmHost").textContent === sampleMetrics().hostname, "the alarm did not name the host");
  assert(document.getElementById("gpuAlarmTitle").textContent === "GPU hotspot 96\u00b0C", `alarm title = ${document.getElementById("gpuAlarmTitle").textContent}`);
  assert(document.getElementById("gpuAlarmReadings").textContent === "core 70\u00b0C \u00b7 delta 26\u00b0C \u00b7 431 W", `alarm readings = ${document.getElementById("gpuAlarmReadings").textContent}`);
  assert(document.getElementById("gpuAlarmMessage").textContent === "GPU hotspot 96\u00b0C, critical at 95\u00b0C", "the alarm lost the guard's message");
  assert(document.getElementById("gpuAlarmAction").textContent === "Warn mode: nothing changed. Act mode would lower the power limit.", `warn-mode action = ${document.getElementById("gpuAlarmAction").textContent}`);
  assert(alertTexts()[0] === "GPU hotspot 96\u00b0C, critical at 95\u00b0C", "a critical guard was not also listed as an alert");

  context.render(guardFrame({ ...critical, mode: "act", action: "power_limited", last_action: "limit_power" }));
  assert(document.getElementById("gpuAlarmAction").textContent === "Power limit at minimum. GPU apps end if it stays critical.", "act mode did not report the lowered limit");
  context.render(guardFrame({ ...critical, mode: "act", action: "apps_stopped", last_action: "stop_apps" }));
  assert(document.getElementById("gpuAlarmAction").textContent === "Power limit at minimum and GPU apps ended.", "act mode did not report the ended apps");
  context.render(guardFrame({ ...critical, mode: "act", action: "power_limited", action_error: "nvidia-smi: Insufficient Permissions" }));
  assert(document.getElementById("gpuAlarmAction").textContent === "The guard's action failed: nvidia-smi: Insufficient Permissions", "a failed action was not shown");
  context.render(guardFrame({ ...critical, source: "core", core_celsius: { available: true, value: 89, unit: "C" }, hotspot_celsius: { available: false, unit: "C" }, delta_celsius: { available: false, unit: "C" } }));
  assert(document.getElementById("gpuAlarmTitle").textContent === "GPU core 89\u00b0C", "a core-only alarm named the hotspot");
  assert(document.getElementById("gpuAlarmReadings").textContent === "431 W", "a core-only alarm repeated the core as a reading");
  // A memory-junction episode leads with the memory and lists the die.
  const vramCritical = {
    ...critical,
    reasons: ["vram_critical"],
    message: "GPU memory (VRAM) 108°C, critical at 106°C",
    hotspot_celsius: { available: true, value: 84, unit: "C" },
    vram_celsius: { available: true, value: 108, unit: "C" },
  };
  context.render(guardFrame(vramCritical));
  assert(document.getElementById("gpuAlarmTitle").textContent === "GPU memory 108°C", `memory alarm title = ${document.getElementById("gpuAlarmTitle").textContent}`);
  assert(document.getElementById("gpuAlarmReadings").textContent === "hotspot 84°C · core 70°C · 431 W", `memory alarm readings = ${document.getElementById("gpuAlarmReadings").textContent}`);
  assert(alertTexts().length === 1 && alertTexts()[0] === "GPU memory (VRAM) 108°C, critical at 106°C", `memory-only alerts = ${alertTexts()}`);
  // With the hotspot leading, a hot memory gets its own alert line and a
  // reading on the alarm.
  context.render(guardFrame({ ...critical, reasons: ["hotspot_critical", "vram_warn"], vram_celsius: { available: true, value: 101, unit: "C" } }));
  assert(document.getElementById("gpuAlarmTitle").textContent === "GPU hotspot 96°C", "a hotspot episode lost its title to a warm memory");
  assert(document.getElementById("gpuAlarmReadings").textContent === "core 70°C · delta 26°C · VRAM 101°C · 431 W", `hotspot alarm with VRAM = ${document.getElementById("gpuAlarmReadings").textContent}`);
  assert(alertTexts()[1] === "GPU memory (VRAM) 101°C, warning at 100°C", `memory beside a hot die = ${alertTexts()[1]}`);

  // The button's click bubbles to the overlay in a browser; the fixture has no
  // bubbling, so the tap lands on the overlay itself.
  await alarm.click();
  assert(alarm.hidden === true, "a tap did not hide the alarm");
  context.render(guardFrame(critical));
  assert(alarm.hidden === true, "the alarm came back inside its snooze minute");
  assert(document.getElementById("alertsChip").hidden === false, "a snoozed alarm cleared the alert");
  fakeNow += 61_000;
  context.render(guardFrame(critical));
  assert(alarm.hidden === false, "the alarm did not return after a minute while still critical");
  await alarm.click();
  context.render(guardFrame({ level: "warn", reasons: ["hotspot_warn"], message: "GPU hotspot 88\u00b0C, cooling after reaching the critical 95\u00b0C" }));
  assert(alarm.hidden === true, "the alarm stayed after the guard left critical");
  context.render(guardFrame(critical));
  assert(alarm.hidden === false, "a snooze from the last episode hid the next one");
  for (const callback of document.listeners.keydown || []) {
    callback({ key: "Escape", preventDefault() {} });
  }
  assert(alarm.hidden === true, "Escape did not hide the alarm");
  context.render(sampleMetrics());
  assert(alarm.hidden === true && document.getElementById("alertsChip").hidden === true, "a host without a guard kept the alarm or its alert");
  fakeNow -= 61_000;
}

assert(document.getElementById("netValue").textContent === "2.0", `NET gauge download = ${document.getElementById("netValue").textContent}`);
assert(document.getElementById("netUnit").textContent === "↓ KB/s" && document.getElementById("netUnit").hidden === false, "NET gauge did not show the download unit above the number");
assert(document.getElementById("netSub").textContent === "↑1.0KB/s", `NET gauge upload = ${document.getElementById("netSub").textContent}`);
assert(document.getElementById("cpuName").textContent === "AMD Ryzen 9 7950X", "CPU identity line did not render the CPU model");
assert(document.getElementById("gpuName").textContent === "GPU 0", "GPU identity line did not render the GPU model");
assert(document.getElementById("memName").textContent === "DDR5 · 5600/6000 EXPO", "RAM identity line did not render type + running/rated speed");
assert(document.getElementById("memGauge").title === "Running 5600 MT/s, rated 6000 MT/s (EXPO), JEDEC 4800 MT/s", "RAM gauge tooltip did not spell out the speed comparison");
assert(document.getElementById("netName").textContent === "BiBi-Pro-Max" && iconOf(document.getElementById("netName")) === "wifi", "NET identity line did not render the Wi-Fi icon + SSID");
{
  const wired = sampleMetrics();
  const wifi = sampleMetrics();
  wifi.network.uplink.wifi_band = "2.4GHz";
  wifi.network.uplink.wifi_channel = 6;
  context.render(wifi);
  assert(document.getElementById("netName").textContent === "BiBi-Pro-Max 2.4GHz/Ch 6", "NET identity line did not render the Wi-Fi band and channel");
  delete wifi.network.uplink.wifi_band;
  context.render(wifi);
  assert(document.getElementById("netName").textContent === "BiBi-Pro-Max Ch 6", "NET identity line dropped a known channel when the band was unavailable");
  wired.network.uplink = { available: true, kind: "ethernet", name: "Ethernet · 2.5 Gb/s" };
  context.render(wired);
  assert(document.getElementById("netName").textContent === "Ethernet · 2.5 Gb/s" && iconOf(document.getElementById("netName")) === "ethernet", "NET identity line did not render the Ethernet icon + link speed");
  wired.network.uplink = { available: false };
  context.render(wired);
  assert(document.getElementById("netName").textContent === "" && document.getElementById("netName").children.length === 0, "an absent uplink did not leave the NET identity line blank");
  context.render(sampleMetrics());
}
// Internet latency (net_latency.go) has the NET card's detail row, with the
// window in the tooltip; the identity line stays the uplink alone.
{
  const netName = document.getElementById("netName");
  const netLatency = document.getElementById("netDetail");
  const probed = sampleMetrics();
  probed.network.latency = {
    available: true, target: "1.1.1.1:443", method: "tcp-connect", interval_seconds: 5, window_seconds: 300,
    last_ms: { available: true, value: 12.4, unit: "ms" },
    avg_ms: { available: true, value: 13.6, unit: "ms" },
    min_ms: { available: true, value: 4.25, unit: "ms" },
    max_ms: { available: true, value: 31, unit: "ms" },
    loss_percent: { available: true, value: 0, unit: "%" },
    probes: 60, failures: 0, updated_at: new Date(fakeNow).toISOString(),
  };
  context.render(probed);
  assert(netName.textContent === "BiBi-Pro-Max" && iconOf(netName) === "wifi", `NET identity line with latency = ${JSON.stringify(netName.textContent)}`);
  assert(netLatency.textContent === "Ping 12ms", `NET latency row = ${JSON.stringify(netLatency.textContent)}`);
  assert(!netLatency.classList.contains("warn") && !netLatency.classList.contains("crit"), "a healthy latency was coloured");
  assert(netLatency.title.includes("TCP connect to 1.1.1.1:443") && netLatency.title.includes("avg 14 ms, min 4.3, max 31") && netLatency.title.includes("Loss 0% of 60 probes"), `latency title = ${netLatency.title}`);
  const firstKey = netLatency.dataset.latency;
  netLatency.textContent = "sentinel";
  context.render(probed);
  assert(netLatency.textContent === "sentinel" && netLatency.dataset.latency === firstKey, "an unchanged latency rewrote the aria-live NET row");

  probed.network.latency.loss_percent = { available: true, value: 3.3, unit: "%" };
  probed.network.latency.failures = 2;
  context.render(probed);
  assert(netLatency.textContent === "Ping 12ms \u00b7 3.3% loss", `NET row with loss = ${netLatency.textContent}`);
  assert(netLatency.classList.contains("warn"), "loss did not colour the latency warn");

  probed.network.latency.last_ms = { available: false, unit: "ms", error: "connection refused" };
  context.render(probed);
  assert(netLatency.textContent === "Ping · no reply" && netLatency.classList.contains("crit") && !netLatency.classList.contains("warn"), `NET row after a failed probe = ${netLatency.textContent}`);
  assert(netLatency.title.includes("Last probe failed: connection refused"), `failed probe title = ${netLatency.title}`);

  probed.network.uplink = { available: false };
  context.render(probed);
  assert(netName.textContent === "" && netLatency.textContent === "Ping · no reply", `latency without an uplink = ${JSON.stringify(netLatency.textContent)}`);

  // Before the first probe, and with the prober off, the row reads "--".
  const waiting = sampleMetrics();
  waiting.network.latency = { available: false, target: "1.1.1.1:443", method: "tcp-connect", interval_seconds: 5, window_seconds: 300, probes: 0, failures: 0, error: "waiting for the first probe" };
  context.render(waiting);
  assert(netName.textContent === "BiBi-Pro-Max" && netLatency.textContent === "--" && netLatency.title === "" && !netLatency.classList.contains("crit"), "a waiting prober did not leave the NET row empty");
  context.render(sampleMetrics());
  assert(netName.textContent === "BiBi-Pro-Max" && netLatency.textContent === "--", "no latency did not leave the NET row empty");
}
// Docker containers (docker.go): a Status panel only with -docker.
{
  const panel = document.getElementById("dockerPanel");
  const list = document.getElementById("dockerList");
  const summary = document.getElementById("dockerSummary");
  assert(panel.hidden === true, "Docker panel showed without metrics.docker");
  const withDocker = sampleMetrics();
  withDocker.docker = {
    available: true, endpoint: "unix:///var/run/docker.sock", total: 3, running: 2, updated_at: "2026-11-25T10:00:00Z",
    containers: [
      { id: "0123456789ab", name: "web", image: "nginx:latest", state: "running", status: "Up 6 days (healthy)", health: "healthy", uptime_seconds: 518400,
        cpu_percent: { available: true, value: 92.4, unit: "%" },
        memory: { available: true, used_bytes: 209715200, total_bytes: 1073741824, percent: 19.53 } },
      { id: "123456789abc", name: "db", image: "postgres:17", state: "running", status: "Up 2 weeks", uptime_seconds: 1209600,
        cpu_percent: { available: false, unit: "%", error: "CPU is warming up" },
        memory: { available: true, used_bytes: 52428800, total_bytes: 2147483648, percent: 2.44 } },
      { id: "23456789abcd", name: "old", image: "busybox", state: "exited", status: "Exited (0) 2 hours ago",
        cpu_percent: { available: false, unit: "%", error: "container is exited" },
        memory: { available: false, error: "container is exited" } },
    ],
  };
  context.render(withDocker);
  assert(panel.hidden === false && summary.textContent === "2/3 running", `Docker panel summary = ${summary.textContent}`);
  assert(list.children.length === 3, `Docker rows = ${list.children.length}`);
  const [web, db, old] = list.children;
  assert(web.textContent.startsWith("web92%") && web.textContent.includes("healthy \u00b7 Up 6 days \u00b7 nginx:latest") && !web.textContent.includes("(healthy)"), `web row = ${web.textContent}`);
  assert(web.textContent.endsWith("nginx:latest200 MB / 1.0 GB"), `web memory = ${web.textContent}`);
  assert(web.children[0].children[1].style.color === "var(--bad)", `busy container CPU colour = ${web.children[0].children[1].style.color}`);
  assert(db.textContent.startsWith("db--") && db.children[0].children[1].title === "CPU is warming up", `db row = ${db.textContent}`);
  assert(old.className === "docker-row stopped" && old.textContent.includes("Exited (0) 2 hours ago \u00b7 busybox"), `exited row = ${old.className} ${old.textContent}`);
  const firstRow = list.children[0];
  context.render(withDocker);
  assert(list.children[0] === firstRow, "an unchanged Docker pass rebuilt the rows");

  withDocker.docker = { available: false, endpoint: "unix:///var/run/docker.sock", total: 0, running: 0, updated_at: "2026-11-25T10:00:15Z", error: "permission denied on /var/run/docker.sock: the agent's account needs read access" };
  context.render(withDocker);
  assert(panel.hidden === false && summary.textContent === "unavailable" && list.textContent.startsWith("permission denied"), `Docker error = ${summary.textContent} ${list.textContent}`);
  context.render(sampleMetrics());
  assert(panel.hidden === true && list.children.length === 0, "Docker panel stayed after metrics.docker went away");
}
assert(document.getElementById("storagePanel").hidden === false, "storage panel did not show for available devices");
assert(document.getElementById("storageSummary").textContent === "3 drives", "storage panel summary did not render drive count");
{
  const storageRows = document.getElementById("storageList").children;
  assert(storageRows.length === 3, "storage panel did not render one row per device");
  assert(storageRows[0].className === "storage-row", "storage row class did not render");
  // First device: model · name · size identity, mountpoint caption, used/total.
  assert(storageRows[0].children[0].children[0].textContent === "CT4000T705SSD3 · nvme0n1 · 3.6 TB", "storage row 0 identity did not render model · name · size");
  assert(storageRows[0].children[0].children[1].textContent === "46°C", "storage row 0 temperature did not render");
  assert(storageRows[0].children[2].children[0].textContent === "/", "storage row 0 mountpoint caption did not render");
  assert(storageRows[0].children[2].children[1].textContent === "250 B / 1000 B", "storage row 0 capacity did not render used/total");
  assert(storageRows[0].children[3]?.className === "storage-io", "storage row 0 did not render its throughput");
  assert(storageRows[0].children[3].textContent === "read 2.5MB/s · write 125KB/s", `storage row 0 throughput = ${storageRows[0].children[3].textContent}`);
  // Second device: unmounted -> "no mounted filesystems" caption + em dash.
  assert(storageRows[1].children[0].children[1].textContent === "41°C", "storage row 1 temperature did not render");
  assert(storageRows[1].children[2].children[0].textContent === "no mounted filesystems", "storage row 1 did not render the unmounted caption");
  assert(storageRows[1].children[2].children[1].textContent === "—", "storage row 1 unmounted capacity did not render em dash");
  assert(storageRows[1].children.length === 3, "storage row with a temperature grew a note");
  // Third device: a USB bridge hides the temperature; the row says why, in place.
  assert(storageRows[2].children[0].children[1].textContent === "--", "storage row 2 did not render a missing temperature as --");
  assert(storageRows[2].children[3]?.className === "storage-note", "storage row 2 did not render its temperature note");
  assert(storageRows[2].children[3].textContent === "No temperature: USB enclosure: bridge does not expose live SMART temperature", "storage row 2 note did not name the reason");
}
assert(document.getElementById("netNote").textContent === "Tailscale", "NET card note did not render the Tailscale label");
{
  const netChildren = document.getElementById("netNote").children;
  assert(netChildren.length === 3, "NET card note did not render a Tailscale label plus two status pills");
  assert(netChildren[0].textContent === "Tailscale", "NET card note did not lead with the 'Tailscale' label");
  const tsPills = [netChildren[1], netChildren[2]];
  assert(tsPills[0].getAttribute("aria-label") === "Tailscale online", "NET Tailscale pill did not report online state");
  assert(tsPills[0].classList.values.has("ts-on") === true, "NET Tailscale pill was not coloured online");
  assert(tsPills[1].getAttribute("aria-label") === "Exit node off", "NET exit-node pill did not report off state");
  assert(tsPills[1].classList.values.has("ts-dim") === true, "NET exit-node pill was not coloured off");
}
assert(sparklineBars("memTrend").length === 24, "memory sparkline did not render fixed sample slots");
assert(sparklineBars("gpuTrend").length === 24, "GPU sparkline did not render fixed sample slots");
assert(sparklineBars("netTrend").length === 24, "network sparkline did not render fixed sample slots");
assert(lastSparklineBar("memTrend").style.values.get("--h") === "50%", "memory sparkline did not render latest value");
assert(lastSparklineBar("gpuTrend").style.values.get("--h") === "25%", "GPU sparkline did not render latest value");
assert(lastSparklineBar("netTrend").style.values.get("--h") === "6%", "network sparkline did not render floored latest value");
assert(document.getElementById("updatedAt").textContent.endsWith("/ 0s / 142ms"), "metric timestamp did not include sample age and collection duration");
assert(document.getElementById("alertsPanel").hidden === true, "healthy metrics showed threshold alerts panel");
assert(document.getElementById("alertsChip").hidden === true, "healthy metrics showed the alerts chip");
assert(document.getElementById("issuesPanel").hidden === true, "healthy metrics showed collector issues panel");
assert(document.getElementById("agentMeta").textContent === "up 1h 2m / saved / app", "agent status metadata did not render");

// --- build-channel badge + dev-build update suppression ---------------------
// A status with no version at all (older agents) must not guess a channel.
assert(document.getElementById("agentVersion").hidden === true, "missing version rendered a build badge");

context.renderStatus({ ...sampleStatus(), version: "v0.1.4", update_check_supported: true });
assert(document.getElementById("agentVersion").hidden === false, "release version did not show the build badge");
assert(document.getElementById("agentVersion").textContent === "0.1.4", "release build badge did not show just the number");
assert(document.getElementById("agentVersion").title === "Running release v0.1.4", "release build badge title did not name the version");
assert(document.getElementById("agentVersion").classList.contains("is-release"), "release build badge missing is-release class");
assert(!document.getElementById("agentVersion").classList.contains("is-dev"), "release build badge kept the is-dev class");
// A release on this app's own dashboard build needs no second badge.
const ownBuild = sampleStatus().dashboard_build;
assert(document.getElementById("buildToken").hidden === true, "a release on this app's own build still showed a build badge");
// A versionless agent (and a dev build, below) is told apart by its build.
context.renderAgentVersion(null);
context.renderBuildToken(sampleStatus());
assert(document.getElementById("buildToken").hidden === false, "the host's dashboard build was not shown");
assert(document.getElementById("buildToken").textContent === ownBuild.replace("sysmon-static-", ""), "build badge did not shorten the token to vNNN");
assert(document.getElementById("buildToken").title === `Dashboard build ${ownBuild}`, "build badge title did not name the full token");
context.renderBuildToken({ version: "dev" });
assert(document.getElementById("buildToken").hidden === true, "a status without a dashboard build showed a build badge");
context.renderBuildToken(sampleStatus());

// A release build with an update available shows the banner as usual.
context.renderStatus({
  ...sampleStatus(),
  version: "v0.1.4",
  update_check_supported: true,
  update: { available: true, latest_version: "v0.2.0" },
});
assert(document.getElementById("updatePanel").hidden === false, "release build did not show the update banner");
assert(document.getElementById("updateText").textContent === "Sysmon v0.2.0 is available.", "update banner text did not render");

// A dev build shows the "dev" badge and NO update UI, even when the server
// reports an update available — it can never self-update, so a banner (or an
// update-failed warning) would be noise the user cannot act on.
context.renderStatus({
  ...sampleStatus(),
  version: "dev",
  update_check_supported: true,
  update: { available: true, latest_version: "v0.2.0" },
});
assert(document.getElementById("agentVersion").textContent === "dev", "dev build badge text did not render");
assert(document.getElementById("agentVersion").classList.contains("is-dev"), "dev build badge missing is-dev class");
assert(!document.getElementById("agentVersion").classList.contains("is-release"), "dev build badge kept the is-release class");
assert(document.getElementById("updatePanel").hidden === true, "dev build showed an update banner it can never act on");

// The error path is suppressed on dev builds too.
context.showUpdateError({ error: "boom" }, 502);
assert(document.getElementById("updatePanel").hidden === true, "dev build surfaced an update-failed warning");

// --- the "Updating..." box must never become a trap -------------------------
// It disables the apply button, so if state.updateApplying is ever left set the
// panel is permanently stuck and unclickable.
// A version tag no other test uses: dismissUpdate persists a per-version key
// into the shared localStorage stub, and reusing v0.2.0 here would silently
// suppress the banner in the dedicated update-banner test further down.
const releaseApplying = { ...sampleStatus(), version: "v0.1.4", update_check_supported: true, update: { available: true, latest_version: "v0.9.9" } };
context.renderStatus(releaseApplying);
context.beginUpdateApplying();
context.renderUpdatePanel(releaseApplying);
assert(document.getElementById("updatePanel").hidden === false, "applying state did not show the panel");
assert(document.getElementById("updateApplyBtn").disabled === true, "applying state left the apply button enabled");
assert(document.getElementById("updateDismissBtn").disabled !== true, "applying state disabled the dismiss button, leaving no way out");

// Dismiss must escape the applying state, not be swallowed by its early return.
context.dismissUpdate();
assert(document.getElementById("updatePanel").hidden === true, "dismiss did not close the panel while applying");
context.renderUpdatePanel(releaseApplying);
assert(document.getElementById("updatePanel").hidden === true, "panel reappeared after dismiss - applying state was not cleared");

// The agent coming back on a different version must also clear the state, so a
// completed update does not depend on the service-worker reload firing.
context.beginUpdateApplying();
context.renderUpdatePanel(releaseApplying);
assert(document.getElementById("updatePanel").hidden === false, "applying state did not re-enter");
context.renderStatus({ ...releaseApplying, version: "v0.9.9", update: { available: false } });
assert(document.getElementById("updatePanel").hidden === true, "a landed update (new version) did not leave the applying state");
assert(document.getElementById("updateApplyBtn").disabled === false, "apply button stayed disabled after the update landed");

// The Linux root updater reports each run in update.last_apply. A run that
// finished after the tap belongs to it: a failure ends the wait at once with
// the updater's reason, instead of after the watchdog. An earlier run's result
// must not.
const linuxApplying = {
  ...releaseApplying,
  update: { available: true, latest_version: "v0.9.9", last_apply: { ok: true, message: "an earlier run", finished_at: "2026-11-16T01:00:00Z" } },
};
context.renderStatus(linuxApplying);
context.beginUpdateApplying();
context.renderUpdatePanel(linuxApplying);
assert(document.getElementById("updatePanel").classList.contains("update-applying") === true, "an earlier updater result ended a new wait");
context.renderStatus({
  ...linuxApplying,
  update: {
    available: true,
    latest_version: "v0.9.9",
    last_apply: { ok: false, error: "checksum mismatch for sysmon-agent-linux-amd64", finished_at: "2026-11-16T02:00:00Z" },
  },
});
assert(document.getElementById("updatePanel").classList.contains("update-error") === true, "a failed root update did not end the wait with an error");
assert(/checksum mismatch/.test(document.getElementById("updateText").textContent), "the root updater's reason was not shown");
assert(document.getElementById("updateApplyBtn").disabled === false, "the apply button stayed disabled after the updater failed");

context.renderStatus(sampleStatus());
assert(document.getElementById("agentVersion").hidden === true, "returning to a versionless status left the build badge visible");
assert(document.getElementById("buildToken").hidden === false, "a versionless status hid the dashboard build it does report");

context.renderStatus(sampleObservedStatus());
assert(document.getElementById("agentMeta").textContent === "up 1h 2m / saved / app / seen 12s", "agent status metadata did not render client-check age");
context.renderStatus(sampleStatus());
context.renderStatus({ uptime_seconds: Number.POSITIVE_INFINITY, settings_persisted: false });
assert(document.getElementById("agentMeta").textContent === "up 0m / memory / app", "malformed status uptime did not fall back cleanly");
context.renderStatus({ ...sampleStatus(), dashboard_build: "sysmon-static-v99" });
assert(document.getElementById("issuesPanel").hidden === false, "stale dashboard build did not show issues panel");
assert(document.getElementById("issuesSummary").textContent === "1 issue", "stale dashboard build issue count did not render");
assert(document.getElementById("issuesList").children[0].textContent === "dashboard build stale: app sysmon-static-v188, server sysmon-static-v99; tap status strip to refresh app or re-add Home Screen app", "stale dashboard build issue did not render");
// A stale shell now self-heals: detecting the mismatch is enough, no tap
// required. (The tap remains as a manual fallback.) The refresh is
// fire-and-forget from a synchronous render, so drain more than one turn.
await flushMicrotasks();
await flushMicrotasks();
assert(context.reloadCount() === 1, "stale dashboard build did not auto-refresh the app shell");
assert(context.unregisterCount() === 1, "stale dashboard refresh did not unregister the service worker");
assert(context.deletedCacheKeys().join(",") === "sysmon-static-v90", "stale dashboard refresh deleted the wrong caches");
// Strictly once per server build: refreshStaticAssets reloads the page, so a
// second attempt for the same build would be an infinite reload loop.
context.renderStatus({ ...sampleStatus(), dashboard_build: "sysmon-static-v99" });
await flushMicrotasks();
await flushMicrotasks();
assert(context.reloadCount() === 1, "stale shell auto-refreshed twice for the same build - reload loop");
// The manual status-strip tap still works and is likewise not a second reload.
await document.getElementById("statusStrip").click();
await flushMicrotasks();
assert(context.reloadCount() === 1, "status-strip tap triggered a duplicate reload");
context.syncVisibleTimers();
const mixedIssueMetrics = {
  ...sampleMetrics(),
  collection_errors: [
    "cpu: unavailable",
    "memory: unavailable",
    "disk: unavailable",
    "network: warming up",
    "temperature: unavailable",
    "gpu: unavailable",
  ],
};
context.render(mixedIssueMetrics);
assert(document.getElementById("issuesSummary").textContent === "7 issues", "mixed status and metric issue count did not render");
assert(document.getElementById("issuesList").children.length === 6, "collapsed mixed issues did not show five rows plus overflow count");
await document.getElementById("issuesPanel").click();
assert(document.getElementById("issuesPanel").getAttribute("aria-expanded") === "true", "mixed issues panel tap did not expand details");
assert(document.getElementById("issuesList").children.length === 7, "expanded mixed issues did not render every issue");
assert(
  Array.from(document.getElementById("issuesList").children)
    .filter((row) => row.textContent.startsWith("dashboard build stale:")).length === 1,
  "expanding mixed issues duplicated the stale dashboard build issue",
);
context.render(sampleMetrics());
context.renderStatus(sampleStatus());
assert(document.getElementById("agentMeta").textContent === "up 1h 2m / saved / app", "valid status metadata did not restore after malformed status");
assert(document.getElementById("issuesPanel").hidden === true, "matching dashboard build did not clear stale-build issue");
context.renderStatus(sampleObservedStatus({ dashboard_build: "sysmon-static-v80" }));
assert(document.getElementById("issuesPanel").hidden === false, "stale client-check build did not show issues panel");
assert(document.getElementById("issuesList").children[0].textContent === "latest client check stale: client sysmon-static-v80, app sysmon-static-v188; reload or re-add Home Screen app", "stale client-check build issue did not render");
context.renderStatus(sampleStatus());
context.renderStatus(sampleObservedStatus({ last_seen: new Date(fakeNow - 120_000).toISOString() }));
assert(document.getElementById("issuesPanel").hidden === false, "stale client-check timestamp did not show issues panel");
assert(document.getElementById("issuesList").children[0].textContent === "latest device check stale: seen 2m ago; tap status strip to refresh client check", "stale client-check timestamp issue did not render");
context.renderStatus({
  ...sampleStatus(),
  client_check: {
    seen: true,
    last_seen: new Date(fakeNow - 1_000).toISOString(),
    dashboard_build: "sysmon-static-v188",
    user_agent: "Mozilla/5.0 (X11; Linux x86_64) Firefox/128.0",
    viewport_width: 1440,
    viewport_height: 900,
    display_mode: "browser",
    standalone: false,
  },
  device_client_check: {
    seen: true,
    last_seen: new Date(fakeNow - 120_000).toISOString(),
    dashboard_build: "sysmon-static-v188",
    user_agent: "Mozilla/5.0 iPhone Mobile Safari",
    viewport_width: 390,
    viewport_height: 844,
    display_mode: "standalone",
    standalone: true,
  },
});
assert(document.getElementById("agentMeta").textContent === "up 1h 2m / saved / app / seen 2m", "agent metadata did not prefer device client-check age");
assert(document.getElementById("issuesList").children[0].textContent === "latest device check stale: seen 2m ago; tap status strip to refresh client check", "device stale issue did not survive newer desktop client check");
context.renderStatus(sampleStatus());
const standaloneMatchMedia = context.matchMedia;
context.navigator.userAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile Safari/604.1";
context.matchMedia = (query) => ({ matches: query === "(display-mode: browser)" });
context.renderStatus(sampleStatus());
assert(document.getElementById("agentMeta").textContent === "up 1h 2m / saved / web", "device browser mode did not render web metadata");
assert(document.getElementById("issuesPanel").hidden === false, "device browser mode did not show Home Screen issue");
assert(document.getElementById("issuesList").children[0].textContent === "Display is in web mode; open the installed Home Screen app for final monitor verification", "device browser mode issue did not render");
context.matchMedia = standaloneMatchMedia;
context.renderStatus(sampleStatus());
assert(document.getElementById("issuesPanel").hidden === true, "standalone device mode did not clear Home Screen issue");
context.navigator.userAgent = "";
context.applySettings({ dim: false, shift: false, refresh_ms: 1000, panel: "all", thresholds: { ...defaultThresholds } });
context.renderStatus(sampleStatus());
assert(context.intervalCountForDelay(2000) === 1, "status settings did not reschedule the metrics timer to the saved refresh interval");
fakeNow = Date.parse("2026-01-01T00:00:45.000Z");
context.render({ ...sampleMetrics(), timestamp: "2026-01-01T00:00:05.000Z" });
assert(document.getElementById("updatedAt").textContent.endsWith("/ 40s / 142ms"), "metric timestamp did not show seconds-old sample age");
fakeNow = Date.parse("2026-01-01T00:02:06.000Z");
context.refreshMetricAge();
assert(document.getElementById("updatedAt").textContent.endsWith("/ 2m / 142ms"), "metric age did not refresh to minutes");
context.render({ ...sampleMetrics(), collection_duration_ms: 1250 });
assert(document.getElementById("updatedAt").textContent.endsWith("/ 0s / 1.3s"), "metric timestamp did not format second-scale collection duration");
context.render({ ...sampleMetrics(), collection_duration_ms: -1 });
assert(document.getElementById("updatedAt").textContent.endsWith("/ 0s"), "invalid collection duration should not render");
fakeNow = 1000;
context.render(alertMetrics());
const alertsPanel = document.getElementById("alertsPanel");
const alertsList = document.getElementById("alertsList");
assert(alertsPanel.hidden === false, "threshold breaches did not show alerts panel");
assert(document.getElementById("alertsChip").hidden === false, "threshold breaches did not show the alerts chip");
assert(document.getElementById("alertsChipCount").textContent === "7", "alerts chip did not render the alert count");
assert(document.getElementById("alertsChip").getAttribute("aria-label") === "7 alerts; show details", "alerts chip aria-label did not render count + action");
await document.getElementById("alertsChip").click();
assert(pageLink("statusPage").getAttribute("aria-current") === "page", "the alerts chip did not open Status");
// Alerts now live on the Status page, so the "All clear" placeholder
// keys off BOTH lists: with 7 alerts and zero collector issues it must stay
// hidden rather than render beneath a red alert list.
assert(document.getElementById("issuesEmpty").hidden === true, "alerts present did not suppress the all-clear placeholder");
assert(document.getElementById("alertsSummary").textContent === "7 alerts", "threshold alerts summary did not render count");
assert(alertsPanel.getAttribute("aria-expanded") === "false", "many threshold alerts started expanded");
assert(alertsList.children.length === 6, "collapsed alerts did not show five rows plus overflow count");
assert(alertsList.children[0].textContent === "Disk / 92% over 70%", "alert row did not render disk threshold breach");
assert(alertsList.children[5].textContent === "2 more", "collapsed alerts did not show remaining count");
await alertsPanel.click();
assert(alertsPanel.getAttribute("aria-expanded") === "true", "alert panel tap did not expand details");
assert(alertsList.children.length === 7, "expanded alerts did not render every alert");
const alertCollapseKey = await alertsPanel.dispatch("keydown", { key: " " });
assert(alertCollapseKey.defaultPrevented === true, "alert panel space key did not prevent default scrolling");
assert(alertsPanel.getAttribute("aria-expanded") === "false", "alert panel space key did not collapse details");
// An overheating drive must raise exactly one NAMED alert. The storage panel
// only colours its temperature, and the raw per-drive "nvme Composite" sensors
// are suppressed by isPrimaryCardTemperatureSensor, so storage.devices[] is the
// only path that can surface a hot drive at all.
const hotDriveMetrics = alertMetrics();
hotDriveMetrics.storage.devices[0].temperature_celsius = { available: true, value: 81, unit: "C" };
hotDriveMetrics.temperatures.sensors = [
  // Three drives all report this identical anonymous name; none may alert.
  { name: "nvme Composite", celsius: { available: true, value: 81, unit: "C" } },
  { name: "nvme Composite", celsius: { available: true, value: 79, unit: "C" } },
  { name: "nvme Composite", celsius: { available: true, value: 78, unit: "C" } },
];
context.render(hotDriveMetrics);
await alertsPanel.click();
const hotDriveAlerts = Array.from(alertsList.children).map((row) => row.textContent);
assert(
  hotDriveAlerts.filter((text) => text === "CT4000T705SSD3 81°C over 70°C").length === 1,
  `hot drive did not raise exactly one named storage temperature alert: ${JSON.stringify(hotDriveAlerts)}`,
);
assert(
  hotDriveAlerts.every((text) => !text.startsWith("nvme Composite")),
  `raw per-drive storage sensors must not double-report: ${JSON.stringify(hotDriveAlerts)}`,
);
await alertsPanel.click();

context.render(sampleMetrics());
assert(document.getElementById("alertsPanel").hidden === true, "normal metrics did not hide threshold alerts panel");
assert(document.getElementById("alertsChip").hidden === true, "normal metrics did not hide the alerts chip");
assert(document.getElementById("alertsChipCount").textContent === "0", "normal metrics did not reset the alerts chip count");
assert(document.getElementById("issuesEmpty").hidden === false, "all-clear placeholder did not return once alerts cleared");
context.render(sampleMetrics());
assert(context.intervalCountForDelay(2000) === 1, "refresh setting did not keep the metrics timer at the saved interval");
assert(document.getElementById("dimBtn").getAttribute("aria-pressed") === "false", "inactive dim control exposed pressed state");
// Warn thresholds are host-side config now (CLI flags / env) -- there is no
// on-device threshold control to click. A raised threshold must still recolor
// the gauges, so drive it through the settings path instead of removed buttons.
context.applySettings({ ...defaultSettings(), thresholds: { ...defaultThresholds, cpu_warn: 80 } });
context.render({ ...sampleMetrics(), cpu_percent: { available: true, value: 76, unit: "%" } });
assert(document.getElementById("cpuGauge").style.values.get("--c") === "var(--good)", "raised CPU warning threshold did not affect gauge color");
// base -> max ring scaling with the user-chosen idle floor: when both base and a
// higher max are reported, the inner ring spans base..max so boost headroom is
// visible; a clock below base still keeps a ~5% sliver rather than emptying.
context.render({
  ...sampleMetrics(),
  cpu_clock: { available: true, value: 4900, unit: "MHz" },
  cpu_clock_max: { available: true, value: 5600, unit: "MHz" },
  cpu_clock_base: { available: true, value: 4200, unit: "MHz" },
});
assert(document.getElementById("cpuGauge").style.values.get("--inner-p") === String((4900 - 4200) / (5600 - 4200) * 100), "CPU clock inner ring did not scale base->max when base is reported");
context.render({
  ...sampleMetrics(),
  cpu_clock: { available: true, value: 3600, unit: "MHz" },
  cpu_clock_max: { available: true, value: 5600, unit: "MHz" },
  cpu_clock_base: { available: true, value: 4200, unit: "MHz" },
});
assert(document.getElementById("cpuGauge").style.values.get("--inner-p") === "5", "CPU clock inner ring below base did not clamp to the 5% idle floor");
context.render(sampleMetrics());
const settingsAfterLocalUpdates = settings;
settings = mergeDashboardSettings(settings, { refresh_ms: 1000, panel: "network" });
context.renderStatus(sampleStatus());
assert(context.intervalCountForDelay(1000) === 1, "status settings did not sync remote refresh after local update completed");
settings = settingsAfterLocalUpdates;
context.renderStatus(sampleStatus());
runTimeouts();
assert(metricsRequests === 1, "initial load did not fetch metrics once");
assert(statusRequests === 1, "initial load did not fetch status once");
assert(initialClientCheckRequestCount === 1, "initial load did not send a client check");
assert(beaconRequests === 0, "initial foreground client check used beacon instead of fetch");
assert(context.totalIntervalCount() === 4, "visible dashboard did not register all polling timers");
assert(context.intervalCountForDelay(2000) === 1, "saved refresh setting did not reschedule the metrics timer");
assert(context.intervalCountForDelay(60000) === 1, "visible dashboard did not register the status timer");
assert(context.intervalCountForDelay(30000) === 1, "visible dashboard did not register the client-check timer");
assert(context.intervalCountForDelay(5000) === 1, "visible dashboard did not register the stale-sample timer");
assert(initialPassiveClientCheck.viewport_width === 390, "client check did not include viewport width");
assert(initialPassiveClientCheck.dashboard_build === "sysmon-static-v188", "client check did not include current dashboard build");
assert(initialPassiveClientCheck.viewport_height === 844, "client check did not include viewport height");
assert(initialPassiveClientCheck.screen_width === 390, "client check did not include screen width");
assert(initialPassiveClientCheck.screen_height === 844, "client check did not include screen height");
assert(initialPassiveClientCheck.device_pixel_ratio === 3, "client check did not include device pixel ratio");
assert(initialPassiveClientCheck.touch_points === 5, "client check did not include touch capability");
assert(initialPassiveClientCheck.display_mode === "standalone", "client check did not include standalone display mode");
assert(initialPassiveClientCheck.standalone === true, "client check did not include standalone display state");
assert(initialPassiveClientCheck.visibility === "visible", "client check did not include visibility state");
assert(initialPassiveClientCheck.orientation === "portrait-primary", "client check did not include orientation");
assert(!("interaction" in initialPassiveClientCheck), "passive client check should not include interaction evidence");
const healthyFetch = context.fetch;

// --- AI usage page ------------------------------------
// All three providers fetch once at load and ride the existing status timer.
assert(quotaRequests === 1, "initial load did not fetch quota once");
assert(codexUsageRequests === 1, "initial load did not fetch Codex usage once");
assert(geminiUsageRequests === 1, "initial load did not fetch Gemini usage once");
assert(document.getElementById("quotaPage").hidden === false, "configured host did not reveal the quota page");
assert(document.getElementById("quotaPageButton").hidden === false, "configured host did not reveal the AI usage button");
assert(document.getElementById("claudeUsage").hidden === false, "configured Claude section stayed hidden");
assert(document.getElementById("codexUsage").hidden === false, "configured Codex section stayed hidden");
assert(document.getElementById("geminiUsage").hidden === false, "configured Gemini section stayed hidden");
// The header carries today's tokens across providers; each column leads with
// its fullest window, under that window's short name.
assert(document.getElementById("aiUsageSummary").textContent === "2.4k today", `AI usage header rendered ${JSON.stringify(document.getElementById("aiUsageSummary").textContent)}`);
assert(document.getElementById("quotaList").children.length === 4, "quota rows did not render");
assert(document.getElementById("codexQuotaList").children.length === 1, "Codex quota row did not render");
assert(document.getElementById("geminiQuotaList").children.length === 2, "Gemini quota rows did not render");
assert(document.getElementById("quotaEmpty").hidden === true, "quota empty state showed while rows rendered");
assert(document.getElementById("quotaFooter").textContent === "snapshot \u00b7 10s ago", `quota footer rendered ${JSON.stringify(document.getElementById("quotaFooter").textContent)}`);
assert(document.getElementById("codexQuotaFooter").textContent === "sessions \u00b7 10s ago \u00b7 quota as of 2h ago", "Codex footer did not distinguish scan freshness from quota age");
assert(document.getElementById("geminiQuotaFooter").textContent === "live \u00b7 10s ago", `Gemini footer rendered ${JSON.stringify(document.getElementById("geminiQuotaFooter").textContent)}`);
{
  const text = (id) => document.getElementById(id).textContent;
  assert(text("claudeUsagePeak") === "41%" && text("claudeUsagePeakLabel") === "7d", `Claude peak = ${text("claudeUsagePeak")} ${text("claudeUsagePeakLabel")}`);
  assert(text("codexUsagePeak") === "18%" && text("codexUsagePeakLabel") === "7d", "Codex peak did not render");
  assert(text("geminiUsagePeak") === "25%" && text("geminiUsagePeakLabel") === "Pro", "Gemini peak did not render");
  const claudeRows = document.getElementById("quotaList").children;
  const rowLabel = (row) => row.children[0].children[0];
  assert(["5h", "7d", "7d Fable", "credits"].every((label, index) => rowLabel(claudeRows[index]).textContent === label), "Claude windows lost their short labels");
  assert(rowLabel(claudeRows[3]).getAttribute("title").includes("$5.00 of $50.00 used"), "a window's note left its label title");
  const fiveHourBar = claudeRows[0].children[1];
  assert(
    fiveHourBar.getAttribute("role") === "meter" && fiveHourBar.getAttribute("aria-valuenow") === "12" && fiveHourBar.getAttribute("aria-label") === "Session (5h)",
    "a quota bar lost its meter semantics",
  );
  assert(fiveHourBar.getAttribute("aria-valuetext").startsWith("12%, resets in"), "a quota bar's spoken value lost its reset");
  // Calm windows print nothing under the bar: the column only spells out an
  // expiry or a forecast that needs attention.
  assert([...claudeRows].every((row) => row.children.length === 2), "a calm window printed a note under its bar");
  assert(text("claudeUsageReset").startsWith("5h resets in") && document.getElementById("claudeUsageReset").hidden === false, "Claude's soonest reset did not render");
  assert(text("geminiUsageReset").startsWith("Pro resets in"), "Gemini's soonest reset did not render");
  const short = (label, id = "") => context.quotaShortLabel({ id, label });
  assert(
    short("Session (5h)") === "5h" &&
      short("Weekly (all)") === "7d" &&
      short("Weekly") === "7d" &&
      short("Weekly (Fable)") === "7d Fable" &&
      short("Usage credits", "credits") === "credits" &&
      short("3P (5h)") === "5h 3P" &&
      short("Flash (24h)") === "24h Flash" &&
      short("3-day") === "3d" &&
      short("90-minute") === "90m" &&
      short("Flash Lite") === "Flash Lite",
    "quota short labels drifted",
  );
  // Inside a provider's own column its name is dropped from the model slot.
  const own = (label) => context.quotaShortLabel({ id: "", label }, "Gemini");
  assert(own("Gemini (5h)") === "5h" && own("Weekly (Gemini)") === "7d" && own("3P (5h)") === "5h 3P", "a provider's own name stayed in its short labels");
  // A window at 0% with no reset time is left out (Gemini lists unused
  // per-model buckets that way); one that is counting down stays.
  const gemini = sampleGeminiUsageConfigured();
  context.renderGeminiUsage({ ...gemini, rows: [...gemini.rows, { id: "3p_5h", label: "3P (5h)", percent: 0 }, { id: "3p_week", label: "Weekly (3P)", percent: 0.3, resets_at: "" }] });
  assert(document.getElementById("geminiQuotaList").children.length === 2, "an unused window (0%, no reset) was not left out");
  context.renderGeminiUsage({ ...gemini, rows: [{ id: "3p_5h", label: "3P (5h)", percent: 0, resets_at: "2026-08-20T00:00:00Z" }] });
  assert(document.getElementById("geminiQuotaList").children.length === 1, "a 0% window counting down was left out");
  context.renderGeminiUsage({ ...gemini, rows: [{ id: "3p_5h", label: "3P (5h)", percent: 0 }] });
  assert(document.getElementById("geminiQuotaList").children.length === 0 && text("geminiUsagePeak") === "0%", "an all-unused provider did not read 0%");
  assert(document.getElementById("geminiQuotaEmpty").hidden === true, "an all-unused provider claimed it had no windows");
  assert(document.getElementById("geminiUsageReset").hidden === true, "an all-unused provider showed a reset");
  context.renderGeminiUsage(gemini);
}
// One stacked column per day for every provider, on one scale.
{
  const chart = document.getElementById("tokenChart");
  const text = (id) => document.getElementById(id).textContent;
  assert(document.getElementById("tokenHistory").hidden === false, "token history stayed hidden");
  assert(chart.children.length === 7, "token chart did not render seven days");
  assert(text("tokenHistoryTotal") === "31.5k total", `token history total = ${text("tokenHistoryTotal")}`);
  assert(text("claudeTokenTotal") === "10.4k" && text("codexTokenTotal") === "20.8k" && text("geminiTokenTotal") === "300", "legend totals did not render");
  assert(["claude", "codex", "gemini"].every((provider) => document.getElementById(`${provider}TokenLegend`).hidden === false), "a configured provider left the legend");
  const stack = (index) => chart.children[index].children[1].children[0];
  assert(stack(4).style.values.get("--h") === "100%", "the largest day did not set the shared scale");
  assert(stack(1).style.values.get("--h") === `${(3600 / 12600) * 100}%`, "a smaller day was not drawn on the shared scale");
  assert(stack(0).style.values.get("--h") === "0%" && stack(0).children.length === 0, "an empty day drew a bar");
  // Segments stack in legend order and skip a provider with nothing that day.
  const bigDay = stack(4).children;
  assert(bigDay.length === 2 && bigDay[0].classList.contains("token-seg-claude") && bigDay[1].classList.contains("token-seg-codex"), "the 8/17 stack lost its segment order");
  assert(Math.abs(Number(bigDay[0].style.values.get("--share")) - 1 / 3) < 1e-9, "a segment's share of its day was wrong");
  const todayColumn = chart.children[6];
  assert(stack(6).children.length === 3 && stack(6).children[2].classList.contains("token-seg-gemini"), "today's stack lost a provider");
  assert(todayColumn.children[0].textContent === "2.4k", "a day's total did not cap its column");
  assert(todayColumn.children[2].textContent === "today" && todayColumn.classList.contains("token-day-today"), "today was not marked as unfinished");
  assert(chart.children[5].children[2].textContent === "8/18" && !chart.children[5].classList.contains("token-day-today"), "past days lost their date labels");
  assert(chart.children[4].getAttribute("aria-label").includes(`${(12600).toLocaleString()} tokens`), "a day's accessible name lost its total");
  // Today is selected first; tapping a day writes its breakdown under the
  // chart, because a title tooltip never shows on a phone.
  const detail = document.getElementById("tokenDayDetail");
  assert(todayColumn.getAttribute("aria-pressed") === "true" && chart.children[4].getAttribute("aria-pressed") === "false", "today was not selected first");
  assert(detail.textContent.startsWith("Today so far \u00b7 2.4k") && detail.textContent.includes("Gemini 300"), `today's breakdown = ${JSON.stringify(detail.textContent)}`);
  await chart.children[4].click();
  assert(chart.children[4].getAttribute("aria-pressed") === "true" && todayColumn.getAttribute("aria-pressed") === "false", "tapping a day did not select it");
  assert(
    !detail.textContent.startsWith("Today") &&
      detail.textContent.includes("12.6k") &&
      detail.textContent.includes("Claude 4.2k") &&
      detail.textContent.includes("Codex 8.4k") &&
      detail.textContent.includes("Gemini 0"),
    `tapped day breakdown = ${JSON.stringify(detail.textContent)}`,
  );
  // A refresh keeps the chosen day.
  context.renderCodexUsage(sampleCodexUsageConfigured());
  assert(document.getElementById("tokenChart").children[4].getAttribute("aria-pressed") === "true", "a refresh dropped the chosen day");
  await document.getElementById("tokenChart").children[6].click();
}
// The 60 s status tick refreshes quota alongside status (verify-dashboard pins
// the interval inventory; a fifth interval would fail those counts).
runIntervalsForDelay(60000);
await flushMicrotasks();
assert(quotaRequests === 2, "status tick did not refetch quota");
assert(codexUsageRequests === 2, "status tick did not refetch Codex usage");
assert(geminiUsageRequests === 2, "status tick did not refetch Gemini usage");
// Freshness is carried forward by how long this client has held the payload.
// age_seconds is measured by the agent when it answers and never moves again,
// so a page left standing used to keep reporting the freshness of its last
// successful fetch no matter how old the numbers on screen had become.
const usageFreshnessClock = fakeNow;
fakeNow += 16 * 60_000;
context.refreshUsageFreshness();
assert(
  document.getElementById("quotaFooter").textContent === "snapshot · 16m ago · stale",
  `held quota footer rendered ${JSON.stringify(document.getElementById("quotaFooter").textContent)}`,
);
assert(
  document.getElementById("codexQuotaFooter").textContent === "sessions · 16m ago · stale · quota as of 2h ago",
  `held Codex footer rendered ${JSON.stringify(document.getElementById("codexQuotaFooter").textContent)}`,
);
fakeNow = usageFreshnessClock;
context.renderQuota(sampleQuotaConfigured());
context.renderCodexUsage(sampleCodexUsageConfigured());
assert(document.getElementById("quotaFooter").textContent === "snapshot · 10s ago", "a fresh fetch did not reset the quota footer age");
// Expired snapshots lose their percentage, including when held across a reset
// during a failed fetch. The next successful sample restores the percentage.
const expiringCodex = sampleCodexUsageConfigured();
expiringCodex.rows[0].resets_at = new Date(fakeNow + 30_000).toISOString();
context.renderCodexUsage(expiringCodex);
assert(document.getElementById("codexQuotaList").children[0].children[0].children[1].textContent.endsWith("%"), "future window lost its percentage");
fakeNow += 31_000;
context.refreshUsageFreshness();
const expiredCodexRow = document.getElementById("codexQuotaList").children[0];
assert(expiredCodexRow.children[0].children[1].textContent === "--", "expired quota retained a percentage");
assert(expiredCodexRow.children[1].getAttribute("aria-label") === "Weekly: awaiting refresh, window expired", `expired bar label = ${expiredCodexRow.children[1].getAttribute("aria-label")}`);
assert(document.getElementById("codexUsagePeak").textContent === "--", "an expired-only provider kept a peak percentage");
assert(!expiredCodexRow.children[1].children[0].style.values.has("--w"), "expired quota retained its filled bar");
assert(expiredCodexRow.children[2].textContent.includes("window expired"), "expired quota did not explain its state");
fakeNow = usageFreshnessClock;
context.renderCodexUsage(sampleCodexUsageConfigured());
// Pace forecast: quotaPace is pure, so every branch is pinned against a
// fixed clock. A 5-hour window resetting in `left` ms has used `percent`.
{
  const paceNow = Date.parse("2026-08-19T12:00:00.000Z");
  const hour = 3_600_000;
  const session = (percent, left, extra = {}) => ({
    id: "five_hour",
    label: "Session (5h)",
    percent,
    resets_at: new Date(paceNow + left).toISOString(),
    window_seconds: 18000,
    ...extra,
  });
  const pace = (row) => context.quotaPace(row, paceNow);
  // 50% used with 1h of 5h gone: at that rate the other 50% takes one more
  // hour, well before the reset in 4h.
  assert(pace(session(50, 4 * hour))?.text === "full in 1h00m", `fast session pace = ${JSON.stringify(pace(session(50, 4 * hour)))}`);
  assert(pace(session(50, 4 * hour)).tone === "warn", "a window filling before its reset was not a warning");
  assert(pace(session(100, 2 * hour))?.text === "limit reached" && pace(session(100, 2 * hour)).tone === "bad", "a full window did not read limit reached");
  assert(pace(session(104, 2 * hour))?.text === "limit reached", "an over-full window did not read limit reached");
  // 45% at 50% elapsed ends near 90%: on pace. 10% at 50% elapsed: plenty.
  assert(pace(session(45, 2.5 * hour))?.text === "on pace", `on-pace session = ${JSON.stringify(pace(session(45, 2.5 * hour)))}`);
  assert(pace(session(10, 2.5 * hour))?.text === "plenty left", "a light window did not read plenty left");
  assert(pace(session(10, 2.5 * hour)).tone === "calm", "plenty left took a warning tone");
  // Quiet early in the window, under 1% used, and with no usable timing.
  assert(pace(session(30, 4.9 * hour)) === null, "pace spoke in the first 4% of the window");
  assert(pace(session(0.5, 2 * hour)) === null, "pace spoke under 1% used");
  assert(pace(session(50, -60_000)) === null, "pace spoke for an expired window");
  assert(pace(session(50, 6 * hour)) === null, "pace trusted a reset further out than the window");
  assert(pace(session(50, 2 * hour, { resets_at: "" })) === null, "pace spoke without a reset time");
  assert(pace({ id: "credits", label: "Usage credits", percent: 90, resets_at: new Date(paceNow + hour).toISOString() }) === null, "credits got a pace forecast");
  // Older agents send no window_seconds: infer it from the id or label.
  assert(pace(session(50, 4 * hour, { window_seconds: undefined }))?.text === "full in 1h00m", "five_hour window length was not inferred");
  const week = 7 * 24 * hour;
  // 3.5 days into a week at 70%: the last 30% takes 36 hours (hours under 48).
  assert(pace({ id: "weekly_fable", label: "Weekly (Fable)", percent: 70, resets_at: new Date(paceNow + week / 2).toISOString() })?.text === "full in 36h00m", "weekly pace was not inferred from a weekly_ id");
  // 3.5 days in at 60%: the last 40% takes 56 hours, shown in days.
  assert(pace({ id: "secondary", label: "Weekly", percent: 60, resets_at: new Date(paceNow + week / 2).toISOString() })?.text === "full in 2d", "Codex weekly label was not inferred");
  assert(pace({ id: "primary", label: "Session (5h)", percent: 10, resets_at: new Date(paceNow + 4 * hour).toISOString() })?.text === "plenty left", "Codex session label was not inferred");
  assert(context.quotaDurationLabel(42 * 60_000) === "42m" && context.quotaDurationLabel(30_000) === "1m", "short pace durations misformatted");
  // Rendered beside the reset countdown, in its own toned span.
  const pacedClock = fakeNow;
  fakeNow = paceNow;
  context.renderQuota({ ...sampleQuotaConfigured(), rows: [session(50, 4 * hour), session(10, 2.5 * hour, { id: "seven_day", label: "Weekly (all)", window_seconds: 5 * 3600 })] });
  const pacedRow = document.getElementById("quotaList").children[0];
  assert(pacedRow.children[2]?.textContent === "full in 1h00m", `paced row note = ${JSON.stringify(pacedRow.children[2]?.textContent)}`);
  assert(pacedRow.children[2].classList.contains("quota-pace") && pacedRow.children[2].classList.contains("quota-pace-warn"), "pace forecast did not render in a warning line");
  // A calm forecast stays out of the column; the bar still speaks it.
  const calmRow = document.getElementById("quotaList").children[1];
  assert(calmRow.children.length === 2, "a calm forecast printed under its bar");
  assert(calmRow.children[1].getAttribute("aria-valuetext") === "10%, resets in 2h30m, plenty left", `calm bar value = ${calmRow.children[1].getAttribute("aria-valuetext")}`);
  assert(document.getElementById("claudeUsageReset").textContent === "7d resets in 2h30m", `soonest reset = ${document.getElementById("claudeUsageReset").textContent}`);
  // The 60 s tick re-renders it: as time passes the forecast moves on.
  fakeNow = paceNow + hour;
  context.refreshUsageFreshness();
  const heldRow = document.getElementById("quotaList").children[0];
  assert(
    heldRow.children[2]?.textContent.startsWith("full in") && heldRow.children[1].getAttribute("aria-valuetext").startsWith("50%, resets in 3h00m"),
    "held rows did not refresh the pace forecast",
  );
  fakeNow = pacedClock;
  context.renderQuota(sampleQuotaConfigured());
  // The sample rows (resets in 2026, clock in 1970) carry no forecast.
  assert([...document.getElementById("quotaList").children].every((row) => row.children.length === 2), "sample row forecast with an inconsistent clock");
}
// Resuming the PWA refreshes the usage page immediately. It owns no timer, so
// without this a backgrounded phone rendered its last-fetched quota until the
// 60 s status tick came round.
const quotaBeforeResume = quotaRequests;
const codexBeforeResume = codexUsageRequests;
const geminiBeforeResume = geminiUsageRequests;
context.dispatchWindow("pageshow", { persisted: true });
await flushMicrotasks();
assert(quotaRequests === quotaBeforeResume + 1, "resuming the dashboard did not refresh Claude quota");
assert(codexUsageRequests === codexBeforeResume + 1, "resuming the dashboard did not refresh Codex usage");
assert(geminiUsageRequests === geminiBeforeResume + 1, "resuming the dashboard did not refresh Gemini usage");
// Configured with no rows: the page still appears, list cleared, footer
// carries the stale flag + the agent's error.
quotaMode = "empty";
await context.fetchQuota();
await flushMicrotasks();
assert(document.getElementById("quotaPage").hidden === false, "configured-empty host hid the quota page");
assert(document.getElementById("quotaList").children.length === 0, "configured-empty quota list not cleared");
assert(document.getElementById("quotaEmpty").hidden === false, "configured-empty host did not show the quota empty state");
assert(document.getElementById("quotaFooter").textContent.includes("stale"), "stale flag missing from quota footer");
assert(document.getElementById("quotaFooter").textContent.includes("not found"), "quota error missing from footer");
assert(document.getElementById("claudeTokenLegend").hidden === true, "a provider without token days stayed in the legend");
assert(document.getElementById("claudeUsagePeak").textContent === "--", "a provider without windows showed a peak");
// Back to rows...
quotaMode = "rows";
await context.fetchQuota();
await flushMicrotasks();
assert(document.getElementById("quotaList").children.length === 4, "quota rows did not restore");
assert(document.getElementById("quotaEmpty").hidden === true, "quota empty state survived the row refresh");
// ...then a 404 from an older Claude-only route: its provider hides and latches
// off, while configured Codex data keeps the shared page visible.
quotaMode = "404";
await context.fetchQuota();
await flushMicrotasks();
assert(document.getElementById("claudeUsage").hidden === true, "404 quota response left Claude visible");
assert(document.getElementById("quotaPage").hidden === false, "Codex did not keep the shared page visible");
assert(document.getElementById("quotaPageButton").hidden === false, "Codex did not keep the shared button visible");
assert(document.getElementById("quotaEmpty").hidden === true, "hidden quota page left its empty state showing");
let quotaBeforeLatch = quotaRequests;
runIntervalsForDelay(60000);
await flushMicrotasks();
assert(quotaRequests === quotaBeforeLatch, "latched-off quota kept polling on the status tick");
// configured:false hides via the exact render path fetchQuota uses...
context.renderQuota({ configured: false, source: "none", rows: [], stale: false });
assert(document.getElementById("quotaPage").hidden === false, "configured Codex provider was hidden with Claude");
// ...and once latched, even a configured body stops arriving: re-showing via
// renderQuota then letting the tick run must not fetch (or flip) again.
quotaMode = "rows";
context.renderQuota(sampleQuotaConfigured());
assert(document.getElementById("quotaPage").hidden === false, "re-showing the quota page failed");
runIntervalsForDelay(60000);
await flushMicrotasks();
assert(quotaRequests === quotaBeforeLatch, "latched-off quota polled again after re-show");

// Codex and Gemini independently latch off. Once all providers are unconfigured, the
// page and nav button disappear; Claude's direct render can still restore the page.
codexUsageMode = "404";
await pageLink("quotaPage").click();
assert(pageLink("quotaPage").getAttribute("aria-current") === "page", "could not switch to AI usage");
await context.fetchCodexUsage();
await flushMicrotasks();
assert(document.getElementById("codexUsage").hidden === true, "404 Codex response left its provider visible");
context.renderQuota({ configured: false, source: "none", rows: [], stale: false });
assert(document.getElementById("aiUsageSummary").textContent === "300 today", "Gemini-only setup did not count its own tokens");
assert(document.getElementById("quotaPageButton").hidden === false, "Gemini-only setup hid the AI navigation button");
assert(pageLink("quotaPage").getAttribute("aria-current") === "page", "Gemini-only setup left the AI page");
geminiUsageMode = "404";
await context.fetchGeminiUsage();
await flushMicrotasks();
assert(document.getElementById("geminiUsage").hidden === true, "404 Gemini response left its provider visible");
assert(document.getElementById("quotaPage").hidden === true, "page stayed visible with all providers absent");
assert(document.getElementById("quotaPageButton").hidden === true, "button stayed visible with all providers absent");
assert(document.getElementById("tokenHistory").hidden === true, "token history stayed visible with all providers absent");
assert(document.getElementById("aiUsageSummary").textContent === "--", "the AI header kept a total with all providers absent");
assert(pageLink("appsPage").getAttribute("aria-current") === "page", "hiding AI usage did not return to Apps");
const codexBeforeLatch = codexUsageRequests;
const geminiBeforeLatch = geminiUsageRequests;
runIntervalsForDelay(60000);
await flushMicrotasks();
assert(codexUsageRequests === codexBeforeLatch, "latched-off Codex usage polled again");
assert(geminiUsageRequests === geminiBeforeLatch, "latched-off Gemini usage polled again");
context.renderQuota(sampleQuotaConfigured());
assert(document.getElementById("quotaPage").hidden === false, "Claude did not restore the shared usage page");
context.fetch = async (path, options = {}) => {
  if (path === "/api/status") {
    statusRequests += 1;
    throw new Error("network down");
  }
  return healthyFetch(path, options);
};
await context.fetchStatus();
assert(document.getElementById("agentMeta").textContent === "status NA", "failed status fetch did not render status NA metadata");
assert(document.getElementById("issuesPanel").hidden === false, "failed status fetch did not show issues panel");
assert(document.getElementById("issuesSummary").textContent === "1 issue", "failed status fetch issue count did not render");
assert(document.getElementById("issuesList").children[0].textContent === "status unavailable: network down", "failed status fetch issue did not render");
context.fetch = healthyFetch;
await context.fetchStatus();
assert(document.getElementById("issuesPanel").hidden === true, "healthy status fetch did not clear status failure issue");
const healthyMetricsFetch = context.fetch;
context.fetch = async (path, options = {}) => {
  if (path === "/api/metrics") {
    metricsRequests += 1;
    throw new Error("metrics down");
  }
  return healthyMetricsFetch(path, options);
};
await context.fetchMetrics();
assert(document.getElementById("statusText").textContent === "metrics down", "failed metrics fetch did not render bad status message");
assert(document.getElementById("issuesPanel").hidden === false, "failed metrics fetch did not show issues panel");
assert(document.getElementById("issuesSummary").textContent === "1 issue", "failed metrics fetch issue count did not render");
assert(document.getElementById("issuesList").children[0].textContent === "metrics unavailable: metrics down", "failed metrics fetch issue did not render");
context.fetch = healthyMetricsFetch;
await context.fetchMetrics();
assert(document.getElementById("issuesPanel").hidden === true, "healthy metrics fetch did not clear metrics failure issue");
const clientChecksBeforeResize = clientCheckRequests;
context.innerWidth = 844;
context.innerHeight = 390;
context.dispatchWindow("resize");
runTimeouts();
await flushMicrotasks();
assert(clientCheckRequests === clientChecksBeforeResize + 1, "resize did not refresh the client check");
assert(lastClientCheck.viewport_width === 844, "resize client check did not update viewport width");
assert(lastClientCheck.viewport_height === 390, "resize client check did not update viewport height");
document.visibilityState = "hidden";
context.dispatchWindow("orientationchange");
runTimeouts();
await flushMicrotasks();
assert(clientCheckRequests === clientChecksBeforeResize + 1, "hidden orientation change sent a client check");
document.visibilityState = "visible";
context.runIntervalsForDelay(30000);
await flushMicrotasks();
assert(clientCheckRequests === clientChecksBeforeResize + 2, "visible heartbeat did not refresh the client check");
assert(beaconRequests === 0, "visible heartbeat used beacon instead of fetch");
assert(context.shouldPollMetrics(), "visible unpaused dashboard should poll metrics");
assert(context.shouldPollStatus(), "visible dashboard should poll status");
document.visibilityState = "hidden";
assert(!context.shouldPollMetrics(), "hidden dashboard should not poll metrics from the interval");
assert(!context.shouldPollStatus(), "hidden dashboard should not poll status from the interval");
document.visibilityState = "visible";
assert(context.shouldPollMetrics(), "visible dashboard should resume interval polling eligibility");
assert(context.shouldPollStatus(), "visible dashboard should resume status polling eligibility");

context.applySettings({ dim: false, shift: false, refresh_ms: 999, panel: "shell" });
assert(context.intervalCountForDelay(1000) === 1, "invalid refresh setting did not fall back to 1s");

context.applySettings(settings);

await document.getElementById("shiftBtn").click();
await flushMicrotasks();
assert(settings.shift === true, "shift control did not update settings");
assert(document.body.classList.contains("shift"), "shift setting did not apply body class");
assert(document.getElementById("shiftBtn").classList.contains("active"), "shift control did not sync active state");
assert(document.getElementById("shiftBtn").getAttribute("aria-pressed") === "true", "shift control did not expose pressed state");

await document.getElementById("wakeBtn").click();
assert(iconOf(document.getElementById("wakeBtn")) === "close", "unsupported wake lock did not show unavailable state");
assert(document.getElementById("wakeBtn").getAttribute("aria-label") === "Wake lock unavailable", "unsupported wake lock did not update accessible label");
assert(document.getElementById("wakeBtn").getAttribute("aria-pressed") === "false", "unsupported wake lock exposed pressed state");
assert(localStorageValues.get("sysmon:wake-wanted") === "0", "unsupported wake lock did not persist disabled preference");
await document.getElementById("wakeBtn").click();
assert(iconOf(document.getElementById("wakeBtn")) === "close", "unsupported wake lock did not stay unavailable on retry");
assert(document.getElementById("wakeBtn").getAttribute("aria-label") === "Wake lock unavailable", "unsupported wake lock did not keep unavailable label");
assert(document.getElementById("wakeBtn").getAttribute("aria-pressed") === "false", "unsupported wake lock retry exposed pressed state");

let wakeRequests = 0;
let activeWakeRelease = null;
context.navigator.wakeLock = {
  request: async () => {
    wakeRequests += 1;
    const lock = {
      addEventListener: (name, callback) => {
        if (name === "release") {
          activeWakeRelease = callback;
        }
      },
      release: async () => {
        if (activeWakeRelease) {
          activeWakeRelease();
        }
      },
    };
    return lock;
  },
};
await document.getElementById("wakeBtn").click();
await flushMicrotasks();
assert(wakeRequests === 1, "wake lock support did not request a screen lock");
assert(document.getElementById("wakeBtn").getAttribute("aria-label") === "Screen awake", "wake lock support did not show active label");
assert(document.getElementById("wakeBtn").getAttribute("aria-pressed") === "true", "wake lock support did not expose active pressed state");
assert(localStorageValues.get("sysmon:wake-wanted") === "1", "enabled wake lock did not persist enabled preference");
activeWakeRelease();
await flushMicrotasks();
assert(wakeRequests === 2, "released wake lock was not reacquired while still wanted");
assert(document.getElementById("wakeBtn").getAttribute("aria-label") === "Screen awake", "reacquired wake lock did not restore active label");
assert(document.getElementById("wakeBtn").getAttribute("aria-pressed") === "true", "reacquired wake lock did not restore pressed state");
await document.getElementById("wakeBtn").click();
await flushMicrotasks();
assert(document.getElementById("wakeBtn").getAttribute("aria-label") === "Keep screen awake", "turning wake lock off did not restore idle label");
assert(document.getElementById("wakeBtn").getAttribute("aria-pressed") === "false", "turning wake lock off did not clear pressed state");
assert(localStorageValues.get("sysmon:wake-wanted") === "0", "turning wake lock off did not persist disabled preference");

let silentReleaseCalls = 0;
context.navigator.wakeLock = {
  request: async () => ({
    addEventListener: () => {},
    release: async () => {
      silentReleaseCalls += 1;
    },
  }),
};
await document.getElementById("wakeBtn").click();
await flushMicrotasks();
assert(document.getElementById("wakeBtn").getAttribute("aria-pressed") === "true", "silent wake lock did not activate");
await document.getElementById("wakeBtn").click();
await flushMicrotasks();
assert(silentReleaseCalls === 1, "silent wake lock release was not called");
assert(document.getElementById("wakeBtn").getAttribute("aria-label") === "Keep screen awake", "silent wake lock release did not restore idle label");
assert(document.getElementById("wakeBtn").getAttribute("aria-pressed") === "false", "silent wake lock release did not clear pressed state");

let failedReleaseCalls = 0;
context.navigator.wakeLock = {
  request: async () => ({
    addEventListener: () => {},
    release: async () => {
      failedReleaseCalls += 1;
      throw new Error("release failed");
    },
  }),
};
await document.getElementById("wakeBtn").click();
await flushMicrotasks();
assert(document.getElementById("wakeBtn").getAttribute("aria-pressed") === "true", "failing-release wake lock did not activate");
await document.getElementById("wakeBtn").click();
await flushMicrotasks();
assert(failedReleaseCalls === 1, "failing wake lock release was not called");
assert(document.getElementById("wakeBtn").getAttribute("aria-label") === "Keep screen awake", "failing wake lock release did not restore idle label");
assert(document.getElementById("wakeBtn").getAttribute("aria-pressed") === "false", "failing wake lock release did not clear pressed state");

await document.getElementById("pauseBtn").click();
assert(iconOf(document.getElementById("pauseBtn")) === "play", "pause button did not switch to resume icon");
assert(document.getElementById("pauseBtn").getAttribute("aria-label") === "Resume updates", "pause button did not update accessible label");
assert(document.getElementById("pauseBtn").getAttribute("aria-pressed") === "true", "pause button did not expose pressed state");
assert(document.getElementById("statusText").textContent === "Paused", "pause control did not update status");
assert(document.getElementById("statusDot").classList.contains("paused"), "paused status did not show paused indicator");
assert(!document.getElementById("statusDot").classList.contains("warn"), "paused status looked like a warning");
assert(context.totalIntervalCount() === 3, "paused dashboard kept the metrics polling timer active");
assert(context.intervalCountForDelay(2000) === 0, "paused dashboard kept polling metrics at the refresh interval");
assert(context.intervalCountForDelay(60000) === 1, "paused dashboard stopped status polling");
assert(context.intervalCountForDelay(30000) === 1, "paused dashboard stopped client-check polling");
const metricsBeforePausedStatusTap = metricsRequests;
const statusBeforePausedStatusTap = statusRequests;
const clientChecksBeforePausedStatusTap = clientCheckRequests;
await document.getElementById("statusStrip").click();
assert(document.getElementById("statusText").textContent === "Refreshing", "paused status strip tap did not show refresh feedback");
await flushMicrotasks();
assert(metricsRequests === metricsBeforePausedStatusTap + 1, "paused status strip tap did not refresh metrics");
assert(statusRequests === statusBeforePausedStatusTap + 1, "paused status strip tap did not refresh status");
assert(clientCheckRequests === clientChecksBeforePausedStatusTap + 1, "paused status strip tap did not refresh client check");
assert(lastClientCheck.interaction === "status_strip_tap", "paused status strip tap did not include interaction evidence");
await flushMicrotasks();
assert(document.getElementById("statusText").textContent === "Client check sent (app)", "paused status strip tap did not confirm client check success");
runTimeouts();
assert(document.getElementById("statusText").textContent === "Paused", "paused status strip refresh did not restore paused state");
const beaconsBeforeHiddenPause = beaconRequests;
document.visibilityState = "hidden";
document.dispatch("visibilitychange");
await flushMicrotasks();
assert(metricsRequests === metricsBeforePausedStatusTap + 1, "hidden visibility change fetched metrics while paused");
assert(statusRequests === statusBeforePausedStatusTap + 1, "hidden visibility change fetched status while paused");
assert(beaconRequests === beaconsBeforeHiddenPause + 1, "hidden visibility change did not send beacon client check");
assert(lastBeaconPath === "/api/client-check", "hidden client check beacon used wrong path");
assert(JSON.parse(await lastBeaconBody.text()).visibility === "hidden", "hidden client check beacon did not capture hidden visibility");
assert(context.totalIntervalCount() === 0, "hidden dashboard kept polling timers active");
const historyBeforeResume = historyRequests;
document.visibilityState = "visible";
document.dispatch("visibilitychange");
await flushMicrotasks();
assert(historyRequests === historyBeforeResume + 1, "resuming the app did not refetch the agent's history");
assert(metricsRequests === metricsBeforePausedStatusTap + 1, "visible visibility change fetched metrics while paused");
assert(statusRequests === statusBeforePausedStatusTap + 2, "visible visibility change did not refresh status while paused");
assert(context.totalIntervalCount() === 3, "visible paused dashboard did not restore non-metrics timers");
assert(context.intervalCountForDelay(2000) === 0, "visible paused dashboard restored the metrics timer");
const resumePoll = deferredResponse(sampleMetrics());
context.fetch = async (path, options = {}) => {
  if (path === "/api/metrics") {
    metricsRequests += 1;
    return resumePoll.promise;
  }
  if (path === "/api/status") {
    statusRequests += 1;
    return response(sampleStatus());
  }
  if (path === "/api/settings" && options.method === "POST") {
    settings = mergeDashboardSettings(settings, JSON.parse(options.body));
    return response(settings);
  }
  if (path === "/api/settings") {
    return response(settings);
  }
  return response({ error: "not found" }, 404);
};
const metricsBeforeResume = metricsRequests;
await document.getElementById("pauseBtn").click();
assert(iconOf(document.getElementById("pauseBtn")) === "pause", "pause button did not switch back to pause icon");
assert(document.getElementById("pauseBtn").getAttribute("aria-pressed") === "false", "pause button did not clear pressed state on resume");
assert(!document.getElementById("statusDot").classList.contains("paused"), "resume left paused indicator active");
assert(context.totalIntervalCount() === 4, "resumed dashboard did not restore all polling timers");
assert(context.intervalCountForDelay(2000) === 1, "resumed dashboard did not restore the metrics timer");
assert(metricsRequests === metricsBeforeResume + 1, "resume did not trigger an immediate metrics refresh");
assert(document.getElementById("statusText").textContent === "Updating", "resume reported live before refresh completed");
assert(document.getElementById("statusDot").classList.contains("warn"), "resume did not show updating warning while refresh was in flight");
resumePoll.resolve();
await flushMicrotasks();
assert(document.getElementById("statusText").textContent === "Live", "resume did not restore live state after refresh completed");

const visibleRefreshPoll = deferredResponse(sampleMetrics());
context.fetch = async (path, options = {}) => {
  if (path === "/api/metrics") {
    metricsRequests += 1;
    return visibleRefreshPoll.promise;
  }
  if (path === "/api/status") {
    statusRequests += 1;
    return response(sampleStatus());
  }
  if (path === "/api/settings" && options.method === "POST") {
    settings = mergeDashboardSettings(settings, JSON.parse(options.body));
    return response(settings);
  }
  if (path === "/api/settings") {
    return response(settings);
  }
  return response({ error: "not found" }, 404);
};

const metricsBeforeVisibleRefresh = metricsRequests;
const statusBeforeVisibleRefresh = statusRequests;
document.visibilityState = "hidden";
document.dispatch("visibilitychange");
await flushMicrotasks();
assert(metricsRequests === metricsBeforeVisibleRefresh, "hidden visibility change fetched metrics");
assert(statusRequests === statusBeforeVisibleRefresh, "hidden visibility change fetched status");
assert(context.totalIntervalCount() === 0, "hidden visible-refresh scenario kept polling timers active");
document.visibilityState = "visible";
document.dispatch("visibilitychange");
await flushMicrotasks();
assert(metricsRequests === metricsBeforeVisibleRefresh + 1, "visible visibility change did not refresh metrics");
assert(statusRequests === statusBeforeVisibleRefresh + 1, "visible visibility change did not refresh status");
assert(context.totalIntervalCount() === 4, "visible refresh scenario did not restore polling timers");
assert(context.intervalCountForDelay(2000) === 1, "visible refresh scenario did not restore metrics polling");
visibleRefreshPoll.resolve();
await flushMicrotasks();
assert(document.getElementById("statusText").textContent === "Live", "visible refresh did not restore live state before stale check");

const beaconsBeforePagehide = beaconRequests;
context.dispatchWindow("pagehide");
await flushMicrotasks();
assert(beaconRequests === beaconsBeforePagehide + 1, "pagehide did not send a final client-check beacon");
assert(context.totalIntervalCount() === 0, "pagehide kept polling timers active");
const metricsBeforePageshow = metricsRequests;
const statusBeforePageshow = statusRequests;
context.dispatchWindow("pageshow", { persisted: true });
await flushMicrotasks();
assert(context.totalIntervalCount() === 4, "persisted pageshow did not restore polling timers");
assert(metricsRequests === metricsBeforePageshow + 1, "persisted pageshow did not refresh metrics");
assert(statusRequests === statusBeforePageshow + 1, "persisted pageshow did not refresh status");

fakeNow = 12001;
context.markStaleIfNeeded();
assert(
  document.getElementById("statusText").textContent === "Stale",
  `stale metrics did not update status, got ${document.getElementById("statusText").textContent}`,
);
assert(document.getElementById("statusDot").classList.contains("warn"), "stale metrics did not show warning state");

const stalePoll = deferredResponse(sampleMetrics());
context.fetch = async (path, options = {}) => {
  if (path === "/api/metrics") {
    metricsRequests += 1;
    return stalePoll.promise;
  }
  if (path === "/api/status") {
    statusRequests += 1;
    return response(sampleStatus());
  }
  if (path === "/api/settings" && options.method === "POST") {
    settings = mergeDashboardSettings(settings, JSON.parse(options.body));
    return response(settings);
  }
  if (path === "/api/settings") {
    return response(settings);
  }
  return response({ error: "not found" }, 404);
};
const metricsBeforeStaleFetch = metricsRequests;
const staleFetch = context.fetchMetrics();
await flushMicrotasks();
assert(metricsRequests === metricsBeforeStaleFetch + 1, "stale refresh did not request metrics");
assert(document.getElementById("statusText").textContent === "Stale", "stale refresh hid stale status while in flight");
assert(document.getElementById("statusDot").classList.contains("warn"), "stale refresh removed warning state while in flight");
stalePoll.resolve();
await staleFetch;
await flushMicrotasks();
assert(document.getElementById("statusText").textContent === "Live", "stale refresh did not restore live state after success");

const statusTapPoll = deferredResponse(sampleMetrics());
const statusTapClientCheck = deferredResponse({ seen: true, display_mode: "standalone", standalone: true });
context.fetch = async (path, options = {}) => {
  if (path === "/api/metrics") {
    metricsRequests += 1;
    return statusTapPoll.promise;
  }
  if (path === "/api/status") {
    statusRequests += 1;
    return response(sampleStatus());
  }
  if (path === "/api/settings" && options.method === "POST") {
    settings = mergeDashboardSettings(settings, JSON.parse(options.body));
    return response(settings);
  }
  if (path === "/api/settings") {
    return response(settings);
  }
  if (path === "/api/client-check" && options.method === "POST") {
    clientCheckRequests += 1;
    lastClientCheck = JSON.parse(options.body);
    return statusTapClientCheck.promise;
  }
  return response({ error: "not found" }, 404);
};
const clientChecksBeforeStatusTap = clientCheckRequests;
const metricsBeforeStatusTap = metricsRequests;
await document.getElementById("statusStrip").click();
await flushMicrotasks();
assert(metricsRequests === metricsBeforeStatusTap + 1, "status strip tap did not trigger metrics refresh");
assert(clientCheckRequests === clientChecksBeforeStatusTap + 1, "status strip tap did not refresh the client check");
assert(lastClientCheck.interaction === "status_strip_tap", "status strip tap did not include interaction evidence");
assert(document.getElementById("statusText").textContent === "Refreshing", "status strip tap did not show refresh feedback");
statusTapClientCheck.resolve();
await flushMicrotasks();
assert(document.getElementById("statusText").textContent === "Refreshing", "status strip tap confirmed client check before metrics settled");
statusTapPoll.resolve();
await flushMicrotasks();
await flushMicrotasks();
assert(document.getElementById("statusText").textContent === "Client check sent (app)", "status strip tap did not confirm client check success");
runTimeouts();
assert(document.getElementById("statusText").textContent === "Live", "status strip refresh did not restore live state");

const browserModeTapMetrics = deferredResponse(sampleMetrics());
const browserModeClientCheck = deferredResponse({ seen: true, display_mode: "browser", standalone: false });
context.fetch = async (path, options = {}) => {
  if (path === "/api/metrics") {
    metricsRequests += 1;
    return browserModeTapMetrics.promise;
  }
  if (path === "/api/status") {
    statusRequests += 1;
    return response(sampleStatus());
  }
  if (path === "/api/settings" && options.method === "POST") {
    settings = mergeDashboardSettings(settings, JSON.parse(options.body));
    return response(settings);
  }
  if (path === "/api/settings") {
    return response(settings);
  }
  if (path === "/api/client-check" && options.method === "POST") {
    clientCheckRequests += 1;
    lastClientCheck = JSON.parse(options.body);
    return browserModeClientCheck.promise;
  }
  return response({ error: "not found" }, 404);
};
await document.getElementById("statusStrip").click();
await flushMicrotasks();
browserModeClientCheck.resolve();
browserModeTapMetrics.resolve();
await flushMicrotasks();
await flushMicrotasks();
assert(document.getElementById("statusText").textContent === "Client check sent (web)", "status strip tap did not use accepted client-check display mode");
runTimeouts();

// --- Status-strip tap checks for updates -----------------------------------
// On a host running a release, the tap also asks it to check GitHub now (POST
// /api/update/check, or the relay's route for a peer in view) and the strip
// says what it found. A dev build and a view-only browser on the host are left
// out, and an agent without the route is not asked again.
const appState = (expression) => vm.runInContext(expression, context);
let updateCheckPosts = [];
let updateCheckAnswer = () => response({ asked: true, update: { available: false, latest_version: "v0.2.6" } });
let tapStatus = { ...sampleStatus(), version: "v0.2.6", update_check_supported: true };
context.fetch = async (path, options = {}) => {
  if (path === "/api/metrics") {
    metricsRequests += 1;
    return response(sampleMetrics());
  }
  if (path === "/api/status") {
    statusRequests += 1;
    return response(tapStatus);
  }
  if (path === "/api/settings") {
    return response(settings);
  }
  if (path === "/api/client-check" && options.method === "POST") {
    clientCheckRequests += 1;
    return response({ seen: true, display_mode: "standalone", standalone: true });
  }
  if (path === "/api/update/check") {
    updateCheckPosts.push(options);
    return updateCheckAnswer();
  }
  return response({ error: "not found" }, 404);
};
async function tapStrip() {
  await document.getElementById("statusStrip").click();
  for (let i = 0; i < 6; i += 1) {
    await flushMicrotasks();
  }
}
context.renderStatus(tapStatus);

const pendingCheck = deferredResponse({ asked: true, update: { available: false, latest_version: "v0.2.6" } });
updateCheckAnswer = () => pendingCheck.promise;
const statusBeforeCheck = statusRequests;
await document.getElementById("statusStrip").click();
await flushMicrotasks();
assert(updateCheckPosts.length === 1, "a release's status strip tap did not ask for an update check");
assert(updateCheckPosts[0].method === "POST" && updateCheckPosts[0].body === "", "the update check was not an empty POST");
assert(document.getElementById("statusText").textContent === "Checking for updates", `the tap said "${document.getElementById("statusText").textContent}" while checking for updates`);
pendingCheck.resolve();
for (let i = 0; i < 6; i += 1) {
  await flushMicrotasks();
}
assert(document.getElementById("statusText").textContent === "Up to date (0.2.6)", `an up-to-date check said "${document.getElementById("statusText").textContent}"`);
assert(statusRequests === statusBeforeCheck + 2, "the status was not fetched again after the check");
runTimeouts();

updateCheckPosts = [];
updateCheckAnswer = () => response({ asked: true, update: { available: true, latest_version: "v0.2.7" } });
tapStatus = { ...tapStatus, update: { available: true, latest_version: "v0.2.7", url: "https://example.com/v0.2.7" } };
// This browser closed the 0.2.7 banner with its x earlier; a tap that finds
// 0.2.7 offers it again.
context.renderStatus(tapStatus);
await document.getElementById("updateDismissBtn").click();
await flushMicrotasks();
assert(document.getElementById("updatePanel").hidden === true, "the x did not close the 0.2.7 banner");
await tapStrip();
assert(document.getElementById("statusText").textContent === "Update 0.2.7 available", `a check finding 0.2.7 said "${document.getElementById("statusText").textContent}"`);
assert(localStorageValues.has("sysmon:update-dismissed-v0.2.7") === false, "a check finding 0.2.7 kept its dismissal");
assert(document.getElementById("updatePanel").hidden === false, "the banner did not show the release the check found");
assert(/v0\.2\.7 is available\./.test(document.getElementById("updateText").textContent), "the banner did not name the release the check found");
runTimeouts();
tapStatus = { ...tapStatus, update: { available: false, latest_version: "v0.2.6" } };
context.renderStatus(tapStatus);

updateCheckAnswer = () => response({ asked: true, update: { available: false }, error: "dial tcp: no route to host" }, 502);
await tapStrip();
assert(document.getElementById("statusText").textContent === "Update check failed", "a failed check was not reported");
runTimeouts();

// The agent has the check turned off: the tap reads as before.
updateCheckAnswer = () => response({ asked: false, update: { available: false }, error: "the update check is turned off" }, 409);
await tapStrip();
assert(document.getElementById("statusText").textContent === "Client check sent (app)", "a turned-off check replaced the client-check message");
runTimeouts();

// Not asked: a view-only browser on the host, a dev build. A peer in view is
// asked, through the relay (see Host switching).
updateCheckPosts = [];
updateCheckAnswer = () => response({ asked: true, update: { available: false, latest_version: "v0.2.6" } });
appState("state.pairingViewOnly = true");
await tapStrip();
appState("state.pairingViewOnly = false");
assert(updateCheckPosts.length === 0, "a view-only browser asked for an update check");
runTimeouts();
tapStatus = { ...tapStatus, version: "dev" };
context.renderStatus(tapStatus);
await tapStrip();
assert(updateCheckPosts.length === 0, "a dev build asked for an update check");
runTimeouts();
tapStatus = { ...tapStatus, version: "v0.2.6" };
context.renderStatus(tapStatus);
appState("state.hostID = 'peer-1'");
assert(context.canCheckForUpdates() === true, "a peer in view running a release would not be asked for its own update check");
appState("state.hostID = ''");
assert(context.canCheckForUpdates() === true, "the agent's own release would not be asked for an update check");

// An agent without the route (an older one behind this cached shell) answers
// 405 once and is not asked again.
updateCheckAnswer = () => response({ error: "method not allowed" }, 405);
await tapStrip();
assert(updateCheckPosts.length === 1, "the tap did not try the update check");
assert(document.getElementById("statusText").textContent === "Client check sent (app)", "an agent without the route changed the tap's message");
runTimeouts();
await tapStrip();
assert(updateCheckPosts.length === 1, "an agent without the route was asked again");
runTimeouts();
context.renderStatus(sampleStatus());

context.fetch = async (path, options = {}) => {
  if (path === "/api/metrics") {
    metricsRequests += 1;
    return response(sampleMetrics());
  }
  if (path === "/api/status") {
    statusRequests += 1;
    return response(sampleStatus());
  }
  if (path === "/api/settings" && options.method === "POST") {
    return response({ error: "same-origin required" }, 403);
  }
  if (path === "/api/settings") {
    return response(settings);
  }
  return response({ error: "not found" }, 404);
};
await document.getElementById("dimBtn").click();
await flushMicrotasks();
assert(document.getElementById("statusText").textContent === "Settings failed: HTTP 403", "settings failure did not show transient error");
assert(document.getElementById("statusDot").classList.contains("ok"), "settings failure changed live indicator to offline");
assert(!document.getElementById("statusDot").classList.contains("bad"), "settings failure showed bad connection indicator");
assert(document.getElementById("issuesPanel").hidden === false, "settings failure did not show issues panel");
assert(document.getElementById("issuesSummary").textContent === "1 issue", "settings failure issue count did not render");
assert(document.getElementById("issuesList").children[0].textContent === "settings update failed: HTTP 403", "settings failure issue did not render");
runTimeouts();
assert(document.getElementById("statusText").textContent === "Live", "settings failure did not restore previous connection label");
assert(document.getElementById("issuesPanel").hidden === false, "settings failure issue cleared with transient status");
context.fetch = async (path, options = {}) => {
  if (path === "/api/metrics") {
    metricsRequests += 1;
    return response(sampleMetrics());
  }
  if (path === "/api/status") {
    statusRequests += 1;
    return response(sampleStatus());
  }
  if (path === "/api/settings" && options.method === "POST") {
    settings = mergeDashboardSettings(settings, JSON.parse(options.body));
    return response(settings);
  }
  if (path === "/api/settings") {
    return response(settings);
  }
  return response({ error: "not found" }, 404);
};
await context.updateSettings({ dim: false });
assert(document.getElementById("issuesPanel").hidden === true, "successful settings update did not clear settings failure issue");
context.fetch = async (path, options = {}) => {
  if (path === "/api/metrics") {
    metricsRequests += 1;
    return response(sampleMetrics());
  }
  if (path === "/api/status") {
    statusRequests += 1;
    return response(sampleStatus());
  }
  if (path === "/api/settings" && options.method === "POST") {
    settings = mergeDashboardSettings(settings, JSON.parse(options.body));
    return response(settings);
  }
  if (path === "/api/settings") {
    throw new Error("settings read down");
  }
  return response({ error: "not found" }, 404);
};
await context.fetchSettings();
assert(document.getElementById("issuesPanel").hidden === false, "settings read failure did not show issues panel");
assert(document.getElementById("issuesList").children[0].textContent === "settings unavailable: settings read down", "settings read failure issue did not render");
context.fetch = async (path, options = {}) => {
  if (path === "/api/metrics") {
    metricsRequests += 1;
    return response(sampleMetrics());
  }
  if (path === "/api/status") {
    statusRequests += 1;
    return response(sampleStatus());
  }
  if (path === "/api/settings" && options.method === "POST") {
    settings = mergeDashboardSettings(settings, JSON.parse(options.body));
    return response(settings);
  }
  if (path === "/api/settings") {
    return response(settings);
  }
  return response({ error: "not found" }, 404);
};
await context.fetchSettings();
assert(document.getElementById("issuesPanel").hidden === true, "successful settings fetch did not clear settings read failure issue");

// A settings READ failure must not outlive the next successful status poll.
// fetchSettings runs once at load and nothing re-runs it on a timer, so before
// clearSettingsFetchIssue a single load-time race pinned "settings unavailable"
// for the whole session -- while /api/status carried the same settings block
// and renderStatus had been applying it every 60 s.
const settingsReadDownFetch = async (path, options = {}) => {
  if (path === "/api/metrics") {
    metricsRequests += 1;
    return response(sampleMetrics());
  }
  if (path === "/api/status") {
    statusRequests += 1;
    return response(sampleStatus());
  }
  if (path === "/api/settings" && options.method === "POST") {
    settings = mergeDashboardSettings(settings, JSON.parse(options.body));
    return response(settings);
  }
  if (path === "/api/settings") {
    throw new Error("settings read down");
  }
  return response({ error: "not found" }, 404);
};
const settingsHealthyFetch = async (path, options = {}) => {
  if (path === "/api/metrics") {
    metricsRequests += 1;
    return response(sampleMetrics());
  }
  if (path === "/api/status") {
    statusRequests += 1;
    return response(sampleStatus());
  }
  if (path === "/api/settings" && options.method === "POST") {
    settings = mergeDashboardSettings(settings, JSON.parse(options.body));
    return response(settings);
  }
  if (path === "/api/settings") {
    return response(settings);
  }
  return response({ error: "not found" }, 404);
};
context.fetch = settingsReadDownFetch;
await context.fetchSettings();
assert(document.getElementById("issuesList").children[0].textContent === "settings unavailable: settings read down", "settings read failure issue did not re-render");
context.fetch = settingsHealthyFetch;
context.renderStatus(sampleStatus());
assert(document.getElementById("issuesPanel").hidden === true, "status poll carrying settings did not clear the settings read failure issue");

// An UPDATE failure is the opposite: the status poll says nothing about whether
// the user's POST saved, so it must leave that issue standing.
context.fetch = async (path, options = {}) => {
  if (path === "/api/settings" && options.method === "POST") {
    return response({ error: "same-origin required" }, 403);
  }
  return settingsHealthyFetch(path, options);
};
await context.updateSettings({ dim: false });
await flushMicrotasks();
assert(document.getElementById("issuesList").children[0].textContent === "settings update failed: HTTP 403", "settings update failure issue did not render");
context.fetch = settingsHealthyFetch;
context.renderStatus(sampleStatus());
assert(document.getElementById("issuesList").children[0].textContent === "settings update failed: HTTP 403", "status poll cleared a settings update failure it cannot vouch for");
runTimeouts();
await context.updateSettings({ dim: false });
assert(document.getElementById("issuesPanel").hidden === true, "successful settings update did not clear the settings update failure issue");

const steadyPoll = deferredResponse(sampleMetrics());
context.fetch = async (path, options = {}) => {
  if (path === "/api/metrics") {
    metricsRequests += 1;
    return steadyPoll.promise;
  }
  if (path === "/api/status") {
    statusRequests += 1;
    return response(sampleStatus());
  }
  if (path === "/api/settings" && options.method === "POST") {
    settings = mergeDashboardSettings(settings, JSON.parse(options.body));
    return response(settings);
  }
  if (path === "/api/settings") {
    return response(settings);
  }
  return response({ error: "not found" }, 404);
};
const metricsBeforeSteadyFetch = metricsRequests;
const steadyFetch = context.fetchMetrics();
await flushMicrotasks();
assert(metricsRequests === metricsBeforeSteadyFetch + 1, "steady poll did not request metrics");
assert(document.getElementById("statusText").textContent === "Live", "steady poll flickered live status to updating");
steadyPoll.resolve();
await steadyFetch;
await flushMicrotasks();
assert(document.getElementById("statusText").textContent === "Live", "steady poll did not finish live");

context.fetch = async (path) => {
  if (path === "/api/metrics") {
    metricsRequests += 1;
    return response({ error: "offline" }, 503);
  }
  if (path === "/api/status") {
    statusRequests += 1;
    return response(sampleStatus());
  }
  return response(settings);
};
await context.fetchMetrics();
await flushMicrotasks();
assert(document.getElementById("statusText").textContent === "HTTP 503", "metrics failure did not render offline status");
fakeNow = 30000;
context.markStaleIfNeeded();
assert(document.getElementById("statusText").textContent === "HTTP 503", "stale checker overwrote offline status");
assert(document.getElementById("statusDot").classList.contains("bad"), "offline status lost bad indicator");

context.fetch = async (path, options = {}) => {
  if (path === "/api/metrics") {
    metricsRequests += 1;
    return response(sampleMetrics());
  }
  if (path === "/api/status") {
    statusRequests += 1;
    return response(sampleStatus());
  }
  if (path === "/api/settings" && options.method === "POST") {
    settings = mergeDashboardSettings(settings, JSON.parse(options.body));
    return response(settings);
  }
  if (path === "/api/settings") {
    return response(settings);
  }
  if (path === "/api/client-check" && options.method === "POST") {
    clientCheckRequests += 1;
    lastClientCheck = JSON.parse(options.body);
    return response({ seen: true, last_seen: new Date().toISOString(), ...lastClientCheck });
  }
  return response({ error: "not found" }, 404);
};

// The refresh interval is host-side config (CLI flag / env) now; there is no
// on-device refresh control to click. Timer-reschedule behaviour from a saved
// refresh setting is covered by the applySettings/intervalCountForDelay checks
// above and the settings-ordering checks below.

settings = mergeDashboardSettings(settings, { dim: false });
context.applySettings(settings);
const pendingSettingsPosts = [];
context.fetch = async (path, options = {}) => {
  if (path === "/api/settings" && options.method === "POST") {
    const body = JSON.parse(options.body);
    const pending = deferredResponse({ ...settings, ...body });
    pendingSettingsPosts.push({ body, ...pending });
    return pending.promise;
  }
  if (path === "/api/status") {
    statusRequests += 1;
    return response(sampleStatus());
  }
  if (path === "/api/metrics") {
    metricsRequests += 1;
    return response(sampleMetrics());
  }
  return response(settings);
};
const firstDimTap = document.getElementById("dimBtn").click();
await flushMicrotasks();
assert(pendingSettingsPosts.length === 1, "first dim tap did not post settings");
assert(pendingSettingsPosts[0].body.dim === true, "first dim tap did not post enabled dim setting");
assert(document.body.classList.contains("dim"), "first dim tap did not apply optimistic dim state");
assert(document.getElementById("dimBtn").getAttribute("aria-pressed") === "true", "first dim tap did not expose optimistic pressed state");
const secondDimTap = document.getElementById("dimBtn").click();
await flushMicrotasks();
assert(pendingSettingsPosts.length === 2, "second dim tap did not post settings");
assert(pendingSettingsPosts[1].body.dim === false, "second dim tap read stale dim state");
assert(!document.body.classList.contains("dim"), "second dim tap did not undo optimistic dim state");
assert(document.getElementById("dimBtn").getAttribute("aria-pressed") === "false", "second dim tap did not clear optimistic pressed state");
pendingSettingsPosts[1].resolve();
await secondDimTap;
await flushMicrotasks();
pendingSettingsPosts[0].resolve();
await firstDimTap;
await flushMicrotasks();
assert(!document.body.classList.contains("dim"), "older dim settings response overwrote latest optimistic state");

const olderSettingsResponse = deferredResponse(mergeDashboardSettings(defaultSettings(), { dim: false, shift: true, refresh_ms: 2000 }));
const newerSettingsResponse = deferredResponse(mergeDashboardSettings(defaultSettings(), { dim: false, shift: true, refresh_ms: 500 }));
let settingsPostCount = 0;
context.fetch = async (path, options = {}) => {
  if (path === "/api/settings" && options.method === "POST") {
    settingsPostCount += 1;
    return settingsPostCount === 1 ? olderSettingsResponse.promise : newerSettingsResponse.promise;
  }
  if (path === "/api/status") {
    statusRequests += 1;
    return response(sampleStatus());
  }
  if (path === "/api/metrics") {
    metricsRequests += 1;
    return response(sampleMetrics());
  }
  return response(settings);
};
const olderSettingsUpdate = context.updateSettings({ refresh_ms: 2000 });
const newerSettingsUpdate = context.updateSettings({ refresh_ms: 500 });
await flushMicrotasks();
newerSettingsResponse.resolve();
await newerSettingsUpdate;
await flushMicrotasks();
assert(context.intervalCountForDelay(500) === 1, "newer settings response did not apply");
olderSettingsResponse.resolve();
await olderSettingsUpdate;
await flushMicrotasks();
assert(context.intervalCountForDelay(500) === 1, "older settings response overwrote newer refresh state");
assert(context.intervalCountForDelay(2000) === 0, "older settings response left stale refresh selection");

context.fetch = async (path, options = {}) => {
  if (path === "/api/metrics") {
    metricsRequests += 1;
    return response(sampleMetrics());
  }
  if (path === "/api/status") {
    statusRequests += 1;
    return response(sampleStatus());
  }
  if (path === "/api/settings" && options.method === "POST") {
    settings = mergeDashboardSettings(settings, JSON.parse(options.body));
    return response(settings);
  }
  if (path === "/api/settings") {
    return response(settings);
  }
  return response({ error: "not found" }, 404);
};

// At its rated profile the RAM ring is the goal state: full and green, never
// the red a full load ring means.
context.render({ ...sampleMetrics(), memory_speed: { available: true, type: "DDR5", configured_mtps: 6000, jedec_mtps: 4800, rated_mtps: 6000, rated_profile: "EXPO" } });
assert(document.getElementById("memGauge").style.values.get("--inner-p") === "100", "RAM at its rated profile did not fill the inner ring");
assert(document.getElementById("memGauge").style.values.get("--inner-c") === "var(--good)", "RAM at its rated profile did not use the good color");
assert(document.getElementById("memName").textContent === "DDR5 · 6000/6000 EXPO", "RAM identity line did not render the rated pair");

// Without the DMI snapshot unit the running speed is unknown: no ring, and
// the identity line falls back to memory_name.
context.render({ ...sampleMetrics(), memory_speed: { available: false, jedec_mtps: 4800, rated_mtps: 6000, rated_profile: "EXPO", error: "dmidecode needs root" } });
assert(document.getElementById("memGauge").classList.contains("hide-inner"), "unknown running RAM speed did not hide the inner ring");
assert(document.getElementById("memName").textContent === "DDR5 · 5600 MT/s", "RAM identity line did not fall back to memory_name");

context.render(warmingNetworkMetrics());
assert(document.getElementById("netValue").textContent === "NA", "warming network rates did not mute the NET gauge");
assert(document.getElementById("netGauge").classList.contains("unavailable"), "warming network did not mark the NET gauge unavailable");

context.render(unavailableWarmingNetworkMetrics());
assert(document.getElementById("netValue").textContent === "NA", "unavailable warming network did not mute the NET gauge");

context.render(resetNetworkMetrics());
assert(document.getElementById("netValue").textContent === "NA", "reset network counters did not mute the NET gauge");
assert(document.getElementById("netSub").textContent === "--", "reset network counters did not blank the NET gauge sub");

context.render(malformedNumericMetrics());
assert(document.getElementById("cpuValue").textContent === "NA", "malformed CPU value did not render as NA");
assert(document.getElementById("memValue").textContent === "NA", "malformed memory value did not render as NA");
assert(document.getElementById("gpuValue").textContent === "NA", "malformed GPU usage did not render as NA");
assert(document.getElementById("netValue").textContent === "NA", "malformed network rates did not mute the NET gauge");
assert(document.getElementById("cpuGauge").classList.contains("unavailable"), "malformed CPU gauge did not get unavailable class");
assert(document.getElementById("cpuGauge").style.values.get("--p") === "100", "malformed CPU gauge did not use full muted ring");
assert(document.getElementById("cpuGauge").style.values.get("--c") === "#394656", "malformed CPU gauge did not use muted color");
assert(document.getElementById("memGauge").classList.contains("unavailable"), "malformed memory gauge did not get unavailable class");
assert(document.getElementById("cpuGauge").classList.contains("hide-inner"), "malformed CPU clock did not hide the inner ring");

context.render(malformedCapacityCountersMetrics());
assert(document.getElementById("memValue").textContent === "NA", "malformed memory byte counters did not render as NA");
assert(document.getElementById("memGauge").classList.contains("unavailable"), "malformed memory counters did not mute the RAM gauge");
assert(document.getElementById("gpuGauge").classList.contains("hide-inner"), "malformed GPU VRAM counters did not hide the inner ring");

context.render(unsafeCapacityCountersMetrics());
assert(document.getElementById("memValue").textContent === "NA", "unsafe memory byte counters did not render as NA");
assert(document.getElementById("memGauge").classList.contains("unavailable"), "unsafe memory counters did not mute the RAM gauge");

context.render(partialGPUFallbackMetrics());
assert(document.getElementById("gpuValue").textContent === "NA", "partial GPU fallback did not render NA value");
assert(document.getElementById("gpuGauge").classList.contains("unavailable"), "partial GPU fallback did not mute the GPU gauge");
assert(document.getElementById("gpuSub").textContent === "--", "partial GPU fallback did not blank the VRAM sub");
assert(document.getElementById("gpuDetail").textContent === "--", "partial GPU fallback did not blank the GPU detail line");

{
  // Sparkline slots are 5 s peak buckets now, so a degraded frame only blanks
  // the newest bar once it lands in a bucket of its own.
  const degraded = degradedMetrics();
  degraded.timestamp = new Date(Date.parse(degraded.timestamp) + 10_000).toISOString();
  context.render(degraded);
}
assert(document.getElementById("gpuValue").textContent === "NA", "unavailable GPU gauge did not render as NA");
assert(document.getElementById("gpuEnginesPanel").hidden === true, "GPU engines panel stayed visible with no GPU");
assert(document.getElementById("netValue").textContent === "NA", "unavailable network did not mute the NET gauge");
assert(!document.getElementById("cpuGauge").classList.contains("hide-inner"), "unavailable CPU temperature wrongly hid the clock-driven inner ring");
assert(lastSparklineBar("gpuTrend").classList.contains("unavailable"), "unavailable GPU sample did not render muted sparkline bar");
assert(lastSparklineBar("netTrend").classList.contains("unavailable"), "unavailable network sample did not render muted sparkline bar");
assert(document.getElementById("gpuGauge").classList.contains("unavailable"), "unavailable GPU gauge did not get unavailable class");
assert(document.getElementById("gpuGauge").style.values.get("--p") === "100", "unavailable GPU gauge did not use full muted ring");
assert(document.getElementById("gpuGauge").style.values.get("--c") === "#394656", "unavailable GPU gauge did not use muted color");
assert(document.getElementById("netGauge").classList.contains("unavailable"), "unavailable network gauge did not get unavailable class");
assert(document.getElementById("issuesPanel").hidden === false, "degraded metrics did not show collector issues panel");
assert(document.getElementById("issuesSummary").textContent === "4 issues", "collector issues summary did not render count");
assert(document.getElementById("issuesList").children.length === 4, "collector issues list did not render all issues");
assert(document.getElementById("issuesList").children[0].textContent === "disk /backup: statfs denied", "collector issue row did not render first issue");

context.render(manyIssueMetrics());
const issuesPanel = document.getElementById("issuesPanel");
const issuesList = document.getElementById("issuesList");
assert(issuesPanel.getAttribute("aria-expanded") === "false", "many collector issues started expanded");
assert(!issuesPanel.classList.contains("expanded"), "many collector issues started with expanded class");
assert(issuesList.children.length === 6, "collapsed collector issues did not show five rows plus overflow count");
assert(issuesList.children[5].textContent === "2 more", "collapsed collector issues did not show remaining count");
await issuesPanel.click();
assert(issuesPanel.getAttribute("aria-expanded") === "true", "issue panel tap did not expose expanded state");
assert(issuesPanel.classList.contains("expanded"), "issue panel tap did not add expanded class");
assert(issuesList.children.length === 7, "expanded collector issues did not render every issue");
assert(issuesList.children[6].textContent === "gpu Intel temperature: no hwmon temperature exposed", "expanded collector issues missed final issue");
const collapseKey = await issuesPanel.dispatch("keydown", { key: " " });
assert(collapseKey.defaultPrevented === true, "issue panel space key did not prevent default scrolling");
assert(issuesPanel.getAttribute("aria-expanded") === "false", "issue panel space key did not collapse details");
assert(issuesList.children.length === 6, "collapsed issue panel did not restore overflow count");
const ignoredKey = await issuesPanel.dispatch("keydown", { key: "Escape" });
assert(ignoredKey.defaultPrevented === false, "issue panel ignored key unexpectedly prevented default");
assert(issuesPanel.getAttribute("aria-expanded") === "false", "issue panel ignored key toggled details");

metricsRequests = 0;
statusRequests = 0;
clientCheckRequests = 0;
context.fetch = async (path, options = {}) => {
  if (path === "/api/metrics") {
    metricsRequests += 1;
    return response(sampleMetrics());
  }
  if (path === "/api/status") {
    statusRequests += 1;
    return response(sampleStatus());
  }
  if (path === "/api/client-check" && options.method === "POST") {
    clientCheckRequests += 1;
    lastClientCheck = JSON.parse(options.body);
    return response({ seen: true, last_seen: new Date().toISOString(), ...lastClientCheck });
  }
  return response(settings);
};
document.visibilityState = "visible";
context.dispatchWindow("pageshow", { persisted: false });
await flushMicrotasks();
assert(metricsRequests === 0 && statusRequests === 0 && clientCheckRequests === 0, "non-persisted pageshow triggered a lifecycle refresh");
context.dispatchWindow("online");
await flushMicrotasks();
assert(metricsRequests === 1, "online event did not refresh metrics");
assert(statusRequests === 1, "online event did not refresh status");
assert(clientCheckRequests === 1, "online event did not refresh client check");
await flushMicrotasks();
context.dispatchWindow("pageshow", { persisted: true });
await flushMicrotasks();
assert(metricsRequests === 2, "persisted pageshow did not refresh metrics");
assert(statusRequests === 2, "persisted pageshow did not refresh status");
assert(clientCheckRequests === 2, "persisted pageshow did not refresh client check");
document.visibilityState = "hidden";
context.dispatchWindow("online");
await flushMicrotasks();
assert(metricsRequests === 2 && statusRequests === 2 && clientCheckRequests === 2, "hidden online event refreshed the dashboard");
document.visibilityState = "visible";
context.dispatchWindow("offline");
assert(document.getElementById("statusText").textContent === "Offline", "offline event did not mark dashboard offline");
assert(document.getElementById("statusDot").classList.contains("bad"), "offline event did not mark status as bad");
const beaconsBeforePageHide = beaconRequests;
context.dispatchWindow("pagehide");
assert(beaconRequests === beaconsBeforePageHide + 1, "pagehide did not send beacon client check");
assert(lastBeaconPath === "/api/client-check", "pagehide client check beacon used wrong path");

const healthyClientCheckFetch = context.fetch;
context.fetch = async (path, options = {}) => {
  if (path === "/api/client-check" && options.method === "POST") {
    clientCheckRequests += 1;
    return response({ error: "same-origin required" }, 403);
  }
  return healthyClientCheckFetch(path, options);
};
await context.sendClientCheck();
assert(document.getElementById("issuesPanel").hidden === false, "failed client check did not show issues panel");
assert(document.getElementById("issuesSummary").textContent === "1 issue", "failed client check issue count did not render");
assert(document.getElementById("issuesList").children[0].textContent === "client check unavailable: HTTP 403", "failed client check issue did not render");
context.fetch = healthyClientCheckFetch;
await context.sendClientCheck();
assert(document.getElementById("issuesPanel").hidden === true, "successful client check did not clear client check issue");

const pendingMetrics = deferredResponse(sampleMetrics());
metricsRequests = 0;
context.fetch = async (path) => {
  if (path === "/api/metrics") {
    metricsRequests += 1;
    return pendingMetrics.promise;
  }
  if (path === "/api/status") {
    return response(sampleStatus());
  }
  return response(settings);
};
const firstFetch = context.fetchMetrics();
const secondFetch = context.fetchMetrics();
await flushMicrotasks();
assert(metricsRequests === 1, "overlapping metrics polls were not coalesced");
pendingMetrics.resolve();
await Promise.all([firstFetch, secondFetch]);
await flushMicrotasks();

const originalAbortController = context.AbortController;
context.AbortController = undefined;
context.fetch = async () => new Promise(() => {});
const fallbackTimeout = context.fetchWithTimeout("/api/metrics", { cache: "no-store" }, 25)
  .then(
    () => "resolved",
    (error) => error.message,
  );
runTimeouts();
assert(await fallbackTimeout === "Request timed out", "fetch timeout fallback did not reject without AbortController");

let abortCalls = 0;
context.AbortController = class {
  constructor() {
    this.signal = { ignored: true };
  }

  abort() {
    abortCalls += 1;
  }
};
context.fetch = async () => new Promise(() => {});
const abortTimeout = context.fetchWithTimeout("/api/metrics", { cache: "no-store" }, 25)
  .then(
    () => "resolved",
    (error) => error.message,
  );
runTimeouts();
assert(await abortTimeout === "Request timed out", "fetch timeout race did not reject when abort was ignored");
assert(abortCalls === 1, "fetch timeout did not call AbortController.abort");

// The deadline covers the body too: fetch resolves at the headers, and a body
// that then stalls must not leave response.json() (and a caller's in-flight
// flag) pending forever.
abortCalls = 0;
context.fetch = async () => ({ ok: true, status: 200, json: () => new Promise(() => {}) });
const stalledResponse = await context.fetchWithTimeout("/api/metrics", { cache: "no-store" }, 25);
assert(abortCalls === 0, "fetch timeout aborted a request whose headers arrived in time");
const stalledBody = stalledResponse.json().then(
  () => "resolved",
  (error) => error.message,
);
runTimeouts();
assert(await stalledBody === "Request timed out", "a stalled response body did not time out");
assert(abortCalls === 1, "a stalled response body did not abort the request");

abortCalls = 0;
context.fetch = async () => response({ hostname: "labbox" });
const timelyResponse = await context.fetchWithTimeout("/api/metrics", { cache: "no-store" }, 25);
const timelyBody = await timelyResponse.json();
assert(timelyBody.hostname === "labbox", "a timely response body was not passed through");
runTimeouts();
assert(abortCalls === 0, "a read body left its timeout armed");

context.fetch = async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError("bad json"); } });
const badBody = await (await context.fetchWithTimeout("/api/metrics", { cache: "no-store" }, 25)).json().then(
  () => "resolved",
  (error) => error.message,
);
assert(badBody === "bad json", `a body parse error was replaced by ${badBody}`);
context.fetch = async () => new Promise(() => {});
context.AbortController = originalAbortController;

// Script error banner: app.js reports its own exceptions and unhandled
// rejections in one #scriptError banner, the first message kept and later
// ones counted, and leaves network failures and other origins' errors alone.
{
  const banner = document.getElementById("scriptError");
  const text = document.getElementById("scriptErrorText");
  const more = document.getElementById("scriptErrorMore");
  assert(context.sysmonScriptErrors === true, "app.js did not take over script error reporting from boot.js");
  assert(context.sysmonDashboardStarted === true, "app.js did not tell boot.js's watchdog it started");
  // The DOM mock does not read the hidden attribute (static_test.go pins it
  // on #scriptError); nothing on a healthy load showed it, so start hidden.
  assert(text.textContent === "", "the script error banner was filled on a healthy load");
  banner.hidden = true;
  for (const ignorable of [
    ["error", { target: { tagName: "IMG" }, message: "" }],
    ["error", { message: "Script error." }],
    ["error", { message: "ResizeObserver loop completed with undelivered notifications." }],
    ["unhandledrejection", { reason: { name: "TypeError", message: "Failed to fetch" } }],
    ["unhandledrejection", { reason: new Error("Request timed out") }],
    ["unhandledrejection", { reason: { name: "AbortError", message: "The operation was aborted." } }],
  ]) {
    context.dispatchWindow(...ignorable);
  }
  assert(banner.hidden === true, "a network failure or another origin's error showed the script error banner");
  context.dispatchWindow("error", { message: "Uncaught TypeError: x is undefined", error: new TypeError("x is undefined") });
  assert(banner.hidden === false, "an uncaught exception did not show the script error banner");
  assert(text.textContent === "Dashboard script error: Uncaught TypeError: x is undefined — ", `banner read ${text.textContent}`);
  context.dispatchWindow("error", { message: "Uncaught TypeError: x is undefined", error: new TypeError("x is undefined") });
  assert(more.textContent === "", "a repeated error was counted again");
  context.dispatchWindow("unhandledrejection", { reason: new Error("render failed") });
  context.dispatchWindow("unhandledrejection", { reason: "plain reason" });
  assert(more.textContent === " (+2 more)", `later errors were not counted: ${more.textContent}`);
  assert(text.textContent.includes("x is undefined"), "a later error replaced the first message");
  const reloadsBefore = reloadCount;
  await document.getElementById("scriptErrorReload").click();
  assert(reloadCount === reloadsBefore + 1, "the banner's reload button did not reload");
  banner.hidden = true;
  banner.dataset = {};
  more.textContent = "";
}

// boot.js runs before app.js in its own right: it reports app.js failing to
// load, an error before app.js takes over, and a dashboard that never starts.
{
  const bootJS = readFileSync(new URL("./static/boot.js", import.meta.url), "utf8");
  function runBoot() {
    const bootDocument = new Document(html);
    bootDocument.getElementById("scriptError").hidden = true;
    const listeners = new Map();
    const timeouts = [];
    let reloads = 0;
    const bootContext = {
      document: bootDocument,
      location: { reload: () => { reloads += 1; } },
      addEventListener: (name, callback) => {
        listeners.set(name, [...(listeners.get(name) || []), callback]);
      },
      setTimeout: (callback, delay) => {
        timeouts.push({ callback, delay });
        return timeouts.length;
      },
    };
    bootContext.window = bootContext;
    vm.runInNewContext(bootJS, bootContext, { filename: "static/boot.js" });
    return {
      context: bootContext,
      fire: (name, event) => (listeners.get(name) || []).forEach((callback) => callback(event)),
      runTimeouts: () => timeouts.splice(0).forEach((entry) => entry.callback()),
      timeouts,
      reloads: () => reloads,
      banner: () => bootDocument.getElementById("scriptError"),
      text: () => bootDocument.getElementById("scriptErrorText").textContent,
      more: () => bootDocument.getElementById("scriptErrorMore").textContent,
      ready: () => bootDocument.dispatch("DOMContentLoaded"),
    };
  }

  const failedLoad = runBoot();
  failedLoad.fire("error", { target: { tagName: "SCRIPT", getAttribute: (name) => (name === "src" ? "/app.js" : null) } });
  assert(failedLoad.banner().hidden === false && failedLoad.text() === "Dashboard script error: could not load /app.js — ", `boot.js on a failed app.js load: ${failedLoad.text()}`);
  failedLoad.fire("error", { target: { tagName: "LINK" }, message: "" });
  assert(failedLoad.more() === "", "boot.js counted a stylesheet or image load failure as a script error");
  await failedLoad.context.document.getElementById("scriptErrorReload").click();
  assert(failedLoad.reloads() === 1, "boot.js's reload button did not reload");
  failedLoad.ready();
  assert(failedLoad.timeouts.length === 1 && failedLoad.timeouts[0].delay === 10000, "boot.js did not arm a 10 s watchdog at DOMContentLoaded");
  failedLoad.runTimeouts();
  assert(failedLoad.more() === " (+1 more)", "boot.js's watchdog did not add to the banner already up");

  const foreign = runBoot();
  foreign.fire("error", { message: "Script error." });
  assert(foreign.banner().hidden === true, "boot.js reported another origin's opaque script error");

  const parseError = runBoot();
  parseError.fire("error", { message: "Uncaught SyntaxError: Unexpected token '}'" });
  assert(parseError.text() === "Dashboard script error: Uncaught SyntaxError: Unexpected token '}' — ", `boot.js on an app.js parse error: ${parseError.text()}`);

  const neverStarted = runBoot();
  assert(neverStarted.timeouts.length === 0, "boot.js armed its watchdog before DOMContentLoaded");
  neverStarted.ready();
  neverStarted.runTimeouts();
  assert(neverStarted.text() === "Dashboard script error: the dashboard did not start — ", `boot.js watchdog: ${neverStarted.text()}`);

  const healthy = runBoot();
  healthy.context.sysmonScriptErrors = true;
  healthy.fire("error", { message: "Uncaught Error: app.js reports this one" });
  healthy.fire("unhandledrejection", { reason: new Error("and this one") });
  healthy.ready();
  healthy.context.sysmonDashboardStarted = true;
  healthy.runTimeouts();
  assert(healthy.banner().hidden === true, "boot.js reported an error app.js owns, or its watchdog fired on a started dashboard");
}

// App details page: the page renders the per-process table,
// supports the Apps/Processes toggle, and re-sorts on a header tap. Drive the
// render through the sample metrics fixture, then exercise the view/sort
// helpers directly because the layout-less DOM mock does not wire the sort
// header buttons (document.querySelectorAll returns [] for non-fixture
// selectors).
context.render(sampleMetrics());
assert(document.getElementById("processesSummary").textContent === "87 processes", "process page header did not render total process count");
assert(document.getElementById("agentCost").hidden === false, "the agent's own cost stayed hidden");
// GPU engines panel (Status page): the primary GPU's engines.
assert(document.getElementById("gpuEnginesPanel").hidden === false, "GPU engines panel stayed hidden with engines reported");
assert(document.getElementById("gpuEnginesSummary").textContent === "GPU 0", "GPU engines panel did not name the GPU");
{
  const engineRows = document.getElementById("gpuEnginesList").children;
  assert(engineRows.length === 2, "GPU engines panel did not render one row per engine");
  assert(engineRows[0].children[0].textContent === "3D" && engineRows[0].children[2].textContent === "22%", "GPU engine row did not render name and usage");
  assert(engineRows[1].children[1].children[0].style.values.get("--w") === "12%", "GPU engine bar did not scale to its usage");
}
assert(document.getElementById("agentCost").textContent === "This agent: 0.2% CPU · 0.07 cores · 234 MB · 3 processes", `agent cost line = ${document.getElementById("agentCost").textContent}`);
assert(document.getElementById("agentCost").title === "Includes sysmon-agent, pwsh, conhost", "agent cost did not name its processes");
assert(document.getElementById("processesPanel").classList.contains("processes-unavailable") === false, "available process set still flagged unavailable");
let procRows = document.getElementById("processesBody").children;
assert(procRows.length === 3, "apps view did not render one row per app group");
// Default sort is CPU desc: blender(60), chrome(24), systemd(1).
assert(procRows[0].children[0].textContent === "blender", "apps view did not sort by CPU desc");
assert(procRows[1].children[0].textContent === "chrome · 3", "apps view did not render app PID count");
assert(procRows[2].children[0].textContent === "systemd", "apps view third row name mismatch");
// Unavailable GPU cell renders an em dash for the non-CUDA app.
assert(procRows[2].children[3].textContent === "—", "unavailable GPU memory cell did not render em dash");
assert(procRows[2].children[3].classList.contains("unavailable") === true, "unavailable GPU cell missing unavailable class");
// Tapping an app row opens what it merged; tapping again closes it, and the
// open row survives the next frame's re-render.
assert(procRows[1].children.length === 5, "a closed app row rendered a detail line");
await procRows[1].click();
procRows = document.getElementById("processesBody").children;
assert(procRows[1].children[5]?.className === "processes-detail", "tapping an app row did not open its detail line");
assert(procRows[1].children[5].textContent === "3 processes: chrome ×2 · crashpad", "app row detail did not list its members");
assert(procRows[1].getAttribute("aria-expanded") === "true", "open app row did not report aria-expanded");
context.render(sampleMetrics());
procRows = document.getElementById("processesBody").children;
assert(procRows[1].children[5]?.textContent === "3 processes: chrome ×2 · crashpad", "open app row closed on the next frame");
await procRows[1].click();
procRows = document.getElementById("processesBody").children;
assert(procRows[1].children.length === 5, "a second tap did not close the app row");
// An agent older than the process tree sends no members: the count stands alone.
await procRows[0].click();
procRows = document.getElementById("processesBody").children;
assert(procRows[0].children[5].textContent === "1 process", "app row without members did not fall back to the count");
await procRows[0].click();
// Toggle to the Processes view.
context.setProcessesView("processes");
procRows = document.getElementById("processesBody").children;
assert(procRows.length === 2, "processes view did not render one row per PID");
assert(procRows[0].children[0].textContent === "blender · 202", "processes view did not sort by CPU desc or render PID label");
await procRows[0].click();
procRows = document.getElementById("processesBody").children;
assert(procRows[0].children[5]?.textContent === "parent zsh · 150 · 0 children · under kitty-session · 140", "process row detail did not place the PID in its tree");
await procRows[1].click();
procRows = document.getElementById("processesBody").children;
assert(procRows[0].children.length === 5, "opening a second row left the first one open");
assert(procRows[1].children[5]?.textContent === "parent systemd · 1 · 2 children", "a process that is its own launcher named itself as its launcher");
await procRows[1].click();
assert(document.getElementById("processesViewProcs").getAttribute("aria-selected") === "true", "processes toggle did not mark the Processes tab selected");
assert(document.getElementById("processesViewApps").getAttribute("aria-selected") === "false", "processes toggle did not clear the Apps tab selection");
// Re-sort by memory: first tap defaults to descending, so blender(2GB) comes
// before chrome(805MB).
context.setProcSort("memory");
procRows = document.getElementById("processesBody").children;
assert(procRows[0].children[0].textContent === "blender · 202", "memory sort did not default to descending");
// Tapping the active column flips direction: memory asc -> chrome first.
context.setProcSort("memory");
procRows = document.getElementById("processesBody").children;
assert(procRows[0].children[0].textContent === "chrome · 101", "memory re-sort did not flip to ascending");
// Re-sort by name: must order lexicographically, not fall through to the PID
// tiebreaker (regression guard for the dead name-sort path). The name column
// defaults to ascending (alphabetical), so blender sorts before chrome; the
// buggy PID fallthrough would have put chrome (pid 101) first.
context.setProcSort("name");
procRows = document.getElementById("processesBody").children;
assert(procRows[0].children[0].textContent === "blender · 202", "name sort asc did not order lexicographically");
// Flip to descending: chrome before blender (buggy PID fallthrough gives blender).
context.setProcSort("name");
procRows = document.getElementById("processesBody").children;
assert(procRows[0].children[0].textContent === "chrome · 101", "name sort desc did not order lexicographically");
// A host that reports per-process GPU utilization (Windows) switches the GPU
// column from memory to percent, and the detail line names the busiest engine
// and carries the memory the column no longer shows.
{
  const withGPU = sampleMetrics();
  withGPU.processes.processes[0].gpu_percent = { available: true, value: 41.6, unit: "%" };
  withGPU.processes.processes[0].gpu_engine = "Video Encode";
  withGPU.processes.processes[1].gpu_percent = { available: true, value: 0, unit: "%" };
  context.render(withGPU);
  procRows = document.getElementById("processesBody").children;
  assert(procRows[0].children[0].textContent === "chrome · 101", "GPU fixture did not keep the name-desc order");
  assert(procRows[0].children[3].textContent === "42%", `GPU column = ${procRows[0].children[3].textContent}, want utilization`);
  assert(procRows[1].children[3].textContent === "0%", "an idle process did not read 0% GPU");
  await procRows[0].click();
  procRows = document.getElementById("processesBody").children;
  assert(procRows[0].children[5]?.textContent === "parent systemd · 1 · 2 children · GPU 42% Video Encode · VRAM 256 MB", `GPU detail = ${procRows[0].children[5]?.textContent}`);
  await procRows[0].click();
  context.render(sampleMetrics());
  procRows = document.getElementById("processesBody").children;
  assert(procRows[0].children[3].textContent === "256 MB", "GPU column did not fall back to memory without utilization");
}
// Back to apps view + default sort for the rest of the suite.
context.setProcessesView("apps");
context.setProcSort("cpu");
// Unavailable process set degrades to a message row.
context.render({ ...sampleMetrics(), processes: { available: false, error: "per-process metrics not supported on this platform" } });
assert(document.getElementById("processesSummary").textContent === "unavailable", "unavailable process set did not render summary");
assert(document.getElementById("processesBody").children.length === 1, "unavailable process set did not render a message row");
assert(document.getElementById("agentCost").hidden === true, "agent cost stayed visible with no process set");
assert(document.getElementById("processesPanel").classList.contains("processes-unavailable") === true, "unavailable process set did not flag the panel");
context.render(sampleMetrics());

// An update first detected on a status poll opens the notice automatically.
assert(document.getElementById("updatePanel").hidden === true, "update panel visible without an available update");
const statusWithUpdate = { ...sampleStatus(), update: { available: true, latest_version: "v0.2.0", url: "https://example.com/v0.2.0" }, update_check_supported: true };
const fetchBeforeNotice = context.fetch;
context.fetch = async (path, options) => path === "/api/status"
  ? response(statusWithUpdate)
  : fetchBeforeNotice(path, options);
const hadStatusTimer = intervalCountForDelay(60000) > 0;
if (!hadStatusTimer) context.scheduleStatusPolling();
runIntervalsForDelay(60000);
await flushMicrotasks();
if (!hadStatusTimer) context.clearDashboardInterval("statusTimer");
context.fetch = fetchBeforeNotice;
assert(document.getElementById("updatePanel").hidden === false, "update panel hidden despite available update");
assert(document.getElementById("updateAnnouncement").textContent === "Sysmon v0.2.0 is available.", "automatic update was not announced");
assert(document.getElementById("updateText").textContent === "Sysmon v0.2.0 is available.", "update notice did not render the latest version");
// Same status again does not flip the banner off (dismissal is the off-switch).
context.renderStatus({ ...sampleStatus(), update: { available: true, latest_version: "v0.2.0", url: "https://example.com/v0.2.0" }, update_check_supported: true });
assert(document.getElementById("updatePanel").hidden === false, "repeated update status hid the banner without a dismiss");
// Dismiss removes the banner for this version.
const escapeNotice = await document.getElementById("updatePanel").dispatch("keydown", { key: "Escape" });
assert(escapeNotice.defaultPrevented, "Escape did not dismiss the update notice");
await flushMicrotasks();
assert(document.getElementById("updatePanel").hidden === true, "dismiss did not hide the update panel");
assert(context.localStorage.getItem("sysmon:update-dismissed-v0.2.0") === "1", "dismiss did not persist per-version");
// A new version re-announces itself.
context.renderStatus({ ...sampleStatus(), update: { available: true, latest_version: "v0.3.0", url: "https://example.com/v0.3.0" }, update_check_supported: true });
assert(document.getElementById("updatePanel").hidden === false, "newer release did not re-show the update panel");
assert(/v0\.3\.0 is available\./.test(document.getElementById("updateText").textContent), "update banner text did not refresh to the new version");
// Unsupported host (Linux/console): banner stays hidden even if available.
context.renderStatus({ ...sampleStatus(), update: { available: true, latest_version: "v0.3.0", url: "https://example.com/v0.3.0" }, update_check_supported: false });
assert(document.getElementById("updatePanel").hidden === true, "update panel visible on an unsupported host");
// A Linux host before -update-setup: no button, the command to run instead.
const updateCommandText = "sudo /usr/local/bin/sysmon-agent -update";
context.renderStatus({
  ...sampleStatus(),
  update: { available: true, latest_version: "v0.3.0", url: "https://example.com/v0.3.0" },
  update_check_supported: false,
  update_command: updateCommandText,
});
assert(document.getElementById("updatePanel").hidden === false, "a host with an update command hid the banner");
assert(document.getElementById("updateApplyBtn").hidden === true, "the Update button showed where the dashboard cannot update");
assert(document.getElementById("updateCommand").hidden === false, "the command to run on the host was hidden");
assert(document.getElementById("updateCommand").textContent === updateCommandText, "the banner showed a different command");
assert(/on the host/.test(document.getElementById("updateText").textContent), "the banner did not say where to run the command");
// Click Update: dashboard POSTs /api/update, flips into the applying state on
// 202, and shows the "will reload automatically" message. Test the non-202 path
// first because the applying state is sticky after a 202 (the banner waits for
// the staleness reload).
const updateFetch = context.fetch;
let updatePosted = null;
// Non-202 outcome surfaces the agent's reason in an error banner.
context.fetch = async (path, options = {}) => {
  if (path === "/api/update") {
    updatePosted = options;
    return { ok: false, status: 501, json: async () => ({ error: "self-update is supported only for the Windows service" }) };
  }
  return updateFetch(path, options);
};
context.renderStatus({ ...sampleStatus(), update: { available: true, latest_version: "v0.3.0", url: "https://example.com/v0.3.0" }, update_check_supported: true });
assert(document.getElementById("updateApplyBtn").hidden === false, "the Update button stayed hidden after the host could update again");
assert(document.getElementById("updateCommand").hidden === true, "the host command stayed up beside the Update button");
await document.getElementById("updateApplyBtn").click();
await flushMicrotasks();
assert(updatePosted && updatePosted.method === "POST", "Update click did not POST /api/update");
assert(document.getElementById("updatePanel").classList.contains("update-error") === true, "non-202 outcome did not flag the banner as update-error");
assert(/Windows service/.test(document.getElementById("updateText").textContent), "error banner text missing the agent reason");
// Now swap to the 202 response and retry: the applying banner flips on with the
// "will reload automatically" message.
context.fetch = async (path, options = {}) => {
  if (path === "/api/update") {
    updatePosted = options;
    return { ok: true, status: 202, json: async () => ({ accepted: true, latest_version: "v0.3.0", current_version: "v0.2.0", stage: "applied" }) };
  }
  return updateFetch(path, options);
};
await document.getElementById("updateApplyBtn").click();
await flushMicrotasks();
assert(document.getElementById("updatePanel").classList.contains("update-applying") === true, "applying banner did not flip to update-applying");
assert(/will reload automatically/.test(document.getElementById("updateText").textContent), "applying banner text missing reload hint");
context.fetch = updateFetch;

// --- Stream liveness watchdog ---------------------------------------------
// Regression: an agent restart, a host reboot, a sleep/resume or a WiFi roam can
// leave the EventSource in a zombie OPEN state -- the socket is dead but the
// browser never fires `error`, so handleStreamError never runs. The dashboard
// used to sit frozen on its last frame until someone tapped the status strip
// (which refetches). The 5 s liveness tick must rebuild a stream that has gone
// silent, and give up on streaming altogether if rebuilding does not help.
const streamSources = [];
class FakeEventSource {
  constructor(url) {
    this.url = url;
    this.readyState = 1;
    this.closed = false;
    streamSources.push(this);
  }

  close() {
    this.closed = true;
    this.readyState = 2;
  }
}
context.EventSource = FakeEventSource;
document.visibilityState = "visible";
fakeNow = 500000;
// The timeout scenarios above leave context.fetch as a never-resolving stub
// that counts nothing, so this scenario installs its own responder.
context.fetch = async (path, options = {}) => {
  if (path === "/api/metrics") {
    metricsRequests += 1;
    return response(sampleMetrics());
  }
  if (path === "/api/status") {
    return response(sampleStatus());
  }
  if (path === "/api/client-check" && options.method === "POST") {
    clientCheckRequests += 1;
    return response({ seen: true });
  }
  return response(settings);
};
context.schedulePolling();
assert(streamSources.length === 1, "schedulePolling did not open a stream once EventSource was available");
assert(streamSources[0].url === "/api/stream", `stream opened the wrong url: ${streamSources[0].url}`);

streamSources[0].onmessage({ data: JSON.stringify(sampleMetrics()) });
assert(document.getElementById("statusText").textContent === "Live", "stream message did not put the dashboard live");
assert(document.getElementById("hostname").textContent === "labbox", "stream message did not render metrics");

// A connection that is merely quiet, right up to the limit, is left alone.
fakeNow += 15000;
context.checkDashboardLiveness();
await flushMicrotasks();
assert(streamSources.length === 1, "watchdog rebuilt a stream that was still inside the silence window");
assert(streamSources[0].closed === false, "watchdog closed a stream that was still inside the silence window");

// One millisecond past the limit: the zombie is torn down and replaced, and the
// refetch repaints immediately instead of waiting on the new source.
const metricsBeforeRevive = metricsRequests;
fakeNow += 1;
context.checkDashboardLiveness();
await flushMicrotasks();
assert(streamSources[0].closed === true, "watchdog did not close the silent stream");
assert(streamSources.length === 2, "watchdog did not reopen the stream after silence");
assert(metricsRequests === metricsBeforeRevive + 1, "watchdog did not refetch metrics while rebuilding the stream");
assert(document.getElementById("statusText").textContent === "Live", "watchdog rebuild left the dashboard off-live");

// A delivered message resets the reconnect budget, so a stream that recovers is
// never demoted for failures it already recovered from.
streamSources[1].onmessage({ data: JSON.stringify(sampleMetrics()) });
fakeNow += 15001;
context.checkDashboardLiveness();
await flushMicrotasks();
assert(streamSources.length === 3, "second silent window did not rebuild the stream again");

// Strikes two and three with no message in between: reconnecting is not working
// on this path at all, so streaming is abandoned for the session and the metrics
// poll takes over.
fakeNow += 15001;
context.checkDashboardLiveness();
await flushMicrotasks();
assert(streamSources.length === 4, "third silent window did not rebuild the stream");
const timersBeforeDemotion = context.totalIntervalCount();
fakeNow += 15001;
context.checkDashboardLiveness();
await flushMicrotasks();
assert(streamSources.length === 4, "watchdog kept reopening the stream past the failure limit");
assert(streamSources[3].closed === true, "watchdog did not close the stream when demoting to polling");
assert(
  context.totalIntervalCount() === timersBeforeDemotion + 1,
  "demoting to polling did not start the metrics poll timer",
);
delete context.EventSource;

// Device use is separate from mute. Older hosts and stale observations must
// stop animations rather than leave an apparently live capture indicator.
const activityNow = new Date().toISOString();
const liveDevices = {
  microphone: { state: "active", observed_at: activityNow },
  camera: { state: "active", observed_at: activityNow },
  camera_control: { state: "enabled", available: true, restore_pending: false },
};
context.renderDeviceActivity(liveDevices, activityNow);
assert(document.getElementById("micCtlState").textContent === "—", "unobserved mute state appeared known");
assert(document.getElementById("cameraCtlState").textContent === "On", "enabled camera state missing");
assert(document.getElementById("cameraCtl").classList.contains("device-on"), "enabled camera lacks on border");
assert(!document.getElementById("micCtl").classList.contains("device-on"), "unknown microphone has on border");
assert(document.getElementById("micCtl").classList.contains("activity-active"), "microphone use has no animated state");
assert(document.getElementById("cameraCtl").classList.contains("activity-active"), "camera use has no animated state");
assert(document.getElementById("micCtlUsage").textContent === "Busy", "microphone use label missing");
assert(document.getElementById("cameraCtlUsage").textContent === "Busy", "camera use label missing");
context.setControlMuted("mic_mute", document.getElementById("micCtl"), true);
assert(document.getElementById("micCtlUsage").textContent === "Busy", "mute erased capture activity");
assert(document.getElementById("micCtl").getAttribute("aria-label").includes("currently muted"), "activity hid mute state from accessible label");
assert(document.getElementById("micCtlState").textContent === "Off", "activity hid visible mute state");
assert(!document.getElementById("micCtl").classList.contains("device-on"), "muted microphone kept on border");
context.setCameraControlState({ state: "disabled", available: true, restore_pending: true });
assert(document.getElementById("cameraCtlState").textContent === "Off", "activity hid visible camera state");
assert(!document.getElementById("cameraCtl").classList.contains("device-on"), "disabled busy camera kept on border");
assert(document.getElementById("cameraCtlUsage").textContent === "Busy", "camera state erased activity");
const announcement = document.getElementById("deviceActivityStatus").textContent;
context.renderDeviceActivity(liveDevices, activityNow);
assert(document.getElementById("deviceActivityStatus").textContent === announcement, "unchanged activity announcement changed");
context.renderDeviceActivity({
  ...liveDevices,
  microphone: { state: "idle", observed_at: activityNow },
  camera: { state: "idle", observed_at: activityNow },
  camera_control: { state: "disabled", available: true, restore_pending: true },
}, activityNow);
assert(document.getElementById("micCtl").classList.contains("activity-idle"), "idle microphone state missing");
assert(document.getElementById("micCtlUsage").textContent === "Idle", "idle usage label missing");
assert(!document.getElementById("micCtl").classList.contains("device-on"), "idle activity gave muted mic an on border");
assert(document.getElementById("micCtlState").textContent === "Off", "idle microphone lost its mute state");
assert(document.getElementById("cameraCtlState").textContent === "Off", "disabled camera label missing");
assert(document.getElementById("cameraCtl").getAttribute("aria-label").includes("Restore"), "camera restore action missing");
context.renderDeviceActivity({
  ...liveDevices,
  microphone: { state: "active", observed_at: "2000-01-01T00:00:00Z" },
  camera: { state: "unknown", observed_at: activityNow },
}, activityNow);
for (const id of ["micCtl", "cameraCtl"]) {
  assert(!document.getElementById(id).classList.contains("activity-active"), `${id} animated stale or unknown data`);
  assert(!document.getElementById(id).classList.contains("activity-idle"), `${id} represented unknown data as idle`);
}
// The holder's name replaces "Busy"; extra holders show as a count, and a
// sound server named alone says the app behind it is unknown.
context.renderDeviceActivity({
  ...liveDevices,
  microphone: { state: "active", observed_at: activityNow, apps: [{ pid: 42, name: "Zoom" }, { name: "firefox" }, { name: "obs" }] },
  camera: { state: "active", observed_at: activityNow, apps: [{ pid: 7, name: "pipewire", sound_server: true }] },
}, activityNow);
assert(document.getElementById("micCtlUsage").textContent === "Zoom +2", "microphone holder name missing");
assert(document.getElementById("micCtlUsage").title === "in use by Zoom, firefox, obs", "microphone holder list missing from title");
assert(document.getElementById("micCtl").getAttribute("aria-label").includes("in use by Zoom, firefox, obs"), "holders missing from accessible label");
assert(document.getElementById("micCtl").title.startsWith("In use by Zoom"), "holders missing from button title");
assert(document.getElementById("cameraCtlUsage").textContent === "pipewire", "sound-server holder missing");
assert(document.getElementById("cameraCtlUsage").title.includes("not identified"), "sound-server holder claimed to be the app");
assert(document.getElementById("deviceActivityStatus").textContent.startsWith("Microphone: in use by Zoom, firefox, obs. Camera: in use through pipewire"), "holders missing from announcement");
context.renderDeviceActivity({
  ...liveDevices,
  microphone: { state: "idle", observed_at: activityNow, apps: [{ name: "Zoom" }] },
}, activityNow);
assert(document.getElementById("micCtlUsage").textContent === "Idle", "idle microphone named a holder");
context.renderDeviceActivity(liveDevices, activityNow);
assert(document.getElementById("micCtlUsage").textContent === "Busy", "holder name outlived its reading");
assert(document.getElementById("cameraCtlUsage").textContent === "Busy", "camera holder name outlived its reading");
// Host clocks ahead or behind the browser must keep fresh idle borders stable.
for (const offset of [-3600000, 3600000]) {
  const hostTime = new Date(Date.now() + offset).toISOString();
  const devices = {
    microphone: { state: "idle", observed_at: hostTime },
    camera: { state: "idle", observed_at: hostTime },
  };
  context.renderDeviceActivity(devices, hostTime);
  for (let tick = 0; tick < 4; tick++) {
    fakeNow += 2000;
    context.renderDeviceActivity(devices);
    for (const id of ["micCtl", "cameraCtl"]) {
      assert(document.getElementById(id).classList.contains("activity-idle"), `${id} lost fresh border with host clock offset ${offset}`);
    }
  }
  fakeNow += 3000;
  context.renderDeviceActivity(devices);
  for (const id of ["micCtl", "cameraCtl"]) {
    assert(!document.getElementById(id).classList.contains("activity-idle"), `${id} kept border after activity stopped refreshing`);
  }
}
context.renderDeviceActivity(liveDevices, activityNow);
context.setConnectionState("paused", "Paused");
assert(!document.getElementById("cameraCtl").classList.contains("activity-active"), "paused camera kept animating");
context.renderDeviceActivity(null);
assert(document.getElementById("micCtlUsage").textContent === "—", "missing activity appeared idle");
context.setControlMuted("mic_mute", document.getElementById("micCtl"), false);
assert(document.getElementById("micCtlState").textContent === "On", "unmute state missing");
assert(document.getElementById("micCtl").classList.contains("device-on"), "unmuted microphone lacks on border");
assert(document.getElementById("micCtl").getAttribute("aria-label").includes("unmuted; usage unknown"), "compact labels lost accessible meaning");
assert(document.getElementById("micCtlUsage").textContent === "—", "unmute changed usage");
assert(!document.getElementById("micCtl").classList.contains("activity-active"), "older host retained mic animation");

// --- Toggle sync ---------------------------------------------------------------
// The host reports mute state on every device sample, so a mute changed outside
// Sysmon shows without a toggle. A toggle in flight shows only a busy mark, the
// confirmed result shows at once, and a sample taken before the toggle never
// paints over it.
{
  const savedFetch = context.fetch;
  const mic = document.getElementById("micCtl");
  const camera = document.getElementById("cameraCtl");
  const speaker = document.getElementById("volumeCtl");
  const micState = () => document.getElementById("micCtlState").textContent;
  const cameraState = () => document.getElementById("cameraCtlState").textContent;
  const speakerLabel = () => document.getElementById("volumeCtlLabel").textContent;
  const at = () => new Date().toISOString();
  const frame = (microphoneMute, speakerMute = "unmuted", cameraControl = "enabled") => ({
    microphone: { state: "idle", observed_at: at() },
    camera: { state: "idle", observed_at: at() },
    camera_control: { state: cameraControl, available: true, restore_pending: cameraControl === "disabled" },
    microphone_mute: { state: microphoneMute, observed_at: at() },
    speaker_mute: { state: speakerMute, observed_at: at() },
  });
  const paint = (...args) => context.renderDeviceActivity(frame(...args), at());
  const enableToggles = () => context.applyControlCapabilities(
    ["mic_mute", "camera_toggle", "volume_mute"].map((action) => ({ action, available: true })),
  );
  let controlReply = null;
  context.fetch = async (path, options = {}) => {
    if (path === "/api/control" && options.method === "POST") {
      return controlReply.promise;
    }
    return savedFetch(path, options);
  };

  paint("muted", "muted");
  assert(micState() === "Off", "host-reported microphone mute did not show without a toggle");
  assert(mic.getAttribute("aria-pressed") === "true", "host-reported mute did not press the mic button");
  assert(speakerLabel() === "Muted" && iconOf(document.getElementById("volumeCtlGlyph")) === "speaker-muted", "host-reported speaker mute did not show");
  paint("unmuted", "unmuted");
  assert(micState() === "On" && speakerLabel() === "Speaker", "host-reported unmute did not show");
  paint("mixed");
  assert(micState() === "Mix", "partly muted microphones did not show as mixed");
  assert(mic.getAttribute("aria-label").includes("some microphones muted"), "mixed mute state missing from the accessible label");
  paint("unknown", "unknown");
  assert(micState() === "—", "unknown mute state appeared known");

  // Confirmed result: busy while sending, then the result, then pre-toggle
  // samples are ignored until the stream agrees.
  enableToggles();
  paint("unmuted");
  controlReply = deferredResponse({ action: "mic_mute", available: true, applied: true, state: "muted" });
  let sent = context.sendControl("mic_mute", mic);
  assert(mic.classList.contains("pending") && mic.getAttribute("aria-busy") === "true", "pressed mic toggle showed no busy state");
  assert(micState() === "…", "mic toggle in flight still showed a state");
  assert(mic.disabled === true, "mic toggle in flight accepted another tap");
  assert(!mic.classList.contains("device-on"), "mic toggle in flight kept the on border");
  assert(mic.getAttribute("aria-label").includes("mute state changing"), "busy state missing from the accessible label");
  paint("unmuted");
  assert(micState() === "…", "a reading painted over the toggle in flight");
  controlReply.resolve();
  await sent;
  assert(micState() === "Off", "confirmed mute result did not show");
  assert(!mic.classList.contains("pending") && mic.getAttribute("aria-busy") === "false", "busy state outlived the confirmed result");
  assert(mic.disabled === false, "mic stayed disabled after the confirmed result");
  paint("unmuted");
  assert(micState() === "Off", "a reading from before the toggle reverted the confirmed state");
  paint("muted");
  paint("unmuted");
  assert(micState() === "On", "a later change on the host did not show once the stream agreed");

  // The stream can confirm before the POST answers: the result then ends the
  // sync at once, and the next change shows immediately.
  controlReply = deferredResponse({ action: "mic_mute", available: true, applied: true, state: "muted" });
  sent = context.sendControl("mic_mute", mic);
  paint("muted");
  assert(micState() === "…", "a reading during the request ended the busy state early");
  controlReply.resolve();
  await sent;
  paint("unmuted");
  assert(micState() === "On", "a toggle the stream had already confirmed kept holding");

  // A "toggled" result names no state: stay busy until the stream shows one
  // different from the state before the toggle.
  controlReply = deferredResponse({ action: "mic_mute", available: true, applied: true, state: "toggled" });
  sent = context.sendControl("mic_mute", mic);
  controlReply.resolve();
  await sent;
  assert(micState() === "…" && mic.disabled === true, "a toggle without a reported state stopped waiting");
  paint("unmuted");
  assert(micState() === "…", "the pre-toggle state ended the wait");
  paint("muted");
  assert(micState() === "Off" && !mic.classList.contains("pending") && mic.disabled === false, "the changed state did not end the wait");

  // A failed request shows what the host reports.
  controlReply = { promise: Promise.resolve(response({ error: "control bridge failed" }, 500)) };
  await context.sendControl("mic_mute", mic);
  assert(micState() === "Off" && !mic.classList.contains("pending") && mic.disabled === false, "a failed toggle left the busy state or changed the state");

  // The hold has a limit: a host that keeps disagreeing wins after it.
  controlReply = deferredResponse({ action: "mic_mute", available: true, applied: true, state: "unmuted" });
  sent = context.sendControl("mic_mute", mic);
  controlReply.resolve();
  await sent;
  paint("muted");
  assert(micState() === "On", "the hold let a contrary reading through early");
  runTimeouts();
  assert(micState() === "Off", "the host's reading did not win once the hold expired");

  // Camera: the busy mark, then the verified state from the result.
  paint("muted", "unmuted", "enabled");
  controlReply = deferredResponse({
    action: "camera_toggle", available: true, applied: true, state: "disabled",
    camera_control: { state: "disabled", available: true, restore_pending: true },
  });
  sent = context.sendControl("camera_toggle", camera);
  assert(cameraState() === "…" && camera.classList.contains("pending"), "camera toggle in flight still showed a state");
  paint("muted", "unmuted", "enabled");
  assert(cameraState() === "…", "a camera reading painted over the toggle in flight");
  controlReply.resolve();
  await sent;
  assert(cameraState() === "Off" && camera.getAttribute("aria-label").includes("Restore"), "confirmed camera state did not show");
  paint("muted", "unmuted", "enabled");
  assert(cameraState() === "Off", "a camera reading from before the toggle reverted it");
  paint("muted", "unmuted", "disabled");
  assert(cameraState() === "Off" && camera.disabled === false, "camera did not settle");

  // Speaker: its label carries the state, so it carries the busy mark.
  controlReply = deferredResponse({ action: "volume_mute", available: true, applied: true, state: "muted" });
  sent = context.sendControl("volume_mute", speaker);
  assert(speakerLabel() === "…" && speaker.classList.contains("pending"), "speaker toggle in flight still showed a state");
  controlReply.resolve();
  await sent;
  assert(speakerLabel() === "Muted" && speaker.getAttribute("aria-pressed") === "true", "confirmed speaker mute did not show");
  runTimeouts();

  // A host on an older build streams no mute state, so the result alone
  // decides, as before.
  context.resetHostView();
  enableToggles();
  context.renderDeviceActivity({ microphone: { state: "idle", observed_at: at() }, camera: { state: "idle", observed_at: at() } }, at());
  controlReply = deferredResponse({ action: "mic_mute", available: true, applied: true, state: "toggled" });
  sent = context.sendControl("mic_mute", mic);
  controlReply.resolve();
  await sent;
  assert(micState() === "Off" && !mic.classList.contains("pending"), "an older host's toggle did not show the flipped state");
  context.renderDeviceActivity({ microphone: { state: "idle", observed_at: at() }, camera: { state: "idle", observed_at: at() } }, at());
  assert(micState() === "Off", "a frame without mute state erased an older host's toggle result");

  context.resetHostView();
  context.fetch = savedFetch;
}

// --- Host switching -----------------------------------------------------------
// The app stays on the agent that served it and views other hosts through that
// agent's relay. A switch must send every host-scoped request through
// /api/hosts/<id>/..., keep display settings local, blank the previous host's
// numbers at once, and never let a response from the previous host paint over
// the new one.
{
  const requested = [];
  let localMetricsHold = null;
  let lastControlPath = "";
  const peerMetrics = { ...sampleMetrics(), hostname: "peerbox" };
  // v99 is the allowlisted stale-build fixture: a peer on another build is
  // normal and must not be taken for a stale shell of this app.
  const peerStatus = {
    ...sampleStatus(),
    dashboard_build: "sysmon-static-v99",
    controls: [{ action: "lock_screen", available: true }],
    settings: { ...settings, thresholds: { ...defaultThresholds, cpu_warn: 90 } },
  };
  const hostsPayload = {
    hosts: [
      { id: "local", name: "labbox", self: true, source: "local", online: true, os: "linux", dashboard_build: "sysmon-static-v188" },
      { id: "peer", name: "peer", source: "tailscale", online: true, os: "windows", dashboard_build: "sysmon-static-v99", address: "peer.tailnet.example:9443" },
      { id: "gone", name: "gone", source: "configured", online: false, error: "dial: connection refused" },
    ],
    discovery: { enabled: true, available: true, scanning: false, scanned_at: new Date().toISOString() },
  };
  context.fetch = async (path, options = {}) => {
    requested.push(path);
    if (path === "/api/hosts" || path === "/api/hosts?refresh=1") {
      return response(hostsPayload);
    }
    if (path === "/api/metrics") {
      return localMetricsHold ? localMetricsHold.promise : response(sampleMetrics());
    }
    if (path === "/api/status") {
      return response(sampleStatus());
    }
    if (path === "/api/hosts/peer/metrics") {
      return response(peerMetrics);
    }
    if (path === "/api/hosts/peer/status") {
      return response(peerStatus);
    }
    if (path === "/api/hosts/peer/control" && options.method === "POST") {
      lastControlPath = path;
      return response({ action: "lock_screen", available: true, applied: true });
    }
    if (path === "/api/settings") {
      return response(settings);
    }
    if (path === "/api/client-check" && options.method === "POST") {
      return response({ seen: true });
    }
    return response({ error: "not found" }, 404);
  };
  const hostRows = () => document.getElementById("hostList").children.filter((child) => child.className?.startsWith("host-row"));
  const rowDetail = (row) => row.children[1].children[1].textContent;
  const intervalsBefore = context.totalIntervalCount();
  const reloadsBefore = context.reloadCount();

  const switchButton = document.getElementById("hostSwitch");
  await context.fetchHosts();
  assert(switchButton.hidden === false, "host switch stayed hidden with peers listed");
  assert(document.getElementById("hostSwitchChevron").hidden === false, "host switch chevron stayed hidden");

  await switchButton.click();
  await flushMicrotasks();
  assert(document.getElementById("hostSheet").hidden === false, "host sheet did not open");
  assert(document.getElementById("shell").inert === true, "the page behind the host sheet stayed interactive");
  assert(switchButton.getAttribute("aria-expanded") === "true", "host switch did not report the sheet open");
  assert(requested.includes("/api/hosts?refresh=1"), "opening the host sheet did not ask for a rescan");
  let rows = hostRows();
  assert(rows.length === 3, `host sheet rendered ${rows.length} rows, want 3`);
  assert(rows[0].getAttribute("aria-current") === "true", "the viewed (local) host was not marked current");
  assert(rowDetail(rows[0]).includes("serves this app"), "local host row did not say it serves the app");
  assert(rowDetail(rows[1]).includes("build v99"), "peer row did not show its different build");
  assert(rowDetail(rows[2]).startsWith("Offline"), "offline host was not stated in words");
  assert(document.getElementById("hostSheetSummary").textContent === "1/2 online", "host sheet summary miscounted peers");

  // A local metrics response still in flight when the switch happens must be
  // dropped before it can paint under the new host's name.
  localMetricsHold = deferredResponse(sampleMetrics());
  context.fetchMetrics();
  requested.length = 0;
  await rows[1].click();
  assert(document.getElementById("hostSheet").hidden === true, "picking a host did not close the sheet");
  assert(document.getElementById("shell").inert === false, "closing the host sheet left the page inert");
  assert(document.getElementById("cpuValue").textContent === "--", "previous host's CPU stayed on screen after the switch");
  assert(document.getElementById("hostname").textContent === "peer", "the switch did not name the new host at once");
  assert(document.getElementById("buildToken").hidden === true, "the previous host's build stayed on screen after the switch");
  assert(document.body.classList.contains("host-remote"), "viewing a peer did not mark the page remote");
  assert(localStorageValues.get("sysmon:host") === "peer", "the selected host was not remembered");
  await flushMicrotasks();
  assert(requested.includes("/api/hosts/peer/metrics"), "peer metrics were not fetched through the relay");
  assert(requested.includes("/api/hosts/peer/status"), "peer status was not fetched through the relay");
  assert(!requested.includes("/api/metrics") && !requested.includes("/api/status"), "the switch still asked the local agent for host data");
  assert(document.getElementById("hostname").textContent === "peerbox", "peer metrics did not render");
  assert(document.getElementById("platform").textContent.startsWith("via labbox"), "remote view did not say which agent relays it");
  assert(document.getElementById("buildToken").textContent === "v99", "the peer's own build was not shown");
  assert(document.getElementById("buildToken").title.includes("this app is"), "a peer on another build did not say this app's build");
  localMetricsHold.resolve();
  await flushMicrotasks();
  assert(document.getElementById("hostname").textContent === "peerbox", "a stale local response painted over the peer");
  localMetricsHold = null;

  assert(context.reloadCount() === reloadsBefore, "a peer on another build triggered a shell reload");
  assert(!document.getElementById("issuesList").textContent.includes("dashboard build stale"), "a peer's build was reported as a stale shell");
  assert(context.thresholdValue("cpu_warn") === 90, "the peer's own warn threshold was not applied");
  assert(document.getElementById("lockCtl").disabled === false, "the peer's lock capability was not applied");
  assert(document.getElementById("micCtl").disabled === true, "a control the peer did not report stayed enabled");
  assert(document.getElementById("agentMeta").textContent.includes("via labbox"), "status meta did not name the relaying agent");

  const lock = document.getElementById("lockCtl");
  await lock.click();
  assert(document.getElementById("statusText").textContent === "Tap again to lock peer", "lock confirm did not name the peer it would lock");
  await lock.click();
  await flushMicrotasks();
  assert(lastControlPath === "/api/hosts/peer/control", "lock did not go through the relay");

  // Dim describes this display, so it stays with the local agent.
  requested.length = 0;
  await document.getElementById("dimBtn").click();
  await flushMicrotasks();
  assert(requested.includes("/api/settings"), "dim did not post to the local agent");
  assert(!requested.some((path) => path.startsWith("/api/hosts/peer/settings")), "dim was relayed to the peer");
  assert(context.thresholdValue("cpu_warn") === 90, "a local settings write replaced the peer's thresholds");

  // The peer's own update notice: it names the peer, its Update tap and the
  // strip's check go to the peer through the relay, the peer coming back on
  // the new version ends the wait without reloading this app, and closing the
  // notice is remembered for the peer alone.
  {
    const updatePosts = [];
    const peerOnOld = { ...peerStatus, version: "v0.2.6", update_check_supported: true, update: { available: true, latest_version: "v0.2.7" } };
    let currentPeerStatus = peerOnOld;
    const relayFetch = context.fetch;
    context.fetch = async (path, options = {}) => {
      if (options.method === "POST" && (path === "/api/hosts/peer/update" || path === "/api/hosts/peer/update/check" || path === "/api/update" || path === "/api/update/check")) {
        updatePosts.push(path);
        return path.endsWith("/check")
          ? response({ asked: true, update: { available: true, latest_version: "v0.2.7" } })
          : response({ latest_version: "v0.2.7" }, 202);
      }
      if (path === "/api/hosts/peer/status") {
        return response(currentPeerStatus);
      }
      return relayFetch(path, options);
    };
    const panel = document.getElementById("updatePanel");
    const updateText = () => document.getElementById("updateText").textContent;
    context.renderStatus(peerOnOld);
    assert(panel.hidden === false, "a peer's available update was not offered");
    assert(updateText() === "Sysmon v0.2.7 is available for peer.", `peer update notice = ${updateText()}`);
    const hostSpan = document.getElementById("updateText").children.find((child) => child?.className === "update-host");
    assert(hostSpan?.textContent === "peer.", "the peer's name in the update notice can break across lines");
    assert(document.getElementById("updateAnnouncement").textContent === "Sysmon v0.2.7 is available for peer.", "the update announcement lost its plain text");
    assert(document.getElementById("updateApplyBtn").hidden === false, "a peer that can update itself got no Update button");

    await document.getElementById("updateApplyBtn").click();
    await flushMicrotasks();
    assert(updatePosts.length === 1 && updatePosts[0] === "/api/hosts/peer/update", `Update on a peer posted ${JSON.stringify(updatePosts)}, want the relay's route only`);
    assert(panel.classList.contains("update-applying"), "a peer's accepted update did not show the wait");
    assert(updateText() === "Updating peer to v0.2.7.", `peer update wait = ${updateText()}`);

    currentPeerStatus = { ...peerOnOld, version: "v0.2.7", update: { available: false, latest_version: "v0.2.7" } };
    context.renderStatus(currentPeerStatus);
    assert(panel.hidden === true, "the peer reporting its new version did not end the wait");
    assert(document.getElementById("statusText").textContent === "peer updated to v0.2.7", `status after a peer update = ${document.getElementById("statusText").textContent}`);
    assert(context.reloadCount() === reloadsBefore, "a peer's update reloaded this app");

    currentPeerStatus = peerOnOld;
    context.renderStatus(peerOnOld);
    updatePosts.length = 0;
    await document.getElementById("statusStrip").click();
    for (let i = 0; i < 6; i += 1) {
      await flushMicrotasks();
    }
    assert(updatePosts.length === 1 && updatePosts[0] === "/api/hosts/peer/update/check", `the strip's check posted ${JSON.stringify(updatePosts)}, want the relay's route only`);
    runTimeouts();

    await document.getElementById("updateDismissBtn").click();
    assert(panel.hidden === true, "the x did not close the peer's notice");
    assert(localStorageValues.get("sysmon:update-dismissed-peer:v0.2.7") === "1", "closing the peer's notice was not remembered for the peer");
    assert(!localStorageValues.has("sysmon:update-dismissed-v0.2.7"), "closing the peer's notice also closed this agent's");
    context.renderStatus(peerOnOld);
    assert(panel.hidden === true, "the peer's closed notice came back");

    // An Update sent just before a switch must not paint the next host.
    localStorageValues.delete("sysmon:update-dismissed-peer:v0.2.7");
    context.renderStatus(peerOnOld);
    const slowUpdate = deferredResponse({ latest_version: "v0.2.7" }, 202);
    context.fetch = async (path, options = {}) => (path === "/api/hosts/peer/update" ? slowUpdate.promise : relayFetch(path, options));
    const sent = document.getElementById("updateApplyBtn").click();
    await flushMicrotasks();
    context.selectHost("local");
    slowUpdate.resolve();
    await sent;
    await flushMicrotasks();
    assert(!panel.classList.contains("update-applying"), "a peer's Update answered after the switch put the local host into its wait");
    assert(appState("state.updateApplying") === false, "the switch left the peer's update wait running");
    context.fetch = relayFetch;
    context.selectHost("peer");
    await flushMicrotasks();
  }

  requested.length = 0;
  context.selectHost("local");
  await flushMicrotasks();
  assert(!document.body.classList.contains("host-remote"), "switching back left the page marked remote");
  assert(localStorageValues.get("sysmon:host") === "local", "switching back was not remembered");
  assert(requested.includes("/api/metrics") && requested.includes("/api/status"), "switching back did not fetch from the local agent");
  assert(document.getElementById("hostname").textContent === "labbox", "local metrics did not render after switching back");
  assert(context.thresholdValue("cpu_warn") === (settings.thresholds?.cpu_warn ?? 70), "the peer's threshold leaked back onto the local host");

  // A remembered host the agent stops listing falls back to the local host.
  context.selectHost("peer");
  await flushMicrotasks();
  hostsPayload.hosts = hostsPayload.hosts.filter((host) => host.id !== "peer");
  await context.fetchHosts();
  await flushMicrotasks();
  assert(localStorageValues.get("sysmon:host") === "local", "a host the agent stopped listing stayed selected");
  assert(!document.body.classList.contains("host-remote"), "falling back left the page marked remote");

  await switchButton.click();
  await flushMicrotasks();
  for (const callback of document.listeners.keydown || []) {
    callback({ key: "Escape", preventDefault() {} });
  }
  assert(document.getElementById("hostSheet").hidden === true, "Escape did not close the host sheet");
  assert(context.totalIntervalCount() === intervalsBefore, "host switching changed the interval inventory");
}

// Pairing. An agent that requires pairing answers 401 to every route but its
// pairing ones until the device pairs. Each case runs app.js in a context of
// its own, with its own fetch stub, timers and storage, so the main run's
// request counts and interval inventory are untouched.
const iPhoneSafariUA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

// standalone: whether app.js sees a Home Screen app (the default) or a
// browser tab. cookies seeds document.cookie, which here is a small jar that
// honours Max-Age=0.
async function runPairingCase({ pairState, onFetch, hash = "", standalone = true, cookies = [], userAgent = iPhoneSafariUA, maxTouchPoints = 5 }) {
  const pairDocument = new Document(html);
  // The fake DOM ignores the hidden attribute; start these the way the
  // markup does, so a "shown" assertion means app.js showed it.
  for (const id of ["pairScreen", "pairBack", "pairHost", "pairInsecure", "pairError", "pairingPanel", "pairingWindowBox", "pairingWindowQr", "pairingPanelError", "hostPairScreen", "pairInstall", "pairInstallPin", "pairingAppHint"]) {
    pairDocument.getElementById(id).hidden = true;
  }
  const jar = new Map(cookies);
  const cookieWrites = [];
  Object.defineProperty(pairDocument, "cookie", {
    get: () => [...jar].map(([name, value]) => `${name}=${value}`).join("; "),
    set: (text) => {
      cookieWrites.push(String(text));
      const [pair, ...attributes] = String(text).split(";").map((part) => part.trim());
      const [name, value = ""] = pair.split("=");
      if (attributes.some((attribute) => /^max-age=0$/i.test(attribute))) {
        jar.delete(name);
      } else {
        jar.set(name, value);
      }
    },
  });
  const intervals = new Map();
  const timeouts = new Map();
  let nextId = 1;
  const storage = new Map();
  const run = {
    document: pairDocument,
    requests: [],
    reloads: 0,
    addressChanges: [],
    focused: "",
    now: 1_000_000,
    pairState,
    intervals,
    jar,
    cookieWrites,
    byId: (id) => pairDocument.getElementById(id),
    count: (path, method = "GET") => run.requests.filter((request) => request.path === path && request.method === method).length,
  };
  const pairContext = {
    ...context,
    document: pairDocument,
    navigator: {
      userAgent,
      maxTouchPoints,
      sendBeacon: () => true,
    },
    matchMedia: (query) => ({ matches: standalone && query === "(display-mode: standalone)" }),
    localStorage: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => {
        storage.set(key, String(value));
      },
    },
    location: {
      host: "10.0.0.4:9099",
      pathname: "/",
      search: "",
      hash,
      reload: () => {
        run.reloads += 1;
      },
    },
    history: {
      replaceState: (_state, _title, address) => {
        run.addressChanges.push(address);
      },
    },
    addEventListener: () => {},
    fetch: async (path, options = {}) => {
      run.requests.push({ path, method: options.method || "GET", headers: options.headers || {}, body: options.body });
      if (path === "/api/pair/state") {
        // null stands for an agent older than pairing, which has no route.
        return run.pairState ? response(run.pairState) : response({ error: "not found" }, 404);
      }
      const answer = onFetch?.(path, options, run);
      if (answer) {
        return answer;
      }
      if (path.startsWith("/api/")) {
        return response({ error: "pairing_required" }, 401);
      }
      return response({ error: "not found" }, 404);
    },
    setInterval: (callback, delay) => {
      const id = nextId;
      nextId += 1;
      intervals.set(id, { callback, delay });
      return id;
    },
    clearInterval: (id) => {
      intervals.delete(id);
    },
    setTimeout: (callback) => {
      const id = nextId;
      nextId += 1;
      timeouts.set(id, callback);
      return id;
    },
    clearTimeout: (id) => {
      timeouts.delete(id);
    },
    __sysmonNow: () => run.now,
  };
  pairContext.window = pairContext;
  run.context = pairContext;
  for (const id of ["pairPin", "pairSubmit"]) {
    pairDocument.getElementById(id).focus = () => {
      run.focused = id;
    };
  }
  vm.runInNewContext(app, pairContext, { filename: "static/app.js" });
  pairDocument.dispatch("DOMContentLoaded");
  await settlePairing();
  return run;
}

async function settlePairing() {
  for (let i = 0; i < 4; i += 1) {
    await flushMicrotasks();
  }
}

async function submitPIN(run, pin) {
  run.byId("pairPin").value = pin;
  await run.byId("pairForm").dispatch("submit");
  await settlePairing();
}

{
  // An unpaired device on a secure connection: the pairing screen takes over.
  const unpaired = { pairing: "required", paired: false, local: false, secure: true, window_open: true, dashboard_build: "" };
  const run = await runPairingCase({
    pairState: unpaired,
    onFetch: (path, options) => {
      if (path === "/api/pair" && options.method === "POST") {
        const body = JSON.parse(options.body);
        if (body.pin === "276769") {
          return response({ device: { id: "aaa", name: body.name, kind: "browser" } });
        }
        return response({ error: "wrong PIN", remaining: 4 }, 403);
      }
      return null;
    },
  });
  assert(run.byId("pairScreen").hidden === false, "a 401 pairing_required did not show the pairing screen");
  assert(run.byId("shell").inert === true, "the app behind the pairing screen stayed reachable");
  assert(run.intervals.size === 0, `the locked app kept ${run.intervals.size} timers running`);
  assert(run.requests.filter((request) => request.path !== "/api/pair/state").length > 1, "the fixture sent too few refused requests to test the recheck limit");
  assert(run.count("/api/pair/state") === 1, `refused requests asked for the pairing state ${run.count("/api/pair/state")} times, want 1`);
  assert(run.byId("pairName").value === "iPhone app", `the device name guess was ${JSON.stringify(run.byId("pairName").value)}`);
  assert(run.byId("pairWaiting").textContent === "A PIN is open on the host.", "an open PIN was not mentioned");
  assert(run.byId("pairSubmit").disabled !== true, "the Pair button was disabled on a secure connection");
  assert(run.byId("pairInsecure").hidden === true, "the plain-HTTP notice showed on a secure connection");
  assert(run.byId("pairHost").hidden === true && run.byId("pairHow").hidden !== true, "a device on the network got the host's note");

  await submitPIN(run, "12345");
  assert(run.count("/api/pair", "POST") === 0, "a 5-digit PIN was sent");
  assert(run.byId("pairError").hidden === false && run.byId("pairError").textContent.includes("6-digit"), "a short PIN gave no error");

  await submitPIN(run, "123 456");
  const attempt = run.requests.find((request) => request.path === "/api/pair" && request.method === "POST");
  assert(attempt, "a 6-digit PIN was not sent");
  assert(attempt.headers["Content-Type"] === "application/json", "the pairing request was not sent as JSON");
  assert(JSON.parse(attempt.body).pin === "123456", `the PIN was sent as ${JSON.parse(attempt.body).pin}, want its digits only`);
  assert(JSON.parse(attempt.body).name === "iPhone app", "the device name was not sent");
  assert(run.byId("pairError").textContent.includes("4 tries left"), `a wrong PIN said ${JSON.stringify(run.byId("pairError").textContent)}`);
  assert(run.byId("pairPin").getAttribute("aria-invalid") === "true", "a wrong PIN did not mark the field invalid");
  assert(run.byId("pairSubmit").disabled === false && run.byId("pairSubmit").textContent === "Pair", "the Pair button did not recover after a wrong PIN");
  assert(run.reloads === 0, "a wrong PIN reloaded the app");

  // Paired from elsewhere while this screen was in the background: coming
  // back asks again and reloads into the dashboard.
  run.pairState = { ...unpaired, paired: true };
  run.document.dispatch("visibilitychange");
  await settlePairing();
  assert(run.reloads === 1, "coming back after being paired elsewhere did not reload");
  assert(run.intervals.size === 0, "coming back to the pairing screen started the dashboard timers");

  run.pairState = unpaired;
  await submitPIN(run, "276 769");
  assert(run.reloads === 2, "a right PIN did not reload into the dashboard");
}

{
  // A pairing link (the QR code's #pair=) fills the PIN in, leaves the address
  // bar without it, and puts the focus on Pair.
  const run = await runPairingCase({
    hash: "#pair=276769",
    pairState: { pairing: "required", paired: false, local: false, secure: true, window_open: true, dashboard_build: "" },
    onFetch: (path, options) => {
      if (path === "/api/pair" && options.method === "POST") {
        return response({ device: { id: "aaa", name: "iPhone", kind: "browser" } });
      }
      return null;
    },
  });
  assert(run.addressChanges.length === 1 && run.addressChanges[0] === "/", `the link's PIN stayed in the address bar (${JSON.stringify(run.addressChanges)})`);
  assert(run.byId("pairPin").value === "276 769", `the link filled in ${JSON.stringify(run.byId("pairPin").value)}`);
  assert(run.byId("pairWaiting").textContent.startsWith("PIN filled in from the link"), `the note read ${run.byId("pairWaiting").textContent}`);
  assert(run.focused === "pairSubmit", `focus went to ${run.focused}, want the Pair button`);
  await run.byId("pairForm").dispatch("submit");
  await settlePairing();
  const attempt = run.requests.find((request) => request.path === "/api/pair" && request.method === "POST");
  assert(attempt && JSON.parse(attempt.body).pin === "276769", "the link's PIN was not sent");
  assert(run.reloads === 1, "pairing from a link did not reload into the dashboard");
}

{
  // A link whose PIN has closed fills nothing in; a malformed one is ignored.
  for (const [hash, pairState] of [
    ["#pair=276769", { pairing: "required", paired: false, local: false, secure: true, window_open: false, dashboard_build: "" }],
    ["#pair=27676", { pairing: "required", paired: false, local: false, secure: true, window_open: true, dashboard_build: "" }],
  ]) {
    const run = await runPairingCase({ hash, pairState });
    assert(run.byId("pairPin").value === "" || run.byId("pairPin").value === undefined, `${hash} with ${pairState.window_open ? "an open" : "a closed"} window filled in ${run.byId("pairPin").value}`);
    assert(!run.byId("pairWaiting").textContent.startsWith("PIN filled in"), `${hash} claimed a filled-in PIN`);
    assert(run.focused === "pairPin", `${hash}: focus went to ${run.focused}, want the PIN field`);
  }
}

{
  // An iPhone browser tab opened from the QR code. Its Home Screen app keeps
  // cookies of its own, so pairing the tab would leave the app to pair again:
  // the Home Screen card comes first, with the PIN on it and in a cookie the
  // app may inherit, and nothing is posted.
  const open = { pairing: "required", paired: false, local: false, secure: true, window_open: true, dashboard_build: "" };
  const run = await runPairingCase({ hash: "#pair=276769", standalone: false, pairState: open });
  assert(run.byId("pairInstall").hidden === false && run.byId("pairForm").hidden === true, "an iPhone browser tab did not show the Home Screen card first");
  assert(run.byId("pairScreen").getAttribute("aria-labelledby") === "pairInstallTitle" && run.byId("pairScreen").getAttribute("aria-describedby") === "pairInstallIntro", "the dialog was not labelled by the Home Screen card");
  assert(run.byId("pairInstallPin").hidden === false && run.byId("pairInstallPin").textContent === "276 769", `the card showed the PIN as ${JSON.stringify(run.byId("pairInstallPin").textContent)}`);
  assert(run.byId("pairInstallIntro").textContent.includes("apart from Safari's"), `the card's intro read ${run.byId("pairInstallIntro").textContent}`);
  assert(run.byId("pairInstallBrowser").textContent === "Pair Safari instead", `the way out read ${run.byId("pairInstallBrowser").textContent}`);
  assert(run.jar.get("sysmon_pair_pin") === "276769", "the PIN was not left for the Home Screen app");
  const carry = run.cookieWrites.find((write) => write.startsWith("sysmon_pair_pin=276769"));
  assert(carry && /Max-Age=600/.test(carry) && /Path=\//.test(carry) && /SameSite=Strict/.test(carry), `the carried PIN was written as ${carry}`);
  assert(run.addressChanges.length === 1 && run.addressChanges[0] === "/", "the link's PIN stayed in the address the app is made from");
  assert(run.count("/api/pair", "POST") === 0, "the card paired the browser tab");
  assert(run.byId("shell").inert === true && run.intervals.size === 0, "the card left the dashboard running behind it");

  // Back in the tab after pairing inside the app: the PIN has closed.
  run.pairState = { ...open, window_open: false };
  run.document.dispatch("visibilitychange");
  await settlePairing();
  assert(run.reloads === 0, "the unpaired tab reloaded");
  assert(run.byId("pairInstall").hidden === false, "the card went away with the PIN");
  assert(run.byId("pairInstallPin").hidden === true, "a used PIN stayed on the card");
  assert(run.byId("pairInstallNote").textContent.includes("used or has expired"), `the card's note read ${run.byId("pairInstallNote").textContent}`);
  assert(!run.jar.has("sysmon_pair_pin"), "a used PIN stayed in the cookie");
}

{
  // "Pair Safari instead": the PIN form, filled in from the link, and the
  // PIN leaves the cookie, since this tab uses it.
  const run = await runPairingCase({
    hash: "#pair=276769",
    standalone: false,
    pairState: { pairing: "required", paired: false, local: false, secure: true, window_open: true, dashboard_build: "" },
    onFetch: (path, options) => (path === "/api/pair" && options.method === "POST" ? response({ device: { id: "aaa", name: "iPhone Safari", kind: "browser" } }) : null),
  });
  await run.byId("pairInstallBrowser").click();
  await settlePairing();
  assert(run.byId("pairForm").hidden === false && run.byId("pairInstall").hidden === true, "Pair Safari instead did not show the PIN form");
  assert(run.byId("pairScreen").getAttribute("aria-labelledby") === "pairTitle", "the dialog kept the card's label");
  assert(run.byId("pairPin").value === "276 769", `the form was filled in with ${JSON.stringify(run.byId("pairPin").value)}`);
  assert(run.byId("pairName").value === "iPhone Safari", `the device name guess was ${JSON.stringify(run.byId("pairName").value)}`);
  assert(run.focused === "pairSubmit", `focus went to ${run.focused}, want the Pair button`);
  assert(!run.jar.has("sysmon_pair_pin"), "the PIN stayed in the cookie after the tab took it");
  await run.byId("pairForm").dispatch("submit");
  await settlePairing();
  const attempt = run.requests.find((request) => request.path === "/api/pair" && request.method === "POST");
  assert(attempt && JSON.parse(attempt.body).pin === "276769", "Pair Safari instead did not send the link's PIN");
  assert(run.reloads === 1, "pairing the tab did not reload into the dashboard");
}

{
  // The Home Screen app, when iOS copied the tab's cookies into it: the PIN
  // is filled in, and taken out of the cookie so no later launch reuses it.
  const run = await runPairingCase({
    cookies: [["sysmon_pair_pin", "123456"]],
    pairState: { pairing: "required", paired: false, local: false, secure: true, window_open: true, dashboard_build: "" },
  });
  assert(run.byId("pairForm").hidden === false && run.byId("pairInstall").hidden === true, "the Home Screen app was shown the Home Screen card");
  assert(run.byId("pairPin").value === "123 456", `the app filled in ${JSON.stringify(run.byId("pairPin").value)}`);
  assert(run.byId("pairWaiting").textContent.startsWith("PIN filled in"), `the note read ${run.byId("pairWaiting").textContent}`);
  assert(!run.jar.has("sysmon_pair_pin"), "the app left the carried PIN in its cookie");
  assert(run.addressChanges.length === 0, "a carried PIN touched the address bar");
}

{
  // The card is for iPhone and iPad: a desktop browser and an Android tab
  // pair in place, as before.
  for (const [userAgent, maxTouchPoints] of [
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36", 0],
    ["Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36", 5],
  ]) {
    const run = await runPairingCase({
      hash: "#pair=276769",
      standalone: false,
      userAgent,
      maxTouchPoints,
      pairState: { pairing: "required", paired: false, local: false, secure: true, window_open: true, dashboard_build: "" },
    });
    assert(run.byId("pairForm").hidden === false && run.byId("pairInstall").hidden === true, `${userAgent.slice(13, 40)} was shown the Home Screen card`);
    assert(run.byId("pairPin").value === "276 769", `${userAgent.slice(13, 40)} did not fill the PIN in`);
    assert(!run.jar.has("sysmon_pair_pin"), `${userAgent.slice(13, 40)} left a PIN cookie`);
  }
}

{
  // Plain HTTP on an iPhone tab: the app made from it could not pair either,
  // so the notice shows in place of the card.
  const run = await runPairingCase({
    standalone: false,
    pairState: { pairing: "required", paired: false, local: false, secure: false, window_open: true, dashboard_build: "" },
  });
  assert(run.byId("pairInstall").hidden === true && run.byId("pairForm").hidden === false && run.byId("pairInsecure").hidden === false, "plain HTTP on an iPhone tab hid the notice behind the card");
}

{
  // A paired iPhone browser tab: Paired devices says how its Home Screen app
  // gets paired, and a new PIN from it is left for that app.
  const run = await runPairingCase({
    standalone: false,
    pairState: { pairing: "required", paired: true, local: false, secure: true, window_open: false, dashboard_build: "" },
    onFetch: (path, options) => {
      const method = options.method || "GET";
      if (path === "/api/pair/devices" && method === "GET") {
        return response({ devices: [{ id: "aaa", name: "iPhone Safari", kind: "browser", current: true }] });
      }
      if (path === "/api/pair/window" && method === "POST") {
        return response({ pin: "654321", pin_display: "654 321", expires_at: new Date(Date.now() + 600000).toISOString() });
      }
      return response({ error: "not found" }, 404);
    },
  });
  assert(run.byId("pairScreen").hidden === true, "a paired iPhone tab saw the pairing screen");
  assert(run.byId("pairingAppHint").hidden === false && run.byId("pairingAppHint").textContent.includes("Add to Home Screen"), "a paired iPhone tab did not say how to pair its Home Screen app");
  assert(!run.jar.has("sysmon_pair_pin"), "a paired tab left a PIN cookie before any PIN was asked for");
  await run.byId("pairAnotherBtn").click();
  await settlePairing();
  assert(run.byId("pairingWindowPin").textContent === "654 321", "the new PIN was not shown");
  assert(run.jar.get("sysmon_pair_pin") === "654321", "the new PIN was not left for the Home Screen app");
}

for (const [userAgent, how] of [
  ["Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36", "type sysmon in Start and choose Pair a device"],
  ["Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36", "run sysmon-agent -pair as the agent's user"],
]) {
  // A browser on the host itself (localhost) gets the dashboard without a
  // PIN, since the agent answers its reads, and sends none of its writes.
  const run = await runPairingCase({
    pairState: { pairing: "required", paired: false, local: true, secure: true, window_open: false, dashboard_build: "" },
    standalone: false,
    userAgent,
    maxTouchPoints: 0,
    onFetch: (path, options) => ((options.method || "GET") === "GET" && path === "/api/status" ? response(sampleStatus()) : null),
  });
  assert(run.byId("pairScreen").hidden === true, "the host's own tab got the PIN form in place of the dashboard");
  assert(run.byId("agentMeta").textContent.startsWith("view only / "), `the host's own tab did not say it is view only: ${run.byId("agentMeta").textContent}`);
  assert(run.count("/api/client-check", "POST") === 0, "a view-only tab sent a client check, a write the agent refuses");
  // A control opens the PIN form instead of a request that would 401. The
  // form says first where this machine's PIN comes from, in place of the
  // list for other devices, and leads back to the dashboard.
  await run.context.sendControl("media_toggle", run.byId("mediaCtl"));
  await run.context.updateSettings({ dim_enabled: true });
  await settlePairing();
  assert(run.count("/api/control", "POST") === 0 && run.count("/api/settings", "POST") === 0, "a view-only tab sent a control or a setting");
  assert(run.byId("pairScreen").hidden === false && run.byId("pairForm").hidden === false, "a control in a view-only tab opened no PIN form");
  assert(run.byId("pairBack").hidden === false, "the view-only PIN form had no way back to the dashboard");
  assert(run.byId("pairIntro").textContent.startsWith("This browser runs on the host"), `the view-only PIN form did not say why it asks: ${run.byId("pairIntro").textContent}`);
  assert(run.byId("pairHost").hidden === false, "the host's own tab got no note on where its PIN comes from");
  assert(run.byId("pairHost").textContent.startsWith("This is the host.") && run.byId("pairHost").textContent.includes(how), `the host's note did not say ${how}: ${run.byId("pairHost").textContent}`);
  assert(run.byId("pairHow").hidden === true && run.byId("pairHowTitle").hidden === true, "the host's own tab kept the list for other devices");
  assert(run.byId("pairInsecure").hidden === true, "a local tab got the plain-HTTP notice");
  await run.byId("pairBack").click();
  await settlePairing();
  assert(run.byId("pairScreen").hidden === true, "Back did not return to the dashboard");
  assert(run.intervals.size > 0, "Back did not start the dashboard's timers again");
  // Pairing elsewhere (the form, another tab) reloads into full control.
  run.pairState = { ...run.pairState, paired: true };
  await run.context.fetchPairingState();
  await settlePairing();
  assert(run.reloads === 1, "a view-only tab did not reload once paired");
}

{
  // Plain HTTP across the network: the agent will not pair over it, and the
  // screen says so before a PIN is typed.
  const run = await runPairingCase({
    pairState: { pairing: "required", paired: false, local: false, secure: false, window_open: false, dashboard_build: "" },
  });
  assert(run.byId("pairInsecure").hidden === false, "plain HTTP showed no notice");
  assert(run.byId("pairSecureLink").href === "https://10.0.0.4:9099/", `the https link was ${run.byId("pairSecureLink").href}`);
  assert(run.byId("pairSubmit").disabled === true && run.byId("pairPin").disabled === true, "the form stayed usable over plain HTTP");
  assert(run.byId("pairWaiting").textContent === "No PIN is open yet.", "a closed window was not mentioned");
}

{
  // A paired device: the dashboard runs, and "Paired devices" lists this
  // agent's devices with Remove, Unpair and Pair another device.
  let devices = [
    { id: "aaa", name: "iPhone app", kind: "browser", created: "2026-11-13T09:00:00Z", last_seen: "2026-11-13T10:00:00Z", current: true },
    { id: "bbb", name: "ci", kind: "token", created: "2026-11-12T09:00:00Z" },
  ];
  let windowsOpened = 0;
  const run = await runPairingCase({
    pairState: { pairing: "required", paired: true, local: false, secure: true, window_open: false, dashboard_build: "" },
    onFetch: (path, options, current) => {
      const method = options.method || "GET";
      if (path === "/api/pair/devices" && method === "GET") {
        return response({ devices });
      }
      if (path.startsWith("/api/pair/devices/") && method === "DELETE") {
        const id = decodeURIComponent(path.slice("/api/pair/devices/".length));
        const removed = devices.find((device) => device.id === id);
        devices = devices.filter((device) => device.id !== id);
        return response({ removed });
      }
      if (path === "/api/pair/window" && method === "POST") {
        // The first window's code opens the host's .local name, so it carries
        // the LAN address; a later one opens the address itself.
        windowsOpened += 1;
        const named = windowsOpened === 1;
        return response({
          pin: "123456",
          pin_display: "123 456",
          expires_at: new Date(Date.now() + 600000).toISOString(),
          link: named ? "https://bblwin.local:9099/#pair=123456" : "https://10.0.0.4:9099/#pair=123456",
          ...(named ? { address: "https://10.0.0.4:9099/" } : {}),
          qr: Array.from({ length: 21 }, (_, y) => Array.from({ length: 21 }, (_, x) => ((x === 0 || (x + y) % 3 === 0) ? "1" : "0")).join("")),
        });
      }
      if (path.startsWith("/api/hosts/") && current.peerLocked) {
        return response({ error: "pairing_required" }, 401);
      }
      return response({ error: "not found" }, 404);
    },
  });
  const list = run.byId("pairedList");
  assert(run.byId("pairScreen").hidden === true, "a paired device saw the pairing screen");
  assert(run.byId("shell").inert !== true, "a paired device's app was made inert");
  assert(run.intervals.size > 0, "a paired device's dashboard started no timers");
  assert(run.byId("pairingPanel").hidden === false, "Paired devices stayed hidden on a paired device");
  assert(run.byId("pairingAppHint").hidden === true, "the Home Screen app was told how to add a Home Screen app");
  assert(run.byId("pairingSummary").textContent === "2 devices", `the summary read ${run.byId("pairingSummary").textContent}`);
  assert(list.children.length === 2, `Paired devices listed ${list.children.length} rows, want 2`);
  assert(list.children[0].textContent.includes("this device"), "the current device was not marked");
  assert(list.children[0].children[1].textContent === "Unpair", "the current device's button was not Unpair");
  assert(list.children[1].children[1].textContent === "Remove", "another device's button was not Remove");

  // Remove takes two taps.
  await list.children[1].children[1].click();
  await settlePairing();
  assert(run.count("/api/pair/devices/bbb", "DELETE") === 0, "one tap removed a device");
  assert(list.children[1].children[1].textContent === "Confirm" && list.children[1].children[1].classList.contains("armed"), "the first tap did not ask for confirmation");
  await list.children[1].children[1].click();
  await settlePairing();
  assert(run.count("/api/pair/devices/bbb", "DELETE") === 1, "the second tap did not remove the device");
  assert(list.children.length === 1 && run.byId("pairingSummary").textContent === "1 device", "the removed device stayed listed");
  assert(run.reloads === 0, "removing another device reloaded the app");

  await run.byId("pairAnotherBtn").click();
  await settlePairing();
  assert(run.count("/api/pair/window", "POST") === 1, "Pair another device opened no window");
  assert(run.byId("pairingWindowBox").hidden === false && run.byId("pairingWindowPin").textContent === "123 456", "the new PIN was not shown");
  assert(run.byId("pairAnotherBtn").textContent === "New PIN", "the button did not offer a new PIN");
  {
    const qrBox = run.byId("pairingWindowQr");
    const svg = qrBox.children[0];
    assert(qrBox.hidden === false && svg?.tagName === "SVG", "the PIN's QR code was not drawn");
    assert(svg.getAttribute("viewBox") === "0 0 29 29", `the QR code's view box was ${svg.getAttribute("viewBox")}, want a four-module quiet zone`);
    const [ground, modules] = svg.children;
    assert(ground.getAttribute("fill") === "#fff" && modules.getAttribute("fill") === "#000", "the QR code is not black on white");
    // Row 0 has its dark run at x 0, then single modules every third column.
    assert(modules.getAttribute("d").startsWith("M4 4h1v1h-1zM7 4h1v1h-1z"), `the QR path starts ${modules.getAttribute("d").slice(0, 40)}`);
    assert(run.byId("pairingWindowNote").textContent.includes("Scan the code with that device's camera"), "the note did not mention the code");
    assert(run.byId("pairingWindowNote").textContent.endsWith("If the code does not open on that device, go to https://10.0.0.4:9099 there."), `a code opening the .local name did not give the address: ${run.byId("pairingWindowNote").textContent}`);
  }
  await run.byId("pairAnotherBtn").click();
  await settlePairing();
  assert(run.count("/api/pair/window", "POST") === 2, "New PIN opened no window");
  assert(!run.byId("pairingWindowNote").textContent.includes("go to"), `a code opening the address named another one: ${run.byId("pairingWindowNote").textContent}`);

  // Viewing a peer hides this agent's list, and a 401 the peer gives about
  // itself must not lock this agent's app.
  run.peerLocked = true;
  run.now += 20000;
  const checksBefore = run.count("/api/pair/state");
  run.context.selectHost("peer");
  await settlePairing();
  assert(run.byId("pairingPanel").hidden === true, "Paired devices stayed up while a peer was viewed");
  assert(run.count("/api/pair/state") === checksBefore + 1, "a peer's 401 did not recheck the local pairing state");
  assert(run.byId("pairScreen").hidden === true && run.byId("shell").inert !== true, "a peer's 401 locked this agent's app");
  const listsBefore = run.count("/api/pair/devices");
  run.context.selectHost("local");
  await settlePairing();
  assert(run.byId("pairingPanel").hidden === false, "Paired devices did not come back on the local agent");
  assert(run.count("/api/pair/devices") === listsBefore + 1, "switching back did not refresh Paired devices");
}

{
  // An agent with pairing off, or one older than pairing (404), shows
  // neither the screen nor the panel.
  for (const pairState of [{ pairing: "off", paired: true, local: false, secure: false, window_open: false, dashboard_build: "" }, null]) {
    const run = await runPairingCase({
      pairState,
      onFetch: () => response({ error: "not found" }, 404),
    });
    assert(run.byId("pairScreen").hidden === true && run.byId("pairingPanel").hidden === true, `pairing ${pairState ? "off" : "absent"} showed pairing UI`);
    assert(run.count("/api/pair/devices") === 0, `pairing ${pairState ? "off" : "absent"} asked for the device list`);
  }
}

{
  // A peer that requires pairing and refuses this agent is listed as locked.
  // Choosing it asks for that host's PIN, which this agent relays; a relayed
  // 423 while the peer is in view asks again, and Cancel goes back to this
  // agent. This agent itself has pairing off here.
  const fingerprint = "AB".repeat(32);
  const lockedPeer = { id: "peer", name: "gamma", source: "configured", online: true, locked: true, cert_sha256: fingerprint };
  const hosts = {
    hosts: [{ id: "local", name: "home", self: true, source: "local", online: true }, lockedPeer],
    discovery: { enabled: false, available: false, scanning: false },
  };
  const pairBodies = [];
  const run = await runPairingCase({
    pairState: { pairing: "off", paired: true, local: false, secure: true, window_open: false, dashboard_build: "" },
    onFetch: (path, options, current) => {
      const method = options.method || "GET";
      if (path === "/api/hosts" || path === "/api/hosts?refresh=1") {
        return response(hosts);
      }
      if (path === "/api/hosts/peer/pair" && method === "POST") {
        const body = JSON.parse(options.body);
        pairBodies.push(body);
        if (body.pin !== "123456") {
          return response({ error: "wrong PIN", remaining: 4 }, 403);
        }
        current.peerLocked = false;
        hosts.hosts[1] = { id: "peer", name: "gamma", source: "configured", online: true, os: "linux" };
        return response({ paired: true, id: "peer" });
      }
      if (path.startsWith("/api/hosts/peer/")) {
        if (current.peerLocked) {
          return response({ error: "gamma requires pairing", host_locked: true, cert_sha256: fingerprint }, 423);
        }
        if (path === "/api/hosts/peer/metrics") {
          return response({ ...sampleMetrics(), hostname: "gamma" });
        }
        if (path === "/api/hosts/peer/status") {
          return response(sampleStatus());
        }
        return response({ error: "not found" }, 404);
      }
      if (path === "/api/metrics") {
        return response(sampleMetrics());
      }
      if (path === "/api/status") {
        return response(sampleStatus());
      }
      if (path === "/api/settings") {
        return response(settings);
      }
      return response({ error: "not found" }, 404);
    },
  });
  run.peerLocked = true;
  const dialog = run.byId("hostPairScreen");
  const hostRows = () => run.byId("hostList").children.filter((child) => child.className?.startsWith("host-row"));

  await run.byId("hostSwitch").click();
  await settlePairing();
  const peerRow = hostRows()[1];
  assert(peerRow.textContent.includes("Locked"), "a locked peer was not badged Locked");
  assert(peerRow.textContent.includes("Needs a PIN"), "a locked peer's row did not say it needs a PIN");

  await peerRow.click();
  await settlePairing();
  assert(dialog.hidden === false, "choosing a locked peer did not ask for its PIN");
  assert(run.byId("shell").inert === true, "the app behind the host PIN dialog stayed reachable");
  assert(run.byId("hostPairTitle").textContent === "Pair gamma", `the dialog title read ${run.byId("hostPairTitle").textContent}`);
  assert(run.byId("hostPairCert").hidden === false, "the peer's certificate was not shown");
  assert(run.byId("hostPairCertValue").textContent === Array(32).fill("AB").join(":"), "the certificate was not printed the way -pair prints it");
  assert(run.byId("hostPairNote").hidden === true, "a peer with no note showed one");
  assert(run.count("/api/hosts/peer/metrics") === 0, "choosing a locked peer still asked it for metrics");

  run.byId("hostPairPin").value = "12345";
  await run.byId("hostPairForm").dispatch("submit");
  await settlePairing();
  assert(pairBodies.length === 0, "a 5-digit PIN was sent");
  assert(run.byId("hostPairError").textContent === "Enter the 6-digit PIN shown on gamma.", `a short PIN read ${run.byId("hostPairError").textContent}`);

  run.byId("hostPairPin").value = "111111";
  await run.byId("hostPairForm").dispatch("submit");
  await settlePairing();
  assert(pairBodies.length === 1 && pairBodies[0].cert_sha256 === fingerprint, "the PIN did not go out with the certificate the dialog showed");
  assert(run.byId("hostPairError").textContent === "Wrong PIN. 4 tries left before this PIN closes.", `a wrong PIN read ${run.byId("hostPairError").textContent}`);
  assert(dialog.hidden === false, "a wrong PIN closed the dialog");

  const before = run.requests.length;
  run.byId("hostPairPin").value = "123 456";
  await run.byId("hostPairForm").dispatch("submit");
  await settlePairing();
  assert(pairBodies.length === 2 && pairBodies[1].pin === "123456", "the PIN was not sent as six digits");
  assert(dialog.hidden === true, "pairing the peer left the dialog open");
  assert(run.byId("shell").inert !== true, "pairing the peer left the app inert");
  const after = run.requests.slice(before).map((request) => request.path);
  assert(after.includes("/api/hosts/peer/metrics") && after.includes("/api/hosts/peer/status"), "the paired peer was not viewed");
  assert(run.byId("pairScreen").hidden === true, "a peer's pairing showed this agent's own pairing screen");

  // The peer revokes this agent: the next relayed read answers 423, and the
  // dialog comes back with the relay's note about the certificate.
  run.peerLocked = true;
  hosts.hosts[1] = { ...lockedPeer, error: "certificate changed since it was paired" };
  run.now += 20000;
  await run.context.fetchMetrics();
  await settlePairing();
  assert(dialog.hidden === false, "a relayed 423 did not ask for the peer's PIN");
  assert(run.byId("hostPairNote").hidden === false && run.byId("hostPairNote").textContent.startsWith("Certificate changed since it was paired."), `the note read ${run.byId("hostPairNote").textContent}`);
  assert(run.byId("pairScreen").hidden === true && run.count("/api/pair/state") === 1, "a peer's 423 was taken for this agent's own pairing");

  const beforeCancel = run.requests.length;
  run.context.handleHostPairKeydown({ key: "Escape" });
  await settlePairing();
  assert(dialog.hidden === true && run.byId("shell").inert !== true, "Escape did not close the host PIN dialog");
  const afterCancel = run.requests.slice(beforeCancel).map((request) => request.path);
  assert(afterCancel.includes("/api/metrics") && !afterCancel.some((path) => path.startsWith("/api/hosts/peer/")), "leaving a locked peer did not go back to this agent");
}

console.log("ok: dashboard runtime smoke test passed");
