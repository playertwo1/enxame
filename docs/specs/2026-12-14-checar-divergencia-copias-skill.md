# Spec: checar se as duas cópias da skill enxame divergem

- **Data:** 2026-12-14
- **Repositório:** playertwo1/enxame
- **Base analisada:** `main` em `01205df592c9882ef701a837ecdd97fb5f491666` ("Manifesto de plugin e CI para os evals (#1)", 2026-12-13 05:59 horário de Brasília)
- **Tipo:** spec para implementação por outra pessoa. Este PR contém apenas este arquivo e não altera código nem workflow.
- **Aprovação:** Rafael aprovou "Sim, abrir PR com spec no enxame para checar se as duas cópias da skill divergem".

## Problema

A skill enxame existe em **duas cópias, em dois repositórios**:

1. **Fonte principal:** `playertwo1/enxame` (público), com a skill na raiz: `SKILL.md` e `references/hosts.md`.
2. **Cópia distribuída como plugin:** `playertwo1/skills-and-plugins` (privado), em `plugins/enxame/skills/enxame/SKILL.md` e `plugins/enxame/skills/enxame/references/hosts.md`.

O README do enxame diz (linha 10): "A mesma skill é distribuída como plugin em `playertwo1/skills-and-plugins`."

As duas cópias são mantidas iguais **à mão**: alguém copia a mudança de um repositório para o outro e abre um PR separado. Nenhum script, teste ou job de CI compara as cópias. Assim, uma mudança feita só na fonte pode ficar sem chegar à cópia distribuída, e ninguém fica sabendo.

Observação sobre o layout: dentro do próprio repositório enxame não há segunda cópia (`git ls-files` mostra um único `SKILL.md`). A duplicação é entre os dois repositórios.

## Evidência

Conferido em 2026-12-14 com clones novos dos dois repositórios:

| Arquivo | Cópia | SHA-256 | Blob git |
|---|---|---|---|
| `SKILL.md` | enxame `01205df5`: `SKILL.md` | `ec611fc4a5717487f4c961adaa8d68dd40650d866c31aff5980f0ca2db072913` | `eaa8ae1204cedd10955d8338cc92a8ca2f1fb576` |
| `SKILL.md` | skills-and-plugins `0b611c41`: `plugins/enxame/skills/enxame/SKILL.md` | `ec611fc4a5717487f4c961adaa8d68dd40650d866c31aff5980f0ca2db072913` | `eaa8ae1204cedd10955d8338cc92a8ca2f1fb576` |
| `references/hosts.md` | enxame `01205df5`: `references/hosts.md` | `1279fbf55d1db0b175e345cf2b48ac64c21f7b621de1213bc778e2336db93ae3` | `97c93bfb9dfe6812134bb85cd83956e4f7b45c33` |
| `references/hosts.md` | skills-and-plugins `0b611c41`: `plugins/enxame/skills/enxame/references/hosts.md` | `1279fbf55d1db0b175e345cf2b48ac64c21f7b621de1213bc778e2336db93ae3` | `97c93bfb9dfe6812134bb85cd83956e4f7b45c33` |

- `diff -r` entre as duas cópias de `SKILL.md` e entre as duas cópias de `references/`: **vazio** (as duas são idênticas hoje).
- `SKILL.md`: 65 linhas, 5234 bytes nas duas cópias. `references/hosts.md`: 1033 bytes nas duas.
- Os evals também são idênticos hoje: `diff -r evals/ plugins/enxame/evals/` vazio, 97 arquivos em cada lado, e o SHA-256 da lista de hashes é o mesmo nos dois (`ef90af76d3c9482a9d3c047b1e27986d618402d0f935b3087e41af6f6579ef08`).
- **Versão:** as duas cópias estão em **0.1.0**, conforme os manifestos:
  - enxame: `.claude-plugin/plugin.json` com `"version": "0.1.0"`.
  - skills-and-plugins: `plugins/enxame/.claude-plugin/plugin.json` e `plugins/enxame/.codex-plugin/plugin.json`, os dois com `"version": "0.1.0"`. O README do skills-and-plugins também diz "Plugin 0.1.0".
  - O `SKILL.md` não tem campo de versão no frontmatter (só `name` e `description`).
  - Os manifestos `.claude-plugin/plugin.json` das duas cópias **não** são iguais byte a byte (SHA-256 `bb5ff0a6…` no enxame e `b050f075…` no skills-and-plugins). A diferença é só de formatação do bloco `author`. O conteúdo é o mesmo, então a checagem não deve exigir que os manifestos sejam idênticos byte a byte. Eles também têm papéis diferentes: o skills-and-plugins tem ainda um manifesto para o Codex (`.codex-plugin/`), que não existe no enxame.
