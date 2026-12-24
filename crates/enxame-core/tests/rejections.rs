//! Um teste por código de recusa do redutor. Recusa não muda nada além de `rejections`.

mod common;

use common::*;
use enxame_core::Reducer;
use serde_json::{Value, json};

/// O último evento é recusado com `code`; `at` diferente mostra que `updatedAt` não muda.
fn refused(code: &str, tail: &[(&str, Value)]) {
    let mut events = journal(tail);
    let last = events.len() - 1;
    events[last]["at"] = json!(LATER);
    let before = read_events(&events[..last]);
    let after = read_events(&events);
    assert_eq!(after.issue, None);
    assert_eq!(after.cursor, events.len() as u64);
    let mut expected = run_json(&before);
    expected["rejections"]
        .as_array_mut()
        .unwrap()
        .push(json!({"seq": events.len(), "code": code}));
    assert_eq!(run_json(&after), expected);
}

fn a(kind: &'static str, fields: Value) -> (&'static str, Value) {
    on("t", kind, fields)
}

fn started() -> (&'static str, Value) {
    a("task.started", json!({}))
}

fn reported() -> (&'static str, Value) {
    a("task.reported", json!({}))
}

fn t() -> (&'static str, Value) {
    plan("t", json!({}))
}

fn joined() -> (&'static str, Value) {
    (
        "actor.joined",
        json!({"data": {"name": "A", "role": "code", "provider": "claude"}}),
    )
}

fn finished(outcome: &str) -> (&'static str, Value) {
    ("run.finished", json!({"data": {"outcome": outcome}}))
}

#[test]
fn run_not_started() {
    let mut reducer = Reducer::default();
    let tick = event(
        1,
        "decision.recorded",
        json!({"data": {"mode": "solo", "reason": "simple"}}),
    );
    assert_eq!(reducer.apply(&tick), Some("run_not_started"));
    let mut late = start();
    late["seq"] = json!(2);
    assert_eq!(reducer.apply(&late), Some("run_not_started"));
    assert!(reducer.run().is_none());
    let state = read_events(&[tick]);
    assert_eq!((state.cursor, state.run, state.issue), (1, None, None));
}

#[test]
fn run_already_started() {
    refused(
        "run_already_started",
        &[("run.started", json!({"data": start()["data"]}))],
    );
}

#[test]
fn run_already_finished() {
    refused(
        "run_already_finished",
        &[finished("completed"), finished("failed")],
    );
}

#[test]
fn unauthorized() {
    let mut other = plan("t", json!({}));
    other.1["actorId"] = json!("x");
    refused("unauthorized", &[other]);
}

#[test]
fn duplicate_actor() {
    refused("duplicate_actor", &[joined(), joined()]);
}

#[test]
fn unknown_actor() {
    refused(
        "unknown_actor",
        &[("actor.presence", json!({"data": {"presence": "active"}}))],
    );
}

#[test]
fn duplicate_id() {
    refused("duplicate_id", &[t(), t()]);
    refused(
        "duplicate_id",
        &[plan_set(false, &[("a", json!({})), ("a", json!({}))])],
    );
}

#[test]
fn unknown_dependency() {
    refused("unknown_dependency", &[plan("t", json!({"deps": ["x"]}))]);
    refused(
        "unknown_dependency",
        &[plan_set(false, &[("a", json!({"deps": ["x"]}))])],
    );
    refused(
        "unknown_dependency",
        &[
            t(),
            a(
                "task.blocked",
                json!({"data": {"reason": "dependency", "waitingOn": "x"}}),
            ),
        ],
    );
}

#[test]
fn unknown_phase() {
    refused("unknown_phase", &[plan("t", json!({"phaseId": "f"}))]);
    refused(
        "unknown_phase",
        &[plan_set(false, &[("a", json!({"phaseId": "x"}))])],
    );
}

#[test]
fn cycle() {
    refused(
        "cycle",
        &[plan_set(
            false,
            &[("a", json!({"deps": ["b"]})), ("b", json!({"deps": ["a"]}))],
        )],
    );
    let phases = json!([{"phaseId": "a", "title": "A", "parentId": "b"}, {"phaseId": "b", "title": "B", "parentId": "a"}]);
    refused(
        "cycle",
        &[(
            "plan.set",
            json!({"data": {"open": false, "tasks": [], "phases": phases}}),
        )],
    );
}

#[test]
fn unknown_task() {
    refused("unknown_task", &[started()]);
    refused("unknown_task", &[t(), plan_set(false, &[]), started()]);
}

#[test]
fn invalid_attempt() {
    refused(
        "invalid_attempt",
        &[t(), a("task.started", json!({"attempt": 2}))],
    );
    refused(
        "invalid_attempt",
        &[
            t(),
            started(),
            a("task.failed", json!({})),
            a("task.retried", json!({"attempt": 3})),
        ],
    );
}

#[test]
fn invalid_transition() {
    refused(
        "invalid_transition",
        &[t(), started(), a("task.retried", json!({"attempt": 2}))],
    );
    refused("invalid_transition", &[t(), reported()]);
    refused("invalid_transition", &[t(), verified("t", "e")]);
}

#[test]
fn duplicate_evidence() {
    refused(
        "duplicate_evidence",
        &[
            t(),
            started(),
            proof("t", "e", "PASS"),
            proof("t", "e", "PASS"),
        ],
    );
}

#[test]
fn invalid_evidence() {
    refused(
        "invalid_evidence",
        &[
            t(),
            started(),
            a("task.reported", json!({"evidenceId": "e"})),
        ],
    );
    refused(
        "invalid_evidence",
        &[
            t(),
            started(),
            proof("t", "e", "FAIL"),
            reported(),
            verified("t", "e"),
        ],
    );
    let invalidated = a(
        "evidence.invalidated",
        json!({"evidenceId": "e", "data": {"reason": "superseded"}}),
    );
    refused(
        "invalid_evidence",
        &[
            t(),
            started(),
            proof("t", "e", "PASS"),
            invalidated.clone(),
            invalidated,
        ],
    );
}

#[test]
fn review_failed() {
    let review = a(
        "review.completed",
        json!({"data": {"verdict": "FAIL", "independent": true}}),
    );
    refused(
        "review_failed",
        &[
            t(),
            started(),
            proof("t", "e", "PASS"),
            reported(),
            review,
            verified("t", "e"),
        ],
    );
}

#[test]
fn invalidating_old_evidence_of_a_removed_task_keeps_history() {
    let tail = [
        t(),
        started(),
        proof("t", "e", "PASS"),
        reported(),
        verified("t", "e"),
        plan_set(false, &[]),
        a(
            "evidence.invalidated",
            json!({"evidenceId": "e", "data": {"reason": "superseded"}}),
        ),
    ];
    let run = read_events(&journal(&tail)).run.unwrap();
    assert!(run.rejections.is_empty());
    assert_eq!(run.progress.required, 0);
    assert_eq!(run.tasks[0].attempts[0].verified_by, None);
    assert_eq!(
        run_json(&read_events(&journal(&tail)))["tasks"][0]["status"],
        json!("reported")
    );
}
