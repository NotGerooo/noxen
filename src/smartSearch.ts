import type { InstalledContentItem } from "./InstanceContentBrowser";

export function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9_.\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const STOPWORDS = new Set([
  "mod", "mods", "modpack", "modpacks", "shader", "shaders", "pack", "packs", "plugin",
  "que", "cual", "cuales", "para", "por", "con", "sin", "de", "del", "el", "la", "los", "las",
  "un", "una", "unos", "unas", "en", "al", "y", "o", "a", "es", "son", "esta", "este", "esto",
  "como", "tipo", "algo", "creo", "quiero", "necesito", "buscar", "busca", "encuentra",
  "anade", "anaden", "anadir", "agrega", "agregan", "agregar", "pone", "ponen", "poner",
  "mete", "meten", "trae", "traen", "tiene", "tienen", "hace", "hacen", "da", "dan",
  "nuevo", "nueva", "nuevos", "nuevas", "mas", "muy", "todo", "todos", "mejor", "mejores",
  "hecho", "creado", "autor", "creador", "llamado", "llama", "minecraft", "mc",
  "the", "that", "adds", "add", "new", "with", "for", "and", "from", "by", "creator", "author"
]);

const ES_TO_EN_GLOSSARY: Record<string, string[]> = {
  madera: ["wood", "wooden", "timber", "plank", "planks", "log", "logs", "tree"],
  maderas: ["wood", "wooden", "timber", "planks", "trees"],
  leno: ["log", "wood", "timber"],
  tronco: ["log", "logs", "wood", "tree"],
  troncos: ["logs", "wood", "trees"],
  tablon: ["plank", "planks", "wood"],
  tablones: ["planks", "wood"],
  arbol: ["tree", "trees", "forest", "wood"],
  arboles: ["trees", "forest", "wood"],
  bosque: ["forest", "woods", "biome", "trees"],
  bosques: ["forest", "woods", "biomes"],
  mochila: ["backpack", "backpacks", "bag", "storage"],
  mochilas: ["backpacks", "backpack", "bags", "storage"],
  bolsa: ["bag", "pouch", "backpack"],
  mapa: ["map", "minimap", "worldmap", "xaero", "journeymap"],
  mapas: ["map", "minimap", "worldmap"],
  minimapa: ["minimap", "map", "xaero", "journeymap"],
  brujula: ["compass", "navigator", "waystone"],
  bioma: ["biome", "biomes", "worldgen", "terrain"],
  biomas: ["biomes", "biome", "worldgen", "terrain"],
  mueble: ["furniture", "decor", "decoration"],
  muebles: ["furniture", "decor", "decoration", "props"],
  decoracion: ["decoration", "decor", "furniture"],
  silla: ["chair", "furniture", "sit"],
  mesa: ["table", "furniture", "craft"],
  arma: ["weapon", "weapons", "sword", "combat"],
  armas: ["weapons", "weapon", "swords", "combat"],
  espada: ["sword", "swords", "weapon"],
  espadas: ["swords", "sword", "weapons"],
  armadura: ["armor", "armour", "equipment"],
  armaduras: ["armor", "armour", "equipment"],
  escudo: ["shield", "shields", "combat"],
  herramienta: ["tool", "tools", "mining"],
  herramientas: ["tools", "tool", "equipment"],
  pico: ["pickaxe", "tools", "mining"],
  hacha: ["axe", "timber", "tree"],
  comida: ["food", "cooking", "culinary", "farmers"],
  comidas: ["food", "cooking", "crops", "culinary"],
  cocina: ["cooking", "kitchen", "food", "farmers"],
  cocinar: ["cooking", "food", "furnace"],
  cultivo: ["crop", "crops", "farming", "agriculture"],
  cultivos: ["crops", "farming", "agriculture", "food"],
  granja: ["farm", "farming", "crops"],
  animal: ["animal", "animals", "creature", "wildlife"],
  animales: ["animals", "wildlife", "creatures", "mobs"],
  criatura: ["creature", "creatures", "mob", "mobs"],
  criaturas: ["creatures", "mobs", "wildlife", "monsters"],
  monstruo: ["monster", "monsters", "mob", "boss"],
  monstruos: ["monsters", "mobs", "bosses", "horror"],
  jefe: ["boss", "bosses"],
  jefes: ["bosses", "boss"],
  dinosaurio: ["dinosaur", "dinosaurs", "fossil"],
  dinosaurios: ["dinosaurs", "dinosaur", "prehistoric"],
  dragon: ["dragon", "dragons"],
  dragones: ["dragons", "dragon"],
  cueva: ["cave", "caves", "underground"],
  cuevas: ["caves", "cave", "underground"],
  mineral: ["ore", "ores", "mineral", "mining"],
  minerales: ["ores", "ore", "minerals", "mining"],
  mazmorra: ["dungeon", "dungeons", "structure"],
  mazmorras: ["dungeons", "dungeon", "structures"],
  estructura: ["structure", "structures", "dungeon"],
  estructuras: ["structures", "structure", "dungeons", "villages"],
  castillo: ["castle", "fortress", "structure"],
  aldea: ["village", "villages", "villager"],
  aldeas: ["villages", "village", "villagers"],
  aldeano: ["villager", "villagers", "trade"],
  aldeanos: ["villagers", "villager", "trade"],
  cofre: ["chest", "chests", "storage"],
  cofres: ["chests", "chest", "storage"],
  almacenamiento: ["storage", "chest", "inventory"],
  inventario: ["inventory", "sorting", "storage"],
  ordenar: ["sort", "sorting", "inventory"],
  luz: ["light", "lighting", "dynamic", "torch"],
  luces: ["lighting", "light", "dynamic", "lights"],
  iluminacion: ["lighting", "dynamic lights", "shader"],
  antorcha: ["torch", "torches", "light"],
  agua: ["water", "ocean", "aquatic"],
  oceano: ["ocean", "aquatic", "sea", "water"],
  barco: ["boat", "ship", "ships"],
  barcos: ["ships", "boats", "sailing"],
  magia: ["magic", "arcane", "spells", "mana"],
  hechizo: ["spell", "spells", "magic"],
  hechizos: ["spells", "spell", "magic"],
  tecnologia: ["tech", "technology", "machines", "energy"],
  maquina: ["machine", "machines", "automation"],
  maquinas: ["machines", "automation", "tech"],
  energia: ["energy", "power", "tech"],
  optimizacion: ["optimization", "performance", "fps", "sodium"],
  rendimiento: ["performance", "optimization", "fps", "boost"],
  rapido: ["fast", "performance", "optimization"],
  libreria: ["library", "api", "core"],
  librerias: ["library", "api"],
  interfaz: ["hud", "ui", "gui", "interface"],
  vida: ["health", "hearts", "hud"],
  corazones: ["hearts", "health"],
  voz: ["voice", "voicechat", "proximity"],
  sonido: ["sound", "audio", "ambient"],
  sonidos: ["sounds", "sound", "audio"],
  animacion: ["animation", "animations", "visual"],
  animaciones: ["animations", "animation", "player"],
  fisicas: ["physics", "realistic"],
  particulas: ["particles", "particle", "visual"],
  clima: ["weather", "climate", "seasons"],
  estaciones: ["seasons", "weather", "climate"],
  dimension: ["dimension", "dimensions", "portal"],
  dimensiones: ["dimensions", "dimension", "world"],
  transporte: ["transport", "vehicle", "train"],
  vehiculo: ["vehicle", "vehicles", "car"],
  vehiculos: ["vehicles", "vehicle", "cars"],
  tren: ["train", "trains", "rail", "create"],
  trenes: ["trains", "train", "create"],
  mascota: ["pet", "pets", "tame"],
  mascotas: ["pets", "pet", "animals"],
  receta: ["recipe", "recipes", "jei", "rei", "emi"],
  recetas: ["recipes", "recipe", "jei", "emi"],
  sangre: ["blood", "gore", "combat"],
  terror: ["horror", "scary", "dweller"],
  miedo: ["horror", "scary", "creepy"],
  piedra: ["stone", "rock", "blocks"],
  bloques: ["blocks", "building", "construction"],
  construccion: ["building", "blocks", "decoration"]
};

