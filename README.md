# Sysmon Agent

**Turn any old phone into a live system monitor for your PC.** One small binary serves a
beautiful dashboard — CPU, GPU, RAM, disk, network, temperatures, and power — as an
installable web app you add to your Home Screen. The host does all the work; the device
just paints the screen. Run it on several machines and one Home Screen app switches between
all of them.

<p align="center">
  <img src="assets/screenshot-linux.JPEG" alt="Sysmon Agent dashboard monitoring a Linux host" width="760">
  <br>
  <em>Linux host (hostname blurred)</em>
  <br><br>
  <img src="assets/screenshot-windows.png" alt="Sysmon Agent dashboard monitoring a Windows host" width="760">
  <br>
  <em>Windows host (hostname and Wi-Fi name blurred)</em>
</p>

---

## Highlights

- 📱 **Installable PWA** — add it to any phone, tablet, or browser Home Screen. Runs great
  on old hardware.
- 🪶 **Light on the device** — the host collects everything and streams it; the phone only
  renders, so there's **no GPU use and almost no battery/CPU cost** on the device. Old,
  wireless, and always-on is exactly the point.
- 🧊 **Single binary, zero dependencies** — stdlib-only Go with all assets embedded. One
  file per OS, nothing to install alongside it.
- 🖥️ **Full-system telemetry** — CPU, GPU, RAM, disk, network, temperatures, and power,
  refreshing live over Server-Sent Events.
- 🎛️ **At-a-glance gauges** — concentric rings: CPU load with the **core clock** inside,
  GPU load with VRAM, RAM, and network download with upload. Per-core load bars on the CPU
  card, a short live trend on the others, and amber/red warning thresholds.
- 📋 **Apps, drives and alerts** — a page of the busiest apps or processes (CPU, RAM, GPU
  memory, disk I/O; tap a column to sort), and a status page with each drive's capacity and
  temperature, threshold alerts, and any sensor that could not be read.
- 🔔 **Alerts with no dashboard open** — optional host-side rules for CPU, memory,
  temperatures, free space and new releases, sent to ntfy, a JSON webhook, or paired
  browsers as push notifications. Off until you set a rule (the `-alert-*` flags under
  Configuration, below).
- 🐳 **Containers and latency** — an optional, read-only Docker panel (`-docker`), and the
  internet round trip beside the uplink on the NET card.
- 🌙 **Made for always-on** — dim mode, a slow screen shift against burn-in, keep-awake, and
  pause, one tap each.
- 🔘 **Quick controls** — mute the mic, turn local cameras off, play/pause media, mute the
  speaker, and lock the screen from a control row above every page. Each button shows the
  host's own state, including a mute made in another app, plus live mic and camera activity.
