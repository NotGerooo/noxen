import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { FolderOpen, RotateCcw, Search, Trash2, TriangleAlert } from "lucide-react";
import { SettingsPanel, SettingsRow, SettingsSelect, SettingsSlider, SettingsSubheader, SettingsSwitch } from "./SettingsPrimitives";
import { formatFloat, getBool, getFloat, isPre113 } from "./optionsTxtHelpers";

interface Props {
  instanceId: string; mcVersion: string; optionsExists: boolean; isRunning: boolean;
  original: Record<string, string>; overrides: Record<string, string>;
  otherInstances: { id: string; name: string; loader: string; version: string }[];
  onSet: (key: string, value: string) => void; onClear: (key: string) => void;
  globalMode?: boolean; onReload: () => void; onListeningChange: (listening: boolean) => void; onToast?: (msg: string) => void;
}

const VANILLA_KEYS: { id: string; label: string; group: string; def: string }[] = [
  { id: "key.forward", label: "Avanzar", group: "Movimiento", def: "key.keyboard.w" },
  { id: "key.left", label: "Izquierda", group: "Movimiento", def: "key.keyboard.a" },
  { id: "key.back", label: "Retroceder", group: "Movimiento", def: "key.keyboard.s" },
  { id: "key.right", label: "Derecha", group: "Movimiento", def: "key.keyboard.d" },
  { id: "key.jump", label: "Saltar", group: "Movimiento", def: "key.keyboard.space" },
  { id: "key.sneak", label: "Agacharse", group: "Movimiento", def: "key.keyboard.left.shift" },
  { id: "key.sprint", label: "Correr", group: "Movimiento", def: "key.keyboard.left.control" },
  { id: "key.attack", label: "Atacar / Destruir", group: "Combate", def: "key.mouse.left" },
  { id: "key.use", label: "Usar / Colocar", group: "Combate", def: "key.mouse.right" },
  { id: "key.pickItem", label: "Elegir bloque", group: "Combate", def: "key.mouse.middle" },
  { id: "key.drop", label: "Soltar objeto", group: "Inventario", def: "key.keyboard.q" },
  { id: "key.swapOffhand", label: "Cambiar mano", group: "Inventario", def: "key.keyboard.f" },
  { id: "key.inventory", label: "Inventario", group: "Inventario", def: "key.keyboard.e" },
  ...Array.from({ length: 9 }, (_, i) => ({ id: `key.hotbar.${i + 1}`, label: `Slot ${i + 1}`, group: "Inventario", def: `key.keyboard.${i + 1}` })),
  { id: "key.toggleGui", label: "Ocultar interfaz", group: "Interfaz", def: "key.keyboard.f1" },
  { id: "key.screenshot", label: "Captura de pantalla", group: "Interfaz", def: "key.keyboard.f2" },
  { id: "key.togglePerspective", label: "Cambiar perspectiva", group: "Interfaz", def: "key.keyboard.f5" },
  { id: "key.fullscreen", label: "Pantalla completa", group: "Interfaz", def: "key.keyboard.f11" },
  { id: "key.advancements", label: "Progresos", group: "Interfaz", def: "key.keyboard.l" },
  { id: "key.smoothCamera", label: "Cámara cinemática", group: "Interfaz", def: "key.keyboard.unknown" },
  { id: "key.saveToolbarActivator", label: "Guardar barra", group: "Interfaz", def: "key.keyboard.c" },
  { id: "key.loadToolbarActivator", label: "Cargar barra", group: "Interfaz", def: "key.keyboard.x" },
  { id: "key.chat", label: "Abrir chat", group: "Multijugador", def: "key.keyboard.t" },
  { id: "key.command", label: "Comando /", group: "Multijugador", def: "key.keyboard.slash" },
  { id: "key.playerlist", label: "Lista de jugadores", group: "Multijugador", def: "key.keyboard.tab" },
  { id: "key.socialInteractions", label: "Social", group: "Multijugador", def: "key.keyboard.p" }
];
const VANILLA_MAP = new Map(VANILLA_KEYS.map(v => [v.id, v]));
const GROUP_ORDER = ["Movimiento", "Combate", "Inventario", "Interfaz", "Multijugador", "Mods", "Depuración (F3)"];
const MC_TO_LWJGL2: Record<string, string> = { "key.keyboard.unknown":"0","key.keyboard.escape":"1","key.keyboard.1":"2","key.keyboard.2":"3","key.keyboard.3":"4","key.keyboard.4":"5","key.keyboard.5":"6","key.keyboard.6":"7","key.keyboard.7":"8","key.keyboard.8":"9","key.keyboard.9":"10","key.keyboard.0":"11","key.keyboard.minus":"12","key.keyboard.equal":"13","key.keyboard.backspace":"14","key.keyboard.tab":"15","key.keyboard.q":"16","key.keyboard.w":"17","key.keyboard.e":"18","key.keyboard.r":"19","key.keyboard.t":"20","key.keyboard.y":"21","key.keyboard.u":"22","key.keyboard.i":"23","key.keyboard.o":"24","key.keyboard.p":"25","key.keyboard.left.bracket":"26","key.keyboard.right.bracket":"27","key.keyboard.enter":"28","key.keyboard.left.control":"29","key.keyboard.a":"30","key.keyboard.s":"31","key.keyboard.d":"32","key.keyboard.f":"33","key.keyboard.g":"34","key.keyboard.h":"35","key.keyboard.j":"36","key.keyboard.k":"37","key.keyboard.l":"38","key.keyboard.semicolon":"39","key.keyboard.apostrophe":"40","key.keyboard.grave.accent":"41","key.keyboard.left.shift":"42","key.keyboard.backslash":"43","key.keyboard.z":"44","key.keyboard.x":"45","key.keyboard.c":"46","key.keyboard.v":"47","key.keyboard.b":"48","key.keyboard.n":"49","key.keyboard.m":"50","key.keyboard.comma":"51","key.keyboard.period":"52","key.keyboard.slash":"53","key.keyboard.right.shift":"54","key.keyboard.left.alt":"56","key.keyboard.space":"57","key.keyboard.caps.lock":"58","key.keyboard.f1":"59","key.keyboard.f2":"60","key.keyboard.f3":"61","key.keyboard.f4":"62","key.keyboard.f5":"63","key.keyboard.f6":"64","key.keyboard.f7":"65","key.keyboard.f8":"66","key.keyboard.f9":"67","key.keyboard.f10":"68","key.keyboard.f11":"87","key.keyboard.f12":"88","key.keyboard.right.control":"157","key.keyboard.right.alt":"184","key.keyboard.up":"200","key.keyboard.left":"203","key.keyboard.right":"205","key.keyboard.down":"208","key.mouse.left":"-100","key.mouse.right":"-99","key.mouse.middle":"-98","key.mouse.4":"-97","key.mouse.5":"-96" };
const LWJGL2_TO_MC: Record<string, string> = Object.fromEntries(Object.entries(MC_TO_LWJGL2).map(([k, v]) => [v, k]));
const DOM_MAP: Record<string, string> = { Backquote:"key.keyboard.grave.accent",Minus:"key.keyboard.minus",Equal:"key.keyboard.equal",Tab:"key.keyboard.tab",BracketLeft:"key.keyboard.left.bracket",BracketRight:"key.keyboard.right.bracket",Backslash:"key.keyboard.backslash",CapsLock:"key.keyboard.caps.lock",Semicolon:"key.keyboard.semicolon",Quote:"key.keyboard.apostrophe",Enter:"key.keyboard.enter",ShiftLeft:"key.keyboard.left.shift",ShiftRight:"key.keyboard.right.shift",ControlLeft:"key.keyboard.left.control",ControlRight:"key.keyboard.right.control",AltLeft:"key.keyboard.left.alt",AltRight:"key.keyboard.right.alt",Space:"key.keyboard.space",Comma:"key.keyboard.comma",Period:"key.keyboard.period",Slash:"key.keyboard.slash",ArrowUp:"key.keyboard.up",ArrowDown:"key.keyboard.down",ArrowLeft:"key.keyboard.left",ArrowRight:"key.keyboard.right" };
for (let i = 65; i <= 90; i++) { const c = String.fromCharCode(i).toLowerCase(); DOM_MAP[`Key${c.toUpperCase()}`] = `key.keyboard.${c}`; }
for (let i = 0; i <= 9; i++) DOM_MAP[`Digit${i}`] = `key.keyboard.${i}`;
for (let i = 1; i <= 12; i++) DOM_MAP[`F${i}`] = `key.keyboard.f${i}`;
const splitBind = (raw: string | undefined) => {
  const v = (raw ?? "").trim();
  const idx = v.lastIndexOf(":");
  if (idx > 0) { const mod = v.slice(idx + 1).toUpperCase(); if (["CONTROL","SHIFT","ALT","NONE"].includes(mod)) return { code: v.slice(0, idx), mod: mod === "NONE" ? "" : mod }; }
  return { code: v, mod: "" };
};
const toMcCode = (raw: string) => (/^-?\d+$/.test(raw) ? (LWJGL2_TO_MC[raw] ?? "key.keyboard.unknown") : raw);
const prettyCode = (raw: string) => {
  const { code, mod } = splitBind(raw);
  const mc = toMcCode(code);
  if (!mc || mc === "key.keyboard.unknown") return "Sin asignar";
  const base = mc.startsWith("key.mouse.") ? ({ left: "Clic Izq", right: "Clic Der", middle: "Clic Medio" }[mc.slice(10)] ?? `Ratón ${mc.slice(10)}`) : mc.replace(/^key\.keyboard\./, "").replace(/\./g, " ").toUpperCase();
  return mod ? `${mod} + ${base}` : base;
};
const prettyKeyLabel = (keyId: string) => VANILLA_MAP.get(keyId)?.label ?? keyId.replace(/^key\./, "").replace(/[._]+/g, " ").replace(/^\w/, c => c.toUpperCase());
const keyGroup = (keyId: string) => VANILLA_MAP.get(keyId)?.group ?? (keyId.startsWith("key.debug.") ? "Depuración (F3)" : "Mods");

