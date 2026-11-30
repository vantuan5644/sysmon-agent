package main

import (
	"context"
	"embed"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/signal"
	"strconv"
	"syscall"
	"time"
)

//go:embed static/*
var staticFS embed.FS

func main() {
	defaultBind := envString("SYSMON_BIND", "0.0.0.0")
	defaultPort := envInt("SYSMON_PORT", 9099)

	bind := flag.String("bind", defaultBind, "HTTP bind address")
	port := flag.Int("port", defaultPort, "HTTP listen port")
	tlsEnabled := flag.Bool("tls", envBool("SYSMON_TLS", false), "enable direct TLS")
	certFile := flag.String("cert", envString("SYSMON_CERT", ""), "TLS certificate file path")
	keyFile := flag.String("key", envString("SYSMON_KEY", ""), "TLS private key file path")
	settingsPath := flag.String("settings", envString("SYSMON_SETTINGS", ""), "optional JSON file for persisted dashboard settings")
	fastMS := flag.Int("fast-ms", envInt("SYSMON_FAST_MS", 0), "resident sampler fast-lane interval in ms for CPU/RAM (min 100); 0 uses the default 200ms")
	slowMS := flag.Int("slow-ms", envInt("SYSMON_SLOW_MS", 0), "resident sampler slow-lane interval in ms for power/temps/disk/net/GPU (min 500); 0 uses the default 1500ms")
	refreshMS := flag.Int("refresh-ms", envInt("SYSMON_REFRESH_MS", 0), "dashboard refresh interval in ms (250, 500, 1000, or 2000); 0 keeps the saved/default value")
	cpuWarn := flag.Int("cpu-warn", envInt("SYSMON_CPU_WARN", 0), "CPU utilization warn threshold percent (50-90); 0 keeps the saved/default value")
	memWarn := flag.Int("mem-warn", envInt("SYSMON_MEM_WARN", 0), "memory utilization warn threshold percent (50-90); 0 keeps the saved/default value")
	diskWarn := flag.Int("disk-warn", envInt("SYSMON_DISK_WARN", 0), "disk utilization warn threshold percent (50-90); 0 keeps the saved/default value")
	gpuWarn := flag.Int("gpu-warn", envInt("SYSMON_GPU_WARN", 0), "GPU utilization warn threshold percent (50-90); 0 keeps the saved/default value")
	tempWarn := flag.Int("temp-warn", envInt("SYSMON_TEMP_WARN", 0), "temperature warn threshold in Celsius (50-90); 0 keeps the saved/default value")
	selfCheck := flag.Bool("self-check", envBool("SYSMON_SELF_CHECK", false), "run in-process endpoint checks and exit")
	waitHealth := flag.Bool("wait-health", envBool("SYSMON_WAIT_HEALTH", false), "wait until the configured /healthz endpoint responds and exit")
	waitHealthTimeout := flag.Duration("wait-health-timeout", envDuration("SYSMON_WAIT_HEALTH_TIMEOUT", 10*time.Second), "maximum time to wait with -wait-health")
	waitReady := flag.Bool("wait-ready", envBool("SYSMON_WAIT_READY", false), "wait until the configured /readyz endpoint responds and exit")
	waitReadyTimeout := flag.Duration("wait-ready-timeout", envDuration("SYSMON_WAIT_READY_TIMEOUT", 15*time.Second), "maximum time to wait with -wait-ready")
	controlEmit := flag.String("control-emit", "", "internal: emit one host input (media_play_pause|lock_screen) in the current session, then exit")
	applyUpdate := flag.String("apply-update", "", "internal: detached helper that swaps in a verified update binary, then restarts the service (Windows-only)")
	noUpdateCheck := flag.Bool("no-update-check", false, "disable the periodic update check and the in-dashboard self-update")
	rootUpdate := flag.Bool("update", false, "Linux, as root: install the latest release over this binary when it is newer (verified against SHA256SUMS.txt), restart the services running it, and exit")
	updateSetup := flag.Bool("update-setup", false, "Linux, as root: let the dashboard's Update button install releases here, by installing the root updater units, and exit")
	updateUser := flag.String("update-user", "", "with -update-setup: the account the agent runs as (default: the account running this binary's services)")
	// Claude quota page. The config dir defaults to $CLAUDE_CONFIG_DIR then
	// $HOME/.claude; a path that does not exist turns the feature (and the
	// dashboard page) off. Note the LocalSystem trap: the Windows service's
	// $HOME is the systemprofile dir, so an installed service needs the
	// explicit flag (install-windows.ps1 passes it). Live polling of
	// api.anthropic.com is opt-in; by default the agent only reads the local
	// quota files the claude-quota-monitor skill maintains.
	claudeConfigDir := flag.String("claude-config-dir", envString("SYSMON_CLAUDE_CONFIG_DIR", ""), "Claude Code config directory holding quota.json (defaults to $CLAUDE_CONFIG_DIR then $HOME/.claude; missing = quota page hidden)")
	claudeQuotaPoll := flag.Bool("claude-quota-poll", envBool("SYSMON_CLAUDE_QUOTA_POLL", false), "poll api.anthropic.com/api/oauth/usage for Claude quota instead of only reading the local quota files (5-minute cadence)")
	codexConfigDir := flag.String("codex-config-dir", envString("SYSMON_CODEX_CONFIG_DIR", ""), "Codex config directory holding local sessions (defaults to $CODEX_HOME then $HOME/.codex; missing = Codex usage hidden)")
	codexQuotaPoll := flag.Bool("codex-quota-poll", envBool("SYSMON_CODEX_QUOTA_POLL", false), "poll Codex account quota through the installed CLI every 5 minutes")
	codexBinary := flag.String("codex-binary", envString("SYSMON_CODEX_BINARY", ""), "Codex CLI executable for quota polling (default: codex on PATH)")
	geminiConfigDir := flag.String("gemini-config-dir", envString("SYSMON_GEMINI_CONFIG_DIR", ""), "Gemini CLI config directory holding local sessions and oauth_creds.json (defaults to $GEMINI_CLI_HOME/.gemini then $HOME/.gemini; missing = Gemini usage hidden)")
	geminiQuotaPoll := flag.Bool("gemini-quota-poll", envBool("SYSMON_GEMINI_QUOTA_POLL", false), "poll Google Cloud Code Assist retrieveUserQuota for Gemini CLI quota every 5 minutes")
	geminiProject := flag.String("gemini-project", envString("SYSMON_GEMINI_PROJECT", ""), "optional Google Cloud project ID for Gemini CLI quota polling (defaults to $GOOGLE_CLOUD_PROJECT or loadCodeAssist discovery)")
	// Host switching: the dashboard can view other agents through this one.
	// -peers pins hosts explicitly; discovery asks online tailnet machines for
	// an agent's /api/status, only when a dashboard asks for the host list.
	peerList := flag.String("peers", envString("SYSMON_PEERS", ""), "other agents the dashboard can switch to, comma-separated [name=]URL entries (e.g. minipc=https://minipc.example.ts.net:9443)")
	peerDiscovery := flag.Bool("peer-discovery", envBool("SYSMON_PEER_DISCOVERY", true), "find other agents on the tailnet (tailscale status, then one request each to :9443 and :9099) when a dashboard opens the host list")
	storageExclude := flag.String("storage-exclude", envString("SYSMON_STORAGE_EXCLUDE", ""), "drives to leave out of the storage panel and send nothing to, comma-separated parts of their model as the panel shows it (e.g. \"ZEPHYR USB DISK\")")
	// Docker containers (docker.go): opt-in, GET-only reads of the Engine API.
	dockerEnabled := flag.Bool("docker", envBool("SYSMON_DOCKER", false), "list Docker containers with their CPU, memory and health (read-only: GET requests to the Engine API only; the socket itself is root-equivalent, see docker.go)")
	dockerHost := flag.String("docker-host", envString("SYSMON_DOCKER_HOST", ""), "with -docker: the Engine API, unix:///path, an absolute socket path or tcp://host:port (default /var/run/docker.sock; Docker Desktop's ~/.docker/run/docker.sock on macOS; Windows needs tcp://)")
	// Internet latency (net_latency.go): a timed TCP connect, no ICMP, no exec.
	latencyTarget := flag.String("latency-target", envString("SYSMON_LATENCY_TARGET", DefaultLatencyTarget), "host[:port] whose TCP connect time is the internet latency, probed every 5s while a dashboard is open (port 443 if none); off disables it")
	// GPU overheat guard (gpu_guard.go). warn raises the alarms and logs what
	// act would do; act also lowers the power limit and then ends GPU apps.
	gpuGuardMode := flag.String("gpu-guard", envString("SYSMON_GPU_GUARD", "warn"), "GPU overheat guard: off, warn (alarms only) or act (alarms, then lower the power limit, then end GPU apps)")
	gpuHotspotWarn := flag.Int("gpu-hotspot-warn", envInt("SYSMON_GPU_HOTSPOT_WARN", 0), "GPU hotspot warning in Celsius (70-105); 0 uses 90")
	gpuHotspotCrit := flag.Int("gpu-hotspot-crit", envInt("SYSMON_GPU_HOTSPOT_CRIT", 0), "GPU hotspot critical level in Celsius (80-110), where the guard acts; 0 uses 95")
	gpuDeltaWarn := flag.Int("gpu-delta-warn", envInt("SYSMON_GPU_DELTA_WARN", 0), "warn when the hotspot runs this many Celsius above the GPU core under load (10-40); 0 uses 20")
	gpuGuardSpare := flag.String("gpu-guard-spare", envString("SYSMON_GPU_GUARD_SPARE", ""), "process names the guard never ends, comma-separated, besides the desktop, terminals, sysmon and streaming hosts")
	gpuGuardTestFile := flag.String("gpu-guard-test-file", envString("SYSMON_GPU_GUARD_TEST_FILE", ""), "testing: a JSON file such as {\"hotspot\":96} whose values replace the GPU guard's readings while it exists")
	// Host alerts with push notifications (alerts*.go). Off until a rule or a
	// target is set here or in alerts.json beside -settings.
	alertsConfigFlag := flag.String("alerts-config", envString("SYSMON_ALERTS_CONFIG", ""), "host alert rules and notification targets as JSON (default: alerts.json beside -settings, read when present)")
	alertCPU := flag.Int("alert-cpu", envInt("SYSMON_ALERT_CPU", 0), "alert when CPU use stays at or above this percent (1-100); 0 is off")
	alertMemory := flag.Int("alert-memory", envInt("SYSMON_ALERT_MEMORY", 0), "alert when memory use stays at or above this percent (1-100); 0 is off")
	alertGPUTemp := flag.Int("alert-gpu-temp", envInt("SYSMON_ALERT_GPU_TEMP", 0), "alert when a GPU's hotspot or core temperature stays at or above this Celsius (20-150); 0 is off")
	alertCPUTemp := flag.Int("alert-cpu-temp", envInt("SYSMON_ALERT_CPU_TEMP", 0), "alert when the CPU temperature stays at or above this Celsius (20-150); 0 is off")
	alertDiskFree := flag.Int("alert-disk-free", envInt("SYSMON_ALERT_DISK_FREE", 0), "alert when a mount's free space stays at or below this percent (1-99); 0 is off")
	alertUpdate := flag.Bool("alert-update", envBool("SYSMON_ALERT_UPDATE", false), "alert once when a newer agent release is available (needs the update check)")
	alertHold := flag.Duration("alert-hold", envDuration("SYSMON_ALERT_HOLD", 0), "how long a reading must stay past its line before an alert fires; 0 uses 15s")
	alertRelease := flag.Duration("alert-release", envDuration("SYSMON_ALERT_RELEASE", 0), "how long a reading must stay back under its line before an alert resolves; 0 uses 4s")
	alertCooldown := flag.Duration("alert-cooldown", envDuration("SYSMON_ALERT_COOLDOWN", 0), "the least time between two notifications for the same alert; 0 uses 10m")
	alertSampleEvery := flag.Duration("alert-sample-every", envDuration("SYSMON_ALERT_SAMPLE_EVERY", 0), "with nobody watching, how often temperatures, disks and GPUs are sampled for alerts (5s-5m); 0 uses 15s")
	ntfyURL := flag.String("ntfy-url", envString("SYSMON_NTFY_URL", ""), "send alerts to this ntfy topic URL, such as https://ntfy.sh/<topic>")
	ntfyTokenFile := flag.String("ntfy-token-file", envString("SYSMON_NTFY_TOKEN_FILE", ""), "a file holding the ntfy access token (or set SYSMON_NTFY_TOKEN)")
	alertWebhookURL := flag.String("alert-webhook-url", envString("SYSMON_ALERT_WEBHOOK_URL", ""), "POST alerts as JSON to this URL")
	alertWebhookTokenFile := flag.String("alert-webhook-token-file", envString("SYSMON_ALERT_WEBHOOK_TOKEN_FILE", ""), "a file holding a bearer token for the webhook (or set SYSMON_ALERT_WEBHOOK_TOKEN)")
	webPushFlag := flag.Bool("web-push", envBool("SYSMON_WEB_PUSH", false), "let paired dashboards subscribe to alerts as browser notifications (Web Push)")
	webPushSubject := flag.String("web-push-subject", envString("SYSMON_WEB_PUSH_SUBJECT", ""), "the contact Web Push services see for this agent, a mailto: or https: URL")
	// Device pairing (pairing.go) and HTTPS for network clients (tls_auto.go).
	pairingFlag := flag.String("pairing", envString("SYSMON_PAIRING", pairingModeRequired), "device pairing: required (only paired devices reach data and controls) or off (anyone who reaches the port, as before)")
	networkTLSFlag := flag.String("network-tls", envString("SYSMON_NETWORK_TLS", networkTLSAuto), "HTTPS for network clients on the same port, plain HTTP kept for this machine: auto (on when pairing is required and the bind is not loopback), on, or off")
	mdnsNameFlag := flag.String("mdns-name", envString("SYSMON_MDNS_NAME", ""), "a .local name for this agent other than its hostname's, such as bblwin for bblwin.local: the agent answers mDNS for it, its certificate names it and pairing QR codes open it, so a dual-boot machine can go by one name under both systems")
	allowedHostsFlag := flag.String("allowed-hosts", envString("SYSMON_ALLOWED_HOSTS", ""), "extra host names the agent answers to, comma-separated, \"*.example.org\" for every name below one; IP addresses, localhost, .local and .ts.net names, this machine's hostname and -mdns-name are always allowed, anything else gets 421 (a DNS-rebinding guard)")
	pairOpen := flag.Bool("pair", false, "open a 10-minute pairing window, print its PIN and exit (needs the agent's -settings path)")
	pairURL := flag.String("pair-url", "", "with -pair: the dashboard address its QR code opens, such as https://host.example.ts.net:9443 (default: a private network address of this host)")
	pairQR := flag.Bool("pair-qr", false, "with -pair: draw the QR code even when the output is not a terminal")
	pairToken := flag.String("pair-token", "", "create a bearer token for a script under this name, print it once and exit")
	pairList := flag.Bool("pair-list", false, "list paired devices and exit")
	pairRevoke := flag.String("pair-revoke", "", "revoke the paired device with this id and exit")
	showVersion := flag.Bool("version", false, "print the build version and exit")
	flag.Parse()

	if *showVersion {
		fmt.Println(version)
		return
	}

	// -control-emit is the native injection target for the Windows host-control
	// bridge: the session-0 service launches "sysmon-agent.exe -control-emit <action>"
	// into the active console session via CreateProcessAsUser. A native PE runs
	// reliably across that session boundary (powershell.exe does not), so this is
	// how the media key / lock reach the interactive desktop. It does its one
	// Win32 call and exits before any server/service setup.
	if *controlEmit != "" {
		if err := emitControlInput(*controlEmit); err != nil {
			log.Fatalf("control-emit %q: %v", *controlEmit, err)
		}
		return
	}

	// -apply-update is the detached helper the in-dashboard self-update spawns
	// (see update.go ApplyNow + update_apply_windows.go). It runs *after* the
	// agent process has verified the download and is itself about to be killed
	// when the helper stops the service. It does no network and no verification;
	// the positional args are <verified-exe> <ready-url> [service-name]. The
	// service name is resolved by the agent from the SCM (the release installer
	// and the monorepo script register different names) and passed through here.
	// It exits before any server/service setup so a stuck helper never serves
	// traffic.
	if *applyUpdate != "" {
		args := flag.Args()
		if len(args) < 2 {
			log.Fatalf("apply-update: expected <verified-exe> <ready-url> [service-name] after -apply-update <tag>")
		}
		verifiedExe := args[0]
		readyURL := args[1]
		svcName := ""
		if len(args) > 2 {
			svcName = args[2]
		}
		if err := runApplyUpdate(*applyUpdate, verifiedExe, readyURL, svcName); err != nil {
			log.Fatalf("apply-update %q: %v", *applyUpdate, err)
		}
		log.Printf("apply-update %q ok", *applyUpdate)
		return
	}

	// -update and -update-setup are the Linux root updater (update_linux.go,
	// update_updater.go). Like -apply-update they exit before any server setup.
	if *rootUpdate {
		if err := runRootUpdateCommand(os.Stdout); err != nil {
			fmt.Fprintf(os.Stderr, "sysmon-agent -update: %v\n", err)
			os.Exit(1)
		}
		return
	}
	if *updateSetup {
		if err := runUpdaterSetup(*updateUser, os.Stdout); err != nil {
			fmt.Fprintf(os.Stderr, "sysmon-agent -update-setup: %v\n", err)
			os.Exit(1)
		}
		return
	}

	pairingMode, err := parsePairingMode(*pairingFlag)
	if err != nil {
		log.Fatal(err)
	}
	networkTLSMode, err := parseNetworkTLSMode(*networkTLSFlag)
	if err != nil {
		log.Fatal(err)
	}
	mdnsName, err := parseMDNSNameFlag(*mdnsNameFlag)
	if err != nil {
		log.Fatal(err)
	}
	allowedHosts, err := parseAllowedHosts(*allowedHostsFlag)
	if err != nil {
		log.Fatal(err)
	}
	listen := listenConfig{
		bind:       *bind,
		port:       *port,
		tlsEnabled: *tlsEnabled,
		certFile:   *certFile,
		keyFile:    *keyFile,
		networkTLS: resolveNetworkTLS(networkTLSMode, pairingMode, *tlsEnabled, *bind),
		mdnsName:   mdnsName,
	}
	if cmd := (pairingCommand{open: *pairOpen, token: *pairToken, list: *pairList, revoke: *pairRevoke, link: *pairURL, qr: *pairQR || stdoutIsTerminal()}); cmd.requested() {
		if err := runPairingCommand(cmd, *settingsPath, listen, os.Stdout); err != nil {
			log.Fatalf("pairing: %v", err)
		}
		return
	}
	if *waitHealth {
		if err := waitForConfiguredHealth(listen, *waitHealthTimeout); err != nil {
			log.Fatalf("health check failed: %v", err)
		}
		log.Printf("health check ok: %s", healthCheckURL(listen))
		return
	}
	if *waitReady {
		if err := waitForConfiguredReady(listen, *waitReadyTimeout); err != nil {
			log.Fatalf("readiness check failed: %v", err)
		}
		log.Printf("readiness check ok: %s", readinessCheckURL(listen))
		return
	}

	gpuGuardOpts, err := parseGPUGuardOptions(*gpuGuardMode, *gpuHotspotWarn, *gpuHotspotCrit, *gpuDeltaWarn, *gpuGuardSpare, *gpuGuardTestFile)
	if err != nil {
		log.Fatalf("gpu guard: %v", err)
	}
	alertsCfg, err := loadAlertsConfig(alertFlags{
		ConfigFile:       *alertsConfigFlag,
		SettingsPath:     *settingsPath,
		CPU:              *alertCPU,
		Memory:           *alertMemory,
		GPUTemp:          *alertGPUTemp,
		CPUTemp:          *alertCPUTemp,
		DiskFree:         *alertDiskFree,
		Update:           *alertUpdate,
		Hold:             *alertHold,
		Release:          *alertRelease,
		Cooldown:         *alertCooldown,
		NtfyURL:          *ntfyURL,
		NtfyTokenFile:    *ntfyTokenFile,
		NtfyToken:        os.Getenv("SYSMON_NTFY_TOKEN"),
		WebhookURL:       *alertWebhookURL,
		WebhookTokenFile: *alertWebhookTokenFile,
		WebhookToken:     os.Getenv("SYSMON_ALERT_WEBHOOK_TOKEN"),
		WebPush:          *webPushFlag,
		WebPushSubject:   *webPushSubject,
		SampleEvery:      *alertSampleEvery,
	}, nil)
	if err != nil {
		log.Fatalf("alerts: %v", err)
	}

	latencyProber, err := newLatencyProber(*latencyTarget)
	if err != nil {
		log.Fatalf("latency: %v", err)
	}
	var dockerMon *dockerMonitor
	if *dockerEnabled {
		if dockerMon, err = newDockerMonitor(*dockerHost); err != nil {
			log.Fatalf("docker: %v", err)
		}
	}

	collector := NewSystemCollector()
	if exclude := parseStorageExclusions(*storageExclude); len(exclude) > 0 {
		if excluder, ok := collector.(interface{ ExcludeStorage(storageExclusions) }); ok {
			excluder.ExcludeStorage(exclude)
			log.Printf("storage: leaving out drives whose model contains %q", []string(exclude))
		}
	}
	// The resident sampler keeps a warm in-memory snapshot (fast lane: CPU/RAM;
	// slow lane: everything else) and exposes an SSE stream, so the HTTP layer
	// serves metrics instantly instead of spawning a collection per request. It
	// implements both MetricsCollector and metricsStreamer, so passing it to the
	// handler enables the /api/stream route automatically.
	metricsSampler := newSampler(collector, time.Duration(*fastMS)*time.Millisecond, time.Duration(*slowMS)*time.Millisecond)
	state, err := NewRuntimeState(*settingsPath)
	if err != nil {
		log.Fatalf("settings: %v", err)
	}
	hostAllowlist := newHostAllowlist(osHostnames(), *bind, mdnsName, allowedHosts)
	state.SetHostAllowlist(hostAllowlist)
	peers, err := parsePeerList(*peerList)
	if err != nil {
		log.Fatalf("peers: %v", err)
	}
	if pairingMode == pairingModeRequired {
		// -self-check pairs a device of its own in memory and must not leave
		// one behind in the real folder.
		dir := pairingDirFor(*settingsPath)
		if *selfCheck {
			dir = ""
		} else if dir == "" {
			log.Printf("pairing: required, but without -settings paired devices last only until the agent stops")
		}
		store, err := newPairingStore(dir)
		if err != nil {
			log.Fatalf("pairing: %v", err)
		}
		state.SetPairing(store)
		state.SetPairingLinkFallback(func() (string, string) { return pairingBases(listen, dir) })
	}
	hostUpdate := hostSettingsUpdate(*refreshMS, *cpuWarn, *memWarn, *diskWarn, *gpuWarn, *tempWarn)
	if !hostSettingsUpdateEmpty(hostUpdate) {
		if _, err := state.UpdateSettings(hostUpdate); err != nil {
			log.Fatalf("host settings: %v", err)
		}
	}
	handler, err := newHTTPHandlerWithState(metricsSampler, staticFS, state)
	if err != nil {
		log.Fatalf("static assets: %v", err)
	}
	// The update checker is on by default and gated by both a persisted setting
	// (UpdateCheckEnabled, default true, surfaced in /api/settings) and a
	// hard-off flag/env here. Flag/env off wins: the checker's Enabled() returns
	// false regardless of the setting, and /api/status surfaces the effective
	// state so the dashboard can explain why no checks are happening.
	updateCheckEnabled := envBool("SYSMON_UPDATE_CHECK", true) && !*noUpdateCheck
	updateChecker := newUpdateChecker(UpdateCheckerOptions{
		CurrentVersion: version,
		Enabled:        updateCheckEnabled,
		Logf:           log.Printf,
	})
	state.SetUpdateChecker(updateChecker)
	// The two quota pollers share one state file in the private pairing
	// folder: their schedule and last good reading, never a token. Without
	// -settings, and always under -self-check, it stays in memory.
	quotaStateDir := pairingDirFor(*settingsPath)
	if *selfCheck {
		quotaStateDir = ""
	}
	quotaState, err := newQuotaStateStore(quotaStateDir)
	if err != nil {
		log.Printf("quota state: %v; starting with no saved schedule", err)
	}
	// The quota checker always exists (files-only when polling is off); it
	// resolves the config dir once and serves /api/quota from the local files.
	resolvedClaudeDir := resolveClaudeConfigDir(*claudeConfigDir)
	quotaChecker := newQuotaChecker(QuotaCheckerOptions{
		ConfigDir: resolvedClaudeDir,
		Poll:      *claudeQuotaPoll,
		Logf:      log.Printf,
		State:     quotaState,
	})
	state.SetQuotaChecker(quotaChecker)
	// Token history and default quota come from local transcripts. Optional
	// Codex quota polling runs independently of these file-only scans.
	resolvedCodexDir := resolveCodexConfigDir(*codexConfigDir)
	codexChecker := newCodexUsageCheckerWithOptions(resolvedCodexDir, CodexQuotaPollOptions{
		Enabled: *codexQuotaPoll,
		Binary:  *codexBinary,
		State:   quotaState,
	})
	state.SetCodexUsageChecker(codexChecker)
	geminiChecker := newGeminiUsageCheckerWithOptions(resolveGeminiConfigDir(*geminiConfigDir, resolvedClaudeDir, resolvedCodexDir), GeminiQuotaPollOptions{
		Enabled: *geminiQuotaPoll,
		Project: resolveGeminiProject(*geminiProject),
		Logf:    log.Printf,
		State:   quotaState,
	})
	state.SetGeminiUsageChecker(geminiChecker)
	usageSampler := newTokenUsageSampler(quotaChecker, codexChecker, geminiChecker)
	usageSampler.Refresh(time.Now())
	if *selfCheck {
		// The metrics sampler is intentionally left unstarted here: its Collect() falls
		// back to a direct platform collection when there is no warm snapshot yet,
		// so the in-process checks exercise the real collector without background
		// goroutines. The update checker is likewise left unstarted so -self-check
		// makes no outbound network calls and spawns no goroutines.
		if err := runSelfCheck(handler, state.Pairing()); err != nil {
			log.Fatalf("self-check failed: %v", err)
		}
		log.Println("self-check ok")
		return
	}

	if listen.networkTLS {
		dir := pairingDirFor(*settingsPath)
		if dir == "" {
			log.Printf("network TLS: without -settings the certificate is new on every start, so devices see a new warning each time")
		}
		cert, err := loadNetworkCertificate(*certFile, *keyFile, dir, time.Now(), mdnsCertificateNames(listen)...)
		if err != nil {
			log.Fatalf("network TLS: %v", err)
		}
		listen.networkCert = &cert
	} else if pairingMode == pairingModeRequired && !*tlsEnabled && !isLoopbackBind(*bind) {
		log.Printf("pairing: network clients use plain HTTP (-network-tls off); devices can pair only through an HTTPS proxy such as Tailscale Serve")
	}
	if err := listen.validateServe(); err != nil {
		log.Fatal(err)
	}
	if store := state.Pairing(); store != nil {
		stopPairing := store.Start(log.Printf)
		defer stopPairing()
		// Required only by default: show a PIN on this host's screen once, so an
		// agent upgraded from a release older than pairing, or installed without
		// saying, can be paired at all (pairing_host_pin.go).
		exe, _ := os.Executable()
		go maybeShowHostPIN(hostPINInput{
			Store:       store,
			Dir:         pairingDirFor(*settingsPath),
			FromDefault: pairingRequiredByDefault(),
			Command:     hostPairCommand(exe, *settingsPath),
			Display:     newHostPINDisplay(),
			Logf:        log.Printf,
		})
	}
	// After the dashboard's Update button swapped the binary, Windows'
	// Installed apps would still show the version the installer wrote.
	syncInstalledVersionRecord(log.Printf)

	// Wired after -self-check returns, so the self-check can never reach the
	// tailnet: discovery is demand-driven, but this makes it structural.
	// Tokens from peers that require pairing live in this agent's own pairing
	// folder whatever its own mode, since an agent that is open itself may
	// still view peers that are not.
	peerTokens, err := newPeerTokenStore(pairingDirFor(*settingsPath))
	if err != nil {
		log.Printf("peers: %v; starting with no peer tokens", err)
	}
	state.SetPeerRegistry(newPeerRegistry(peerRegistryOptions{Configured: peers, Discover: *peerDiscovery, Tokens: peerTokens}))

	// Side services start with the sampler and stop with it. Never under
	// -self-check, which returned above, so a check sends no probe and opens
	// no Docker socket.
	if latencyProber != nil {
		metricsSampler.AddService(latencyProber)
		log.Printf("latency: TCP connect to %s while a dashboard is open", latencyProber.target)
	}
	if dockerMon != nil {
		metricsSampler.AddService(dockerMon)
		log.Printf("docker: reading containers from %s (GET only)", firstNonEmpty(dockerMon.configErr, dockerMon.endpoint.String()))
	}
	metricsSampler.Start()
	defer metricsSampler.Stop()

	// The GPU guard starts after the sampler, whose Start enables the LHM
	// daemon it reads through on Windows, and stops before it (defers run in
	// reverse), so it never reads a closed daemon. Never under -self-check.
	if guard := startGPUGuard(gpuGuardOpts, collector, log.Printf); guard != nil {
		metricsSampler.SetGPUGuard(guard)
		guardCtx, stopGuard := context.WithCancel(context.Background())
		guardDone := make(chan struct{})
		go func() {
			defer close(guardDone)
			guard.Run(guardCtx)
		}()
		defer func() {
			stopGuard()
			<-guardDone
		}()
	}

	// Host alerts judge on their own two-second loop, like the guard, and
	// only on the serve path (never under -self-check, which returned above).
	if alertsCfg.enabled() {
		alerts, err := newAlertService(alertServiceOptions{
			Config:       alertsCfg,
			Host:         metricsSampler.hostname,
			Version:      version,
			Source:       metricsSampler,
			Updates:      updateChecker.AlertStatus,
			PushDir:      alertPushDir(*settingsPath),
			DeviceExists: state.pairedDeviceExists,
			Logf:         log.Printf,
		})
		if err != nil {
			log.Fatalf("alerts: %v", err)
		}
		if alertsCfg.needsSlowSampling(metricsSampler.HasLanes()) {
			metricsSampler.SetBackgroundSampling(alertsCfg.SampleEvery)
		}
		metricsSampler.SetHostAlerts(alerts)
		state.SetAlerts(alerts)
		alertsCtx, stopAlerts := context.WithCancel(context.Background())
		alertsDone := make(chan struct{})
		go func() {
			defer close(alertsDone)
			alerts.Run(alertsCtx)
		}()
		defer func() {
			stopAlerts()
			<-alertsDone
		}()
		log.Printf("alerts: %d rule(s), notifying %s", len(alertsCfg.Rules), alertTargetNames(alertsCfg))
	}

	// Start the update checker only on the serve path. It performs one outbound
	// call at startup (after a short delay) and then once per
	// updateCheckInterval; -self-check above returns before reaching here. The
	// quota poller follows the same rule: files-only by default, one outbound
	// usage call per quotaPollInterval when -claude-quota-poll is set, and never
	// under -self-check (which must make no outbound calls and spawn no
	// goroutines).
	updateChecker.Start()
	defer updateChecker.Stop()

	// The hostname's fully qualified form joins the host allowlist once the
	// resolver answers; a DNS lookup, so on the serve path only.
	go hostAllowlist.ResolveFQDN(5 * time.Second)

	// The -mdns-name responder joins the LAN's mDNS group, so it too starts
	// only on the serve path.
	if name, ok := mdnsResponderNeeded(listen); ok {
		stopMDNS := startMDNSResponder(name, listen, log.Printf)
		defer stopMDNS()
	}

	quotaChecker.Start()
	defer quotaChecker.Stop()
	codexChecker.Start()
	defer codexChecker.Stop()
	geminiChecker.Start()
	defer geminiChecker.Stop()
	usageSampler.Start()
	defer usageSampler.Stop()

	serve := func(stop <-chan struct{}, ready func()) error {
		return serveAgent(listen, handler, stop, ready)
	}

	// On Windows, when launched by the Service Control Manager, run as a real
	// service (report status, handle STOP/SHUTDOWN). When run from a console -
	// or on any other OS - runAsService reports handled=false and we fall
	// through to the signal-driven console path below.
	if handled, err := runAsService(serviceName, serve); handled {
		if err != nil {
			log.Fatalf("service error: %v", err)
		}
		return
	}

	stop := make(chan struct{})
	sig := make(chan os.Signal, 1)
	signal.Notify(sig, syscall.SIGINT, syscall.SIGTERM)
	go func() {
		<-sig
		close(stop)
	}()

	if err := serve(stop, nil); err != nil {
		log.Fatalf("server error: %v", err)
	}
}

