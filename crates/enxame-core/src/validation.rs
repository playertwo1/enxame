//! Porta de `packages/core/src/validation.js`: mesmas regras, na mesma ordem.

use std::collections::HashMap;
use std::sync::LazyLock;

use regex::Regex;
use serde_json::Value;

const MAX_SAFE: i64 = 9_007_199_254_740_991;

/// `\s` do JS. O `\s` do `regex` inclui U+0085 e não inclui U+FEFF.
const WS: &str = r"\t\n\x0B\x0C\r \x{A0}\x{1680}\x{2000}-\x{200A}\x{2028}\x{2029}\x{202F}\x{205F}\x{3000}\x{FEFF}";

const ID_PATTERN: &str = r"[A-Za-z0-9][A-Za-z0-9_.:-]{0,63}";
const DISK_PATTERN: &str = r"[A-Za-z0-9][A-Za-z0-9_-]{0,63}";
const RESERVED: &str = r"^(?:[Cc][Oo][Nn]|[Pp][Rr][Nn]|[Aa][Uu][Xx]|[Nn][Uu][Ll]|[Cc][Oo][Mm][1-9]|[Ll][Pp][Tt][1-9])\z";
// O lookbehind do JS vira `(?:^|[^A-Za-z0-9])`: aqui só importa se casou. `@WS@` é o `\s` acima.
const SECRET: &str = r"(?:(?:^|[^A-Za-z0-9])[sS][kK]-[A-Za-z0-9_-]{12,}|[gG][hH][pPoO]_|[gG][iI][tT][hH][uU][bB]_[pP][aA][tT]_|AKIA|AIza|[xX][oO][xX][a-zA-Z]-|[bB][eE][aA][rR][eE][rR][ \t]+|-----BEGIN |eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+|[sS][eE][nN][hH][aA][@WS@]*=|[tT][oO][kK][eE][nN][@WS@]*=)";
const ABSOLUTE: &str = r#"(?:[A-Za-z]:[\\/]|\\|(?:^|[@WS@"'=`(\[{])/)"#;
const CONTROL: &str = r"[\x00-\x1f\x7f-\x9f]";
const UTC: &str = r"[0-9]{4}-(?:(?:0[13578]|1[02])-(?:0[1-9]|[12][0-9]|3[01])|(?:0[469]|11)-(?:0[1-9]|[12][0-9]|30)|02-(?:0[1-9]|1[0-9]|2[0-8]))T(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]\.[0-9]{3}Z|(?:[0-9]{2}(?:0[48]|[2468][048]|[13579][26])|(?:00|0[48]|[2468][048]|[13579][26])00)-02-29T(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]\.[0-9]{3}Z";

fn regex(source: &str) -> Regex {
    Regex::new(&source.replace("@WS@", WS)).expect("expressão fixa")
}

fn whole(pattern: &str) -> Regex {
    regex(&["^(?:", pattern, r")\z"].concat())
}

fn safe_text() -> String {
    ["(?:", SECRET, "|", ABSOLUTE, "|", CONTROL, ")"].concat()
}

static ID_RE: LazyLock<Regex> = LazyLock::new(|| whole(ID_PATTERN));
static ID_NOT: LazyLock<Regex> = LazyLock::new(|| regex(SECRET));
static DISK_RE: LazyLock<Regex> = LazyLock::new(|| whole(DISK_PATTERN));
static DISK_NOT: LazyLock<Regex> = LazyLock::new(|| regex(&[RESERVED, "|", SECRET].concat()));
static LABEL_NOT: LazyLock<Regex> = LazyLock::new(|| regex(&safe_text()));
static REL_RE: LazyLock<Regex> = LazyLock::new(|| whole(r"[^/:]+(?:/[^/:]+)*"));
static REL_NOT: LazyLock<Regex> = LazyLock::new(|| {
    regex(
        &[
            "(?:",
            &safe_text(),
            r"|(?:^|/)(?:\.{1,2}|[^/]*[. ])(?:/|\z)|[<>|?*])",
        ]
        .concat(),
    )
});
static UTC_RE: LazyLock<Regex> = LazyLock::new(|| whole(UTC));
static REVISION_RE: LazyLock<Regex> = LazyLock::new(|| whole("[0-9a-f]{7,64}"));
static SHA_RE: LazyLock<Regex> = LazyLock::new(|| whole("[0-9a-f]{64}"));

