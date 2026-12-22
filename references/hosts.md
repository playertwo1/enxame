# Hosts

Observado em 2026-11-02 (Claude Code 2.1.310, Codex 0.166). Confira as ferramentas expostas na sessão atual; se algo divergir, vale o que a sessão oferece.

| | Claude Code | Codex |
|---|---|---|
| Despachar | `Agent` | `spawn_agent`, nome conforme o schema exposto |
| Contexto novo | `Agent` comum. Não use `fork` nem `/subtask`, que herdam a conversa | `fork_context: false` ou `fork_turns: "none"`, conforme o schema. Só a execução mostra se foi respeitado |
| Modelo | Parâmetro `model` da chamada tem prioridade. Omitido, usa a definição do agente, depois `CLAUDE_CODE_SUBAGENT_MODEL`, depois a sessão: confirme o padrão antes de confiar em herança | Não confirmado por subagente; registre `não exposto` se não houver controle observável |
| O que chega mesmo sem histórico | `CLAUDE.md`, git status e hooks `SubagentStart`, como os do Ponytail | `AGENTS.md`, hooks e serviços de memória |

Se não houver ferramenta de subagente, trabalhe diretamente e aplique a regra de `NOT_RUN` do `SKILL.md`.

## Acompanhamento por host

A CLI `enxame` é a mesma em todos. Muda o valor de `--source` e o que o host deixa confirmar.

| | Claude Code | Codex | Antigravity | T3 Swarm |
|---|---|---|---|---|
| `--source` | `claude-code` | `codex` | `antigravity` | Não use a CLI: o aplicativo lê o board existente |
| Modelo confirmado | Só se o retorno do agente informar | Só se o schema expuser | Só se o retorno informar | O board guarda o pedido, não a confirmação |
| Presença do worker | Não emitida | Não emitida | Não emitida | Estado do membro no board |

Quando o host não confirma o modelo, registre só `modelRequested`. Quando não emite presença, não declare `--heartbeat`: o painel mostra presença desconhecida, que é a verdade.
