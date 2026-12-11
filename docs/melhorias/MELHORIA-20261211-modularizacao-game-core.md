# Modularização do núcleo do jogo (`src/core/game.js`)

**Data:** 2026-12-11
**Arquivo original:** `src/core/game.js` — 346 KB, um único módulo ESM com a
classe `World`, o HUD, a entrada, o render, as ações de bloco, a física e o save.

## O problema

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

## Os três bugs que a divisão criou (e que os testes agora pegam)

Nenhum dos três dava erro de compilação. Dois travavam o jogo na primeira tela;
o terceiro passou por todos os testes locais e só o CI de dois navegadores pegou.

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

**`tests/game-core-load.test.mjs`** — **o teste que teria pegado os dois bugs.**
Ele importa os cinco módulos de verdade, num ambiente de navegador mínimo (DOM
falso, sem CDN), e exige que avaliem até o fim. Um teste de texto não pega um
`ReferenceError`, porque o nome está lá, bonito, no meio do código — só o import
pega.

**`tests/game-core-modularity.test.mjs`** — catraca estrutural, em cinco
asserções: todo import do núcleo resolve no módulo de origem; o grafo é acíclico
(Kahn); ninguém escreve num binding importado; o `game.js` continua sendo o
orquestrador; e **todo nome exportado por um módulo é importado por quem o usa**.
Essa última é a catraca do bug 3 — e a única que pega um nome movido para o
estado e esquecido no arquivo de origem. Ela só olha nomes *exportados*, então
não confunde `key`, `p` e `inv`, que são locais repetidos em vários módulos,
com estado compartilhado.

## Resultado

| Antes | Depois |
|---|---|
| 1 arquivo, 346 KB | 6 arquivos, maior deles 1976 linhas |
| — | grafo acíclico, verificado por teste |
| — | estado com dono único, escrita só por setter |
| 1990 testes | 1997 testes, todos verdes |
| — | os 5 módulos carregam de verdade (`game-core-load`) |

`npm run check` continua limpo: 479 arquivos de sintaxe, importmap carimbado,
`CACHE_VERSION` em dia.

## O que ficou de fora, de propósito

- **Nenhum bundler.** O ganho de juntar os arquivos não paga a etapa de build e o
  cache do navegador por arquivo já funciona.
- **Nenhuma mudança de comportamento.** A divisão foi feita por análise de
  dependências do AST sobre o arquivo original, preservando os statements byte a
  byte (exceto as escritas convertidas em setters).
- **`Class World` não foi quebrada em pedaços menores.** Ela é coesa: é a sessão
  do mundo. Dividi-la exigiria inventar fronteiras que o código não tem.
