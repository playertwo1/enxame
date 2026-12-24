//! Estado visual e presença. Porta de `packages/view-model/src/visual-state.js`.

use serde::Serialize;

use super::{parse_ms, updated_ms};
use crate::{ActorView, RunView, TaskStatus, TaskView};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum StateId {
    Initializing,
    Planning,
    Working,
    Researching,
    Coding,
    Reviewing,
    Testing,
    WaitingDependency,
    WaitingHuman,
    Blocked,
    Quota,
    NoSignal,
    Reconnecting,
    Failed,
    Reported,
    Verified,
    Cancelled,
    Resting,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Tone {
    Neutral,
    Active,
    Warn,
    Danger,
    Ok,
    Muted,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub enum Sprite {
    #[serde(rename = "trabalho")]
    Work,
    #[serde(rename = "repouso")]
    Rest,
    #[serde(rename = "parado")]
    Still,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct VisualStateInfo {
    pub state: StateId,
    pub label: &'static str,
    pub icon: &'static str,
    pub tone: Tone,
    pub sprite: Sprite,
    pub priority: u32,
}

const fn entry(
    state: StateId,
    label: &'static str,
    icon: &'static str,
    tone: Tone,
    sprite: Sprite,
    priority: u32,
) -> VisualStateInfo {
    VisualStateInfo {
        state,
        label,
        icon,
        tone,
        sprite,
        priority,
    }
}

use Sprite::{Rest, Still, Work};
use StateId as S;
use Tone::{Active, Danger, Muted, Neutral, Ok, Warn};

/// Os 18 estados, na ordem de `StateId`.
#[rustfmt::skip]
pub const VISUAL: [VisualStateInfo; 18] = [
    entry(S::Initializing, "Inicializando", "spark", Neutral, Still, 15),
    entry(S::Planning, "Planejando", "compass", Active, Work, 30),
    entry(S::Working, "Trabalhando", "bolt", Active, Work, 40),
    entry(S::Researching, "Investigando", "map", Active, Work, 42),
    entry(S::Coding, "Programando", "code", Active, Work, 42),
    entry(S::Reviewing, "Revisando", "search", Active, Work, 42),
    entry(S::Testing, "Testando", "flask", Active, Work, 42),
    entry(S::WaitingDependency, "Aguardando dependência", "link", Warn, Still, 85),
    entry(S::WaitingHuman, "Aguardando você", "hand", Warn, Still, 90),
    entry(S::Blocked, "Bloqueado", "pause-circle", Warn, Still, 85),
    entry(S::Quota, "Cota esgotada", "gauge", Warn, Still, 92),
    entry(S::NoSignal, "Sem sinal", "wifi-off", Muted, Still, 80),
    entry(S::Reconnecting, "Reconectando", "refresh", Warn, Still, 82),
    entry(S::Failed, "Falhou", "alert-triangle", Danger, Still, 100),
    entry(S::Reported, "Entrega declarada", "file-check", Neutral, Still, 60),
    entry(S::Verified, "Entrega verificada", "shield-check", Ok, Still, 70),
    entry(S::Cancelled, "Cancelada", "x-circle", Muted, Still, 75),
    entry(S::Resting, "Em repouso", "moon", Muted, Rest, 20),
];

pub fn info(state: StateId) -> VisualStateInfo {
    VISUAL[state as usize]
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SourceHealth {
    Ok,
    Reconnecting,
    Lost,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum PresenceStatus {
    Active,
    Idle,
    Offline,
    Late,
    Unknown,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Presence {
    pub status: PresenceStatus,
    pub declared: PresenceStatus,
    pub activity: Option<String>,
    pub heartbeat_sec: Option<u64>,
    pub late: bool,
    pub elapsed_ms: Option<i64>,
    pub threshold_ms: Option<i64>,
    pub last_seen_at: Option<String>,
}

/// Atraso quando há `heartbeatSec` (H) e passaram mais de 3×H segundos.
pub fn presence(run: &RunView, actor: &ActorView, now_ms: i64) -> Presence {
    let heartbeat = run.heartbeat_sec.filter(|&h| h > 0);
    // A validação só aceita estes quatro valores.
    let declared = match actor.presence.as_str() {
        "active" => PresenceStatus::Active,
        "idle" => PresenceStatus::Idle,
        "offline" => PresenceStatus::Offline,
        _ => PresenceStatus::Unknown,
    };
    let last_seen = actor
        .last_presence_at
        .as_ref()
        .unwrap_or(&actor.last_event_at);
    let threshold = heartbeat.map(|h| i64::try_from(h).unwrap_or(i64::MAX).saturating_mul(3000));
    let elapsed = threshold
        .and_then(|_| parse_ms(last_seen))
        .map(|last| now_ms.saturating_sub(last).max(0));
    let late = matches!((elapsed, threshold), (Some(e), Some(t)) if e > t);
    let status = if late {
        PresenceStatus::Late
    } else if elapsed.is_none() {
        PresenceStatus::Unknown
    } else {
        declared
    };
    Presence {
        status,
        declared,
        activity: actor.activity.clone(),
        heartbeat_sec: heartbeat,
        late,
        elapsed_ms: elapsed,
        threshold_ms: threshold,
        last_seen_at: Some(last_seen.clone()),
    }
}

/// Tarefa principal do ator: a atual; senão a própria que falhou, bloqueou ou trabalha; senão a última.
fn primary_task<'a>(run: &'a RunView, actor: &ActorView) -> Option<&'a TaskView> {
    let live = || run.tasks.iter().filter(|t| !t.removed);
    if let Some(id) = &actor.current_task_id
        && let Some(task) = live().find(|t| &t.task_id == id)
    {
        return Some(task);
    }
    let own = || live().filter(|t| t.actor_id.as_ref() == Some(&actor.actor_id));
    use TaskStatus::{Blocked, Failed, Working};
    own()
        .find(|t| matches!(t.status, Failed | Blocked | Working))
        .or_else(|| own().next_back())
}

pub fn actor_state(
    run: &RunView,
    actor: &ActorView,
    health: SourceHealth,
    now_ms: Option<i64>,
) -> VisualStateInfo {
    derive(run, Some(actor), primary_task(run, actor), health, now_ms)
}

pub fn task_state(
    run: &RunView,
    task: &TaskView,
    health: SourceHealth,
    now_ms: Option<i64>,
) -> VisualStateInfo {
    let actor = task
        .actor_id
        .as_ref()
        .and_then(|id| run.actors.iter().find(|a| &a.actor_id == id));
    derive(run, actor, Some(task), health, now_ms)
}

/// Falha e bloqueio vencem o trabalho; repouso só com presença confirmada.
fn derive(
    run: &RunView,
    actor: Option<&ActorView>,
    task: Option<&TaskView>,
    health: SourceHealth,
    now_ms: Option<i64>,
) -> VisualStateInfo {
    if actor.is_none() && task.is_none() {
        return info(S::Initializing);
    }
    match health {
        SourceHealth::Lost => return info(S::NoSignal),
        SourceHealth::Reconnecting => return info(S::Reconnecting),
        SourceHealth::Ok => {}
    }

    let status = task.map(|t| t.status);
    match status {
        Some(TaskStatus::Failed) => return info(S::Failed),
        Some(TaskStatus::Blocked) => {
            let reason = task
                .and_then(|t| {
                    t.attempts
                        .iter()
                        .find(|a| a.attempt == t.attempt)
                        .or(t.attempts.last())
                })
                .and_then(|a| a.block.as_ref())
                .map_or("unknown", |b| b.reason.as_str());
            return info(match reason {
                "quota" => S::Quota,
                "human" => S::WaitingHuman,
                "dependency" => S::WaitingDependency,
                _ => S::Blocked,
            });
        }
        Some(TaskStatus::Cancelled) => return info(S::Cancelled),
        _ => {}
    }

    let now = now_ms.unwrap_or_else(|| updated_ms(run));
    let late = actor.is_some_and(|a| presence(run, a, now).late);
    let terminal = matches!(status, Some(TaskStatus::Verified | TaskStatus::Reported));
    let declared = |value: &str| actor.is_some_and(|a| a.presence == value);
    let activity = actor.and_then(|a| a.activity.as_deref());
    let resting = declared("idle") && activity == Some("resting") && !late;
    let coordinator = actor.is_some_and(|a| a.role == "coordination");

    if (late && !terminal) || (declared("offline") && status == Some(TaskStatus::Working)) {
        return info(S::NoSignal);
    }
    match status {
        Some(TaskStatus::Verified) => return info(S::Verified),
        Some(TaskStatus::Reported) => {
            let mut reported = info(S::Reported);
            if resting {
                reported.sprite = Sprite::Rest;
            }
            return reported;
        }
        _ => {}
    }
    // Etapa não iniciada com pré-requisito sem verificação: o motivo da espera é conhecido.
    if status == Some(TaskStatus::Planned)
        && !declared("active")
        && task.is_some_and(|t| {
            t.deps.iter().any(|dep| {
                run.tasks
                    .iter()
                    .find(|other| &other.task_id == dep)
                    .is_none_or(|other| other.status != TaskStatus::Verified)
            })
        })
    {
        return info(S::WaitingDependency);
    }
    if resting {
        return info(S::Resting);
    }
    if status == Some(TaskStatus::Working) || declared("active") {
        return info(match activity {
            Some("planning") => S::Planning,
            Some("researching") => S::Researching,
            Some("coding") => S::Coding,
            Some("reviewing") => S::Reviewing,
            Some("testing") => S::Testing,
            Some("starting") => S::Initializing,
            Some("working") => S::Working,
            _ if coordinator => S::Planning,
            _ => S::Working,
        });
    }
    if run.outcome.is_some() && task.is_none() {
        return VisualStateInfo {
            label: "Execução encerrada",
            icon: "flag",
            sprite: Sprite::Still,
            ..info(S::Resting)
        };
    }
    if coordinator {
        return info(if run.plan_open {
            S::Planning
        } else {
            S::Working
        });
    }
    info(S::Initializing)
}
