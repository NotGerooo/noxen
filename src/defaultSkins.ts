import { invoke } from "@tauri-apps/api/core";
import { SkinViewer } from "skinview3d";

export interface DefaultSkinDef {
  id: string;
  name: string;
  model: "default" | "slim";
  url: string;
}

export interface DefaultCapeDef {
  id: string;
  name: string;
  color: string;
  url: string;
}

export const DEFAULT_SKINS: DefaultSkinDef[] = [
  {
    id: "steve",
    name: "Steve",
    model: "default",
    url: "https://assets.mcasset.cloud/1.21.4/assets/minecraft/textures/entity/player/wide/steve.png"
  },
  {
    id: "alex",
    name: "Alex",
    model: "slim",
    url: "https://assets.mcasset.cloud/1.21.4/assets/minecraft/textures/entity/player/slim/alex.png"
  },
  {
    id: "noor",
    name: "Noor",
    model: "slim",
    url: "https://assets.mcasset.cloud/1.21.4/assets/minecraft/textures/entity/player/slim/noor.png"
  },
  {
    id: "sunny",
    name: "Sunny",
    model: "default",
    url: "https://assets.mcasset.cloud/1.21.4/assets/minecraft/textures/entity/player/wide/sunny.png"
  },
  {
    id: "ari",
    name: "Ari",
    model: "slim",
    url: "https://assets.mcasset.cloud/1.21.4/assets/minecraft/textures/entity/player/slim/ari.png"
  },
  {
    id: "efe",
    name: "Efe",
    model: "slim",
    url: "https://assets.mcasset.cloud/1.21.4/assets/minecraft/textures/entity/player/slim/efe.png"
  },
  {
    id: "kai",
    name: "Kai",
    model: "default",
    url: "https://assets.mcasset.cloud/1.21.4/assets/minecraft/textures/entity/player/wide/kai.png"
  },
  {
    id: "makena",
    name: "Makena",
    model: "slim",
    url: "https://assets.mcasset.cloud/1.21.4/assets/minecraft/textures/entity/player/slim/makena.png"
  },
  {
    id: "zuri",
    name: "Zuri",
    model: "default",
    url: "https://assets.mcasset.cloud/1.21.4/assets/minecraft/textures/entity/player/wide/zuri.png"
  }
];

export const DEFAULT_CAPES: DefaultCapeDef[] = [
  {
    id: "migrator",
    name: "Migrator",
    color: "#ef4444",
    url: "https://textures.minecraft.net/texture/2340c0e03dd24a11b15a8b33c2a7e9e32abb2051b2481d0ba7defd635ca7a933"
  },
  {
    id: "cherry",
    name: "Cherry Blossom",
    color: "#f472b6",
    url: "https://textures.minecraft.net/texture/afd553b39358a24edfe3b8a9a939fa5fa4faa4d9a9c3d6af8eafb377fa05c2bb"
  },
  {
    id: "anniversary15",
    name: "15° Aniversario",
    color: "#22c55e",
    url: "https://textures.minecraft.net/texture/cd9d82ab17fd92022dbd4a86cde4c382a7540e117fae7b9a2853658505a80625"
  },
  {
    id: "vanilla",
    name: "Vanilla",
    color: "#84cc16",
    url: "https://textures.minecraft.net/texture/f9a76537647989f9a0b6d001e320dac591c359e9e61a31f4ce11c88f207f0ad4"
  },
  {
    id: "purple_heart",
    name: "Purple Heart",
    color: "#a855f7",
    url: "https://textures.minecraft.net/texture/cb40a92e32b57fd732a00fc325e7afb00a7ca74936ad50d8e860152e482cfbde"
  },
  {
    id: "pan",
    name: "Pan",
    color: "#eab308",
    url: "https://textures.minecraft.net/texture/28de4a81688ad18b49e735a273e086c18f1e3966956123ccb574034c06f5d336"
  },
  {
    id: "office",
    name: "Mojang Office",
    color: "#38bdf8",
    url: "https://textures.minecraft.net/texture/5c29410057e32abec02d870ecb52ec25fb45ea81e785a7854ae8429d7236ca26"
  }
];

