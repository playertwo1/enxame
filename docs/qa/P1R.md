# P1R · Evidências

Estado: a leitura em Rust está pronta e equivale ao JS. As derivações também. CP1R-L ainda depende de P1R.5. A escrita segue só no JS.

## P1R.1 · Suíte de conformidade

|Item|Resultado|
|---|---|
|Comando|`npm run conformance`, ou `node conformance/run.mjs --etapa leitura -- enxame.exe` para outro binário|
|JS em 22/12/2026|127/127 casos, cerca de 30 s|
|Cobertura|12 fixtures, 16 códigos de recusa do redutor, entradas 1 a 12, 14, 16 a 22, 24 e 28 da lista abaixo, lock e escrita|
|Fora da suíte|13 e 15 sem efeito ou só diagnóstico, 23 é coberta por comparar valor JSON, 25 a 27 vão com P3 e P1R.4|

Nas entradas com diferença de diagnóstico aceita, a suíte exige a recusa e admite os dois códigos. Defeitos do JS achados por ela e corrigidos: surrogate isolado aceito (D1) e linha em forma de lista ignorada sem aviso.

A lista descreve o JS como observado antes dessas correções. Vale a regra nova nos itens 10 e 21.

- Data da observação: 22/12/2026, árvore de trabalho sobre `3f87d01`, Node 24.20.0, Windows 11.
- A coluna JS foi executada em Node. A coluna Rust foi escrita antes da implementação: é inferência, ou leitura do código do crate quando marcada com [C].
- `core/` equivale a `packages/core/src/`. Itens sobre T3 pertencem à P3.

## P1R.2 e P1R.3 · Leitura em Rust

Ambiente: Windows 11, 22/12/2026, árvore sobre `75f33ae`. Binário `enxame.exe` 0.2.0 em release, SHA-256 `dbf96f1e…de486d`.

|Verificação|Comando|Resultado|
|---|---|---|
|Testes Rust|`cargo test --workspace`|60 aprovados: 41 no núcleo, 11 no disco, 8 no aplicativo|
|Lint|`cargo clippy --workspace --all-targets -- -D warnings`|sem avisos|
|Conformidade|`node conformance/run.mjs --etapa leitura -- enxame.exe`|117/117|
|Aleatório, sementes 1 e 5|`node conformance/aleatorio.mjs --semente N -- enxame.exe`|100 mil eventos cada, 0 divergências|
|Campos difíceis|roteiro avulso, 120 mil diários curtos com segredos, caminhos, Unicode, números e datas|só a diferença aceita do item 6|
|JS|`npm test` e `tsc --noEmit`|32/32 e sem erro|
|10 mil eventos, `inspect`|cinco medições, máquina ocupada|Rust 270–332 ms, Node 589–1.306 ms, mesma projeção|

Não verificado: aplicativo aberto na tela após a mudança para o workspace, instalador, e argumento da CLI com Unicode inválido. As entradas 25 a 27 são da P3 e da P1R.4. CP1R.3 e CP1R.4 continuam abertos até o CP1R-L.

## P1R.4 · Derivações em Rust

Em `enxame_core::view`: estado visual, presença, revisão, grafo, próxima tarefa, alertas, notificação, resumo e histórico. Windows 11, 22/12/2026, árvore sobre `631a585`, binário SHA-256 `d6cd48f8…6d4b97`.

|Verificação|Comando|Resultado|
|---|---|---|
|Testes Rust|`cargo test --workspace`|71 aprovados, 11 novos|
|Lint e formato|`cargo clippy --workspace --all-targets -- -D warnings`, `cargo fmt --check` em `crates/`|sem avisos|
|Derivações JS × Rust, sementes 1 a 6|`node conformance/derivacoes.mjs --semente N --diarios 4000 -- enxame.exe`|24.048 diários, 18 estados visuais, 0 divergências|
|Defeito plantado no comparador|página com um item a mais; relógio com 1 ms a mais|os dois acusados|
|Conformidade e aleatório|117 casos; semente 6|117/117 e 0 divergências|
|JS|`npm test`|32/32|

Diferenças por escolha:

