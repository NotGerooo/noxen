# Noxen Launcher

<p align="center">
  <img src="src-tauri/icons/128x128.png" alt="Noxen" width="80" height="80" style="border-radius: 20px;" />
</p>

<p align="center">
  <strong>Launcher de Minecraft moderno, modular y ultraligero para Windows.</strong><br>
  Tauri v2 · Rust · React 19 · TypeScript · Tailwind CSS v4
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Versi%C3%B3n-0.1.1%20Beta-ef4444?style=flat-square" alt="Version" />
  <img src="https://img.shields.io/badge/Windows-x64-18181b?style=flat-square&logo=windows" alt="Platform" />
  <img src="https://img.shields.io/badge/Licencia-GPL--3.0-10b981?style=flat-square" alt="License" />
</p>

---

## Características

- **Estética OLED / Graphite:** Ventana frameless con bordes limpios y resplandor cósmico personalizable.
- **Soporte Multiversión:** Vanilla, Fabric, Forge, NeoForge y Quilt con gestión limpia de instancias.
- **Modrinth & CurseForge:** Búsqueda e instalación de mods con resolución e instalación automática de dependencias.
- **Importador Universal:** Compatible con `.noxen`, `.skpack` (SKlauncher en `.zip` o directo), `.mrpack` y `.zip`.
- **Java Automático & Zero Consolas:** Auto-descarga Adoptium JRE (8/17/21) si falta y oculta ventanas CMD con `CREATE_NO_WINDOW`.
- **Auto-actualizador:** Pantalla dedicada de actualización silenciosa conectada a GitHub Releases.
- **Instalador temático:** `Noxen-Setup.exe` independiente con accesos directos, registro en Windows y desinstalador.

---

## Compilación

```powershell
# Desarrollo
npm run tauri dev

# Producción (Launcher + Setup)
npm run tauri build
cd noxen-setup; Compress-Archive -Path "..\src-tauri\target\release\noxen.exe" -DestinationPath ".\payload.zip" -Force; npm run tauri build; Copy-Item "src-tauri\target\release\noxen-setup.exe" "..\Noxen-Setup.exe" -Force
```

---

## Directrices para Asistentes de IA (Prompt Maestro)

> **RAW sin HTML previo:** `https://raw.githubusercontent.com/NotGerooo/noxen/main/README.md`

1. **UN SOLO COMANDO POWERSHELL ATÓMICO (`& { ... }`):** Todo código, parche, prueba o build debe entregarse listo para copiar y pegar en un único bloque de PowerShell. Prohibido dar instrucciones fragmentadas o pedir editar archivos manualmente.
2. **PREVENCIÓN DE BLOQUEO `>>`:** Prohibido usar here-strings `@'...'@`. Usar arrays de líneas `@(...)` o delimitación segura para evitar el modo de entrada multilínea en terminal.
3. **EXTRACCIÓN SILENCIOSA VÍA PORTAPAPELES:** Para inspeccionar código o archivos locales, nunca imprimirlos enteros en la consola; generar un script que guarde la información en el portapapeles con `Set-Clipboard` para pegar con `Ctrl+V`. Además, cuando el asistente necesite solicitar código o contexto local, debe pedir todo en **un único prompt y un único comando** (prohibido hacer peticiones fragmentadas en varios turnos) y acotar la extracción estrictamente a lo necesario para la tarea actual (**20.000 a 40.000 tokens máximo**).
4. **DISEÑO LIMPIO Y CERO SATURACIÓN DE EMOJIS:** Mantener tono técnico, sobrio y profesional. Usar iconografía SVG sutil y evitar emojis decorativos excesivos.
5. **CERO CÓDIGO RESUMIDO:** Prohibido usar `// ... resto del código`. Entregar funciones íntegras o reemplazos quirúrgicos con anclas exactas (`IndexOf`). No usar regex voraces `[\s\S]*?` que congelen PowerShell.
6. **BACKEND RUST / WIN32:** Todo proceso auxiliar (`Command::new`) debe llevar `creation_flags(0x08000000)` en Windows para evitar consolas negras. Usar `ensure_java_for_mc` para auto-descarga de Java.
7. **FRONTEND REACT 19:** Respetar la paleta OLED grafito (`#09090c` / `#101014`), acento `#ef4444` y logo oficial `NoxenLogo.tsx`. Los menús y popovers deben cerrarse al hacer clic fuera (`mousedown`) o con `Escape`.
8. **AUTO-PUSH TRAS COMPILACIÓN EXITOSA:** Si `npm run tauri build` sale con código 0, sincronizar automáticamente a GitHub (`git push origin main`). Si falla, jamás subir nada para proteger el repositorio.
9. **AUTO-CAPTURA DE ERRORES & DIAGNÓSTICO DEFINITIVO:** Si la compilación falla, el script debe copiar el error del compilador al portapapeles con `Set-Clipboard`. La IA receptora está obligada a diagnosticar la causa raíz sin parches provisionales que creen errores en cascada.

---

## Licencia

GNU General Public License v3.0 (`LICENSE`).
