import { MAX_SPLIT_PANES } from "./constants.js";

function isRunning(handle) {
  return !handle?.state || handle.state === "running";
}

export function createPaneSet() {
  return {
    ids: [],
    selected: "",
    split: [],
    items: new Map(),
    gone: new Set(),
  };
}

export function visiblePanes(set) {
  if (set.split.length >= 2 && set.split.includes(set.selected)) {
    return [...set.split];
  }
  return set.selected ? [set.selected] : [];
}

export function groupMark(set, id) {
  if (set.split.length < 2) return "";
  const idx = set.split.indexOf(id);
  if (idx < 0) return "";
  if (idx === 0) return "first";
  if (idx === set.split.length - 1) return "last";
  return "mid";
}

export function isSplitFull(set, id) {
  return set.split.includes(id) || set.split.length >= MAX_SPLIT_PANES;
}

export function addTerminal(set, handle, options = {}) {
  const id = handle.terminal_id;
  set.gone.delete(id);
  set.items.set(id, handle);
  if (!set.ids.includes(id)) set.ids.push(id);
  if (options.splitWith && set.ids.includes(options.splitWith)) {
    if (!set.split.includes(options.splitWith)) {
      set.split = [options.splitWith];
    }
    if (!set.split.includes(id) && set.split.length < MAX_SPLIT_PANES) {
      set.split.push(id);
    }
  }
  if (options.select !== false || !set.selected) {
    set.selected = id;
  }
}

export function selectTerminal(set, id) {
  if (!set.ids.includes(id)) return false;
  set.selected = id;
  if (set.split.length >= 2 && !set.split.includes(id)) {
    set.split = [];
  }
  return true;
}

export function splitExisting(set, id) {
  if (!set.ids.includes(id)) return false;
  if (set.split.length < 2) {
    const base = set.selected && set.selected !== id ? [set.selected] : [];
    set.split = [...base, id];
  } else if (!set.split.includes(id) && set.split.length < MAX_SPLIT_PANES) {
    set.split.push(id);
  }
  set.selected = id;
  return true;
}

export function removeTerminal(set, id, markGone = false) {
  if (markGone) set.gone.add(id);
  const idx = set.ids.indexOf(id);
  if (idx >= 0) set.ids.splice(idx, 1);
  set.items.delete(id);
  set.split = set.split.filter((item) => item !== id);
  if (set.split.length < 2) set.split = [];
  if (set.selected === id) {
    set.selected = set.ids[Math.min(idx, set.ids.length - 1)] ?? "";
  }
  return set.ids.length === 0;
}

export function syncTerminalList(set, handles, options = {}) {
  const listed = new Set();
  const runningIds = [];
  for (const h of handles) {
    listed.add(h.terminal_id);
    if (set.gone.has(h.terminal_id)) continue;
    set.items.set(h.terminal_id, h);
    if (isRunning(h)) runningIds.push(h.terminal_id);
  }
  for (const id of [...set.gone]) {
    if (!listed.has(id)) set.gone.delete(id);
  }
  const runningSet = new Set(runningIds);
  if (options.allowRemovals !== false) {
    for (const id of [...set.ids]) {
      if (!runningSet.has(id)) removeTerminal(set, id, false);
    }
  }
  for (const id of runningIds) {
    if (!set.ids.includes(id)) set.ids.push(id);
  }
  if (!set.selected || !set.ids.includes(set.selected)) {
    const preferred = options.preferredId;
    set.selected =
      preferred && set.ids.includes(preferred) ? preferred : set.ids[0] ?? "";
  }
  return set.ids.length === 0;
}
