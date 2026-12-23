import { useEffect, useRef, useState } from "react";
import { MessageSquare, UserPlus, X } from "lucide-react";
import { getNoxenAuthState, subscribeNoxenAuth } from "./noxenAuth";
import { loadUiSettings } from "./settingsStore";
import { openFriendChat } from "./FriendChatModal";
import { computeSocialAccentFg } from "./PublishInstanceModal";
import { loadCustomIcons } from "./instanceIcons";
import { shrinkIconDataUrl } from "./ScreenshotsPage";
import { type PublishableInstance } from "./PublishInstanceModal";
import { socialGetOverview, socialGetShareSettings, socialGetUnreadCounts, socialListMyShared, socialPublishInstance } from "./noxenSocial";

interface SocNotif { id: string; kind: "msg" | "req"; title: string; sub: string; avatar: string | null; friend?: { user_id: string; username: string; display_name: string; avatar_url: string | null }; }
const safeAvatar = (u: string | null | undefined): u is string => typeof u === "string" && u.startsWith("https://");

export default function SocialNotifier({ onOpenFriends }: { onOpenFriends: () => void }) {
  const [items, setItems] = useState<SocNotif[]>([]);
  const [accentFg, setAccentFg] = useState("#ffffff");
  const signedRef = useRef(false); const seededRef = useRef(false); const activeChatRef = useRef<string | null>(null);
  const prevUnread = useRef<Record<string, number>>({}); const prevReqs = useRef<Set<string>>(new Set());

  useEffect(() => {
    let active = true; let unsub: (() => void) | null = null;
    const push = (n: SocNotif) => {
      if (!loadUiSettings().notifyToasts) return;
      setItems(p => [...p.slice(-2), n]);
      window.setTimeout(() => { setItems(p => p.filter(x => x.id !== n.id)); }, 6500);
    };
    const poll = async () => {
      if (!signedRef.current) { window.dispatchEvent(new CustomEvent("noxen-social-badge", { detail: 0 })); return; }
      try {
        const [ov, uc] = await Promise.all([socialGetOverview(), socialGetUnreadCounts().catch(() => [])]);
        if (!active) return;
        const uMap: Record<string, number> = {}; let totalU = 0;
        for (const x of uc) { uMap[x.sender_id] = x.unread_count; totalU += x.unread_count; }
        const inc = ov.requests.filter(r => r.direction === "incoming");
        window.dispatchEvent(new CustomEvent("noxen-social-badge", { detail: totalU + inc.length }));
        if (seededRef.current) {
          for (const [sid, cnt] of Object.entries(uMap)) {
            if (cnt > (prevUnread.current[sid] ?? 0) && activeChatRef.current !== sid) {
              const f = ov.friends.find(x => x.user_id === sid);
              if (f) { push({ id: `m-${sid}-${Date.now()}`, kind: "msg", title: `Mensaje de ${f.display_name}`, sub: `@${f.username} · ${cnt} sin leer`, avatar: f.avatar_url, friend: { user_id: f.user_id, username: f.username, display_name: f.display_name, avatar_url: f.avatar_url } }); window.dispatchEvent(new CustomEvent("noxen-unread-updated")); }
            }
          }
          for (const r of inc) {
            if (!prevReqs.current.has(r.friendship_id)) {
              push({ id: `r-${r.friendship_id}`, kind: "req", title: "Nueva solicitud de amistad", sub: `${r.display_name} (@${r.username})`, avatar: r.avatar_url });
              window.dispatchEvent(new CustomEvent("noxen-social-updated"));
            }
          }
        }
        prevUnread.current = uMap; prevReqs.current = new Set(inc.map(r => r.friendship_id)); seededRef.current = true;
      } catch { /* ignore transient offline */ }
    };
    const syncAuth = (st: string, hasProf: boolean) => { signedRef.current = st === "authenticated" && hasProf; if (signedRef.current) void poll(); else { seededRef.current = false; prevUnread.current = {}; prevReqs.current = new Set(); window.dispatchEvent(new CustomEvent("noxen-social-badge", { detail: 0 })); } };
    void getNoxenAuthState().then(s => syncAuth(s.status, Boolean(s.profile))).catch(() => {});
    void subscribeNoxenAuth(s => syncAuth(s.status, Boolean(s.profile))).then(fn => { if (active) unsub = fn; else fn(); }).catch(() => {});
    const onChat = (e: Event) => { activeChatRef.current = (e as CustomEvent<string | null>).detail ?? null; };
    const onRef = () => { void poll(); };
    const onCfg = () => setAccentFg(computeSocialAccentFg()); onCfg();
    window.addEventListener("noxen-active-chat", onChat); window.addEventListener("noxen-unread-updated", onRef); window.addEventListener("noxen-social-updated", onRef); window.addEventListener("noxen-settings-updated", onCfg);
    const tm = window.setInterval(() => { void poll(); }, 10000);
    return () => { active = false; if (unsub) unsub(); window.clearInterval(tm); window.removeEventListener("noxen-active-chat", onChat); window.removeEventListener("noxen-unread-updated", onRef); window.removeEventListener("noxen-social-updated", onRef); window.removeEventListener("noxen-settings-updated", onCfg); };
  }, []);

  if (items.length === 0) return null;
  return (
    <div className="nx-soc-notif-wrap" style={{ ["--nx-social-accent-fg" as string]: accentFg }}>
      {items.map(n => (
        <div key={n.id} className="nx-soc-notif">
          <div className="nx-soc-avatar" style={{ width: 34, height: 34, borderRadius: 9 }}>{safeAvatar(n.avatar) ? <img src={n.avatar} alt="" referrerPolicy="no-referrer" /> : n.kind === "msg" ? <MessageSquare size={14} /> : <UserPlus size={14} />}</div>
          <div className="nx-soc-row-meta" style={{ flex: 1 }}><strong>{n.title}</strong><span>{n.sub}</span></div>
          <button type="button" className="nx-soc-btn primary" style={{ height: 28, fontSize: 11, padding: "0 9px" }} onClick={() => { setItems(p => p.filter(x => x.id !== n.id)); if (n.friend) openFriendChat(n.friend); else onOpenFriends(); }}>{n.friend ? "Responder" : "Ver"}</button>
          <button type="button" className="nx-auth-icon-btn" style={{ width: 22, height: 22 }} onClick={() => setItems(p => p.filter(x => x.id !== n.id))} aria-label="Cerrar"><X size={12} /></button>
        </div>
      ))}
    </div>
  );
}

