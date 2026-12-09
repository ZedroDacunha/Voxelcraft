---
data: 2026-12-09
status: implementado
tipo: gráficos e arte
esfera: mundo
arquivos_principais:
  - world-particle-lighting.js
  - world-break-particles.js
  - src/core/game.js
  - world-lighting-effects.js
  - world-sky.js
  - tests/break-particles-lighting.test.mjs
tags: [iluminacao, particulas, mineracao, tocha, ciclo-dia-noite, performance, arte]
---

# Iluminação dinâmica das partículas de quebra e das lascas de batida

9 de dezembro de 2026 · Estilhaços e lascas deixam de ser escurecidos por um fator
neutro e passam a responder ao **ambiente em que voam**: a cor do céu no ciclo
dia/crepúsculo/noite, o âmbar das tochas colocadas e das fornalhas com o tremor da
chama, e a tocha segurada na mão do jogador atenuada pela distância. Um estilhaço
que sai da entrada iluminada da caverna e cai no poço **escurece durante a queda**;
uma lasca que salta perto da tocha da mão **esquenta com ela**. O pedido original
vivia em `feat/iluminacao-dinamica-particulas-quebra`; esta sessão trabalha na
branch fixa `arena/a0130f3c-voxelcraft`, então o nome pedido fica registrado aqui,
no commit e no corpo do PR.

## Contexto

O pool de fragmentos ([[world-break-particles.js]]) tinha dois regimes de luz,
nenhum dos dois dinâmico:

- **Quebra completa e golpe em bicho**: `MeshLambertMaterial` com a cor do
  catálogo, iluminado só pelas luzes da cena (hemisférica, sol/lua e a PointLight
  da mão). O `skyLight`/`blockLight` do voxel não entrava na conta — numa caverna
  com tochas na parede, onde **não existe PointLight** (a luz das tochas é
  assada nos vértices dos chunks), os estilhaços ficavam praticamente pretos; e a
  um palmo de uma tocha eles não esquentavam.
- **Lascas de batida** ([[MELHORIA-20261209-lascas-batida-mineracao]]): a luz era
  amostrada **uma vez**, no nascimento, quantizada em 7 passos e assada no
  material (`chipMaterials` por `bloco|face|cor|skyQ|blockQ`). A lasca congelava
  aquela luz até morrer: saltava de uma parede escura para perto da tocha e
  continuava escura. O cache por chave também existia para não alocar material por
  lasca — o que travava a cor por partícula.

E o escurecimento era **cinza chapado**: um único fator escalar multiplicando o
albedo (`0.20 + 0.80·sky` em `setVoxelObjectLight`, `0.18 + 0.82·sky` em
`crackShadeInto`). O mundo em volta tem tinta — o céu difuso é branco ao
meio-dia, dourado no crepúsculo (`0xffb070`) e azul-frio na noite (`0x2a3d66`,
com a lua em `0x8fa6ff`) — mas as partículas escureciam neutras, então o farelo
não pertencia à luz do lugar.

O repo já tinha todas as peças certas, cada uma de um lado: a curva perceptual
âmbar em GLSL (`voxelWarmLight`, [[world-lighting-effects.js]]), a calibração da
tocha segurada com atenuação e tremor ([[world-point-lights.js]]), a composição
screen de avatar/manga/item ([[player-lighting.js]]), as tintas do ciclo do dia
([[world-sky.js]], alimentado por [[world-clock.js]]) e a amostragem trilinear de
voxel (`sampleVoxelLight`, [[world-lighting.js]]). Faltava quem as combinasse para
um fragmento de 5 cm que vive 0,3 s — sem shader novo, sem draw call a mais e sem
alocar nada por quadro.

## O que mudou

### `world-particle-lighting.js` (novo, puro)

Composição dos três canais em JavaScript, escrevendo sempre num `out` do chamador:

```js
luzRGB = (0.20 + 0.80·sky·daylightForObjects(day)) · tintaDoCéu(day, elevation)
       + 0.86 · voxelWarmLight(screen(blockLight·tremor, calorDaMão))
```

