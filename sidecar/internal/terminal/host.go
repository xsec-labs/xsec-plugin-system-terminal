package terminal

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/xsec-labs/xsec-plugin-system-terminal/sidecar/pkg/hostsdk"
)

const (
	contextMethod        = "host.context.resolve"
	contextHandleMetaKey = hostsdk.ContextHandleMetaKey
	hostRequestTimeout   = 60 * time.Second
)

var terminalAgentKeys = map[string]string{
	"terminal_id":   "terminalId",
	"profile_id":    "profileId",
	"max_bytes":     "maxBytes",
	"wait_ms":       "waitMs",
	"until_regex":   "untilRegex",
	"until_idle_ms": "untilIdleMs",
}

// HostClient calls the Desktop Host through its loopback /plugin-host-rpc route via Host SDK v2.
type HostClient struct {
	sdk *hostsdk.Client
}

// NewHostClient validates endpoint and returns a Host SDK v2 backed client for it.
func NewHostClient(endpoint string) (*HostClient, error) {
	client, err := hostsdk.New(hostsdk.Config{
		Endpoint: endpoint,
		Timeout:  hostRequestTimeout,
	})
	if err != nil {
		return nil, fmt.Errorf("system-terminal Host RPC endpoint must be the local /plugin-host-rpc route: %w", err)
	}
	return &HostClient{sdk: client}, nil
}

// Context resolves handle for tool via host.context.resolve and validates the returned identity.
func (c *HostClient) Context(ctx context.Context, handle, tool string) (hostsdk.HostContext, error) {
	if strings.TrimSpace(handle) == "" {
		return hostsdk.HostContext{}, errors.New("system-terminal MCP requires a context handle")
	}
	resolved, err := c.sdk.ContextResolve(ctx, handle, tool)
	if err != nil {
		return hostsdk.HostContext{}, err
	}
	if err := validateHostContext(resolved, tool); err != nil {
		return hostsdk.HostContext{}, err
	}
	return resolved, nil
}

// Call invokes one Host SDK v2 terminal method with handle and returns the raw JSON result.
func (c *HostClient) Call(ctx context.Context, handle, method string, params json.RawMessage) (json.RawMessage, error) {
	if strings.TrimSpace(handle) == "" {
		return nil, errors.New("system-terminal MCP requires a context handle")
	}
	normalized, err := normalizeTerminalParams(params)
	if err != nil {
		return nil, err
	}
	raw, err := c.sdk.CallWithToken(ctx, handle, method, normalized)
	if err != nil {
		return nil, err
	}
	if len(raw) == 0 || string(bytes.TrimSpace(raw)) == "null" {
		return nil, errors.New("system-terminal Host RPC returned no result")
	}
	return raw, nil
}

func validateHostContext(hc hostsdk.HostContext, tool string) error {
	if hc.SessionID == "" || (hc.Role != "parent" && hc.Role != "sub") || hc.ArtifactSHA256 == "" || hc.CapabilityHash == "" {
		return errors.New("system-terminal Host RPC context is incomplete")
	}
	if tool != "" && tool != contextMethod && !slices.Contains(hc.AllowedTools, tool) {
		return errors.New("system-terminal MCP tool is not in the frozen allowlist")
	}
	return nil
}

func normalizeTerminalParams(raw json.RawMessage) (any, error) {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 || string(trimmed) == "null" {
		return map[string]any{}, nil
	}
	var obj map[string]any
	if err := json.Unmarshal(trimmed, &obj); err != nil {
		return nil, fmt.Errorf("system-terminal MCP arguments must be a JSON object: %w", err)
	}
	out := make(map[string]any, len(obj))
	for key, val := range obj {
		if key == "include_raw" {
			continue
		}
		mapped, err := mapTerminalKey(key, obj)
		if err != nil {
			return nil, err
		}
		out[mapped] = val
	}
	return out, nil
}

func mapTerminalKey(key string, obj map[string]any) (string, error) {
	camel, renamed := terminalAgentKeys[key]
	if !renamed {
		return key, nil
	}
	if _, both := obj[camel]; both {
		return "", fmt.Errorf("system-terminal MCP params carry both %s and %s", key, camel)
	}
	return camel, nil
}

func contextHandleFrom(meta map[string]any) string {
	handle, _ := meta[contextHandleMetaKey].(string)
	return handle
}

func unknownToolError(tool string) error {
	return fmt.Errorf("unknown system-terminal MCP tool: %s", tool)
}
