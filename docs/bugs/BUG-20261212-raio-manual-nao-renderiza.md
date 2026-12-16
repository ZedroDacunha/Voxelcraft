---
type: bug-report
date: 2026-12-12
status: resolvido
component:
  - "[[world-lightning-render.js]]"
  - "[[world-lightning-bolt.js]]"
  - "[[game-hud-input.js]]"
  - "[[game.js]]"
  - "[[world-storm.js]]"
  - "[[physical-lightning-bolt.test]]"
tags: [bug, relâmpago, raio, three-js, escala, ordem-de-atualização, renderização]
---

# `/raio` dava clarão no céu, mas nenhum feixe no mapa

## Contexto e Sintomas

O raio físico 3D da 1.3 foi entregue no PR #318 e validado por 25 testes. Mesmo
assim, no jogo, `/raio` e `/lightning` produziam **o clarão de tela e o trovão,
e nada de feixe**: o céu piscava, o som vinha, e o mapa continuava absolutamente
limpo.

O sintoma enganava em duas frentes. Primeiro, parecia um problema de
**visibilidade** — "o raio está aí, mas não aparece" —, o que levava a suspeitar
de frustum culling, de material, ou de o objeto estar na câmera em vez de na
cena. Nada disso era verdade: as três coisas já estavam corretas desde o #318
(`frustumCulled = false` na linha 68 do renderizador, o grupo é filho da `scene`,
e o `update` roda em todo quadro). Segundo, o clarão funcionava, o que fazia
parecer que o disparo chegava — e chegava mesmo. O que não chegava era o raio no
buffer do renderizador.

A auditoria só fechou quando o caminho foi medido **em número de quadros**:
15/40 quadros com o feixe visível em clima limpo, e **0/40** com
`stormIntensity = 1`. Um número, não uma impressão.

## Causa Raiz

Eram **dois defeitos independentes**, e cada um sozinho já era suficiente para
esconder o raio. A razão de os 25 testes da 1.3 não pegarem nenhum dos dois é que
todos eles testavam as peças isoladas, e o bug vivia **entre** as peças.

### 1. Escala dupla na espessura

Em [[world-lightning-render.js]], a geometria do cilindro era criada com o raio
da camada:

```js
const geometry = new THREE.CylinderGeometry(radius, radius, 1, 4, 1, true);
```

E a matriz da instância escalava pela largura de novo:

```js
matrix.compose(pos, quat, set(escalaX = width, 1, width));
```

O diâmetro final era `largura²`, não `largura`. Medido com o Three real:

| Camada | Largura pedida | Largura final | Erro |
| --- | --- | --- | --- |
| Núcleo | 0,24 bloco | **0,0565** | 4,2× fino demais |
| Aura | 0,60 bloco | 0,4141 | 1,45× fina |

Um cilindro de 5,6 cm renderizado a 14–68 blocos de distância é sub-pixel na
maior parte dos casos. O raio **existia** no buffer — o teste de segmentos
passava —, mas não ocupava pixel nenhum na tela.

A correção é a geometria ser a **unidade**: `CylinderGeometry(0,5, 0,5, …)`, com
diâmetro 1. A espessura real entra inteira pela escala da instância, e o
`userData.baseRadius = 0,5` deixa o teste conferir a unidade sem repetir a conta.
Resultado medido: núcleo **0,236** e aura **0,637** bloco.

### 2. O relógio do pulso acumulava desde o início do jogo

Este era o defeito que fazia o raio **nunca** aparecer, nem por um quadro.

Em [[game.js]], o pulso era lido antes do consumo da fila:

```js
// bloco do pulso (linha ~2070, ANTES do disparo)
world.impactClock += dt;
boltPulseAt(pulso, world.impactClock);
world.lightningRenderer.update(...);
if (world.impactClock >= pulso.duration) {
    world.lightningRenderer.clear();   // <-- mata o feixe
    world.storm.clearPhysical();
}

// ... e só depois, na linha ~2148:
if (trigger.physical) {
    world.lightningRenderer.setBolt(fisico.bolt, fisico.pulse);
    world.impactClock = 0;            // <-- tarde demais neste quadro
}
```

O `impactClock` somava `dt` desde o primeiro quadro do jogo e só era zerado
quando o raio **chegava**. Mas no quadro do disparo o pulso já tinha sido
avaliado com o valor antigo. Se o jogador estivesse no mundo há mais de ~0,4 s —
que é sempre, fora os primeiros 24 quadros —, `clock >= duration` já era verdade
e o `clear()` escondia o feixe **no mesmo quadro em que ele foi escrito**.
Reproduzido com o código real: **0/60 quadros visíveis**, `segments = 0` no fim.

