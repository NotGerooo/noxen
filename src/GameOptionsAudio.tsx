import { TriangleAlert } from "lucide-react";
import { SettingsPanel, SettingsRow, SettingsSlider, SettingsSubheader } from "./SettingsPrimitives";
import { formatFloat, getFloat } from "./optionsTxtHelpers";

interface Props {
  optionsExists: boolean;
  isRunning: boolean;
  original: Record<string, string>;
  overrides: Record<string, string>;
  onSet: (key: string, value: string) => void;
  onClear: (key: string) => void;
}

const SOUND_LABELS: Record<string, string> = {
  soundCategory_master: "Volumen general",
  soundCategory_music: "Música",
  soundCategory_record: "Discos y bloques musicales",
  soundCategory_weather: "Clima",
  soundCategory_block: "Bloques",
  soundCategory_hostile: "Criaturas hostiles",
  soundCategory_neutral: "Criaturas pacíficas",
  soundCategory_player: "Jugadores",
  soundCategory_ambient: "Ambiente / Cuevas",
  soundCategory_voice: "Voz y diálogos",
  soundCategory_ui: "Interfaz"
};

const DEFAULT_SOUND_KEYS = [
  "soundCategory_master", "soundCategory_music", "soundCategory_record",
  "soundCategory_weather", "soundCategory_block", "soundCategory_hostile",
  "soundCategory_neutral", "soundCategory_player", "soundCategory_ambient",
  "soundCategory_voice"
];

function formatSoundLabel(key: string): string {
  if (SOUND_LABELS[key]) return SOUND_LABELS[key];
  const clean = key.replace(/^soundCategory_/, "").replace(/[._-]+/g, " ").trim();
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : key;
}

export default function GameOptionsAudio({ optionsExists, isRunning, original, overrides, onSet, onClear }: Props) {
  const eff: Record<string, string> = { ...original, ...overrides };
  const mod = (k: string) => Object.prototype.hasOwnProperty.call(overrides, k) && overrides[k] !== original[k];
  const fileKeys = Object.keys(original).filter(k => k.startsWith("soundCategory_"));
  const keys = optionsExists && fileKeys.length > 0
    ? Array.from(new Set([...fileKeys, ...Object.keys(overrides).filter(k => k.startsWith("soundCategory_"))]))
    : DEFAULT_SOUND_KEYS;
  const masterKey = "soundCategory_master";
  const otherKeys = keys.filter(k => k !== masterKey);

  const renderSliderRow = (k: string) => {
    const pct = Math.max(0, Math.min(100, Math.round(getFloat(eff, k, 1.0) * 100)));
    return (
      <SettingsRow key={k} title={formatSoundLabel(k)} modified={mod(k)} onReset={() => onClear(k)}>
        <SettingsSlider value={pct} min={0} max={100} step={1} disabled={isRunning} formatValue={v => v === 0 ? "Silencio" : `${v} %`} onChange={v => onSet(k, formatFloat(v / 100, 2))} />
      </SettingsRow>
    );
  };

  return (
    <>
      {isRunning && (
        <div className="sk-info-banner" style={{ borderColor: "rgba(245, 158, 11, 0.35)", background: "rgba(245, 158, 11, 0.10)" }}>
          <TriangleAlert size={15} style={{ flexShrink: 0, color: "#fbbf24" }} />
          <span>Minecraft está en ejecución. Cierra el juego para editar <strong>options.txt</strong> (el juego lo sobrescribe al cerrarse).</span>
        </div>
      )}
      {!isRunning && !optionsExists && (
        <div className="sk-info-banner"><span>Aún no existe <strong>options.txt</strong> en esta instancia. Solo se creará con las categorías que modifiques.</span></div>
      )}
      <SettingsPanel>
        {keys.includes(masterKey) && renderSliderRow(masterKey)}
        {otherKeys.length > 0 && <SettingsSubheader label="Categorías de audio" />}
        {otherKeys.map(renderSliderRow)}
      </SettingsPanel>
    </>
  );
}
