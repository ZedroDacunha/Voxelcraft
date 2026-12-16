---
data: 2026-12-04
status: implementado
tipo: melhoria visual, sonora e de jogabilidade
esfera: blocos e mundo
arquivos_principais:
  - src/textures/block-textures.js
  - world-textures.js
  - world-catalog.js
  - world-block-materials.js
  - world-audio.js
  - world-terrain.js
  - tools/cascalho-textura-preview.html
  - tests/gravel-block.test.mjs
---

# Bloco de cascalho

## Contexto

Os leitos e as margens de água misturavam [[MELHORIA-20261203-granulado-no-terreno|areia]] e [[MELHORIA-20261106-minerio-sobre-pedra|pedra]], sem uma superfície mineral intermediária. O [[GUIA-DE-ARTE]] recomenda texturas de 16 × 16 (1 pixel por célula), sem AA, com paleta de quatro tons e luz de cima e da esquerda. O cascalho é um material mineral pobre em contraste com a [[MELHORIA-20261203-textura-areia|areia]], então ele precisa de uma identidade própria e de uma família de som distinta.

## O que mudou

O cascalho entra como um bloco opaco de id estável (`ID.GRAVEL`, telha `TILE.GRAVEL`). Ele gera seu ícone 3D nativo no inventário, hotbar e modo criativo e aparece no autocompletar do `/give`. Cavável com a pá e quebrável à mão (como a areia e a terra), com dureza entre a areia e a pedra, e solta o item `GRAVEL` ao ser minerado.

A textura é procedural em canvas e segue o padrão de granulado e micro-relevo da [[MELHORIA-20261203-textura-areia]]. O mosaico usa uma malha de 4 × 4 seixos de 8 px com centros deslocados por uma hash, rendendo pedregulhos irregulares de tamanhos variados. A paleta mineral mista (cinza-ardósia médio, taupe quente, bege-pedregulho e pontos claros de quartzo/calcário) evitou o cinza chato e equilibra o contraste com `STONE` e `DIRT`. Cada seixo tem sombra radial na base e brilho sutil no topo, para a leitura tátil do relevo. O desenho é envolvente: as bordas superior/inferior e esquerda/direita se conectam sem emenda, validado por um mosaico 6 × 6 na ferramenta de preview. Não há `Math.random()` puro — apenas a hash determinística da semente fixa.

A família de material `gravel` recebe sons de passos, quebra, impacto e colocação, com a paleta mineral do cascalho. Partículas de quebra usam a cor média da telha.

A geração natural é determinística e preserva saves antigos. Nas margens de água e leitos rasos (altura até o nível da água + 1) o cascalho alterna com a areia num mosaico 2 × 2 por cell, e desertos usam a mesma regra. Bolsões subterrâneos próximos à superfície (camadas de terra e pedra) aparecem por hash 3D rara. O worker de terreno reconstrói o gerador por `toString()`, então a mudança vale no mundo em execução sem duplicação de código.

## Arquivos afetados

- A textura procedural (`gravelPixel` e a paleta) está em `src/textures/block-textures.js`; o atlas a expõe em `world-textures.js` (caso `TILE.GRAVEL`).
- O catálogo e o id em `world-catalog.js`; a família de material em `world-block-materials.js`; os sons em `world-audio.js`.
- A geração natural em `world-terrain.js` (`shoreType` e `gravelPocket`), aplicada no `fill()`.
- A ferramenta de visualização é `tools/cascalho-textura-preview.html`, no padrão de [[MELHORIA-20261203-textura-areia]].
- O importmap foi recarimbado com `npm run stamp`; o cache do service worker permanece em `v31`.

## Validação

`node tools/check.mjs` e `npm test` passam em 1511 testes, 0 falhas. Os fixtures golden da malha de chunk (seed 42 e 137) foram regenerados para refletir o novo terreno. A documentação de ajustes até a aprovação em `catalog.test.mjs`, `atlas.test.mjs`, `block-icon.test.mjs`, `art-style.test.mjs`, `chat-completion.test.mjs`, `pwa.test.mjs` e `hygiene.test.mjs` está coberta por `tests/gravel-block.test.mjs`, que valida o catálogo, o material e os sons, o determinismo e a continuidade da textura, o ícone 3D e a geração natural.
