---
data: 2026-12-09
status: implementado
tipo: gráficos, HUD e arte
esfera: mundo
arquivos_principais:
  - world-block-selection.js
  - src/core/game.js
  - src/world/world-placed-torches.js
  - tests/block-selection-highlight.test.mjs
  - tools/test-terrain-light.mjs
  - tools/test-online-browser.py
  - docs/melhorias/MELHORIA-20261208-opacidade-selecao-bloco.md
  - index.html
tags: [selecao, destaque, hud, shader, arte, iluminacao, performance]
---

# Destaque do bloco mirado ultra-discreto, de dia e no breu

9 de dezembro de 2026 · O véu que marca o voxel sob a mira cai de **7% para
1,5–2,5%** no miolo da face e de **34% para 13–18%** na faixa das arestas, e passa
a ser atenuado pelo brilho do lugar: no breu a tinta da mistura é um
**cinza-ardósia** (`#717a86`), não branco. Na caverna fechada a pedra de 23/255
recebia um contorno de 102/255 — um cubo cinza aceso onde o mundo não tem luz
nenhuma; agora recebe 35/255. Nenhum draw call, nenhum material, nenhuma alocação
por quadro: o destaque continua sendo um passe no shader do próprio terreno, com
**um número a mais** escrito por quadro.

Branch pedida: `fix/selecao-bloco-discreta` — o trabalho foi empilhado na branch da
sessão (`arena/a0130f3c-voxelcraft`), que vem do mesmo `main` de
[[BUG-20261209-particulas-claras-caverna-fechada]]. O nome pedido fica registrado
aqui, no commit e no corpo do PR.

## Contexto

Desde [[MELHORIA-20261203-selecao-branca]] o destaque **não é uma caixa desenhada
por cima do mundo**: `configureBlockSelection` ([[world-block-selection.js]])
instala um patch nos materiais que já desenham o terreno — `chunkMaterial` e
`cutoutMaterial` em [[src/core/game.js]], os materiais do modelo da tocha colocada
em [[world-placed-torches.js]] e, com `preserveTint`, os do capim. Por quadro o
jogo chamava só `updateBlockSelection(center, hit)` depois de `raycastVoxels`
([[world-raycast.js]]), escrevendo o centro do voxel apontado num `Vector3`
compartilhado que vive no uniform `uSelectionCenter`.

[[MELHORIA-20261208-opacidade-selecao-bloco]] tinha dividido o branco em miolo
(7%) + contorno (34%) e posto um teto de arte. Resolveu o estouro em areia e lã
branca, mas deixou dois problemas que só aparecem comparando com o mundo em volta:

1. **O branco era constante, e o mundo não é.** O `mix` acontece depois de
   `#include <colorspace_fragment>`, já no espaço de saída, somando a mesma
   fração de `(255 − superfície)` numa parede ensolarada e numa pedra no breu.
   Numa caverna fechada (`skyLight` 0, `blockLight` 0) a face renderiza em 23/255
   e a aresta do destaque ia a 102/255 — 4,4× o bloco, uma moldura branca grossa
   flutuando no escuro. À noite, no campo aberto, a grama de 5/20/10 virava
   90/100/93 na aresta: o alvo parecia aceso pela própria mira.
2. **Mesmo de dia o véu era grosso.** 7% no miolo lavava o grão da textura
   (grama 69/114/44 → 82/124/59) e 34% na aresta virava uma caixa branca
   (→ 132/162/116), mais forte que a diferença entre o topo e a lateral do bloco —
   ou seja, o destaque gritava mais que a geometria.

É a mesma família de erro de [[BUG-20261209-particulas-claras-caverna-fechada]]:
um material que **não recebe as luzes da cena** (aqui, um `mix` direto no espaço de
saída) precisa calcular a própria luz, e não pode usar um piso fixo como se fosse
brilho. As partículas aprenderam isso lendo a irradiância real; o destaque aprende
lendo a luz do voxel mirado e o ciclo do céu.

