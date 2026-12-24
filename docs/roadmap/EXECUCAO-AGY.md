# Memória de execução · Enxame Desktop

Objetivo: entregar P0–P9 e P1R do [roadmap](painel.md) como aplicativo Windows instalável. Coordenador: Claude Opus 5.6 no T3 Code.

## Estado

- Branch: `feat/enxame-desktop` (base `12ab908`)
- Fase atual: P2 em aberto. P1R em andamento, com P1R.0 a P1R.4 concluídas
- Próxima ação: P1R.5, tipos TypeScript gerados do Rust, e depois CP1R-L. Em paralelo, fechar P2
- Checkpoints aprovados: CP0 e CP1, ambos para a implementação em JS
- `apps/desktop`, `packages/t3-adapter` e `packages/view-model` auditados e versionados em 22/12/2026: tipos sem erro, 11/11 testes Rust, 11/11 de interface e busca de segredos limpa. Sem revisão linha a linha

## Decisões

1. **O backend é Rust** (dono, 22/12/2026). Um só núcleo interpreta eventos, em `crates/enxame-core`, e atende aplicativo, CLI e export. Substitui a decisão de 20/12, que mantinha o núcleo em JS e deixava o Rust só entregar bytes.
2. O JS atual vira referência de comportamento. Só sai após a suíte de conformidade passar nos dois lados. Até lá a CLI Node é a única que grava.
3. **O frontend continua em React 19, TypeScript e Vite** (dono, 22/12/2026, D3; comparação abaixo).
4. A ponte T3 traduz em memória, agora no Rust. Não escreve no board nem altera a skill instalada.
5. A CLI do instalador é `enxame.exe`, compilada de `crates/enxame-cli`. Substitui o executável gerado de `bin/enxame.mjs`.
6. Commits com `[skip ci]` e workflow do Windows só por disparo manual: a cota do GitHub Actions do dono está esgotada. Validação é local.
7. `README.md` e `assets/` tinham alterações locais do dono antes do início e ficam fora dos commits.

## Arquitetura

```text
CLI enxame.exe ──grava──> events.jsonl          .t3-swarm/ (só leitura)
                              │                       │
                              └──── enxame-disk ──────┘   lock, caminhos, leitura, observador
                                        │
                                   enxame-core            validação, projeção, alertas, ponte T3, export
                                   │         │
                          src-tauri (IPC)   enxame export
                                   │         │
                                 React     HTML e JSON offline
```

|Camada|Fica com|Não faz|
|---|---|---|
|Rust|Diário, lock, leitura, observador, validação, projeção, estado visual, alertas, histórico, ponte T3, export, CLI e IPC|Desenhar a cena|
|React|Telas, foco, posição, transições, celebração, cursor pausado e rolagem|Ler bytes, validar evento, recalcular progresso ou estado|
|Export|Relatório completo do instante, gerado pelo Rust|Depender de Node, WebView, rede ou script|

**Paridade.** Janela e export recebem a mesma projeção, os mesmos rótulos e os mesmos tokens CSS. O export não replica a cena animada. CP6.4 compara app e CLI byte a byte. CP6.5 compara janela e HTML por ID. O hive.html da skill t3-swarm segue intocado e fora da garantia. O T3 obtém o retrato com paridade por `enxame export --t3`.

**Ordem de menor risco.** Suíte contra o JS, leitura e derivações em Rust, ponte T3, aplicativo lendo pelo Rust, export, remoção do JS. Escrita e CLI correm em paralelo após CP1R-L. Um erro na leitura não corrompe diário, por isso ela vem antes.

## Frontend

|Critério|React 19|Svelte 5|Solid 2|Leptos|Dioxus|
|---|---|---|---|---|---|
|Export offline gerado pelo Rust|sim|sim|sim|sim|sim|
|Colmeia animada em CSS|pronta|equivalente|equivalente|equivalente|equivalente|
|Runtime medido em cena mínima, gzip|67 KB|17 KB|14 KB|não medido|não medido|
|Código a reescrever, teto|quase zero|4.084 linhas|4.084 linhas|6.400 linhas|6.400 linhas|
|Maturidade|em uso aqui|estável|2.x recente|antes da 1.0|antes da 1.0|
|Windows|já funciona|mesmas ferramentas|mesmas ferramentas|exige wasm32, Trunk e CSP mais aberta|exige dx, ou sair do Tauri|

Manter React. As abelhas são sprites em CSS, sem JavaScript por quadro, então trocar de framework não deve deixar a cena mais fluida. O bundle tem 118 KB gzip de JS contra 4,6 MB de imagens, tudo lido do disco local. A troca economizaria cerca de 50 KB. O custo maior por atualização está em derivar a linha do tempo, que vai para o Rust. Leptos e Dioxus compartilhariam tipos com o backend, mas a projeção pronta por IPC e os tipos gerados por ts-rs cobrem quase todo esse ganho.

Num projeto novo a escolha seria Svelte 5. Rever se as telas forem redesenhadas do zero ou se a medição no WebView2 apontar o React como gargalo após a migração.

Limites da comparação: nada foi medido dentro do WebView2. Leptos e Dioxus não foram compilados. Linhas são teto, não esforço.

## Roteamento

- 20/12/2026, 14h15: Grok 0% semanal e Claude 7%. Implementação em Codex `gpt-6.2-sol` e Antigravity `gemini-4-hydrogen`.
- 22/12/2026: o dono pediu só Claude, em Opus 5.6 com esforço medium. Única conta Claude habilitada no T3: `claudeAgent`. Fable 5.2 exige créditos à parte e não foi usado.
- 22/12/2026, P1R.2 a P1R.4: o dono pediu subagentes Claude mais baratos. Pedido `claude-haiku-5-5` medium em `claudeAgent`; o T3 informou execução em `claude-sonnet-5-6`.
- Consultar `quota_suggest_target` antes de cada delegação. Auditoria e integração com o coordenador.

## Problemas e soluções

- `npm test` falhava às vezes em `view-model.test.mjs`: uma medição a frio contra 50 ms (observados 65 e 70 ms com a máquina ocupada). Corrigido em 22/12/2026 com a melhor de até 30 medições e o mesmo limite.
- A suíte de conformidade achou uma linha do diário em forma de lista aceita em silêncio por `inspect`. Corrigido no JS em 22/12/2026.
- O teste do observador esperava 350 ms fixos e falhou uma vez com a máquina ocupada. Agora espera o aviso por até 10 s.
- A pasta de build do Cargo é compartilhada entre projetos: `Blocking waiting for file lock` é fila, não travamento.
- Defeito provável em `session.ts`: trocar de execução durante a leitura pode deixar dois laços ativos. Não reproduzido. Coberto por CP4.4.

## Pendências externas

- CP8 pede VM limpa sem Node e sem WebView2.
