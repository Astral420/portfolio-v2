package github

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

const (
	graphqlEndpoint = "https://api.github.com/graphql"

	contributionsQuery = `query($login: String!) {
  user(login: $login) {
    contributionsCollection {
      contributionCalendar {
        totalContributions
        weeks {
          contributionDays {
            date
            contributionCount
            contributionLevel
          }
        }
      }
    }
  }
}`
)

type ContributionCell struct {
	Date  string `json:"date"`
	Count int    `json:"count"`
	Level int    `json:"level"`
}

type Contributions struct {
	Total int                `json:"total"`
	Cells []ContributionCell `json:"cells"`
}

type Client struct {
	httpClient *http.Client
	token      string
	username   string
}

func NewClient(httpClient *http.Client, token, username string) *Client {
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 10 * time.Second}
	}
	return &Client{
		httpClient: httpClient,
		token:      strings.TrimSpace(token),
		username:   strings.TrimSpace(username),
	}
}

type graphqlRequest struct {
	Query     string         `json:"query"`
	Variables map[string]any `json:"variables"`
}

type graphqlResponse struct {
	Data struct {
		User *struct {
			ContributionsCollection struct {
				ContributionCalendar struct {
					TotalContributions int `json:"totalContributions"`
					Weeks              []struct {
						ContributionDays []struct {
							Date              string `json:"date"`
							ContributionCount int    `json:"contributionCount"`
							ContributionLevel string `json:"contributionLevel"`
						} `json:"contributionDays"`
					} `json:"weeks"`
				} `json:"contributionCalendar"`
			} `json:"contributionsCollection"`
		} `json:"user"`
	} `json:"data"`
	Errors []struct {
		Message string `json:"message"`
	} `json:"errors"`
}

func (c *Client) FetchContributions(ctx context.Context) (Contributions, error) {
	if c.token == "" {
		return Contributions{}, errors.New("github token not configured")
	}
	if c.username == "" {
		return Contributions{}, errors.New("github username not configured")
	}

	payload, err := json.Marshal(graphqlRequest{
		Query:     contributionsQuery,
		Variables: map[string]any{"login": c.username},
	})
	if err != nil {
		return Contributions{}, err
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, graphqlEndpoint, bytes.NewReader(payload))
	if err != nil {
		return Contributions{}, err
	}
	req.Header.Set("Authorization", "Bearer "+c.token)
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")
	req.Header.Set("User-Agent", "portfolio-v2")

	res, err := c.httpClient.Do(req)
	if err != nil {
		return Contributions{}, fmt.Errorf("github api: %w", err)
	}
	defer res.Body.Close()

	if res.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(io.LimitReader(res.Body, 4096))
		return Contributions{}, fmt.Errorf("github api returned %d: %s", res.StatusCode, strings.TrimSpace(string(body)))
	}

	var gr graphqlResponse
	if err := json.NewDecoder(res.Body).Decode(&gr); err != nil {
		return Contributions{}, fmt.Errorf("github api decode: %w", err)
	}
	if len(gr.Errors) > 0 {
		return Contributions{}, fmt.Errorf("github graphql error: %s", gr.Errors[0].Message)
	}
	if gr.Data.User == nil {
		return Contributions{}, fmt.Errorf("github user %q not found", c.username)
	}

	cal := gr.Data.User.ContributionsCollection.ContributionCalendar
	cells := make([]ContributionCell, 0, len(cal.Weeks)*7)
	for _, week := range cal.Weeks {
		for _, day := range week.ContributionDays {
			cells = append(cells, ContributionCell{
				Date:  day.Date,
				Count: day.ContributionCount,
				Level: contributionLevel(day.ContributionLevel),
			})
		}
	}

	return Contributions{
		Total: cal.TotalContributions,
		Cells: cells,
	}, nil
}

func contributionLevel(raw string) int {
	switch raw {
	case "FIRST_QUARTILE":
		return 1
	case "SECOND_QUARTILE":
		return 2
	case "THIRD_QUARTILE", "FOURTH_QUARTILE":
		return 3
	default:
		return 0
	}
}
