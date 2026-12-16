---
data: 2026-12-08
status: implementado
tipo: gráficos, HUD e arte
esfera: mundo
arquivos_principais:
  - world-block-selection.js
  - tests/block-selection-highlight.test.mjs
  - tools/test-terrain-light.mjs
  - tools/test-online-browser.py
  - docs/melhorias/MELHORIA-20261203-selecao-branca.md
  - index.html
tags: [selecao, destaque, hud, shader, arte, performance]
---

# Opacidade do destaque do bloco mirado

8 de dezembro de 2026 · O branco que marca o voxel sob a mira cai de 10% para
**7% no miolo da face** e passa a subir a **34% só na faixa de 0,04 bloco que
acompanha as arestas**. Textura, cor de vértice e luz do bloco voltam a ser
legíveis na pedra, no minério, na grama, na areia, no cascalho e na madeira, e o
contorno é o que segura a leitura do alvo no breu da caverna e sobre blocos que
já nascem claros. Nenhum draw call, nenhum material e nenhuma alocação por
quadro foram adicionados: o destaque continua sendo um passe no shader do
próprio terreno.

> **Revisão do dia seguinte.** Os números desta rodada (7% no miolo, 34% na
> aresta, branco constante) foram substituídos em
> [[MELHORIA-20261209-selecao-bloco-discreta]]: o véu caiu para **1,5–2,5%** no
> miolo e **13–18%** na aresta, e a tinta da mistura passou a ser atenuada pelo
> brilho do lugar — cinza-ardósia no breu, branco só sob sol. O que esta rodada
> estabeleceu e **continua valendo** é a arquitetura (um passe no shader do
> terreno, sem malha nem draw call extra), o contorno na faixa das arestas com
> `BLOCK_SELECTION_EDGE_WIDTH`, o teto de arte de 245/255, o ramo `preserveTint` do
> capim e a sonda de 256 px que mede o destaque na GPU. As tabelas abaixo ficam
> como registro do que se media então.

Branch pedida: `feat/ajuste-opacidade-selecao-bloco` — o trabalho foi empilhado
na branch da sessão, que vem do mesmo `main` de
[[MELHORIA-20261208-calibracao-luz-tocha-equipada]].

## Contexto

Desde [[MELHORIA-20261203-selecao-branca]] o destaque **não é uma caixa
desenhada por cima do mundo**: é um patch de shader instalado por
`configureBlockSelection` ([[world-block-selection.js]]) nos materiais que já
desenham o terreno — `chunkMaterial` e `cutoutMaterial` em [[src/core/game.js]],
os materiais do modelo da tocha colocada em [[src/world/world-placed-torches.js]]
e, com `preserveTint`, os materiais do capim. Por quadro o jogo só chama
`updateBlockSelection(center, hit)` depois de `raycastVoxels`
([[world-raycast.js]]), que escreve o centro do voxel apontado num `Vector3`
compartilhado — o mesmo objeto que vive no uniform `uSelectionCenter`.

O vertex shader devolve `vSelectionOffset`, a posição do fragmento no espaço de
mundo menos esse centro (a tradução da malha entra via `modelMatrix[3].xyz`
porque o mesher emite coordenadas locais de chunk e a malha é transladada —
[[MELHORIA-20261205-world-mesher-web-worker]]), e o fragment só pinta dentro de
`all(lessThan(abs(vSelectionOffset), vec3(0.5)))`, ou seja, só o voxel apontado.

O problema era o **peso do branco, chato em 10% sobre a face inteira**:

- na caverna, a pedra que renderiza em 26/255 subia para 48/255 — o alvo virava um
  cubo cinza aceso e o grão da textura sumia junto;
- no sol a pino, areia (230/255) e lã branca (242/255) iam a 232 e 244, e uma
  superfície já no teto de arte de 245/255 ([[GUIA-DE-ARTE]] §13.2) passava para
  246 — estouro;
- e o capim já tinha ensinado a lição em
  [[BUG-20261205-iluminacao-grama-e-capim]]: branco por cima do tint mata a
  saturação do verde, daí o ramo `preserveTint`.

Restrições herdadas dessas decisões: **nenhum draw call a mais**, nenhuma
alocação no loop de renderização, e compatibilidade com os blocos de hitbox
customizada — porta e cama são células `render: 'door'`/`'bed'` que o mesher
manda para os buffers cutout, a tocha colocada é um modelo com rotação e escala,
e as formações de caverna são decoração instanciada
([[MELHORIA-20261208-formacoes-e-cogumelos-cavernas]]).

## O que mudou

Tudo em [[world-block-selection.js]]; nenhum outro módulo de jogo mudou.