- O nó do grafo não leva a tarefa inteira. A tela a encontra por `taskId`.
- O histórico ganha página: `until` corta antes de contar, `before` e `limit` não mudam os totais. O JS devolve tudo.
- O núcleo não lê relógio. Sem instante informado usa `run.updatedAt`.

Ficam no frontend: transições, layout, cursor pausado e espera de reconexão. O comparador não alcança ciclo nem dependência de si mesma, que o redutor recusa. Esses casos estão em `crates/enxame-core/tests/view.rs`, com valores tirados do JS. O aplicativo ainda usa o view-model em JS até a P4.

## Entradas de paridade

| # | Entrada | Resultado JS observado | Risco em Rust e tratamento |
|---|---|---|---|
| 1 | Lookbehind (`validation.js:5`): `task-abcdefghijklmnop`; `_sk-abcdefghijkl`; `ação-sk-…`; `sk-` + 11 letras | aceito; recusado; recusado; aceito | [C] `regex` não tem lookaround. Como só interessa "casou ou não", `(?:^\|[^A-Za-z0-9])[sS][kK]-…` equivale. O `(?![\s\S])` de `:17` vira `\z` |
| 2 | `\s`: `senha<U+FEFF>=x`; `<U+0085>`; `<U+200B>`; `<U+00A0>` | recusado; recusado; **aceito**; recusado | [C] `\s` do Rust é `White_Space`: inclui U+0085, não U+FEFF. São as duas únicas diferenças em todo o Unicode. U+0085 já cai em controle; U+FEFF deixaria passar segredo. Classe explícita |
| 3 | `seq`: `1.0`, `1e0`, `10e-1`, `1.0000000000000001` | aceitos como 1; canônico `1` | [C] serde_json lê como `F64`; `as_u64` recusaria. Aceitar `F64` inteiro e seguro |
| 4 | `seq` `-0`; `exitCode` `-0` | `$.seq` inválido; aceito, canônico `0` | [C] `-0` vira `F64(-0.0)`. Normalizar para 0 |
| 5 | `seq` 9007199254740991 / …992 | aceito / inválido | Limite explícito, não o de `u64` |
| 6 | `"v":1.0`, `2`, `"1"`, `1e400` | aceito; `unsupported_version`; `invalid`; `unsupported_version` com `foundVersion: null` | [C] serde_json tem erro de número fora da faixa; `1e400` viraria `invalid` |
| 7 | seq 2 repetido com `exitCode` 1 e 1.0 | duplicata, sem conflito | Canonizar depois de normalizar números |
| 8 | percent 1/3, 2/3, 3/7, 1/4, 4/4 | `33.333333333333336`, `66.66666666666667`, `42.857142857142854`, `25`, `100` | `f64` 25 sai `25.0`: serializar inteiro sem fração. Manter a ordem `100*v/r`: 7/25 dá 28; `100*(v/r)` dá 28.000000000000004 |
| 9 | Chave duplicada: `"title":"A","title":"T"`; `"v":2,"v":1`; 1º título com `senha=x` | vale a última; aceito; aceito, segredo some do canônico | `derive(Deserialize)` do serde recusa campo repetido. Ler como `Value`. **O texto bruto do 1º valor continua no arquivo** se outro programa o gravou |
| 10 | Surrogate isolado no título: `\ud800` | **aceito**; canônico mantém `\ud800` (6 bytes ASCII); `append` grava | [C] serde_json recusa. `String` não representa. Decisão D1 |
| 11 | `{"v":2,"x":"\ud800"}` e `{"v":2}` com 200 níveis | `unsupported_version`, seq 1 | Falharia no parse: `invalid`, seq nulo; tela errada para versão futura |
| 12 | `__proto__` em `data`; na raiz; `type: "__proto__"` | `$.data`; `$`; `$.type` | Rust não tem o caso especial: é chave extra comum. Mesmo resultado |
| 13 | Chaves canônicas com `～` (U+FF5E) e 🐝 | UTF-16: 🐝 antes de `～`; em bytes UTF-8, o inverso | Sem efeito em v1: chave desconhecida é recusada antes de canonizar. Vale se o formato abrir |
| 14 | Dois campos ruins: `at` antes de `seq`; `seq` antes de `at` | aponta `$.at`; aponta `$.seq` | `field` segue a ordem da entrada. [C] Ligar `preserve_order` |
| 15 | `"title":""` seguido de `"1":1`; de `"x":1` | `$.data`; `$.data.title` | JS visita chaves numéricas primeiro. Reproduzir ou aceitar por escrito |
| 16 | 80 títulos de 80 `é`: 11.987 unidades, 18.387 bytes | `too_large`, linha 2 | Contar bytes. Checar só `len()` em bytes equivale às duas condições de `core/index.js:84` |
| 17 | Linha com `\u00e9`: 24.807 bytes crus, 10.407 canônicos; linha de 16.384 / 16.385 bytes | `too_large`; aceita / `too_large` | Limite vale primeiro na linha crua |
| 18 | Título com 80 / 81 🐝 | aceito / recusado | Contar pontos de código: `chars().count()` |
| 19 | BOM no diário; no stdin; em `--data` | `invalid` linha 1; **aceito**; `E_INVALID` | Remover BOM só no stdin |
| 20 | CRLF no diário; linha vazia | aceito; `invalid` | CR é espaço em JSON. Não ignorar linha vazia |
| 21 | Linhas `null`, `1`, `"x"`, `true`; linha `[]` | `invalid` com `line: null`; `line: 2` | `WeakMap` só guarda objetos (`core/index.js:42`). Reproduzir ou corrigir no JS antes |
| 22 | `list` com vários IDs | `1 a a_b a-b A1 a10 a2 ab B b1 C Z` | Em bytes: `1 A1 B C Z a a-b a10 a2 a_b ab b1`. IDs são ASCII: basta uma chave fixa, sem ICU |
| 23 | Ordem de campos: `inspect` com cache e sem cache | **bytes diferentes**, mesmo valor | O último evento sai na ordem do rascunho ou na canônica. Comparar por valor JSON; exigir bytes só na linha do diário |
| 24 | 128, 1.000 e 8.000 níveis em campo extra; 7.000 dentro de `title` | `invalid`, sem estourar; `invalid` com seq 1 | [C] serde_json limita a 128 níveis: seq vira nulo e a CLI perde `field`. Aceitar a diferença por escrito |
| 25 | `createdAt` do T3: sem `Z`; `Dec 20 2026 10:00`; `20/12/2026` | hora local (+3 h); hora local; ignorado | `Date.parse` é permissivo. Aceitar só ISO e tratar o resto como ausente |
| 26 | Membros T3 `zeta, 10, 2, ana` | ordem `2, 10, zeta, ana` | Muda `order` e posição na colmeia. Reproduzir: numéricas primeiro |
| 27 | Busca sem acento: `AÇÃO`, `İ`, `ΑΣ`, `ß` | `acao`, `i`, `ας`, `ß` | Exige decomposição NFD (`unicode-normalization`) |
| 28 | Projeto `P` quando a pasta é `p` | `inspect`: `conflict`; `emit`: `E_JOURNAL` | Windows ignora caixa. Conferir a identidade como em `core/node/index.js:61` |

