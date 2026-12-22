import { ArrowLeft, Shield } from "lucide-react";
import { GITHUB_REPO_URL } from "../githubReleases";

interface Props { onGoAccount: () => void; onGoHome: () => void; }

export default function PrivacyPage({ onGoAccount, onGoHome }: Props) {
  return (
    <div className="nx-page-enter mx-auto max-w-3xl px-5 py-14">
      <div className="mb-6 flex flex-wrap items-center gap-3">
        <button type="button" onClick={onGoAccount} className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 bg-[#101014] px-3 py-1.5 text-[12.5px] text-zinc-300 transition hover:border-white/20 hover:text-white"><ArrowLeft size={14} /> Volver a mi cuenta</button>
        <button type="button" onClick={onGoHome} className="cursor-pointer text-[12.5px] text-zinc-400 transition hover:text-white">Inicio</button>
      </div>
      <article className="space-y-6 rounded-2xl border border-white/[0.08] bg-[#101014] p-7 md:p-9">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-xl border border-violet-400/35 bg-violet-500/15 text-violet-300"><Shield size={18} /></div>
          <div><h1 className="font-display text-[26px] font-bold text-white">Politica de privacidad</h1><p className="text-[12.5px] text-zinc-400">Noxen Launcher · Ultima actualizacion: diciembre de 2026</p></div>
        </div>
        <section className="space-y-2 text-[13.5px] leading-relaxed text-zinc-300">
          <h2 className="font-display text-[16px] font-semibold text-white">1. Que datos guardamos</h2>
          <p className="text-zinc-400">Al registrarte con correo o iniciar sesion con Google guardamos tu identificador de usuario, correo electronico, nombre visible, nombre de usuario unico y, si decides subir uno, tu icono de perfil en formato PNG o JPG (maximo 512 KB).</p>
        </section>
        <section className="space-y-2 text-[13.5px] leading-relaxed text-zinc-300">
          <h2 className="font-display text-[16px] font-semibold text-white">2. Para que usamos tus datos</h2>
          <p className="text-zinc-400">Unicamente para gestionar tu cuenta Noxen en la web y preparar la sincronizacion futura con el launcher. No vendemos datos, no mostramos publicidad y no rastreamos tu actividad en otros sitios.</p>
        </section>
        <section className="space-y-2 text-[13.5px] leading-relaxed text-zinc-300">
          <h2 className="font-display text-[16px] font-semibold text-white">3. Proveedores y seguridad</h2>
          <p className="text-zinc-400">La autenticacion se realiza mediante Google OAuth con flujo PKCE. Los datos y archivos se almacenan en Supabase con politicas Row Level Security (cada usuario solo puede editar lo suyo). La web se sirve mediante Cloudflare.</p>
        </section>
        <section className="space-y-2 text-[13.5px] leading-relaxed text-zinc-300">
          <h2 className="font-display text-[16px] font-semibold text-white">4. Borrado de cuenta y contacto</h2>
          <p className="text-zinc-400">Puedes editar tu perfil, quitar tu icono o borrar permanentemente tu cuenta desde la pagina <strong className="text-zinc-200">Mi cuenta</strong>. Al borrarla se eliminan tus archivos de icono, tu perfil y tu acceso. Para dudas o solicitudes adicionales abre un issue en <a href={`${GITHUB_REPO_URL}/issues`} target="_blank" rel="noreferrer" className="text-violet-300 underline underline-offset-2 hover:text-sky-300">GitHub</a>.</p>
        </section>
      </article>
    </div>
  );
}
