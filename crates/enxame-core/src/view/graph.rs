//! Grafo de dependências e próxima tarefa. Porta de `packages/view-model/src/graph.js`.

use std::cmp::Reverse;
use std::collections::{BTreeSet, BinaryHeap, HashMap};

use serde::ser::SerializeMap;
use serde::{Serialize, Serializer};

use crate::{ReviewView, RunView, TaskStatus, TaskView};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ReviewState {
    Absent,
    Approved,
    Rejected,
    NotRun,
}

/// Revisão da tentativa atual, distinguindo ausente de reprovada.
pub fn review_status(task: &TaskView) -> ReviewState {
    let reviews: &[ReviewView] = task
        .attempts
        .iter()
        .find(|a| a.attempt == task.attempt)
        .or(task.attempts.last())
        .map_or(&[], |a| &a.reviews);
    if reviews.is_empty() {
        ReviewState::Absent
    } else if reviews.iter().any(|r| r.verdict == "FAIL") {
        ReviewState::Rejected
    } else if reviews.iter().any(|r| r.verdict == "PASS") {
        ReviewState::Approved
    } else {
        ReviewState::NotRun
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Node {
    pub task_id: String,
    pub index: usize,
    pub layer: usize,
    pub deps: Vec<String>,
    pub missing_deps: Vec<String>,
    pub has_missing_dep: bool,
    pub dependents: Vec<String>,
    pub review_state: ReviewState,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Edge {
    pub from: String,
    pub to: String,
    pub missing: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MissingDep {
    pub task_id: String,
    pub dep_id: String,
}

/// Pares (tarefa, lista) que saem como objeto JSON, na ordem de inserção.
pub type Related = Vec<(String, Vec<String>)>;

fn as_map<S: Serializer>(pairs: &Related, serializer: S) -> Result<S::Ok, S::Error> {
    let mut map = serializer.serialize_map(Some(pairs.len()))?;
    for (key, value) in pairs {
        map.serialize_entry(key, value)?;
    }
    map.end()
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Graph {
    pub nodes: Vec<Node>,
    pub edges: Vec<Edge>,
    pub layers: Vec<Vec<String>>,
    pub order: Vec<String>,
    #[serde(serialize_with = "as_map")]
    pub predecessors: Related,
    #[serde(serialize_with = "as_map")]
    pub successors: Related,
    pub missing_deps: Vec<MissingDep>,
    pub has_missing_dep: bool,
    pub has_cycle: bool,
}

/// Camadas, ordem topológica estável pelo plano, transitivos e dependências ausentes.
pub fn graph(run: &RunView) -> Graph {
    // Aqui tarefa é o índice na lista sem as removidas, que é o desempate do JS.
    let tasks: Vec<&TaskView> = run.tasks.iter().filter(|t| !t.removed).collect();
    let count = tasks.len();
    let index: HashMap<&str, usize> = tasks
        .iter()
        .enumerate()
        .map(|(i, t)| (t.task_id.as_str(), i))
        .collect();

    let mut in_degree = vec![0usize; count];
    let mut dependents = vec![Vec::new(); count];
    let mut known = vec![Vec::new(); count];
    let mut missing = vec![Vec::new(); count];
    let mut edges = Vec::new();
    let mut missing_deps = Vec::new();
    for (i, task) in tasks.iter().enumerate() {
        for dep in &task.deps {
            // Depender de si mesma conta como ausente.
            let found = index.get(dep.as_str()).filter(|_| dep != &task.task_id);
            edges.push(Edge {
                from: dep.clone(),
                to: task.task_id.clone(),
                missing: found.is_none(),
            });
            if let Some(&j) = found {
                dependents[j].push(i);
                known[i].push(j);
                in_degree[i] += 1;
            } else {
                missing[i].push(dep.clone());
                missing_deps.push(MissingDep {
                    task_id: task.task_id.clone(),
                    dep_id: dep.clone(),
                });
            }
        }
    }

    let mut queue: BinaryHeap<Reverse<usize>> = (0..count)
        .filter(|&i| in_degree[i] == 0)
        .map(Reverse)
        .collect();
    let mut order = Vec::with_capacity(count);
    let mut layer: Vec<Option<usize>> = vec![None; count];
    while let Some(Reverse(i)) = queue.pop() {
        order.push(i);
        let depth = known[i]
            .iter()
            .map(|&dep: &usize| layer[dep].unwrap_or(0) + 1)
            .max()
            .unwrap_or(0);
        layer[i] = Some(depth);
        for &next in &dependents[i] {
            in_degree[next] -= 1;
            if in_degree[next] == 0 {
                queue.push(Reverse(next));
            }
        }
    }
    // Quem sobrou está num ciclo ou depende dele: entra no fim, na camada 0.
    let has_cycle = order.len() < count;
    for (i, slot) in layer.iter_mut().enumerate() {
        if slot.is_none() {
            order.push(i);
            *slot = Some(0);
        }
    }

    let id = |i: usize| tasks[i].task_id.clone();
    let ids = |list: &[usize]| list.iter().map(|&i| id(i)).collect::<Vec<_>>();

    let mut layers: Vec<Vec<usize>> = Vec::new();
    for &i in &order {
        let depth = layer[i].unwrap_or(0);
        if layers.len() <= depth {
            layers.resize_with(depth + 1, Vec::new);
        }
        layers[depth].push(i);
    }
    for list in &mut layers {
        list.sort_unstable();
    }

    let mut position = vec![0usize; count];
    for (at, &i) in order.iter().enumerate() {
        position[i] = at;
    }
    // Fecho transitivo num passe; num ciclo, o vizinho ainda não calculado vale vazio, como no JS.
    let closure = |walk: &mut dyn Iterator<Item = usize>, direct: &[Vec<usize>]| {
        let mut done: Vec<Vec<usize>> = vec![Vec::new(); count];
        let mut pairs = Vec::with_capacity(count);
        for i in walk {
            let mut set = BTreeSet::new();
            for &j in &direct[i] {
                set.insert(j);
                set.extend(done[j].iter().copied());
            }
            let mut list: Vec<usize> = set.into_iter().collect();
            list.sort_unstable_by_key(|&j| position[j]);
            pairs.push((id(i), ids(&list)));
            done[i] = list;
        }
        pairs
    };
    let predecessors = closure(&mut order.iter().copied(), &known);
    let successors = closure(&mut order.iter().rev().copied(), &dependents);

    let nodes = order
        .iter()
        .map(|&i| {
            let mut next = dependents[i].clone();
            next.sort_unstable();
            Node {
                task_id: id(i),
                index: i,
                layer: layer[i].unwrap_or(0),
                deps: tasks[i].deps.clone(),
                missing_deps: missing[i].clone(),
                has_missing_dep: !missing[i].is_empty(),
                dependents: ids(&next),
                review_state: review_status(tasks[i]),
            }
        })
        .collect();

    Graph {
        nodes,
        edges,
        layers: layers.iter().map(|list| ids(list)).collect(),
        order: ids(&order),
        predecessors,
        successors,
        has_missing_dep: !missing_deps.is_empty(),
        missing_deps,
        has_cycle,
    }
}

/// Próxima tarefa planejada com tudo verificado; as obrigatórias primeiro. Só propõe.
pub fn next_eligible(run: &RunView) -> Option<&TaskView> {
    if run.outcome.is_some() {
        return None;
    }
    let live = || run.tasks.iter().filter(|t| !t.removed);
    let by_id: HashMap<&str, &TaskView> = live().map(|t| (t.task_id.as_str(), t)).collect();
    let eligible = || {
        live().filter(|task| {
            task.status == TaskStatus::Planned
                && task.deps.iter().all(|dep| {
                    by_id
                        .get(dep.as_str())
                        .is_some_and(|t| t.status == TaskStatus::Verified)
                })
        })
    };
    eligible()
        .find(|t| t.required)
        .or_else(|| eligible().next())
}
