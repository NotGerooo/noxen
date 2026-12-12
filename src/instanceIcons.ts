export interface IconPreset {
  id: string;
  label: string;
  bg: string;
  fg: string;
  short: string;
}

export const INSTANCE_ICON_PRESETS: IconPreset[] = [
  { id: "oak", label: "Madera", bg: "linear-gradient(145deg, #5b4636, #322419)", fg: "#e5c097", short: "M" },
  { id: "grass", label: "Césped", bg: "linear-gradient(145deg, #3c6e47, #1f3d26)", fg: "#a8e6b4", short: "C" },
  { id: "amethyst", label: "Amatista", bg: "linear-gradient(145deg, #5d3fa3, #291b4d)", fg: "#d8c4ff", short: "A" },
  { id: "diamond", label: "Diamante", bg: "linear-gradient(145deg, #226d7a, #123842)", fg: "#99f6ff", short: "D" },
  { id: "nether", label: "Nether", bg: "linear-gradient(145deg, #7a2d2d, #3b1414)", fg: "#fca5a5", short: "N" },
  { id: "gold", label: "Oro", bg: "linear-gradient(145deg, #7a5c1e, #3b2b0c)", fg: "#fde047", short: "O" }
];

const CUSTOM_ICONS_KEY = "noxen-instance-custom-icons-v1";

export function loadCustomIcons(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(CUSTOM_ICONS_KEY) || "{}");
  } catch {
    return {};
  }
}

export function getInstanceCustomIcon(instanceId: string): string | null {
  const map = loadCustomIcons();
  return map[instanceId] ?? null;
}

export function saveInstanceCustomIcon(instanceId: string, dataUrl: string | null): void {
  const map = loadCustomIcons();
  if (dataUrl) {
    map[instanceId] = dataUrl;
  } else {
    delete map[instanceId];
  }
  localStorage.setItem(CUSTOM_ICONS_KEY, JSON.stringify(map));
  window.dispatchEvent(new CustomEvent("noxen-icons-updated"));
}

export function getPresetMeta(presetId?: string): IconPreset {
  return (
    INSTANCE_ICON_PRESETS.find(p => p.id === presetId) ?? INSTANCE_ICON_PRESETS[0]
  );
}

export function resizeImageToDataUrl(file: File, maxSize = 128): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("No se pudo leer la imagen"));
    reader.onload = () => {
      const img = new window.Image();
      img.onerror = () => reject(new Error("Archivo de imagen inválido"));
      img.onload = () => {
        const canvas = document.createElement("canvas");
        canvas.width = maxSize;
        canvas.height = maxSize;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        const scale = Math.max(maxSize / img.width, maxSize / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        const x = (maxSize - w) / 2;
        const y = (maxSize - h) / 2;
        ctx.drawImage(img, x, y, w, h);
        resolve(canvas.toDataURL("image/png", 0.92));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}