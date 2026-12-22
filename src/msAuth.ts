import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
export interface MsAccountProfile { uuid: string; rawUuid: string; username: string; skinUrl: string | null; skinVariant: "classic" | "slim"; }
export interface MsAuthSnapshot { configured: boolean; status: string; profile: MsAccountProfile | null; ownsGame: boolean; loginPending: boolean; error: string | null; errorCode: string | null; hasSavedSession: boolean; }
export const INITIAL_MS_AUTH: MsAuthSnapshot = { configured: false, status: "signed_out", profile: null, ownsGame: false, loginPending: false, error: null, errorCode: null, hasSavedSession: false };
export function getMsAuthState(): Promise<MsAuthSnapshot> { return invoke<MsAuthSnapshot>("ms_auth_get_state"); }
export function startMsLogin(): Promise<MsAuthSnapshot> { return invoke<MsAuthSnapshot>("ms_auth_start_login"); }
export function cancelMsLogin(): Promise<MsAuthSnapshot> { return invoke<MsAuthSnapshot>("ms_auth_cancel_login"); }
export function refreshMsSession(): Promise<MsAuthSnapshot> { return invoke<MsAuthSnapshot>("ms_auth_refresh"); }
export function logoutMsAccount(): Promise<MsAuthSnapshot> { return invoke<MsAuthSnapshot>("ms_auth_logout"); }
export function applyWebSkinToMs(skinUrl: string, variant: "classic" | "slim"): Promise<MsAuthSnapshot> { return invoke<MsAuthSnapshot>("ms_apply_web_skin", { skinUrl, variant }); }
export function subscribeMsAuth(cb: (snap: MsAuthSnapshot) => void): Promise<UnlistenFn> { return listen<MsAuthSnapshot>("ms-auth-changed", event => cb(event.payload)); }
