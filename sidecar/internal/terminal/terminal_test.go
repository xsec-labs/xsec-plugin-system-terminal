package terminal

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"slices"
	"strings"
	"testing"

	sdk "github.com/modelcontextprotocol/go-sdk/mcp"

	"github.com/xsec-labs/xsec-plugins/sdk/go/hostsdk"
)

const (
	testHandle  = "handle-1"
	testSession = "chat-1"
)

var testTools = []string{
	"terminal_profiles", "terminal_open", "terminal_list", "terminal_read", "terminal_write", "terminal_resize",
	"terminal_reveal", "terminal_close",
}

var allowedTools = []string{
	"terminal_profiles", "terminal_open", "terminal_list", "terminal_read", "terminal_write", "terminal_resize",
	"terminal_reveal",
}

func TestToolSurfaceIsTheEightTerminalTools(t *testing.T) {
	tools := toolDescriptors()
	got := make([]string, 0, len(tools))
	for _, tool := range tools {
		got = append(got, tool.Name)
		var schema map[string]any
		if err := json.Unmarshal(tool.InputSchema.(json.RawMessage), &schema); err != nil {
			t.Fatalf("%s schema is not JSON: %v", tool.Name, err)
		}
		if schema["type"] != "object" || schema["additionalProperties"] != false {
			t.Fatalf("%s schema must be a closed object: %v", tool.Name, schema)
		}
	}
	if !slices.Equal(got, testTools) {
		t.Fatalf("tool names = %v; want the eight terminal tools in order", got)
	}
}

func TestNoToolCarriesALeaseArgument(t *testing.T) {
	for _, tool := range toolDescriptors() {
		if strings.Contains(tool.Name, "control") {
			t.Errorf("%s is a control tool", tool.Name)
		}
		var schema struct {
			Properties map[string]json.RawMessage `json:"properties"`
			Required   []string                   `json:"required"`
		}
		if err := json.Unmarshal(tool.InputSchema.(json.RawMessage), &schema); err != nil {
			t.Fatalf("%s schema is not JSON: %v", tool.Name, err)
		}
		for _, arg := range []string{"control", "takeover"} {
			if _, ok := schema.Properties[arg]; ok || slices.Contains(schema.Required, arg) {
				t.Errorf("%s still has a %q argument", tool.Name, arg)
			}
		}
	}
}

func TestHostMethodsCoverEveryTool(t *testing.T) {
	for _, spec := range toolSpecs {
		method, err := hostMethod(spec.name)
		if err != nil || method != spec.method || !strings.HasPrefix(method, "host.terminal.") {
			t.Fatalf("hostMethod(%s) = %q, %v; want %q", spec.name, method, err, spec.method)
		}
	}
	if method, err := hostMethod("terminal_read"); err != nil || method != "host.terminal.read" {
		t.Fatalf("terminal_read maps to %q, %v", method, err)
	}
	if method, err := hostMethod("terminal_profiles"); err != nil || method != "host.terminal.profiles.list" {
		t.Fatalf("terminal_profiles maps to %q, %v", method, err)
	}
	if _, err := hostMethod("terminal_nope"); err == nil {
		t.Fatal("an unknown tool must have no Host method")
	}
}

// Attaching only reads the terminal: the panel stays hidden, and the user never sees what the Agent wanted to show.
func TestRevealShowsThePanelInsteadOfAttaching(t *testing.T) {
	if got, err := hostMethod("terminal_reveal"); err != nil || got != "host.terminal.reveal" {
		t.Fatalf("terminal_reveal calls %q, %v", got, err)
	}
}

