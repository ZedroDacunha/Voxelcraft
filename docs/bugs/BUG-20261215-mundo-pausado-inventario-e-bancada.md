---
type: bug-report
date: 2026-12-15
status: resolvido
severity: alta
component:
  - "[[game.js]]"
  - "[[game-hud-input.js]]"
tags: [bug, inventario, bancada, bau, fornalha, simulacao, pausa, fisica]
---

# O mundo congelava ao abrir inventário, bancada, baú ou fornalha

## Contexto e Sintomas

Ao abrir o inventário com `E` ou interagir com uma `CRAFTING_TABLE`, um baú ou
uma fornalha, o pointer lock era liberado para permitir o uso do painel. O
jogador esperava que apenas os controles de movimento parassem, mas a simulação
visível também congelava: criaturas e drops ficavam imóveis, a sobrevivência
não avançava e a física do jogador não atualizava.

## Causa Raiz

`openInventory` chama `controls.unlock()`. Com isso, `playing()` passa a ser
falso. Em `animate()`, `worldRunning` considerava somente `playing()` e o chat
aberto. Como a física (`updatePhysics`) e a simulação ambiente usam esse estado,
a liberação do mouse pelo inventário pausava o mundo inteiro. A exceção de
`craftingAmbient` só cobria efeitos ambientais da bancada em single-player; não
cobria inventário comum, baús, fornalhas nem sessões online.

## Solução Aplicada

- `animate()` deriva `inventoryWorldActive` do estado do painel, excluindo menu
de pausa e tela de morte, e inclui esse estado em `worldRunning`. Assim a
física, criaturas, drops e sobrevivência continuam atualizando enquanto um
painel de inventário está aberto, sem reativar os inputs do jogador.
- O critério é compartilhado pelo inventário normal e pelos painéis de bancada,
baú e fornalha, pois todos usam `inventoryOpen`.
- Corrigida também `rainShelteredForThunder()`: a função de escopo de módulo
referenciava `worldRunning`, que só existe localmente em `animate()`. Agora ela
consulta diretamente o estado de jogo/inventário e não pode lançar
`ReferenceError` ao verificar um trovão.
- A guarda existente da física durante o sono foi preservada; a exceção
`craftingAmbient` deixou de ser necessária porque inventário aberto já mantém
`worldRunning` ativo para todos os tipos de sessão.

### Correção complementar: subsistemas que ainda consultavam o pointer lock

A revisão de ponta a ponta encontrou uma segunda trava, fora de `animate()`:
`updateGrassWind`, `updateWaterfall` e `updateCaveAmbience` em
`game-render-environment.js`, além do áudio ambiente em `sound-engine.js`, ainda
dependiam diretamente de `playing()`. Como a abertura de qualquer painel
libera o pointer lock, esses subsistemas continuavam congelados apesar de
`worldRunning` estar ativo. Agora recebem o estado explícito do loop
(`ambientWorldRunning`), que é igual a `worldRunning`. O loop também deixa de
avançar água, tochas, nuvens, relógio, clima e chuva quando pausa ou morte
prevalecem, mesmo se algum estado de input estiver transitório.

## Antes e Depois

| Situação | Antes | Depois |
| --- | --- | --- |
| Inventário aberto (incluindo bancada, baú e fornalha) | Física e ambiente congelados após soltar o mouse | Mundo continua; inputs do jogador permanecem bloqueados |
| Menu de pausa ou tela de morte | Pausado | Continua pausado |
| Chat aberto | Mundo continua | Sem alteração |
| Jogador dormindo | Física do jogador parada | Sem alteração |

## Confirmação da Solução

Teste de regressão `tests/inventory-world-running.test.mjs` verifica a regra do
estado do inventário, as exceções de pausa/morte, a ligação com o laço de física
e o escopo seguro da consulta de abrigo contra trovões.

Validação concluída: `npm run stamp`; `npm run check` (502/502 arquivos de
sintaxe, importmap em dia); `npm test` (2191 testes aprovados, 0 falhas); e
`git diff --check` sem erros.

## Regra de Evolução para a IA

Soltar o pointer lock para exibir uma interface não deve, por si só, pausar a
simulação. Ao alterar a condição de `worldRunning`, preservar os bloqueios de
input e as exceções explícitas de pausa, morte e sono; cobrir cada modo de
inventário com um teste de regressão.

## Causa Raiz Definitiva (revisão após a 3ª tentativa)

