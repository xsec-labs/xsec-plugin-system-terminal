from __future__ import annotations

import json
import re
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
FRONTEND = ROOT / "com.xsec.desktop" / "frontend" / "index.js"
FRONTEND_SRC = ROOT / "frontend-src"
MAX_FRONTEND_BYTES = 4 * 1024 * 1024
EXPECTED_TOOLS = {
    "terminal-profiles": "terminal_profiles",
    "terminal-open": "terminal_open",
    "terminal-list": "terminal_list",
    "terminal-read": "terminal_read",
    "terminal-write": "terminal_write",
    "terminal-resize": "terminal_resize",
    "terminal-reveal": "terminal_reveal",
    "terminal-close": "terminal_close",
}
MUTATIONS = {
    "host.terminal.write",
    "host.terminal.resize",
    "host.terminal.close",
}
REMOVED_CONTROL_METHODS = {
    "host.terminal.control.status",
    "host.terminal.control.acquire",
    "host.terminal.control.release",
}
CONTROL_LEASE = r"(?i)control(?!s\b)"


def read_frontend_sources() -> dict[str, str]:
    return {
        path.name: path.read_text(encoding="utf-8")
        for path in sorted(FRONTEND_SRC.glob("*.js"))
    }


class SystemTerminalMcpContractTests(unittest.TestCase):
    def setUp(self) -> None:
        self.manifest = json.loads((ROOT / "plugin.json").read_text(encoding="utf-8"))
        self.mcp = json.loads((ROOT / "mcp.json").read_text(encoding="utf-8"))
        self.bundle = FRONTEND.read_text(encoding="utf-8")
        self.sources = read_frontend_sources()
        self.combined_source = "\n".join(self.sources.values())

    def test_plugin_declares_one_mcp_one_skill_and_eight_parent_sub_tools(self) -> None:
        extension = self.manifest["extensions"]["com.xsec.desktop"]
        metadata = json.loads((ROOT / ".codex-plugin/plugin.json").read_text(encoding="utf-8"))
        self.assertEqual(self.manifest["name"], "com.xsec.system-terminal")
        self.assertEqual(self.manifest["version"], "4.5.0")
        self.assertEqual(metadata["name"], self.manifest["name"])
        self.assertEqual(metadata["version"], self.manifest["version"])
        self.assertEqual(extension["displayName"], "系统终端")
        self.assertEqual(extension["contributes"]["workspaceTools"]["system-terminal"]["title"], "系统终端")
        self.assertEqual(extension["contributes"]["workspaceTools"]["system-terminal"]["policy"], "singleton")
        self.assertEqual(extension["engines"]["pluginApi"], "^2.1.0")
        self.assertTrue((ROOT / "skills/system-terminal/SKILL.md").is_file())
        bindings = extension["contributes"]["agentTools"]
        self.assertEqual(
            {binding: value["mcpTool"] for binding, value in bindings.items()},
            EXPECTED_TOOLS,
        )
        for binding in bindings.values():
            self.assertEqual(binding["roles"], ["parent", "sub"])
            self.assertEqual(binding["mcpServer"], "system-terminal")
            self.assertEqual(binding["workspaceToolId"], "system-terminal")
            self.assertEqual(binding["permission"], "terminal.shell:session.agent")
            self.assertIn(binding["permission"], extension["permissions"])

    def test_mcp_entrypoint_is_the_platform_native_sidecar(self) -> None:
        server = self.mcp["mcpServers"]["system-terminal"]
        self.assertEqual(server["type"], "stdio")
        self.assertEqual(server["command"], "./bin/system-terminal-mcp")
        self.assertEqual(server["cwd"], "${PLUGIN_DATA}")

    def test_frontend_exports_the_activator_inline(self) -> None:
        self.assertRegex(self.bundle, r"(?m)^export function activate\(host\) \{")
        self.assertEqual(len(re.findall(r"^export\b", self.bundle, re.MULTILINE)), 1)
        self.assertLess(FRONTEND.stat().st_size, MAX_FRONTEND_BYTES)

    def test_both_views_return_the_full_lifecycle(self) -> None:
        terminal = self.sources["terminal-view.js"].split("export function terminalView(", 1)[1]
        settings = self.sources["settings-view.js"].split("export function terminalSettings(", 1)[1]
        for body in (terminal, settings):
            for method in ("mount", "update", "dispose"):
                self.assertRegex(body, rf"(?m)^    {method}\(")

    def test_frontend_uses_cursor_reads_and_detaches_without_terminating(self) -> None:
        pane = self.sources["terminal-pane.js"]
        self.assertIn('host.request("host.terminal.attach", {', pane)
        self.assertIn('host.request("host.terminal.read", {', pane)
        self.assertIn("p.cursor = result.next_cursor", pane)
        self.assertIn("result.truncated", pane)
        dispose = pane.split("async function disposePane(", 1)[1].split("\n}\n", 1)[0]
        self.assertIn('host.request("host.terminal.detach", { terminalId: p.terminalId })', dispose)
        self.assertNotIn('host.request("host.terminal.close"', dispose)

    def test_frontend_uses_host_validated_terminal_operations(self) -> None:
        methods = set(re.findall(r'host\.request\("(host\.[^"]+)"', self.combined_source))
        bundle_methods = set(re.findall(r'request\("(host\.[^"]+)"', self.bundle))
        declared = self.manifest["extensions"]["com.xsec.desktop"]["frontendApi"]["methods"]
        self.assertTrue(methods <= set(declared))
        self.assertTrue(bundle_methods <= set(declared))
        checked = set()
        for method_expression, payload in re.findall(
            r'host\.request\(([^,\n]+),\s*\{([^{}]*)\}\)',
            self.combined_source,
            re.DOTALL,
        ):
            targets = set(re.findall(r'"(host\.terminal\.[^"]+)"', method_expression))
            mutations = targets & MUTATIONS
            if mutations:
                self.assertRegex(payload, r"\bterminalId\b")
                self.assertNotRegex(payload, CONTROL_LEASE)
                checked.update(mutations)
        self.assertEqual(checked, MUTATIONS)
        for method in MUTATIONS:
            self.assertEqual(declared[method]["capability"], "terminal.shell")
            self.assertEqual(declared[method]["binding"], "session")
        self.assertFalse(REMOVED_CONTROL_METHODS & set(declared))
        self.assertNotRegex(self.combined_source, CONTROL_LEASE)
        for removed in REMOVED_CONTROL_METHODS:
            self.assertNotIn(removed, self.bundle)

    def test_settings_save_waits_for_a_successful_read(self) -> None:
        settings = self.sources["settings-view.js"]
        save = settings.split("async function saveDefaultShell(", 1)[1].split("\n}\n", 1)[0]
        self.assertIn("if (!state.ready) return;", save)
        self.assertIn("state.controls.save.disabled = true;", settings)
        load = settings.split("async function loadSettings(", 1)[1].split("\n}\n", 1)[0]
        before_read, found, after_read = load.partition('host.request("host.config.get"')
        self.assertTrue(found)
        self.assertNotIn("state.ready = true;", before_read)
        self.assertIn("state.ready = true;", after_read)
        self.assertIn("state.ready = false;", load.split("catch", 1)[1])

    def test_control_lease_pattern_catches_lease_names_but_not_the_ui_object(self) -> None:
        for lease in ("controlLease", "terminal_control_status", "requestControl", "control"):
            self.assertRegex(lease, CONTROL_LEASE)
        for ui in ("const controls = state.controls;", "state.controls.save.disabled"):
            self.assertNotRegex(ui, CONTROL_LEASE)

    def test_frontend_and_skill_follow_the_declared_contract(self) -> None:
        self.assertTrue(FRONTEND.is_file())
        self.assertGreater(FRONTEND.stat().st_size, 10_000)
        skill = (ROOT / "skills/system-terminal/SKILL.md").read_text(encoding="utf-8")
        self.assertTrue(skill.startswith("---\nname: system-terminal\n"))
        self.assertIn("tools/list", skill)
        self.assertIn("terminal_reveal", skill)
        self.assertNotIn("terminal_control", skill)


if __name__ == "__main__":
    unittest.main()
