use crate::security::{hard_links, is_reparse_point};
use enxame_core::{Issue, Line, LineDecoder, ReadState, Reader, is_disk_id, validate_event};
use std::cmp::Ordering;
use std::fs::{self, File};
use std::io::{self, Read};
use std::path::{Component, Path, PathBuf};

const FILE: &str = "events.jsonl";

/// Erro com o código do contrato da CLI: `E_*` ou o nome do Node para erro do sistema, como `ENOENT`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Error {
    pub code: &'static str,
}

#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunId {
    pub project_id: String,
    pub run_id: String,
}

pub struct Journal {
    pub reader: Reader,
    pub state: ReadState,
    /// Bytes da linha final incompleta.
    pub tail: u64,
}

/// `ENXAME_HOME`, senão `%LOCALAPPDATA%\Enxame\diarios`, senão a pasta do usuário.
pub fn default_root() -> PathBuf {
    let var = |name: &str| std::env::var_os(name).filter(|value| !value.is_empty());
    if let Some(home) = var("ENXAME_HOME") {
        return std::path::absolute(&home).unwrap_or_else(|_| PathBuf::from(home));
    }
    let base = var("LOCALAPPDATA")
        .or_else(|| var("USERPROFILE"))
        .or_else(|| var("HOME"));
    PathBuf::from(base.unwrap_or_default())
        .join("Enxame")
        .join("diarios")
}

/// Lê sem criar pastas e sem usar `snapshot.json`.
pub fn read(root: &Path, id: &RunId) -> Result<Journal, Error> {
    if !is_disk_id(&id.project_id) || !is_disk_id(&id.run_id) {
        return Err(Error { code: "E_ID" });
    }
    let mut path = absolute(root)?;
    directory(&path)?;
    for part in [&id.project_id, &id.run_id] {
        path.push(part);
        directory(&path)?;
    }
    let mut bytes = Vec::new();
    open_regular(&path.join(FILE))?
        .read_to_end(&mut bytes)
        .map_err(system)?;
    let mut decoder = LineDecoder::default();
    let (reader, state) = project(decoder.push(&bytes), id);
    Ok(Journal {
        reader,
        state,
        tail: decoder.tail(),
    })
}

pub fn list(root: &Path, project_id: Option<&str>) -> Result<Vec<RunId>, Error> {
    if project_id.is_some_and(|id| !is_disk_id(id)) {
        return Err(Error { code: "E_ID" });
    }
    let root = absolute(root)?;
    match directory(&root) {
        Err(error) if error.code == "ENOENT" => return Ok(Vec::new()),
        other => other?,
    }
    let mut runs = Vec::new();
    for project in subdirectories(&root)? {
        if project_id.is_some_and(|wanted| wanted != project) {
            continue;
        }
        let path = root.join(&project);
        directory(&path)?;
        for run in subdirectories(&path)? {
            let dir = path.join(&run);
            directory(&dir)?;
            match open_regular(&dir.join(FILE)) {
                Ok(_) => runs.push(RunId {
                    project_id: project.clone(),
                    run_id: run,
                }),
                Err(error) if error.code == "ENOENT" => {}
                Err(error) => return Err(error),
            }
        }
    }
    runs.sort_by(|a, b| {
        compare(&a.project_id, &b.project_id).then_with(|| compare(&a.run_id, &b.run_id))
    });
    Ok(runs)
}

/// Aplica as linhas até a primeira que pertença a outra execução.
fn project(lines: Vec<Line>, id: &RunId) -> (Reader, ReadState) {
    let mut reader = Reader::default();
    for line in lines {
        if let Ok(event) = &line.value
            && validate_event(event).is_ok()
            && (event["projectId"] != id.project_id.as_str()
                || event["runId"] != id.run_id.as_str())
        {
            let seq = event["seq"].as_u64();
            let mut state = reader.state();
            if state.issue.as_ref().is_none_or(|issue| issue.code == "gap") {
                state.issue = Some(Issue {
                    code: "conflict",
                    seq,
                    line: None,
                    found_version: None,
                });
            }
            return (reader, state);
        }
        reader.push([line]);
    }
    let state = reader.state();
    (reader, state)
}

