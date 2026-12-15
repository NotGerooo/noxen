import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import {
  AlertTriangle,
  Check,
  Keyboard,
  Layers,
  Mouse,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X
} from "lucide-react";
import type { InstanceItem } from "./InstanceSettingsModal";

interface KeybindEntry {
  key_id: string;
  code: string;
  modifier?: string | null;
}

interface InstanceKeybindsPayload {
  options_exists: boolean;
  entries: KeybindEntry[];
}

interface ActionDef {
  keyId: string;
  label: string;
  category: "Movimiento" | "Combate" | "Inventario" | "Interfaz" | "Multijugador" | "Mods";
  defaultCode: string;
}

interface KeyDef {
  code: string;
  label: string;
  width?: number;
}

interface ComboPreset {
  id: string;
  name: string;
  description: string;
  custom?: boolean;
  bindings: Record<string, { code: string; modifier?: string | null }>;
}

const COMBO_STORAGE_KEY = "noxen-keybind-combos-v1";

const VANILLA_ACTIONS: ActionDef[] = [
  { keyId: "key.forward", label: "Avanzar", category: "Movimiento", defaultCode: "key.keyboard.w" },
  { keyId: "key.back", label: "Retroceder", category: "Movimiento", defaultCode: "key.keyboard.s" },
  { keyId: "key.left", label: "Izquierda", category: "Movimiento", defaultCode: "key.keyboard.a" },
  { keyId: "key.right", label: "Derecha", category: "Movimiento", defaultCode: "key.keyboard.d" },
  { keyId: "key.jump", label: "Saltar", category: "Movimiento", defaultCode: "key.keyboard.space" },
  { keyId: "key.sneak", label: "Agacharse", category: "Movimiento", defaultCode: "key.keyboard.left.shift" },
  { keyId: "key.sprint", label: "Correr", category: "Movimiento", defaultCode: "key.keyboard.left.control" },
  { keyId: "key.attack", label: "Atacar / Destruir", category: "Combate", defaultCode: "key.mouse.left" },
  { keyId: "key.use", label: "Usar / Colocar", category: "Combate", defaultCode: "key.mouse.right" },
  { keyId: "key.pickItem", label: "Elegir bloque", category: "Combate", defaultCode: "key.mouse.middle" },
  { keyId: "key.drop", label: "Soltar objeto", category: "Inventario", defaultCode: "key.keyboard.q" },
  { keyId: "key.swapOffhand", label: "Cambiar mano", category: "Inventario", defaultCode: "key.keyboard.f" },
  { keyId: "key.inventory", label: "Inventario", category: "Inventario", defaultCode: "key.keyboard.e" },
  { keyId: "key.hotbar.1", label: "Slot 1", category: "Inventario", defaultCode: "key.keyboard.1" },
  { keyId: "key.hotbar.2", label: "Slot 2", category: "Inventario", defaultCode: "key.keyboard.2" },
  { keyId: "key.hotbar.3", label: "Slot 3", category: "Inventario", defaultCode: "key.keyboard.3" },
  { keyId: "key.hotbar.4", label: "Slot 4", category: "Inventario", defaultCode: "key.keyboard.4" },
  { keyId: "key.hotbar.5", label: "Slot 5", category: "Inventario", defaultCode: "key.keyboard.5" },
  { keyId: "key.hotbar.6", label: "Slot 6", category: "Inventario", defaultCode: "key.keyboard.6" },
  { keyId: "key.hotbar.7", label: "Slot 7", category: "Inventario", defaultCode: "key.keyboard.7" },
  { keyId: "key.hotbar.8", label: "Slot 8", category: "Inventario", defaultCode: "key.keyboard.8" },
  { keyId: "key.hotbar.9", label: "Slot 9", category: "Inventario", defaultCode: "key.keyboard.9" },
  { keyId: "key.togglePerspective", label: "Perspectiva", category: "Interfaz", defaultCode: "key.keyboard.f5" },
  { keyId: "key.screenshot", label: "Captura", category: "Interfaz", defaultCode: "key.keyboard.f2" },
  { keyId: "key.fullscreen", label: "Pantalla completa", category: "Interfaz", defaultCode: "key.keyboard.f11" },
  { keyId: "key.advancements", label: "Progresos", category: "Interfaz", defaultCode: "key.keyboard.l" },
  { keyId: "key.smoothCamera", label: "Cámara suave", category: "Interfaz", defaultCode: "key.keyboard.unknown" },
  { keyId: "key.saveToolbarActivator", label: "Guardar barra", category: "Interfaz", defaultCode: "key.keyboard.c" },
  { keyId: "key.loadToolbarActivator", label: "Cargar barra", category: "Interfaz", defaultCode: "key.keyboard.x" },
  { keyId: "key.chat", label: "Abrir chat", category: "Multijugador", defaultCode: "key.keyboard.t" },
  { keyId: "key.command", label: "Comando /", category: "Multijugador", defaultCode: "key.keyboard.slash" },
  { keyId: "key.playerlist", label: "Jugadores", category: "Multijugador", defaultCode: "key.keyboard.tab" },
  { keyId: "key.socialInteractions", label: "Social", category: "Multijugador", defaultCode: "key.keyboard.p" }
];