function isSubsequence(needle: string, haystack: string): boolean {
  if (!needle || needle.length > haystack.length) return false;
  let ni = 0;
  for (let hi = 0; hi < haystack.length && ni < needle.length; hi++) {
    if (haystack[ni === 0 ? hi : hi] === needle[ni]) ni++;
  }
  return ni === needle.length;
}

function extractSmartTokens(rawQuery: string): { rawNorm: string; tokens: string[]; expandedGroups: string[][]; isDescriptive: boolean } {
  const rawNorm = normalizeSearchText(rawQuery);
  if (!rawNorm) return { rawNorm: "", tokens: [], expandedGroups: [], isDescriptive: false };
  const words = rawNorm.split(" ").filter(Boolean);
  const meaningful = words.filter(w => !STOPWORDS.has(w));
  const usedWords = meaningful.length > 0 ? meaningful : words;
  const isDescriptive = words.length >= 2 || usedWords.some(w => !!ES_TO_EN_GLOSSARY[w]);
  const expandedGroups = usedWords.map(w => {
    const list = [w];
    const mapped = ES_TO_EN_GLOSSARY[w];
    if (mapped) mapped.forEach(m => { if (!list.includes(m)) list.push(m); });
    if (w.endsWith("s") && w.length > 3) {
      const singular = w.slice(0, -1);
      if (!list.includes(singular)) list.push(singular);
      const singMap = ES_TO_EN_GLOSSARY[singular];
      if (singMap) singMap.forEach(m => { if (!list.includes(m)) list.push(m); });
    }
    return list;
  });
  return { rawNorm, tokens: usedWords, expandedGroups, isDescriptive };
}