#[derive(Clone, Copy)]
struct Text {
    pattern: Option<&'static LazyLock<Regex>>,
    not: Option<&'static LazyLock<Regex>>,
    /// Mínimo e máximo em pontos de código.
    length: Option<(usize, usize)>,
}

const fn pattern(pattern: &'static LazyLock<Regex>, not: Option<&'static LazyLock<Regex>>) -> Text {
    Text {
        pattern: Some(pattern),
        not,
        length: None,
    }
}

static ID: Text = pattern(&ID_RE, Some(&ID_NOT));
static DISK: Text = pattern(&DISK_RE, Some(&DISK_NOT));
static LABEL: Text = Text {
    pattern: None,
    not: Some(&LABEL_NOT),
    length: Some((1, 80)),
};
static REL_PATH: Text = Text {
    pattern: Some(&REL_RE),
    not: Some(&REL_NOT),
    length: Some((0, 200)),
};
static AT: Text = pattern(&UTC_RE, None);
static REVISION: Text = pattern(&REVISION_RE, None);
static SHA: Text = pattern(&SHA_RE, None);

fn matches(rule: &Text, value: &str) -> bool {
    if rule.pattern.is_some_and(|p| !p.is_match(value)) {
        return false;
    }
    if rule.not.is_some_and(|n| n.is_match(value)) {
        return false;
    }
    rule.length
        .is_none_or(|(min, max)| (min..=max).contains(&value.chars().count()))
}

enum Rule {
    Version,
    Const(&'static str),
    Enum(&'static [&'static str]),
    Object(Object),
    Array(Box<Rule>),
    /// Inteiro seguro a partir do mínimo.
    Int(i64),
    Bool,
    Text(Text),
}

