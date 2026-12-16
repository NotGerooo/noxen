import { invoke } from "@tauri-apps/api/core";

export interface IconPreset {
  id: string;
  label: string;
  bg: string;
  fg: string;
  short: string;
  fallbackUrl: string;
  get svgDataUrl(): string;
}

type CubeSpec =
  | { kind: "cube"; top: string; left: string; right: string; grassTint?: boolean }
  | { kind: "creeper" }
  | { kind: "chest" }
  | { kind: "lectern" }
  | { kind: "item"; src: string };

interface PresetDef {
  id: string;
  label: string;
  short: string;
  fallback: string;
  spec: CubeSpec;
}

const PRESET_DEFS: PresetDef[] = [
  { id: "lectern", label: "Atril", short: "At", fallback: "/mc-icons/lectern_front.png", spec: { kind: "lectern" } },
  { id: "grass", label: "Bloque de césped", short: "C", fallback: "/mc-icons/grass_block_side.png", spec: { kind: "cube", top: "grass_block_top", left: "grass_block_side", right: "grass_block_side", grassTint: true } },
  { id: "oak", label: "Tronco de roble", short: "M", fallback: "/mc-icons/oak_log.png", spec: { kind: "cube", top: "oak_log_top", left: "oak_log", right: "oak_log" } },
  { id: "birch", label: "Tronco de abedul", short: "Ab", fallback: "/mc-icons/birch_log.png", spec: { kind: "cube", top: "birch_log_top", left: "birch_log", right: "birch_log" } },
  { id: "spruce", label: "Tronco de abeto", short: "At", fallback: "/mc-icons/spruce_log.png", spec: { kind: "cube", top: "spruce_log_top", left: "spruce_log", right: "spruce_log" } },
  { id: "planks", label: "Tablones de roble", short: "Tb", fallback: "/mc-icons/oak_planks.png", spec: { kind: "cube", top: "oak_planks", left: "oak_planks", right: "oak_planks" } },
  { id: "crafting", label: "Mesa de crafteo", short: "Cr", fallback: "/mc-icons/crafting_table_front.png", spec: { kind: "cube", top: "crafting_table_top", left: "crafting_table_front", right: "crafting_table_side" } },
  { id: "furnace", label: "Horno", short: "Ho", fallback: "/mc-icons/furnace_front_on.png", spec: { kind: "cube", top: "furnace_top", left: "furnace_front_on", right: "furnace_side" } },
  { id: "bookshelf", label: "Librería", short: "Li", fallback: "/mc-icons/bookshelf.png", spec: { kind: "cube", top: "oak_planks", left: "bookshelf", right: "bookshelf" } },
  { id: "chest", label: "Cofre", short: "Co", fallback: "/mc-icons/barrel_side.png", spec: { kind: "chest" } },
  { id: "barrel", label: "Barril", short: "Ba", fallback: "/mc-icons/barrel_side.png", spec: { kind: "cube", top: "barrel_top", left: "barrel_side", right: "barrel_side" } },
  { id: "enchant", label: "Mesa de encantamientos", short: "En", fallback: "/mc-icons/enchanting_table_top.png", spec: { kind: "cube", top: "enchanting_table_top", left: "enchanting_table_side", right: "enchanting_table_side" } },
  { id: "creeper", label: "Creeper", short: "Cp", fallback: "/mc-icons/creeper_entity.png", spec: { kind: "creeper" } },
  { id: "tnt", label: "TNT", short: "TN", fallback: "/mc-icons/tnt_side.png", spec: { kind: "cube", top: "tnt_top", left: "tnt_side", right: "tnt_side" } },
  { id: "diamond", label: "Bloque de diamante", short: "D", fallback: "/mc-icons/diamond_block.png", spec: { kind: "cube", top: "diamond_block", left: "diamond_block", right: "diamond_block" } },
  { id: "diamond_ore", label: "Mena de diamante", short: "Md", fallback: "/mc-icons/diamond_ore.png", spec: { kind: "cube", top: "diamond_ore", left: "diamond_ore", right: "diamond_ore" } },
  { id: "deepslate_diamond", label: "Diamante de pizarra", short: "Dd", fallback: "/mc-icons/deepslate_diamond_ore.png", spec: { kind: "cube", top: "deepslate_diamond_ore", left: "deepslate_diamond_ore", right: "deepslate_diamond_ore" } },
  { id: "emerald", label: "Bloque de esmeralda", short: "E", fallback: "/mc-icons/emerald_block.png", spec: { kind: "cube", top: "emerald_block", left: "emerald_block", right: "emerald_block" } },
  { id: "emerald_ore", label: "Mena de esmeralda", short: "Me", fallback: "/mc-icons/emerald_ore.png", spec: { kind: "cube", top: "emerald_ore", left: "emerald_ore", right: "emerald_ore" } },
  { id: "gold", label: "Bloque de oro", short: "O", fallback: "/mc-icons/gold_block.png", spec: { kind: "cube", top: "gold_block", left: "gold_block", right: "gold_block" } },
  { id: "gold_ore", label: "Mena de oro", short: "Mo", fallback: "/mc-icons/gold_ore.png", spec: { kind: "cube", top: "gold_ore", left: "gold_ore", right: "gold_ore" } },
  { id: "iron", label: "Bloque de hierro", short: "Fe", fallback: "/mc-icons/iron_block.png", spec: { kind: "cube", top: "iron_block", left: "iron_block", right: "iron_block" } },
  { id: "redstone", label: "Bloque de redstone", short: "R", fallback: "/mc-icons/redstone_block.png", spec: { kind: "cube", top: "redstone_block", left: "redstone_block", right: "redstone_block" } },
  { id: "redstone_ore", label: "Mena de redstone", short: "Mr", fallback: "/mc-icons/redstone_ore.png", spec: { kind: "cube", top: "redstone_ore", left: "redstone_ore", right: "redstone_ore" } },
  { id: "netherite", label: "Bloque de netherita", short: "Nt", fallback: "/mc-icons/netherite_block.png", spec: { kind: "cube", top: "netherite_block", left: "netherite_block", right: "netherite_block" } },
  { id: "amethyst", label: "Bloque de amatista", short: "A", fallback: "/mc-icons/amethyst_block.png", spec: { kind: "cube", top: "amethyst_block", left: "amethyst_block", right: "amethyst_block" } },
  { id: "copper", label: "Bloque de cobre", short: "Cu", fallback: "/mc-icons/copper_block.png", spec: { kind: "cube", top: "copper_block", left: "copper_block", right: "copper_block" } },
  { id: "oxidized_copper", label: "Cobre oxidado", short: "Co", fallback: "/mc-icons/oxidized_copper.png", spec: { kind: "cube", top: "oxidized_copper", left: "oxidized_copper", right: "oxidized_copper" } },
  { id: "nether", label: "Ladrillos del Nether", short: "N", fallback: "/mc-icons/nether_bricks.png", spec: { kind: "cube", top: "nether_bricks", left: "nether_bricks", right: "nether_bricks" } },
  { id: "netherrack", label: "Netherrack", short: "Nr", fallback: "/mc-icons/netherrack.png", spec: { kind: "cube", top: "netherrack", left: "netherrack", right: "netherrack" } },
  { id: "obsidian", label: "Obsidiana", short: "Ob", fallback: "/mc-icons/obsidian.png", spec: { kind: "cube", top: "obsidian", left: "obsidian", right: "obsidian" } },
  { id: "crying_obsidian", label: "Obsidiana llorosa", short: "Ol", fallback: "/mc-icons/crying_obsidian.png", spec: { kind: "cube", top: "crying_obsidian", left: "crying_obsidian", right: "crying_obsidian" } },
  { id: "glowstone", label: "Piedra luminosa", short: "Gl", fallback: "/mc-icons/glowstone.png", spec: { kind: "cube", top: "glowstone", left: "glowstone", right: "glowstone" } },
  { id: "sea_lantern", label: "Linterna del mar", short: "Lm", fallback: "/mc-icons/sea_lantern.png", spec: { kind: "cube", top: "sea_lantern", left: "sea_lantern", right: "sea_lantern" } },
  { id: "beacon", label: "Faro", short: "Fa", fallback: "/mc-icons/beacon.png", spec: { kind: "cube", top: "beacon", left: "beacon", right: "beacon" } },
  { id: "magma", label: "Bloque de magma", short: "Mg", fallback: "/mc-icons/magma.png", spec: { kind: "cube", top: "magma", left: "magma", right: "magma" } },
  { id: "end_stone", label: "Piedra del End", short: "Es", fallback: "/mc-icons/end_stone.png", spec: { kind: "cube", top: "end_stone", left: "end_stone", right: "end_stone" } },
  { id: "prismarine", label: "Prismarina", short: "Pr", fallback: "/mc-icons/prismarine_bricks.png", spec: { kind: "cube", top: "prismarine_bricks", left: "prismarine_bricks", right: "prismarine_bricks" } },
  { id: "sculk", label: "Sculk", short: "Sc", fallback: "/mc-icons/sculk.png", spec: { kind: "cube", top: "sculk", left: "sculk", right: "sculk" } },
  { id: "moss", label: "Bloque de musgo", short: "Ms", fallback: "/mc-icons/moss_block.png", spec: { kind: "cube", top: "moss_block", left: "moss_block", right: "moss_block" } },
  { id: "cobblestone", label: "Roca", short: "Rc", fallback: "/mc-icons/cobblestone.png", spec: { kind: "cube", top: "cobblestone", left: "cobblestone", right: "cobblestone" } },
  { id: "stone", label: "Piedra", short: "Pi", fallback: "/mc-icons/stone.png", spec: { kind: "cube", top: "stone", left: "stone", right: "stone" } },
  { id: "dirt", label: "Tierra", short: "Ti", fallback: "/mc-icons/dirt.png", spec: { kind: "cube", top: "dirt", left: "dirt", right: "dirt" } },
  { id: "bedrock", label: "Bedrock", short: "Be", fallback: "/mc-icons/bedrock.png", spec: { kind: "cube", top: "bedrock", left: "bedrock", right: "bedrock" } },
  { id: "bricks", label: "Ladrillos", short: "Ld", fallback: "/mc-icons/bricks.png", spec: { kind: "cube", top: "bricks", left: "bricks", right: "bricks" } },
  { id: "sand", label: "Arena", short: "Ar", fallback: "/mc-icons/sand.png", spec: { kind: "cube", top: "sand", left: "sand", right: "sand" } },
  { id: "ice", label: "Hielo compacto", short: "Hi", fallback: "/mc-icons/packed_ice.png", spec: { kind: "cube", top: "packed_ice", left: "packed_ice", right: "packed_ice" } },
  { id: "glass", label: "Cristal", short: "Cr", fallback: "/mc-icons/glass.png", spec: { kind: "cube", top: "glass", left: "glass", right: "glass" } },
  { id: "sponge", label: "Esponja", short: "Ep", fallback: "/mc-icons/sponge.png", spec: { kind: "cube", top: "sponge", left: "sponge", right: "sponge" } },
  { id: "pumpkin", label: "Calabaza tallada", short: "Ca", fallback: "/mc-icons/carved_pumpkin.png", spec: { kind: "cube", top: "pumpkin_top", left: "carved_pumpkin", right: "pumpkin_side" } },
  { id: "jack", label: "Calabaza luminosa", short: "Jl", fallback: "/mc-icons/jack_o_lantern.png", spec: { kind: "cube", top: "pumpkin_top", left: "jack_o_lantern", right: "pumpkin_side" } },
  { id: "melon", label: "Sandía", short: "Sn", fallback: "/mc-icons/melon_side.png", spec: { kind: "cube", top: "melon_top", left: "melon_side", right: "melon_side" } },
  { id: "cake", label: "Pastel", short: "Pa", fallback: "/mc-icons/cake_top.png", spec: { kind: "cube", top: "cake_top", left: "cake_side", right: "cake_side" } },
  { id: "hay", label: "Bala de heno", short: "Hn", fallback: "/mc-icons/hay_block_side.png", spec: { kind: "cube", top: "hay_block_top", left: "hay_block_side", right: "hay_block_side" } },
  { id: "command", label: "Bloque de comandos", short: "Cm", fallback: "/mc-icons/command_block_front.png", spec: { kind: "cube", top: "command_block_front", left: "command_block_front", right: "command_block_front" } },
  { id: "diamond_sword", label: "Espada de diamante", short: "Ed", fallback: "/mc-icons/diamond_sword.png", spec: { kind: "item", src: "diamond_sword" } },
  { id: "netherite_sword", label: "Espada de netherita", short: "En", fallback: "/mc-icons/netherite_sword.png", spec: { kind: "item", src: "netherite_sword" } },
  { id: "diamond_pickaxe", label: "Pico de diamante", short: "Pd", fallback: "/mc-icons/diamond_pickaxe.png", spec: { kind: "item", src: "diamond_pickaxe" } },
  { id: "ender_pearl", label: "Perla de Ender", short: "Pe", fallback: "/mc-icons/ender_pearl.png", spec: { kind: "item", src: "ender_pearl" } },
  { id: "ender_eye", label: "Ojo de Ender", short: "Oe", fallback: "/mc-icons/ender_eye.png", spec: { kind: "item", src: "ender_eye" } },
  { id: "golden_apple", label: "Manzana dorada", short: "Mz", fallback: "/mc-icons/golden_apple.png", spec: { kind: "item", src: "golden_apple" } },
  { id: "writable_book", label: "Libro y pluma", short: "Lp", fallback: "/mc-icons/writable_book.png", spec: { kind: "item", src: "writable_book" } },
  { id: "nether_star", label: "Estrella del Nether", short: "Es", fallback: "/mc-icons/nether_star.png", spec: { kind: "item", src: "nether_star" } },
  { id: "totem", label: "Tótem de inmortalidad", short: "To", fallback: "/mc-icons/totem_of_undying.png", spec: { kind: "item", src: "totem_of_undying" } },
  { id: "blaze_rod", label: "Vara de blaze", short: "Vb", fallback: "/mc-icons/blaze_rod.png", spec: { kind: "item", src: "blaze_rod" } },
  { id: "slime_ball", label: "Bola de slime", short: "Sl", fallback: "/mc-icons/slime_ball.png", spec: { kind: "item", src: "slime_ball" } },
  { id: "diamond_item", label: "Diamante", short: "Di", fallback: "/mc-icons/diamond.png", spec: { kind: "item", src: "diamond" } },
  { id: "emerald_item", label: "Esmeralda", short: "Em", fallback: "/mc-icons/emerald.png", spec: { kind: "item", src: "emerald" } },
  { id: "amethyst_shard", label: "Fragmento de amatista", short: "Am", fallback: "/mc-icons/amethyst_shard.png", spec: { kind: "item", src: "amethyst_shard" } },
  { id: "compass", label: "Brújula", short: "Br", fallback: "/mc-icons/compass_16.png", spec: { kind: "item", src: "compass_16" } },
  { id: "apple", label: "Manzana", short: "Mn", fallback: "/mc-icons/apple.png", spec: { kind: "item", src: "apple" } }
];

