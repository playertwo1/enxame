//! Alertas agrupados e portão de notificação. Porta de `packages/view-model/src/alerts.js`.

use std::collections::{HashMap, HashSet};

use serde::{Deserialize, Serialize};

use crate::{RunView, TaskStatus};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum NotifyKind {
    Human,
    Quota,
    Blocked,
}

impl NotifyKind {
    fn name(self) -> &'static str {
        match self {
            NotifyKind::Human => "human",
            NotifyKind::Quota => "quota",
            NotifyKind::Blocked => "blocked",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum AlertStatus {
    Open,
    Resolved,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Alert {
    pub id: String,
    pub run_id: String,
    pub task_id: String,
    pub task_title: String,
    pub attempt: u64,
    pub reason: String,
    pub notify_kind: NotifyKind,
    pub status: AlertStatus,
    pub open: bool,
    pub resolved: bool,
    pub read: bool,
    pub message: String,
    pub action_hint: Option<&'static str>,
    pub since: String,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Prefs {
    pub notifications: bool,
    /// `None` libera todos os tipos.
    pub notify_kinds: Option<Vec<String>>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Notification {
    pub id: String,
    pub kind: NotifyKind,
    pub alert: Alert,
}

fn block_reason_pt(reason: &str) -> &str {
    match reason {
        "dependency" => "dependência pendente",
        "human" => "intervenção humana necessária",
        "permission" => "aprovação de permissão necessária",
        "quota" => "cota esgotada — volte ao host para continuar (sem troca automática de conta)",
        "environment" => "problema de ambiente",
        "unknown" => "motivo desconhecido",
        other => other,
    }
}

/// Um alerta por execução + tarefa + tentativa + motivo. Id repetido troca o valor no mesmo lugar.
pub fn alerts(
    run: &RunView,
    resolved_ids: &HashSet<String>,
    read_ids: &HashSet<String>,
) -> Vec<Alert> {
    let mut out: Vec<Alert> = Vec::new();
    let mut place: HashMap<String, usize> = HashMap::new();
    let mut put = |alert: Alert| match place.get(&alert.id) {
        Some(&at) => out[at] = alert,
        None => {
            place.insert(alert.id.clone(), out.len());
            out.push(alert);
        }
    };

    for task in run.tasks.iter().filter(|t| !t.removed) {
        for attempt in &task.attempts {
            let current = attempt.attempt == task.attempt;
            let make = |reason: &str, stopped: TaskStatus, kind, message, hint, since: &str| {
                let id = format!(
                    "{}:{}:{}:{reason}",
                    run.run_id, task.task_id, attempt.attempt
                );
                let open = current && task.status == stopped && !resolved_ids.contains(&id);
                Alert {
                    read: read_ids.contains(&id),
                    id,
                    run_id: run.run_id.clone(),
                    task_id: task.task_id.clone(),
                    task_title: task.title.clone(),
                    attempt: attempt.attempt,
                    reason: reason.to_owned(),
                    notify_kind: kind,
                    status: if open {
                        AlertStatus::Open
                    } else {
                        AlertStatus::Resolved
                    },
                    open,
                    resolved: !open,
                    message,
                    action_hint: hint,
                    since: since.to_owned(),
                }
            };
            if let Some(block) = &attempt.block {
                let reason = block.reason.as_str();
                let kind = match reason {
                    "human" => NotifyKind::Human,
                    "quota" => NotifyKind::Quota,
                    _ => NotifyKind::Blocked,
                };
                let message = if reason == "quota" {
                    format!(
                        "Cota esgotada em \"{}\". Volte ao host para continuar; sem troca automática de conta.",
                        task.title
                    )
                } else {
                    format!(
                        "Tarefa \"{}\" bloqueada: {}.",
                        task.title,
                        block_reason_pt(reason)
                    )
                };
                let hint = (reason == "quota").then_some("return_to_host");
                put(make(
                    reason,
                    TaskStatus::Blocked,
                    kind,
                    message,
                    hint,
                    &block.since,
                ));
            }
            if attempt.status == TaskStatus::Failed {
                let message = format!(
                    "Tarefa \"{}\" falhou na tentativa {}.",
                    task.title, attempt.attempt
                );
                put(make(
                    "failed",
                    TaskStatus::Failed,
                    NotifyKind::Blocked,
                    message,
                    None,
                    &attempt.updated_at,
                ));
            }
        }
    }
    out
}

/// Alertas abertos, não lidos e ainda não avisados, dos tipos permitidos.
pub fn should_notify(
    prev_ids: &HashSet<String>,
    alerts: &[Alert],
    prefs: &Prefs,
) -> Vec<Notification> {
    if !prefs.notifications {
        return Vec::new();
    }
    let allowed = |kind: NotifyKind| match &prefs.notify_kinds {
        Some(list) => list.iter().any(|name| name == kind.name()),
        None => true,
    };
    alerts
        .iter()
        .filter(|a| a.open && !a.read && !prev_ids.contains(&a.id) && allowed(a.notify_kind))
        .map(|a| Notification {
            id: a.id.clone(),
            kind: a.notify_kind,
            alert: a.clone(),
        })
        .collect()
}