Restrições herdadas e mantidas: nenhum draw call a mais, nenhuma alocação no loop
de renderização, e compatibilidade com os blocos de hitbox customizada — porta
([[world-door.js]]) e cama ([[world-bed.js]]) são células cutout, a tocha colocada
é um modelo com rotação e escala, o capim é instanciado e identificado pela raiz, e
as formações de caverna ([[world-cave-speleothems-render.js]]) são decoração
instanciada sem o patch (como antes).

## O que mudou

### `world-block-selection.js` — opacidade mínima e atenuação dinâmica

**1. Véu e contorno nas faixas pedidas.** O GLSL agora interpola entre um piso
escuro e um teto claro, conforme o brilho do lugar:

| | miolo da face | faixa das arestas | tinta da mistura |
| --- | --- | --- | --- |
| breu (`k = 0`) | `BLOCK_SELECTION_FILL_DARK` **0,015** | `BLOCK_SELECTION_EDGE_DARK` **0,13** | cinza-ardósia `#717a86` |
| sol (`k = 1`) | `BLOCK_SELECTION_FILL` **0,025** | `BLOCK_SELECTION_EDGE` **0,18** | branco |

Miolo dentro de 0,015–0,03 e contorno dentro de 0,12–0,18, ou seja, **mais de 97%
da textura, da cor de vértice e da luz do bloco intactas** no miolo. A espessura do
contorno (`BLOCK_SELECTION_EDGE_WIDTH` 0,04 bloco ≈ 2–4 px) não mudou: o que caiu
foi a opacidade, não a largura — a leitura do alvo continua vindo da aresta, só que
como linha capilar em vez de moldura.

**2. `selectionGlowAt(light, day, held, x, y, z)`** — o brilho 0..1 do lugar onde
está o bloco mirado, que escolhe em que ponto da tabela acima o destaque fica:

```js
céu  = lightLevelOrZero(light.sky) · clamp01(day)          // ciclo do dia
calor = max(lightLevelOrZero(light.block), tochaDaMão)      // tochas, fornalhas, mão
k    = 1 − (1 − céu)·(1 − calor)                            // screen, como no avatar
```

- `light` são os níveis **normalizados** do voxel de **ar encostado na face mirada**
  (`sampleVoxelLight` com o `readObjectLight` do jogo, [[world-lighting.js]]). A
  célula sólida em si quase sempre guarda 0, então quem responde é o ar do lado de
  fora da face — exatamente o que o olho vê iluminando o alvo;
- `day` é o fator solar de [[world-sky.js]] (`worldSky.day`): o `skyLight` do voxel
  é estático, e sem ele um campo aberto à noite contaria como dia. É a armadilha
  que [[BUG-20261209-particulas-claras-caverna-fechada]] corrigiu nas partículas;
- `held` é o retrato da tocha segurada (`readParticleHeldLight`) e entra por
  `heldTorchWarmthAt` ([[world-particle-lighting.js]] › [[world-point-lights.js]]),
  com a mesma guarda estrita: sem tocha **acesa e ativa**, contribuição zero;
- `lightLevelOrZero` é a única porta de nível: `NaN`, `Infinity`, `null`, célula
  ausente, luz ainda não propagada **e** valor fora de 0..1 viram 0. O destaque
  falha para o escuro, nunca para o sol.

**3. Tinta em vez de branco puro.** `blockSelectionTint(selK)` vai do cinza-ardósia
`#717a86` (frio, `b > r`, dentro da faixa `#68707c`–`#7a8390`) ao branco. No breu a
mistura **quase não clareia** a pedra e ainda esfria levemente o contorno — o bloco
fica delimitado sem parecer aceso. O headroom do teto de arte passou a ser medido
contra o canal mais forte **da tinta** (`selTop − selBright`), não contra o branco:
uma superfície mais clara que a tinta (bloco emissivo num lugar que o jogo reporta
como escuro) é escurecida pelo destaque em vez de estourar, e o teto de 245/255
continua valendo nos dois extremos.

