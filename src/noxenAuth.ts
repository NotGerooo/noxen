import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export type NoxenAuthStatus = "signed_out" | "checking" | "authenticated" | "offline_saved";

export interface NoxenProfile {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  role: string;
}

export interface NoxenAuthSnapshot {
  configured: boolean;
  status: NoxenAuthStatus;
  profile: NoxenProfile | null;
  loginPending: boolean;
  error: string | null;
  hasSavedSession: boolean;
}

export const INITIAL_NOXEN_AUTH: NoxenAuthSnapshot = {
  configured: false,
  status: "signed_out",
  profile: null,
  loginPending: false,
  error: null,
  hasSavedSession: false,
};

export function getNoxenAuthState(): Promise<NoxenAuthSnapshot> {
  return invoke<NoxenAuthSnapshot>("noxen_auth_get_state");
}
export function startNoxenLogin(): Promise<NoxenAuthSnapshot> {
  return invoke<NoxenAuthSnapshot>("noxen_auth_start_login");
}
export function cancelNoxenLogin(): Promise<NoxenAuthSnapshot> {
  return invoke<NoxenAuthSnapshot>("noxen_auth_cancel_login");
}
export function refreshNoxenSession(): Promise<NoxenAuthSnapshot> {
  return invoke<NoxenAuthSnapshot>("noxen_auth_refresh");
}
export function logoutNoxenAccount(): Promise<NoxenAuthSnapshot> {
  return invoke<NoxenAuthSnapshot>("noxen_auth_logout");
}
export function subscribeNoxenAuth(cb: (snap: NoxenAuthSnapshot) => void): Promise<UnlistenFn> {
  return listen<NoxenAuthSnapshot>("noxen-auth-changed", event => cb(event.payload));
}
