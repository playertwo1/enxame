//! Derivações: asserts de `view-model.test.mjs` e casos de borda, com valores conferidos no JS.

mod common;

use std::collections::HashSet;
use std::time::Instant;

use enxame_core::view::alerts::{NotifyKind, Prefs, alerts, should_notify};
use enxame_core::view::graph::{graph, next_eligible};
use enxame_core::view::timeline::{Filters, Page, Timeline, fold_for_search, timeline};
use enxame_core::view::visual::{
    PresenceStatus, SourceHealth, Sprite, StateId, VISUAL, actor_state, presence, task_state,
};
use enxame_core::view::{parse_ms, updated_ms};
use enxame_core::{ActorView, ByStatus, Progress, RunView, TaskStatus, TaskView};
use serde_json::{Value, json};

/// Gerado por `demoEvents()` do JS.
const AURORA: &str = include_str!("data/aurora.jsonl");

fn aurora() -> (RunView, Vec<Value>) {
    let state = common::read_bytes(AURORA.as_bytes());
    assert_eq!(state.issue, None);
    (state.run.unwrap(), state.events)
}

fn actor<'a>(run: &'a RunView, id: &str) -> &'a ActorView {
    run.actors.iter().find(|a| a.actor_id == id).unwrap()
}

fn task<'a>(run: &'a RunView, id: &str) -> &'a TaskView {
    run.tasks.iter().find(|t| t.task_id == id).unwrap()
}

fn planned(id: &str, deps: &[&str]) -> TaskView {
    TaskView {
        task_id: id.into(),
        title: id.into(),
        role: "code".into(),
        deps: deps.iter().map(|d| (*d).to_owned()).collect(),
        required: true,
        phase_id: None,
        checkpoint: None,
        status: TaskStatus::Planned,
        attempt: 1,
        attempts: Vec::new(),
        actor_id: None,
        updated_at: common::AT.into(),
        updated_seq: 1,
        removed: false,
    }
}

fn run_with(tasks: Vec<TaskView>) -> RunView {
    RunView {
        project_id: "p".into(),
        run_id: "r".into(),
        source: "enxame".into(),
        project_name: "P".into(),
        title: "T".into(),
        coordinator_id: "c".into(),
        started_at: common::AT.into(),
        updated_at: common::AT.into(),
        heartbeat_sec: None,
        outcome: None,
        decision: None,
        actors: Vec::new(),
        tasks,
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
    }
}

fn search<'a>(events: &'a [Value], run: Option<&RunView>, text: &str) -> Timeline<'a> {
    let filters = Filters {
        text: Some(text.into()),
        ..Filters::default()
    };
    timeline(events, run, &filters, &Page::default())
}

#[test]
fn visual_and_presence_follow_the_js() {
    assert_eq!(VISUAL.len(), 18);
    for (i, info) in VISUAL.iter().enumerate() {
        assert_eq!(info.state as usize, i);
    }
    let (run, _) = aurora();
    let ok = SourceHealth::Ok;
    let ana = actor(&run, "ana");

    let coding = actor_state(&run, ana, ok, None);
    assert_eq!(
        (coding.state, coding.sprite),
        (StateId::Coding, Sprite::Work)
    );
    let carla = actor_state(&run, actor(&run, "carla"), ok, None);
    assert_eq!(
        (carla.state, carla.sprite),
        (StateId::WaitingHuman, Sprite::Still)
    );
    let api = task_state(&run, task(&run, "t-api"), ok, None);
    assert_eq!(
        (api.state, api.label),
        (StateId::Verified, "Entrega verificada")
    );
    let docs = task_state(&run, task(&run, "t-docs"), ok, None);
    assert_eq!(
        (docs.state, docs.label),
        (StateId::Reported, "Entrega declarada")
    );
    let diego = actor_state(&run, actor(&run, "diego"), ok, None);
    assert_eq!(
        (diego.state, diego.sprite),
        (StateId::Reported, Sprite::Rest)
    );

    let lost = actor_state(&run, ana, SourceHealth::Lost, None);
    assert_eq!(lost.state, StateId::NoSignal);
    let reconnecting = actor_state(&run, ana, SourceHealth::Reconnecting, None);
    assert_eq!(reconnecting.state, StateId::Reconnecting);

    let last = parse_ms(ana.last_presence_at.as_deref().unwrap()).unwrap();
    assert_eq!(
        presence(&run, ana, last + 30_000).status,
        PresenceStatus::Active
    );
    assert_eq!(
        presence(&run, ana, last + 95_000).status,
        PresenceStatus::Late
    );
    let late = actor_state(&run, ana, ok, Some(last + 95_000));
    assert_eq!(late.state, StateId::NoSignal);
    assert_ne!(late.sprite, Sprite::Rest);

    let no_heartbeat = RunView {
        heartbeat_sec: None,
        ..run.clone()
    };
    assert_eq!(
        presence(&no_heartbeat, ana, last + 999_999).status,
        PresenceStatus::Unknown
    );

    let resting_actor = ActorView {
        presence: "idle".into(),
        activity: Some("resting".into()),
        current_task_id: None,
        ..ana.clone()
    };
    let empty = RunView {
        tasks: Vec::new(),
        ..run.clone()
    };
    let resting = actor_state(&empty, &resting_actor, ok, Some(last + 5_000));
    assert_eq!(
        (resting.state, resting.sprite),
        (StateId::Resting, Sprite::Rest)
    );
}

