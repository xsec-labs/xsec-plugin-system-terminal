// Package terminal is the system-terminal MCP sidecar. It serves the eight Agent terminal tools over stdio.
// Each call is authorized via Host SDK v2 (host.context.resolve) and forwarded to the matching host.terminal.* method.
// The sidecar holds no terminal state and no shell: the Host owns the PTYs and the audit.
package terminal

import (
	"bytes"
	"context"
	"encoding/json"

	"github.com/xsec-labs/xsec-plugin-system-terminal/sidecar/internal/mcpsdk"
	"github.com/xsec-labs/xsec-plugins/sdk/go/hostsdk"
)

const (
	serverName = "system-terminal-mcp"
	// Version is the sidecar version reported in the MCP initialize result.
	Version = "4.5.2"
)

// Server is the system-terminal MCP server forwarding each tool call through the Desktop Host.
type Server struct {
	host *HostClient
	mcp  *mcpsdk.StdioServer
}

// NewServer builds the server over host. A sidecar always runs hosted: there is no standalone mode.
func NewServer(host *HostClient) *Server {
	s := &Server{host: host}
	s.mcp = mcpsdk.NewStdioServer(&mcpsdk.Implementation{Name: serverName, Version: Version}, &mcpsdk.ServerOptions{
		Capabilities: &mcpsdk.ServerCapabilities{Tools: &mcpsdk.ToolCapabilities{}},
	})
	for _, descriptor := range toolDescriptors() {
		s.mcp.AddTool(descriptor, s.handleCall)
	}
	return s
}

// Run serves the sidecar over transport until the peer disconnects or ctx ends.
func (s *Server) Run(ctx context.Context, transport mcpsdk.Transport) error {
	return s.mcp.Run(ctx, transport)
}

func (s *Server) handleCall(ctx context.Context, request *mcpsdk.CallToolRequest) (*mcpsdk.CallToolResult, error) {
	payload, err := s.execute(ctx, request)
	if err != nil {
		return toolError(err.Error()), nil
	}
	return toolResult(payload), nil
}

func (s *Server) execute(ctx context.Context, request *mcpsdk.CallToolRequest) (json.RawMessage, error) {
	tool := request.Params.Name
	method, err := hostMethod(tool)
	if err != nil {
		return nil, err
	}
	args := argumentsObject(request.Params.Arguments)
	validated, err := validateToolArgs(tool, args)
	if err != nil {
		return nil, err
	}
	handle := hostsdk.Handle(request.Params.Meta)
	if _, err := s.host.Context(ctx, handle, tool); err != nil {
		return nil, err
	}
	payload, err := s.host.Call(ctx, handle, method, args)
	if err != nil {
		return nil, err
	}
	if tool == "terminal_read" {
		includeRaw, _ := validated["include_raw"].(bool)
		return formatReadResponse(payload, includeRaw)
	}
	return payload, nil
}

func formatReadResponse(payload json.RawMessage, includeRaw bool) (json.RawMessage, error) {
	var obj map[string]any
	if err := json.Unmarshal(payload, &obj); err != nil || obj == nil {
		return payload, nil
	}
	raw, ok := obj["data"].(string)
	if !ok {
		return payload, nil
	}
	delete(obj, "data")
	obj["text"] = stripANSI(raw)
	if includeRaw {
		obj["raw"] = raw
	}
	encoded, err := json.Marshal(obj)
	if err != nil {
		return nil, err
	}
	return encoded, nil
}

func argumentsObject(arguments json.RawMessage) json.RawMessage {
	trimmed := bytes.TrimSpace(arguments)
	if len(trimmed) == 0 || string(trimmed) == "null" {
		return json.RawMessage(`{}`)
	}
	return arguments
}

func toolResult(payload json.RawMessage) *mcpsdk.CallToolResult {
	return &mcpsdk.CallToolResult{Content: []mcpsdk.Content{&mcpsdk.TextContent{Text: string(payload)}}}
}

func toolError(message string) *mcpsdk.CallToolResult {
	text, _ := json.Marshal(map[string]string{"error": message})
	return &mcpsdk.CallToolResult{
		Content: []mcpsdk.Content{&mcpsdk.TextContent{Text: string(text)}},
		IsError: true,
	}
}
