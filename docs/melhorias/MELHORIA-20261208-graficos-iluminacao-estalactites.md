---
data: 2026-12-08
status: implementado
tipo: gráficos, iluminação e arte procedural
esfera: mundo
arquivos_principais:
  - src/world/world-cave-speleothems.js
  - src/world/world-cave-speleothems-render.js
  - src/world/world-cave-features.js
  - src/world/world-cave-features-render.js
  - world-textures.js
  - world-catalog.js
  - world-block-materials.js
  - world-instanced-manager.js
  - world-terrain-worker.js
  - src/core/game.js
  - tools/estalactites-preview.html
  - service-worker.js
  - tests/cave-speleothems.test.mjs
  - tests/cave-features.test.mjs
  - tests/helpers/texture-canvas.mjs
---

# Gráficos e iluminação das estalactites e estalagmites

8 de dezembro de 2026 · Etapa 2 da atmosfera subterrânea: as formações deixam de
ser um cone carimbado com a textura da pedra e passam a ter morfologia geológica,
textura derivada do mesmo gerador da `STONE` e resposta completa à luz do mundo.

Branch pedida: `feat/graficos-iluminacao-estalactites` — o trabalho foi empilhado
na branch da sessão que já alimentava o PR das formações
([[MELHORIA-20261208-formacoes-e-cogumelos-cavernas]]).

## Contexto

A etapa anterior entregou espinhas de pedra e cogumelos luminosos, mas com três
limites que apareciam assim que o jogador chegava perto:

1. **Uma malha só para tudo.** Estalactite e estalagmite eram o mesmo cone de
   quatro caixas — a primeira apenas girada 180° em X — com o comprimento na
   escala Y. O resultado é um objeto modelado, não deposição mineral: sem raiz
   canelada, sem anéis irregulares, sem ponta delicada, e as duas famílias com a
   mesma silhueta.
2. **Textura emprestada.** As UVs apontavam para o tile `STONE` do atlas. A pedra
   do mundo tem estratos horizontais de 4 × 2 px pensados para uma face de bloco;
   num cone afilado ela lê como plástico pintado (o que [[GUIA-DE-ARTE]] §12
   proíbe) e não traz nenhuma das marcas da água: faixa de calcita, sombra de
   contato na rocha-mãe, umidade no gotejamento.
3. **Luz fora do contrato do terreno.** O shader da decoração usava
   `0,12 + 0,88 * céu` e somava emissão quente sem a oclusão nem a cintilação que
   o mesher de chunks aplica. Na prática: dentro de uma caverna a formação podia
   destoar da parede a meio bloco de distância — mais acesa no breu, menos
   quente perto da tocha.

O contrato que já existia e foi preservado é o do capim alto
([[world-tall-grass.js]]): decoração instanciada com luz empacotada no
`instanceColor` (R = céu / 15, G = luz de bloco / 15), módulo de regras puro
testável fora do navegador e serializável para o worker de terreno
([[world-terrain-worker.js]]). A luz de bloco continua vindo só de
`BLOCKS[type].light` ([[world-lighting.js]]): tocha 14, lanterna de mofim 13,
cogumelo 6 — nenhum `PointLight` novo foi acrescentado ao mundo; o único
`PointLight` de cena continua sendo o do item segurado
([[world-point-lights.js]]), e é ele que passa a iluminar as faces voltadas para
o jogador.

Decisão de escopo pedida explicitamente: a formação alta ocupa **duas células**
como par inseparável, no padrão da cama e da porta — quebrar qualquer metade
derruba as duas.

## O que mudou

### Módulo puro de morfologia — `src/world/world-cave-speleothems.js`

Sem DOM, sem THREE, sem sorteio do sistema: só `hash2` de [[world-math.js]]. É o
dono da geometria (caixas em dezesseis-avos), dos papéis de textura, das faixas
de porte e do sorteio determinístico. `src/world/world-cave-features.js` continua
dono da decisão de **câmara** (onde cabe formação) e dos cogumelos, e delega o
resto por `placeSpeleothems`.

| Porte | Altura | Células | Pé-direito mínimo |
| --- | --- | --- | --- |
| Broto | 0,45–0,65 bloco | 1 | 5 |
| Média cônica | 0,85–1,15 | 1 | 5 |
| Alongada / colunar | 1,35–1,75 | 2 (par) | **6** |

- **Estalactite**: raiz cônica canelada de 12 px ancorada no teto, quatro a sete
  anéis que afinam em degraus irregulares (12 → 10 → 8,8 → 8,2 → 5,4 px, nunca um
  cone liso) e ponta aguda de **2 px** com papel de textura úmido.