const KEYBOARD_ROWS: KeyDef[][] = [
  [
    { code: "key.keyboard.escape", label: "Esc", width: 1.15 },
    { code: "key.keyboard.f1", label: "F1" },
    { code: "key.keyboard.f2", label: "F2" },
    { code: "key.keyboard.f3", label: "F3" },
    { code: "key.keyboard.f4", label: "F4" },
    { code: "key.keyboard.f5", label: "F5" },
    { code: "key.keyboard.f6", label: "F6" },
    { code: "key.keyboard.f7", label: "F7" },
    { code: "key.keyboard.f8", label: "F8" },
    { code: "key.keyboard.f9", label: "F9" },
    { code: "key.keyboard.f10", label: "F10" },
    { code: "key.keyboard.f11", label: "F11" },
    { code: "key.keyboard.f12", label: "F12", width: 1.15 }
  ],
  [
    { code: "key.keyboard.grave.accent", label: "`" },
    { code: "key.keyboard.1", label: "1" },
    { code: "key.keyboard.2", label: "2" },
    { code: "key.keyboard.3", label: "3" },
    { code: "key.keyboard.4", label: "4" },
    { code: "key.keyboard.5", label: "5" },
    { code: "key.keyboard.6", label: "6" },
    { code: "key.keyboard.7", label: "7" },
    { code: "key.keyboard.8", label: "8" },
    { code: "key.keyboard.9", label: "9" },
    { code: "key.keyboard.0", label: "0" },
    { code: "key.keyboard.minus", label: "-" },
    { code: "key.keyboard.equal", label: "=" },
    { code: "key.keyboard.backspace", label: "Back", width: 1.8 }
  ],
  [
    { code: "key.keyboard.tab", label: "Tab", width: 1.45 },
    { code: "key.keyboard.q", label: "Q" },
    { code: "key.keyboard.w", label: "W" },
    { code: "key.keyboard.e", label: "E" },
    { code: "key.keyboard.r", label: "R" },
    { code: "key.keyboard.t", label: "T" },
    { code: "key.keyboard.y", label: "Y" },
    { code: "key.keyboard.u", label: "U" },
    { code: "key.keyboard.i", label: "I" },
    { code: "key.keyboard.o", label: "O" },
    { code: "key.keyboard.p", label: "P" },
    { code: "key.keyboard.left.bracket", label: "[" },
    { code: "key.keyboard.right.bracket", label: "]" },
    { code: "key.keyboard.backslash", label: "\\", width: 1.35 }
  ],
  [
    { code: "key.keyboard.caps.lock", label: "Caps", width: 1.7 },
    { code: "key.keyboard.a", label: "A" },
    { code: "key.keyboard.s", label: "S" },
    { code: "key.keyboard.d", label: "D" },
    { code: "key.keyboard.f", label: "F" },
    { code: "key.keyboard.g", label: "G" },
    { code: "key.keyboard.h", label: "H" },
    { code: "key.keyboard.j", label: "J" },
    { code: "key.keyboard.k", label: "K" },
    { code: "key.keyboard.l", label: "L" },
    { code: "key.keyboard.semicolon", label: ";" },
    { code: "key.keyboard.apostrophe", label: "\u0027" },
    { code: "key.keyboard.enter", label: "Enter", width: 2.1 }
  ],
  [
    { code: "key.keyboard.left.shift", label: "Shift", width: 2.1 },
    { code: "key.keyboard.z", label: "Z" },
    { code: "key.keyboard.x", label: "X" },
    { code: "key.keyboard.c", label: "C" },
    { code: "key.keyboard.v", label: "V" },
    { code: "key.keyboard.b", label: "B" },
    { code: "key.keyboard.n", label: "N" },
    { code: "key.keyboard.m", label: "M" },
    { code: "key.keyboard.comma", label: "," },
    { code: "key.keyboard.period", label: "." },
    { code: "key.keyboard.slash", label: "/" },
    { code: "key.keyboard.right.shift", label: "R-Shift", width: 2.3 }
  ],
  [
    { code: "key.keyboard.left.control", label: "Ctrl", width: 1.35 },
    { code: "key.keyboard.left.alt", label: "Alt", width: 1.35 },
    { code: "key.keyboard.space", label: "Espacio", width: 5.4 },
    { code: "key.keyboard.right.alt", label: "R-Alt", width: 1.25 },
    { code: "key.keyboard.right.control", label: "R-Ctrl", width: 1.35 },
    { code: "key.keyboard.left", label: "←" },
    { code: "key.keyboard.up", label: "↑" },
    { code: "key.keyboard.down", label: "↓" },
    { code: "key.keyboard.right", label: "→" }
  ]
];

const MOUSE_KEYS: KeyDef[] = [
  { code: "key.mouse.left", label: "Clic Izq" },
  { code: "key.mouse.right", label: "Clic Der" },
  { code: "key.mouse.middle", label: "Clic Medio" },
  { code: "key.mouse.4", label: "Botón 4" },
  { code: "key.mouse.5", label: "Botón 5" }
];

