# Enxame

Skill de coordenação de trabalho de engenharia para Claude Code, Codex e Antigravity: quando delegar, como passar contrato, como retomar trabalho interrompido e como revisar sem histórico. Faz diretamente por padrão e só delega o que é independente e barato de conferir.

- Skill: [SKILL.md](SKILL.md) · Hosts: [references/hosts.md](references/hosts.md)
- Evals: `evals/`. Este repositório já é um plugin (`.claude-plugin/plugin.json`), então rodam daqui com `claude plugin eval . --scaffold --allow-tools Write Edit`; o caso `t8-no-subagent` precisa de `--disallow-tools Agent`. O CI valida o plugin e a estrutura dos evals em todo push e PR, sem chave de API; rodar os evals com o modelo é manual (Actions > CI > Run workflow) e precisa do segredo `ANTHROPIC_API_KEY`.

## Instalar

Copie `SKILL.md` e `references/` para a pasta de skills do host (`~/.claude/skills/enxame`, `~/.agents/skills/enxame` ou `~/.gemini/config/skills/enxame`) e reinicie a sessão. A mesma skill é distribuída como plugin em `playertwo1/skills-and-plugins`.

A fonte principal da skill é este repositório. Para conferir se a cópia do plugin ficou igual: `python3 -I scripts/check-skill-sync --plugin-repo ../skills-and-plugins` (0 = iguais; compara `SKILL.md`, `references/` e `evals/`). O CI roda essa checagem quando o segredo `SKILLS_AND_PLUGINS_TOKEN` (leitura do repositório privado) está configurado; sem ele, registra um aviso `NOT_RUN`. Se divergir, sincronize a cópia em `skills-and-plugins` por um PR.
