---
type: melhoria
status: concluido
date: 2026-12-10
esfera: mundo
tags: [cogumelo, mao, primeira-pessoa, modelo-3d, iluminacao, point-light, shader, arte]
arquivos_principais:
  - "[[player-held-mushroom.js]]"
  - "[[game.js]]"
  - "[[world-point-lights.js]]"
  - "[[held-mushrooms.test]]"
---

# Cogumelos 3D na mão, com luz suave da própria cor

Branch `feat/cogumelos-3d-na-mao`. Segurar o cogumelo vermelho ou azul passa a
mostrar o **modelo 3D volumétrico** do mundo na mão — raiz, haste fibrosa,
lamelas e o chapéu em níveis, com as verrugas creme do vermelho e os poros ciano
do azul — no lugar do ícone extrudado numa placa chata. A luz suave da cor do
cogumelo, que já acompanhava o jogador, continua a mesma e ganhou testes.

## Contexto

Duas melhorias anteriores montam o terreno desta:

- [[MELHORIA-20261210-cogumelos-3d-textura]] criou a geometria e as texturas
  procedurais (`GLOW_MUSHROOM_SHAPES`, `mushroom-textures.js`);
- [[MELHORIA-20261209-cogumelos-luz-colorida-etapa-2]] e
  [[BUG-20261209-luz-cogumelos-render-e-mao-etapa-2]] deram aos dois cogumelos o
  espectro próprio e a entrada deles em `HELD_LIGHTS`.

Sobrava o item na mão: `itemRenderMode` o classifica como `sprite` (o ícone não
é um cubo de bloco), então `refreshHeldItem` o desenhava como o ícone 32×32
extrudado, igual a um graveto. Foi isso que mudou. A cadeia que o resto da mão já
usa — âncora no `grip` do braço, `playerLighting.syncHeld`, a `PointLight` única —
não precisou de nenhuma alteração.

### Diagnóstico que mudou o desenho

- **A luz já existia.** `HELD_LIGHTS` tem as duas entradas (candela 0,22 contra
  1,95 da tocha, alcance 4,5 contra 13,5), e `updateHeldPointLight` recolore a
  única `PointLight` da cena e a zera ao trocar de item. Não há "pool" de luzes:
  é uma só, e é isso que garante o teto. Esta tarefa **não a altera**; ela a trava
  com testes.
- **O `syncHeld` troca o material de cada malha da mão por uma cópia isolada**
  (`source.clone()` + `configureVoxelObjectLighting`), encadeando o
  `onBeforeCompile` do original. Por isso o material de cogumelo do mundo pôde ser
  reaproveitado: a cópia soma a luz do jogador ao brilho do chapéu, e o original —
  e os cogumelos instanciados no chão — não são tocados. O descarte ao trocar de
  slot (`clearHeld`) também já existia.
- **O punho cobre a haste.** A mão mede ~0,2 × 0,22 × 0,11 em volta da âncora. Com
  a palma no meio da haste, só o chapéu aparecia; o enquadramento teve de mudar
  (ver a pose abaixo).

## O que mudou

### `src/player/player-held-mushroom.js` (novo)

- `heldMushroomVariant(item)`: 0 (vermelho), 1 (azul) ou −1. Só os itens que
  plantam um cogumelo luminoso entram — inclusive o 150 legado, que replanta
  vermelho; nenhum outro item muda de caminho.
- `createHeldMushrooms(THREE, assets, atlas)` devolve `{ build, materials, dispose }`.
  `build(variante)` monta um `Group` novo com **uma** malha filha que usa a
  **mesma geometria** do mundo (`world.caveFeatureAssets.geometries.mushroom`, sem
  cópia) e um material por cor, criado uma vez. Nada é alocado por quadro: o
  balanço, o gesto de usar e a troca de slot vêm da âncora que o jogo já anima.
- **Auto-iluminação sutil:** o material é o do cogumelo do mundo
  (`createCaveFeatureMaterial`), então o chapéu leva o mesmo brilho próprio —
  espectro do bloco, ganho calibrado —, com `glow` reduzido por
  `HELD_MUSHROOM_GLOW = [0,7, 1,0]`. O azul bioluminescente fica no brilho do mundo;
  o vermelho em 70%, porque, pela conta, o brilho inteiro somado à luz da cena da
  mão leva o tom mais claro dele ao teto de 1,0 ao sol. A haste só reflete.
- **Pose** (`HELD_MUSHROOM_POSE`): escala 0,54, rotação YXZ `[0,3, 0,55, −0,34]`,
  palma no ponto `[0, −0,01, 0]` da âncora e **raiz** da haste na palma. O cogumelo
  é pego pela raiz: a coluna sobe livre acima do punho (0,14 de haste à vista) e o
  chapéu fica acima dela, inclinado para a direita e para frente, longe da mira.
  A pose foi escolhida olhando renderizações da cadeia real em 16:9, 4:3 e retrato,
  de dia e no escuro.