func TestHostEndpointMustBeLoopbackRoute(t *testing.T) {
	valid := []string{"http://127.0.0.1:43123/plugin-host-rpc"}
	invalid := []string{
		"https://127.0.0.1:43123/plugin-host-rpc",
		"http://localhost:43123/plugin-host-rpc",
		"http://127.0.0.1/plugin-host-rpc",
		"http://127.0.0.1:0/plugin-host-rpc",
		"http://127.0.0.1:43123/other",
		"http://127.0.0.1:43123/plugin-host-rpc?x=1",
		"http://127.0.0.1:43123/plugin-host-rpc#frag",
		"http://user:pw@127.0.0.1:43123/plugin-host-rpc",
		"",
	}
	for _, endpoint := range valid {
		if _, err := NewHostClient(endpoint); err != nil {
			t.Fatalf("NewHostClient(%q): %v", endpoint, err)
		}
	}
	for _, endpoint := range invalid {
		if _, err := NewHostClient(endpoint); err == nil {
			t.Fatalf("NewHostClient(%q) accepted an endpoint outside the loopback route", endpoint)
		}
	}
}

func TestHostContextRoleAndAllowlistRules(t *testing.T) {
	complete := hostsdk.Context{
		SessionID: testSession, Role: "parent", ArtifactSHA256: "sha-1", CapabilityHash: "cap-1",
		AllowedTools: []string{"terminal_read"},
	}
	if err := validateHostContext(complete, "terminal_read"); err != nil {
		t.Fatalf("complete context for an allowed tool: %v", err)
	}
	if err := validateHostContext(complete, "terminal_close"); err == nil {
		t.Fatal("a tool outside the allowlist must be refused")
	}
	sub := complete
	sub.Role = "sub"
	if err := validateHostContext(sub, "terminal_read"); err != nil {
		t.Fatalf("sub role context: %v", err)
	}
	for name, mutate := range map[string]func(*hostsdk.Context){
		"role":       func(c *hostsdk.Context) { c.Role = "admin" },
		"session":    func(c *hostsdk.Context) { c.SessionID = "" },
		"artifact":   func(c *hostsdk.Context) { c.ArtifactSHA256 = "" },
		"capability": func(c *hostsdk.Context) { c.CapabilityHash = "" },
	} {
		broken := complete
		mutate(&broken)
		if err := validateHostContext(broken, "terminal_read"); err == nil {
			t.Fatalf("broken %s context must be rejected", name)
		}
	}
}

func TestNormalizeTerminalParams(t *testing.T) {
	got, err := normalizeTerminalParams(json.RawMessage(`{"terminal_id":"t1","max_bytes":1024,"wait_ms":500}`))
	if err != nil {
		t.Fatalf("normalizeTerminalParams: %v", err)
	}
	obj := got.(map[string]any)
	if obj["terminalId"] != "t1" || obj["maxBytes"] != float64(1024) || obj["waitMs"] != float64(500) {
		t.Fatalf("normalized = %#v", obj)
	}
	if _, err := normalizeTerminalParams(json.RawMessage(`{"terminal_id":"t1","terminalId":"t2"}`)); err == nil {
		t.Fatal("conflicting snake_case and camelCase keys must fail")
	}
	got2, err := normalizeTerminalParams(json.RawMessage(`{"terminal_id":"t1","until_regex":"OK","until_idle_ms":250,"include_raw":true}`))
	if err != nil {
		t.Fatalf("normalizeTerminalParams new keys: %v", err)
	}
	obj2 := got2.(map[string]any)
	if obj2["untilRegex"] != "OK" || obj2["untilIdleMs"] != float64(250) {
		t.Fatalf("normalized new keys = %#v", obj2)
	}
	if _, exists := obj2["include_raw"]; exists {
		t.Fatalf("include_raw must not be forwarded to Host: %#v", obj2)
	}
}

