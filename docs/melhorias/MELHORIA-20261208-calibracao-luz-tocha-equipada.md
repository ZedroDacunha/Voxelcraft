---
data: 2026-12-08
status: implementado
tipo: gráficos, iluminação e arte
esfera: mundo
arquivos_principais:
  - world-point-lights.js
  - src/player/player-lighting.js
  - tests/point-lights.test.mjs
  - tests/held-torch.test.mjs
  - tests/player-torch-lighting.test.mjs
  - index.html
---

# Calibração da luz da tocha equipada

8 de dezembro de 2026 · A única `PointLight` da cena deixa de ser um clarão de
dois blocos que queima a parede na cara do jogador e vira um halo âmbar de ~9
blocos: decaimento suave, corte longe, candela controlada e tremor nas mesmas
senoides da labareda. A tocha colocada não foi tocada — ela continua sendo a
régua.

Branch pedida: `feat/calibracao-luz-tocha-equipada` — o trabalho foi empilhado
na branch da sessão, que vem do mesmo `main` das etapas de caverna
([[MELHORIA-20261208-graficos-iluminacao-estalactites]] e
[[BUG-20261208-iluminacao-estalactites-brilhando]]).

## Contexto

O jogo tem duas tochas e dois mecanismos de luz:

- **A tocha colocada** assa luz de bloco no voxel: `BLOCKS[ID.TORCH].light = 14`
  e o BFS de [[world-light-region.js]] espalha o nível caindo 1 por passo no
  octaedro Manhattan. O terreno recebe isso como `torchInfluence` e devolve
  emissivo quente por `voxelWarmLight` ([[world-lighting-effects.js]]). Alcance
  de dados: **13 blocos** (nível 1 no 13º, 0 no 14º). Alcance perceptível,
  medido na pedra com o critério desta melhoria: **12,45 blocos**.
- **A tocha na mão** não escreve em voxel nenhum. Ela é a única
  `THREE.PointLight` permanente da cena, criada em `createHand` e reposicionada
  todo quadro por `updateHeldTorchLight` (`src/core/game.js`), que ilumina de
  fato o terreno, os espeleotemas, as criaturas e o avatar de terceira pessoa.

Os braços de primeira pessoa **não** veem essa `PointLight`: a mão é desenhada
numa cena própria (`handScene`, com `handAmbient` e um direcional). O calor do
braço, da manga e do item vem de outro caminho — `playerLighting.update` lê a
candela da luz equipada e a converte no par de uniformes `uVoxelObjectLight` de
[[player-lighting.js]]. Ou seja: calibrar a tocha da mão é calibrar **duas**
coisas, a candela no mundo e o calor composto no avatar.

Antes desta melhoria a spec era `#ffb45b`, candela base 1,05, `distance` 7 e
`decay` 2 (o decaimento físico, 1/d²). Medindo a curva que o shader do three
realmente faz (`getDistanceAttenuation` no ramo não-legado, `useLegacyLights`
falso, `BRDF_Lambert` dividindo por π, `CustomToneMapping` com brilho padrão 1 e
saída sRGB), numa parede de túnel de pedra (albedo linear 0,201 de `stonePixel`)
no breu (sombra de voxel 0,18), o diagnóstico foi:

| grandeza | tocha na mão (antes) | tocha colocada (régua) |
| --- | --- | --- |
| alcance útil a partir da chama | **1,87 bloco** | 12,45 blocos |
| alcance a partir do olho | 2,65 blocos | 13 blocos (nível 1) |
| fração da régua | **14,4%** | 100% |
| verde no breu a 4 / 6 / 8 blocos (8 bit) | 2 / 1 / **0** | 57 / 45 / 35 |
| queda de 2→4 blocos | resta **14%** | resta 72% |
| queda de 6→8 blocos | resta **0%** | resta 78% |

Três defeitos nasciam da mesma curva:

1. **Alcance de 15%.** A 4 blocos à frente a parede já estava no piso; a 8, no
   zero absoluto. O túnel virava um funil preto com um ponto claro no meio —
   exatamente o relato de "some depois de 3–4 blocos".
