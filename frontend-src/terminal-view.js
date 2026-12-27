import { AUTO_COLLAPSE_WIDTH_PX, LIST_POLL_MS, errorText } from "./constants.js";
import {
  addTerminal,
  createPaneSet,
  removeTerminal,
  selectTerminal,
  splitExisting,
  syncTerminalList,
  visiblePanes,
} from "./pane-set.js";
import { shortShellName } from "./sidebar.js";
import { createTerminalPane } from "./terminal-pane.js";
import { followHostTheme, resolveColorMode } from "./theme.js";
import { buildShellDOM, measureInitialGrid } from "./view-dom.js";

function setError(v, message) {
  if (!v.ui) return;
  v.ui.errorText.textContent = message;
  v.ui.errorBar.hidden = !message;
}

function focusSelected(v) {
  const pane = v.panes.get(v.set.selected);
  if (pane) requestAnimationFrame(() => pane.focus());
}

function updateSidebarVisibility(v) {
  if (!v.ui || v.observe) return;
  const width = v.ui.shell.clientWidth;
  const shown =
    v.sidebarManual !== undefined
      ? v.sidebarManual
      : width === 0 || width >= AUTO_COLLAPSE_WIDTH_PX;
  v.sidebarShown = shown;
  v.ui.sidebar.setVisible(shown);
  v.ui.corner.hidden = shown;
  for (const pane of v.panes.values()) pane.fit(false);
}

function makePane(v, id) {
  return createTerminalPane({
    host: v.host,
    terminalId: id,
    mode: v.mode,
    observe: v.observe,
    onFocus: (focusedId) => {
      if (v.set.selected === focusedId) return;
      v.set.selected = focusedId;
      renderUI(v);
    },
    onExited: (exitedId) => {
      if (v.observe || v.stopped) return;
      v.rev += 1;
      removeTerminal(v.set, exitedId, false);
      renderUI(v);
      focusSelected(v);
    },
  });
}

function renderUI(v) {
  if (!v.ui || v.stopped) return;
  const activeIds = visiblePanes(v.set);
  const activeSet = new Set(activeIds);
  for (const [id, pane] of [...v.panes.entries()]) {
    if (!activeSet.has(id)) {
      v.panes.delete(id);
      void pane.dispose();
    }
  }
  const splitView = activeIds.length >= 2;
  for (const id of activeIds) {
    let pane = v.panes.get(id);
    if (!pane) {
      pane = makePane(v, id);
      v.panes.set(id, pane);
      v.ui.panesHost.append(pane.el);
      void pane.start().then(() => {
        if (v.set.selected === id) pane.focus();
      });
    } else if (pane.el.parentElement !== v.ui.panesHost) {
      v.ui.panesHost.append(pane.el);
    }
    pane.setDimmed(splitView && id !== v.set.selected);
  }
  v.ui.empty.hidden = activeIds.length > 0;
  v.ui.setEmptyOpening(v.opening);
  if (!v.observe) v.ui.sidebar.render(v.set, v.profiles, v.opening);
  requestAnimationFrame(() => {
    for (const pane of v.panes.values()) pane.fit(false);
  });
}

async function openNewTerminal(v, splitWithActive = false) {
  if (v.observe || v.stopped || v.opening || !v.ui) return;
  const startedAt = Date.now();
  v.opening = true;
  setError(v, "");
  v.ui.setEmptyOpening(true);
  v.ui.sidebar.render(v.set, v.profiles, true);
  console.info("system-terminal.open.started", { split: Boolean(splitWithActive) });
  try {
    const grid = measureInitialGrid(v.ui.panesHost);
    const handle = await v.host.request("host.terminal.open", grid);
    if (v.stopped) {
      await v.host.request("host.terminal.detach", { terminalId: handle.terminal_id });
      return;
    }
    console.info("system-terminal.open.completed", {
      terminalId: handle.terminal_id,
      elapsedMs: Date.now() - startedAt,
    });
    v.rev += 1;
    const splitWith = splitWithActive ? v.set.selected : "";
    addTerminal(v.set, handle, { select: true, splitWith });
    const pane = makePane(v, handle.terminal_id);
    v.panes.set(handle.terminal_id, pane);
    v.ui.panesHost.append(pane.el);
    renderUI(v);
    await pane.start({ skipAttach: true });
    focusSelected(v);
  } catch (err) {
    console.error("system-terminal.open.failed", {
      elapsedMs: Date.now() - startedAt,
      reason: errorText(err),
    });
    setError(v, `打开终端失败：${errorText(err)}`);
  } finally {
    v.opening = false;
    v.ui?.setEmptyOpening(false);
    renderUI(v);
  }
}

