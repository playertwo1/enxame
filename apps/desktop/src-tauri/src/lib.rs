mod commands;
mod models;
mod prefs;
mod reader;
mod security;
mod sources;
mod state;
mod watcher;

use crate::state::AppState;
use tauri::Manager;
use tauri::webview::{NewWindowResponse, WebviewWindowBuilder};

fn is_app_url(url: &tauri::Url, dev_url: Option<&tauri::Url>) -> bool {
    if let Some(dev) = dev_url {
        if url.scheme() == dev.scheme()
            && url.host_str() == dev.host_str()
            && url.port_or_known_default() == dev.port_or_known_default()
        {
            return true;
        }
    }

    match url.scheme() {
        "tauri" => url.host_str() == Some("localhost"),
        "http" | "https" => url.host_str() == Some("tauri.localhost"),
        _ => false,
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let app_data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&app_data_dir)?;
            app.manage(AppState::init(app_data_dir));

            let dev_url: Option<tauri::Url> = if cfg!(debug_assertions) {
                app.config().build.dev_url.clone()
            } else {
                None
            };

            let win_cfg = app
                .config()
                .app
                .windows
                .first()
                .cloned()
                .ok_or_else(|| std::io::Error::other("missing main window config"))?;

            WebviewWindowBuilder::from_config(app.handle(), &win_cfg)?
                .on_navigation(move |url| is_app_url(url, dev_url.as_ref()))
                .on_new_window(|_url, _features| NewWindowResponse::Deny)
                .build()?;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::pick_source,
            commands::list_sources,
            commands::revoke_source,
            commands::list_runs,
            commands::read_batch,
            commands::watch,
            commands::unwatch,
            commands::get_prefs,
            commands::set_prefs,
            commands::save_export,
            commands::notify,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::is_app_url;

    #[test]
    fn blocks_remote_and_non_app_navigation_urls() {
        let app_tauri: tauri::Url = "tauri://localhost/index.html".parse().unwrap();
        let app_win_http: tauri::Url = "http://tauri.localhost/".parse().unwrap();
        let app_win_https: tauri::Url = "https://tauri.localhost/assets/x.js".parse().unwrap();
        let remote: tauri::Url = "https://example.com/".parse().unwrap();
        let file_url: tauri::Url = "file:///C:/Windows/win.ini".parse().unwrap();
        let js_url: tauri::Url = "javascript:alert(1)".parse().unwrap();

        assert!(is_app_url(&app_tauri, None));
        assert!(is_app_url(&app_win_http, None));
        assert!(is_app_url(&app_win_https, None));
        assert!(!is_app_url(&remote, None));
        assert!(!is_app_url(&file_url, None));
        assert!(!is_app_url(&js_url, None));
    }
}