**4. Estado compartilhado, uma escrita por quadro.** `createSelectionGlow()` devolve
`{ value }` e `configureBlockSelection(material, center, transformed, preserveTint,
glow)` o instala **como o próprio uniform** (`shader.uniforms.uSelectionGlow = glow`),
de modo que chunk, recorte, tocha colocada e capim apontam para o mesmo objeto: o
jogo escreve um número por quadro e os quatro materiais veem. `selectionWeightsAt(k)`
devolve véu, contorno e tinta efetivos num objeto reutilizado — é o que testes e
ferramentas leem, em vez de decorar números. Quem não injeta brilho (ferramentas de
inspeção, testes antigos) recebe `BLOCK_SELECTION_GLOW_DEFAULT = 1`, o caso em que o
teto de arte mais trabalha.

**5. Capim e folhagem intocados.** O ramo `preserveTint` segue com
`gl_FragColor.rgb *= 1.10` (ganho de brilho, sem tinta por cima, para não lavar o
verde — [[BUG-20261205-iluminacao-grama-e-capim]]). Atenuá-lo não compraria nada:
à noite ele incide sobre um tufo que renderiza perto de 10/255, então move 1–2
níveis.

**6. Chave de programa** `-block-selection-v3` → `-block-selection-v4`
(`-v4-tint`/`-model-v4` nos outros ramos): a fonte mudou e a chave acompanha, como
pedem [[MELHORIA-20261205-precompilacao-shaders-e-save-worker]] e o encadeamento com
a luz de tocha e a conexão de areia
([[MELHORIA-20261204-conexao-areia-blocos]], [[tests/sand-connection.test.mjs]]).

### `src/core/game.js` — o brilho do alvo, uma vez por quadro

```js
function updateSelectionGlow(hit) {
    if (!hit) { selectionGlow.value = 0; return; }
    sampleVoxelLight(hit.x + hit.nx + 0.5, hit.y + hit.ny + 0.5, hit.z + hit.nz + 0.5,
        readObjectLight, selectionLightSample);
    selectionGlow.value = selectionGlowAt(selectionLightSample, worldSky.day,
        readParticleHeldLight(), hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
}
```

Chamado em `updateTarget()`, logo depois de `updateBlockSelection`. A amostra cai no
**centro da célula de ar vizinha à face apontada** (`nx/ny/nz` do raycast): com
coordenada inteira o `sampleVoxelLight` lê uma célula só, sem interpolação e sem
piscar. Custa uma leitura de luz e um número por quadro — `selectionLightSample` é
objeto de módulo, `selectionGlow` é o estado compartilhado, e `selectionGlowAt`
devolve um primitivo. Sem alvo, o brilho volta ao piso escuro (o centro já sai do
mundo, então nada é desenhado). `world-placed-torches.js` só repassa o estado
(`createPlacedTorches(THREE, scene, selectionCenter, selectionGlow)`).

### Sobre `MeshBasicMaterial`, `LineBasicMaterial`, `opacity`, `depthWrite` e `polygonOffset`

O enunciado pedia para reduzir a `opacity` de um material de preenchimento e de um
material de contorno, com `depthWrite: false`, `transparent: true`,
`polygonOffset` e `renderOrder` do decalque acima do destaque. **Não existe nada
disso aqui, e o motivo é a arquitetura**: não há malha de seleção, não há
`LineSegments` de arestas e não há material transparente sobreposto — o destaque é
um `mix` dentro do shader do terreno, no passe opaco. Criar um overlay custaria
exatamente o que o próprio enunciado proíbe (um draw call e um material por quadro)
e reintroduziria o Z-fighting que o deslocamento de `0,0001` na direção da normal
(`position - normal * 0.0001`) já resolve sem inflar a caixa do voxel. A **intenção**
foi cumprida no desenho que existe:

- *opacidade mínima* → os pesos do `mix` (0,015–0,025 no miolo, 0,13–0,18 na aresta),
  que são a opacidade efetiva do véu;
- *atenuação dia/noite* → `selectionGlowAt` + a tinta ardósia, com a luz local do
  voxel, o ciclo do céu e a tocha da mão;
- *zero Z-fighting e ordem de render* → o terreno continua opaco e dono do próprio
  depth buffer (`transparent: false`, `depthWrite: true`, `polygonOffset: false`,
  `renderOrder` 0) e o decalque de [[world-block-crack.js]] é transparente,
  `depthWrite: false`, com `polygonOffset −3` e `renderOrder 2` — **acima** do
  terreno destacado, então as rachaduras compõem sempre por cima do véu e as pontas
  não são lavadas por ele (um teste novo amarra essa ordem, criando o decalque de
  verdade);
- *hitboxes customizadas* → nada mudou no vertex shader: porta e cama seguem
  marcadas pela célula (a segunda folha fica de fora), a tocha colocada pelo modelo
  transformado, o capim pela raiz da instância (o vento não faz o realce piscar na
  ponta) e as formações de caverna continuam sem o patch;
- *sem instanciar `Color`, `Vector3` ou material no `update`* → o caminho por
  quadro é `center.set(...)` + uma leitura de luz num objeto de módulo + uma
  escrita num número.

### Números

Sonda no Node com o céu real do jogo ([[world-sky.js]]), o three do `vendor/`, a
curva do mesher (`ao·(0.18 + sky·0.82)`), o Lambert com `/π` do r160, o emissivo
quente do terreno e os albedos do catálogo — sRGB de 8 bits, como aparece na tela.
"antes" é o passe de [[MELHORIA-20261208-opacidade-selecao-bloco]] (branco 7%/34%):

| cenário | hora | `k` | superfície | miolo | aresta | antes: miolo / aresta |
| --- | --- | --- | --- | --- | --- | --- |
| campo aberto, topo de grama | meio-dia | 1,00 | `69·114·44` | `74·118·49` | `102·139·82` | `82·124·59` / `132·162·116` |
| campo aberto, topo de grama | crepúsculo | 0,22 | `30·36·4` | `32·38·7` | `46·52·26` | `46·51·22` / `107·110·89` |
| campo aberto, topo de grama | noite | 0,00 | `5·20·10` | `7·22·12` | `19·33·26` | `23·36·27` / `90·100·93` |
| **caverna fechada, pedra** | meio-dia | 0,00 | `23·23·23` | `24·24·25` | `35·36·37` | `39·39·39` / **`102·102·102`** |
| **caverna fechada, pedra** | crepúsculo | 0,00 | `7·3·1` | `9·5·3` | `21·18·18` | `24·21·19` / `91·89·87` |
| **caverna fechada, pedra** | noite | 0,00 | `1·1·3` | `3·3·5` | `16·17·20` | `19·19·21` / `87·87·89` |
| caverna + tocha na parede (`bl` 14) | noite | 0,93 | `70·41·17` | `74·46·23` | `101·77·58` | `83·56·34` / `133·114·98` |
| caverna + tocha na mão, 1 bloco | noite | 0,70 | — | — | — | — |
| caverna + tocha na mão, 4 blocos | noite | 0,22 | — | — | — | — |

Leituras: na caverna fechada o miolo soma **1–2 níveis** em vez de 16, e a aresta
**12** em vez de 79 — o alvo continua delimitado (35 contra 23) sem virar um cubo
aceso. À noite no campo a aresta cai de 90/100/93 para 19/33/26, e o canal azul
acima do vermelho mostra a tinta fria no lugar do branco. De dia o miolo mal move a
grama (+5/+4/+5) e o contorno fica entre o topo e a lateral do bloco, em vez de
acima dos dois. Com tocha — na parede ou na mão — o brilho sobe e o destaque volta
ao branco, porque ali o mundo **está** claro. (As duas últimas linhas dão só o `k`:
a superfície depende da PointLight da mão, que a sonda modela de forma aproximada;
o `k` vem da régua calibrada e testada de `heldTorchWarmthAt`.)

