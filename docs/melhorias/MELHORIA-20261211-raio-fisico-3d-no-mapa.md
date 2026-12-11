---
type: melhoria
date: 2026-12-11
status: concluido
tags:
  - clima
  - tempestade
  - relampago
  - raio
  - renderizacao
  - threejs
  - iluminacao
  - terreno
  - pwa
---

# Raio físico 3D no mapa (Parte 1.3)

## Contexto / Antes

A tempestade das Partes 1.1 e 1.2 já tinha relâmpago, trovão e reação de mobs.
Mas o **raio** era um template de céu, e isso tinha três consequências que
apareciam assim que o jogador prestava atenção:

1. **Ele seguia a câmera.** `world-sky.js` fazia
   `bolt.mesh.position.copy(cameraPosition)` a cada quadro. Andar para o lado
   não mudava a posição do raio em relação às árvores — ele era uma figura
   desenhada no vidro, não um objeto no mundo.
2. **Ele não tocava nada.** Era um `LineSegments` sem espessura, colado no
   horizonte. Nenhum bloco era atingido, nenhuma luz acendia no chão e a fauna
   reagia a uma coordenada **inventada** pelo azimute, não a um impacto real.
3. **O clarão ofuscava.** O flash global do céu e da neblina ia a 1 e cobria a
   tela inteira de branco — justo quando o raio deveria ser o que o olho segue.

## O que mudou / Depois

### 1. O raio cai numa coluna real

`createStormLightningSystem` agora recebe a origem do jogador e o mundo:

```js
system.update(dt, stormIntensity, player.pos, world);
```

A cada raio, `chooseStrikeColumn` sorteia **sete** colunas candidatas na coroa
de 12 a 68 blocos e fica com a **mais alta exposta ao céu**, com bônus para copa
de árvore. Coluna coberta por telhado, dentro de caverna ou fora de chunk
carregado é descartada. Reaproveita `readRainCeiling` ([[world-rain.js]]), então
"exposto ao céu" tem um significado só no projeto — o mesmo que decide se a
chuva molha.

**Buffer de segurança.** Raio natural nunca cai a menos de **9 blocos
horizontais** do jogador. Não é equilíbrio: um raio a 3 blocos seria dano ou
susto sem aviso nem defesa. Medido em 900 s de simulação: mínimo 15,57, máximo
67,06 horizontal, e **zero** abaixo do buffer.

Sem mundo (teste puro, carregamento), o sistema cai no formato de céu da 1.1 —
o raio ainda existe, só não toca o chão. Isso é explícito em
`physical: false` no disparo.

### 2. Geometria em coordenadas absolutas

[[world-lightning-bolt.js]] é puro: recebe a coluna e devolve segmentos. A base
fica exatamente no **centro** do bloco atingido (`x + 0.5`, `y + 0.5`,
`z + 0.5`) — um raio que nasce na borda parece cair na esquina, e o jogador lê
isso como erro.

- **6 a 9 segmentos** de tronco, subindo de `strikeY + 56` a `strikeY + 84`.
- Zigue-zague de 0,6 a 2,4 blocos por junta, **afinando em direção ao solo**.
- **1 a 3 galhos** que descem na diagonal e **não tocam o chão** — é o que os
  separa visualmente de um segundo raio.

Tudo determinístico pela semente do mundo (`mulberry32`), com buffers
pré-alocados de 18 segmentos. O pior caso (9 de tronco + 3 galhos × 3) é
contado, não chutado, e a geração **para** no buffer em vez de crescer.

O disparo passa a levar a posição física:

```js
{ x, y, z, strikeX, strikeY, strikeZ, surface, distance, intensity, physical }
```

A `distance` agora é **3D real** — é ela que vira o atraso do trovão em
[[world-thunder.js]] e a amplitude do tremor de câmera em
[[world-thunder-shake.js]].

### 3. Duas camadas volumétricas, na cena do mundo

[[world-lightning-render.js]] cria dois `InstancedMesh` e adiciona o grupo à
**`scene`** — nunca à câmera:

| Camada | Largura | Cor | Mistura |
| --- | --- | --- | --- |
| Núcleo | 0,16–0,24 bloco | `#f4f9ff` | normal, `depthWrite: true` |
| Aura | 0,42–0,65 bloco | `#7fb2ff` | aditiva, `depthWrite: false` |

