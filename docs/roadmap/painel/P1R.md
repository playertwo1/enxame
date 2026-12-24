# P1R · Núcleo Rust

Em andamento · Pré-requisitos CP1 · [Índice](../painel.md)

Área prevista em crates/enxame-core, crates/enxame-disk, crates/enxame-cli e conformance/. Decisão do dono em 22/12/2026: o backend é Rust. P0 e P1 continuam concluídas para o JS. A prova delas não vale para o binário novo e é refeita aqui.

O JS atual é a referência de comportamento até a suíte passar nos dois lados. Depois ele sai. Nenhuma regra fica mantida em duas linguagens na versão final.

## Quem faz o quê

|Responsabilidade|Destino|
|---|---|
|Validação, JSON canônico, limite de linha, cursor, lacuna, conflito, projeção atual e em um seq|enxame-core|
|Estado visual, revisão, ordem do grafo, próxima tarefa, alertas, resumo e filtro do histórico|enxame-core|
|Ponte T3 e export HTML e JSON|enxame-core|
|Raiz, junction, hard link, diário, lock, repair, listagem, leitura incremental, observador|enxame-disk|
|init, append, emit, inspect, replay, list, repair, resume, version e, em P6, export|enxame-cli, binário enxame.exe|
|IPC, diálogo, notificação, preferências, fontes autorizadas|apps/desktop/src-tauri|
|Telas, foco, posição na colmeia, transições, cursor pausado, rolagem|React|

enxame-core não acessa disco, relógio ou Tauri. Recebe bytes e o instante atual como argumento. O aplicativo só lê diários. Quem grava é a CLI.

## Decisões do dono em 22/12/2026

|Nº|Decisão|Onde se aplica|
|---|---|---|
|D1|Recusar surrogate isolado (\ud800) em qualquer texto. O JS aceitava, serde_json recusa e String não representa. Um diário antigo com esse texto para naquele evento|JS corrigido em P1R.1. Rust em P1R.3|
|D2|Eliminar snapshot.json. O cache v1 aceita projeção errada se os hashes forem coerentes. Em 10 mil eventos, inspect no Node passa de 25–49 ms para 225–417 ms|Rust nunca lê nem grava. Remover do JS em P1R.6|

## Etapa A · Leitura

- [x] P1R.0 Auditar e versionar apps/desktop, packages/t3-adapter e packages/view-model. Sem isso não há referência para comparar nem retorno.
- [x] P1R.1 Criar conformance/run.mjs, que recebe o comando a testar e casos declarativos com entrada, saída e arquivos esperados. Rodar primeiro contra o JS. Reaproveitar contracts/fixtures e os testes de packages/. Marcar contracts/fixtures como -text no .gitattributes.
- [x] P1R.2 Criar workspace Cargo na raiz e os três crates, com versões fixas e CARGO_TARGET_DIR respeitado. Levar security.rs, reader.rs e watcher.rs para enxame-disk e unificar a regra de caminhos, inclusive recusa de hard link.
- [x] P1R.3 Portar validação, leitor e projeção. Entregar enxame.exe só de leitura, com inspect, replay, list, version e um subcomando interno de conformidade fora da ajuda. Cobrir as [28 entradas de paridade](../../qa/P1R.md) e uma fixture por código de rejeição.
- [x] P1R.4 Portar as derivações puras: estado visual, presença, revisão, grafo, próxima tarefa, alertas, resumo, filtro e página do histórico. Contrato: testes de packages/view-model. Transições, layout e cursor pausado ficam no frontend.
- [ ] P1R.5 Gerar os tipos TypeScript a partir do Rust com ts-rs, inteiros como number. Falhar o teste local se o arquivo gerado divergir. Aposentar contracts/event-v1.d.ts, passar contracts/event-v1.schema.json a fonte do esquema e reescrever contracts/README.md.

### CP1R-L

Suíte de leitura e derivações aprovada em JS e Rust, CP1R.3 e CP1R.4 aprovados e 100 mil eventos aleatórios com semente fixa sem divergência. Libera P3.

## Etapa B · Escrita e CLI

