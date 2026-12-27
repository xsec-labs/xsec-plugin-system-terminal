package terminal

import (
	"strings"
	"unicode/utf8"
)

// stripANSI removes terminal control sequences (CSI, OSC, DCS/APC/PM/SOS,
// charset designations, and 2-byte ESC codes), normalizes CRLF to LF, and
// applies lone carriage-return (\r) and backspace (\b) line-redraw semantics
// so progress updates overwrite the current line instead of duplicating lines.
func stripANSI(input string) string {
	if !strings.ContainsAny(input, "\x1b\r\b") {
		return input
	}
	var out []rune
	lineStart := 0
	cursor := 0
	for i := 0; i < len(input); {
		switch input[i] {
		case '\x1b':
			i = skipEscape(input, i)
		case '\r':
			if i+1 < len(input) && input[i+1] == '\n' {
				i++
				continue
			}
			cursor = lineStart
			i++
		case '\n':
			out = append(out, '\n')
			lineStart = len(out)
			cursor = lineStart
			i++
		case '\b':
			if cursor > lineStart {
				cursor--
			}
			i++
		default:
			r, size := utf8.DecodeRuneInString(input[i:])
			if cursor < len(out) {
				out[cursor] = r
			} else {
				out = append(out, r)
			}
			cursor++
			i += size
		}
	}
	return string(out)
}

func skipEscape(s string, start int) int {
	n := len(s)
	if start+1 >= n {
		return n
	}
	switch s[start+1] {
	case '[':
		return skipCSI(s, start+2)
	case ']':
		return skipStringSequence(s, start+2, true)
	case 'P', 'X', '^', '_':
		return skipStringSequence(s, start+2, false)
	case '(', ')', '*', '+':
		return min(start+3, n)
	default:
		return min(start+2, n)
	}
}

func skipCSI(s string, i int) int {
	for i < len(s) {
		c := s[i]
		i++
		if c >= 0x40 && c <= 0x7e {
			return i
		}
	}
	return len(s)
}

func skipStringSequence(s string, i int, allowBEL bool) int {
	for i < len(s) {
		if allowBEL && s[i] == '\x07' {
			return i + 1
		}
		if s[i] == '\x1b' && i+1 < len(s) && s[i+1] == '\\' {
			return i + 2
		}
		i++
	}
	return len(s)
}
