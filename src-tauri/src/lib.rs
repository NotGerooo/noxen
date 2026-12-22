mod models;
mod utils;
mod stores;
mod java;
mod instances;
mod noxen_pack;
mod launch;
mod content;
mod system;

use tauri::AppHandle;
use utils::show_main_window;

#[tauri::command]
fn take_install_prefs(_app: AppHandle) -> Result<Option<serde_json::Value>, String> {
    let Ok(exe) = std::env::current_exe() else { return Ok(None); };
    let Some(dir) = exe.parent() else { return Ok(None); };
    let prefs_path = dir.join("install-prefs.json");
    if !prefs_path.exists() { return Ok(None); }
    let parsed = std::fs::read(&prefs_path).ok().and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok());
    let applied_path = dir.join("install-prefs.applied.json");
    let _ = std::fs::remove_file(&applied_path);
    if std::fs::rename(&prefs_path, &applied_path).is_err() { let _ = std::fs::remove_file(&prefs_path); }
    Ok(parsed)
}
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let http_client = reqwest::Client::builder()
        .user_agent(concat!("NOXEN/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(std::time::Duration::from_secs(15))
        .pool_max_idle_per_host(10)
        .build()
        .unwrap_or_else(|_| reqwest::Client::new());

    tauri::Builder::default()
        .manage(http_client)
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            use tauri::{
                menu::{Menu, MenuItem, PredefinedMenuItem},
                tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
            };
            let open_item = MenuItem::with_id(app, "open", "Abrir NOXEN", true, None::<&str>)?;
            let sep = PredefinedMenuItem::separator(app)?;
            let quit_item = MenuItem::with_id(app, "quit", "Salir", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open_item, &sep, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::with_id("noxen-tray")
                .tooltip("NOXEN Launcher")
                .menu(&menu)
                .show_menu_on_left_click(false)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => show_main_window(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
                if let Some(win) = tauri::Manager::get_webview_window(app, "main") {
                    let _ = win.set_icon(icon.clone());
                }
            }
            let _tray = tray_builder.build(app)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            stores::load_mod_folders,
            stores::save_mod_folders,
            stores::load_mod_order,
            stores::save_mod_order,
            stores::load_accounts_store,
            stores::save_accounts_store,
            stores::load_instance_tabs,
            stores::save_instance_tabs,
            stores::load_modpack_meta,
            stores::save_modpack_meta,
            stores::load_keybind_combos,
            stores::save_keybind_combos,
            stores::load_custom_icons,
            stores::save_custom_icons,
            stores::load_launcher_settings,
            stores::save_launcher_settings,
            stores::get_game_directory,
            instances::load_instances,
            instances::save_instances,
            java::detect_java,
            java::validate_java,
            launch::get_minecraft_versions,
            launch::install_vanilla,
            launch::install_instance,
            launch::instance_installed,
            launch::launch_instance,
            content::search_modrinth_mods,
            content::search_modrinth_paged,
            content::get_modrinth_versions,
            content::install_modrinth_mod,
            content::install_modrinth_modpack,
            content::get_modrinth_author_avatar,
            instances::list_instance_worlds,
            instances::list_instance_screenshots,
            instances::list_instance_files,
            instances::delete_instance_entry,
            instances::read_instance_log,
            instances::sync_instance_mods,
            instances::toggle_instance_mod_file,
            launch::save_offline_skin_files,
            launch::fetch_texture_data_url,
            launch::fetch_mc_player_skin,
            content::search_curseforge_paged,
            content::get_curseforge_versions,
            content::get_curseforge_categories,
            content::install_curseforge_file,
            content::install_curseforge_modpack,
            content::get_curseforge_project_details,
            content::get_curseforge_file_changelog,
            content::update_modpack_instance,
            instances::get_instance_directory,
            instances::ensure_instance_directory,
            instances::rename_instance_directory,
            instances::duplicate_instance_directory,
            instances::delete_instance_directory,
            instances::pick_import_file,
            instances::pick_import_folder,
            instances::pick_export_noxen_path,
            instances::inspect_import_source,
            instances::import_instance_package,
            instances::export_instance_noxen,
            instances::sync_instance_folder_meta,
            instances::get_instance_folder_icons,
            instances::open_folder_in_explorer,
            instances::open_instance_folder_in_explorer,
            java::pick_java_executable,
            instances::get_instance_options_status,
            instances::copy_instance_options_txt,
            system::is_uninstaller_available,
            system::launch_uninstaller,
            system::check_app_update,
            system::download_and_apply_update,
            system::open_external_url,
            instances::get_playtime_stats,
            instances::read_instance_keybinds,
            instances::get_launch_instance_arg,
            instances::create_instance_shortcut,
            instances::save_instance_keybinds,
            system::collect_diagnostic_report,
            system::copy_text_to_clipboard,
            system::sync_windows_app_icons,
            take_install_prefs
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