// version is the build version string, injected at link time by the release
// build scripts via -ldflags "-X main.version=<v>" (see dist/build-windows.sh).
// Plain `go build` / `go run` leave it at "dev". Surfaced by the -version flag.
var version = "dev"

// serviceName is the Windows service name registered by install-windows.ps1. It
// is also passed to the SCM dispatcher and control-handler registration on
// Windows (ignored on other platforms).
const serviceName = "HomelabSysmonAgent"

// serviceRunFunc runs the agent until stop is closed, invoking ready once the
// listener is bound. It is shared by the console path and the Windows service
// control handler so both drive the same graceful shutdown.
type serviceRunFunc func(stop <-chan struct{}, ready func()) error

// serveAgent starts the HTTP server, calls ready (if set) once it is listening,
// then blocks until stop is closed or the server errors, performing a graceful
// shutdown on stop.
func serveAgent(listen listenConfig, handler http.Handler, stop <-chan struct{}, ready func()) error {
	server := &http.Server{
		Addr:              listen.addr(),
		Handler:           handler,
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       10 * time.Second,
		WriteTimeout:      10 * time.Second,
		IdleTimeout:       120 * time.Second,
	}

	serveErr := make(chan error, 1)
	go func() {
		err := serveConfiguredHTTP(server, listen, net.Listen, log.Printf)
		if err != nil && err != http.ErrServerClosed {
			serveErr <- err
			return
		}
		serveErr <- nil
	}()

	if ready != nil {
		ready()
	}

	select {
	case err := <-serveErr:
		return err
	case <-stop:
	}

	log.Println("shutting down")
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := server.Shutdown(ctx); err != nil {
		return fmt.Errorf("shutdown error: %w", err)
	}
	return nil
}