export function AmigosRailBadge() {
  const [count, setCount] = useState(0);
  const [fg, setFg] = useState("#ffffff");
  useEffect(() => {
    const onB = (e: Event) => { setCount(Number((e as CustomEvent<number>).detail ?? 0)); };
    const onC = () => setFg(computeSocialAccentFg()); onC();
    window.addEventListener("noxen-social-badge", onB); window.addEventListener("noxen-settings-updated", onC);
    return () => { window.removeEventListener("noxen-social-badge", onB); window.removeEventListener("noxen-settings-updated", onC); };
  }, []);
  if (count <= 0) return null;
  return <span className="nx-rail-badge" style={{ ["--nx-social-accent-fg" as string]: fg }}>{count > 9 ? "9+" : count}</span>;
}

function buildFingerprint(inst: PublishableInstance, contentItem: unknown, customIcon: string | undefined): string {
  const arr = Array.isArray(contentItem) ? contentItem as Record<string, unknown>[] : [];
  const mods = arr.map(m => `${String(m.fileName ?? "")}:${String(m.versionId ?? "")}:${String(m.enabled ?? true)}`).sort().join(",");
  return `${inst.name}|${inst.version}|${inst.loader}|${inst.icon_preset ?? ""}|${customIcon ? customIcon.length : 0}|${mods}`;
}

