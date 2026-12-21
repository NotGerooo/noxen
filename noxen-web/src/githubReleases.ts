export interface ReleaseAsset { name: string; size: number; downloadCount: number; url: string; }
export interface NoxenRelease {
  id: number; tag: string; name: string; body: string; publishedAt: string;
  htmlUrl: string; isLatest: boolean; setupAsset: ReleaseAsset | null;
  binAsset: ReleaseAsset | null; setupShaUrl: string | null; binShaUrl: string | null; totalDownloads: number;
}
const REPO = "NotGerooo/noxen";
const CACHE_KEY = "noxen-web-releases-v1";
const CACHE_TTL = 5 * 60 * 1000;
export const GITHUB_REPO_URL = `https://github.com/${REPO}`;
export const GITHUB_RELEASES_URL = `${GITHUB_REPO_URL}/releases`;
export const FALLBACK_RELEASE: NoxenRelease = {
  id: 0, tag: "v0.1.5", name: "Noxen 0.1.5 Beta",
  body: "### Novedades destacadas\n- Filtros de categorías estilo Modrinth y CurseForge.\n- Nuevo instalador por pasos con preferencias iniciales.\n- Música ambient C418 espacial y arranque tipo PS3/PS4.",
  publishedAt: "2026-12-20T00:00:00Z", htmlUrl: `${GITHUB_RELEASES_URL}/latest`, isLatest: true,
  setupAsset: { name: "Noxen-Setup.exe", size: 16320512, downloadCount: 0, url: `${GITHUB_RELEASES_URL}/latest` },
  binAsset: null, setupShaUrl: null, binShaUrl: null, totalDownloads: 0
};
interface RawAsset { name?: string; size?: number; download_count?: number; browser_download_url?: string; }
interface RawRelease { id?: number; tag_name?: string; name?: string; body?: string; published_at?: string; html_url?: string; draft?: boolean; prerelease?: boolean; assets?: RawAsset[]; }
export function formatMb(bytes: number): string { return bytes > 0 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : ""; }
export function formatDateEs(iso: string): string {
  const d = new Date(iso); if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("es-CO", { year: "numeric", month: "long", day: "numeric" });
}
export async function fetchReleases(): Promise<NoxenRelease[]> {
  try {
    const cachedRaw = sessionStorage.getItem(CACHE_KEY);
    if (cachedRaw) {
      const cached = JSON.parse(cachedRaw) as { at: number; items: NoxenRelease[] };
      if (Date.now() - cached.at < CACHE_TTL && Array.isArray(cached.items) && cached.items.length > 0) return cached.items;
    }
  } catch {}
  const res = await fetch(`https://api.github.com/repos/${REPO}/releases?per_page=20`, { headers: { Accept: "application/vnd.github+json" } });
  if (!res.ok) throw new Error(`GitHub ${res.status}`);
  const raw = (await res.json()) as RawRelease[];
  const clean = raw.filter(r => !r.draft && !r.prerelease);
  const mapped: NoxenRelease[] = clean.map((r, idx) => {
    const assets: ReleaseAsset[] = (r.assets ?? []).filter(a => a.name && a.browser_download_url).map(a => ({ name: String(a.name), size: Number(a.size ?? 0), downloadCount: Number(a.download_count ?? 0), url: String(a.browser_download_url) }));
    const findBy = (n: string) => assets.find(a => a.name.toLowerCase() === n.toLowerCase()) ?? null;
    const setupAsset = findBy("Noxen-Setup.exe") ?? assets.find(a => a.name.toLowerCase().endsWith(".exe") && a.name.toLowerCase() !== "noxen.exe") ?? null;
    const binAsset = findBy("noxen.exe");
    const setupShaUrl = setupAsset ? findBy(`${setupAsset.name}.sha256`)?.url ?? null : null;
    const binShaUrl = binAsset ? findBy("noxen.exe.sha256")?.url ?? null : null;
    const totalDownloads = assets.filter(a => a.name.toLowerCase().endsWith(".exe")).reduce((acc, a) => acc + a.downloadCount, 0);
    return {
      id: Number(r.id ?? idx), tag: String(r.tag_name ?? ""), name: String(r.name || r.tag_name || "Release"),
      body: String(r.body ?? ""), publishedAt: String(r.published_at ?? ""), htmlUrl: String(r.html_url ?? GITHUB_RELEASES_URL),
      isLatest: idx === 0, setupAsset, binAsset, setupShaUrl, binShaUrl, totalDownloads
    };
  });
  if (mapped.length > 0) { try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ at: Date.now(), items: mapped })); } catch {} }
  return mapped.length > 0 ? mapped : [FALLBACK_RELEASE];
}
export async function fetchSha256Text(url: string): Promise<string> {
  const res = await fetch(url); if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const txt = (await res.text()).trim();
  const token = txt.split(/\s+/)[0] ?? "";
  return /^[a-fA-F0-9]{64}$/.test(token) ? token.toLowerCase() : txt;
}
