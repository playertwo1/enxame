# Memória de execução · Enxame Desktop

Objetivo: entregar P0–P9 do [roadmap](painel.md) como aplicativo Windows instalável. Coordenador: Claude Opus 5.5 no T3 Code.

## Estado

- Branch: `feat/enxame-desktop` (base `12ab908`)
- Fase atual: P2, P3 e P4 em paralelo; arte e interface em andamento
- Próxima ação: rodar os casos de comportamento da P2 e auditar casca, arte e interface
- Checkpoints aprovados: CP0, CP1

## Decisões

1. Um só núcleo em JS puro interpreta eventos: CLI, aplicativo e exportação usam a mesma projeção. O Rust só entrega bytes de pastas autorizadas.
2. A ponte T3 traduz em memória. Não escreve no board nem altera a skill instalada.
3. CLI do instalador será executável autônomo gerado do mesmo `bin/enxame.mjs`.
4. Commits com `[skip ci]` e workflow do Windows só por disparo manual: a cota do GitHub Actions do dono está esgotada. Validação é local.
5. `README.md` e `assets/` tinham alterações locais do dono antes do início e ficam fora dos commits.

## Roteamento

Em 20/12/2026, 14h15: Grok 0% semanal e Claude 7% (abaixo da reserva). Implementação em Codex `gpt-6.2-sol` e Antigravity `gemini-4-hydrogen` (três contas). Auditoria e integração com o coordenador.

## Problemas e soluções

## Pendências externas

- CP8 pede VM limpa sem Node e sem WebView2.
