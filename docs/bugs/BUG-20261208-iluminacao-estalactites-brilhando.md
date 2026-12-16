---
type: bug-report
date: 2026-12-08
status: resolvido
component:
  - "[[Iluminação voxel]]"
  - "[[Geração de cavernas]]"
  - "[[world-cave-speleothems-render.js]]"
tags:
  - bug-report
  - voxel
  - cavernas
  - iluminacao
  - espeleotemas
  - ao
---

# Estalactites e estalagmites brilhando mais que a pedra da caverna

## Contexto e Sintomas

Depois de [[MELHORIA-20261208-graficos-iluminacao-estalactites]] as formações
passaram a ter malha, textura e luz próprias. No jogo, porém, elas **destoavam da
rocha que as cerca**:

- numa caverna sem nenhuma fonte, a estalactite aparecia cinza-clara contra o
  `STONE` quase preto do teto — lia como se a pedra estivesse acesa por dentro;
- com a tocha na mão, a formação brilhava visivelmente mais que a parede atrás
  dela, e o efeito piorava em **fenda estreita**: o cone virava um objeto
  fluorescente encravado na rocha;
- na junção com o teto/piso havia um **degrau claro** — a raiz do cone não
  escurecia como a sombra de contato de qualquer outro objeto do mundo;
- perto da boca da caverna, a formação ficava neutra enquanto a pedra ao lado
  esquentava/esfriava com o sol.

Nenhum dos sintomas dependia de seed, porte ou família: era sistemático, ou
seja, estava na transferência de luz e não na geração.

## Causa Raiz

O material dos espeleotemas tinha **quatro** caminhos próprios onde o terreno tem
um só. Todos foram medidos contra `ambientOcclusionAt` de [[world-mesher.js]]
(`ao = 0,58 + nível × 0,14`, difuso `ao × (0,18 + céu × 0,82)`,
`torchInfluence = local × ao`) e contra `configureTorchFlicker` de
[[world-lighting-effects.js]]:

1. **Luz amostrada pelo máximo, não pela média de canto.** `addCaveFeatureInstance`
   e `refreshDecorationLight` percorriam as células ocupadas e ficavam com o
   `blockLight` **maior**. O terreno nunca faz isso: cada vértice recebe
   `averageCornerLight` da célula e dos três vizinhos do plano. Numa fenda, a
   célula da ponta pega a tocha e a da raiz fica no breu — o máximo pintava o
   cone inteiro com a luz da ponta.
2. **Oclusão de ambiente fora da curva quente.** O shader emitia
   `albedo × AO × 0,86 × voxelWarmLight(bloco)`, com `bloco` cru. O terreno põe o
   AO **dentro** do argumento (`voxelWarmLight(local × ao)`), o que passa pela
   curva não-linear; multiplicar por fora escurece menos do que deveria no meio da
   faixa e ainda deixa a raiz emitir quase como a ponta.
3. **Escada de AO inventada.** A geometria assava `0,70…1,00` com constantes
   próprias (`AO_RECESSO 0,30`, `AO_CONTATO 0,20`, piso `0,52`). O piso `0,52`
   fica **abaixo** do fundo da escada do motor (`0,58`) e os valores intermediários
   não existem no terreno — qualquer um deles aparece como degrau na junção.
4. **Difuso sem piso quando não há `instanceColor`.** Sem o atributo de instância
   (mesh recém-criado, antes da primeira passada de luz), o `vColor` caía no AO
   puro — `0,85` em vez de `0,85 × 0,18`.

Efeito medido dos quatro juntos (albedo linear 0,20, o mesmo dos dois lados para
isolar a matemática de luz):

| Cenário | `STONE` ao lado | formação antes | formação depois |
| --- | --- | --- | --- |
| Breu total, sem `instanceColor` | 0,036 | 0,170 → **4,72×** | 0,026 → 0,72× |
| Fenda estreita, tocha a 2 blocos (células 9 e 14) | 0,049 | 0,325 → **6,63×** | 0,053 → 1,09× |
| Salão aberto, tocha a 2 blocos, corpo exposto | 0,216 | 0,251 → 1,16× | 0,228 → 1,06× |
| Salão aberto, tocha a 2 blocos, raiz (AO 0,72) | 0,216 | 0,181 → 0,84× | 0,131 → 0,61× |

