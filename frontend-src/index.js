import { terminalSettings } from "./settings-view.js";
import { terminalView } from "./terminal-view.js";

export function activate(host) {
  console.debug("system-terminal.activate", { kind: host.context?.kind });
  if (host.context?.kind === "settings-page") return terminalSettings(host);
  return terminalView(host);
}