export default function GameOptionsControls({ instanceId, mcVersion, optionsExists, isRunning, original, overrides, otherInstances, globalMode = false, onSet, onClear, onReload, onListeningChange, onToast }: Props) {
  const [query, setQuery] = useState("");
  const [listeningKey, setListeningKey] = useState<string | null>(null);
  const [copySourceId, setCopySourceId] = useState("");
  const legacy = isPre113(mcVersion);
  const eff: Record<string, string> = { ...original, ...overrides };
  const mod = (k: string) => Object.prototype.hasOwnProperty.call(overrides, k) && overrides[k] !== original[k];
  const sensPct = Math.max(0, Math.min(200, Math.round(getFloat(eff, "mouseSensitivity", 0.5) * 200)));
  const formatKeyVal = (mc: string) => legacy ? (MC_TO_LWJGL2[mc] ?? "0") : mc;

  useEffect(() => { onListeningChange(!!listeningKey); return () => onListeningChange(false); }, [listeningKey, onListeningChange]);
  useEffect(() => {
    if (!listeningKey) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopPropagation();
      if (e.key === "Escape") { setListeningKey(null); return; }
      if (e.key === "Backspace" || e.key === "Delete") { onSet(listeningKey, formatKeyVal("key.keyboard.unknown")); setListeningKey(null); return; }
      const mc = DOM_MAP[e.code];
      if (mc) { onSet(listeningKey, formatKeyVal(mc)); setListeningKey(null); }
    };
    const onMouse = (e: MouseEvent) => {
      const btnMap: Record<number, string> = { 0: "key.mouse.left", 1: "key.mouse.middle", 2: "key.mouse.right", 3: "key.mouse.4", 4: "key.mouse.5" };
      const mc = btnMap[e.button];
      if (mc) { e.preventDefault(); e.stopPropagation(); onSet(listeningKey, formatKeyVal(mc)); setListeningKey(null); }
    };
    window.addEventListener("keydown", onKey, true);
    const t = window.setTimeout(() => window.addEventListener("mousedown", onMouse, true), 40);
    return () => { window.clearTimeout(t); window.removeEventListener("keydown", onKey, true); window.removeEventListener("mousedown", onMouse, true); };
  }, [listeningKey, legacy, onSet]);

  const allKeyEntries = useMemo(() => {
    const fromFile = Object.keys(original).filter(k => k.startsWith("key_")).map(k => k.slice(4));
    const merged = Array.from(new Set([...(optionsExists && fromFile.length > 0 ? fromFile : VANILLA_KEYS.map(v => v.id)), ...Object.keys(overrides).filter(k => k.startsWith("key_")).map(k => k.slice(4))]));
    return merged.map(keyId => ({ fullKey: `key_${keyId}`, keyId, label: prettyKeyLabel(keyId), group: keyGroup(keyId), value: eff[`key_${keyId}`] ?? formatKeyVal(VANILLA_MAP.get(keyId)?.def ?? "key.keyboard.unknown") }));
  }, [original, overrides, optionsExists, legacy]);

  const conflicts = useMemo(() => {
    const map: Record<string, string[]> = {};
    for (const e of allKeyEntries) {
      const mc = toMcCode(splitBind(e.value).code);
      if (!mc || mc === "key.keyboard.unknown") continue;
      const scope = e.keyId.startsWith("key.debug.") ? "dbg" : "std";
      const sig = `${scope}:${mc}:${splitBind(e.value).mod}`;
      (map[sig] ??= []).push(e.label);
    }
    const res: Record<string, string[]> = {};
    for (const e of allKeyEntries) {
      const mc = toMcCode(splitBind(e.value).code);
      const scope = e.keyId.startsWith("key.debug.") ? "dbg" : "std";
      const list = (map[`${scope}:${mc}:${splitBind(e.value).mod}`] ?? []).filter(l => l !== e.label);
      if (list.length > 0 && mc !== "key.keyboard.unknown") res[e.fullKey] = list;
    }
    return res;
  }, [allKeyEntries]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allKeyEntries;
    return allKeyEntries.filter(e => e.label.toLowerCase().includes(q) || e.keyId.toLowerCase().includes(q) || prettyCode(e.value).toLowerCase().includes(q));
  }, [allKeyEntries, query]);

  const handleResetAll = () => { for (const v of VANILLA_KEYS) onSet(`key_${v.id}`, formatKeyVal(v.def)); };

  return (
    <>
      {isRunning && (<div className="sk-info-banner" style={{ borderColor: "rgba(245, 158, 11, 0.35)", background: "rgba(245, 158, 11, 0.10)" }}><TriangleAlert size={15} style={{ flexShrink: 0, color: "#fbbf24" }} /><span>Minecraft está en ejecución. Cierra el juego para editar <strong>options.txt</strong>.</span></div>)}
      <SettingsPanel>
        <SettingsRow title="Sensibilidad del ratón" modified={mod("mouseSensitivity")} onReset={() => onClear("mouseSensitivity")}><SettingsSlider value={sensPct} min={0} max={200} step={1} disabled={isRunning} formatValue={v => `${v} %`} onChange={v => onSet("mouseSensitivity", formatFloat(v / 200, 4))} /></SettingsRow>
        <SettingsRow title="Invertir ratón" modified={mod("invertYMouse")} onReset={() => onClear("invertYMouse")}><SettingsSwitch checked={getBool(eff, "invertYMouse", false)} disabled={isRunning} onChange={v => onSet("invertYMouse", v ? "true" : "false")} /></SettingsRow>
        <SettingsRow title="Salto automático" modified={mod("autoJump")} onReset={() => onClear("autoJump")}><SettingsSwitch checked={getBool(eff, "autoJump", false)} disabled={isRunning} onChange={v => onSet("autoJump", v ? "true" : "false")} /></SettingsRow>
        <SettingsRow title="Alternar agacharse" modified={mod("toggleCrouch")} onReset={() => onClear("toggleCrouch")}><SettingsSwitch checked={getBool(eff, "toggleCrouch", false)} disabled={isRunning} onChange={v => onSet("toggleCrouch", v ? "true" : "false")} /></SettingsRow>
        <SettingsRow title="Alternar correr" modified={mod("toggleSprint")} onReset={() => onClear("toggleSprint")}><SettingsSwitch checked={getBool(eff, "toggleSprint", false)} disabled={isRunning} onChange={v => onSet("toggleSprint", v ? "true" : "false")} /></SettingsRow>
      </SettingsPanel>
      <div className="nx-kb-caption">{globalMode ? "Valores globales predeterminados: solo se aplican a instancias nuevas (o claves faltantes en importadas)." : `Mostrando los controles de Minecraft ${mcVersion}${legacy ? " (formato numérico pre-1.13)" : ""}.`}</div>
      <div className="nx-kb-toolbar">
        <label className="sk-lib-searchbar" style={{ flex: 1, height: 36 }}><Search size={14} /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Buscar controles..." /></label>
        <button type="button" className="sk-btn-secondary" disabled={isRunning} onClick={handleResetAll}><RotateCcw size={13} /> Restablecer todo</button>
      </div>
      {GROUP_ORDER.map(g => {
        const items = filtered.filter(e => e.group === g);
        if (items.length === 0) return null;
        return (
          <SettingsPanel key={g}>
            <SettingsSubheader label={g} />
            {items.map(item => {
              const isListening = listeningKey === item.fullKey;
              const dupes = conflicts[item.fullKey];
              return (
                <SettingsRow key={item.fullKey} title={item.label} description={dupes ? `Repetida con: ${dupes.join(", ")}` : undefined} modified={mod(item.fullKey)} onReset={() => onClear(item.fullKey)}>
                  <button type="button" disabled={isRunning} className={`nx-kb-cap ${isListening ? "listening" : ""} ${dupes ? "conflict" : ""}`} onClick={() => setListeningKey(isListening ? null : item.fullKey)} title={dupes ? `Tecla repetida con: ${dupes.join(", ")}` : "Clic para asignar tecla (Backspace limpia)"}>
                    {dupes && <TriangleAlert size={11} style={{ marginRight: 4 }} />}{isListening ? "Pulsa tecla..." : prettyCode(item.value)}
                  </button>
                </SettingsRow>
              );
            })}
          </SettingsPanel>
        );
      })}
      {!globalMode && <SettingsPanel>
        <SettingsSubheader label="Archivo options.txt" />
        <SettingsRow title="Gestión de options.txt" description={optionsExists ? "Abre la carpeta o restablece el archivo completo" : "Aún no existe options.txt en esta instancia"}>
          <div className="sk-inline-controls">
            <button type="button" className="sk-btn-secondary" onClick={() => { void invoke("open_instance_folder_in_explorer", { instanceId, subpath: null }).catch(e => onToast?.(String(e))); }}><FolderOpen size={13} /> Abrir carpeta</button>
            <button type="button" className="sk-btn-secondary" disabled={!optionsExists || isRunning} onClick={async () => { try { await invoke("delete_instance_entry", { instanceId, relativePath: "options.txt" }); onReload(); onToast?.("options.txt restablecido"); } catch (err) { onToast?.(String(err)); } }}><Trash2 size={13} /> Restablecer</button>
          </div>
        </SettingsRow>
        {otherInstances.length > 0 && (
          <SettingsRow title="Importar desde otra instancia" description="Copia options.txt desde otra instancia a esta">
            <div className="sk-inline-controls" style={{ flexWrap: "nowrap" }}>
              <SettingsSelect minWidth={190} disabled={isRunning} value={copySourceId || otherInstances[0].id} onChange={setCopySourceId} options={otherInstances.map(i => ({ value: i.id, label: `${i.name} (${i.loader} ${i.version})` }))} />
              <button type="button" className="sk-btn-secondary" disabled={isRunning} onClick={async () => { const srcId = copySourceId || otherInstances[0].id; try { await invoke("copy_instance_options_txt", { sourceId: srcId, targetId: instanceId }); onReload(); onToast?.("options.txt copiado correctamente"); } catch (err) { onToast?.(String(err)); } }}>Copiar</button>
            </div>
          </SettingsRow>
        )}
      </SettingsPanel>}
    </>
  );
}
