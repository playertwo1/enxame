#!/usr/bin/env python3
"""Confere a estrutura dos evals sem chamar nenhum modelo (não precisa de chave de API).

Para cada pasta em evals/: case.yaml com o mesmo nome da pasta, prompt.md não vazio,
pelo menos um grader com tipo conhecido e, se houver scaffold_script, que ele exista
e rode sem erro numa pasta temporária.
"""
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
EVALS = ROOT / "evals"
KNOWN_TYPES = {"llm", "regex", "tool_used", "tool_order", "file_exists"}


def find_bash():
    if sys.platform == "win32":
        for env_var in ("ProgramFiles", "ProgramFiles(x86)", "LocalAppData"):
            base = os.environ.get(env_var)
            if not base:
                continue
            for rel in (
                "Git\\bin\\bash.exe",
                "Git\\usr\\bin\\bash.exe",
                "Programs\\Git\\bin\\bash.exe",
            ):
                candidate = pathlib.Path(base) / rel
                if candidate.is_file():
                    return str(candidate)
    return shutil.which("bash") or "bash"


BASH_BIN = find_bash()


def frontmatter(path):
    lines = path.read_text(encoding="utf-8").splitlines()
    if not lines or lines[0].strip() != "---":
        return None
    data = {}
    for line in lines[1:]:
        if line.strip() == "---":
            return data
        if ":" in line and not line.startswith(" "):
            key, value = line.split(":", 1)
            data[key.strip()] = value.strip()
    return None


def simple_yaml(path):
    data = {}
    for line in path.read_text(encoding="utf-8").splitlines():
        if ":" in line and not line.lstrip().startswith("#"):
            key, value = line.split(":", 1)
            data[key.strip()] = value.strip().strip('"').strip("'")
    return data


def check_case(case):
    errors = []
    name = case.name
    case_yaml = case / "case.yaml"
    prompt = case / "prompt.md"
    if not prompt.is_file() or not prompt.read_text(encoding="utf-8").strip():
        errors.append("prompt.md ausente ou vazio")
    meta = {}
    if case_yaml.is_file():
        meta = simple_yaml(case_yaml)
        if meta.get("name") != name:
            errors.append(f"case.yaml name={meta.get('name')!r}, esperado {name!r}")
    graders = sorted((case / "graders").glob("*.md"))
    if not graders:
        errors.append("nenhum grader em graders/")
    for grader in graders:
        fm = frontmatter(grader)
        if fm is None:
            errors.append(f"{grader.name}: sem frontmatter ---")
            continue
        kind = fm.get("type")
        if kind not in KNOWN_TYPES:
            errors.append(f"{grader.name}: type {kind!r} desconhecido")
        if kind == "regex" and not fm.get("pattern"):
            errors.append(f"{grader.name}: regex sem pattern")
        if kind in {"tool_used"} and not fm.get("tool"):
            errors.append(f"{grader.name}: tool_used sem tool")
    script = meta.get("scaffold_script")
    if script:
        path = case / script
        if not path.is_file():
            errors.append(f"scaffold_script {script} não existe")
        else:
            with tempfile.TemporaryDirectory() as tmp:
                run = subprocess.run(
                    [BASH_BIN, str(path)],
                    cwd=tmp,
                    capture_output=True,
                    encoding="utf-8",
                    errors="replace",
                )
                if run.returncode != 0:
                    err = (run.stderr or run.stdout or "").strip()[:300]
                    errors.append(f"{script} falhou ({run.returncode}): {err}")
    return errors


def main():
    cases = sorted(p for p in EVALS.iterdir() if p.is_dir() and p.name != "results")
    if not cases:
        print("Nenhum eval encontrado em evals/")
        return 1
    failed = 0
    for case in cases:
        errors = check_case(case)
        status = "ok" if not errors else "FALHOU"
        print(f"{status:6} {case.name}")
        for err in errors:
            print(f"       - {err}")
        failed += bool(errors)
    print(f"\n{len(cases) - failed}/{len(cases)} evals com estrutura válida")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