- `particleLightInto(input, out)` — o vetor RGB de luz de uma partícula. O canal
  celeste usa a **mesma curva de intensidade** dos objetos soltos do jogo
  (`0.20 + 0.80·sky`, de `setVoxelObjectLight`) e o fator solar/lunar de
  `daylightForObjects`; o que é novo é a **tinta** no lugar do neutro. O canal
  artificial usa a curva âmbar do projeto e o peso `0.86` do shader de objetos; a
  tocha da mão entra composta com ele pelo mesmo `screen` do avatar
  (`1 − (1 − block)·(1 − held)`), então duas fontes quentes não somam energia sem
  limite. Acima do teto os três canais escalam juntos: a matiz quente sobrevive em
  vez de estourar em branco (a saída de `CRACK_TUNING.lightCeiling` no decalque).
  A soma é algebricamente a que o shader de objetos já faz — com tinta no céu e a
  mão por distância —, então estilhaço, drop, criatura e avatar continuam lendo
  como a mesma matéria sob a mesma luz.
- `heldTorchWarmthAt(held, x, y, z)` — calor 0..0,72 que a tocha segurada entrega
  à partícula: candela tremulante real × `heldLightAttenuation` (o ramo físico do
  three, `decay 0.82` e corte suave em 13,5 blocos) × o teto de `heldLightWarmth`.
  A um bloco dá 0,66; a 6, ainda há calor; além do corte, zero.
- `brightestExposedLight(readLight, isSolidAt, x, y, z, out, scratch)` — luz de
  **nascimento da quebra**: o voxel recém-liberado ainda lê 0 (a propagação
  regional só chega nos próximos quadros), então a leitura é combinada com o
  **máximo** das seis faces vizinhas não seladas. É o que garante que nenhum
  estilhaço nasça preto num campo ensolarado — e uma caverna selada continua
  escura, sem luz inventada.
- `PARTICLE_LIGHT_TUNING` — piso/vão do canal celeste, peso do quente, teto e o
  intervalo de reamostragem (1/12 s). Fonte de verdade dos testes.

### `world-sky.js` — a tinta do céu vira função pura

`SKY_SUNSET_HEX` (`0xffb070`) e `SKY_MOON_HEX` (`0x8fa6ff`) passam a ser as
constantes que o próprio céu usa (`warmLight`, `moonLight`, `hemiSkyDusk`), e
`skyDaylightAt`/`skyTwilightAt` são as mesmas curvas do `update`
(`smoothstep(-0.12, 0.28, elevação)` e `1 − smoothstep(0.025, 0.32, |elevação|)`).
Por cima, `skyLightTintInto(day, twilight, out)` compõe a tinta na mesma ordem do
céu (noite → dia, e o crepúsculo por cima) e devolve **matiz normalizada pelo
canal mais forte**, convertida de sRGB para linear e misturada com branco em
`SKY_TINT_SATURATION = 0.55` — o suficiente para o tom existir sem virar filtro:

| hora | elevação | tinta RGB (linear) |
| --- | --- | --- |
| meio-dia | 0,958 | `1,000 · 1,000 · 1,000` (o branco de sempre) |
| crepúsculo | 0,00 | `1,000 · 0,689 · 0,539` (dourado suave) |
| noite | −0,958 | `0,601 · 0,660 · 1,000` (azul-frio lunar) |

Não há duas contas de céu no projeto: o céu continua desenhando com os mesmos
hex, e as partículas bebem da mesma fonte.

### `world-lighting-effects.js` — a curva âmbar sai do shader

`warmLightRGB(level, out)` é a tradução termo a termo de `voxelWarmLight`
(os três marcos `0.392/0.091/0.014` → `0.888/0.319/0.068` → `1.0/0.624/0.242`, os
dois `smoothstep` e o ganho `t·(0.72 + 0.28t)`), para quem precisa da temperatura
quente **sem shader**. Em `1.0` devolve exatamente `(1; 0,624; 0,242)` — o núcleo
`#ffcf87` do GLSL. Junto vêm `WARM_LIGHT_WEIGHT = 0.86` (o peso do emissivo no
shader de objetos) e `TORCH_FLICKER` + `torchFlickerAt(time)`, o envelope
`1 + 0.035·sin(8,7t) + 0.02·sin(13,1t + 1,2)` que o shader do terreno usa para as
tochas colocadas respirarem (±5%). Os coeficientes são exportados e um teste amarra
os dois lados: se alguém mudar o GLSL sem mudar a constante, a suíte cobra.

