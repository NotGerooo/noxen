import type { User } from "@supabase/supabase-js";
import { requireSupabase } from "./supabase";

export const AVATAR_BUCKET = "avatars";
export const SKIN_BUCKET = "skins";
export const MAX_AVATAR_BYTES = 512 * 1024;
export const AUTH_RETURN_KEY = "noxen-auth-return";
const USERNAME_RE = /^[a-zA-Z0-9._-]+$/;
const ALLOWED_MIME = new Set(["image/png", "image/jpeg"]);

export interface Profile {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  avatar_path: string | null;
  created_at: string;
  updated_at: string;
  role: "user" | "admin";
  mc_username?: string | null;
  mc_uuid?: string | null;
  mc_skin_url?: string | null;
  mc_skin_path?: string | null;
  mc_skin_variant?: "classic" | "slim" | null;
  mc_skin_updated_at?: string | null;
}

export interface ProfileUpdateInput {
  username: string;
  display_name: string;
}

export function validateUsername(raw: string): string | null {
  const v = raw.trim();
  if (v.length < 3 || v.length > 20) {
    return "El usuario debe tener entre 3 y 20 caracteres.";
  }
  if (!USERNAME_RE.test(v)) {
    return "Solo se permiten letras, numeros, punto, guion y guion bajo.";
  }
  return null;
}

export function validateDisplayName(raw: string): string | null {
  const v = raw.trim();
  if (v.length < 1 || v.length > 40) {
    return "El nombre visible debe tener entre 1 y 40 caracteres.";
  }
  return null;
}

export interface SignUpInput {
  email: string;
  password: string;
  username: string;
  display_name: string;
}

export function validateEmail(raw: string): string | null {
  const v = raw.trim();
  if (!v || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return "Ingresa un correo electronico valido.";
  return null;
}

export function validatePassword(raw: string): string | null {
  if (raw.length < 8) return "La contrasena debe tener al menos 8 caracteres.";
  if (raw.length > 128) return "La contrasena es demasiado larga.";
  return null;
}

export function validateAvatarFile(file: File): string | null {
  if (!ALLOWED_MIME.has(file.type)) {
    return "Formato no valido. Usa una imagen PNG o JPG.";
  }
  if (file.size <= 0 || file.size > MAX_AVATAR_BYTES) {
    return "La imagen debe pesar como maximo 512 KB.";
  }
  return null;
}
export async function validateMcSkinFile(file: File): Promise<string | null> {
  if (file.type !== "image/png" && !file.name.toLowerCase().endsWith(".png")) return "Formato no valido. Usa una skin PNG.";
  if (file.size < 24 || file.size > MAX_AVATAR_BYTES) return "La skin debe pesar como maximo 512 KB.";
  const buf = new Uint8Array(await file.slice(0, 24).arrayBuffer());
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (buf.length < 24 || sig.some((b, i) => buf[i] !== b) || buf[12] !== 0x49 || buf[13] !== 0x48 || buf[14] !== 0x44 || buf[15] !== 0x52) {
    return "El archivo no es un PNG valido.";
  }
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const w = view.getUint32(16, false); const h = view.getUint32(20, false);
  if (w !== 64 || (h !== 64 && h !== 32)) return `Dimensiones no validas (${w}x${h}). Usa 64x64 o 64x32.`;
  return null;
}

export function formatAuthError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  const lower = msg.toLowerCase();
  if (lower.includes("invalid login credentials")) return "Correo o contrasena incorrectos.";
  if (lower.includes("already registered") || lower.includes("already been registered")) return "Ya existe una cuenta con ese correo.";
  if (lower.includes("email not confirmed")) return "Confirma tu correo antes de iniciar sesion.";
  if (lower.includes("password should be at least")) return "La contrasena debe tener al menos 8 caracteres.";
  if (lower.includes("rate limit")) return "Demasiados intentos. Espera un momento e intentalo de nuevo.";
  if (lower.includes("profiles_username_lower_uidx") || lower.includes("duplicate key")) {
    return "Ese nombre de usuario ya esta en uso. Prueba otro.";
  }
  if (lower.includes("profiles_username_length") || lower.includes("profiles_username_format")) {
    return "Usuario invalido. Usa de 3 a 20 caracteres validos.";
  }
  if (lower.includes("not authenticated")) {
    return "Tu sesion expiro. Inicia sesion de nuevo.";
  }
  if (lower.includes("payload too large") || lower.includes("exceeded the maximum allowed size")) {
    return "La imagen supera el limite de 512 KB.";
  }
  return msg || "Ocurrio un error inesperado. Intentalo de nuevo.";
}

