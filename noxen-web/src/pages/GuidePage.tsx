import { useState } from "react";
import { Ban, Box, Check, ChevronDown, Download, FolderArchive, Music, Palette, RefreshCw, ShieldCheck, SlidersHorizontal, Sparkles, User } from "lucide-react";

type GuideTab = "setup" | "instances" | "filters" | "skins" | "audio";

const DEMO_CATS = ["adventure", "magic", "optimization", "technology", "cursed", "worldgen"] as const;

const TABS: { id: GuideTab; label: string; icon: typeof Sparkles }[] = [
  { id: "setup", label: "1. Instalación", icon: Sparkles },
  { id: "instances", label: "2. Instancias y Mods", icon: Box },
  { id: "filters", label: "3. Filtros y Demo", icon: SlidersHorizontal },
  { id: "skins", label: "4. Skins y Temas", icon: Palette },
  { id: "audio", label: "5. Audio y Updates", icon: Music }
];

const FAQS = [
  { q: "¿Noxen es gratis y seguro?", a: "Sí. Noxen es 100% gratuito, sin anuncios y de código abierto en GitHub. Cada lanzamiento adjunta su archivo .sha256 verificable." },
  { q: "¿Necesito instalar Java aparte?", a: "No. El gestor automático detecta y asigna Java 8, 17 o 21 según la versión de Minecraft de cada instancia." },
  { q: "¿Se pierden mis mundos o mods al actualizar?", a: "No. Tus instancias, mundos, mods y cuentas se conservan intactos; el actualizador solo reemplaza el ejecutable principal." },
  { q: "¿La música consume recursos mientras juego?", a: "No. Se genera con Web Audio API solo en el menú y se detiene al detectar minecraft-running o minimizar la ventana." }
];