const renderedCache: Record<string, string> = {}; try { localStorage.removeItem("noxen-mc-iso-cache-v1"); } catch {}

const imgPromiseCache = new Map<string, Promise<HTMLImageElement>>();

function loadPng(name: string): Promise<HTMLImageElement> {
  const cached = imgPromiseCache.get(name);
  if (cached) return cached;
  const p = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new window.Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`No se pudo cargar ${name}`));
    img.src = `/mc-icons/${name}.png`;
  });
  imgPromiseCache.set(name, p);
  return p;
}

function cropSquare(img: HTMLImageElement, sx = 0, sy = 0, sw?: number, sh?: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  const w = sw ?? Math.min(img.width, img.height);
  const h = sh ?? w;
  c.width = 16;
  c.height = 16;
  const ctx = c.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(img, sx, sy, w, h, 0, 0, 16, 16);
  return c;
}

function tintCanvas(src: HTMLCanvasElement, r: number, g: number, b: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = src.width;
  c.height = src.height;
  const ctx = c.getContext("2d")!;
  ctx.drawImage(src, 0, 0);
  const id = ctx.getImageData(0, 0, c.width, c.height);
  const d = id.data;
  for (let i = 0; i < d.length; i += 4) {
    d[i] = Math.round((d[i] * r) / 255);
    d[i + 1] = Math.round((d[i + 1] * g) / 255);
    d[i + 2] = Math.round((d[i + 2] * b) / 255);
  }
  ctx.putImageData(id, 0, 0);
  return c;
}

