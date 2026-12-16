---
type: bug-report
date: 2026-12-09
status: resolvido
severity: alta
component:
  - "[[world-break-particles.js]]"
  - "[[world-particle-lighting.js]]"
  - "[[world-sky.js]]"
  - "[[game.js]]"
tags:
  - voxelcraft
  - iluminacao
  - particulas
  - mineracao
  - caverna
  - color-management
  - arte
---

# Partículas de quebra e lascas claras dentro de caverna fechada

Pedido original registrado como `fix/particulas-claras-caverna-fechada` (a sessão
trabalha na branch fixa `arena/a0130f3c-voxelcraft`, então o nome pedido fica
aqui, no commit e no corpo do PR).

## Contexto e Sintomas

Depois da [[MELHORIA-20261209-iluminacao-dinamica-particulas]], o farelo passou a
responder ao céu, às tochas colocadas e à tocha da mão — mas continuou **claro
demais onde não há luz nenhuma**: numa caverna fechada (`skyLight === 0`,
`blockLight === 0`, sem tocha na mão) os estilhaços e as lascas apareciam como
pontos cinzentos/azulados flutuando no breu, em vez de sumirem junto com a pedra.
O contraste era pior à noite e mais forte ainda nas lascas de batida, que são as
mais numerosas durante a mineração.

Medido com o three real do `vendor/`, o céu real do jogo e o albedo do catálogo
(valor sRGB de 8 bits que chega à tela, pedra `0x7d7d7d`):

| hora | parede da caverna (mesher + Lambert) | estilhaço antes | lasca antes |
| --- | --- | --- | --- |
| meio-dia | `23·23·23` | `57·57·57` (2,5×) | `87·88·88` (3,8×) |
| crepúsculo | `9·4·2` | `57·47·41` (6×) | `88·73·65` |
| noite | `1·1·3` | `43·46·57` (**14×**) | `68·71·88` (**23×**) |

E não era só na caverna: ao meio-dia, na superfície, o estilhaço saía
`125·125·125` contra `62·62·62` do chão de onde ele veio — ou seja, **mais claro
que o bloco iluminado pelo sol**. A caverna apenas tornava o erro impossível de
ignorar.

## Causa Raiz

Duas contas erradas, ambas do mesmo tipo: um número certo no lugar errado.

**1. O piso celeste era de um material iluminado, aplicado num material sem luz.**
`world-break-particles.js` desenha com `MeshBasicMaterial` — de propósito, para
que nenhuma luz global da cena (hemisférica, direcional, a `PointLight` da mão)
vaze para dentro de uma caverna fechada. Mas a curva de luz vinha de
`setVoxelObjectLight` ([[world-lighting-effects.js]]), `0.20 + 0.80·sky`, que é o
**multiplicador de albedo** de drops, criaturas e avatar — materiais Lambert que
*além disso* recebem a irradiância da cena. Num material básico aquele `0.20`
deixava de ser um piso sobre a luz ambiente e passava a ser **a luz inteira**:
não importava ser noite, estar debaixo d'água ou haver 40 blocos de pedra sobre a
cabeça, o fragmento nunca escurecia além de 0.20.

O terreno faz outra conta. `world-mesher.js` grava
`vColor = ao * (0.18 + sky * 0.82)` e o material do chunk é
`MeshLambertMaterial({ vertexColors: true })`, então a parede termina em
`albedo × vColor × irradiância × RECIPROCAL_PI` (o `BRDF_Lambert` do three r160).
À noite a irradiância da cena despenca (`hemiLight.intensity = 0.22 + 0.58·day`,
mais a lua) e a parede vai a `1·1·3` — enquanto a partícula, que não multiplicava
irradiância nenhuma, ficava em `43·46·57`. O mesmo erro aparecia de dia, só que
disfarçado: sem o `/π` e sem a irradiância, o estilhaço saía 1,5× mais claro que
o bloco que o sol ilumina.