2. **Estouro a curta distância.** O `decay` 2 tem singularidade: a atenuação em
   d = 0,15 é 44×. Com a chama a 0,85 bloco à frente do olho, uma parede a 1,0
   bloco do olho fica a 0,15 da chama. Raio em que o canal vermelho queimava
   (≥ 245/255, o limite anti-saturação de [[GUIA-DE-ARTE]] §13.2): **0,12 bloco
   na pedra do túnel**, 0,30 na pedra sob o hemi do dia e 0,56 na areia. No
   piso geométrico de uma parede reta à frente (0,512 bloco, dado pelo
   deslocamento lateral do `offset`) a areia já saía em 249 e, com o sol, 255.
3. **Tremor contra a chama e braço congelado.** A candela oscilava em 8,7 e
   13,1 rad/s — as frequências do flicker de *terreno* — enquanto a labareda do
   modelo (`fireFlick`, em [[world-held-torch.js]]) respira em 8, 14 e 22 rad/s.
   Correlação de Pearson entre a candela e o `emissiveIntensity` do carvão:
   **−0,00**. Pior: o calor do avatar era `min(0,78, candela × 0,66)`, então o
   pico do tremor (1,22 × 0,66 = 0,805) batia no teto e a manga **congelava
   saturada** justamente nos momentos em que a chama crescia. A lanterna vivia
   colada no teto o tempo todo (0,764–0,780).

Restrições que vieram com o pedido e foram respeitadas: no máximo uma
`PointLight` na cena, `intensity = 0` quando o jogador não segura fonte de luz,
nunca alternar `.visible` nem adicionar/remover luzes (isso recompila shader de
todo material iluminado), zero alocação no laço por quadro, e **nenhuma** mudança
na emissão ou no raio da tocha colocada.

## O que mudou

### A curva: `decay` 0,82 e corte em 13,5 blocos

O decaimento físico (2) é o inimigo aqui: ele concentra toda a energia num raio
de 2 blocos e some no corte. Com `decay` 0,82 a atenuação em 8 blocos é 0,17 em
vez de 0,016 — 10× mais luz longe — enquanto o pico próximo cresce só 2,5×,
porque a singularidade ficou muito mais mansa. O corte (`distance`) foi de 7 para
**13,5**, o mesmo raio do nível 1 da tocha colocada: a luz útil morre bem antes
do corte, então não há degrau visível, e o que o corte faz é limitar o
vazamento através de paredes finas (`castShadow` continua `false` — sombra de
`PointLight` custa um cubemap por quadro).

`decay` não fica abaixo de 0,5 de propósito: aí o halo vira névoa uniforme e a
parede a 2 blocos perde o relevo contra a parede a 8. Os testes travam os dois
lados (`0,5 < decay < 2`).

### A candela: 1,95 com o pico domado

Aumentar o alcance só com `distance` não resolve — a energia tem que subir
junto. O truque é que o `decay` suave permite subir muito menos: **1,95** (era
1,05) entrega 8,90 blocos de alcance útil. E o pico do tremor foi calibrado para
o pior caso construtível:

| superfície (canal vermelho, 8 bit) | antes, base / pico | depois, base / pico |
| --- | --- | --- |
| pedra no breu a 0,512 bloco | 61 / 65 | 56 / 58 |
| pedra sob o hemi do dia a 0,512 | 145 / 154 | 135 / 140 |
| areia sob o hemi do dia a 0,512 | 249 / **255** | 233 / 240 |
| areia sob hemi + sol do meio-dia a 0,512 | **255 / 255** | 239 / 247 |
| pedra sob o hemi do dia a 0,15 | **255 / 255** | 206 / 214 |

Raio em que o vermelho queima (≥ 245): pedra do túnel **nunca** (era 0,12
bloco); pedra sob o hemi do dia 0,10 (era 0,30); areia 0,485 (era 0,56). O
`offset` não mudou: o deslocamento lateral (0,40 / −0,32) já garante 0,512 bloco
de piso geométrico entre a chama e qualquer parede que se esteja olhando, e foi
isso que permitiu segurar a candela em 1,95.

### A cor: `#ffcf87`, o núcleo quente da tocha colocada

