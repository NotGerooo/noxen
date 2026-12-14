# Noxen Launcher

<p align="center">
  <img src="src-tauri/icons/128x128.png" alt="Noxen Logo" width="88" height="88" style="border-radius: 22px;" />
</p>

<p align="center">
  <strong>Launcher de Minecraft moderno, modular y ultraligero para Windows.</strong><br>
  Construido con Tauri v2, Rust, React 19, TypeScript y Tailwind CSS v4.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Versi%C3%B3n-0.1.1%20Beta-ef4444?style=flat-square" alt="Version" />
  <img src="https://img.shields.io/badge/Plataforma-Windows%20x64-18181b?style=flat-square&logo=windows" alt="Platform" />
  <img src="https://img.shields.io/badge/Tauri-v2-24c8db?style=flat-square&logo=tauri" alt="Tauri" />
  <img src="https://img.shields.io/badge/React-19-61dafb?style=flat-square&logo=react" alt="React" />
  <img src="https://img.shields.io/badge/Rust-2021-f97316?style=flat-square&logo=rust" alt="Rust" />
  <img src="https://img.shields.io/badge/Licencia-GPL--3.0-10b981?style=flat-square" alt="License" />
</p>

---

## Características Principales

- **Estética OLED & Graphite:** Interfaz inmersiva con bordes limpios, resplandor cósmico personalizable (*Nebulosa, Aurora, Supernova*) y diseño optimizado para monitores modernos.
- **Soporte Multiversión y Modloaders:** Creación y arranque directo de instancias para **Vanilla, Fabric, Forge, NeoForge y Quilt**.
- **Explorador Nativo de Modrinth & CurseForge:** Búsqueda, filtrado e instalación con un clic de mods, modpacks, shaders, paquetes de texturas y datapacks.
- **Instalador Automático de Dependencias:** Al añadir cualquier mod, Noxen resuelve y descarga sus dependencias requeridas en cascada, notificándolo con una tarjeta decorada con iconos.
- **Importador Universal Multiformato:** Compatible con paquetes `.noxen`, `.skpack` (SKlauncher, directo o empaquetado en `.zip`), `.mrpack` (Modrinth) y `.zip` de CurseForge / Prism / MultiMC.
- **Entorno Java Inteligente y Cero Consolas:** Detección de Java local y descarga desatendida de runtimes oficiales de **Eclipse Adoptium (Java 8, 17 y 21)**. Procesos de comprobación y ejecución con flags nativos de Windows (`CREATE_NO_WINDOW`) para evitar consolas negras intrusivas.
- **Actualizaciones Silenciosas en 1 Clic:** Detección automática de nuevas versiones conectada a GitHub Releases con reemplazo local de binarios y reinicio automático.
- **Instalador Temático `Noxen-Setup.exe`:** Setup *frameless* independiente que embebe la aplicación, crea accesos directos, registra la app en Windows y añade el desinstalador limpio en Ajustes.

---

## Arquitectura del Proyecto

```text
C:\Users\geron\NOXEN\
├── src\                      # Frontend React 19 + TypeScript + Tailwind CSS v4
│   ├── App.tsx               # Shell principal, gestor de vistas y toasts de mods
│   ├── InstancesPage.tsx     # Vista de instancias, contenido, mundos y exportación
│   ├── ModsPage.tsx          # Catálogo e instalación Modrinth / CurseForge
│   ├── SettingsModal.tsx     # Configuración de memoria, Java, temas y desinstalador
│   └── UpdateModal.tsx       # Pantalla dedicada de actualización automática
├── src-tauri\                # Backend en Rust (Tauri v2)
│   ├── src\lib.rs            # Motor de arranque, JRE auto-download, APIs y updater
│   └── tauri.conf.json       # Configuración nativa de ventana y empaquetado
└── noxen-setup\              # Subproyecto del instalador independiente
    ├── payload.zip           # Contiene noxen.exe compilado embebido vía Rust
    ├── src\App.tsx           # UI frameless del instalador y desinstalador
    └── src-tauri\src\lib.rs  # Lógica de extracción, shortcuts y registro de Windows
```

---

## Compilación y Desarrollo

### Requisitos previos
- Node.js 20+ y npm
- Rust (Toolchain estable `msvc` x64)
- WebView2 Runtime (incluido por defecto en Windows 10/11)

### Modo desarrollo
```powershell
npm run tauri dev
```

### Compilación de producción
```powershell
# Compila Noxen Launcher release
npm run tauri build

# Empaqueta y genera Noxen-Setup.exe
cd noxen-setup
Compress-Archive -Path "..\src-tauri\target\release\noxen.exe" -DestinationPath ".\payload.zip" -Force
npm run tauri build
Copy-Item "src-tauri\target\release\noxen-setup.exe" "..\Noxen-Setup.exe" -Force
```

---

## Directrices para Asistentes de IA / Prompt Maestro

> **ATENCIÓN PARA CUALQUIER MODELO DE IA QUE TRABAJE EN ESTE REPOSITORIO:**  
> Sigue estas reglas estrictas para garantizar compatibilidad con el entorno de desarrollo del creador:

1. **REGLA SUPREMA: UN SOLO COMANDO POWERSHELL ATÓMICO (`& { ... }`)**
   - Todo código, parche, creación de archivos, pruebas o compilación debe entregarse **para copiar y pegar en un único bloque de PowerShell (`& { ... }`)**.
   - No des instrucciones fragmentadas ni pidas al usuario crear o modificar archivos manualmente línea por línea.
   - El script debe encargarse de leer, respaldar (`.bak`), reemplazar de forma exacta con codificación `UTF-8 sin BOM`, compilar (`npm run tauri build`) y dejar los ejecutables listos.

2. **PREVENCIÓN ESTRICTA DEL BLOQUEO `>>` EN TERMINAL**
   - Queda terminantemente prohibido usar bloques here-string `@' ... '@` que puedan quedar abiertos o desalineados al pegarse en Windows Terminal.
   - Toda escritura multilínea debe hacerse mediante arrays de strings `@(...)` o decodificación limpia para que nunca salgan las flechas de continuación (`>>`).

3. **EXTRACCIÓN SILENCIOSA VÍA PORTAPAPELES (SIN SPAM EN CONSOLA)**
   - Cuando necesites inspeccionar archivos, logs, fragmentos de código o estructuras comprimidas de la PC del usuario, **nunca imprimas bloques largos en la consola**.
   - Genera siempre un script compacto que filtre la información requerida y la guarde directo en el portapapeles mediante `Set-Clipboard`, para que el usuario solo tenga que presionar `Ctrl + V`.

4. **DISEÑO LIMPIO Y CERO SATURACIÓN DE EMOJIS**
   - Mantén una comunicación técnica, sobria y profesional.
   - Evita el uso excesivo de emojis, stickers decorativos o respuestas visualmente recargadas. Prioriza tablas Markdown limpias, bloques de código exactos e iconografía SVG sutil.

5. **PRECISIÓN Y CERO CÓDIGO RESUMIDO**
   - Prohibido usar comentarios de omisión tipo `// ... resto del código`. Entrega funciones y componentes íntegros o reemplazos de texto/regex quirúrgicos basados en anclas inequívocas.
   - Evita expresiones regulares con comodines infinitos voraces (`[\\s\\S]*?`) que provoquen bloqueos por backtracking en PowerShell; prioriza reemplazos literales o delimitación por índices (`IndexOf`).

6. **NORMAS TÉCNICAS DEL BACKEND (RUST / WINDOWS)**
   - Cualquier invocación a procesos Win32 (`Command::new`) para comandos auxiliares (`where.exe`, `java -version`, hooks, apertura de URLs o Minecraft) **debe** incluir `command.creation_flags(0x08000000)` bajo `#[cfg(target_os = "windows")]` para impedir consolas negras en pantalla.
   - La gestión de Java no debe asumir que el usuario tiene el JRE instalado en el sistema: debe recurrir a `ensure_java_for_mc` para auto-descargar Eclipse Adoptium si falta la versión requerida (8, 17 o 21).

7. **NORMAS TÉCNICAS DEL FRONTEND (REACT 19 / UI)**
   - Respetar la identidad gráfica OLED / Grafito de Noxen: fondo oscuro puro (`#09090c` / `#101014`), acento carmesí (`#ef4444`) o presets del usuario, bordes tenues `rgba(255, 255, 255, 0.08)` y soporte sin cortes para el logo oficial de `NoxenLogo.tsx`.
   - Menús emergentes y popovers deben incluir escuchas de cierre al hacer clic exterior (`mousedown`) o pulsar `Escape`.

8. **AUTO-PUSH EXCLUSIVO TRAS COMPILACIÓN EXITOSA**
   - Cada vez que un comando modifique y compile código exitosamente (`npm run tauri build` con código de salida 0), debe incluir al final la sincronización automática a GitHub (`git add`, `git commit` y `git push origin main`).
   - Si la compilación falla con cualquier error, **queda terminantemente prohibido subir cambios a Git**, garantizando que el repositorio remoto contenga únicamente código probado y funcional.
   - Las Releases oficiales (`gh release`) se publicarán únicamente cuando el creador lo indique expresamente.

9. **AUTO-CAPTURA DE ERRORES AL PORTAPAPELES Y REGLA DE NO REGRESIÓN**
   - Todo comando o script de compilación (`npm run tauri build`, `cargo build`, etc.) debe capturar automáticamente la salida de error en caso de fallo y guardarla directo en el portapapeles mediante `Set-Clipboard`, notificando al usuario que solo debe presionar `Ctrl + V` para pegarlo.
   - La IA receptora tiene la **obligación estricta** de analizar a profundidad la causa raíz del diagnóstico del compilador (tipos, préstamos, imports, macros o sintaxis), verificar el contexto completo y proveer una solución integral y definitiva. Queda prohibido aplicar parches provisionales o suposiciones que generen errores en cascada.

---

## Licencia

Distribuido bajo licencia GNU General Public License v3.0. Consulta `LICENSE` para más información.