const TEXTURE_CACHE_KEY = "noxen-official-textures-v2";

function readCache(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(TEXTURE_CACHE_KEY) || "{}");
  } catch {
    return {};
  }
}

function writeCache(map: Record<string, string>) {
  try {
    localStorage.setItem(TEXTURE_CACHE_KEY, JSON.stringify(map));
  } catch {
    // Ignora si el almacenamiento está lleno
  }
}

export function buildFallbackSteveDataUrl(): string {
  const canvas = document.createElement("canvas");
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#c8906b";
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = "#462d1b";
  ctx.fillRect(8, 0, 8, 8);
  ctx.fillRect(8, 8, 8, 2);
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(9, 12, 1, 1);
  ctx.fillRect(14, 12, 1, 1);
  ctx.fillStyle = "#4b439e";
  ctx.fillRect(10, 12, 1, 1);
  ctx.fillRect(13, 12, 1, 1);
  ctx.fillStyle = "#14a3b5";
  ctx.fillRect(16, 16, 24, 16);
  ctx.fillStyle = "#2e4199";
  ctx.fillRect(0, 16, 16, 16);
  ctx.fillRect(16, 48, 16, 16);
  return canvas.toDataURL("image/png");
}

export async function loadOfficialDefaultTextures(): Promise<{
  skins: Record<string, string>;
  capes: Record<string, string>;
}> {
  const cache = readCache();
  let dirty = false;

  const fetchOne = async (key: string, url: string) => {
    if (cache[key]) return;
    try {
      const dataUrl = await invoke<string>("fetch_texture_data_url", { url });
      if (dataUrl) {
        cache[key] = dataUrl;
        dirty = true;
      }
    } catch {
      // Silencio si no hay internet
    }
  };

  await Promise.all([
    ...DEFAULT_SKINS.map(s => fetchOne(`skin:${s.id}`, s.url)),
    ...DEFAULT_CAPES.map(c => fetchOne(`cape:${c.id}`, c.url))
  ]);

  if (dirty) writeCache(cache);

  const skins: Record<string, string> = {};
  DEFAULT_SKINS.forEach(s => {
    if (cache[`skin:${s.id}`]) skins[s.id] = cache[`skin:${s.id}`];
  });

  const capes: Record<string, string> = {};
  DEFAULT_CAPES.forEach(c => {
    if (cache[`cape:${c.id}`]) capes[c.id] = cache[`cape:${c.id}`];
  });

  return { skins, capes };
}

let cached3DThumbnails: Record<string, string> | null = null;

export async function renderOfficial3DThumbnails(
  skinTextures: Record<string, string>
): Promise<Record<string, string>> {
  const availableIds = DEFAULT_SKINS.filter(s => !!skinTextures[s.id]).map(s => s.id);
  if (
    cached3DThumbnails &&
    availableIds.length > 0 &&
    availableIds.every(id => !!cached3DThumbnails?.[id])
  ) {
    return cached3DThumbnails;
  }

  const canvas = document.createElement("canvas");
  const viewer = new SkinViewer({
    canvas,
    width: 150,
    height: 195,
    pixelRatio: 2,
    preserveDrawingBuffer: true,
    enableControls: false,
    renderPaused: true,
    zoom: 0.92
  });

  viewer.playerWrapper.rotation.y = 0.45;
  viewer.playerObject.rotation.x = 0.05;

  const out: Record<string, string> = {};
  for (const def of DEFAULT_SKINS) {
    const tex = skinTextures[def.id];
    if (!tex) continue;
    try {
      await viewer.loadSkin(tex, { model: def.model });
      viewer.render();
      out[def.id] = canvas.toDataURL("image/png");
    } catch {
      // Omite si falla carga
    }
  }

  viewer.dispose();
  if (Object.keys(out).length > 0) cached3DThumbnails = out;
  return out;
}