- **A divergência já aconteceu:**
  - 2026-11-14 20:20 (Brasília): o commit `1073f1d` no enxame ("Adiciona condição de parada e proposta antes de passo irreversível ao delegar") mudou o `SKILL.md` da fonte.
  - A cópia no skills-and-plugins ficou sem essas 4 linhas até 2026-12-13.
  - 2026-12-13 06:00 (Brasília): o PR #1 do skills-and-plugins, "Sincroniza a skill enxame com o repositório enxame" (commit `0b611c41`), acrescentou as 4 linhas. O PR diz: "a skill `plugins/enxame/skills/enxame/SKILL.md` estava 4 linhas atrás da cópia em `playertwo1/enxame`, que é a fonte principal".
  - Ou seja, as cópias ficaram diferentes por cerca de **28 dias**, e a correção foi manual.
- **Nada checa a igualdade:**
  - `.github/workflows/ci.yml` do enxame tem o job `validar`, que roda `claude plugin validate . --strict` e `python3 -I scripts/check_evals.py`, e o job `evals`, manual. Nenhum deles compara com o skills-and-plugins.
  - O skills-and-plugins não tem pasta `.github/`.
  - Não há hook de pre-commit versionado em nenhum dos dois.

## Impacto

- **Quem instala pelo plugin pode receber uma skill desatualizada.** O skills-and-plugins distribui o enxame pelos marketplaces do Claude e do Codex (`claude plugin install enxame@skills-and-plugins`, `codex plugin add enxame@skills-and-plugins`). Durante os 28 dias de divergência, essa instalação não tinha as regras de condição de parada do worker e de passo irreversível.
- **A versão não ajuda a detectar:** as duas cópias continuam em 0.1.0 mesmo quando o conteúdo muda, então não dá para saber pela versão qual cópia está mais nova.
- **A dependência é de lembrança humana:** cada mudança na skill exige lembrar de sincronizar o outro repositório, e o histórico mostra que isso falha.
- **Revisão sem sinal:** um PR no enxame que mude `SKILL.md` passa no CI mesmo que a cópia distribuída fique para trás.

## Proposta

### Recomendada: script de checagem `scripts/check-skill-sync`

1. **Script** `scripts/check-skill-sync` (Python 3, no mesmo estilo de `scripts/check_evals.py`, que já roda com `python3 -I` no CI; ou shell com `diff -r`). Comportamento:
   - Recebe o caminho de um clone local do skills-and-plugins (argumento, por exemplo `--plugin-repo <caminho>`, ou variável de ambiente).
   - Compara, byte a byte:
     - `SKILL.md` com `plugins/enxame/skills/enxame/SKILL.md`;
     - `references/` com `plugins/enxame/skills/enxame/references/` (arquivos presentes, ausentes ou diferentes);
     - opcionalmente, `evals/` com `plugins/enxame/evals/` (recomendado, porque os evals também são copiados).
   - Não compara os manifestos de plugin byte a byte. Pode, se quiser, comparar só o campo `version` dos dois.
   - Sai com código **0** se tudo for igual e imprime "cópias iguais". Sai com código **diferente de 0** se houver diferença e mostra o `diff -u` de cada arquivo divergente e a lista de arquivos que só existem de um lado.
   - Se o caminho do outro repositório não for informado ou não existir, sai com erro claro (ou, com uma flag explícita como `--skip-if-missing`, sai com 0 avisando "checagem não executada", para uso local).
   - Não altera nenhum arquivo e não faz rede.
2. **Rodar no CI do enxame:** acrescentar ao job `validar` de `.github/workflows/ci.yml`:
   - um passo `actions/checkout` do `playertwo1/skills-and-plugins` (ref `main`) numa pasta separada, com um token que consiga **ler** esse repositório privado (ver Riscos);
   - um passo `python3 -I scripts/check-skill-sync --plugin-repo ../skills-and-plugins`.
   - Decidir se a divergência **falha** o CI ou só **avisa**. Recomendação: falhar em push na `main`; em PR, falhar também, mas com uma mensagem que diga que a sincronização pode ser feita logo depois no skills-and-plugins. Se isso travar PRs demais, usar aviso (`::warning::`) em PR e falha num agendamento (`schedule`) diário ou semanal, que pega divergências criadas depois do merge.
3. **Rodar no skills-and-plugins (opcional, em outro PR naquele repositório):** o mesmo script, ou uma cópia dele, comparando no sentido inverso. Hoje aquele repositório não tem CI.
4. **Pre-commit (opcional):** um hook local que rode o script quando `SKILL.md`, `references/` ou `evals/` estiverem no commit e o clone do skills-and-plugins existir ao lado. Se não existir, o hook só avisa. O hook é opcional porque não é garantido em todas as máquinas. A garantia fica no CI.
5. **Documentar** no README do enxame, em poucas linhas, que a fonte é o enxame, como rodar a checagem e como sincronizar.

### Alternativas consideradas

