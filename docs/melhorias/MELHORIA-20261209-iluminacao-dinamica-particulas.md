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

> **Revisão do mesmo dia.** A primeira versão desta melhoria compunha o canal
> celeste com um piso fixo (`0.20 + 0.80·sky`) e uma tinta derivada do céu. O piso
> vinha de `setVoxelObjectLight`, que é multiplicador de materiais **Lambert** —
> aplicá-lo num `MeshBasicMaterial` fazia o farelo brilhar no breu da caverna
> ([[BUG-20261209-particulas-claras-caverna-fechada]]). O que vale é a fórmula
> abaixo, já corrigida: o canal celeste é a curva do `world-mesher.js` vezes a
> **irradiância real das luzes da cena**, e a tinta do ciclo vem dessas luzes, não
> de uma paleta derivada.

### `world-particle-lighting.js` (novo, puro)

Composição dos três canais em JavaScript, escrevendo sempre num `out` do chamador:

```js
ambient = [ mix(hemi.groundColor, hemi.color, 0.5) · hemi.intensity
          + sun.color · sun.intensity · 0.5 ] · RECIPROCAL_PI

luzRGB  = (0.18 + 0.82·skyLight) · ambient                       // canal celeste
        + 0.86 · voxelWarmLight(screen(blockLight·tremor, calorDaMão))
```

- `sceneAmbientInto(lights, out)` — a irradiância média que um cubo girando no ar
  recebe das **luzes reais da cena** (`hemiLight`/`sunLight`, que
  [[world-sky.js]] escreve a cada quadro), já convertida para o espaço de um
  material sem luzes: hemisférica na média das seis orientações (`0.5·dotNL + 0.5`
  → `0.5`), sol/lua com o peso do hemisfério visível, tudo vezes o
  `RECIPROCAL_PI` do `BRDF_Lambert` do three r160. Ler as luzes em vez de derivar
  uma paleta traz de graça o ciclo do dia, o crepúsculo dourado, a noite azul-fria,
  a chuva, a tempestade e o mergulho — e sem luzes devolve preto, nunca um
  fallback diurno.
- `particleLightInto(input, out)` — o vetor RGB de luz de uma partícula. O canal
  celeste é a curva do `world-mesher.js` (`0.18 + 0.82·skyLight`, com `ao = 1`
  porque um fragmento solto não tem canto para ocluir) vezes aquela irradiância —
  ou seja, **a mesma conta da parede** de onde o estilhaço saiu. O canal artificial
  usa a curva âmbar do projeto e o peso `0.86` do emissivo do terreno; a tocha da
  mão entra composta com ele pelo mesmo `screen` do avatar
  (`1 − (1 − block)·(1 − held)`), então duas fontes quentes não somam energia sem
  limite. Acima do teto os três canais escalam juntos: a matiz quente sobrevive em
  vez de estourar em branco (a saída de `CRACK_TUNING.lightCeiling` no decalque).
- `lightLevelOrZero(value)` — a única porta de entrada de nível de luz: `NaN`,
  `Infinity`, `null`, célula ausente, luz ainda não propagada **e** valor fora de
  0..1 viram `0`. `clamp01` sozinho não serve: `clamp01(Infinity) === 1` acende um
  sol onde não há leitura.
- `heldTorchWarmthAt(held, x, y, z)` — calor 0..0,72 que a tocha segurada entrega
  à partícula: candela tremulante real × `heldLightAttenuation` (o ramo físico do
  three, `decay 0.82` e corte suave em 13,5 blocos) × o teto de `heldLightWarmth`.
  A um bloco dá 0,66; a 6, ainda há calor; além do corte, zero. A guarda é
  estrita: só `active === true` **e** candela `> 0` iluminam — item que não é
  tocha, tocha guardada e mão debaixo d'água ficam em zero.
- `brightestExposedLight(readLight, isSolidAt, x, y, z, out, scratch)` — luz de
  **nascimento da quebra**: o voxel recém-liberado ainda lê 0 (a propagação
  regional só chega nos próximos quadros), então a leitura é combinada com o
  **máximo** das seis faces vizinhas não seladas. É o que garante que nenhum
  estilhaço nasça preto num campo ensolarado — e uma caverna selada continua
  escura, sem luz inventada.
