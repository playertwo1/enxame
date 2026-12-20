# O que aproveitar do FoxSwarm

Leitura estática da [revisão ff3128c](https://github.com/YanisYK/foxswarm/tree/ff3128cb5b4d7b0e3ec5e648c575f73471cda2ec). Os testes da referência foram consultados, sem execução.

|Referência|Decisão para o Enxame|
|---|---|
|[Arquitetura](https://github.com/YanisYK/foxswarm/blob/ff3128cb5b4d7b0e3ec5e648c575f73471cda2ec/docs/ARCHITECTURE.md) descreve live_events.jsonl, transporte SSE, ETag e pacote offline|P0–P4 separam captura e leitura. O visualizador local acompanha arquivos e reconcilia o cursor após suspensão. O HTML do T3 representa um instante. Isso evita manter servidor aberto.|
|[Pipeline](https://github.com/YanisYK/foxswarm/blob/ff3128cb5b4d7b0e3ec5e648c575f73471cda2ec/skills/foxswarm/scripts/foxswarm_pipeline.py) separa grupos prontos, tamanho de lote e resultado. O modo focado documenta dois juízes.|P2 conserva execução direta do Enxame. Reservar revisão independente para risco ou pedido explícito. P6 mostra espera por dependência sem criar agentes para preencher estações.|
|[Testes do backend](https://github.com/YanisYK/foxswarm/blob/ff3128cb5b4d7b0e3ec5e648c575f73471cda2ec/tests/backend_core.test.mjs) isolam dados temporários, invalidam ETag quando o filho termina e rejeitam graphView inválido.|P3 e P7 devem refletir mudança do filho mesmo com pai parado. Preferência inválida volta à lista. Usar diretório descartável por teste. Evitar leitura de conversas privadas.|
|[Mascotes por papel](https://github.com/YanisYK/foxswarm/tree/ff3128cb5b4d7b0e3ec5e648c575f73471cda2ec/assets/mascots) têm variações de repouso.|P5 usa abelhas originais e mantém o papel reconhecível quando a animação para.|

## Onde as duas skills diferem

O [Enxame](../../SKILL.md) decide se vale delegar. A skill local t3-swarm atribui ao coordenador o trabalho de organizar e auditar. Ao usar T3 Swarm explicitamente, a ponte observa o coordenador existente. Em modo Enxame, a tarefa solo gera uma estação. Nunca iniciar dois coordenadores para a mesma execução.

No script local swarm_board.mjs, update grava estado, post com [done] pode estacionar o agente e finish estaciona membros não cancelados. Ler só o estado final perde a causa. Ler só mensagens pode perder atualizações. Reconciliar ambos e preservar origem. Sem ID compartilhado manter execuções separadas.

Exemplo de aceite com quatro tarefas. Uma verificada, uma relatada, uma bloqueada e uma em execução resultam em 1/4. Se a revisão reprovar o relato, abrir nova tentativa mantendo 1/4. Se mudar o artefato já verificado, invalidar a prova e explicar a queda para 0/4 no histórico.