const DOM_CODE_TO_MC: Record<string, string> = {
  Escape: "key.keyboard.escape",
  Backquote: "key.keyboard.grave.accent",
  Minus: "key.keyboard.minus",
  Equal: "key.keyboard.equal",
  Backspace: "key.keyboard.backspace",
  Tab: "key.keyboard.tab",
  BracketLeft: "key.keyboard.left.bracket",
  BracketRight: "key.keyboard.right.bracket",
  Backslash: "key.keyboard.backslash",
  CapsLock: "key.keyboard.caps.lock",
  Semicolon: "key.keyboard.semicolon",
  Quote: "key.keyboard.apostrophe",
  Enter: "key.keyboard.enter",
  ShiftLeft: "key.keyboard.left.shift",
  ShiftRight: "key.keyboard.right.shift",
  ControlLeft: "key.keyboard.left.control",
  ControlRight: "key.keyboard.right.control",
  AltLeft: "key.keyboard.left.alt",
  AltRight: "key.keyboard.right.alt",
  Space: "key.keyboard.space",
  Comma: "key.keyboard.comma",
  Period: "key.keyboard.period",
  Slash: "key.keyboard.slash",
  ArrowUp: "key.keyboard.up",
  ArrowDown: "key.keyboard.down",
  ArrowLeft: "key.keyboard.left",
  ArrowRight: "key.keyboard.right"
};

for (let i = 65; i <= 90; i++) {
  const ch = String.fromCharCode(i).toLowerCase();
  DOM_CODE_TO_MC[`Key${ch.toUpperCase()}`] = `key.keyboard.${ch}`;
}
for (let i = 0; i <= 9; i++) {
  DOM_CODE_TO_MC[`Digit${i}`] = `key.keyboard.${i}`;
}
for (let i = 1; i <= 12; i++) {
  DOM_CODE_TO_MC[`F${i}`] = `key.keyboard.f${i}`;
}

const MC_TO_LWJGL2: Record<string, string> = {
  "key.keyboard.unknown": "0",
  "key.keyboard.escape": "1",
  "key.keyboard.1": "2", "key.keyboard.2": "3", "key.keyboard.3": "4", "key.keyboard.4": "5",
  "key.keyboard.5": "6", "key.keyboard.6": "7", "key.keyboard.7": "8", "key.keyboard.8": "9",
  "key.keyboard.9": "10", "key.keyboard.0": "11",
  "key.keyboard.minus": "12", "key.keyboard.equal": "13", "key.keyboard.backspace": "14",
  "key.keyboard.tab": "15",
  "key.keyboard.q": "16", "key.keyboard.w": "17", "key.keyboard.e": "18", "key.keyboard.r": "19",
  "key.keyboard.t": "20", "key.keyboard.y": "21", "key.keyboard.u": "22", "key.keyboard.i": "23",
  "key.keyboard.o": "24", "key.keyboard.p": "25",
  "key.keyboard.left.bracket": "26", "key.keyboard.right.bracket": "27", "key.keyboard.enter": "28",
  "key.keyboard.left.control": "29",
  "key.keyboard.a": "30", "key.keyboard.s": "31", "key.keyboard.d": "32", "key.keyboard.f": "33",
  "key.keyboard.g": "34", "key.keyboard.h": "35", "key.keyboard.j": "36", "key.keyboard.k": "37",
  "key.keyboard.l": "38", "key.keyboard.semicolon": "39", "key.keyboard.apostrophe": "40",
  "key.keyboard.grave.accent": "41", "key.keyboard.left.shift": "42", "key.keyboard.backslash": "43",
  "key.keyboard.z": "44", "key.keyboard.x": "45", "key.keyboard.c": "46", "key.keyboard.v": "47",
  "key.keyboard.b": "48", "key.keyboard.n": "49", "key.keyboard.m": "50",
  "key.keyboard.comma": "51", "key.keyboard.period": "52", "key.keyboard.slash": "53",
  "key.keyboard.right.shift": "54", "key.keyboard.left.alt": "56", "key.keyboard.space": "57",
  "key.keyboard.caps.lock": "58",
  "key.keyboard.f1": "59", "key.keyboard.f2": "60", "key.keyboard.f3": "61", "key.keyboard.f4": "62",
  "key.keyboard.f5": "63", "key.keyboard.f6": "64", "key.keyboard.f7": "65", "key.keyboard.f8": "66",
  "key.keyboard.f9": "67", "key.keyboard.f10": "68", "key.keyboard.f11": "87", "key.keyboard.f12": "88",
  "key.keyboard.right.control": "157", "key.keyboard.right.alt": "184",
  "key.keyboard.up": "200", "key.keyboard.left": "203", "key.keyboard.right": "205", "key.keyboard.down": "208",
  "key.mouse.left": "-100", "key.mouse.right": "-99", "key.mouse.middle": "-98",
  "key.mouse.4": "-97", "key.mouse.5": "-96"
};

const LWJGL2_TO_MC: Record<string, string> = Object.fromEntries(
  Object.entries(MC_TO_LWJGL2).map(([mc, num]) => [num, mc])
);