Com `stormIntensity = 1` o defeito ficava ainda mais nítido, porque o raio
natural também zera `pulse.on` no meio do caminho. Era esse o "clarão sem raio"
que o jogador via.

A correção tem duas partes, e as duas importam:

1. **Ordem**: o dreno da fila (`consumeTriggeredLightnings` → `setBolt` →
   `impactClock = 0`) roda **antes** do pulso. O quadro do disparo já chega com
   `segments > 0`.
2. **Relógio por raio**: o pulso só avança `if (world.lightningRenderer.segments > 0)`.
   Antes de o raio entrar no buffer, o relógio não corre — não existe "raio
   anterior" cujo pulso valha a pena ler.

Medido depois: **30/30 rodadas com feixe visível**, média de 13,6 quadros por
raio (o pulso de 0,40–0,50 s a 60 Hz).

## Desacoplamento do clima

O `setBolt` vivia dentro do bloco de clima, atrás de `worldRunning`,
`inventoryOpen` e de `!document.hidden`. Isso amarrava um comando explícito do
jogador à intensidade da tempestade e ao foco da aba. O dreno foi promovido para
fora dessas guardas: **quem decide se há raio é a fila do `world-storm.js`**, não
o clima. O agendamento do trovão, da fauna e do tremor foi extraído para
`scheduleLightningReaction()`, chamada no dreno — assim o caminho natural e o do
comando usam exatamente a mesma função, sem duplicar lógica.

## Alvo do comando

O `spawnLightning()` de [[game-hud-input.js]] tinha três problemas:

- **Fallback de 14 blocos** e `+sin(look.yaw)`, que aponta para **trás** (a
  frente da câmera `YXZ` é `(-sin, -cos)`). Olhando para o céu, o raio caía atrás
  do jogador. Agora são **16 blocos à frente**, conferidos contra o próprio
  Three em três ângulos.
- **Sem guard de superfície**: agora `Number.isFinite(teto)` rejeita
  `Infinity`/`-Infinity` (chunk não carregado, coluna só de ar) e
  `if (y <= 0) return false` impede o raio enterrado.
- **Nenhuma consulta ao clima**: verificado por teste.

## Piscada

Os spans eram iguais, então o apagão saía em 50 ms e o total em 0,35–0,45 s,
enquanto a especificação pede **25–45 ms** de apagão e **0,40–0,50 s** de total.
Agora o apagão tem duração própria (`pulse.dark`, 25–45 ms) e os pulsos acesos
dividem o resto da janela. Medido em 200 sementes: total **0,400–0,500 s**,
apagões **0,025–0,045 s**.

## Testes de Regressão

Quatro testes novos em [[physical-lightning-bolt.test]], e cada um falha se a
correção for revertida — verificado revertendo uma a uma:

| Teste | O que mede | Falha ao reverter |
| --- | --- | --- |
| `o feixe do /raio aparece e sobrevive ao primeiro quadro` | 12 rodadas do caminho real na ordem do `game.js`, clima limpo, `impactClock` em 3,3 s | 0/12 rodadas com feixe |
| `a espessura final é a da especificação, não o quadrado dela` | decompõe a matriz da instância e mede o diâmetro final | núcleo 0,057 / aura 0,414 |
| `o dreno do raio fica fora das guardas de clima e de aba oculta` | a ordem dreno → pulso no texto do `game.js` | sem o dreno, o teste não acha o trecho |
| `o /raio projeta ~16 blocos à frente e nunca mira abaixo do chão` | `-sin/-cos`, o guard de `y <= 0`, ausência de `stormIntensity` | 14 blocos, `+sin`, sem guard |

O primeiro é o que fecha o bug de verdade: ele roda o caminho de produção, com
o relógio já acumulado, e conta quadros — não presença de código.

## Validação

```text
npm run stamp -> carimbado: index.html.
npm run check -> sintaxe: 495/495 arquivos ok
                 importmap: carimbos em dia
                 tudo em dia.
npm test      -> 2148/2148 (eram 2144; +4 testes de regressão)
```

## Lição

Os 25 testes da 1.3 perguntavam "o raio tem coordenadas absolutas?", "a coluna é
válida?", "o terreno é respeitado?". Todos respondiam que sim, e o jogador não
via nada. O que faltava era perguntar **pelo caminho montado**: uma peça certa e
a outra certa podem se anular — geometria com a largura e matriz com a largura de
novo; pulso antes do disparo. Testar as peças não testa a composição, e o
`impactClock` acumulado só se revela quando o relógio começa longe de zero, que é
o único estado em que o jogador de verdade está.
