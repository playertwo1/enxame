//! Núcleo puro: recebe bytes e devolve a projeção. Não acessa disco, relógio nem Tauri.
//! Referência de comportamento: `packages/core/src` até o JS ser aposentado.

mod json;
mod reader;
mod reducer;
mod validation;
pub mod view;

pub use json::{canonical, parse_json};
pub use reader::{Issue, Line, LineDecoder, LineError, ReadState, Reader};
pub use reducer::{
    ActorView, AttemptView, Block, ByStatus, Decision, EvidenceView, Invalidated, PhaseView,
    PlanChange, Progress, Reducer, Rejection, ReviewView, RunView, TaskStatus, TaskView,
};
pub use validation::{Invalid, is_disk_id, is_id, is_label, validate_event};

/// Limite de uma linha do diário, em bytes crus, sem o LF.
pub const LINE_BYTES: usize = 16 * 1024;
