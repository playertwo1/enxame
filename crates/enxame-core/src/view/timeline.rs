//! Histórico filtrado em pt-BR. Porta de `packages/view-model/src/timeline.js`.
//! A paginação (`Page`) é nova.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use unicode_normalization::UnicodeNormalization;

use crate::RunView;

/// Nomes por actorId ou títulos por taskId.
pub type Names = HashMap<String, String>;

#[derive(Debug, Clone, Default, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Filters {
    pub text: Option<String>,
    pub actor_id: Option<String>,
    pub phase_id: Option<String>,
    pub kinds: Option<Vec<String>>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Deserialize)]
pub struct Page {
    /// Ignora eventos com seq maior, antes de tudo.
    pub until: Option<u64>,
    /// Só itens com seq menor.
    pub before: Option<u64>,
    /// Fica com os `limit` mais recentes.
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Item<'a> {
    pub seq: u64,
    pub at: String,
    #[serde(rename = "type")]
    pub event_type: String,
    pub actor_id: String,
    pub task_id: Option<String>,
    pub phase_id: Option<String>,
    pub kind: &'static str,
    pub kinds: Vec<&'static str>,
    pub summary: String,
    pub event: &'a Value,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Timeline<'a> {
    pub items: Vec<Item<'a>>,
    pub total: usize,
    pub filtered: usize,
}

/// Minúsculas sem acento, na ordem do JS: NFD, tira U+0300–U+036F, minúsculas.
pub fn fold_for_search(text: &str) -> String {
    if text.is_ascii() {
        return text.to_ascii_lowercase();
    }
    text.nfd()
        .filter(|c| !('\u{300}'..='\u{36f}').contains(c))
        .collect::<String>()
        .to_lowercase()
}

/// `String.prototype.trim` do JS: inclui U+FEFF e não inclui U+0085.
fn js_trim(text: &str) -> &str {
    text.trim_matches(|c: char| c == '\u{feff}' || (c.is_whitespace() && c != '\u{85}'))
}

fn str_of<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
    value.get(key)?.as_str()
}

/// Texto não vazio, o "verdadeiro" do JS para strings.
fn filled<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
    str_of(value, key).filter(|s| !s.is_empty())
}

/// Interpolação de template do JS para os valores que o contrato permite.
fn text(value: Option<&Value>) -> String {
    match value {
        None => "undefined".to_owned(),
        Some(Value::String(s)) => s.clone(),
        Some(other) => other.to_string(),
    }
}

fn truthy(value: Option<&Value>) -> bool {
    match value {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64() != Some(0.0),
        Some(Value::String(s)) => !s.is_empty(),
        Some(_) => true,
    }
}

/// `TABELA[chave] ?? chave`.
fn pt(table: &[(&str, &str)], value: Option<&Value>) -> String {
    let found = value
        .and_then(Value::as_str)
        .and_then(|key| table.iter().find(|(name, _)| *name == key));
    match found {
        Some((_, translated)) => (*translated).to_owned(),
        None => text(value),
    }
}

const OUTCOME_PT: &[(&str, &str)] = &[
    ("completed", "concluída"),
    ("failed", "falhou"),
    ("cancelled", "cancelada"),
];

const DECISION_REASON_PT: &[(&str, &str)] = &[
    ("simple", "tarefa simples"),
    ("coupled", "alto acoplamento"),
    ("high_risk", "alto risco"),
    ("no_subagent", "sem subagente disponível"),
    ("user_request", "pedido do usuário"),
    ("independent_parts", "partes independentes"),
    ("saves_context", "economia de contexto"),
    ("parallel", "trabalho paralelo"),
    ("independent_review", "revisão independente"),
];

const ROLE_PT: &[(&str, &str)] = &[
    ("coordination", "coordenação"),
    ("code", "código"),
    ("review", "revisão"),
    ("test", "testes"),
    ("design", "design"),
    ("build", "build"),
    ("handoff", "passagem de tarefa"),
    ("research", "pesquisa"),
    ("docs", "documentação"),
    ("security", "segurança"),
    ("bugfix", "correção de falhas"),
    ("release", "distribuição"),
];

