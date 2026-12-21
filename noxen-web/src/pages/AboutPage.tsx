import { ArrowUpRight, Code2, Compass, Heart, Layers, ShieldCheck, Sparkles } from "lucide-react";
import { GitHubMark } from "../components";
import { GITHUB_REPO_URL } from "../githubReleases";
export default function AboutPage({ onGoDownload, onGoVersions }: { onGoDownload: () => void; onGoVersions: () => void }) {
  return (
    <div className="nx-page-enter mx-auto max-w-5xl px-5 py-14">
      <div className="rounded-3xl border border-white/[0.08] bg-[#101014]/90 p-8 md:p-10">
        <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-400/30 bg-violet-500/12 px-3 py-1 text-[11.5px] font-semibold text-violet-300"><Code2 size={13} /> Open Source</span>
        <h1 className="font-display mt-4 text-[32px] font-bold tracking-tight text-white md:text-[42px]">Hecho por NotGerooo</h1>
        <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-zinc-400">Noxen nació con una idea simple: crear un launcher de Minecraft moderno, estético, ligero y libre de anuncios o pantallas lentas, pensado para jugadores que disfrutan personalizar tanto sus mods como su propio launcher.</p>
        <div className="mt-6 flex flex-wrap gap-3">
          <a href={GITHUB_REPO_URL} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center gap-2 rounded-xl bg-white/[0.07] px-4 text-[13px] font-semibold text-white transition hover:bg-white/[0.12]"><GitHubMark size={15} /> Perfil y repo en GitHub <ArrowUpRight size={14} /></a>
          <button type="button" onClick={onGoDownload} className="inline-flex h-10 cursor-pointer items-center rounded-xl bg-gradient-to-r from-violet-600 to-sky-500 px-4 text-[13px] font-semibold text-white hover:brightness-110">Ir a descargas</button>
          <button type="button" onClick={onGoVersions} className="inline-flex h-10 cursor-pointer items-center rounded-xl border border-white/[0.1] px-4 text-[13px] font-medium text-zinc-300 hover:text-white">Ver historial</button>
        </div>
      </div>
      <div className="mt-8 grid gap-4 md:grid-cols-3">
        <div className="rounded-2xl border border-white/[0.08] bg-[#101014]/85 p-6"><Layers size={18} className="text-violet-400" /><h2 className="font-display mt-3 text-[17px] font-bold text-white">Tecnología nativa</h2><p className="mt-1.5 text-[13px] text-zinc-400">Backend en Rust con Tauri v2, interfaz en React 19 + TypeScript y Web Audio API puro.</p></div>
        <div className="rounded-2xl border border-white/[0.08] bg-[#101014]/85 p-6"><ShieldCheck size={18} className="text-emerald-400" /><h2 className="font-display mt-3 text-[17px] font-bold text-white">Transparencia total</h2><p className="mt-1.5 text-[13px] text-zinc-400">Todo el código fuente está en GitHub y cada compilación publica sus hashes SHA-256.</p></div>
        <div className="rounded-2xl border border-white/[0.08] bg-[#101014]/85 p-6"><Heart size={18} className="text-rose-400" /><h2 className="font-display mt-3 text-[17px] font-bold text-white">Sin publicidad</h2><p className="mt-1.5 text-[13px] text-zinc-400">Sin popups, sin instaladores basura de terceros y sin bloqueos artificiales.</p></div>
      </div>
      <section className="mt-8 rounded-2xl border border-white/[0.08] bg-[#101014]/85 p-6">
        <div className="flex items-center gap-2 text-sky-400"><Compass size={16} /><span className="text-[12px] font-semibold uppercase tracking-wider">Próximamente en Noxen</span></div>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <div className="rounded-xl border border-white/[0.06] bg-black/30 p-4"><div className="flex items-center gap-2 text-[13.5px] font-semibold text-white"><Sparkles size={14} className="text-violet-400" /> Instalador inteligente</div><p className="mt-1 text-[12.5px] text-zinc-400">Detección automática de instalación existente con opciones para Actualizar, Reparar o Reinstalar.</p></div>
          <div className="rounded-xl border border-white/[0.06] bg-black/30 p-4"><div className="flex items-center gap-2 text-[13.5px] font-semibold text-white"><Code2 size={14} className="text-sky-400" /> Cuentas Noxen en la web</div><p className="mt-1 text-[12.5px] text-zinc-400">Apartado de cuentas para gestionar tu skin, perfil y preferencias sincronizadas entre web y launcher.</p></div>
        </div>
      </section>
    </div>
  );
}