**2. A paleta das lascas entrava sRGB num espaço de trabalho linear.**
`chipPaletteFor` devolve a média dos texels do atlas, que são valores sRGB 0..255.
O pool escrevia `base[i] / 255` direto em `material.color.setRGB(...)`, e no three
r160 com `ColorManagement.enabled` (padrão) `setRGB` sem espaço de cor significa
**linear**. O renderer então codificava de volta para sRGB na saída: `0.04` virava
`0.23` na tela, `0.486` (o cinza da pedra) virava `0.735`. Era ~2,4× de albedo
gratuito, somado ao piso errado — daí as lascas serem o caso mais gritante
(`68·71·88` contra `1·1·3` da parede). O hex do catálogo não tinha esse problema
(`setHex` já converte de sRGB), então estilhaço e lasca nem combinavam entre si.

Três agravantes menores, da mesma família: a tinta do céu era aplicada **sobre o
piso** (no breu, o fragmento ganhava tom lunar sem haver lua nenhuma ali);
`daylightForObjects(day)` escurecia o `skyLight` do voxel, que é estático, numa
segunda conta de ciclo do dia; e `sampleOut` nascia com `{ sky: 1 }` e leituras
fora de escala eram cortadas com `clamp01` — ou seja, `Infinity` ou um nível cru
`15` viravam **sol do meio-dia** em vez de zero.

## Solução Aplicada

**O canal celeste passou a ser a conta do terreno.** `world-particle-lighting.js`
ganhou `sceneAmbientInto(lights, out)`, que lê as **luzes reais da cena** — a
`HemisphereLight` e a `DirectionalLight` que [[world-sky.js]] pilota a cada quadro
— e devolve a irradiância média de um cubo girando no ar, já no espaço de um
material sem luzes:

```js
ambient = [ mix(hemi.groundColor, hemi.color, 0.5) · hemi.intensity
          + sun.color · sun.intensity · 0.5 ] · RECIPROCAL_PI
luz     = (0.18 + 0.82·skyLight) · ambient                      // mesher, ao = 1
        + 0.86 · voxelWarmLight(screen(blockLight·tremor, mão))  // emissivo quente
```

`0.5` na hemisférica é a média exata de `0.5·dotNL + 0.5` nas seis orientações do
cubo; `0.5` no sol/lua é o peso do hemisfério visível (`sunWeight`, no tuning).
Ler as luzes em vez de derivar uma tinta teve um efeito colateral bom: chuva,
tempestade, mergulho e o ciclo inteiro já estão escritos nelas pelo céu, então a
partícula acompanha o mundo sem segunda paleta — e `world-sky.js` **perdeu** o
bloco de tinta derivada (`skyLightTintInto`, `SKY_TINT_SATURATION`, `SKY_LIGHT_TINT_*`),
que viraria uma verdade concorrente. As constantes e as curvas que o próprio
`update` usa (`SKY_SUNSET_HEX`, `SKY_MOON_HEX`, `skyDaylightAt`, `skyTwilightAt`)
ficaram.

**Paridade medida, não aproximada.** Com o céu real do jogo e albedo branco, a cor
gravada no material bate com `albedo × vColor × irradiância` em todas as horas
(teste `a partícula é a parede`), e com o albedo da pedra os números na tela são:

| hora | parede da caverna | estilhaço agora | lasca agora |
| --- | --- | --- | --- |
| meio-dia | `23·23·23` | `23·23·23` | `22·23·23` |
| crepúsculo | `9·4·2` | `9·4·2` | `9·4·2` |
| noite | `1·1·3` | `1·1·3` | `1·1·3` |

Na superfície ao meio-dia o estilhaço virou `62·62·62` — o número do chão. A
grama no campo aberto sai `51·85·37`, entre o topo do bloco (`72·117·53`) e a face
lateral (`47·77·33`), que é onde um cubo girando deveria estar.

**A paleta entra em linear.** `spawnHitChips` converte o texel com
`colorScratch.setRGB(r/255, g/255, b/255, THREE.SRGBColorSpace)` antes de guardar
no `Float32Array` de cor base — o mesmo caminho do `setHex` do catálogo e da
amostragem da textura do terreno. Estilhaço e lasca do mesmo bloco agora combinam,
e a lasca no breu caiu de `68·71·88` para `1·1·3`.