- **Estalagmite**: base de respingo de 13–14 px, tronco robusto (em média mais
  grosso que a estalactite do mesmo porte — é o respingo que engrossa, não o fio
  d'água que afina) e topo rombo de **4–5 px**.
- **Par de gotejo**: quando as duas famílias nascem na mesma coluna, 62% das
  vezes compartilham o porte — foi assim que a coluna se formou na rocha real.
  Medido no mundo: 28% das colunas decoradas têm o par completo.
- **Vão livre**: nunca menos de **3 células** entre as pontas, conferido duas
  vezes (pelas células ocupadas e pela altura visual real). O porte colunar só
  nasce com pé-direito >= 6 e, se o salão encolhe, o sorteio rebaixa o porte em
  vez de deixar a coluna vazia.
- `speleothemRunBounds` reconstitui a corrida de ar a partir do mundo pronto: é o
  que permite ao render recuperar **o mesmo** porte que o gerador sorteou, já que
  o worker devolve apenas `chunk.data`. `speleothemRollFromRun` é o ponto único
  dessa decisão — gerador, render e testes chamam o mesmo código.

### Textura derivada da `STONE` — `speleothemPixel` em [[world-textures.js]]

A base de cada pixel é `stonePixel(u, v, 0)`: **exatamente** o que o tile `STONE`
desenha, com o mesmo estrato (`hash2` de 4 × 2 px), o mesmo grão e os mesmos
respingos. Por cima entram só os três vestígios da água:

| Vestígio | Onde | Amplitude |
| --- | --- | --- |
| Faixas de calcita/sedimento | anéis `FAIXA` (±10%) e `CORPO` (±5,5%) | desvio medido de até **12,0%** contra a pedra |
| Caneluras da raiz | `RAIZ_TETO` / `RAIZ_PISO`, quatro vales verticais | −12% |
| Sombra de contato na rocha-mãe | mesma célula da raiz, gradiente | −12% |
| Umidade do gotejamento | `PINGO` (para baixo) e `COROA` (para cima) | −17% |

Números medidos numa célula de 32 × 32: luminância média `FAIXA` 123,9 e `CORPO`
124,4 contra **124,9** da `STONE` (a raiz se funde ao teto/piso), raiz 111,3 e
ponta úmida 115,7 (escurecem de propósito, nunca clareiam), mínimo 82 e máximo
157 — sem branco estourado e sem preto fechado, dentro do §13.2 de
[[GUIA-DE-ARTE]]. O gradiente de umidade nasce virado para o lado certo em cada
família: a célula é desenhada no espaço do mundo, não no espaço da malha.

O bake é **singleton** em `SPELEOTHEM_TEXTURE`: 128 × 64 (4 × 2 células de 32 px),
power-of-two nos dois eixos, então o mipmap é de verdade — sem o redimensionamento
que o atlas 512 × 288 do mundo paga. Um canvas por página, nenhum por instância.

### Geometria mesclada e oclusão assada — `src/world/world-cave-speleothems-render.js`

Cada template vira **uma** `BufferGeometry` com `position`, `normal`, `uv` e
`color`, indexada, com `computeBoundingSphere` para o frustum culling funcionar:

- **Faces internas omitidas**: sai uma face por anel — a que encosta na rocha-mãe
  (o teto/piso já a desenha) e a que encosta no anel mais largo de baixo. As faces
  laterais só são descartadas quando o vizinho cobre a altura inteira, senão um
  degrau parcialmente coberto abriria um buraco na silhueta.
- **Oclusão de ambiente nos vértices** (0,70–1,00): a reentrância entre dois anéis
  e o encaixe na rocha-mãe escurecem, e o rasterizador interpola entre os cantos —
  o mesmo truque do AO do mesher de chunks. É o que separa "degraus de deposição"
  de "escada de blocos".
- Os anéis se sobrepõem em meio dezesseis-avo (o `ENCAIXE` das peças da cama):
  sem essa folga duas caixas terminavam no mesmo plano e brigavam pelo pixel.
- A estalactite já vem pendurada na própria geometria (o espaço local tem `y = 0`
  no teto), então nenhuma instância gira em X e o enrolamento dos triângulos
  continua correto.

Por instância entram só a rotação Y discreta (0/90/180/270°) e a micro-variação
determinística de escala (±15% em altura, ±5% em largura), sortidas da mesma seed
que o gerador usou.

### Iluminação total — o shader replica o terreno

`configureSpeleothemLighting` injeta no `MeshLambertMaterial` exatamente as
contas de [[world-mesher.js]] e [[world-lighting-effects.js]]:

```glsl
// vértice — o mesmo difuso do terreno (0,18 + céu * 0,82) e o AO assado
vColor.rgb = color * (0.18 + 0.82 * instanceColor.r);
vSpeleoTorch = instanceColor.g;
vSpeleoAO    = color.r;

// fragmento — emissão quente com a cintilação de duas senoides do motor
float speleoFlicker = 1.0 + vSpeleoTorch * (0.035 * sin(uSpeleoTorchTime * 8.7)
                                          + 0.02  * sin(uSpeleoTorchTime * 13.1 + 1.2));
totalEmissiveRadiance += speleoAlbedo * vSpeleoAO * (0.86 * voxelWarmLight(vSpeleoTorch * speleoFlicker));
```

O albedo é capturado **antes** do `color_fragment`, como o terreno faz: sem isso o
escurecimento do céu apagaria a resposta à tocha. O programa tem chave própria
(`…-speleothem-light-v1`) para não dividir cache com o Lambert do terreno.

- **Caverna sem fonte** (`skyLight === 0 && blockLight === 0`): os dois canais vão a
  zero e a formação mergulha na mesma escuridão da parede — nunca "acesa no escuro".
- **Tocha colocada ou cogumelo**: `refreshDecorationLight(chunk)` relê as células
  que cada instância ocupa e reescreve a cor **no lugar**, pelo novo
  `updateInstanceColor` de [[world-instanced-manager.js]] — três floats por
  instância, sem remover nem recriar malha. Está ligado nos dois caminhos de luz:
  `rebuildSkyLight` (região) e `rebuildLocalLight` (edição emissiva), então
  colocar ou quebrar uma tocha perto responde no mesmo quadro.
- **Tocha na mão**: o material é Lambert com `lights` ligado, `vertexColors` e
  `fog`, então o `PointLight` quente de [[world-point-lights.js]] ilumina as faces
  voltadas para o jogador e deixa as laterais na sombra — o caminho padrão do
  Three, sem shader próprio. Um `MeshStandardMaterial` aqui trocaria a leitura do
  mundo inteiro por uma família de malhas; o projeto pede integração com a pedra
  existente, então ficou o mesmo material do terreno.
- **Por quadro**: um número num uniform (`updateSpeleothemLighting`) e nada mais —
  nenhuma matriz, vetor ou cor alocada no `requestAnimationFrame`.

### Par quebrável de duas células

`STALACTITE_TIP` (151) e `STALAGMITE_TOP` (152) entram no catálogo como
`render: 'instanced'`, `solid: false`, `opaque: false`, `hardness: 1.2`,
`tool: 'pickaxe'` sem `requiresTool` (quebra à mão, a picareta só acelera),
`drop: null` e `tiles` de pedra — é deles que saem as partículas de quebra e o som
`break-stone` de [[world-block-materials.js]].

- A continuação **não** vira instância: a malha da base já atravessa as duas
  células. Ela existe no mundo para o save, para a mira e para a quebra em par.
- `breakBlock` usa `speleothemPartnerCell` no mesmo lugar em que já tratava porta
  e cama: a célula quebrada sai pelo caminho normal (água, partículas, som,
  exaustão) e a outra metade é removida antes.
- `caveFeatureSupported` sabe que a continuação se segura na base: se a base cai,
  a metade que sobrou cai junto, e a base continua exigindo rocha-mãe sólida.
- O save persiste as duas edições (`world-save-codec.js` não muda: ele já guarda
  célula a célula).

### Preview — `tools/estalactites-preview.html`

Página 3D com os seis portes encaixados em blocos de pedra assados com o mesmo
`stonePixel` do jogo, órbita por arraste e um controle deslizante que varre os
três cenários do projeto: **escuridão total** (0–14), **cogumelo bioluminescente**
(15–54, `PointLight` frio) e **tocha quente** (55–100, `PointLight` 0xffb45b com a
cintilação do motor). O painel mostra `blockLight`, `skyLight`, o `instanceColor`
resultante e a conta de draw calls; a tabela abaixo lista altura, células, anéis e
pé-direito de cada template.

### Empacotamento

`service-worker.js` sobe para `CACHE_VERSION = 'v63'` e ganha os dois módulos
novos mais o preview no `MINIMUM_SHELL` — o worker de terreno não herda o
importmap, então a URL literal é o que garante o cache offline. `npm run stamp`
regravou os hashes de `index.html` (os dois módulos entraram no importmap).

## Arquivos afetados

**Novos**

- `src/world/world-cave-speleothems.js` — morfologia, portes, regras, sorteio e
  reconstrução da corrida de ar (puro).
- `src/world/world-cave-speleothems-render.js` — textura singleton, geometria
  mesclada por template, material e shader de luz.
- `tools/estalactites-preview.html` — preview interativo dos seis portes.
- `tests/cave-speleothems.test.mjs` — 28 testes.
- `tests/helpers/texture-canvas.mjs` — canvas de mentira para testar o bake em Node.

**Editados**

- `src/world/world-cave-features.js` — sai a espira antiga (`caveSpireBoxes`,
  `caveSpireVariantAt`, `CAVE_SPIRE_VARIANTS`, `spireHeights`, `spireDensity`,
  `minHeadroom`, `minClearance`); entra `placeSpeleothems` e as regras de câmara e
  cogumelo continuam aqui.
- `src/world/world-cave-features-render.js` — `createCaveFeatureAssets` passa a
  devolver as seis geometrias e o material dos espeleotemas; sai
  `createCaveSpireGeometry`.
- `world-textures.js` — `speleothemPixel` e as constantes de faixa/canelura/umidade.
- `world-catalog.js` — `ID.STALACTITE_TIP` (151) e `ID.STALAGMITE_TOP` (152) com
  as quatro entradas de `BLOCKS`.
- `world-block-materials.js` — as duas células novas no material `stone`.
- `world-instanced-manager.js` — `updateInstanceColor` (luz no lugar, sem recriar).
- `world-terrain-worker.js` — serializa `SPELEOTHEM_RULES`, `SPELEOTHEM_TEMPLATES`
  e as cinco funções de sorteio; sai `caveSpireVariantAt`.
- `src/core/game.js` — instância por template, reconstrução do porte, células de
  luz do par, `refreshDecorationLight` nos dois caminhos de luz, quebra em par e a
  cintilação por quadro.
- `tests/cave-features.test.mjs` — 22 testes: o que era de espira virou teste de
  espeleotema ou saiu para o arquivo novo; o lote instanciado agora usa os
  templates reais.
- `tests/helpers/world-fixture.mjs` — o escopo do `World` recebe os símbolos novos.
- `service-worker.js` e `index.html` — cache v63 e importmap.

## Validação

- `npm run check`: **347/347** arquivos com sintaxe ok e importmap em dia.
- `npm test`: **1791/1791** (eram 1764 antes desta etapa; +28 do arquivo novo,
  ±nos reescritos).
- `tests/cave-speleothems.test.mjs`: 28 testes — pureza do módulo, seis templates,
  faixas de porte, morfologia das duas famílias (raiz 10–12 px, ponta 2 px, base
  12–14 px, topo 4–5 px, afunilamento irregular), sorteio determinístico,
  recuperação do porte pelo mundo, corrida de ar, par de gotejo, reprodutibilidade
  célula a célula, apoio/vão/pé-direito do `placeSpeleothems`, vão livre >= 3 nas
  cinco amostras de mundo, contrato do catálogo, par quebrável, round-trip do
  save, textura derivada da `STONE`, bake único power-of-two, geometria mesclada
  sem faces escondidas, cor de instância no breu e com tocha/cogumelo, shader e
  material, draw calls por variante, service worker/importmap e preview.
- `tests/cave-features.test.mjs`, `tests/caves.test.mjs`, `tests/atlas.test.mjs`,
  `tests/pwa.test.mjs`, `tests/hygiene.test.mjs`: verdes sem ajuste de expectativa
  — a decoração continua não sólida, não opaca, sem sombra de canto e transparente
  à coluna de luz do céu.
- Paridade main thread × worker conferida nas cinco seeds de amostra: o worker
  recebe as regras e os templates como JSON e as funções por `.toString()`, e o
  `deepEqual` dos 65.536 bytes de cada chunk bate.
- Mundo medido (seed 97231, 8 × 8 chunks): **9,2 estalactites + 9,0
  estalagmites + 6,8 cogumelos por chunk**, 28% das colunas com par de gotejo
  completo, vão livre mínimo **3** células, zero violações de apoio de pedra, zero
  pares desencontrados e zero divergências entre as células do mundo e a malha
  recuperada pelo render.
- Custo de geração (mediana de 5 rodadas, primeira descartada por causa do JIT,
  A/B no mesmo processo): **3,69 ms/chunk** com a decoração contra **3,53 ms/chunk**
  sem ela — 0,16 ms/chunk, ~4,6% da geração. A passada de decoração isolada mede
  0,20 ms/chunk.
- Draw calls: **8 por lote de 4 × 4 chunks** (6 de espeleotema + 2 de cogumelo),
  independentemente de quantas formações o lote tem — os lotes medidos tinham 392,
  347, 259 e 184 células base. Antes eram 3 lotes para o mesmo número de
  formações; o aumento é limitado pelo número de variantes, não de instâncias, e
  cada lote tem frustum culling com a bounding sphere correta.
- Nenhum `console.log`, nenhum import órfão, nenhum arquivo morto: a higiene passa
  com os módulos novos importados de verdade pelo jogo.
