import { invoke } from "@tauri-apps/api/core";
import {
  buildChestModel, buildCreeperModel, decodeTexturePixels, makeFallbackSvgDataUrl,
  renderBlockModelIso, renderItemIcon, type DecodedTex, type McIconAssetsPayload
} from "./mcModelRenderer";

export interface IconPreset { id: string; label: string; bg: string; fg: string; short: string; fallbackUrl: string; get svgDataUrl(): string; }
type PresetSpec = { kind: "model"; model: string } | { kind: "creeper" } | { kind: "chest" } | { kind: "item"; src: string };
interface PresetDef { id: string; label: string; short: string; hex: string; spec: PresetSpec; }

const shadeHex = (hex: string, f: number) => {
  const n = Number.parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * f), g = Math.round(((n >> 8) & 255) * f), b = Math.round((n & 255) * f);
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
};

const PRESET_DEFS: PresetDef[] = [
  { id: "lectern", label: "Atril", short: "At", hex: "#a9824d", spec: { kind: "model", model: "lectern" } },
  { id: "grass", label: "Bloque de césped", short: "C", hex: "#79c05a", spec: { kind: "model", model: "grass_block" } },
  { id: "oak", label: "Tronco de roble", short: "M", hex: "#9c7c4e", spec: { kind: "model", model: "oak_log" } },
  { id: "birch", label: "Tronco de abedul", short: "Ab", hex: "#dcd7c6", spec: { kind: "model", model: "birch_log" } },
  { id: "spruce", label: "Tronco de abeto", short: "At", hex: "#6f4f30", spec: { kind: "model", model: "spruce_log" } },
  { id: "planks", label: "Tablones de roble", short: "Tb", hex: "#b48f5a", spec: { kind: "model", model: "oak_planks" } },
  { id: "crafting", label: "Mesa de crafteo", short: "Cr", hex: "#a77746", spec: { kind: "model", model: "crafting_table" } },
  { id: "furnace", label: "Horno", short: "Ho", hex: "#7d7d7d", spec: { kind: "model", model: "furnace" } },
  { id: "bookshelf", label: "Librería", short: "Li", hex: "#9f7b4c", spec: { kind: "model", model: "bookshelf" } },
  { id: "chest", label: "Cofre", short: "Co", hex: "#b37f38", spec: { kind: "chest" } },
  { id: "barrel", label: "Barril", short: "Ba", hex: "#8b643b", spec: { kind: "model", model: "barrel" } },
  { id: "enchant", label: "Mesa de encantamientos", short: "En", hex: "#8b4b6b", spec: { kind: "model", model: "enchanting_table" } },
  { id: "creeper", label: "Creeper", short: "Cp", hex: "#4da342", spec: { kind: "creeper" } },
  { id: "tnt", label: "TNT", short: "TN", hex: "#cf3f34", spec: { kind: "model", model: "tnt" } },
  { id: "diamond", label: "Bloque de diamante", short: "D", hex: "#5ad4d8", spec: { kind: "model", model: "diamond_block" } },
  { id: "diamond_ore", label: "Mena de diamante", short: "Md", hex: "#58b6be", spec: { kind: "model", model: "diamond_ore" } },
  { id: "deepslate_diamond", label: "Diamante de pizarra", short: "Dd", hex: "#4b8e99", spec: { kind: "model", model: "deepslate_diamond_ore" } },
  { id: "emerald", label: "Bloque de esmeralda", short: "E", hex: "#45ca6d", spec: { kind: "model", model: "emerald_block" } },
  { id: "emerald_ore", label: "Mena de esmeralda", short: "Me", hex: "#4da86b", spec: { kind: "model", model: "emerald_ore" } },
  { id: "gold", label: "Bloque de oro", short: "O", hex: "#f4cc46", spec: { kind: "model", model: "gold_block" } },
  { id: "gold_ore", label: "Mena de oro", short: "Mo", hex: "#bfa256", spec: { kind: "model", model: "gold_ore" } },
  { id: "iron", label: "Bloque de hierro", short: "Fe", hex: "#d4d4d4", spec: { kind: "model", model: "iron_block" } },
  { id: "redstone", label: "Bloque de redstone", short: "R", hex: "#c73126", spec: { kind: "model", model: "redstone_block" } },
  { id: "redstone_ore", label: "Mena de redstone", short: "Mr", hex: "#9c4d4d", spec: { kind: "model", model: "redstone_ore" } },
  { id: "netherite", label: "Bloque de netherita", short: "Nt", hex: "#4a4346", spec: { kind: "model", model: "netherite_block" } },
  { id: "amethyst", label: "Bloque de amatista", short: "A", hex: "#9e6fd4", spec: { kind: "model", model: "amethyst_block" } },
  { id: "copper", label: "Bloque de cobre", short: "Cu", hex: "#c46c4e", spec: { kind: "model", model: "copper_block" } },
  { id: "oxidized_copper", label: "Cobre oxidado", short: "Co", hex: "#54a288", spec: { kind: "model", model: "oxidized_copper" } },
  { id: "nether", label: "Ladrillos del Nether", short: "N", hex: "#472529", spec: { kind: "model", model: "nether_bricks" } },
  { id: "netherrack", label: "Netherrack", short: "Nr", hex: "#743434", spec: { kind: "model", model: "netherrack" } },
  { id: "obsidian", label: "Obsidiana", short: "Ob", hex: "#281d38", spec: { kind: "model", model: "obsidian" } },
  { id: "crying_obsidian", label: "Obsidiana llorosa", short: "Ol", hex: "#4a2578", spec: { kind: "model", model: "crying_obsidian" } },
  { id: "glowstone", label: "Piedra luminosa", short: "Gl", hex: "#e4be67", spec: { kind: "model", model: "glowstone" } },
  { id: "sea_lantern", label: "Linterna del mar", short: "Lm", hex: "#a4d4c8", spec: { kind: "model", model: "sea_lantern" } },
  { id: "beacon", label: "Faro", short: "Fa", hex: "#7be0dc", spec: { kind: "model", model: "beacon" } },
  { id: "magma", label: "Bloque de magma", short: "Mg", hex: "#b85525", spec: { kind: "model", model: "magma" } },
  { id: "end_stone", label: "Piedra del End", short: "Es", hex: "#dedc9e", spec: { kind: "model", model: "end_stone" } },
  { id: "prismarine", label: "Prismarina", short: "Pr", hex: "#62a898", spec: { kind: "model", model: "prismarine_bricks" } },
  { id: "sculk", label: "Sculk", short: "Sc", hex: "#143740", spec: { kind: "model", model: "sculk" } },
  { id: "moss", label: "Bloque de musgo", short: "Ms", hex: "#5a7c32", spec: { kind: "model", model: "moss_block" } },
  { id: "cobblestone", label: "Roca", short: "Rc", hex: "#7e7e7e", spec: { kind: "model", model: "cobblestone" } },
  { id: "stone", label: "Piedra", short: "Pi", hex: "#8a8a8a", spec: { kind: "model", model: "stone" } },
  { id: "dirt", label: "Tierra", short: "Ti", hex: "#876143", spec: { kind: "model", model: "dirt" } },
  { id: "bedrock", label: "Bedrock", short: "Be", hex: "#565656", spec: { kind: "model", model: "bedrock" } },
  { id: "bricks", label: "Ladrillos", short: "Ld", hex: "#9c5442", spec: { kind: "model", model: "bricks" } },
  { id: "sand", label: "Arena", short: "Ar", hex: "#dbd09c", spec: { kind: "model", model: "sand" } },
  { id: "ice", label: "Hielo compacto", short: "Hi", hex: "#8db6e6", spec: { kind: "model", model: "packed_ice" } },
  { id: "glass", label: "Cristal", short: "Cr", hex: "#b8dceb", spec: { kind: "model", model: "glass" } },
  { id: "sponge", label: "Esponja", short: "Ep", hex: "#c7bd4f", spec: { kind: "model", model: "sponge" } },
  { id: "pumpkin", label: "Calabaza tallada", short: "Ca", hex: "#c97a26", spec: { kind: "model", model: "carved_pumpkin" } },
  { id: "jack", label: "Calabaza luminosa", short: "Jl", hex: "#dca234", spec: { kind: "model", model: "jack_o_lantern" } },
  { id: "melon", label: "Sandía", short: "Sn", hex: "#769d2c", spec: { kind: "model", model: "melon" } },
  { id: "cake", label: "Pastel", short: "Pa", hex: "#ede3d4", spec: { kind: "model", model: "cake" } },
  { id: "hay", label: "Bala de heno", short: "Hn", hex: "#b99c2c", spec: { kind: "model", model: "hay_block" } },
  { id: "command", label: "Bloque de comandos", short: "Cm", hex: "#c88656", spec: { kind: "model", model: "command_block" } },
  { id: "diamond_sword", label: "Espada de diamante", short: "Ed", hex: "#4cd8dc", spec: { kind: "item", src: "diamond_sword" } },
  { id: "netherite_sword", label: "Espada de netherita", short: "En", hex: "#5a5054", spec: { kind: "item", src: "netherite_sword" } },
  { id: "diamond_pickaxe", label: "Pico de diamante", short: "Pd", hex: "#4cd8dc", spec: { kind: "item", src: "diamond_pickaxe" } },
  { id: "ender_pearl", label: "Perla de Ender", short: "Pe", hex: "#2f8c7a", spec: { kind: "item", src: "ender_pearl" } },
  { id: "ender_eye", label: "Ojo de Ender", short: "Oe", hex: "#62b579", spec: { kind: "item", src: "ender_eye" } },
  { id: "golden_apple", label: "Manzana dorada", short: "Mz", hex: "#f4cc46", spec: { kind: "item", src: "golden_apple" } },
  { id: "writable_book", label: "Libro y pluma", short: "Lp", hex: "#9c6d42", spec: { kind: "item", src: "writable_book" } },
  { id: "nether_star", label: "Estrella del Nether", short: "Es", hex: "#e8e6f8", spec: { kind: "item", src: "nether_star" } },
  { id: "totem", label: "Tótem de inmortalidad", short: "To", hex: "#e3b43f", spec: { kind: "item", src: "totem_of_undying" } },
  { id: "blaze_rod", label: "Vara de blaze", short: "Vb", hex: "#eca428", spec: { kind: "item", src: "blaze_rod" } },
  { id: "slime_ball", label: "Bola de slime", short: "Sl", hex: "#76c45c", spec: { kind: "item", src: "slime_ball" } },
  { id: "diamond_item", label: "Diamante", short: "Di", hex: "#5ad4d8", spec: { kind: "item", src: "diamond" } },
  { id: "emerald_item", label: "Esmeralda", short: "Em", hex: "#45ca6d", spec: { kind: "item", src: "emerald" } },
  { id: "amethyst_shard", label: "Fragmento de amatista", short: "Am", hex: "#b482ec", spec: { kind: "item", src: "amethyst_shard" } },
  { id: "compass", label: "Brújula", short: "Br", hex: "#98a2b3", spec: { kind: "item", src: "compass_16" } },
  { id: "apple", label: "Manzana", short: "Mn", hex: "#cf3939", spec: { kind: "item", src: "apple" } }
];

