---
type: bug-report
date: 2026-12-12
status: resolvido
component:
  - "[[world-falling-leaves.js]]"
  - "[[world-particle-lighting.js]]"
  - "[[game.js]]"
  - "[[falling-leaves-lighting.test]]"
  - "[[falling-leaves-game.test]]"
tags: [bug, folhas, iluminação, rgb, three-js, gama, espaço-de-cor, instancing]
---

# Folhas caindo não reagiam à iluminação do ambiente

## Contexto e Sintomas

As folhas que caem das árvores eram desenhadas com
`material.color.setScalar(fator)` — um **único número** aplicado à cor inteira.
O resultado no jogo: verde-claras brilhantes no breu de uma caverna, à noite, e
sob copa fechada, quando o terreno ao redor era preto.

O sintoma parecia "a folha não recebe luz". Não era isso. O `readLight` existia
desde a criação do sistema, lia `skyLight` e `blockLight` do chunk e alimentava o
fator. O problema é que **o fator estava errado em três frentes independentes**,
e o número que chegava na cor não tinha nenhuma relação com a matiz da luz que o
terreno ao lado recebia.

Medido antes da correção, com o código real:

| Cenário | Fator linear | Exibido (sRGB) | Cor final de um verde (67,101,43) |
| --- | --- | --- | --- |
| Caverna, noite, sem tocha | 0,14 | **0,41** | (27, 41, 18) — legível no breu |
| Céu aberto, dia | 1,00 | 1,00 | correto |

## Causa Raiz

### 1. O piso de escuridão era aplicado em espaço linear

`leafAmbientLight` devolvia `clamp(..., 0.14, 1)`. Esse 0,14 é um valor
**linear**, e a curva de exibição o amplifica: `0.14^(1/2.4)` ≈ **0,41**. A
folha não conseguia escurecer abaixo de 41% do brilho de tela — por isso
aparecia no breu.

A confusão nasce de um detalhe do Three: `material.color` mora em espaço
**linear**, e o renderer aplica a curva sRGB na saída. Um piso pensado como
"quase preto" na tela precisa ser ~0,017 em linear, não 0,14.

### 2. Nenhuma matiz: a luz era um escalar

Um único número não carrega cor. Consequências diretas:

- a tocha colocada não esquentava a folha (nenhum canal subia mais que o outro);
- o cogumelo luminoso vermelho ou azul não tingia nada;
- a tocha na mão não contribuía (não havia sequer a dependência);
- o crepúsculo dourado não passava para a folha — ela só ficava mais clara ou
  mais escura, nunca mais quente.

O terreno ao lado usava `sampleRgbLightingAt` com três canais. A folha e o bloco
no mesmo ponto recebiam luz completamente diferente.

### 3. A folha pousada lia a luz de dentro do bloco

`readLight(slot.pos.x, slot.pos.y, slot.pos.z)` com `pos.y` exatamente na
superfície resolvia para o voxel **sólido** abaixo. `skyLight` de bloco sólido é
0, então uma folha no gramado em pleno dia lia céu zero e ficava preta — o
defeito oposto ao do breu, no mesmo código.

### 4. `sceneAmbientInto` transformava canal ausente em `NaN`

Encontrado durante a implementação, não relatado. Cada canal da hemisférica era
somado sem validação:

```js
b += (ground.b + (hemi.color.b - ground.b) * w) * intensity;
```

Um `groundColor` parcial (sem `.b`) deixa `undefined`, e `undefined` numa soma
vira **NaN**. O NaN atravessa `particleLightInto` inteiro — o `positiveOrZero`
de lá não o vê porque ele nasceu antes — e pinta a partícula de preto para
sempre. No jogo real o `groundColor` é um `THREE.Color` completo, então o bug
não aparecia; qualquer objeto parcial (testes, ferramentas, save estranho)
produzia uma partícula permanentemente preta.

## Solução Aplicada

A iluminação da folha passou a usar **a mesma** [[world-particle-lighting.js]]
que os estilhaços de bloco usam — `particleLightInto` com `sceneAmbientInto`. As
luzes de cena e a tocha da mão são os mesmos retratos que o
[[world-break-particles.js]] consome, então a folha e o caco ao lado dela leem
exatamente a mesma luz.

| Peça | Antes | Depois |
| --- | --- | --- |
| Cor final | `setScalar(fator)` | produto RGB de albedo × luz |
| Piso de escuridão | 0,14 linear (~0,41 sRGB) | **0** linear |
| Céu | fator de dia escalar | `hemi` + `sol` reais, com ciclo do dia |
| Tocha colocada | só via nível, sem matiz | âmbar com tremor da chama |
| Cogumelo | não tingia | `hue` + `hueStrength` do chunk |
| Tocha na mão | não existia | `heldTorchWarmthAt` por distância |
| Folha pousada | lia dentro do bloco | `pos.y + 0.05`, o ar acima |
| Canal ausente | `NaN` | `positiveOrZero` por canal |

Três decisões de implementação merecem registro, porque contrariam o senso comum
do Three:

