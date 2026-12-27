package tests

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/Astral420/portfolio-v2/internal/music/deezer"
)

func TestPreviewURLISRCAndFallback(t *testing.T) {
	var paths []string
	client := deezer.NewClient(&http.Client{
		Transport: roundTripFunc(func(r *http.Request) (*http.Response, error) {
			paths = append(paths, r.URL.Path)
			var body string
			switch {
			case r.URL.Path == "/track/isrc:HIT123":
				body = `{"preview":"https://cdns-preview.example/isrc.mp3"}`
			case r.URL.Path == "/track/isrc:MISS456":
				body = `{"error":{"code":800,"message":"no data"}}`
			case r.URL.Path == "/search":
				body = `{"data":[{"preview":"https://cdns-preview.example/search.mp3"}]}`
			default:
				t.Errorf("unexpected path %q", r.URL.Path)
			}
			return &http.Response{
				StatusCode: http.StatusOK,
				Header:     http.Header{"Content-Type": {"application/json"}},
				Body:       io.NopCloser(strings.NewReader(body)),
			}, nil
		}),
	})

	url, err := client.PreviewURL(context.Background(), "HIT123", "Song", "Artist")
	if err != nil || url != "https://cdns-preview.example/isrc.mp3" {
		t.Fatalf("ISRC hit = (%q, %v)", url, err)
	}
	if len(paths) != 1 {
		t.Fatalf("expected 1 call on ISRC hit, got %v", paths)
	}

	paths = nil
	url, err = client.PreviewURL(context.Background(), "MISS456", "Song", "Artist")
	if err != nil || url != "https://cdns-preview.example/search.mp3" {
		t.Fatalf("fallback search = (%q, %v)", url, err)
	}
	if len(paths) != 2 || paths[1] != "/search" {
		t.Fatalf("expected ISRC then /search, got %v", paths)
	}
}

type roundTripFunc func(*http.Request) (*http.Response, error)

func (f roundTripFunc) RoundTrip(r *http.Request) (*http.Response, error) {
	return f(r)
}