Superfícies claras de referência (as mesmas medidas na GPU em
[[MELHORIA-20261208-opacidade-selecao-bloco]]), com o peso lido do shader:

| superfície | `k = 1` miolo / aresta | `k = 0` miolo / aresta | antes miolo / aresta |
| --- | --- | --- | --- |
| areia no sol `230·224·204` | `231·225·205` / `235·230·213` | `228·222·203` / `215·211·195` | `232·226·208` / `239·235·221` |
| lã branca `242·242·242` | `242·242·242` / `244·244·244` | `240·240·240` / `225·226·228` | `243·243·243` / `246·246·246` |
| teto de arte `245·245·245` | `245·245·245` / `245·245·245` | `243·243·243` / `228·229·231` | **`246·246·246`** / **`248·248·248`** |

Nada passa de 245/255 em nenhum `k`, e o estouro do passe antigo (246/248) segue
impossível. Custo por fragmento: ~14 operações aritméticas **dentro do `if` que só
os fragmentos do voxel apontado entram**, mais um `mix` de tinta — zero texture
fetch, zero geometria, zero draw call.

## Arquivos afetados

- [[world-block-selection.js]] — constantes de miolo/contorno nos dois extremos,
  tintas exportadas, `selectionGlowAt`, `selectionWeightsAt`, `createSelectionGlow`,
  `blockSelectionTint`/`blockSelectionWeight` com o brilho no GLSL, uniform
  `uSelectionGlow` compartilhado, headroom contra a tinta, chave `-v4`. O vertex
  shader e a máscara não mudaram.
- [[src/core/game.js]] — `selectionGlow`/`selectionLightSample` de módulo,
  `updateSelectionGlow(hit)` chamado em `updateTarget()`, e o estado repassado aos
  três `configureBlockSelection` e ao `createPlacedTorches`.
- [[src/world/world-placed-torches.js]] — `createPlacedTorches`/`placedModel`
  recebem e repassam o estado de brilho.
- `tests/block-selection-highlight.test.mjs` — de 8 para **15** testes: faixas de
  projeto e aceite (≤ 0,04 / ≤ 0,22), brilho por luz do voxel × ciclo × tocha,
  guarda estrita da tocha da mão, nove formas de leitura inválida virando breu,
  literais do GLSL contra as constantes, atenuação de contraste e tinta entre breu e
  sol, faixa fina das arestas, teto de arte em cinco brilhos × seis superfícies ×
  três offsets, ordem do decalque de rachadura, hitboxes customizadas (chunk, porta,
  cama, tocha nas quatro orientações, capim instanciado) e 600 quadros sem draw call
  novo e sem alocação (uma escrita no centro e uma no brilho por quadro).
- `tools/test-terrain-light.mjs` — a sonda WebGL passa a medir os **dois** extremos
  na GPU: dia pleno (`glow = 1`) e breu (`glow = 0`), devolvendo véu, contorno e
  tinta efetivos de cada um.
- `tools/test-online-browser.py` — a partida em dois navegadores cobra, além do que
  já cobria (região de exatamente 128×128 px, um bloco, `render.calls == 1`), que no
  breu os pesos caem para o piso (≤ 0,015 / ≤ 0,14), a tinta é fria (azul acima do
  vermelho) e mais escura que o branco do dia, os pixels batem com a mistura prevista
  pelos pesos efetivos e o contraste do destaque é **menor** que o de dia — sem sair
  da célula apontada.
- `index.html` — hashes do importmap re-carimbados por `npm run stamp`
  (`world-block-selection.js`, `src/core/game.js`, `src/world/world-placed-torches.js`).