#[test]
fn late_only_after_three_heartbeats() {
    let (run, _) = aurora();
    let ana = actor(&run, "ana");
    let limit = parse_ms(ana.last_presence_at.as_deref().unwrap()).unwrap() + 90_000;
    let at = presence(&run, ana, limit);
    assert_eq!(
        (at.late, at.elapsed_ms, at.threshold_ms),
        (false, Some(90_000), Some(90_000))
    );
    assert!(presence(&run, ana, limit + 1).late);
}

#[test]
fn dates_match_date_parse() {
    for (text, ms) in [
        ("1900-01-01T00:00:00.000Z", -2_208_988_800_000),
        ("2000-02-29T00:00:00.000Z", 951_782_400_000),
        ("0000-01-01T00:00:00.000Z", -62_167_219_200_000),
        ("0000-02-29T00:00:00.000Z", -62_162_121_600_000),
        ("9999-12-31T23:59:59.999Z", 253_402_300_799_999),
        ("2026-02-31T00:00:00.000Z", 1_772_496_000_000),
        ("2026-01-01T24:00:00.000Z", 1_767_312_000_000),
    ] {
        assert_eq!(parse_ms(text), Some(ms), "{text}");
    }
    for bad in [
        "",
        "2026-13-01T00:00:00.000Z",
        "2026-01-00T00:00:00.000Z",
        "2026-01-01T24:00:00.001Z",
        "2026-01-01T23:59:60.000Z",
        "2026-01-01 00:00:00.000Z",
        "２０２６-01-01T00:00:00.000Z",
    ] {
        assert_eq!(parse_ms(bad), None, "{bad}");
    }
    assert_eq!(
        updated_ms(&run_with(Vec::new())),
        parse_ms(common::AT).unwrap()
    );
}

fn graph_json(tasks: Vec<TaskView>) -> Value {
    serde_json::to_value(graph(&run_with(tasks))).unwrap()
}

fn node(id: &str, index: u64, layer: u64, deps: Value, missing: Value, next: Value) -> Value {
    let has_missing = missing.as_array().is_some_and(|list| !list.is_empty());
    json!({"taskId": id, "index": index, "layer": layer, "deps": deps, "missingDeps": missing,
        "hasMissingDep": has_missing, "dependents": next, "reviewState": "absent"})
}

#[test]
fn graph_orders_layers_and_marks_missing_dependencies() {
    let g = graph(&run_with(vec![
        planned("t3", &["t2", "missing-dep"]),
        planned("t1", &[]),
        planned("t2", &["t1"]),
    ]));
    assert_eq!(g.order, ["t1", "t2", "t3"]);
    assert_eq!(g.layers, [["t1"], ["t2"], ["t3"]]);
    assert!(
        g.predecessors
            .contains(&("t3".into(), vec!["t1".into(), "t2".into()]))
    );
    assert!(
        g.successors
            .contains(&("t1".into(), vec!["t2".into(), "t3".into()]))
    );
    assert!(g.has_missing_dep && !g.has_cycle);
    assert_eq!(g.missing_deps.len(), 1);
    assert_eq!(g.missing_deps[0].dep_id, "missing-dep");
    assert!(
        g.edges
            .iter()
            .any(|e| e.from == "t1" && e.to == "t2" && !e.missing)
    );
    assert!(
        g.edges
            .iter()
            .any(|e| e.from == "missing-dep" && e.to == "t3" && e.missing)
    );
}

