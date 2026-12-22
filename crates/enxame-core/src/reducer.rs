//! Porta de `packages/core/src/reducer.js`. As checagens semânticas vêm antes de qualquer mutação.

use std::collections::{HashMap, HashSet};

use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize, Serializer};
use serde_json::Value;

const RESTRICTED: [&str; 5] = [
    "plan.set",
    "task.planned",
    "task.verified",
    "evidence.invalidated",
    "run.finished",
];

/* ---------- Projeção ---------- */

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum TaskStatus {
    Planned,
    Working,
    Blocked,
    Reported,
    Verified,
    Failed,
    Cancelled,
}

/// Projeção de uma execução, com os campos de `RunView` em `contracts/event-v1.d.ts`.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunView {
    pub project_id: String,
    pub run_id: String,
    pub source: String,
    pub project_name: String,
    pub title: String,
    pub coordinator_id: String,
    pub started_at: String,
    pub updated_at: String,
    pub heartbeat_sec: Option<u64>,
    pub outcome: Option<String>,
    pub decision: Option<Decision>,
    pub actors: Vec<ActorView>,
    pub tasks: Vec<TaskView>,
    pub phases: Vec<PhaseView>,
    pub plan_open: bool,
    pub plan_changes: Vec<PlanChange>,
    pub progress: Progress,
    pub rejections: Vec<Rejection>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Decision {
    pub mode: String,
    pub reason: String,
    pub seq: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActorView {
    pub actor_id: String,
    pub name: String,
    pub role: String,
    pub provider: String,
    pub model_requested: Option<String>,
    pub model_confirmed: Option<String>,
    pub thread_id: Option<String>,
    pub presence: String,
    pub activity: Option<String>,
    pub last_event_at: String,
    pub last_presence_at: Option<String>,
    pub current_task_id: Option<String>,
    pub order: u64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskView {
    pub task_id: String,
    pub title: String,
    pub role: String,
    pub deps: Vec<String>,
    pub required: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub phase_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub checkpoint: Option<bool>,
    pub status: TaskStatus,
    pub attempt: u64,
    pub attempts: Vec<AttemptView>,
    pub actor_id: Option<String>,
    pub updated_at: String,
    pub updated_seq: u64,
    /// Saiu do plano; o histórico fica.
    pub removed: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AttemptView {
    pub attempt: u64,
    pub status: TaskStatus,
    pub actor_id: Option<String>,
    pub block: Option<Block>,
    pub started_at: Option<String>,
    pub updated_at: String,
    pub evidence: Vec<EvidenceView>,
    pub reviews: Vec<ReviewView>,
    pub verified_by: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Block {
    pub reason: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub waiting_on: Option<String>,
    pub since: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EvidenceView {
    pub evidence_id: String,
    pub kind: String,
    pub result: String,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub revision: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub artifact: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub artifact_sha256: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub exit_code: Option<i64>,
    pub actor_id: String,
    pub seq: u64,
    pub at: String,
    pub invalidated: Option<Invalidated>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Invalidated {
    pub reason: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub revision: Option<String>,
    pub seq: u64,
    pub at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReviewView {
    pub verdict: String,
    pub independent: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub revision: Option<String>,
    pub actor_id: String,
    pub seq: u64,
    pub at: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PhaseView {
    pub phase_id: String,
    pub title: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct PlanChange {
    pub seq: u64,
    pub at: String,
    pub before: i64,
    pub after: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub verified: i64,
    pub required: i64,
    /// `None` com plano aberto.
    #[serde(serialize_with = "percent_json")]
    pub percent: Option<f64>,
    pub by_status: ByStatus,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct ByStatus {
    pub planned: i64,
    pub working: i64,
    pub blocked: i64,
    pub reported: i64,
    pub verified: i64,
    pub failed: i64,
    pub cancelled: i64,
}

impl ByStatus {
    fn slot(&mut self, status: TaskStatus) -> &mut i64 {
        match status {
            TaskStatus::Planned => &mut self.planned,
            TaskStatus::Working => &mut self.working,
            TaskStatus::Blocked => &mut self.blocked,
            TaskStatus::Reported => &mut self.reported,
            TaskStatus::Verified => &mut self.verified,
            TaskStatus::Failed => &mut self.failed,
            TaskStatus::Cancelled => &mut self.cancelled,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Rejection {
    pub seq: u64,
    pub code: &'static str,
}

/// Como o `JSON.stringify`: 25 sai como `25`, não `25.0`.
fn percent_json<S: Serializer>(value: &Option<f64>, serializer: S) -> Result<S::Ok, S::Error> {
    match value {
        None => serializer.serialize_none(),
        Some(x) if x.fract() == 0.0 => serializer.serialize_i64(*x as i64),
        Some(x) => serializer.serialize_f64(*x),
    }
}

/* ---------- Entrada tipada ---------- */

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Head {
    project_id: String,
    run_id: String,
    source: String,
    seq: u64,
    at: String,
    actor_id: String,
    #[serde(rename = "type")]
    kind: String,
    task_id: Option<String>,
    attempt: Option<u64>,
    evidence_id: Option<String>,
    data: Option<Value>,
}

impl Head {
    fn body<T: DeserializeOwned>(&self) -> Option<T> {
        T::deserialize(self.data.as_ref()?).ok()
    }

    fn data_str(&self, key: &str) -> Option<&str> {
        self.data.as_ref()?.get(key)?.as_str()
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RunStartData {
    project_name: String,
    title: String,
    coordinator_id: String,
    heartbeat_sec: Option<u64>,
}

#[derive(Deserialize)]
struct RunFinishData {
    outcome: String,
}

#[derive(Deserialize)]
struct DecisionData {
    mode: String,
    reason: String,
}

#[derive(Deserialize)]
struct PlanSetData {
    open: bool,
    tasks: Vec<PlanTask>,
    #[serde(default)]
    phases: Vec<PhaseView>,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PlanTask {
    /// Vazio em `task.planned`, onde o id vem no evento.
    #[serde(default)]
    task_id: String,
    title: String,
    role: String,
    deps: Vec<String>,
    required: bool,
    phase_id: Option<String>,
    checkpoint: Option<bool>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ActorData {
    name: String,
    role: String,
    provider: String,
    model_requested: Option<String>,
    model_confirmed: Option<String>,
    thread_id: Option<String>,
}

#[derive(Deserialize)]
struct PresenceData {
    presence: String,
    activity: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct BlockedData {
    reason: String,
    waiting_on: Option<String>,
}

#[derive(Deserialize)]
struct VerifiedData {
    revision: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct EvidenceData {
    kind: String,
    result: String,
    label: String,
    revision: Option<String>,
    artifact: Option<String>,
    artifact_sha256: Option<String>,
    exit_code: Option<i64>,
}

#[derive(Deserialize)]
struct InvalidatedData {
    reason: String,
    revision: Option<String>,
}

#[derive(Deserialize)]
struct ReviewData {
    verdict: String,
    independent: bool,
    revision: Option<String>,
}

/* ---------- Redutor ---------- */

#[derive(Debug, Default)]
pub struct Reducer {
    run: Option<RunView>,
    /// Posição em `run.tasks` por taskId, inclusive das que saíram do plano.
    task_index: HashMap<String, usize>,
    /// Posição em `run.actors` por actorId.
    actor_index: HashMap<String, usize>,
    evidence_ids: HashSet<String>,
    /// Tarefas em andamento por ator, na ordem de inserção do `Set` do JS.
    active: HashMap<String, Vec<String>>,
}

impl Reducer {
    pub fn run(&self) -> Option<&RunView> {
        self.run.as_ref()
    }

    /// Aplica um evento já validado. Devolve o código da recusa, que também entra em `rejections`.
    pub fn apply(&mut self, event: &Value) -> Option<&'static str> {
        let Ok(head) = Head::deserialize(event) else {
            return Some("invalid");
        };
        let error = self.step(&head);
        // Antes de `run.started` não há onde registrar, e a execução não começa mais.
        if let Some(run) = self.run.as_mut() {
            match error {
                Some(code) => run.rejections.push(Rejection {
                    seq: head.seq,
                    code,
                }),
                None => {
                    if let Some(actor) = self
                        .actor_index
                        .get(&head.actor_id)
                        .and_then(|&i| run.actors.get_mut(i))
                    {
                        actor.last_event_at.clone_from(&head.at);
                        if head.kind == "task.started"
                            && let Some(activity) = head.data_str("activity")
                        {
                            actor.activity = Some(activity.to_owned());
                        }
                    }
                    run.updated_at.clone_from(&head.at);
                    let Progress {
                        verified, required, ..
                    } = run.progress;
                    run.progress.percent = match (run.plan_open, required) {
                        (true, _) => None,
                        (false, 0) => Some(0.0),
                        // Nesta ordem, como no JS.
                        (false, _) => Some(100.0 * verified as f64 / required as f64),
                    };
                }
            }
        }
        error
    }

    fn step(&mut self, head: &Head) -> Option<&'static str> {
        if self.run.is_none() {
            return self.start(head);
        }
        let Reducer {
            run,
            task_index,
            actor_index,
            evidence_ids,
            active,
        } = self;
        let Some(run) = run.as_mut() else {
            return Some("run_not_started");
        };
        Live {
            run,
            task_index,
            actor_index,
            evidence_ids,
            active,
        }
        .dispatch(head)
    }

    fn start(&mut self, head: &Head) -> Option<&'static str> {
        if head.kind != "run.started" || head.seq != 1 {
            return Some("run_not_started");
        }
        let Some(data) = head.body::<RunStartData>() else {
            return Some("invalid");
        };
        self.run = Some(RunView {
            project_id: head.project_id.clone(),
            run_id: head.run_id.clone(),
            source: head.source.clone(),
            project_name: data.project_name,
            title: data.title,
            coordinator_id: data.coordinator_id,
            started_at: head.at.clone(),
            updated_at: head.at.clone(),
            heartbeat_sec: data.heartbeat_sec,
            outcome: None,
            decision: None,
            actors: Vec::new(),
            tasks: Vec::new(),
            phases: Vec::new(),
            plan_open: false,
            plan_changes: Vec::new(),
            progress: Progress {
                verified: 0,
                required: 0,
                percent: Some(0.0),
                by_status: ByStatus::default(),
            },
            rejections: Vec::new(),
        });
        None
    }
}

/// O redutor depois de `run.started`.
struct Live<'a> {
    run: &'a mut RunView,
    task_index: &'a mut HashMap<String, usize>,
    actor_index: &'a mut HashMap<String, usize>,
    evidence_ids: &'a mut HashSet<String>,
    active: &'a mut HashMap<String, Vec<String>>,
}

/// O que uma mudança de tarefa toca além da própria tarefa.
struct Effects<'a> {
    progress: &'a mut Progress,
    actors: &'a mut [ActorView],
    actor_index: &'a HashMap<String, usize>,
    active: &'a mut HashMap<String, Vec<String>>,
}

impl Effects<'_> {
    fn set_active(&mut self, actor_id: &str, task_id: &str, on: bool) {
        let list = self.active.entry(actor_id.to_owned()).or_default();
        if !on {
            list.retain(|id| id != task_id);
        } else if !list.iter().any(|id| id == task_id) {
            list.push(task_id.to_owned());
        }
        let current = if on {
            Some(task_id.to_owned())
        } else {
            list.first().cloned()
        };
        if let Some(actor) = self
            .actor_index
            .get(actor_id)
            .and_then(|&i| self.actors.get_mut(i))
        {
            actor.current_task_id = current;
        }
    }

    fn count(&mut self, task: &TaskView, delta: i64) {
        if task.removed {
            return;
        }
        *self.progress.by_status.slot(task.status) += delta;
        if task.required {
            self.progress.required += delta;
            if task.status == TaskStatus::Verified {
                self.progress.verified += delta;
            }
        }
    }

    /// `update` do JS: muda o status da tarefa e da tentativa `n`, que precisa existir.
    fn update(&mut self, task: &mut TaskView, n: usize, status: TaskStatus, head: &Head) {
        self.count(task, -1);
        if task.status == TaskStatus::Working
            && let Some(actor) = &task.actor_id
        {
            self.set_active(actor, &task.task_id, false);
        }
        task.status = status;
        task.attempts[n].status = status;
        task.actor_id.clone_from(&task.attempts[n].actor_id);
        if status == TaskStatus::Working
            && !task.removed
            && let Some(actor) = &task.actor_id
        {
            self.set_active(actor, &task.task_id, true);
        }
        if status != TaskStatus::Blocked {
            task.attempts[n].block = None;
        }
        touch(task, n, head);
        self.count(task, 1);
    }
}

fn touch(task: &mut TaskView, n: usize, head: &Head) {
    task.updated_at.clone_from(&head.at);
    task.attempts[n].updated_at.clone_from(&head.at);
    task.updated_seq = head.seq;
}

fn new_attempt(attempt: u64, at: &str) -> AttemptView {
    AttemptView {
        attempt,
        status: TaskStatus::Planned,
        actor_id: None,
        block: None,
        started_at: None,
        updated_at: at.to_owned(),
        evidence: Vec::new(),
        reviews: Vec::new(),
        verified_by: None,
    }
}

/// Ids repetidos, dependências ausentes e ciclos, nesta ordem.
fn check_graph(nodes: &[(&str, Vec<&str>)]) -> Option<&'static str> {
    let mut remaining = HashMap::new();
    let mut dependents: HashMap<&str, Vec<&str>> = HashMap::new();
    for (id, deps) in nodes {
        if remaining.insert(*id, deps.len()).is_some() {
            return Some("duplicate_id");
        }
        dependents.insert(id, Vec::new());
    }
    let mut ready = Vec::new();
    for (id, deps) in nodes {
        if deps.is_empty() {
            ready.push(*id);
        }
        for dep in deps {
            match dependents.get_mut(dep) {
                Some(list) => list.push(id),
                None => return Some("unknown_dependency"),
            }
        }
    }
    let mut next = 0;
    while let Some(&id) = ready.get(next) {
        next += 1;
        for &dependent in dependents.get(id).into_iter().flatten() {
            if let Some(count) = remaining.get_mut(dependent) {
                *count = count.saturating_sub(1);
                if *count == 0 {
                    ready.push(dependent);
                }
            }
        }
    }
    (ready.len() != nodes.len()).then_some("cycle")
}

impl Live<'_> {
    fn dispatch(&mut self, head: &Head) -> Option<&'static str> {
        if RESTRICTED.contains(&head.kind.as_str()) && head.actor_id != self.run.coordinator_id {
            return Some("unauthorized");
        }
        match head.kind.as_str() {
            "run.started" => Some("run_already_started"),
            "run.finished" => self.finish(head),
            "decision.recorded" => self.decide(head),
            "plan.set" => self.set_plan(head),
            "actor.joined" => self.join(head),
            "actor.presence" => self.presence(head),
            "task.planned" => self.plan_task(head),
            _ => self.task_event(head),
        }
    }

    fn finish(&mut self, head: &Head) -> Option<&'static str> {
        let Some(data) = head.body::<RunFinishData>() else {
            return Some("invalid");
        };
        if self.run.outcome.is_some() {
            return Some("run_already_finished");
        }
        self.run.outcome = Some(data.outcome);
        None
    }

    fn decide(&mut self, head: &Head) -> Option<&'static str> {
        let Some(data) = head.body::<DecisionData>() else {
            return Some("invalid");
        };
        self.run.decision = Some(Decision {
            mode: data.mode,
            reason: data.reason,
            seq: head.seq,
        });
        None
    }

    fn join(&mut self, head: &Head) -> Option<&'static str> {
        let Some(data) = head.body::<ActorData>() else {
            return Some("invalid");
        };
        if self.actor_index.contains_key(&head.actor_id) {
            return Some("duplicate_actor");
        }
        let position = self.run.actors.len();
        self.actor_index.insert(head.actor_id.clone(), position);
        self.run.actors.push(ActorView {
            actor_id: head.actor_id.clone(),
            name: data.name,
            role: data.role,
            provider: data.provider,
            model_requested: data.model_requested,
            model_confirmed: data.model_confirmed,
            thread_id: data.thread_id,
            presence: "unknown".to_owned(),
            activity: None,
            last_event_at: head.at.clone(),
            last_presence_at: None,
            current_task_id: self
                .active
                .get(&head.actor_id)
                .and_then(|list| list.first().cloned()),
            order: position as u64,
        });
        None
    }

    fn presence(&mut self, head: &Head) -> Option<&'static str> {
        let Some(data) = head.body::<PresenceData>() else {
            return Some("invalid");
        };
        let Some(actor) = self
            .actor_index
            .get(&head.actor_id)
            .and_then(|&i| self.run.actors.get_mut(i))
        else {
            return Some("unknown_actor");
        };
        actor.presence = data.presence;
        actor.activity = data.activity;
        actor.last_presence_at = Some(head.at.clone());
        None
    }

    /// Tarefa conhecida e ainda no plano.
    fn in_plan(&self, task_id: &str) -> bool {
        self.task_index
            .get(task_id)
            .and_then(|&i| self.run.tasks.get(i))
            .is_some_and(|task| !task.removed)
    }

    fn plan_task(&mut self, head: &Head) -> Option<&'static str> {
        let (Some(task_id), Some(mut plan)) = (&head.task_id, head.body::<PlanTask>()) else {
            return Some("invalid");
        };
        plan.task_id.clone_from(task_id);
        if self.task_index.contains_key(&plan.task_id) {
            return Some("duplicate_id");
        }
        if plan.deps.iter().any(|dep| !self.in_plan(dep)) {
            return Some("unknown_dependency");
        }
        if let Some(phase) = &plan.phase_id
            && !self.run.phases.iter().any(|p| &p.phase_id == phase)
        {
            return Some("unknown_phase");
        }
        self.add_task(plan, head);
        None
    }

    fn add_task(&mut self, plan: PlanTask, head: &Head) {
        let task = TaskView {
            task_id: plan.task_id,
            title: plan.title,
            role: plan.role,
            deps: plan.deps,
            required: plan.required,
            phase_id: plan.phase_id,
            checkpoint: plan.checkpoint,
            status: TaskStatus::Planned,
            attempt: 1,
            attempts: vec![new_attempt(1, &head.at)],
            actor_id: None,
            updated_at: head.at.clone(),
            updated_seq: head.seq,
            removed: false,
        };
        self.task_index
            .insert(task.task_id.clone(), self.run.tasks.len());
        Effects {
            progress: &mut self.run.progress,
            actors: &mut self.run.actors,
            actor_index: self.actor_index,
            active: self.active,
        }
        .count(&task, 1);
        self.run.tasks.push(task);
    }

    fn set_plan(&mut self, head: &Head) -> Option<&'static str> {
        let Some(data) = head.body::<PlanSetData>() else {
            return Some("invalid");
        };
        let tasks: Vec<(&str, Vec<&str>)> = data
            .tasks
            .iter()
            .map(|t| {
                (
                    t.task_id.as_str(),
                    t.deps.iter().map(String::as_str).collect(),
                )
            })
            .collect();
        let phases: Vec<(&str, Vec<&str>)> = data
            .phases
            .iter()
            .map(|p| {
                (
                    p.phase_id.as_str(),
                    p.parent_id.iter().map(String::as_str).collect(),
                )
            })
            .collect();
        if let Some(code) = check_graph(&tasks).or_else(|| check_graph(&phases)) {
            return Some(code);
        }
        let phase_ids: HashSet<&str> = phases.iter().map(|(id, _)| *id).collect();
        if data.tasks.iter().any(|t| {
            t.phase_id
                .as_deref()
                .is_some_and(|phase| !phase_ids.contains(phase))
        }) {
            return Some("unknown_phase");
        }

        let before = self.run.progress.required;
        let plans: HashMap<&str, &PlanTask> =
            data.tasks.iter().map(|t| (t.task_id.as_str(), t)).collect();
        let mut effects = Effects {
            progress: &mut self.run.progress,
            actors: &mut self.run.actors,
            actor_index: self.actor_index,
            active: self.active,
        };
        for task in &mut self.run.tasks {
            effects.count(task, -1);
            let was_removed = task.removed;
            let plan = plans.get(task.task_id.as_str());
            task.removed = plan.is_none();
            if let Some(&plan) = plan {
                task.title.clone_from(&plan.title);
                task.role.clone_from(&plan.role);
                task.deps.clone_from(&plan.deps);
                task.required = plan.required;
                task.phase_id.clone_from(&plan.phase_id);
                task.checkpoint = plan.checkpoint;
            }
            if was_removed != task.removed
                && task.status == TaskStatus::Working
                && let Some(actor) = &task.actor_id
            {
                effects.set_active(actor, &task.task_id, !task.removed);
            }
            effects.count(task, 1);
        }
        for plan in &data.tasks {
            if !self.task_index.contains_key(&plan.task_id) {
                self.add_task(plan.clone(), head);
            }
        }
        self.run.phases = data.phases;
        self.run.plan_open = data.open;
        self.run.plan_changes.push(PlanChange {
            seq: head.seq,
            at: head.at.clone(),
            before,
            after: self.run.progress.required,
        });
        None
    }

    fn task_event(&mut self, head: &Head) -> Option<&'static str> {
        let kind = head.kind.as_str();
        // Calculado antes de emprestar a tarefa; só a transição de bloqueio o usa.
        let waiting_unknown = head
            .data_str("waitingOn")
            .is_some_and(|id| !self.in_plan(id));
        let Some(task) = head
            .task_id
            .as_ref()
            .and_then(|id| self.task_index.get(id))
            .and_then(|&i| self.run.tasks.get_mut(i))
        else {
            return Some("unknown_task");
        };
        // A prova de uma tarefa removida ainda pode ser invalidada.
        if task.removed && kind != "evidence.invalidated" {
            return Some("unknown_task");
        }
        let mut effects = Effects {
            progress: &mut self.run.progress,
            actors: &mut self.run.actors,
            actor_index: self.actor_index,
            active: self.active,
        };
        if kind == "task.retried" {
            let Some(attempt) = head.attempt.filter(|&a| a == task.attempt + 1) else {
                return Some("invalid_attempt");
            };
            if !matches!(
                task.status,
                TaskStatus::Blocked
                    | TaskStatus::Reported
                    | TaskStatus::Failed
                    | TaskStatus::Cancelled
            ) {
                return Some("invalid_transition");
            }
            task.attempts.push(new_attempt(attempt, &head.at));
            task.attempt = attempt;
            let n = task.attempts.len() - 1;
            effects.update(task, n, TaskStatus::Planned, head);
            return None;
        }
        let Some(n) = head
            .attempt
            .and_then(|a| usize::try_from(a.checked_sub(1)?).ok())
            .filter(|&n| n < task.attempts.len())
        else {
            return Some("invalid_attempt");
        };
        if head.attempt != Some(task.attempt) && kind != "evidence.invalidated" {
            return Some("invalid_attempt");
        }
        let proof = head.evidence_id.as_ref().and_then(|id| {
            task.attempts[n]
                .evidence
                .iter()
                .position(|item| &item.evidence_id == id)
        });
        match kind {
            "evidence.recorded" => {
                let (Some(id), Some(data)) = (&head.evidence_id, head.body::<EvidenceData>())
                else {
                    return Some("invalid");
                };
                if !self.evidence_ids.insert(id.clone()) {
                    return Some("duplicate_evidence");
                }
                task.attempts[n].evidence.push(EvidenceView {
                    evidence_id: id.clone(),
                    kind: data.kind,
                    result: data.result,
                    label: data.label,
                    revision: data.revision,
                    artifact: data.artifact,
                    artifact_sha256: data.artifact_sha256,
                    exit_code: data.exit_code,
                    actor_id: head.actor_id.clone(),
                    seq: head.seq,
                    at: head.at.clone(),
                    invalidated: None,
                });
            }
            "evidence.invalidated" => {
                let Some(data) = head.body::<InvalidatedData>() else {
                    return Some("invalid");
                };
                let current = &mut task.attempts[n];
                let Some(item) = proof
                    .and_then(|i| current.evidence.get_mut(i))
                    .filter(|item| item.invalidated.is_none())
                else {
                    return Some("invalid_evidence");
                };
                item.invalidated = Some(Invalidated {
                    reason: data.reason,
                    revision: data.revision,
                    seq: head.seq,
                    at: head.at.clone(),
                });
                let latest = current.attempt == task.attempt;
                if current.status == TaskStatus::Verified && current.verified_by == head.evidence_id
                {
                    current.verified_by = None;
                    if latest {
                        effects.update(task, n, TaskStatus::Reported, head);
                    } else {
                        current.status = TaskStatus::Reported;
                    }
                }
                if !latest {
                    task.attempts[n].updated_at.clone_from(&head.at);
                    return None;
                }
            }
            "review.completed" => {
                let Some(data) = head.body::<ReviewData>() else {
                    return Some("invalid");
                };
                task.attempts[n].reviews.push(ReviewView {
                    verdict: data.verdict,
                    independent: data.independent,
                    revision: data.revision,
                    actor_id: head.actor_id.clone(),
                    seq: head.seq,
                    at: head.at.clone(),
                });
            }
            "task.verified" => {
                if task.status != TaskStatus::Reported {
                    return Some("invalid_transition");
                }
                let Some(data) = head.body::<VerifiedData>() else {
                    return Some("invalid");
                };
                let current = &task.attempts[n];
                let proven = proof
                    .and_then(|i| current.evidence.get(i))
                    .is_some_and(|p| {
                        p.result == "PASS"
                            && p.invalidated.is_none()
                            && p.revision.as_ref() == Some(&data.revision)
                    });
                if !proven {
                    return Some("invalid_evidence");
                }
                if current.reviews.iter().any(|r| r.verdict == "FAIL") {
                    return Some("review_failed");
                }
                task.attempts[n].verified_by.clone_from(&head.evidence_id);
                effects.update(task, n, TaskStatus::Verified, head);
                return None;
            }
            _ => {
                use TaskStatus::{Blocked, Cancelled, Failed, Planned, Reported, Working};
                let (status, from): (_, &[TaskStatus]) = match kind {
                    "task.started" => (Working, &[Planned, Blocked]),
                    "task.blocked" => (Blocked, &[Planned, Working]),
                    "task.reported" => (Reported, &[Working]),
                    "task.failed" => (Failed, &[Working, Blocked, Reported]),
                    "task.cancelled" => (Cancelled, &[Planned, Working, Blocked, Reported]),
                    _ => return Some("invalid"),
                };
                if !from.contains(&task.status) {
                    return Some("invalid_transition");
                }
                if head.evidence_id.is_some() && proof.is_none() {
                    return Some("invalid_evidence");
                }
                if waiting_unknown {
                    return Some("unknown_dependency");
                }
                if status == Working {
                    let current = &mut task.attempts[n];
                    current.actor_id = Some(head.actor_id.clone());
                    current.started_at.get_or_insert_with(|| head.at.clone());
                }
                if status == Blocked {
                    let Some(data) = head.body::<BlockedData>() else {
                        return Some("invalid");
                    };
                    task.attempts[n].block = Some(Block {
                        reason: data.reason,
                        waiting_on: data.waiting_on,
                        since: head.at.clone(),
                    });
                }
                effects.update(task, n, status, head);
                return None;
            }
        }
        touch(task, n, head);
        None
    }
}
