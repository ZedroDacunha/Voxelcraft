---
type: bug-report
date: 2026-12-15
status: resolvido
severity: alta
component:
  - "[[game-hud-input.js]]"
  - "[[game.js]]"
  - "[[crafting-table-items.js]]"
  - "[[crafting-camera.js]]"
  - "[[crafting-table-items.test]]"
  - "[[crafting-camera.test]]"
tags: [bug, bancada, itens-3d, three-js, vertex-colors, enquadramento, olhar, inventario, frustum-culling]
---

# Itens 3D da bancada não apareciam sobre o tampo com a janela compacta aberta

## Contexto e Sintomas

Depois de [[MELHORIA-20261215-bancada-sem-camera-de-ombro]] e
[[MELHORIA-20261215-itens-3d-mesa-de-trabalho]] (Parte 2, PR #332), abrir a
`CRAFTING_TABLE` no mundo ligava o painel compacto e o gancho da grade, e os
nove quadrantes da grade 3×3 deveriam aparecer como blocos/itens 3D sobre o
tampo do bloco. Na prática, ao abrir a bancada:

- o tampo continuava **vazio** — nenhum cubo ou sprite aparecia sobre a mesa;
- folhas (`LEAVES`, `render: 'cutout'`) e qualquer bloco da família `cutout`
  que chegasse ao tampo saíam **pretos ou invisíveis**, mesmo aparecendo no
  chão do mundo e na mão;
- itens colocados na grade não surgiam nem com a bancada já aberta desde antes
  do display nascer (mundo montado com o painel aberto);
- nada do que aparecesse no tampo ficava enquadrado: o jogador continuava
  olhando para a frente, e a grade 3×3 caía fora do quadro (ou à direita, atrás
  do painel compacto).

## Causa Raiz

Três defeitos independentes, cada um suficiente para esconder os itens:

### A — Enquadramento do olhar ao abrir a bancada

`openCraftingTablePanel` e `closeCraftingTablePanel`
([[game-hud-input.js]]) só ligavam as classes do painel compacto — nada
orientava o olhar para o tampo. A vista de 1ª pessoa continuava na direção em
que o jogador apertou `E`/clique, e a bancada ficava fora do centro (ou atrás
do painel à direita). Com o pitch raso de quem olhava o horizonte, a grade 3×3
nem entrava no quadro. Também faltava o caminho de volta: fechar a bancada não
devolvia o olhar de origem.

### B — `vertexColors: true` em material clonado sem atributo `color`

`world.itemCutoutMaterial` e `world.water.material` vêm do terreno com
`vertexColors: true`, porque o chunk pinta luz por vértice. O display da
bancada (`crafting-table-items.js`) clonava esses materiais com
`source.clone()` **sem desligar `vertexColors`**, mas as geometrias de cubo
(`buildCubeGeo`) só geram `position/normal/uv` — **não há atributo `color`**.
Com `vertexColors: true` e sem `color`, o Three/WebGL lê o atributo ausente
como `(0,0,0)` e multiplica o albedo por zero: folhas, vidro e líquidos
saíam pretos/invisíveis. As malhas dos mini-itens também herdavam o culling
por esfera do frustum, que descarta o item em ângulos rasantes dentro do grupo
pequeno do tampo.

### C — Sem sincronização imediata na inicialização

`initCraftingTableItems` ([[game.js]]) registrava
`setCraftingGridChangeHandler(handleCraftingGridChange)` e voltava. Se a
bancada **já estivesse aberta** quando o display nasceu (ex.: mundo montado
com o painel aberto, ou re-init no meio da sessão), nada chamava
`setStation`/`syncSlots`: o display só acordava na próxima mudança da grade.

## Solução Aplicada

### A — Enquadramento suave do olhar ([[game-hud-input.js]] + [[game.js]])

- `focusCraftingTableLook(tableStation)` é chamada em `openCraftingTablePanel`:
  guarda `savedCraftingLook = { yaw: look.yaw, pitch: look.pitch }` e inicia um
  tween de ~150 ms (`CRAFTING_LOOK_DURATION = 0.15`, ease-out cúbico) que gira
  **só `look.yaw`/`look.pitch`** até mirar o centro do tampo
  `(tableX+0.5, tableY+1.0, tableZ+0.5)`.
- `craftingLookTargetFor(table)` usa a convenção do Three (Euler YXZ):
  frente `(-sin yaw, sin pitch, -cos yaw)`, logo `yaw = atan2(-dx, -dz)` e
  `pitch = atan2(dy, distância horizontal)`. O pitch é preso a
  `[-MAX_PITCH, -0.48]`: nunca mais raso que `CRAFTING_LOOK_MIN_DOWN`
  (~27,5° para baixo), para a grade 3×3 ficar enquadrada à esquerda/centro da
  janela compacta.
- `restoreCraftingTableLook()` roda em `closeCraftingTablePanel()` (só quando
  uma bancada estava aberta) e devolve `savedCraftingLook` no mesmo tween de
  ~150 ms.
- `updateCraftingTableLook(dt)` avança o tween a cada quadro, chamado em
  `animate()` ([[game.js]]) junto de `updateCraftingTableItems(dt)`. Se morte,
  sono ou pausa assumirem a tela, `cancelCraftingTableLook()` devolve o olhar
  de casa na hora, sem animar. **`camera.position` nunca é tocada** — só
  `look` + `applyLook()`.
- `die()` limpa o enquadramento antes de qualquer transição (a morte assume o
  olhar).

### B — Materiais e malhas do tampo ([[crafting-table-items.js]])

- `cloneMaterial(key)` agora força
  `clone.vertexColors = VERTEX_COLOR_MATERIALS.has(key)` (só `sprite` e
  `tallGrass` mantêm a cor por vértice, porque `buildSpriteGeo` e
  `createTallGrassGeometry` **têm** atributo `color`; `solid`, `cutout` e
  `liquid` desligam) e marca `clone.needsUpdate = true` para recompilar o
  programa sem `USE_COLOR`. O fallback sem material de origem também passou a
  nascer com `vertexColors: false` (corrigido pelo mesmo ponto).
- Em `rebuildSlot`, cada `THREE.Mesh` do mini-item recebe
  `mesh.frustumCulled = false`: o item vive dentro do grupo pequeno do tampo e
  não pode ser descartado por culling em ângulos rasantes.

### C — Sincronização imediata ([[game.js]] + [[crafting-table-items.js]])

- `initCraftingTableItems()` verifica logo após registrar o handler: se
  `isCraftingTableOpen() && inventoryOpen` e a estação ativa ainda é
  `CRAFTING_TABLE` no mundo, chama
  `craftingTableItems.setStation(activeStation, { playerX: player.pos.x, playerZ: player.pos.z })`
  e `craftingTableItems.syncSlots(craftInv.slots, { animate: false })`.
- `syncSlots(slots, { animate = true } = {})` ganhou a opção `animate`; com
  `animate: false`, `rebuildSlot` monta o quadrante já em escala 1.0 e sem
  pop-in pendente (o item aparece no primeiro quadro em vez de crescer depois).
- Revisão complementar: `handleCraftingGridChange()` e
  `updateCraftingTableItems()` agora tentam inicializar o display caso o evento
  de abertura preceda a inicialização habitual; assim, o primeiro `open` não se
  perde. A estação fica registrada pelas coordenadas e `setStation()` só é
  chamado quando `(x, y, z)` muda — o giro cardinal e o progresso do pop-in não
  são reiniciados por chamadas redundantes a cada quadro.

### Antes e Depois

| Aspecto | Antes | Depois |
| --- | --- | --- |
| Abrir a bancada | olhar parado na direção em que o jogador estava; tampo fora do quadro | tween ~150 ms mira o centro do tampo, `pitch <= -0.48`, `camera.position` intacta |
| Fechar a bancada | olhar ficava no tampo | volta suave ao `savedCraftingLook` (~150 ms) |
| Material `cutout` do tampo | `vertexColors: true` sem atributo `color` → cor × 0 (preto/invisível) | `vertexColors` desligado + `needsUpdate` para a família cubo; `sprite`/`tallGrass` mantêm |
| Malhas do tampo | culling por frustum herdado | `frustumCulled = false` |
| Bancada já aberta no init | esperava a próxima mudança da grade | `setStation` + `syncSlots(..., { animate: false })` na hora |

## Confirmação da Solução

- `tests/crafting-table-items.test.mjs` (12 testes): novo teste garante que os
  clones `solid`/`cutout`/`liquid` ficam com `vertexColors === false`, o
  `sprite` (com atributo `color`) mantém `true`, o material global fica
  intocado, `clone.version` sobe (`needsUpdate`), toda malha do tampo tem
  `frustumCulled === false`, e `syncSlots(..., { animate: false })` nasce em
  escala 1.0 sem pop-in (com o caminho padrão ainda animando 0.35 → 1.0).
- `tests/crafting-camera.test.mjs` (5 testes): contrato de integração atualizado
  (abrir chama `focusCraftingTableLook`, fechar chama `restoreCraftingTableLook`,
  o bloco de enquadramento nunca toca `camera`); harness dinâmico comprova que,
  ao abrir, o olhar só muda quando `updateCraftingTableLook` avança o tween, que
  o alvo é o centro do tampo (`yaw = 0`, `pitch = -0.48` no caso testado), que
  `camera.position` continua nos olhos e que fechar restaura `yaw`/`pitch` de
  casa.
- `npm run check`: sintaxe 501/501 arquivos ok; importmap em dia.
- `npm test`: 2189 testes, 0 falhas.
- [[service-worker.js]]: `CACHE_VERSION` sobe para `v76` (mudança na casca).

Validação da revisão complementar: `npm run stamp`; `npm run check` (502/502
arquivos de sintaxe); `npm test` (2191 testes, 0 falhas); `git diff --check`.

Validação manual visual recomendada (não executada neste ambiente): abrir a
bancada olhando o horizonte e ver o tampo centralizado com o tween; colocar
folhas (cutout) na grade e confirmar a cor verde; fechar e ver o olhar voltar
ao ponto de origem.

## Regra de Evolução para a IA

1. **Material clonado do terreno não se importa como veio.** `itemCutoutMaterial`
   e a água têm `vertexColors: true` por causa da luz por vértice do chunk;
   qualquer geometria de cubo (sem `color`) precisa clonar com
   `vertexColors = false` + `needsUpdate = true`. Só famílias com atributo
   `color` próprio (`sprite`, `tallGrass`) mantêm a flag.
2. **`camera.position` não se move para enquadrar a bancada.** O enquadramento
   é só `look.yaw`/`look.pitch` (+ `applyLook()`); a posição continua nos olhos
   na 1ª pessoa.
3. **Convenção do olhar no Three (YXZ): frente = `(-sin yaw, sin pitch, -cos yaw)`.**
   Mirar um ponto pede `yaw = atan2(-dx, -dz)` e `pitch = atan2(dy, horizontal)`;
   conferir com o quaternion real (`Euler(pitch, yaw, 0, 'YXZ')`).
4. **O pitch da bancada tem piso para baixo.** `pitch <= -0.48` rad (~27,5°)
   garante a grade 3×3 dentro do quadro; o teto continua `MAX_PITCH`.
5. **Init tem que sincronizar na hora.** Se o painel já está aberto quando o
   display nasce, `setStation` + `syncSlots(..., { animate: false })` no fim da
   init, sem esperar o próximo evento da grade.
6. **Mini-item do tampo não confia no culling.** `frustumCulled = false` nas
   malhas dos quadrantes: o grupo é pequeno e o item não pode sumir em ângulo
   rasante.
7. **Fechamento de painel alheio não mexe no olhar.** `closeCraftingTablePanel`
   só restaura `savedCraftingLook` quando havia de fato uma bancada aberta
   (`wasOpen`).

## Causa Raiz Definitiva (revisão após a 3ª tentativa)

Os itens 3D **e** o mundo congelado tinham **a mesma causa**:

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

As correções anteriores deste relatório (`vertexColors`, `frustumCulled`,
`syncSlots({ animate: false })`, enquadramento do olhar) estavam corretas, mas
**invisíveis**: o display montava a cena no topo do quadro e o quadro morria antes
do render.

### Evidência visual e geométrica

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

Com o `station` corrigido, num campo aberto, a bancada com a grade preenchida
mostra no tampo cubos de pedra e terra, **folhas verdes** (`cutout`, não pretas) e
os sprites deitados. Também medimos a projeção dos 9 quadrantes na tela: nos
tamanhos 1920×1080, 1280×720, 900×560, 800×400 e 400×800 os nove ficam dentro da
tela e **nenhum** fica coberto pelo painel compacto (hipótese de sobreposição do
painel investigada e descartada).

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

1. **Não diagnostique "não aparece" só pela cena.** Cena correta + tela vazia =
   confira se o quadro é desenhado (contador de `renderer.info.render.frame` e
   exceções por quadro) antes de mexer em material, culling ou câmera.
2. **O display da bancada é cosmético e roda antes do render: sempre protegido.**
3. **Ao validar visualmente, use campo aberto**: no ponto de spawn há copas de
   árvore e o jogador pode estar abaixo do tampo, o que simula um falso defeito.
