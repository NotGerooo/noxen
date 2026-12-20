export type SkTheme = "system" | "light" | "dark" | "oled";
export type SkLayout = "modern" | "classic";
export type CosmicPreset = "nebula" | "aurora" | "supernova" | "accent";
export type LaunchBehavior = "minimize" | "hide" | "keep";
export type SkinModel = "default" | "slim";
export type StepId = "welcome" | "profile" | "folder" | "appearance" | "audioWindow" | "game" | "summary";
export interface StepConfig { id: StepId; label: string; skippable: boolean; }
export const STEPS: StepConfig[] = [
  { id: "welcome", label: "Bienvenida", skippable: false },
  { id: "profile", label: "Perfil", skippable: true },
  { id: "folder", label: "Carpeta", skippable: false },
  { id: "appearance", label: "Apariencia", skippable: true },
  { id: "audioWindow", label: "Sonido", skippable: true },
  { id: "game", label: "Juego", skippable: true },
  { id: "summary", label: "Resumen", skippable: false }
];
export interface SkinDef { id: string; name: string; model: SkinModel; url: string; }
export const SKINS: SkinDef[] = [
  { id: "steve", name: "Steve", model: "default", url: "/skins/steve.png" },
  { id: "alex", name: "Alex", model: "slim", url: "/skins/alex.png" },
  { id: "noor", name: "Noor", model: "slim", url: "/skins/noor.png" },
  { id: "sunny", name: "Sunny", model: "default", url: "/skins/sunny.png" },
  { id: "ari", name: "Ari", model: "slim", url: "/skins/ari.png" },
  { id: "efe", name: "Efe", model: "slim", url: "/skins/efe.png" },
  { id: "kai", name: "Kai", model: "default", url: "/skins/kai.png" },
  { id: "makena", name: "Makena", model: "slim", url: "/skins/makena.png" },
  { id: "zuri", name: "Zuri", model: "default", url: "/skins/zuri.png" }
];
export const ACCENT_PRESETS: { name: string; color: string }[] = [
  { name: "Clásico", color: "#8b6eff" }, { name: "Carmesí", color: "#ef4444" }, { name: "Terracota", color: "#9a4c32" },
  { name: "Ámbar", color: "#eab308" }, { name: "Lima", color: "#84cc16" }, { name: "Esmeralda", color: "#22c55e" },
  { name: "Cian", color: "#06b6d4" }, { name: "Cobalto", color: "#3b82f6" }, { name: "Arena", color: "#d6c4a0" },
  { name: "Lavanda", color: "#c4b5fd" }, { name: "Magenta", color: "#d946ef" }
];
export const THEME_OPTIONS: { id: SkTheme; label: string }[] = [
  { id: "system", label: "Sistema" }, { id: "light", label: "Claro" }, { id: "dark", label: "Oscuro" }, { id: "oled", label: "OLED" }
];
export const COSMIC_PRESETS: { id: CosmicPreset; label: string; preview: string }[] = [
  { id: "nebula", label: "Nebulosa", preview: "linear-gradient(135deg, #2546a8, #7c5cff)" },
  { id: "aurora", label: "Aurora", preview: "linear-gradient(135deg, #0ea5e9, #10b981)" },
  { id: "supernova", label: "Supernova", preview: "linear-gradient(135deg, #db2777, #7c3aed)" },
  { id: "accent", label: "Acento", preview: "linear-gradient(135deg, var(--nx-accent), #3b82f6)" }
];
export const LAUNCH_BEHAVIORS: { id: LaunchBehavior; label: string }[] = [
  { id: "minimize", label: "Minimizar" }, { id: "hide", label: "Ocultar" }, { id: "keep", label: "Mantener" }
];
export const LOADERS = ["Fabric", "Vanilla", "Forge", "NeoForge", "Quilt"] as const;
export const RAM_PRESETS_GB = [4, 6, 8] as const;
export const DOWNLOAD_PRESETS = [4, 8, 12, 16] as const;
export const INSTALL_TIPS: string[] = [
  "Arrastra un .mrpack para importar modpacks.",
  "Cambia tu skin en Skins y cuentas.",
  "Los mods se actualizan desde la biblioteca.",
  "Puedes crear accesos directos por instancia.",
  "Filtra categorías en Modrinth con incluir y excluir."
];
export interface InstallerOptionsState {
  username: string; skinId: string; skinModel: SkinModel; installDir: string;
  createDesktopShortcut: boolean; createStartMenuShortcut: boolean; autostart: boolean;
  theme: SkTheme; accentColor: string; accentName: string; cosmicBg: boolean; cosmicPreset: CosmicPreset; layoutMode: SkLayout;
  musicEnabled: boolean; musicVolume: number; startMaximized: boolean; launchBehavior: LaunchBehavior;
  memoryGb: number; autoManageJava: boolean; defaultLoader: string; showSnapshots: boolean; concurrentDownloads: number;
}
export const DEFAULT_INSTALLER_OPTIONS: InstallerOptionsState = {
  username: "Player", skinId: "steve", skinModel: "default", installDir: "",
  createDesktopShortcut: true, createStartMenuShortcut: true, autostart: false,
  theme: "oled", accentColor: "#8b6eff", accentName: "Clásico", cosmicBg: true, cosmicPreset: "nebula", layoutMode: "modern",
  musicEnabled: true, musicVolume: 25, startMaximized: true, launchBehavior: "minimize",
  memoryGb: 4, autoManageJava: true, defaultLoader: "Fabric", showSnapshots: false, concurrentDownloads: 8
};
export interface InstallPrefsPayload {
  username: string; skinId: string; skinModel: SkinModel;
  theme: SkTheme; accentColor: string; accentName: string; cosmicBg: boolean; cosmicPreset: CosmicPreset; layoutMode: SkLayout;
  musicEnabled: boolean; musicVolume: number; startMaximized: boolean; launchBehavior: LaunchBehavior;
  memoryMb: number; autoManageJava: boolean; defaultLoader: string; showSnapshots: boolean; concurrentDownloads: number;
}
export function validateUsername(value: string): string | null {
  const t = value.trim();
  if (!t) return "Escribe un nombre.";
  if (t.length > 16) return "Máximo 16 caracteres.";
  if (!/^[A-Za-z0-9_]+$/.test(t)) return "Solo letras, números y _";
  return null;
}
export function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const c = hex.replace("#", "").trim();
  if (c.length !== 6) return { r: 139, g: 110, b: 255 };
  const n = parseInt(c, 16);
  return Number.isNaN(n) ? { r: 139, g: 110, b: 255 } : { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}
