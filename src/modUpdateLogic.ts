export type UpdateCandidate = {
  id: string;
  version_number: string;
  game_versions: string[];
  loaders: string[];
  primary_filename?: string | null;
  sha1?: string | null;
  file_fingerprint?: number | null;
  date_published?: string;
  source?: "modrinth" | "curseforge";
};

export type InstalledModSnapshot = {
  versionLabel?: string | null;
  fileName?: string | null;
  sha1?: string | null;
  fileFingerprint?: number | null;
};

export type ParsedModVersion = {
  nums: number[];
  preRank: number;
  preNum: number;
  raw: string;
};

const PRE_RANKS: Record<string, number> = { snapshot: 0, a: 1, alpha: 1, b: 2, beta: 2, pre: 3, rc: 4 };
const LOADERS_RX = /(?:^|[\s._+\-/()\[\]])(neoforge|fabric|quilt|forge|universal|common|client|server|release|for)(?=$|[\s._+\-/()\[\]])/gi;
const VER_TOKEN_RX = /(?:^|[^0-9a-zA-Z])v?(\d+(?:\.\d+)+)(?:[-.](alpha|beta|rc|pre|snapshot|a|b)(?:[-.]?(\d+))?)?(?=$|[^0-9a-zA-Z])/gi;

function escapeRx(v: string): string {
  return v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function extractModVersion(input: string | null | undefined, mcVersion: string): ParsedModVersion | null {
  if (!input) return null;
  let s = input.trim();
  if (!s) return null;
  const low = s.toLowerCase();
  if (low === "local" || low === "desconocida" || low === "unknown") return null;

  s = s.replace(/\.disabled$/i, "").replace(/\.(jar|zip)$/i, "");
  s = s.replace(/\+(?:build|rev|git|sha|commit|mc|fabric|forge|neoforge|quilt)[a-z0-9._-]*/gi, " ");
  s = s.replace(/\+\d+(?:\.\d+)+[a-z0-9._-]*/gi, " ");
  s = s.replace(/\bmc[-_ ]?\d+(?:\.\d+)+(?:[-_.]?x)?\b/gi, " ");
  if (mcVersion && mcVersion.trim()) {
    const mcEsc = escapeRx(mcVersion.trim());
    s = s.replace(new RegExp(`(^|[^0-9.])${mcEsc}(?=$|[^0-9.])`, "gi"), "$1 ");
  }
  s = s.replace(LOADERS_RX, " ");

  const found: ParsedModVersion[] = [];
  VER_TOKEN_RX.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = VER_TOKEN_RX.exec(s)) !== null) {
    const nums = m[1].split(".").map(n => Number.parseInt(n, 10));
    if (nums.some(n => !Number.isFinite(n))) continue;
    const preTag = m[2] ? m[2].toLowerCase() : "";
    const preRank = preTag ? (PRE_RANKS[preTag] ?? 5) : 5;
    const preNum = m[3] ? Number.parseInt(m[3], 10) : 0;
    found.push({ nums, preRank, preNum: Number.isFinite(preNum) ? preNum : 0, raw: m[0].replace(/^[^0-9vV]+/, "") });
  }
  if (found.length === 0) return null;
  for (let i = 1; i < found.length; i++) {
    if (compareParsedVersions(found[0], found[i]) !== 0) return null;
  }
  return found[0];
}

export function compareParsedVersions(a: ParsedModVersion, b: ParsedModVersion): number {
  const maxLen = Math.max(a.nums.length, b.nums.length);
  for (let i = 0; i < maxLen; i++) {
    const av = a.nums[i] ?? 0;
    const bv = b.nums[i] ?? 0;
    if (av !== bv) return av > bv ? 1 : -1;
  }
  if (a.preRank !== b.preRank) return a.preRank > b.preRank ? 1 : -1;
  if (a.preNum !== b.preNum) return a.preNum > b.preNum ? 1 : -1;
  return 0;
}

export function resolveModVersion(mcVersion: string, primary?: string | null, secondary?: string | null): ParsedModVersion | null {
  const v1 = extractModVersion(primary, mcVersion);
  const v2 = extractModVersion(secondary, mcVersion);
  if (v1 && v2) return compareParsedVersions(v1, v2) === 0 ? v1 : null;
  return v1 ?? v2;
}

export function isCandidateCompatible(
  candidate: Pick<UpdateCandidate, "game_versions" | "loaders">,
  mcVersion: string,
  instLoader: string,
  contentType: "mod" | "resourcepack" | "datapack" | "shader"
): boolean {
  if (!candidate.game_versions || !candidate.game_versions.includes(mcVersion)) return false;
  if (contentType !== "mod") return true;
  const ld = instLoader.toLowerCase();
  if (ld === "vanilla") return false;
  const candLoaders = (candidate.loaders ?? []).map(l => l.toLowerCase());
  if (candLoaders.length === 0) return false;
  return candLoaders.includes(ld) || (ld === "quilt" && candLoaders.includes("fabric"));
}

export function matchesKnownHash(installed: InstalledModSnapshot, candidate: Pick<UpdateCandidate, "sha1" | "file_fingerprint">): boolean {
  if (installed.sha1 && candidate.sha1 && installed.sha1.toLowerCase() === candidate.sha1.toLowerCase()) return true;
  if (installed.fileFingerprint != null && candidate.file_fingerprint != null && installed.fileFingerprint === candidate.file_fingerprint) return true;
  return false;
}

export function shouldOfferModUpdate(
  installed: InstalledModSnapshot,
  candidate: UpdateCandidate,
  mcVersion: string,
  instLoader: string,
  contentType: "mod" | "resourcepack" | "datapack" | "shader"
): boolean {
  if (!isCandidateCompatible(candidate, mcVersion, instLoader, contentType)) return false;
  if (matchesKnownHash(installed, candidate)) return false;
  const instVer = resolveModVersion(mcVersion, installed.fileName, installed.versionLabel);
  const candVer = resolveModVersion(mcVersion, candidate.primary_filename, candidate.version_number);
  if (!instVer || !candVer) return false;
  return compareParsedVersions(candVer, instVer) > 0;
}

export function isStrictlyNewerThanExisting(
  candidate: Pick<UpdateCandidate, "primary_filename" | "version_number">,
  existing: { fileName?: string | null; versionNumber?: string | null },
  mcVersion: string
): boolean {
  const candVer = resolveModVersion(mcVersion, candidate.primary_filename, candidate.version_number);
  const existVer = resolveModVersion(mcVersion, existing.fileName, existing.versionNumber);
  if (!candVer || !existVer) return false;
  return compareParsedVersions(candVer, existVer) > 0;
}

export function pickBestUpdateCandidate<T extends UpdateCandidate>(
  installed: InstalledModSnapshot,
  candidates: T[],
  mcVersion: string,
  instLoader: string,
  contentType: "mod" | "resourcepack" | "datapack" | "shader"
): T | null {
  let best: T | null = null;
  let bestVer: ParsedModVersion | null = null;
  for (const cand of candidates) {
    if (!shouldOfferModUpdate(installed, cand, mcVersion, instLoader, contentType)) continue;
    const v = resolveModVersion(mcVersion, cand.primary_filename, cand.version_number);
    if (!v) continue;
    if (!best || !bestVer || compareParsedVersions(v, bestVer) > 0) {
      best = cand;
      bestVer = v;
    }
  }
  return best;
}
