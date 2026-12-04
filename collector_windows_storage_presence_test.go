//go:build windows

package main

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"
)

// The presence check: every pass reads which drives are attached, drops the
// rows of drives that have gone and starts a discovery when the drives or
// drive letters change. Before it, BBLWIN's external 990 PRO stayed on the
// dashboard for 2 min 17 s after it was ejected (2026-12-03), until the next
// 5-minute discovery.

const (
	lettersC  = 1 << 2
	lettersCE = 1<<2 | 1<<4
)

type fakeDriveSet struct {
	mu  sync.Mutex
	set windowsDriveSet
}

func (f *fakeDriveSet) present() windowsDriveSet {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.set
}

func (f *fakeDriveSet) put(letters uintptr, links ...windowsDriveLink) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.set = windowsDriveSet{known: true, links: links, letters: letters}
}

func driveLink(number uint32, sequence int) windowsDriveLink {
	return windowsDriveLink{Number: number, Device: fmt.Sprintf(`\Device\Harddisk%d\DR%d`, number, sequence)}
}

var (
	bootDrive = driveLink(1, 1)
	usbDrive  = driveLink(3, 3)
	// otherDrive is a different drive that was given number 3 after usbDrive
	// left: same name, a new device object.
	otherDrive = driveLink(3, 7)
)

// presenceCollector discovers whatever drives currently lists, the way the
// real discovery reads the same namespace.
func presenceCollector(drives *fakeDriveSet, discoveries *atomic.Int32) *systemCollector {
	return &systemCollector{
		storageListDrives: drives.present,
		storageDiscover: func() ([]windowsPhysicalDisk, error) {
			discoveries.Add(1)
			var rows []windowsPhysicalDisk
			for _, link := range drives.present().links {
				rows = append(rows, windowsPhysicalDisk{Name: physicalDriveName(link.Number), Model: link.Device, Device: link.Device})
			}
			return rows, nil
		},
	}
}

// ageStorageAttempt moves the last discovery attempt back in time.
func ageStorageAttempt(c *systemCollector, by time.Duration) {
	c.mu.Lock()
	c.storageAttemptAt = c.storageAttemptAt.Add(-by)
	c.mu.Unlock()
}

func storageRowDevices(t *testing.T, c *systemCollector) []string {
	t.Helper()
	rows, err := c.cachedWindowsStorageRows(context.Background())
	if err != nil {
		t.Fatalf("storage rows: %v", err)
	}
	devices := make([]string, 0, len(rows))
	for _, row := range rows {
		devices = append(devices, row.Device)
	}
	return devices
}

func TestWindowsStorageDropsAnEjectedDriveOnTheSamePass(t *testing.T) {
	var drives fakeDriveSet
	var discoveries atomic.Int32
	drives.put(lettersC, bootDrive, usbDrive)
	c := presenceCollector(&drives, &discoveries)
	if got := storageRowDevices(t, c); !slices.Equal(got, []string{bootDrive.Device, usbDrive.Device}) {
		t.Fatalf("before the eject: %v", got)
	}

	drives.put(lettersC, bootDrive)
	if got := storageRowDevices(t, c); !slices.Equal(got, []string{bootDrive.Device}) {
		t.Fatalf("the pass after the eject still lists %v", got)
	}

	// The rediscovery the change asks for waits out windowsStorageChangeGap,
	// then runs and agrees.
	ageStorageAttempt(c, windowsStorageChangeGap+time.Second)
	storageRowDevices(t, c)
	waitWindowsStorageRefresh(t, c)
	if got := storageRowDevices(t, c); !slices.Equal(got, []string{bootDrive.Device}) || discoveries.Load() != 2 {
		t.Fatalf("after the rediscovery: %v from %d discoveries, want the boot drive from 2", got, discoveries.Load())
	}
}

