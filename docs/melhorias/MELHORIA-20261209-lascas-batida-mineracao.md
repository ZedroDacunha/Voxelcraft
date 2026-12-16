---
data: 2026-12-09
status: implementado
tipo: gráficos e arte
esfera: mundo
arquivos_principais:
  - world-break-particles.js
  - src/core/game.js
  - src/world/world-block-crack.js
  - tests/mining-hit-chips.test.mjs
tags: [mineracao, particulas, feedback-tatil, arte, iluminacao, performance]
---

# Lascas a cada batida da mineração

9 de dezembro de 2026 · Cada golpe do braço agora arranca **farelo do bloco
mirado**: 3 a 6 lascas miúdas nascem exatamente no ponto em que a ferramenta
tocou a face, voam num cone curto para fora dela e somem em menos de um terço de
segundo — com a cor da paleta daquele tile e a luz do voxel vizinho. A leitura é
tátil ("a picareta mordeu"), não decorativa: nada de chuva de partículas enquanto
o botão fica segurado. O pedido original vivia em `feat/lascas-batida-mineracao`;
esta sessão trabalha na branch fixa `arena/a0130f3c-voxelcraft`, então o nome
pedido fica registrado aqui, no commit e no corpo do PR.

## Contexto

Antes desta melhoria o golpe só tinha duas respostas: o som de batida
(`playMiningHits`) e o pulso do decalque de rachadura
([[MELHORIA-20261209-animacao-rachaduras-quebra]]). Havia lascas, sim, mas elas
pertenciam ao decalque: `createBlockCrack` recebia um `spawnChips` e soltava 2–3
fragmentos pelo caminho genérico `spawn(x, y, z, type, { origin, direction, … })`
de `world-break-particles.js`, com `chipOffset`/`chipSpread`/`chipSpeed` próprios
em `CRACK_TUNING`. Três problemas:

1. **Origem errada.** O farelo nascia no centro do voxel (`x + 0.5`, espalhado
   pelos octantes), não no contato do raycast — lasca saía de dentro do bloco,
   do lado oposto da face atingida.
2. **Cor genérica.** Um material por tipo de bloco (`getBlockColor`), sem
   diferença entre topo/lateral/base: o topo da grama lascava marrom de terra, o
   minério de diamante lascava cinza de pedra.
3. **Luz ignorada.** Lasca de `MeshLambertMaterial` dependia das luzes da cena e
   não da luz real do voxel mirado — no breu da caverna ela sumia, sob a tocha
   não esquentava junto do decalque.

E havia um risco de arquitetura: com o decalque emitindo e o jogo podendo emitir,
o mesmo golpe lascava duas vezes. O [[GUIA-DE-ARTE]] (§13 PRNG com seed, §16 a
régua das rachaduras) e a opção **Gráficos → Efeitos → Partículas**
(`GAME_SETTINGS.particles`, `world-game-settings.js`) completam as restrições:
nada de sorteio sem controle e nada de lasca com partículas desligadas.

## O que mudou

**Um só dono para o evento de batida (`src/core/game.js`).** `emitMiningChips(strikes)`
é chamado em `updateHand` na mesma linha de fase em que saem o som e o pulso:

```js
const strikes = countStrikes(phaseBefore, handAnim.phase);
playMiningHits(strikes);
if (strikes > 0) blockCrack?.strike(strikes);
emitMiningChips(strikes);
```

`countStrikes` (`world-hand-animation.js`) só devolve `> 0` no instante discreto
em que a fase do braço cruza o impacto — segurar o botão não emite nada por
quadro. A função ainda se protege de dois casos: `strikes <= 0` e
`mining.progress <= 0`, que é o quadro em que o bloco **caiu**: ali quem fala é a
explosão de quebra, e não nascem lascas duplicadas no mesmo frame.

