import { useEffect, useId, useState } from "react";
import { type AppIconStyle, loadUiSettings } from "./settingsStore";

interface NoxenLogoProps {
  size?: number;
  variant?: "badge" | "mark";
  className?: string;
  title?: string;
  animated?: boolean;
  iconStyle?: AppIconStyle;
}

export default function NoxenLogo({
  size = 28,
  className = "",
  title = "NOXEN",
  iconStyle
}: NoxenLogoProps) {
  const uid = useId().replace(/:/g, "");
  const gradId = `nx-app-icon-grad-${uid}`;
  const [storedStyle, setStoredStyle] = useState<AppIconStyle>(() => loadUiSettings().appIconStyle ?? "gradient");

  useEffect(() => {
    const sync = () => setStoredStyle(loadUiSettings().appIconStyle ?? "gradient");
    window.addEventListener("noxen-icon-style-updated", sync);
    window.addEventListener("noxen-settings-updated", sync);
    return () => {
      window.removeEventListener("noxen-icon-style-updated", sync);
      window.removeEventListener("noxen-settings-updated", sync);
    };
  }, []);

  const activeStyle = iconStyle ?? storedStyle;

  return (
    <svg width={size} height={size} viewBox="0 0 100 100" fill="none" xmlns="http://www.w3.org/2000/svg" className={`nx-logo-svg ${className}`} role="img" aria-label={title}>
      <title>{title}</title>
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="100" y2="100" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#5b21b6" />
          <stop offset="50%" stopColor="#7c3aed" />
          <stop offset="100%" stopColor="#38bdf8" />
        </linearGradient>
      </defs>
      {activeStyle === "obsidian" ? (
        <>
          <rect x="4" y="4" width="92" height="92" rx="22" fill="#0c0c14" stroke="rgba(196, 181, 253, 0.22)" strokeWidth="1.5" />
          <polyline points="33,77 33,23 67,77 67,23" fill="none" stroke={`url(#${gradId})`} strokeWidth="10.5" strokeLinejoin="bevel" strokeLinecap="butt" />
        </>
      ) : activeStyle === "light" ? (
        <>
          <rect x="4" y="4" width="92" height="92" rx="22" fill="#f4f6fb" stroke="rgba(15, 23, 42, 0.16)" strokeWidth="1.5" />
          <polyline points="33,77 33,23 67,77 67,23" fill="none" stroke={`url(#${gradId})`} strokeWidth="10.5" strokeLinejoin="bevel" strokeLinecap="butt" />
        </>
      ) : (
        <>
          <rect x="4" y="4" width="92" height="92" rx="22" fill={`url(#${gradId})`} />
          <polyline points="33,77 33,23 67,77 67,23" fill="none" stroke="#ffffff" strokeWidth="10.5" strokeLinejoin="bevel" strokeLinecap="butt" />
        </>
      )}
    </svg>
  );
}
