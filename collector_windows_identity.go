//go:build windows

package main

import (
	"context"
	"strconv"
	"strings"
	"time"
)

// resolveHardwareNames returns the host's static identity strings -- the CPU
// model and the RAM type/speed/channel -- resolving them exactly once and
// caching the result. They never change at runtime and the lookups spawn CIM
// queries, so this keeps the cost off every slow pass and degrades to empty
// strings when a value cannot be read. It mirrors the Linux resolveHardwareNames.
func (c *systemCollector) resolveHardwareNames(ctx context.Context) (cpuName, memoryName string, memorySpeed MemorySpeed) {
	c.hardwareOnce.Do(func() {
		// The result is cached for the life of the process, so the caller's
		// cancellation must not reach it: the first caller can be a /readyz
		// request whose client has already given up, and a lookup that fails on
		// a canceled context would stay failed until restart. Each lookup
		// carries its own timeout.
		ctx := context.WithoutCancel(ctx)
		c.cpuName = windowsCPUModelName(ctx)
		c.memoryName, c.memorySpeed = windowsMemoryIdentity(ctx)
	})
	return c.cpuName, c.memoryName, c.memorySpeed
}

// windowsCPUModelName returns a cleaned CPU model from Win32_Processor.Name
// (e.g. "AMD Ryzen 9 7950X"), or "" if it cannot be read. -First 1 collapses a
// multi-socket host to one object so ConvertTo-Json yields an object, not an
// array.
func windowsCPUModelName(ctx context.Context) string {
	var result struct {
		Name string
	}
	if err := runPowerShellJSON(ctx, `Get-CimInstance Win32_Processor | Select-Object -First 1 Name`, &result); err != nil {
		return ""
	}
	return cleanCPUModelName(result.Name)
}

// windowsMemoryModule models one Win32_PhysicalMemory row. Numeric fields are
// pointers so a null (older OS without ConfiguredClockSpeed, or a slot reporting
// no speed) decodes cleanly to "unknown" rather than a misleading zero.
type windowsMemoryModule struct {
	Capacity             *uint64
	Speed                *int
	ConfiguredClockSpeed *int
	SMBIOSMemoryType     *int
	DeviceLocator        string
	BankLabel            string
}

// windowsMemoryIdentity returns the RAM identity ("DDR5 · 6000 MT/s · Dual
// Channel") and the running-vs-rated speed from Win32_PhysicalMemory, or "" and
// an unavailable speed when it cannot be read. Unlike Linux's dmidecode
// (root-only), this class is readable by standard users, so even a
// user-session service populates it; on failure the dashboard falls back to the
// total size. Windows exposes no SPD, so the rating is the SMBIOS Speed field,
// which is the JEDEC speed: an EXPO kit running its profile reads "6000/4800
// JEDEC", and the EXPO number itself is not available here.
func windowsMemoryIdentity(ctx context.Context) (string, MemorySpeed) {
	var rows []windowsMemoryModule
	if err := runPowerShellJSONArray(ctx, `Get-CimInstance Win32_PhysicalMemory | Select-Object Capacity,Speed,ConfiguredClockSpeed,SMBIOSMemoryType,DeviceLocator,BankLabel`, &rows); err != nil {
		return "", MemorySpeed{Error: "Win32_PhysicalMemory query failed"}
	}
	modules := make([]memoryModuleInfo, 0, len(rows))
	configured, rated := 0, 0
	for _, row := range rows {
		modules = append(modules, windowsMemoryModuleInfo(row))
		if row.Capacity == nil || *row.Capacity == 0 {
			continue
		}
		if configured == 0 && row.ConfiguredClockSpeed != nil {
			configured = *row.ConfiguredClockSpeed
		}
		if rated == 0 && row.Speed != nil {
			rated = *row.Speed
		}
	}
	memType := ""
	for _, module := range modules {
		if module.CapacityBytes > 0 {
			memType = smbiosMemoryTypeLabel(module.SMBIOSType)
			break
		}
	}
	speed := buildMemorySpeed(memType, configured, rated, memoryRating{}, "Win32_PhysicalMemory reports no configured speed")
	return buildMemoryName(modules), speed
}

