use crate::models::{AppError, RunKind, RunRef, SourceKind, SourceRoot};
use enxame_disk::DiscoveredRun;
use enxame_disk::security::{
    atomic_write, is_reparse_point, path_is_safe_non_reparse, system_time_to_ms,
    validate_component, validate_root_dir,
};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};

const FONTES_FILE: &str = "fontes.json";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PersistedSource {
    pub source_id: String,
    pub canonical_path: String,
}

#[derive(Debug, Clone)]
pub struct AuthorizedSource {
    pub source_id: String,
    pub canonical_path: PathBuf,
    pub ephemeral: bool,
}

fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut out = String::with_capacity(64);
    for b in digest {
        use std::fmt::Write as _;
        let _ = write!(&mut out, "{b:02x}");
    }
    out
}

pub fn load_persisted_sources(app_data_dir: &Path) -> Vec<PersistedSource> {
    let path = app_data_dir.join(FONTES_FILE);
    match fs::read_to_string(&path) {
        Ok(raw) => serde_json::from_str::<Vec<PersistedSource>>(&raw).unwrap_or_default(),
        Err(_) => Vec::new(),
    }
}

pub fn save_persisted_sources(
    app_data_dir: &Path,
    sources: &[PersistedSource],
) -> Result<(), AppError> {
    let path = app_data_dir.join(FONTES_FILE);
    let json = serde_json::to_vec_pretty(sources).map_err(|_| AppError::InvalidInput)?;
    atomic_write(&path, &json).map_err(AppError::from)
}

pub fn compute_source_id(canon_root: &Path) -> String {
    let raw = canon_root.to_string_lossy();
    #[cfg(windows)]
    let norm = raw.to_lowercase();
    #[cfg(not(windows))]
    let norm = raw.into_owned();

    let digest = sha256_hex(format!("source:{norm}").as_bytes());
    digest[..32].to_string()
}

pub fn compute_run_key(source_id: &str, kind: RunKind, rel_dir: &[String]) -> String {
    let rel = rel_dir.join("/");
    let digest = sha256_hex(format!("run:{source_id}:{}:{rel}", kind.as_str()).as_bytes());
    digest[..32].to_string()
}

