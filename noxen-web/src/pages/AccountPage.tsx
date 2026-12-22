import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import type { User as AuthUser } from "@supabase/supabase-js";
import { AlertTriangle, Check, Eye, EyeOff, LogOut, Shield, ShieldCheck, Shirt, Trash2, Upload, User, X } from "lucide-react";
import NoxenLogo from "../NoxenLogo";
import { checkUsernameAvailable, deleteMyAccount, formatAuthError, removeMyAvatar, removeMyMcSkin, signInWithEmail, signInWithGoogle, signOutAccount, signUpWithEmail, updateMyMcSkinVariant, updateMyProfile, uploadMyAvatar, uploadMyMcSkin, validateAvatarFile, validateDisplayName, validateEmail, validatePassword, validateUsername, type Profile } from "../lib/accountService";

interface Props {
  user: AuthUser | null; profile: Profile | null; authLoading: boolean; configured: boolean;
  oauthError: string | null; onClearOAuthError: () => void;
  onProfileUpdated: (next: Profile) => void; onAccountDeleted: () => void; onOpenPrivacy: () => void;
}
type Availability = "idle" | "same" | "checking" | "available" | "taken" | "invalid";
type AuthMode = "login" | "register";

const INPUT_CLS = "mt-1.5 h-11 w-full rounded-xl border border-white/10 bg-[#09090c] px-3.5 text-[14px] text-white placeholder-zinc-500 outline-none transition focus:border-violet-400 focus:ring-2 focus:ring-violet-500/20";
const GRAD_BTN = "inline-flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-sky-500 px-5 text-[13.5px] font-semibold text-white shadow-[0_8px_28px_rgba(124,58,237,0.32)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50";
const GOOGLE_SVG = <svg width={16} height={16} viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M21.8 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.5a4.7 4.7 0 0 1-2 3.1v2.6h3.2c1.9-1.7 3.1-4.3 3.1-7.6z" /><path fill="#34A853" d="M12 22c2.8 0 5.1-.9 6.8-2.5l-3.2-2.6c-.9.6-2.1 1-3.6 1-2.8 0-5.1-1.9-5.9-4.4H2.7v2.7A10 10 0 0 0 12 22z" /><path fill="#FBBC05" d="M6.1 13.5a6 6 0 0 1 0-3V7.8H2.7a10 10 0 0 0 0 8.4l3.4-2.7z" /><path fill="#EA4335" d="M12 6.1c1.5 0 2.9.5 4 1.5l3-3A10 10 0 0 0 2.7 7.8l3.4 2.7c.8-2.5 3.1-4.4 5.9-4.4z" /></svg>;

function PasswordInput({ label, value, onChange, show, onToggle, placeholder, autoComplete }: { label: string; value: string; onChange: (v: string) => void; show: boolean; onToggle: () => void; placeholder: string; autoComplete: string }) {
  return (
    <label className="block">
      <span className="text-[12.5px] font-medium text-zinc-300">{label}</span>
      <div className="relative">
        <input type={show ? "text" : "password"} value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} autoComplete={autoComplete} className={`${INPUT_CLS} pr-11`} />
        <button type="button" onClick={onToggle} aria-label={show ? "Ocultar contrasena" : "Mostrar contrasena"} className="absolute right-2.5 top-[calc(50%+3px)] grid h-7 w-7 -translate-y-1/2 cursor-pointer place-items-center rounded-lg text-zinc-400 transition hover:bg-white/[0.07] hover:text-white">{show ? <EyeOff size={15} /> : <Eye size={15} />}</button>
      </div>
    </label>
  );
}