#[test]
fn graph_with_cycle_matches_the_js() {
    let g = graph_json(vec![
        planned("a", &["b"]),
        planned("b", &["a"]),
        planned("c", &[]),
        planned("d", &["a", "c"]),
    ]);
    assert_eq!(g["order"], json!(["c", "a", "b", "d"]));
    assert_eq!(g["layers"], json!([["a", "b", "c", "d"]]));
    assert_eq!(g["hasCycle"], true);
    assert_eq!(
        g["predecessors"],
        json!({"c": [], "a": ["b"], "b": ["a", "b"], "d": ["c", "a", "b"]})
    );
    assert_eq!(
        g["successors"],
        json!({"d": [], "b": ["a"], "a": ["a", "b", "d"], "c": ["d"]})
    );
    assert_eq!(
        g["nodes"][1],
        node("a", 0, 0, json!(["b"]), json!([]), json!(["b", "d"]))
    );
}

#[test]
fn graph_self_missing_repeated_ties_and_removed_match_the_js() {
    let g = graph_json(vec![
        planned("x", &["x", "ghost"]),
        planned("y", &["x", "x"]),
    ]);
    assert_eq!(
        g["nodes"],
        json!([
            node(
                "x",
                0,
                0,
                json!(["x", "ghost"]),
                json!(["x", "ghost"]),
                json!(["y", "y"])
            ),
            node("y", 1, 1, json!(["x", "x"]), json!([]), json!([])),
        ])
    );
    assert_eq!(g["predecessors"], json!({"x": [], "y": ["x"]}));
    assert_eq!(g["hasCycle"], false);

    let removed = TaskView {
        removed: true,
        ..planned("r", &[])
    };
    let g = graph_json(vec![
        planned("t3", &[]),
        planned("t1", &[]),
        planned("t2", &["t3"]),
        removed,
        planned("z", &["r"]),
    ]);
    assert_eq!(g["order"], json!(["t3", "t1", "t2", "z"]));
    assert_eq!(g["layers"], json!([["t3", "t1", "z"], ["t2"]]));
    assert_eq!(g["missingDeps"], json!([{"taskId": "z", "depId": "r"}]));
}

#[test]
fn next_eligible_needs_verified_dependencies() {
    let verified = TaskView {
        status: TaskStatus::Verified,
        ..planned("a", &[])
    };
    let mut run = run_with(vec![verified, planned("b", &["a"]), planned("c", &["b"])]);
    assert_eq!(next_eligible(&run).map(|t| t.task_id.as_str()), Some("b"));
    run.outcome = Some("completed".into());
    assert!(next_eligible(&run).is_none());
}

fn event(seq: u64, actor: &str, kind: &str, extra: Value) -> Value {
    let mut event = json!({"v": 1, "projectId": "p", "runId": "r7", "seq": seq,
        "at": "2026-12-20T10:00:00.000Z", "source": "enxame", "actorId": actor, "type": kind});
    for (key, value) in extra.as_object().unwrap() {
        event[key] = value.clone();
    }
    event
}

#[test]
fn repeated_quota_blocks_make_one_alert_and_one_notification() {
    let mut events = vec![
        event(
            1,
            "coord",
            "run.started",
            json!({"data": {"projectName": "P", "title": "R7", "coordinatorId": "coord"}}),
        ),
        event(
            2,
            "coord",
            "actor.joined",
            json!({"data": {"name": "Coord", "role": "coordination", "provider": "claude"}}),
        ),
        event(
            3,
            "w1",
            "actor.joined",
            json!({"data": {"name": "W1", "role": "code", "provider": "grok"}}),
        ),
        event(
            4,
            "coord",
            "plan.set",
            json!({"data": {"open": false, "tasks": [{"taskId": "t1", "title": "T1", "role": "code", "deps": [], "required": true}]}}),
        ),
    ];
    for i in 0..5 {
        events.push(event(
            5 + i * 2,
            "w1",
            "task.started",
            json!({"taskId": "t1", "attempt": 1}),
        ));
        events.push(event(
            6 + i * 2,
            "w1",
            "task.blocked",
            json!({"taskId": "t1", "attempt": 1, "data": {"reason": "quota"}}),
        ));
    }
    let journal: String = events.iter().map(|e| common::line(e) + "\n").collect();
    let state = common::read_bytes(journal.as_bytes());
    assert_eq!(state.issue, None);
    let run = state.run.unwrap();
    assert!(run.rejections.is_empty());

    let none = HashSet::new();
    let grouped = alerts(&run, &none, &none);
    assert_eq!(grouped.len(), 1);
    assert_eq!(grouped[0].id, "r7:t1:1:quota");
    assert!(grouped[0].open);
    assert!(grouped[0].message.contains("host"));
    assert!(grouped[0].message.contains("sem troca automática"));

    let prefs = Prefs {
        notifications: true,
        notify_kinds: None,
    };
    let first = should_notify(&none, &grouped, &prefs);
    assert_eq!(first.len(), 1);
    assert_eq!(first[0].kind, NotifyKind::Quota);
    let sent: HashSet<String> = first.into_iter().map(|n| n.id).collect();
    assert!(should_notify(&sent, &grouped, &prefs).is_empty());
    let muted = Prefs {
        notifications: true,
        notify_kinds: Some(vec!["human".into()]),
    };
    assert!(should_notify(&none, &grouped, &muted).is_empty());
    let resolved = HashSet::from(["r7:t1:1:quota".to_owned()]);
    assert!(!alerts(&run, &resolved, &none)[0].open);
}

