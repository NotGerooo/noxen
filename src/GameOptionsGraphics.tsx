import { TriangleAlert } from "lucide-react";
import { SettingsPanel, SettingsRow, SettingsSelect, SettingsSlider, SettingsSubheader, SettingsSwitch } from "./SettingsPrimitives";
import { formatCloudValue, formatFloat, fovDisplayToRaw, fovRawToDisplay, getBool, getFloat, getInt, isMcAtLeast, isQuotedValue, normalizeCloudMode, unquote } from "./optionsTxtHelpers";

interface Props {
  mcVersion: string;
  optionsExists: boolean;
  isRunning: boolean;
  original: Record<string, string>;
  overrides: Record<string, string>;
  onSet: (key: string, value: string) => void;
  onClear: (key: string) => void;
}

export default function GameOptionsGraphics({ mcVersion, optionsExists, isRunning, original, overrides, onSet, onClear }: Props) {
  const cur = (k: string) => overrides[k] ?? original[k];
  const eff: Record<string, string> = { ...original, ...overrides };
  const mod = (k: string) => Object.prototype.hasOwnProperty.call(overrides, k) && overrides[k] !== original[k];
  const has = (k: string) => Object.prototype.hasOwnProperty.call(original, k);
  const showSim = has("simulationDistance") || isMcAtLeast(mcVersion, 1, 18);
  const fovDisp = fovRawToDisplay(getFloat(eff, "fov", 0));
  const gammaPct = Math.round(getFloat(eff, "gamma", 0.5) * 100);
  const maxFps = getInt(eff, "maxFps", 120);
  const cloudMode = normalizeCloudMode(cur("renderClouds"));
  const extraKeys = ["graphicsPreset","graphicsMode","entityShadows","entityDistanceScaling","biomeBlendRadius","mipmapLevels","cloudRange","cutoutLeaves","improvedTransparency","improvedFog","vignette","bobView","fovEffectScale","screenEffectScale","darknessEffectScale","damageTiltStrength","attackIndicator","prioritizeChunkUpdates","menuBackgroundBlurriness","showAutosaveIndicator","hideLightningFlashes","weatherRadius","chunkSectionFadeInTime","highContrast","forceUnicodeFont"];
  const hasExtras = extraKeys.some(has);
  const wrapQuote = (k: string, val: string) => isQuotedValue(original[k]) ? `"${val}"` : val;

  return (
    <>
      {isRunning && (
        <div className="sk-info-banner" style={{ borderColor: "rgba(245, 158, 11, 0.35)", background: "rgba(245, 158, 11, 0.10)" }}>
          <TriangleAlert size={15} style={{ flexShrink: 0, color: "#fbbf24" }} />
          <span>Minecraft está en ejecución. Cierra el juego para editar <strong>options.txt</strong> (el juego lo sobrescribe al cerrarse).</span>
        </div>
      )}
      {!isRunning && !optionsExists && (
        <div className="sk-info-banner"><span>Aún no existe <strong>options.txt</strong> en esta instancia. Solo se creará con las opciones que modifiques.</span></div>
      )}
      <SettingsPanel>
        <SettingsRow title="Distancia de renderizado" modified={mod("renderDistance")} onReset={() => onClear("renderDistance")}>
          <SettingsSlider value={Math.max(2, Math.min(32, getInt(eff, "renderDistance", 12)))} min={2} max={32} step={1} disabled={isRunning} formatValue={v => `${v} chunks`} onChange={v => onSet("renderDistance", String(v))} />
        </SettingsRow>
        {showSim && (
          <SettingsRow title="Distancia de simulación" modified={mod("simulationDistance")} onReset={() => onClear("simulationDistance")}>
            <SettingsSlider value={Math.max(5, Math.min(32, getInt(eff, "simulationDistance", 12)))} min={5} max={32} step={1} disabled={isRunning} formatValue={v => `${v} chunks`} onChange={v => onSet("simulationDistance", String(v))} />
          </SettingsRow>
        )}
        <SettingsRow title="FPS máximos" modified={mod("maxFps")} onReset={() => onClear("maxFps")}>
          <SettingsSlider value={Math.max(10, Math.min(260, maxFps))} min={10} max={260} step={10} disabled={isRunning} formatValue={v => v >= 260 ? "Ilimitado" : `${v} FPS`} onChange={v => onSet("maxFps", String(v))} />
        </SettingsRow>
        <SettingsRow title="VSync" modified={mod("enableVsync")} onReset={() => onClear("enableVsync")}>
          <SettingsSwitch checked={getBool(eff, "enableVsync", false)} disabled={isRunning} onChange={v => onSet("enableVsync", v ? "true" : "false")} label="VSync" />
        </SettingsRow>
        <SettingsRow title="Campo de visión" modified={mod("fov")} onReset={() => onClear("fov")}>
          <SettingsSlider value={fovDisp} min={30} max={110} step={1} disabled={isRunning} formatValue={v => String(v)} onChange={v => onSet("fov", fovDisplayToRaw(v))} />
        </SettingsRow>
        <SettingsRow title="Brillo" modified={mod("gamma")} onReset={() => onClear("gamma")}>
          <SettingsSlider value={Math.max(0, Math.min(100, gammaPct))} min={0} max={100} step={1} disabled={isRunning} formatValue={v => `${v} %`} onChange={v => onSet("gamma", formatFloat(v / 100, 2))} />
        </SettingsRow>
        <SettingsRow title="Tamaño de interfaz" modified={mod("guiScale")} onReset={() => onClear("guiScale")}>
          <SettingsSelect minWidth={155} disabled={isRunning} value={String(getInt(eff, "guiScale", 0))} onChange={v => onSet("guiScale", v)} options={[{ value: "0", label: "Auto" }, { value: "1", label: "1" }, { value: "2", label: "2" }, { value: "3", label: "3" }, { value: "4", label: "4" }]} />
        </SettingsRow>
        <SettingsRow title="Nubes" modified={mod("renderClouds")} onReset={() => onClear("renderClouds")}>
          <SettingsSelect minWidth={155} disabled={isRunning} value={cloudMode} onChange={v => onSet("renderClouds", formatCloudValue(v as "true" | "fast" | "false", original["renderClouds"], mcVersion))} options={[{ value: "true", label: "Detalladas" }, { value: "fast", label: "Rápidas" }, { value: "false", label: "Desactivadas" }]} />
        </SettingsRow>
        <SettingsRow title="Partículas" modified={mod("particles")} onReset={() => onClear("particles")}>
          <SettingsSelect minWidth={155} disabled={isRunning} value={String(getInt(eff, "particles", 0))} onChange={v => onSet("particles", v)} options={[{ value: "0", label: "Todas" }, { value: "1", label: "Reducidas" }, { value: "2", label: "Mínimas" }]} />
        </SettingsRow>
        <SettingsRow title="Iluminación suave" modified={mod("ao")} onReset={() => onClear("ao")}>
          <SettingsSwitch checked={getBool(eff, "ao", true)} disabled={isRunning} onChange={v => onSet("ao", v ? "true" : "false")} label="Iluminación suave" />
        </SettingsRow>
        {hasExtras && <SettingsSubheader label="Más opciones gráficas" />}
        {has("graphicsPreset") && (
          <SettingsRow title="Calidad gráfica" modified={mod("graphicsPreset")} onReset={() => onClear("graphicsPreset")}>
            <SettingsSelect minWidth={155} disabled={isRunning} value={unquote(cur("graphicsPreset"))} onChange={v => onSet("graphicsPreset", wrapQuote("graphicsPreset", v))} options={[{ value: "fast", label: "Rápidos" }, { value: "fancy", label: "Detallados" }, { value: "fabulous", label: "Fabulosos" }, { value: "custom", label: "Personalizados" }]} />
          </SettingsRow>
        )}
        {!has("graphicsPreset") && has("graphicsMode") && (
          <SettingsRow title="Calidad gráfica" modified={mod("graphicsMode")} onReset={() => onClear("graphicsMode")}>
            <SettingsSelect minWidth={155} disabled={isRunning} value={String(getInt(eff, "graphicsMode", 1))} onChange={v => onSet("graphicsMode", v)} options={[{ value: "0", label: "Rápidos" }, { value: "1", label: "Detallados" }, { value: "2", label: "Fabulosos" }]} />
          </SettingsRow>
        )}
        {has("entityShadows") && <SettingsRow title="Sombras de entidades" modified={mod("entityShadows")} onReset={() => onClear("entityShadows")}><SettingsSwitch checked={getBool(eff, "entityShadows", true)} disabled={isRunning} onChange={v => onSet("entityShadows", v ? "true" : "false")} /></SettingsRow>}
        {has("entityDistanceScaling") && <SettingsRow title="Distancia de entidades" modified={mod("entityDistanceScaling")} onReset={() => onClear("entityDistanceScaling")}><SettingsSlider value={Math.round(getFloat(eff, "entityDistanceScaling", 1) * 100)} min={50} max={500} step={25} disabled={isRunning} formatValue={v => `${v} %`} onChange={v => onSet("entityDistanceScaling", formatFloat(v / 100, 2))} /></SettingsRow>}
        {has("biomeBlendRadius") && <SettingsRow title="Mezcla de biomas" modified={mod("biomeBlendRadius")} onReset={() => onClear("biomeBlendRadius")}><SettingsSlider value={getInt(eff, "biomeBlendRadius", 2)} min={0} max={7} step={1} disabled={isRunning} formatValue={v => v === 0 ? "Desact." : `${v * 2 + 1}×${v * 2 + 1}`} onChange={v => onSet("biomeBlendRadius", String(v))} /></SettingsRow>}
        {has("mipmapLevels") && <SettingsRow title="Niveles de mipmap" modified={mod("mipmapLevels")} onReset={() => onClear("mipmapLevels")}><SettingsSlider value={getInt(eff, "mipmapLevels", 4)} min={0} max={4} step={1} disabled={isRunning} formatValue={v => String(v)} onChange={v => onSet("mipmapLevels", String(v))} /></SettingsRow>}
        {has("cloudRange") && <SettingsRow title="Alcance de nubes" modified={mod("cloudRange")} onReset={() => onClear("cloudRange")}><SettingsSlider value={getInt(eff, "cloudRange", 128)} min={2} max={128} step={2} disabled={isRunning} formatValue={v => `${v} chunks`} onChange={v => onSet("cloudRange", String(v))} /></SettingsRow>}
        {has("cutoutLeaves") && <SettingsRow title="Hojas recortadas" modified={mod("cutoutLeaves")} onReset={() => onClear("cutoutLeaves")}><SettingsSwitch checked={getBool(eff, "cutoutLeaves", true)} disabled={isRunning} onChange={v => onSet("cutoutLeaves", v ? "true" : "false")} /></SettingsRow>}
        {has("improvedTransparency") && <SettingsRow title="Transparencia mejorada" modified={mod("improvedTransparency")} onReset={() => onClear("improvedTransparency")}><SettingsSwitch checked={getBool(eff, "improvedTransparency", false)} disabled={isRunning} onChange={v => onSet("improvedTransparency", v ? "true" : "false")} /></SettingsRow>}
        {has("improvedFog") && <SettingsRow title="Niebla mejorada" modified={mod("improvedFog")} onReset={() => onClear("improvedFog")}><SettingsSwitch checked={getBool(eff, "improvedFog", true)} disabled={isRunning} onChange={v => onSet("improvedFog", v ? "true" : "false")} /></SettingsRow>}
        {has("vignette") && <SettingsRow title="Viñeta" modified={mod("vignette")} onReset={() => onClear("vignette")}><SettingsSwitch checked={getBool(eff, "vignette", true)} disabled={isRunning} onChange={v => onSet("vignette", v ? "true" : "false")} /></SettingsRow>}
        {has("bobView") && <SettingsRow title="Balanceo de cámara" modified={mod("bobView")} onReset={() => onClear("bobView")}><SettingsSwitch checked={getBool(eff, "bobView", true)} disabled={isRunning} onChange={v => onSet("bobView", v ? "true" : "false")} /></SettingsRow>}
        {has("fovEffectScale") && <SettingsRow title="Efectos de FOV" modified={mod("fovEffectScale")} onReset={() => onClear("fovEffectScale")}><SettingsSlider value={Math.round(getFloat(eff, "fovEffectScale", 1) * 100)} min={0} max={100} step={5} disabled={isRunning} formatValue={v => `${v} %`} onChange={v => onSet("fovEffectScale", formatFloat(v / 100, 2))} /></SettingsRow>}
        {has("screenEffectScale") && <SettingsRow title="Efectos de distorsión" modified={mod("screenEffectScale")} onReset={() => onClear("screenEffectScale")}><SettingsSlider value={Math.round(getFloat(eff, "screenEffectScale", 1) * 100)} min={0} max={100} step={5} disabled={isRunning} formatValue={v => `${v} %`} onChange={v => onSet("screenEffectScale", formatFloat(v / 100, 2))} /></SettingsRow>}
        {has("darknessEffectScale") && <SettingsRow title="Pulsos de oscuridad" modified={mod("darknessEffectScale")} onReset={() => onClear("darknessEffectScale")}><SettingsSlider value={Math.round(getFloat(eff, "darknessEffectScale", 1) * 100)} min={0} max={100} step={5} disabled={isRunning} formatValue={v => `${v} %`} onChange={v => onSet("darknessEffectScale", formatFloat(v / 100, 2))} /></SettingsRow>}
        {has("damageTiltStrength") && <SettingsRow title="Inclinación por daño" modified={mod("damageTiltStrength")} onReset={() => onClear("damageTiltStrength")}><SettingsSlider value={Math.round(getFloat(eff, "damageTiltStrength", 1) * 100)} min={0} max={100} step={5} disabled={isRunning} formatValue={v => `${v} %`} onChange={v => onSet("damageTiltStrength", formatFloat(v / 100, 2))} /></SettingsRow>}
        {has("attackIndicator") && <SettingsRow title="Indicador de ataque" modified={mod("attackIndicator")} onReset={() => onClear("attackIndicator")}><SettingsSelect minWidth={155} disabled={isRunning} value={String(getInt(eff, "attackIndicator", 1))} onChange={v => onSet("attackIndicator", v)} options={[{ value: "0", label: "Desactivado" }, { value: "1", label: "Mira" }, { value: "2", label: "Barra" }]} /></SettingsRow>}
        {has("prioritizeChunkUpdates") && <SettingsRow title="Actualización de chunks" modified={mod("prioritizeChunkUpdates")} onReset={() => onClear("prioritizeChunkUpdates")}><SettingsSelect minWidth={155} disabled={isRunning} value={String(getInt(eff, "prioritizeChunkUpdates", 0))} onChange={v => onSet("prioritizeChunkUpdates", v)} options={[{ value: "0", label: "En hilos" }, { value: "1", label: "Semibloqueante" }, { value: "2", label: "Cercanos" }]} /></SettingsRow>}
        {has("menuBackgroundBlurriness") && <SettingsRow title="Desenfoque de menús" modified={mod("menuBackgroundBlurriness")} onReset={() => onClear("menuBackgroundBlurriness")}><SettingsSlider value={getInt(eff, "menuBackgroundBlurriness", 5)} min={0} max={10} step={1} disabled={isRunning} formatValue={v => String(v)} onChange={v => onSet("menuBackgroundBlurriness", String(v))} /></SettingsRow>}
        {has("showAutosaveIndicator") && <SettingsRow title="Indicador de autoguardado" modified={mod("showAutosaveIndicator")} onReset={() => onClear("showAutosaveIndicator")}><SettingsSwitch checked={getBool(eff, "showAutosaveIndicator", true)} disabled={isRunning} onChange={v => onSet("showAutosaveIndicator", v ? "true" : "false")} /></SettingsRow>}
        {has("hideLightningFlashes") && <SettingsRow title="Ocultar destellos de rayos" modified={mod("hideLightningFlashes")} onReset={() => onClear("hideLightningFlashes")}><SettingsSwitch checked={getBool(eff, "hideLightningFlashes", false)} disabled={isRunning} onChange={v => onSet("hideLightningFlashes", v ? "true" : "false")} /></SettingsRow>}
        {has("weatherRadius") && <SettingsRow title="Radio de clima" modified={mod("weatherRadius")} onReset={() => onClear("weatherRadius")}><SettingsSlider value={getInt(eff, "weatherRadius", 10)} min={3} max={10} step={1} disabled={isRunning} formatValue={v => `${v} bloques`} onChange={v => onSet("weatherRadius", String(v))} /></SettingsRow>}
        {has("chunkSectionFadeInTime") && <SettingsRow title="Fundido de chunks" modified={mod("chunkSectionFadeInTime")} onReset={() => onClear("chunkSectionFadeInTime")}><SettingsSlider value={Math.round(getFloat(eff, "chunkSectionFadeInTime", 0.75) * 100)} min={0} max={200} step={5} disabled={isRunning} formatValue={v => `${(v / 100).toFixed(2)} s`} onChange={v => onSet("chunkSectionFadeInTime", formatFloat(v / 100, 2))} /></SettingsRow>}
        {has("highContrast") && <SettingsRow title="Alto contraste" modified={mod("highContrast")} onReset={() => onClear("highContrast")}><SettingsSwitch checked={getBool(eff, "highContrast", false)} disabled={isRunning} onChange={v => onSet("highContrast", v ? "true" : "false")} /></SettingsRow>}
        {has("forceUnicodeFont") && <SettingsRow title="Fuente Unicode" modified={mod("forceUnicodeFont")} onReset={() => onClear("forceUnicodeFont")}><SettingsSwitch checked={getBool(eff, "forceUnicodeFont", false)} disabled={isRunning} onChange={v => onSet("forceUnicodeFont", v ? "true" : "false")} /></SettingsRow>}
      </SettingsPanel>
    </>
  );
}
