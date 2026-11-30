#!/usr/bin/env node
// verify-pager.mjs -- geometry regression guard for the swipe pager layout.
//
// Why this exists as its own verifier: the pager's contract is purely a LAYOUT
// invariant, and the two existing verifiers are both blind to it.
// verify-dashboard.mjs runs app.js against a DOM mock with no geometry at all,
// and verify-render.mjs screenshots its own hand-written fixture rather than the
// real static/index.html. So a change that leaves every expected CSS token in
// place can still break the layout completely -- which is exactly what happened:
// `.page { height: 100% }` silently resolved to `auto` because `.shell` only had
// min-height, never a definite height. The pager then sized itself to the
// TALLEST page, the document scrolled, and pages 1 and 2 ended up with hundreds
// of pixels of blank space below them. Source-string assertions cannot catch
// that class of bug; only measuring the rendered box tree can.
//
// It loads the REAL static/index.html + static/styles.css in a headless
// Chromium, fills the Apps page with a realistic row count, and asserts the three
// invariants that define the layout:
//
//   1. the document itself does not scroll (the shell is pinned to the viewport)
//   2. every page has the same height (the pager's height, not its own content)
//   3. an over-tall page scrolls INTERNALLY instead of growing the shell
//
// No socket is opened: the fixture is loaded over file:// with the stylesheet
// href rewritten to a relative path (index.html ships an absolute "/styles.css",
// which silently 404s under file:// and would make this verifier measure an
// unstyled page -- a trap worth naming, since it produces plausible numbers).
//
// Chromium-family only (it needs --dump-dom); degrades to a skip when no such
// browser is present, matching verify-render.mjs's convention.

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = dirname(fileURLToPath(import.meta.url));
const tempRoot = mkdtempSync(join(tmpdir(), "sysmon-pager-"));

// Row count for the Apps page. processes.go sends up to processTopHardCap (30) rows, so
// this reproduces the worst case the dashboard actually renders.
const processRowCount = 30;
const viewport = { width: Number(process.env.SYSMON_LAYOUT_WIDTH || 390), height: Number(process.env.SYSMON_LAYOUT_HEIGHT || 667) };

