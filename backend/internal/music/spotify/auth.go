package spotify

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"golang.org/x/sync/singleflight"
)

const (
	authorizeURL      = "https://accounts.spotify.com/authorize"
	tokenURL          = "https://accounts.spotify.com/api/token"
	stateCookie       = "spotify_oauth_state"
	tokenExpiryBuffer = time.Minute
	tokenRefreshTTL   = 10 * time.Second
)

var ErrNotAuthorized = errors.New("spotify: not authorized")

type AuthConfig struct {
	ClientID     string
	ClientSecret string
	RedirectURI  string
	Scopes       []string
	HTTPClient   *http.Client
}

type tokenResponse struct {
	AccessToken  string `json:"access_token"`
	TokenType    string `json:"token_type"`
	Scope        string `json:"scope"`
	ExpiresIn    int    `json:"expires_in"`
	RefreshToken string `json:"refresh_token"`
}

type Auth struct {
	cfg        AuthConfig
	httpClient *http.Client
	onRefresh  func(refreshToken string) error

	mu           sync.Mutex
	sf           singleflight.Group
	accessToken  string
	refreshToken string
	expiresAt    time.Time
}

func NewAuth(cfg AuthConfig, refreshToken string, onRefresh func(refreshToken string) error) *Auth {
	httpClient := cfg.HTTPClient
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 10 * time.Second}
	}
	return &Auth{
		cfg:          cfg,
		httpClient:   httpClient,
		onRefresh:    onRefresh,
		refreshToken: refreshToken,
	}
}

func (a *Auth) Configured() bool {
	return a.cfg.ClientID != "" && a.cfg.ClientSecret != "" && a.cfg.RedirectURI != ""
}

func (a *Auth) HasRefreshToken() bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.refreshToken != ""
}

func (a *Auth) CookieSecure() bool {
	return strings.HasPrefix(a.cfg.RedirectURI, "https://")
}

func (a *Auth) AuthURL(state string) string {
	q := url.Values{
		"response_type": {"code"},
		"client_id":     {a.cfg.ClientID},
		"redirect_uri":  {a.cfg.RedirectURI},
		"scope":         {strings.Join(a.cfg.Scopes, " ")},
		"state":         {state},
	}
	return authorizeURL + "?" + q.Encode()
}

func (a *Auth) Exchange(ctx context.Context, code string) error {
	form := url.Values{
		"grant_type":   {"authorization_code"},
		"code":         {code},
		"redirect_uri": {a.cfg.RedirectURI},
	}

	tok, err := a.requestToken(ctx, form)
	if err != nil {
		return err
	}
	if tok.RefreshToken == "" {
		return errors.New("spotify: token response missing refresh_token")
	}

	if a.onRefresh != nil {
		if err := a.onRefresh(tok.RefreshToken); err != nil {
			return fmt.Errorf("spotify: persist refresh token: %w", err)
		}
	}

	a.mu.Lock()
	a.accessToken = tok.AccessToken
	a.refreshToken = tok.RefreshToken
	a.expiresAt = time.Now().Add(time.Duration(tok.ExpiresIn) * time.Second)
	a.mu.Unlock()

	return nil
}

func (a *Auth) Token(ctx context.Context) (string, error) {
	a.mu.Lock()
	if a.accessToken != "" && time.Now().Add(tokenExpiryBuffer).Before(a.expiresAt) {
		tok := a.accessToken
		a.mu.Unlock()
		return tok, nil
	}
	if a.refreshToken == "" {
		a.mu.Unlock()
		return "", ErrNotAuthorized
	}
	a.mu.Unlock()

	v, err, _ := a.sf.Do("refresh", func() (any, error) {
		a.mu.Lock()
		if a.accessToken != "" && time.Now().Add(tokenExpiryBuffer).Before(a.expiresAt) {
			tok := a.accessToken
			a.mu.Unlock()
			return tok, nil
		}
		rt := a.refreshToken
		a.mu.Unlock()
		if rt == "" {
			return "", ErrNotAuthorized
		}

		form := url.Values{
			"grant_type":    {"refresh_token"},
			"refresh_token": {rt},
		}

		refreshCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), tokenRefreshTTL)
		defer cancel()

		tok, err := a.requestToken(refreshCtx, form)
		if err != nil {
			return "", err
		}

		var rotated string
		a.mu.Lock()
		a.accessToken = tok.AccessToken
		a.expiresAt = time.Now().Add(time.Duration(tok.ExpiresIn) * time.Second)
		if tok.RefreshToken != "" && tok.RefreshToken != a.refreshToken {
			a.refreshToken = tok.RefreshToken
			rotated = tok.RefreshToken
		}
		a.mu.Unlock()

		if rotated != "" && a.onRefresh != nil {
			if err := a.onRefresh(rotated); err != nil {
				return tok.AccessToken, fmt.Errorf("spotify: persist rotated refresh token: %w", err)
			}
		}

		return tok.AccessToken, nil
	})
	if err != nil {
		token, _ := v.(string)
		return token, err
	}
	return v.(string), nil
}

func (a *Auth) requestToken(ctx context.Context, form url.Values) (tokenResponse, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, tokenURL, strings.NewReader(form.Encode()))
	if err != nil {
		return tokenResponse{}, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.SetBasicAuth(a.cfg.ClientID, a.cfg.ClientSecret)

	res, err := a.httpClient.Do(req)
	if err != nil {
		return tokenResponse{}, fmt.Errorf("spotify: token request: %w", err)
	}
	defer res.Body.Close()

	body, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil {
		return tokenResponse{}, fmt.Errorf("spotify: read token response: %w", err)
	}
	if res.StatusCode != http.StatusOK {
		return tokenResponse{}, fmt.Errorf("spotify: token endpoint returned %d: %s", res.StatusCode, strings.TrimSpace(string(body)))
	}

	var tok tokenResponse
	if err := json.Unmarshal(body, &tok); err != nil {
		return tokenResponse{}, fmt.Errorf("spotify: decode token response: %w", err)
	}
	return tok, nil
}

func generateState() (string, error) {
	var b [32]byte
	if _, err := rand.Read(b[:]); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b[:]), nil
}