- **Fonte única com cópia gerada:** um script `scripts/sync-skill` gera a cópia no skills-and-plugins a partir do enxame e abre o PR de sincronização (por exemplo, num agendamento). Elimina a cópia manual, mas precisa de permissão de escrita no outro repositório e de revisão do PR gerado. Pode ser evolução depois da checagem.
- **Fonte única com submódulo git:** o skills-and-plugins apontaria para um commit do enxame. Como os layouts são diferentes (a skill fica na raiz do enxame e em `plugins/enxame/skills/enxame/` no plugin), o submódulo não encaixaria sem reorganizar as pastas. Além disso, marketplaces de plugin nem sempre lidam bem com submódulos. Não recomendado.
- **Link simbólico:** não funciona entre repositórios diferentes, e o Windows (onde o Rafael desenvolve) trata links simbólicos de forma diferente. Não recomendado.
- **Publicar o plugin direto do enxame:** o enxame já é um plugin (`.claude-plugin/plugin.json`), então o marketplace poderia apontar para ele e a segunda cópia deixaria de existir. Isso muda a forma de distribuição no skills-and-plugins e é uma decisão de produto, fora desta spec.
- **Subir a versão a cada mudança:** ajuda a saber qual cópia é mais nova, mas não impede divergência. Pode complementar a checagem.

## Critérios de aceite

1. Existe `scripts/check-skill-sync`, que compara as duas cópias (`SKILL.md` e `references/`, e `evals/` se incluído) e sai com 0 quando são iguais.
2. Com as cópias atuais (enxame `01205df5` e skills-and-plugins `0b611c41`), o script sai com 0 e diz que as cópias são iguais.
3. Se qualquer arquivo comparado for diferente, faltar ou sobrar de um lado, o script sai com código diferente de 0 e mostra o `diff` ou a lista de arquivos.
4. O script não altera arquivos em nenhum dos dois repositórios.
5. O CI do enxame roda o script no job `validar`, em push na `main` e em PR, com o comportamento (falha ou aviso) decidido e documentado.
6. Se o skills-and-plugins não puder ser lido no CI (falta de token), o passo falha ou avisa de forma explícita, e nunca passa em silêncio como "iguais".
7. O script também roda localmente, apontando para um clone do skills-and-plugins.
8. O README do enxame explica a checagem e que a fonte principal é o enxame.
9. Nenhum outro arquivo da skill, dos evals ou dos manifestos muda por causa desta implementação.

## Como validar

1. Clonar os dois repositórios lado a lado e rodar `python3 -I scripts/check-skill-sync --plugin-repo ../skills-and-plugins`. Resultado esperado: código 0.
2. Numa cópia temporária do skills-and-plugins, mudar uma linha de `plugins/enxame/skills/enxame/SKILL.md` e rodar de novo. Esperado: código diferente de 0 e o diff mostrado.
3. Repetir com uma mudança em `references/hosts.md`, com um arquivo removido e com um arquivo extra em `references/`. Esperado: falha em todos os casos.
4. Rodar com o caminho do outro repositório inexistente. Esperado: erro claro, sem dizer "iguais".
5. Conferir com `git status` nos dois clones que o script não mudou nada.
6. Abrir um PR no enxame com a implementação e ver no log do job `validar` o passo de checagem e seu resultado.
7. Reproduzir o caso histórico: comparar o `SKILL.md` do enxame atual com `plugins/enxame/skills/enxame/SKILL.md` do commit `9ed9e86` do skills-and-plugins (antes da sincronização de 13/12). O script deve falhar e mostrar as 4 linhas que faltavam.

## Riscos

- **Acesso ao repositório privado:** o skills-and-plugins é privado, e o `GITHUB_TOKEN` padrão do enxame não lê outros repositórios privados. O CI vai precisar de um token de leitura para aquele repositório, guardado como segredo, ou de outra forma de acesso decidida pelo Rafael. Sem isso, a checagem no CI fica NOT_RUN, e só a checagem local funciona.
- **Escopo `workflow`:** acrescentar o passo ao CI altera `.github/workflows/ci.yml`, e isso exige um token ou login `gh` com o escopo **`workflow`**.
- **Falso positivo por diferença esperada:** se no futuro o plugin ganhar arquivos próprios (por exemplo, manifestos ou adaptações para o Codex), uma comparação ampla demais pode falhar sem haver divergência real. Por isso a proposta limita a comparação aos arquivos da skill e lista explicitamente o que é comparado.
- **PRs travados:** se a checagem falhar em PR, um PR que mude a skill fica vermelho até a sincronização no outro repositório. A proposta prevê a opção de aviso em PR mais uma checagem agendada.
- **Divergência criada do outro lado:** uma mudança feita só no skills-and-plugins depois do último CI do enxame só aparece no próximo push, PR ou execução agendada do enxame. Uma checagem agendada reduz essa janela.
- **Fim de linha:** se um dos repositórios converter CRLF/LF de forma diferente, a comparação byte a byte pode acusar diferença que não existe. O `.gitattributes` dos dois deve ser conferido, e, se preciso, a comparação pode normalizar o fim de linha.

## Observação

Este PR é só a spec: não altera código, scripts nem workflows e não deve ser mesclado como implementação. A implementação deve ser feita em outro PR, por outra pessoa. Levar a checagem para o CI exige alterar `.github/workflows/`, o que precisa de um token com escopo `workflow`, e ler o repositório privado skills-and-plugins, o que precisa de um acesso de leitura decidido pelo Rafael.