**Nada de luz inventada.** `lightLevelOrZero(value)` é a única porta de entrada de
nível de luz: `NaN`, `Infinity`, `null`, célula ausente, luz ainda não propagada
**e** valor fora de 0..1 (nível cru de chunk, save corrompido) viram `0` — antes,
`clamp01(Infinity)` e `clamp01(15)` davam `1`, um sol onde não havia leitura.
`sampleOut` nasceu `{ sky: 0, block: 0 }`, `readLightInto()` zera o `out` antes de
cada leitura (a leitura anterior não sobrevive a um `readLight` que não escreve),
`brightestExposedLight` sem leitor devolve `{ sky: 0, block: 0 }` e
`sceneAmbientInto` sem luzes devolve preto — o jogo injeta as luzes de verdade, e
se um dia não injetar o farelo some em vez de acender.

**A cor entra na GPU antes do primeiro quadro.** O pool não é `InstancedMesh` (a
auditoria confirmou: é uma malha por fragmento, com geometria própria no cascalho
e escala/rotação individuais), então não existe `instanceColor` para inicializar.
O equivalente foi garantido no desenho: material novo nasce **preto** (o padrão do
three é branco), `warmupMaterials()` devolve materiais escuros em vez de pintados,
e `scene.add(mesh)` foi movido para **depois** da escrita de cor nos dois caminhos
— um fragmento reciclado carrega a cor do anterior, e nenhum dos dois casos pode
mais aparecer num quadro com a cor errada. `MeshBasicMaterial` sem `vertexColors`,
sem `map` e sem emissivo próprio: o teste joga hemisférica, direcional, ambiente e
pontual fortes na cena e a cor não se move.

**Guarda estrita da tocha da mão.** `heldTorchWarmthAt` exige `held.active === true`
**e** candela `> 0`; `readParticleHeldLight()` em [[game.js]] já devolve o retrato
inativo quando `heldTorchLight.intensity` é 0 — que é o que
`updateHeldPointLight` ([[world-point-lights.js]]) grava para item que não é
tocha, tocha guardada e mão debaixo d'água. `active: undefined`, `active: 1` e
candela alta com `active` falso não iluminam nada.

**O que não mudou, de propósito.** O decalque de rachadura
([[world-block-crack.js]]) continua com `crackShadeInto` e o piso `0.18` sem
irradiância: ele também é `MeshBasicMaterial`, mas é *feedback de interface* — o
jogador precisa ver o próprio progresso de mineração no breu. O farelo é matéria
do mundo e some com a parede; a rachadura é aviso e fica visível. Blocos em queda,
drops e criaturas seguem em `setVoxelObjectLight` (`0.20 + 0.80·sky`), que para
materiais Lambert continua sendo o multiplicador certo por cima da luz da cena.

## Regra de Evolução para a IA

1. **Piso de luz depende do material.** `0.20 + 0.80·sky`
   (`setVoxelObjectLight`) e `0.18 + sky·0.82` (`world-mesher.js`,
   `crackShadeInto`) são multiplicadores de albedo para superfícies que **recebem
   a irradiância da cena**. Em `MeshBasicMaterial` não há irradiância: ou se
   multiplica pelas luzes reais (`sceneAmbientInto`), ou o piso vira a luz toda e
   o objeto brilha no breu. Antes de reaproveitar uma curva de luz do repo,
   conferir se o material de destino recebe luzes.
2. **Partícula não é objeto solto: é pedaço da parede.** O teste de aceite é
   `cor do fragmento === albedo × vColor × irradiância` com os números do
   `world-mesher.js` lidos do fonte. Se um dia mudar o piso lá, muda aqui — e a
   suíte cobra.
3. **Cor de arte entra em linear.** Todo valor que vem de texel, paleta ou hex é
   sRGB: `setHex(...)`, `setRGB(r, g, b, THREE.SRGBColorSpace)` ou
   `new Color(...)` — nunca `setRGB(v/255)` cru, que o `ColorManagement` infla
   ~2,4× na saída (`0.04` → `0.23`).
4. **Ausência de dado é escuro, nunca dia.** Célula ausente, chunk descarregado,
   luz não propagada, `NaN`, `Infinity` ou nível fora de 0..1 → `0`. `clamp01`
   sozinho não basta: `clamp01(Infinity) === 1` é um sol aceso no breu.
5. **Não derivar segunda paleta do céu.** Quem precisa da tinta do ciclo lê as
   luzes que `world-sky.js` escreve (`hemiLight`, `sunLight`): elas já trazem
   chuva, tempestade, mergulho e o crepúsculo. Constante de cor duplicada em outro
   módulo é verdade concorrente — a que existia aqui foi removida.
