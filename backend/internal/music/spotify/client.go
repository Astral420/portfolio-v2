package spotify

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"
)

const (
	apiBaseURL            = "https://api.spotify.com/v1"
	defaultRetryAfter     = 30 * time.Second
)

// RateLimitError is returned when Spotify responds with HTTP 429.
type RateLimitError struct {
	RetryAfter time.Duration
}

func (e *RateLimitError) Error() string {
	return fmt.Sprintf("spotify api rate limited; retry after %s", e.RetryAfter)
}

func parseRetryAfter(header string) time.Duration {
	if secs, err := strconv.Atoi(strings.TrimSpace(header)); err == nil && secs > 0 {
		return time.Duration(secs) * time.Second
	}
	return defaultRetryAfter
}

func retryDelay(err error, fallback time.Duration) time.Duration {
	var rl *RateLimitError
	if errors.As(err, &rl) {
		return max(fallback, rl.RetryAfter)
	}
	return fallback
}

type TokenProvider interface {
	Token(ctx context.Context) (string, error)
}

type Client struct {
	auth       TokenProvider
	httpClient *http.Client
}

func NewClient(auth TokenProvider, httpClient *http.Client) *Client {
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 10 * time.Second}
	}
	return &Client{auth: auth, httpClient: httpClient}
}

type NowPlaying struct {
	IsPlaying  bool   `json:"is_playing"`
	TrackID    string `json:"track_id,omitempty"`
	Name       string `json:"name,omitempty"`
	ArtistName string `json:"artist_name,omitempty"`
	AlbumName  string `json:"album_name,omitempty"`
	ImageURL   string `json:"image_url,omitempty"`
	SpotifyURL string `json:"spotify_url,omitempty"`
	PreviewURL string `json:"preview_url,omitempty"`
	ISRC       string `json:"-"`
	ProgressMs int    `json:"progress_ms,omitempty"`
	DurationMs int    `json:"duration_ms,omitempty"`
}

type PlayItem struct {
	PlayedAt      int64
	TrackID       string
	TrackName     string
	TrackURL      string
	ISRC          string
	ArtistID      string
	ArtistName    string
	ArtistURL     string
	AlbumID       string
	AlbumName     string
	AlbumURL      string
	AlbumImageURL string
}

type apiImage struct {
	URL string `json:"url"`
}

type apiArtist struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	ExternalURLs struct {
		Spotify string `json:"spotify"`
	} `json:"external_urls"`
	Images []apiImage `json:"images"`
}

type apiTrack struct {
	ID           string      `json:"id"`
	Name         string      `json:"name"`
	DurationMs   int         `json:"duration_ms"`
	Artists      []apiArtist `json:"artists"`
	ExternalURLs struct {
		Spotify string `json:"spotify"`
	} `json:"external_urls"`
	ExternalIDs struct {
		ISRC string `json:"isrc"`
	} `json:"external_ids"`
	Album struct {
		ID           string     `json:"id"`
		Name         string     `json:"name"`
		Images       []apiImage `json:"images"`
		ExternalURLs struct {
			Spotify string `json:"spotify"`
		} `json:"external_urls"`
	} `json:"album"`
}

func (c *Client) NowPlaying(ctx context.Context) (*NowPlaying, error) {
	var resp struct {
		IsPlaying  bool      `json:"is_playing"`
		ProgressMs int       `json:"progress_ms"`
		Item       *apiTrack `json:"item"`
	}
	status, err := c.getJSON(ctx, "/me/player/currently-playing", &resp)
	if err != nil {
		return nil, err
	}
	if status == http.StatusNoContent || resp.Item == nil {
		return &NowPlaying{IsPlaying: false}, nil
	}

	return &NowPlaying{
		IsPlaying:  resp.IsPlaying,
		TrackID:    resp.Item.ID,
		Name:       resp.Item.Name,
		ArtistName: joinArtists(resp.Item.Artists),
		AlbumName:  resp.Item.Album.Name,
		ImageURL:   firstImage(resp.Item.Album.Images),
		SpotifyURL: resp.Item.ExternalURLs.Spotify,
		ISRC:       resp.Item.ExternalIDs.ISRC,
		ProgressMs: resp.ProgressMs,
		DurationMs: resp.Item.DurationMs,
	}, nil
}