// windowsMemoryModuleInfo converts a decoded CIM row into the platform-neutral
// memoryModuleInfo. It prefers ConfiguredClockSpeed (the running speed) over the
// rated Speed, mirroring the Linux dmidecode path's preference for "Configured
// Memory Speed", and falls back from DeviceLocator to BankLabel for the channel
// key.
func windowsMemoryModuleInfo(row windowsMemoryModule) memoryModuleInfo {
	info := memoryModuleInfo{}
	if row.Capacity != nil {
		info.CapacityBytes = *row.Capacity
	}
	if row.ConfiguredClockSpeed != nil && *row.ConfiguredClockSpeed > 0 {
		info.SpeedMTps = *row.ConfiguredClockSpeed
	} else if row.Speed != nil && *row.Speed > 0 {
		info.SpeedMTps = *row.Speed
	}
	if row.SMBIOSMemoryType != nil {
		info.SMBIOSType = *row.SMBIOSMemoryType
	}
	info.Locator = strings.TrimSpace(row.DeviceLocator)
	if info.Locator == "" {
		info.Locator = strings.TrimSpace(row.BankLabel)
	}
	return info
}

// collectNetworkUplink resolves the active default-route network identity with a
// short TTL cache so the slow lane does not spawn Get-NetRoute/netsh every pass.
// It mirrors the Linux collectNetworkUplink.
func (c *systemCollector) collectNetworkUplink(ctx context.Context) NetworkUplink {
	c.mu.Lock()
	cached, at := c.uplink, c.uplinkAt
	c.mu.Unlock()
	if !at.IsZero() && time.Since(at) < windowsUplinkCacheTTL {
		return cached
	}

	fresh := detectWindowsNetworkUplink(ctx)
	c.mu.Lock()
	c.uplink, c.uplinkAt = fresh, time.Now()
	c.mu.Unlock()
	return fresh
}

// windowsUplinkAdapter is the default-route adapter view emitted by spawn 1 of
// detectWindowsNetworkUplink.
type windowsUplinkAdapter struct {
	Name          string
	InterfaceGUID string
	Media         string
	LinkSpeed     string
	Status        string
}

// detectWindowsNetworkUplink finds the lowest-metric default-route adapter and
// labels it: a Wi-Fi SSID for wireless links, or "Ethernet" (with link speed
// when known) for wired ones. No default route, or a route via an excluded
// virtual adapter, degrades to Available:false.
func detectWindowsNetworkUplink(ctx context.Context) NetworkUplink {
	adapter, ok := windowsDefaultRouteAdapter(ctx)
	if !ok {
		return NetworkUplink{Available: false, Error: "no default route"}
	}
	name := strings.TrimSpace(adapter.Name)
	if name != "" && !shouldIncludeWindowsNetworkInterface(name) {
		return NetworkUplink{Available: false, Error: "default route via excluded virtual adapter"}
	}
	media := strings.ToLower(adapter.Media)
	switch {
	case strings.Contains(media, "802.11") || strings.Contains(media, "wireless"):
		return windowsWiFiUplink(ctx, adapter.InterfaceGUID)
	case strings.Contains(media, "802.3") || strings.Contains(media, "ethernet"):
		return NetworkUplink{Available: true, Kind: "ethernet", Name: windowsWiredUplinkName(adapter.LinkSpeed)}
	default:
		// Unknown PhysicalMediaType: only call it a wired link when the adapter is
		// up and its name does not look wireless, otherwise degrade rather than
		// mislabel.
		if strings.EqualFold(strings.TrimSpace(adapter.Status), "Up") && !looksWirelessName(name) {
			return NetworkUplink{Available: true, Kind: "ethernet", Name: windowsWiredUplinkName(adapter.LinkSpeed)}
		}
		return NetworkUplink{Available: false, Error: "could not classify default-route adapter"}
	}
}

