//! Uma entrada por armadilha de `docs/qa/P1R.md` e da spec.

mod common;

use std::time::Instant;

use common::*;
use enxame_core::{
    LINE_BYTES, LineDecoder, LineError, Reader, canonical, is_disk_id, is_id, is_label, parse_json,
    validate_event,
};
use serde_json::{Value, json};

fn refused(line: &str) -> enxame_core::Issue {
    let state = read_one(line);
    assert_eq!(state.cursor, 0, "{line}");
    assert!(state.run.is_none(), "{line}");
    state.issue.expect("recusa")
}

fn accepted(line: &str) {
    let state = read_one(line);
    assert_eq!(state.issue, None, "{line}");
    assert_eq!(state.cursor, 1, "{line}");
}

fn with_seq(value: &str) -> String {
    line(&start()).replace("\"seq\":1", &format!("\"seq\":{value}"))
}

#[test]
fn secrets_paths_and_controls_in_labels() {
    for title in [
        "task-abcdefghijklmnop",
        "sk-abcdefghijk",
        "senha\u{200b}=x",
        "desk-ui",
        "e/ou",
    ] {
        assert!(is_label(title), "{title:?}");
        accepted(&titled(&line(&json!(title))));
    }
    for title in [
        "_sk-abcdefghijkl",
        "ação-sk-abcdefghijkl",
        "sk-abcdefghijkl",
        "SK-abcdefghijkl",
        "senha\u{feff}=x",
        "senha\u{85}=x",
        "senha\u{a0}=x",
        "senha\u{3000}=x",
        "Token =x",
        "Bearer x",
        "ghp_x",
        "github_pat_x",
        "AKIA",
        "AIza",
        "xoxb-1",
        "-----BEGIN KEY",
        "eyJa.b.c",
        "a C:\\x",
        "ver /etc",
        "\\\\srv\\x",
        "a\tb",
        "a\u{7f}b",
        "",
    ] {
        assert!(!is_label(title), "{title:?}");
        assert_eq!(refused(&titled(&line(&json!(title)))).code, "invalid");
    }
}

#[test]
fn label_size_counts_code_points() {
    assert!(is_label(&"🐝".repeat(80)));
    assert!(!is_label(&"🐝".repeat(81)));
}

#[test]
fn ids_and_reserved_names() {
    assert!(is_id("a.b:c_d-1"));
    assert!(!is_id("-a"));
    assert!(!is_id("a\n"));
    assert!(!is_id(&"a".repeat(65)));
    assert!(!is_id("ghp_abc"));
    for name in ["CON", "com1", "Lpt9", "a.b", "-a", "a:b"] {
        assert!(!is_disk_id(name), "{name}");
    }
    assert!(is_disk_id("com10"));
}

#[test]
fn relative_paths_and_dates() {
    let evidence = |artifact: &str, at: &str| {
        let mut event = event(
            1,
            "evidence.recorded",
            json!({"taskId": "t", "attempt": 1, "evidenceId": "e",
                   "data": {"kind": "test", "result": "PASS", "label": "L", "artifact": artifact}}),
        );
        event["at"] = json!(at);
        validate_event(&event).map_err(|invalid| invalid.path)
    };
    assert_eq!(evidence("a/b.txt", AT), Ok(()));
    for path in [
        "/a", "a/", "a//b", "../a", "a/.", "a./b", "a /b", "a<b", "C:/x", "a:b",
    ] {
        assert_eq!(
            evidence(path, AT),
            Err("$.data.artifact".to_owned()),
            "{path}"
        );
    }
    assert_eq!(evidence("a", "2028-02-29T00:00:00.000Z"), Ok(()));
    assert_eq!(
        evidence("a", "2026-02-29T00:00:00.000Z"),
        Err("$.at".to_owned())
    );
    assert_eq!(
        evidence("a", "2026-12-20T10:00:00Z"),
        Err("$.at".to_owned())
    );
    assert_eq!(
        evidence("a", "2026-12-20T10:00:00.000Z\n"),
        Err("$.at".to_owned())
    );
}

#[test]
fn integers_written_in_other_forms() {
    for value in ["1.0", "1e0", "10e-1", "1.0000000000000001"] {
        accepted(&with_seq(value));
    }
    assert_eq!(parse_json(b"1.0"), Some(json!(1)));
    assert_eq!(canonical(&parse_json(b"-0").unwrap()), "0");
}