`animate()` lançava `ReferenceError: station is not defined` **a cada quadro**
com qualquer painel aberto (inventário, bancada, baú, fornalha). O bloco
`if (inventoryOpen && station && station.type === 'furnace')` do loop usa
`station`, mas o `game.js` nunca o importou de `game-state.js` (o código veio da
refatoração `ebcce33`). O defeito ficou **latente**: com o painel aberto o
pointer lock é solto, `worldRunning` era falso e o bloco nunca executava. A
correção #335 tornou `worldRunning` verdadeiro com painel aberto e passou a
executá-lo. A exceção sai **antes de `renderer.render()`**: a física, os drops e
o relógio ainda avançavam, mas nenhum quadro era desenhado, então a tela
congelava, e tudo que `updateCraftingTableItems` pusera na cena nunca chegava à
tela.

### Por que os testes não pegaram

Os testes anteriores conferiam **texto** de `game.js` por regex e nunca
executavam `animate()` nem verificavam bindings; por isso ficaram verdes
(`2191 testes, 0 falhas`) com o jogo quebrado. A cobertura de geometria do display
também estava certa, mas só prova o que a cena contém, não o que chega à tela.

### Correção definitiva

- `game.js` importa `station` de `game-state.js` com alias (`station as panelStation`),
  para não colidir com os `const station` locais do mesmo arquivo (o teste
  `game-core-modularity` trata essa colisão como escrita em binding importado).
- `selectedItemText` passou para `game-hud-input.js` (seu único consumidor).
- `updateCraftingTableItems` ganhou uma guarda (`try/catch` + log único): o
  display 3D é cosmético e roda **antes** do render; se falhar, ele se desliga e o
  quadro continua. Nunca mais pode congelar o mundo.
- `service-worker.js`: `CACHE_VERSION` v78 → v79 (a casca já listava
  `src/player/crafting-table-items.js`; o importmap carimbado troca o hash dos
  módulos alterados).

### Evidência

Reproduzido e verificado em navegador real (Chromium headless com WebGL2 via
SwiftShader, jogo servido por `tools/serve.mjs`, entrada real por teclado):

| Situação (janela de ~0,6 s) | Antes | Depois |
| --- | --- | --- |
| Inventário `E` aberto | 0 quadros renderizados, 37 exceções | dezenas de quadros, 0 exceções, jogador e drop caem, relógio avança |
| Bancada 3×3 / fornalha | idem | mundo vivo, 0 exceções |
| Menu de pausa | parado | continua parado (esperado) |
| Tela de morte | parada | continua parada (esperado) |

Uma análise estática `no-undef` (ESLint, só em ambiente de desenvolvimento) nos
módulos do núcleo achou exatamente dois identificadores sem binding: `station`
(`game.js`) e `selectedItemText` (`game-hud-input.js`, painel F3 de depuração:
mesma falha a cada quadro com F3 ligado).

### Validação

`npm run stamp`, `npm run check` e `npm test` (@@TESTS@@) em Node 22, a versão do
CI. Em Node 20 três testes falham por `navigator is not defined` (o global só
existe a partir do Node 21): é limitação do ambiente local, não do jogo.

### Testes adicionados

- `tests/inventory-world-running.test.mjs`: todo identificador de estado de painel
  usado em `animate()` precisa estar importado/declarado em `game.js` (**reprova
  se o import de `station` for removido**, verificado); `selectedItemText` existe;
  o display está protegido e roda antes do render; matriz de `worldRunning` /
  `ambientWorldRunning` para inventário 2×2, bancada, baú e fornalha (single e
  online) — verdadeiro aberto, falso em pausa e morte.
- `tests/crafting-table-items.test.mjs`: ciclo abrir → bloco e sprite em slots
  distintos → malhas `visible`, `frustumCulled === false`, `children.length > 0`,
  `y > tableY + 1.0` → fechar limpa e remove da cena.

## Regra de Prevenção (definitiva)

1. **Nada que seja só cosmético pode ficar no caminho do `renderer.render()`
   sem proteção.** Exceção no topo de `animate()` = tela congelada, mesmo com a
   simulação rodando.
2. **Ao ampliar a condição de `worldRunning`, execute os blocos que ela passa a
   liberar**: código latente atrás de uma guarda antiga é dívida escondida.
3. **Teste de texto não prova que o loop roda.** Para mudança em `animate()`,
   confira bindings (`no-undef`) e, quando possível, rode o jogo num navegador e
   conte quadros e exceções com o painel aberto.