- 🔀 **One app, every host** — tap the hostname to switch between every machine running the
  agent, found on your tailnet automatically or listed with `-peers`. One Home Screen app
  covers them all, with no SSH and nothing extra on the phone. See
  [Watch several hosts](#watch-several-hosts).
- 🧮 **AI usage page** — an optional page with Claude Code, Codex, and Gemini CLI
  quota side by side and one stacked seven-day token chart. Token history comes from local files.
- 🔒 **Paired devices only** — data and controls reach only the phones and browsers you
  pair with a PIN, over HTTPS. See [Pairing](#pairing).
- ♻️ **Graceful degradation** — a sensor that can't be read shows `unavailable` with a
  reason; it never breaks the rest of the dashboard.
- 🐧 🪟 **Cross-platform** — Linux (`/proc` + sysfs + RAPL) and Windows (native Win32 APIs +
  an embedded LibreHardwareMonitor bridge for CPU power, board temps, and the GPU hotspot).

---

## Get started

### Windows — one click

Download the latest **`SysmonAgent-Setup-<version>.exe`** from the
[**Releases page**](https://github.com/vantuan5644/sysmon-agent/releases/latest) and
double-click it. The wizard installs a background service, opens the firewall, asks how the
GPU overheat guard should act, and adds a dashboard shortcut. The build is unsigned, so
Windows SmartScreen shows a one-time **"Windows protected your PC" → More info → Run
anyway**. On its last page, **Pair a device now** opens a window with a pairing PIN and a QR
code: scan the code with your phone's camera and the dashboard opens with the PIN filled in.
See [Pairing](#pairing).

### Linux

Each release carries static binaries for `amd64` and `arm64`, listed in its
`SHA256SUMS.txt`:

```bash
arch=$(uname -m | sed 's/x86_64/amd64/; s/aarch64/arm64/')
base=https://github.com/vantuan5644/sysmon-agent/releases/latest/download
curl -fLO "$base/sysmon-agent-linux-$arch" -fLO "$base/SHA256SUMS.txt"
sha256sum --ignore-missing -c SHA256SUMS.txt   # must print: sysmon-agent-linux-...: OK
gh attestation verify "sysmon-agent-linux-$arch" -R vantuan5644/sysmon-agent   # optional: built by this repo's release workflow
sudo install -m0755 "sysmon-agent-linux-$arch" /usr/local/bin/sysmon-agent
sysmon-agent -settings ./settings.json         # serves on 0.0.0.0:9099
sysmon-agent -pair -settings ./settings.json   # in a second terminal: a PIN and a QR code for one device
```

To run it at boot, open **Deploy as a service** further down. Later releases install with
`sudo sysmon-agent -update` (see [Updating on Linux](#updating-on-linux)).

### Build from source

Needs **Go 1.22+** (only to build — a prebuilt binary has no Go requirement).

```bash
git clone https://github.com/vantuan5644/sysmon-agent system-monitor
cd system-monitor
./build.sh                                     # -> ./sysmon-agent
./sysmon-agent -settings ./settings.json       # serves on 0.0.0.0:9099
./sysmon-agent -pair -settings ./settings.json # in a second terminal: a PIN and a QR code for one device
```

Scan the QR code with the camera of a device on the same network, or open
`https://HOST_IP:9099/` on it and type the PIN. Accept the certificate warning once. See
[Pairing](#pairing) for why it is HTTPS and how to avoid the warning.

### Add it to your phone

The dashboard is an installable PWA. Browsers only allow "install" over HTTPS, and the
easiest way to get that is [Tailscale Serve](https://tailscale.com/kb/1312/serve) (no
certificates to manage):

```bash
# agent already listening on 127.0.0.1:9099
sudo tailscale serve --bg --https=9443 http://127.0.0.1:9099
```

Open `https://TAILSCALE_HOST:9443/` on the device → **Add to Home Screen** (Safari) or
**Install app** (Chrome) → open the installed app and pair it there with a PIN (an iPhone app
does not share Safari's pairing) → set the device's auto-lock to *Never* for an always-on
monitor.
Any other HTTPS reverse proxy (Caddy, nginx, Cloudflare Tunnel) works too. On Windows,
`install-windows.ps1 -Action Install -TailscaleServe` sets up the same Serve route; after the
one-click setup, run it from an elevated PowerShell as
`& "C:\Program Files\Sysmon Agent\install-windows.ps1" -Action Install -TailscaleServe`.
Watching several machines? Add just one of them; the others are a tap away inside the app.

---

## Pairing

The agent shows its data and runs its controls only for devices you have paired with it.
Anyone else who reaches the port gets the dashboard's empty shell and a PIN form, and every
data and control route answers `401 {"error":"pairing_required"}`. This is the default; see
[Turning it off](#turning-it-off) for the open behaviour of earlier releases.

### Pair a device

1. **Get a PIN on the host.** It is 6 digits, valid for 10 minutes and for one device; five
   wrong tries close it.
   - **Windows:** the setup wizard's last page offers **Pair a device now**. For another, type
     `sysmon` (or `pair`, or `system monitor`) in Start and choose **Pair a device**, or run
     `install-windows.ps1 -Action Pair` from an elevated PowerShell.
   - **Linux:** run `-pair` as the agent's own user, with the same `-settings` path it runs
     with:
     ```bash
     sysmon-agent -pair -settings ~/.local/state/sysmon-agent/settings.json   # user unit
     sudo -u YOUR_USERNAME sysmon-agent -pair -settings /var/lib/sysmon-agent/settings.json   # system unit
     ```
2. **Scan the QR code** under the PIN with the device's camera. It opens the dashboard with
   the PIN filled in, so you check the device's name and press **Pair**. Or open one of the
   addresses `-pair` prints and type the PIN.

After the first one, a paired dashboard can pair more: swipe to its second page (or tap the
second dot at the bottom), and at the bottom of it **Paired devices → Pair another device**
shows a new PIN and its QR code. The same panel lists every paired device and removes any of
them. A browser on the host itself gets the PIN form too, and it opens with where that
machine's PIN comes from.

The QR code carries the PIN in the address's `#pair=` part, which a browser never sends to
the agent or a proxy, and the dashboard takes it out of the address bar once read. `-pair`
draws the code when it writes to a terminal, or with `-pair-qr`; `-pair-url https://HOST:PORT`
picks the address it opens. The Windows installer passes the Tailscale Serve address when the
agent has one. Pair another device points its code at the address the dashboard itself is
open at.

Otherwise the code opens the host's local network name, `HOSTNAME.local`, and so does Pair
another device on a dashboard open at the host's private network address. A Home Screen app
keeps the address its code opened, and that name stays the same when the router gives the
host a new IP address. The agent checks first that the host answers for the name on that
private address, that no other machine does, and that its certificate names it; if not, the
code opens the address itself and `-pair` suggests reserving it in the router's DHCP
settings. Under a `.local` code, `-pair` and the dashboard also show the address, for a
device that cannot look such names up: Android before 12, or an Android phone with a VPN on
(Tailscale's included).

On an iPhone or iPad, a Home Screen app keeps its cookies apart from Safari's, so a pairing
made in Safari does not carry over. When the code opens in Safari, the page asks you to add
it to the Home Screen first and shows the PIN: open the new app and pair there, once.
**Pair Safari instead** pairs the browser tab. Browsers keep the pairing in a `sysmon_device`
cookie (HttpOnly, SameSite=Strict) that lasts 400 days and is renewed on every visit.

On the host, with the same `-settings` path:

```bash
sysmon-agent -pair-list                # paired devices, with id, kind and last use
sysmon-agent -pair-revoke <id>         # remove one; it stops working within a few seconds
sysmon-agent -pair-token <name>        # a bearer token for scripts, shown once
```

A script sends its token as `Authorization: Bearer <token>`. A running agent rereads its
paired devices every 2 seconds, so a revoke or a new token from the command line works
without a restart. On Windows, `install-windows.ps1 -Action Status` run elevated lists the
paired devices too.

Pairing state lives in a `pairing` folder beside the settings file: each device as a SHA-256
hash of its token, an open PIN as a salted hash, and the agent's certificate. The agent makes
the folder readable by its own account only (`0700` on Linux; SYSTEM, Administrators and the
owner on Windows). Without `-settings`, pairings are kept in memory and end when the agent
stops.

### HTTPS on the network

Over plain HTTP, anyone on the network could copy a device's cookie, and anyone in the path
could change the dashboard's code. So when pairing is required and the agent listens on a
network address, it serves other devices over **HTTPS on the same port** (`-network-tls
auto`):

- The agent makes its own certificate (valid 825 days, renewed automatically). Each device
  shows a certificate warning once. `-pair` prints the certificate's SHA-256 so you can
  compare it with the one the browser shows. `-cert` and `-key` use your own instead.
- A device that opens `http://HOST:9099/` is sent to `https://HOST:9099/`, and pairing is
  refused over plain HTTP from the network.
- On the host itself, `http://127.0.0.1:9099` and `http://localhost:9099` keep working
  unchanged. A local request that came through no proxy can read the dashboard without
  pairing; changing settings and running controls still needs a paired device. So a browser
  there shows the dashboard view only, without a PIN, and using a control asks for one.

**Tailscale Serve is the better path where Tailscale is installed.** The device then gets a
certificate it already trusts, with no warning, and an iPhone Home Screen app installs from
it. Bind the agent to loopback and publish it:

```bash
./sysmon-agent -bind 127.0.0.1 -settings ./settings.json
sudo tailscale serve --bg --https=9443 http://127.0.0.1:9099
```

On Windows, `install-windows.ps1 -Action Install -TailscaleServe` does the same. On a
loopback bind the agent leaves its own HTTPS off.

**Behind another reverse proxy** (Caddy, nginx, a tunnel), make sure it sends
`X-Forwarded-For`, and `X-Forwarded-Proto: https` for HTTPS (nginx: `proxy_set_header
X-Forwarded-For $proxy_add_x_forwarded_for;`). The agent treats a loopback request that
carries no proxy header as local, so a proxy that adds none makes every client look local.

### Upgrading from a release before pairing

An agent that updates itself, or is updated with `-Action Update`, keeps its old service
command line. That line has no `-pairing` flag, so the new agent requires pairing, and every
dashboard shows the PIN form until it is paired. On Linux, a new binary under an old unit
file does the same. From 0.2.6 the agent then shows a PIN on the host's own screen, once, on
its first start with nothing paired: a message box on Windows, a desktop notification from a
Linux user unit. A host with no screen logs the `-pair` command instead. Or get a PIN as
above. Devices that used
`http://HOST:9099/` are sent to `https://` and see the certificate warning once.

### Turning it off

`-pairing off` (env `SYSMON_PAIRING=off`; on Windows, Install with `-Pairing off`) restores
the open behaviour: every device that reaches the port can read the dashboard and use the
Lock, mute and other controls, all over plain HTTP. Use it only where you trust every device
that can reach the port.

---

## Watch several hosts

Run the agent on each machine you want to watch, then add **one** of them to your Home
Screen. Tap the hostname at the top of the dashboard (a `⌄` appears once there is another
host) and pick a machine; the device remembers the choice. While another host is in view,
its name and the control row are tinted and the line under the name reads `via <agent>`:
the mic, camera, media, speaker and lock buttons act on the host in view, and Lock's confirm
prompt names it.

<p align="center">
  <img src="assets/host-picker.png" alt="The host list open over the dashboard: three agents, the serving one marked 'this agent' and checked" width="300">
  &nbsp;&nbsp;
  <img src="assets/host-remote.png" alt="Another machine in view: its name and the control row tinted, and 'via' plus the serving agent under the name" width="300">
  <br>
  <em>Left: the host list. Right: another machine in view, relayed by the agent the app was
  installed from. Hostnames blurred.</em>
</p>

### How it works

There is no SSH and nothing to install on the phone. Every machine's own agent collects its
own metrics, exactly as it does for a single host. The agent you installed the app from
forwards the dashboard's requests to the others over ordinary HTTP(S):

```
iPhone app ──HTTPS──▶ agent on desk-pc    (the one the app was installed from)
                          │  GET https://nas.<tailnet>.ts.net:9443/api/stream
                          ▼
                      agent on nas         (collects nas's own metrics)
```

1. **Listing hosts.** The serving agent runs `tailscale status --json` on its own machine to
   see which machines are online, then sends one `GET /api/status` to each of them on `:9443`
   (Tailscale Serve) and `:9099`. Machines that answer as a Sysmon agent are listed, along with
   any you pinned with `-peers`.
2. **Viewing a host.** The dashboard asks its own agent for `/api/hosts/<id>/stream`. That
   agent opens a connection to the other agent's `/api/stream`, the same live feed that
   agent's own dashboard reads, and copies it back as it arrives. Status, AI usage and
   metrics polling travel the same way.
3. **Buttons.** Lock, mute and the rest go the same route, as a `POST` to the other agent's
   `/api/control`.

The app stays on the agent it was installed from because of how iPhone Home Screen apps
work: one that opens another address drops into a Safari sheet, and an HTTPS page may not
fetch a plain-HTTP agent at all. Forwarding needs nothing new on the other machines, so
agents on older releases still appear; a feature an older build lacks only blanks that panel.

### Where hosts come from

- **Tailscale discovery**, on by default (`-peer-discovery=false` turns it off). Phones,
  offline machines and nodes shared in from other tailnets are skipped, and only replies from
  a Sysmon agent are listed.
- **A pinned list**: `-peers "nas=https://nas.example.ts.net:9443,http://10.0.0.5:9099"`
  (env `SYSMON_PEERS`), for machines outside Tailscale. The same list can go on every host;
  an entry pointing at the agent itself is dropped.

### Hosts that require pairing

A host that requires pairing refuses the agent your app was installed from until that agent
is paired with it, so the host list shows it with a **Locked** badge. Choosing it asks for
that host's PIN: get one on that host as in [Pair a device](#pair-a-device). The serving
agent sends the PIN to the host, receives a token named `<serving host> relay`, keeps it in
its own `pairing` folder, and sends it on every request it forwards to that host. The token
never reaches the browser.

- **The pairing belongs to the serving agent.** Every device paired with the serving agent
  can then view that host and use its controls. To undo it, remove the `<serving host>
  relay` entry on the host (its Paired devices panel, or `-pair-revoke <id>`).
- A host reachable only over plain HTTP on the network is refused, since its PIN and token
  would cross the network readable. Publish it with Tailscale Serve, or let its own HTTPS
  answer.
- For a host with its own certificate, the PIN dialog shows the certificate's SHA-256.
  Compare it with the line `-pair` prints on that host before pairing. The serving agent
  then accepts that certificate and no other for that host. If it changes, the host is
  listed as locked with "certificate changed since it was paired", and pairing it again
  takes a new PIN and another comparison.

### Network and safety

- The dashboard names a host only by id. The agent looks the address up in its own list and
  answers anything else with 404, so it cannot be used to reach other addresses.
- Dim, screen shift, client checks and self-update stay with the agent serving the app:
  they describe the viewing device or replace that agent's own binary.
- A forwarded button press must pass the serving agent's same-origin check first, exactly
  like a local one.
- Between agents, a tailnet address keeps traffic inside Tailscale's encrypted tunnel. A
  pinned `http://` LAN address is plain HTTP on your LAN, the same as opening that agent
  directly; a host that requires pairing answers it with its own HTTPS.
- Discovery runs only when a dashboard asks for the host list (page load, opening the list,
  or a list over five minutes old), at most once every 10 seconds, with a 2.5-second timeout
  per request.
- A forwarded live stream adds about 230 KB/s through the serving agent while another host
  is in view. Install the app from a machine that stays on: if it sleeps, every host view goes
  with it.

---

<details>
<summary><b>The dashboard: pages and buttons</b></summary>

Swipe sideways or choose a page from the labeled navigation at the bottom.

1. **Live** shows CPU, GPU, RAM and NET gauges. NET includes Ping and Wi-Fi band and channel when available.
2. **History** shows recent metric peaks, and GPU engine load where the GPU reports it.
3. **Storage** lists local drives with capacity, temperature and throughput where available.
4. **Status** shows threshold alerts, host alerts and collection issues, and manages the
   dashboards paired with the serving agent.
5. **Apps** shows the busiest apps and processes. Tap a column header to sort.
6. **AI** shows usage when at least one provider is configured.

Above every page:

- **Hostname** — tap it to switch hosts when there is more than one.
- **Status strip** — connection state, agent version (`release vX.Y.Z` or `dev`) with the
  dashboard build beside it, uptime and sample age. For another host in view the
  build is that host's own. Tap anywhere in the header to refresh now.
- **Alert chip** (`⚠ 3`) — appears when a threshold is crossed; tap it to jump to the alerts.
- **◐ ⇄ ☀ Ⅱ** — dim mode, screen shift (moves the layout a few pixels over time against
  burn-in), keep the screen awake, and pause updates.
- **Control row** — Mic, Camera, Media, Speaker and Lock for the host in view.
</details>

<details>
<summary><b>Run options &amp; endpoints</b></summary>

Defaults bind all interfaces on port `9099`, with pairing required, so other devices get
HTTPS and a PIN form ([Pairing](#pairing)).

```bash
./sysmon-agent -settings ./settings.json             # 0.0.0.0:9099, pairings kept in ./pairing/
./sysmon-agent -bind 127.0.0.1 -port 9099            # loopback only, for Tailscale Serve or a proxy
./sysmon-agent -pair -settings ./settings.json       # print a PIN for the running agent, then exit
./sysmon-agent -tls -cert ./cert.pem -key ./key.pem  # direct TLS with your own certificate
./sysmon-agent -pairing off                          # open to every device, plain HTTP
SYSMON_BIND=127.0.0.1 SYSMON_PORT=9099 ./sysmon-agent
```

| Endpoint | Purpose |
| --- | --- |
| `/` | the dashboard |
| `/healthz` | cheap process liveness (open without pairing) |
| `/readyz` | proves metrics are actually collectable |
| `/api/status` | agent metadata + active display settings |
| `/api/metrics` | the live metrics payload |
| `/api/stream` | Server-Sent Events live metrics push |
| `/api/osd` | small cached CPU/GPU payload for an on-screen display overlay |
| `/api/quota` | Claude Code quota + token history (AI usage page) |
| `/api/codex-usage` | Codex quota + token history (AI usage page) |
| `/api/gemini-usage` | Gemini CLI quota + token history (AI usage page) |
| `/api/hosts` | the host list for the host picker (`?refresh=1` asks for a rescan) |
| `/api/hosts/{id}/…` | `metrics`, `stream`, `status`, `quota`, `codex-usage`, `gemini-usage`, and `control`, forwarded to another agent |
| `/api/settings` | GET or POST display settings (dim, screen shift, update check) |
| `/api/control` | POST a host control: mic, camera, media, speaker, lock |
| `/api/update` | POST to self-update (Windows service; Linux after `-update-setup`) |
| `/api/update/check` | POST to check for a newer release now, as a status-strip tap does (GitHub is asked at most once a minute) |
| `/api/pair/state` | whether this device is paired (open without pairing) |
| `/api/pair` | POST a PIN and a device name to pair this device (HTTPS or this machine only) |
| `/api/pair/devices` | GET the paired devices, or `DELETE /api/pair/devices/{id}` to remove one |
| `/api/pair/window` | POST to show a PIN for another device |
| `/api/pair/logout` | POST to unpair this device |
| `/api/hosts/{id}/pair` | POST another host's PIN to pair this agent with it |
| `/api/alerts` | alert rules, active alerts and delivery counts (never a token or push key) |
| `/api/alerts/test` | POST to send a test notification to every target |
| `/api/alerts/push/subscribe` | POST (or `/unsubscribe`) to turn browser notifications on or off for this device |

With pairing required, every route except `/`, the dashboard's static files,
`/healthz` and `/api/pair/state` answers `401` to a device that is not paired. Requests from
the host itself to `127.0.0.1` may read without pairing.

The agent answers only host names it knows: IP addresses, `localhost`, `.local` and
`.ts.net` names, the machine's own hostname and the `-mdns-name` label. Any other name gets
`421`, a guard against DNS rebinding. If you reach the agent through another name (a LAN
DNS name, or a domain on a reverse proxy), add it with `-allowed-hosts`.

When bound to a wildcard like `0.0.0.0`, startup logs print likely dashboard URLs
(Tailscale addresses first), skipping virtual/container interfaces.
</details>

<details>
<summary><b>Configuration (flags / env)</b></summary>

Display settings persist with `-settings PATH` (or `SYSMON_SETTINGS`). Refresh interval and
warning thresholds are **host-side** config (flags/env, not touch controls); a `0`/unset
value keeps the saved default.

| Flag / env | Range / default | Meaning |
| --- | --- | --- |
| `-bind` / `SYSMON_BIND` | `0.0.0.0` | HTTP bind address |
| `-port` / `SYSMON_PORT` | `9099` | HTTP listen port |
| `-fast-ms` / `SYSMON_FAST_MS` | min 100, default 200 | fast-lane (CPU/RAM) interval |
| `-slow-ms` / `SYSMON_SLOW_MS` | min 500, default 1500 | slow-lane (power/temps/disk/net/GPU) interval |
| `-refresh-ms` / `SYSMON_REFRESH_MS` | {250,500,1000,2000} | dashboard refresh interval |
| `-cpu-warn` / `-mem-warn` / `-disk-warn` / `-gpu-warn` (`SYSMON_CPU_WARN`, …) | 50–90 | utilization warn thresholds (%) |
| `-temp-warn` / `SYSMON_TEMP_WARN` | 50–90 (°C) | temperature warn threshold |
| `-settings` / `SYSMON_SETTINGS` | path | optional JSON file for persisted settings; pairings live in a `pairing` folder beside it |
| `-pairing` / `SYSMON_PAIRING` | `required` (default), `off` | only paired devices reach data and controls, or every device does |
| `-network-tls` / `SYSMON_NETWORK_TLS` | `auto` (default), `on`, `off` | HTTPS for other devices on the same port; `auto` is on when pairing is required and the bind is not loopback |
| `-mdns-name` / `SYSMON_MDNS_NAME` | label | a `.local` name other than the hostname's, which the agent then answers for itself and adds to its certificate; for a machine that boots two systems, give both the same name |
| `-allowed-hosts` / `SYSMON_ALLOWED_HOSTS` | `name,*.example.org` | extra host names the agent answers to (`*.x` allows every name below `x`); any name not allowed gets `421` |
| `-pair` / `-pair-list` / `-pair-revoke ID` / `-pair-token NAME` | | show a PIN, list or remove paired devices, or make a script token, for the agent using the same `-settings`, then exit |
| `-latency-target` / `SYSMON_LATENCY_TARGET` | `1.1.1.1:443` | host[:port] whose TCP connect time is the internet latency, measured every 5 s while a dashboard is open; `off` disables it |
| `-docker` / `SYSMON_DOCKER` | bool, off | list Docker containers with state, health, CPU and memory (read-only). Reading the socket needs the `docker` group, which is root-equivalent |
| `-docker-host` / `SYSMON_DOCKER_HOST` | socket or URL | the Engine API (default `/var/run/docker.sock`; Windows needs `tcp://`) |
| `-alert-cpu` / `-alert-memory` / `-alert-cpu-temp` / `-alert-gpu-temp` / `-alert-disk-free` (`SYSMON_ALERT_CPU`, …) | `0` = off | host alert lines: CPU and memory use (%), temperatures (°C), a mount's free space (%) |
| `-alert-update` / `SYSMON_ALERT_UPDATE` | bool, off | alert once when a newer release is available |
| `-alert-hold` / `-alert-release` / `-alert-cooldown` | 15s / 4s / 10m | how long a reading must stay past its line, then back under it, and the least time between two notifications for one alert |
| `-alert-sample-every` / `SYSMON_ALERT_SAMPLE_EVERY` | 5s–5m, default 15s | with nobody watching, how often temperatures, disks and GPUs are sampled for alerts |
| `-ntfy-url` / `-ntfy-token-file` (`SYSMON_NTFY_URL`, `SYSMON_NTFY_TOKEN`) | URL | send alerts to an ntfy topic |
| `-alert-webhook-url` / `-alert-webhook-token-file` (`SYSMON_ALERT_WEBHOOK_URL`, `SYSMON_ALERT_WEBHOOK_TOKEN`) | URL | POST alerts as JSON, with an optional bearer token |
| `-web-push` / `-web-push-subject` (`SYSMON_WEB_PUSH`, `SYSMON_WEB_PUSH_SUBJECT`) | bool, off | let paired dashboards turn on browser notifications ("Notify this device" on the status page) |
| `-alerts-config` / `SYSMON_ALERTS_CONFIG` | path | rules and targets as JSON (default: `alerts.json` beside `-settings`, read when present); flags override the file |
| `-claude-config-dir` / `SYSMON_CLAUDE_CONFIG_DIR` | path | Claude Code config dir for the AI usage page (default `$CLAUDE_CONFIG_DIR`, then `$HOME/.claude`; missing = Claude section hidden) |
| `-claude-quota-poll` / `SYSMON_CLAUDE_QUOTA_POLL` | bool, off | also poll `api.anthropic.com` for quota instead of only reading local files |
| `-codex-config-dir` / `SYSMON_CODEX_CONFIG_DIR` | path | Codex config dir for the AI usage page (default `$CODEX_HOME`, then `$HOME/.codex`; missing = Codex section hidden) |
| `-codex-quota-poll` / `SYSMON_CODEX_QUOTA_POLL` | bool, off | refresh Codex quota every 5 min through the installed Codex CLI |
| `-codex-binary` / `SYSMON_CODEX_BINARY` | path | Codex CLI used by the poll (default: `codex` on `PATH`) |
| `-gemini-config-dir` / `SYSMON_GEMINI_CONFIG_DIR` | path | Gemini CLI config dir (default `$GEMINI_CLI_HOME/.gemini`, then `$HOME/.gemini`, then a `.gemini` beside the Claude or Codex dir) |
| `-gemini-quota-poll` / `SYSMON_GEMINI_QUOTA_POLL` | bool, off | enable Google Cloud Code Assist quota polling |
| `-gemini-project` / `SYSMON_GEMINI_PROJECT` | string | optional Google Cloud project ID for quota polling |
| `-peers` / `SYSMON_PEERS` | `[name=]URL,…` | other agents to list in the host picker |
| `-peer-discovery` / `SYSMON_PEER_DISCOVERY` | bool, on | find agents on the tailnet when the host list is opened |
| `-no-update-check` / `SYSMON_UPDATE_CHECK=0` | off | turn off the update check and self-update |
| `-tls` / `SYSMON_TLS` | bool | serve TLS to every client with `-cert`/`-key` (`SYSMON_CERT`/`SYSMON_KEY`), this machine included |
| `-self-check` / `-wait-health` / `-wait-ready` | bool | run in-process checks, or wait for a running agent's health or readiness, then exit |
| `-version` | | print the version and exit |
| `SYSMON_LHM_DAEMON` (Windows) | on | `0` uses the one-shot LibreHardwareMonitor bridge: slower, and no drive temperatures |
| `SYSMON_LHM_STORAGE_MS` (Windows) | 15000 | how often each drive's temperature is refreshed; `0` turns drive temperatures off |

Invalid persisted settings are backed up with a `.bad-...` suffix and the agent starts with
defaults so the monitor still comes up.
</details>

<details>
<summary><b>Deploy as a service (Linux systemd / Windows service)</b></summary>

**Linux.** Two units ship under `deploy/`:

- [`deploy/sysmon-agent.user.service`](deploy/sysmon-agent.user.service) (recommended for
  desktops) runs under your per-user systemd manager so the **host controls** (mic/media/
  speaker/lock) can reach PipeWire/PulseAudio, `playerctl`, and `loginctl lock-session`.
- [`deploy/sysmon-agent.service`](deploy/sysmon-agent.service) runs as a system service for
  headless hosts.

```bash
./build.sh
sudo install -m0755 sysmon-agent /usr/local/bin/sysmon-agent
# user unit:
install -m0644 deploy/sysmon-agent.user.service ~/.config/systemd/user/sysmon-agent.service
systemctl --user enable --now sysmon-agent.service
sudo loginctl enable-linger "$USER"
sysmon-agent -pair -settings ~/.local/state/sysmon-agent/settings.json   # a PIN for the first device
```

Both units bind `127.0.0.1` for Tailscale Serve or a reverse proxy. For a system unit, run
`-pair` as the unit's `User=` (`sudo -u YOUR_USERNAME sysmon-agent -pair -settings
/var/lib/sysmon-agent/settings.json`): a PIN written by root is unreadable to the agent.

[`run-linux.sh`](run-linux.sh) rebuilds, reinstalls to `/usr/local/bin`, and restarts the
right unit.

<a id="updating-on-linux"></a>**Updating on Linux.** The agent runs unprivileged and its
binary belongs to root, so root installs updates:

```bash
sudo sysmon-agent -update                          # now: the latest release, verified
sudo sysmon-agent -update-setup -update-user USER  # once: the dashboard's Update button
```

`-update` downloads `sysmon-agent-linux-<arch>`, checks it against the release's
`SHA256SUMS.txt` and against its own `-version`, stops the systemd units running
`/usr/local/bin/sysmon-agent` (system and user units), swaps the binary, starts them again,
and puts the old binary back if a unit does not stay up. `-update-setup` makes a request
folder the agent's account (`USER`) can write and installs `sysmon-agent-update.path`, which
runs `-update` as root when the dashboard asks. The request carries nothing the updater
trusts: it fetches and verifies the release itself. Before setup the update banner shows the
`sudo` command instead of a button. `-update-setup` prints how to undo it. Don't add `ProtectSystem`/`PrivateDevices`/`ProtectKernelModules` — they break
the `/proc`, sysfs, hwmon, and RAPL reads.

**CPU package power (recommended).** The kernel ships the RAPL `energy_uj` counter as
`0400` root-only, and both units run the agent unprivileged with `NoNewPrivileges=true`, so
without this rule CPU power reports "present but not readable". The rule makes the counter
world-readable (power readings are low-sensitivity) and is a no-op on hosts without RAPL:

```bash
sudo install -m0644 scripts/udev/99-powercap-rapl.rules /etc/udev/rules.d/
sudo udevadm trigger --subsystem-match=powercap
```

It matches udev's `change` action as well as `add`, so the trigger applies it immediately,
with no reboot or agent restart.

**Camera button (optional).** Both units run the agent as a regular user, and Linux camera
control writes each USB video interface's `authorized` file plus `/sys/bus/usb/drivers_probe`,
which are root-only by default. A udev rule and a tmpfiles entry hand them to a
`sysmon-camera` group:

```bash
sudo groupadd -r sysmon-camera && sudo usermod -aG sysmon-camera "$USER"
sudo install -m0644 scripts/udev/70-sysmon-camera.rules /etc/udev/rules.d/
sudo install -m0644 scripts/tmpfiles/sysmon-camera.conf /etc/tmpfiles.d/
sudo systemd-tmpfiles --create /etc/tmpfiles.d/sysmon-camera.conf
sudo udevadm trigger --subsystem-match=usb --action=change
```

Log out and back in (or reboot) so the user manager picks up the group. Until then, Camera
reports that control requires root or the `sysmon-camera` group.

**Windows.** `install-windows.ps1` registers a native `SysmonAgent` service (pure stdlib SCM
integration — the same binary is both console app and service). From an elevated PowerShell:

```powershell
.\install-windows.ps1 -Action Install
.\install-windows.ps1 -Action Install -TempWarn 85   # AMD: Tctl idles hot, 70 C warns constantly
.\install-windows.ps1 -Action Install -TailscaleServe  # also publish https://<machine>.<tailnet>.ts.net:9443
.\install-windows.ps1 -Action Pair        # a new pairing PIN (also: Pair a device in Start)
.\install-windows.ps1 -Action Install -Pairing off  # open to every device, as before pairing
.\install-windows.ps1 -Action Install -LanSubnet 192.168.1.0/24  # LAN access on a Public network
.\install-windows.ps1 -Action Status      # checks /readyz, reports settings, pairing, AI usage sources, Serve
.\install-windows.ps1 -Action Update      # download + verify + swap + rollback
.\install-windows.ps1 -Action Uninstall
```

The firewall rule the installer adds covers Domain and Private networks only. Windows puts
every new network in Public (a new Wi-Fi network, or the first time you plug in a cable),
and other devices on that LAN then time out while the dashboard still opens on the PC
itself. Install and Status warn when this happens and print the subnet to use.
`-LanSubnet` adds a second rule that opens the port on Public networks to that subnet only.
Later installs keep it, `-LanSubnet ''` removes it, and Uninstall removes both rules. The
alternative is to mark the network Private in Windows Settings, which also opens every
other Private-only rule on the PC.

The service runs as **LocalSystem**, which is why it can load the LibreHardwareMonitor
kernel driver every boot. Don't run it interactively under an unprivileged account for
production, or CPU power and board temps degrade.

**Updating.** Three paths, in order of convenience:

1. **In-dashboard.** The agent checks for a newer release once at startup and every 24 h,
   and again when you tap the status strip (at most one GitHub call a minute; the strip
   says `Up to date` or `Update X.Y.Z available`). The dashboard opens an update notice
   automatically when it finds a newer release. Tap **Update** to download the new
   binary, **SHA-256 verifies it against the release's `SHA256SUMS.txt`**, then hands it to
   a detached helper that stops the service, swaps the binary, restarts, polls `/readyz`,
   and **rolls back to the previous binary if the new one fails readiness**. The dashboard
   reloads itself once the new build is up. No SmartScreen prompt — that only fires on an
   interactive double-click, not when the service replaces its own binary.
2. **`-Action Update`** — the same download/verify/swap/rollback driven entirely from the
   script, with no in-app network calls. Good for a weekly elevated Scheduled Task:
   ```powershell
   .\install-windows.ps1 -Action Update -DryRun                 # report only
   .\install-windows.ps1 -Action Update -Force                  # reapply same version
   .\install-windows.ps1 -Action Update -UpdateVersion v1.2.3   # pin or downgrade
   ```
3. **Re-run the installer.** `SysmonAgent-Setup-<ver>.exe` stops the running service and
   waits for it to release the binary before overwriting, so upgrading in place works
   without uninstalling first.

Coming from a release before pairing, see
[Upgrading from a release before pairing](#upgrading-from-a-release-before-pairing).

Self-update from the dashboard works on the **LocalSystem Windows service** and on Linux
after `-update-setup` (below). A console run refuses it (HTTP 501). Every release **must**
publish `SHA256SUMS.txt`: it is what authenticates the download before a SYSTEM or root
process executes it, and every engine refuses to update without it.

Releases from 0.2.9 on also carry signed build provenance for every asset (GitHub artifact
attestations): `gh attestation verify <file> -R vantuan5644/sysmon-agent` confirms the file
was built by this repository's release workflow from the tagged commit, not uploaded by hand.

**Turning the check off.** It is on by default. Toggle `update_check_enabled` via
`POST /api/settings`, or hard-disable it host-side with `-no-update-check` /
`SYSMON_UPDATE_CHECK=0` (flag/env wins over the setting). Disabled means no update calls at
all. Token history on the AI usage page uses local files. Claude, Codex and Gemini
quota polling each require a separate opt-in.
Inside your own network it also asks other agents for their status when a dashboard opens
the host list (see [Watch several hosts](#watch-several-hosts); `-peer-discovery=false`
turns that off).
</details>

<details>
<summary><b>Metrics &amp; API</b></summary>

`GET /api/metrics` returns hostname/OS/arch/timestamp plus:

- **CPU** load overall and per core; package power (W) with core/SoC rails where exposed; the
  average and fastest-core clock, the highest clock observed since start, and the rated and
  base clocks; and the CPU temperature with the name of the sensor it came from.
- **GPU** usage/VRAM/temp/power (NVIDIA via `nvidia-smi`; AMD/Intel via DRM sysfs on Linux),
  plus the NVIDIA hotspot where it can be read (see below).
- **RAM** used/total/% and swap; **disks** per mounted local filesystem; **storage** per
  physical drive (model, size, capacity, temperature); **network** RX/TX per interface, the
  active uplink (Wi-Fi SSID, band and channel, or Ethernet link speed), TCP connect latency,
  packet loss and Tailscale state.
- **Processes**: the busiest apps and processes by CPU, RAM, GPU memory and disk I/O.
- **Device activity**: whether the microphone and camera are in use, and the mic, speaker and
  camera state, for the control row.
- **Temperatures** from Linux hwmon/thermal or Windows ACPI/LibreHardwareMonitor, and **PSU**
  total output power when a USB-linked smart PSU is present (Windows LHM bridge).

Unavailable sensors come back as `available: false` with an error string instead of failing
the request; `collection_errors` rolls them up into compact `name: reason` summaries.

A **resident sampler** keeps one warm snapshot refreshed by a fast lane (CPU/RAM, ~5 Hz) and
a slow lane (power/temps/disk/net/GPU, ~0.7 Hz), so `/api/metrics` reads memory instead of
spawning a collection per request. Concurrent requests share one in-flight collection, and
`/api/stream` pushes fresh snapshots over SSE with a keepalive every 15 s.

`GET /api/osd` serves a small cached payload (CPU usage and package temperature, GPU usage
and temperature) for an on-screen display such as a game-streaming overlay, without waking
the full dashboard collector. On Windows an independent one-second loop asks the resident
LibreHardwareMonitor bridge for CPU/GPU sensors only, and only while an OSD client is
active; hardware readings older than 3.5 s are suppressed. Other platforms currently serve
CPU usage there and report the hardware fields unavailable.
</details>

<details>
<summary><b>Host controls &amp; capture activity</b></summary>

Mic, Camera, Media, Speaker, and Lock stay above every dashboard page. Capture buttons show
a compact `On · Idle` summary: control state first, usage second. For Mic, On means unmuted
and Off means muted; Camera uses On/Off/Mix for supported local devices. A green border means
On, independently of usage. **Busy** means capture use was detected and gets amber text and an
animated indicator; **Idle** means no use was detected within the available coverage; a dash
means unknown. Paused, disconnected, or observations older than ten seconds show unknown usage
without animation, and reduced-motion preferences keep indicators static.

Mute state comes from the host with each activity observation: Mic covers every active
microphone (Mix when only some are muted), Speaker the default playback device, so a mute made
in another app or with a keyboard key shows within about two seconds. While a Mic, Camera or
Speaker toggle is in flight, its state reads `…` and the button takes no further taps; once the
host confirms, the button shows the new state, and readings taken before the toggle cannot
revert it. A muted microphone can still have an open capture session: mute silences audio
without closing the app's session. The animated bars
show that capture is in use; they carry no sound-level information.

**Camera** toggles supported local devices: Windows Camera-class devices and older USB video
devices, or Linux USB video interfaces. Windows needs Administrator or LocalSystem (the
installed service runs as LocalSystem); Linux needs root or the `sysmon-camera` group set up
in the deploy section above. Many virtual and network cameras are outside this control's
coverage, and disabling a camera can interrupt an ongoing call or camera-based sign-in.
Device failures and partial results are shown explicitly, and cameras that were already
disabled are left alone.

Camera control requires a persistent `-settings` path. Before changing devices the agent saves
recovery records at `<settings-path>.cameras.json`; the next Camera action restores only the
recorded devices, including after an agent restart. Missing devices keep their entries until
reconnected, so do not delete that file while cameras need restoring. On Linux only the video
interfaces are disabled, which keeps the microphone of a combined USB webcam working.

Activity is collected in the background, at most once every two seconds. Windows uses Core
Audio capture sessions plus best-effort microphone and camera privacy records from loaded user
profiles. Linux uses `pw-dump`, or PulseAudio recording streams via `pactl`, supplemented by
ALSA capture state and V4L2 device holders; a system service may not see the desktop session,
in which case usage stays unknown. A V4L2 handle means the device is open, which need not mean
frames are streaming. Treat the indicators as an activity aid; they cannot promise that every
capture path was inspected.

Mute state is read from Core Audio endpoint mute on Windows. On Linux, Mic reads every
non-monitor source from `pactl --format=json list sources`, and Speaker reads the default sink
through `wpctl` (or `pactl`), the same targets the toggles change; without `pactl`, Mic falls
back to the default source. A toggle triggers a fresh observation at once.
</details>

<details>
<summary><b>AI usage page (Claude Code, Codex, and Gemini CLI)</b></summary>

The AI page shows one column per configured provider, side by side: the fullest quota
window as a large percentage, a bar per window, the next reset and the data's age. Below
them (beside them on a landscape phone) one stacked chart shows every provider's tokens
for the last seven days on one scale; tap a day for its breakdown. The page header shows
today's tokens. A window at 0% with no reset time, such as an unused Gemini model bucket,
is left out.

```bash
./sysmon-agent -claude-config-dir ~/.claude -codex-config-dir ~/.codex -gemini-config-dir ~/.gemini
```

Claude defaults to `$CLAUDE_CONFIG_DIR` then `$HOME/.claude`. Codex defaults to
`$CODEX_HOME` then `$HOME/.codex`. Gemini CLI defaults to `$GEMINI_CLI_HOME/.gemini`,
then `$HOME/.gemini`, then a `.gemini` beside the Claude or Codex directory. On
Windows, the installer defaults to the installing user's profile. A LocalSystem
service needs that profile's config paths passed to it.

**The token chart** reads local files. Claude totals come from usage records in
`projects/**/*.jsonl`, Codex totals from `sessions/**/*.jsonl`, and Gemini CLI
totals from token summaries in `tmp/*/chats/`. Each column covers one local calendar day;
today's is hatched while it is still filling.

**Claude quota.** By default the agent makes *no network calls for this at
all* — it reads two files Claude Code and its quota widget already maintain, `quota.json`
and `widgets/quota-live-cache.json`, and merges them: freshest source wins per window, and
rows only the API knows about (per-model weeklies, credits) are carried over labelled with
their own age rather than dropped. Files-first is deliberate — the usage endpoint
rate-limits hard, so a second poller would just fight whatever else is already polling.

`-claude-quota-poll` opts a host with no such widget into polling
`api.anthropic.com/api/oauth/usage` directly, every 5 minutes (backing off to 15 after a
rate-limit). The OAuth token Claude Code already stores is read per poll, sent only to
`api.anthropic.com`, and is never logged, persisted, or included in any response the agent
serves.

On the installed Windows service, pass `-ClaudeQuotaPoll` to `install-windows.ps1`
rather than hand-editing the service command line: `Get-BinaryPath` rebuilds that line
from the parameters on every install, so a manual edit is dropped by the next one.
Polling is what lets the page stay fresh with no Claude Code session open and no desktop
widget running — bounded by the OAuth token’s lifetime, since only Claude Code itself
refreshes it. Run one poller per account: the agent or the desktop widget, not both.

**Codex quota.** By default the quota windows come from the newest rate-limit event Codex
wrote to its session files, so they move only when Codex runs on this host. For current
numbers between conversations, add `-codex-quota-poll`: at startup and every five minutes
the agent starts a hidden, temporary `codex app-server --stdio` and calls
`account/rateLimits/read`. No conversation or model turn is started; Codex itself handles
authentication and the outbound request, using the configured directory as `CODEX_HOME`, and
the agent never parses, logs, or serves Codex credentials. Each lookup has a 20-second
timeout, and a failure keeps the last quota with an error and its real age. On the Windows
service use `install-windows.ps1 -CodexQuotaPoll` (optionally
`-CodexBinary C:\path\to\codex.exe`): the installer saves the CLI's absolute path, because
LocalSystem does not share your `PATH`.

**Gemini CLI quota.** Use `-gemini-quota-poll` for live Pro, Flash, and Flash Lite
quota from Google Cloud Code Assist. Each poll uses the existing Gemini CLI access
token in `oauth_creds.json`. Configure a project with `-gemini-project` if needed.
On Windows, run the installer script with `-GeminiConfigDir` and optionally
`-GeminiQuotaPoll` and `-GeminiProject` to configure the service.
</details>

<details>
<summary><b>NVIDIA GPU hotspot temperature</b></summary>

The GPU card adds `Hotspot NN°C` to its detail line when the hotspot sensor can be read
(`gpu.devices[].hotspot_temperature_celsius` in `/api/metrics`). The span is coloured at the
GPU overheat guard's warn and critical lines (below), which are what raise the alarms.

**Windows** needs nothing extra: the LibreHardwareMonitor bridge already reads `GPU Hot Spot`,
and on cards with GDDR6X or GDDR7 memory `GPU Memory Junction`, which the GPU card shows as
VRAM after the hotspot (`vram_temperature_celsius`) and the GPU guard judges. When two GPUs
share a model name the readings stay unavailable, rather than risk showing them on the wrong
card.

**Linux** has no supported interface for it (`nvidia-smi` does not report it), so an optional
root helper reads it from a GPU register through a read-only `/dev/mem` mapping. Supported:
**RTX 3090** (`10de:2204`) and **RTX 4090** (`10de:2684`). The helper never writes to the GPU
and opens no socket; it publishes `/run/sysmon-gpu-hotspot/readings.json` every two seconds,
and the agent stays unprivileged and ignores readings older than six seconds. NVIDIA does not
document the register (the offset and decoding follow
[gddr6-core-junction-vram-temps](https://github.com/ThomasBaruzier/gddr6-core-junction-vram-temps/blob/6d8c5ecf633a8658d205fb2c24531bf87164912f/src/sensor.c)),
so compare the number against another tool before relying on it. The same helper reads the
GDDR6X memory junction too (`vram_celsius`), which `nvidia-smi` reports as N/A on GeForce
cards; the GPU card shows it as VRAM after the hotspot, and the GPU guard judges it.

```bash
go build -trimpath -o sysmon-gpu-hotspot ./cmd/gpu-hotspot
./install-gpu-hotspot.sh                  # dry-run: supported GPU? lockdown? iomem=?
sudo ./install-gpu-hotspot.sh --apply     # installs deploy/sysmon-gpu-hotspot.service, starts it
cat /run/sysmon-gpu-hotspot/readings.json
sudo ./install-gpu-hotspot.sh --uninstall --apply
```

Two kernel settings can stand in the way, and the dry-run reports both:

- Kernels built with `CONFIG_IO_STRICT_DEVMEM` refuse `/dev/mem` reads of memory the nvidia
  driver has claimed unless `iomem=relaxed` is on the kernel command line. That widens
  `/dev/mem` access system-wide, so it is opt-in: `--enable-register-access` adds it on
  Limine (backing up `/etc/default/limine` first); for GRUB, systemd-boot and others the
  script prints the change to make by hand. Either way, reboot to activate it.
- Kernel lockdown, usually turned on by Secure Boot, blocks `/dev/mem` outright. The script
  warns about it and leaves it alone.
</details>

<details>
<summary><b>GPU overheat guard (NVIDIA)</b></summary>

The agent checks the NVIDIA hotspot every 2 seconds, whether or not a dashboard is open, and
publishes the result as `gpu_guard` in `/api/metrics`.

| Level | When (defaults) | What happens |
|---|---|---|
| warn | hotspot at 90 °C or more for 3 samples | alerts chip on every dashboard page, hotspot coloured, desktop notification |
| warn | hotspot 20 °C or more above the core for 60 s at 150 W or more | the same, as "poor thermal contact?" |
| critical | hotspot at 95 °C or more for 3 samples | full-screen alarm on the dashboard, alarm on the host, the action below |
| warn | memory junction (VRAM) at 100 °C or more (Windows; Linux with the hotspot helper) | as for the hotspot |
| critical | memory junction at 106 °C or more | as for the hotspot, before the card's own memory throttling at about 110 °C |

A large hotspot-to-core gap under load usually means the thermal paste has pumped out or the
cooler has lost contact; a healthy RTX 4090 runs about 10 °C apart. Without a hotspot reading the
guard judges the core temperature instead, with warn at 83 °C and critical at 88 °C, and says
so in the issues panel.

`-gpu-guard` picks what it does:

- `warn` (the default): alarms only. The log shows what `act` would have done.
- `act`: the alarms, then at critical the power limit drops to the card's minimum, and if it is
  still critical 10 seconds later every process using the GPU is ended, again every 10 seconds
  while it stays critical. The desktop, terminals, sysmon and streaming hosts (Sunshine,
  Apollo) are spared; add names with `-gpu-guard-spare`. The previous limit, including one you
  set yourself, comes back after 5 minutes below 80 °C.
- `off`.

Tune the lines with `-gpu-hotspot-warn` (70-105), `-gpu-hotspot-crit` (80-110) and
`-gpu-delta-warn` (10-40). The full-screen alarm hides for 60 seconds on a tap and comes back
while the GPU stays critical; it follows the host the dashboard is showing.

**Windows.** The service does all of it as LocalSystem. Pass the settings to the installer,
which rebuilds the service command line on every install:

```powershell
.\install-windows.ps1 -GpuGuard act                       # or warn / off
.\install-windows.ps1 -GpuGuard act -GpuHotspotWarn 88 -GpuHotspotCrit 93 -GpuGuardSpare "obs64"
.\install-windows.ps1 -Action Status                      # prints the guard's line
```

A reinstall without `-GpuGuard` goes back to the default, `warn`. The setup wizard asks for
the mode and the three lines on a page of its own and starts from what the installed service
runs with. Everything else the service runs with stays as it was on a wizard upgrade
(`-KeepServiceArguments`): the port, the settings folder and so the paired devices, and any
flag set earlier with the script, `-GpuGuardSpare` included. A silent install takes them as
switches: `SysmonAgent-Setup.exe /S /GPUGUARD=act /GPUHOTSPOTWARN=88 /GPUHOTSPOTCRIT=93
/GPUDELTAWARN=20`. The hotspot comes from the
LibreHardwareMonitor bridge; with `nvidia-smi` alone the guard runs on the core. The host alarm
is a message box on the console session, which a full-screen exclusive game can hide.

**Linux.** The agent is unprivileged, so it cannot change the power limit or end other users'
processes. A root helper, `sysmon-gpu-guard`, runs the guard and writes
`/run/sysmon-gpu-guard/state.json`; the agent shows that state and raises the notification
(`notify-send`, so it needs the per-user unit). The helper reads the hotspot from
`sysmon-gpu-hotspot` (above) and runs on the core without it.

```bash
GOOS=linux GOARCH=amd64 go build -trimpath -o sysmon-gpu-guard ./cmd/gpu-guard
scripts/install-gpu-guard.sh                            # dry-run: shows what it would do
sudo scripts/install-gpu-guard.sh --mode warn --apply   # or --mode act
cat /run/sysmon-gpu-guard/state.json
sudo scripts/install-gpu-guard.sh --uninstall --apply
```

The mode lives in `/etc/default/sysmon-gpu-guard`, along with the helper's own threshold
settings (`SYSMON_GPU_HOTSPOT_WARN`, `SYSMON_GPU_HOTSPOT_CRIT`, `SYSMON_GPU_DELTA_WARN`,
`SYSMON_GPU_GUARD_SPARE`); the agent's threshold flags do not apply there. If a unit sets your
power cap at boot, name it `nvidia-power-limit.service` or add it to the helper unit's
`After=`, so the guard starts after it and restores that cap.
</details>

<details>
<summary><b>Platform notes</b></summary>

**Linux** — CPU/memory/disk/network from `/proc`; CPU package power from Intel/AMD RAPL
(`/sys/class/powercap`), unavailable on hosts without it and, for a non-root agent, until
`scripts/udev/99-powercap-rapl.rules` is installed (see the deploy section); temperatures from `/sys/class/hwmon`
and `/sys/class/thermal`. NVIDIA needs `nvidia-smi` in `PATH`; AMD via the `amdgpu` DRM
sysfs; Intel iGPU is best-effort. Container/bridge and remote-mount interfaces are skipped.

**Windows** — live CPU/memory/process/network/disk-capacity numbers come from native Win32
APIs, so an open dashboard does not spawn a PowerShell per sample; bounded PowerShell/CIM
queries remain only for slow-changing data (hardware identity, pagefile, physical-disk
discovery) and the ACPI fallback. CPU package power and CPU/board/RAM
temperatures aren't exposed by any native Windows API, so the agent ships an embedded
**LibreHardwareMonitor bridge** (loads `LibreHardwareMonitorLib.dll` directly — no GUI, no
WMI). Install it **machine-wide** plus **PowerShell 7+** once, elevated:

```powershell
choco install librehardwaremonitor -y                # machine-wide (recommended)
winget install --scope machine Microsoft.PowerShell  # pwsh — required for the bridge
```

LibreHardwareMonitor 0.9.5 and later read the CPU through the separate
[**PawnIO**](https://github.com/namazso/PawnIO.Setup) driver, which the LibreHardwareMonitor
download does not include. Without it CPU package power, the CPU temperature and the board's
sensors stay unavailable while GPU and PSU readings work. Install PawnIO once, then restart
the service.

A per-user install lands in a profile the LocalSystem service can't read, so those sensors
silently go unavailable. The same bridge also reports PSU output power for USB-linked smart
PSUs (Corsair HXi/RMi, NZXT, Seasonic, …).

**USB-attached drives** — an NVMe or SATA drive in a USB enclosure usually reports no
temperature on either OS, because a generic SMART query does not pass through the USB
bridge chip. The storage panel says so (`USB enclosure: bridge does not expose live SMART
temperature`) instead of reporting a broken sensor.
</details>

<details>
<summary><b>Build the Windows installer</b></summary>

The `dist/` flow turns the source into a double-clickable installer, cross-compilable from
Linux/macOS/Windows (no wine):

```bash
./dist/build-installer.sh 1.0.0     # -> dist/out/SysmonAgent-Setup-1.0.0.exe (~3 MB)
./dist/build-windows.sh   1.0.0     # just the standalone exe, no installer
```

It cross-compiles a stripped, version-stamped exe with an embedded icon, then wraps it in an
NSIS Modern-UI wizard that runs the existing `install-windows.ps1` (service + firewall +
recovery + `/readyz` readiness check) and registers a clean uninstaller. Needs **Go 1.22+** and
**NSIS** (`makensis`; `apt install nsis` / `brew install nsis` / AUR `nsis`); ImageMagick is
optional for icon regeneration. For public distribution, sign the exe + installer to avoid
the SmartScreen warning.
</details>

<details>
<summary><b>Verify &amp; test</b></summary>

```bash
go test ./...                  # unit tests
go run . -self-check           # in-process HTTP checks, no socket
./verify-no-listen.sh          # gofmt + tests + vet + self-check + cross-compile + JS verifiers
./verify.sh                    # real-host smoke: build, start on :19099, check API/PWA/settings, stop
./verify-deployed.sh           # checks an already-running service + published device URL
```

`verify-deployed.sh` waits for a fresh real Home-Screen status-strip tap, proving the
installed PWA path works. Windows equivalents: `verify-windows.ps1`,
`verify-deployed-windows.ps1`.
</details>

---

## Requirements

Full host-side dependency matrix (Go, per-platform runtime tools, optional PowerShell /
LibreHardwareMonitor / Node) is in [REQUIREMENTS.md](REQUIREMENTS.md).

## License

[Creative Commons Attribution-NonCommercial 4.0 (CC-BY-NC 4.0)](LICENSE) — free to use,
share, and adapt for **non-commercial** purposes with credit. Commercial use requires a
separate license from the maintainer.