Para achar o contato exato, `updateTarget` passou a guardar a direção de mira do
último quadro em `miningAimDir` (nos dois modos: `touchAim.dir` no toque,
`tmpDir` do `getWorldDirection` no mouse). Com ela e o `dist` do raycast,
`chipPoint = camera.position + miningAimDir * hit.dist` cai sobre a face — o
mesmo ponto que o decalque e a seleção usam. A ferramenta vem de
`inventory.slots[selectedSlot]` → `ITEMS[id].tool`, e `toolMatch` só é verdade
quando `tool.type === BLOCKS[type].tool` **e** `canHarvest` (`world-tool-rules.js`)
concorda: picareta na pedra lasca mais vivo, mão limpa na pedra lasca menos.

**O decalque deixou de emitir (`src/world/world-block-crack.js`).** `strike()`
voltou a ser só pulso de opacidade e micro-escala. Saíram `spawnChips`,
`chipOrigin`/`chipDirection`, o contador `strikes` e as chaves `chipCount`,
`chipOffset`, `chipSpread`, `chipSpeed` de `CRACK_TUNING`. O módulo continua
exportando `crackShadeInto`, que agora também é a fórmula de luz das lascas —
rachadura, farelo e blocos em queda escurecem e esquentam do mesmo jeito.

**Caminho próprio no pool (`world-break-particles.js`).**

- `HIT_CHIP_TUNING` (congelado, fonte de verdade dos testes): `count` 3–6,
  `scale` 0,35–0,55 do estilhaço de quebra, `life` 0,18–0,32 s, `offset` 0,03–0,05
  na normal, `energyTool` 1,25 / `energyBare` 0,9, `coneSpread` 0,85, `lift` 0,4,
  `lightSteps` 6.
- `planHitChips({ strikes, toolMatch })` → `{ count, energy }`: determinístico e
  testável; o `+1` sorteado fica em `spawnHitChips`, limitado a `countMax` e ao
  espaço livre do pool (`maxParticles`, 150).
- `spawnHitChips({ point, nx, ny, nz, type, strikes, toolMatch, light })`:
  normaliza a normal, sorteia o offset **na** normal (0,03–0,05) e projeta o
  jitter tangencial de 0,12 **fora** do eixo da face — a lasca nunca nasce presa
  no voxel nem afastada dele; velocidade `(1,5 + rnd·1,1) · energy` ao longo da
  normal, mais espalhamento de cone `±coneSpread·speed/2` e o `lift`; rotação e
  `spin` aleatórios; `canBounce: false` (farelo não quica, some).
- `chipPaletteFor(type, faceKind)`: médias 16×16 dos quatro quadrantes do tile
  **daquela face** (`tileForBlockFace` com `DEFAULT_BLOCK_FACING`, pixels lidos
  por `createTilePixelSource` de `src/textures/block-textures.js`), deduplicadas e
  cacheadas por `type|faceKind` — assadas uma vez. Topo da grama sai verde
  (`g > r`, `g > b`), lateral sai terra/verde-oliva, minério de diamante sai com
  o ciano do veio, madeira com o tom da tábua.
- `quantizeLight` + `chipMaterial`: a luz (`skyLight`/`blockLight` normalizados
  do voxel vizinho à face, com `daylightForObjects` no céu) entra em 7 passos e
  vira chave de cache `type|face|colorIndex|skyQ|blockQ`, multiplicando a paleta
  via `crackShadeInto`. Resultado: breu = lasca sombreada mas existente, tocha =
  lasca quente (`r > g > b`), e **nenhum material novo por lasca** no regime
  estacionário.
- `spawn(...)` perdeu os parâmetros `origin`/`direction` (eram só do caminho do
  decalque); a quebra e o golpe em bicho continuam exatamente como eram.
- O laço de render (`update`/`moveFragment`) não ganhou uma linha de alocação:
  mesmas `Vector3` por partícula criadas no nascimento, mesma `BoxGeometry`
  única, nenhum `Matrix4` novo. `chipMaterialCount` é exposto para os testes
  travarem o cache.

**Opção Partículas.** `spawnHitChips` começa com `if (!enabled()) return 0`, e o
`enabled` do sistema já é `() => GAME_SETTINGS.particles !== 'off'`. Desligar em
Gráficos → Efeitos corta as lascas na hora, sem tocar no som nem na rachadura.

