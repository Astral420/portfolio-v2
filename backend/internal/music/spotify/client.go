package spotify

import (
	"context"
	"net/http"
)

type TokenProvider interface {
	Token(ctx context.Context) (string, error)
}

type Client struct {
	auth       TokenProvider
	httpClient *http.Client
}