type Props = Vec<(&'static str, Rule)>;

struct Object {
    props: Props,
    required: Vec<&'static str>,
}

fn object(props: Props, optional: &[&str]) -> Object {
    let required = props
        .iter()
        .map(|(key, _)| *key)
        .filter(|key| !optional.contains(key))
        .collect();
    Object { props, required }
}

fn data(props: Props, optional: &[&str]) -> (&'static str, Rule) {
    ("data", Rule::Object(object(props, optional)))
}

fn id(key: &'static str) -> (&'static str, Rule) {
    (key, Rule::Text(ID))
}

fn label(key: &'static str) -> (&'static str, Rule) {
    (key, Rule::Text(LABEL))
}

fn choice(key: &'static str, values: &'static [&'static str]) -> (&'static str, Rule) {
    (key, Rule::Enum(values))
}

const SOURCES: &[&str] = &[
    "enxame",
    "t3-swarm",
    "antigravity",
    "codex",
    "claude-code",
    "other",
    "demo",
];
const ROLES: &[&str] = &[
    "coordination",
    "code",
    "review",
    "test",
    "design",
    "build",
    "handoff",
    "research",
    "docs",
    "security",
    "bugfix",
    "release",
];
const ACTIVITIES: &[&str] = &[
    "starting",
    "planning",
    "working",
    "researching",
    "coding",
    "reviewing",
    "testing",
    "resting",
];
const VERDICTS: &[&str] = &["PASS", "FAIL", "NOT_RUN"];
const PROVIDERS: &[&str] = &[
    "claude",
    "codex",
    "antigravity",
    "grok",
    "opencode",
    "cursor",
    "other",
    "unknown",
];
const PRESENCES: &[&str] = &["active", "idle", "offline", "unknown"];
const BLOCK_REASONS: &[&str] = &[
    "dependency",
    "human",
    "permission",
    "quota",
    "environment",
    "unknown",
];
const DECISION_REASONS: &[&str] = &[
    "simple",
    "coupled",
    "high_risk",
    "no_subagent",
    "user_request",
    "independent_parts",
    "saves_context",
    "parallel",
    "independent_review",
];
const EVIDENCE_KINDS: &[&str] = &["test", "build", "diff", "artifact", "manual"];
const INVALID_REASONS: &[&str] = &[
    "revision_changed",
    "artifact_changed",
    "artifact_missing",
    "check_failed",
    "superseded",
];

fn plan_props() -> Props {
    vec![
        label("title"),
        choice("role", ROLES),
        ("deps", Rule::Array(Box::new(Rule::Text(ID)))),
        ("required", Rule::Bool),
        id("phaseId"),
        ("checkpoint", Rule::Bool),
    ]
}

const PLAN_OPTIONAL: &[&str] = &["phaseId", "checkpoint"];

fn event(kind: &'static str, fields: Props, optional: &[&str]) -> (&'static str, Object) {
    let mut props: Props = vec![
        ("v", Rule::Version),
        ("projectId", Rule::Text(DISK)),
        ("runId", Rule::Text(DISK)),
        ("seq", Rule::Int(1)),
        ("at", Rule::Text(AT)),
        choice("source", SOURCES),
        id("actorId"),
        ("type", Rule::Const(kind)),
    ];
    props.extend(fields);
    (kind, object(props, optional))
}

fn on_task(fields: Props) -> Props {
    let mut props = vec![id("taskId"), ("attempt", Rule::Int(1))];
    props.extend(fields);
    props
}

fn transition(
    kind: &'static str,
    status: &'static str,
    fields: Props,
    optional: &[&str],
) -> (&'static str, Object) {
    let mut props = vec![("status", Rule::Const(status))];
    props.extend(fields);
    let mut skip = vec!["status"];
    skip.extend_from_slice(optional);
    event(kind, on_task(props), &skip)
}

static SHAPES: LazyLock<HashMap<&'static str, Object>> = LazyLock::new(|| {
    HashMap::from([
        event(
            "run.started",
            vec![data(
                vec![
                    label("projectName"),
                    label("title"),
                    id("coordinatorId"),
                    ("heartbeatSec", Rule::Int(1)),
                    id("origin"),
                ],
                &["heartbeatSec", "origin"],
            )],
            &[],
        ),
        event(
            "run.finished",
            vec![data(
                vec![choice("outcome", &["completed", "failed", "cancelled"])],
                &[],
            )],
            &[],
        ),
        event(
            "decision.recorded",
            vec![data(
                vec![
                    choice("mode", &["solo", "delegated"]),
                    choice("reason", DECISION_REASONS),
                ],
                &[],
            )],
            &[],
        ),
        event(
            "plan.set",
            vec![data(
                vec![
                    ("open", Rule::Bool),
                    ("tasks", {
                        let mut props = vec![id("taskId")];
                        props.extend(plan_props());
                        Rule::Array(Box::new(Rule::Object(object(props, PLAN_OPTIONAL))))
                    }),
                    (
                        "phases",
                        Rule::Array(Box::new(Rule::Object(object(
                            vec![id("phaseId"), label("title"), id("parentId")],
                            &["parentId"],
                        )))),
                    ),
                ],
                &["phases"],
            )],
            &[],
        ),
        event(
            "actor.joined",
            vec![data(
                vec![
                    label("name"),
                    choice("role", ROLES),
                    choice("provider", PROVIDERS),
                    label("modelRequested"),
                    label("modelConfirmed"),
                    id("threadId"),
                ],
                &["modelRequested", "modelConfirmed", "threadId"],
            )],
            &[],
        ),
        event(
            "actor.presence",
            vec![data(
                vec![
                    choice("presence", PRESENCES),
                    choice("activity", ACTIVITIES),
                ],
                &["activity"],
            )],
            &[],
        ),
        event(
            "task.planned",
            vec![
                id("taskId"),
                ("status", Rule::Const("planned")),
                data(plan_props(), PLAN_OPTIONAL),
            ],
            &["status"],
        ),
        transition(
            "task.started",
            "working",
            vec![data(vec![choice("activity", ACTIVITIES)], &["activity"])],
            &["data"],
        ),
        transition(
            "task.blocked",
            "blocked",
            vec![data(
                vec![choice("reason", BLOCK_REASONS), id("waitingOn")],
                &["waitingOn"],
            )],
            &[],
        ),
        transition(
            "task.reported",
            "reported",
            vec![id("evidenceId")],
            &["evidenceId"],
        ),
        transition(
            "task.failed",
            "failed",
            vec![id("evidenceId")],
            &["evidenceId"],
        ),
        transition("task.cancelled", "cancelled", vec![], &[]),
        transition("task.retried", "planned", vec![], &[]),
        transition(
            "task.verified",
            "verified",
            vec![
                id("evidenceId"),
                data(vec![("revision", Rule::Text(REVISION))], &[]),
            ],
            &[],
        ),
        event(
            "evidence.recorded",
            on_task(vec![
                id("evidenceId"),
                data(
                    vec![
                        choice("kind", EVIDENCE_KINDS),
                        choice("result", VERDICTS),
                        label("label"),
                        ("revision", Rule::Text(REVISION)),
                        ("artifact", Rule::Text(REL_PATH)),
                        ("artifactSha256", Rule::Text(SHA)),
                        ("exitCode", Rule::Int(-MAX_SAFE)),
                    ],
                    &["revision", "artifact", "artifactSha256", "exitCode"],
                ),
            ]),
            &[],
        ),
        event(
            "evidence.invalidated",
            on_task(vec![
                id("evidenceId"),
                data(
                    vec![
                        choice("reason", INVALID_REASONS),
                        ("revision", Rule::Text(REVISION)),
                    ],
                    &["revision"],
                ),
            ]),
            &[],
        ),
        event(
            "review.completed",
            on_task(vec![data(
                vec![
                    choice("verdict", VERDICTS),
                    ("independent", Rule::Bool),
                    ("revision", Rule::Text(REVISION)),
                ],
                &["revision"],
            )]),
            &[],
        ),
    ])
});