const PRESENCE_PT: &[(&str, &str)] = &[
    ("active", "ativo"),
    ("idle", "em repouso"),
    ("offline", "offline"),
    ("unknown", "desconhecido"),
];

const ACTIVITY_PT: &[(&str, &str)] = &[
    ("starting", "iniciando"),
    ("planning", "planejando"),
    ("working", "trabalhando"),
    ("researching", "pesquisando"),
    ("coding", "codificando"),
    ("reviewing", "revisando"),
    ("testing", "testando"),
    ("resting", "descansando"),
];

const BLOCK_REASON_PT: &[(&str, &str)] = &[
    ("dependency", "dependência pendente"),
    ("human", "aguardando você"),
    ("permission", "aguardando permissão"),
    ("quota", "cota esgotada"),
    ("environment", "ambiente indisponível"),
    ("unknown", "motivo desconhecido"),
];

const INVALID_REASON_PT: &[(&str, &str)] = &[
    ("revision_changed", "revisão alterada"),
    ("artifact_changed", "artefato alterado"),
    ("artifact_missing", "artefato ausente"),
    ("check_failed", "checagem falhou"),
    ("superseded", "substituída"),
];

/// Categorias de filtro do evento; a primeira é a principal.
pub fn event_kinds(event: &Value) -> Vec<&'static str> {
    let data = |key| event.get("data").and_then(|d| str_of(d, key));
    match str_of(event, "type") {
        Some("task.failed") => vec!["failure"],
        Some("evidence.invalidated") => vec!["failure", "evidence"],
        Some("review.completed") => {
            if data("verdict") == Some("FAIL") {
                vec!["failure", "evidence"]
            } else {
                vec!["evidence"]
            }
        }
        Some("task.blocked") => {
            if matches!(data("reason"), Some("human" | "permission" | "quota")) {
                vec!["intervention", "block"]
            } else {
                vec!["block"]
            }
        }
        Some("task.cancelled" | "task.retried") => vec!["intervention"],
        Some("evidence.recorded" | "task.verified" | "task.reported") => vec!["evidence"],
        Some("plan.set" | "task.planned" | "decision.recorded") => vec!["plan"],
        Some("run.finished") => match data("outcome") {
            Some("failed") => vec!["failure", "lifecycle"],
            Some("cancelled") => vec!["intervention", "lifecycle"],
            _ => vec!["lifecycle"],
        },
        Some("actor.presence") => vec!["presence"],
        _ => vec!["lifecycle"],
    }
}