- [ ] P1R.6 Portar init, append e repair com o mesmo protocolo de lock: .lock-candidate, .lock-owner por hard link, .lock-recover e JSON com pid e token. Trava própria do Windows não serve durante a transição, porque o Node não a enxerga. Aplicar D2 também no JS. Arquivo snapshot.json antigo é ignorado, sem apagar.
- [ ] P1R.7 Testar processo vivo com OpenProcess(SYNCHRONIZE) e WaitForSingleObject. Acesso negado conta como vivo. Não comparar com o código 259. Na dúvida, tratar como vivo.
- [ ] P1R.8 Completar a CLI com init, append, emit, repair e resume. Preservar comandos, flags, --set, uma linha JSON em stdout, code, field, reason, saída 1 em erro, ENXAME_HOME e nomes de erro do sistema como ENOENT.
- [ ] P1R.9 Trocar bin/enxame.mjs por enxame.exe só após o teste misto. Repetir CP2.1 a CP2.3 com ele e atualizar references/monitoramento.md e references/hosts.md.

## CP1R

Suíte completa aprovada nos dois lados, escrita mista sem perda e CP1.1 a CP1.3 refeitos com enxame.exe. Sem snapshot, CP1.3 passa a exigir append durável ou recusado com disco cheio e replay equivalente. O teste misto, a morte com lock preso e a recuperação cruzada entram em P1R.6, pois precisam dos dois binários. Projeção igual em modo sombra em ao menos cinco diários gerados pelos ensaios da P2, pois esta máquina ainda não tem diários de uso. Libera P7 e, por ela, P8.

Registrar aqui comando, ambiente, resultado, artefato e revisão Git. Estado inicial NOT_RUN.

### Riscos de paridade

Os que mais afetam decisão. A lista completa está em [docs/qa/P1R.md](../../qa/P1R.md). Comportamento do JS observado em Node 24.20.0. O lado Rust foi executado em P1R.3.

|Entrada|JS|Cuidado em Rust|
|---|---|---|
|Segredo com lookbehind em validation.js|task-abcdefghijklmnop aceito, sk- precedido de espaço recusado|O crate regex não tem lookaround. Usar alternativa com início ou caractere não alfanumérico|
|senha, U+FEFF e =|recusado|\s do Rust não inclui U+FEFF. Usar classe explícita para não deixar passar segredo|
|seq 1.0 e 1e0|aceitos como 1|serde_json lê como f64. Normalizar antes de validar e canonizar|
|percent 25 e 1/3|25 e 33.333333333333336|Inteiro sem .0 e conta na ordem 100 × v ÷ r|
|Chave JSON repetida|vale a última|Ler como Value, não por derive|
|Dois campos inválidos|field aponta o primeiro da entrada|Ligar preserve_order|
|Título com 80 abelhas em emoji|aceito|Contar pontos de código, não bytes|
|BOM|recusado no diário, aceito no stdin|Remover só no stdin|
|list|ordem de localeCompare|Congelar em chave ASCII fixa|

Podem diferir só no diagnóstico de entrada já recusada, com registro em docs/qa/P1R.md: versão futura malformada, `v` fora da faixa de double, chave numérica fora do contrato, linha que não é objeto e aninhamento acima de 128 níveis.

### Ensaios obrigatórios

|Caso|Condição|Resultado esperado|Estado|
|---|---|---|---|
|CP1R.1|Dois escritores, um Node e um Rust, 100 IDs cada, 20 repetições|200 confirmações únicas em cada repetição, repetindo após E_BUSY|NOT_RUN|
|CP1R.2|Matar cada lado com o lock preso|o outro recupera sem perder evento|NOT_RUN|
|CP1R.3|Pasta de execução renomeada|CLI Node e CLI Rust informam o mesmo conflito|NOT_RUN|
|CP1R.4|Diário com 10 mil eventos|mesma projeção em JS e Rust, com tempo registrado|NOT_RUN|

Registrar em docs/qa/P1R.md o ambiente, SHA, comando, esperado, observado e prova sanitizada por caso. Fase sem interface: registrar justificativa para critique, polish, layout, typeset e animate.
