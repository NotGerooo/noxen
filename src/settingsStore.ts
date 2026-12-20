export type SkTheme = "system" | "light" | "dark" | "oled";
export type SkLayout = "modern" | "classic";
export type CosmicPreset = "nebula" | "aurora" | "supernova" | "accent";
export type AppIconStyle = "gradient" | "obsidian" | "light";

export interface UiSettings {
  theme: SkTheme;
  accentColor: string;
  accentName: string;
  accentStrength: number;
  widgetTransparency: number;
  layoutMode: SkLayout;
  cosmicBg: boolean;
  cosmicPreset: CosmicPreset;
  cosmicIntensity: number;
  musicEnabled: boolean;
  musicVolume: number;
  language: string;
  updateChannel: "stable" | "beta";
  launchBehavior: "minimize" | "hide" | "keep";
  showSnapshots: boolean;
  concurrentDownloads: number;
  hardwareAcceleration: boolean;
  autoManageJava: boolean;
  jvmArgs: string;
  separateInstanceDirs: boolean;
  verifyIntegrity: boolean;
  defaultWidth: number;
  defaultHeight: number;
  startFullscreen: boolean;
  startMaximized: boolean;
  defaultLoader: string;
  preLaunchHook: string;
  postExitHook: string;
  discordRpc: boolean;
  modSecurityScan: boolean;
  hideUsernameInLogs: boolean;
  anonymousTelemetry: boolean;
  notifyToasts: boolean;
  notifyDownloads: boolean;
  notifyUpdates: boolean;
  notifyCrash: boolean;
  curseforgeApiKey?: string;
  appIconStyle?: AppIconStyle;
}

export const ACCENT_PRESETS: { name: string; color: string }[] = [
  { name: "Clásico", color: "#8b6eff" },
  { name: "Carmesí", color: "#ef4444" },
  { name: "Terracota", color: "#9a4c32" },
  { name: "Ámbar", color: "#eab308" },
  { name: "Lima", color: "#84cc16" },
  { name: "Esmeralda", color: "#22c55e" },
  { name: "Cian", color: "#06b6d4" },
  { name: "Cobalto", color: "#3b82f6" },
  { name: "Arena", color: "#d6c4a0" },
  { name: "Lavanda", color: "#c4b5fd" },
  { name: "Magenta", color: "#d946ef" }
];

export const COSMIC_PRESETS: { id: CosmicPreset; label: string; preview: string }[] = [
  { id: "nebula", label: "Nebulosa", preview: "linear-gradient(135deg, #2546a8, #7c5cff)" },
  { id: "aurora", label: "Aurora", preview: "linear-gradient(135deg, #0ea5e9, #10b981)" },
  { id: "supernova", label: "Supernova", preview: "linear-gradient(135deg, #db2777, #7c3aed)" },
  { id: "accent", label: "Acento", preview: "linear-gradient(135deg, var(--nx-accent), #3b82f6)" }
];

export const DEFAULT_UI_SETTINGS: UiSettings = {
  theme: "oled",
  accentColor: "#8b6eff",
  accentName: "Clásico",
  accentStrength: 120,
  widgetTransparency: 16,
  layoutMode: "modern",
  cosmicBg: true,
  cosmicPreset: "nebula",
  cosmicIntensity: 120,
  musicEnabled: true,
  musicVolume: 25,
  language: "es",
  updateChannel: "beta",
  launchBehavior: "minimize",
  showSnapshots: false,
  concurrentDownloads: 8,
  hardwareAcceleration: true,
  autoManageJava: true,
  jvmArgs: "-XX:+UseG1GC -XX:+UnlockExperimentalVMOptions",
  separateInstanceDirs: true,
  verifyIntegrity: true,
  defaultWidth: 1280,
  defaultHeight: 720,
  startFullscreen: false,
  startMaximized: true,
  defaultLoader: "Fabric",
  preLaunchHook: "",
  postExitHook: "",
  discordRpc: true,
  modSecurityScan: true,
  hideUsernameInLogs: false,
  anonymousTelemetry: false,
  notifyToasts: true,
  notifyDownloads: true,
  notifyUpdates: true,
  notifyCrash: true,
  curseforgeApiKey: "",
  appIconStyle: "gradient"
};

const STORAGE_KEY = "noxen-ui-settings-v1";