1. **Constantes exportadas** no lugar do literal solto no GLSL:
   `BLOCK_SELECTION_FILL = 0.07` (faixa de projeto 0,06–0,12),
   `BLOCK_SELECTION_EDGE = 0.34` (faixa 0,28–0,40),
   `BLOCK_SELECTION_EDGE_WIDTH = 0.04` bloco de espessura e
   `BLOCK_SELECTION_CEILING = 245 / 255` (teto de arte). O GLSL é montado a
   partir delas com casas fixas, então shader e teste não têm como divergir.
2. **`blockSelectionWeight(selOffset, selColor)`**, uma função injetada logo
   depois de `#include <common>`: mede o excesso de cada eixo além de
   `0,5 - 0,04`, **desconta o maior eixo** (o da normal da face visível, que
   mora sempre na divisa da célula) para o contorno correr só ao longo das
   arestas em vez de pintar a face inteira, e limita o branco ao headroom até o
   teto de arte. O `mix` final usa esse peso no lugar do `0.10` chato.
3. **O resto do passe foi preservado de propósito**: a mistura continua depois
   de `#include <colorspace_fragment>` (espaço de saída, portanto perceptual),
   dentro da máscara estrita dos três eixos (sem vazamento para vizinhos) e
   antes de `<fog_fragment>`, então a névoa continua valendo para o destaque. O
   recorte alfa das folhas e o `DoubleSide` do cutout não foram tocados.
4. **Capim intocado**: o ramo `preserveTint` segue com
   `gl_FragColor.rgb *= 1.10;` — ganho de brilho sem branco por cima, o verde
   natural do tufo preservado.
5. **Chave de programa** `-block-selection-v2` → `-block-selection-v3`
   (`-v3-tint`/`-model-v3` nos outros ramos): a fonte mudou e a chave acompanha,
   como pedem [[MELHORIA-20261205-precompilacao-shaders-e-save-worker]] e o
   encadeamento com luz e areia
   ([[MELHORIA-20261204-conexao-areia-blocos]]).

**Sobre `depthWrite`/`transparent`/`polygonOffset`: não se aplicam, e o motivo é
a arquitetura.** Não existe malha de seleção, não existe `LineSegments` de
contorno e não existe material transparente sobreposto — nada é desenhado *por
cima* do terreno, logo não há profundidade a desligar nem Z-fighting a deslocar
com polygonOffset. Criar um overlay custaria exatamente o que o enunciado proíbe
(um draw call por quadro e um material novo). O que resolve a disputa pela face
na divisa é o deslocamento de `0,0001` na direção da normal
(`position - normal * 0.0001`), já existente: a face pertence ao bloco atrás da
normal, **sem inflar a caixa do voxel** e sem mover um vértice sequer.

**Blocos de hitbox customizada.** Porta ([[MELHORIA-20261105-textura-da-porta]])
e cama ([[MELHORIA-20261107-cama]]) são células cutout: a máscara é a célula,
então a folha apontada fica marcada por inteiro e a segunda folha (ou a metade
da cama) fica de fora — o mesmo contrato do par quebrável. A tocha colocada
([[MELHORIA-20261204-tocha-colocada]]) é um modelo fino que não encosta nos
planos de divisa em X/Z: recebe só o preenchimento de 7%, sem contorno, e o
cabo e o carvão continuam legíveis — as labaredas aditivas nem entram no patch.
Estalactites e estalagmites são instâncias sem o patch (como antes); o capim é
identificado pela **raiz da instância**, então o vento de
[[MELHORIA-20261105-vento-no-capim]] não faz o realce piscar na ponta do tufo
([[MELHORIA-20261201-capim-por-chunk]]).

### Números

Pesos lidos do GLSL gerado e aplicados às cores de referência (valores 0–255 já
no espaço de saída; o teste faz exatamente esta conta):

| superfície | antes (10% chato) | miolo 0,07 | aresta 0,34 |
| --- | --- | --- | --- |
| pedra na caverna 26/26/26 | 48/48/48 | 42/42/42 | 103/103/103 |
| pedra à noite 64/64/64 | 83/83/83 | 77/77/77 | 129/129/129 |
| bloco de grama 89/122/77 | 106/136/94 | 101/132/89 | 145/167/137 |
| areia no sol 230/224/204 | 232/227/209 | 231/227/208 | 238/235/221 |
| lã branca 242/242/242 | 244/244/244 | 243/243/243 | 245/245/245 |
| teto de arte 245/245/245 | **246/246/246** | 245/245/245 | 245/245/245 |

