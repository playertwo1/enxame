//! Porta de `createLineDecoder` e `createReader` em `packages/core/src/index.js`.

use std::collections::{BTreeMap, HashMap};

use serde::Serialize;
use serde_json::Value;

use crate::LINE_BYTES;
use crate::json::{canonical, parse_json};
use crate::reducer::{Reducer, RunView};
use crate::validation::validate_event;

const MAX_SAFE: u64 = 9_007_199_254_740_991;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum LineError {
    Invalid,
    TooLarge,
}

/// Linha completa do diário. `number` começa em 1.
#[derive(Debug, Clone, PartialEq)]
pub struct Line {
    pub number: u64,
    pub value: Result<Value, LineError>,
}

/// Separa linhas terminadas em LF e guarda no máximo uma linha parcial limitada.
#[derive(Debug, Default)]
pub struct LineDecoder {
    /// Só os bytes enquanto a linha cabe no limite.
    buffer: Vec<u8>,
    bytes: usize,
    line: u64,
}

impl LineDecoder {
    pub fn push(&mut self, chunk: &[u8]) -> Vec<Line> {
        let mut lines = Vec::new();
        let mut parts = chunk.split(|&b| b == b'\n').peekable();
        while let Some(part) = parts.next() {
            if self.bytes + part.len() <= LINE_BYTES {
                self.buffer.extend_from_slice(part);
            }
            self.bytes += part.len();
            // O último pedaço ainda não tem LF.
            if parts.peek().is_none() {
                break;
            }
            self.line += 1;
            let value = if self.bytes > LINE_BYTES {
                Err(LineError::TooLarge)
            } else {
                parse_json(&self.buffer).ok_or(LineError::Invalid)
            };
            lines.push(Line {
                number: self.line,
                value,
            });
            self.buffer.clear();
            self.bytes = 0;
        }
        lines
    }

    /// Bytes da linha ainda sem LF.
    pub fn tail(&self) -> u64 {
        self.bytes as u64
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Issue {
    pub code: &'static str,
    pub seq: Option<u64>,
    pub line: Option<u64>,
    /// Só em `unsupported_version`.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub found_version: Option<Value>,
}

impl Issue {
    fn new(code: &'static str, seq: Option<u64>, line: Option<u64>) -> Self {
        Issue {
            code,
            seq,
            line,
            found_version: None,
        }
    }
}

/// Serializa com os mesmos campos de `reader.state` do JS.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ReadState {
    pub run: Option<RunView>,
    pub cursor: u64,
    pub events: Vec<Value>,
    pub duplicates: u64,
    pub pending_seqs: Vec<u64>,
    pub issue: Option<Issue>,
}

/// Leitor incremental de uma única execução.
#[derive(Debug, Default)]
pub struct Reader {
    reducer: Reducer,
    events: Vec<Value>,
    /// Forma canônica de cada seq já visto.
    seen: HashMap<u64, String>,
    pending: BTreeMap<u64, Value>,
    /// projectId, source e runId do diário.
    identity: Option<[String; 3]>,
    cursor: u64,
    duplicates: u64,
    suspended: Option<Issue>,
    conflict: Option<Issue>,
}

impl Reader {
    pub fn push(&mut self, lines: impl IntoIterator<Item = Line>) {
        for line in lines {
            if self.suspended.is_some() {
                break;
            }
            self.accept(line);
        }
    }

    pub fn state(&self) -> ReadState {
        let gap =
            || (!self.pending.is_empty()).then(|| Issue::new("gap", Some(self.cursor + 1), None));
        ReadState {
            run: self.reducer.run().cloned(),
            cursor: self.cursor,
            events: self.events.clone(),
            duplicates: self.duplicates,
            pending_seqs: self.pending.keys().copied().collect(),
            issue: self
                .suspended
                .clone()
                .or_else(|| self.conflict.clone())
                .or_else(gap),
        }
    }

    /// Projeção até `seq`, inclusive.
    pub fn at(&self, seq: u64) -> Option<RunView> {
        let mut replay = Reducer::default();
        for event in &self.events {
            if event["seq"].as_u64().is_none_or(|found| found > seq) {
                break;
            }
            replay.apply(event);
        }
        replay.run().cloned()
    }

    fn accept(&mut self, line: Line) {
        let number = Some(line.number);
        let value = match line.value {
            Ok(value) => value,
            Err(error) => {
                let code = match error {
                    LineError::Invalid => "invalid",
                    LineError::TooLarge => "too_large",
                };
                self.suspended = Some(Issue::new(code, None, number));
                return;
            }
        };
        let safe_seq = value["seq"]
            .as_u64()
            .filter(|seq| (1..=MAX_SAFE).contains(seq));
        if let Err(invalid) = validate_event(&value) {
            let mut issue = Issue::new(invalid.code, safe_seq, number);
            if invalid.code == "unsupported_version" {
                issue.found_version = Some(value["v"].clone());
            }
            self.suspended = Some(issue);
            return;
        }
        let encoded = canonical(&value);
        if encoded.len() > LINE_BYTES {
            self.suspended = Some(Issue::new("too_large", safe_seq, number));
            return;
        }
        let key = ["projectId", "source", "runId"]
            .map(|field| value[field].as_str().unwrap_or_default().to_owned());
        if self.identity.as_ref().is_some_and(|known| *known != key) {
            self.suspended = Some(Issue::new("conflict", safe_seq, number));
            return;
        }
        self.identity = Some(key);
        // Um evento válido sempre tem seq.
        let Some(seq) = safe_seq else { return };
        match self.seen.get(&seq) {
            Some(previous) if *previous == encoded => self.duplicates += 1,
            Some(_) => {
                let conflict = self
                    .conflict
                    .get_or_insert_with(|| Issue::new("conflict", Some(seq), number));
                if seq <= self.cursor {
                    self.suspended = Some(conflict.clone());
                }
            }
            None => {
                self.seen.insert(seq, encoded);
                self.pending.insert(seq, value);
                self.drain();
            }
        }
    }

    fn drain(&mut self) {
        loop {
            let next = self.cursor + 1;
            if self
                .conflict
                .as_ref()
                .and_then(|c| c.seq)
                .is_some_and(|seq| next >= seq)
            {
                break;
            }
            let Some(event) = self.pending.remove(&next) else {
                break;
            };
            self.cursor = next;
            self.reducer.apply(&event);
            self.events.push(event);
        }
    }
}