export default function GuidePage({ onGoDownload }: { onGoDownload: () => void }) {
  const [tab, setTab] = useState<GuideTab>("setup");
  const [catState, setCatState] = useState<Record<string, "inc" | "exc">>({ optimization: "inc", cursed: "exc" });
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  const cycleCat = (id: string) => setCatState(p => { const n = { ...p }; if (!n[id]) n[id] = "inc"; else if (n[id] === "inc") n[id] = "exc"; else delete n[id]; return n; });
  const facets = [
    ...Object.entries(catState).filter(([, m]) => m === "inc").map(([c]) => `["categories:${c}"]`),
    ...Object.entries(catState).filter(([, m]) => m === "exc").map(([c]) => `["categories!=${c}"]`)
  ];

  return (
    <div className="nx-page-enter mx-auto max-w-6xl px-5 py-14">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="max-w-2xl">
          <span className="text-[11px] font-bold uppercase tracking-widest text-violet-400">Tutorial completo</span>
          <h1 className="font-display mt-2 text-[34px] font-bold tracking-tight text-white md:text-[44px]">Guía de todas las funciones</h1>
          <p className="mt-2 text-[14.5px] text-zinc-400">Aprende paso a paso cómo aprovechar cada herramienta de Noxen Launcher.</p>
        </div>
        <button type="button" onClick={onGoDownload} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-sky-500 px-5 text-[13px] font-semibold text-white hover:brightness-110">
          <Download size={15} /> Descargar Noxen
        </button>
      </div>

      <div className="mt-8 flex flex-wrap gap-2">
        {TABS.map(item => {
          const Icon = item.icon;
          const active = tab === item.id;
          return (
            <button key={item.id} type="button" onClick={() => setTab(item.id)} className={`inline-flex cursor-pointer items-center gap-2 rounded-xl border px-3.5 py-2 text-[12.5px] font-semibold transition ${active ? "border-violet-400/50 bg-violet-500/20 text-white shadow-[0_0_20px_rgba(124,58,237,0.22)]" : "border-white/[0.08] bg-[#101014]/85 text-zinc-400 hover:border-white/20 hover:text-white"}`}>
              <Icon size={14} /><span>{item.label}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-6">
        {tab === "setup" && (
          <div className="grid gap-4 md:grid-cols-3">
            <article className="rounded-2xl border border-white/[0.08] bg-[#101014]/90 p-6">
              <span className="font-mono text-[11px] font-bold text-violet-400">PASO 01</span>
              <h2 className="font-display mt-2 text-[18px] font-bold text-white">Instalación rápida o guiada</h2>
              <p className="mt-2 text-[13px] leading-relaxed text-zinc-400">Abre <code className="rounded bg-white/10 px-1 py-0.5 text-sky-300">Noxen-Setup.exe</code>. Si eliges <strong>Instalación rápida</strong> vas directo al resumen con valores recomendados; con <strong>Personalizar</strong> configuras cada detalle antes de instalar.</p>
            </article>
            <article className="rounded-2xl border border-white/[0.08] bg-[#101014]/90 p-6">
              <span className="font-mono text-[11px] font-bold text-sky-400">PASO 02</span>
              <h2 className="font-display mt-2 text-[18px] font-bold text-white">Perfil, carpeta y preferencias</h2>
              <p className="mt-2 text-[13px] leading-relaxed text-zinc-400">Elige tu nombre, una de las 9 skins oficiales empaquetadas, carpeta de destino, accesos directos (Escritorio, Inicio, Autoarranque), tema, acento, volumen y memoria RAM inicial.</p>
            </article>
            <article className="rounded-2xl border border-white/[0.08] bg-[#101014]/90 p-6">
              <span className="font-mono text-[11px] font-bold text-emerald-400">PASO 03</span>
              <h2 className="font-display mt-2 text-[18px] font-bold text-white">Aplicación automática</h2>
              <p className="mt-2 text-[13px] leading-relaxed text-zinc-400">Al abrir Noxen por primera vez, el launcher lee tus preferencias una sola vez y aplica tu tema, skin, nombre, RAM y cargador favorito sin repetir el proceso en futuros arranques.</p>
            </article>
          </div>
        )}

        {tab === "instances" && (
          <div className="grid gap-4 md:grid-cols-2">
            <article className="rounded-2xl border border-white/[0.08] bg-[#101014]/90 p-6">
              <Box size={18} className="text-violet-400" />
              <h2 className="font-display mt-3 text-[19px] font-bold text-white">Instancias independientes y Java automático</h2>
              <ul className="mt-3 list-disc space-y-2 pl-4 text-[13px] leading-relaxed text-zinc-400 marker:text-violet-400">
                <li>Pulsa <strong>Nueva instancia</strong> en la barra lateral para elegir versión (con o sin Snapshots) y modloader: <strong>Fabric, Forge, NeoForge, Quilt o Vanilla</strong>.</li>
                <li>Cada instancia mantiene sus propios mods, mundos, capturas, logs y opciones de RAM o argumentos JVM.</li>
                <li>Con <strong>Java automático</strong>, Noxen selecciona Java 21 para versiones recientes, Java 17 para 1.18–1.20.4 y Java 8 para versiones clásicas.</li>
              </ul>
            </article>
            <article className="rounded-2xl border border-white/[0.08] bg-[#101014]/90 p-6">
              <FolderArchive size={18} className="text-sky-400" />
              <h2 className="font-display mt-3 text-[19px] font-bold text-white">Importar modpacks y gestionar mods</h2>
              <ul className="mt-3 list-disc space-y-2 pl-4 text-[13px] leading-relaxed text-zinc-400 marker:text-sky-400">
                <li>Importa paquetes <strong>.mrpack</strong> (Modrinth) o <strong>.noxen</strong> (propios, con mundos y configuración) y exporta tus instancias para compartirlas con amigos.</li>
                <li>Organiza tus mods por <strong>carpetas personalizadas</strong>, actívalos/desactívalos sin borrar el <code className="rounded bg-white/10 px-1 text-sky-300">.jar</code> y comprueba actualizaciones con un clic.</li>
                <li>También puedes crear <strong>accesos directos en el Escritorio</strong> para lanzar una instancia específica directamente.</li>
              </ul>
            </article>
          </div>
        )}

        {tab === "filters" && (
          <div className="grid gap-6 lg:grid-cols-2">
            <section className="rounded-2xl border border-white/[0.08] bg-[#101014]/90 p-6">
              <div className="flex items-center gap-2 text-violet-300"><SlidersHorizontal size={16} /><span className="text-[12px] font-semibold uppercase tracking-wider">Demo interactiva</span></div>
              <h2 className="font-display mt-2 text-[20px] font-bold text-white">Incluir y excluir categorías (Modrinth)</h2>
              <p className="mt-1 text-[13px] text-zinc-400">Haz clic en el nombre para ciclar <strong>neutral → incluir → excluir</strong>, o usa los botones:</p>
              <div className="mt-4 space-y-1.5">
                {DEMO_CATS.map(id => {
                  const m = catState[id];
                  return (
                    <div key={id} className={`flex items-center justify-between rounded-xl border px-3 py-2 transition ${m === "inc" ? "border-emerald-400/35 bg-[#15151a] text-white" : m === "exc" ? "border-rose-500/35 bg-rose-500/10 text-rose-300" : "border-transparent bg-white/[0.02] text-zinc-400 hover:bg-white/[0.05]"}`}>
                      <button type="button" onClick={() => cycleCat(id)} className={`flex-1 cursor-pointer text-left text-[13px] capitalize ${m === "inc" ? "font-semibold" : m === "exc" ? "line-through opacity-80" : ""}`}>{id}</button>
                      <div className="flex gap-1.5">
                        <button type="button" onClick={() => setCatState(p => { const n = { ...p }; if (n[id] === "inc") delete n[id]; else n[id] = "inc"; return n; })} className={`grid h-6 w-6 cursor-pointer place-items-center rounded-md border transition ${m === "inc" ? "border-emerald-400/60 bg-emerald-400/20 text-emerald-300" : "border-transparent text-zinc-500 hover:bg-emerald-400/15 hover:text-emerald-300"}`}><Check size={13} /></button>
                        <button type="button" onClick={() => setCatState(p => { const n = { ...p }; if (n[id] === "exc") delete n[id]; else n[id] = "exc"; return n; })} className={`grid h-6 w-6 cursor-pointer place-items-center rounded-md border transition ${m === "exc" ? "border-rose-500/60 bg-rose-500/20 text-rose-300" : "border-transparent text-zinc-500 hover:bg-rose-500/15 hover:text-rose-300"}`}><Ban size={12} /></button>
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="mt-4 rounded-xl border border-white/[0.07] bg-black/45 px-3.5 py-2.5 font-mono text-[11px] text-sky-300">facets=[{facets.join(",") || "sin filtros"}]</div>
            </section>
            <section className="flex flex-col justify-between gap-4 rounded-2xl border border-white/[0.08] bg-[#101014]/90 p-6">
              <div>
                <h3 className="font-display text-[19px] font-bold text-white">Cómo funciona en el Centro de contenido</h3>
                <ul className="mt-3 list-disc space-y-2.5 pl-4 text-[13px] leading-relaxed text-zinc-400 marker:text-violet-400">
                  <li><strong>Modrinth:</strong> cada categoría incluida exige coincidencia simultánea (<code className="rounded bg-white/10 px-1 text-sky-300">AND</code>), las excluidas se filtran con <code className="rounded bg-white/10 px-1 text-sky-300">!=</code> y los loaders trabajan en <code className="rounded bg-white/10 px-1 text-sky-300">OR</code>.</li>
                  <li><strong>CurseForge:</strong> consulta en vivo las categorías oficiales con su icono según el tipo seleccionado (Mod, Modpack, Resource Pack, Shader o Data Pack).</li>
                  <li><strong>Limpiar filtros:</strong> reinicia categorías, loaders, búsqueda y página 1 (y en el navegador de una instancia restaura su versión de Minecraft).</li>
                </ul>
              </div>
              <div className="rounded-xl border border-white/[0.07] bg-black/35 p-4 text-[12.5px] text-zinc-400">Si instalas un mod desde el navegador y requiere librerías extra, Noxen resuelve dependencias automáticamente y te notifica qué archivos instaló.</div>
            </section>
          </div>
        )}

        {tab === "skins" && (
          <div className="grid gap-4 md:grid-cols-2">
            <article className="rounded-2xl border border-white/[0.08] bg-[#101014]/90 p-6">
              <User size={18} className="text-emerald-400" />
              <h2 className="font-display mt-3 text-[19px] font-bold text-white">Skins, capas y cuentas locales</h2>
              <ul className="mt-3 list-disc space-y-2 pl-4 text-[13px] leading-relaxed text-zinc-400 marker:text-emerald-400">
                <li>En el apartado <strong>Skins y cuentas</strong> puedes elegir entre las 9 skins oficiales, importar tu propio archivo <code className="rounded bg-white/10 px-1 text-sky-300">.png</code> y alternar modelo Clásico o Slim.</li>
                <li>Previsualiza tu personaje en 3D en tiempo real, añade capa y crea varias cuentas locales para cambiar de nombre o aspecto al instante.</li>
              </ul>
            </article>
            <article className="rounded-2xl border border-white/[0.08] bg-[#101014]/90 p-6">
              <Palette size={18} className="text-violet-400" />
              <h2 className="font-display mt-3 text-[19px] font-bold text-white">Temas, acentos e íconos de Windows</h2>
              <ul className="mt-3 list-disc space-y-2 pl-4 text-[13px] leading-relaxed text-zinc-400 marker:text-violet-400">
                <li>En <strong>Ajustes → Apariencia</strong> alterna entre tema <strong>OLED, Oscuro, Claro o Sistema</strong>, 11 acentos predefinidos o cualquier color HEX libre.</li>
                <li>Personaliza el fondo cósmico (Nebulosa, Aurora, Supernova o Acento), transparencia de paneles, diseño Moderno/Clásico e incluso el estilo del ícono de Noxen en Windows.</li>
              </ul>
            </article>
          </div>
        )}

        {tab === "audio" && (
          <div className="grid gap-4 md:grid-cols-3">
            <article className="rounded-2xl border border-white/[0.08] bg-[#101014]/90 p-6">
              <Music size={18} className="text-sky-400" />
              <h2 className="font-display mt-3 text-[18px] font-bold text-white">Música ambient y splash</h2>
              <p className="mt-2 text-[13px] leading-relaxed text-zinc-400">Al abrir Noxen suena un acorde de bienvenida tipo PS3/PS4 en Cmaj9 que hace transición suave hacia pads espaciales estilo C418. Silencia desde el icono de volumen en el header o ajusta el nivel en vivo en <strong>Ajustes → General → Audio</strong>.</p>
            </article>
            <article className="rounded-2xl border border-white/[0.08] bg-[#101014]/90 p-6">
              <RefreshCw size={18} className="text-emerald-400" />
              <h2 className="font-display mt-3 text-[18px] font-bold text-white">Actualizaciones seguras</h2>
              <p className="mt-2 text-[13px] leading-relaxed text-zinc-400">Cuando publicamos una versión en GitHub Releases, Noxen la detecta al iniciar (o desde <strong>Ajustes → Acerca de</strong>), descarga el binario y valida su firma <strong>SHA-256</strong> antes de aplicarlo.</p>
            </article>
            <article className="rounded-2xl border border-white/[0.08] bg-[#101014]/90 p-6">
              <ShieldCheck size={18} className="text-rose-400" />
              <h2 className="font-display mt-3 text-[18px] font-bold text-white">Diagnóstico y privacidad</h2>
              <p className="mt-2 text-[13px] leading-relaxed text-zinc-400">El botón de bicho en el header copia un informe técnico completo al portapapeles. En <strong>Avisos y Privacidad</strong> puedes ocultar tu usuario de Windows en los registros y logs.</p>
            </article>
          </div>
        )}
      </div>

      <section className="mt-14">
        <h2 className="font-display text-[24px] font-bold text-white">Preguntas frecuentes</h2>
        <div className="mt-4 divide-y divide-white/[0.07] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#101014]/90">
          {FAQS.map((item, idx) => {
            const open = openFaq === idx;
            return (
              <div key={idx}>
                <button type="button" onClick={() => setOpenFaq(open ? null : idx)} className="flex w-full cursor-pointer items-center justify-between gap-4 px-6 py-4 text-left hover:bg-white/[0.02]">
                  <span className="text-[14px] font-semibold text-white">{item.q}</span>
                  <ChevronDown size={16} className={`shrink-0 text-zinc-400 transition-transform ${open ? "rotate-180" : ""}`} />
                </button>
                {open && <p className="px-6 pb-4 text-[13.5px] leading-relaxed text-zinc-400">{item.a}</p>}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
