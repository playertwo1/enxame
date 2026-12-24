# Enxame

![Banner do Enxame: um nó central conectado a outros, representando coordenação entre agentes.](assets/enxame-banner.svg)

Skill de coordenação de trabalho de engenharia para Claude Code, Codex e Antigravity. Ajuda agentes de programação a decidir quando executar uma tarefa diretamente, quando delegar e como verificar retomadas e revisões com evidências.

## Índice

- [O que orienta](#o-que-orienta)
- [Como funciona](#como-funciona)
- [Hosts compatíveis](#hosts-compatíveis)
- [Instalação](#instalação)
- [Uso](#uso)
- [Evals](#evals)
- [Estrutura do repositório](#estrutura-do-repositório)
- [Licença](#licença)

## O que orienta

- **Execução direta por padrão:** o coordenador faz o trabalho, inclusive em tarefas de risco relevante.
- **Delegação com critérios:** só delega uma parte independente, com contrato definido e resultado barato de conferir, quando isso economiza contexto ou permite avançar em paralelo.
- **Retomada verificada:** antes de continuar trabalho interrompido, confere no estado atual se os checkpoints marcados como concluídos realmente existem.
- **Revisão proporcional ao risco:** pede revisão independente para decisões difíceis de reverter, planos executados por outro agente ou riscos que os testes não cobrem.
- **Entrega baseada em evidências:** relato de agente não vale como prova; revisão ou teste ausente é informado como `NOT_RUN`.

## Como funciona

```mermaid
flowchart TD
    A[Pedido de engenharia] --> B[Entender escopo e risco]
    B --> C{Delegação atende aos critérios?}
    C -->|Não| D[Coordenador executa diretamente]
    C -->|Sim| E[Delegar com contrato e limites]
    D --> F[Conferir estado e evidências]
    E --> G[Integrar e conferir o trabalho]
    G --> F
    F --> H{É uma retomada?}
    H -->|Sim| I[Revalidar checkpoints]
    H -->|Não| J{O risco exige revisão independente?}
    I --> J
    J -->|Sim| K[Revisar sem histórico]
    J -->|Não| L[Entregar com evidências]
    K --> L
```

## Hosts compatíveis

Instale a pasta da skill no diretório pessoal correspondente ao seu host:

| Host | Diretório |
| --- | --- |
| Claude Code | `~/.claude/skills/enxame` |
| Codex | `~/.agents/skills/enxame` |
| Antigravity | `~/.gemini/config/skills/enxame` |

As instruções de ferramentas observadas para Claude Code e Codex estão em [references/hosts.md](references/hosts.md).

## Instalação

Requer Git e um dos hosts listados acima. Clone o repositório e, dentro da pasta `enxame`, copie `SKILL.md` e `references/` para o diretório do seu host.

### macOS ou Linux

O exemplo instala para Codex. Para outro host, troque o caminho de `target` pelo diretório da tabela acima.

```sh
git clone https://github.com/playertwo1/enxame.git
cd enxame

target="$HOME/.agents/skills/enxame"
mkdir -p "$target"
cp SKILL.md "$target/"
cp -R references "$target/"
```

### Windows PowerShell

O exemplo também instala para Codex. Troque o caminho de `$target` para usar outro host.

```powershell
git clone https://github.com/playertwo1/enxame.git
Set-Location enxame

$target = Join-Path $HOME ".agents\skills\enxame"
New-Item -ItemType Directory -Path $target -Force | Out-Null
Copy-Item SKILL.md -Destination $target
Copy-Item references -Destination $target -Recurse -Force
```

Reinicie a sessão do agente para que ele descubra a skill. Enxame também é distribuído como plugin na coleção [playertwo1/skills-and-plugins](https://github.com/playertwo1/skills-and-plugins).

## Uso

Depois de instalar e reiniciar o host, peça ao agente para aplicar Enxame a uma tarefa. Por exemplo:

> Use a skill Enxame para avaliar esta mudança, decidir se deve ser feita diretamente ou delegada e explicar como vai verificar o resultado.

## Evals

`evals/` contém cenários, prompts, fixtures e graders para avaliar ativação e não ativação da skill, delegação, retomadas, contratos e riscos. Os casos são executados com `claude plugin eval` apontando para um plugin que inclua Enxame; este repositório não contém um runner próprio.

## Estrutura do repositório

- [`SKILL.md`](SKILL.md): regras de coordenação, planejamento, delegação, retomada, revisão e entrega.
- [`references/hosts.md`](references/hosts.md): observações sobre ferramentas dos hosts.
- [`evals/`](evals/): casos de avaliação e seus critérios.
- [`LICENSE`](LICENSE): licença MIT.

## Licença

Distribuído sob a [licença MIT](LICENSE).
