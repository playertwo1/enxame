//! Disco: raiz dos diários, caminhos seguros, leitura e observador.

pub mod journal;
pub mod reader;
pub mod security;
pub mod watcher;

use serde::{Deserialize, Serialize};
use std::path::PathBuf;

/// Recusa de leitura de arquivo ou de observação.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DiskError {
    SourceNotFound,
    InvalidFile,
    SymlinkRejected,
    PathTraversal,
    InvalidInput,
    Io,
    WatchError,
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

/// Execução encontrada numa fonte autorizada; `rel_dir` é relativo a `root_dir`.
#[derive(Debug, Clone)]
pub struct DiscoveredRun {
    pub source_id: String,
    pub run_key: String,
    pub kind: RunKind,
    pub root_dir: PathBuf,
    pub rel_dir: Vec<String>,
}
