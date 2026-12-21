import { useState } from "react";
import { Check, Copy, Cpu, Download, FileCode2, HardDrive, Monitor, ShieldCheck, Sparkles } from "lucide-react";
import { GitHubMark } from "../components";
import { fetchSha256Text, formatDateEs, formatMb, GITHUB_REPO_URL, type NoxenRelease } from "../githubReleases";
interface Props { latest: NoxenRelease; onOpenVersions: () => void; onOpenAbout: () => void; }
export default function DownloadPage({ latest, onOpenVersions, onOpenAbout }: Props) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [shaPreview, setShaPreview] = useState<Record<string, string>>({});
  const copyHash = async (key: string, url: string) => {
    try {
      const hash = shaPreview[key] ?? (await fetchSha256Text(url));
      setShaPreview(prev => ({ ...prev, [key]: hash }));
      await navigator.clipboard.writeText(hash);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(p => (p === key ? null : p)), 2500);
    } catch {}
  };
  return (
    <div className="nx-page-enter mx-auto max-w-6xl px-5 py-14">
      <div className="max-w-2xl">
        <span className="inline-flex items-center gap-2 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-3 py-1 text-[11.5px] font-semibold text-emerald-300">
          <ShieldCheck size={13} /> Open Source · Verificado con SHA-256
        </span>
        <h1 className="font-display mt-4 text-[34px] font-bold tracking-tight text-white md:text-[46px]">Descargar Noxen Launcher</h1>
        <p className="mt-2.5 text-[15px] text-zinc-400">Versión actual: <strong className="text-zinc-200">{latest.name}</strong> ({latest.tag}) · Publicada el {formatDateEs(latest.publishedAt)}.</p>
      </div>
      <div className="mt-10 grid gap-5 lg:grid-cols-3">
        <article className="relative flex flex-col justify-between rounded-2xl border border-violet-400/35 bg-[#101014]/95 p-6 shadow-[0_20px_60px_rgba(124,58,237,0.16)] lg:col-span-2">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-violet-500/15 px-2.5 py-1 text-[11.5px] font-semibold text-violet-300"><Sparkles size={13} /> Recomendado para Windows</span>
              {latest.setupAsset && formatMb(latest.setupAsset.size) && <span className="font-mono text-[12px] text-zinc-400">{formatMb(latest.setupAsset.size)}</span>}
            </div>
            <h2 className="font-display mt-4 text-[24px] font-bold text-white">Instalador oficial (Noxen-Setup.exe)</h2>
            <p className="mt-2 text-[13.5px] leading-relaxed text-zinc-400">Asistente guiado por pasos: elige tu nombre, skin, carpeta, tema, memoria RAM, accesos directos en Escritorio e Inicio, y desinstalador integrado en Windows.</p>
          </div>
          <div className="mt-6 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <a href={latest.setupAsset?.url ?? latest.htmlUrl} className="inline-flex h-11 items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-sky-500 px-6 text-[13.5px] font-semibold text-white shadow-[0_10px_28px_rgba(124,58,237,0.38)] transition hover:brightness-110">
                <Download size={16} /> Descargar Noxen-Setup.exe
              </a>
              {latest.setupShaUrl && (
                <button type="button" onClick={() => void copyHash("setup", latest.setupShaUrl!)} className="inline-flex h-11 cursor-pointer items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.04] px-4 text-[12.5px] font-medium text-zinc-200 transition hover:bg-white/[0.08]">
                  {copiedKey === "setup" ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                  <span>{copiedKey === "setup" ? "SHA-256 copiado" : "Copiar SHA-256"}</span>
                </button>
              )}
            </div>
            {shaPreview.setup && <p className="truncate rounded-lg border border-white/[0.06] bg-black/40 px-3 py-1.5 font-mono text-[11px] text-zinc-400">SHA-256: {shaPreview.setup}</p>}
          </div>
        </article>
        <div className="flex flex-col gap-5">
          <article className="flex flex-1 flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#101014]/90 p-5">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">Ejecutable directo</span>
              <h3 className="font-display mt-1.5 text-[18px] font-bold text-white">Binario portable (noxen.exe)</h3>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-zinc-400">Para usuarios avanzados o actualización manual directa sin asistente.</p>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <a href={latest.binAsset?.url ?? latest.htmlUrl} className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.12] bg-white/[0.05] px-4 text-[12px] font-semibold text-white transition hover:bg-white/[0.1]">
                <Download size={14} /> noxen.exe {latest.binAsset ? formatMb(latest.binAsset.size) : ""}
              </a>
              {latest.binShaUrl && (
                <button type="button" onClick={() => void copyHash("bin", latest.binShaUrl!)} className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-xl border border-white/[0.08] px-3 text-[11.5px] text-zinc-300 hover:bg-white/[0.06]">
                  {copiedKey === "bin" ? <Check size={13} className="text-emerald-400" /> : <Copy size={13} />} SHA-256
                </button>
              )}
            </div>
          </article>
          <article className="flex flex-1 flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#101014]/90 p-5">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Código abierto</span>
              <h3 className="font-display mt-1.5 text-[18px] font-bold text-white">Repositorio GitHub</h3>
              <p className="mt-1.5 text-[12.5px] leading-relaxed text-zinc-400">Audita el código fuente en Rust y TypeScript o compílalo tú mismo.</p>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <a href={GITHUB_REPO_URL} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center gap-2 rounded-xl border border-white/[0.1] bg-white/[0.04] px-4 text-[12px] font-semibold text-zinc-200 hover:bg-white/[0.09]"><GitHubMark size={14} /> Ver código fuente</a>
              <button type="button" onClick={onOpenVersions} className="inline-flex h-9 cursor-pointer items-center rounded-xl px-3 text-[12px] font-medium text-violet-300 hover:text-white">Otras versiones</button>
            </div>
          </article>
        </div>
      </div>
      <div className="mt-10 grid gap-4 md:grid-cols-4">
        <div className="rounded-2xl border border-white/[0.07] bg-[#101014]/75 p-4"><Monitor size={17} className="text-violet-400" /><h4 className="mt-2.5 text-[13.5px] font-semibold text-white">Windows 10 / 11</h4><p className="mt-1 text-[12px] text-zinc-400">Arquitectura 64 bits con WebView2 integrado.</p></div>
        <div className="rounded-2xl border border-white/[0.07] bg-[#101014]/75 p-4"><Cpu size={17} className="text-sky-400" /><h4 className="mt-2.5 text-[13.5px] font-semibold text-white">Java automático</h4><p className="mt-1 text-[12px] text-zinc-400">Elige Java 8, 17 o 21 según la versión de Minecraft.</p></div>
        <div className="rounded-2xl border border-white/[0.07] bg-[#101014]/75 p-4"><HardDrive size={17} className="text-emerald-400" /><h4 className="mt-2.5 text-[13.5px] font-semibold text-white">Ligero en disco</h4><p className="mt-1 text-[12px] text-zinc-400">~40 MB para el launcher más tus instancias.</p></div>
        <button type="button" onClick={onOpenAbout} className="cursor-pointer rounded-2xl border border-white/[0.07] bg-[#101014]/75 p-4 text-left transition hover:border-violet-400/35"><FileCode2 size={17} className="text-rose-400" /><h4 className="mt-2.5 text-[13.5px] font-semibold text-white">100% Open Source</h4><p className="mt-1 text-[12px] text-zinc-400">Sin anuncios ni telemetría oculta. Ver más →</p></button>
      </div>
    </div>
  );
}