#[test]
fn timeline_filters_and_search() {
    let (run, events) = aurora();
    let review = search(&events, Some(&run), "revisao");
    assert!(review.filtered >= 1);
    assert_eq!(review.total, events.len());
    let none = search(&events, Some(&run), "termo-inexistente-xyz");
    assert_eq!((none.filtered, none.total), (0, events.len()));
    let all = search(&events, Some(&run), "");
    assert_eq!((all.filtered, all.total), (events.len(), events.len()));

    for (input, folded) in [("AÇÃO", "acao"), ("İ", "i"), ("ΑΣ", "ας"), ("ß", "ß")] {
        assert_eq!(fold_for_search(input), folded);
    }
    let odd = [
        json!({"seq": 1, "at": common::AT, "type": "task.planned", "actorId": "c",
        "taskId": "a", "data": {"title": "Ação İstanbul ΑΣ Straße", "role": "code"}}),
    ];
    for text in ["AÇÃO", "İ", "ΑΣ", "ß", "istanbul", "\u{feff}acao\u{a0}"] {
        assert_eq!(search(&odd, None, text).filtered, 1, "{text}");
    }
    assert_eq!(search(&odd, None, "\u{85}").filtered, 0);
    // Entrada fora do contrato não derruba nada.
    let junk = [json!(null), json!([1]), json!("x"), json!({})];
    assert_eq!(search(&junk, None, "").total, 4);
}

#[test]
fn timeline_pages_cut_before_counting() {
    let (run, events) = aurora();
    let page = |until, before, limit| {
        let page = Page {
            until,
            before,
            limit,
        };
        timeline(&events, Some(&run), &Filters::default(), &page)
    };
    let seqs = |t: &Timeline| t.items.iter().map(|i| i.seq).collect::<Vec<_>>();

    let cut = page(Some(15), None, None);
    assert_eq!((cut.total, cut.filtered, cut.items.len()), (15, 15, 15));
    let older = page(None, Some(10), Some(3));
    assert_eq!(seqs(&older), [7, 8, 9]);
    assert_eq!((older.total, older.filtered), (events.len(), events.len()));
    let both = page(Some(5), Some(10), Some(2));
    assert_eq!(seqs(&both), [4, 5]);
    assert_eq!((both.total, both.filtered), (5, 5));
    assert!(page(None, None, Some(0)).items.is_empty());
}

#[test]
fn ten_thousand_events_filtered_by_text() {
    let (run, mut events) = aurora();
    for seq in events.len() as u64 + 1..=10_000 {
        events.push(
            json!({"v": 1, "projectId": "aurora", "runId": "demo-aurora", "seq": seq,
            "at": common::AT, "source": "demo", "actorId": "ana", "type": "actor.presence",
            "data": {"presence": "active", "activity": "coding"}}),
        );
    }
    let filters = Filters {
        text: Some("codificando".into()),
        kinds: Some(vec!["presence".into()]),
        ..Filters::default()
    };
    // Melhor de 10, como no JS: uma medição só estoura com a máquina ocupada.
    let measure = || {
        let clock = Instant::now();
        let found = timeline(&events, Some(&run), &filters, &Page::default());
        (clock.elapsed(), found)
    };
    let (mut elapsed, found) = measure();
    for _ in 1..10 {
        elapsed = elapsed.min(measure().0);
    }
    println!("timeline(10k) com texto: {elapsed:?}");
    assert!(found.filtered > 9000);
    assert_eq!(found.total, 10_000);
    if !cfg!(debug_assertions) {
        assert!(elapsed.as_millis() < 50, "{elapsed:?}");
    }
}