export function scoreSmartMatch(
  fields: { title: string; author?: string; description?: string; slug?: string; fileName?: string; modId?: string | null; categories?: string[] },
  rawQuery: string
): number {
  const { rawNorm, tokens, expandedGroups } = extractSmartTokens(rawQuery);
  if (!rawNorm) return 1;
  const title = normalizeSearchText(fields.title || "");
  const author = normalizeSearchText(fields.author || "");
  const desc = normalizeSearchText(fields.description || "");
  const slug = normalizeSearchText(fields.slug || "");
  const fname = normalizeSearchText(fields.fileName || "");
  const mid = normalizeSearchText(fields.modId || "");
  const cats = normalizeSearchText((fields.categories ?? []).join(" "));
  const combined = `${title} ${author} ${slug} ${mid} ${fname} ${cats} ${desc}`.trim();

  let score = 0;
  if (title === rawNorm || author === rawNorm) score += 260;
  else if (title.startsWith(rawNorm)) score += 180;
  else if (author.startsWith(rawNorm)) score += 165;
  else if (title.split(/[\s_-]+/).some(w => w.startsWith(rawNorm))) score += 130;
  else if (author.split(/[\s_-]+/).some(w => w.startsWith(rawNorm))) score += 115;
  else if (title.includes(rawNorm)) score += 95;
  else if (author.includes(rawNorm)) score += 88;
  else if (slug.includes(rawNorm) || mid.includes(rawNorm)) score += 75;
  else if (desc.includes(rawNorm) || cats.includes(rawNorm) || fname.includes(rawNorm)) score += 55;

  if (expandedGroups.length > 0) {
    let matchedGroups = 0;
    let groupScore = 0;
    for (const group of expandedGroups) {
      let best = 0;
      for (const variant of group) {
        if (title.startsWith(variant)) best = Math.max(best, 72);
        else if (title.split(/[\s_-]+/).some(w => w.startsWith(variant))) best = Math.max(best, 58);
        else if (author.includes(variant)) best = Math.max(best, 52);
        else if (title.includes(variant) || slug.includes(variant)) best = Math.max(best, 44);
        else if (cats.includes(variant) || mid.includes(variant)) best = Math.max(best, 36);
        else if (desc.includes(variant) || fname.includes(variant)) best = Math.max(best, 28);
      }
      if (best > 0) {
        matchedGroups++;
        groupScore += best;
      }
    }
    if (matchedGroups === expandedGroups.length) {
      score += groupScore + 40;
    } else if (expandedGroups.length >= 2 && matchedGroups >= Math.ceil(expandedGroups.length * 0.6)) {
      score += Math.round(groupScore * 0.65);
    }
  }

  if (score === 0 && tokens.length === 1 && tokens[0].length >= 2) {
    const compactNeedle = tokens[0].replace(/[\s_-]+/g, "");
    const compactTitle = title.replace(/[\s_-]+/g, "");
    const compactAuthor = author.replace(/[\s_-]+/g, "");
    const initials = title.split(/[\s_-]+/).filter(Boolean).map(w => w[0]).join("");
    if (initials.startsWith(compactNeedle)) score += 62;
    else if (isSubsequence(compactNeedle, compactTitle)) score += 32;
    else if (isSubsequence(compactNeedle, compactAuthor)) score += 26;
  }

  if (score === 0 && rawNorm.length === 1) {
    if (combined.split(/[\s_-]+/).some(w => w.startsWith(rawNorm))) score += 18;
  }

  return score;
}