const RENDERED_LS_KEY = "noxen-mc-iso-cache-v2";
let renderedCache: Record<string, string> = {};
let cachedSourceVer: string | null = null;
const fallbackCache: Record<string, string> = {};
try {
  localStorage.removeItem("noxen-mc-iso-cache-v1");
  const parsed = JSON.parse(localStorage.getItem(RENDERED_LS_KEY) || "{}");
  if (parsed && typeof parsed.icons === "object") { renderedCache = parsed.icons; cachedSourceVer = parsed.version ?? null; }
} catch {}

let warmupInFlight: Promise<void> | null = null;
export function warmupMinecraftIcons(force = false): void {
  if (typeof window === "undefined") return;
  if (warmupInFlight && !force) return;
  warmupInFlight = (async () => {
    try {
      const diskRaw = await invoke<string>("load_rendered_mc_icons").catch(() => "");
      if (diskRaw && diskRaw.trim()) {
        const p = JSON.parse(diskRaw);
        if (p && typeof p.icons === "object" && Object.keys(p.icons).length >= PRESET_DEFS.length) {
          renderedCache = { ...p.icons, ...renderedCache };
          cachedSourceVer = p.version ?? cachedSourceVer;
          window.dispatchEvent(new CustomEvent("noxen-icons-updated"));
        }
      }
    } catch {}
    const missingAny = PRESET_DEFS.some(d => !renderedCache[d.id]);
    if (!force && !missingAny && cachedSourceVer) return;
    try {
      const models = PRESET_DEFS.filter(d => d.spec.kind === "model").map(d => (d.spec as { kind: "model"; model: string }).model);
      const items = PRESET_DEFS.filter(d => d.spec.kind === "item").map(d => (d.spec as { kind: "item"; src: string }).src);
      const payload = await invoke<McIconAssetsPayload>("extract_mc_icon_assets", { models, itemTextures: items, extraTextures: ["entity/creeper/creeper", "entity/chest/normal"] });
      if (!payload.available) return;
      const fullAtlasKeys = new Set(["entity/creeper/creeper", "entity/chest/normal"]);
      const decoded: Record<string, DecodedTex> = {};
      await Promise.all(Object.entries(payload.textures).map(async ([k, url]) => {
        try { decoded[k] = await decodeTexturePixels(url, fullAtlasKeys.has(k)); } catch {}
      }));
      const nextIcons: Record<string, string> = {};
      for (const def of PRESET_DEFS) {
        if (def.spec.kind === "item") {
          const tex = decoded[`item/${def.spec.src}`];
          if (tex) nextIcons[def.id] = renderItemIcon(tex);
        } else if (def.spec.kind === "creeper") {
          if (decoded["entity/creeper/creeper"]) nextIcons[def.id] = renderBlockModelIso(buildCreeperModel(), decoded);
        } else if (def.spec.kind === "chest") {
          if (decoded["entity/chest/normal"]) nextIcons[def.id] = renderBlockModelIso(buildChestModel(), decoded);
        } else {
          const m = payload.models[def.spec.model];
          if (m && m.elements.length > 0) nextIcons[def.id] = renderBlockModelIso(m, decoded);
        }
      }
      if (Object.keys(nextIcons).length > 0) {
        renderedCache = { ...renderedCache, ...nextIcons };
        cachedSourceVer = payload.source_version;
        const serialized = JSON.stringify({ version: payload.source_version, icons: renderedCache });
        try { localStorage.setItem(RENDERED_LS_KEY, serialized); } catch {}
        void invoke("save_rendered_mc_icons", { dataJson: serialized }).catch(() => {});
        window.dispatchEvent(new CustomEvent("noxen-icons-updated"));
      }
    } catch {} finally { warmupInFlight = null; }
  })();
}

