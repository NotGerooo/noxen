import { invoke } from "@tauri-apps/api/core";
import { buildFallbackSteveDataUrl } from "./defaultSkins";

export interface MinecraftAccount {
  id: string;
  username: string;
  type: "offline";
  skinDataUrl: string;
  headDataUrl: string;
  model: "default" | "slim";
  capeId: string | null;
  capeDataUrl: string | null;
  createdAt: number;
}

export interface AccountsState {
  activeAccountId: string;
  accounts: MinecraftAccount[];
}

const STORAGE_KEY = "noxen-accounts-v1";
let memoryState: AccountsState | null = null;
let accountsHydrated = false;
let accountsUserModified = false;
let hydrateAccountsPromise: Promise<AccountsState> | null = null;

export function isAccountsHydrated(): boolean { return accountsHydrated; }

function readLocalStorageAccounts(): AccountsState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AccountsState;
      if (Array.isArray(parsed.accounts) && parsed.accounts.length > 0) return parsed;
    }
  } catch {}
  return null;
}

function writeLocalStorageAccounts(state: AccountsState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    try {
      localStorage.removeItem("noxen-mc-iso-cache-v1");
      localStorage.removeItem("noxen-official-textures-v2");
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {}
  }
  const active = state.accounts.find(a => a.id === state.activeAccountId) ?? state.accounts[0];
  if (active) { try { localStorage.setItem("noxen-username", active.username); } catch {} }
}

export function extractHeadFromSkin(skinDataUrl: string): Promise<string> {
  return new Promise(resolve => {
    const img = new window.Image();
    img.onload = () => {
      const canvas = document.createElement("canvas");
      canvas.width = 64;
      canvas.height = 64;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(skinDataUrl);
        return;
      }
      ctx.imageSmoothingEnabled = false;
      // Cara base (8, 8, 8, 8)
      ctx.drawImage(img, 8, 8, 8, 8, 0, 0, 64, 64);
      // Capa sombrero/pelo (40, 8, 8, 8) si la skin es 64x64 o 64x32
      if (img.width >= 64 && img.height >= 32) {
        ctx.drawImage(img, 40, 8, 8, 8, 0, 0, 64, 64);
      }
      resolve(canvas.toDataURL("image/png"));
    };
    img.onerror = () => resolve(skinDataUrl);
    img.src = skinDataUrl;
  });
}

function buildInitialHeadSync(skinDataUrl: string): string {
  // Fallback rápido si aún no es async
  return skinDataUrl;
}

export function loadAccountsState(): AccountsState {
  if (memoryState) return memoryState;
  const fromLs = readLocalStorageAccounts();
  if (fromLs) { memoryState = fromLs; return fromLs; }
  let savedName = "Player";
  try { savedName = localStorage.getItem("noxen-username") || "Player"; } catch {}
  const steveSkin = buildFallbackSteveDataUrl();
  const initial: AccountsState = {
    activeAccountId: "default-account",
    accounts: [{
      id: "default-account", username: savedName, type: "offline",
      skinDataUrl: steveSkin, headDataUrl: buildInitialHeadSync(steveSkin),
      model: "default", capeId: null, capeDataUrl: null, createdAt: Date.now()
    }]
  };
  memoryState = initial;
  return initial;
}

export function saveAccountsState(state: AccountsState): void {
  memoryState = state;
  accountsUserModified = true;
  writeLocalStorageAccounts(state);
  if (accountsHydrated) {
    void invoke("save_accounts_store", { dataJson: JSON.stringify(state) }).catch(() => {});
  }
  window.dispatchEvent(new CustomEvent("noxen-accounts-updated"));
}

export async function hydrateAccountsFromDisk(): Promise<AccountsState> {
  if (accountsHydrated && memoryState) return memoryState;
  if (hydrateAccountsPromise) return hydrateAccountsPromise;
  hydrateAccountsPromise = (async () => {
    try {
      const raw = await invoke<string>("load_accounts_store");
      if (raw && raw.trim() !== "") {
        const parsed = JSON.parse(raw) as AccountsState;
        if (Array.isArray(parsed.accounts) && parsed.accounts.length > 0) {
          const finalState = (accountsUserModified && memoryState) ? memoryState : parsed;
          memoryState = finalState;
          accountsHydrated = true;
          writeLocalStorageAccounts(finalState);
          if (accountsUserModified) { void invoke("save_accounts_store", { dataJson: JSON.stringify(finalState) }).catch(() => {}); }
          window.dispatchEvent(new CustomEvent("noxen-accounts-updated"));
          return finalState;
        }
      }
    } catch {}
    const fallback = (accountsUserModified && memoryState) ? memoryState : (readLocalStorageAccounts() ?? loadAccountsState());
    memoryState = fallback;
    accountsHydrated = true;
    writeLocalStorageAccounts(fallback);
    void invoke("save_accounts_store", { dataJson: JSON.stringify(fallback) }).catch(() => {});
    window.dispatchEvent(new CustomEvent("noxen-accounts-updated"));
    return fallback;
  })().finally(() => { hydrateAccountsPromise = null; });
  return hydrateAccountsPromise;
}

export function getActiveAccount(state: AccountsState): MinecraftAccount {
  return (
    state.accounts.find(a => a.id === state.activeAccountId) ?? state.accounts[0]
  );
}

export async function syncAccountToDisk(
  account: MinecraftAccount,
  instanceIds: string[]
): Promise<void> {
  try {
    await invoke("save_offline_skin_files", {
      username: account.username,
      skinDataUrl: account.skinDataUrl,
      capeDataUrl: account.capeDataUrl,
      model: account.model,
      instanceIds
    });
  } catch (err) {
    console.error("Error sincronizando skin offline:", err);
  }
}