export function applySetupAccent(hex: string): void {
  const { r, g, b } = hexToRgb(hex);
  const root = document.documentElement;
  const hr = Math.min(255, Math.round(r + (255 - r) * 0.2));
  const hg = Math.min(255, Math.round(g + (255 - g) * 0.2));
  const hb = Math.min(255, Math.round(b + (255 - b) * 0.2));
  root.style.setProperty("--nx-accent", hex);
  root.style.setProperty("--nx-accent-hover", `rgb(${hr}, ${hg}, ${hb})`);
  root.style.setProperty("--nx-accent-rgb", `${r}, ${g}, ${b}`);
  root.style.setProperty("--nx-accent-soft", `rgba(${r}, ${g}, ${b}, 0.22)`);
  root.style.setProperty("--nx-accent-border", `rgba(${r}, ${g}, ${b}, 0.56)`);
  root.style.setProperty("--nx-accent-glow", `rgba(${r}, ${g}, ${b}, 0.34)`);
}
export function buildPrefsPayload(opts: InstallerOptionsState): InstallPrefsPayload {
  return {
    username: validateUsername(opts.username) ? "Player" : opts.username.trim(),
    skinId: opts.skinId, skinModel: opts.skinModel,
    theme: opts.theme, accentColor: opts.accentColor, accentName: opts.accentName,
    cosmicBg: opts.cosmicBg, cosmicPreset: opts.cosmicPreset, layoutMode: opts.layoutMode,
    musicEnabled: opts.musicEnabled, musicVolume: Math.round(opts.musicVolume),
    startMaximized: opts.startMaximized, launchBehavior: opts.launchBehavior,
    memoryMb: Math.round(opts.memoryGb * 1024), autoManageJava: opts.autoManageJava,
    defaultLoader: opts.defaultLoader, showSnapshots: opts.showSnapshots, concurrentDownloads: opts.concurrentDownloads
  };
}