const BUILTIN_PRESETS: ComboPreset[] = [
  {
    id: "preset-default",
    name: "Estándar Minecraft",
    description: "Distribución clásica WASD, Espacio, Shift izquierdo y teclas F.",
    bindings: Object.fromEntries(VANILLA_ACTIONS.map(a => [a.keyId, { code: a.defaultCode, modifier: null }]))
  },
  {
    id: "preset-pvp",
    name: "PvP / Competitivo",
    description: "Sprint en R, soltar en G, cambiar mano en V, perspectiva en F y slots 8-9 en C/X.",
    bindings: {
      "key.sprint": { code: "key.keyboard.r", modifier: null },
      "key.drop": { code: "key.keyboard.g", modifier: null },
      "key.swapOffhand": { code: "key.keyboard.v", modifier: null },
      "key.togglePerspective": { code: "key.keyboard.f", modifier: null },
      "key.hotbar.8": { code: "key.keyboard.c", modifier: null },
      "key.hotbar.9": { code: "key.keyboard.x", modifier: null }
    }
  },
  {
    id: "preset-builder",
    name: "Construcción y Creativo",
    description: "Cámara cinemática en Z, barras guardadas en C/X y pick-block en clic medio.",
    bindings: {
      "key.smoothCamera": { code: "key.keyboard.z", modifier: null },
      "key.saveToolbarActivator": { code: "key.keyboard.c", modifier: null },
      "key.loadToolbarActivator": { code: "key.keyboard.x", modifier: null },
      "key.pickItem": { code: "key.mouse.middle", modifier: null }
    }
  },
  {
    id: "preset-lefthand",
    name: "Mano Izquierda (IJKL)",
    description: "Movimiento en I/J/K/L, inventario en U, soltar en O y agacharse en Shift derecho.",
    bindings: {
      "key.forward": { code: "key.keyboard.i", modifier: null },
      "key.left": { code: "key.keyboard.j", modifier: null },
      "key.back": { code: "key.keyboard.k", modifier: null },
      "key.right": { code: "key.keyboard.l", modifier: null },
      "key.inventory": { code: "key.keyboard.u", modifier: null },
      "key.drop": { code: "key.keyboard.o", modifier: null },
      "key.sneak": { code: "key.keyboard.right.shift", modifier: null },
      "key.sprint": { code: "key.keyboard.right.control", modifier: null }
    }
  }
];

function isLegacyVersion(version: string): boolean {
  const m = version.match(/^1\\.(\\d+)/);
  if (!m) return false;
  return Number(m[1]) <= 12;
}

function normalizeIncomingCode(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "key.keyboard.unknown";
  if (LWJGL2_TO_MC[trimmed]) return LWJGL2_TO_MC[trimmed];
  return trimmed;
}

function serializeOutgoingCode(canonical: string, legacy: boolean): string {
  if (!legacy) return canonical;
  return MC_TO_LWJGL2[canonical] ?? canonical;
}

function formatKeyLabel(code: string, modifier?: string | null): string {
  if (!code || code === "key.keyboard.unknown") return "Sin asignar";
  const foundKey = [...KEYBOARD_ROWS.flat(), ...MOUSE_KEYS].find(k => k.code === code);
  const base = foundKey
    ? foundKey.label
    : code.replace(/^key\\.keyboard\\./, "").replace(/^key\\.mouse\\./, "Ratón ").replace(/\\./g, " ").toUpperCase();
  if (!modifier) return base;
  const modLabel = modifier === "CONTROL" ? "Ctrl" : modifier === "SHIFT" ? "Shift" : modifier === "ALT" ? "Alt" : modifier;
  return `${modLabel} + ${base}`;
}

function humanizeModKeyId(keyId: string): string {
  const clean = keyId.replace(/^key\\./, "");
  const parts = clean.split(/[._-]+/).filter(Boolean);
  return parts
    .map(p => p.charAt(0).toUpperCase() + p.slice(1))
    .join(" ");
}

