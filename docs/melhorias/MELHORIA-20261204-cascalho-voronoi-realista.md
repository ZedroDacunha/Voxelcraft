---
data: 2026-12-04
status: implementado
tipo: melhoria visual
esfera: texturas de terreno
arquivos_principais:
  - src/textures/block-textures.js
  - tests/gravel-block.test.mjs
  - tools/cascalho-textura-preview.html
---

# Cascalho: diagrama de Voronoi de seixos arredondados

## Contexto

A textura do bloco **cascalho** (`GRAVEL`) ainda carregava o aspecto do
protótipo inicial: ruído cinza espalhado pixel a pixel, sem estrutura de
agregado mineral. A versão anterior (mosaico de seixos em malha fixa) não
atingiu o mesmo nível de realismo tátil da **areia**
([[MELHORIA-20261203-textura-areia]]) e da **grama**
([[BUG-20261105-textura-da-grama]]), nem seguiu na íntegra a direção de arte do
[[GUIA-DE-ARTE]] (realismo tátil voxel, variação tonal orgânica, anti-saturação
e continuidade *seamless*). O problema central era a falta de uma **estrutura
de seixos encaixados** — a textura parecia ruído aleatório e não um agregado de
pedras com volume e frestas.

## O que mudou

O gerador `gravelPixel` (em [[block-textures.js]]) foi **substituído
integralmente** por um **diagrama de Voronoi / células de seixos arredondados
com micro-grãos**, na mesma resolução nativa da areia e da grama (32 × 32
texels, `TILE_PX`). Quatro camadas reais de cascalho natural (margem de rio):

1. **Argamassa/saibro de fundo.** Base úmida de terra arenosa e lodo fino em
   tons quentes (`#6e6256`, `#5c5248`, `#7b6e60`), com variação suave de baixa
   frequência, preenchendo as frestas entre as pedras.
2. **Mosaico denso de seixos.** Pontos-semente determinísticos em grade
   perturbada (**Voronoi jittered / Worley**) com *wrapping* toroidal nas bordas
   formam **dezenas de pedrinhas individuais encaixadas** (seixos maiores,
   médios e pequenos, formatos orgânicos). Cada célula recebe uma cor mineral
   própria: cinza-ardósia (`#7d8085`, `#6b6e73`), pedra-rio marrom-quente /
   *taupe* (`#8c7d70`, `#78695c`), bege-calcário e areia compactada
   (`#9e9181`, `#aba090`) e ardósia escura (`#55575c`). A seleção é ponderada:
   os tons quentes predominam e a ardósia fria aparece como acento, mantendo
   a distinção clara da pedra (`STONE`, mais fria e monolítica).
3. **Volume 3D e chanfro.** Escurecimento da **borda de contato** entre células
   vizinhas (fenda / oclusão) e gradiente de luz **topo-esquerda →
   base-direita** dentro de cada seixo, dando volume real de pedra arredondada.
4. **Granulado fino e pontos de quartzo.** A mesma técnica de micro-grãos e
   pontos minerais claros (`#bdb4a6`) da areia, unificando visualmente o
   cascalho à grama e à areia do jogo.

**Zero sobrescrita / código morto.** Existe **uma única** fonte de verdade para
a textura `GRAVEL` (`gravelPixel` em [[block-textures.js]]), consumida por
`createTilePixelSource` em [[world-textures.js]]. O terreno 3D, o ícone 3D do
inventário ([[world-block-icons.js]], via `createTextureTools`) e as partículas
de quebra ([[world-break-particles.js]], via a média do tile no atlas em
[[inventory-assets.js]]) consomem essa mesma textura — não há função duplicada
ou *fallback* antigo em [[game.js]] sobrescrevendo o cascalho.

**Determinismo e continuidade *seamless* (zero emendas).** Toda a geração usa
PRNG determinístico com *seed* fixa (`hash2`, sem `Math.random`). A malha de
seixos é envolvente (`% N`) e as coordenadas são *wrapped* toroidalmente,
garantindo que o mosaico 6×6 em praias, leitos de rio e encostas não apresente
linha de emenda ou corte de seixo.

## Arquivos afetados

- `src/textures/block-textures.js` — substituição integral de `gravelPixel`
  pelo diagrama de Voronoi de seixos arredondados com as 4 camadas (argamassa,
  mosaico jittered, volume/chanfro, granulado e quartzo) e paleta mineral
  ponderada.
- `tests/gravel-block.test.mjs` — adicionado o teste de **variação entre
  interior dos seixos e fendas de oclusão** (duas populações distintas com
  hiato), além dos já existentes (determinismo, variação, *seamless*, contraste
  interno, diferenciação tonal, ícone 3D, geração natural).
- `tools/cascalho-textura-preview.html` — preview atualizado: tile, mosaico
  6×6 *seamless*, ícone 3D nativo e o cascalho encostado em blocos de **Grama**,
  **Areia**, **Terra** e **Pedra** para confirmar harmonia visual.
- `index.html` — importmap carimbado via `npm run stamp` (hash do
  `block-textures.js` atualizado).
- `docs/melhorias/MELHORIA-20261204-cascalho-voronoi-realista.md` — este
  documento.

## Validação

- `tests/gravel-block.test.mjs`: **12/12 passando** — determinismo, variação
  tonal, variação entre interior dos seixos e fendas de oclusão, continuidade
  *seamless* nas bordas, contraste interno (oclusão/realces sem estourar),
  diferenciação tonal/cromática vs pedra/terra/areia, ícone 3D, geração natural.
- `npm run check`: sintaxe e importmap em dia (310/310).
- `npm test`: suíte completa passando, com foco em `art-style.test.mjs`,
  `atlas.test.mjs`, `block-icon.test.mjs`, `cache-versioning.test.mjs`,
  `pwa.test.mjs` e `hygiene.test.mjs`.
- `tools/cascalho-textura-preview.html`: para rever no navegador, iniciar
  `node tools/serve.mjs` e abrir `/tools/cascalho-textura-preview.html`.
