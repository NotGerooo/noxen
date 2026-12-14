import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open } from "@tauri-apps/plugin-dialog";
import {
  Check,
  FolderOpen,
  Minus,
  X,
  Download,
  Trash2,
  AlertCircle,
  Play,
  HardDrive,
  Monitor,
  LayoutGrid,
} from "lucide-react";

interface InstallerInfo {
  mode: "install" | "uninstall";
  defaultDir: string;
  installedDir: string | null;
  version: string;
  payloadSizeMb: number;
}

interface ProgressEvent {
  stage: string;
  percent: number;
  detail: string;
}

type Step = "welcome" | "installing" | "finished" | "uninstall" | "uninstalling" | "uninstalled";

function NoxenMark({ size = "sm" }: { size?: "sm" | "lg" }) {
  const px = size === "lg" ? 56 : 24;
  return (
    <svg
      width={px}
      height={px}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="shrink-0"
      role="img"
      aria-label="NOXEN"
    >
      <rect
        x="4"
        y="4"
        width="92"
        height="92"
        rx="24"
        fill="#030407"
        stroke="rgba(255, 255, 255, 0.12)"
        strokeWidth="1.8"
      />
      <rect
        x="5.5"
        y="5.5"
        width="89"
        height="89"
        rx="22.5"
        fill="none"
        stroke="rgba(255, 255, 255, 0.04)"
        strokeWidth="1"
      />
      <path
        d="M 36 66 C 44 54, 46 42, 48 34 C 52 42, 54 56, 58 64 C 63 56, 65 42, 72 34"
        fill="none"
        stroke="rgba(255, 255, 255, 0.22)"
        strokeWidth="13"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M 36 66 C 44 54, 46 42, 48 34 C 52 42, 54 56, 58 64 C 63 56, 65 42, 72 34"
        fill="none"
        stroke="#FFFFFF"
        strokeWidth="10"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function App() {
  const appWindow = getCurrentWindow();

  const [info, setInfo] = useState<InstallerInfo | null>(null);
  const [step, setStep] = useState<Step>("welcome");
  const [installDir, setInstallDir] = useState<string>("");
  const [createDesktopShortcut, setCreateDesktopShortcut] = useState<boolean>(true);
  const [createStartMenuShortcut, setCreateStartMenuShortcut] = useState<boolean>(true);
  const [launchOnFinish, setLaunchOnFinish] = useState<boolean>(true);
  const [uninstalledDir, setUninstalledDir] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [progress, setProgress] = useState<ProgressEvent>({
    stage: "Preparando...",
    percent: 0,
    detail: "Iniciando asistente",
  });

  useEffect(() => {
    invoke<InstallerInfo>("get_installer_info")
      .then((res) => {
        setInfo(res);
        setInstallDir(res.defaultDir);
        if (res.mode === "uninstall") {
          setStep("uninstall");
        }
      })
      .catch((err) => setErrorMsg(String(err)));
  }, []);

  useEffect(() => {
    let active = true;
    let unlisten: (() => void) | undefined;

    listen<ProgressEvent>("install-progress", (event) => {
      if (active) setProgress(event.payload);
    }).then((fn) => {
      if (active) unlisten = fn;
      else fn();
    });

    return () => {
      active = false;
      unlisten?.();
    };
  }, []);

  const handleSelectFolder = async () => {
    try {
      const selected = await open({
        directory: true,
        multiple: false,
        defaultPath: installDir,
        title: "Selecciona la carpeta de instalación de Noxen",
      });
      if (typeof selected === "string" && selected.trim().length > 0) {
        const clean =
          selected.endsWith("\\Noxen") || selected.endsWith("/Noxen")
            ? selected
            : `${selected.replace(/[\\/]+$/, "")}\\Noxen`;
        setInstallDir(clean);
      }
    } catch (err) {
      setErrorMsg(String(err));
    }
  };

  const handleInstall = async () => {
    setErrorMsg(null);
    setProgress({ stage: "Preparando entorno", percent: 2, detail: "Verificando permisos..." });
    setStep("installing");

    try {
      await invoke("start_install", {
        installDir,
        createDesktopShortcut,
        createStartMenuShortcut,
      });
      setStep("finished");
    } catch (err) {
      setErrorMsg(String(err));
      setStep("welcome");
    }
  };

  const handleFinish = async () => {
    if (launchOnFinish) {
      try {
        await invoke("launch_noxen", { installDir });
      } catch (err) {
        setErrorMsg(String(err));
      }
    } else {
      await appWindow.close();
    }
  };

  const handleUninstall = async () => {
    setErrorMsg(null);
    setProgress({ stage: "Desinstalando", percent: 5, detail: "Preparando limpieza..." });
    setStep("uninstalling");

    try {
      const removedPath = await invoke<string>("start_uninstall");
      setUninstalledDir(removedPath);
      setStep("uninstalled");
    } catch (err) {
      setErrorMsg(String(err));
      setStep("uninstall");
    }
  };

  const handleCloseUninstalled = async () => {
    await invoke("finish_uninstall_and_exit", { installDir: uninstalledDir });
  };

  return (
    <div className="h-full w-full p-3">
      {/* Marco exterior OLED idéntico a Noxen */}
      <div className="flex h-full w-full flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-[#09090c] shadow-[0_18px_48px_rgba(0,0,0,0.9)]">
        {/* Topbar idéntica a Noxen */}
        <header
          data-tauri-drag-region
          className="flex h-11 shrink-0 items-center justify-between px-4"
        >
          <div data-tauri-drag-region className="flex items-center gap-2.5">
            <NoxenMark size="sm" />
            <span className="text-[13px] font-semibold tracking-tight text-zinc-100">
              Noxen {info?.version ?? "0.1.0"}
            </span>
            <span className="rounded-md border border-white/10 bg-white/[0.05] px-1.5 py-0.5 text-[10px] font-medium text-zinc-400">
              Beta
            </span>
            <span className="ml-1 text-[11px] text-zinc-500">• Instalador</span>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => appWindow.minimize()}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-white/[0.07] hover:text-zinc-100"
              title="Minimizar"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={step === "installing" || step === "uninstalling"}
              onClick={() => appWindow.close()}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-zinc-400 transition hover:bg-red-500/20 hover:text-red-400 disabled:pointer-events-none disabled:opacity-40"
              title="Cerrar"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        {/* Contenedor principal redondeado con el resplandor cósmico Rojo + Turquesa de Noxen */}
        <main className="relative mx-2.5 mb-2.5 flex flex-1 flex-col justify-between overflow-hidden rounded-2xl border border-white/[0.07] bg-[#101014] p-7">
          {/* Resplandor superior Carmesí / Púrpura */}
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_68%_55%_at_25%_0%,rgba(220,38,38,0.20),rgba(88,28,135,0.08)_50%,transparent_75%)]" />
          {/* Resplandor inferior derecho Turquesa / Esmeralda */}
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_60%_at_95%_95%,rgba(13,148,136,0.20),rgba(6,95,70,0.08)_55%,transparent_80%)]" />

          <div className="relative z-10 flex flex-1 flex-col justify-between">
            {errorMsg && (
              <div className="mb-3 flex items-center gap-2.5 rounded-xl border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200">
                <AlertCircle className="h-4 w-4 shrink-0 text-red-400" />
                <span className="line-clamp-2">{errorMsg}</span>
              </div>
            )}

            {/* VISTA 1: BIENVENIDA / CONFIGURACIÓN */}
            {step === "welcome" && (
              <>
                <div className="flex items-start justify-between gap-6">
                  <div>
                    <h1 className="text-[22px] font-bold tracking-tight text-white">
                      Instalar Noxen en Windows
                    </h1>
                    <p className="mt-1 max-w-md text-xs leading-relaxed text-zinc-400">
                      Se registrará como aplicación de Windows con sus accesos directos para
                      anclar fácilmente al Menú Inicio y Escritorio.
                    </p>
                  </div>
                  <NoxenMark size="lg" />
                </div>

                <div className="space-y-3.5">
                  <div className="rounded-xl border border-white/[0.07] bg-[#0c0c10]/85 p-3.5">
                    <div className="mb-2 flex items-center justify-between">
                      <label className="text-[11px] font-medium text-zinc-300">
                        Ubicación de instalación
                      </label>
                      {info && (
                        <span className="flex items-center gap-1.5 text-[11px] text-zinc-500">
                          <HardDrive className="h-3 w-3" />
                          ~{info.payloadSizeMb} MB requeridos
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={installDir}
                        onChange={(e) => setInstallDir(e.target.value)}
                        className="h-9 flex-1 rounded-lg border border-white/[0.08] bg-[#141419] px-3 text-xs text-zinc-200 outline-none transition focus:border-red-500/60 focus:ring-2 focus:ring-red-500/15"
                      />
                      <button
                        type="button"
                        onClick={handleSelectFolder}
                        className="flex h-9 items-center gap-2 rounded-lg border border-white/[0.09] bg-[#18181f] px-3.5 text-xs font-medium text-zinc-200 transition hover:bg-white/[0.08] active:scale-[0.98]"
                      >
                        <FolderOpen className="h-3.5 w-3.5 text-zinc-400" />
                        Examinar
                      </button>
                    </div>
                  </div>

                  {/* Checkboxes Escritorio e Inicio */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="group flex cursor-pointer items-center gap-2.5 rounded-xl border border-white/[0.07] bg-[#0c0c10]/70 px-3.5 py-2.5 transition hover:border-white/[0.14]">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={createDesktopShortcut}
                        onClick={() => setCreateDesktopShortcut((v) => !v)}
                        className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-md border transition ${
                          createDesktopShortcut
                            ? "border-red-500 bg-red-500 text-white shadow-[0_0_10px_rgba(239,68,68,0.4)]"
                            : "border-white/20 bg-[#141419]"
                        }`}
                      >
                        {createDesktopShortcut && <Check className="h-3 w-3 stroke-[3]" />}
                      </button>
                      <Monitor className="h-3.5 w-3.5 text-zinc-400" />
                      <span className="text-xs text-zinc-200">Acceso en Escritorio</span>
                    </label>

                    <label className="group flex cursor-pointer items-center gap-2.5 rounded-xl border border-white/[0.07] bg-[#0c0c10]/70 px-3.5 py-2.5 transition hover:border-white/[0.14]">
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={createStartMenuShortcut}
                        onClick={() => setCreateStartMenuShortcut((v) => !v)}
                        className={`flex h-4.5 w-4.5 shrink-0 items-center justify-center rounded-md border transition ${
                          createStartMenuShortcut
                            ? "border-red-500 bg-red-500 text-white shadow-[0_0_10px_rgba(239,68,68,0.4)]"
                            : "border-white/20 bg-[#141419]"
                        }`}
                      >
                        {createStartMenuShortcut && <Check className="h-3 w-3 stroke-[3]" />}
                      </button>
                      <LayoutGrid className="h-3.5 w-3.5 text-zinc-400" />
                      <span className="text-xs text-zinc-200">Añadir a Menú Inicio</span>
                    </label>
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-white/[0.07] pt-4">
                  <span className="text-[11px] text-zinc-500">
                    Desinstalable desde Ajustes de Noxen o Windows
                  </span>
                  <button
                    type="button"
                    onClick={handleInstall}
                    disabled={!installDir.trim()}
                    className="flex h-10 items-center gap-2 rounded-xl bg-red-500 px-6 text-xs font-semibold text-white shadow-[0_6px_22px_rgba(239,68,68,0.32)] transition hover:bg-red-600 active:scale-[0.98] disabled:opacity-40"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Instalar Noxen
                  </button>
                </div>
              </>
            )}

            {/* VISTA 2: PROGRESO */}
            {step === "installing" && (
              <div className="my-auto flex flex-col gap-5 rounded-2xl border border-white/[0.07] bg-[#0c0c10]/80 p-6">
                <div className="flex items-center justify-between">
                  <div>
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-red-400">
                      Instalando Noxen
                    </span>
                    <h2 className="mt-1 text-xl font-bold text-white">{progress.stage}</h2>
                  </div>
                  <span className="font-mono text-2xl font-bold text-white">
                    {progress.percent}%
                  </span>
                </div>

                <div className="space-y-2.5">
                  <div className="h-2.5 w-full overflow-hidden rounded-full border border-white/[0.08] bg-[#141419]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-red-600 via-red-500 to-rose-400 shadow-[0_0_12px_rgba(239,68,68,0.5)] transition-all duration-200 ease-out"
                      style={{ width: `${progress.percent}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-zinc-400">
                    <span className="max-w-[440px] truncate">{progress.detail}</span>
                    <span className="text-zinc-500">Un momento...</span>
                  </div>
                </div>
              </div>
            )}

            {/* VISTA 3: COMPLETADO */}
            {step === "finished" && (
              <>
                <div className="my-auto flex flex-col items-center text-center">
                  <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-500/35 bg-emerald-500/15 text-emerald-400 shadow-[0_0_24px_rgba(16,185,129,0.18)]">
                    <Check className="h-7 w-7 stroke-[2.5]" />
                  </div>
                  <h2 className="text-2xl font-bold text-white">¡Noxen está listo!</h2>
                  <p className="mt-1.5 max-w-sm text-xs text-zinc-400">
                    Ya puedes buscar <span className="text-zinc-200">Noxen</span> en Inicio para
                    anclarlo o iniciarlo desde el Escritorio.
                  </p>

                  <label className="mt-5 flex cursor-pointer items-center gap-2.5 rounded-xl border border-white/[0.08] bg-[#0c0c10]/85 px-4 py-2.5">
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={launchOnFinish}
                      onClick={() => setLaunchOnFinish((v) => !v)}
                      className={`flex h-4.5 w-4.5 items-center justify-center rounded-md border transition ${
                        launchOnFinish
                          ? "border-red-500 bg-red-500 text-white"
                          : "border-white/20 bg-[#141419]"
                      }`}
                    >
                      {launchOnFinish && <Check className="h-3 w-3 stroke-[3]" />}
                    </button>
                    <span className="text-xs font-medium text-zinc-200">
                      Ejecutar Noxen al finalizar
                    </span>
                  </label>
                </div>

                <div className="flex justify-end border-t border-white/[0.07] pt-4">
                  <button
                    type="button"
                    onClick={handleFinish}
                    className="flex h-10 items-center gap-2 rounded-xl bg-red-500 px-6 text-xs font-semibold text-white shadow-[0_6px_22px_rgba(239,68,68,0.32)] transition hover:bg-red-600 active:scale-[0.98]"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    Finalizar
                  </button>
                </div>
              </>
            )}

            {/* VISTA 4: DESINSTALACIÓN */}
            {step === "uninstall" && (
              <>
                <div className="my-auto flex flex-col gap-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-xl border border-red-500/30 bg-red-500/15 text-red-400">
                    <Trash2 className="h-6 w-6" />
                  </div>
                  <h2 className="text-xl font-bold text-white">Desinstalar Noxen</h2>
                  <p className="max-w-md text-xs leading-relaxed text-zinc-400">
                    Se eliminará el programa, los accesos directos del Menú Inicio y Escritorio,
                    y el registro en Windows de{" "}
                    <span className="font-mono text-zinc-300">
                      {info?.installedDir ?? info?.defaultDir}
                    </span>
                    .
                  </p>
                </div>

                <div className="flex items-center justify-end gap-3 border-t border-white/[0.07] pt-4">
                  <button
                    type="button"
                    onClick={() => appWindow.close()}
                    className="h-10 rounded-xl border border-white/[0.09] bg-[#18181f] px-5 text-xs font-medium text-zinc-300 transition hover:bg-white/[0.08]"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    onClick={handleUninstall}
                    className="flex h-10 items-center gap-2 rounded-xl bg-red-600 px-5 text-xs font-semibold text-white transition hover:bg-red-500 active:scale-[0.98]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Desinstalar ahora
                  </button>
                </div>
              </>
            )}

            {step === "uninstalling" && (
              <div className="my-auto flex flex-col gap-5 rounded-2xl border border-white/[0.07] bg-[#0c0c10]/80 p-6">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-bold text-white">{progress.stage}</h2>
                  <span className="font-mono text-xl font-bold text-red-400">
                    {progress.percent}%
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full border border-white/[0.08] bg-[#141419]">
                  <div
                    className="h-full rounded-full bg-red-500 transition-all duration-200"
                    style={{ width: `${progress.percent}%` }}
                  />
                </div>
                <p className="text-xs text-zinc-400">{progress.detail}</p>
              </div>
            )}

            {step === "uninstalled" && (
              <>
                <div className="my-auto flex flex-col items-center text-center">
                  <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-emerald-500/35 bg-emerald-500/15 text-emerald-400">
                    <Check className="h-7 w-7" />
                  </div>
                  <h2 className="text-xl font-bold text-white">Noxen ha sido desinstalado</h2>
                  <p className="mt-1.5 text-xs text-zinc-400">
                    Todos los archivos del programa y accesos directos fueron removidos.
                  </p>
                </div>
                <div className="flex justify-end border-t border-white/[0.07] pt-4">
                  <button
                    type="button"
                    onClick={handleCloseUninstalled}
                    className="h-10 rounded-xl bg-[#18181f] border border-white/10 px-6 text-xs font-semibold text-white transition hover:bg-white/15"
                  >
                    Cerrar
                  </button>
                </div>
              </>
            )}
          </div>
        </main>
      </div>
    </div>
  );
}