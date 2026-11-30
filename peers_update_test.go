package main

import (
	"crypto/tls"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

// The update relays (POST /api/hosts/{id}/update and .../update/check) let a
// dashboard pinned to one agent update the host it is viewing.

const homeOrigin = "https://home.tailnet.example:9443"

func relayUpdateRequest(id, route, body, origin string) *http.Request {
	req := httptest.NewRequest(http.MethodPost, homeOrigin+"/api/hosts/"+id+"/"+route, strings.NewReader(body))
	if origin != "" {
		req.Header.Set("Origin", origin)
	}
	return req
}

// updatePeer stands in for a peer agent's update routes and records what the
// relay sent it.
type updatePeer struct {
	server *httptest.Server
	mu     sync.Mutex
	posts  []forwardedPost
}

type forwardedPost struct {
	path   string
	origin string
	body   int
}

func newUpdatePeer(t *testing.T) *updatePeer {
	t.Helper()
	peer := &updatePeer{}
	peer.server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/status" {
			writeJSON(w, http.StatusOK, map[string]string{"dashboard_build": dashboardBuild, "instance_id": "updater"})
			return
		}
		if r.Method != http.MethodPost {
			http.NotFound(w, r)
			return
		}
		body, _ := io.ReadAll(r.Body)
		peer.mu.Lock()
		peer.posts = append(peer.posts, forwardedPost{path: r.URL.Path, origin: r.Header.Get("Origin"), body: len(body)})
		peer.mu.Unlock()
		switch r.URL.Path {
		case "/api/update":
			writeJSON(w, http.StatusAccepted, map[string]string{"latest_version": "v9.9.9"})
		case "/api/update/check":
			writeJSON(w, http.StatusOK, UpdateCheckAnswer{Asked: true, Update: UpdateStatus{Available: true, LatestVersion: "v9.9.9"}})
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(peer.server.Close)
	return peer
}

func (p *updatePeer) received() []forwardedPost {
	p.mu.Lock()
	defer p.mu.Unlock()
	return append([]forwardedPost(nil), p.posts...)
}

func TestRelayUpdateForwardsTheTapToThePeer(t *testing.T) {
	peer := newUpdatePeer(t)
	handler := newHomeHandler(t, configuredRegistry(t, "alpha", peer.server))

	rec := serve(handler, relayUpdateRequest("alpha", "update", "", homeOrigin))
	if rec.Code != http.StatusAccepted {
		t.Fatalf("relayed update = %d: %s, want the peer's 202", rec.Code, rec.Body.String())
	}
	var decision map[string]string
	if err := json.Unmarshal(rec.Body.Bytes(), &decision); err != nil || decision["latest_version"] != "v9.9.9" {
		t.Fatalf("relayed decision = %s (%v), want the peer's own body", rec.Body.String(), err)
	}

	rec = serve(handler, relayUpdateRequest("alpha", "update/check", "", homeOrigin))
	if rec.Code != http.StatusOK {
		t.Fatalf("relayed update check = %d: %s", rec.Code, rec.Body.String())
	}
	var answer UpdateCheckAnswer
	if err := json.Unmarshal(rec.Body.Bytes(), &answer); err != nil || !answer.Asked || answer.Update.LatestVersion != "v9.9.9" {
		t.Fatalf("relayed check answer = %s (%v)", rec.Body.String(), err)
	}

	posts := peer.received()
	if len(posts) != 2 || posts[0].path != "/api/update" || posts[1].path != "/api/update/check" {
		t.Fatalf("peer received %+v, want one POST to each update route", posts)
	}
	for _, post := range posts {
		// The peer's own guards want its own origin and an empty body.
		if post.origin != peer.server.URL || post.body != 0 {
			t.Errorf("%s reached the peer with origin %q and %d body bytes, want %q and none", post.path, post.origin, post.body, peer.server.URL)
		}
	}
}

// A real agent behind the relay accepts the forwarded request: it gets past
// its own same-origin and empty-body guards to the update checker, which a
// test agent does not have.
func TestRelayUpdatePassesThePeersOwnGuards(t *testing.T) {
	alpha := newPeerAgent(t, "alpha-instance", "alpha")
	handler := newHomeHandler(t, configuredRegistry(t, "alpha", alpha.server))
	for _, route := range []string{"update", "update/check"} {
		rec := serve(handler, relayUpdateRequest("alpha", route, "", homeOrigin))
		if rec.Code != http.StatusServiceUnavailable || !strings.Contains(rec.Body.String(), "update checker is not available") {
			t.Errorf("relayed %s = %d: %s, want the peer's own 503 from past its guards", route, rec.Code, rec.Body.String())
		}
	}
}

func TestRelayUpdateIsCheckedBeforeReachingThePeer(t *testing.T) {
	peer := newUpdatePeer(t)
	handler := newHomeHandler(t, configuredRegistry(t, "alpha", peer.server))
	cases := []struct {
		name   string
		id     string
		body   string
		origin string
		want   int
	}{
		{"no origin", "alpha", "", "", http.StatusForbidden},
		{"cross-site origin", "alpha", "", "https://evil.example", http.StatusForbidden},
		{"a body", "alpha", `{"version":"v0.0.1"}`, homeOrigin, http.StatusUnsupportedMediaType},
		{"unknown host", "nobody", "", homeOrigin, http.StatusNotFound},
		{"this agent's own id", "local", "", homeOrigin, http.StatusNotFound},
	}
	for _, route := range []string{"update", "update/check"} {
		for _, c := range cases {
			rec := serve(handler, relayUpdateRequest(c.id, route, c.body, c.origin))
			if rec.Code != c.want {
				t.Errorf("%s %s: status = %d (%s), want %d", route, c.name, rec.Code, rec.Body.String(), c.want)
			}
		}
	}
	if posts := peer.received(); len(posts) != 0 {
		t.Fatalf("refused requests reached the peer: %+v", posts)
	}
}

func TestRelayUpdateToALockedPeerAsksForItsPIN(t *testing.T) {
	peer, roots := newVerifiedTLSPeer(t, "delta-host")
	registry, handler := newPairingHome(t, peer, "")
	registry.client = newPeerClient(newPeerTransport(&tls.Config{RootCAs: roots, MinVersion: tls.VersionTLS12}))
	getHosts(t, handler, "/api/hosts")

	for _, route := range []string{"update", "update/check"} {
		rec := serve(handler, relayUpdateRequest("gamma", route, "", homeOrigin))
		if rec.Code != http.StatusLocked {
			t.Errorf("relayed %s = %d: %s, want 423 (a 401 would open this agent's own PIN screen)", route, rec.Code, rec.Body.String())
		}
	}
}

// The server cuts every response off after WriteTimeout (10 s in serveAgent).
// An update route outlives that on a slow download, and allowSlowResponse is
// what lets its answer through.
func TestAllowSlowResponseOutlivesTheServerWriteTimeout(t *testing.T) {
	const writeTimeout = 100 * time.Millisecond
	slow := func(lift bool) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			if lift {
				allowSlowResponse(w, time.Second)
			}
			time.Sleep(3 * writeTimeout)
			writeJSON(w, http.StatusAccepted, map[string]string{"latest_version": "v9.9.9"})
		}
	}
	for _, c := range []struct {
		lift   bool
		answer bool
	}{{lift: true, answer: true}, {lift: false, answer: false}} {
		server := httptest.NewUnstartedServer(slow(c.lift))
		server.Config.WriteTimeout = writeTimeout
		server.Start()
		response, err := http.Post(server.URL, "application/json", nil)
		got := err == nil && response.StatusCode == http.StatusAccepted
		if err == nil {
			response.Body.Close()
		}
		server.Close()
		if got != c.answer {
			t.Errorf("lifted=%v: answered=%v (err %v), want %v", c.lift, got, err, c.answer)
		}
	}
}
