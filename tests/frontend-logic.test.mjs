import assert from "node:assert/strict";
import test from "node:test";
import {
  addTerminal,
  createPaneSet,
  groupMark,
  removeTerminal,
  selectTerminal,
  splitExisting,
  syncTerminalList,
  visiblePanes,
} from "../frontend-src/pane-set.js";
import { clampGrid, stripReplayQueries } from "../frontend-src/pane-helpers.js";
import { shortShellName } from "../frontend-src/sidebar.js";

test("stripReplayQueries removes DA/DSR/OSC queries while keeping ANSI SGR and DECKPAM", () => {
  const input =
    "\x1b[34m#\x1b[0m \x1b[36mxiaosong\x1b[0m\x1b[6n\x1b[c\x1b[>0c\x1b]10;?\x07\x1b=$ ";
  const output = stripReplayQueries(input);
  assert.equal(output, "\x1b[34m#\x1b[0m \x1b[36mxiaosong\x1b[0m\x1b=$ ");
});

test("clampGrid enforces minimum cols and rows", () => {
  assert.deepEqual(clampGrid({ cols: 5, rows: 1 }), { cols: 20, rows: 4 });
  assert.deepEqual(clampGrid({ cols: 120, rows: 36 }), { cols: 120, rows: 36 });
});

test("shortShellName extracts crisp basename like VS Code", () => {
  assert.equal(shortShellName({ title: "/bin/zsh" }), "zsh");
  assert.equal(shortShellName({ title: "C:\\Windows\\System32\\pwsh.exe" }), "pwsh");
  assert.equal(shortShellName({ title: "bash" }), "bash");
  assert.equal(shortShellName({}), "终端");
});

test("paneSet tracks selection, splits up to 4 panes, and removals", () => {
  const set = createPaneSet();
  addTerminal(set, { terminal_id: "t1", title: "zsh", state: "running" });
  addTerminal(set, { terminal_id: "t2", title: "zsh", state: "running" }, { splitWith: "t1" });
  assert.deepEqual(visiblePanes(set), ["t1", "t2"]);
  assert.equal(groupMark(set, "t1"), "first");
  assert.equal(groupMark(set, "t2"), "last");

  addTerminal(set, { terminal_id: "t3", title: "bash", state: "running" }, { select: false });
  assert.equal(set.selected, "t2");
  splitExisting(set, "t3");
  assert.deepEqual(visiblePanes(set), ["t1", "t2", "t3"]);
  assert.equal(groupMark(set, "t2"), "mid");

  selectTerminal(set, "t1");
  assert.deepEqual(visiblePanes(set), ["t1", "t2", "t3"]);

  removeTerminal(set, "t2", true);
  assert.deepEqual(visiblePanes(set), ["t1", "t3"]);

  syncTerminalList(set, [
    { terminal_id: "t1", title: "zsh", state: "running" },
    { terminal_id: "t2", title: "zsh", state: "running" },
    { terminal_id: "t3", title: "bash", state: "exited" },
  ]);
  assert.deepEqual(set.ids, ["t1"]);
  assert.deepEqual(visiblePanes(set), ["t1"]);
});
