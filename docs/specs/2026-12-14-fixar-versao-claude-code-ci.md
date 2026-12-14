# Spec: fixar a versão do Claude Code no CI do enxame

- **Data:** 2026-12-14
- **Repositório:** playertwo1/enxame
- **Base analisada:** `main` em `01205df592c9882ef701a837ecdd97fb5f491666` ("Manifesto de plugin e CI para os evals (#1)", 2026-12-13 05:59 horário de Brasília)
- **Tipo:** spec para implementação por outra pessoa. Este PR contém apenas este arquivo e não altera o workflow nem nenhum código.
- **Aprovação:** Rafael aprovou "Sim, abrir PR com spec no enxame para fixar a versão do claude-code no CI".

## Problema

O workflow de CI do enxame (`.github/workflows/ci.yml`) instala o Claude Code pelo npm **sem fixar a versão**. Cada execução instala a versão que estiver publicada na tag `latest` no momento. Isso torna o CI não reproduzível: o mesmo commit pode rodar com versões diferentes do `claude` em dias diferentes, e uma versão nova do Claude Code pode quebrar o CI ou mudar o resultado dos evals sem que nada tenha mudado no repositório.

## Evidência

Conferido na `main` atual (`01205df5`):

- `.github/workflows/ci.yml:30` (job `validar`, passo "Instalar Claude Code"):
  ```yaml
        run: npm install -g @anthropic-ai/claude-code
  ```
- `.github/workflows/ci.yml:55` (job `evals`, passo "Instalar Claude Code"):
  ```yaml
        run: npm install -g @anthropic-ai/claude-code
  ```

Os dois jobs usam o binário instalado logo depois: `claude plugin validate . --strict` (linha 32) e `claude plugin eval ...` (linha 66).

Ritmo de lançamento, consultado em 2026-12-14 com `npm view @anthropic-ai/claude-code version` e `npm view @anthropic-ai/claude-code time --json`:

- `latest` atual: **2.1.346**. A tag `stable` aponta para 2.1.332.
- Últimas cinco versões publicadas (horário de Brasília, UTC-3):

| Versão | Publicação (Brasília) |
|---|---|
| 2.1.339 | 07/12/2026 16:41 |
| 2.1.340 | 08/12/2026 17:08 |
| 2.1.341 | 09/12/2026 15:20 |
| 2.1.345 | 10/12/2026 16:01 |
| 2.1.346 | 11/12/2026 15:45 |

Ou seja, 5 lançamentos em 5 dias úteis seguidos (07/12 a 11/12). Entre 01/12 e 11/12 saíram 9 versões. Não há `.github/dependabot.yml` nem outro mecanismo de atualização de versões no repositório.

## Impacto

- **CI não reproduzível:** não dá para saber qual versão do Claude Code rodou num resultado antigo, a menos que o log da execução registre isso (hoje nenhum passo imprime `claude --version`).
- **Quebra surpresa:** uma versão nova pode mudar ou remover os comandos `claude plugin validate` / `claude plugin eval` ou suas flags (`--strict`, `--scaffold`, `--allow-tools`, `--max-cost-usd`, `--no-publish`), fazendo PRs e a `main` falharem sem mudança no repositório.
- **Resultados de evals instáveis:** os evals com o modelo (job `evals`, manual) podem mudar de resultado por causa de mudança de comportamento do CLI, misturando isso com mudanças na skill.
- **Versões diferentes entre jobs:** se uma versão nova for publicada entre o início do job `validar` e o do job `evals`, os dois jobs da mesma execução podem rodar versões diferentes.

## Proposta

1. **Fixar uma versão exata em um único lugar.** Declarar uma variável de ambiente no topo do workflow (nível do workflow, fora de `jobs`), por exemplo:

   ```yaml
   env:
     CLAUDE_CODE_VERSION: "2.1.346"
   ```

   e usar essa variável nos dois passos de instalação (linhas 30 e 55):

   ```yaml
         run: npm install -g "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}"
   ```

   Versão recomendada para fixar: **2.1.346** (a `latest` em 2026-12-14). Quem implementar deve conferir de novo a versão atual no momento da implementação.

2. **Registrar a versão usada.** Depois de cada instalação, imprimir `claude --version` para que o log de cada execução mostre a versão efetivamente instalada.