### `world-break-particles.js` — pool com cor por fragmento

- **Cor base pura em `Float32Array`**: `baseRGB` guarda o albedo de cada fragmento
  (o hex do catálogo convertido para linear, a cor do bicho, ou a paleta do tile
  nas lascas). A luz nunca é assada no albedo de novo.
- **Um material por fragmento, com pool de reuso**: a luz é por partícula, então
  material compartilhado por tipo (ou por chave de luz quantizada) não serve mais.
  Malha, material, registro e `Vector3` de velocidade vêm de `freeSlots` e voltam
  para lá quando o fragmento morre (`releaseSlot` devolve o material próprio e
  desfaz até o atalho do cascalho). O teto é `maxParticles` (150) e o desenho é
  todo `MeshBasicMaterial` — **um programa só**, e a luz vem do voxel/céu/mão em
  vez das luzes da cena, para a tocha da mão não ser contada duas vezes.
- **Buffers de luz por slot**: `lightSky`/`lightBlock` (Float32Array), `voxelX/Y/Z`
  (Int32Array) e `sampleAge`. A remoção desloca todos com `copyWithin`, na mesma
  ordem do `splice` do array de partículas.
- **Reiluminação em voo**: `relight(i, slot, dt)` roda depois da física, a cada
  quadro. A leitura dos oito cantos do voxel fica em cache e só repete quando o
  fragmento **muda de voxel** ou vence o intervalo de 1/12 s — que é o que pega a
  luz que mudou sem ele se mover (tocha colocada/quebrada, propagação regional
  depois da quebra). A contribuição da tocha da mão usa a distância exata e entra
  sempre, então a cor é refeita de verdade a cada quadro, na posição atual.
- **Nascimento**: a quebra usa `brightestExposedLight` no voxel liberado; as
  lascas amostram **no próprio ponto de nascimento** (`hit.point` deslocado
  `0,03–0,05` na normal, do lado de fora da face) — a lasca herda a luz do lado em
  que a face foi atingida, não a do bloco; o golpe em bicho amostra na posição do
  animal.
- **Remoções**: `quantizeLight`, o cache `chipMaterials`, `chipMaterial`,
  `chipMaterialCount`, `HIT_CHIP_TUNING.lightSteps` e o import de `crackShadeInto`
  (a luz não é mais quantizada nem assada; o decalque continua com a sua).
  `spawn(...)` ganha luz e `warmupMaterials()` devolve materiais do pool em vez de
  materiais dedicados. O caminho do **cascalho** segue intocado: ele desenha com o
  material do terreno (os recortes do atlas), que é compartilhado com os chunks,
  então é o único que não recebe luz própria.
- **Novos getters**: `materialCount`, `freeSlotCount` e `baseColorAt(i)` — o que os
  testes usam para provar teto, reuso e albedo puro.

### `src/core/game.js` — as quatro entradas do mundo

`createBreakParticleSystem` recebe `readLight` (a mesma `sampleVoxelLight` com o
`readObjectLight` dos chunks que criaturas e decalque usam), `getSkyState`
(`worldSky`, com `day`/`elevation` do ciclo), `getHeldLight`
(`readParticleHeldLight`) e `getTime` (`performance.now()·0.001`, o relógio do
tremor). `readParticleHeldLight` lê o **retrato reutilizado** da PointLight real da
mão — posição já no espaço do mundo, candela já tremulante, `distance`/`decay` já
calibrados — num objeto de módulo: nada de objeto novo por quadro, e mergulhada ou
guardada (`intensity === 0`) a contribuição some sozinha.

`emitMiningChips` ficou menor: quem amostra a luz das lascas agora é o pool, no
ponto exato de nascimento (antes o jogo amostrava o voxel vizinho à face e
pré-multiplicava pelo fator solar, o que aplicaria o ciclo duas vezes).

