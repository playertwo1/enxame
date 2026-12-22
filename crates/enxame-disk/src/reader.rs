use crate::security::{file_identity, hard_links, open_shared_read_checked, resolve_safe_path};
use crate::{DiscoveredRun, DiskError, FileKind, RunKind};
use std::collections::HashMap;
use std::io::{Read, Seek, SeekFrom};

pub const MAX_BATCH_BYTES: usize = 1024 * 1024; // 1 MiB
const PREFIX_LEN: usize = 64;

/// Trecho lido de um arquivo da execução.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RawBatch {
    pub bytes: Vec<u8>,
    pub offset: u64,
    pub next_offset: u64,
    pub size: u64,
    pub modified_ms: u64,
    pub fingerprint: String,
}

#[derive(Debug, Clone)]
struct FileIdentityState {
    vol: u32,
    index: u64,
    max_size_seen: u64,
    epoch: u64,
    prefix_bytes: Vec<u8>,
}

#[derive(Debug, Default)]
pub struct FileIdentityTracker {
    entries: HashMap<(String, String, FileKind), FileIdentityState>,
}

impl FileIdentityTracker {
    pub fn remove_source(&mut self, source_id: &str) {
        self.entries.retain(|(sid, _, _), _| sid != source_id);
    }

    #[allow(clippy::too_many_arguments)]
    fn update_and_fingerprint(
        &mut self,
        source_id: &str,
        run_key: &str,
        file_kind: FileKind,
        vol: u32,
        index: u64,
        size: u64,
        offset: u64,
        cur_prefix: Vec<u8>,
    ) -> String {
        let key = (source_id.to_string(), run_key.to_string(), file_kind);
        let state = self
            .entries
            .entry(key)
            .or_insert_with(|| FileIdentityState {
                vol,
                index,
                max_size_seen: size,
                epoch: if offset > size { 1 } else { 0 },
                prefix_bytes: cur_prefix.clone(),
            });

        let common_len = state.prefix_bytes.len().min(cur_prefix.len());
        let prefix_changed = state.prefix_bytes[..common_len] != cur_prefix[..common_len];
        let identity_changed = state.vol != vol || state.index != index;
        let shrank = size < state.max_size_seen || offset > size;

        if identity_changed || shrank || prefix_changed {
            state.epoch = state.epoch.saturating_add(1);
            state.vol = vol;
            state.index = index;
            state.max_size_seen = size;
            state.prefix_bytes = cur_prefix;
        } else {
            if size > state.max_size_seen {
                state.max_size_seen = size;
            }
            if cur_prefix.len() > state.prefix_bytes.len() {
                state.prefix_bytes = cur_prefix;
            }
        }

        format!("{vol:08x}-{index:016x}-{}", state.epoch)
    }
}

pub fn validate_file_for_run(run_kind: RunKind, file_kind: FileKind) -> Result<(), DiskError> {
    match (run_kind, file_kind) {
        (RunKind::Enxame, FileKind::Events) => Ok(()),
        (RunKind::T3Swarm, FileKind::State | FileKind::Board) => Ok(()),
        _ => Err(DiskError::InvalidFile),
    }
}

pub fn read_run_batch(
    run: &DiscoveredRun,
    file_kind: FileKind,
    offset: u64,
    max_bytes: usize,
    tracker: &mut FileIdentityTracker,
) -> Result<RawBatch, DiskError> {
    validate_file_for_run(run.kind, file_kind)?;

    let mut rel: Vec<&str> = run.rel_dir.iter().map(String::as_str).collect();
    rel.push(file_kind.file_name());

    let (canon_root, canon_target) = resolve_safe_path(&run.root_dir, &rel)?;
    let mut file = open_shared_read_checked(&canon_root, &canon_target)?;

    // O diário do Enxame não pode ter outro nome no disco.
    if run.kind == RunKind::Enxame && hard_links(&file).map_err(|_| DiskError::Io)? > 1 {
        return Err(DiskError::InvalidFile);
    }

    let (vol, index, size, modified_ms) = file_identity(&file)?;

    let prefix_to_read = (size as usize).min(PREFIX_LEN);
    let mut cur_prefix = vec![0u8; prefix_to_read];
    if prefix_to_read > 0 {
        file.seek(SeekFrom::Start(0)).map_err(|_| DiskError::Io)?;
        read_exact_up_to(&mut file, &mut cur_prefix)?;
    }

    let fingerprint = tracker.update_and_fingerprint(
        &run.source_id,
        &run.run_key,
        file_kind,
        vol,
        index,
        size,
        offset,
        cur_prefix,
    );

    let clamped_max = max_bytes.min(MAX_BATCH_BYTES);
    let (bytes, next_offset) = if offset >= size || clamped_max == 0 {
        (Vec::new(), size.min(offset))
    } else {
        let remaining = (size - offset).min(clamped_max as u64) as usize;
        let mut buf = vec![0u8; remaining];
        file.seek(SeekFrom::Start(offset))
            .map_err(|_| DiskError::Io)?;
        let n = read_up_to(&mut file, &mut buf)?;
        buf.truncate(n);
        (buf, offset + (n as u64))
    };

    Ok(RawBatch {
        bytes,
        offset,
        next_offset,
        size,
        modified_ms,
        fingerprint,
    })
}

fn read_exact_up_to(file: &mut std::fs::File, buf: &mut [u8]) -> Result<(), DiskError> {
    let mut filled = 0;
    while filled < buf.len() {
        let n = file.read(&mut buf[filled..]).map_err(|_| DiskError::Io)?;
        if n == 0 {
            break;
        }
        filled += n;
    }
    Ok(())
}