## Arquivos afetados

- `world-break-particles.js` — `HIT_CHIP_TUNING`, `planHitChips`, `chipPaletteFor`,
  `spawnHitChips`, `quantizeLight`, cache `chipMaterials`/`chipPalettes`,
  `chipMaterialCount`; `spawn` sem `origin`/`direction`;
- `src/core/game.js` — `emitMiningChips`, `chipPoint`, `chipLight`, `miningAimDir`
  (copiada nos dois ramos de `updateTarget`), `createCrackAssets` sem `spawnChips`,
  import de `CRACK_TUNING` removido;
- `src/world/world-block-crack.js` — `strike()` só pulsa; removidos `spawnChips`,
  vetores de origem/direção, `strikes` e o tuning `chip*`;
- `tests/mining-hit-chips.test.mjs` — novo: 6 testes do contrato inteiro;
- `tests/block-break-cracks.test.mjs` — `montar()` sem `spawnChips`; o teste de
  lascas do decalque virou "o golpe só pulsa: as lascas da batida têm dono único
  fora do decalque" (16 testes, todos verdes);
- `index.html` — carimbos do importmap (`npm run stamp`, hashes de
  `world-break-particles.js`, `src/world/world-block-crack.js` e `src/core/game.js`).

Nenhum módulo de runtime novo, então `MINIMUM_SHELL` e `CACHE_VERSION` (`v64`) de
`service-worker.js` ficam como estão — os três arquivos alterados já estavam
listados.

## Validação

- `npm run check`: **462/462** arquivos (sintaxe + importmap/carimbos em dia);
- `npm test`: **1835/1835** (baseline 1829 + os 6 novos);
- `tests/mining-hit-chips.test.mjs`, os 6:
  1. *cadência* — 600 quadros de `advanceHandAnimation` + `countStrikes`: 25–32
     emissões (o ciclo π/9 s dá ~29), **gap ≥ 15 quadros** entre duas emissões
     (prova de que não é por quadro), plano sempre dentro de 3–6, e picareta na
     pedra com mais lascas e mais energia que a mão limpa;
  2. *origem e escala* — 3 a 6 lascas, escala 0,35–0,55, distância à face entre
     0,03 e 0,05 **na normal**, jitter tangencial ≤ 0,11, e a maior lasca menor
     que o menor estilhaço da quebra completa;
  3. *física* — cone curto para fora da normal (+X) no primeiro passo, gravidade
     puxando, e cena vazia depois de 340 ms;
  4. *opção Partículas* — `enabled()` falso ⇒ 0 lascas e cena limpa; religou,
     voltou a emitir;
  5. *luz e pool* — luminância no breu < 35 % da do sol (e > 0), tocha esquenta
     (`r > g > b`), cache de materiais fecha no tamanho da paleta, não cresce com
     a mesma luz, não cresce no `update`, geometria única do pool, e luz nova
     entra como chave nova;
  6. *paleta fiel* — topo da grama verde e diferente da lateral e do topo da
     terra, e lasca de minério de diamante carregando o ciano do veio;
- `tests/block-sounds.test.mjs` e `tests/touch-controls.test.mjs` casam trechos
  literais de `game.js` por regex: a forma das linhas `const strikes = …` /
  `playMiningHits(strikes);` / `if (strikes > 0) blockCrack?.strike(strikes);` e
  `camera.getWorldDirection(tmpDir);` / `currentHit = raycastVoxels(…)` foi
  preservada (a chamada de lascas vem depois; a cópia de `miningAimDir` vem
  depois do raycast, que só lê o vetor) — os dois seguem verdes sem afrouxar
  nenhuma asserção.

Relacionados: [[MELHORIA-20261209-animacao-rachaduras-quebra]] (o decalque que
cresce na mesma face e empresta a fórmula de luz),
[[BUG-20261209-corte-bordas-rachaduras]] (o corte guilhotinado das bordas),
[[GUIA-DE-ARTE]] §13 e §16.
