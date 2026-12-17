package notes

import (
	"bytes"
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/apv022/sol/sdk/go/sol"
	"github.com/apv022/sol/sdk/go/sol/memsol"
)

// A relay may return a clean EOF even though the requested blob is incomplete.
type shortBlob struct{ sol.API }

func (s shortBlob) GetBlob(ctx context.Context, hash string, o sol.BlobOptions) (io.ReadCloser, error) {
	o.Length = 4096
	return s.API.GetBlob(ctx, hash, o)
}

func TestRecordingRejectsPartialBlob(t *testing.T) {
	api := memsol.New().AddPerson("Local").Devices[0].Client("notes")
	info, err := api.PutBlob(t.Context(), bytes.NewReader(make([]byte, 8192)), "clip.ogg")
	if err != nil {
		t.Fatal(err)
	}
	e := newEnvAPI(t, nil, shortBlob{api})
	if code, _ := e.do("notes.recording", map[string]string{"name": "clip.ogg", "blob": info.Hash}, false); code == 200 {
		t.Fatal("published truncated recording")
	}
	entries, err := os.ReadDir(filepath.Join(e.app.Dir(), voiceDir))
	if (err != nil && !os.IsNotExist(err)) || len(entries) != 0 {
		t.Fatalf("partial files: %v, %v", entries, err)
	}
}

func TestRecordingPairedRetry(t *testing.T) {
	ctx := t.Context()
	net := memsol.New()
	a, b := net.AddPerson("Host"), net.AddPerson("Peer")
	net.Pair(a, b)
	host, peer := a.Devices[0].Client("notes"), b.Devices[0].Client("notes")
	e := newEnvAPI(t, map[string]string{"voice-notes/Long.ogg": "existing"}, peer)
	data := bytes.Repeat([]byte("synthetic"), 1<<19)
	put := func() string {
		info, err := host.PutBlob(ctx, bytes.NewReader(data), "Long.ogg")
		if err != nil {
			t.Fatal(err)
		}
		if _, err := host.Append(ctx, "takes", map[string]string{"blob": info.Hash}); err != nil {
			t.Fatal(err)
		}
		return info.Hash
	}
	hash := put()
	if err := host.Share(ctx, sol.ShareRequest{Feed: "takes", People: []string{b.ID}}); err != nil {
		t.Fatal(err)
	}
	args := map[string]any{"name": "Long.ogg", "blob": hash}
	a.SetOnline(false)
	if code, _ := e.do("notes.recording", args, false); code == 200 {
		t.Fatal("fetched from offline host")
	}
	a.SetOnline(true)
	if _, err := host.Append(ctx, "takes", sol.Release{Release: []string{hash}}); err != nil {
		t.Fatal(err)
	}
	if code, _ := e.do("notes.recording", args, false); code != 404 {
		t.Fatalf("expired blob status %d", code)
	}
	if len(e.ok("notes.recordings", nil)["files"].([]any)) != 1 {
		t.Fatal("failed transfers created files")
	}
	if put() != hash {
		t.Fatal("unexpected new hash")
	}
	args["retry"] = true
	const path = "voice-notes/Long-2.ogg"
	for range 2 { // Lose the first successful response and retry.
		if got := e.ok("notes.recording", args)["path"]; got != path {
			t.Fatalf("saved %v", got)
		}
	}
	a.SetOnline(false)
	e.app.Stop()
	reopened := New(nil, Config{Root: e.root, DataDir: t.TempDir(), NoWatch: true})
	if err := reopened.Start(ctx); err != nil {
		t.Fatal(err)
	}
	defer reopened.Stop()
	again := &env{t, reopened, e.root}
	if again.read("voice-notes/Long.ogg") != "existing" || len(again.ok("notes.recordings", nil)["files"].([]any)) != 2 {
		t.Fatal("overwrote original or created duplicate")
	}
	req := httptest.NewRequest(http.MethodGet, "/file?path="+path, nil)
	req.Header.Set("Sol-Self", "1")
	req.Header.Set("Range", "bytes=4000000-4004095")
	w := httptest.NewRecorder()
	reopened.Handler().ServeHTTP(w, req)
	if w.Code != 206 || !bytes.Equal(w.Body.Bytes(), data[4000000:4004096]) {
		t.Fatalf("offline seek: %d", w.Code)
	}
}