## Disco e lock

- `std::fs::canonicalize` devolve prefixo `\\?\`. Remover antes de comparar caminhos.
- Códigos 5, 32 e 33 do Windows no lock significam esperar, não falhar.
- `.lock-owner` vazio ou sem token dá E_BUSY e só sai à mão. `lock` vazio é recuperado.
- Processo encerrado com handle ainda aberto conta como morto, inclusive com código de saída 259.
- Escritor fora do protocolo de lock gera seq duplicado e suspende o diário.

## Diferenças aceitas

Confirmadas em P1R.3. Todas em entrada que os dois lados recusam:

- Item 6: qualquer número fora da faixa de double, como `1e400`, dá `invalid` com seq nulo em Rust. No JS, `"v":1e400` dá `unsupported_version` e nos outros campos o seq aparece. Evita manter um leitor de JSON próprio.
- Item 11: versão futura com surrogate isolado ou mais de 128 níveis dá `invalid`.
- Item 15: o caminho do campo segue a ordem da entrada também para chave numérica.
- Item 21: o Rust informa o número da linha que não é objeto; o JS informa `null`.
- Item 24: acima de 128 níveis o seq vira nulo.

Caso à parte: surrogate isolado num valor descartado por chave repetida é recusado em Rust e aceito no JS. Segue D1, que manda recusar em qualquer texto.