export function saveAuthReturnHash(page: string): void {
  try { sessionStorage.setItem(AUTH_RETURN_KEY, page); } catch {}
}

export function consumeAuthReturnHash(): string | null {
  try {
    const val = sessionStorage.getItem(AUTH_RETURN_KEY);
    if (val) sessionStorage.removeItem(AUTH_RETURN_KEY);
    return val;
  } catch { return null; }
}

export function readAndCleanOAuthParams(fallbackHash?: string | null): { hadOAuth: boolean; errorMessage: string | null } {
  const url = new URL(window.location.href);
  const hasCode = url.searchParams.has("code");
  const errDesc = url.searchParams.get("error_description") ?? url.searchParams.get("error");
  if (!hasCode && !errDesc) return { hadOAuth: false, errorMessage: null };
  url.searchParams.delete("code");
  url.searchParams.delete("error");
  url.searchParams.delete("error_code");
  url.searchParams.delete("error_description");
  const nextHash = fallbackHash ? `#${fallbackHash}` : (url.hash || "#cuenta");
  const search = url.searchParams.toString();
  window.history.replaceState(null, "", `${url.pathname}${search ? `?${search}` : ""}${nextHash}`);
  return { hadOAuth: true, errorMessage: errDesc ? decodeURIComponent(errDesc.replace(/\+/g, " ")) : null };
}

export async function signInWithGoogle(returnPage = "cuenta"): Promise<void> {
  const client = requireSupabase();
  saveAuthReturnHash(returnPage);
  const { error } = await client.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: `${window.location.origin}/` }
  });
  if (error) throw error;
}

export async function signInWithEmail(email: string, password: string): Promise<void> {
  const eErr = validateEmail(email);
  if (eErr) throw new Error(eErr);
  if (!password) throw new Error("Ingresa tu contrasena.");
  const client = requireSupabase();
  const { error } = await client.auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw error;
}

export async function signUpWithEmail(input: SignUpInput): Promise<{ hasSession: boolean }> {
  const eErr = validateEmail(input.email);
  if (eErr) throw new Error(eErr);
  const pErr = validatePassword(input.password);
  if (pErr) throw new Error(pErr);
  const uErr = validateUsername(input.username);
  if (uErr) throw new Error(uErr);
  const dErr = validateDisplayName(input.display_name);
  if (dErr) throw new Error(dErr);
  const available = await checkUsernameAvailable(input.username);
  if (!available) throw new Error("Ese nombre de usuario ya esta en uso. Prueba otro.");
  const client = requireSupabase();
  const cleanUser = input.username.trim();
  const cleanDisplay = input.display_name.trim();
  const { data, error } = await client.auth.signUp({
    email: input.email.trim(),
    password: input.password,
    options: { data: { username: cleanUser, display_name: cleanDisplay, full_name: cleanDisplay } }
  });
  if (error) throw error;
  return { hasSession: Boolean(data.session) };
}

export async function signOutAccount(): Promise<void> {
  const client = requireSupabase();
  const { error } = await client.auth.signOut();
  if (error) throw error;
}

export async function getMyProfile(user: User): Promise<Profile> {
  const client = requireSupabase();
  const { data, error } = await client.from("profiles").select("*").eq("id", user.id).maybeSingle();
  if (error) throw error;
  if (data) return data as Profile;
  const meta = (user.user_metadata ?? {}) as Record<string, unknown>;
  const rawName = String(meta.full_name ?? meta.name ?? user.email?.split("@")[0] ?? "Jugador Noxen").trim().slice(0, 40) || "Jugador Noxen";
  const fallbackUser = `noxen_${user.id.replace(/-/g, "").slice(0, 8)}`;
  const { data: created, error: insertError } = await client
    .from("profiles")
    .upsert({ id: user.id, username: fallbackUser, display_name: rawName, avatar_url: null, avatar_path: null }, { onConflict: "id" })
    .select("*")
    .single();
  if (insertError) throw insertError;
  return created as Profile;
}

export async function checkUsernameAvailable(username: string): Promise<boolean> {
  const client = requireSupabase();
  if (validateUsername(username)) return false;
  const { data, error } = await client.rpc("is_username_available", { candidate: username.trim() });
  if (error) throw error;
  return Boolean(data);
}

export async function updateMyProfile(userId: string, input: ProfileUpdateInput): Promise<Profile> {
  const uErr = validateUsername(input.username);
  if (uErr) throw new Error(uErr);
  const dErr = validateDisplayName(input.display_name);
  if (dErr) throw new Error(dErr);
  const client = requireSupabase();
  const { data, error } = await client
    .from("profiles")
    .update({ username: input.username.trim(), display_name: input.display_name.trim() })
    .eq("id", userId)
    .select("*")
    .single();
  if (error) throw error;
  return data as Profile;
}