/// Devolve `false` deixando em `path` o campo recusado.
fn check(rule: &Rule, value: &Value, path: &mut String) -> bool {
    match rule {
        Rule::Version => value.as_i64() == Some(1),
        Rule::Const(expected) => value.as_str() == Some(expected),
        Rule::Enum(values) => value.as_str().is_some_and(|text| values.contains(&text)),
        Rule::Object(rule) => check_object(rule, value, path),
        Rule::Array(rule) => {
            let Value::Array(items) = value else {
                return false;
            };
            for (index, item) in items.iter().enumerate() {
                let length = path.len();
                path.push_str(&format!("[{index}]"));
                if !check(rule, item, path) {
                    return false;
                }
                path.truncate(length);
            }
            true
        }
        Rule::Int(minimum) => value
            .as_i64()
            .is_some_and(|number| number >= *minimum && number <= MAX_SAFE),
        Rule::Bool => value.is_boolean(),
        Rule::Text(rule) => value.as_str().is_some_and(|text| matches(rule, text)),
    }
}

fn check_object(rule: &Object, value: &Value, path: &mut String) -> bool {
    let Value::Object(map) = value else {
        return false;
    };
    for key in &rule.required {
        if !map.contains_key(*key) {
            path.push('.');
            path.push_str(key);
            return false;
        }
    }
    for (key, item) in map {
        // Chave desconhecida aponta o objeto, sem repetir o nome dela.
        let Some((_, rule)) = rule.props.iter().find(|(name, _)| name == key) else {
            return false;
        };
        let length = path.len();
        path.push('.');
        path.push_str(key);
        if !check(rule, item, path) {
            return false;
        }
        path.truncate(length);
    }
    true
}

/// Recusa estrutural. `code` é `invalid` ou `unsupported_version`; `path` aponta o campo, como `$.data.title`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Invalid {
    pub code: &'static str,
    pub path: String,
}

pub fn validate_event(value: &Value) -> Result<(), Invalid> {
    let refuse = |code, path: &str| {
        Err(Invalid {
            code,
            path: path.to_owned(),
        })
    };
    if value
        .get("v")
        .is_some_and(|v| v.is_number() && v.as_f64() != Some(1.0))
    {
        return refuse("unsupported_version", "$.v");
    }
    let Some(shape) = value
        .get("type")
        .and_then(Value::as_str)
        .and_then(|kind| SHAPES.get(kind))
    else {
        return refuse("invalid", "$.type");
    };
    let mut path = String::from("$");
    if check_object(shape, value, &mut path) {
        Ok(())
    } else {
        refuse("invalid", &path)
    }
}

pub fn is_disk_id(value: &str) -> bool {
    matches(&DISK, value)
}

pub fn is_id(value: &str) -> bool {
    matches(&ID, value)
}

pub fn is_label(value: &str) -> bool {
    matches(&LABEL, value)
}