/// Frase em pt-BR só com campos do contrato.
pub fn event_summary(event: &Value, actor_names: &Names, task_titles: &Names) -> String {
    let actor_id = str_of(event, "actorId");
    let actor = actor_id
        .and_then(|id| actor_names.get(id))
        .cloned()
        .unwrap_or_else(|| text(event.get("actorId")));
    let title_of = |id: &str| {
        task_titles
            .get(id)
            .cloned()
            .unwrap_or_else(|| id.to_owned())
    };
    let task = filled(event, "taskId").map(title_of).unwrap_or_default();
    let data = |key: &str| event.get("data").and_then(|d| d.get(key));
    let attempt = text(event.get("attempt"));
    let kind = text(event.get("type"));

    match kind.as_str() {
        "run.started" => format!(
            "Execução \"{}\" iniciada em {}.",
            text(data("title")),
            text(data("projectName"))
        ),
        "run.finished" => format!("Execução encerrada ({}).", pt(OUTCOME_PT, data("outcome"))),
        "decision.recorded" => {
            let mode = if data("mode").and_then(Value::as_str) == Some("solo") {
                "direto"
            } else {
                "delegado"
            };
            format!(
                "Modo {mode} registrado ({}).",
                pt(DECISION_REASON_PT, data("reason"))
            )
        }
        "plan.set" => {
            let count = data("tasks").and_then(Value::as_array).map_or(0, Vec::len);
            let open = if truthy(data("open")) {
                " (escopo aberto)"
            } else {
                ""
            };
            format!("Plano atualizado com {count} tarefa(s){open}.")
        }
        "actor.joined" => format!(
            "{} entrou como {} ({}).",
            text(data("name")),
            pt(ROLE_PT, data("role")),
            text(data("provider"))
        ),
        "actor.presence" => {
            let activity = if truthy(data("activity")) {
                format!(" ({})", pt(ACTIVITY_PT, data("activity")))
            } else {
                String::new()
            };
            format!(
                "{actor} está {}{activity}.",
                pt(PRESENCE_PT, data("presence"))
            )
        }
        "task.planned" => format!(
            "Tarefa \"{}\" adicionada ao plano ({}).",
            text(data("title")),
            pt(ROLE_PT, data("role"))
        ),
        "task.started" => format!("{actor} iniciou \"{task}\" (tentativa {attempt})."),
        "task.blocked" => {
            let waiting = if truthy(data("waitingOn")) {
                let id = text(data("waitingOn"));
                format!(" ({})", title_of(&id))
            } else {
                String::new()
            };
            format!(
                "\"{task}\" bloqueada: {}{waiting}.",
                pt(BLOCK_REASON_PT, data("reason"))
            )
        }
        "task.reported" => {
            format!("{actor} declarou entrega em \"{task}\" (tentativa {attempt}).")
        }
        "task.failed" => format!("\"{task}\" falhou na tentativa {attempt}."),
        "task.cancelled" => format!("\"{task}\" foi cancelada na tentativa {attempt}."),
        "task.retried" => format!("Nova tentativa ({attempt}) aberta para \"{task}\"."),
        "task.verified" => {
            let revision = match data("revision") {
                None | Some(Value::Null) => String::new(),
                some => text(some),
            };
            // `slice` do JS conta unidades UTF-16.
            let short: Vec<u16> = revision.encode_utf16().take(7).collect();
            format!(
                "Entrega verificada em \"{task}\" (revisão {}).",
                String::from_utf16_lossy(&short)
            )
        }
        "evidence.recorded" => format!(
            "Evidência \"{}\" ({}) registrada com resultado {}.",
            text(data("label")),
            text(data("kind")),
            text(data("result"))
        ),
        "evidence.invalidated" => format!(
            "Evidência {} invalidada em \"{task}\": {}.",
            text(event.get("evidenceId")),
            pt(INVALID_REASON_PT, data("reason"))
        ),
        "review.completed" => {
            let independent = if truthy(data("independent")) {
                "independente "
            } else {
                ""
            };
            format!(
                "Revisão {independent}concluída em \"{task}\": {}.",
                text(data("verdict"))
            )
        }
        _ => format!("{kind} por {actor}."),
    }
}

/// Guarda um rótulo só se o id ainda não tem um.
fn learn(map: &mut Names, id: Option<&str>, label: Option<&str>) {
    if let (Some(id), Some(label)) = (id, label)
        && !map.contains_key(id)
    {
        map.insert(id.to_owned(), label.to_owned());
    }
}