// windowsDefaultRouteAdapter returns the adapter owning the lowest-metric IPv4
// default route. It is a single PowerShell pipeline (Get-NetRoute sorted by
// metric -> Get-NetAdapter), emitting a flat object the runPowerShellJSON
// wrapper renders to JSON. No default route -> empty stdout -> (zero, false).
func windowsDefaultRouteAdapter(ctx context.Context) (windowsUplinkAdapter, bool) {
	const script = `$r = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Sort-Object RouteMetric,ifMetric | Select-Object -First 1; if ($null -eq $r) { return }; $a = Get-NetAdapter -InterfaceIndex $r.ifIndex -ErrorAction SilentlyContinue; if ($null -eq $a) { return }; [pscustomobject]@{ Name = $a.Name; InterfaceGUID = [string]$a.InterfaceGuid; Media = [string]$a.PhysicalMediaType; LinkSpeed = [string]$a.LinkSpeed; Status = [string]$a.Status }`
	var result windowsUplinkAdapter
	if err := runPowerShellJSON(ctx, script, &result); err != nil {
		return windowsUplinkAdapter{}, false
	}
	if strings.TrimSpace(result.Name) == "" {
		return windowsUplinkAdapter{}, false
	}
	return result, true
}

func windowsWiFiUplink(ctx context.Context, guid string) NetworkUplink {
	out, err := runPowerShell(ctx, `netsh wlan show interfaces`)
	if err != nil {
		return connectedWiFi("", "", 0)
	}
	return parseNetshWiFi(string(out), guid)
}

// Match the default-route adapter so a second Wi-Fi interface cannot supply
// the SSID or channel. Missing or localized fields are optional.
func parseNetshWiFi(out, guid string) NetworkUplink {
	guid = strings.Trim(strings.TrimSpace(guid), "{}")
	var ssid, band, radio string
	var channel int
	matched := false
	for _, line := range strings.Split(out, "\n") {
		key, value, ok := strings.Cut(line, ":")
		if !ok {
			continue
		}
		key, value = strings.ToLower(strings.TrimSpace(key)), strings.TrimSpace(value)
		if matched && (key == "name" || key == "guid") {
			break
		}
		if key == "guid" {
			matched = guid != "" && strings.EqualFold(strings.Trim(value, "{}"), guid)
		}
		if !matched {
			continue
		}
		switch key {
		case "ssid":
			ssid = value
		case "band":
			switch compact := strings.Join(strings.Fields(strings.ToLower(value)), ""); compact {
			case "2.4ghz", "2,4ghz":
				band = "2.4GHz"
			case "5ghz":
				band = "5GHz"
			case "6ghz":
				band = "6GHz"
			case "60ghz":
				band = "60GHz"
			}
		case "channel":
			if number, err := strconv.Atoi(value); err == nil && number > 0 && number <= 255 {
				channel = number
			}
		case "radio type":
			radio = strings.ToLower(value)
		}
	}
	if band == "" {
		// Older netsh versions omit Band. Only infer it from radio types
		// that predate 6 GHz and whose band is known from the reported data.
		switch radio {
		case "802.11b", "802.11g":
			band = "2.4GHz"
		case "802.11a", "802.11ac":
			band = "5GHz"
		case "802.11n":
			if channel >= 1 && channel <= 14 {
				band = "2.4GHz"
			} else if channel >= 32 && channel <= 177 {
				band = "5GHz"
			}
		}
	}
	return connectedWiFi(ssid, band, channel)
}

// windowsWiredUplinkName labels a wired uplink "Ethernet", appending the
// negotiated link speed when Get-NetAdapter reported a usable one.
func windowsWiredUplinkName(linkSpeed string) string {
	if speed := normalizeWindowsLinkSpeed(linkSpeed); speed != "" {
		return "Ethernet · " + speed
	}
	return "Ethernet"
}

// normalizeWindowsLinkSpeed converts Get-NetAdapter's formatted LinkSpeed
// ("2.5 Gbps", "1 Gbps", "100 Mbps") to the "<n> <unit>b/s" style the Linux
// path uses, returning "" for an empty or zero value. Replacing "bps" with
// "b/s" handles every SI prefix in one pass ("Gbps" -> "Gb/s").
func normalizeWindowsLinkSpeed(raw string) string {
	s := strings.TrimSpace(raw)
	if s == "" || s == "0" || strings.HasPrefix(s, "0 ") {
		return ""
	}
	return strings.ReplaceAll(s, "bps", "b/s")
}

func looksWirelessName(name string) bool {
	lower := strings.ToLower(name)
	for _, marker := range []string{"wi-fi", "wifi", "wireless", "wlan"} {
		if strings.Contains(lower, marker) {
			return true
		}
	}
	return false
}