**Brilho** (Gráficos) continua entrando pela gama de `world-brightness.js` no
`CustomToneMapping` do renderer, que vale para todo material — nenhum material do
pool desliga `toneMapped`. **Partículas** (Gráficos → Efeitos) continua cortando o
nascimento no topo de `spawn`/`spawnHitChips`; com o pool vazio, o `update` não
amostra luz nenhuma.

### Calibração medida

Albedos reais do catálogo, luz resultante escrita no material (sRGB 8 bits):

| cenário | cor do estilhaço |
| --- | --- |
| grama ao meio-dia, campo aberto | `106 · 168 · 79` (o albedo puro: luz `(1,1,1)`) |
| grama no pôr do sol | `78 · 105 · 41` (dourado, 62% do meio-dia) |
| grama à noite, céu aberto | `48 · 84 · 46` |
| pedra na caverna, no breu | `43 · 46 · 57` (sombra azulado, nunca preto) |
| pedra na caverna + tocha na parede | `109 · 87 · 72` (âmbar, 4× o breu) |
| minério + tocha na mão a 1 bloco | `79 · 88 · 84` (2× o mesmo minério a 5 blocos) |

## Arquivos afetados

- `world-particle-lighting.js` — **novo**: os três canais, o calor da tocha da mão
  por distância e a amostragem de nascimento sem preto;
- `world-break-particles.js` — cor base em `Float32Array`, pool de fragmentos com
  reuso, luz no nascimento e reiluminação por quadro; saem o cache quantizado e a
  luz assada;
- `world-sky.js` — constantes de tinta exportadas e `skyLightTintInto`/
  `skyDaylightAt`/`skyTwilightAt` puros, usados também pelo céu;
- `world-lighting-effects.js` — `warmLightRGB`, `WARM_LIGHT_WEIGHT`,
  `TORCH_FLICKER` e `torchFlickerAt`, amarrados ao GLSL existente;
- `src/core/game.js` — `readLight`/`getSkyState`/`getHeldLight`/`getTime` no pool,
  `readParticleHeldLight` e `emitMiningChips` sem amostragem própria;
- `tests/break-particles-lighting.test.mjs` — **novo**: 16 testes do contrato;
- `tests/mining-hit-chips.test.mjs` — o trecho do cache de materiais por chave de
  luz virou o contrato do pool (teto de uma batida, morte devolve o fragmento,
  luz nova não cria material, geometria única);
- `service-worker.js` — `world-particle-lighting.js` e `world-break-particles.js`
  no `MINIMUM_SHELL`, `CACHE_VERSION` `v64 → v65`;
- `index.html` — carimbos do importmap (`npm run stamp`).

[[world-held-torch.js]] foi lido e **não** mudou: a arte e a animação da chama
(`fireFlick`, 8/14/22 rad/s) continuam lá, e a luz que as partículas usam é a
PointLight calibrada de [[world-point-lights.js]], que respira com as mesmas três
senoides — a lasca oscila junto com a chama em vez de bater contra ela.

## Validação

- `npm run check`: **464/464** arquivos (sintaxe + importmap/carimbos em dia);
- `npm test`: **1851/1851** (baseline 1835 + os 16 novos), estável em oito rodadas
  seguidas depois que a saturação do pool deixou de depender de sorteio;
