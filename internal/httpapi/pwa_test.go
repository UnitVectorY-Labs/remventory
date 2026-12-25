package httpapi

import (
	"encoding/json/v2"
	"log/slog"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/UnitVectorY-Labs/remventory/internal/config"
)

func TestPWAAssetsAndRoutes(t *testing.T) {
	handler := New(Options{
		Config:  config.Config{AccessToken: "secret-token"},
		Version: "dev/main@pwa123",
		Logger:  slog.Default(),
	})

	// Manifest must be served without requiring API token auth and must reference valid icons.
	manifestRec := httptest.NewRecorder()
	handler.ServeHTTP(manifestRec, httptest.NewRequest("GET", "/manifest.webmanifest", nil))
	if manifestRec.Code != 200 {
		t.Fatalf("/manifest.webmanifest: got %d want 200", manifestRec.Code)
	}
	if ct := manifestRec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "application/manifest+json") {
		t.Fatalf("/manifest.webmanifest: Content-Type=%q want application/manifest+json", ct)
	}
	if cc := manifestRec.Header().Get("Cache-Control"); cc != "no-cache" {
		t.Fatalf("/manifest.webmanifest: Cache-Control=%q want no-cache", cc)
	}
	etag := manifestRec.Header().Get("ETag")
	if etag == "" {
		t.Fatalf("/manifest.webmanifest: expected ETag")
	}

	var manifest struct {
		Name      string `json:"name"`
		ShortName string `json:"short_name"`
		StartURL  string `json:"start_url"`
		Display   string `json:"display"`
		Icons     []struct {
			Src     string `json:"src"`
			Sizes   string `json:"sizes"`
			Type    string `json:"type"`
			Purpose string `json:"purpose"`
		} `json:"icons"`
	}
	if err := json.Unmarshal(manifestRec.Body.Bytes(), &manifest); err != nil {
		t.Fatalf("unmarshal manifest: %v", err)
	}
	if manifest.Name != "Remventory" || manifest.Display != "standalone" || manifest.StartURL != "/" {
		t.Fatalf("unexpected manifest fields: %+v", manifest)
	}
	if len(manifest.Icons) < 3 {
		t.Fatalf("expected at least 3 manifest icons, got %d", len(manifest.Icons))
	}
	for _, icon := range manifest.Icons {
		iconRec := httptest.NewRecorder()
		handler.ServeHTTP(iconRec, httptest.NewRequest("GET", icon.Src, nil))
		if iconRec.Code != 200 {
			t.Fatalf("manifest icon %s: got %d want 200", icon.Src, iconRec.Code)
		}
		if ct := iconRec.Header().Get("Content-Type"); ct != icon.Type {
			t.Fatalf("manifest icon %s: Content-Type=%q want %q", icon.Src, ct, icon.Type)
		}
	}

	// Service worker must be served from root with Service-Worker-Allowed: / and no-cache.
	swRec := httptest.NewRecorder()
	handler.ServeHTTP(swRec, httptest.NewRequest("GET", "/sw.js", nil))
	if swRec.Code != 200 {
		t.Fatalf("/sw.js: got %d want 200", swRec.Code)
	}
	if ct := swRec.Header().Get("Content-Type"); !strings.HasPrefix(ct, "application/javascript") {
		t.Fatalf("/sw.js: Content-Type=%q want application/javascript", ct)
	}
	if scope := swRec.Header().Get("Service-Worker-Allowed"); scope != "/" {
		t.Fatalf("/sw.js: Service-Worker-Allowed=%q want /", scope)
	}
	if cc := swRec.Header().Get("Cache-Control"); cc != "no-cache" {
		t.Fatalf("/sw.js: Cache-Control=%q want no-cache", cc)
	}

	// Root apple-touch-icon.png should resolve cleanly.
	appleRec := httptest.NewRecorder()
	handler.ServeHTTP(appleRec, httptest.NewRequest("GET", "/apple-touch-icon.png", nil))
	if appleRec.Code != 200 {
		t.Fatalf("/apple-touch-icon.png: got %d want 200", appleRec.Code)
	}
	if ct := appleRec.Header().Get("Content-Type"); ct != "image/png" {
		t.Fatalf("/apple-touch-icon.png: Content-Type=%q want image/png", ct)
	}

	// Conditional ETag revalidation works on PWA endpoints.
	for _, path := range []string{"/manifest.webmanifest", "/sw.js", "/apple-touch-icon.png"} {
		cond := httptest.NewRequest("GET", path, nil)
		cond.Header.Set("If-None-Match", etag)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, cond)
		if rec.Code != 304 {
			t.Fatalf("%s with matching If-None-Match: got %d want 304", path, rec.Code)
		}
	}

	// Index HTML wires manifest, Apple touch icon, theme-color, and pwa.js.
	indexRec := httptest.NewRecorder()
	handler.ServeHTTP(indexRec, httptest.NewRequest("GET", "/", nil))
	body := indexRec.Body.String()
	for _, expected := range []string{
		`<link rel="manifest" href="/manifest.webmanifest">`,
		`<link rel="apple-touch-icon" sizes="180x180" href="/static/pwa/apple-touch-icon.png">`,
		`<meta name="theme-color" content="#456348">`,
		`<meta name="apple-mobile-web-app-capable" content="yes">`,
		`<script src="/static/pwa.js"></script>`,
		`id="install-banner"`,
		`id="install-app-trigger"`,
		`id="install-guide-modal"`,
	} {
		if !strings.Contains(body, expected) {
			t.Errorf("index.html missing %q", expected)
		}
	}
}
