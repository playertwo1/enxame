#![allow(dead_code)]

use enxame_core::{LineDecoder, ReadState, Reader};
use serde_json::{Value, json};

pub const AT: &str = "2026-12-20T10:00:00.000Z";
pub const LATER: &str = "2026-12-20T11:00:00.000Z";

/// Junta os campos base com os do tipo, na ordem em que o JS os escreveria.
pub fn event(seq: u64, kind: &str, fields: Value) -> Value {
    let mut event = json!({
        "v": 1, "projectId": "p", "runId": "r", "source": "enxame",
        "seq": seq, "at": AT, "type": kind, "actorId": "c",
    });
    let map = event.as_object_mut().unwrap();
    for (key, value) in fields.as_object().unwrap() {
        map.insert(key.clone(), value.clone());
    }
    event
}

pub fn start() -> Value {
    event(
        1,
        "run.started",
        json!({"data": {"projectName": "P", "title": "T", "coordinatorId": "c"}}),
    )
}

pub fn line(value: &Value) -> String {
    serde_json::to_string(value).unwrap()
}

/// Lê um diário de linhas terminadas em LF.
pub fn read_bytes(bytes: &[u8]) -> ReadState {
    let mut decoder = LineDecoder::default();
    let mut reader = Reader::default();
    reader.push(decoder.push(bytes));
    reader.state()
}

pub fn read(lines: &[String]) -> ReadState {
    let mut text = String::new();
    for line in lines {
        text.push_str(line);
        text.push('\n');
    }
    read_bytes(text.as_bytes())
}

pub fn read_one(line: &str) -> ReadState {
    read(&[line.to_owned()])
}

/// `start` com o título trocado pelo JSON cru dado.
pub fn titled(raw: &str) -> String {
    line(&start()).replace("\"title\":\"T\"", &format!("\"title\":{raw}"))
}

/// Diário que começa em `start` e segue com `(tipo, campos)`.
pub fn journal(tail: &[(&str, Value)]) -> Vec<Value> {
    let mut events = vec![start()];
    for (index, (kind, fields)) in tail.iter().enumerate() {
        events.push(event(index as u64 + 2, kind, fields.clone()));
    }
    events
}

pub fn read_events(events: &[Value]) -> ReadState {
    read(&events.iter().map(line).collect::<Vec<_>>())
}

pub fn plan(task: &str, data: Value) -> (&'static str, Value) {
    let mut body = json!({"title": "T", "role": "code", "deps": [], "required": true});
    for (key, value) in data.as_object().unwrap() {
        body[key] = value.clone();
    }
    ("task.planned", json!({"taskId": task, "data": body}))
}

pub fn on(task: &str, kind: &'static str, fields: Value) -> (&'static str, Value) {
    let mut body = json!({"taskId": task, "attempt": 1});
    for (key, value) in fields.as_object().unwrap() {
        body[key] = value.clone();
    }
    (kind, body)
}

pub fn proof(task: &str, id: &str, result: &str) -> (&'static str, Value) {
    on(
        task,
        "evidence.recorded",
        json!({"evidenceId": id, "data": {"kind": "test", "result": result, "label": "L", "revision": "abcdef1"}}),
    )
}

pub fn verified(task: &str, id: &str) -> (&'static str, Value) {
    on(
        task,
        "task.verified",
        json!({"evidenceId": id, "data": {"revision": "abcdef1"}}),
    )
}

pub fn plan_set(open: bool, tasks: &[(&str, Value)]) -> (&'static str, Value) {
    let tasks: Vec<Value> = tasks
        .iter()
        .map(|(id, more)| {
            let mut task =
                json!({"taskId": id, "title": "T", "role": "code", "deps": [], "required": true});
            for (key, value) in more.as_object().unwrap() {
                task[key] = value.clone();
            }
            task
        })
        .collect();
    ("plan.set", json!({"data": {"open": open, "tasks": tasks}}))
}

pub fn run_json(state: &ReadState) -> Value {
    serde_json::to_value(&state.run).unwrap()
}