// hostSettingsUpdate builds a settings update from host-level CLI flags / env
// vars. Each value is applied only when non-zero (0 means "unset, keep the
// saved/default value"). These are the dashboard controls deliberately moved
// off the touch UI and onto the host: refresh interval and warn thresholds.
func hostSettingsUpdate(refreshMS, cpuWarn, memWarn, diskWarn, gpuWarn, tempWarn int) DashboardSettingsUpdate {
	update := DashboardSettingsUpdate{}
	if refreshMS != 0 {
		v := refreshMS
		update.RefreshMS = &v
	}
	thresholds := DashboardThresholdsUpdate{}
	if cpuWarn != 0 {
		v := cpuWarn
		thresholds.CPUWarn = &v
	}
	if memWarn != 0 {
		v := memWarn
		thresholds.MemoryWarn = &v
	}
	if diskWarn != 0 {
		v := diskWarn
		thresholds.DiskWarn = &v
	}
	if gpuWarn != 0 {
		v := gpuWarn
		thresholds.GPUWarn = &v
	}
	if tempWarn != 0 {
		v := tempWarn
		thresholds.TempWarnC = &v
	}
	if thresholds != (DashboardThresholdsUpdate{}) {
		update.Thresholds = &thresholds
	}
	return update
}

func hostSettingsUpdateEmpty(update DashboardSettingsUpdate) bool {
	return update.RefreshMS == nil && update.Thresholds == nil
}

func envString(name, fallback string) string {
	if value := os.Getenv(name); value != "" {
		return value
	}
	return fallback
}

func envBool(name string, fallback bool) bool {
	value := os.Getenv(name)
	if value == "" {
		return fallback
	}
	parsed, err := strconv.ParseBool(value)
	if err != nil {
		fmt.Fprintf(os.Stderr, "ignoring invalid %s=%q\n", name, value)
		return fallback
	}
	return parsed
}

func envDuration(name string, fallback time.Duration) time.Duration {
	value := os.Getenv(name)
	if value == "" {
		return fallback
	}
	parsed, err := time.ParseDuration(value)
	if err != nil || parsed <= 0 {
		fmt.Fprintf(os.Stderr, "ignoring invalid %s=%q\n", name, value)
		return fallback
	}
	return parsed
}

func envInt(name string, fallback int) int {
	value := os.Getenv(name)
	if value == "" {
		return fallback
	}
	parsed, err := strconv.Atoi(value)
	if err != nil || parsed <= 0 {
		fmt.Fprintf(os.Stderr, "ignoring invalid %s=%q\n", name, value)
		return fallback
	}
	return parsed
}
