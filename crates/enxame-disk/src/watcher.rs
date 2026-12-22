use crate::security::{is_reparse_point, resolve_safe_path, system_time_to_ms};
use crate::{DiskError, RunKind};
use notify::{Event, RecommendedWatcher, RecursiveMode, Watcher};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::time::{Duration, Instant};

const DEBOUNCE_WINDOW: Duration = Duration::from_millis(100);
const MAX_DEBOUNCE_WAIT: Duration = Duration::from_millis(250);
const FALLBACK_POLL_INTERVAL: Duration = Duration::from_secs(2);
const LOOP_TICK: Duration = Duration::from_millis(50);

struct ActiveWatch {
    source_id: String,
    cancelled: Arc<AtomicBool>,
    stop_tx: Sender<()>,
}

impl ActiveWatch {
    fn cancel(&self) {
        self.cancelled.store(true, Ordering::Release);
        let _ = self.stop_tx.send(());
    }
}

#[derive(Default)]
pub struct WatchManager {
    active: Option<ActiveWatch>,
}

impl WatchManager {
    pub fn start_watch<F>(
        &mut self,
        source_id: String,
        generation: u64,
        root_dir: &Path,
        rel_dir: &[String],
        kind: RunKind,
        on_change: F,
    ) -> Result<(), DiskError>
    where
        F: Fn(u64) + Send + Sync + 'static,
    {
        self.stop_watch();

        let rel_refs: Vec<&str> = rel_dir.iter().map(String::as_str).collect();
        let (_, canon_run_dir) = resolve_safe_path(root_dir, &rel_refs)?;
        if !canon_run_dir.is_dir() {
            return Err(DiskError::SourceNotFound);
        }

        let target_names: Vec<&'static str> = match kind {
            RunKind::Enxame => vec!["events.jsonl"],
            RunKind::T3Swarm => vec!["state.json", "board.jsonl"],
        };

        let cancelled = Arc::new(AtomicBool::new(false));
        let (stop_tx, stop_rx) = mpsc::channel::<()>();
        let (fs_tx, fs_rx) = mpsc::channel::<notify::Result<Event>>();

        let mut watcher: RecommendedWatcher = notify::recommended_watcher(move |res| {
            let _ = fs_tx.send(res);
        })
        .map_err(|_| DiskError::WatchError)?;

        watcher
            .watch(&canon_run_dir, RecursiveMode::NonRecursive)
            .map_err(|_| DiskError::WatchError)?;

        let thread_cancelled = Arc::clone(&cancelled);
        let emit = Arc::new(on_change);

        std::thread::Builder::new()
            .name(format!("enxame-watch-{generation}"))
            .spawn(move || {
                run_watch_loop(
                    watcher,
                    canon_run_dir,
                    target_names,
                    generation,
                    thread_cancelled,
                    stop_rx,
                    fs_rx,
                    emit,
                );
            })
            .map_err(|_| DiskError::WatchError)?;

        self.active = Some(ActiveWatch {
            source_id,
            cancelled,
            stop_tx,
        });

        Ok(())
    }

    pub fn stop_watch(&mut self) {
        if let Some(prev) = self.active.take() {
            prev.cancel();
        }
    }

    pub fn stop_if_source(&mut self, source_id: &str) {
        if let Some(active) = &self.active
            && active.source_id == source_id
            && let Some(taken) = self.active.take()
        {
            taken.cancel();
        }
    }

    pub fn is_watching(&self) -> bool {
        self.active
            .as_ref()
            .is_some_and(|w| !w.cancelled.load(Ordering::Acquire))
    }
}

impl Drop for WatchManager {
    fn drop(&mut self) {
        self.stop_watch();
    }
}

type Snapshot = Vec<Option<(u64, u64)>>;