- `PARTICLE_LIGHT_TUNING` — piso/vão do canal celeste (os do mesher), os pesos da
  média de orientação (`hemiMix`, `sunWeight`), o peso do quente, o teto e o
  intervalo de reamostragem (1/12 s). Fonte de verdade dos testes, que leem o
  piso/vão do **fonte** de `world-mesher.js`: mudar lá sem mudar aqui cobra.

### `world-sky.js` — as cores e as curvas do ciclo, exportadas

`SKY_SUNSET_HEX` (`0xffb070`) e `SKY_MOON_HEX` (`0x8fa6ff`) passam a ser as
constantes que o próprio céu usa (`warmLight`, `moonLight`, `hemiSkyDusk`), e
`skyDaylightAt`/`skyTwilightAt` (com `SKY_DAY_EDGES`/`SKY_TWILIGHT_EDGES`) são as
mesmas curvas do `update` (`smoothstep(-0.12, 0.28, elevação)` e
`1 − smoothstep(0.025, 0.32, |elevação|)`).

A tinta da luz celeste **não** é derivada aqui: ela já está nas luzes que o céu
escreve (`hemiLight.color`/`groundColor`/`intensity`, `sunLight.color`/`intensity`),
e é delas que `sceneAmbientInto` lê. A primeira versão desta melhoria tinha um
`skyLightTintInto` com saturação própria — saiu, porque seria uma segunda paleta
concorrendo com o céu:

| hora (`worldTime`) | hemisférica | intensidade | sol/lua |
| --- | --- | --- | --- |
| meio-dia (0,25) | `#ffffff` | 0,80 | `#ffffff` 0,62 |
| sol baixo (0,03) | `#f6d4c2` | 0,71 | `#ffe7d9` 0,61 |
| crepúsculo (0,50) | `#ffb070` | 0,35 | `#ffba88` 0,06 |
| noite (0,75) | `#2a3d66` | 0,22 | `#8fa6ff` 0,14 |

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

- **Cor base pura em `Float32Array`, sempre em linear**: `baseRGB` guarda o albedo
  de cada fragmento — o hex do catálogo via `setHex` (que o three converte de
  sRGB), a cor do bicho, ou a paleta do tile nas lascas via
  `setRGB(r/255, g/255, b/255, THREE.SRGBColorSpace)`. A luz nunca é assada no
  albedo de novo, e nenhum valor sRGB entra cru no espaço de trabalho linear (o
  `ColorManagement` inflaria ~2,4× na saída).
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
- **Cor na GPU antes do primeiro quadro**: material novo nasce **preto** (o padrão
  do three é branco), `warmupMaterials()` devolve materiais escuros em vez de
  pintados, e `scene.add(mesh)` vem **depois** da escrita de cor nos dois caminhos
  — um fragmento reciclado carrega a cor do anterior, e nenhum caso pode aparecer
  num quadro com a cor errada.
- **Leitura de luz não confiável**: `readLightInto()` zera o `out` antes de cada
  leitura e passa tudo por `lightLevelOrZero`, então célula ausente, luz ainda não
  propagada, `NaN`, `Infinity` ou nível fora de 0..1 viram `0` — nunca sol.
- **Novos getters**: `materialCount`, `freeSlotCount` e `baseColorAt(i)` — o que os
  testes usam para provar teto, reuso e albedo puro.

### `src/core/game.js` — as quatro entradas do mundo

`createBreakParticleSystem` recebe `readLight` (a mesma `sampleVoxelLight` com o
`readObjectLight` dos chunks que criaturas e decalque usam), `getSceneLights` (o
retrato de módulo `particleSceneLights`, preenchido com `hemiLight`/`sunLight`
quando o céu os cria — as luzes **reais**, lidas uma vez por quadro), `getHeldLight`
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

Números depois de [[BUG-20261209-particulas-claras-caverna-fechada]] — a referência
é a parede/chão que o próprio `world-mesher.js` + Lambert renderiza no mesmo lugar
(sRGB 8 bits, com o albedo do catálogo):

