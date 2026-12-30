package messageboard

import (
	"errors"
	"fmt"
	"strings"
	"unicode"
)

const (
	maxConsecutiveCombiningMarks = 2
	maxBodyCombiningMarks        = 16
	maxNameCombiningMarks        = 6
)

var reservedNames = map[string]struct{}{
	"rogerdy":   {},
	"astral420": {},
}

func validateMessageBody(body string) error {
	return validateText("message_body", body, maxBodyCombiningMarks)
}

func validateName(name string) error {
	if err := validateText("name", name, maxNameCombiningMarks); err != nil {
		return err
	}
	if _, reserved := reservedNames[normalizeName(name)]; reserved {
		return errors.New("name is reserved")
	}
	return nil
}

func validateText(field, s string, maxTotalCombining int) error {
	hasVisible := false
	consecutiveCombining := 0
	totalCombining := 0

	for _, r := range s {
		if isBidiControl(r) {
			return fmt.Errorf("%s must not contain bidirectional control characters", field)
		}
		if unicode.IsControl(r) {
			return fmt.Errorf("%s must not contain control characters", field)
		}
		if isCombiningMark(r) {
			consecutiveCombining++
			totalCombining++
			if consecutiveCombining > maxConsecutiveCombiningMarks {
				return fmt.Errorf("%s contains too many consecutive combining marks", field)
			}
			if totalCombining > maxTotalCombining {
				return fmt.Errorf("%s contains too many combining marks (max %d)", field, maxTotalCombining)
			}
			continue
		}
		consecutiveCombining = 0
		if isVisibleRune(r) {
			hasVisible = true
		}
	}

	if !hasVisible {
		return fmt.Errorf("%s must contain at least one visible character", field)
	}
	return nil
}

func isBidiControl(r rune) bool {
	return (r >= 0x202A && r <= 0x202E) ||
		(r >= 0x2066 && r <= 0x2069) ||
		r == 0x200E || r == 0x200F || r == 0x061C
}

func isCombiningMark(r rune) bool {
	return unicode.Is(unicode.Mn, r) || unicode.Is(unicode.Me, r) || unicode.Is(unicode.Mc, r)
}

func isVisibleRune(r rune) bool {
	return !unicode.IsSpace(r) &&
		!unicode.Is(unicode.Cf, r) &&
		!unicode.Is(unicode.Cc, r) &&
		!isCombiningMark(r)
}

func normalizeName(name string) string {
	var b strings.Builder
	b.Grow(len(name))
	for _, r := range name {
		if unicode.IsSpace(r) ||
			unicode.IsPunct(r) ||
			unicode.IsSymbol(r) ||
			unicode.Is(unicode.Cf, r) ||
			isCombiningMark(r) {
			continue
		}
		b.WriteRune(unicode.ToLower(r))
	}
	return b.String()
}