Cada segmento vira um prisma entre dois pontos (`compose` de matriz com
quaternion de Y para a direção), com espessura interpolada por segmento. Um raio
novo reescreve as matrizes **uma vez**; o laço por quadro só mexe no
deslocamento do grupo e nas opacidades. Zero alocação.

### 4. Piscada em pulsos discretos

`boltPulseAt` divide a janela de 0,35–0,45 s em **3 ou 4 pulsos** separados por
apagões de 25–45 ms. Um fade contínuo lê como lâmpada; o raio de verdade acende
e apaga aos trancos porque o canal ionizado rearma assim. Cada pulso **desloca o
raio de lado** (0,18 bloco), e o sentido alterna **entre raios** — com contador
de módulo, não por instância.

### 5. O clarão de tela cheia recua

`skyFrame.flash` passa por `SCREEN_FLASH_SCALE` (**0,42**) em
`game-state.js`. O que sobe no céu é o resíduo atmosférico; o protagonismo é do
feixe 3D e do pulso de luz no ponto do impacto. O relógio do relâmpago **não
muda** — o trovão continua chegando no mesmo instante, então a acessibilidade
(que mexe só no pico) continua sincronizada.

### 6. Impacto no terreno

[[world-lightning-impact.js]] monta um **plano** (puro) e o `game.js` aplica.
Quatro canais: luz, partículas, som, terreno — nessa ordem, para o mundo já ter
o efeito visual se algo falhar.

| Bloco atingido | O que acontece |
| --- | --- |
| `GRASS` | vira `DIRT`, mais até **2** vizinhos de grama |
| `LEAVES` | até **2** folhas viram ar — **nunca** o tronco |
| `WATER` | nada muda: vapor e chiado (`STEAM`) |
| `SAND` | `SPARK` — ver a nota abaixo |
| Protegido | `SPARK`: faísca, luz e som. **Nenhum bloco muda** |

**A blindagem.** 29 blocos são intocáveis: tábua, tronco, mesa, porta (as cinco
variantes), lã (os três blocos — as variantes 96–98 são o *item*), baú, fornalha,
cama (as seis), tocha e lanterna, pedra, terra, cascalho, pedregulho. O plano
**filtra por conta própria**: um bloco protegido nunca entra, mesmo que quem
chama erre a lista. E o `game.js` recheca antes de chamar `setBlock` — a
blindagem não depende de uma camada só.

**Nenhum fogo existe.** A tabela de efeitos não tem `FIRE`, e o módulo não
conhece propagação. "Sem incêndio" não é uma checagem que pode falhar: é uma
categoria que não foi criada.

### 7. A decisão sobre areia → vidro

A especificação pedia `SAND` → `GLASS` (fulgurito). **O jogo não tem bloco de
vidro** — o catálogo tem 97 IDs e nenhum `GLASS`. Criar um vidro só para o raio
seria inventar um bloco que o jogador não obtém nem usa.

A decisão foi **não inventar**: areia atingida recebe `SPARK`, como as
construções, mas por outro motivo — não é blindagem, é ausência de destino. A
decisão está escrita em `HAS_GLASS_BLOCK = false` para o teste afirmá-la em vez
de descobri-la por acidente, e para o dia em que houver vidro: preencher
`ID.GLASS` e trocar a constante liga o caminho.

### 8. Luz sem segunda `PointLight`

A especificação pede "pulso de luz pontual" no impacto. O repositório tem uma
invariante testada: **uma única `PointLight`** no jogo (a do item na mão), porque
o Three **recompila todos os materiais** quando muda a quantidade de luzes. Uma
segunda luz permanente custaria um engasgo de shader para um efeito de 0,22 s
por raio.

O impacto acende no canal que já existe: soma na `hemiLight` (a luz difusa que o
clarão do céu já move), com queda **quadrática** em 0,22 s. O recorte espacial
vem do feixe estar ali e das partículas no ponto — que é o que o jogador lê como
"aqui". O módulo é puro (`level` por quadro), então a curva é testável sem WebGL.

### 9. Comandos `/raio` e `/lightning`

