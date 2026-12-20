import { useState } from "react";
import type { SkinModel } from "./installerOptions";
interface SkinGreeterProps { skinUrl: string; skinModel: SkinModel; username: string; cosmicBg: boolean; badgeText?: string; }
const PARTICLES = [
  { top: "14%", left: "16%", size: 3, dur: "4.8s", delay: "0s" },
  { top: "24%", left: "82%", size: 2.5, dur: "5.6s", delay: "1.1s" },
  { top: "46%", left: "10%", size: 2, dur: "4.2s", delay: "0.6s" },
  { top: "62%", left: "88%", size: 3, dur: "6.0s", delay: "1.7s" },
  { top: "74%", left: "18%", size: 2.5, dur: "5.1s", delay: "0.4s" },
  { top: "34%", left: "74%", size: 2, dur: "4.6s", delay: "2.1s" }
];
export function SkinHeadThumb({ url, size = 32 }: { url: string; size?: number }) {
  return (
    <span className="relative inline-block shrink-0 overflow-hidden rounded-md bg-black/40" style={{ width: size, height: size }} aria-hidden="true">
      <span className="nx-skin-face absolute inset-0" style={{ backgroundImage: `url(${url})`, backgroundPosition: "14.2857% 14.2857%" }} />
      <span className="nx-skin-face absolute inset-0" style={{ backgroundImage: `url(${url})`, backgroundPosition: "71.4286% 14.2857%" }} />
    </span>
  );
}
export default function SkinGreeter({ skinUrl, username, cosmicBg, badgeText }: SkinGreeterProps) {
  const [imgFailed, setImgFailed] = useState(false);
  return (
    <aside className="relative flex w-[39%] shrink-0 flex-col items-center justify-center overflow-hidden border-r border-white/[0.06] bg-[#0b0b10]/75 px-4 py-6">
      {cosmicBg && (<>
        <div className="animate-cosmic-glow pointer-events-none absolute inset-0" style={{ background: "radial-gradient(ellipse 85% 65% at 50% 35%, rgba(var(--nx-accent-rgb), 0.30), transparent 72%)" }} />
        <div className="pointer-events-none absolute inset-0" style={{ background: "radial-gradient(ellipse 72% 58% at 85% 90%, rgba(13, 148, 136, 0.24), transparent 75%)" }} />
      </>)}
      {PARTICLES.map((p, idx) => (
        <span key={idx} className="nx-particle pointer-events-none absolute rounded-full bg-white/75" style={{ top: p.top, left: p.left, width: p.size, height: p.size, ["--dur" as string]: p.dur, ["--delay" as string]: p.delay }} />
      ))}
      <div className="relative flex h-[340px] w-full max-w-[262px] items-center justify-center">
        <div className="nx-orbit-ring pointer-events-none absolute h-[228px] w-[228px] rounded-full border border-dashed" style={{ borderColor: "rgba(var(--nx-accent-rgb), 0.32)" }} />
        <div className="nx-orbit-ring-inner pointer-events-none absolute h-[184px] w-[184px] rounded-full border" style={{ borderColor: "rgba(20, 184, 166, 0.22)" }} />
        <div className="pointer-events-none absolute bottom-10 h-14 w-36 rounded-full blur-2xl" style={{ background: "rgba(var(--nx-accent-rgb), 0.28)" }} />
        {imgFailed ? (
          <SkinHeadThumb url={skinUrl} size={96} />
        ) : (
          <img src="/hero.png" alt="Noxen" draggable={false} onError={() => setImgFailed(true)} className="relative z-10 max-h-[300px] max-w-[250px] select-none object-contain" style={{ filter: "drop-shadow(0 18px 28px rgba(0,0,0,0.68)) drop-shadow(0 0 24px rgba(var(--nx-accent-rgb), 0.26))" }} />
        )}
      </div>
      <div className="relative z-10 mt-2 flex flex-col items-center gap-1.5">
        <span className="inline-flex items-center gap-2 rounded-full border border-white/[0.1] bg-[#121218]/90 px-3 py-1.5 text-[12px] font-semibold tracking-tight text-zinc-100 shadow-[0_8px_24px_rgba(0,0,0,0.45)]">
          <SkinHeadThumb url={skinUrl} size={18} />
          <span>{username.trim() || "Player"}</span>
        </span>
        {badgeText && <span className="text-[11px] font-medium text-zinc-400">{badgeText}</span>}
      </div>
    </aside>
  );
}