fn take_snapshot(run_dir: &Path, target_names: &[&'static str]) -> Snapshot {
    target_names
        .iter()
        .map(|name| {
            let p = run_dir.join(name);
            let meta = fs::symlink_metadata(&p).ok()?;
            if is_reparse_point(&meta) || !meta.is_file() {
                return None;
            }
            Some((meta.len(), system_time_to_ms(meta.modified().ok())))
        })
        .collect()
}

fn event_matches_targets(ev: &Event, target_names: &[&'static str]) -> bool {
    if ev.paths.is_empty() {
        return true;
    }
    ev.paths.iter().any(|p| {
        p.file_name()
            .and_then(|n| n.to_str())
            .is_some_and(|name| target_names.contains(&name))
    })
}

#[allow(clippy::too_many_arguments)]
fn run_watch_loop(
    _watcher: RecommendedWatcher,
    run_dir: PathBuf,
    target_names: Vec<&'static str>,
    generation: u64,
    cancelled: Arc<AtomicBool>,
    stop_rx: Receiver<()>,
    fs_rx: Receiver<notify::Result<Event>>,
    emit: Arc<dyn Fn(u64) + Send + Sync>,
) {
    let mut last_snapshot = take_snapshot(&run_dir, &target_names);
    let mut last_poll = Instant::now();
    let mut first_pending: Option<Instant> = None;
    let mut last_event: Option<Instant> = None;

    loop {
        if cancelled.load(Ordering::Acquire) || stop_rx.try_recv().is_ok() {
            break;
        }

        match fs_rx.recv_timeout(LOOP_TICK) {
            Ok(Ok(ev)) => {
                if event_matches_targets(&ev, &target_names) {
                    let now = Instant::now();
                    if first_pending.is_none() {
                        first_pending = Some(now);
                    }
                    last_event = Some(now);
                }
            }
            Ok(Err(_)) => {}
            Err(mpsc::RecvTimeoutError::Timeout) => {}
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }

        // Drain burst without blocking
        while let Ok(res) = fs_rx.try_recv() {
            if let Ok(ev) = res
                && event_matches_targets(&ev, &target_names)
            {
                let now = Instant::now();
                if first_pending.is_none() {
                    first_pending = Some(now);
                }
                last_event = Some(now);
            }
        }

        if cancelled.load(Ordering::Acquire) || stop_rx.try_recv().is_ok() {
            break;
        }

        let now = Instant::now();
        let should_emit_debounce = match (first_pending, last_event) {
            (Some(first), Some(last)) => {
                now.duration_since(last) >= DEBOUNCE_WINDOW
                    || now.duration_since(first) >= MAX_DEBOUNCE_WAIT
            }
            _ => false,
        };

        if should_emit_debounce {
            first_pending = None;
            last_event = None;
            last_snapshot = take_snapshot(&run_dir, &target_names);
            last_poll = now;
            if !cancelled.load(Ordering::Acquire) {
                emit(generation);
            }
            continue;
        }

        if now.duration_since(last_poll) >= FALLBACK_POLL_INTERVAL {
            last_poll = now;
            let current = take_snapshot(&run_dir, &target_names);
            if current != last_snapshot {
                last_snapshot = current;
                if !cancelled.load(Ordering::Acquire) {
                    emit(generation);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::AtomicUsize;

    fn temp_dir(name: &str) -> PathBuf {
        let nanos = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("enxame-watch-{name}-{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn new_watch_cancels_previous_and_stop_if_source_stops_watcher() {
        let root = temp_dir("mgr");
        let run1 = root.join("proj").join("r1");
        fs::create_dir_all(&run1).unwrap();
        fs::write(run1.join("events.jsonl"), "{}\n").unwrap();

        let count_gen1 = Arc::new(AtomicUsize::new(0));
        let count_gen2 = Arc::new(AtomicUsize::new(0));

        let mut mgr = WatchManager::default();
        let c1 = Arc::clone(&count_gen1);
        mgr.start_watch(
            "src1".into(),
            1,
            &root,
            &["proj".into(), "r1".into()],
            RunKind::Enxame,
            move |_| {
                c1.fetch_add(1, Ordering::Relaxed);
            },
        )
        .unwrap();
        assert!(mgr.is_watching());

        // Replace with generation 2
        let c2 = Arc::clone(&count_gen2);
        mgr.start_watch(
            "src1".into(),
            2,
            &root,
            &["proj".into(), "r1".into()],
            RunKind::Enxame,
            move |_| {
                c2.fetch_add(1, Ordering::Relaxed);
            },
        )
        .unwrap();

        // Write to events.jsonl -> only gen 2 should receive
        fs::write(run1.join("events.jsonl"), "{}\n{\"seq\":2}\n").unwrap();
        // Espera folgada: com a máquina carregada o aviso pode vir só da varredura de 2 s.
        let deadline = Instant::now() + Duration::from_secs(10);
        while count_gen2.load(Ordering::Relaxed) == 0 && Instant::now() < deadline {
            std::thread::sleep(Duration::from_millis(20));
        }
        assert_eq!(count_gen1.load(Ordering::Relaxed), 0);
        assert!(count_gen2.load(Ordering::Relaxed) >= 1);

        // Revoking src1 stops watcher
        mgr.stop_if_source("src1");
        assert!(!mgr.is_watching());

        let before = count_gen2.load(Ordering::Relaxed);
        fs::write(run1.join("events.jsonl"), "{}\n{\"seq\":2}\n{\"seq\":3}\n").unwrap();
        std::thread::sleep(Duration::from_millis(250));
        assert_eq!(count_gen2.load(Ordering::Relaxed), before);

        let _ = fs::remove_dir_all(&root);
    }
}
