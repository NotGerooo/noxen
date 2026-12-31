import { invoke } from "@tauri-apps/api/core";
import type { InstalledContentItem } from "./InstanceContentBrowser";

export type ModpackUpdateInfo = { source: "modrinth" | "curseforge"; projectId: string; versionId: string; versionNumber: string; mcVersion: string; loaders: string[]; datePublished: string };
export type ModVersion = { id: string; version_number: string; version_type: string; game_versions: string[]; loaders: string[]; date_published: string; primary_filename?: string | null; sha1?: string | null; file_fingerprint?: number | null; source?: "modrinth" | "curseforge" };
export type SearchResultLite = { hits: { project_id: string; slug: string; title: string }[] };
export type AvailableUpdate = { projectId: string; versionId: string; versionNumber: string; fileName: string; sha1: string; source: "modrinth" | "curseforge"; datePublished?: string; gameVersions?: string[]; loaders?: string[] };
export type DiskModInfo = { file_name: string; content_type: "mod" | "resourcepack" | "datapack" | "shader"; enabled: boolean; sha1?: string | null; mod_id?: string | null; provides_ids?: string[]; depends_on_ids?: string[]; is_library_mod?: boolean };
export type ModFolderCategory = "performance" | "libraries" | "visuals" | "gameplay" | "utilities" | "custom";
export type ModFolderItem = { id: string; name: string; category: ModFolderCategory; description: string; collapsed: boolean; itemKeys: string[] };

export const MOD_FOLDERS_STORAGE_KEY = "noxen_mod_folders_v1"; export const MOD_ORDER_STORAGE_KEY = "noxen_mod_order_v1";

export const FOLDER_CATEGORIES: { id: ModFolderCategory; label: string; color: string; bg: string; desc: string }[] = [
  { id: "performance", label: "Rendimiento", color: "#10b981", bg: "rgba(16, 185, 129, 0.16)", desc: "FPS, memoria y optimizacion" },
  { id: "libraries", label: "Librerias", color: "#f59e0b", bg: "rgba(245, 158, 11, 0.16)", desc: "APIs y dependencias base" },
  { id: "visuals", label: "Visuales", color: "#06b6d4", bg: "rgba(6, 182, 212, 0.16)", desc: "Shaders, luces y texturas" },
  { id: "gameplay", label: "Gameplay", color: "#8b5cf6", bg: "rgba(139, 92, 246, 0.16)", desc: "Contenido, mobs y mecanicas" },
  { id: "utilities", label: "Utilidades", color: "#3b82f6", bg: "rgba(59, 130, 246, 0.16)", desc: "HUD, mapas, menus y QOL" },
  { id: "custom", label: "Personalizada", color: "#ec4899", bg: "rgba(236, 72, 153, 0.16)", desc: "Grupo personalizado" }
];

export function normalizeModFileKey(fileName: string): string {
  return fileName.replace(/\.disabled$/i, "").toLowerCase();
}