| cenário | hora | estilhaço | lasca | terreno de referência |
| --- | --- | --- | --- | --- |
| campo aberto, grama | meio-dia | `51·85·37` | `44·69·27` | topo `72·117·53`, lado `47·77·33` |
| campo aberto, grama | crepúsculo | `26·30·3` | `22·23·2` | — |
| campo aberto, grama | noite | `3·13·7` | `2·9·4` | — |
| caverna fechada, pedra | meio-dia | `23·23·23` | `22·23·23` | `23·23·23` |
| caverna fechada, pedra | crepúsculo | `9·4·2` | `9·4·2` | `9·4·2` |
| caverna fechada, pedra | noite | `1·1·3` | `1·1·3` | `1·1·3` |
| caverna + tocha na parede (`blockLight` 14) | noite | `108·85·52` | `108·85·53` | âmbar |
| caverna + tocha na mão a 1 bloco | noite | `69·65·34` | `91·74·42` | — |
| caverna + tocha na mão a 4 blocos | noite | `29·23·12` | `35·24·12` | — |

Sem tocha nenhuma, o farelo **é** o breu da pedra — some com a parede, como deve.
Basta uma tocha (na mão ou na parede) para ele aparecer em âmbar, caindo com a
distância.

## Arquivos afetados

- `world-particle-lighting.js` — **novo**: a irradiância das luzes da cena, os três
  canais, o calor da tocha da mão por distância, a sanitização de nível e a
  amostragem de nascimento sem luz inventada;
- `world-break-particles.js` — cor base em `Float32Array`, pool de fragmentos com
  reuso, luz no nascimento e reiluminação por quadro; saem o cache quantizado e a
  luz assada;
- `world-sky.js` — `SKY_SUNSET_HEX`/`SKY_MOON_HEX`, `SKY_DAY_EDGES`/
  `SKY_TWILIGHT_EDGES` e `skyDaylightAt`/`skyTwilightAt` exportados e usados pelo
  próprio `update`; as luzes da cena continuam sendo a única tinta do ciclo;
- `world-lighting-effects.js` — `warmLightRGB`, `WARM_LIGHT_WEIGHT`,
  `TORCH_FLICKER` e `torchFlickerAt`, amarrados ao GLSL existente;
- `src/core/game.js` — `readLight`/`getSceneLights`/`getHeldLight`/`getTime` no
  pool, `particleSceneLights`, `readParticleHeldLight` e `emitMiningChips` sem
  amostragem própria;
- `tests/break-particles-lighting.test.mjs` — **novo**: 22 testes do contrato;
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
- `npm test`: **1857/1857** (baseline 1835 + os 22 desta suíte), estável em seis
  rodadas seguidas do subconjunto de partículas/luz (75/75);