/// Caminho absoluto sem `.` e `..`, como o `resolve` do Node.
fn absolute(path: &Path) -> Result<PathBuf, Error> {
    let mut out = PathBuf::new();
    for part in std::path::absolute(path).map_err(system)?.components() {
        match part {
            Component::ParentDir => {
                out.pop();
            }
            Component::CurDir => {}
            other => out.push(other),
        }
    }
    Ok(out)
}

/// Exige pasta de verdade: sem link, junction ou desvio em algum nível acima.
fn directory(path: &Path) -> Result<(), Error> {
    let meta = fs::symlink_metadata(path).map_err(system)?;
    if !meta.is_dir()
        || is_reparse_point(&meta)
        || comparable(path) != comparable(&fs::canonicalize(path).map_err(system)?)
    {
        return Err(Error { code: "E_PATH" });
    }
    Ok(())
}

/// Forma comparável: sem o prefixo `\\?\` e, no Windows, sem diferenciar caixa.
fn comparable(path: &Path) -> String {
    let text = path.to_string_lossy();
    let text = match text.strip_prefix(r"\\?\UNC\") {
        Some(rest) => format!(r"\\{rest}"),
        None => text.strip_prefix(r"\\?\").unwrap_or(&text).to_owned(),
    };
    if cfg!(windows) {
        text.to_lowercase()
    } else {
        text
    }
}

/// Abre só arquivo comum, sem link e com um único nome no disco.
fn open_regular(path: &Path) -> Result<File, Error> {
    let meta = fs::symlink_metadata(path).map_err(system)?;
    if !meta.is_file() || is_reparse_point(&meta) {
        return Err(Error { code: "E_PATH" });
    }
    let file = File::open(path).map_err(system)?;
    if hard_links(&file).map_err(system)? > 1 {
        return Err(Error { code: "E_PATH" });
    }
    Ok(file)
}

/// Nomes das subpastas que valem como ID; links não contam como pasta.
fn subdirectories(path: &Path) -> Result<Vec<String>, Error> {
    let mut names = Vec::new();
    for entry in fs::read_dir(path).map_err(system)? {
        let entry = entry.map_err(system)?;
        if entry.file_type().map_err(system)?.is_dir()
            && let Some(name) = entry.file_name().to_str()
            && is_disk_id(name)
        {
            names.push(name.to_owned());
        }
    }
    Ok(names)
}

/// Imita o `localeCompare` do JS para os caracteres de um ID de disco.
fn compare(a: &str, b: &str) -> Ordering {
    let rank = |c: char| match c {
        '_' => (0, c),
        '-' => (1, c),
        '0'..='9' => (2, c),
        _ => (3, c.to_ascii_lowercase()),
    };
    a.chars()
        .map(rank)
        .cmp(b.chars().map(rank))
        // Empate só de caixa: minúscula antes de maiúscula na primeira diferença.
        .then_with(|| b.cmp(a))
}

/// Nome do Node para o erro do sistema (números do Windows).
fn system(cause: io::Error) -> Error {
    let code = match cause.raw_os_error() {
        Some(2 | 3 | 123) => "ENOENT",
        Some(5) => "EPERM",
        Some(32 | 33) => "EBUSY",
        Some(80 | 183) => "EEXIST",
        Some(112) => "ENOSPC",
        Some(1920) => "EACCES",
        Some(267) => "ENOTDIR",
        _ => "E_INTERNAL",
    };
    Error { code }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    const START: &str = r#"{"v":1,"projectId":"p","runId":"r","source":"enxame","seq":1,"at":"2026-12-20T10:00:00.000Z","type":"run.started","actorId":"c","data":{"projectName":"P","title":"T","coordinatorId":"c"}}"#;

    fn temp_dir(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("enxame-journal-{name}-{nanos}"));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn id(project: &str, run: &str) -> RunId {
        RunId {
            project_id: project.into(),
            run_id: run.into(),
        }
    }

    fn write_run(root: &Path, project: &str, run: &str) -> PathBuf {
        let dir = root.join(project).join(run);
        fs::create_dir_all(&dir).unwrap();
        let file = dir.join(FILE);
        fs::write(&file, format!("{START}\n")).unwrap();
        file
    }

    fn code<T>(result: Result<T, Error>) -> &'static str {
        match result {
            Ok(_) => "ok",
            Err(error) => error.code,
        }
    }

    #[cfg(windows)]
    fn junction(link: &Path, target: &Path) {
        let status = std::process::Command::new("cmd")
            .args(["/c", "mklink", "/J"])
            .args([link, target])
            .stdout(std::process::Stdio::null())
            .status()
            .unwrap();
        assert!(status.success());
    }

    #[cfg(windows)]
    #[test]
    fn rejects_junction_root() {
        let base = temp_dir("junction-root");
        let real = base.join("real");
        write_run(&real, "p", "r");
        let link = base.join("link");
        junction(&link, &real);

        assert_eq!(code(read(&link, &id("p", "r"))), "E_PATH");
        assert_eq!(code(list(&link, None)), "E_PATH");

        fs::remove_dir(&link).unwrap();
        let _ = fs::remove_dir_all(&base);
    }

    #[cfg(windows)]
    #[test]
    fn rejects_junction_project() {
        let base = temp_dir("junction-project");
        let outside = temp_dir("junction-outside");
        write_run(&outside, "p", "r");
        let link = base.join("p");
        junction(&link, &outside.join("p"));

        assert_eq!(code(read(&base, &id("p", "r"))), "E_PATH");
        assert_eq!(list(&base, None), Ok(Vec::new()));

        fs::remove_dir(&link).unwrap();
        let _ = fs::remove_dir_all(&base);
        let _ = fs::remove_dir_all(&outside);
    }

    #[test]
    fn rejects_hard_linked_journal() {
        let root = temp_dir("hard-link");
        let file = write_run(&root, "p", "r");
        fs::hard_link(&file, root.join("other.jsonl")).unwrap();

        assert_eq!(code(read(&root, &id("p", "r"))), "E_PATH");
        assert_eq!(code(list(&root, None)), "E_PATH");

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn renamed_folder_is_a_conflict() {
        let root = temp_dir("renamed");
        write_run(&root, "other", "r");

        let journal = read(&root, &id("other", "r")).unwrap();
        assert_eq!(journal.state.cursor, 0);
        assert!(journal.state.run.is_none());
        let issue = journal.state.issue.unwrap();
        assert_eq!(
            (issue.code, issue.seq, issue.line),
            ("conflict", Some(1), None)
        );

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn list_follows_fixed_order() {
        let root = temp_dir("order");
        let projects = [
            "Z", "C", "b1", "B", "ab", "a2", "a10", "A1", "a-b", "a_b", "a", "1",
        ];
        for project in projects {
            write_run(&root, project, "r");
        }
        write_run(&root, "a", "s");
        fs::create_dir_all(root.join("a").join("empty")).unwrap();
        write_run(&root, "bad name", "r");

        let found: Vec<String> = list(&root, None)
            .unwrap()
            .into_iter()
            .map(|run| format!("{}/{}", run.project_id, run.run_id))
            .collect();
        assert_eq!(
            found,
            [
                "1/r", "a/r", "a/s", "a_b/r", "a-b/r", "A1/r", "a10/r", "a2/r", "ab/r", "B/r",
                "b1/r", "C/r", "Z/r"
            ]
        );
        assert_eq!(compare("ab", "Ab"), Ordering::Less);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn reading_a_missing_run_creates_nothing() {
        let base = temp_dir("missing");
        let root = base.join("root");

        assert_eq!(code(read(&root, &id("p", "r"))), "ENOENT");
        assert_eq!(list(&root, None), Ok(Vec::new()));
        assert!(!root.exists());

        fs::create_dir(&root).unwrap();
        assert_eq!(code(read(&root, &id("p", "r"))), "ENOENT");
        assert_eq!(fs::read_dir(&root).unwrap().count(), 0);
        assert_eq!(code(read(&root, &id("CON", "r"))), "E_ID");

        let _ = fs::remove_dir_all(&base);
    }
}
