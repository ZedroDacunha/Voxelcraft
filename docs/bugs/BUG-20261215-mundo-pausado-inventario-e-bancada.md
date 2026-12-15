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
