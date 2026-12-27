package terminal

import (
	"bytes"
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"slices"
	"strings"
	"unicode/utf16"
)

type fieldKind int

const (
	kindString fieldKind = iota
	kindInt
	kindBool
)

type fieldRule struct {
	kind     fieldKind
	required bool
	min      int64
	max      int64
	isRegex  bool
}

var toolValidationRules = map[string]map[string]fieldRule{
	"terminal_profiles": {},
	"terminal_list":     {},
	"terminal_open": {
		"title":      {kind: kindString, min: 0, max: 256},
		"cwd":        {kind: kindString, min: 0, max: 4096},
		"profile_id": {kind: kindString, min: 0, max: 128},
		"cols":       {kind: kindInt, min: 20, max: 400},
		"rows":       {kind: kindInt, min: 2, max: 200},
	},
	"terminal_read": {
		"terminal_id":   {kind: kindString, required: true, min: 1, max: 128},
		"cursor":        {kind: kindInt, min: 0, max: 1 << 53},
		"max_bytes":     {kind: kindInt, min: 1, max: 65536},
		"wait_ms":       {kind: kindInt, min: 0, max: 30000},
		"until_regex":   {kind: kindString, min: 1, max: 512, isRegex: true},
		"until_idle_ms": {kind: kindInt, min: 0, max: 30000},
		"include_raw":   {kind: kindBool},
	},
	"terminal_write": {
		"terminal_id": {kind: kindString, required: true, min: 1, max: 128},
		"data":        {kind: kindString, required: true, min: 1, max: 65536},
	},
	"terminal_resize": {
		"terminal_id": {kind: kindString, required: true, min: 1, max: 128},
		"cols":        {kind: kindInt, required: true, min: 20, max: 400},
		"rows":        {kind: kindInt, required: true, min: 2, max: 200},
	},
	"terminal_reveal": {
		"terminal_id": {kind: kindString, required: true, min: 1, max: 128},
	},
	"terminal_close": {
		"terminal_id": {kind: kindString, required: true, min: 1, max: 128},
		"graceful":    {kind: kindBool},
	},
}

// validateToolArgs checks tool arguments against the published MCP schema before
// making any Host RPC call, preventing unknown keys from being silently dropped.
func validateToolArgs(tool string, raw json.RawMessage) (map[string]any, error) {
	rules, ok := toolValidationRules[tool]
	if !ok {
		return nil, unknownToolError(tool)
	}
	obj, err := parseArgsObject(raw)
	if err != nil {
		return nil, err
	}
	if err := checkUnknownKeys(tool, obj, rules); err != nil {
		return nil, err
	}
	if err := checkRequiredKeys(tool, obj, rules); err != nil {
		return nil, err
	}
	for key, val := range obj {
		if err := validateField(tool, key, val, rules[key]); err != nil {
			return nil, err
		}
	}
	return obj, nil
}

func parseArgsObject(raw json.RawMessage) (map[string]any, error) {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || string(trimmed) == "null" {
		return map[string]any{}, nil
	}
	var obj map[string]any
	if err := json.Unmarshal(trimmed, &obj); err != nil || obj == nil {
		return nil, fmt.Errorf("invalid arguments: expected a JSON object")
	}
	return obj, nil
}

func checkUnknownKeys(tool string, obj map[string]any, rules map[string]fieldRule) error {
	var unknown []string
	for key := range obj {
		if _, ok := rules[key]; !ok {
			unknown = append(unknown, key)
		}
	}
	if len(unknown) == 0 {
		return nil
	}
	slices.Sort(unknown)
	allowed := make([]string, 0, len(rules))
	for k := range rules {
		allowed = append(allowed, k)
	}
	slices.Sort(allowed)
	if len(allowed) == 0 {
		return fmt.Errorf("invalid arguments for %s: unknown field %q (tool accepts no parameters)", tool, strings.Join(unknown, ", "))
	}
	return fmt.Errorf("invalid arguments for %s: unknown field %q (allowed: %s)", tool, strings.Join(unknown, ", "), strings.Join(allowed, ", "))
}

func checkRequiredKeys(tool string, obj map[string]any, rules map[string]fieldRule) error {
	var missing []string
	for key, rule := range rules {
		if !rule.required {
			continue
		}
		if val, exists := obj[key]; !exists || val == nil {
			missing = append(missing, key)
		}
	}
	if len(missing) == 0 {
		return nil
	}
	slices.Sort(missing)
	return fmt.Errorf("invalid arguments for %s: missing required field %q", tool, strings.Join(missing, ", "))
}

func validateField(tool, key string, val any, rule fieldRule) error {
	if val == nil {
		return fmt.Errorf("invalid argument %q for %s: must not be null", key, tool)
	}
	switch rule.kind {
	case kindString:
		s, ok := val.(string)
		if !ok {
			return fmt.Errorf("invalid argument %q for %s: expected string", key, tool)
		}
		n := utf16Len(s)
		if int64(n) < rule.min || int64(n) > rule.max {
			return fmt.Errorf("invalid argument %q for %s: length must be between %d and %d", key, tool, rule.min, rule.max)
		}
		if rule.isRegex {
			if _, err := regexp.Compile(s); err != nil {
				return fmt.Errorf("invalid argument %q for %s: invalid regex: %w", key, tool, err)
			}
		}
	case kindInt:
		f, ok := val.(float64)
		if !ok || math.IsNaN(f) || math.IsInf(f, 0) || f != math.Trunc(f) {
			return fmt.Errorf("invalid argument %q for %s: expected integer", key, tool)
		}
		if f < float64(rule.min) || f > float64(rule.max) {
			return fmt.Errorf("invalid argument %q for %s: must be between %d and %d", key, tool, rule.min, rule.max)
		}
	case kindBool:
		if _, ok := val.(bool); !ok {
			return fmt.Errorf("invalid argument %q for %s: expected boolean", key, tool)
		}
	}
	return nil
}

func utf16Len(s string) int {
	n := 0
	for _, r := range s {
		n += utf16.RuneLen(r)
	}
	return n
}