func (c *Client) RecentlyPlayed(ctx context.Context, limit int) ([]PlayItem, error) {
	if limit <= 0 || limit > 50 {
		limit = 50
	}

	var resp struct {
		Items []struct {
			PlayedAt string   `json:"played_at"`
			Track    apiTrack `json:"track"`
		} `json:"items"`
	}
	path := fmt.Sprintf("/me/player/recently-played?limit=%d", limit)
	if _, err := c.getJSON(ctx, path, &resp); err != nil {
		return nil, err
	}

	out := make([]PlayItem, 0, len(resp.Items))
	for _, it := range resp.Items {
		if it.Track.ID == "" || len(it.Track.Artists) == 0 {
			continue
		}
		playedAt, err := time.Parse(time.RFC3339, it.PlayedAt)
		if err != nil {
			return nil, fmt.Errorf("spotify parse played_at %q: %w", it.PlayedAt, err)
		}
		primary := it.Track.Artists[0]
		out = append(out, PlayItem{
			PlayedAt:      playedAt.Unix(),
			TrackID:       it.Track.ID,
			TrackName:     it.Track.Name,
			TrackURL:      it.Track.ExternalURLs.Spotify,
			ISRC:          it.Track.ExternalIDs.ISRC,
			ArtistID:      primary.ID,
			ArtistName:    primary.Name,
			ArtistURL:     primary.ExternalURLs.Spotify,
			AlbumID:       it.Track.Album.ID,
			AlbumName:     it.Track.Album.Name,
			AlbumURL:      it.Track.Album.ExternalURLs.Spotify,
			AlbumImageURL: firstImage(it.Track.Album.Images),
		})
	}
	return out, nil
}

func (c *Client) ArtistImages(ctx context.Context, ids []string) (map[string]string, error) {
	images := make(map[string]string, len(ids))
	for i := 0; i < len(ids); i += 50 {
		end := min(i+50, len(ids))
		var resp struct {
			Artists []apiArtist `json:"artists"`
		}
		path := "/artists?ids=" + strings.Join(ids[i:end], ",")
		if _, err := c.getJSON(ctx, path, &resp); err != nil {
			return nil, err
		}
		for _, ar := range resp.Artists {
			if url := firstImage(ar.Images); url != "" {
				images[ar.ID] = url
			}
		}
	}
	return images, nil
}

func (c *Client) getJSON(ctx context.Context, path string, out any) (int, error) {
	token, err := c.auth.Token(ctx)
	if err != nil {
		return 0, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, apiBaseURL+path, nil)
	if err != nil {
		return 0, err
	}
	req.Header.Set("Authorization", "Bearer "+token)

	res, err := c.httpClient.Do(req)
	if err != nil {
		return 0, fmt.Errorf("spotify api %s: %w", path, err)
	}
	defer res.Body.Close()

	if res.StatusCode == http.StatusNoContent {
		return res.StatusCode, nil
	}
	if res.StatusCode == http.StatusTooManyRequests {
		return res.StatusCode, &RateLimitError{RetryAfter: parseRetryAfter(res.Header.Get("Retry-After"))}
	}
	if res.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(io.LimitReader(res.Body, 4096))
		return res.StatusCode, fmt.Errorf("spotify api %s returned %d: %s", path, res.StatusCode, strings.TrimSpace(string(body)))
	}
	if err := json.NewDecoder(res.Body).Decode(out); err != nil {
		return res.StatusCode, fmt.Errorf("spotify api %s decode: %w", path, err)
	}
	return res.StatusCode, nil
}

func firstImage(imgs []apiImage) string {
	if len(imgs) == 0 {
		return ""
	}
	return imgs[0].URL
}

func joinArtists(artists []apiArtist) string {
	names := make([]string, 0, len(artists))
	for _, a := range artists {
		if a.Name != "" {
			names = append(names, a.Name)
		}
	}
	return strings.Join(names, ", ")
}
