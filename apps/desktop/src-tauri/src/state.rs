use crate::models::{AppError, Batch, FileKind, Prefs, RunKind, RunRef, SourceRoot};
use crate::prefs;
use crate::sources::{
    AuthorizedSource, PersistedSource, build_source_root, compute_source_id, discover_runs,
    load_persisted_sources, save_persisted_sources,
};
use base64::{Engine as _, engine::general_purpose::STANDARD as BASE64};
use enxame_disk::DiscoveredRun;
use enxame_disk::reader::{FileIdentityTracker, read_run_batch};
use enxame_disk::security::validate_root_dir;
use enxame_disk::watcher::WatchManager;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

#[derive(Default)]
pub struct SourcesState {
    pub sources: Vec<AuthorizedSource>,
    pub listed_runs: HashMap<(String, String), DiscoveredRun>,
    pub tracker: FileIdentityTracker,
}

impl SourcesState {
    pub fn load_from_disk(app_data_dir: &Path) -> Self {
        let persisted = load_persisted_sources(app_data_dir);
        let mut sources = Vec::new();
        for item in persisted {
            let p = PathBuf::from(&item.canonical_path);
            if !sources.iter().any(|s: &AuthorizedSource| s.source_id == item.source_id) {
                sources.push(AuthorizedSource {
                    source_id: item.source_id,
                    canonical_path: p,
                    ephemeral: false,
                });
            }
        }
        Self {
            sources,
            listed_runs: HashMap::new(),
            tracker: FileIdentityTracker::default(),
        }
    }

    fn persist(&self, app_data_dir: &Path) -> Result<(), AppError> {
        let to_save: Vec<PersistedSource> = self
            .sources
            .iter()
            .filter(|s| !s.ephemeral)
            .map(|s| PersistedSource {
                source_id: s.source_id.clone(),
                canonical_path: s.canonical_path.to_string_lossy().into_owned(),
            })
            .collect();
        save_persisted_sources(app_data_dir, &to_save)
    }

    pub fn add_source(
        &mut self,
        app_data_dir: &Path,
        raw_path: &Path,
        ephemeral: bool,
    ) -> Result<SourceRoot, AppError> {
        let canon = validate_root_dir(raw_path)?;
        let source_id = compute_source_id(&canon);

        if let Some(pos) = self.sources.iter().position(|s| s.source_id == source_id) {
            let needs_persist = !ephemeral && self.sources[pos].ephemeral;
            if needs_persist {
                self.sources[pos].ephemeral = false;
                if let Err(err) = self.persist(app_data_dir) {
                    self.sources[pos].ephemeral = true;
                    return Err(err);
                }
            }
            return Ok(build_source_root(&self.sources[pos]));
        }

        let auth = AuthorizedSource {
            source_id,
            canonical_path: canon,
            ephemeral,
        };
        let root = build_source_root(&auth);
        self.sources.push(auth);
        if !ephemeral && let Err(err) = self.persist(app_data_dir) {
            self.sources.pop();
            return Err(err);
        }
        Ok(root)
    }

    pub fn list_sources(&self) -> Vec<SourceRoot> {
        self.sources.iter().map(build_source_root).collect()
    }

    pub fn revoke_source(
        &mut self,
        app_data_dir: &Path,
        source_id: &str,
    ) -> Result<bool, AppError> {
        let idx = self
            .sources
            .iter()
            .position(|s| s.source_id == source_id)
            .ok_or(AppError::SourceNotFound)?;

        let removed = self.sources.remove(idx);
        if !removed.ephemeral && let Err(err) = self.persist(app_data_dir) {
            self.sources.insert(idx, removed);
            return Err(err);
        }
        self.listed_runs.retain(|(sid, _), _| sid != source_id);
        self.tracker.remove_source(source_id);
        Ok(true)
    }

    pub fn list_runs(&mut self, source_id: &str) -> Result<Vec<RunRef>, AppError> {
        let canon_root = self
            .sources
            .iter()
            .find(|s| s.source_id == source_id)
            .map(|s| s.canonical_path.clone())
            .ok_or(AppError::SourceNotFound)?;

        let discovered = discover_runs(source_id, &canon_root)?;
        self.listed_runs.retain(|(sid, _), _| sid != source_id);

        let mut refs = Vec::with_capacity(discovered.len());
        for (run_ref, run) in discovered {
            self.listed_runs
                .insert((source_id.to_string(), run_ref.run_key.clone()), run);
            refs.push(run_ref);
        }
        Ok(refs)
    }

    pub fn read_batch(
        &mut self,
        source_id: &str,
        run_key: &str,
        file: FileKind,
        offset: u64,
        max_bytes: usize,
    ) -> Result<Batch, AppError> {
        if !self.sources.iter().any(|s| s.source_id == source_id) {
            return Err(AppError::SourceNotFound);
        }
        let run = self
            .listed_runs
            .get(&(source_id.to_string(), run_key.to_string()))
            .cloned()
            .ok_or(AppError::InvalidRunKey)?;

        let batch = read_run_batch(&run, file, offset, max_bytes, &mut self.tracker)?;
        Ok(Batch {
            base64: BASE64.encode(&batch.bytes),
            offset: batch.offset,
            next_offset: batch.next_offset,
            size: batch.size,
            modified_ms: batch.modified_ms,
            fingerprint: batch.fingerprint,
        })
    }