6. **A auditoria pode não achar o que o pedido descreve.** O pedido falava em
   `InstancedMesh`, `setColorAt` e `instanceColor.needsUpdate`; o pool é uma malha
   por fragmento. O certo foi registrar a divergência e cumprir a **intenção**
   (nenhuma luz da cena no fragmento, cor escura antes do primeiro quadro, upload
   garantido) no desenho que existe — não refazer o sistema para caber na
   descrição do bug.

## Validação

- `npm run check`: **464/464** (sintaxe + importmap/carimbos em dia);
- `npm test`: **1857/1857**; o subconjunto de partículas/luz ficou estável em seis
  rodadas seguidas (75/75);
- `tests/break-particles-lighting.test.mjs` (22) — os novos desta correção:
  - *a partícula é a parede*: piso/vão lidos do fonte de `world-mesher.js` e
    igualdade com `albedo × vColor × irradiância` em quatro horas × caverna e
    superfície;
  - *caverna fechada sem tocha não é clara em nenhuma hora do dia*: a regressão em
    números, com as lascas no mesmo cenário;
  - *nenhuma luz da cena vaza*: `MeshBasicMaterial` sem `vertexColors`/`map`/
    emissivo, e hemisférica + direcional + ambiente + pontual fortes jogadas na
    cena não movem a cor;
  - *sem as luzes da cena o canal celeste é escuro*: `skyLight` 15 sem luzes dá
    preto, e `NEUTRAL_SCENE_LIGHTS` vale exatamente 1;
  - *leitura fora dos limites, ausente ou não propagada vira 0*: `NaN`, `Infinity`,
    `-Infinity`, `undefined`, `null`, `-3`, `7`, `'15'` e `{}` num `readLight`
    quebrado, mais um `readLight` que não escreve nada — estilhaço e lasca ficam
    no breu da parede;
  - *a cor é escrita antes de entrar na cena*: materiais do pré-aquecimento
    pretos, e `scene.add` embrulhado para provar que nenhum fragmento entra branco
    nem é pintado depois;
  - *a paleta entra em linear*: cada cor gravada é um texel da paleta convertido
    de sRGB, e o valor cru inflado está ausente;
  - *a guarda da tocha é estrita*: `active` falso/`undefined`/`1`, candela 0,
    retrato `null` — todos dão calor 0;
  - *o clima entra na luz*: chuva e mergulho, lidos das luzes reais;
- `tests/mining-hit-chips.test.mjs` (6) verde: o `setup()` passou a injetar
  `NEUTRAL_SCENE_LIGHTS` (irradiância 1, sem hora do dia), e **nenhum assert** de
  cadência, origem, tamanho, cone, paleta, Partículas off ou pool precisou mudar;
- `tests/break-particles.test.mjs`, `tests/gravel-block.test.mjs`,
  `tests/mob-hit.test.mjs`, `tests/block-break-cracks.test.mjs` e toda a suíte de
  céu/luz (`sky-climate`, `sky-depth`, `point-lights`, `player-torch-lighting`,
  `vertex-torch-lighting`, `light-dither`, `light-region`, `brightness`,
  `held-torch`, `placed-torches`, `grass-lighting`) verdes sem alteração.

Sem navegador headless no sandbox (sem `node_modules`/Chromium), a validação é
numérica: os valores de tela acima saíram de sondas que montam o céu real
(`createWorldSkySystem`), o three real do `vendor/` e o pool, e leem a cor do
material depois da codificação sRGB de saída.

## Relações

- [[MELHORIA-20261209-iluminacao-dinamica-particulas]] — o recurso que este bug
  corrigiu (a doc foi atualizada para a fórmula nova);
- [[MELHORIA-20261209-lascas-batida-mineracao]] — as lascas de cada batida;
- [[MELHORIA-20261208-calibracao-luz-tocha-equipada]] — a régua da tocha da mão
  que `heldTorchWarmthAt` reaproveita;
- [[world-mesher.js]] e [[world-lighting.js]] — a curva de luz do terreno e a
  amostragem trilinear de voxel;
- [[GUIA-DE-ARTE]] §13 — cor sem estouro e PRNG.