func TestStripANSIAndFormatReadResponse(t *testing.T) {
	raw := "\x1b]0;zsh\x07\x1b[?2004h\x1b[32mhello\x1b[0m\r\nabc\bd\r\n10%\r50%\r100%"
	if got := stripANSI(raw); got != "hello\nabd\n100%" {
		t.Fatalf("stripANSI = %q, want %q", got, "hello\nabd\n100%")
	}

	hostPayload := json.RawMessage(`{"data":"\u001b[32mOK\u001b[0m\r\n","next_cursor":12,"state":"running","matched":true}`)
	cleanRaw, err := formatReadResponse(hostPayload, false)
	if err != nil {
		t.Fatalf("formatReadResponse clean: %v", err)
	}
	var clean map[string]any
	if err := json.Unmarshal(cleanRaw, &clean); err != nil {
		t.Fatalf("unmarshal clean: %v", err)
	}
	if clean["text"] != "OK\n" || clean["data"] != nil || clean["raw"] != nil || clean["matched"] != true {
		t.Fatalf("clean payload = %#v", clean)
	}

	withRawBytes, err := formatReadResponse(hostPayload, true)
	if err != nil {
		t.Fatalf("formatReadResponse with raw: %v", err)
	}
	var withRaw map[string]any
	if err := json.Unmarshal(withRawBytes, &withRaw); err != nil {
		t.Fatalf("unmarshal withRaw: %v", err)
	}
	if withRaw["text"] != "OK\n" || withRaw["raw"] != "\x1b[32mOK\x1b[0m\r\n" {
		t.Fatalf("withRaw payload = %#v", withRaw)
	}
}

func TestValidationRejectsUnknownFieldBeforeReachingHostRPC(t *testing.T) {
	calls := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		handleLoopbackHostRPC(w, r)
	}))
	t.Cleanup(server.Close)
	host, err := NewHostClient(server.URL + "/plugin-host-rpc")
	if err != nil {
		t.Fatalf("NewHostClient: %v", err)
	}
	mcpServer := NewServer(host)
	clientTransport, serverTransport := sdk.NewInMemoryTransports()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go mcpServer.Run(ctx, serverTransport)

	client := sdk.NewClient(&sdk.Implementation{Name: "terminal-test", Version: "0"}, nil)
	session, err := client.Connect(ctx, clientTransport, nil)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer session.Close()

	meta := map[string]any{hostsdk.ContextHandleMetaKey: testHandle}
	badOpen, err := session.CallTool(ctx, &sdk.CallToolParams{
		Name: "terminal_open", Arguments: map[string]any{"profile": "zsh"}, Meta: meta,
	})
	if err != nil || !badOpen.IsError {
		t.Fatalf("unknown field profile = %+v, %v; want tool error", badOpen, err)
	}
	var errPayload struct {
		Error string `json:"error"`
	}
	if err := json.Unmarshal([]byte(badOpen.Content[0].(*sdk.TextContent).Text), &errPayload); err != nil {
		t.Fatalf("unmarshal tool error: %v", err)
	}
	if !strings.Contains(errPayload.Error, `"profile"`) || !strings.Contains(errPayload.Error, "profile_id") {
		t.Fatalf("error should mention unknown field and allowed profile_id: %s", errPayload.Error)
	}
	badRegex, err := session.CallTool(ctx, &sdk.CallToolParams{
		Name: "terminal_read", Arguments: map[string]any{"terminal_id": "t1", "until_regex": "[bad"}, Meta: meta,
	})
	if err != nil || !badRegex.IsError {
		t.Fatalf("invalid until_regex = %+v, %v; want tool error", badRegex, err)
	}
	if calls != 0 {
		t.Fatalf("validation failures must not invoke Host RPC; got %d calls", calls)
	}
}

func TestHostClientCallsLoopbackHostV2(t *testing.T) {
	host := newLoopbackHost(t)
	ctx := context.Background()

	hc, err := host.Context(ctx, testHandle, "terminal_read")
	if err != nil || hc.SessionID != testSession || hc.Role != "parent" {
		t.Fatalf("Context = %+v, %v", hc, err)
	}
	if _, err := host.Context(ctx, "wrong-handle", "terminal_read"); err == nil || !strings.Contains(err.Error(), "403") {
		t.Fatalf("a wrong handle must be refused by the Host: %v", err)
	}
	if _, err := host.Call(ctx, "", "host.terminal.read", nil); err == nil {
		t.Fatal("an empty handle must not reach the Host")
	}
	if _, err := host.Call(ctx, testHandle, "host.terminal.read", json.RawMessage(`{"terminal_id":"missing"}`)); err == nil || !strings.Contains(err.Error(), "terminal not found") {
		t.Fatalf("a Host error must surface as an error: %v", err)
	}
}