fn read_up_to(file: &mut std::fs::File, buf: &mut [u8]) -> Result<usize, DiskError> {
    let mut filled = 0;
    while filled < buf.len() {
        let n = file.read(&mut buf[filled..]).map_err(|_| DiskError::Io)?;
        if n == 0 {
            break;
        }
        filled += n;
    }
    Ok(filled)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs::{self, OpenOptions};
    use std::io::Write;
    use std::path::PathBuf;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_dir(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("enxame-reader-{name}-{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn incremental_read_and_truncation_changes_fingerprint() {
        let root = temp_dir("inc");
        let run_dir = root.join("proj").join("run-1");
        fs::create_dir_all(&run_dir).unwrap();
        let events_path = run_dir.join("events.jsonl");
        fs::write(&events_path, "{\"seq\":1}\n").unwrap();

        let run = &DiscoveredRun {
            source_id: "src1".into(),
            run_key: "rk".into(),
            kind: RunKind::Enxame,
            root_dir: root.clone(),
            rel_dir: vec!["proj".into(), "run-1".into()],
        };

        let mut tracker = FileIdentityTracker::default();
        let b1 = read_run_batch(run, FileKind::Events, 0, 1024, &mut tracker).unwrap();
        assert_eq!(b1.bytes, b"{\"seq\":1}\n");
        assert_eq!(b1.next_offset, 10);

        // Append while open/shared
        {
            let mut f = OpenOptions::new().append(true).open(&events_path).unwrap();
            f.write_all(b"{\"seq\":2}\n").unwrap();
            f.flush().unwrap();
        }

        let b2 = read_run_batch(run, FileKind::Events, b1.next_offset, 1024, &mut tracker).unwrap();
        assert_eq!(b2.bytes, b"{\"seq\":2}\n");
        assert_eq!(b2.next_offset, 20);
        assert_eq!(b2.fingerprint, b1.fingerprint);

        // Truncate in place -> fingerprint MUST change
        {
            let f = OpenOptions::new().write(true).open(&events_path).unwrap();
            f.set_len(5).unwrap();
        }
        let b3 = read_run_batch(run, FileKind::Events, b2.next_offset, 1024, &mut tracker).unwrap();
        assert_ne!(b3.fingerprint, b2.fingerprint);
        assert_eq!(b3.size, 5);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_traversal_in_discovered_run_and_invalid_file_kind() {
        let root = temp_dir("trav");
        let run_dir = root.join("proj").join("run-1");
        fs::create_dir_all(&run_dir).unwrap();
        fs::write(run_dir.join("events.jsonl"), "{}\n").unwrap();

        let forged = DiscoveredRun {
            source_id: "src1".into(),
            run_key: "rk".into(),
            kind: RunKind::Enxame,
            root_dir: root.clone(),
            rel_dir: vec!["..".into(), "outside".into()],
        };
        let mut tracker = FileIdentityTracker::default();
        let err = read_run_batch(&forged, FileKind::Events, 0, 1024, &mut tracker).unwrap_err();
        assert_eq!(err, DiskError::PathTraversal);

        // Enxame run rejects state.json
        let valid = DiscoveredRun {
            source_id: "src1".into(),
            run_key: "rk".into(),
            kind: RunKind::Enxame,
            root_dir: root.clone(),
            rel_dir: vec!["proj".into(), "run-1".into()],
        };
        let err2 = read_run_batch(&valid, FileKind::State, 0, 1024, &mut tracker).unwrap_err();
        assert_eq!(err2, DiskError::InvalidFile);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn rejects_hard_linked_events() {
        let root = temp_dir("hard-link");
        let run_dir = root.join("proj").join("run-1");
        fs::create_dir_all(&run_dir).unwrap();
        fs::write(run_dir.join("events.jsonl"), "{}\n").unwrap();
        fs::hard_link(run_dir.join("events.jsonl"), root.join("other.jsonl")).unwrap();

        let run = DiscoveredRun {
            source_id: "src1".into(),
            run_key: "rk".into(),
            kind: RunKind::Enxame,
            root_dir: root.clone(),
            rel_dir: vec!["proj".into(), "run-1".into()],
        };
        let mut tracker = FileIdentityTracker::default();
        let err = read_run_batch(&run, FileKind::Events, 0, 1024, &mut tracker).unwrap_err();
        assert_eq!(err, DiskError::InvalidFile);

        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(windows)]
    #[test]
    fn rejects_windows_junction() {
        let root = temp_dir("junc-root");
        let outside = temp_dir("junc-outside");
        fs::write(outside.join("events.jsonl"), "{\"secret\":true}\n").unwrap();

        let junc_path = root.join("proj").join("run-junc");
        fs::create_dir_all(junc_path.parent().unwrap()).unwrap();

        let status = std::process::Command::new("cmd")
            .args([
                "/c",
                "mklink",
                "/J",
                junc_path.to_str().unwrap(),
                outside.to_str().unwrap(),
            ])
            .status()
            .unwrap();
        assert!(status.success());

        // Even if someone forces a DiscoveredRun pointing through the junction, read_run_batch rejects it
        let forced = DiscoveredRun {
            source_id: "src1".into(),
            run_key: "rk".into(),
            kind: RunKind::Enxame,
            root_dir: root.clone(),
            rel_dir: vec!["proj".into(), "run-junc".into()],
        };
        let mut tracker = FileIdentityTracker::default();
        let err = read_run_batch(&forced, FileKind::Events, 0, 1024, &mut tracker).unwrap_err();
        assert_eq!(err, DiskError::SymlinkRejected);

        let _ = fs::remove_dir(&junc_path);
        let _ = fs::remove_dir_all(&root);
        let _ = fs::remove_dir_all(&outside);
    }
}
