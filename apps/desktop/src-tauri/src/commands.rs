use crate::models::{
    AppError, Batch, ExportFormat, FileKind, NotifyKind, Prefs, RunRef, SaveResult, SourceRoot,
    WatchChangedEvent,
};
use crate::prefs;
use crate::state::AppState;
use enxame_disk::security::atomic_write;
use std::path::PathBuf;
use std::sync::mpsc;
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_dialog::{DialogExt, FilePath};
use tauri_plugin_notification::NotificationExt;

pub const WATCH_EVENT_NAME: &str = "enxame://watch-changed";

fn sanitize_suggested_name(suggested: &str, format: ExportFormat) -> String {
    let ext = match format {
        ExportFormat::Html => "html",
        ExportFormat::Json => "json",
    };

    let base_only = suggested
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("enxame-export");

    let mut clean: String = base_only
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.'))
        .collect();
    clean = clean.trim_matches('.').to_string();
    if clean.is_empty() {
        clean = "enxame-export".to_string();
    }
    let suffix = format!(".{ext}");
    if !clean.to_ascii_lowercase().ends_with(&suffix) {
        clean.push_str(&suffix);
    }
    clean
}

fn file_path_to_pathbuf(fp: FilePath) -> Result<PathBuf, AppError> {
    fp.into_path().map_err(|_| AppError::DialogError)
}

#[tauri::command(rename_all = "camelCase")]
pub async fn pick_source(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<SourceRoot>, AppError> {
    let (tx, rx) = mpsc::sync_channel(1);
    let mut builder = app.dialog().file();
    if let Some(win) = app.get_webview_window("main") {
        builder = builder.set_parent(&win);
    }
    builder.pick_folder(move |selected| {
        let _ = tx.send(selected);
    });

    let picked = tauri::async_runtime::spawn_blocking(move || rx.recv())
        .await
        .map_err(|_| AppError::DialogError)?
        .map_err(|_| AppError::DialogError)?;

    let Some(folder) = picked else {
        return Ok(None);
    };

    let path = file_path_to_pathbuf(folder)?;
    let mut sources = state.sources.lock().map_err(|_| AppError::Io)?;
    let root = sources.add_source(&state.app_data_dir, &path, false)?;
    Ok(Some(root))
}

#[tauri::command(rename_all = "camelCase")]
pub fn list_sources(state: State<'_, AppState>) -> Result<Vec<SourceRoot>, AppError> {
    let sources = state.sources.lock().map_err(|_| AppError::Io)?;
    Ok(sources.list_sources())
}

#[tauri::command(rename_all = "camelCase")]
pub fn revoke_source(source_id: String, state: State<'_, AppState>) -> Result<(), AppError> {
    {
        let mut watcher = state.watcher.lock().map_err(|_| AppError::WatchError)?;
        watcher.stop_if_source(&source_id);
    }
    let mut sources = state.sources.lock().map_err(|_| AppError::Io)?;
    sources.revoke_source(&state.app_data_dir, &source_id)?;
    Ok(())
}

#[tauri::command(rename_all = "camelCase")]
pub fn list_runs(source_id: String, state: State<'_, AppState>) -> Result<Vec<RunRef>, AppError> {
    let mut sources = state.sources.lock().map_err(|_| AppError::Io)?;
    sources.list_runs(&source_id)
}

#[tauri::command(rename_all = "camelCase")]
pub fn read_batch(
    source_id: String,
    run_key: String,
    file: FileKind,
    offset: u64,
    max_bytes: usize,
    state: State<'_, AppState>,
) -> Result<Batch, AppError> {
    let mut sources = state.sources.lock().map_err(|_| AppError::Io)?;
    sources.read_batch(&source_id, &run_key, file, offset, max_bytes)
}

#[tauri::command(rename_all = "camelCase")]
pub fn watch(
    source_id: String,
    run_key: String,
    generation: u64,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), AppError> {
    let (root_dir, rel_dir, kind) = {
        let sources = state.sources.lock().map_err(|_| AppError::Io)?;
        sources.resolve_watch_target(&source_id, &run_key)?
    };

    let mut watcher = state.watcher.lock().map_err(|_| AppError::WatchError)?;
    let emit_app = app.clone();
    let on_change = move |generation_num| {
        let _ = emit_app.emit_to(
            "main",
            WATCH_EVENT_NAME,
            WatchChangedEvent {
                generation: generation_num,
            },
        );
    };
    watcher
        .start_watch(source_id, generation, &root_dir, &rel_dir, kind, on_change)
        .map_err(AppError::from)
}

#[tauri::command(rename_all = "camelCase")]
pub fn unwatch(state: State<'_, AppState>) -> Result<(), AppError> {
    let mut watcher = state.watcher.lock().map_err(|_| AppError::WatchError)?;
    watcher.stop_watch();
    Ok(())
}

#[tauri::command(rename_all = "camelCase")]
pub fn get_prefs(state: State<'_, AppState>) -> Result<Prefs, AppError> {
    let p = state.prefs.lock().map_err(|_| AppError::Io)?;
    Ok(p.clone())
}

#[tauri::command(rename_all = "camelCase")]
pub fn set_prefs(prefs: Prefs, state: State<'_, AppState>) -> Result<(), AppError> {
    prefs::save_prefs(&state.app_data_dir, &prefs)?;
    let mut guard = state.prefs.lock().map_err(|_| AppError::Io)?;
    *guard = prefs;
    Ok(())
}

#[tauri::command(rename_all = "camelCase")]
pub async fn save_export(
    suggested_name: String,
    format: ExportFormat,
    contents: String,
    app: AppHandle,
) -> Result<SaveResult, AppError> {
    let safe_name = sanitize_suggested_name(&suggested_name, format);
    let (filter_name, filter_ext) = match format {
        ExportFormat::Html => ("HTML", "html"),
        ExportFormat::Json => ("JSON", "json"),
    };

    let (tx, rx) = mpsc::sync_channel(1);
    let mut builder = app
        .dialog()
        .file()
        .set_file_name(&safe_name)
        .add_filter(filter_name, &[filter_ext]);
    if let Some(win) = app.get_webview_window("main") {
        builder = builder.set_parent(&win);
    }
    builder.save_file(move |selected| {
        let _ = tx.send(selected);
    });

    let picked = tauri::async_runtime::spawn_blocking(move || rx.recv())
        .await
        .map_err(|_| AppError::DialogError)?
        .map_err(|_| AppError::DialogError)?;

    let Some(file_path) = picked else {
        return Ok(SaveResult::Cancelled);
    };

    let dest = file_path_to_pathbuf(file_path)?;
    tauri::async_runtime::spawn_blocking(move || atomic_write(&dest, contents.as_bytes()))
        .await
        .map_err(|_| AppError::Io)??;

    Ok(SaveResult::Saved)
}

#[tauri::command(rename_all = "camelCase")]
pub fn notify(
    kind: NotifyKind,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<(), AppError> {
    let enabled = {
        let prefs = state.prefs.lock().map_err(|_| AppError::Io)?;
        prefs.notifications && prefs.notify_kinds.contains(&kind)
    };
    if !enabled {
        return Ok(());
    }

    let body = match kind {
        NotifyKind::Human => "Uma execução aguarda decisão humana.",
        NotifyKind::Quota => "Cota de agente atingida durante a execução.",
        NotifyKind::Blocked => "Uma tarefa está bloqueada e requer atenção.",
        NotifyKind::Signal => "Novo sinal registrado na execução.",
    };

    app.notification()
        .builder()
        .title("Enxame")
        .body(body)
        .show()
        .map_err(|_| AppError::NotificationError)?;

    Ok(())
}
