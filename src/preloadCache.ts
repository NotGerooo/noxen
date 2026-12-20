import { hydrateModpackMetaFromDisk } from "./modpackMetaStore";
import { invoke } from "@tauri-apps/api/core";
import type { InstalledContentItem } from "./InstanceContentBrowser";
import type { InstanceItem, MinecraftVersion } from "./InstanceSettingsModal";
import { loadUiSettings } from "./settingsStore";

export type BootAvailableUpdate = {
  projectId: string;
  versionId: string;
  versionNumber: string;
  fileName: string;
  sha1: string;
  source: "modrinth" | "curseforge";
  datePublished?: string;
  gameVersions?: string[];
  loaders?: string[];
};

type DiskModInfo = {
  file_name: string;
  content_type: "mod" | "resourcepack" | "datapack" | "shader";
  enabled: boolean;
  sha1?: string | null;
};

type SearchLite = {
  hits: { project_id: string; slug: string; title: string }[];
};

type VersionLite = {
  id: string;
  version_number: string;
  game_versions: string[];
  loaders: string[];
  date_published: string;
  primary_filename?: string | null;
};

export const bootCache: {
  instances: InstanceItem[] | null;
  versions: MinecraftVersion[] | null;
  updatesByInstance: Record<string, Record<string, BootAvailableUpdate>>;
  syncedAt: Record<string, number>;
  updatesCheckedAt: Record<string, number>;
} = {
  instances: null,
  versions: null,
  updatesByInstance: {},
  syncedAt: {},
  updatesCheckedAt: {}
};

function normKey(v: string): string {
  return v.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isCompat(v: VersionLite, inst: InstanceItem, type: InstalledContentItem["type"]): boolean {
  if (!v.game_versions.includes(inst.version)) return false;
  if (type !== "mod") return true;
  const il = inst.loader.toLowerCase();
  if (il === "vanilla") return false;
  const ls = v.loaders.map(l => l.toLowerCase());
  return ls.includes(il) || (il === "quilt" && ls.includes("fabric"));
}

function withTimeout<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>(resolve => window.setTimeout(() => resolve(fallback), ms))
  ]);
}

export function installedItemKey(item: Pick<InstalledContentItem, "type" | "fileName">): string {
  const cleanFile = (item.fileName || "").replace(/\.disabled$/i, "").toLowerCase();
  return `${item.type}:${cleanFile}`;
}

export function dedupeInstalled(list: InstalledContentItem[]): InstalledContentItem[] {
  if (!Array.isArray(list) || list.length <= 1) return Array.isArray(list) ? list : [];
  const seen = new Map<string, InstalledContentItem>();
  const metaScore = (it: InstalledContentItem): number =>
    (it.projectId ? 2 : 0) +
    (it.curseforgeId ? 2 : 0) +
    (it.iconUrl ? 1 : 0) +
    (it.versionId ? 1 : 0) +
    (it.author && it.author !== "Local" ? 1 : 0) +
    (it.description && it.description !== "Incluido en el modpack" ? 1 : 0);
  for (const item of list) {
    if (!item || !item.fileName) continue;
    const key = installedItemKey(item);
    const prev = seen.get(key);
    if (!prev) {
      seen.set(key, item);
      continue;
    }
    const primary = metaScore(item) >= metaScore(prev) ? item : prev;
    const secondary = primary === item ? prev : item;
    seen.set(key, {
      ...secondary,
      ...primary,
      iconUrl: primary.iconUrl || secondary.iconUrl,
      projectId: primary.projectId || secondary.projectId,
      curseforgeId: primary.curseforgeId || secondary.curseforgeId,
      versionId: primary.versionId || secondary.versionId,
      slug: primary.slug || secondary.slug,
      sha1: primary.sha1 || secondary.sha1,
      source: primary.source || secondary.source,
      categories: primary.categories ?? secondary.categories,
      requiredProjectIds: primary.requiredProjectIds ?? secondary.requiredProjectIds
    });
  }
  return Array.from(seen.values());
}

