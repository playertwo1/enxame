# Contrato v1 · congelado

Fonte normativa dos campos: [event-v1.d.ts](event-v1.d.ts). O esquema JSON em `event-v1.schema.json` deve aceitar e recusar exatamente o mesmo.

## Arquitetura

- `packages/core`: ESM puro. `src/` (validação, redução, replay) não importa `node:*` e roda no navegador. `src/node/` contém disco, lock e snapshot.
- `packages/t3-adapter`: ESM puro. Traduz `state.json` + `board.jsonl` em eventos v1 **na memória**. Nunca escreve na pasta do swarm.
- `packages/view-model`: ESM puro. Estado visual, grafo, filtros, alertas, exportação. Sem DOM.
- `bin/enxame.mjs`: CLI. No instalador vira executável autônomo (sem Node externo).
- `apps/desktop`: React + TypeScript + Vite em Tauri 2. O Rust do aplicativo só lê bytes de raízes autorizadas; quem interpreta ainda é o JS acima.
- `crates/`: mesma validação, leitura e projeção em Rust, com `enxame.exe` só de leitura. O aplicativo passa a usá-la na P4; veja `docs/roadmap/painel/P1R.md`.

## Disco

`<raiz>/<projectId>/<runId>/events.jsonl` (diário, UTF-8, LF), `snapshot.json` (cache descartável), `lock`.
Raiz padrão: `%LOCALAPPDATA%\Enxame\diarios`; `ENXAME_HOME` troca a raiz. `projectId` e `runId`: `^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$` e fora dos nomes reservados do Windows.

## Regras de redução

1. Chave: projectId + source + runId + seq. Todos os eventos de um diário têm os mesmos projectId, source e runId.
2. `seq` começa em 1 e é contíguo. Lacuna: o cursor para antes dela e os posteriores ficam pendentes. Mesmo seq e conteúdo igual (JSON canônico): duplicata ignorada. Mesmo seq e conteúdo diferente: leitura suspensa (`conflict`).
3. Evento que viola uma regra semântica (ciclo, tarefa desconhecida, transição inválida, verificação sem prova, autor sem autoridade) avança o cursor, vira entrada em `rejections` e **não muda** o restante do estado. Evento estruturalmente inválido ou de versão desconhecida suspende a leitura no último seq íntegro.
4. `plan.set` substitui o plano inteiro de forma atômica e registra o denominador anterior e o novo. Ciclo ou dependência inexistente: recusa e preserva o plano anterior.
5. Só `actorId === coordinatorId` emite `plan.set`, `task.verified`, `evidence.invalidated` e `run.finished`. 
6. `task.verified` exige evidência da mesma tarefa e tentativa, com `result: PASS`, `revision` igual e não invalidada. Parecer `FAIL` da tentativa atual impede verificação.
7. `evidence.invalidated` da prova que sustenta `verified` devolve a tarefa a `reported` e reduz o progresso. O histórico fica.
8. `task.retried` abre tentativa n+1. A anterior continua acessível em `attempts`, sem herdar prova.
9. Presença (`actor.presence`) nunca altera tarefa nem parecer. Silêncio também não.
10. Progresso = tarefas obrigatórias verificadas / obrigatórias. Com `open: true`, `percent` é null.
11. Replay é função pura dos bytes: nada de relógio nem aleatoriedade.

## Privacidade

Proibidos: prompts, conversas, variáveis de ambiente, linha de shell, credenciais, caminhos absolutos. `Label` é texto curto (1–80), sem controle, sem caminho absoluto (`C:\`, `\\srv`, `/home/`, `/Users/`) nem padrão de segredo (sk-, ghp_/gho_, github_pat_, AKIA, AIza, xox, Bearer, PEM, JWT, `senha=`/`token=`). Violação: evento recusado antes de gravar. Linha máxima 16 KiB. O texto recusado nunca aparece na mensagem de erro.
