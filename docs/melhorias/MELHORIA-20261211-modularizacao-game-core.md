---
data: 2026-12-11
status: concluido
tipo: refatoração estrutural
esfera: arquitetura do núcleo, carregamento ESM e CI
arquivos_principais:
  - src/core/game.js
  - src/core/game-state.js
  - src/core/game-hud-input.js
  - src/core/game-block-actions.js
  - src/core/game-render-environment.js
  - src/core/game-world-session.js
  - tests/game-core-modularity.test.mjs
  - tests/game-core-load.test.mjs
---

# Modularização do núcleo do jogo (`src/core/game.js`)

**Arquivo original:** `src/core/game.js` — 346 KB, um único módulo ESM com a
classe `World`, o HUD, a entrada, o render, as ações de bloco, a física e o save.

## O problema

A divisão dialoga com o que [[MELHORIA-20261205-otimizacao-cpu-gc-shaders]] fez
pelo lado da performance (pooling, shaders estáveis) e com
[[MELHORIA-20261204-mesher-worker-e-upload-budget]], que já tinha tirado o
mesher do laço principal: aqui o alvo é o **desenho do código**, não o quadro.

O `game.js` tinha virado o ponto onde tudo encosta em tudo. Um arquivo de 346 KB
tem três custos concretos:

1. **Leitura.** Abrir o arquivo no editor e procurar uma função exige saber de
   antemão em que região ela está. O `Ctrl+F` acha o nome; entender quem chama,
   não.
2. **Revisão.** Um PR que mexe em iluminação aparece no mesmo arquivo que um que
   mexe em inventário. O diff fica grande e o conflito é garantido.
3. **Edição assistida.** Ferramentas de análise e de refatoração (e o próprio
   agente que escreve este documento) tropeçam no tamanho: cada mudança exige
   reler centenas de linhas de contexto.

O objetivo **não** era "ter módulos". Era separar por **dono do estado**: cada
pedaço de estado mutável passa a ter um único lugar onde é escrito, e cada
subsistema declara do que depende.

## A arquitetura

Seis arquivos, um grafo **acíclico**, sem bundler e sem etapa de build — o
navegador continua importando cada arquivo pela rede.

| Arquivo | Linhas | Papel |
|---|---:|---|
| `game-state.js` | 1265 | **Raiz do grafo.** Estado mutável compartilhado, configuração de boot (Three, preferências, semente), singletons da cena e os setters `setX`. |
| `game-render-environment.js` | 494 | Câmera em 1ª/3ª pessoa, céu, ciclo do dia, luzes, nuvens, chuva, resolução e FXAA. |
| `game-block-actions.js` | 718 | Mira, mineração, colocação, combate, baús, fornalhas, camas e portas. |
| `game-hud-input.js` | 1494 | HUD em DOM, teclado/mouse/toque, inventário, chat e sobrevivência. |
| `game-world-session.js` | 1976 | Classe `World`, chunks, save, online, física do jogador e dormir. |
| `game.js` | 1970 | **Orquestrador.** Importa os cinco, monta o mundo e roda o laço. |

Grafo de dependências (verificado por teste):

```
game.js ──► game-state, game-render-environment, game-hud-input,
            game-block-actions, game-world-session

game-world-session ──► game-block-actions, game-hud-input, game-state
game-block-actions ──► game-hud-input, game-state
game-render-environment ──► game-hud-input, game-world-session, game-state
game-hud-input ──► game-state
game-state ──► ∅
```

`game-state.js` não importa nada do núcleo. É o que permite que ele seja a raiz:
nada pode ser avaliado antes dele, então tudo o que ele precisa tem de chegar de
fora do núcleo (Three, catálogo, preferências).

## As duas regras

**1. Binding vivo, não cópia.** O estado é exportado como `let` no topo. Quem
importa lê o valor atual — sem cópia, sem alocação por quadro, sem `getX()` no
laço de animação.

**2. Quem não é dono não escreve.** Em ESM, atribuir a um binding importado é um
`TypeError` em tempo de execução. O estado exporta `setX(valor)` para os pontos
que precisam escrever de fora, e cada dono declara os seus.

## Os sete bugs que a divisão criou (e que os testes agora pegam)

Nenhum dos cinco dava erro de compilação. Os três primeiros travavam o jogo na
primeira tela — ou, no caso do 3, a conexão entre os dois jogadores; os dois
últimos passavam por toda a suíte local.