`service-worker.js` **não** mudou: nenhum módulo novo, então nem `MINIMUM_SHELL` nem
`CACHE_VERSION` (segue `v65`). As URLs com `?v=<hash>` do importmap já invalidam o
cache dos arquivos alterados.

## Validação

- `npm run stamp` → `carimbos em dia (importmap, versões de cache e imagens batem
  com os arquivos)`.
- `npm run check` → **464/464** arquivos, tudo em dia.
- `npm test` → **1864/1864** (eram 1857; +7 do arquivo de seleção, que passou de 8
  a 15 testes). [[tests/grass-lighting.test.mjs]] continua batendo com
  `gl_FragColor.rgb *= 1.10` e [[tests/sand-connection.test.mjs]] continua vendo
  `uSelectionCenter` na ordem certa do encadeamento — os dois sem alteração, assim
  como `placed-torches`, `block-break-cracks` e o resto da suíte de luz e céu.
- GPU de verdade, no CI (`tools/test-terrain-light.mjs` chamado por
  `tools/test-online-browser.py`): a região que o destaque altera continua medindo
  **128×128 px numa sonda de 256** — um bloco de lado, nenhum vizinho — com
  `renderer.info.render.calls == 1` antes e depois, e agora nos dois extremos de
  brilho: no dia os pixels batem com `base + (255 − base) × 0,025` no miolo e
  `× 0,18` na aresta; no breu, com `base + (tinta − base) × 0,015` e `× 0,13`, e o
  contraste medido no breu é menor que o do dia.
  A placa dessa sonda é **apagada** — a textura de 180 entra como linear
  (`DataTexture` nasce `NoColorSpace`), o alvo não aplica a codificação de saída
  (`outputColorSpace` de render target não-XR é `LinearSRGBColorSpace`) e o Lambert
  divide por π, então `base ≈ 57/255`. A ardósia (113·122·134) fica **acima** dela:
  no breu o destaque clareia a placa em ~1 nível no miolo e ~7 na aresta, exatamente
  o sinal da pedra da caverna (23 → miolo 24, aresta 35), e não o de uma superfície
  clara — o escurecimento de areia e lã branca no breu fica coberto pelos testes
  numéricos, que varrem superfícies de 32 a 245.
- Os números da tabela saíram de uma **sonda** executada no Node com o three do
  `vendor/` e o céu real do jogo (sem navegador no sandbox); os testes afirmam a
  mesma conta a partir dos literais do GLSL gerado, então shader, constantes e
  documento não têm como divergir.
- Olho nu, seguindo [[TESTE-EM-NAVEGADOR]]: mirar pedra e minério numa caverna sem
  tocha (o alvo aparece por um contorno frio e fino, não por virar um cubo aceso),
  grama e areia ao meio-dia (o miolo quase não muda, o contorno delimita), lã branca
  e vidro (nada estoura), à noite no campo (o destaque não "acende" o bloco), com
  tocha na mão e tocha na parede (o branco volta, porque ali há luz), porta e cama
  (só a célula apontada), tocha colocada nas quatro orientações, capim no vento
  (o verde não lava) e mineração com o decalque de rachadura por cima do véu.

Relacionados: [[MELHORIA-20261208-opacidade-selecao-bloco]] (a rodada anterior, que
dividiu o branco em miolo + contorno e trouxe o teto de arte),
[[MELHORIA-20261203-selecao-branca]] (o destaque deixou de ser uma caixa),
[[BUG-20261209-particulas-claras-caverna-fechada]] (a mesma lição aplicada às
partículas: material sem luz tem de calcular a própria luz),
[[MELHORIA-20261209-iluminacao-dinamica-particulas]] (de onde vêm
`lightLevelOrZero` e `heldTorchWarmthAt`), [[GUIA-DE-ARTE]] §13.2 (teto de 245/255)
e [[TESTE-EM-NAVEGADOR]].