func TestWindowsStorageDropsADriveReplacedUnderTheSameNumber(t *testing.T) {
	var drives fakeDriveSet
	var discoveries atomic.Int32
	drives.put(lettersC, bootDrive, usbDrive)
	c := presenceCollector(&drives, &discoveries)
	storageRowDevices(t, c)

	drives.put(lettersC, bootDrive, otherDrive)
	if got := storageRowDevices(t, c); !slices.Equal(got, []string{bootDrive.Device}) {
		t.Fatalf("a different drive under PhysicalDrive3 kept the old drive's row: %v", got)
	}
	ageStorageAttempt(c, windowsStorageChangeGap+time.Second)
	storageRowDevices(t, c)
	waitWindowsStorageRefresh(t, c)
	if got := storageRowDevices(t, c); !slices.Equal(got, []string{bootDrive.Device, otherDrive.Device}) {
		t.Fatalf("after the rediscovery: %v, want the new drive listed", got)
	}
}

func TestWindowsStorageFindsANewDriveAndLetterWithoutWaitingOutTheTTL(t *testing.T) {
	var drives fakeDriveSet
	var discoveries atomic.Int32
	drives.put(lettersC, bootDrive)
	c := presenceCollector(&drives, &discoveries)
	storageRowDevices(t, c)

	// Well inside the 5-minute TTL.
	ageStorageAttempt(c, windowsStorageChangeGap+time.Second)
	drives.put(lettersC, bootDrive, usbDrive)
	storageRowDevices(t, c)
	waitWindowsStorageRefresh(t, c)
	if got := storageRowDevices(t, c); !slices.Equal(got, []string{bootDrive.Device, usbDrive.Device}) {
		t.Fatalf("a drive plugged in: %v, want it listed", got)
	}

	// Its volume is lettered a moment later; that alone starts a discovery,
	// or the drive would show without its letter until the TTL.
	ageStorageAttempt(c, windowsStorageChangeGap+time.Second)
	drives.put(lettersCE, bootDrive, usbDrive)
	storageRowDevices(t, c)
	waitWindowsStorageRefresh(t, c)
	if n := discoveries.Load(); n != 3 {
		t.Fatalf("%d discoveries, want 3: the first, the new drive, the new letter", n)
	}
}

// TestWindowsStorageStartsNoDiscoveryWhileTheDrivesStayTheSame is the cost
// half: an unchanged drive set leaves discovery on its 5-minute TTL.
func TestWindowsStorageStartsNoDiscoveryWhileTheDrivesStayTheSame(t *testing.T) {
	var drives fakeDriveSet
	var discoveries atomic.Int32
	drives.put(lettersC, bootDrive, usbDrive)
	c := presenceCollector(&drives, &discoveries)
	storageRowDevices(t, c)
	ageStorageAttempt(c, windowsStorageChangeGap+time.Second)
	for range 5 {
		storageRowDevices(t, c)
	}
	waitWindowsStorageRefresh(t, c)
	if n := discoveries.Load(); n != 1 {
		t.Fatalf("%d discoveries for an unchanged drive set, want 1", n)
	}
}

// TestWindowsStorageChangeGapLimitsAFlappingDrive: a device that drops off and
// comes back on every pass is rediscovered at most once per change gap.
func TestWindowsStorageChangeGapLimitsAFlappingDrive(t *testing.T) {
	var drives fakeDriveSet
	var discoveries atomic.Int32
	drives.put(lettersC, bootDrive, usbDrive)
	c := presenceCollector(&drives, &discoveries)
	storageRowDevices(t, c)
	for i := range 10 {
		if i%2 == 0 {
			drives.put(lettersC, bootDrive)
		} else {
			drives.put(lettersC, bootDrive, driveLink(3, 10+i))
		}
		storageRowDevices(t, c)
	}
	waitWindowsStorageRefresh(t, c)
	if n := discoveries.Load(); n != 1 {
		t.Fatalf("%d discoveries inside one change gap, want only the first", n)
	}
}

