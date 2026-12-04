//go:build windows

package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

var (
	kernel32                              = syscall.NewLazyDLL("kernel32.dll")
	procCreatePseudoConsole               = kernel32.NewProc("CreatePseudoConsole")
	procClosePseudoConsole                = kernel32.NewProc("ClosePseudoConsole")
	procInitializeProcThreadAttributeList = kernel32.NewProc("InitializeProcThreadAttributeList")
	procUpdateProcThreadAttribute         = kernel32.NewProc("UpdateProcThreadAttribute")
	procDeleteProcThreadAttributeList     = kernel32.NewProc("DeleteProcThreadAttributeList")
	procCreateJobObjectW                  = kernel32.NewProc("CreateJobObjectW")
	procSetInformationJobObject           = kernel32.NewProc("SetInformationJobObject")
	procAssignProcessToJobObject          = kernel32.NewProc("AssignProcessToJobObject")
	procResumeThread                      = kernel32.NewProc("ResumeThread")
	procCreateMutexW                      = kernel32.NewProc("CreateMutexW")
	procGetShortPathNameW                 = kernel32.NewProc("GetShortPathNameW")
)

const (
	extendedStartupInfoPresent        = 0x00080000
	createNoWindow                    = 0x08000000
	createUnicodeEnvironment          = 0x00000400
	createSuspended                   = 0x00000004
	procThreadAttributePseudoConsole  = 0x00020016
	jobObjectExtendedLimitInformation = 9
	jobObjectLimitKillOnJobClose      = 0x00002000
	errorAlreadyExists                = syscall.Errno(183)
	waitObject0                       = 0x00000000
)

type startupInfoEx struct {
	StartupInfo   syscall.StartupInfo
	AttributeList unsafe.Pointer
}

type jobObjectBasicLimitInformation struct {
	PerProcessUserTimeLimit int64
	PerJobUserTimeLimit     int64
	LimitFlags              uint32
	MinimumWorkingSetSize   uintptr
	MaximumWorkingSetSize   uintptr
	ActiveProcessLimit      uint32
	Affinity                uintptr
	PriorityClass           uint32
	SchedulingClass         uint32
}

type ioCounters struct {
	ReadOperationCount  uint64
	WriteOperationCount uint64
	OtherOperationCount uint64
	ReadTransferCount   uint64
	WriteTransferCount  uint64
	OtherTransferCount  uint64
}

type jobObjectExtendedLimitInformationData struct {
	BasicLimitInformation jobObjectBasicLimitInformation
	IoInfo                ioCounters
	ProcessMemoryLimit    uintptr
	JobMemoryLimit        uintptr
	PeakProcessMemoryUsed uintptr
	PeakJobMemoryUsed     uintptr
}

func shortPathOrOriginal(path string) string {
	in, err := syscall.UTF16PtrFromString(path)
	if err != nil {
		return path
	}
	buf := make([]uint16, 32768)
	n, _, _ := procGetShortPathNameW.Call(uintptr(unsafe.Pointer(in)), uintptr(unsafe.Pointer(&buf[0])), uintptr(len(buf)))
	if n == 0 || n >= uintptr(len(buf)) {
		return path
	}
	return syscall.UTF16ToString(buf[:n])
}

func defaultAgyBinaryFallback() string {
	localAppData := strings.TrimSpace(os.Getenv("LOCALAPPDATA"))
	if localAppData == "" {
		return ""
	}
	return filepath.Join(localAppData, "agy", "bin", "agy.exe")
}