#[test]
fn seq_limits() {
    for value in ["-0", "0", "-1", "1.5", "\"1\"", "9007199254740992", "1e400"] {
        let issue = refused(&with_seq(value));
        assert_eq!((issue.code, issue.seq), ("invalid", None), "{value}");
    }
    let state = read_one(&with_seq("9007199254740991"));
    assert_eq!(state.pending_seqs, [9007199254740991]);
    assert_eq!(state.issue.unwrap().seq, Some(1));
    // Não é arredondado para dentro da faixa.
    assert_eq!(
        parse_json(b"9007199254740992"),
        Some(json!(9007199254740992_u64))
    );
}

#[test]
fn versions() {
    let version = |value: &str| line(&start()).replace("\"v\":1", &format!("\"v\":{value}"));
    accepted(&version("1.0"));
    accepted(&version("2,\"v\":1"));
    for (raw, found) in [("2", json!(2)), ("1.5", json!(1.5))] {
        let issue = refused(&version(raw));
        assert_eq!(issue.code, "unsupported_version", "{raw}");
        assert_eq!(issue.seq, Some(1));
        assert_eq!(issue.found_version, Some(found), "{raw}");
    }
    // Fora da faixa de double o JS diz `unsupported_version`; os dois recusam.
    assert_eq!(refused(&version("1e400")).code, "invalid");
    let issue = refused(&version("\"1\""));
    assert_eq!((issue.code, issue.found_version), ("invalid", None));
}

