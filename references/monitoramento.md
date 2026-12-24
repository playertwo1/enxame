# Monitoramento

Leia só quando o acompanhamento estiver ligado (ver SKILL.md).

## Detectar uma vez

Rode `enxame version`. Se não existir, tente `%LOCALAPPDATA%\Enxame\enxame.exe version` no Windows. Responde com `"ok":true`: siga. Não responde: avise "Acompanhamento indisponível: CLI do Enxame não encontrada" uma única vez e trabalhe sem diário. Não instale nada por conta própria.

A CLI vem com o instalador do Enxame Desktop (componente opcional) ou deste repositório (`node bin/enxame.mjs`). Ela não faz parte do plugin da skill.

## Registrar

Use IDs curtos e opacos (`p-aurora`, `r-20261220-1`, `t-leitor`, `a-codigo`). Guarde projeto e `runId`: são eles que permitem retomar.

```sh
enxame init --project P --run R --name "Aurora" --title "Leitor incremental" --coordinator coord --source claude-code
enxame emit decision.recorded --project P --run R --actor coord --set mode=solo --set reason=coupled
enxame emit actor.joined --project P --run R --actor coord --set name=Coordenação --set role=coordination --set provider=claude
enxame emit task.planned --project P --run R --actor coord --task t-leitor --set "title=Leitor incremental" --set role=code
enxame emit task.started --project P --run R --actor coord --task t-leitor --attempt 1
enxame emit task.blocked --project P --run R --actor coord --task t-leitor --attempt 1 --set reason=human
enxame emit task.reported --project P --run R --actor coord --task t-leitor --attempt 1
enxame emit evidence.recorded --project P --run R --actor coord --task t-leitor --attempt 1 --evidence e-1 --set kind=test --set result=PASS --set "label=Testes do leitor" --set revision=7bc2a1f --set exitCode=0
enxame emit task.verified --project P --run R --actor coord --task t-leitor --attempt 1 --evidence e-1 --set revision=7bc2a1f
enxame emit run.finished --project P --run R --actor coord --set outcome=completed
```

A ordem importa: entrada do agente, etapa planejada, início, relato, evidência, verificação. `task.planned` não leva `--attempt`; os outros eventos de etapa levam. `deps` aceita lista por vírgula (`--set deps=t-a,t-b`). Use `--set` em vez de `--data '<json>'`, porque PowerShell e `.cmd` corrompem as aspas. Plano completo: `enxame append --project P --run R` com o JSON de `plan.set` pela entrada padrão.

Papéis: `coordination`, `code`, `review`, `test`, `design`, `build`, `handoff`, `research`, `docs`, `security`, `bugfix`, `release`. Provedores: `claude`, `codex`, `antigravity`, `grok`, `opencode`, `cursor`, `other`, `unknown`. Evidência: `test`, `build`, `diff`, `artifact`, `manual`.

A mudança ainda sem commit usa a revisão atual do Git; informe na entrega que ela foi conferida na árvore de trabalho.

Recusa traz o motivo: `field` aponta o campo inválido e `reason` a regra violada. Corrija e repita uma vez.

| Momento | Evento | Quem (`--actor`) |
|---|---|---|
| Decidiu fazer direto ou delegar | `decision.recorded` com motivo da lista | coordenador |
| Já existe plano com checkpoints | `plan.set` com as etapas e dependências reais | coordenador |
| Entrou alguém | `actor.joined` | o próprio agente |
| Começou ou retomou | `task.started` | quem executa |
| Parou | `task.blocked` com `dependency`, `human`, `permission`, `quota`, `environment` | quem executa |
| Worker devolveu | `task.reported` | o worker |
| Rodou teste, build ou leu diff | `evidence.recorded` com `PASS`, `FAIL` ou `NOT_RUN` e a revisão Git | quem conferiu |
| Revisão | `review.completed`; `independent: true` só se foi agente novo, sem a conversa | revisor |
| Você conferiu a prova | `task.verified` com `evidenceId` e a mesma `revision` | coordenador |
| Reprovou | `task.failed`, depois `task.retried` com a tentativa seguinte | coordenador |
| Prova ficou velha | `evidence.invalidated` | coordenador |
| Fim | `run.finished` | coordenador |

Motivos de decisão: `simple`, `coupled`, `high_risk`, `no_subagent`, `user_request`, `independent_parts`, `saves_context`, `parallel`, `independent_review`.

Trabalho solo sem plano: registre uma tarefa com `task.planned` e siga. Não invente etapas.

Só o coordenador grava. Passe ao worker os IDs dele e peça de volta arquivos, comando com resultado e pendências; você registra por ele. Um escritor evita conflito e impede que um relato vire aprovação.

## Antes de `task.verified`

Um worker pode relatar arquivo que não existe ou teste que não rodou. Por isso:

1. Abra cada arquivo citado e leia o diff.
2. Rode o comando de validação. Sem como rodar, registre `NOT_RUN`.
3. Grave a evidência com a revisão conferida e só então `task.verified`.

Arquivo ausente ou teste reprovado: registre `FAIL`, não verifique, abra nova tentativa. Registre divergência, `FAIL` e `NOT_RUN` como coisas diferentes.

## Nunca registrar

Texto do pedido, conversa, saída de terminal, variáveis de ambiente, credenciais ou caminho absoluto. Títulos têm até 80 caracteres. A CLI recusa o que reconhece, mas o filtro não substitui seu cuidado.

## Se a CLI falhar no meio

Código `E_BUSY` ou `E_SEQ`: tente mais uma vez. Outra falha ou CLI sumida: pare de registrar, continue a tarefa e diga na entrega a partir de qual etapa o diário ficou sem registro. Não reconstrua eventos de memória depois.

## Retomar

1. `enxame inspect --project P --run R` mostra o último estado.
2. `enxame resume --project P --run R --repo <pasta>` compara a revisão e os artefatos das etapas verificadas com o que existe agora.
3. Repita a checagem de cada etapa divergente. Se não valer mais, use `--invalidate`: o progresso cai e o histórico permanece.
4. Continue no mesmo `runId`. Não reabra worker que ainda pode estar ativo.
