import { createEl, errorText } from "./constants.js";
import { FULL_STYLES } from "./styles.js";
import { followHostTheme } from "./theme.js";

async function loadSettings(host, state) {
  const controls = state.controls;
  if (!controls) return;
  try {
    const rawSettings = await host.request("host.config.get", { key: "settings" });
    const settings =
      rawSettings?.value && typeof rawSettings.value === "object"
        ? rawSettings.value
        : rawSettings;
    controls.profile.replaceChildren(new Option("系统默认", ""));
    for (const profile of settings.profiles ?? []) {
      controls.profile.append(new Option(profile.label ?? profile.id, profile.id));
    }
    controls.profile.value = settings.configuredProfileId ?? "";
    const fixed = settings.platform !== "windows";
    controls.profile.disabled = fixed;
    controls.save.disabled = fixed;
    controls.info.textContent = fixed
      ? "macOS 和 Linux 使用当前帐户的系统登录 Shell。"
      : `当前默认 Shell：${settings.effectiveProfileId ?? "系统默认"}`;
    state.ready = true;
  } catch (reason) {
    state.ready = false;
    controls.profile.disabled = true;
    controls.save.disabled = true;
    controls.info.textContent = `读取设置失败：${errorText(reason)}`;
  }
}

async function saveDefaultShell(host, state) {
  if (!state.ready) return;
  const controls = state.controls;
  if (controls.save.disabled) return;
  try {
    await host.request("host.config.set", {
      key: "settings",
      value: { profileId: controls.profile.value || null },
    });
    controls.info.textContent = "默认 Shell 已保存，仅影响之后新建的终端。";
  } catch (reason) {
    controls.info.textContent = `保存设置失败：${errorText(reason)}`;
  }
}

export function terminalSettings(host) {
  const state = { controls: undefined, ready: false, theme: undefined };
  return {
    mount(root) {
      root.replaceChildren(createEl("style", "", FULL_STYLES));
      const page = createEl("main", "settings-page");
      const head = createEl("div", "settings-head", "系统终端 MCP 设置");
      const body = createEl("div", "settings-body");
      const label = createEl("label", "", "默认 Shell");
      const profile = createEl("select");
      const save = createEl("button", "", "保存默认 Shell");
      save.type = "button";
      const info = createEl("div", "settings-notice");
      label.append(profile);
      body.append(label, save, info);
      page.append(head, body);
      root.append(page);
      state.controls = { profile, save, info };
      state.controls.profile.disabled = true;
      state.controls.save.disabled = true;
      save.onclick = () => void saveDefaultShell(host, state);
      state.theme = followHostTheme(host);
      return loadSettings(host, state);
    },
    update() {
      return loadSettings(host, state);
    },
    dispose() {
      state.theme?.dispose();
      state.theme = undefined;
    },
  };
}