function loadSavedCombos(): ComboPreset[] {
  try {
    const raw = JSON.parse(localStorage.getItem(COMBO_STORAGE_KEY) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export default function KeybindsPanel({
  instance,
  onToast
}: {
  instance: InstanceItem;
  onToast?: (msg: string) => void;
}) {
  const legacyMode = useMemo(() => isLegacyVersion(instance.version), [instance.version]);
  const [subTab, setSubTab] = useState<"keyboard" | "combos">("keyboard");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [optionsExists, setOptionsExists] = useState(false);
  const [bindings, setBindings] = useState<Record<string, { code: string; modifier: string | null }>>({});
  const [selectedKeyCode, setSelectedKeyCode] = useState<string>("key.keyboard.w");
  const [listeningKeyId, setListeningKeyId] = useState<string | null>(null);
  const [actionQuery, setActionQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("Todas");
  const [assignQuery, setAssignQuery] = useState("");

  const [comboTargetKeyId, setComboTargetKeyId] = useState<string>("key.togglePerspective");
  const [comboMod, setComboMod] = useState<"CONTROL" | "SHIFT" | "ALT">("CONTROL");
  const [comboKeyCode, setComboKeyCode] = useState<string>("key.keyboard.r");
  const [customCombos, setCustomCombos] = useState<ComboPreset[]>(() => loadSavedCombos());
  const [newComboName, setNewComboName] = useState("");

  const loadKeybinds = async () => {
    setLoading(true);
    try {
      const res = await invoke<InstanceKeybindsPayload>("read_instance_keybinds", {
        instanceId: instance.id
      });
      setOptionsExists(res.options_exists);
      const next: Record<string, { code: string; modifier: string | null }> = {};
      VANILLA_ACTIONS.forEach(a => {
        next[a.keyId] = { code: a.defaultCode, modifier: null };
      });
      res.entries.forEach(e => {
        next[e.key_id] = {
          code: normalizeIncomingCode(e.code),
          modifier: e.modifier || null
        };
      });
      setBindings(next);
    } catch (err) {
      onToast?.(`Error cargando keybinds: ${String(err)}`);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setListeningKeyId(null);
    void loadKeybinds();
  }, [instance.id]);

  const persistBindings = async (nextMap: Record<string, { code: string; modifier: string | null }>, toastMsg?: string) => {
    setBindings(nextMap);
    setSaving(true);
    try {
      const entries: KeybindEntry[] = Object.entries(nextMap).map(([key_id, val]) => ({
        key_id,
        code: serializeOutgoingCode(val.code, legacyMode),
        modifier: val.modifier
      }));
      await invoke("save_instance_keybinds", { instanceId: instance.id, entries });
      setOptionsExists(true);
      if (toastMsg) onToast?.(toastMsg);
    } catch (err) {
      onToast?.(`No se pudo guardar options.txt: ${String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  const allActions: ActionDef[] = useMemo(() => {
    const known = new Set(VANILLA_ACTIONS.map(a => a.keyId));
    const modded: ActionDef[] = Object.keys(bindings)
      .filter(id => !known.has(id))
      .sort()
      .map(id => ({
        keyId: id,
        label: humanizeModKeyId(id),
        category: "Mods",
        defaultCode: "key.keyboard.unknown"
      }));
    return [...VANILLA_ACTIONS, ...modded];
  }, [bindings]);

  const actionsByKeyCode = useMemo(() => {
    const map: Record<string, { action: ActionDef; modifier: string | null }[]> = {};
    allActions.forEach(a => {
      const b = bindings[a.keyId];
      const code = b?.code ?? a.defaultCode;
      if (!code || code === "key.keyboard.unknown") return;
      if (!map[code]) map[code] = [];
      map[code].push({ action: a, modifier: b?.modifier ?? null });
    });
    return map;
  }, [allActions, bindings]);

  const conflictCount = useMemo(() => {
    const comboBuckets: Record<string, number> = {};
    allActions.forEach(a => {
      const b = bindings[a.keyId];
      const code = b?.code ?? a.defaultCode;
      if (!code || code === "key.keyboard.unknown") return;
      const sig = `${b?.modifier ?? ""}:${code}`;
      comboBuckets[sig] = (comboBuckets[sig] ?? 0) + 1;
    });
    return Object.values(comboBuckets).filter(c => c > 1).length;
  }, [allActions, bindings]);

  useEffect(() => {
    if (!listeningKeyId) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === "Escape") {
        setListeningKeyId(null);
        return;
      }
      const mapped = DOM_CODE_TO_MC[e.code];
      if (!mapped) return;
      const next = {
        ...bindings,
        [listeningKeyId]: { code: mapped, modifier: null }
      };
      setSelectedKeyCode(mapped);
      setListeningKeyId(null);
      void persistBindings(next, `Tecla actualizada a ${formatKeyLabel(mapped)}`);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [listeningKeyId, bindings]);

  const assignKeyToAction = (keyId: string, code: string, modifier: string | null = null) => {
    const next = {
      ...bindings,
      [keyId]: { code, modifier }
    };
    const act = allActions.find(a => a.keyId === keyId);
    void persistBindings(next, `${act?.label ?? keyId}: ${formatKeyLabel(code, modifier)}`);
  };

  const resetAllDefaults = () => {
    const next: Record<string, { code: string; modifier: string | null }> = {};
    allActions.forEach(a => {
      next[a.keyId] = { code: a.defaultCode, modifier: null };
    });
    void persistBindings(next, "Keybinds restablecidos a predeterminados en options.txt");
  };

  const applyPreset = (preset: ComboPreset) => {
    const next = { ...bindings };
    Object.entries(preset.bindings).forEach(([kId, val]) => {
      next[kId] = { code: val.code, modifier: val.modifier ?? null };
    });
    void persistBindings(next, `Combinación "${preset.name}" aplicada a options.txt`);
  };

  const saveCurrentAsCombo = () => {
    const clean = newComboName.trim();
    if (!clean) {
      onToast?.("Escribe un nombre para guardar la combinación");
      return;
    }
    const created: ComboPreset = {
      id: `custom-${Date.now()}`,
      name: clean,
      description: `Perfil guardado desde ${instance.name} (${Object.keys(bindings).length} teclas)`,
      custom: true,
      bindings: { ...bindings }
    };
    const nextList = [created, ...customCombos];
    setCustomCombos(nextList);
    localStorage.setItem(COMBO_STORAGE_KEY, JSON.stringify(nextList));
    setNewComboName("");
    onToast?.(`Combinación "${clean}" guardada`);
  };

  const deleteCustomCombo = (id: string) => {
    const nextList = customCombos.filter(c => c.id !== id);
    setCustomCombos(nextList);
    localStorage.setItem(COMBO_STORAGE_KEY, JSON.stringify(nextList));
  };

  const activeModifiersList = useMemo(() => {
    return allActions
      .filter(a => !!bindings[a.keyId]?.modifier)
      .map(a => ({
        action: a,
        code: bindings[a.keyId].code,
        modifier: bindings[a.keyId].modifier!
      }));
  }, [allActions, bindings]);

  const selectedKeyBindings = actionsByKeyCode[selectedKeyCode] ?? [];

  const filteredActions = useMemo(() => {
    const q = actionQuery.trim().toLowerCase();
    return allActions.filter(a => {
      if (categoryFilter !== "Todas" && a.category !== categoryFilter) return false;
      if (!q) return true;
      const cur = bindings[a.keyId];
      const keyName = formatKeyLabel(cur?.code ?? a.defaultCode, cur?.modifier).toLowerCase();
      return a.label.toLowerCase().includes(q) || a.keyId.toLowerCase().includes(q) || keyName.includes(q);
    });
  }, [allActions, actionQuery, categoryFilter, bindings]);

  const assignableActions = useMemo(() => {
    const q = assignQuery.trim().toLowerCase();
    return allActions.filter(a => !q || a.label.toLowerCase().includes(q) || a.keyId.toLowerCase().includes(q));
  }, [allActions, assignQuery]);

  const handleVirtualKeyClick = (code: string) => {
    if (listeningKeyId) {
      const targetId = listeningKeyId;
      setListeningKeyId(null);
      setSelectedKeyCode(code);
      assignKeyToAction(targetId, code, null);
      return;
    }
    if (subTab === "combos") {
      setComboKeyCode(code);
    }
    setSelectedKeyCode(code);
  };

  if (loading) {
    return (
      <div className="nx-empty-library">
        <p>Leyendo controles desde options.txt...</p>
      </div>
    );
  }

  return (
    <div className="sk-kb-wrap">
      <div className="sk-kb-topbar">
        <div className="sk-kb-subtabs">
          <button
            type="button"
            className={`sk-subpill ${subTab === "keyboard" ? "active" : ""}`}
            onClick={() => setSubTab("keyboard")}
          >
            <Keyboard size={13} />
            <span>Teclado dinámico</span>
          </button>
          <button
            type="button"
            className={`sk-subpill ${subTab === "combos" ? "active" : ""}`}
            onClick={() => setSubTab("combos")}
          >
            <Layers size={13} />
            <span>Combinaciones</span>
          </button>
        </div>

        <div className="sk-kb-meta-actions">
          <span className={`sk-kb-status-pill ${optionsExists ? "synced" : "pending"}`}>
            {saving
              ? "Guardando..."
              : optionsExists
              ? "Sincronizado con options.txt"
              : "Se creará options.txt al editar"}
          </span>
          {conflictCount > 0 && (
            <span className="sk-kb-conflict-pill">
              <AlertTriangle size={12} /> {conflictCount} conflicto(s)
            </span>
          )}
          <button type="button" className="sk-btn-secondary" onClick={() => void loadKeybinds()}>
            <RefreshCw size={13} /> Recargar
          </button>
          <button type="button" className="sk-btn-secondary" onClick={resetAllDefaults}>
            <RotateCcw size={13} /> Predeterminados
          </button>
        </div>
      </div>

      {listeningKeyId && (
        <div className="sk-kb-listen-banner">
          <span>
            Presiona cualquier tecla física o haz clic en el teclado dinámico para asignar:{" "}
            <strong>{allActions.find(a => a.keyId === listeningKeyId)?.label ?? listeningKeyId}</strong>
          </span>
          <div className="sk-inline-controls">
            <button
              type="button"
              className="sk-btn-secondary"
              onClick={() => {
                const id = listeningKeyId;
                setListeningKeyId(null);
                assignKeyToAction(id, "key.keyboard.unknown", null);
              }}
            >
              Dejar sin asignar
            </button>
            <button type="button" className="sk-btn-secondary" onClick={() => setListeningKeyId(null)}>
              <X size={13} /> Cancelar (Esc)
            </button>
          </div>
        </div>
      )}

      <div className="sk-kb-board-card">
        <div className="sk-kb-board">
          {KEYBOARD_ROWS.map((row, rIdx) => (
            <div key={rIdx} className="sk-kb-row">
              {row.map(keyDef => {
                const assigned = actionsByKeyCode[keyDef.code] ?? [];
                const isSelected = subTab === "combos"
                  ? comboKeyCode === keyDef.code
                  : selectedKeyCode === keyDef.code;
                const isComboMod =
                  subTab === "combos" &&
                  ((comboMod === "CONTROL" && (keyDef.code === "key.keyboard.left.control" || keyDef.code === "key.keyboard.right.control")) ||
                    (comboMod === "SHIFT" && (keyDef.code === "key.keyboard.left.shift" || keyDef.code === "key.keyboard.right.shift")) ||
                    (comboMod === "ALT" && (keyDef.code === "key.keyboard.left.alt" || keyDef.code === "key.keyboard.right.alt")));
                const hasConflict =
                  assigned.filter(x => !x.modifier).length > 1 ||
                  assigned.some((x, idx, arr) =>
                    arr.findIndex(y => (y.modifier ?? "") === (x.modifier ?? "")) !== idx
                  );
                const primaryLabel = assigned[0]?.action.label ?? "";
                return (
                  <button
                    key={keyDef.code}
                    type="button"
                    className={`sk-kb-key ${assigned.length > 0 ? "assigned" : ""} ${isSelected ? "selected" : ""} ${hasConflict ? "conflict" : ""} ${isComboMod ? "combo-mod" : ""}`}
                    style={{ flex: keyDef.width ?? 1 }}
                    onClick={() => handleVirtualKeyClick(keyDef.code)}
                    title={
                      assigned.length > 0
                        ? `${keyDef.label}: ${assigned.map(a => a.modifier ? `${a.modifier}+${a.action.label}` : a.action.label).join(", ")}`
                        : `${keyDef.label}: Sin función asignada`
                    }
                  >
                    <div className="sk-kb-key-top">
                      <span className="sk-kb-key-label">{keyDef.label}</span>
                      {assigned.length > 1 && (
                        <span className="sk-kb-key-multi">+{assigned.length - 1}</span>
                      )}
                    </div>
                    <span className="sk-kb-key-fn">{primaryLabel || "—"}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        <div className="sk-kb-mouse-strip">
          <span className="sk-kb-mouse-title">
            <Mouse size={13} /> Ratón:
          </span>
          {MOUSE_KEYS.map(m => {
            const assigned = actionsByKeyCode[m.code] ?? [];
            const isSelected = selectedKeyCode === m.code;
            return (
              <button
                key={m.code}
                type="button"
                className={`sk-kb-mouse-btn ${assigned.length > 0 ? "assigned" : ""} ${isSelected ? "selected" : ""}`}
                onClick={() => handleVirtualKeyClick(m.code)}
              >
                <strong>{m.label}</strong>
                <span>{assigned[0]?.action.label ?? "Libre"}</span>
              </button>
            );
          })}
        </div>
      </div>

      {subTab === "keyboard" ? (
        <div className="sk-kb-split">
          <div className="sk-kb-inspector">
            <div className="sk-kb-panel-head">
              <div>
                <h3>Tecla: {formatKeyLabel(selectedKeyCode)}</h3>
                <small>{selectedKeyBindings.length} función(es) asignada(s)</small>
              </div>
            </div>

            <div className="sk-kb-assigned-box">
              {selectedKeyBindings.length === 0 ? (
                <p className="sk-kb-empty-note">
                  Esta tecla no tiene ninguna función asignada. Elige una función abajo para vincularla.
                </p>
              ) : (
                selectedKeyBindings.map(({ action, modifier }) => (
                  <div key={`${action.keyId}-${modifier ?? ""}`} className="sk-kb-assigned-chip">
                    <div>
                      <strong>{action.label}</strong>
                      <small>
                        {action.category}
                        {modifier ? ` · Modificador ${modifier}` : ""}
                      </small>
                    </div>
                    <div className="sk-inline-controls">
                      <button
                        type="button"
                        className="sk-btn-secondary"
                        onClick={() => setListeningKeyId(action.keyId)}
                      >
                        Reasignar
                      </button>
                      <button
                        type="button"
                        className="sk-action-icon danger"
                        title="Quitar tecla"
                        onClick={() => assignKeyToAction(action.keyId, "key.keyboard.unknown", null)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="sk-kb-assign-picker">
              <label className="sk-inline-search" style={{ maxWidth: "100%" }}>
                <Search size={13} />
                <input
                  value={assignQuery}
                  onChange={e => setAssignQuery(e.target.value)}
                  placeholder={`Asignar una función a ${formatKeyLabel(selectedKeyCode)}...`}
                />
              </label>
              <div className="sk-kb-quick-assign-list">
                {assignableActions.slice(0, 12).map(a => {
                  const already = bindings[a.keyId]?.code === selectedKeyCode && !bindings[a.keyId]?.modifier;
                  return (
                    <button
                      key={a.keyId}
                      type="button"
                      className={`sk-kb-assign-item ${already ? "active" : ""}`}
                      onClick={() => assignKeyToAction(a.keyId, selectedKeyCode, null)}
                    >
                      <span>{a.label}</span>
                      <small>{already ? "Asignada" : formatKeyLabel(bindings[a.keyId]?.code ?? a.defaultCode)}</small>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="sk-kb-actions-panel">
            <div className="sk-kb-panel-head">
              <div>
                <h3>Todas las funciones ({filteredActions.length})</h3>
                <small>Haz clic en una tecla para capturar o resaltar</small>
              </div>
              <label className="sk-inline-search" style={{ maxWidth: 210 }}>
                <Search size={13} />
                <input
                  value={actionQuery}
                  onChange={e => setActionQuery(e.target.value)}
                  placeholder="Buscar función..."
                />
              </label>
            </div>

            <div className="sk-kb-cat-pills">
              {["Todas", "Movimiento", "Combate", "Inventario", "Interfaz", "Multijugador", "Mods"].map(cat => (
                <button
                  key={cat}
                  type="button"
                  className={`sk-subpill ${categoryFilter === cat ? "active" : ""}`}
                  onClick={() => setCategoryFilter(cat)}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="sk-kb-actions-list">
              {filteredActions.map(a => {
                const cur = bindings[a.keyId] ?? { code: a.defaultCode, modifier: null };
                const isListening = listeningKeyId === a.keyId;
                return (
                  <div
                    key={a.keyId}
                    className={`sk-kb-action-row ${cur.code === selectedKeyCode ? "highlight" : ""}`}
                    onClick={() => {
                      if (cur.code && cur.code !== "key.keyboard.unknown") {
                        setSelectedKeyCode(cur.code);
                      }
                    }}
                  >
                    <div className="sk-kb-action-copy">
                      <strong>{a.label}</strong>
                      <small>{a.category} · {a.keyId}</small>
                    </div>
                    <div className="sk-inline-controls" onClick={e => e.stopPropagation()}>
                      <button
                        type="button"
                        className={`sk-kb-bind-btn ${isListening ? "listening" : ""}`}
                        onClick={() => setListeningKeyId(isListening ? null : a.keyId)}
                      >
                        {isListening ? "Presiona tecla..." : formatKeyLabel(cur.code, cur.modifier)}
                      </button>
                      <button
                        type="button"
                        className="sk-action-icon"
                        title="Restablecer función"
                        onClick={() => assignKeyToAction(a.keyId, a.defaultCode, null)}
                      >
                        <RotateCcw size={13} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <div className="sk-kb-combos-layout">
          <div className="sk-kb-combo-builder">
            <div className="sk-kb-panel-head">
              <div>
                <h3>Crear combinación con modificador</h3>
                <small>
                  Selecciona arriba una tecla en el teclado dinámico y combínala con Ctrl, Shift o Alt (nativo en Forge / NeoForge y mods compatibles).
                </small>
              </div>
            </div>

            <div className="sk-kb-builder-controls">
              <div className="sk-kb-mod-pills">
                {(
                  [
                    ["CONTROL", "Ctrl"],
                    ["SHIFT", "Shift"],
                    ["ALT", "Alt"]
                  ] as const
                ).map(([modVal, modLabel]) => (
                  <button
                    key={modVal}
                    type="button"
                    className={`sk-subpill ${comboMod === modVal ? "active" : ""}`}
                    onClick={() => setComboMod(modVal)}
                  >
                    {modLabel}
                  </button>
                ))}
              </div>

              <span className="sk-kb-combo-preview">
                <Sparkles size={13} />
                {formatKeyLabel(comboKeyCode, comboMod)}
              </span>

              <select
                className="sk-kb-native-select"
                value={comboTargetKeyId}
                onChange={e => setComboTargetKeyId(e.target.value)}
              >
                {allActions.map(a => (
                  <option key={a.keyId} value={a.keyId}>
                    {a.label} ({a.category})
                  </option>
                ))}
              </select>

              <button
                type="button"
                className="sk-add-btn"
                onClick={() => assignKeyToAction(comboTargetKeyId, comboKeyCode, comboMod)}
              >
                <Plus size={14} /> Guardar combinación
              </button>
            </div>

            <div className="sk-kb-active-combos">
              <h4>Combinaciones activas en esta instancia ({activeModifiersList.length})</h4>
              {activeModifiersList.length === 0 ? (
                <p className="sk-kb-empty-note">
                  No hay combinaciones con modificador configuradas todavía.
                </p>
              ) : (
                <div className="sk-kb-assigned-box">
                  {activeModifiersList.map(item => (
                    <div key={item.action.keyId} className="sk-kb-assigned-chip">
                      <div>
                        <strong>{item.action.label}</strong>
                        <small>{formatKeyLabel(item.code, item.modifier)}</small>
                      </div>
                      <button
                        type="button"
                        className="sk-action-icon danger"
                        title="Quitar modificador"
                        onClick={() => assignKeyToAction(item.action.keyId, item.code, null)}
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="sk-kb-presets-section">
            <div className="sk-kb-panel-head">
              <div>
                <h3>Perfiles y combinaciones rápidas</h3>
                <small>Aplica un mapa completo de teclas a options.txt en un clic o guarda tu configuración actual</small>
              </div>
              <div className="sk-inline-controls">
                <label className="sk-inline-search" style={{ maxWidth: 210 }}>
                  <input
                    value={newComboName}
                    onChange={e => setNewComboName(e.target.value)}
                    placeholder="Nombre del perfil..."
                  />
                </label>
                <button type="button" className="sk-btn-secondary" onClick={saveCurrentAsCombo}>
                  <Plus size={13} /> Guardar actual
                </button>
              </div>
            </div>

            <div className="sk-kb-combos-grid">
              {[...customCombos, ...BUILTIN_PRESETS].map(preset => (
                <div key={preset.id} className="sk-kb-combo-card">
                  <div className="sk-kb-combo-card-top">
                    <strong>{preset.name}</strong>
                    {preset.custom && (
                      <button
                        type="button"
                        className="sk-action-icon danger"
                        title="Eliminar combinación guardada"
                        onClick={() => deleteCustomCombo(preset.id)}
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                  <p>{preset.description}</p>
                  <div className="sk-kb-combo-tags">
                    {Object.entries(preset.bindings).slice(0, 5).map(([kId, val]) => {
                      const act = allActions.find(a => a.keyId === kId);
                      return (
                        <span key={kId}>
                          {act?.label ?? kId}: {formatKeyLabel(val.code, val.modifier)}
                        </span>
                      );
                    })}
                  </div>
                  <button type="button" className="sk-btn-secondary" onClick={() => applyPreset(preset)}>
                    <Check size={13} /> Aplicar combinación
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
