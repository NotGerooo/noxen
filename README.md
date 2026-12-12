<div align="center">
  <h1>🚀 NOXEN Launcher</h1>
  <p><b>Un launcher moderno, rápido y elegante para Minecraft, inspirado en Modrinth y SKlauncher.</b></p>
  <p>
    <img src="https://img.shields.io/badge/Status-Beta%20v0.1.0-purple?style=flat-square" alt="Status">
    <img src="https://img.shields.io/badge/Tauri-v2-blue?style=flat-square" alt="Tauri">
    <img src="https://img.shields.io/badge/React-19-cyan?style=flat-square" alt="React">
    <img src="https://img.shields.io/badge/TypeScript-Strict-blue?style=flat-square" alt="TypeScript">
    <img src="https://img.shields.io/badge/Rust-Backend-orange?style=flat-square" alt="Rust">
  </p>
</div>

---

## ✨ Características Principales

- 🎨 **Interfaz Moderna y Fluida (Estilo OLED / Graphite)**: Diseño limpio con widgets flotantes redondeados, efectos de fondo cósmico personalizables (*Nebulosa, Aurora, Supernova*) y barra lateral tipo widget.
- 📦 **Gestor Avanzado de Instancias**: Soporte para Vanilla, Fabric, Forge, NeoForge y Quilt. Incluye creación minimalista, avatares y logos personalizados con subida de imágenes locales, y duplicado de perfiles.
- 🔍 **Centro de Contenido Integrado (Modrinth & CurseForge)**: Búsqueda avanzada de Modpacks (`.mrpack` y `.zip`), Mods, Resource Packs, Shaders y Data Packs con instalación en 1 clic y paginación real.
- 👤 **Sistemas 3D de Skins y Cuentas Offline**: Visor interactivo 3D WebGL con animaciones (*Quieto, Caminar, Correr*), soporte para 9 skins oficiales HD de Mojang, capas, importador por nick de Minecraft y gestión multicuenta.
- 🛡️ **Motor Universal de Skins In-Game (`-javaagent`)**: Inyección nativa en segundo plano compatible con cualquier versión (desde 1.7 hasta 26.4+) y cargador, sin ensuciar la carpeta `mods/` de las instancias.
- ⚡ **Herramientas de Instancia**: Pestañas integradas para gestionar Mundos (`saves/`), Galería con lightbox (`screenshots/`), Explorador de Archivos y Consola en vivo (`latest.log`).

---

## 🛠️ Stack Tecnológico

- **Desktop Framework**: [Tauri v2](https://tauri.app/) (Ligero, seguro y basado en WebView2).
- **Frontend**: React 19, TypeScript, Vite y Lucide Icons.
- **Estilos**: Tailwind CSS con sistema modular customizado (`sk-shell.css`, `sk-content.css`, `sk-instances.css`, `sk-skins.css`).
- **Renderizado 3D**: `skinview3d` (Three.js optimizado).
- **Backend**: Rust (`noxen_lib`) para gestión de archivos, descargas concurrentes en lote, compresión ZIP y ejecución segura de procesos JVM.

---

## 🚀 Guía de Desarrollo Local

Asegúrate de tener instalado [Node.js](https://nodejs.org/), [Rust](https://www.rust-lang.org/) y las herramientas de compilación de Tauri.

1. **Clonar el repositorio:**
   ```bash
   git clone https://github.com/NotGerooo/noxen.git
   cd noxen
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$enc = [System.Text.UTF8Encoding]::new($false)

$readme = @'
# NOXEN Launcher

Un launcher moderno, rápido y elegante para Minecraft, inspirado en Modrinth y SKlauncher.

- Status: Beta v0.1.0
- Stack: Tauri v2 + React 19 + TypeScript + Rust

## Características Principales
- Interfaz Moderna y Fluida (Estilo OLED / Graphite) con widgets flotantes.
- Gestor Avanzado de Instancias para Vanilla, Fabric, Forge, NeoForge y Quilt.
- Centro de Contenido Integrado (Modrinth & CurseForge) con instalación en 1 clic.
- Sistema 3D de Skins y Cuentas Offline con visor WebGL interactivo.
- Motor Universal de Skins In-Game (-javaagent) sin modificar la carpeta mods/.
- Herramientas de Instancia: Mundos, Galería, Archivos y Consola en vivo.

## Stack Tecnológico
- Desktop Framework: Tauri v2
- Frontend: React 19, TypeScript, Vite
- Renderizado 3D: skinview3d
- Backend: Rust (noxen_lib)

## Licencia
MIT