A spec era `#ffb45b` (linear 1,000 / 0,456 / 0,105) — mais laranja e mais
saturada que a luz cozida no voxel. O núcleo de `voxelWarmLight(1.0)`, que é o
que a tocha colocada devolve no nível máximo, é linear (1,000 / 0,624 / 0,242) =
**`#ffcf87`** em sRGB. É exatamente o comentário de abertura de
[[world-lighting-effects.js]]. Adotar esse hex na `PointLight` alinha as duas
tochas na mesma temperatura: o verde sobe 37% e o azul 131%, o que tira o
laranja saturado de perto sem esfriar o halo. `THREE.Color.setHex` faz a
conversão sRGB → linear de trabalho, então o valor no uniform é idêntico ao do
emissivo cozido. A lanterna segue em `#ffdc9a`, mais pálida, como em
[[MELHORIA-20261104-luz-do-mofim]].

### O tremor: as senoides da labareda

`heldLightIntensity` agora usa `heldLightFlicker`, que é a forma de `fireFlick`
de [[world-held-torch.js]] convertida para segundos:
`sin(8t+1,1)·sin(14t+0,7) + 0,2667·sin(22t+2,3)`. Não é uma escolha estética
solta — é a mesma função que já anima o carvão, as línguas de fogo e o halo,
então a luz da parede e a chama do modelo respiram juntas. Pearson contra o
`emissiveIntensity` real do carvão, 20 s a 200 Hz: **0,80** (era −0,00). O
envelope amostrado é ±0,93, então a candela varia 1,78–2,12 (±9%) e o alcance
útil respira entre 8,60 e 9,18 blocos — o tremor orgânico leve que o pedido
descreve, sem piscar.

### O calor do avatar: `heldLightWarmth`

Como a candela quase dobrou, o ganho antigo de 0,66 mandaria o braço direto para
o teto. Saiu o número mágico de [[player-lighting.js]] e entrou
`heldLightWarmth(intensity)` em [[world-point-lights.js]]: a razão da candela
sobre `HELD_LIGHT_WARMTH.reference`, que é derivada das próprias specs (o maior
`base + flicker × pico teórico` entre os itens, hoje 2,178), vezes o teto 0,72.
Resultado medido: tocha **0,589–0,700**, lanterna 0,626–0,663 — nunca encosta no
teto (o tremor atravessa para a manga e para o item) e nunca cai abaixo de 0,5
(continua valendo o contrato antigo do teste de iluminação do jogador).

### Medições puras, sem GPU

Para que tudo isso seja testável em Node, o módulo exporta a matemática do
shader: `heldLightAttenuation(distance, decay, d)` (o ramo físico do
`getDistanceAttenuation`, com o piso 0,01 do three), `heldLightIrradiance`,
`heldLightReach` e as constantes de calor. São funções de medição — o laço por
quadro continua chamando só `updateHeldPointLight`, que faz quatro escritas de
campo (`color.setHex`, `distance`, `decay`, `intensity`) mais
`position.set`/`localToWorld`. Nenhuma alocação, nenhuma luz nova, nenhum
`.visible`.

## Arquivos afetados

**Editados**

- `world-point-lights.js` — as duas specs recalibradas (cor, candela, tremor,
  `distance`, `decay`), o campo `decay` novo por item, a forma do tremor
  compartilhada com a labareda, as medições puras exportadas
  (`heldLightAttenuation`, `heldLightIrradiance`, `heldLightReach`,
  `heldLightFlicker`, `heldLightWarmth`, `HELD_LIGHT_WARMTH`,
  `HELD_LIGHT_FLICKER_PEAK`) e `createHeldPointLight` nascendo com os números da
  tocha em vez de valores soltos (`0xffb85c, 0, 7, 2`).
- `src/player/player-lighting.js` — `update` usa `heldLightWarmth` no lugar de
  `min(0,78, candela × 0,66)`.
- `tests/point-lights.test.mjs` — 4 → 10 testes: referência medida da tocha
  colocada pelo BFS real, alcance em 65–75%, declive sem buraco, campo próximo
  sem queima, cor do núcleo quente, calor do avatar sem teto, atenuação igual à
  do three.
- `tests/held-torch.test.mjs` — 3 → 4 testes: correlação da candela com a brasa
  real de `updateHeldTorch` e amplitude leve em volta da base.
- `tests/player-torch-lighting.test.mjs` — 3 → 4 testes: o calor que chega à
  manga oscila, fica acima de 0,5 e nunca encosta no teto.
- `index.html` — carimbo do importmap (`world-point-lights.js` e
  `src/player/player-lighting.js`).
- `docs/melhorias/MELHORIA-20261104-luz-do-mofim.md` — a cor da tocha na tabela
  de emissores atualizada para o núcleo quente, com link para cá.

