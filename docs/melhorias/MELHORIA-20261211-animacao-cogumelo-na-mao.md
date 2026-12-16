---
type: melhoria
date: 2026-12-11
status: concluido
tags: [cogumelo, animacao, primeira-pessoa, walk-bob, swing, nado, three-js]
arquivos_principais:
  - "[[player-held-mushroom.js]]"
  - "[[game.js]]"
  - "[[held-mushrooms.test]]"
---

# Calibração da animação dos cogumelos na mão

## Contexto

A maçã e a tocha já usam um único pipeline de animação em primeira pessoa:
`updateHand` avança `handAnim`, lê `gaitPose`, aplica o fator `ba` da opção
**Balanço da câmera**, move `handPivot` e calcula `swing`/`dip` com
`world-hand-animation.js`. A passada, a corrida e o nado usam a mesma fase de
`world-gait.js`; colocar um bloco dispara `startPunch(handAnim)`.

A hierarquia do cogumelo já tinha sido separada em nó dinâmico e nó de postura em
[[BUG-20261211-posicionamento-cogumelo-na-mao]]. A investigação desta melhoria
confirmou que ele também já recebia o mesmo `heldAnchor` e o mesmo `handPivot`
da maçã e da tocha. Criar um relógio, uma fase de passada ou um arco de swing
próprio teria produzido justamente a divergência que o pedido quer eliminar.

## O que mudou

- `createHeldMushrooms` ganhou `mount(anchor, variant)`. A fábrica agora monta o
  `heldMushroom` diretamente no `heldAnchor`, o mesmo pivô usado pelos demais
  itens 3D. `build` continua disponível para a terceira pessoa e para a prévia.
- `refreshHeldItem` usa esse `mount` para os dois cogumelos e para o alias
  legado. Nenhum ramo de animação novo foi adicionado a `updateHand`.
- O nó `mushroomGrip` continua sendo o único lugar com posição, rotação e escala
  fixas de enquadramento. O pai animado pode se mover sem apagar ou deformar a
  pega no caule.
- A opção **Balanço da câmera** continua afetando somente `ba`: nado, `dip` e
  `swing` continuam ativos quando ela está desligada.
- Não há `update(dt)` no módulo do cogumelo, nem `Vector3`, `Euler` ou
  `Quaternion` criados por quadro. A montagem acontece apenas ao equipar/trocar
  de slot.

Não foram alterados a maçã, a tocha, a espada, a cama, a carne, os cogumelos do
mundo ou a calibração de luz.

## Arquivos afetados

| arquivo | mudança |
| --- | --- |
| `src/player/player-held-mushroom.js` | API `mount`, mantendo a hierarquia `heldMushroom → mushroomGrip → mushroomModel` |
| `src/core/game.js` | `refreshHeldItem` monta o cogumelo no `heldAnchor` compartilhado |
| `tests/held-mushrooms.test.mjs` | comparação direta com maçã/tocha, cobertura de `gait`, `swing`, nado e `cameraBob` |
| `index.html` | hashes do importmap (`npm run stamp`) |
| `docs/melhorias/MELHORIA-20261211-animacao-cogumelo-na-mao.md` | este registro |

## Validação

### Comparação de animação

O novo teste monta cogumelo, maçã e tocha no mesmo `heldAnchor` e aplica a fase
real de `world-gait` para caminhada, corrida e nado. Para cada item verifica:

- o mesmo pai animado;
- a transformação local preservada;
- `matrixWorld = matrixWorldDoPai × matrixLocal`, em vez de comparar deltas de
  posição de objetos com offsets diferentes;
- posição, rotação e escala internas do cogumelo inalteradas.

O teste de `swing` usa `createHandAnimation`, `startPunch`,
`advanceHandAnimation` e `handSwingAmount`. O arco atinge amplitude maior que
0,9, retorna a zero e preserva o offset de pega. Outro teste confirma que
`cameraBob = off` zera somente a componente da passada e que o fluxo real de
colocação chama `startPunch(handAnim)`.

### Renderer real

Em Chromium/SwiftShader, com o `updateHand` real:

- vermelho e azul estão com `root.parent === heldAnchor`;
- `handPivot` se move ao disparar o swing (`punch = 0,857` na amostra);
- `mushroomGrip.position` permanece inalterado;
- nenhum programa de shader apresenta diagnóstico de erro.

### Suíte integral

- `npm run stamp`: hashes atualizados;
- `npm run check`: 471 arquivos verificados e importmap em dia;
- `npm test`: **1981/1981** aprovados;
- `held-torch.test.mjs`, `mushroom-lighting.test.mjs`,
  `mushroom-model.test.mjs`, `cache-versioning.test.mjs` e
  `hygiene.test.mjs` permanecem verdes. O arquivo
  `mushroom-visuals.test.mjs`, citado no pedido, não existe no repositório; o
  equivalente é `mushroom-model.test.mjs`.
