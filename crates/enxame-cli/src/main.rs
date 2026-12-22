//! CLI `enxame`, só leitura. Referência de comportamento: `bin/enxame.mjs`.

use enxame_core::{LineDecoder, ReadState, Reader, RunView};
use enxame_disk::journal::{self, Error, RunId};
use serde::Serialize;
use serde_json::json;
use std::io::{self, BufRead, Write};
use std::process::ExitCode;

/// Maior inteiro que o JS representa sem perda.
const MAX_SAFE_INTEGER: u64 = (1 << 53) - 1;

const HELP: &str = r#"enxame <comando> --project P --run R [opções]

  init     --name N --title T --coordinator ID --source FONTE [--heartbeat S]
  emit     TIPO --actor ID [--task ID] [--attempt N] [--evidence ID] [--set campo=valor ...]
  append   evento JSON pela entrada padrão
  inspect  estado atual          replay   [--at SEQ]
  list     execuções             repair   recupera escrita interrompida
  resume   --repo PASTA [--invalidate]    version

Exemplo: enxame emit task.planned --project P --run R --actor coord --task t-1 --set "title=Leitor" --set role=code
Saída em JSON. Em recusa, "field" aponta o campo e "reason" a regra.
"#;

#[derive(Serialize)]
struct Inspected {
    ok: bool,
    #[serde(flatten)]
    state: ReadState,
    tail: u64,
}

#[derive(Serialize)]
struct Conformed {
    #[serde(flatten)]
    state: ReadState,
    tail: u64,
    meio: Option<RunView>,
}

fn main() -> ExitCode {
    // Um panic nunca chega ao usuário: stderr fica vazio e a saída é `E_INTERNAL`.
    std::panic::set_hook(Box::new(|_| {}));
    let (text, code) = match std::panic::catch_unwind(run) {
        Ok(Ok(text)) => (text, ExitCode::SUCCESS),
        Ok(Err(error)) => (failure(error.code), ExitCode::FAILURE),
        Err(_) => (failure("E_INTERNAL"), ExitCode::FAILURE),
    };
    match print(&text) {
        Ok(()) => code,
        Err(_) => ExitCode::FAILURE,
    }
}

/// Escreve sem `println!`, que entraria em panic com stdout fechado.
fn print(text: &str) -> io::Result<()> {
    let mut out = io::stdout().lock();
    out.write_all(text.as_bytes())?;
    out.flush()
}

fn failure(code: &str) -> String {
    format!("{}\n", json!({ "ok": false, "code": code }))
}

fn line(value: &impl Serialize) -> Result<String, Error> {
    match serde_json::to_string(value) {
        Ok(text) => Ok(text + "\n"),
        Err(_) => Err(Error { code: "E_INTERNAL" }),
    }
}

fn usage() -> Error {
    Error { code: "E_USAGE" }
}

/// Devolve o texto inteiro a escrever em stdout.
fn run() -> Result<String, Error> {
    let args = std::env::args_os()
        .skip(1)
        .map(|arg| arg.into_string().map_err(|_| usage()))
        .collect::<Result<Vec<_>, _>>()?;
    let Some((command, rest)) = args.split_first() else {
        return Ok(HELP.to_owned());
    };
    let allowed: &[&str] = match command.as_str() {
        "help" | "--help" | "-h" => return Ok(HELP.to_owned()),
        "version" | "conformidade" => &[],
        "inspect" => &["--project", "--run"],
        "replay" => &["--project", "--run", "--at"],
        "list" => &["--project"],
        // init, append, emit, repair e resume chegam na P1R.8.
        _ => return Err(usage()),
    };

    let mut flags: Vec<(&str, &str)> = Vec::new();
    let mut rest = rest.iter();
    while let Some(flag) = rest.next() {
        if !allowed.contains(&flag.as_str()) || flags.iter().any(|(name, _)| name == flag) {
            return Err(usage());
        }
        match rest.next() {
            Some(value) if !value.starts_with("--") => flags.push((flag, value)),
            _ => return Err(usage()),
        }
    }
    let flag = |wanted: &str| {
        flags
            .iter()
            .find(|(name, _)| *name == wanted)
            .map(|(_, value)| *value)
    };

    match command.as_str() {
        "version" => line(&json!({ "ok": true, "version": env!("CARGO_PKG_VERSION") })),
        "conformidade" => conformance(),
        "list" => {
            let runs = journal::list(&journal::default_root(), flag("--project"))?;
            line(&json!({ "ok": true, "runs": runs }))
        }
        _ => {
            let required = |name| match flag(name) {
                Some(value) if !value.is_empty() => Ok(value.to_owned()),
                _ => Err(usage()),
            };
            let id = RunId {
                project_id: required("--project")?,
                run_id: required("--run")?,
            };
            let at = flag("--at").map(sequence).transpose()?;
            let journal = journal::read(&journal::default_root(), &id)?;
            let mut state = journal.state;
            if let Some(at) = at {
                state.run = journal.reader.at(at);
            }
            line(&Inspected {
                ok: true,
                state,
                tail: journal.tail,
            })
        }
    }
}

fn sequence(text: &str) -> Result<u64, Error> {
    if !text.bytes().all(|byte| byte.is_ascii_digit()) {
        return Err(usage());
    }
    text.parse()
        .ok()
        .filter(|value| *value <= MAX_SAFE_INTEGER)
        .ok_or_else(usage)
}

/// Uso interno da suíte: um diário em hexadecimal por linha de entrada, uma projeção por linha de saída.
/// Escreve à medida que lê, por isso não devolve texto.
fn conformance() -> Result<String, Error> {
    let internal = |_| Error { code: "E_INTERNAL" };
    for input in io::stdin().lock().lines() {
        let bytes = unhex(&input.map_err(internal)?).ok_or_else(usage)?;
        let (first, second) = bytes.split_at(bytes.len() / 3);
        let mut decoder = LineDecoder::default();
        let mut lines = decoder.push(first);
        lines.extend(decoder.push(second));
        let mut reader = Reader::default();
        reader.push(lines);
        let state = reader.state();
        let meio = reader.at(state.cursor / 2);
        let output = line(&Conformed {
            state,
            tail: decoder.tail(),
            meio,
        })?;
        print(&output).map_err(internal)?;
    }
    Ok(String::new())
}

fn unhex(text: &str) -> Option<Vec<u8>> {
    if !text.len().is_multiple_of(2) || !text.bytes().all(|byte| byte.is_ascii_hexdigit()) {
        return None;
    }
    (0..text.len())
        .step_by(2)
        .map(|start| u8::from_str_radix(&text[start..start + 2], 16).ok())
        .collect()
}
