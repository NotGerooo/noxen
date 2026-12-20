import { invoke } from "@tauri-apps/api/core";
import { applyAppearanceToDom, loadUiSettings, type UiSettings } from "./settingsStore";
import { DEFAULT_SKINS, loadOfficialDefaultTextures } from "./defaultSkins";
import { extractHeadFromSkin, getActiveAccount, hydrateAccountsFromDisk, saveAccountsState } from "./accountsStore";
const UI_KEY = "noxen-ui-settings-v1"; const USER_KEY = "noxen-username"; const SKIN_KEY = "noxen-pending-skin";
const UI_KEYS = ["theme","accentColor","accentName","cosmicBg","cosmicPreset","layoutMode","musicEnabled","musicVolume","startMaximized","launchBehavior","defaultLoader","showSnapshots","concurrentDownloads","autoManageJava"] as const;
export async function applyInstallPrefs(): Promise<void> {
  const raw = await invoke<Record<string, unknown> | null>("take_install_prefs");
  if (!raw || typeof raw !== "object") return;
  const merged: Record<string, unknown> = { ...(loadUiSettings() as unknown as Record<string, unknown>) };
  for (const k of UI_KEYS) if (raw[k] !== undefined) merged[k] = raw[k];
  try { localStorage.setItem(UI_KEY, JSON.stringify(merged)); } catch {}
  try { applyAppearanceToDom(merged as unknown as UiSettings); } catch {}
  if (typeof raw.username === "string" && /^[A-Za-z0-9_]{1,16}$/.test(raw.username)) { try { localStorage.setItem(USER_KEY, raw.username); } catch {} }
  if (typeof raw.skinId === "string" && (raw.skinModel === "default" || raw.skinModel === "slim")) {
    try { localStorage.setItem(SKIN_KEY, JSON.stringify({ id: raw.skinId, model: raw.skinModel })); } catch {}
  }
  try {
    const cur = await invoke<Record<string, unknown>>("load_launcher_settings");
    const next: Record<string, unknown> = { ...cur };
    if (typeof raw.memoryMb === "number" && Number.isFinite(raw.memoryMb)) next.memory_mb = Math.round(raw.memoryMb);
    if (typeof raw.concurrentDownloads === "number" && Number.isFinite(raw.concurrentDownloads)) next.concurrent_downloads = Math.round(raw.concurrentDownloads);
    if (typeof raw.autoManageJava === "boolean") next.auto_manage_java = raw.autoManageJava;
    await invoke("save_launcher_settings", { settings: next });
  } catch {}
}
export async function applyPendingSkin(): Promise<void> {
  let raw: string | null = null; try { raw = localStorage.getItem(SKIN_KEY); } catch { return; }
  if (!raw) return;
  let p: { id?: string; model?: string }; try { p = JSON.parse(raw) as { id?: string; model?: string }; } catch { try { localStorage.removeItem(SKIN_KEY); } catch {} return; }
  const skinId = typeof p.id === "string" ? p.id : "";
  const model: "default" | "slim" = p.model === "slim" ? "slim" : "default";
  if (!DEFAULT_SKINS.some(s => s.id === skinId)) { try { localStorage.removeItem(SKIN_KEY); } catch {} return; }
  try {
    const [textures, state] = await Promise.all([loadOfficialDefaultTextures(), hydrateAccountsFromDisk()]);
    const skinDataUrl = textures.skins[skinId]; if (!skinDataUrl) return;
    const headDataUrl = await extractHeadFromSkin(skinDataUrl);
    const active = getActiveAccount(state);
    saveAccountsState({ ...state, accounts: state.accounts.map(a => a.id === active.id ? { ...a, skinDataUrl, headDataUrl, model } : a) });
    try { localStorage.removeItem(SKIN_KEY); } catch {}
  } catch {}
}