func TestMCPServerOverInMemoryTransport(t *testing.T) {
	server := NewServer(newLoopbackHost(t))
	clientTransport, serverTransport := sdk.NewInMemoryTransports()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go server.Run(ctx, serverTransport)

	client := sdk.NewClient(&sdk.Implementation{Name: "terminal-test", Version: "0"}, nil)
	session, err := client.Connect(ctx, clientTransport, nil)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	defer session.Close()

	tools, err := session.ListTools(ctx, nil)
	if err != nil || len(tools.Tools) != len(testTools) {
		t.Fatalf("list tools = %d, %v; want %d", len(tools.Tools), err, len(testTools))
	}

	meta := map[string]any{hostsdk.ContextHandleMetaKey: testHandle}
	read, err := session.CallTool(ctx, &sdk.CallToolParams{Name: "terminal_read", Arguments: map[string]any{"terminal_id": "t1"}, Meta: meta})
	if err != nil || read.IsError {
		t.Fatalf("terminal_read = %+v, %v", read, err)
	}
	if text := read.Content[0].(*sdk.TextContent).Text; !strings.Contains(text, `"terminalId":"t1"`) || !strings.Contains(text, "host.terminal.read") {
		t.Fatalf("terminal_read payload = %s", text)
	}

	noHandle, err := session.CallTool(ctx, &sdk.CallToolParams{Name: "terminal_list", Arguments: map[string]any{}})
	if err != nil || !noHandle.IsError {
		t.Fatalf("call without a handle = %+v, %v; want a tool error", noHandle, err)
	}
	closed, err := session.CallTool(ctx, &sdk.CallToolParams{
		Name: "terminal_close", Arguments: map[string]any{"terminal_id": "t1"}, Meta: meta,
	})
	if err != nil || !closed.IsError || !strings.Contains(closed.Content[0].(*sdk.TextContent).Text, "allowlist") {
		t.Fatalf("terminal_close outside the allowlist = %+v, %v; want an allowlist tool error", closed, err)
	}
}

func newLoopbackHost(t *testing.T) *HostClient {
	t.Helper()
	server := httptest.NewServer(http.HandlerFunc(handleLoopbackHostRPC))
	t.Cleanup(server.Close)
	host, err := NewHostClient(server.URL + "/plugin-host-rpc")
	if err != nil {
		t.Fatalf("NewHostClient: %v", err)
	}
	return host
}

func handleLoopbackHostRPC(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	if r.Header.Get("Authorization") != "Bearer "+testHandle {
		w.WriteHeader(http.StatusForbidden)
		io.WriteString(w, `{"jsonrpc":"2.0","id":1,"error":{"code":-32001,"message":"forbidden"}}`)
		return
	}
	var call struct {
		Method string          `json:"method"`
		Params json.RawMessage `json:"params"`
	}
	if err := json.NewDecoder(r.Body).Decode(&call); err != nil {
		w.WriteHeader(http.StatusBadRequest)
		return
	}
	if call.Method == "host.context.resolve" {
		writeResult(w, hostsdk.Context{
			PluginID: "com.xsec.system-terminal", SessionID: testSession, Role: "parent",
			ArtifactSHA256: "sha-1", CapabilityHash: "cap-1", AllowedTools: allowedTools,
		})
		return
	}
	if bytes.Contains(call.Params, []byte(`"missing"`)) {
		io.WriteString(w, `{"jsonrpc":"2.0","id":1,"error":{"code":-32000,"message":"terminal not found"}}`)
		return
	}
	writeResult(w, map[string]any{"method": call.Method, "params": call.Params})
}

func writeResult(w http.ResponseWriter, result any) {
	json.NewEncoder(w).Encode(map[string]any{"jsonrpc": "2.0", "id": 1, "result": result})
}