export function AutoShareSync({ instances }: { instances: PublishableInstance[] }) {
  const instRef = useRef<PublishableInstance[]>(instances);
  const signedRef = useRef(false);
  const runningRef = useRef(false);
  const pendingRef = useRef(false);
  const timerRef = useRef<number | null>(null);
  instRef.current = instances;

  useEffect(() => {
    let active = true; let unsub: (() => void) | null = null;
    const runSync = async () => {
      if (!active || !signedRef.current) return;
      if (runningRef.current) { pendingRef.current = true; return; }
      const list = instRef.current; if (list.length === 0) return;
      let contentMap: Record<string, unknown> = {}; let hashes: Record<string, string> = {};
      let sharedMap: Record<string, string> = {}; let optOut: string[] = [];
      try { contentMap = JSON.parse(localStorage.getItem("noxen-instance-content") || "{}"); } catch { contentMap = {}; }
      try { hashes = JSON.parse(localStorage.getItem("noxen-sync-hashes") || "{}"); } catch { hashes = {}; }
      try { sharedMap = JSON.parse(localStorage.getItem("noxen-shared-map") || "{}"); } catch { sharedMap = {}; }
      try { optOut = JSON.parse(localStorage.getItem("noxen-shared-optout") || "[]"); } catch { optOut = []; }
      const icons = loadCustomIcons(); const optSet = new Set(optOut);
      const dirty = list.filter(i => !optSet.has(i.id) && (hashes[i.id] !== buildFingerprint(i, contentMap[i.id], icons[i.id]) || !sharedMap[i.id]));
      if (dirty.length === 0) return;
      runningRef.current = true;
      try {
        const [gvis, pubs] = await Promise.all([socialGetShareSettings(), socialListMyShared()]);
        const cfKey = loadUiSettings().curseforgeApiKey || null; let changed = false;
        for (const inst of dirty) {
          if (!active || !signedRef.current) break;
          const match = pubs.find(x => x.id === sharedMap[inst.id]) ?? pubs.find(x => x.name.toLowerCase() === inst.name.toLowerCase() && x.mc_version === inst.version && x.loader === inst.loader);
          const vis = match ? (match.follows_global ? gvis : match.visibility) : gvis;
          const fg = match ? match.follows_global : true;
          try {
            const safeIco = await shrinkIconDataUrl(icons[inst.id]);
            const res = await socialPublishInstance({ instanceId: inst.id, visibility: vis, customIconDataUrl: safeIco, contentMetadata: contentMap[inst.id] ?? null, modpackMeta: null, apiKey: cfKey, existingSharedId: match?.id ?? null, followsGlobal: fg });
            sharedMap[inst.id] = res.item.id; hashes[inst.id] = buildFingerprint(inst, contentMap[inst.id], icons[inst.id]); changed = true;
          } catch { /* ignore transient or oversized */ }
        }
        try { localStorage.setItem("noxen-shared-map", JSON.stringify(sharedMap)); localStorage.setItem("noxen-sync-hashes", JSON.stringify(hashes)); } catch { /* ignore */ }
        if (changed) window.dispatchEvent(new CustomEvent("noxen-social-updated"));
      } catch { /* ignore offline */ }
      finally { runningRef.current = false; if (pendingRef.current) { pendingRef.current = false; void runSync(); } }
    };
    const schedule = (ms = 2500) => {
      if (!signedRef.current) return;
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => { timerRef.current = null; void runSync(); }, ms);
    };
    const syncAuth = (st: string, hasProf: boolean) => { signedRef.current = st === "authenticated" && hasProf; if (signedRef.current) schedule(1200); };
    void getNoxenAuthState().then(s => syncAuth(s.status, Boolean(s.profile))).catch(() => {});
    void subscribeNoxenAuth(s => syncAuth(s.status, Boolean(s.profile))).then(fn => { if (active) unsub = fn; else fn(); }).catch(() => {});
    const onTrig = () => schedule(2500);
    window.addEventListener("noxen-content-updated", onTrig); window.addEventListener("noxen-icons-updated", onTrig); window.addEventListener("noxen-auto-sync", onTrig);
    const tm = window.setInterval(() => { if (signedRef.current) void runSync(); }, 8000);
    return () => { active = false; if (unsub) unsub(); if (timerRef.current) window.clearTimeout(timerRef.current); window.clearInterval(tm); window.removeEventListener("noxen-content-updated", onTrig); window.removeEventListener("noxen-icons-updated", onTrig); window.removeEventListener("noxen-auto-sync", onTrig); };
  }, []);

  useEffect(() => { if (signedRef.current) window.dispatchEvent(new CustomEvent("noxen-auto-sync")); }, [instances]);
  return null;
}