Leituras: na caverna o miolo desce de 48 para 42 (o grão da pedra volta a
aparecer) enquanto a aresta vai a 103 — o alvo fica **mais** identificável no
breu, não menos. No sol a areia praticamente não muda (+1) e só o contorno
aparece (+8); a lã branca e qualquer superfície no teto de arte param em 245,
porque o headroom corta o peso — o estouro de 246 do passe antigo sumiu.

Espessura aparente do contorno (FOV 75°, 720 px de altura): 18,8 px a 1 bloco,
9,4 px a 2, 4,7 px a 4 e 2,3 px a 8 — ou seja, sempre 4% da face, fino de perto
e visível no limite do alcance.

Custo: ~8 operações aritméticas por fragmento, **dentro do `if` que só os
fragmentos do voxel apontado entram**. Zero texture fetch, zero geometria, zero
draw call, zero alocação por quadro (o caminho por quadro continua sendo um
`center.set`).

## Arquivos afetados

- [[world-block-selection.js]] — constantes exportadas, função de peso injetada
  no fragment shader, `mix` usando o peso, chave de programa `-v3`. O vertex
  shader e a máscara não mudaram.
- `tests/block-selection-highlight.test.mjs` (novo) — 8 testes: centro do voxel,
  faixas de projeto, GLSL gerado, tint do capim, encadeamento com a luz de
  tocha, números do peso (miolo/aresta/teto), hitbox customizada (chunk, porta,
  cama, tocha nas quatro orientações, capim instanciado) e o contrato de custo
  (600 quadros sem alocação e sem draw call novo).
- [[docs/melhorias/MELHORIA-20261203-selecao-branca.md]] — os "16% de branco"
  estavam desatualizados havia duas revisões; o texto agora descreve o esquema
  miolo + contorno e aponta para esta melhoria.
- `tools/test-terrain-light.mjs` — a sonda WebGL ganharia um pixel de contorno a
  cada 16 px (menos de um pixel por bloco em 32×32), então o miolo passou a ser
  amostrado no centro da célula e foi acrescentada uma sonda de 256×256 que
  compara a placa com o alvo marcado e com ele limpo: devolve a caixa da região
  que mudou, quantos pixels mudaram e o valor mais escuro/mais claro dentro dela.
- `tools/test-online-browser.py` — a partida em dois navegadores fixava
  `base + (255 - base) * 0.10`; agora lê `BLOCK_SELECTION_FILL` e
  `BLOCK_SELECTION_EDGE` do próprio módulo e cobra o miolo, o contorno saturado e
  uma região de exatamente 128×128 px (um bloco, nenhum vizinho).
- `index.html` — hash de cache do módulo re-carimbado por `npm run stamp`.

## Validação

- `npm run stamp` → `carimbado: index.html` (o conteúdo de
  [[world-block-selection.js]] mudou).
- `npm run check` → **459/459** arquivos de sintaxe ok e importmap em dia.
- `npm test` → **1813/1813** (eram 1805; +8 do arquivo novo). Nenhum teste
  existente precisou ser reescrito: [[tests/grass-lighting.test.mjs]] continua
  batendo com `gl_FragColor.rgb *= 1.10` e
  [[tests/sand-connection.test.mjs]] continua vendo `uSelectionCenter` na
  ordem certa do encadeamento.
- O teste novo lê os literais **do GLSL gerado** (não das constantes), então
  trocar um número sem trocar o shader — ou o contrário — quebra a suíte. Ele
  também afirma o que o enunciado pedia em termos do que existe aqui:
  preenchimento ≤ 0,15 (0,07), contorno em 0,28–0,40 (0,34), nenhum canal acima
  de 245/255 nas seis superfícies de referência, máscara estrita sem vazamento
  para os cinco vizinhos testados, e a cena com um único drawable antes e depois
  de 600 quadros de `updateBlockSelection`.
- GPU de verdade, no CI (`tools/test-terrain-light.mjs` chamado por
  `tools/test-online-browser.py`): a região que o destaque altera mede
  **128×128 px numa sonda de 256** — um bloco de lado, 16384 pixels, nenhum
  vizinho — e os valores lidos do framebuffer batem com `base + (255 - base) ×
  0,07` no miolo e `× 0,34` no canto, com `renderer.info.render.calls == 1`
  antes e depois. `neighbor` e `cleared` continuam iguais ao `baseline`.
- Olho nu, seguindo [[TESTE-EM-NAVEGADOR]]: mirar pedra e minério numa caverna
  sem tocha (o alvo aparece pelo contorno, não por virar um cubo aceso), areia e
  lã branca ao meio-dia (nada estoura, o detalhe continua), vidro e folhas
  (o recorte alfa continua recortado), porta e cama (só a célula apontada),
  tocha colocada nas quatro orientações (o cabo continua legível) e capim no
  vento (o verde não lava e o realce não pisca na ponta).