- `tests/break-particles-lighting.test.mjs`, os 16:
  1. *os três canais* — meio-dia neutro (luz `(1,1,1)`), noite com menos da metade
     da luminância **e** azul-fria, breu de caverna abaixo da noite aberta, tocha
     na parede quente (`r > g > b`) e 2,5× o breu, tocha da mão quente e 2× o breu
     a um bloco, e contribuição nula além do corte;
  2. *a mão por distância* — calor monotônico 0,5 → 2 → 6 → 12 blocos, zero além do
     corte, teto de 0,72 do avatar, tocha apagada não ilumina;
  3. *a tinta vem do céu* — branco exato ao meio-dia, dourado no crepúsculo, lunar
     na noite, e o fonte de `world-sky.js` usando as mesmas constantes e curvas;
  4. *a curva quente é a do shader* — `(1; 0,624; 0,242)` em nível 1, zero em 0,
     monotônica e âmbar em todo o vão, peso 0,86, marcos e ganho presentes no GLSL,
     coeficientes do tremor amarrados entre GLSL e constante (envelope de ±5%,
     variação total < 0,12);
  5. *a composição* — piso `0.20` no breu, `piso + vão = 1`, teto que escala os três
     canais preservando a matiz quente com céu + parede + mão ligados;
  6. *reiluminação em voo* — estilhaço caindo da entrada iluminada para o poço:
     mesmo material, luminância caindo a menos de 45%, com valores intermediários
     (não um salto de um quadro) e nunca zero;
  7. *luz que muda sem a partícula se mover* — tocha acesa e apagada na parede é
     captada dentro do intervalo de reamostragem, nos dois sentidos;
  8. *a mão reilumina por posição* — a chama se aproximando de 10 para 1 bloco clareia
     monotonicamente um estilhaço parado no mesmo voxel, o relógio andando faz a cor
     respirar, e apagar a tocha devolve exatamente o breu;
  9. *nascimento sem preto* — voxel recém-liberado no escuro com vizinhos ao sol dá
     doze estilhaços claros; a função pura herda o vizinho exposto, respeita a face
     selada e devolve luz neutra sem `readLight`;
  10. *breu absoluto* — nada é `(0,0,0)` e a cor fica abaixo de 30% do albedo;
  11. *zero alocação em regime* — sonda que embrulha `Vector3`, `Mesh`,
      `MeshBasicMaterial` e `Color`: com o pool saturado no teto e devolvido com
      `clear()`, 60 rodadas medidas (cada uma com quebra + golpe em bicho + lascas
      e 40 quadros, 2 400 no total) não criam **nenhum** objeto; todo
      material criado já foi visto vivo, todos são `MeshBasicMaterial` e nenhum
      desliga `toneMapped` (o Brilho continua valendo);
  12. *a luz das lascas é do lado de fora da face* — a mesma face voltada para o sol
      lasca clara, e voltada para o breu lasca escura, com a mesma paleta;
  13. *o ciclo inteiro* — manhã, meio-dia, poente e noite com tonalidades e
      intensidades próprias, e a conta batendo com o fator lunar do repo;
  14. *Partículas off* — nada nasce, nada é alocado, e religar volta com luz;
  15. *sem `readLight`* — a cor base pura do catálogo e do bicho continua exata
      (`getHex()`), preservando ferramentas e testes antigos;
  16. *empacotamento* — os dois módulos no importmap e no `MINIMUM_SHELL`, e o jogo
      injetando os quatro canais;
- `tests/break-particles.test.mjs`, `tests/gravel-block.test.mjs` e
  `tests/mob-hit.test.mjs` seguem verdes **sem nenhuma alteração**: física, octantes,
  os três remanescentes no chão, o material do terreno no cascalho com os recortes do
  tile e as cores exatas do catálogo/bicho;
- `tests/mining-hit-chips.test.mjs` (6) e `tests/block-break-cracks.test.mjs` (16)
  verdes; dos seis de lasca só o trecho do cache de materiais mudou, porque o cache
  por luz quantizada deixou de existir — os asserts de cadência do golpe, origem na
  normal, tamanho/contagem, cone + gravidade + vida, Partículas off e paleta fiel
  continuam como estavam;
- toda a suíte de luz e céu (`point-lights`, `player-torch-lighting`,
  `vertex-torch-lighting`, `light-dither`, `light-region`, `sky-climate`,
  `sky-depth`, `brightness`, `held-torch`, `placed-torches`, `grass-lighting`) verde
  sem alteração.

Relacionados: [[MELHORIA-20261209-lascas-batida-mineracao]] (o farelo de cada
batida, que agora herda esta luz),
[[MELHORIA-20261209-animacao-rachaduras-quebra]] (o decalque e a sua fórmula de
sombra), [[MELHORIA-20261208-calibracao-luz-tocha-equipada]] (a régua da tocha da
mão que `heldTorchWarmthAt` reaproveita), [[GUIA-DE-ARTE]] §13 (PRNG e cor sem
estouro).