export function dedupeInstalledMap(
  rawMap: Record<string, InstalledContentItem[]>
): Record<string, InstalledContentItem[]> {
  const out: Record<string, InstalledContentItem[]> = {};
  if (!rawMap || typeof rawMap !== "object") return out;
  for (const [instId, list] of Object.entries(rawMap)) {
    out[instId] = dedupeInstalled(Array.isArray(list) ? list : []);
  }
  return out;
}

export function upsertInstalledItem(
  list: InstalledContentItem[],
  newItem: InstalledContentItem
): InstalledContentItem[] {
  const key = installedItemKey(newItem);
  const deduped = dedupeInstalled(list);
  const existingIdx = deduped.findIndex(it => installedItemKey(it) === key);
  if (existingIdx >= 0) {
    const next = [...deduped];
    next[existingIdx] = newItem;
    return next;
  }
  return [newItem, ...deduped];
}

export async function runBootPreload(opts: {
  selectedName: string;
  onProgress: (pct: number, status: string) => void;
  onInstances?: (list: InstanceItem[]) => void;
  extraTasks?: Promise<unknown>[];
}): Promise<void> {
  opts.onProgress(22, "Cargando instancias y versiones...");

  const [instRes, verRes] = await Promise.allSettled([
    invoke<InstanceItem[]>("load_instances"),
    invoke<MinecraftVersion[]>("get_minecraft_versions")
  ]);

  const instances = instRes.status === "fulfilled" ? instRes.value : [];
  if (instRes.status === "fulfilled") {
    bootCache.instances = instances;
    opts.onInstances?.(instances);
  }
  if (verRes.status === "fulfilled") {
    bootCache.versions = verRes.value;
  }

  opts.onProgress(48, "Sincronizando mods e iconos...");

  let storedMap: Record<string, InstalledContentItem[]> = {};
  try {
    storedMap = dedupeInstalledMap(JSON.parse(localStorage.getItem("noxen-instance-content") || "{}"));
  } catch {
    storedMap = {};
  }

  if (instances.length > 0) {
    const syncPairs = await Promise.all(
      instances.map(async inst => {
        try {
          const diskMods = await invoke<DiskModInfo[]>("sync_instance_mods", {
            instanceId: inst.id
          });
          return [inst.id, diskMods] as const;
        } catch {
          return [inst.id, [] as DiskModInfo[]] as const;
        }
      })
    );

    const hashesToLookup = new Set<string>();
    const now = Date.now();

    for (const [instId, diskMods] of syncPairs) {
      bootCache.syncedAt[instId] = now;
      if (diskMods.length === 0) continue;

      const current = dedupeInstalled(storedMap[instId] ?? []);
      const byBase = new Map<string, InstalledContentItem>();
      const byPrefix = new Map<string, InstalledContentItem>();
      current.forEach(it => {
        const itemKey = installedItemKey(it);
        if (!byBase.has(itemKey)) byBase.set(itemKey, it);
        const pfx = (it.slug || it.name).toLowerCase().replace(/[^a-z0-9]/g, "");
        if (pfx) {
          const typedPfx = `${it.type}:${pfx}`;
          if (!byPrefix.has(typedPfx)) byPrefix.set(typedPfx, it);
        }
      });

      const used = new Set<string>();
      const merged: InstalledContentItem[] = diskMods.map(dm => {
        const base = dm.file_name.replace(/\.disabled$/i, "").toLowerCase();
        const itemKey = `${dm.content_type}:${base}`;
        const baseCand = byBase.get(itemKey);
        let existing = baseCand && !used.has(baseCand.id) ? baseCand : undefined;
        if (!existing) {
          const cleanBase = base.replace(/\.(jar|zip)$/i, "").replace(/[^a-z0-9]/g, "");
          for (const [typedPfx, cand] of byPrefix.entries()) {
            const sep = typedPfx.indexOf(":");
            const candType = typedPfx.slice(0, sep);
            const pfx = typedPfx.slice(sep + 1);
            if (candType === dm.content_type && !used.has(cand.id) && pfx.length >= 3 && cleanBase.startsWith(pfx)) {
              existing = cand;
              break;
            }
          }
        }
        if (existing) {
          used.add(existing.id);
          const shaChanged = !!dm.sha1 && !!existing.sha1 && dm.sha1 !== existing.sha1;
          const item: InstalledContentItem = {
            ...existing,
            fileName: dm.file_name,
            enabled: dm.enabled,
            sha1: dm.sha1 || existing.sha1,
            versionId: shaChanged ? undefined : existing.versionId,
            gameVersions: shaChanged ? undefined : existing.gameVersions,
            loaders: shaChanged ? undefined : existing.loaders
          };
          if (item.sha1 && (!item.iconUrl || !item.versionId || !item.gameVersions || !item.loaders || !item.datePublished)) {
            hashesToLookup.add(item.sha1);
          }
          return item;
        }
        if (dm.sha1) hashesToLookup.add(dm.sha1);
        return {
          id: `${instId}-${base}`,
          name: base.replace(/\.(jar|zip)$/i, ""),
          author: "Local",
          versionLabel: "Local",
          fileName: dm.file_name,
          enabled: dm.enabled,
          type: dm.content_type,
          iconUrl: null,
          sha1: dm.sha1
        };
      });

      storedMap[instId] = merged;
    }

    // Lote único Modrinth para iconos + metadata de todas las instancias
    if (hashesToLookup.size > 0) {
      await withTimeout(
        (async () => {
          try {
            const vRes = await fetch("https://api.modrinth.com/v2/version_files", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                hashes: Array.from(hashesToLookup),
                algorithm: "sha1"
              })
            });
            if (!vRes.ok) return;
            const vMap = (await vRes.json()) as Record<
              string,
              {
                id?: string;
                project_id?: string;
                version_number?: string;
                date_published?: string;
                game_versions?: string[];
                loaders?: string[];
              }
            >;

            const pids = Array.from(
              new Set(
                Object.values(vMap)
                  .map(v => v?.project_id)
                  .filter((p): p is string => !!p)
              )
            );
            const projMap = new Map<
              string,
              { id: string; slug: string; title: string; description: string; icon_url: string | null }
            >();
            if (pids.length > 0) {
              const pRes = await fetch(
                `https://api.modrinth.com/v2/projects?ids=${encodeURIComponent(JSON.stringify(pids))}`
              );
              if (pRes.ok) {
                const arr = await pRes.json();
                if (Array.isArray(arr)) arr.forEach(p => p?.id && projMap.set(p.id, p));
              }
            }

            for (const instId of Object.keys(storedMap)) {
              storedMap[instId] = (storedMap[instId] ?? []).map(it => {
                const info = it.sha1 ? vMap[it.sha1] : undefined;
                const pid =
                  it.projectId && !/^\d+$/.test(it.projectId) ? it.projectId : info?.project_id;
                const proj = pid ? projMap.get(pid) : undefined;
                if (!info && !proj) return it;
                return {
                  ...it,
                  projectId: proj?.id || pid || it.projectId,
                  versionId: info?.id || it.versionId,
                  source: it.source || (info ? "modrinth" : undefined),
                  datePublished: info?.date_published || it.datePublished,
                  slug: proj?.slug || it.slug,
                  name: proj?.title || it.name,
                  versionLabel: info?.version_number || it.versionLabel,
                  gameVersions:
                    info?.game_versions && info.game_versions.length > 0
                      ? info.game_versions
                      : it.gameVersions,
                  loaders:
                    info?.loaders && info.loaders.length > 0 ? info.loaders : it.loaders,
                  iconUrl: proj?.icon_url || it.iconUrl,
                  description: proj?.description || it.description
                };
              });
            }
          } catch {
            // Ignora fallo puntual de red
          }
        })(),
        1800,
        undefined
      );
    }

    try {
      localStorage.setItem("noxen-instance-content", JSON.stringify(dedupeInstalledMap(storedMap)));
      window.dispatchEvent(new Event("noxen-content-updated"));
    } catch {
      // Ignora límite de storage
    }

    opts.onProgress(76, "Comprobando actualizaciones...");

    // Pre-comprobar actualizaciones (Modrinth + CurseForge) para la instancia principal
    const primary = instances.find(i => i.name === opts.selectedName) ?? instances[0];
    let isPrimaryModpack = primary ? (primary.id.startsWith("mp-") || primary.id.startsWith("cf-")) : false;
    try {
      const mpMap = await hydrateModpackMetaFromDisk();
      if (primary && mpMap[primary.id]) isPrimaryModpack = true;
    } catch {}
    if (primary && !isPrimaryModpack && primary.loader.toLowerCase() !== "vanilla") {
      const mods = (storedMap[primary.id] ?? []).filter(it => it.type === "mod");
      if (mods.length > 0) {
        const loaders =
          primary.loader.toLowerCase() === "quilt"
            ? ["quilt", "fabric"]
            : [primary.loader.toLowerCase()];
        const nextUpdates: Record<string, BootAvailableUpdate> = {};
        const cfKey = loadUiSettings().curseforgeApiKey || null;

        const mrJob = (async () => {
          const hashed = mods.filter(m => !!m.sha1);
          if (hashed.length === 0) return;
          try {
            const res = await fetch("https://api.modrinth.com/v2/version_files/update", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                hashes: hashed.map(m => m.sha1),
                algorithm: "sha1",
                loaders,
                game_versions: [primary.version]
              })
            });
            if (!res.ok) return;
            const data = (await res.json()) as Record<
              string,
              {
                id?: string;
                project_id?: string;
                version_number?: string;
                date_published?: string;
                game_versions?: string[];
                loaders?: string[];
                files?: { filename?: string; primary?: boolean; hashes?: { sha1?: string } }[];
              }
            >;
            hashed.forEach(item => {
              if (!item.sha1) return;
              const latest = data[item.sha1];
              if (!latest?.id || !latest.version_number) return;
              const pf = latest.files?.find(f => f.primary) ?? latest.files?.[0];
              const newSha = pf?.hashes?.sha1 ?? "";
              if (latest.id !== item.versionId && (!newSha || newSha.toLowerCase() !== item.sha1.toLowerCase())) {
                nextUpdates[item.id] = {
                  projectId: latest.project_id || (item.projectId && !/^\d+$/.test(item.projectId) ? item.projectId : ""),
                  versionId: latest.id,
                  versionNumber: latest.version_number,
                  fileName: pf?.filename || item.fileName,
                  sha1: newSha,
                  source: "modrinth",
                  datePublished: latest.date_published,
                  gameVersions: latest.game_versions,
                  loaders: latest.loaders
                };
              }
            });
          } catch {}
        })();

        const cfJob = (async () => {
          const targets = mods.slice(0, 24);
          for (let i = 0; i < targets.length; i += 8) {
            await Promise.all(
              targets.slice(i, i + 8).map(async item => {
                let cfPid =
                  item.curseforgeId ||
                  (item.source === "curseforge" && item.projectId && /^\d+$/.test(item.projectId)
                    ? item.projectId
                    : undefined);
                if (!cfPid) {
                  try {
                    const sr = await invoke<SearchLite>("search_curseforge_paged", {
                      projectType: "mod",
                      query: item.name,
                      versions: [primary.version],
                      loaders,
                      sortIndex: "relevance",
                      offset: 0,
                      limit: 8,
                      apiKey: cfKey
                    });
                    const k = normKey(item.slug || item.name);
                    const nk = normKey(item.name);
                    cfPid = sr.hits.find(h => {
                      const hs = normKey(h.slug), ht = normKey(h.title);
                      return hs === k || ht === k || hs === nk || ht === nk;
                    })?.project_id;
                    if (cfPid) item.curseforgeId = cfPid;
                  } catch {}
                }
                if (!cfPid) return;
                try {
                  const vs = await invoke<VersionLite[]>("get_curseforge_versions", {
                    projectId: cfPid,
                    apiKey: cfKey
                  });
                  const match = [...vs]
                    .sort((a, b) => Date.parse(b.date_published || "") - Date.parse(a.date_published || ""))
                    .find(v => isCompat(v, primary, "mod"));
                  if (!match || match.id === item.versionId) return;
                  const baseF = item.fileName.replace(/\.disabled$/i, "").toLowerCase();
                  const cfF = (match.primary_filename || `${item.slug || item.name}-${match.version_number}.jar`).toLowerCase();
                  if (cfF === baseF) return;
                  const cfTs = Date.parse(match.date_published || "");
                  const instTs = item.datePublished ? Date.parse(item.datePublished) : 0;
                  const mrUpd = nextUpdates[item.id];
                  const mrTs = mrUpd?.datePublished ? Date.parse(mrUpd.datePublished) : 0;
                  if ((!instTs || cfTs > instTs + 60_000) && (!mrUpd || cfTs > mrTs + 60_000)) {
                    nextUpdates[item.id] = {
                      projectId: cfPid,
                      versionId: match.id,
                      versionNumber: match.version_number,
                      fileName: match.primary_filename || `${item.slug || item.name}-${match.version_number}.jar`,
                      sha1: "",
                      source: "curseforge",
                      datePublished: match.date_published,
                      gameVersions: match.game_versions,
                      loaders: match.loaders
                    };
                  }
                } catch {}
              })
            );
          }
        })();

        await withTimeout(Promise.allSettled([mrJob, cfJob]), 1700, undefined);
        bootCache.updatesByInstance[primary.id] = nextUpdates;
        bootCache.updatesCheckedAt[primary.id] = Date.now();
        try {
          localStorage.setItem("noxen-instance-content", JSON.stringify(dedupeInstalledMap(storedMap)));
          window.dispatchEvent(new Event("noxen-content-updated"));
        } catch {}
      }
    }
  }

  const homePacksTask = (async () => {
    try {
      const cached = JSON.parse(localStorage.getItem("noxen-home-modpacks-v1") || "null");
      if (cached?.ts && Date.now() - cached.ts < 1_800_000 && Array.isArray(cached.items) && cached.items.length >= 3) {
        return;
      }
    } catch {}
    await withTimeout(
      (async () => {
        try {
          const r = await fetch('https://api.modrinth.com/v2/search?facets=[["project_type:modpack"]]&index=downloads&limit=42');
          if (!r.ok) return;
          const d = await r.json();
          if (!Array.isArray(d?.hits)) return;
          const items = (d.hits as Record<string, unknown>[])
            .map(hit => {
              const g = Array.isArray(hit.gallery) ? hit.gallery : [];
              return {
                id: String(hit.project_id ?? ""),
                title: String(hit.title ?? "Modpack"),
                description: String(hit.description ?? ""),
                author: String(hit.author ?? "Comunidad"),
                downloads: Number(hit.downloads ?? 0),
                iconUrl: String(hit.icon_url ?? "").trim(),
                bannerUrl: String(hit.featured_gallery ?? g[0] ?? "").trim()
              };
            })
            .filter(p => p.id && p.bannerUrl.startsWith("https://") && p.iconUrl.startsWith("https://"));
          if (items.length > 0) {
            const trimmed = items.slice(0, Math.floor(items.length / 3) * 3 || Math.min(3, items.length));
            localStorage.setItem("noxen-home-modpacks-v1", JSON.stringify({ ts: Date.now(), items: trimmed }));
          }
        } catch {}
      })(),
      900,
      undefined
    );
  })();

  if (opts.extraTasks && opts.extraTasks.length > 0) {
    await Promise.allSettled([homePacksTask, ...opts.extraTasks]);
  } else {
    await homePacksTask;
  }

  opts.onProgress(100, "Listo");
}