**Deliberadamente intactos**

- `world-catalog.js` (`BLOCKS[ID.TORCH].light = 14`), `world-light-region.js`,
  `src/world/world-placed-torches.js`, `src/world/world-lighting.js` e
  `world-lighting-effects.js` — a tocha colocada é a régua e não se move.
- `src/core/game.js` — nenhuma chamada mudou de assinatura; a luz continua
  criada em `createHand` e atualizada em `updateHeldTorchLight`.
- `tools/estalactites-preview.html` — o preview de junção tem a própria
  simulação de tocha (0xffb45b, distância 9) para comparar pedra e espeleotema
  sob a mesma luz; a calibração da mão não muda o veredito dele.

## Validação

Tudo medido na matemática do shader do three (r160 do `vendor/`), com brilho
padrão 1, sem GPU: `getDistanceAttenuation` no ramo físico, `BRDF_Lambert`,
hemiLight noturno 0,22 / diurno 0,8 e sol 0,62 de [[world-sky.js]], albedo
linear 0,201 de `stonePixel` e 0,672 da paleta de `sandPixel`, sombra de voxel
0,18 do mesher no breu, saída sRGB em 8 bit.

**Tocha equipada, antes → depois**

| | antes | depois |
| --- | --- | --- |
| cor (linear) | `#ffb45b` (1,000/0,456/0,105) | `#ffcf87` (1,000/0,624/0,242) |
| candela base (pico) | 1,05 (1,22) | 1,95 (2,12) |
| `distance` / `decay` | 7 / 2 | 13,5 / 0,82 |
| alcance útil da chama | 1,87 bloco | **8,90 blocos** (8,60–9,18 com o tremor) |
| alcance a partir do olho | 2,65 blocos | **9,74 blocos** |
| fração da tocha colocada | 14,4% (nível) / 15,1% (perceptível) | **68,5% (nível) / 71,5% (perceptível)** |
| verde no breu, W = 1/2/4/6/8/10 (8 bit) | 38/12/2/1/0/0 | 42/28/17/12/8/5 |
| resto de 2→4 / 4→6 / 6→8 blocos | 0,14 / 0,20 / 0,00 | 0,46 / 0,65 / 0,68 |
| raio de queima na pedra do túnel | 0,12 bloco | **nenhum** |
| Pearson luz × brasa | −0,00 | **0,80** |
| calor do avatar | 0,581–0,780 (teto) | 0,589–0,700 (teto 0,72) |

A fração pedida (65–75%) vale nas duas leituras da régua: 68,5% contra os 13
blocos de nível e 71,5% contra os 12,45 blocos perceptíveis. Medida do olho, e
não da chama, são 9,74 blocos = 74,9% do nível — ainda dentro da faixa.

**Lanterna de mofim** — `#ffdc9a`, base 1,95, tremor 0,06, `distance` 16,
`decay` 0,85: alcance útil **10,25 blocos** (78,8% da régua), calor 0,626–0,663
(mais firme), mesmo piso de campo próximo da tocha (areia 236/239 no hemi do
dia). Continua alcançando mais e tremulando menos que a tocha, como o teste
antigo já exigia.

**Tocha colocada (régua intacta)** — o teste novo roda o
`rebuildLocalBlockLight` de verdade num corredor de ar: `BLOCKS[ID.TORCH].light`
14, níveis 13/12/10/6/4/2/1/0 a 1/2/4/8/10/12/13/14 blocos, último bloco aceso
no 13º, queda de exatamente 1 por passo. `git diff` confirma que nenhum arquivo
do caminho da tocha colocada foi tocado.

**Cena** — uma `PointLight` só, do primeiro quadro ao último: `castShadow`
falso, `visible` verdadeiro para sempre, `intensity` 0 quando o item não ilumina
ou a cabeça está debaixo d'água, `distance`/`decay`/`color` seguindo a spec do
item equipado. `tests/performance-frame-budget.test.mjs` continua alternando
tocha/pedra 30× e vendo `scene.children` com um elemento só.

**Comandos**

```
npm run stamp   → carimbado: index.html.
npm run check   → sintaxe: 347/347 arquivos ok · importmap: carimbos em dia · tudo em dia.
npm test        → 1805/1805 (eram 1797; +8 testes novos)
```