// TestWindowsStorageKeepsRowsWhenDrivesCannotBeListed: a failed listing is no
// evidence that a drive has gone, so the pass behaves as before the check.
func TestWindowsStorageKeepsRowsWhenDrivesCannotBeListed(t *testing.T) {
	var drives fakeDriveSet
	var discoveries atomic.Int32
	drives.put(lettersC, bootDrive, usbDrive)
	c := presenceCollector(&drives, &discoveries)
	storageRowDevices(t, c)
	ageStorageAttempt(c, windowsStorageChangeGap+time.Second)

	drives.mu.Lock()
	drives.set = windowsDriveSet{}
	drives.mu.Unlock()
	if got := storageRowDevices(t, c); !slices.Equal(got, []string{bootDrive.Device, usbDrive.Device}) {
		t.Fatalf("with no listing: %v, want the cached rows", got)
	}
	waitWindowsStorageRefresh(t, c)
	if n := discoveries.Load(); n != 1 {
		t.Fatalf("%d discoveries, want 1: an unknown drive set is not a change", n)
	}
}

// TestWindowsDriveCachesAreKeyedByDevice: a drive given a gone drive's
// number never shows the gone drive's temperature, and the gone drive's
// cache entries are dropped once a discovery confirms it left.
func TestWindowsDriveCachesAreKeyedByDevice(t *testing.T) {
	var drives fakeDriveSet
	var discoveries atomic.Int32
	drives.put(lettersC, bootDrive, usbDrive)
	c := presenceCollector(&drives, &discoveries)
	var celsius atomic.Int64
	c.readDriveTemp = func(string) (float64, error) { return float64(celsius.Load()), nil }

	old := windowsPhysicalDisk{Name: "PhysicalDrive3", Device: usbDrive.Device, BusType: storageBusTypeNVMe}
	celsius.Store(48)
	if got := c.windowsDriveTemperature(old); got.Value != 48 {
		t.Fatalf("old drive = %v", got)
	}
	replacement := windowsPhysicalDisk{Name: "PhysicalDrive3", Device: otherDrive.Device, BusType: storageBusTypeNVMe}
	celsius.Store(31)
	if got := c.windowsDriveTemperature(replacement); got.Value != 31 {
		t.Fatalf("a drive under the old drive's number read %v, want its own 31", got)
	}

	storageRowDevices(t, c)
	ageStorageAttempt(c, windowsStorageChangeGap+time.Second)
	drives.put(lettersC, bootDrive)
	storageRowDevices(t, c)
	waitWindowsStorageRefresh(t, c)
	c.mu.Lock()
	_, kept := c.driveTemps[usbDrive.Device]
	c.mu.Unlock()
	if kept {
		t.Fatal("the gone drive's temperature is still cached")
	}
}

// TestWindowsDriveListerNamesEachDrivesDevice runs the real lister: every
// PhysicalDriveN it lists points at \Device\HarddiskN\DRm, in number order.
func TestWindowsDriveListerNamesEachDrivesDevice(t *testing.T) {
	links, err := windowsDrives.list()
	if err != nil {
		t.Fatal(err)
	}
	if len(links) == 0 {
		t.Fatal("no physical drives listed")
	}
	for i, link := range links {
		if want := fmt.Sprintf(`\Device\Harddisk%d\DR`, link.Number); !strings.HasPrefix(link.Device, want) {
			t.Errorf("PhysicalDrive%d -> %q, want %s<m>", link.Number, link.Device, want)
		}
		if i > 0 && links[i-1].Number >= link.Number {
			t.Errorf("links out of order: %v", links)
		}
	}
	if set := windowsDrives.present(); !set.known || set.letters == 0 {
		t.Fatalf("present() = %+v, want the drives and at least one letter", set)
	}
}

// BenchmarkWindowsDrivePresence is the check's cost on every slow-lane pass.
func BenchmarkWindowsDrivePresence(b *testing.B) {
	b.ReportAllocs()
	for i := 0; i < b.N; i++ {
		windowsDrives.present()
	}
}
