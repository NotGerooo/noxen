# NOXEN

Launcher de Minecraft moderno, modular y ultraligero construido con Tauri v2 y React 19.

Versión actual: 0.1.9

## Stack Tecnológico
- **Core & OS:** Tauri v2, Rust 2021, Windows API (Win32).
- **Frontend:** React 19, TypeScript, Tailwind CSS v4, Lucide Icons, Skinview3D.
- **Build Tooling:** Vite, Cargo.
- **Fuentes de contenido:** Modrinth API v2, CurseForge API.

---

## Arquitectura y Estructura
```text
noxen/
├── src/                    # Frontend React 19 + TypeScript
│   ├── App.tsx             # Shell principal, sidebars, ruteo y tooltips globales
│   ├── InstancesPage.tsx   # Biblioteca, visor de instancias y carpetas de mods
│   ├── ContentHub.tsx      # Navegador de modpacks, mods y shaders
│   ├── SkinsPage.tsx       # Visor 3D y administracion de cuentas offline
│   ├── SettingsModal.tsx   # Preferencias de tema, GPU, Java y personalizacion
│   └── *.css               # Hojas de estilo modulares (sk-shell, sk-instances, etc.)
├── src-tauri/              # Backend Rust / Tauri
│   ├── src/lib.rs          # Comandos IPC, descarga, tracking de playtime y proceso
│   ├── Cargo.toml          # Dependencias nativas de Rust
│   └── tauri.conf.json     # Configuracion de permisos, ventanas y bundling
└── README.md
```

---

## Reglas Maestras para Asistentes de IA (Prompt Maestro)

Toda IA que genere scripts, código o parches en este repositorio DEBE acatar estrictamente estas 10 directrices:

1. **Comando Único Atómico:** Todo cambio debe entregarse dentro de un único bloque PowerShell `& { ... }` cerrado, listo para copiar y pegar.
2. **Prohibición de Here-Strings:** PROHIBIDO usar `@'...'@` o `@"...""@`. El código multilínea se define mediante arrays `@('line1', 'line2') -join "`n"`.
3. **Velocidad de Compilación y Validación:**
   - **Cambios de Frontend (`src/`):** Validar ÚNICAMENTE con `npm run build` (3 a 5 seg).
   - **Cambios de Backend (`src-tauri/`):** Validar con `cargo check --manifest-path src-tauri/Cargo.toml` (5 a 10 seg).
   - **Prohibido `tauri build` en desarrollo:** `npm run tauri build` se ejecutará EXCLUSIVAMENTE cuando el usuario solicite un release oficial o bump de versión.
4. **Extracción Quirúrgica en un Solo Turno:** Cuando la IA requiera inspeccionar archivos del usuario, debe solicitar todo en **un único prompt y un único comando**, acotando estrictamente el volcado a lo necesario (**20.000 a 40.000 tokens reales máximo**). Prohibido fragmentar la petición en múltiples turnos.
5. **Cero Código Resumido:** Prohibido emitir comentarios como `// resto del codigo sin cambios` o código incompleto. Los reemplazos se hacen con anclas exactas (`IndexOf` ordinal).
6. **Manejo Seguro de Archivos:** Usar codificación UTF-8 sin BOM (`[System.Text.UTF8Encoding]::new($false)`) para evitar corrupción de acentos y caracteres especiales.
7. **Procesos en Segundo Plano:** Comandos externos lanzados desde Rust en Windows deben incluir `.creation_flags(0x08000000)` (`CREATE_NO_WINDOW`) para evitar consolas emergentes indeseadas.
8. **Variables Sensibles a Mayúsculas:** En PowerShell las variables no distinguen mayúsculas de minúsculas (`$u` y `$U` son la misma variable). Usar nombres descriptivos (`$enc`, `$filePath`, `$target`).
9. **Manejo de Errores con Portapapeles:** En caso de fallo en la compilación, copiar automáticamente las últimas 150 líneas de error al portapapeles con `Set-Clipboard`.
10. **Auto-commit y Push:** Si la validación pasa con éxito (`$LASTEXITCODE -eq 0`), ejecutar `git add`, `git commit -m "..."` y `git push origin main` automáticamente.