pub fn timeline<'a>(
    events: &'a [Value],
    run: Option<&RunView>,
    filters: &Filters,
    page: &Page,
) -> Timeline<'a> {
    let mut actor_names = Names::new();
    let mut task_titles = Names::new();
    let mut task_phases = Names::new();
    for actor in run.iter().flat_map(|r| &r.actors) {
        actor_names.insert(actor.actor_id.clone(), actor.name.clone());
    }
    for task in run.iter().flat_map(|r| &r.tasks) {
        task_titles.insert(task.task_id.clone(), task.title.clone());
        if let Some(phase) = task.phase_id.as_ref().filter(|p| !p.is_empty()) {
            task_phases.insert(task.task_id.clone(), phase.clone());
        }
    }

    let actor_filter = filters.actor_id.as_deref().filter(|s| !s.is_empty());
    let phase_filter = filters.phase_id.as_deref().filter(|s| !s.is_empty());
    let kind_filter = filters.kinds.as_ref().filter(|k| !k.is_empty());
    let query = fold_for_search(js_trim(filters.text.as_deref().unwrap_or_default()));

    let mut items = Vec::new();
    let mut total = 0;
    let visible = events.iter().filter(|e| {
        page.until
            .is_none_or(|until| e["seq"].as_u64().is_some_and(|seq| seq <= until))
    });
    for event in visible {
        total += 1;
        if !event.is_object() {
            continue;
        }
        let kind = str_of(event, "type");
        let actor_id = str_of(event, "actorId");
        let task_id = filled(event, "taskId");
        let data = event.get("data").unwrap_or(&Value::Null);

        // Rótulos do fluxo valem mesmo para eventos que o filtro descarta.
        match kind {
            Some("actor.joined") => learn(&mut actor_names, actor_id, filled(data, "name")),
            Some("task.planned") => {
                learn(&mut task_titles, task_id, filled(data, "title"));
                learn(&mut task_phases, task_id, filled(data, "phaseId"));
            }
            Some("plan.set") => {
                for planned in data["tasks"].as_array().into_iter().flatten() {
                    let id = str_of(planned, "taskId");
                    learn(&mut task_titles, id, str_of(planned, "title"));
                    learn(&mut task_phases, id, filled(planned, "phaseId"));
                }
            }
            _ => {}
        }

        if actor_filter.is_some() && actor_id != actor_filter {
            continue;
        }
        let phase_id = match task_id {
            Some(id) => task_phases.get(id).cloned(),
            None if kind == Some("task.planned") => str_of(data, "phaseId").map(str::to_owned),
            None => None,
        };
        if let Some(wanted) = phase_filter {
            let matches = if kind == Some("plan.set") {
                data["phases"]
                    .as_array()
                    .into_iter()
                    .flatten()
                    .any(|p| str_of(p, "phaseId") == Some(wanted))
            } else {
                phase_id.as_deref() == Some(wanted)
            };
            if !matches {
                continue;
            }
        }
        let kinds = event_kinds(event);
        if kind_filter.is_some_and(|wanted| !kinds.iter().any(|k| wanted.iter().any(|w| w == k))) {
            continue;
        }
        let summary = event_summary(event, &actor_names, &task_titles);
        if !query.is_empty() && !fold_for_search(&summary).contains(&query) {
            let actor_name = actor_id
                .and_then(|id| actor_names.get(id))
                .map_or("", String::as_str);
            let task_title = task_id
                .and_then(|id| task_titles.get(id))
                .map_or("", String::as_str);
            let extra = format!(
                "{} {} {actor_name} {} {task_title}",
                text(event.get("type")),
                text(event.get("actorId")),
                task_id.unwrap_or_default()
            );
            if !fold_for_search(&extra).contains(&query) {
                continue;
            }
        }
        items.push(Item {
            seq: event["seq"].as_u64().unwrap_or_default(),
            at: str_of(event, "at").unwrap_or_default().to_owned(),
            event_type: kind.unwrap_or_default().to_owned(),
            actor_id: actor_id.unwrap_or_default().to_owned(),
            task_id: task_id.map(str::to_owned),
            phase_id,
            kind: kinds[0],
            kinds,
            summary,
            event,
        });
    }

    let filtered = items.len();
    if let Some(before) = page.before {
        items.retain(|item| item.seq < before);
    }
    if let Some(limit) = page.limit {
        items.drain(..items.len().saturating_sub(limit));
    }
    Timeline {
        items,
        total,
        filtered,
    }
}