export async function uploadMyMcSkin(userId: string, file: File, variant: "classic" | "slim", previousPath: string | null): Promise<Profile> {
  const sErr = await validateMcSkinFile(file);
  if (sErr) throw new Error(sErr);
  const client = requireSupabase();
  const nextPath = `${userId}/skin.png`;
  const { error: upErr } = await client.storage.from(SKIN_BUCKET).upload(nextPath, file, { upsert: true, contentType: "image/png", cacheControl: "60" });
  if (upErr) throw upErr;
  if (previousPath && previousPath !== nextPath && previousPath.startsWith(`${userId}/`)) { await client.storage.from(SKIN_BUCKET).remove([previousPath]); }
  const { data: pub } = client.storage.from(SKIN_BUCKET).getPublicUrl(nextPath);
  const skinUrl = `${pub.publicUrl}?v=${Date.now()}`;
  const { data, error } = await client.from("profiles").update({ mc_skin_url: skinUrl, mc_skin_path: nextPath, mc_skin_variant: variant, mc_skin_updated_at: new Date().toISOString() }).eq("id", userId).select("*").single();
  if (error) throw error;
  return data as Profile;
}
export async function updateMyMcSkinVariant(userId: string, variant: "classic" | "slim"): Promise<Profile> {
  const client = requireSupabase();
  const { data, error } = await client.from("profiles").update({ mc_skin_variant: variant, mc_skin_updated_at: new Date().toISOString() }).eq("id", userId).select("*").single();
  if (error) throw error;
  return data as Profile;
}
export async function removeMyMcSkin(userId: string, currentPath: string | null): Promise<Profile> {
  const client = requireSupabase();
  const path = currentPath && currentPath.startsWith(`${userId}/`) ? currentPath : `${userId}/skin.png`;
  await client.storage.from(SKIN_BUCKET).remove([path]);
  const { data, error } = await client.from("profiles").update({ mc_skin_url: null, mc_skin_path: null, mc_skin_variant: null, mc_skin_updated_at: null }).eq("id", userId).select("*").single();
  if (error) throw error;
  return data as Profile;
}
export async function uploadMyAvatar(userId: string, file: File, previousPath: string | null): Promise<Profile> {
  const fErr = validateAvatarFile(file);
  if (fErr) throw new Error(fErr);
  const client = requireSupabase();
  const ext = file.type === "image/png" ? "png" : "jpg";
  const nextPath = `${userId}/avatar.${ext}`;
  const { error: upErr } = await client.storage.from(AVATAR_BUCKET).upload(nextPath, file, { upsert: true, contentType: file.type, cacheControl: "3600" });
  if (upErr) throw upErr;
  if (previousPath && previousPath !== nextPath && previousPath.startsWith(`${userId}/`)) {
    await client.storage.from(AVATAR_BUCKET).remove([previousPath]);
  }
  const { data: pub } = client.storage.from(AVATAR_BUCKET).getPublicUrl(nextPath);
  const avatarUrl = `${pub.publicUrl}?v=${Date.now()}`;
  const { data, error } = await client.from("profiles").update({ avatar_url: avatarUrl, avatar_path: nextPath }).eq("id", userId).select("*").single();
  if (error) throw error;
  return data as Profile;
}

export async function removeMyAvatar(userId: string, currentPath: string | null): Promise<Profile> {
  const client = requireSupabase();
  if (currentPath && currentPath.startsWith(`${userId}/`)) {
    const { error: rmErr } = await client.storage.from(AVATAR_BUCKET).remove([currentPath]);
    if (rmErr) throw rmErr;
  }
  const { data, error } = await client.from("profiles").update({ avatar_url: null, avatar_path: null }).eq("id", userId).select("*").single();
  if (error) throw error;
  return data as Profile;
}

export async function deleteAllUserAvatarFiles(userId: string): Promise<void> {
  const client = requireSupabase();
  const { data: files, error: listErr } = await client.storage.from(AVATAR_BUCKET).list(userId, { limit: 100 });
  if (listErr) throw listErr;
  if (!files || files.length === 0) return;
  const paths = files.map(f => `${userId}/${f.name}`);
  const { error: rmErr } = await client.storage.from(AVATAR_BUCKET).remove(paths);
  if (rmErr) throw rmErr;
}

export async function deleteMyAccount(userId: string): Promise<void> {
  const client = requireSupabase();
  await deleteAllUserAvatarFiles(userId);
  const { error } = await client.rpc("delete_my_account");
  if (error) throw error;
  await client.auth.signOut({ scope: "local" });
}