function renderIsoCube(topTex: HTMLCanvasElement, leftTex: HTMLCanvasElement, rightTex: HTMLCanvasElement): string {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;

  ctx.save();
  ctx.setTransform(1.375, 0.6875, -1.375, 0.6875, 32, 8);
  ctx.drawImage(topTex, 0, 0, 16, 16);
  ctx.restore();

  ctx.save();
  ctx.setTransform(1.375, 0.6875, 0, 1.625, 10, 19);
  ctx.drawImage(leftTex, 0, 0, 16, 16);
  ctx.fillStyle = "rgba(0, 0, 0, 0.16)";
  ctx.fillRect(0, 0, 16, 16);
  ctx.restore();

  ctx.save();
  ctx.setTransform(1.375, -0.6875, 0, 1.625, 32, 30);
  ctx.drawImage(rightTex, 0, 0, 16, 16);
  ctx.fillStyle = "rgba(0, 0, 0, 0.34)";
  ctx.fillRect(0, 0, 16, 16);
  ctx.restore();

  return canvas.toDataURL("image/png");
}

function renderItemCanvas(img: HTMLImageElement): string {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingEnabled = false;
  const s = Math.min(img.width, img.height);
  ctx.drawImage(img, 0, 0, s, s, 6, 6, 52, 52);
  return canvas.toDataURL("image/png");
}