    pub fn resolve_watch_target(
        &self,
        source_id: &str,
        run_key: &str,
    ) -> Result<(PathBuf, Vec<String>, RunKind), AppError> {
        if !self.sources.iter().any(|s| s.source_id == source_id) {
            return Err(AppError::SourceNotFound);
        }
        let run = self
            .listed_runs
            .get(&(source_id.to_string(), run_key.to_string()))
            .ok_or(AppError::InvalidRunKey)?;

        Ok((run.root_dir.clone(), run.rel_dir.clone(), run.kind))
    }
}

pub struct AppState {
    pub app_data_dir: PathBuf,
    pub sources: Mutex<SourcesState>,
    pub prefs: Mutex<Prefs>,
    pub watcher: Mutex<WatchManager>,
}

impl AppState {
    pub fn init(app_data_dir: PathBuf) -> Self {
        let mut sources = SourcesState::load_from_disk(&app_data_dir);

        #[cfg(debug_assertions)]
        if let Some(test_dir) = std::env::var_os("ENXAME_TEST_SOURCE")
            && !test_dir.is_empty()
        {
            let _ = sources.add_source(&app_data_dir, Path::new(&test_dir), true);
        }

        let loaded_prefs = prefs::load_prefs(&app_data_dir);

        Self {
            app_data_dir,
            sources: Mutex::new(sources),
            prefs: Mutex::new(loaded_prefs),
            watcher: Mutex::new(WatchManager::default()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("enxame-state-{name}-{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn rejects_forged_run_key() {
        let data_dir = temp_dir("data-forged");
        let root = temp_dir("src-forged");
        fs::create_dir_all(root.join("proj").join("r1")).unwrap();
        fs::write(root.join("proj").join("r1").join("events.jsonl"), "{}\n").unwrap();

        let mut state = SourcesState::default();
        let src = state.add_source(&data_dir, &root, false).unwrap();
        let runs = state.list_runs(&src.source_id).unwrap();
        assert_eq!(runs.len(), 1);

        // Forged key must fail
        let err = state
            .read_batch(&src.source_id, "forged-key-1234", FileKind::Events, 0, 1024)
            .unwrap_err();
        assert_eq!(err, AppError::InvalidRunKey);

        // Path-like forged key must fail
        let err2 = state
            .read_batch(&src.source_id, "../events.jsonl", FileKind::Events, 0, 1024)
            .unwrap_err();
        assert_eq!(err2, AppError::InvalidRunKey);

        let _ = fs::remove_dir_all(&data_dir);
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn revoking_source_clears_persistence_runs_and_stops_watcher() {
        let data_dir = temp_dir("data-revoke");
        let root = temp_dir("src-revoke");
        fs::create_dir_all(root.join("proj").join("r1")).unwrap();
        fs::write(root.join("proj").join("r1").join("events.jsonl"), "{}\n").unwrap();

        let app_state = AppState::init(data_dir.clone());
        let src = {
            let mut s = app_state.sources.lock().unwrap();
            s.add_source(&data_dir, &root, false).unwrap()
        };
        let runs = {
            let mut s = app_state.sources.lock().unwrap();
            s.list_runs(&src.source_id).unwrap()
        };
        let run_key = runs[0].run_key.clone();

        // Start watch on the run
        {
            let s = app_state.sources.lock().unwrap();
            let (root_dir, rel_dir, kind) = s.resolve_watch_target(&src.source_id, &run_key).unwrap();
            let mut w = app_state.watcher.lock().unwrap();
            w.start_watch(src.source_id.clone(), 1, &root_dir, &rel_dir, kind, |_| {})
                .unwrap();
            assert!(w.is_watching());
        }

        // Revoke source -> stops watcher and removes from fontes.json
        {
            let mut w = app_state.watcher.lock().unwrap();
            w.stop_if_source(&src.source_id);
            let mut s = app_state.sources.lock().unwrap();
            s.revoke_source(&data_dir, &src.source_id).unwrap();
            assert!(s.list_sources().is_empty());
            assert_eq!(
                s.read_batch(&src.source_id, &run_key, FileKind::Events, 0, 1024)
                    .unwrap_err(),
                AppError::SourceNotFound
            );
            assert!(!w.is_watching());
        }

        // Reload from disk -> still revoked
        let reloaded = SourcesState::load_from_disk(&data_dir);
        assert!(reloaded.list_sources().is_empty());

        let _ = fs::remove_dir_all(&data_dir);
        let _ = fs::remove_dir_all(&root);
    }
}
