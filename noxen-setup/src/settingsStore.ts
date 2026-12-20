export type AppIconStyle = "gradient" | "obsidian" | "light";
export function loadUiSettings(): { appIconStyle?: AppIconStyle } {
  try { const raw = JSON.parse(localStorage.getItem("noxen-ui-settings-v1") || "{}"); return raw && typeof raw === "object" ? raw : {}; } catch { return {}; }
}