Disparam um raio **na hora**, no bloco mirado (ou 14 blocos à frente, olhando
para o céu). Autocompletam por Tab porque a lista deriva de `CHAT_COMMANDS`.
`strikeAt` usa o mesmo objeto de raio, então trovão, tremor e reação dos mobs
acontecem exatamente como num raio natural.

### 10. Opção *Impacto do raio no terreno*

Em **Efeitos**, ligada por padrão. Desligada, luz, faísca e som continuam — é
uma opção de **alteração do mundo**, não de feedback.

## Arquivos afetados

- `src/world/world-lightning-bolt.js` — **novo**: geometria, pulso, seleção de
  coluna, tabela de efeitos e a blindagem.
- `src/world/world-lightning-render.js` — **novo**: as duas camadas volumétricas.
- `src/world/world-lightning-impact.js` — **novo**: pulso de luz, faíscas, plano
  de terreno.
- `src/world/world-storm.js` — coluna real, `strikeAt`, `clearPhysical`, o raio
  físico na API.
- `world-sky.js` — o raio deixou de ser posicionado na câmera.
- `src/core/game-state.js` — `SCREEN_FLASH_SCALE` no clarão, pulso na `hemiLight`.
- `src/core/game.js` — renderizador na cena, impacto, pulso por quadro, limpeza.
- `src/core/game-hud-input.js` — `spawnLightning` para `/raio`.
- `src/core/game-render-environment.js` — `lightningTerrainImpact` ao vivo.
- `world-chat-commands.js` — `/raio` e `/lightning`.
- `world-audio.js` — `playLightningCrackle` (estalo + chiado de vapor).
- `world-game-settings.js`, `world-options-view.js`, `index.html` — a opção nova.
- `service-worker.js` — os três módulos na casca, `CACHE_VERSION` v73.
- `tests/physical-lightning-bolt.test.mjs` — **25 testes novos**.
- `tests/storm-lightning.test.mjs`, `tests/options-effects.test.mjs`,
  `tests/game-settings.test.mjs` — atualizados para o contrato novo.

## Validação

- `npm run stamp` → `carimbado: index.html.`
- `npm run check` → `sintaxe: 495/495 arquivos ok`, importmap e caches em dia.
- `npm test` → **2144/2144**, sem falhas (eram 2119: +25 do raio físico).
- Simulação de 600 s: **49 raios físicos, zero templates de céu**, todos em
  superfície sólida.
- Simulação de 900 s: distância horizontal mínima **15,57**, máxima **67,06**,
  e **zero** abaixo do buffer de 9.
- Renderizador conferido com o Three real: grupo filho da **cena**, matrizes de
  instância em coordenadas de mundo (`5.5, 68.1, 5.1` para uma coluna em 5),
  aura aditiva sem `depthWrite`, núcleo com.

## Lição

**A invariante que quase virou bug.** O primeiro desenho criava uma `PointLight`
para o impacto. Cinco testes falharam de uma vez — e um deles existia
exatamente para isso: *"PointLight: continua existindo uma só (a da mão)"*. A
razão está documentada desde a luz do Mofim: o Three recompila **todos** os
materiais quando muda a quantidade de luzes. A tentação era afrouxar o teste
("agora são duas, é só ajustar"). O certo era respeitar a arquitetura: o pulso
entrou na luz difusa que já existia, e o efeito ficou igual — o olho não sabe de
onde vem a luz.

**O bug repetido.** A alternância do deslocamento lateral usava
`pulse.sign = -pulse.sign`, por instância. Duas instâncias criadas juntas
nascem com o mesmo sinal e deslocam para o mesmo lado — **o mesmo erro que o
tremor de câmera já tinha tido**. A correção é a mesma: contador de módulo. Vale
registrar que o erro voltou; a lição não é "cuidado com sinais", é "estado que
descreve o **mundo** (qual raio é este?) não pode morar na instância".

**O teste que descrevia o passado.** `storm-lightning.test.mjs` afirmava que o
céu acendia o raio quando o clarão passava de 0,05. Esse comportamento foi
removido de propósito. O teste foi **reescrito** para afirmar o contrato novo (o
céu nunca desenha o raio), não apagado — apagar seria perder a guarda contra o
template voltar.