### 1. Nomes que "sempre estavam lá"

O `game.js` declarava `THREE`, `GAME_SETTINGS`, `SEED`, `ACTIVE_WORLD`,
`FORCED_PIXEL_RATIO`, `RENDER_DISTANCE` e os singletons da cena
(`scene`, `camera`, `renderer`, `world`…) no topo. Quando os subsistemas foram
extraídos, o corpo do código foi junto — mas as declarações ficaram.

O resultado era `game-state.js` usando `THREE` sem o ter:

```js
const spriteMaterial = new THREE.MeshLambertMaterial({ vertexColors: true });
//                    ^ ReferenceError: THREE is not defined
```

A correção foi mover a configuração de boot e os singletons para
`game-state.js`, que é a raiz do grafo e por isso pode carregá-los antes de
qualquer outro módulo. Os caminhos do Three passaram a ser resolvidos com
`new URL(spec, import.meta.url)`, porque `./vendor/...` relativo à página
quebraria agora que o loader mora em `src/core/`.

### 2. Setters que faltavam

A conversão de `x = valor` para `setX(valor)` não podia ser mecânica. Um caso
escapou e virou **recursão infinita**:

```js
function setTouchEditing(on) {
    …
    setTouchEditing(on);   // chamava a si mesmo, para sempre
}
```

O nome do setter colidia com o nome da função local do `game-hud-input.js`.
A correção foi importar com alias (`setTouchEditing as setTouchEditingDoEstado`).

### 3. O nome que só existia no arquivo onde era usado

Os dois bugs acima apareceram no primeiro carregamento. O terceiro só apareceu
na "Partida online em dois navegadores", o teste de ponta a ponta que abre dois
navegadores e espera os dois jogadores se verem.

Na divisão, o `let dead = false` (e mais dezesseis bindings: `selectedSlot`,
`hunger`, `wantToCrouch`, `moveBackward`, `hemiLight`, `worldSky`, `fxaa`…)
mudou-se para o `game-state.js`. Cada **uso** no `game.js` continuou escrito
como antes — e compila, porque é só um identificador. Só que, em ESM, um nome
usado sem import não é erro de sintaxe: é `ReferenceError` na hora em que
aquela linha roda.

```js
document.addEventListener('pointerup', () => {
    if (!playing() || inventoryOpen || chat.open || dead) return;
    //                                          ^ ReferenceError
});
```

O estrago: `dead` era lido dentro dos handlers de `pointerup`, `pointerdown` e
`keydown`. Todo clique estourava, a exceção subia, o `startPlay()` nunca
terminava e o `peerAvatar` do outro jogador ficava invisível para sempre. O
teste de dupla esperava 120 segundos por `window.dbg.peerPosition()` e recebia
`null`. Nenhum teste de texto pegava: o nome **estava** no arquivo.

O que pegou foi o CI, e o que consertou foi a lista completa de nomes exported
pelo estado e usados sem import — 17 no `game.js`, 1 no `game-hud-input.js`
(`controls`, usado em `controls.unlock()` ao abrir o chat e o inventário).

Junto, dois estragos da troca mecânica `x = valor` → `setX(valor)`:

```js
setExhaustionexhaustion + (x)      // era exhaustion += x
setBreathTimerbreathTimer + (dt)   // era breathTimer += dt
```

A regex casou `nome =` dentro de `nome +=` e colou o setter no nome. Isso é
`ReferenceError` no primeiro `addExhaustion` (todo dano recebido) e no primeiro
quadro de fôlego — e é a razão de o teste 5 abaixo existir: ele confere que
todo nome usado tem dono.

### 4. `scene` e `look` na sessão: o `startOnlinePlay` que nunca rodava

O corpo do `startOnlinePlay` foi para o `game-world-session.js`, mas dois nomes
que ele usa ficaram no `game-state.js` sem o import:

```js
function startOnlinePlay() {
    peerAvatar = createPlayerModel(THREE);
    scene.add(peerAvatar.root);          // ReferenceError: scene is not defined
```

O `init` do `game.js` chama `startOnlinePlay()` perto do fim. A exceção subia
até o `catch` do topo, que chama `showWorldLoadError`. O mundo carregava, o
`init` morria ali, e o `peerAvatar` nunca entrava na cena — então
`window.dbg.peerPosition()` devolvia `null` para sempre, e o teste de dois
navegadores esperava os 120 s. O `updateOnlinePlay`, que manda a pose a cada
100 ms, tinha o mesmo problema com `look` (`look.yaw`), mas esse só aparecia
depois do primeiro conserto.