export function loadUiSettings(): UiSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_UI_SETTINGS;
    return { ...DEFAULT_UI_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_UI_SETTINGS;
  }
}

export function saveUiSettings(settings: UiSettings): void {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
}

function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace("#", "").trim();
  if (clean.length !== 6) return { r: 139, g: 110, b: 255 };
  const num = parseInt(clean, 16);
  if (Number.isNaN(num)) return { r: 139, g: 110, b: 255 };
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

function brightenRgb(r: number, g: number, b: number, amount = 0.2): string {
  const nr = Math.min(255, Math.round(r + (255 - r) * amount));
  const ng = Math.min(255, Math.round(g + (255 - g) * amount));
  const nb = Math.min(255, Math.round(b + (255 - b) * amount));
  return `rgb(${nr}, ${ng}, ${nb})`;
}

export function resolveEffectiveTheme(theme: SkTheme): "light" | "dark" | "oled" {
  if (theme === "system") {
    const prefersDark = window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? true;
    return prefersDark ? "dark" : "light";
  }
  return theme;
}

export function applyAppearanceToDom(ui: UiSettings): void {
  const effective = resolveEffectiveTheme(ui.theme);
  const root = document.documentElement;
  root.dataset.skTheme = effective;
  root.dataset.theme = effective === "dark" ? "graphite" : effective === "light" ? "light" : "pure-black";
  root.dataset.cosmic = ui.cosmicBg ? "on" : "off";
  root.dataset.cosmicPreset = ui.cosmicPreset || "nebula";
  root.dataset.layout = ui.layoutMode;

  const rawCosmic = Math.max(20, Math.min(180, ui.cosmicIntensity ?? 120));
  const cosmicAlpha = Math.min(1, rawCosmic / 95);
  const cosmicBright = 0.65 + (rawCosmic / 100) * 0.68;
  const cosmicSat = 0.95 + (rawCosmic / 100) * 0.35;
  root.style.setProperty("--nx-cosmic-alpha", cosmicAlpha.toFixed(2));
  root.style.setProperty("--nx-cosmic-bright", cosmicBright.toFixed(2));
  root.style.setProperty("--nx-cosmic-sat", cosmicSat.toFixed(2));

  const strength = Math.max(0.6, Math.min(1.6, (ui.accentStrength ?? 120) / 100));
  const { r, g, b } = hexToRgb(ui.accentColor);
  const softAlpha = Math.min(0.46, 0.24 * strength);
  const borderAlpha = Math.min(0.9, 0.56 * strength);
  const glowAlpha = Math.min(0.65, 0.34 * strength);

  root.style.setProperty("--nx-accent", ui.accentColor);
  root.style.setProperty("--nx-accent-hover", brightenRgb(r, g, b, 0.2));
  root.style.setProperty("--nx-accent-soft", `rgba(${r}, ${g}, ${b}, ${softAlpha.toFixed(3)})`);
  root.style.setProperty("--nx-accent-border", `rgba(${r}, ${g}, ${b}, ${borderAlpha.toFixed(3)})`);
  root.style.setProperty("--nx-accent-glow", `rgba(${r}, ${g}, ${b}, ${glowAlpha.toFixed(3)})`);
  root.style.setProperty("--nx-accent-rgb", `${r}, ${g}, ${b}`);

  const transparency = Math.max(0, Math.min(68, ui.widgetTransparency ?? 16));
  const widgetAlpha = Number(((100 - transparency) / 100).toFixed(2));
  const cardAlpha = Number(Math.min(0.96, widgetAlpha + 0.05).toFixed(2));

  if (effective === "light") {
    root.style.setProperty("--nx-widget-bg", `rgba(255, 255, 255, ${widgetAlpha})`);
    root.style.setProperty("--nx-widget-card-bg", `rgba(241, 245, 249, ${cardAlpha})`);
  } else if (effective === "dark") {
    root.style.setProperty("--nx-widget-bg", `rgba(24, 28, 38, ${widgetAlpha})`);
    root.style.setProperty("--nx-widget-card-bg", `rgba(32, 38, 50, ${cardAlpha})`);
  } else {
    root.style.setProperty("--nx-widget-bg", `rgba(5, 6, 10, ${widgetAlpha})`);
    root.style.setProperty("--nx-widget-card-bg", `rgba(14, 16, 24, ${cardAlpha})`);
  }
}