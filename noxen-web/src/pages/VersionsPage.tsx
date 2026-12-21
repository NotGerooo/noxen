import { useState } from "react";
import { ArrowUpRight, Check, ChevronDown, Copy, Download, Search } from "lucide-react";
import { MarkdownNotes } from "../components";
import { fetchSha256Text, formatDateEs, formatMb, GITHUB_RELEASES_URL, type NoxenRelease } from "../githubReleases";
export default function VersionsPage({ releases, loading }: { releases: NoxenRelease[]; loading: boolean }) {
  const [query, setQuery] = useState("");
  const [openIds, setOpenIds] = useState<Record<number, boolean>>(() => (releases[0] ? { [releases[0].id]: true } : {}));
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const filtered = releases.filter(r => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return r.name.toLowerCase().includes(q) || r.tag.toLowerCase().includes(q) || r.body.toLowerCase().includes(q);
  });
  const copySha = async (key: string, url: string) => {
    try {
      const h = await fetchSha256Text(url);
      await navigator.clipboard.writeText(h);
      setCopiedId(key);
      window.setTimeout(() => setCopiedId(p => (p === key ? null : p)), 2400);
    } catch {}
  };
  return (
    <div className="nx-page-enter mx-auto max-w-5xl px-5 py-14">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-widest text-sky-400">Versiones y Release Notes</span>
          <h1 className="font-display mt-2 text-[34px] font-bold tracking-tight text-white md:text-[44px]">Todas las versiones</h1>
          <p className="mt-1.5 text-[14px] text-zinc-400">Sincronizado en vivo con GitHub Releases. Incluye instalador, binario directo y verificación SHA-256.</p>
        </div>
        <a href={GITHUB_RELEASES_URL} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-white/[0.1] bg-[#101014] px-4 text-[12.5px] font-semibold text-zinc-200 transition hover:border-white/25">GitHub Releases <ArrowUpRight size={14} /></a>
      </div>
      <label className="mt-8 flex h-11 items-center gap-2.5 rounded-xl border border-white/[0.08] bg-[#101014]/90 px-4 text-zinc-400 focus-within:border-violet-400/50">
        <Search size={16} />
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar por versión o novedad (ej. 0.1.5, música, Modrinth)..." className="w-full bg-transparent text-[13.5px] text-white outline-none placeholder:text-zinc-500" />
      </label>
      {loading && <p className="mt-4 text-[12.5px] text-zinc-500">Cargando historial desde GitHub...</p>}
      <div className="mt-6 space-y-4">
        {filtered.map((rel, idx) => {
          const expanded = openIds[rel.id] ?? idx === 0;
          const sKey = `vs-${rel.id}`; const bKey = `vb-${rel.id}`;
          return (
            <article key={rel.id} className="overflow-hidden rounded-2xl border border-white/[0.08] bg-[#101014]/90">
              <button type="button" onClick={() => setOpenIds(p => ({ ...p, [rel.id]: !expanded }))} className="flex w-full cursor-pointer items-center justify-between gap-4 px-6 py-5 text-left transition hover:bg-white/[0.02]">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-[18px] font-bold text-white">{rel.name}</h2>
                    <span className="rounded-md border border-white/10 bg-white/[0.05] px-2 py-0.5 font-mono text-[11px] text-zinc-300">{rel.tag}</span>
                    {rel.isLatest && <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-emerald-400">Última versión</span>}
                  </div>
                  <p className="mt-1 text-[12px] text-zinc-500">Publicado el {formatDateEs(rel.publishedAt)}{rel.totalDownloads > 0 ? ` · ${rel.totalDownloads.toLocaleString("es-CO")} descargas` : ""}</p>
                </div>
                <ChevronDown size={18} className={`shrink-0 text-zinc-400 transition-transform ${expanded ? "rotate-180" : ""}`} />
              </button>
              {expanded && (
                <div className="border-t border-white/[0.06] px-6 pb-6 pt-3">
                  <MarkdownNotes body={rel.body || "Sin notas detalladas."} />
                  <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-white/[0.06] pt-4">
                    {rel.setupAsset && <a href={rel.setupAsset.url} className="inline-flex h-9 items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-sky-500 px-4 text-[12.5px] font-semibold text-white hover:brightness-110"><Download size={14} /><span>{rel.setupAsset.name}</span><span className="text-white/80">{formatMb(rel.setupAsset.size)}</span></a>}
                    {rel.setupShaUrl && <button type="button" onClick={() => void copySha(sKey, rel.setupShaUrl!)} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3 text-[12px] text-zinc-300 hover:bg-white/[0.08]">{copiedId === sKey ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}<span>{copiedId === sKey ? "SHA copiado" : "SHA-256"}</span></button>}
                    {rel.binAsset && <a href={rel.binAsset.url} className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.1] bg-white/[0.04] px-3.5 text-[12px] font-medium text-zinc-200 hover:bg-white/[0.08]"><Download size={13} /><span>{rel.binAsset.name}</span><span className="text-zinc-400">{formatMb(rel.binAsset.size)}</span></a>}
                    {rel.binShaUrl && <button type="button" onClick={() => void copySha(bKey, rel.binShaUrl!)} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-white/[0.08] px-3 text-[12px] text-zinc-400 hover:text-white">{copiedId === bKey ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />}<span>{copiedId === bKey ? "SHA copiado" : "SHA noxen.exe"}</span></button>}
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </div>
  );
}