pub fn folder_label(path: &Path) -> String {
    if let Some(name) = path.file_name() {
        let text = name.to_string_lossy().into_owned();
        if !text.is_empty() {
            return text;
        }
    }
    let s = path.to_string_lossy();
    let trimmed = s.trim_start_matches(r"\\?\").trim_end_matches(['\\', '/']);
    if trimmed.is_empty() {
        "raiz".to_string()
    } else {
        trimmed.to_string()
    }
}

fn is_safe_regular_file(path: &Path) -> bool {
    match fs::symlink_metadata(path) {
        Ok(meta) => !is_reparse_point(&meta) && meta.is_file(),
        Err(_) => false,
    }
}

fn is_safe_dir(path: &Path) -> bool {
    match fs::symlink_metadata(path) {
        Ok(meta) => !is_reparse_point(&meta) && meta.is_dir(),
        Err(_) => false,
    }
}

fn safe_child_dirs(dir: &Path) -> Vec<(String, PathBuf)> {
    let mut out = Vec::new();
    let Ok(entries) = fs::read_dir(dir) else {
        return out;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        let Some(name) = entry.file_name().to_str().map(str::to_owned) else {
            continue;
        };
        if validate_component(&name).is_err() {
            continue;
        }
        if is_safe_dir(&path) {
            out.push((name, path));
        }
    }
    out
}

pub fn detect_kind(root: &Path) -> SourceKind {
    if !is_safe_dir(root) {
        return SourceKind::Unknown;
    }

    // 1. Enxame checks:
    // - <root>/events.jsonl
    // - <root>/<runId>/events.jsonl
    // - <root>/<projectId>/<runId>/events.jsonl
    if is_safe_regular_file(&root.join("events.jsonl")) {
        return SourceKind::Enxame;
    }
    for (_, d1_path) in safe_child_dirs(root) {
        if is_safe_regular_file(&d1_path.join("events.jsonl")) {
            return SourceKind::Enxame;
        }
        for (_, d2_path) in safe_child_dirs(&d1_path) {
            if is_safe_regular_file(&d2_path.join("events.jsonl")) {
                return SourceKind::Enxame;
            }
        }
    }

    // 2. t3-swarm checks:
    // - folder itself is .t3-swarm
    // - folder itself has state.json
    // - folder contains .t3-swarm/<id>/state.json
    if folder_label(root) == ".t3-swarm" {
        return SourceKind::T3Swarm;
    }
    if is_safe_regular_file(&root.join("state.json")) {
        return SourceKind::T3Swarm;
    }
    let t3_dir = root.join(".t3-swarm");
    if is_safe_dir(&t3_dir) {
        for (_, id_path) in safe_child_dirs(&t3_dir) {
            if is_safe_regular_file(&id_path.join("state.json")) {
                return SourceKind::T3Swarm;
            }
        }
    }

    // 3. Empty vs Unknown
    match fs::read_dir(root) {
        Ok(mut iter) => {
            if iter.next().is_none() {
                SourceKind::Empty
            } else {
                SourceKind::Unknown
            }
        }
        Err(_) => SourceKind::Unknown,
    }
}

pub fn build_source_root(auth: &AuthorizedSource) -> SourceRoot {
    let kind = detect_kind(&auth.canonical_path);
    SourceRoot {
        source_id: auth.source_id.clone(),
        label: folder_label(&auth.canonical_path),
        kind,
    }
}

fn parent_folder_name(path: &Path) -> Option<String> {
    path.parent().and_then(|p| {
        let name = folder_label(p);
        if name.is_empty() || name == "raiz" {
            None
        } else {
            Some(name)
        }
    })
}

fn file_size_and_mtime(path: &Path) -> Option<(u64, u64)> {
    let meta = fs::symlink_metadata(path).ok()?;
    if is_reparse_point(&meta) || !meta.is_file() {
        return None;
    }
    Some((meta.len(), system_time_to_ms(meta.modified().ok())))
}

pub fn discover_runs(
    source_id: &str,
    root: &Path,
) -> Result<Vec<(RunRef, DiscoveredRun)>, AppError> {
    let canon_root = validate_root_dir(root)?;
    let root_label = folder_label(&canon_root);
    let mut results = Vec::new();
    let mut seen_dirs = HashSet::<PathBuf>::new();

    let mut push_enxame = |project_id: String, run_id: String, rel_dir: Vec<String>, run_dir: &Path| {
        let events_path = run_dir.join("events.jsonl");
        let Some((size_bytes, modified_ms)) = file_size_and_mtime(&events_path) else {
            return;
        };
        if !path_is_safe_non_reparse(run_dir) {
            return;
        }
        let Ok(canon_run_dir) = fs::canonicalize(run_dir) else {
            return;
        };
        if !canon_run_dir.starts_with(&canon_root) || !seen_dirs.insert(canon_run_dir) {
            return;
        }
        let run_key = compute_run_key(source_id, RunKind::Enxame, &rel_dir);
        results.push((
            RunRef {
                run_key: run_key.clone(),
                kind: RunKind::Enxame,
                project_id,
                run_id,
                size_bytes,
                modified_ms,
            },
            DiscoveredRun {
                source_id: source_id.to_string(),
                run_key,
                kind: RunKind::Enxame,
                root_dir: canon_root.clone(),
                rel_dir,
            },
        ));
    };

    // Enxame depth 0: <root>/events.jsonl
    if is_safe_regular_file(&canon_root.join("events.jsonl")) {
        let project_id = parent_folder_name(&canon_root).unwrap_or_else(|| "local".to_string());
        push_enxame(project_id, root_label.clone(), Vec::new(), &canon_root);
    }

    // Enxame depth 1 & depth 2
    for (d1_name, d1_path) in safe_child_dirs(&canon_root) {
        if is_safe_regular_file(&d1_path.join("events.jsonl")) {
            push_enxame(
                root_label.clone(),
                d1_name.clone(),
                vec![d1_name.clone()],
                &d1_path,
            );
        }
        for (d2_name, d2_path) in safe_child_dirs(&d1_path) {
            if is_safe_regular_file(&d2_path.join("events.jsonl")) {
                push_enxame(
                    d1_name.clone(),
                    d2_name.clone(),
                    vec![d1_name.clone(), d2_name],
                    &d2_path,
                );
            }
        }
    }

    let mut push_t3 = |project_id: String, run_id: String, rel_dir: Vec<String>, run_dir: &Path| {
        let state_path = run_dir.join("state.json");
        let Some((state_size, state_mtime)) = file_size_and_mtime(&state_path) else {
            return;
        };
        let (board_size, board_mtime) =
            file_size_and_mtime(&run_dir.join("board.jsonl")).unwrap_or((0, 0));
        if !path_is_safe_non_reparse(run_dir) {
            return;
        }
        let Ok(canon_run_dir) = fs::canonicalize(run_dir) else {
            return;
        };
        if !canon_run_dir.starts_with(&canon_root) || !seen_dirs.insert(canon_run_dir) {
            return;
        }
        let run_key = compute_run_key(source_id, RunKind::T3Swarm, &rel_dir);
        results.push((
            RunRef {
                run_key: run_key.clone(),
                kind: RunKind::T3Swarm,
                project_id,
                run_id,
                size_bytes: state_size + board_size,
                modified_ms: state_mtime.max(board_mtime),
            },
            DiscoveredRun {
                source_id: source_id.to_string(),
                run_key,
                kind: RunKind::T3Swarm,
                root_dir: canon_root.clone(),
                rel_dir,
            },
        ));
    };

    // t3-swarm depth 0: <root>/state.json
    if is_safe_regular_file(&canon_root.join("state.json")) {
        let project_id = parent_folder_name(&canon_root).unwrap_or_else(|| "t3-swarm".to_string());
        let run_id = if root_label == ".t3-swarm" {
            "default".to_string()
        } else {
            root_label.clone()
        };
        push_t3(project_id, run_id, Vec::new(), &canon_root);
    }

    // t3-swarm when root itself is .t3-swarm: <root>/<id>/state.json
    if root_label == ".t3-swarm" {
        let project_id = parent_folder_name(&canon_root).unwrap_or_else(|| "t3-swarm".to_string());
        for (id_name, id_path) in safe_child_dirs(&canon_root) {
            if is_safe_regular_file(&id_path.join("state.json")) {
                push_t3(
                    project_id.clone(),
                    id_name.clone(),
                    vec![id_name],
                    &id_path,
                );
            }
        }
    }

    // t3-swarm when root contains .t3-swarm/<id>/state.json
    let t3_dir = canon_root.join(".t3-swarm");
    if is_safe_dir(&t3_dir) {
        for (id_name, id_path) in safe_child_dirs(&t3_dir) {
            if is_safe_regular_file(&id_path.join("state.json")) {
                push_t3(
                    root_label.clone(),
                    id_name.clone(),
                    vec![".t3-swarm".to_string(), id_name],
                    &id_path,
                );
            }
        }
    }

    results.sort_by(|a, b| {
        b.0.modified_ms
            .cmp(&a.0.modified_ms)
            .then_with(|| a.0.project_id.cmp(&b.0.project_id))
            .then_with(|| a.0.run_id.cmp(&b.0.run_id))
    });

    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("enxame-src-{name}-{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn detects_all_source_kinds() {
        // empty
        let empty = temp_dir("empty");
        assert_eq!(detect_kind(&empty), SourceKind::Empty);

        // unknown
        let unknown = temp_dir("unknown");
        fs::write(unknown.join("readme.txt"), "hello").unwrap();
        assert_eq!(detect_kind(&unknown), SourceKind::Unknown);

        // enxame root (<project>/<run>/events.jsonl)
        let enx_root = temp_dir("enx-root");
        fs::create_dir_all(enx_root.join("projA").join("run1")).unwrap();
        fs::write(enx_root.join("projA").join("run1").join("events.jsonl"), "{}\n").unwrap();
        assert_eq!(detect_kind(&enx_root), SourceKind::Enxame);

        // enxame project (<run>/events.jsonl)
        assert_eq!(detect_kind(&enx_root.join("projA")), SourceKind::Enxame);

        // enxame run (events.jsonl)
        assert_eq!(
            detect_kind(&enx_root.join("projA").join("run1")),
            SourceKind::Enxame
        );

        // t3-swarm via .t3-swarm/<id>/state.json
        let t3_proj = temp_dir("t3-proj");
        fs::create_dir_all(t3_proj.join(".t3-swarm").join("s1")).unwrap();
        fs::write(t3_proj.join(".t3-swarm").join("s1").join("state.json"), "{}").unwrap();
        assert_eq!(detect_kind(&t3_proj), SourceKind::T3Swarm);
        assert_eq!(detect_kind(&t3_proj.join(".t3-swarm")), SourceKind::T3Swarm);
        assert_eq!(
            detect_kind(&t3_proj.join(".t3-swarm").join("s1")),
            SourceKind::T3Swarm
        );

        // empty .t3-swarm folder itself is t3-swarm
        let t3_only = temp_dir("t3-only").join(".t3-swarm");
        fs::create_dir_all(&t3_only).unwrap();
        assert_eq!(detect_kind(&t3_only), SourceKind::T3Swarm);

        let _ = fs::remove_dir_all(&empty);
        let _ = fs::remove_dir_all(&unknown);
        let _ = fs::remove_dir_all(&enx_root);
        let _ = fs::remove_dir_all(&t3_proj);
        let _ = fs::remove_dir_all(t3_only.parent().unwrap());
    }

    #[cfg(windows)]
    #[test]
    fn discovery_skips_windows_junction() {
        let root = temp_dir("junc-root");
        let outside = temp_dir("junc-outside");
        fs::write(outside.join("events.jsonl"), "{}\n").unwrap();
        fs::create_dir_all(root.join("proj")).unwrap();
        let junc_path = root.join("proj").join("run-junc");
        let status = std::process::Command::new("cmd")
            .args(["/c", "mklink", "/J"])
            .args([&junc_path, &outside])
            .status()
            .unwrap();
        assert!(status.success());

        assert!(discover_runs("src1", &root).unwrap().is_empty());

        let _ = fs::remove_dir(&junc_path);
        let _ = fs::remove_dir_all(&root);
        let _ = fs::remove_dir_all(&outside);
    }

    #[test]
    fn label_is_folder_name_only() {
        let dir = temp_dir("my-project");
        let label = folder_label(&dir);
        assert!(label.starts_with("enxame-src-my-project-"));
        assert!(!label.contains('\\'));
        assert!(!label.contains('/'));
        let _ = fs::remove_dir_all(&dir);
    }
}
