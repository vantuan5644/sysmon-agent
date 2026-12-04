//go:build !windows

package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

func shortPathOrOriginal(path string) string {
	return path
}

func defaultAgyBinaryFallback() string {
	home, err := os.UserHomeDir()
	if err != nil || home == "" {
		return ""
	}
	return filepath.Join(home, ".local", "bin", "agy")
}

func acquireInstanceLock(name string) (func(), bool) {
	lockPath := filepath.Join(os.TempDir(), name+".lock")
	f, err := os.OpenFile(lockPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		// Stale lockfiles older than an hour are reclaimed cleanly.
		if info, statErr := os.Stat(lockPath); statErr == nil && time.Since(info.ModTime()) > time.Hour {
			_ = os.Remove(lockPath)
			f, err = os.OpenFile(lockPath, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
		}
	}
	if err != nil {
		return func() {}, false
	}
	_, _ = fmt.Fprintf(f, "%d\n", os.Getpid())
	_ = f.Close()
	return func() {
		_ = os.Remove(lockPath)
	}, true
}

func runAgyInPTY(ctx context.Context, agyBin, settingsPath, tmpQuotaPath string) error {
	scriptBin, err := exec.LookPath("script")
	if err != nil {
		return errors.New("script utility not found on PATH for PTY launch")
	}

	var cmd *exec.Cmd
	if runtime.GOOS == "darwin" {
		cmd = exec.CommandContext(ctx, scriptBin, "-q", "/dev/null", agyBin, "--settings", settingsPath)
	} else {
		shellCmd := shellQuote(agyBin) + " --settings " + shellQuote(settingsPath)
		cmd = exec.CommandContext(ctx, scriptBin, "-qefc", shellCmd, "/dev/null")
	}
	cmd.Stdout = io.Discard
	cmd.Stderr = io.Discard
	cmd.Env = agyEnvironment(os.Environ(), tmpQuotaPath)

	if err := cmd.Start(); err != nil {
		return fmt.Errorf("start agy in PTY: %w", err)
	}
	waitCh := make(chan error, 1)
	go func() {
		waitCh <- cmd.Wait()
	}()
	defer func() {
		if cmd.Process != nil {
			_ = cmd.Process.Kill()
		}
		<-waitCh
	}()

	ticker := time.NewTicker(100 * time.Millisecond)
	defer ticker.Stop()
	for {
		if data, err := os.ReadFile(tmpQuotaPath); err == nil && isValidQuotaSnapshot(data) {
			return nil
		}
		select {
		case <-waitCh:
			if data, err := os.ReadFile(tmpQuotaPath); err == nil && isValidQuotaSnapshot(data) {
				return nil
			}
			return errors.New("agy exited before writing quota snapshot")
		case <-ctx.Done():
			return fmt.Errorf("timed out waiting for agy quota snapshot: %w", ctx.Err())
		case <-ticker.C:
		}
	}
}

func shellQuote(s string) string {
	return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'"
}
