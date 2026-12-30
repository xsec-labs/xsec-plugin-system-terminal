// Command system-terminal-mcp is the packaged system-terminal MCP sidecar. It serves the Agent's terminal tools over stdio
// and calls the Desktop Host through its loopback /plugin-host-rpc route using Host SDK v2. It requires
// XSEC_PLUGIN_HOST_RPC_ENDPOINT and has no standalone mode.
package main

import (
	"context"
	"errors"
	"fmt"
	"os"
	"os/signal"
	"syscall"

	"github.com/xsec-labs/xsec-plugin-system-terminal/sidecar/internal/mcpsdk"
	"github.com/xsec-labs/xsec-plugin-system-terminal/sidecar/internal/terminal"
	"github.com/xsec-labs/xsec-plugins/sdk/go/hostsdk"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintf(os.Stderr, "Error: %v\n", err)
		os.Exit(1)
	}
}

func run() error {
	endpoint, ok := hostsdk.EndpointFromEnv()
	if !ok {
		return fmt.Errorf("system-terminal MCP requires %s", hostsdk.EndpointEnv)
	}
	host, err := terminal.NewHostClient(endpoint)
	if err != nil {
		return err
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	fmt.Fprintln(os.Stderr, "system_terminal_mcp.started")
	if err := terminal.NewServer(host).Run(ctx, &mcpsdk.StdioTransport{}); err != nil && !errors.Is(err, context.Canceled) {
		return err
	}
	return nil
}