try {
  const fixturePath = writeFixture(tempRoot);
  const browser = findChromiumBrowser();
  if (!browser) {
    console.log("ok: pager layout smoke skipped (no chromium-family headless browser available)");
  } else {
    const measured = measure(browser, fixturePath);
    if (measured.unsized) {
      // Not a failure: the browser never sized its window, so there is nothing
      // meaningful to assert. Fall through to cleanup rather than exiting here,
      // so the temp fixture is still removed.
      console.log(
        `ok: pager layout smoke skipped (${browser.name} reported a zero-height viewport; it did not size its headless window)`,
      );
    } else {
      assertPagerInvariants(measured);
      console.log(
        `ok: pager layout verified with ${browser.name} ` +
          `(viewport ${measured.viewportWidth}x${measured.viewport}px, pager ${measured.pagerHeight}px, ` +
          `${measured.pages.length} pages, tallest content ${Math.max(...measured.pages.map((p) => p.contentHeight))}px)`,
      );
    }
  }
} finally {
  if (process.env.SYSMON_KEEP_RENDER_ARTIFACTS === "1") {
    console.log(`pager artifacts kept in ${tempRoot}`);
  } else {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

// writeFixture builds a self-contained copy of the real dashboard shell:
// index.html with boot.js/app.js/manifest/service-worker removed (so nothing reaches the
// network and no SSE stream keeps the page alive), the stylesheet href made
// relative, and a probe script appended that populates the pages and reports the
// measured box tree through a #PROBE element.
function writeFixture(root) {
  mkdirSync(root, { recursive: true, mode: 0o700 });
  writeFileSync(join(root, "styles.css"), readFileSync(join(scriptDir, "static", "styles.css")));
  // The stylesheet's @font-face url is relative, so the dashboard font loads
  // here too and the gauge-text checks measure the real glyphs.
  mkdirSync(join(root, "fonts"));
  writeFileSync(join(root, "fonts", "jetbrains-mono.woff2"), readFileSync(join(scriptDir, "static", "fonts", "jetbrains-mono.woff2")));

  let html = readFileSync(join(scriptDir, "static", "index.html"), "utf8");
  html = html.replace(/<script[^>]*(?:app|boot)\.js[^>]*>\s*<\/script>/g, "");
  html = html.replace(/<link[^>]*manifest[^>]*>/g, "");
  // index.html references the stylesheet absolutely; under file:// that resolves
  // to the filesystem root and loads nothing.
  html = html.replace(/href="\/styles\.css"/g, 'href="styles.css"');
  if (!html.includes('href="styles.css"')) {
    throw new Error("fixture did not rewrite the stylesheet href; index.html markup changed");
  }
  html = html.replace("</body>", `${probeScript()}</body>`);

  const fixturePath = join(root, "pager.html");
  writeFileSync(fixturePath, html);
  return fixturePath;
}

function probeScript() {
  return `
<script>
window.addEventListener("load", function () {
  // Populate the Apps page the way renderApps() does, at the worst-case row count.
  var body = document.getElementById("processesBody");
  for (var i = 0; i < ${processRowCount}; i++) {
    var row = document.createElement("div");
    row.className = "processes-row";
    row.innerHTML =
      '<span class="processes-cell">process-' + i + '</span>' +
      '<span class="processes-cell">1.0%</span>' +
      '<span class="processes-cell">100 MB</span>' +
      '<span class="processes-cell">&mdash;</span>' +
      '<span class="processes-cell">0 B/s</span>';
    body.appendChild(row);
  }
  // The Storage page carries the storage panel, which renderStorage() un-hides.
  var storage = document.getElementById("storagePanel");
  if (storage) {
    storage.hidden = false;
  }
  // The Status page carries the alerts panel (moved off the fixed shell chrome),
  // which renderMetricAlerts() un-hides and fills at the collapsed row count.
  // Same fixture contract as the quota page: a conditional element left hidden
  // measures 0px, so un-hide and FILL it before measuring.
  var alertsPanel = document.getElementById("alertsPanel");
  if (alertsPanel) {
    alertsPanel.hidden = false;
    var alertsList = document.getElementById("alertsList");
    for (var a = 0; a < 5; a++) {
      var alertRow = document.createElement("div");
      alertRow.className = "row alert-row";
      alertRow.textContent = "Motherboard 75\u00B0C over 70\u00B0C";
      alertsList.appendChild(alertRow);
    }
  }
  var alertsChip = document.getElementById("alertsChip");
  if (alertsChip) {
    alertsChip.hidden = false;
  }
  // The AI usage page is conditional and each provider is conditional within it. Un-hide
  // all three columns and the shared chart, and fill them with the longest text each
  // part can show, so this checks the real worst-case AI usage layout.
  var quotaPage = document.getElementById("quotaPage");
  if (quotaPage) {
    quotaPage.hidden = false;
    document.getElementById("aiUsageSummary").textContent = "999.9M today";
    var providers = [
      { key: "claude", list: "quotaList", footer: "quotaFooter", rows: ["5h", "7d", "7d Fable", "credits"] },
      { key: "codex", list: "codexQuotaList", footer: "codexQuotaFooter", rows: ["5h", "7d"] },
      { key: "gemini", list: "geminiQuotaList", footer: "geminiQuotaFooter", rows: ["24h Flash Lite", "Pro", "Flash"] },
    ];
    providers.forEach(function (provider) {
      document.getElementById(provider.key + "Usage").hidden = false;
      document.getElementById(provider.key + "UsagePeak").textContent = "100%";
      document.getElementById(provider.key + "UsagePeakLabel").textContent = provider.rows[provider.rows.length - 1];
      var reset = document.getElementById(provider.key + "UsageReset");
      reset.hidden = false;
      reset.textContent = provider.rows[0] + " resets in 23h59m";
      document.getElementById(provider.footer).textContent = "sessions \u00b7 59m ago \u00b7 stale \u00b7 quota as of 2h ago";
      var list = document.getElementById(provider.list);
      provider.rows.forEach(function (label, index) {
        var row = document.createElement("div");
        row.className = "quota-row";
        row.innerHTML =
          '<div class="quota-row-head"><span class="quota-label">' + label + "</span>" +
          '<span class="quota-pct">100%</span></div>' +
          '<div class="quota-bar"><span class="quota-bar-fill"></span></div>' +
          (index === 0 ? '<div class="quota-note quota-pace quota-pace-bad">limit reached</div>' : "");
        list.appendChild(row);
      });
      var legend = document.getElementById(provider.key + "TokenLegend");
      legend.hidden = false;
      document.getElementById(provider.key + "TokenTotal").textContent = "999.9M";
    });
    document.getElementById("tokenHistory").hidden = false;
    document.getElementById("tokenHistoryTotal").textContent = "999.9M total";
    var chart = document.getElementById("tokenChart");
    for (var d = 0; d < 7; d++) {
      var day = document.createElement("button");
      day.type = "button";
      day.className = d === 6 ? "token-day token-day-today" : "token-day";
      day.setAttribute("aria-pressed", d === 6 ? "true" : "false");
      day.innerHTML =
        '<span class="token-day-value">999.9M</span>' +
        '<span class="token-day-track"><span class="token-stack" style="--h: ' + (40 + d * 10) + '%">' +
        '<span class="token-seg token-seg-claude" style="--share: 0.5"></span>' +
        '<span class="token-seg token-seg-codex" style="--share: 0.3"></span>' +
        '<span class="token-seg token-seg-gemini" style="--share: 0.2"></span>' +
        "</span></span>" +
        '<span class="token-day-label">' + (d === 6 ? "today" : "12/3" + d) + "</span>";
      chart.appendChild(day);
    }
    document.getElementById("tokenDayDetail").innerHTML =
      "<strong>Today so far \u00b7 999.9M</strong>" +
      ["claude", "codex", "gemini"].map(function (key) {
        return ' <span class="token-detail-item"><span class="usage-swatch usage-swatch-' + key + '"></span>' + key + " 333.3M</span>";
      }).join("");
  }
  var quotaDot = document.getElementById("quotaPageButton");
  if (quotaDot) {
    quotaDot.hidden = false;
  }

  // The widest string each gauge center can show (CPU, GPU, RAM, NET order).
  var gaugeSamples = ["100%", "100%", "100%", "99.9"];
  var gaugeSubSamples = ["4.7/5.5GHz", "23.9/24.0G", "1000/1024G", '<span class="net-rate-unit">\u2191</span>99.9<span class="net-rate-unit">MB/s</span>'];
  Array.from(document.querySelectorAll(".gauge")).forEach(function (gauge, index) {
    gauge.querySelector(".gauge-value").innerHTML = gaugeSamples[index];
    gauge.querySelector(".gauge-sub:not(#netUnit)").innerHTML = gaugeSubSamples[index];
  });
  document.getElementById("netUnit").hidden = false;
  document.getElementById("netUnit").textContent = "\u2193 MB/s";
  // The text rows under each gauge, filled with the widest reading each one
  // is sized for (styles.css: .card-detail 9.4cqw, .card-note 7.6cqw). The GPU
  // name is longer than any row fits on purpose: an identity line ends in an
  // ellipsis instead of growing the card.
  document.getElementById("cpuName").textContent = "AMD Ryzen 9 7950X";
  document.getElementById("gpuName").textContent = "NVIDIA GeForce RTX 4090 Founders Edition";
  document.getElementById("memName").textContent = "DDR5 \u00b7 6000/4800 JEDEC";
  document.getElementById("netName").innerHTML = '<svg class="icon"><use href="#icon-wifi"></use></svg><span class="net-uplink-name">A deliberately long Wi-Fi network name</span><span class="net-wifi-details"> 2.4GHz/Ch 6</span>';
  var gpuDetail = document.getElementById("gpuDetail");
  gpuDetail.textContent = "49\u00b0C \u00b7 112 W";
  var gpuNote = document.getElementById("gpuNote");
  gpuNote.innerHTML = '<span class="gpu-hotspot-detail">Hotspot 85\u00b0C</span><span class="gpu-vram-detail"> \u00b7 VRAM 94\u00b0C</span>';
  document.getElementById("memDetail").textContent = "12.3 GB swap";
  document.getElementById("memNote").textContent = "Pressure critical";
  document.getElementById("netDetail").innerHTML = '<span class="net-latency">Ping 1999ms \u00b7 99.9% loss</span>';
  var tsPill = '<span class="ts-pill ts-on" role="img"><svg viewBox="0 0 24 24" width="14" height="14"><circle cx="12" cy="12" r="8" fill="currentColor"></circle></svg></span>';
  document.getElementById("netNote").innerHTML = '<span class="ts-label">Tailscale</span>' + tsPill + tsPill;
  var trends = ["gpuTrend", "memTrend", "netTrend"].map(function (id) {
    var trend = document.getElementById(id);
    for (var i = 0; i < 24; i++) {
      var bar = document.createElement("span");
      bar.className = "sparkline-bar";
      bar.style.setProperty("--h", "6%");
      trend.appendChild(bar);
    }
    return trend;
  });
  document.getElementById("cpuDetail").textContent = "100\u00b0C \u00b7 150 / 230 W";
  document.getElementById("cpuNote").textContent = "Busy Threads 32/32";
  var cores = document.getElementById("cpuCores");
  cores.innerHTML = '<span class="core-grid-bars">' +
    '<span class="core-bar" style="--h:6%"></span>'.repeat(32) + '</span>';
  var chartRows = [cores].concat(trends);
  var shell = document.querySelector(".shell");
  var controls = document.querySelector(".host-controls");
  for (var id of ["micCtl", "cameraCtl"]) {
    var button = document.getElementById(id);
    button.classList.add("activity-active");
    button.disabled = false;
  }
  document.getElementById("micCtlState").textContent = "Off";
  document.getElementById("micCtlUsage").textContent = "Busy";
  document.getElementById("cameraCtlState").textContent = "Mix";
  document.getElementById("cameraCtlUsage").textContent = "Busy";
  document.getElementById("hostname").textContent = "workstation-with-a-long-name";
  // A release on this app's own build: one version badge, no build badge.
  document.getElementById("statusText").textContent = "Live";
  document.getElementById("agentVersion").hidden = false;
  document.getElementById("agentVersion").textContent = "0.2.3";
  document.getElementById("buildToken").hidden = true;
  document.getElementById("agentMeta").textContent = "up 7h 12m / saved / app / checked 2m ago";
  document.getElementById("updatedAt").textContent = "03:16:00 / 4s / 142ms";
  // The platform's two lines (renderPlatform), measured for a Linux and a
  // Windows host: each must fit beside the status strip without being cut.
  var platformEl = document.getElementById("platform");
  var setPlatform = function (lines) {
    platformEl.textContent = "";
    lines.forEach(function (text) {
      var line = document.createElement("span");
      line.className = "platform-line";
      line.textContent = text;
      platformEl.appendChild(line);
    });
  };
  var platformFits = [["linux / amd64", "7.2.15-1-omarchy"], ["windows / amd64", "Windows 11 Pro 10.0.26200"]].map(function (lines) {
    setPlatform(lines);
    return Array.prototype.map.call(platformEl.querySelectorAll(".platform-line"), function (line) {
      return { text: line.textContent, scrollWidth: line.scrollWidth, clientWidth: line.clientWidth };
    });
  });
  setPlatform(["windows / amd64", "Windows 11 Pro 10.0.26200"]);
  var identityRect = document.querySelector(".topbar-id").getBoundingClientRect();
  var statusRect = document.querySelector(".status-row").getBoundingClientRect();
  var pager = document.getElementById("pager");
  var pages = Array.prototype.slice.call(document.querySelectorAll(".page"));
  var alertsPanelEl = document.getElementById("alertsPanel");
  var alertsChipEl = document.getElementById("alertsChip");
  var report = {
    header: { identityTop: identityRect.top, identityBottom: identityRect.bottom,
      identityRight: identityRect.right, statusTop: statusRect.top,
      statusBottom: statusRect.bottom, statusLeft: statusRect.left, statusRight: statusRect.right,
      inHeader: !!document.getElementById("statusStrip").closest(".topbar") },
    refreshTargets: [".topbar-id", ".status-strip", "#agentMeta"].map(function (selector) {
      var rect = document.querySelector(selector).getBoundingClientRect();
      return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2).id;
    }),
    actionTargets: ["alertsChip", "dimBtn", "shiftBtn", "wakeBtn", "pauseBtn"].map(function (id) {
      var rect = document.getElementById(id).getBoundingClientRect();
      return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2).closest("button").id;
    }),
    topActions: Array.from(document.querySelectorAll(".top-actions .button"), function (button) {
      var rect = button.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    }),
    platformFits: platformFits,
    controlsInPager: !!controls.closest("#pager"),
    controlsHeight: controls.getBoundingClientRect().height,
    controlsBottom: controls.getBoundingClientRect().bottom,
    pagerTop: pager.getBoundingClientRect().top,
    controls: Array.from(controls.querySelectorAll(".control-btn")).map(function (button) {
      var rect = button.getBoundingClientRect();
      // Mic and Camera hide their name on a narrow row and show the state line
      // in its place, so the text that must fit is whichever line is shown.
      var label = button.querySelector(".control-label");
      if (label.getClientRects().length === 0) label = button.querySelector(".control-summary");
      var labelRect = label.getBoundingClientRect();
      var textRange = document.createRange();
      textRange.selectNodeContents(label);
      var textRect = textRange.getBoundingClientRect();
      var parts = Array.from(button.children).filter(function (part) {
        return part.getClientRects().length > 0;
      }).map(function (part) { return part.getBoundingClientRect(); });
      var groupLeft = Math.min(...parts.map(function (part) { return part.left; }));
      var groupRight = Math.max(...parts.map(function (part) { return part.right; }));
      var indicator = button.querySelector(".mic-live-bars, .camera-live-dot");
      var indicatorFits = true;
      if (indicator) {
        var marker = indicator.getBoundingClientRect();
        indicatorFits = marker.width > 0 && marker.height > 0 &&
          marker.left >= rect.left && marker.right <= rect.right &&
          marker.top >= rect.top && marker.bottom <= rect.bottom &&
          parts.slice(1).every(function (part) {
            return marker.right <= part.left || marker.left >= part.right ||
              marker.bottom <= part.top || marker.top >= part.bottom;
          });
      }
      return { textCenterOffset: (textRect.left + textRect.right - labelRect.left - labelRect.right) / 2,
        groupCenterOffset: (groupLeft + groupRight - rect.left - rect.right) / 2,
        left: rect.left, right: rect.right, width: rect.width, height: rect.height, indicatorFits: indicatorFits,
        labelWidth: label.clientWidth, labelContentWidth: label.scrollWidth,
        labelHeight: label.clientHeight, labelContentHeight: label.scrollHeight };
    }),
    cameraAnimation: getComputedStyle(document.querySelector(".camera-live-dot")).animationName,
    micAnimation: getComputedStyle(document.querySelector(".mic-live-bars i")).animationName,
    reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches,
    gauges: Array.from(document.querySelectorAll(".metric-card .gauge")).map(function (gauge) {
      var rect = gauge.getBoundingClientRect();
      var center = gauge.querySelector(".gauge-center");
      var centerRect = center.getBoundingClientRect();
      var value = gauge.querySelector(".gauge-value");
      var sub = gauge.querySelector(".gauge-sub:not(#netUnit)");
      return { top: rect.top, bottom: rect.bottom, diameter: rect.width,
        centerWidth: centerRect.width, centerHeight: centerRect.height,
        valueSize: parseFloat(getComputedStyle(value).fontSize),
        valueWidth: value.clientWidth, valueContentWidth: value.scrollWidth,
        subWidth: sub.clientWidth, subContentWidth: sub.scrollWidth,
        cardTop: gauge.closest(".metric-card").getBoundingClientRect().top,
        labelTop: gauge.nextElementSibling.getBoundingClientRect().top };
    }),
    // Each card's rows under the gauge, top to bottom: label, identity,
    // detail, note and the chart row.
    cardRows: Array.from(document.querySelectorAll(".metric-card")).map(function (card) {
      var cardRect = card.getBoundingClientRect();
      return { card: card.querySelector(".metric-label").textContent, cardTop: cardRect.top, cardBottom: cardRect.bottom,
        rows: [".metric-label", ".card-id", ".card-detail", ".card-note", ".core-grid, .sparkline"].map(function (selector) {
          var row = card.querySelector(selector);
          var rect = row.getBoundingClientRect();
          return { selector: selector, id: row.id, text: row.textContent, top: rect.top, bottom: rect.bottom,
            width: row.clientWidth, contentWidth: row.scrollWidth, height: row.clientHeight, contentHeight: row.scrollHeight };
        }) };
    }),
    chartRows: chartRows.map(function (chart) {
      var rect = chart.getBoundingClientRect();
      var card = chart.closest(".metric-card").getBoundingClientRect();
      return { id: chart.id, height: rect.height, top: rect.top, cardTop: card.top,
        bottom: rect.bottom, cardBottom: card.bottom,
        pageBottom: chart.closest(".page").getBoundingClientRect().bottom,
        pageHeight: chart.closest(".page").clientHeight,
        pageContentHeight: chart.closest(".page").scrollHeight };
    }),
    trends: trends.map(function (trend) {
      var detail = trend.previousElementSibling;
      var rect = trend.getBoundingClientRect();
      return { id: trend.id, height: rect.height,
        top: rect.top, detailBottom: detail.getBoundingClientRect().bottom,
        bars: Array.from(trend.children).map(function (bar) { return bar.getBoundingClientRect().height; }) };
    }),
    cssLoaded: getComputedStyle(shell).display === "flex",
    hotspotColor: getComputedStyle(gpuNote.querySelector(".gpu-hotspot-detail")).color,
    neutralColor: getComputedStyle(shell).getPropertyValue("--muted").trim(),
    viewport: window.innerHeight,
    viewportWidth: window.innerWidth,
    documentScrollHeight: document.documentElement.scrollHeight,
    shellHeight: shell.offsetHeight,
    pagerHeight: pager.offsetHeight,
    alertsPanelInPager: !!(alertsPanelEl && alertsPanelEl.closest(".page")),
    alertsChipInPager: !!(alertsChipEl && alertsChipEl.closest("#pager")),
    pages: pages.map(function (page) {
      return {
        id: page.id,
        height: page.offsetHeight,
        contentHeight: page.scrollHeight,
        scrollsInternally: page.scrollHeight > page.clientHeight + 1,
        hidden: page.hidden,
      };
    }),
  };
  // The status strip with its longest content at once, measured after
  // everything above: a git-describe version, a four-digit build token and a
  // 12-hour clock. When the strip had fixed grid columns, these drew over one
  // another on a desktop and ran off a phone screen.
  document.getElementById("agentVersion").textContent = "0.2.0-14-g52a0645-dirty";
  document.getElementById("buildToken").hidden = false;
  document.getElementById("buildToken").textContent = "v1700";
  document.getElementById("updatedAt").textContent = "12:59:59 PM / 59m / 1.3s";
  var stripRect = document.querySelector(".status-strip").getBoundingClientRect();
  report.statusStrip = {
    left: stripRect.left, right: stripRect.right,
    documentWidth: document.documentElement.scrollWidth,
    items: ["statusText", "agentVersion", "buildToken", "updatedAt", "agentMeta"].map(function (id) {
      var rect = document.getElementById(id).getBoundingClientRect();
      return { id: id, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    }),
  };
  var nav = document.getElementById("pageNav");
  var notice = document.getElementById("updatePanel");
  var pagerHeightBeforeNotice = pager.offsetHeight;
  notice.hidden = false;
  notice.querySelector("#updateText").textContent = "Sysmon v0.3.0 is available.";
  notice.classList.add("update-applying");
  report.updateNotice = {
    top: notice.getBoundingClientRect().top,
    bottom: notice.getBoundingClientRect().bottom,
    right: notice.getBoundingClientRect().right,
    navTop: nav.getBoundingClientRect().top,
    pagerHeightBefore: pagerHeightBeforeNotice,
    pagerHeightAfter: pager.offsetHeight,
    dismissWidth: notice.querySelector("#updateDismissBtn").offsetWidth,
  };
  report.pageLinks = Array.from(nav.querySelectorAll("button"), function (button) {
    return { page: button.getAttribute("aria-controls"), width: button.offsetWidth, height: button.offsetHeight };
  });
  report.detailPages = ["historyPanel", "gpuEnginesPanel", "storagePanel", "pairingPanel"].map(function (id) {
    return document.getElementById(id).closest(".page").id;
  });
  var node = document.createElement("div");
  node.id = "PROBE";
  node.textContent = JSON.stringify(report);
  document.body.appendChild(node);
});
</script>
`;
}

// measure runs the fixture and returns the probe report. Chrome intermittently
// fails to apply --window-size before the load event fires, producing a
// zero-height viewport where every box measures 0 -- observed as a genuine race,
// not a property of the fixture or the flags (identical inputs alternate between
// 0 and the correct height). Retry rather than let that flakiness read as a
// layout regression; only report "unsized" if it never sizes.
function measure(browser, fixturePath) {
  let report = null;
  for (let attempt = 0; attempt < 4; attempt++) {
    report = measureOnce(browser, fixturePath);
    if (report.viewport > 0) {
      return report;
    }
  }
  report.unsized = true;
  return report;
}

function measureOnce(browser, fixturePath) {
  const profile = join(tempRoot, "profile");
  const result = spawnSync(
    browser.binary,
    [
      // --headless=new explicitly: the bare --headless alias does not honour
      // --window-size for file:// documents on some builds and reports a
      // zero-height viewport, which would make every measurement meaningless.
      "--headless=new",
      "--disable-gpu",
      ...(process.env.SYSMON_LAYOUT_REDUCED_MOTION === "1" ? ["--force-prefers-reduced-motion"] : []),
      "--no-sandbox",
      // Without these, Chrome's first-run setup on a COLD profile delays window
      // sizing past load: the very first run reports a zero-height viewport (and
      // every box measures 0) while re-runs against the warm profile succeed.
      // That intermittency would read as a flaky layout test.
      "--no-first-run",
      "--no-default-browser-check",
      `--window-size=${viewport.width},${viewport.height}`,
      "--virtual-time-budget=5000",
      `--user-data-dir=${profile}`,
      "--dump-dom",
      `file://${fixturePath}`,
    ],
    { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 },
  );
  if (result.status !== 0) {
    throw new Error(`headless run failed: ${(result.stderr || "").slice(0, 400)}`);
  }
  // Match the probe ELEMENT, not the probe script's own source text.
  const match = /<div id="PROBE">([\s\S]*?)<\/div>/.exec(result.stdout || "");
  if (!match) {
    throw new Error("probe element missing; the page did not finish loading");
  }
  const report = JSON.parse(decodeEntities(match[1]));
  if (!report.cssLoaded) {
    throw new Error("stylesheet did not apply; the measurement would be meaningless");
  }
  return report;
}

function decodeEntities(text) {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#34;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

function assertPagerInvariants(m) {
  if (m.refreshTargets.some((id) => id !== "statusStrip") ||
      m.actionTargets.join(",") !== "alertsChip,dimBtn,shiftBtn,wakeBtn,pauseBtn") {
    throw new Error("Header refresh target intercepts a separate action or misses machine details");
  }
  if (m.topActions.length !== 4 || m.topActions.some(({ width, height }) => width < 30 || height < 30 || height > 32)) {
    throw new Error("Header buttons are outside their compact touch dimensions: " + JSON.stringify(m.topActions));
  }
  const header = m.header;
  if (!header.inHeader || header.identityRight > header.statusLeft ||
      header.statusRight > m.viewportWidth || header.identityBottom <= header.statusTop ||
      header.statusBottom <= header.identityTop) {
    throw new Error("Machine identity and status must share a row without overlap: " + JSON.stringify(header));
  }
  // Each platform line shows whole: on one line a phone cut the kernel off.
  // Headless Chrome measures the 481-559px band (it will not size a window
  // below 500px), where the actions share the row and the fixture's long
  // hostname takes every pixel the strip leaves: there a Windows build may
  // end in an ellipsis. Phone width is render-checked in verify-render.mjs.
  const [linuxLines, windowsLines] = m.platformFits;
  for (const line of [...linuxLines, windowsLines[0]]) {
    if (line.clientWidth <= 0 || line.scrollWidth > line.clientWidth + 1) {
      throw new Error("Platform line is cut short: " + JSON.stringify({ lines: m.platformFits, header: m.header }));
    }
  }
  const strip = m.statusStrip;
  strip.items.forEach((item, index) => {
    if (item.left < strip.left - 0.5 || item.right > strip.right + 0.5) {
      throw new Error("Status strip item runs outside the strip: " + JSON.stringify(strip));
    }
    for (const other of strip.items.slice(index + 1)) {
      const overlapX = Math.min(item.right, other.right) - Math.max(item.left, other.left);
      const overlapY = Math.min(item.bottom, other.bottom) - Math.max(item.top, other.top);
      if (overlapX > 0.5 && overlapY > 0.5) {
        throw new Error(`Status strip items ${item.id} and ${other.id} overlap: ` + JSON.stringify(strip));
      }
    }
  });
  if (strip.documentWidth > m.viewportWidth) {
    throw new Error("A long agent version widens the page: " + JSON.stringify(strip));
  }
  if (m.controlsInPager || m.controlsBottom > m.pagerTop + 1 || m.controls.length !== 5) {
    throw new Error("Host controls must remain above every page with five buttons");
  }
  if (m.controlsHeight > 50) {
    throw new Error(`Host controls take ${m.controlsHeight}px above the pager; expected at most 50px`);
  }
  for (const button of m.controls) {
    if (Math.abs(button.textCenterOffset) > 1 || Math.abs(button.groupCenterOffset) > 1) {
      throw new Error("Control icon or text is not centered: " + JSON.stringify(button));
    }
    if (button.left < 0 || button.right > m.viewportWidth + 1 || button.width < 40 || button.height < 32 ||
        button.labelContentWidth > button.labelWidth + 1 || button.labelContentHeight > button.labelHeight + 1 ||
        !button.indicatorFits) {
      throw new Error("Active control label or touch target does not fit: " + JSON.stringify(button));
    }
  }
  if (m.reducedMotion) {
    if (m.cameraAnimation !== "none" || m.micAnimation !== "none") throw new Error("Reduced motion still animates capture indicators");
  } else if (!m.cameraAnimation || m.cameraAnimation === "none" || !m.micAnimation || m.micAnimation === "none") {
    throw new Error("Active capture animation missing");
  }
  for (const gauge of m.gauges) {
    if (gauge.valueContentWidth > gauge.valueWidth + 1 || gauge.subContentWidth > gauge.subWidth + 1 ||
        gauge.centerWidth > gauge.diameter * 0.68 + 1 || gauge.centerHeight > gauge.diameter * 0.5 + 1) {
      throw new Error("Gauge text exceeds the center: " + JSON.stringify(gauge));
    }
  }
  if (m.gauges[3].valueSize + 0.25 < m.gauges[0].valueSize) {
    throw new Error("NET download digits are smaller than the CPU reading");
  }
  if (m.gauges.some((gauge) => gauge.top < gauge.cardTop || gauge.bottom > gauge.labelTop)) {
    throw new Error("Gauge is clipped or overlaps its label: " + JSON.stringify(m.gauges));
  }
  // The rows under each gauge: in order without overlapping, inside the card,
  // the readings whole (the identity line may end in an ellipsis), and each
  // row at the same height as the same row of every card beside it.
  for (const card of m.cardRows) {
    card.rows.forEach((row, index) => {
      const next = card.rows[index + 1];
      if (next && row.bottom > next.top + 0.5) {
        throw new Error(`${card.card} card rows overlap: ${JSON.stringify(card)}`);
      }
      if (row.bottom > card.cardBottom + 0.5) {
        throw new Error(`${card.card} card row ${row.selector} runs out of its card: ${JSON.stringify(card)}`);
      }
      if ((row.selector === ".card-detail" || row.selector === ".card-note") &&
          (row.contentWidth > row.width + 1 || row.contentHeight > row.height + 1)) {
        throw new Error(`${card.card} card reading is cut off: ${JSON.stringify(row)}`);
      }
    });
    if (card.card !== "GPU") {
      const id = card.rows[1];
      if (id.contentWidth > id.width + 1) {
        throw new Error(`${card.card} identity line is cut off: ${JSON.stringify(id)}`);
      }
    }
    for (const other of m.cardRows) {
      if (Math.abs(card.cardTop - other.cardTop) >= 1) continue;
      card.rows.forEach((row, index) => {
        if (Math.abs(row.top - other.rows[index].top) > 1 || Math.abs(row.bottom - other.rows[index].bottom) > 1) {
          throw new Error(`${row.selector} is misaligned between the ${card.card} and ${other.card} cards: ` +
            `${JSON.stringify(row)} vs ${JSON.stringify(other.rows[index])}`);
        }
      });
    }
  }
  for (const chart of m.chartRows) {
    if (Math.abs(chart.height - 24) > 0.5 || chart.bottom > chart.cardBottom || chart.bottom > chart.pageBottom || chart.pageContentHeight > chart.pageHeight + 1) {
      throw new Error(`chart row has incorrect height or exceeds its card: ${JSON.stringify(chart)}`);
    }
    for (const other of m.chartRows) {
      if (Math.abs(chart.cardTop - other.cardTop) < 1 && Math.abs(chart.top - other.top) > 1) {
        throw new Error(`chart rows are misaligned: ${JSON.stringify(m.chartRows)}`);
      }
    }
  }
  for (const trend of m.trends) {
    if (trend.bars.length !== 24 || trend.height < 12 || trend.top < trend.detailBottom || trend.bars.some((height) => height < 3)) {
      throw new Error(`${trend.id} history is missing, squeezed, or overlaps its details: ${JSON.stringify(trend)}`);
    }
  }
  const detail =
    `viewport=${m.viewport} document=${m.documentScrollHeight} shell=${m.shellHeight} pager=${m.pagerHeight} ` +
    `pages=${JSON.stringify(m.pages)}`;

  // 1. The shell is pinned to the viewport, so the document never scrolls. This
  // is the invariant that broke: a content-sized shell is what pushed the page
  // dots below the fold and left blank space under the short pages.
  if (m.documentScrollHeight > m.viewport + 1) {
    throw new Error(
      `document scrolls (${m.documentScrollHeight}px > ${m.viewport}px viewport): the shell is not pinned to the viewport. ${detail}`,
    );
  }

  const expectedPages = "livePage,historyPage,storagePage,statusPage,appsPage,quotaPage";
  if (m.pages.map((page) => page.id).join(",") !== expectedPages ||
      m.pageLinks.map((link) => link.page).join(",") !== expectedPages ||
      m.detailPages.join(",") !== "historyPage,historyPage,storagePage,statusPage" ||
      m.pageLinks.some((link) => link.width < 44 || link.height < 24)) {
    throw new Error("Dashboard page order, detail panels, or navigation targets are incorrect: " + detail);
  }
  const notice = m.updateNotice;
  if (notice.top < 0 || notice.bottom > notice.navTop || notice.right > m.viewportWidth ||
      notice.pagerHeightBefore !== notice.pagerHeightAfter || notice.dismissWidth < 24) {
    throw new Error("Update notice overlaps navigation, resizes the pager, or hides its dismiss button: " + JSON.stringify(notice));
  }

  // A conditional page left hidden measures 0px and would fail the fill assert
  // below as a bogus layout bug. The fixture above must un-hide every
  // conditional page before measuring; this guard turns the failure into the
  // actual diagnosis.
  for (const [index, page] of m.pages.entries()) {
    if (page.hidden) {
      throw new Error(
        `page ${index} is hidden; the fixture must un-hide every conditional page before measuring. ${detail}`,
      );
    }
  }

  // 2. Every page is the pager's height -- never its own content height. A page
  // shorter than the pager means align-items is not stretching them; a page
  // taller means it is inflating the pager instead of scrolling.
  for (const [index, page] of m.pages.entries()) {
    if (Math.abs(page.height - m.pagerHeight) > 1) {
      throw new Error(
        `page ${index} is ${page.height}px but the pager is ${m.pagerHeight}px; pages must fill the pager, not size to their content. ${detail}`,
      );
    }
  }

  // 3. The tall page must scroll inside itself. Without this the row list is
  // simply clipped, which is a different bug wearing the same numbers.
  const tallest = m.pages.reduce((a, b) => (b.contentHeight > a.contentHeight ? b : a));
  if (tallest.contentHeight <= m.pagerHeight) {
    throw new Error(
      `no page overflows the pager, so this run proves nothing; raise processRowCount. ${detail}`,
    );
  }
  if (!tallest.scrollsInternally) {
    throw new Error(
      `the tallest page (${tallest.contentHeight}px of content in a ${m.pagerHeight}px pager) does not scroll internally; its content is being clipped. ${detail}`,
    );
  }

  // 4. The alerts detail lives INSIDE a pager page ("Status") so a
  // populated alert list scrolls with its page instead of shrinking the pager
  // on every page, while the chip linking to it stays OUTSIDE the pager,
  // riding the status-strip row in the shell chrome. This is the measured
  // regression guard for the alerts-chip move -- the string tests can only
  // prove the markup moved, this proves the layout followed.
  if (!m.alertsPanelInPager) {
    throw new Error(
      `#alertsPanel is not inside a .page; the alerts detail must scroll with the "Status" page instead of permanently shrinking the pager. ${detail}`,
    );
  }
  if (m.alertsChipInPager) {
    throw new Error(
      `#alertsChip is inside the pager; it must stay outside it, riding the status-strip row. ${detail}`,
    );
  }
}

function findChromiumBrowser() {
  const candidates = [
    process.env.CHROME_BIN,
    ...(process.platform === "win32" ? [
      "C:/Program Files/Google/Chrome/Application/chrome.exe",
      "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    ] : []),
    "chromium",
    "chromium-browser",
    "google-chrome",
    "google-chrome-stable",
    "brave-browser",
  ].filter(Boolean);

  for (const candidate of candidates) {
    const binary = candidate.includes("/") ? resolve(candidate) : candidate;
    if (candidate.includes("/") && !existsSync(binary)) {
      continue;
    }
    // Windows browser --version launches an interactive browser and may never
    // exit. Installed absolute paths can be used directly for headless checks.
    if (process.platform === "win32" && existsSync(binary)) {
      return { name: candidate, binary };
    }
    const probe = spawnSync(binary, ["--version"], { encoding: "utf8" });
    if (probe.status === 0) {
      return { name: candidate, binary };
    }
  }
  return null;
}
