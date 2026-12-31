mod models;
mod utils;
mod stores;
mod java;
mod instances;
mod options_txt;
mod mc_icons;
mod noxen_pack;
mod launch;
mod content;
mod system;
mod noxen_auth;
mod noxen_social;
mod ms_auth;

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
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            for arg in argv {
                if arg.to_ascii_lowercase().starts_with("noxen://") {
                    let h = app.clone();
                    let url = arg.clone();
                    tauri::async_runtime::spawn(async move {
                        noxen_auth::handle_deep_link_url(&h, &url).await;
                    });
                }
            }
            show_main_window(app);
        }))
        .manage(http_client)
        .manage(noxen_auth::NoxenAuthState::default())
        .manage(ms_auth::MsAuthState::default())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_deep_link::init())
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
            #[cfg(desktop)]
            {
                use tauri_plugin_deep_link::DeepLinkExt;
                let _ = app.deep_link().register_all();
                let dl_handle = app.handle().clone();
                app.deep_link().on_open_url(move |event| {
                    for u in event.urls() {
                        let s = u.to_string();
                        if s.to_ascii_lowercase().starts_with("noxen://") {
                            let h = dl_handle.clone();
                            tauri::async_runtime::spawn(async move {
                                noxen_auth::handle_deep_link_url(&h, &s).await;
                            });
                        }
                    }
                    show_main_window(&dl_handle);
                });
                for arg in std::env::args().skip(1) {
                    if arg.to_ascii_lowercase().starts_with("noxen://") {
                        let h = app.handle().clone();
                        tauri::async_runtime::spawn(async move {
                            noxen_auth::handle_deep_link_url(&h, &arg).await;
                        });
                    }
                }
            }
            noxen_auth::spawn_session_bootstrap_and_refresh_loop(app.handle().clone());
            ms_auth::spawn_ms_bootstrap(app.handle().clone());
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
            launch::force_close_instance,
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
            options_txt::read_instance_options,
            options_txt::save_instance_options,
            options_txt::load_global_game_options,
            options_txt::save_global_game_options,
            options_txt::apply_global_options_to_new_instance,
            mc_icons::extract_mc_icon_assets,
            mc_icons::load_rendered_mc_icons,
            mc_icons::save_rendered_mc_icons,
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
            noxen_auth::noxen_auth_get_state,
            noxen_auth::noxen_auth_start_login,
            noxen_auth::noxen_auth_cancel_login,
            noxen_auth::noxen_auth_refresh,
            noxen_auth::noxen_auth_logout,
            noxen_auth::noxen_unlink_microsoft,
            noxen_auth::noxen_link_current_microsoft,
            ms_auth::ms_auth_get_state,
            ms_auth::ms_auth_start_login,
            ms_auth::ms_auth_cancel_login,
            ms_auth::ms_auth_refresh,
            ms_auth::ms_auth_logout,
            ms_auth::ms_apply_web_skin,
            noxen_social::social_search_user,
            noxen_social::social_get_overview,
            noxen_social::social_send_friend_request,
            noxen_social::social_accept_friend_request,
            noxen_social::social_delete_friendship,
            noxen_social::social_block_user,
            noxen_social::social_unblock_user,
            noxen_social::social_list_my_shared,
            noxen_social::social_preview_publish,
            noxen_social::social_publish_instance,
            noxen_social::social_update_shared_visibility,
            noxen_social::social_delete_shared_instance,
            noxen_social::social_get_friend_profile,
            noxen_social::social_lookup_by_code,
            noxen_social::social_install_shared_instance,
            noxen_social::social_get_share_settings,
            noxen_social::social_set_global_visibility,
            noxen_social::social_sync_all_instances,
            noxen_social::social_get_unread_counts,
            noxen_social::social_list_messages,
            noxen_social::social_send_message,
            noxen_social::social_mark_messages_read,
            noxen_social::social_delete_message,
            noxen_social::social_send_instance_message,
            noxen_social::social_send_screenshot_message,
            noxen_social::social_sign_chat_image,
            noxen_social::social_get_shared_instance_details,
            instances::list_all_screenshots,
            instances::read_screenshot_data_url,
            take_install_prefs
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
