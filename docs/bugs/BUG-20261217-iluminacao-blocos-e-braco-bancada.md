---
type: bug-report
date: 2026-12-17
status: resolvido
area: crafting-table
---

## Contexto e Sintomas

Ao usar a [[crafting-table-items.js|Mesa de Trabalho]] ao entardecer, à noite ou em cavernas:

1. Os mini-blocos e itens 3D sobre a grade `3×3` ficavam **quase totalmente pretos**, muito mais escuros do que o topo do bloco `CRAFTING_TABLE` logo abaixo.
2. Durante a animação do braço ([[crafting-table-arm.js]]), as faces de `playerModel.rightArm` exibiam tom quente/alaranjado forte e contraste destoante do crepúsculo/caverna, com salto visual na troca entre `handScene` e a cena principal.

## Causa Raiz

1. **Contaminação de 35% com o bloco sólido + dupla iluminação solar nos itens da bancada**:
   - `applyLight()` chamava `lightWorldObject(root, station.x + 0.5, station.y + 1.15, station.z + 0.5)`. Em `sampleRgbLightingAt` ([[world-lighting.js]]), `Math.floor(y - 0.5)` resultava em `by = station.y` com `ty = 0.65`, misturando **35% do interior sólido da bancada** (`sky = 0, block = 0`) na leitura do tampo.
   - Além disso, `lightWorldObject` multiplica `sky` por `daylightForObjects(worldSky.day)` (`0.18 + 0.82 * day`), e `setVoxelObjectLight` multiplica `diffuseColor.rgb` por `0.20 + 0.80 * sky`. Como os itens usam `MeshLambertMaterial` na cena — já escurecida por `hemiLight` e `sunLight` — a iluminação noturna sofria **dupla multiplicação** (`0.2936 × 0.22 ≈ 0.065` em linear contra `1.0 × 0.22 = 0.22` do topo da `CRAFTING_TABLE`).
   - `crafting-table-items.js` e `createArmItemPreview` clonavam diretamente materiais globais de terreno (`world.itemCutoutMaterial`, `world.water.material`, `world.material`), podendo carregar `onBeforeCompile` / `customProgramCacheKey` incompatíveis (`sandConnection`, `torchInfluence`, `lightHue`) e não somavam a contribuição da tocha segurada (`heldTorchLight`).
2. **Divergência entre `handScene` e `scene` no braço durante o gesto**:
   - `handScene` usa `handAmbient` (`0.38 + 0.37 * day`) + `DirectionalLight` branca fixa (`0.5`), enquanto na cena principal `playerModel.rightArm` sofria `hemiLight` menor (`0.22 + 0.58 * day`), `sunLight` laranja rasante do crepúsculo (`0xffb070`) e dupla multiplicação via `playerLighting.uniform` (`daylightForObjects(day)`).
   - A miniatura em `handTipAnchor` também clonava materiais de terreno sem entrar no pipeline unificado.

## Solução Aplicada

- **[[crafting-table-items.js]]**:
  - Criado `createCleanCraftingMaterial(THREE, source, { vertexColors, tag })`, que instancia um `MeshLambertMaterial` limpo copiando apenas propriedades seguras (`map`, `color`, `alphaTest`, `transparent`, `opacity`, `depthWrite`, `side`), sem jamais herdar `onBeforeCompile`/`customProgramCacheKey` do terreno (`sandConnection`, `torchInfluence`, `lightHue`, `aWindWeight`) e mantendo `vertexColors: false` em cubos (`buildCubeGeo`) e `true` em `sprite`/`tallGrass`.
  - Criado `sampleCraftingTableSurfaceLight(x, y, z, read, heldLight, out)`, que amostra 100% do voxel de ar imediatamente acima da bancada (`Math.floor(y) + 0.5` → `tableY + 1`), **sem** multiplicar `sky` por `daylightForObjects(day)`, preservando a curva RGB unificada e compondo `heldTorchWarmthAt` ([[world-particle-lighting.js]]) via *screen* (com ajuste proporcional de `hueStrength` quando a tocha se soma a cogumelos luminosos).
- **[[crafting-table-arm.js]]**:
  - Adicionados `createUnifiedArmLightingUniforms`, `updateUnifiedArmLightingUniforms` e `configureUnifiedArmLighting` reaproveitando `WARM_LIGHT_GLSL` ([[world-lighting-effects.js]]).
  - Durante o gesto ativo (quando `context.light` é fornecido), as malhas de `rightArm`, `elbow`, `chest-right-pivot` ativo e da miniatura em `handTipAnchor` usam cópias cacheadas de `MeshBasicMaterial` com a mesma equação `BRDF_Lambert` (`RECIPROCAL_PI`), piso `0.18 + 0.82 * skyVoxel`, emissivo `0.86 * armColored` (com `armPeak = max(armWarm)` para zero brilho residual em cavernas) e cor solar com saturação quente amortecida (`SUN_CHROMA_MIX = 0.40`).
  - O `isInsideHeldAnchor` protege descendentes de `playerHeldItem.anchor`. Ao terminar ou em `clear()`, todos os materiais originais são restaurados integralmente; zero alocação por quadro e zero alteração no IK ou escala `(1, 1, 1)`.
- **[[game.js]]**:
  - Adicionado `lightCraftingTableObject` reaproveitando `readParticleHeldLight()` (isolando `lightWorldObject` intacto para criaturas) e removido o import órfão `lightWorldObject`.
  - `createArmItemPreview` passou a usar `createCleanCraftingMaterial`.
  - `updateCraftingTableArm` alimenta `context.light` a cada quadro ativo com a mesma amostra `sampleCraftingTableSurfaceLight` + `hemiLight`/`sunLight` reais da cena.
- **Testes**: expandidos [[crafting-table-items.test.mjs]] e [[crafting-table-arm.test.mjs]] cobrindo materiais limpos sem `sandConnection`/`torchInfluence`, paridade noturna/crepuscular/caverna, luz RGB + tocha segurada, amortecimento do sol rasante e restauração completa dos materiais.

## Regra de Evolução para a IA

- Ao amostrar luz de voxel para objetos apoiados sobre a face superior de um bloco (`y + 1.0..1.15`), sempre centre no voxel de ar (`Math.floor(y) + 0.5`) para não contaminar a interpolação trilinear com o interior sólido do bloco abaixo.
- Nunca aplique `daylightForObjects(worldSky.day)` sobre materiais `MeshLambertMaterial` já iluminados pelas luzes reais da cena (`hemiLight`/`sunLight`).
- Nunca clone materiais de terreno (`world.material`, `world.itemCutoutMaterial`, `world.water.material`) com `.clone()` para geometrias de item sem limpar `onBeforeCompile`, `customProgramCacheKey` e `vertexColors`.