**`LinearSRGBColorSpace`, não `SRGBColorSpace`.** O albedo é derivado da paleta
(conversão sRGB → linear feita uma vez) e a luz chega em linear. Passar
`SRGBColorSpace` no `setRGB` marcaria essa entrada como sRGB e o
`ColorManagement` converteria **de novo**: 0,26 virava 0,055. O pedido fala em
evitar inflação de gama; conversão dupla é o mesmo erro com o sinal trocado, e o
teste mede o valor final justamente para não confiar na intenção.

**O `/π` do `sceneAmbientInto` foi desfeito.** Ele existe porque o shader de um
material **lit** divide a irradiância pela BRDF (`RECIPROCAL_PI * diffuse`). A
folha é `MeshBasicMaterial`: não há BRDF, e o `/π` escurecia o dia em 3,14×.
Desfazer a divisão uma vez por quadro é o que faz a folha ler a mesma
irradiância do terreno.

**O piso zero é uma retirada, não um clamp.** `particleLightInto` mantém
`skyFloor = 0,18` porque um caco solto no ar não tem canto para ocluir e sumiria
no breu. A folha é outra — ela é um pedaço do mundo e tem de acompanhar o
terreno. O piso é subtraído (`(lit - floor·ambient) / floor`) e o resultado
reescalado para 0..1, de modo que `sky = 0` dê zero e `sky = 1` continue dando o
albedo inteiro.

O **Brilho das opções** não é aplicado aqui: ele já entra em tudo pelo
`renderer.toneMappingExposure = gammaForBrightness(...)` do
[[game-render-environment.js]], e a folha mantém `toneMapped = true`. Multiplicar
o fator de brilho também na cor a escureceria duas vezes — o mesmo erro de
conversão dupla, uma camada acima.

O material continua `MeshBasicMaterial` com `vertexColors: false`: nenhuma luz
da cena chega nele, nem a hemisférica do céu nem a `PointLight` da mão. Todo o
brilho é escrito na cor, e é isso que impede a luz global de vazar para dentro
de uma caverna fechada ([[BUG-20261209-particulas-claras-caverna-fechada]]).

### Sobre `instanceColor`

O pedido descreve um `THREE.InstancedMesh` com buffer `instanceColor`
inicializado no pool. O sistema real **não usa instancing**: são
`LEAF_MAX = 24` `THREE.Mesh` com material próprio, cada um com sua `.color` — o
mesmo modelo de "material próprio por partícula" do pool de estilhaços, onde
cada fragmento tem identidade de cor e o teto é o pool.

Manter o material por folha é o que permite a opacidade individual do fade de
pouso (`material.opacity` por folha). Migrar para `InstancedMesh` exigiria um
atributo de opacidade por instância e um `ShaderMaterial` — mudança de
arquitetura que este bug não pede. O **contrato** que o pedido busca está
atendido: a cor de cada folha é inicializada antes do primeiro quadro (no
`material.color`, verificado pelo teste 1) e a cor final é recomposta a cada
quadro.

## Regra de Evolução para a IA

1. **Um piso de escuridão em espaço linear não é "quase preto".** `0,14` linear
   aparece como 41% de tela. Se o requisito fala em "escuro como o terreno",
   o piso é **zero** e o teste mede a cor final, não a intenção.
2. **`setRGB` com `SRGBColorSpace` só quando a entrada é sRGB.** Albedo e luz em
   linear pedem `LinearSRGBColorSpace`. O teste que mede o valor final pega os
   dois erros (escurecer e clarear); o que confere só o texto do código, não.
3. **`MeshBasicMaterial` não tem BRDF.** Rotinas de luz escritas para material
   lit (com `/π`) precisam de compensação quando reusadas aqui.
4. **Cor não é escalar.** Um número não carrega tocha, cogumelo nem crepúsculo.
   Se o requisito fala em "tonalidade RGB correspondente", o canal precisa ser
   independente por fonte.
5. **Folha pousada amostra o ar, não o bloco.** `pos.y` na superfície resolve
   para o sólido; `pos.y + 0.05` resolve para o ar acima.
6. **Canal ausente em soma de luz é `NaN`, e `NaN` pinta de preto para sempre.**
   Toda composição de três canais valida cada canal na entrada.

## Validação

```text
npm run stamp -> carimbado: index.html.
npm run check -> sintaxe: 496/496 arquivos ok
                 importmap: carimbos em dia
                 tudo em dia.
npm test      -> 2157/2157 (eram 2148; +9 testes de iluminação)
```

Nove testes novos em [[falling-leaves-lighting.test]], cada um verificado
falhando ao reverter a correção: sem a composição RGB, **4 falham** (dia, tocha,
cogumelo e tocha na mão); com o piso antigo de 0,14, **2 falham** (piso e dia).

## Lição

A folha já lia `skyLight` e `blockLight` desde o primeiro dia. O que faltava era
o **espaço de cor** e a **matiz**: o mesmo número, lido corretamente, ainda
pintava verde no breu porque 0,14 em linear é 0,41 na tela. Testar "a luz chega"
não testa "a luz chega certa" — e o único jeito de saber é medir a cor final que
o material entrega, comparando-a com o albedo.