3. **Atualização controlada.** Subir a versão fixada passa a ser uma mudança explícita e revisável no arquivo. Sugestão de cadência: revisão manual semanal ou quinzenal, lendo o changelog do Claude Code e rodando o CI (e, se possível, os evals com o modelo) antes de subir a versão.

### Alternativas consideradas

- **Dependabot para `github-actions`:** o Dependabot para o ecossistema `github-actions` atualiza as versões das *actions* (por exemplo `actions/checkout@v4`), mas **não** enxerga uma versão de pacote npm escrita dentro de um `run:`. Não resolve sozinho a atualização da versão fixada.
- **Dependabot com um `package.json` de ferramentas:** criar um `package.json` de desenvolvimento que declare `@anthropic-ai/claude-code` com versão exata, instalar com `npm ci` e rodar via `npx claude`. Assim o Dependabot (`npm`) poderia abrir PRs de atualização. Mais arquivos e mais mudança no workflow; fica como evolução opcional.
- **Renovate:** consegue acompanhar versões em comentários/regex dentro de workflows, mas exige instalar um app externo no repositório. Não recomendado agora.
- **Fixar a tag `stable` (`@anthropic-ai/claude-code@stable`):** reduz o ritmo de mudança, mas continua sendo uma tag móvel e, portanto, não reproduzível.
- **Fixar com hash de integridade (`--before` / lockfile):** mais forte contra republicação, porém mais complexo; desnecessário para o objetivo atual.

## Critérios de aceite

1. `.github/workflows/ci.yml` não contém mais nenhuma ocorrência de `npm install -g @anthropic-ai/claude-code` sem versão.
2. A versão do Claude Code aparece **uma única vez** no workflow (por exemplo `CLAUDE_CODE_VERSION` em `env` no topo), e os dois passos de instalação usam essa variável.
3. A versão fixada é exata (formato `X.Y.Z`), sem `latest`, `stable`, `^` ou `~`.
4. Cada passo de instalação é seguido da impressão de `claude --version`, e o log mostra a versão fixada.
5. O job `validar` passa em push na `main` e em PR.
6. O job `evals` (manual, `workflow_dispatch` com `rodar_evals`) continua funcionando com a versão fixada, se o segredo `ANTHROPIC_API_KEY` estiver configurado; caso contrário, fica registrado como NOT_RUN.
7. O README ou o próprio workflow explica, em uma linha, como atualizar a versão fixada.

## Como validar

1. `grep -n "claude-code" .github/workflows/ci.yml`: só deve aparecer a linha da variável com a versão exata e as duas linhas que usam a variável.
2. `python3 -c "import yaml,sys; yaml.safe_load(open('.github/workflows/ci.yml'))"` (ou `actionlint`, se disponível) para conferir que o YAML continua válido.
3. Abrir um PR com a mudança e conferir no log do job `validar` que a instalação baixou exatamente a versão fixada e que `claude --version` mostra essa versão, e que `claude plugin validate . --strict` passa.
4. Disparar manualmente o workflow com `rodar_evals` marcado e conferir no log do job `evals` a mesma versão (consome créditos da chave de API; só com autorização).
5. Repetir a execução depois de algum tempo e confirmar que a versão instalada continua a mesma.

## Riscos

- **Versão fixada envelhece:** sem a cadência de atualização, o CI passa a validar com um CLI antigo e pode não pegar incompatibilidades com versões novas usadas pelos desenvolvedores. Mitigação: revisão periódica descrita na proposta.
- **Versão fixada some do npm:** improvável, mas se uma versão for removida a instalação falha de forma clara; basta subir a versão fixada.
- **Diferença entre jobs:** se a variável for declarada só dentro de um job em vez do topo, os jobs podem ficar com versões diferentes. Por isso o critério 2 exige um único lugar no nível do workflow.
- **Escopo de permissão:** alterar arquivos em `.github/workflows/` exige um token com escopo `workflow`.

## Observação

Implementar esta spec exige alterar `.github/workflows/ci.yml`, e isso precisa de um token (ou login `gh`) com o escopo **`workflow`**. O token usado para abrir este PR de spec não tem esse escopo. Este PR não altera o workflow e não deve ser mesclado como implementação; a implementação deve ser feita em outro PR, por outra pessoa.