export function loadModFoldersMap(): Record<string, ModFolderItem[]> {
  try {
    const raw = localStorage.getItem(MOD_FOLDERS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch { return {}; }
}

export function loadModOrderMap(): Record<string, string[]> {   try {     const raw = localStorage.getItem(MOD_ORDER_STORAGE_KEY);     if (!raw) return {};     const parsed = JSON.parse(raw);     return parsed && typeof parsed === "object" ? parsed : {};   } catch { return {}; } }  export function saveModOrderMap(map: Record<string, string[]>) {   try {     const json = JSON.stringify(map);     localStorage.setItem(MOD_ORDER_STORAGE_KEY, json);     void invoke("save_mod_order", { dataJson: json }).catch(() => {});   } catch {} }  export function saveModFoldersMap(map: Record<string, ModFolderItem[]>) {
  try {
    const json = JSON.stringify(map);
    localStorage.setItem(MOD_FOLDERS_STORAGE_KEY, json);
    void invoke("save_mod_folders", { dataJson: json }).catch(() => {});
  } catch {}
}

export function detectAutoModCategory(item: InstalledContentItem): ModFolderCategory {
  const text = `${item.name} ${item.slug ?? ""} ${item.description ?? ""}`.toLowerCase();
  if (/(api|lib|cloth|collective|architectury|geckolib|yacl|curios|patchouli|kotlin|placeholder|config|core)/.test(text)) return "libraries";
  if (/(sodium|lithium|ferrite|culling|clumps|immediately|modernfix|entity|fps|optimi|memory|boost|smooth|krypton|starlight)/.test(text)) return "performance";
  if (/(iris|oculus|shader|lambdynamic|continuity|visual|texture|sound|physics|particle|animation)/.test(text)) return "visuals";
  if (/(jei|rei|emi|jade|appleskin|modmenu|mod menu|xaero|minimap|journeymap|mouse tweaks|hud|inventory|zoom)/.test(text)) return "utilities";
  return "gameplay";
}

export function formatPlaytime(secs?: number): string {
  const total = Math.max(0, Math.floor(secs ?? 0));
  if (total === 0) return "0m";
  if (total < 60) return `${total}s`;
  const mins = Math.floor(total / 60);
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours === 0) return `${mins}m`;
  return remMins > 0 ? `${hours}h ${remMins}m` : `${hours}h`;
}

export function formatLastPlayed(ts?: number | null): string {
  if (!ts) return "Nunca";
  const d = new Date(ts * 1000);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDay = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diffDays = Math.round((startOfToday - startOfDay) / 86400000);
  if (diffDays <= 0) return "Hoy";
  if (diffDays === 1) return "Ayer";
  if (diffDays < 7) return `Hace ${diffDays}d`;
  return d.toLocaleDateString("es-ES", { day: "2-digit", month: "short" });
}

export function formatSourceLabel(src: "modrinth" | "curseforge"): string {
  return src === "curseforge" ? "CurseForge" : "Modrinth";
}

export function getItemSource(item: InstalledContentItem): "modrinth" | "curseforge" | null {
  if (item.source === "curseforge") return "curseforge";
  if (item.source === "modrinth") return "modrinth";
  if (item.curseforgeId) return "curseforge";
  if (item.projectId) return /^\d+$/.test(item.projectId) ? "curseforge" : "modrinth";
  return null;
}

export function normalizeModDepId(raw: string): string {
  return raw.trim().toLowerCase().replace(/_/g, "-");
}

const STRICT_LIBRARY_RE = /(?:^|[-_\s])(api|lib|library|cloth[-_]?config|architectury|geckolib|yacl|yet[-_]?another[-_]?config[-_]?lib|owo[-_]?lib|curios|collective|balm|puzzleslib|fzzy[-_]?config|bookshelf|moonlight|selene|resourcefullib|terrablender|citadel|placebo|cyanide|modonomicon|kotlin|forgelin|kff|fabric[-_]?language[-_]?kotlin|cardinal[-_]?components|trinkets|polymer|satin|midnightlib|shedaniel|botarium|athena|ldlib|supermartijn642configlib|supermartijn642corelib|searchables|iceberg|prism)(?:$|[-_\s])/i;
const NON_LIBRARY_CATS = new Set(["adventure", "cursed", "decoration", "equipment", "food", "magic", "minigame", "mobs", "optimization", "social", "storage", "technology", "worldgen"]);

export function isClearLibraryMod(item: InstalledContentItem): boolean {
  if (item.type !== "mod") return false;
  if (item.isLibraryMod) return true;
  const cats = (item.categories ?? []).map(c => c.toLowerCase());
  if (cats.includes("library")) {
    return !cats.some(c => NON_LIBRARY_CATS.has(c));
  }
  if (cats.length > 0) return false;
  const keyText = `${item.modId ?? ""} ${item.slug ?? ""} ${item.name} ${item.fileName.replace(/\.(jar|zip)(\.disabled)?$/i, "")}`;
  return STRICT_LIBRARY_RE.test(keyText);
}
