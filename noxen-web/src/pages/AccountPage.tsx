import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import type { User as AuthUser } from "@supabase/supabase-js";
import { AlertTriangle, Check, LogOut, Shield, Trash2, Upload, User, X } from "lucide-react";
import NoxenLogo from "../NoxenLogo";
import { checkUsernameAvailable, deleteMyAccount, formatAuthError, removeMyAvatar, signInWithGoogle, signOutAccount, updateMyProfile, uploadMyAvatar, validateAvatarFile, validateDisplayName, validateUsername, type Profile } from "../lib/accountService";

interface Props {
  user: AuthUser | null;
  profile: Profile | null;
  authLoading: boolean;
  configured: boolean;
  oauthError: string | null;
  onClearOAuthError: () => void;
  onProfileUpdated: (next: Profile) => void;
  onAccountDeleted: () => void;
  onOpenPrivacy: () => void;
}

type Availability = "idle" | "same" | "checking" | "available" | "taken" | "invalid";

export default function AccountPage({ user, profile, authLoading, configured, oauthError, onClearOAuthError, onProfileUpdated, onAccountDeleted, onOpenPrivacy }: Props) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [availability, setAvailability] = useState<Availability>("same");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [avatarBroken, setAvatarBroken] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmText, setConfirmText] = useState("");

  useEffect(() => {
    if (profile) { setDisplayName(profile.display_name); setUsername(profile.username); setAvailability("same"); }
  }, [profile]);

  useEffect(() => { setAvatarBroken(false); }, [profile?.avatar_url]);

  useEffect(() => {
    if (!confirmOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && busy !== "delete") setConfirmOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmOpen, busy]);

  useEffect(() => {
    if (!user || !profile) return;
    const trimmed = username.trim();
    if (trimmed.toLowerCase() === profile.username.toLowerCase()) { setAvailability("same"); return; }
    if (validateUsername(trimmed)) { setAvailability("invalid"); return; }
    let active = true;
    setAvailability("checking");
    const timer = window.setTimeout(() => {
      checkUsernameAvailable(trimmed)
        .then(ok => { if (active) setAvailability(ok ? "available" : "taken"); })
        .catch(() => { if (active) setAvailability("idle"); });
    }, 350);
    return () => { active = false; window.clearTimeout(timer); };
  }, [username, user, profile]);

  const handleGoogleLogin = async () => {
    onClearOAuthError(); setNotice(null); setBusy("login");
    try { await signInWithGoogle("cuenta"); }
    catch (err) { setNotice({ kind: "err", text: formatAuthError(err) }); setBusy(null); }
  };

  const handleLogout = async () => {
    setNotice(null); setBusy("logout");
    try { await signOutAccount(); }
    catch (err) { setNotice({ kind: "err", text: formatAuthError(err) }); }
    finally { setBusy(null); }
  };

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !profile) return;
    setNotice(null);
    const dErr = validateDisplayName(displayName);
    const uErr = validateUsername(username);
    if (dErr || uErr) { setNotice({ kind: "err", text: dErr ?? uErr ?? "Datos invalidos." }); return; }
    if (availability === "taken") { setNotice({ kind: "err", text: "Ese nombre de usuario ya esta en uso." }); return; }
    setBusy("save");
    try {
      const next = await updateMyProfile(user.id, { username, display_name: displayName });
      onProfileUpdated(next); setAvailability("same");
      setNotice({ kind: "ok", text: "Perfil guardado correctamente." });
    } catch (err) { setNotice({ kind: "err", text: formatAuthError(err) }); }
    finally { setBusy(null); }
  };

  const handleAvatarChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file || !user || !profile) return;
    setNotice(null);
    const fErr = validateAvatarFile(file);
    if (fErr) { setNotice({ kind: "err", text: fErr }); return; }
    setBusy("avatar");
    try {
      const next = await uploadMyAvatar(user.id, file, profile.avatar_path);
      onProfileUpdated(next); setAvatarBroken(false);
      setNotice({ kind: "ok", text: "Icono actualizado." });
    } catch (err) { setNotice({ kind: "err", text: formatAuthError(err) }); }
    finally { setBusy(null); }
  };

  const handleRemoveAvatar = async () => {
    if (!user || !profile) return;
    setNotice(null); setBusy("avatar-rm");
    try {
      const next = await removeMyAvatar(user.id, profile.avatar_path);
      onProfileUpdated(next); setNotice({ kind: "ok", text: "Icono eliminado." });
    } catch (err) { setNotice({ kind: "err", text: formatAuthError(err) }); }
    finally { setBusy(null); }
  };

  const handleDeleteAccount = async () => {
    if (!user || confirmText.trim().toUpperCase() !== "BORRAR") return;
    setNotice(null); setBusy("delete");
    try { await deleteMyAccount(user.id); setConfirmOpen(false); setConfirmText(""); onAccountDeleted(); }
    catch (err) { setNotice({ kind: "err", text: formatAuthError(err) }); setBusy(null); }
  };

  if (!configured) {
    return (
      <div className="nx-page-enter mx-auto max-w-xl px-5 py-16">
        <div className="rounded-2xl border border-[#ef4444]/30 bg-[#101014] p-7 text-center">
          <NoxenLogo size={40} iconStyle="obsidian" className="mx-auto" />
          <h1 className="font-display mt-4 text-[24px] font-bold text-white">Cuentas Noxen en preparacion</h1>
          <p className="mt-2 text-[13.5px] leading-relaxed text-zinc-400">Faltan las variables publicas <code className="rounded bg-white/10 px-1.5 py-0.5 text-zinc-200">VITE_SUPABASE_URL</code> y <code className="rounded bg-white/10 px-1.5 py-0.5 text-zinc-200">VITE_SUPABASE_ANON_KEY</code> en el entorno de compilacion.</p>
          <button type="button" onClick={onOpenPrivacy} className="mt-5 inline-flex cursor-pointer items-center gap-1.5 text-[12.5px] text-zinc-400 hover:text-white"><Shield size={14} /> Ver politica de privacidad</button>
        </div>
      </div>
    );
  }

  if (authLoading) {
    return (<div className="nx-page-enter mx-auto max-w-xl px-5 py-20 text-center text-[13.5px] text-zinc-400">Cargando sesion...</div>);
  }

  if (!user || !profile) {
    return (
      <div className="nx-page-enter mx-auto max-w-md px-5 py-16">
        <div className="rounded-2xl border border-white/[0.08] bg-[#101014] p-8 text-center shadow-[0_24px_70px_rgba(0,0,0,0.5)]">
          <NoxenLogo size={44} iconStyle="obsidian" className="mx-auto" />
          <h1 className="font-display mt-4 text-[26px] font-bold text-white">Cuenta Noxen</h1>
          <p className="mt-2 text-[13.5px] leading-relaxed text-zinc-400">Inicia sesion con Google para configurar tu nombre visible, tu usuario unico y tu icono de perfil.</p>
          {(oauthError || notice?.kind === "err") && (<div className="mt-4 rounded-xl border border-[#ef4444]/35 bg-[#ef4444]/10 px-3.5 py-2.5 text-left text-[12.5px] text-red-200">{oauthError || notice?.text}</div>)}
          <button type="button" disabled={busy === "login"} onClick={() => void handleGoogleLogin()} className="mt-6 inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2.5 rounded-xl bg-[#ef4444] px-5 text-[13.5px] font-semibold text-white transition hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-60">
            <svg width={16} height={16} viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M21.8 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.5a4.7 4.7 0 0 1-2 3.1v2.6h3.2c1.9-1.7 3.1-4.3 3.1-7.6z" /><path fill="currentColor" d="M12 22c2.8 0 5.1-.9 6.8-2.5l-3.2-2.6c-.9.6-2.1 1-3.6 1-2.8 0-5.1-1.9-5.9-4.4H2.7v2.7A10 10 0 0 0 12 22z" /><path fill="currentColor" d="M6.1 13.5a6 6 0 0 1 0-3V7.8H2.7a10 10 0 0 0 0 8.4l3.4-2.7z" /><path fill="currentColor" d="M12 6.1c1.5 0 2.9.5 4 1.5l3-3A10 10 0 0 0 2.7 7.8l3.4 2.7c.8-2.5 3.1-4.4 5.9-4.4z" /></svg>
            <span>{busy === "login" ? "Redirigiendo a Google..." : "Continuar con Google"}</span>
          </button>
          <p className="mt-5 text-[12px] text-zinc-500">Al continuar aceptas nuestra <button type="button" onClick={onOpenPrivacy} className="cursor-pointer text-zinc-300 underline underline-offset-2 hover:text-white">Politica de privacidad</button>.</p>
        </div>
      </div>
    );
  }

  const dirty = displayName.trim() !== profile.display_name || username.trim() !== profile.username;
  const canSave = dirty && busy === null && !validateDisplayName(displayName) && !validateUsername(username) && availability !== "taken" && availability !== "checking";

  return (
    <div className="nx-page-enter mx-auto max-w-3xl space-y-6 px-5 py-14">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/[0.08] bg-[#101014] p-6">
        <div className="flex items-center gap-4">
          {profile.avatar_url && !avatarBroken ? (
            <img src={profile.avatar_url} alt={profile.display_name} onError={() => setAvatarBroken(true)} className="h-16 w-16 rounded-2xl border border-white/10 object-cover" />
          ) : (<div className="grid h-16 w-16 place-items-center rounded-2xl border border-white/10 bg-[#09090c] text-zinc-400"><User size={26} /></div>)}
          <div><h1 className="font-display text-[22px] font-bold text-white">{profile.display_name}</h1><p className="text-[13px] text-zinc-400">@{profile.username} · {user.email}</p></div>
        </div>
        <button type="button" disabled={busy === "logout"} onClick={() => void handleLogout()} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-white/12 bg-white/[0.03] px-4 text-[13px] font-medium text-zinc-200 transition hover:bg-white/[0.08] disabled:opacity-60"><LogOut size={15} /><span>{busy === "logout" ? "Saliendo..." : "Cerrar sesion"}</span></button>
      </div>

      {notice && (<div className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-[13px] ${notice.kind === "ok" ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200" : "border-[#ef4444]/40 bg-[#ef4444]/10 text-red-200"}`}>{notice.kind === "ok" ? <Check size={15} /> : <AlertTriangle size={15} />}<span>{notice.text}</span></div>)}

      <section className="rounded-2xl border border-white/[0.08] bg-[#101014] p-6">
        <h2 className="font-display text-[17px] font-semibold text-white">Icono de perfil</h2>
        <p className="mt-1 text-[12.5px] text-zinc-400">PNG o JPG, maximo 512 KB.</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <input ref={fileRef} type="file" accept="image/png,image/jpeg" onChange={e => void handleAvatarChange(e)} className="hidden" />
          <button type="button" disabled={busy === "avatar"} onClick={() => fileRef.current?.click()} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-white/[0.08] px-4 text-[13px] font-medium text-white transition hover:bg-white/[0.14] disabled:opacity-60"><Upload size={15} /><span>{busy === "avatar" ? "Subiendo..." : "Subir imagen"}</span></button>
          {profile.avatar_url && (<button type="button" disabled={busy === "avatar-rm"} onClick={() => void handleRemoveAvatar()} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-white/10 px-4 text-[13px] text-zinc-300 transition hover:bg-white/[0.06] disabled:opacity-60"><X size={15} /><span>Quitar icono</span></button>)}
        </div>
      </section>

      <form onSubmit={e => void handleSave(e)} className="space-y-4 rounded-2xl border border-white/[0.08] bg-[#101014] p-6">
        <h2 className="font-display text-[17px] font-semibold text-white">Datos del perfil</h2>
        <label className="block"><span className="text-[12.5px] font-medium text-zinc-300">Nombre visible</span><input type="text" value={displayName} onChange={e => setDisplayName(e.target.value)} maxLength={40} className="mt-1.5 h-11 w-full rounded-xl border border-white/10 bg-[#09090c] px-3.5 text-[14px] text-white outline-none transition focus:border-[#ef4444]" /></label>
        <label className="block"><span className="text-[12.5px] font-medium text-zinc-300">Usuario unico (3 a 20 caracteres)</span><input type="text" value={username} onChange={e => setUsername(e.target.value)} maxLength={20} autoCapitalize="none" spellCheck={false} className="mt-1.5 h-11 w-full rounded-xl border border-white/10 bg-[#09090c] px-3.5 text-[14px] text-white outline-none transition focus:border-[#ef4444]" />
          <span className="mt-1.5 block text-[12px] text-zinc-400">{availability === "checking" && "Comprobando disponibilidad..."}{availability === "available" && <span className="text-emerald-400">Disponible</span>}{availability === "taken" && <span className="text-[#ef4444]">Ese usuario ya esta en uso</span>}{availability === "invalid" && <span className="text-[#ef4444]">{validateUsername(username)}</span>}{(availability === "same" || availability === "idle") && "Letras, numeros, punto, guion y guion bajo."}</span>
        </label>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <button type="button" onClick={onOpenPrivacy} className="inline-flex cursor-pointer items-center gap-1.5 text-[12.5px] text-zinc-400 hover:text-white"><Shield size={14} /> Politica de privacidad</button>
          <button type="submit" disabled={!canSave} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-[#ef4444] px-5 text-[13px] font-semibold text-white transition hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-45"><Check size={15} /><span>{busy === "save" ? "Guardando..." : "Guardar cambios"}</span></button>
        </div>
      </form>

      <section className="rounded-2xl border border-[#ef4444]/30 bg-[#ef4444]/[0.04] p-6">
        <h2 className="font-display text-[17px] font-semibold text-white">Zona peligrosa</h2>
        <p className="mt-1 text-[13px] text-zinc-400">Eliminar tu cuenta borra de forma permanente tu perfil, tu icono guardado y tu acceso.</p>
        <button type="button" onClick={() => { setConfirmText(""); setConfirmOpen(true); }} className="mt-4 inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-[#ef4444]/50 bg-[#ef4444]/15 px-4 text-[13px] font-semibold text-red-200 transition hover:bg-[#ef4444] hover:text-white"><Trash2 size={15} /><span>Borrar cuenta</span></button>
      </section>

      {confirmOpen && (
        <div role="dialog" aria-modal="true" aria-labelledby="nx-del-title" onClick={e => { if (e.target === e.currentTarget && busy !== "delete") setConfirmOpen(false); }} className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#101014] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <h3 id="nx-del-title" className="font-display text-[19px] font-bold text-white">Confirmar borrado</h3>
              <button type="button" aria-label="Cerrar" disabled={busy === "delete"} onClick={() => setConfirmOpen(false)} className="cursor-pointer rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white"><X size={16} /></button>
            </div>
            <p className="mt-2 text-[13px] leading-relaxed text-zinc-400">Esta accion no se puede deshacer. Escribe <strong className="text-white">BORRAR</strong> para eliminar tu cuenta definitivamente.</p>
            <input type="text" value={confirmText} onChange={e => setConfirmText(e.target.value)} placeholder="BORRAR" className="mt-4 h-11 w-full rounded-xl border border-white/12 bg-[#09090c] px-3.5 text-[14px] text-white outline-none focus:border-[#ef4444]" />
            <div className="mt-5 flex justify-end gap-2.5">
              <button type="button" disabled={busy === "delete"} onClick={() => setConfirmOpen(false)} className="h-10 cursor-pointer rounded-xl border border-white/10 px-4 text-[13px] text-zinc-300 hover:bg-white/[0.06]">Cancelar</button>
              <button type="button" disabled={busy === "delete" || confirmText.trim().toUpperCase() !== "BORRAR"} onClick={() => void handleDeleteAccount()} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-[#ef4444] px-4 text-[13px] font-semibold text-white transition hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-45"><Trash2 size={14} /><span>{busy === "delete" ? "Borrando..." : "Eliminar cuenta"}</span></button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