Foi o par mais caro de achar: nenhum teste local importa o `game.js` de
verdade, e o `startOnlinePlay` só roda com `ACTIVE_WORLD.online`.

### 5. O binding que passou a ter dois donos

Mover um `let` para o estado sem apagar a declaração antiga não dá erro nenhum:
os dois arquivos compilam, os dois têm o nome, e **cada um escreve no seu**.

```js
// game.js
const worldClouds = createWorldClouds({ … });   // a nuvem de verdade
// game-state.js
export let worldClouds = null;                  // a que os outros módulos leem
```

O `game-render-environment.js` importa `worldClouds` do estado para aplicar a
opção de gráficos; o `game.js` escrevia na cópia dele. Efeito: `null.setVisible`
no primeiro `applyGameSettings` da inicialização — o mundo nem chegava a
carregar. O mesmo padrão existia em `creativeFlight` (o voo criativo nascia
como `{ flying: false }` no `game.js`, e o `game-hud-input.js` desligava o voo
no objeto `null` do estado), em `zombiePopulation`, em `contactShadows` e em
`leftHeld`.

`leftHeld` é o caso mais instrutivo, porque **não** quebrava na inicialização:

```js
// game.js, no pointerdown
leftHeld = attackHeld({ mouse: mouseLeftHeld, … });   // objeto privado
// game-block-actions.js
if (!leftHeld && !options?.tap) return false;         // sempre false
```

Cavar pelo mouse deixava de funcionar — só a tecla. Nenhum teste pegava: o
carregamento dos módulos passa, e o teste de duplo clique do CI usa
`dbg.setBlock`, que não passa por `leftHeld`.

A correção foi dar um dono só a cada binding. Onde o valor precisa nascer no
`game.js` (depende de `THREE`), o estado declara o slot e o `game.js` publica
nele no boot, com o comentário explicando que ali não se cria binding:

```js
const worldClouds = createWorldClouds({ … });
setWorldClouds(worldClouds);   // publica no estado, dono do binding
```

Junto, um quinto bug de nome, o mesmo tipo do bug 2: o `game-state.js` ganhou um
`setTouchEditing`, que **sombreava** a função de mesmo nome do
`game-hud-input.js` — a que faz a classe `touch-editing` no `<body>`, chama
`endPieceDrag()` e aplica as posições. Quem importava o setter do estado (o
`game.js`, com `setTouchEditing(true)`) recebia um no-op. O setter foi renomeado
para `setTouchEditingState`, e o `game-hud-input.js` mantém a função com o corpo
original.

### 6. O setter que devolvia `undefined`

A conversão de `x = v` para `setX(v)` está certa quando ninguém usa o valor.
Quando alguém usa, o resultado muda em silêncio:

```js
// main
const dropId = `${SEED}:${++onlineDropSequence}`;          // "1:1"
// depois da divisão
const dropId = `${SEED}:${setOnlineDropSequence(n + 1)}`;  // "1:undefined"
```

O `setter` não tem `return`. O drop remoto passava a ter um id que não casava
com o registro no estado, então o item sumia para o colega. Um `if` separado,
antes de montar o id, resolve — e o teste 7 é a catraca.

### 7. `mouseLeftHeld`, que o `resetInputFlags` lia de outro módulo

O `resetInputFlags` foi para o `game-state.js`, mas `mouseLeftHeld` ficou no
`game.js`. Todo reset estourava:

```js
function resetInputFlags() {
    ({ …, leftHeld, mouseLeftHeld } = resetInputState({ … }));
    //               ^ ReferenceError: mouseLeftHeld is not defined
```

E o custo não foi só o mouse: **`openChat()` chama `resetInputFlags()` na
primeira linha**. Tocar no botão de chat não abria nada, e o Playwright
esperava 30 s pelo `#chat-input` — foi exatamente a etapa em que o CI parou
depois de o `peerPosition` passar a funcionar. O binding passou para o estado,
o `game.js` importa e escreve pelo `setMouseLeftHeld`.

## Como essas falhas foram encontradas

Nenhuma aparecia nos 1999 testes locais. O que valeu foi **executar o caminho
online**, não ler o código:

- `tests/game-core-load.test.mjs` só avalia o topo dos módulos; handlers de
  `pointerup` e `startOnlinePlay` nunca rodam.
- Um harness descartável copia `src/core/` para um diretório temporário, publica
  `scene`/`world`/`camera`/`controls` pelo estado e chama as funções da sessão
  uma a uma, com um `online` falso que guarda o callback de `receive`. Foi
  assim que `scene` e `look` (bugs 3 e 4 do `startOnlinePlay`) apareceram como
  `ReferenceError`, e o `peerAvatar.root.visible` virou `true` só depois do
  conserto — o caminho que o CI verifica.
- O mesmo harness contra o `index.html` real (jsdom) mostrou o chat abrindo com
  `display: block`, isolando o problema no `resetInputFlags`.

A lição que virou teste: **um nome só falha em ESM quando aquela linha roda.**
Por isso as catracas 5, 6 e 7 comparam o texto dos seis módulos entre si, em
vez de confiar em carregar o arquivo.

## Os testes

A suíte tinha 1990 testes e a maioria lia trechos de `src/core/game.js` por
texto. Isso exigiu três mudanças de infraestrutura:

**`tests/helpers/core-source.mjs`** — `readCoreSource()` devolve a concatenação
dos seis arquivos, com cabeçalho `// ===== <arquivo> =====` entre eles. Os testes
que conferiam "o jogo faz X" continuam valendo sem saber em qual módulo X mora.
53 arquivos passaram a usá-lo.

**`tests/helpers/world-fixture.mjs`** — `sectionIn(arquivo, de, até)` recorta de
um arquivo específico (usado quando o trecho compilado atravessa módulos, como a
`class Chunk`), e `worldClassSource()` devolve só a classe `World`.

**`tests/game-core-load.test.mjs`** — **o teste que teria pegado os bugs do boot.**
Ele importa os cinco módulos de verdade, num ambiente de navegador mínimo (DOM
falso, sem CDN), e exige que avaliem até o fim. Aviso honesto: isso pega o
`ReferenceError` que acontece no **topo** do módulo (`THREE`, `GAME_SETTINGS`),
não o que está dentro de um handler. `scene` e `look` no `startOnlinePlay`
passaram por ele sem serem vistos — quem pega essa classe é a catraca 5.

**`tests/game-core-modularity.test.mjs`** — catraca estrutural, em sete
asserções: todo import do núcleo resolve no módulo de origem; o grafo é acíclico
(Kahn); ninguém escreve num binding importado; o `game.js` continua sendo o
orquestrador; e **todo nome exportado por um módulo é importado por quem o usa**.
As três últimas são as catracas dos bugs 3 a 7: nome movido e esquecido, `let`
com dois donos, e setter cujo retorno não existe usado como valor. A do import só olha nomes *exportados*, então não confunde `key`, `p` e
`inv`, que são locais repetidos em vários módulos, com estado compartilhado. A
do dono único tolera o caso legítimo (o estado guarda um slot que o `game.js`
preenche no boot) e exige que o preenchimento seja uma chamada de verdade —
`import { setX }` não conta como publicar. A do setter preserva o conteúdo de
`${ }` dentro dos templates, que é justamente onde o uso como valor aparece.

## Resultado

| Antes | Depois |
|---|---|
| 1 arquivo, 346 KB | 6 arquivos, o maior com ~1980 linhas |
| — | grafo acíclico, verificado por teste |
| — | estado com dono único, escrita só por setter |
| 1990 testes | 1999 testes, todos verdes |
| — | os 5 módulos carregam de verdade (`game-core-load`) |
| — | catraca de 7 asserções contra a próxima extração |
| "Partida online" vermelho | CI verde nos dois jobs |

`npm run check` continua limpo: 479 arquivos de sintaxe, importmap carimbado,
`CACHE_VERSION` em dia. A "Partida online em dois navegadores" fecha em 1m27s.

## O que ficou de fora, de propósito

- **Nenhum bundler.** O ganho de juntar os arquivos não paga a etapa de build e o
  cache do navegador por arquivo já funciona.
- **Nenhuma mudança de comportamento.** A divisão foi feita por análise de
  dependências do AST sobre o arquivo original, preservando os statements byte a
  byte (exceto as escritas convertidas em setters).
- **`Class World` não foi quebrada em pedaços menores.** Ela é coesa: é a sessão
  do mundo. Dividi-la exigiria inventar fronteiras que o código não tem.