async function renderOnePreset(def: PresetDef): Promise<string | null> {
  try {
    if (def.spec.kind === "item") {
      const img = await loadPng(def.spec.src);
      return renderItemCanvas(img);
    }
    if (def.spec.kind === "creeper") {
      const img = await loadPng("creeper_entity");
      return renderIsoCube(cropSquare(img, 8, 0, 8, 8), cropSquare(img, 8, 8, 8, 8), cropSquare(img, 16, 8, 8, 8));
    }
    if (def.spec.kind === "chest") {
      const img = await loadPng("chest_entity");
      const top = cropSquare(img, 14, 0, 14, 14);
      const makeFace = (ox: number, withLatch: boolean) => {
        const f = document.createElement("canvas");
        f.width = 16; f.height = 16;
        const x = f.getContext("2d")!;
        x.imageSmoothingEnabled = false;
        x.drawImage(img, ox, 14, 14, 5, 1, 1, 14, 5);
        x.drawImage(img, ox, 33, 14, 10, 1, 6, 14, 10);
        if (withLatch) x.drawImage(img, 1, 1, 2, 4, 7, 4, 2, 4);
        return f;
      };
      return renderIsoCube(top, makeFace(14, true), makeFace(0, false));
    }
    if (def.spec.kind === "lectern") {
      const [planks, lTop, lFront, lSides] = await Promise.all([
        loadPng("oak_planks"), loadPng("lectern_top"), loadPng("lectern_front"), loadPng("lectern_sides")
      ]);
      const canvas = document.createElement("canvas");
      canvas.width = 64; canvas.height = 64;
      const ctx = canvas.getContext("2d")!;
      ctx.imageSmoothingEnabled = false;
      // Base y pedestal del atril con texturas originales
      ctx.save();
      ctx.setTransform(1.1, 0.55, -1.1, 0.55, 32, 36);
      ctx.drawImage(planks, 0, 0, 16, 16);
      ctx.restore();
      ctx.save();
      ctx.setTransform(0.55, 0.275, 0, 1.35, 23, 25);
      ctx.drawImage(lFront, 4, 0, 8, 16, 0, 0, 16, 16);
      ctx.restore();
      ctx.save();
      ctx.setTransform(0.55, -0.275, 0, 1.35, 32, 29.5);
      ctx.drawImage(lSides, 4, 0, 8, 16, 0, 0, 16, 16);
      ctx.fillStyle = "rgba(0,0,0,0.22)";
      ctx.fillRect(0, 0, 16, 16);
      ctx.restore();
      // Atril superior inclinado + libro abierto
      ctx.save();
      ctx.setTransform(1.45, 0.72, -1.35, 0.52, 33, 9);
      ctx.drawImage(lTop, 0, 0, 16, 16);
      ctx.fillStyle = "#f5eedc";
      ctx.fillRect(2, 3, 12, 10);
      ctx.fillStyle = "#d6cbb0";
      ctx.fillRect(7.5, 3, 1, 10);
      ctx.restore();
      return canvas.toDataURL("image/png");
    }
    const [topImg, leftImg, rightImg] = await Promise.all([
      loadPng(def.spec.top), loadPng(def.spec.left), loadPng(def.spec.right)
    ]);
    let topC = cropSquare(topImg);
    let leftC = cropSquare(leftImg);
    let rightC = cropSquare(rightImg);
    if (def.spec.grassTint) {
      topC = tintCanvas(topC, 121, 192, 90);
      const ovImg = await loadPng("grass_block_side_overlay");
      const ovTinted = tintCanvas(cropSquare(ovImg), 121, 192, 90);
      leftC.getContext("2d")!.drawImage(ovTinted, 0, 0);
      rightC.getContext("2d")!.drawImage(ovTinted, 0, 0);
    }
    return renderIsoCube(topC, leftC, rightC);
  } catch {
    return null;
  }
}

