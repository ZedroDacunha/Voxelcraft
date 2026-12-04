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

# Melhoria da textura procedural do cascalho

## Contexto

A textura do bloco **cascalho** (`GRAVEL`) era um mosaico de seixos em uma
malha 4×4 fixa: centros deslocados por PRNG, relevo radial simples e pontos
esparsos de quartzo. Funcionava, mas o acabamento não estava no mesmo nível de
realismo tátil das texturas de **grama** ([[BUG-20261105-textura-da-grama]]) e
**areia** ([[MELHORIA-20261203-textura-areia]]), nem seguia na íntegra a direção
de arte consolidada no [[GUIA-DE-ARTE]] após a revisão de realismo tátil
([[MELHORIA-20261204-atualizacao-guia-de-arte]]). A textura ainda carregava
aspectos de ruído genérico e um equilíbrio luminoso que ficava abaixo do
referencial do guia.

## O que mudou

A geração procedural de `gravelPixel` (em [[block-textures.js]]) foi refatorada
para uma **hierarquia multi-escala** de agregado mineral, alinhada às diretrizes
de realismo tátil voxel, variação tonal orgânica, anti-saturação e continuidade
*seamless* do [[GUIA-DE-ARTE]]:

1. **Camada 1 — fundo de sedimento.** Base mineral heterogênea (areia escura,
   saibro amarronzado e pó de rocha) em blocos grossos, preenchendo os vãos
   entre os seixos sem deixar frestas lisas.
2. **Camada 2 — seixos principais arredondados/sub-angulares.** Cada seixo tem
   **tamanho próprio** (grande, médio ou pequeno) e **formato orgânico
   irregular** (oscilação angular determinística), eliminando a grade repetitiva.
   Cada pedregulho recebe **relevo direcional**: **oclusão de contato escura** na
   base/sul, variação interna no corpo e **realce especular mineral sutil** no
   topo/norte — sem branco estourado sob o sol do meio-dia.
3. **Camada 3 — micro-grãos e fragmentos.** Grãos finos sobre o todo e pontos
   esparsos de **quartzo/sílex** claros (com o relevo local), no mesmo nível de
   acabamento da areia e da grama.

**Paleta mineral rica e coerente.** A paleta combina ardósia fria, cinza-quente
amarronzado (*taupe*), bege-pedregulho, ocre terroso discreto e pontos claros de
quartzo. A calibração de luminosidade garante distinção clara ao lado da
**pedra** (`STONE`, mais monolítica e fria), da **terra** (`DIRT`, mais
orgânica e marrom) e da **areia** (`SAND`, mais clara e dourada), sem brigar
com os vizinhos.

**Determinismo e continuidade *seamless* (zero emendas).** Toda a geração usa
PRNG determinístico com *seed* fixa (`hash2`, sem `Math.random`). A malha de
seixos é **envolvente** (`% 4`) e as coordenadas são *wrapped* toroidalmente,
garantindo que o mosaico 6×6 em praias, leitos de rio e encostas não apresente
linha de emenda ou corte de seixo.

**Ícone 3D e partículas.** O ícone 3D na hotbar/inventário mantém o contraste
entre topo, face iluminada e face sombreada (validado por
[[gravel-block.test.mjs]]). A cor das partículas de quebra
([[world-break-particles.js]]) acompanha automaticamente a nova paleta, pois
é derivada da média da face lateral do tile no atlas
([[inventory-assets.js]]).

## Arquivos afetados

- `src/textures/block-textures.js` — refatoração de `gravelPixel`: hierarquia
  multi-escala (sedimento, seixos orgânicos de tamanhos variados com relevo
  direcional, micro-grãos e quartzo), nova paleta mineral e calibração de
  luminosidade.
- `tests/gravel-block.test.mjs` — expandido com testes de **contraste interno**
  (oclusão escura, realces claros e ausência de pixels estourados) e de
  **diferenciação tonal/cromática** contra `STONE`, `DIRT` e `SAND`. Os testes
  existentes (determinismo, variação, *seamless*, contraste com pedra/terra,
  ícone 3D, geração natural) continuam passando.
- `tools/cascalho-textura-preview.html` — preview atualizado: tile, mosaico
  6×6 e ícone 3D nativo, com comparação lado a lado com `STONE`, `DIRT`,
  `SAND` e `GRASS_TOP`.
- `docs/melhorias/MELHORIA-20261204-melhoria-textura-cascalho.md` — este
  documento.

## Validação

- `tests/gravel-block.test.mjs`: **11/11 passando** (determinismo, variação
  tonal, continuidade *seamless* nas bordas, contraste interno, diferenciação
  cromática vs pedra/terra/areia, ícone 3D, geração natural).
- `npm run check`: sintaxe e importmap em dia (310/310).
- `npm test`: suíte completa passando, com foco em `art-style.test.mjs`,
  `atlas.test.mjs`, `block-icon.test.mjs`, `cache-versioning.test.mjs`,
  `pwa.test.mjs` e `hygiene.test.mjs`.
- `tools/cascalho-textura-preview.html`: para rever no navegador, iniciar
  `node tools/serve.mjs` e abrir `/tools/cascalho-textura-preview.html`.
