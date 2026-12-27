package deezer

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const apiBaseURL = "https://api.deezer.com"

type Client struct {
	httpClient *http.Client
}

func NewClient(httpClient *http.Client) *Client {
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 10 * time.Second}
	}
	return &Client{httpClient: httpClient}
}

type trackResponse struct {
	Preview string `json:"preview"`
	Error   *struct {
		Code    int    `json:"code"`
		Message string `json:"message"`
	} `json:"error"`
}

type searchResponse struct {
	Data []trackResponse `json:"data"`
}

// PreviewURL looks up a track's 30s preview URL by ISRC first, falling back to
// an artist+title search. Returns ("", nil) when Deezer has no preview.
func (c *Client) PreviewURL(ctx context.Context, isrc, trackName, artistName string) (string, error) {
	if isrc = strings.TrimSpace(isrc); isrc != "" {
		var tr trackResponse
		if err := c.getJSON(ctx, "/track/isrc:"+url.PathEscape(isrc), &tr); err != nil {
			return "", err
		}
		if tr.Error == nil && tr.Preview != "" {
			return tr.Preview, nil
		}
	}

	trackName = strings.TrimSpace(trackName)
	artistName = strings.TrimSpace(artistName)
	if trackName == "" {
		return "", nil
	}

	q := fmt.Sprintf(`track:"%s"`, trackName)
	if artistName != "" {
		q = fmt.Sprintf(`artist:"%s" %s`, artistName, q)
	}
	params := url.Values{"q": {q}, "limit": {"1"}}

	var sr searchResponse
	if err := c.getJSON(ctx, "/search?"+params.Encode(), &sr); err != nil {
		return "", err
	}
	if len(sr.Data) > 0 && sr.Data[0].Preview != "" {
		return sr.Data[0].Preview, nil
	}
	return "", nil
}

func (c *Client) getJSON(ctx context.Context, path string, out any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, apiBaseURL+path, nil)
	if err != nil {
		return err
	}

	res, err := c.httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("deezer api %s: %w", path, err)
	}
	defer res.Body.Close()

	if res.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(io.LimitReader(res.Body, 4096))
		return fmt.Errorf("deezer api %s returned %d: %s", path, res.StatusCode, strings.TrimSpace(string(body)))
	}
	if err := json.NewDecoder(res.Body).Decode(out); err != nil {
		return fmt.Errorf("deezer api %s decode: %w", path, err)
	}
	return nil
}
