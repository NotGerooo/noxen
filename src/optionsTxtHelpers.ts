export interface OptionsEntry { key: string; value: string; }
export interface InstanceOptionsPayload { exists: boolean; is_running: boolean; entries: OptionsEntry[]; }

export function parseMcMinor(mcVersion: string): { major: number; minor: number } {
  const m = mcVersion.match(/^(\d+)\.(\d+)/);
  if (!m) return { major: 1, minor: 21 };
  return { major: Number.parseInt(m[1], 10) || 1, minor: Number.parseInt(m[2], 10) || 0 };
}
export function isMcAtLeast(mcVersion: string, minMajor: number, minMinor: number): boolean {
  const v = parseMcMinor(mcVersion);
  return v.major > minMajor || (v.major === minMajor && v.minor >= minMinor);
}
export function isPre113(mcVersion: string): boolean { return !isMcAtLeast(mcVersion, 1, 13); }
export function entriesToMap(entries: OptionsEntry[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of entries) out[e.key] = e.value;
  return out;
}
export function unquote(v: string | undefined): string { return (v ?? "").replace(/^"(.*)"$/, "$1"); }
export function isQuotedValue(raw: string | undefined): boolean { return !!raw && raw.length >= 2 && raw.startsWith("\"") && raw.endsWith("\""); }
export function getBool(map: Record<string, string>, key: string, fallback: boolean): boolean {
  const v = map[key]; if (v === undefined) return fallback;
  return unquote(v).toLowerCase() === "true";
}
export function getInt(map: Record<string, string>, key: string, fallback: number): number {
  const n = Number.parseInt(unquote(map[key]), 10); return Number.isFinite(n) ? n : fallback;
}
export function getFloat(map: Record<string, string>, key: string, fallback: number): number {
  const n = Number.parseFloat(unquote(map[key])); return Number.isFinite(n) ? n : fallback;
}
export function fovRawToDisplay(raw: number): number { return Math.max(30, Math.min(110, Math.round(70 + raw * 40))); }
export function fovDisplayToRaw(disp: number): string { const r = (disp - 70) / 40; return Number(r.toFixed(4)).toString(); }
export function normalizeCloudMode(raw: string | undefined): "true" | "fast" | "false" {
  const u = unquote(raw).toLowerCase();
  if (u === "false" || u === "off") return "false";
  if (u === "fast") return "fast";
  return "true";
}
export function formatCloudValue(mode: "true" | "fast" | "false", existingRaw: string | undefined, mcVersion: string): string {
  const useQuotes = existingRaw !== undefined ? isQuotedValue(existingRaw) : isMcAtLeast(mcVersion, 1, 19);
  const base = existingRaw !== undefined && unquote(existingRaw).toLowerCase() === "fancy" && mode === "true" ? "fancy" : mode;
  return useQuotes ? `"${base}"` : base;
}
export function formatFloat(val: number, decimals = 2): string {
  const rounded = Number(val.toFixed(decimals));
  return Number.isInteger(rounded) ? `${rounded}.0` : String(rounded);
}
export function buildChangedOptions(original: Record<string, string>, overrides: Record<string, string>): OptionsEntry[] {
  const out: OptionsEntry[] = [];
  for (const [key, val] of Object.entries(overrides)) {
    if (original[key] !== val) out.push({ key, value: val });
  }
  return out;
}
