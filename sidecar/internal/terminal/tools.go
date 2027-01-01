package terminal

import (
	"encoding/json"

	"github.com/xsec-labs/xsec-plugin-system-terminal/sidecar/internal/mcpsdk"
)

type toolSpec struct {
	name        string
	description string
	method      string
	schema      string
}

var toolSpecs = []toolSpec{
	{"terminal_profiles", "Return the Host platform and available shell profiles.", "host.terminal.profiles.list", emptySchema},
	{"terminal_open", "Create a session-shared PTY and reveal it in the user bottom dock.", "host.terminal.open", openSchema},
	{"terminal_list", "List all system terminals in the current session.", "host.terminal.list", emptySchema},
	{"terminal_read", "Read non-consuming UTF-8 terminal output from an independent cursor. Returns ANSI-stripped text by default (set include_raw=true for raw stream) and supports until_regex/until_idle_ms waiting.", "host.terminal.read", readSchema},
	{"terminal_write", "Write raw terminal input, including control characters, without retries.", "host.terminal.write", writeSchema},
	{"terminal_resize", "Resize the PTY.", "host.terminal.resize", resizeSchema},
	{"terminal_reveal", "Reveal an existing hidden session terminal in the user bottom dock.", "host.terminal.reveal", terminalIDOnlySchema},
	{"terminal_close", "Explicitly terminate a terminal process and return its final state (including exit_code and exit_signal).", "host.terminal.close", closeSchema},
}

func toolDescriptors() []*mcpsdk.Tool {
	tools := make([]*mcpsdk.Tool, 0, len(toolSpecs))
	for _, spec := range toolSpecs {
		tools = append(tools, &mcpsdk.Tool{Name: spec.name, Description: spec.description, InputSchema: json.RawMessage(spec.schema)})
	}
	return tools
}

func hostMethod(tool string) (string, error) {
	for _, spec := range toolSpecs {
		if spec.name == tool {
			return spec.method, nil
		}
	}
	return "", unknownToolError(tool)
}

const emptySchema = `{"type":"object","additionalProperties":false}`

const openSchema = `{"type":"object","additionalProperties":false,"properties":{` +
	`"title":{"type":"string","maxLength":256},` +
	`"cwd":{"type":"string","maxLength":4096},` +
	`"profile_id":{"type":"string","maxLength":128},` +
	`"cols":{"type":"integer","minimum":20,"maximum":400},` +
	`"rows":{"type":"integer","minimum":2,"maximum":200}}}`

const terminalIDProperty = `"terminal_id":{"type":"string","minLength":1,"maxLength":128}`

const readSchema = `{"type":"object","additionalProperties":false,"required":["terminal_id"],"properties":{` +
	terminalIDProperty + `,` +
	`"cursor":{"type":"integer","minimum":0},` +
	`"max_bytes":{"type":"integer","minimum":1,"maximum":65536},` +
	`"wait_ms":{"type":"integer","minimum":0,"maximum":30000},` +
	`"until_regex":{"type":"string","minLength":1,"maxLength":512},` +
	`"until_idle_ms":{"type":"integer","minimum":0,"maximum":30000},` +
	`"include_raw":{"type":"boolean"}}}`

const writeSchema = `{"type":"object","additionalProperties":false,"required":["terminal_id","data"],"properties":{` +
	terminalIDProperty + `,` +
	`"data":{"type":"string","minLength":1,"maxLength":65536}}}`

const resizeSchema = `{"type":"object","additionalProperties":false,"required":["terminal_id","cols","rows"],"properties":{` +
	terminalIDProperty + `,` +
	`"cols":{"type":"integer","minimum":20,"maximum":400},` +
	`"rows":{"type":"integer","minimum":2,"maximum":200}}}`

const terminalIDOnlySchema = `{"type":"object","additionalProperties":false,"required":["terminal_id"],"properties":{` +
	terminalIDProperty + `}}`

const closeSchema = `{"type":"object","additionalProperties":false,"required":["terminal_id"],"properties":{` +
	terminalIDProperty + `,` +
	`"graceful":{"type":"boolean"}}}`