Os dois primeiros números são o bug relatado; os dois últimos são o alvo — a
formação acompanha a pedra e a raiz vira sombra de contato.

## Solução Aplicada

**Uma função de transferência, dois consumidores.** Tudo o que a formação precisa
sai agora do mesmo lugar de onde o terreno tira:

- [[world-cave-speleothems.js]] ganhou `averageSpeleothemLight({ read, x, z,
  levels, weights })`: para cada célula ocupada faz a **mesma**
  `averageCornerLight` (importada de [[world-lighting.js]], não reimplementada)
  sobre a célula e os três vizinhos do plano horizontal, com a mesma regra de
  descartar a diagonal atrás de dois oclusores, e combina as células pela altura
  que a formação tem dentro de cada uma (`speleothemCellWeights`). Chunk
  descarregado devolve `null` e a amostra repete o centro — contar zero ali
  afundaria a formação só por estar na divisa.
- `SPELEOTHEM_AO` + `speleothemAO(nível)` expõem **a escada do mesher**
  (`0,58 / 0,72 / 0,86 / 1,00`). O bake de
  [[world-cave-speleothems-render.js]] passou a contar oclusores como o mesher
  conta vizinhos opacos: o plano de rocha-mãe vale dois degraus (é uma parede
  inteira), a prateleira do anel seguinte vale um, e a barriga do cone pendurado
  (face `-Y`, que não vê o teto) recebe `PASSO` por igual. O déficit **dissipa**
  com `(1 − t)^0,85 × (1 − 0,45 g)` — `t` ao longo do anel, `g` ao longo da
  formação —, então a raiz assa em `0,72` e sobe até `1,00` na ponta sem degrau,
  e nenhuma face lateral clareia na direção da rocha.
- O shader (`configureSpeleothemLighting`, cache `-v2`) ficou termo a termo igual
  ao do terreno: difuso `color × (0,18 + instanceColor.r × 0,82)`,
  `vSpeleoTorch = instanceColor.g × color.r` (o `shade[3]` do mesher) e emissão
  `albedo × 0,86 × voxelWarmLight(vSpeleoTorch × flicker)` **sem** AO por fora.
  O albedo continua capturado antes do `color_fragment`. Sem `instanceColor`, o
  difuso cai no piso `color × 0,18` — o breu do terreno, nunca o AO puro.
- `attachSpeleothemDaylight(material, skyUniforms)` encaixa no mesmo material o
  tom quente/frio de sol do terreno (`exposure`/`sunFacing`/`uTerrainDay`), com
  **os mesmos objetos de uniform** que o céu já atualiza. É passo separado porque
  o céu nasce depois dos assets de decoração no `World`; [[game.js]] o chama uma
  vez, antes do primeiro `render`.
- `speleothemLightFor(chunk, wx, wz, levels, weights)` em [[game.js]] é o único
  lugar que amostra luz de formação — usado tanto na criação da instância quanto
  no `refreshDecorationLight`, que passou a guardar `lightLevels`/`lightWeights`/
  `wx`/`wz` na entrada. Capim e cogumelo continuam no caminho antigo (uma célula,
  sem volume). Um único objeto de amostra e um único chunk vizinho memoizado por
  chamada: são até oito leituras por instância.
- `createSpeleothemMaterial` explicita `color: 0xffffff` e segue sem `emissive`:
  a refletância difusa é a do material, então a `PointLight` única de
  [[world-point-lights.js]] ilumina a formação na mesma proporção física que
  ilumina a parede atrás dela.

**Contrato de `packInstanceLight` preservado** (níveis 0…15 entram, R/G
normalizados saem) — o cogumelo luminoso de [[world-cave-features-render.js]]
divide o mesmo empacotamento e não mudou de comportamento.

## Validação

