# Painel do Enxame · 20/12/2026

P0 e P1 concluídas. Backend em Rust decidido em 22/12/2026. A leitura já existe em Rust e a escrita ainda é do JS, com a troca descrita em [P1R](painel/P1R.md). Acompanhar trabalho real sem tornar o aplicativo obrigatório. Suspender a distribuição se houver vazamento ou aprovação sem prova.

[Estudo](foxswarm.md) · [Prompt AGY](AGY.md) · [Arte](../arte/README.md)

|Fatia|Depende de|Estado|
|---|---|---|
|[P0 · Contrato de eventos](painel/P0.md)|—|Concluída|
|[P1 · Diário local](painel/P1.md)|CP0|Concluída|
|[P1R · Núcleo Rust](painel/P1R.md)|CP1|Em andamento|
|[P2 · Skill Enxame](painel/P2.md)|CP1|Pendente|
|[P3 · Ponte T3 Swarm](painel/P3.md)|CP1R-L|Pendente|
|[P4 · Aplicativo Windows](painel/P4.md)|CP1R-L, CP3|Pendente|
|[P5 · Colmeia e mascotes](painel/P5.md)|CP4|Pendente|
|[P6 · Etapas e histórico](painel/P6.md)|CP4|Pendente|
|[P7 · Retomada e alertas](painel/P7.md)|CP1R, CP2, CP3, CP6|Pendente|
|[P8 · Instalador EXE](painel/P8.md)|CP5, CP7|Pendente|
|[P9 · Aceite integrado](painel/P9.md)|CP8|Pendente|

[33 telas e estados](../arte/galeria.md) · [16 animações](../arte/animacoes.md)

CP1 libera P2 e P1R em paralelo. CP1R-L, a etapa de leitura, libera P3 enquanto a escrita continua. CP3 libera P4, que já nasce com a ponte em Rust. CP4 libera P5 e P6. CP1R completo é exigido em P7. CP9 exige o mesmo binário usado no aceite.