- O `Group` externo fica na **identidade** e a pose mora na malha filha. A
  terceira pessoa e a prévia do inventário clonam o item e zeram posição, rotação e
  escala dele; assim o clone sai igual nas três vistas, sem tocar em
  `player-held-item.js`.

### `src/core/game.js` (+20 / −1)

- `refreshHeldItem` ganhou um ramo, depois da tocha e antes do sprite genérico:
  `heldMesh = heldMushroomModels().build(variante)`. Ele não mexe na âncora (a
  rotação dela é do bloco/ferramenta);
- `heldMushroomModels()` cria os dois materiais na primeira chamada;
- o aquecimento de shaders passa os materiais da mão para
  `playerLighting.warmupMaterials`, então as cópias já existem e estão compiladas
  quando o jogador equipa o primeiro cogumelo — nada de engasgo.

### Luz

Sem mudança de código. `updateHeldTorchLight` lê `inventory.slots[selectedSlot]`
**e não** `heldId`, então a luz muda no mesmo quadro da troca de slot. Os números
travados nos testes: a luz do cogumelo dá no máximo 15% da irradiância da tocha a
1, 2 e 3 blocos, tem menos de 40% do alcance e menos da metade do alcance
perceptível.

## Arquivos afetados

| arquivo | mudança |
| --- | --- |
| `src/player/player-held-mushroom.js` | novo: variante, pose, materiais e `build` |
| `src/core/game.js` | ramo do cogumelo em `refreshHeldItem`, fábrica preguiçosa, aquecimento de shaders |
| `index.html` | hashes do importmap (`npm run stamp`) e o módulo novo |
| `tests/held-mushrooms.test.mjs` | novo: 14 testes |

Não foram tocados: `world-held-torch.js`, `player-sword-animation.js`,
`world-point-lights.js`, `world-game-settings.js`, `player-held-item.js`,
`player-lighting.js`, os ícones 16×16 e o material, a geometria e a luz dos
cogumelos colocados no chão. O `service-worker.js` também não mudou: ele lê a lista
de arquivos do importmap do `index.html` (ver o teste de PWA), então o módulo novo
entra pelo `npm run stamp`.

## Validação

- `npm run check`: 471 arquivos, importmap em dia;
- `npm test`: **1977/1977** (eram 1963), incluindo `held-torch`, `mushroom-lighting`
  e `mushroom-model` (o modelo e as texturas desta linha de trabalho — o pedido
  citava um `mushroom-visuals.test.mjs`, que não existe no repositório);
- `tests/held-mushrooms.test.mjs`, contra a cadeia real (modelo do jogador, braço
  de primeira pessoa, `playerLighting`, `PointLight`):
  - **malha**: geometria idêntica à do mundo, 3 famílias de brilho (haste, lamelas,
    chapéu), chapéu com 4 ou mais alturas, haste bem mais fina que o chapéu;
  - **pose**: a raiz fica na palma, ≥ 0,1 de haste acima do punho, o punho não cobre o
    chapéu, altura entre 0,3 e 0,5;
  - **mira**: folga mínima de 0,155 (NDC) em seis formatos de tela, no balanço da
    passada e no gesto de usar; profundidade dentro de −2…−0,3, longe dos planos de
    corte;
  - **acompanha a mão**: o balanço e o gesto o carregam como corpo rígido;
  - **paredes**: a mão é desenhada em cena própria com `renderer.clearDepth()` antes,
    então o item nunca é cortado pelo mundo;
  - **terceira pessoa e prévia**: o clone mantém a pose e compartilha geometria e
    material;
  - **iluminação do jogador**: cópia isolada do material, original intacto, devolvido
    ao trocar de item; o shader compõe o brilho do chapéu com a luz voxel;
  - **luz**: cor fiel ao espectro (vermelho-carmesim, azul-ciano), bem abaixo da tocha,
    e um ciclo de 14 passos (tocha, os dois cogumelos, vazio, bloco, espada, maçã,
    submerso) em que a luz apaga na hora, volta ao âmbar, e a cena nunca ganha nem
    perde uma luz;
  - **fiação**: ordem dos ramos de `refreshHeldItem`, aquecimento de shaders, módulo no
    importmap.
- Os testes foram **mutados** para provar que pegam defeito: uma pose com a haste
  enterrada no punho, uma escala que invade a mira e o mesmo brilho nas duas cores
  derrubaram os testes certos.

### Limites conhecidos

- No escuro total só o chapéu e as lamelas brilham: a haste não tem brilho próprio
  (é o contrato da geometria compartilhada com o mundo) e só reflete a luz que chega.
- O teste exige o chapéu inteiro na tela de 4:3 para cima (repouso e balanço da
  passada). Em telas mais estreitas (retrato) a mão fica mais para o centro e parte
  do chapéu pode sair pela borda; nelas só se exige a folga da mira e que o item
  fique à frente da câmera.