- [[cave-speleothems.test.mjs]] subiu de 28 para 32 testes. Os novos:
  - *média de canto do mesher, célula a célula* — campo uniforme, pesos por
    altura, vizinho opaco, diagonal descartada atrás de dois oclusores, chunk
    descarregado, `levels` vazio e peso zero (nada de `NaN`);
  - *no breu e sob a tocha, a formação brilha como a `STONE` ao lado* — espelha a
    transferência em JS, mede o albedo nos pintores de textura (`stonePixel` ×
    `speleothemPixel(CORPO)`, dentro de 5%), percorre os seis portes × cinco
    cenários de luz e cobra: nunca mais brilhante que a pedra, nunca abaixo do
    piso de AO, canais `< 245` ([[GUIA-DE-ARTE.md]] §13.2) e **ganho de tocha
    igual ao da pedra em 2%**;
  - *a oclusão assada desce na raiz e dissipa até a ponta* — escada idêntica à do
    mesher (com `assert.match` no fonte dele), raiz em `RECESSO`, ponta exposta em
    `LIVRE`, face `-Y` da estalactite em `PASSO`, topo da estalagmite livre, e
    dentro de cada face lateral a rampa só pode clarear para longe da rocha;
  - os testes de mundo passaram a cobrar a média ponderada exata (via
    `averageCornerLight` × `lightWeights`) e não o máximo das células.
- [[estalactites-preview.html]]: a pedra do cenário agora passa por
  `configureTorchFlicker` com `color`/`torchInfluence` assados pela curva do
  mesher, a formação por `configureSpeleothemLighting` +
  `attachSpeleothemDaylight`, e o preview instala o mesmo tone mapping de brilho
  do jogo. Uma faixa no rodapé do canvas desenha três amostras lado a lado
  (`STONE` · corpo da formação · raiz da formação) e **mede** cada uma com
  `gl.readPixels` num bloco de pixels — o veredito aparece na página
  (`junção sem degrau` até 5% de diferença de luminância, mais o limite de 245 do
  guia de arte). Botões de cenário cobrem os quatro casos do relatório:
  escuridão total (`light = 0`), cogumelo, tocha na mão e boca de caverna.
- **Mundo real** (sonda de 16 chunks gerados, seed 97231, céu reconstruído por
  coluna e uma tocha propagada por BFS no vão mais aberto): 392 formações,
  24,5 por chunk. Nenhum canal de `instanceColor` saiu de `0…1` e nenhum deu
  `NaN`. O canal de luz de bloco médio caiu de **0,209** (máximo das células, o
  código antigo) para **0,159** (média ponderada) — 24% menos luz empacotada só
  na amostragem, antes de contar a correção da curva. `refreshDecorationLight`
  com o amostrador novo custa **0,022 ms por chunk** (≈1 µs por formação, oito
  leituras cada), irrelevante diante do orçamento de quadro.
- `npm run check`: 347/347 arquivos, importmap em dia. `npm test`: 1797/1797.

## Regra de Evolução para a IA

> Decoração instanciada não tem licença para inventar iluminação: ela usa a
> `averageCornerLight` e a escada de AO (`0,58 + nível × 0,14`) do mesher, com o
> AO **dentro** do argumento da curva quente e nunca multiplicando a emissão por
> fora. Luz de objeto com volume é média ponderada das células que ele ocupa —
> jamais o máximo, que vaza a luz de um voxel que o objeto mal toca. Sem
> `instanceColor`, o difuso cai no piso `0,18`, não no AO puro. Se um material
> novo precisa do tom de sol, ele recebe os **mesmos objetos de uniform** do céu,
> não uma cópia. E qualquer comparação de brilho entre duas superfícies vizinhas
> se mede no framebuffer, não no olho.

## 🔗 Relações

- [[MELHORIA-20261208-graficos-iluminacao-estalactites]]
- [[BUG-20261205-iluminacao-grama-e-capim]]
- [[BUG-20261208-pedras-flutuando-cavernas]]
- [[world-mesher.js]]
- [[world-lighting.js]]
- [[world-lighting-effects.js]]
- [[world-point-lights.js]]
- [[world-cave-speleothems.js]]
- [[world-cave-speleothems-render.js]]
- [[world-cave-features-render.js]]
- [[game.js]]
- [[estalactites-preview.html]]
- [[cave-speleothems.test.mjs]]
- [[GUIA-DE-ARTE.md]]