#[test]
fn canonical_sorts_keys_and_treats_one_and_one_point_zero_as_equal() {
    let value = parse_json(br#"{"b":[1.0,"\u0001\n"],"a":{"d":null,"c":true}}"#).unwrap();
    assert_eq!(
        canonical(&value),
        r#"{"a":{"c":true,"d":null},"b":[1,"\u0001\n"]}"#
    );
    // UTF-16: o par surrogate de 🐝 vem antes de U+FF5E.
    assert_eq!(canonical(&json!({"～": 1, "🐝": 2})), "{\"🐝\":2,\"～\":1}");

    let exit = |code: &str| {
        format!(
            r#"{{"v":1,"projectId":"p","runId":"r","source":"enxame","seq":2,"at":"{AT}","type":"evidence.recorded","actorId":"c","taskId":"t","attempt":1,"evidenceId":"e","data":{{"kind":"test","result":"PASS","label":"L","exitCode":{code}}}}}"#
        )
    };
    let state = read(&[line(&start()), exit("1"), exit("1.0")]);
    assert_eq!((state.cursor, state.duplicates, state.issue), (2, 1, None));
}

#[test]
fn repeated_key_keeps_the_last_value() {
    let state = read_one(&titled("\"A\",\"title\":\"T\""));
    assert_eq!(state.run.unwrap().title, "T");
    accepted(&titled("\"senha=x\",\"title\":\"T\""));
}

#[test]
fn surrogates() {
    for title in [
        "\"\\ud800\"",
        "\"a\\udc00\"",
        "\"\\udc00\\ud800\"",
        "\"\\ud800x\"",
    ] {
        let issue = refused(&titled(title));
        assert_eq!((issue.code, issue.seq), ("invalid", None), "{title}");
    }
    let state = read_one(&titled("\"\\ud83d\\udc1d\""));
    assert_eq!(state.run.unwrap().title, "🐝");
}

#[test]
fn proto_is_an_ordinary_extra_key() {
    let inside = refused(&titled("\"T\",\"__proto__\":{}"));
    assert_eq!(inside.code, "invalid");
    let mut event = start();
    event["data"]["__proto__"] = json!({});
    assert_eq!(validate_event(&event).unwrap_err().path, "$.data");
    let mut event = start();
    event["__proto__"] = json!({});
    assert_eq!(validate_event(&event).unwrap_err().path, "$");
    let mut event = start();
    event["type"] = json!("__proto__");
    assert_eq!(validate_event(&event).unwrap_err().path, "$.type");
}

#[test]
fn path_follows_input_order_and_missing_fields_come_first() {
    let path = |text: &str| {
        let value = parse_json(text.as_bytes()).unwrap();
        validate_event(&value).unwrap_err().path
    };
    let base = line(&start());
    let bad_at = "\"at\":\"x\",\"seq\":0,";
    let bad_seq = "\"seq\":0,\"at\":\"x\",";
    let original = format!("\"seq\":1,\"at\":\"{AT}\",");
    assert_eq!(path(&base.replace(&original, bad_at)), "$.at");
    assert_eq!(path(&base.replace(&original, bad_seq)), "$.seq");
    // `v` errado no tipo e `projectId` ausente: o ausente vem antes.
    let missing = base
        .replace("\"v\":1", "\"v\":\"1\"")
        .replace("\"projectId\":\"p\",", "");
    assert_eq!(path(&missing), "$.projectId");
    let both_missing = missing.replace("\"runId\":\"r\",", "");
    assert_eq!(path(&both_missing), "$.projectId");
    let nested = event(
        1,
        "plan.set",
        json!({"data": {"open": true, "tasks": [{"taskId": "a", "title": "T", "role": "code", "deps": [1], "required": true}]}}),
    );
    assert_eq!(
        validate_event(&nested).unwrap_err().path,
        "$.data.tasks[0].deps[0]"
    );
}

#[test]
fn line_limit_counts_raw_bytes_and_canonical_bytes() {
    let padded = |size: usize| {
        let mut text = line(&start());
        text.push_str(&" ".repeat(size - text.len()));
        text
    };
    accepted(&padded(LINE_BYTES));
    let issue = refused(&padded(LINE_BYTES + 1));
    assert_eq!(
        (issue.code, issue.seq, issue.line),
        ("too_large", None, Some(1))
    );

    // 80 títulos de 80 `é`: menos de 16 Ki caracteres, mais de 16 KiB.
    let tasks: Vec<Value> = (0..80)
        .map(|i| json!({"taskId": format!("t{i}"), "title": "é".repeat(80), "role": "code", "deps": [], "required": true}))
        .collect();
    let big = event(
        2,
        "plan.set",
        json!({"data": {"open": false, "tasks": tasks}}),
    );
    let state = read(&[line(&start()), line(&big)]);
    let issue = state.issue.unwrap();
    assert_eq!(
        (state.cursor, issue.code, issue.line),
        (1, "too_large", Some(2))
    );

    // Crua cabe, canônica não: `1e15` cresce ao virar inteiro.
    let mut value = String::from(
        r#"{"v":1,"projectId":"p","runId":"r","source":"enxame","seq":1,"at":"2026-12-20T10:00:00.000Z","type":"plan.set","actorId":"c","data":{"open":true,"tasks":["#,
    );
    let task = r#"{"taskId":"a","title":"T","role":"code","deps":[],"required":true},"#;
    while value.len() + task.len() < LINE_BYTES - 100 {
        value.push_str(task);
    }
    value.pop();
    value.push_str("]}}");
    assert!(value.len() <= LINE_BYTES);
    accepted(&value);
}

#[test]
fn bom_crlf_empty_and_non_object_lines() {
    let bom = refused(&format!("\u{feff}{}", line(&start())));
    assert_eq!((bom.code, bom.seq), ("invalid", None));
    accepted(&format!("{}\r", line(&start())));

    let empty = read(&[
        line(&start()),
        String::new(),
        line(&event(
            2,
            "run.finished",
            json!({"data": {"outcome": "completed"}}),
        )),
    ]);
    let issue = empty.issue.unwrap();
    assert_eq!(
        (empty.cursor, issue.code, issue.seq, issue.line),
        (1, "invalid", None, Some(2))
    );

    for text in [
        "null", "1", "\"x\"", "true", "[]", "[{}]", "{}", "{", "01", "1.", "tru",
    ] {
        let issue = refused(text);
        assert_eq!(
            (issue.code, issue.seq, issue.line),
            ("invalid", None, Some(1)),
            "{text}"
        );
    }

    let mut bytes = format!("{}\n", line(&start())).into_bytes();
    bytes.extend_from_slice(&[0x22, 0xff, 0x22, b'\n']);
    let state = read_bytes(&bytes);
    assert_eq!((state.cursor, state.issue.unwrap().code), (1, "invalid"));
}

#[test]
fn decoder_joins_chunks_and_keeps_the_tail() {
    let text = format!("{}\n{{\"title\":\"🐝", line(&start()));
    let bytes = &text.as_bytes()[..text.len() - 2];
    let mut decoder = LineDecoder::default();
    let mut lines = Vec::new();
    for byte in bytes {
        lines.extend(decoder.push(std::slice::from_ref(byte)));
    }
    assert_eq!((lines.len(), lines[0].number, decoder.tail()), (1, 1, 12));

    let mut long = LineDecoder::default();
    assert!(long.push(&vec![b'x'; LINE_BYTES]).is_empty());
    assert!(long.push(b"yy").is_empty());
    assert_eq!(long.tail(), LINE_BYTES as u64 + 2);
    let lines = long.push(b"\n{}\n");
    assert_eq!(lines[0].value, Err(LineError::TooLarge));
    assert_eq!(lines[1].value, Ok(json!({})));
}

#[test]
fn deep_nesting_and_garbage_never_panic() {
    for depth in [128, 129, 8000] {
        let text = format!(
            r#"{{"v":1,"x":{}{}}}"#,
            "[".repeat(depth),
            "]".repeat(depth)
        );
        assert_eq!(refused(&text).code, "invalid", "{depth}");
    }
    assert!(parse_json(&[b'['; 100_000]).is_none());
    let samples = [
        line(&start()),
        r#"{"a":"\u12é\ud800\u","b":-1.5e+}"#.to_owned(),
    ];
    for sample in samples {
        let bytes = sample.as_bytes();
        for cut in 0..bytes.len() {
            parse_json(&bytes[..cut]);
            let mut changed = bytes.to_vec();
            changed[cut] = b'\\';
            parse_json(&changed);
            changed[cut] = 0xff;
            parse_json(&changed);
        }
    }
}

fn tick(seq: u64, reason: &str) -> Value {
    event(
        seq,
        "decision.recorded",
        json!({"data": {"mode": "solo", "reason": reason}}),
    )
}

#[test]
fn gap_conflict_duplicate_and_suspension() {
    let gap = read(&[
        line(&start()),
        line(&tick(2, "simple")),
        line(&tick(4, "simple")),
    ]);
    let issue = gap.issue.unwrap();
    assert_eq!((gap.cursor, gap.pending_seqs), (2, vec![4]));
    assert_eq!((issue.code, issue.seq, issue.line), ("gap", Some(3), None));

    let ordered = read(&[
        line(&start()),
        line(&tick(3, "simple")),
        line(&tick(2, "simple")),
    ]);
    assert_eq!((ordered.cursor, ordered.issue), (3, None));

    // Conflito de seq já aplicado suspende: o seq 3 não entra.
    let conflict = read(&[
        line(&start()),
        line(&tick(2, "simple")),
        line(&tick(2, "coupled")),
        line(&tick(3, "simple")),
    ]);
    let issue = conflict.issue.unwrap();
    assert_eq!(
        (conflict.cursor, issue.code, issue.seq, issue.line),
        (2, "conflict", Some(2), Some(3))
    );

    // Conflito de seq ainda pendente não suspende, mas o cursor para antes dele.
    let pending = read(&[
        line(&start()),
        line(&tick(4, "simple")),
        line(&tick(4, "coupled")),
        line(&tick(2, "simple")),
        line(&tick(3, "simple")),
        line(&tick(5, "simple")),
    ]);
    let issue = pending.issue.unwrap();
    assert_eq!((pending.cursor, pending.pending_seqs), (3, vec![4, 5]));
    assert_eq!(
        (issue.code, issue.seq, issue.line),
        ("conflict", Some(4), Some(3))
    );

    let mut other = tick(2, "simple");
    other["runId"] = json!("s");
    let mixed = read(&[line(&start()), line(&other), line(&tick(2, "simple"))]);
    assert_eq!((mixed.cursor, mixed.issue.unwrap().code), (1, "conflict"));

    // Erro estrutural suspende também os próximos `push`.
    let mut decoder = LineDecoder::default();
    let mut reader = Reader::default();
    reader.push(decoder.push(b"x\n"));
    reader.push(decoder.push(format!("{}\n", line(&start())).as_bytes()));
    assert_eq!(reader.state().cursor, 0);
}

#[test]
fn percent_is_integer_when_whole_and_null_while_open() {
    for (total, done, text) in [
        (4, 1, "25"),
        (3, 1, "33.333333333333336"),
        (3, 2, "66.66666666666667"),
        (7, 3, "42.857142857142854"),
        (25, 7, "28"),
        (4, 4, "100"),
        (1, 0, "0"),
    ] {
        let names: Vec<String> = (0..total).map(|i| format!("t{i}")).collect();
        let tasks: Vec<(&str, Value)> = names.iter().map(|n| (n.as_str(), json!({}))).collect();
        let mut events = vec![plan_set(false, &tasks)];
        for (i, task) in names.iter().take(done).enumerate() {
            let id = format!("e{i}");
            events.push(on(task, "task.started", json!({})));
            events.push(proof(task, &id, "PASS"));
            events.push(on(task, "task.reported", json!({})));
            events.push(verified(task, &id));
        }
        let state = read_events(&journal(&events));
        let progress = serde_json::to_string(&state.run.unwrap().progress).unwrap();
        assert!(
            progress.contains(&format!("\"percent\":{text},")),
            "{progress}"
        );
    }
    let open = read_events(&journal(&[plan_set(true, &[("a", json!({}))])]));
    assert_eq!(run_json(&open)["progress"]["percent"], Value::Null);
}

#[test]
fn optional_plan_fields_are_absent_and_dropped_by_a_new_plan() {
    let with = plan_set(false, &[("a", json!({"checkpoint": true}))]);
    let without = plan_set(false, &[("a", json!({}))]);
    let first = run_json(&read_events(&journal(std::slice::from_ref(&with))));
    assert_eq!(first["tasks"][0]["checkpoint"], json!(true));
    assert!(first["tasks"][0].get("phaseId").is_none());
    let second = run_json(&read_events(&journal(&[with, without])));
    assert!(second["tasks"][0].get("checkpoint").is_none());

    let phased = (
        "plan.set",
        json!({"data": {"open": false,
        "phases": [{"phaseId": "f", "title": "F"}],
        "tasks": [{"taskId": "a", "title": "T", "role": "code", "deps": [], "required": true, "phaseId": "f"}]}}),
    );
    let run = run_json(&read_events(&journal(&[
        phased.clone(),
        plan_set(false, &[("a", json!({}))]),
    ])));
    assert!(run["tasks"][0].get("phaseId").is_none());
    assert_eq!(run["phases"], json!([]));
    let kept = run_json(&read_events(&journal(&[phased])));
    assert!(kept["phases"][0].get("parentId").is_none());
}

#[test]
fn current_task_follows_the_insertion_order() {
    let join = (
        "actor.joined",
        json!({"data": {"name": "A", "role": "code", "provider": "claude"}}),
    );
    let base = vec![
        plan("z", json!({})),
        plan("a", json!({})),
        plan("m", json!({})),
        on("z", "task.started", json!({})),
        on("a", "task.started", json!({})),
        on("m", "task.started", json!({})),
    ];
    let current = |tail: &[(&str, Value)]| {
        let mut events = base.clone();
        events.extend_from_slice(tail);
        read_events(&journal(&events)).run.unwrap().actors[0]
            .current_task_id
            .clone()
    };
    // Ator que entra depois: a primeira tarefa iniciada.
    assert_eq!(current(std::slice::from_ref(&join)).as_deref(), Some("z"));
    let cancel = on("z", "task.cancelled", json!({}));
    assert_eq!(
        current(&[join.clone(), cancel.clone()]).as_deref(),
        Some("a")
    );
    let others = [
        join.clone(),
        cancel,
        on("a", "task.cancelled", json!({})),
        on("m", "task.cancelled", json!({})),
    ];
    assert_eq!(current(&others), None);
    // Fora do plano deixa de ser a atual.
    let keep = plan_set(false, &[("m", json!({}))]);
    assert_eq!(current(&[join, keep]).as_deref(), Some("m"));
}

#[test]
fn at_replays_up_to_the_sequence() {
    let events = journal(&[plan("a", json!({})), on("a", "task.started", json!({}))]);
    let mut decoder = LineDecoder::default();
    let mut reader = Reader::default();
    for event in &events {
        reader.push(decoder.push(format!("{}\n", line(event)).as_bytes()));
    }
    assert!(reader.at(0).is_none());
    assert!(reader.at(1).unwrap().tasks.is_empty());
    assert_eq!(reader.at(2).unwrap().progress.by_status.planned, 1);
    assert_eq!(reader.at(99), reader.state().run);
    assert_eq!(reader.state().events, events);
}

#[test]
fn ten_thousand_events_are_fast() {
    let mut events = vec![plan("a", json!({})), on("a", "task.started", json!({}))];
    for i in 0..10_000 {
        events.push(proof("a", &format!("e{i}"), "PASS"));
    }
    let text: String = journal(&events)
        .iter()
        .map(|event| format!("{}\n", line(event)))
        .collect();
    // Aquece as expressões regulares fora da medição.
    validate_event(&start()).unwrap();
    let started = Instant::now();
    let state = read_bytes(text.as_bytes());
    let elapsed = started.elapsed();
    assert_eq!(state.cursor, 10_003);
    println!("10 mil eventos: {elapsed:?}");
    if !cfg!(debug_assertions) {
        assert!(elapsed.as_secs_f64() < 1.0, "{elapsed:?}");
    }
}
