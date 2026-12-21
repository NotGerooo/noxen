export type AppIconStyle = "gradient" | "obsidian" | "light";
export function loadUiSettings(): { appIconStyle?: AppIconStyle } { return { appIconStyle: "gradient" }; }
