---
type: bug-report
date: 2026-12-12
status: resolvido
component:
  - "[[game.js]]"
  - "[[world-falling-leaves.js]]"
  - "[[world-particle-lighting.js]]"
  - "[[world-lighting.js]]"
  - "[[falling-leaves-lighting.test]]"
tags: [bug, folhas, tocha, iluminação, normalização, rgba, cogumelo]
---

# A tocha colocada apagava as folhas em vez de iluminá-las

## Contexto e Sintomas

Depois da correção de [[BUG-20261212-iluminacao-folhas-caindo]], as folhas
passaram a compor luz RGB de verdade: céu, tocha na mão e voxel. Mas **tocha
colocada no mundo continuava sem efeito** — e pior que sem efeito: a folha
**apagava**.

Medido com o código real, folha em queda, noite, `skyLight = 0`:

| `blockLight` do voxel | Cor final | O que acontece |
| --- | --- | --- |
| `1` (normalizado) | `(0.059, 0.080, 0.006)` | ilumina — âmbar |
| `12` (tocha colocada real) | `(0.000, 0.000, 0.000)` | **apaga** |
| `15` (tocha adjacente) | `(0.000, 0.000, 0.000)` | **apaga** |

Uma tocha acesa ao lado da folha a deixava **mais escura** do que o breu sem
tocha nenhuma.

## Causa Raiz

`game.js` montava um `readLight` próprio para as folhas:

```js
readLight: (x, y, z) => {
    const lx = Math.floor(x), ly = Math.floor(y), lz = Math.floor(z);
    ...
    return { sky: chunk.skyLight[i], block: chunk.blockLight[i] };
},
```

Três defeitos em uma linha:

### 1. Nível cru onde o contrato pede 0..1

`chunk.blockLight[i]` vai de **0 a 15**. O `particleLightInto` chama
`lightLevelOrZero`, que **rejeita qualquer valor acima de 1 devolvendo 0**:

```js
export function lightLevelOrZero(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0 || n > 1.000001) return 0;
    return n > 1 ? 1 : n;
}
```

A rejeição está **certa** — é a defesa que impede um save corrompido de acender
um sol onde não há leitura ([[BUG-20261209-particulas-claras-caverna-fechada]]).
O errado era o chamador entregar nível de chunk para uma API de 0..1.

O resultado é perverso: **quanto mais forte a tocha, mais preta a folha**. Nível
1 passava no filtro e iluminava; nível 12 — uma tocha de verdade — virava zero.

### 2. A matiz era descartada

O chunk guarda `blockLightColor` (o `hue` do cogumelo, usado por
`readRgbLightCell`), mas a leitura das folhas montava um objeto novo com só
`sky` e `block`. Cogumelo luminoso tingia a lasca de pedra ao lado e **não
tingia a folha**.

### 3. Sem interpolação

A folha pegava o voxel inteiro (`Math.floor`); as partículas interpolam os oito
cantos. A folha atravessava a fronteira da luz em degrau, e as duas coisas no
mesmo ponto discordavam.

### Por que a suíte inteira estava verde

Os testes do módulo usavam `{ sky, block }` com **nível normalizado** — o único
formato que o defeito aceitava. O erro estava no **ponto de integração**, entre o
chunk e o módulo, e nenhum teste olhava ali.

## Solução Aplicada

As folhas passaram a usar a **mesma API canônica** dos estilhaços de bloco:

```js
readLight: (x, y, z, out) => sampleVoxelLight(x, y, z, readObjectLight, out),
```

`sampleVoxelLight` ([[world-lighting.js]]) resolve os três defeitos de uma vez:
normaliza os níveis, preserva `hue`/`hueStrength` e interpola os oito cantos.
É a mesma amostragem que o terreno, o jogador e as partículas usam — a folha e o
caco ao lado dela agora leem números idênticos.

Além disso, o módulo ganhou **normalização defensiva** em `readLeafCell`:

```js
if (cell.sky > 1) cell.sky /= 15;
if (cell.block > 1) cell.block /= 15;
```

Valores acima de 1 só podem ser nível de chunk — não existe luz 15× no contrato
0..1. Isso protege prévias em `tools/`, fixtures de teste e qualquer chamador
antigo, sem afetar o caminho do jogo (que já entrega normalizado).

### Verificações que não viraram mudança

O pedido levantou suspeitas que **não** se confirmaram, e vale registrar para não
serem reabertas:

- **Ordem no quadro.** `updateHand(dt)` roda na linha 2232 do laço e
  `fallingLeaves.update` na 2325 — a `PointLight` está atualizada 93 linhas
  antes. Não havia defasagem.
- **Divergência de nome.** As folhas usam `getHeldLight`, exatamente o mesmo
  gancho de `world-break-particles.js`, e leem o mesmo retrato
  `readParticleHeldLight`. Não havia `heldTorch` vs `pointLight`.
- **`active` vs `intensity > 0`.** `readParticleHeldLight` já define
  `active = light.intensity > 0`, e `heldTorchWarmthAt` exige `active === true`.
  Consistente.
- **Alcance da tocha.** `HELD_LIGHTS` define `distance: 13.5`, `decay: 0.82`,
  `base: 1.95` e cor `#ffcf87`. Medido: 0,72 de calor a 0,5 bloco, 0,17 a 5,
  0,09 a 8. O pedido citava 7–9 blocos; o real é 13,5, e a atenuação é a mesma
  das partículas por construção (as duas chamam `heldTorchWarmthAt`).
- **Tremor da chama.** `getTime` usa `performance.now()` real, e
  `torchFlickerAt` modula a chama. Já funcionava.

## Regra de Evolução para a IA

1. **Nível de chunk (0..15) e luz normalizada (0..1) são tipos diferentes com a
   mesma aparência.** `lightLevelOrZero` rejeita cru de propósito; quem lê chunk
   tem de dividir por 15 na fronteira.
2. **O ponto de integração é onde os testes não olham.** Um módulo correto
   alimentado com dado no formato errado passa em todos os testes do módulo. O
   teste que faltava lia o `game.js` e conferia **qual** função alimentava o
   sistema, não só que ele funcionava.
3. **Fixture com o valor limítrofe esconde o defeito.** `block: 1` era o único
   nível cru que passava no filtro. Testar luz com nível 1 é testar o caso que
   nunca ocorre no jogo.
4. **"Sem efeito" e "efeito oposto" têm a mesma causa.** Rejeitar 12 como
   inválido não deixou a folha sem luz: deixou no breu **absoluto**, pior que o
   estado anterior à correção.

## Validação

```text
npm run stamp -> carimbado: index.html.
npm run check -> sintaxe: 496/496 arquivos ok
                 importmap: carimbos em dia
                 tudo em dia.
npm test      -> 2162/2162 (eram 2157; +5 testes)
```

Cinco testes novos em [[falling-leaves-lighting.test]], verificados falhando ao
reverter a correção: sem a normalização, **3 falham** (tocha crua, cru vs
normalizado, cogumelo). O teste de integração confere que o `game.js` deixou de
ler `chunk.blockLight[i]` no caminho das folhas.

## Lição

A correção anterior estava certa e o teste estava errado: ele usava o formato que
o bug aceitava. A folha "não reagia à tocha" não porque faltasse a tocha, mas
porque a força da tocha era exatamente o que a desligava — e nenhum teste tinha
usado uma tocha de verdade.