if (typeof window !== "undefined") { warmupMinecraftIcons(); }

export const INSTANCE_ICON_PRESETS: IconPreset[] = PRESET_DEFS.map(d => {
  fallbackCache[d.id] = makeFallbackSvgDataUrl(d.hex, shadeHex(d.hex, 0.8), shadeHex(d.hex, 0.6));
  return {
    id: d.id, label: d.label, bg: "rgba(255, 255, 255, 0.04)", fg: "#ffffff", short: d.short,
    fallbackUrl: fallbackCache[d.id],
    get svgDataUrl() { return renderedCache[d.id] || fallbackCache[d.id]; }
  };
});

const CUSTOM_ICONS_KEY = "noxen-instance-custom-icons-v1";
let customIconsCache: Record<string, string> | null = null;
let iconsHydrated = false;
let hydrateIconsPromise: Promise<Record<string, string>> | null = null;
const pendingIconEdits: Record<string, string | null> = {};

function readLocalStorageIcons(): Record<string, string> {
  try { const p = JSON.parse(localStorage.getItem(CUSTOM_ICONS_KEY) || "{}"); return p && typeof p === "object" && !Array.isArray(p) ? p : {}; } catch { return {}; }
}
export function loadCustomIcons(): Record<string, string> {
  if (customIconsCache !== null) return { ...customIconsCache };
  const initial = readLocalStorageIcons(); customIconsCache = initial; return { ...initial };
}
export function getInstanceCustomIcon(instanceId: string): string | null { return loadCustomIcons()[instanceId] ?? null; }
export function saveInstanceCustomIcon(instanceId: string, dataUrl: string | null): void {
  const map = loadCustomIcons();
  if (!iconsHydrated) pendingIconEdits[instanceId] = dataUrl;
  if (dataUrl) map[instanceId] = dataUrl; else delete map[instanceId];
  customIconsCache = map;
  try { localStorage.setItem(CUSTOM_ICONS_KEY, JSON.stringify(map)); } catch {}
  if (iconsHydrated) void invoke("save_custom_icons", { dataJson: JSON.stringify(map) }).catch(() => {});
  window.dispatchEvent(new CustomEvent("noxen-icons-updated"));
}
export async function hydrateCustomIconsFromDisk(): Promise<Record<string, string>> {
  if (iconsHydrated && customIconsCache !== null) return { ...customIconsCache };
  if (hydrateIconsPromise) return hydrateIconsPromise;
  hydrateIconsPromise = (async () => {
    const lsMap = readLocalStorageIcons(); let baseMap: Record<string, string> = lsMap; let hadDisk = false;
    try {
      const raw = await invoke<string>("load_custom_icons");
      if (raw && raw.trim() !== "") { const parsed = JSON.parse(raw); if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) { baseMap = parsed; hadDisk = true; } }
    } catch {}
    const merged = { ...baseMap }; const hadPending = Object.keys(pendingIconEdits).length > 0;
    Object.entries(pendingIconEdits).forEach(([k, v]) => { if (v) merged[k] = v; else delete merged[k]; });
    customIconsCache = merged; iconsHydrated = true;
    try { localStorage.setItem(CUSTOM_ICONS_KEY, JSON.stringify(merged)); } catch {}
    if ((!hadDisk && Object.keys(merged).length > 0) || hadPending) void invoke("save_custom_icons", { dataJson: JSON.stringify(merged) }).catch(() => {});
    window.dispatchEvent(new CustomEvent("noxen-icons-updated"));
    return { ...merged };
  })().finally(() => { hydrateIconsPromise = null; });
  return hydrateIconsPromise;
}
export function getPresetMeta(presetId?: string): IconPreset { return INSTANCE_ICON_PRESETS.find(p => p.id === presetId) ?? INSTANCE_ICON_PRESETS[0]; }
export function resizeImageToDataUrl(file: File, maxSize = 128): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("No se pudo leer la imagen"));
    reader.onload = () => {
      const img = new window.Image();
      img.onerror = () => reject(new Error("Archivo de imagen inválido"));
      img.onload = () => {
        const canvas = document.createElement("canvas"); canvas.width = maxSize; canvas.height = maxSize;
        const ctx = canvas.getContext("2d");
        if (!ctx) { resolve(String(reader.result)); return; }
        const scale = Math.max(maxSize / img.width, maxSize / img.height);
        const w = img.width * scale, h = img.height * scale;
        ctx.drawImage(img, (maxSize - w) / 2, (maxSize - h) / 2, w, h);
        resolve(canvas.toDataURL("image/png", 0.92));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
