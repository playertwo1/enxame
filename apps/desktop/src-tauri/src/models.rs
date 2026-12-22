use serde::{Deserialize, Serialize};
use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AppError {
    SourceNotFound,
    InvalidRunKey,
    InvalidFile,
    SymlinkRejected,
    PathTraversal,
    InvalidInput,
    Io,
    WatchError,
    DialogError,
    NotificationError,
}

impl AppError {
    pub fn code(self) -> &'static str {
        match self {
            Self::SourceNotFound => "source_not_found",
            Self::InvalidRunKey => "invalid_run_key",
            Self::InvalidFile => "invalid_file",
            Self::SymlinkRejected => "symlink_rejected",
            Self::PathTraversal => "path_traversal",
            Self::InvalidInput => "invalid_input",
            Self::Io => "io_error",
            Self::WatchError => "watch_error",
            Self::DialogError => "dialog_error",
            Self::NotificationError => "notification_error",
        }
    }
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.code())
    }
}

impl Serialize for AppError {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.code())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SourceKind {
    Enxame,
    #[serde(rename = "t3-swarm")]
    T3Swarm,
    Empty,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceRoot {
    pub source_id: String,
    pub label: String,
    pub kind: SourceKind,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum RunKind {
    Enxame,
    #[serde(rename = "t3-swarm")]
    T3Swarm,
}

impl RunKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Enxame => "enxame",
            Self::T3Swarm => "t3-swarm",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunRef {
    pub run_key: String,
    pub kind: RunKind,
    pub project_id: String,
    pub run_id: String,
    pub size_bytes: u64,
    pub modified_ms: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum FileKind {
    Events,
    State,
    Board,
}

impl FileKind {
    pub fn file_name(self) -> &'static str {
        match self {
            Self::Events => "events.jsonl",
            Self::State => "state.json",
            Self::Board => "board.jsonl",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Batch {
    pub base64: String,
    pub offset: u64,
    pub next_offset: u64,
    pub size: u64,
    pub modified_ms: u64,
    pub fingerprint: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MotionPref {
    System,
    Reduce,
    Full,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CompactPref {
    Auto,
    Always,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum NotifyKind {
    Human,
    Quota,
    Blocked,
    Signal,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LastRun {
    pub source_id: String,
    pub run_key: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Prefs {
    pub motion: MotionPref,
    pub notifications: bool,
    pub notify_kinds: Vec<NotifyKind>,
    pub compact: CompactPref,
    pub last_run: Option<LastRun>,
    pub read_alerts: Vec<String>,
}

impl Default for Prefs {
    fn default() -> Self {
        Self {
            motion: MotionPref::System,
            notifications: true,
            notify_kinds: vec![
                NotifyKind::Human,
                NotifyKind::Quota,
                NotifyKind::Blocked,
                NotifyKind::Signal,
            ],
            compact: CompactPref::Auto,
            last_run: None,
            read_alerts: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ExportFormat {
    Html,
    Json,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SaveResult {
    Saved,
    Cancelled,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WatchChangedEvent {
    pub generation: u64,
}