func acquireInstanceLock(name string) (func(), bool) {
	mutexName, err := syscall.UTF16PtrFromString(`Local\` + name)
	if err != nil {
		return func() {}, true
	}
	handle, _, callErr := procCreateMutexW.Call(0, 0, uintptr(unsafe.Pointer(mutexName)))
	if handle == 0 {
		return func() {}, true
	}
	if errors.Is(callErr, errorAlreadyExists) {
		_ = syscall.CloseHandle(syscall.Handle(handle))
		return func() {}, false
	}
	return func() {
		_ = syscall.CloseHandle(syscall.Handle(handle))
	}, true
}

func runAgyInPTY(ctx context.Context, agyBin, settingsPath, tmpQuotaPath string) error {
	var inRead, inWrite, outRead, outWrite syscall.Handle
	if err := syscall.CreatePipe(&inRead, &inWrite, nil, 0); err != nil {
		return fmt.Errorf("create input pipe: %w", err)
	}
	if err := syscall.CreatePipe(&outRead, &outWrite, nil, 0); err != nil {
		_ = syscall.CloseHandle(inRead)
		_ = syscall.CloseHandle(inWrite)
		return fmt.Errorf("create output pipe: %w", err)
	}

	// COORD{X: 120, Y: 30} packed into one register argument.
	coord := uintptr(uint32(120) | (uint32(30) << 16))
	var hPC syscall.Handle
	hr, _, _ := procCreatePseudoConsole.Call(coord, uintptr(inRead), uintptr(outWrite), 0, uintptr(unsafe.Pointer(&hPC)))
	_ = syscall.CloseHandle(inRead)
	_ = syscall.CloseHandle(outWrite)
	if hr != 0 {
		_ = syscall.CloseHandle(inWrite)
		_ = syscall.CloseHandle(outRead)
		return fmt.Errorf("CreatePseudoConsole failed: HRESULT 0x%x", uint32(hr))
	}

	// Drain ConPTY output on a background goroutine so agy never blocks on stdout.
	outFile := os.NewFile(uintptr(outRead), "agy-conpty-out")
	drainDone := make(chan struct{})
	go func() {
		defer close(drainDone)
		_, _ = io.Copy(io.Discard, outFile)
	}()

	var attrSize uintptr
	_, _, _ = procInitializeProcThreadAttributeList.Call(0, 1, 0, uintptr(unsafe.Pointer(&attrSize)))
	if attrSize == 0 {
		_ = syscall.CloseHandle(inWrite)
		_, _, _ = procClosePseudoConsole.Call(uintptr(hPC))
		_ = outFile.Close()
		<-drainDone
		return errors.New("InitializeProcThreadAttributeList returned zero size")
	}
	attrBuf := make([]byte, attrSize)
	attrPtr := unsafe.Pointer(&attrBuf[0])
	r1, _, callErr := procInitializeProcThreadAttributeList.Call(uintptr(attrPtr), 1, 0, uintptr(unsafe.Pointer(&attrSize)))
	if r1 == 0 {
		_ = syscall.CloseHandle(inWrite)
		_, _, _ = procClosePseudoConsole.Call(uintptr(hPC))
		_ = outFile.Close()
		<-drainDone
		return fmt.Errorf("InitializeProcThreadAttributeList: %w", callErr)
	}
	defer procDeleteProcThreadAttributeList.Call(uintptr(attrPtr))

	// PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE takes the HPCON value itself as lpValue.
	r1, _, callErr = procUpdateProcThreadAttribute.Call(
		uintptr(attrPtr),
		0,
		procThreadAttributePseudoConsole,
		uintptr(hPC),
		unsafe.Sizeof(hPC),
		0,
		0,
	)
	if r1 == 0 {
		_ = syscall.CloseHandle(inWrite)
		_, _, _ = procClosePseudoConsole.Call(uintptr(hPC))
		_ = outFile.Close()
		<-drainDone
		return fmt.Errorf("UpdateProcThreadAttribute: %w", callErr)
	}

	jobHandle, err := createKillOnCloseJob()
	if err != nil {
		_ = syscall.CloseHandle(inWrite)
		_, _, _ = procClosePseudoConsole.Call(uintptr(hPC))
		_ = outFile.Close()
		<-drainDone
		return err
	}

	cmdLineStr := syscall.EscapeArg(agyBin) + " --settings " + syscall.EscapeArg(settingsPath)
	cmdLine, err := syscall.UTF16PtrFromString(cmdLineStr)
	if err != nil {
		_ = syscall.CloseHandle(jobHandle)
		_ = syscall.CloseHandle(inWrite)
		_, _, _ = procClosePseudoConsole.Call(uintptr(hPC))
		_ = outFile.Close()
		<-drainDone
		return err
	}

	workDir, _ := os.UserHomeDir()
	var workDirPtr *uint16
	if workDir != "" {
		workDirPtr, _ = syscall.UTF16PtrFromString(workDir)
	}
	envBlock := createUTF16EnvBlock(agyEnvironment(os.Environ(), tmpQuotaPath))

	var si startupInfoEx
	si.StartupInfo.Cb = uint32(unsafe.Sizeof(si))
	si.AttributeList = attrPtr

	var pi syscall.ProcessInformation
	flags := uint32(extendedStartupInfoPresent | createNoWindow | createUnicodeEnvironment | createSuspended)
	err = syscall.CreateProcess(
		nil,
		cmdLine,
		nil,
		nil,
		false,
		flags,
		&envBlock[0],
		workDirPtr,
		&si.StartupInfo,
		&pi,
	)
	if err != nil {
		_ = syscall.CloseHandle(jobHandle)
		_ = syscall.CloseHandle(inWrite)
		_, _, _ = procClosePseudoConsole.Call(uintptr(hPC))
		_ = outFile.Close()
		<-drainDone
		return fmt.Errorf("start agy: %w", err)
	}

	defer func() {
		_ = syscall.CloseHandle(inWrite)
		_, _, _ = procClosePseudoConsole.Call(uintptr(hPC))
		_, _ = syscall.WaitForSingleObject(pi.Process, 500)
		// Closing the kill-on-close job terminates agy and any child helpers.
		_ = syscall.CloseHandle(jobHandle)
		_, _ = syscall.WaitForSingleObject(pi.Process, 1500)
		_ = syscall.CloseHandle(pi.Thread)
		_ = syscall.CloseHandle(pi.Process)
		_ = outFile.Close()
		<-drainDone
	}()

	r1, _, callErr = procAssignProcessToJobObject.Call(uintptr(jobHandle), uintptr(pi.Process))
	if r1 == 0 {
		_ = syscall.TerminateProcess(pi.Process, 1)
		return fmt.Errorf("AssignProcessToJobObject: %w", callErr)
	}
	if r1, _, callErr = procResumeThread.Call(uintptr(pi.Thread)); int32(r1) == -1 {
		_ = syscall.TerminateProcess(pi.Process, 1)
		return fmt.Errorf("ResumeThread: %w", callErr)
	}

	ticker := time.NewTicker(100 * time.Millisecond)
	defer ticker.Stop()
	for {
		if data, err := os.ReadFile(tmpQuotaPath); err == nil && isValidQuotaSnapshot(data) {
			return nil
		}
		if waitRes, _ := syscall.WaitForSingleObject(pi.Process, 0); waitRes == waitObject0 {
			if data, err := os.ReadFile(tmpQuotaPath); err == nil && isValidQuotaSnapshot(data) {
				return nil
			}
			return errors.New("agy exited before writing quota snapshot")
		}
		select {
		case <-ctx.Done():
			return fmt.Errorf("timed out waiting for agy quota snapshot: %w", ctx.Err())
		case <-ticker.C:
		}
	}
}

func createKillOnCloseJob() (syscall.Handle, error) {
	handle, _, callErr := procCreateJobObjectW.Call(0, 0)
	if handle == 0 {
		return 0, fmt.Errorf("CreateJobObjectW: %w", callErr)
	}
	var info jobObjectExtendedLimitInformationData
	info.BasicLimitInformation.LimitFlags = jobObjectLimitKillOnJobClose
	r1, _, callErr := procSetInformationJobObject.Call(
		handle,
		jobObjectExtendedLimitInformation,
		uintptr(unsafe.Pointer(&info)),
		unsafe.Sizeof(info),
	)
	if r1 == 0 {
		_ = syscall.CloseHandle(syscall.Handle(handle))
		return 0, fmt.Errorf("SetInformationJobObject: %w", callErr)
	}
	return syscall.Handle(handle), nil
}

func createUTF16EnvBlock(environ []string) []uint16 {
	var out []uint16
	for _, kv := range environ {
		encoded, err := syscall.UTF16FromString(kv)
		if err != nil {
			continue
		}
		out = append(out, encoded...)
	}
	out = append(out, 0)
	return out
}
