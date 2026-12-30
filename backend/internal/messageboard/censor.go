package messageboard

import (
	"bufio"
	_ "embed"
	"io"
	"os"
	"slices"
	"strings"
	"unicode"
)

//go:embed censored_words.txt
var defaultCensoredWords string

// Censor replaces configured words and phrases with asterisks using
// case-insensitive, whole-word Unicode matching.
type Censor struct {
	terms [][]rune
}

// NewDefaultCensor loads the embedded default censored words list.
func NewDefaultCensor() *Censor {
	c, err := NewCensorFromReader(strings.NewReader(defaultCensoredWords))
	if err != nil {
		return &Censor{}
	}
	return c
}

// NewCensorFromFile loads a censored words list from a .txt file.
func NewCensorFromFile(path string) (*Censor, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	return NewCensorFromReader(f)
}

// NewCensorFromReader parses a line-oriented censored words list.
// Inline and full-line "#" comments and blank lines are ignored; terms are
// lowercased, deduplicated, and sorted longest-first by rune length.
func NewCensorFromReader(r io.Reader) (*Censor, error) {
	scanner := bufio.NewScanner(r)
	seen := make(map[string]struct{})
	var terms [][]rune

	for scanner.Scan() {
		line, _, _ := strings.Cut(scanner.Text(), "#")
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		runes := lowercaseRunes([]rune(line))
		key := string(runes)
		if _, exists := seen[key]; exists {
			continue
		}
		seen[key] = struct{}{}
		terms = append(terms, runes)
	}
	if err := scanner.Err(); err != nil {
		return nil, err
	}

	slices.SortFunc(terms, func(a, b []rune) int {
		if len(a) != len(b) {
			return len(b) - len(a)
		}
		return slices.Compare(a, b)
	})

	return &Censor{terms: terms}, nil
}

// Censor masks matched whole words or phrases in text with "*", preserving
// whitespace and the original casing of unmatched text.
func (c *Censor) Censor(text string) string {
	if c == nil || len(c.terms) == 0 || text == "" {
		return text
	}

	orig := []rune(text)
	lower := lowercaseRunes(orig)
	var masked []bool

	for _, term := range c.terms {
		tlen := len(term)
		if tlen > len(lower) {
			continue
		}
		for i := 0; i <= len(lower)-tlen; i++ {
			if i > 0 && isWordRune(lower[i-1]) {
				continue
			}
			if i+tlen < len(lower) && isWordRune(lower[i+tlen]) {
				continue
			}
			if !slices.Equal(lower[i:i+tlen], term) {
				continue
			}
			if masked == nil {
				masked = make([]bool, len(orig))
			}
			for j := i; j < i+tlen; j++ {
				if !unicode.IsSpace(orig[j]) {
					masked[j] = true
				}
			}
		}
	}

	if masked == nil {
		return text
	}
	for i, m := range masked {
		if m {
			orig[i] = '*'
		}
	}
	return string(orig)
}

func lowercaseRunes(in []rune) []rune {
	out := make([]rune, len(in))
	for i, r := range in {
		out[i] = unicode.ToLower(r)
	}
	return out
}

func isWordRune(r rune) bool {
	return unicode.IsLetter(r) || unicode.IsDigit(r)
}