let warmupStarted = false;
export function warmupMinecraftIcons(): void {
  if (warmupStarted || typeof window === "undefined") return;
  warmupStarted = true;
  const missing = PRESET_DEFS.filter(d => !renderedCache[d.id]);
  if (missing.length === 0) return;

  void Promise.all(
    missing.map(async d => {
      const url = await renderOnePreset(d);
      if (url) renderedCache[d.id] = url;
    })
  ).then(() => {
    
    window.dispatchEvent(new CustomEvent("noxen-icons-updated"));
  });
}

if (typeof window !== "undefined") {
  warmupMinecraftIcons();
}

export const INSTANCE_ICON_PRESETS: IconPreset[] = PRESET_DEFS.map(d => ({
  id: d.id,
  label: d.label,
  bg: "rgba(255, 255, 255, 0.04)",
  fg: "#ffffff",
  short: d.short,
  fallbackUrl: d.fallback,
  get svgDataUrl() {
    return renderedCache[d.id] || d.fallback;
  }
}));

const CUSTOM_ICONS_KEY = "noxen-instance-custom-icons-v1";
let customIconsCache: Record<string, string> | null = null;
let iconsHydrated = false;
let hydrateIconsPromise: Promise<Record<string, string>> | null = null;
const pendingIconEdits: Record<string, string | null> = {};

