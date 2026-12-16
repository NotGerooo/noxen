import { invoke } from "@tauri-apps/api/core";

export interface InstanceModpackMeta {
  source: "modrinth" | "curseforge";
  projectId: string;
  versionId: string;
  versionNumber: string;
  mcVersion: string;
  loader: string;
  title: string;
  datePublished?: string;
  iconUrl?: string | null;
}

const MODPACK_META_KEY = "noxen-instance-modpack-v1";
let modpackMetaCache: Record<string, InstanceModpackMeta> | null = null;
let modpackHydrated = false;
let hydratePromise: Promise<Record<string, InstanceModpackMeta>> | null = null;
const pendingMetaEdits: Record<string, InstanceModpackMeta> = {};

function readLocalStorageMeta(): Record<string, InstanceModpackMeta> {
  try {
    const parsed = JSON.parse(localStorage.getItem(MODPACK_META_KEY) || "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}

export function loadModpackMetaMap(): Record<string, InstanceModpackMeta> {
  if (modpackMetaCache !== null) return { ...modpackMetaCache };
  const initial = readLocalStorageMeta();
  modpackMetaCache = initial;
  return { ...initial };
}

export function saveModpackMetaMap(map: Record<string, InstanceModpackMeta>): void {
  modpackMetaCache = { ...map };
  try { localStorage.setItem(MODPACK_META_KEY, JSON.stringify(modpackMetaCache)); } catch {}
  if (modpackHydrated) {
    void invoke("save_modpack_meta", { dataJson: JSON.stringify(modpackMetaCache) }).catch(() => {});
  }
  window.dispatchEvent(new CustomEvent("noxen-modpack-meta-updated"));
}

export function upsertModpackMeta(instanceId: string, meta: InstanceModpackMeta): Record<string, InstanceModpackMeta> {
  if (!modpackHydrated) pendingMetaEdits[instanceId] = meta;
  const next = { ...loadModpackMetaMap(), [instanceId]: meta };
  saveModpackMetaMap(next);
  return next;
}

export async function hydrateModpackMetaFromDisk(): Promise<Record<string, InstanceModpackMeta>> {
  if (modpackHydrated && modpackMetaCache !== null) return { ...modpackMetaCache };
  if (hydratePromise) return hydratePromise;
  hydratePromise = (async () => {
    const lsMap = readLocalStorageMeta();
    try {
      const raw = await invoke<string>("load_modpack_meta");
      if (raw && raw.trim() !== "") {
        const parsed = JSON.parse(raw);
        const diskMap: Record<string, InstanceModpackMeta> = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
        const merged = { ...diskMap, ...pendingMetaEdits };
        modpackMetaCache = merged;
        modpackHydrated = true;
        try { localStorage.setItem(MODPACK_META_KEY, JSON.stringify(merged)); } catch {}
        if (Object.keys(pendingMetaEdits).length > 0) {
          void invoke("save_modpack_meta", { dataJson: JSON.stringify(merged) }).catch(() => {});
        }
        window.dispatchEvent(new CustomEvent("noxen-modpack-meta-updated"));
        return { ...merged };
      }
    } catch {}
    const merged = { ...lsMap, ...pendingMetaEdits };
    modpackMetaCache = merged;
    modpackHydrated = true;
    try { localStorage.setItem(MODPACK_META_KEY, JSON.stringify(merged)); } catch {}
    if (Object.keys(merged).length > 0) {
      void invoke("save_modpack_meta", { dataJson: JSON.stringify(merged) }).catch(() => {});
    }
    window.dispatchEvent(new CustomEvent("noxen-modpack-meta-updated"));
    return { ...merged };
  })().finally(() => { hydratePromise = null; });
  return hydratePromise;
}