- `tests/break-particles-lighting.test.mjs`, os 22 — os números vêm de
  `PARTICLE_LIGHT_TUNING`, `HIT_CHIP_TUNING` e do **fonte** de `world-mesher.js`,
  e as luzes vêm do céu real (`createWorldSkySystem`), não de valores decorados:
  1. *a partícula é a parede* — piso/vão lidos do mesher e igualdade com
     `albedo × vColor × irradiância` em quatro horas × caverna e superfície;
  2. *caverna fechada sem tocha não é clara* — a regressão de
     [[BUG-20261209-particulas-claras-caverna-fechada]] em números, estilhaço e lasca;
  3. *nenhuma luz da cena vaza* — `MeshBasicMaterial` sem `vertexColors`/`map`/
     emissivo, e luzes fortes jogadas na cena não movem a cor;
  4. *sem luzes da cena, escuro* — `skyLight` 15 sem luzes dá preto (nunca
     fallback diurno), e `NEUTRAL_SCENE_LIGHTS` vale exatamente 1;
  5. *leitura inválida vira 0* — `NaN`, `Infinity`, `-Infinity`, `undefined`,
     `null`, `-3`, `7`, `'15'`, `{}` e um `readLight` que não escreve nada;
  6. *cor na GPU antes do primeiro quadro* — materiais do pré-aquecimento pretos e
     `scene.add` embrulhado para provar que nenhum fragmento entra branco;
  7. *paleta em linear* — cada cor gravada é um texel convertido de sRGB, e o
     valor cru inflado está ausente;
  8. *os três canais* — sol, noite azul-fria, breu de caverna, tocha na parede
     quente e 2,5× o breu, tocha da mão quente e 2× o breu a um bloco, contribuição
     nula além do corte;
  9. *a mão por distância e a guarda estrita* — calor monotônico 0,5 → 2 → 6 → 12
     blocos, zero além do corte, teto 0,72 do avatar, e `active` falso/`undefined`/
     `1` ou candela 0 não iluminam;
  10. *a curva quente é a do shader* — `(1; 0,624; 0,242)` em nível 1, zero em 0,
     monotônica e âmbar, peso 0,86, marcos e ganho no GLSL, coeficientes do tremor
     amarrados entre GLSL e constante (±5%, variação < 0,12);
  11. *a composição* — piso do mesher no breu, `piso + vão = 1`, emissivo quente
     puro sem céu, e teto que escala os três canais preservando a matiz;
  12. *reiluminação em voo* — estilhaço caindo da entrada iluminada para o poço:
     mesmo material, luminância a menos de 45%, valores intermediários e o breu da
     parede no fundo do poço;
  13. *luz que muda sem a partícula se mover* — tocha acesa e apagada na parede,
     nos dois sentidos, dentro do intervalo de reamostragem;
  14. *a mão reilumina por posição* — a chama se aproximando clareia
     monotonicamente um estilhaço parado no mesmo voxel, o relógio faz a cor
     respirar, e apagar devolve exatamente o breu;
  15. *nascimento sem luz inventada* — voxel recém-liberado no escuro com vizinhos
     ao sol dá doze estilhaços claros; a função pura herda o vizinho exposto,
     respeita a face selada, mantém a caverna selada escura e devolve `0` sem leitor;
  16. *zero alocação em regime* — sonda que embrulha `Vector3`, `Mesh`,
     `MeshBasicMaterial` e `Color`: pool saturado no teto e devolvido com `clear()`,
     60 rodadas medidas (quebra + golpe em bicho + lascas, 40 quadros cada = 2 400)
     não criam **nenhum** objeto; todo material é `MeshBasicMaterial` com
     `toneMapped` ligado (o Brilho continua valendo) e `getSceneLights` é chamado
     uma vez por quadro, não uma por partícula;
  17. *a luz das lascas é do lado de fora da face* — a mesma face voltada para o
     sol lasca clara, e voltada para o breu lasca escura, com a mesma paleta;
  18. *o ciclo inteiro* — manhã, meio-dia, poente e noite em ordem estrita de
     intensidade, com o poente dourado, a noite fria e o meio-dia neutro;
  19. *o clima* — chuva forte escurece o farelo e o mergulho o azula, lidos das
     luzes reais;
  20. *Partículas off* — nada nasce, nenhuma leitura de luz é gasta, e religar volta;
  21. *sem `readLight`* — a cor base pura do catálogo e do bicho continua exata
     (`getHex()`), preservando ferramentas e testes antigos;
  22. *empacotamento* — os dois módulos no importmap e no `MINIMUM_SHELL`, o jogo
     injetando os quatro canais (inclusive `particleSceneLights.hemi/sun`) e a
     guarda da tocha no lugar;
- `tests/break-particles.test.mjs`, `tests/gravel-block.test.mjs` e
  `tests/mob-hit.test.mjs` seguem verdes **sem nenhuma alteração**: física, octantes,
  os três remanescentes no chão, o material do terreno no cascalho com os recortes do
  tile e as cores exatas do catálogo/bicho;
- `tests/mining-hit-chips.test.mjs` (6) e `tests/block-break-cracks.test.mjs` (16)
  verdes; dos seis de lasca só o `setup()` ganhou `NEUTRAL_SCENE_LIGHTS` (a
  irradiância neutra que substitui a hora do dia naquele arquivo) e o trecho do
  cache de materiais virou o contrato do pool, porque o cache por luz quantizada
  deixou de existir — os asserts de cadência do golpe, origem na normal,
  tamanho/contagem, cone + gravidade + vida, Partículas off e paleta fiel continuam
  como estavam;
- toda a suíte de luz e céu (`point-lights`, `player-torch-lighting`,
  `vertex-torch-lighting`, `light-dither`, `light-region`, `sky-climate`,
  `sky-depth`, `brightness`, `held-torch`, `placed-torches`, `grass-lighting`) verde
  sem alteração.

Relacionados: [[BUG-20261209-particulas-claras-caverna-fechada]] (a correção que
fechou esta melhoria: paridade com a parede, paleta em linear e nada de luz
inventada), [[MELHORIA-20261209-lascas-batida-mineracao]] (o farelo de cada
batida, que agora herda esta luz),
[[MELHORIA-20261209-animacao-rachaduras-quebra]] (o decalque e a sua fórmula de
sombra), [[MELHORIA-20261208-calibracao-luz-tocha-equipada]] (a régua da tocha da
mão que `heldTorchWarmthAt` reaproveita), [[GUIA-DE-ARTE]] §13 (PRNG e cor sem
estouro).