export function scoreLocalSmartItem(item: InstalledContentItem, rawQuery: string): number {
  return scoreSmartMatch({
    title: item.name,
    author: item.author,
    description: item.description,
    slug: item.slug,
    fileName: item.fileName,
    modId: item.modId,
    categories: item.categories
  }, rawQuery);
}

export function prepareRemoteSmartQuery(rawQuery: string): {
  apiQuery: string;
  authorCandidate: string | null;
  isDescriptive: boolean;
  hintLabel: string | null;
} {
  const trimmed = rawQuery.trim();
  if (!trimmed) return { apiQuery: "", authorCandidate: null, isDescriptive: false, hintLabel: null };
  const { rawNorm, tokens, expandedGroups, isDescriptive } = extractSmartTokens(trimmed);
  const authorCandidate = /^[a-zA-Z0-9_-]{2,28}$/.test(trimmed) ? trimmed : null;

  if (!isDescriptive) {
    return {
      apiQuery: trimmed,
      authorCandidate,
      isDescriptive: false,
      hintLabel: authorCandidate ? `Buscando proyectos, creadores y descripciones para "${trimmed}"` : null
    };
  }

  const searchTerms: string[] = [];
  let translated = false;
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const enList = ES_TO_EN_GLOSSARY[tok] || (tok.endsWith("s") && tok.length > 3 ? ES_TO_EN_GLOSSARY[tok.slice(0, -1)] : undefined);
    if (enList && enList.length > 0) {
      searchTerms.push(enList[0]);
      translated = true;
    } else {
      searchTerms.push(expandedGroups[i]?.[0] || tok);
    }
  }

  const apiQuery = Array.from(new Set(searchTerms)).slice(0, 4).join(" ").trim() || trimmed;
  const hintLabel =
    translated || apiQuery !== rawNorm
      ? `Búsqueda inteligente: "${apiQuery}" · título, creador y descripción`
      : "Búsqueda inteligente por título, creador y descripción";
  return { apiQuery, authorCandidate, isDescriptive: true, hintLabel };
}

export function rankRemoteSmartResults<
  T extends { project_id: string; slug: string; title: string; description: string; categories: string[]; downloads: number; author: string }
>(hits: T[], rawQuery: string): T[] {
  const trimmed = rawQuery.trim();
  if (!trimmed || hits.length <= 1) return hits;
  const scored = hits.map((h, idx) => ({
    item: h,
    idx,
    score: scoreSmartMatch({
      title: h.title,
      author: h.author,
      description: h.description,
      slug: h.slug,
      categories: h.categories
    }, trimmed)
  }));
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.idx - b.idx;
  });
  return scored.map(s => s.item);
}
