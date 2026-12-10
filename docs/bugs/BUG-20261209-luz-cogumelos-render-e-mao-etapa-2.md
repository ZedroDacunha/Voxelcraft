---
type: bug-report
date: 2026-12-09
status: resolvido
severity: alta
component:
  - "[[world-cave-features-render.js]]"
  - "[[world-instanced-manager.js]]"
  - "[[world-point-lights.js]]"
  - "[[world-textures.js]]"
  - "[[world-cave-features.js]]"
tags: [bug, iluminacao, luz-colorida, cogumelo, shader, instancing, held-torch]
---

# Cogumelo estourado no render e tocha tingida ao guardar o item

Etapa 2 do pedido de iluminação dos cogumelos. A âncora era a branch
`fix/iluminacao-cogumelos-etapa-2-render-e-mao`; esta sessão trabalha na branch
fixa `arena/55dc1da6-voxelcraft`, então o nome pedido fica registrado aqui, no
commit e no corpo do PR.

A Etapa 1 ([[BUG-20261209-luz-cogumelos-rgb-etapa-1]]) acertou a **cor** da luz
no terreno e no kernel de região. Esta etapa acerta o **render** da decoração e a
**cor da luz da mão**. Três bugs reproduzidos em Node antes de qualquer edição.

## Bug 1 — `instanceColor` preguiçoso deixava a decoração sem o atributo

`InstancedBlockManager.addInstance` criava `instanceColor` na primeira chamada
que trouxesse `color`, e `fill(1)` no resto do array. Duas consequências
medidas em Node:

- primeira instância **sem** cor → o lote ficava sem o atributo e o shader caía no
  caminho sem `USE_INSTANCING_COLOR` (o `color * 0.12` fixo: cinza no breu, sem a
  cor do bolsão);
- segunda instância **com** cor → o atributo nascia e a primeira virava
  `[1, 1, 1]`, ou seja **céu e bloco no máximo**. O cogumelo que já estava no
  lote estourava, e só o próximo `relight` corrigia.

As três chamadas do `game.js` (capim, cogumelo, espeleotema) passam cor, mas a
ordem de criação não é garantida pela cena: quem registra o tipo primeiro decide
o shader do lote inteiro.

**Correção**: `#ensureInstanceColor` cria o atributo **junto com o lote**, zerado,
e `addInstance` sempre escreve (sem cor = `[0, 0, 0]`, o valor honesto para uma
instância sem leitura de voxel). O `#grow` passa a copiar a cor
incondicionalmente.

## Bug 2 — a soma do termo quente estourava o chapéu

O material tinha **uma** transferência para as duas peças:
`caveAlbedo · (0.86·voxelWarmLight + brilho próprio)`. Medido com o pipeline do
three (atlas sRGB → linear → emissivo → saída sRGB), no breu:

| variante | topo do chapéu | com `vCaveBlock = 0.9` |
|---|---|---|
| vermelho | `[129,15,16]` | `[255,81,91]` — vira rosa |
| azul | `[33,79,129]` | `[145,213,255]` — vira branco |

O termo quente **somado** ao brilho próprio era a causa: encostar numa tocha
somava duas fontes no mesmo texel. E o azul saía 4× mais escuro que o vermelho
porque a normalização pelo pico do espectro ignora a luminância.

**Correção**: o chapéu é a **fonte** e a haste é só **corpo**. A marca viaja por
peça no atributo `caveOwnLight` (1 no chapéu, 0 na haste) e o fragmento escolhe
com `mix`: no chapéu, o brilho próprio (sem quente, sem modulação ambiente); na
haste, só o quente do voxel — no breu ela some junto do chão, como a rocha.

> O alfa do atributo `color` foi a primeira tentativa e está **errado**: o three
> liga `USE_COLOR_ALPHA` quando o atributo tem 4 componentes, e a haste (alfa 0)
> ficaria transparente. O orçamento de 8 atributos é do mesher do terreno, não
> desta geometria, que agora tem 5.

### Calibração

`mushroomGlowGain(spectrum, capAlbedo)` leva o brilho próprio à **mesma
luminância** nas duas cores. Duas distorções corrigidas de uma vez:

1. o espectro é **linear** (multiplicador de luz), só o albedo do atlas é sRGB —
   decodificar o espectro de novo escurecia os canais médios;
2. o albedo do cap não é neutro e difere por variante (topo do vermelho
   `[255,89,100]`, do azul `[159,220,255]`).

Alvo `MUSHROOM_GLOW_TARGET = 0.20`, medido no topo do chapéu:

| variante | breu e com tocha ao lado | saturação |
|---|---:|---:|
| vermelho | `[159,21,22]` | 0,87 |
| azul | `[34,82,133]` | 0,74 |

Desvio de luminância entre as cores: **1,3 %**. Nenhum canal no teto de 255. O
alvo é o máximo que o vermelho aceita: acima de ~0,25 o canal R passa de 1
**antes** do clamp (ganho ~2,9 sobre albedo 255) e o shader corta para laranja.

## Bug 3 — a tocha voltava tingida de vermelho ou azul

`updateHeldPointLight` só chamava `color.setHex` quando havia item com luz. No
caminho de desligar (item guardado, mão vazia, cabeça na água) zerava apenas
`intensity`. Repro em Node:

```
tocha    #ffcf87  int 2.09  alcance 13.5
vermelho #ff4a52  int 0.24  alcance 4.5
tocha    #ffcf87  int 2.09  alcance 13.5
mão vazia #ff4a52 int 0.00  alcance 4.5   ← cor e alcance do cogumelo
```

**Correção**: `resetHeldPointLight` explícito devolve cor, alcance, decaimento e
zera a intensidade; os dois caminhos de desligar passam por ele. A contagem de
`PointLight` na cena continua exatamente 1 em todo o ciclo (trocar de luz
recompila todos os materiais).

## Testes

`tests/glow-mushrooms.test.mjs` **35** (eram 27): lote nascendo com o atributo,
instância anterior sem cor não vira luz máxima, `#grow` preservando cor, marca
por peça na geometria, ganho alcançando o alvo, luminância igual entre as cores,
e o ganho **chegando ao material** (o `createCaveFeatureMaterial` descartava o
`tintGain` — bug silencioso achado escrevendo o teste).

`tests/held-torch.test.mjs` **9** (eram 4): troca de cor entre os dois cogumelos
e a tocha, retorno completo ao âmbar, reset ao guardar e ao mergulhar, e a cena
mantendo uma única `PointLight`.

`tests/light-dither.test.mjs` **6** (eram 5): cada módulo com GLSL embutido tem
de **carregar** — é o único teste que pega a crase dentro de comentário GLSL, que
já me mordeu cinco vezes (o regex que tentava achar a crase consumia o próprio
fechamento e não detectava nada).

## Verificação

- `node --test`: **1909/1909**
- `npm run check`: 466/466 arquivos, importmap em dia
- auditoria do material: zero uniforms mortos (`uCaveGlow`, `uCaveTint`,
  `uCaveTintMix`, `uCaveTintGain` todos usados no GLSL), zero atributos de
  vértice novos no mesher do terreno
- CI do PR #305: "Testes e validação" e "Partida online em dois navegadores"
  verdes (o segundo é o que pega NaN de shader — foi ele que achou o
  `voxelWarmLight(0)` na Etapa 1)
