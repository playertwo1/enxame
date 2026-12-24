mod common;

use std::fs;
use std::path::PathBuf;

use serde_json::Value;

fn folder(name: &str) -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../contracts/fixtures")
        .join(name)
}

fn journals(name: &str) -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = fs::read_dir(folder(name))
        .unwrap()
        .map(|entry| entry.unwrap().path())
        .filter(|path| path.extension().is_some_and(|ext| ext == "jsonl"))
        .collect();
    found.sort();
    assert!(!found.is_empty());
    found
}

#[test]
fn valid_fixtures_match_the_expected_run() {
    for path in journals("valid") {
        let state = common::read_bytes(&fs::read(&path).unwrap());
        let expected: Value =
            serde_json::from_slice(&fs::read(path.with_extension("expected.json")).unwrap())
                .unwrap();
        assert_eq!(state.issue, None, "{path:?}");
        assert_eq!(common::run_json(&state), expected, "{path:?}");
    }
}

#[test]
fn invalid_fixtures_are_refused() {
    for path in journals("invalid") {
        let name = path.file_stem().unwrap().to_str().unwrap().to_owned();
        let state = common::read_bytes(&fs::read(&path).unwrap());
        // Ciclo é recusa semântica: o cursor avança e o motivo fica registrado.
        if name == "ciclo" {
            assert_eq!(state.issue, None);
            assert_eq!(state.cursor, 3);
            let rejections = &state.run.unwrap().rejections;
            assert_eq!(rejections.len(), 1);
            assert_eq!((rejections[0].seq, rejections[0].code), (3, "cycle"));
            continue;
        }
        let issue = state.issue.expect("recusa");
        let code = if name == "versao-2" {
            "unsupported_version"
        } else {
            "invalid"
        };
        assert_eq!(
            (issue.code, issue.seq, issue.line),
            (code, Some(1), Some(1)),
            "{name}"
        );
        assert_eq!((state.cursor, state.run.is_none()), (0, true), "{name}");
    }
}