function readLocalStorageIcons(): Record<string, string> {
  try {
    const parsed = JSON.parse(localStorage.getItem(CUSTOM_ICONS_KEY) || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

export function loadCustomIcons(): Record<string, string> {
  if (customIconsCache !== null) return { ...customIconsCache };
  const initial = readLocalStorageIcons();
  customIconsCache = initial;
  return { ...initial };
}

export function getInstanceCustomIcon(instanceId: string): string | null {
  const map = loadCustomIcons();
  return map[instanceId] ?? null;
}

export function saveInstanceCustomIcon(instanceId: string, dataUrl: string | null): void {
  const map = loadCustomIcons();
  if (!iconsHydrated) pendingIconEdits[instanceId] = dataUrl;
  if (dataUrl) map[instanceId] = dataUrl;
  else delete map[instanceId];
  customIconsCache = map;
  try { localStorage.setItem(CUSTOM_ICONS_KEY, JSON.stringify(map)); } catch {}
  if (iconsHydrated) {
    void invoke("save_custom_icons", { dataJson: JSON.stringify(map) }).catch(() => {});
  }
  window.dispatchEvent(new CustomEvent("noxen-icons-updated"));
}

export async function hydrateCustomIconsFromDisk(): Promise<Record<string, string>> {
  if (iconsHydrated && customIconsCache !== null) return { ...customIconsCache };
  if (hydrateIconsPromise) return hydrateIconsPromise;
  hydrateIconsPromise = (async () => {
    const lsMap = readLocalStorageIcons();
    let baseMap: Record<string, string> = lsMap;
    let hadDisk = false;
    try {
      const raw = await invoke<string>("load_custom_icons");
      if (raw && raw.trim() !== "") {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          baseMap = parsed;
          hadDisk = true;
        }
      }
    } catch {}
    const merged = { ...baseMap };
    const hadPending = Object.keys(pendingIconEdits).length > 0;
    Object.entries(pendingIconEdits).forEach(([k, v]) => {
      if (v) merged[k] = v;
      else delete merged[k];
    });
    customIconsCache = merged;
    iconsHydrated = true;
    try { localStorage.setItem(CUSTOM_ICONS_KEY, JSON.stringify(merged)); } catch {}
    if ((!hadDisk && Object.keys(merged).length > 0) || hadPending) {
      void invoke("save_custom_icons", { dataJson: JSON.stringify(merged) }).catch(() => {});
    }
    window.dispatchEvent(new CustomEvent("noxen-icons-updated"));
    return { ...merged };
  })().finally(() => { hydrateIconsPromise = null; });
  return hydrateIconsPromise;
}

export function getPresetMeta(presetId?: string): IconPreset {
  return INSTANCE_ICON_PRESETS.find(p => p.id === presetId) ?? INSTANCE_ICON_PRESETS[0];
}

export function resizeImageToDataUrl(file: File, maxSize = 128): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("No se pudo leer la imagen"));
    reader.onload = () => {
      const img = new window.Image();
      img.onerror = () => reject(new Error("Archivo de imagen inválido"));
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = maxSize;
        canvas.height = maxSize;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        const scale = Math.max(maxSize / img.width, maxSize / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        const x = (maxSize - w) / 2;
        const y = (maxSize - h) / 2;
        ctx.drawImage(img, x, y, w, h);
        resolve(canvas.toDataURL("image/png", 0.92));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}