async function closeTerminalById(v, terminalId) {
  if (v.observe || v.stopped || !terminalId) return;
  const confirmed = await v.ui.confirmClose.ask(shortShellName(v.set.items.get(terminalId)));
  if (!confirmed || v.stopped) return;
  v.rev += 1;
  removeTerminal(v.set, terminalId, true);
  const pane = v.panes.get(terminalId);
  if (pane) {
    v.panes.delete(terminalId);
    void pane.dispose();
  }
  renderUI(v);
  focusSelected(v);
  try {
    await v.host.request("host.terminal.close", { terminalId });
    console.info("system-terminal.closed", { terminalId });
    setError(v, "");
  } catch (err) {
    v.set.gone.delete(terminalId); // 还在运行，下一次列表同步放回来
    setError(v, `终止终端失败：${errorText(err)}`);
    return;
  }
  // 终止掉最后一个终端后收起这个页签；期间用户又新建了终端就保留。
  if (v.set.ids.length > 0 || v.opening || v.stopped) return;
  try {
    await v.host.request("host.workspace.tool.close", {});
  } catch (err) {
    setError(v, `关闭页签失败：${errorText(err)}`);
  }
}

async function loadProfiles(v) {
  if (v.observe) return;
  try {
    const result = await v.host.request("host.terminal.profiles.list", {});
    const list = Array.isArray(result) ? result : result?.items ?? [];
    for (const item of list) {
      if (item?.id) v.profiles.set(item.id, item.label || item.id);
    }
    if (v.ui) v.ui.sidebar.render(v.set, v.profiles, v.opening);
  } catch (err) {
    console.warn("system-terminal.profiles.failed", { reason: errorText(err) });
  }
}

async function syncList(v, preferredId = "") {
  if (v.observe || v.stopped) return;
  const rev = v.rev;
  try {
    const result = await v.host.request("host.terminal.list", {});
    if (v.stopped) return;
    const empty = syncTerminalList(v.set, result?.items ?? [], {
      allowRemovals: rev === v.rev,
      preferredId,
    });
    const firstSync = !v.synced;
    v.synced = true;
    setError(v, "");
    if (firstSync && empty && !preferredId) {
      await openNewTerminal(v, false);
      return;
    }
    if (preferredId && !v.set.ids.includes(preferredId)) {
      addTerminal(v.set, { terminal_id: preferredId, state: "running" }, { select: true });
    }
    renderUI(v);
    if (firstSync) focusSelected(v);
  } catch (err) {
    if (!v.stopped) setError(v, `读取终端列表失败：${errorText(err)}`);
  }
}

async function mountView(v, root) {
  v.ui = buildShellDOM(root, {
    observe: v.observe,
    onNew: () => void openNewTerminal(v, false),
    onSplitNew: () => void openNewTerminal(v, true),
    onExpandSidebar: () => {
      v.sidebarManual = true;
      updateSidebarVisibility(v);
    },
    onCollapseSidebar: () => {
      v.sidebarManual = false;
      updateSidebarVisibility(v);
    },
    onSelect: (id) => {
      if (selectTerminal(v.set, id)) {
        renderUI(v);
        focusSelected(v);
      }
    },
    onSplitExisting: (id) => {
      if (splitExisting(v.set, id)) {
        renderUI(v);
        focusSelected(v);
      }
    },
    onClose: (id) => void closeTerminalById(v, id),
  });
  v.themeSub = followHostTheme(v.host, (nextMode) => {
    v.mode = nextMode;
    for (const pane of v.panes.values()) pane.setTheme(nextMode);
  });
  if (!v.observe) {
    v.shellObserver = new ResizeObserver(() => updateSidebarVisibility(v));
    v.shellObserver.observe(v.ui.shell);
    updateSidebarVisibility(v);
  }
  const entityId = v.host.context?.tool?.entityId || "";
  console.info("system-terminal.mount", { existing: Boolean(entityId), observe: v.observe });
  if (v.observe) {
    if (!entityId) return setError(v, "当前观察视图未绑定终端");
    addTerminal(v.set, { terminal_id: entityId, state: "running" }, { select: true });
    renderUI(v);
    return;
  }
  void loadProfiles(v);
  await syncList(v, entityId);
  v.pollTimer = setInterval(() => void syncList(v), LIST_POLL_MS);
}

async function disposeView(v) {
  v.stopped = true;
  clearInterval(v.pollTimer);
  v.shellObserver?.disconnect();
  v.themeSub?.dispose();
  v.themeSub = undefined;
  const activePanes = [...v.panes.values()];
  v.panes.clear();
  v.ui = undefined;
  console.debug("system-terminal.dispose", { count: activePanes.length });
  await Promise.all(activePanes.map((pane) => pane.dispose()));
}

export function terminalView(host) {
  const v = {
    host,
    observe: host.context?.workspace?.mode === "observe",
    set: createPaneSet(),
    panes: new Map(),
    profiles: new Map(),
    mode: resolveColorMode(),
    sidebarManual: undefined,
    sidebarShown: true,
    stopped: false,
    opening: false,
    synced: false,
    rev: 0,
    pollTimer: 0,
    themeSub: undefined,
    shellObserver: undefined,
    ui: undefined,
  };
  return {
    mount(root) {
      return mountView(v, root);
    },
    update(context) {
      const nextEntity = context?.tool?.entityId || "";
      if (!v.observe && nextEntity && nextEntity !== v.set.selected) {
        if (v.set.ids.includes(nextEntity)) {
          selectTerminal(v.set, nextEntity);
          renderUI(v);
          focusSelected(v);
        } else {
          void syncList(v, nextEntity);
        }
      }
      for (const pane of v.panes.values()) pane.fit(false);
    },
    dispose() {
      return disposeView(v);
    },
  };
}