export default function AccountPage({ user, profile, authLoading, configured, oauthError, onClearOAuthError, onProfileUpdated, onAccountDeleted, onOpenPrivacy }: Props) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const skinFileRef = useRef<HTMLInputElement | null>(null);
  const [skinVariant, setSkinVariant] = useState<"classic" | "slim">("classic");
  const [skinPreview, setSkinPreview] = useState<string | null>(null);
  const [mode, setMode] = useState<AuthMode>("login");
  const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [confirmPassword, setConfirmPassword] = useState("");
  const [showPass, setShowPass] = useState(false); const [showConfirm, setShowConfirm] = useState(false);
  const [regUser, setRegUser] = useState(""); const [regDisplay, setRegDisplay] = useState("");
  const [displayName, setDisplayName] = useState(""); const [username, setUsername] = useState("");
  const [availability, setAvailability] = useState<Availability>("same");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [avatarBroken, setAvatarBroken] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false); const [confirmText, setConfirmText] = useState("");

  useEffect(() => { if (profile) { setDisplayName(profile.display_name); setUsername(profile.username); setAvailability("same"); } }, [profile]);
  useEffect(() => { setAvatarBroken(false); }, [profile?.avatar_url]);
  useEffect(() => {
    if (profile?.mc_skin_variant === "slim" || profile?.mc_skin_variant === "classic") setSkinVariant(profile.mc_skin_variant);
    const url = profile?.mc_skin_url ?? null;
    if (!url) { setSkinPreview(null); return; }
    let alive = true;
    const img = new window.Image(); img.crossOrigin = "anonymous";
    img.onload = () => {
      if (!alive) return;
      const c = document.createElement("canvas"); c.width = 16; c.height = 32; const ctx = c.getContext("2d");
      if (!ctx) { setSkinPreview(url); return; }
      ctx.imageSmoothingEnabled = false; const v = profile?.mc_skin_variant === "slim" ? 3 : 4; const old = img.height < 64;
      ctx.drawImage(img, 8, 8, 8, 8, 4, 0, 8, 8); ctx.drawImage(img, 40, 8, 8, 8, 4, 0, 8, 8); ctx.drawImage(img, 20, 20, 8, 12, 4, 8, 8, 12);
      ctx.drawImage(img, 44, 20, v, 12, 4 - v, 8, v, 12); ctx.drawImage(img, old ? 44 : 36, old ? 20 : 52, v, 12, 12, 8, v, 12);
      ctx.drawImage(img, 4, 20, 4, 12, 4, 20, 4, 12); ctx.drawImage(img, old ? 4 : 20, old ? 20 : 52, 4, 12, 8, 20, 4, 12);
      try { setSkinPreview(c.toDataURL("image/png")); } catch { setSkinPreview(url); }
    };
    img.onerror = () => { if (alive) setSkinPreview(url); }; img.src = url;
    return () => { alive = false; };
  }, [profile?.mc_skin_url, profile?.mc_skin_variant]);
  useEffect(() => {
    if (!confirmOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && busy !== "delete") setConfirmOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmOpen, busy]);

  useEffect(() => {
    const target = user && profile ? username.trim() : (mode === "register" ? regUser.trim() : "");
    if (!target) { setAvailability("idle"); return; }
    if (user && profile && target.toLowerCase() === profile.username.toLowerCase()) { setAvailability("same"); return; }
    if (validateUsername(target)) { setAvailability("invalid"); return; }
    let active = true; setAvailability("checking");
    const timer = window.setTimeout(() => {
      checkUsernameAvailable(target).then(ok => { if (active) setAvailability(ok ? "available" : "taken"); }).catch(() => { if (active) setAvailability("idle"); });
    }, 350);
    return () => { active = false; window.clearTimeout(timer); };
  }, [username, regUser, user, profile, mode]);

  const switchMode = (next: AuthMode) => { setMode(next); setNotice(null); onClearOAuthError(); setPassword(""); setConfirmPassword(""); setShowPass(false); setShowConfirm(false); setAvailability("idle"); };
  const handleGoogleLogin = async () => {
    onClearOAuthError(); setNotice(null); setBusy("google");
    try { await signInWithGoogle("cuenta"); } catch (err) { setNotice({ kind: "err", text: formatAuthError(err) }); setBusy(null); }
  };
  const handleEmailLogin = async (e: FormEvent) => {
    e.preventDefault(); onClearOAuthError(); setNotice(null); setBusy("login");
    try { await signInWithEmail(email, password); setPassword(""); }
    catch (err) { setNotice({ kind: "err", text: formatAuthError(err) }); }
    finally { setBusy(null); }
  };
  const handleRegister = async (e: FormEvent) => {
    e.preventDefault(); onClearOAuthError(); setNotice(null);
    const eErr = validateEmail(email); if (eErr) { setNotice({ kind: "err", text: eErr }); return; }
    const pErr = validatePassword(password); if (pErr) { setNotice({ kind: "err", text: pErr }); return; }
    if (password !== confirmPassword) { setNotice({ kind: "err", text: "Las contrasenas no coinciden." }); return; }
    const uErr = validateUsername(regUser); if (uErr) { setNotice({ kind: "err", text: uErr }); return; }
    const dErr = validateDisplayName(regDisplay); if (dErr) { setNotice({ kind: "err", text: dErr }); return; }
    if (availability === "taken") { setNotice({ kind: "err", text: "Ese nombre de usuario ya esta en uso." }); return; }
    setBusy("register");
    try {
      const { hasSession } = await signUpWithEmail({ email, password, username: regUser, display_name: regDisplay });
      setPassword(""); setConfirmPassword("");
      if (!hasSession) { setNotice({ kind: "ok", text: "Cuenta creada. Revisa tu correo para confirmarla y luego inicia sesion." }); setMode("login"); }
    } catch (err) { setNotice({ kind: "err", text: formatAuthError(err) }); }
    finally { setBusy(null); }
  };
  const handleLogout = async () => {
    setNotice(null); setBusy("logout");
    try { await signOutAccount(); } catch (err) { setNotice({ kind: "err", text: formatAuthError(err) }); } finally { setBusy(null); }
  };
  const handleSave = async (e: FormEvent) => {
    e.preventDefault(); if (!user || !profile) return; setNotice(null);
    const dErr = validateDisplayName(displayName); const uErr = validateUsername(username);
    if (dErr || uErr) { setNotice({ kind: "err", text: dErr ?? uErr ?? "Datos invalidos." }); return; }
    if (availability === "taken") { setNotice({ kind: "err", text: "Ese nombre de usuario ya esta en uso." }); return; }
    setBusy("save");
    try { const next = await updateMyProfile(user.id, { username, display_name: displayName }); onProfileUpdated(next); setAvailability("same"); setNotice({ kind: "ok", text: "Perfil guardado correctamente." }); }
    catch (err) { setNotice({ kind: "err", text: formatAuthError(err) }); } finally { setBusy(null); }
  };
  const handleAvatarChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = ""; if (!file || !user || !profile) return; setNotice(null);
    const fErr = validateAvatarFile(file); if (fErr) { setNotice({ kind: "err", text: fErr }); return; }
    setBusy("avatar");
    try { const next = await uploadMyAvatar(user.id, file, profile.avatar_path); onProfileUpdated(next); setAvatarBroken(false); setNotice({ kind: "ok", text: "Icono actualizado." }); }
    catch (err) { setNotice({ kind: "err", text: formatAuthError(err) }); } finally { setBusy(null); }
  };
  const handleSkinUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file || !user || !profile) return;
    setNotice(null); setBusy("skin");
    try { const next = await uploadMyMcSkin(user.id, file, skinVariant, profile.mc_skin_path ?? null); onProfileUpdated(next); setNotice({ kind: "ok", text: "Skin guardada. Aplicala a Microsoft desde el launcher." }); }
    catch (err) { setNotice({ kind: "err", text: formatAuthError(err) }); } finally { setBusy(null); }
  };
  const handleSkinVariant = async (nextVar: "classic" | "slim") => {
    setSkinVariant(nextVar);
    if (!user || !profile?.mc_skin_url || profile.mc_skin_variant === nextVar) return;
    setNotice(null); setBusy("skin-var");
    try { const next = await updateMyMcSkinVariant(user.id, nextVar); onProfileUpdated(next); setNotice({ kind: "ok", text: "Modelo de skin actualizado." }); }
    catch (err) { setNotice({ kind: "err", text: formatAuthError(err) }); } finally { setBusy(null); }
  };
  const handleRemoveSkin = async () => {
    if (!user || !profile) return;
    setNotice(null); setBusy("skin-rm");
    try { const next = await removeMyMcSkin(user.id, profile.mc_skin_path ?? null); onProfileUpdated(next); setNotice({ kind: "ok", text: "Skin eliminada." }); }
    catch (err) { setNotice({ kind: "err", text: formatAuthError(err) }); } finally { setBusy(null); }
  };
  const handleRemoveAvatar = async () => {
    if (!user || !profile) return; setNotice(null); setBusy("avatar-rm");
    try { const next = await removeMyAvatar(user.id, profile.avatar_path); onProfileUpdated(next); setNotice({ kind: "ok", text: "Icono eliminado." }); }
    catch (err) { setNotice({ kind: "err", text: formatAuthError(err) }); } finally { setBusy(null); }
  };
  const handleDeleteAccount = async () => {
    if (!user || confirmText.trim().toUpperCase() !== "BORRAR") return; setNotice(null); setBusy("delete");
    try { await deleteMyAccount(user.id); setConfirmOpen(false); setConfirmText(""); onAccountDeleted(); }
    catch (err) { setNotice({ kind: "err", text: formatAuthError(err) }); setBusy(null); }
  };
  const availHint = (val: string) => (
    <span className="mt-1.5 block text-[12px] text-zinc-400">
      {availability === "checking" && "Comprobando disponibilidad..."}
      {availability === "available" && <span className="text-emerald-400">Disponible</span>}
      {availability === "taken" && <span className="text-rose-300">Ese usuario ya esta en uso</span>}
      {availability === "invalid" && <span className="text-rose-300">{validateUsername(val)}</span>}
      {(availability === "same" || availability === "idle") && "Letras, numeros, punto, guion y guion bajo."}
    </span>
  );

  if (!configured) {
    return (
      <div className="nx-page-enter mx-auto max-w-xl px-5 py-16"><div className="rounded-2xl border border-violet-400/25 bg-[#101014] p-7 text-center">
        <NoxenLogo size={40} iconStyle="obsidian" className="mx-auto" />
        <h1 className="font-display mt-4 text-[24px] font-bold text-white">Cuentas Noxen en preparacion</h1>
        <p className="mt-2 text-[13.5px] leading-relaxed text-zinc-400">Faltan <code className="rounded bg-white/10 px-1.5 py-0.5 text-zinc-200">VITE_SUPABASE_URL</code> y <code className="rounded bg-white/10 px-1.5 py-0.5 text-zinc-200">VITE_SUPABASE_ANON_KEY</code> en el entorno de compilacion.</p>
        <button type="button" onClick={onOpenPrivacy} className="mt-5 inline-flex cursor-pointer items-center gap-1.5 text-[12.5px] text-zinc-400 hover:text-white"><Shield size={14} /> Ver politica de privacidad</button>
      </div></div>
    );
  }
  if (authLoading) return <div className="nx-page-enter mx-auto max-w-xl px-5 py-20 text-center text-[13.5px] text-zinc-400">Cargando sesion...</div>;

  if (!user || !profile) {
    const mismatch = mode === "register" && confirmPassword.length > 0 && password !== confirmPassword;
    return (
      <div className="nx-page-enter mx-auto max-w-md px-5 py-14">
        <div className="rounded-2xl border border-white/[0.08] bg-[#101014]/95 p-7 shadow-[0_24px_70px_rgba(0,0,0,0.55)] backdrop-blur-xl md:p-8">
          <div className="text-center">
            <NoxenLogo size={44} iconStyle="obsidian" className="mx-auto" />
            <h1 className="font-display mt-4 text-[28px] font-bold tracking-tight text-white">{mode === "login" ? "Iniciar sesion" : "Crear cuenta Noxen"}</h1>
            <p className="mt-1.5 text-[13px] text-zinc-400">{mode === "login" ? "Accede a tu cuenta Noxen en la web." : "Crea tu cuenta con correo o usa Google."}</p>
          </div>
          {(oauthError || notice) && (<div className={`mt-5 flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-[12.5px] ${notice?.kind === "ok" ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200" : "border-rose-400/35 bg-rose-500/10 text-rose-200"}`}>{notice?.kind === "ok" ? <Check size={14} /> : <AlertTriangle size={14} />}<span>{oauthError || notice?.text}</span></div>)}
          {mode === "login" ? (
            <form onSubmit={e => void handleEmailLogin(e)} className="mt-6 space-y-4">
              <label className="block"><span className="text-[12.5px] font-medium text-zinc-300">Correo electronico</span><input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="tu@correo.com" autoComplete="email" className={INPUT_CLS} /></label>
              <PasswordInput label="Contrasena" value={password} onChange={setPassword} show={showPass} onToggle={() => setShowPass(v => !v)} placeholder="Tu contrasena" autoComplete="current-password" />
              <button type="submit" disabled={busy !== null} className={`${GRAD_BTN} w-full`}>{busy === "login" ? "Iniciando sesion..." : "Iniciar sesion"}</button>
            </form>
          ) : (
            <form onSubmit={e => void handleRegister(e)} className="mt-6 space-y-3.5">
              <label className="block"><span className="text-[12.5px] font-medium text-zinc-300">Correo electronico</span><input type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="tu@correo.com" autoComplete="email" className={INPUT_CLS} /></label>
              <PasswordInput label="Contrasena" value={password} onChange={setPassword} show={showPass} onToggle={() => setShowPass(v => !v)} placeholder="Minimo 8 caracteres" autoComplete="new-password" />
              <div><PasswordInput label="Confirmar contrasena" value={confirmPassword} onChange={setConfirmPassword} show={showConfirm} onToggle={() => setShowConfirm(v => !v)} placeholder="Repite tu contrasena" autoComplete="new-password" />{mismatch && <span className="mt-1 block text-[12px] text-rose-300">Las contrasenas no coinciden.</span>}</div>
              <label className="block"><span className="text-[12.5px] font-medium text-zinc-300">Nombre de usuario (3 a 20 caracteres)</span><input type="text" value={regUser} onChange={e => setRegUser(e.target.value)} maxLength={20} placeholder="TuUsuario" autoCapitalize="none" spellCheck={false} className={INPUT_CLS} />{availHint(regUser)}</label>
              <label className="block"><span className="text-[12.5px] font-medium text-zinc-300">Nombre en pantalla</span><input type="text" value={regDisplay} onChange={e => setRegDisplay(e.target.value)} maxLength={40} placeholder="Como te veran los demas" className={INPUT_CLS} /></label>
              <button type="submit" disabled={busy !== null || availability === "taken" || availability === "checking" || mismatch} className={`${GRAD_BTN} mt-1 w-full`}>{busy === "register" ? "Creando cuenta..." : "Crear cuenta"}</button>
            </form>
          )}
          <div className="my-5 flex items-center gap-3 text-[11.5px] text-zinc-500"><span className="h-px flex-1 bg-white/[0.08]" /><span>o</span><span className="h-px flex-1 bg-white/[0.08]" /></div>
          <button type="button" disabled={busy !== null} onClick={() => void handleGoogleLogin()} className="inline-flex h-11 w-full cursor-pointer items-center justify-center gap-2.5 rounded-xl border border-white/[0.12] bg-white/[0.04] px-5 text-[13.5px] font-medium text-zinc-100 transition hover:border-violet-400/40 hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-55">{GOOGLE_SVG}<span>{busy === "google" ? "Redirigiendo a Google..." : "Continuar con Google"}</span></button>
          <p className="mt-5 text-center text-[13px] text-zinc-400">{mode === "login" ? "¿No tienes cuenta? " : "¿Ya tienes cuenta? "}<button type="button" onClick={() => switchMode(mode === "login" ? "register" : "login")} className="cursor-pointer font-semibold text-violet-300 transition hover:text-sky-300">{mode === "login" ? "Registrate ahora" : "Inicia sesion"}</button></p>
          <p className="mt-4 text-center text-[11.5px] text-zinc-500">Al continuar aceptas nuestra <button type="button" onClick={onOpenPrivacy} className="cursor-pointer text-zinc-300 underline underline-offset-2 hover:text-white">Politica de privacidad</button>.</p>
        </div>
      </div>
    );
  }

  const dirty = displayName.trim() !== profile.display_name || username.trim() !== profile.username;
  const canSave = dirty && busy === null && !validateDisplayName(displayName) && !validateUsername(username) && availability !== "taken" && availability !== "checking";
  const isAdmin = profile.role === "admin";
  return (
    <div className="nx-page-enter mx-auto max-w-3xl space-y-6 px-5 py-14">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/[0.08] bg-[#101014] p-6">
        <div className="flex items-center gap-4">
          {profile.avatar_url && !avatarBroken ? <img src={profile.avatar_url} alt={profile.display_name} onError={() => setAvatarBroken(true)} className="h-16 w-16 rounded-2xl border border-violet-400/25 object-cover" /> : <div className="grid h-16 w-16 place-items-center rounded-2xl border border-white/10 bg-[#09090c] text-zinc-400"><User size={26} /></div>}
          <div><div className="flex flex-wrap items-center gap-2"><h1 className="font-display text-[22px] font-bold text-white">{profile.display_name}</h1>{isAdmin && <span className="inline-flex items-center gap-1 rounded-full border border-violet-400/40 bg-violet-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-violet-200"><ShieldCheck size={12} className="text-sky-300" /> Admin</span>}</div><p className="text-[13px] text-zinc-400">@{profile.username} · {user.email}</p></div>
        </div>
        <button type="button" disabled={busy === "logout"} onClick={() => void handleLogout()} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-white/12 bg-white/[0.03] px-4 text-[13px] font-medium text-zinc-200 transition hover:bg-white/[0.08] disabled:opacity-60"><LogOut size={15} /><span>{busy === "logout" ? "Saliendo..." : "Cerrar sesion"}</span></button>
      </div>
      {notice && (<div className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-[13px] ${notice.kind === "ok" ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-200" : "border-rose-400/35 bg-rose-500/10 text-rose-200"}`}>{notice.kind === "ok" ? <Check size={15} /> : <AlertTriangle size={15} />}<span>{notice.text}</span></div>)}
      <section className="rounded-2xl border border-white/[0.08] bg-[#101014] p-6">
        <h2 className="font-display text-[17px] font-semibold text-white">Icono de perfil</h2><p className="mt-1 text-[12.5px] text-zinc-400">PNG o JPG, maximo 512 KB.</p>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <input ref={fileRef} type="file" accept="image/png,image/jpeg" onChange={e => void handleAvatarChange(e)} className="hidden" />
          <button type="button" disabled={busy === "avatar"} onClick={() => fileRef.current?.click()} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-violet-400/30 bg-violet-500/15 px-4 text-[13px] font-medium text-violet-100 transition hover:bg-violet-500/25 disabled:opacity-60"><Upload size={15} /><span>{busy === "avatar" ? "Subiendo..." : "Subir imagen"}</span></button>
          {profile.avatar_url && <button type="button" disabled={busy === "avatar-rm"} onClick={() => void handleRemoveAvatar()} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-white/10 px-4 text-[13px] text-zinc-300 transition hover:bg-white/[0.06] disabled:opacity-60"><X size={15} /><span>Quitar icono</span></button>}
        </div>
      </section>
      <form onSubmit={e => void handleSave(e)} className="space-y-4 rounded-2xl border border-white/[0.08] bg-[#101014] p-6">
        <h2 className="font-display text-[17px] font-semibold text-white">Datos del perfil</h2>
        <label className="block"><span className="text-[12.5px] font-medium text-zinc-300">Nombre visible</span><input type="text" value={displayName} onChange={e => setDisplayName(e.target.value)} maxLength={40} className={INPUT_CLS} /></label>
        <label className="block"><span className="text-[12.5px] font-medium text-zinc-300">Usuario unico (3 a 20 caracteres)</span><input type="text" value={username} onChange={e => setUsername(e.target.value)} maxLength={20} autoCapitalize="none" spellCheck={false} className={INPUT_CLS} />{availHint(username)}</label>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <button type="button" onClick={onOpenPrivacy} className="inline-flex cursor-pointer items-center gap-1.5 text-[12.5px] text-zinc-400 hover:text-white"><Shield size={14} /> Politica de privacidad</button>
          <button type="submit" disabled={!canSave} className={GRAD_BTN}><Check size={15} /><span>{busy === "save" ? "Guardando..." : "Guardar cambios"}</span></button>
        </div>
      </form>
      <section className="rounded-2xl border border-white/[0.08] bg-[#101014] p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div><h2 className="font-display text-[17px] font-semibold text-white">Minecraft y skin para el launcher</h2><p className="mt-1 text-[12.5px] text-zinc-400">PNG 64x64 o 64x32 (max. 512 KB). Desde el launcher podras aplicarla a Microsoft confirmando primero.</p></div>
          {profile.mc_username && <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-400/35 bg-violet-500/12 px-3 py-1 text-[12px] font-medium text-violet-200"><Shirt size={13} />{profile.mc_username}</span>}
        </div>
        {profile.mc_uuid && <p className="mt-2 text-[11.5px] text-zinc-500">UUID vinculado (solo informativo): <code>{profile.mc_uuid}</code></p>}
        <div className="mt-4 flex flex-wrap items-center gap-4">
          <div className="grid h-16 w-16 place-items-center overflow-hidden rounded-xl border border-white/10 bg-[#09090c]">
            {skinPreview ? <img src={skinPreview} alt="Skin Minecraft" className="h-14 w-14 object-contain" style={{ imageRendering: "pixelated" }} /> : <Shirt size={22} className="text-zinc-500" />}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={busy !== null} onClick={() => void handleSkinVariant("classic")} className={`h-9 cursor-pointer rounded-lg border px-3 text-[12.5px] font-medium transition ${skinVariant === "classic" ? "border-violet-400/60 bg-violet-500/20 text-white" : "border-white/10 bg-white/[0.03] text-zinc-400 hover:text-white"}`}>Clasico (4px)</button>
            <button type="button" disabled={busy !== null} onClick={() => void handleSkinVariant("slim")} className={`h-9 cursor-pointer rounded-lg border px-3 text-[12.5px] font-medium transition ${skinVariant === "slim" ? "border-violet-400/60 bg-violet-500/20 text-white" : "border-white/10 bg-white/[0.03] text-zinc-400 hover:text-white"}`}>Delgado (Slim)</button>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <input ref={skinFileRef} type="file" accept="image/png" onChange={e => void handleSkinUpload(e)} className="hidden" />
          <button type="button" disabled={busy !== null} onClick={() => skinFileRef.current?.click()} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-violet-400/30 bg-violet-500/15 px-4 text-[13px] font-medium text-violet-100 transition hover:bg-violet-500/25 disabled:opacity-60"><Upload size={15} /><span>{busy === "skin" ? "Subiendo..." : "Subir skin (.png)"}</span></button>
          {profile.mc_skin_url && <button type="button" disabled={busy !== null} onClick={() => void handleRemoveSkin()} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-white/10 px-4 text-[13px] text-zinc-300 transition hover:bg-white/[0.06] disabled:opacity-60"><X size={15} /><span>Quitar skin</span></button>}
        </div>
      </section>
      <section className="rounded-2xl border border-white/[0.08] bg-[#101014] p-6">
        <h2 className="font-display text-[17px] font-semibold text-white">Zona peligrosa</h2><p className="mt-1 text-[13px] text-zinc-400">Eliminar tu cuenta borra de forma permanente tu perfil, tu icono guardado y tu acceso.</p>
        <button type="button" onClick={() => { setConfirmText(""); setConfirmOpen(true); }} className="mt-4 inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 text-[13px] font-medium text-rose-200 transition hover:bg-rose-500/20"><Trash2 size={15} /><span>Borrar cuenta</span></button>
      </section>
      {confirmOpen && (
        <div role="dialog" aria-modal="true" aria-labelledby="nx-del-title" onClick={e => { if (e.target === e.currentTarget && busy !== "delete") setConfirmOpen(false); }} className="fixed inset-0 z-50 grid place-items-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-white/10 bg-[#101014] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3"><h3 id="nx-del-title" className="font-display text-[19px] font-bold text-white">Confirmar borrado</h3><button type="button" aria-label="Cerrar" disabled={busy === "delete"} onClick={() => setConfirmOpen(false)} className="cursor-pointer rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white"><X size={16} /></button></div>
            <p className="mt-2 text-[13px] leading-relaxed text-zinc-400">Esta accion no se puede deshacer. Escribe <strong className="text-white">BORRAR</strong> para eliminar tu cuenta definitivamente.</p>
            <input type="text" value={confirmText} onChange={e => setConfirmText(e.target.value)} placeholder="BORRAR" className="mt-4 h-11 w-full rounded-xl border border-white/12 bg-[#09090c] px-3.5 text-[14px] text-white outline-none focus:border-rose-400" />
            <div className="mt-5 flex justify-end gap-2.5"><button type="button" disabled={busy === "delete"} onClick={() => setConfirmOpen(false)} className="h-10 cursor-pointer rounded-xl border border-white/10 px-4 text-[13px] text-zinc-300 hover:bg-white/[0.06]">Cancelar</button><button type="button" disabled={busy === "delete" || confirmText.trim().toUpperCase() !== "BORRAR"} onClick={() => void handleDeleteAccount()} className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-xl bg-rose-600/85 px-4 text-[13px] font-semibold text-white transition hover:bg-rose-500 disabled:cursor-not-allowed disabled:opacity-45"><Trash2 size={14} /><span>{busy === "delete" ? "Borrando..." : "Eliminar cuenta"}</span></button></div>
          </div>
        </div>
      )}
    </div>
  );
}
