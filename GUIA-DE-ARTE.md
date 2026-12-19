# GUIA DE ARTE — Voxelcraft

As regras que fazem a arte do jogo ser **nossa**. Valem para todo ícone novo:
ferramentas, itens, minérios, blocos do inventário — **e para a arte do mundo**:
os blocos, a grama, a areia, a pedra, o minério e o solo por onde o jogador
anda.

> Origem: em 06/11/2026 as ferramentas tinham sido **transcritas pixel a pixel**
> do sprite clássico (256/256 iguais). Funcionava — e era cópia. Este guia é o que
> passou a valer no lugar disso, começando pelo redesenho da picareta, do machado
> e da pá ([`MELHORIA-20261106-arte-autoral-ferramentas.md`](docs/melhorias/MELHORIA-20261106-arte-autoral-ferramentas.md)).
>
> **Revisão de 07/11/2026 — base fiel com ajustes.** Depois de ver as três
> ferramentas prontas, a direção mudou: a **pirâmide de intensidade** caiu para
> *"parecida com a do jogo, com ajustes pequenos e nossos"*. A **picareta** e o
> **machado** voltaram à **base fiel** do sprite clássico e receberam só alguns
> pixels de forma, paleta suave e veios de metal
> ([`MELHORIA-20261107-picareta-ajustes.md`](docs/melhorias/MELHORIA-20261107-picareta-ajustes.md),
> [`MELHORIA-20261107-machado-ajustes.md`](docs/melhorias/MELHORIA-20261107-machado-ajustes.md)).
> A **pá** ainda é o desenho autoral do #122 — é a próxima.
> Regra prática: **a forma pode ser próxima; a cor e o detalhe são nossos.**
>
> **Revisão de 27/11/2026 — o mundo entra na régua.** A direção de arte do
> **mundo** (grama, areia, cascalho, pedra, madeira, minério) passou a ser
> **realista e tátil**: acabamento orgânico, granulado e variado, com os materiais
> naturais comunicando a sua composição física. As decisões já tomadas para a
> grama ([`BUG-20261105-textura-da-grama.md`](docs/bugs/BUG-20261105-textura-da-grama.md)),
> para a areia ([`MELHORIA-20261203-textura-areia.md`](docs/melhorias/MELHORIA-20261203-textura-areia.md)),
> para o granulado do terreno
> ([`MELHORIA-20261203-granulado-no-terreno.md`](docs/melhorias/MELHORIA-20261203-granulado-no-terreno.md))
> e para o cascalho
> ([`MELHORIA-20261127-gravidade-cascalho.md`](docs/melhorias/MELHORIA-20261127-gravidade-cascalho.md))
> são a referência central e passam a valer como regra permanente. **As regras da
> Parte I — ícones e ferramentas — não mudam:** a identidade autoral validada por
> `tests/art-style.test.mjs` (silhueta, contorno tingido, cabo de tábua, sem couro,
> sem acento, paleta de família) continua intacta.

## Parte I — Ícones e ferramentas

## 1. A grade

- **16×16**, 1 pixel por célula, fundo transparente.
- Um desenho por ferramenta, **para todos os materiais**: o que muda é a paleta.
- Nada de antialiasing nem de meio pixel: ou a célula é cheia, ou é vazia.

## 2. O alfabeto do ícone

| símbolo | papel |
| --- | --- |
| `.` | vazio (transparente) |
| `O` | contorno, **tingido** com a sombra do material |
| `1`…`4` | corpo, do escuro ao claro |
| `a`…`d` | cabo de madeira, do escuro ao claro |

Cada símbolo tem **uma** cor por material. Se um símbolo precisa de duas cores, a
grade está errada — e o teste pega.

## 3. As seis regras da família

1. **Silhueta reconhecível — e não copiada.** O teste compara o perfil linha a
   linha com as silhuetas de referência. A conta é **por ferramenta**:
   - **picareta**: silhueta própria, **66 px** (ver §8);
   - **machado**: silhueta própria, **64 px** (ver §9);
   - **pá**: 2 linhas diferentes, **55 px**;
   - **tesoura**: silhueta própria, **79 px** (ver §7).

   O clássico é **referência de leitura, não molde**: a peça tem que ser
   reconhecida de longe como picareta, machado, pá ou tesoura — e não como a
   arte do jogo. Na **pá** os 2 px são sempre um no topo da peça e outro na ponta,
   e nenhuma linha pode ser cópia exata de ponta a ponta. Na **tesoura** (§7), na
   **picareta** (§8) e no **machado** (§9) a diferença já é de estrutura: 2 px não
   afastava o suficiente, e o usuário pediu explicitamente que a forma se afastasse
   "suavemente" do original.
2. **Contorno tingido.** O `O` nunca é preto puro e muda com o material: pedra
   puxa azul, ouro puxa verde-escuro, diamante puxa ciano-escuro. É sempre a cor
   mais escura da paleta.
3. **Quatro tons, e só.** `1`…`4` do escuro ao claro, com o `2` no meio. Nada de
   cor fora da rampa do material: o **acento** amarelo que existia até 07/11/2026
   saiu de todas as ferramentas — era um ponto de luz nas pontas e chamava mais
   atenção do que a própria peça. A identidade agora é a **cor do material** e a
   forma, não um pixel assinatura.
4. **Cabo comum.** `a`…`d` são os mesmos nas três ferramentas: as peças parecem
   saídas da mesma oficina.
5. **Cabo de madeira = as tábuas do jogo.** `CABO_PALETA` compartilha a rampa
   castanha de `PLANKS`: `[96,58,28]` no veio (`b`), `[118,75,40]` no corpo
   (`c`), `[150,101,60]` na luz (`d`) e `[80,48,23]` na junta (`a`). A
   ferramenta na mão precisa parecer feita do mesmo material do chão — e, nas
   ferramentas de madeira, cabeça e cabo são quase a mesma peça.
   Um teste trava os quatro tons.
6. **Sem couro.** Nenhuma ferramenta tem faixa costurada (`g`/`s` saíram do
   alfabeto em 07/11/2026). A faixa do #122 era a assinatura que mais pesava na
   leitura: o cabo é madeira lisa, do encaixe ao punho.

## 4. Materiais

Seis: `wood`, `stone`, `copper`, `iron`, `gold`, `diamond`. As paletas de
material são **uma só** para a família (`PICARETA_PALETAS`), e o cobre é do nosso
jogo — não existe no sprite clássico.

As rampas puxam o matiz, não só o brilho: sombra fria no ferro e na pedra,
sombra quente no cobre e na madeira. É isso que dá o ar de "forjado" em vez de
"cinza com brilho".

**O desvio é mais visível no metal.** Na rodada de 07/11/2026 o pedido foi
explícito: a madeira fica discreta (é tábua), o metal é que se mexe. O teste mede
contra a paleta clássica, tom a tom:

| material | eixo medido | o que espera |
| --- | --- | --- |
| ferro | `b − r` | **todos** os tons azulados (≥ 8) |
| ouro | `r − b` | média mais quente que o clássico |
| diamante | `b − r` | média mais azulada que o clássico |

O eixo `r − b` sozinho **não serve para tudo**: o ouro clássico já é muito quente,
então "mais ouro" não é "mais vermelho" — é mais saturação no mesmo matiz.

## 5. Luz

A luz vem de cima e da esquerda. Na prática:

- aresta de cima e lado esquerdo com os tons claros (`3`, `4`);
- corpo com `2`;
- aresta de baixo e lado direito com `1`;
- nada de pixel destacado: quem marca o topo é o `4`.

## 6. Ordem de trabalho

**Uma ferramenta por vez**, forma separada: picareta → machado → pá → tesoura.
Cada uma é uma rodada própria, com comparador ampliado antes de fechar e PR
próprio. Não mexer na paleta comum sem revisar as três.

## 7. A tesoura

A tesoura é ferramenta, mas não tem cabo comprido: são **duas lâminas cruzadas**
com o punho curto embaixo. Ela usa o mesmo alfabeto das outras, com uma divisão
própria:

- **lâminas** — o metal do material (`O` no fio, `2`…`4` na face);
- **punho** — madeira (`a`…`d`), a mesma tábua do cabo das ferramentas.

### A silhueta tem que ser nossa

A primeira versão da tesoura era o sprite clássico com **2 px** trocados. O olho
reconhecia a arte do jogo: 2 px não é diferença, é a mesma figura. Em 07/11/2026 a
tesoura ganhou a passada **autoral**, com quatro mudanças de estrutura (e a régua
dos testes passou a guardá-las):

1. **ponta mais alta e afiada** — a lâmina sobe uma fileira e afina em
   `(9,1)`…`(12,1)`; o desenho muda de cima para baixo;
2. **cabo afinado** — de 3 para 2 px a partir de `(6,7)`, afinando na direção das
   lâminas;
3. **costura aberta** — 1 px a mais no vão entre as duas lâminas, em `(8,6)`;
4. **ponta da mandíbula em contorno** — `(13,7)` vira `O`: o punho não escorre
   para dentro da lâmina.

Resultado: **79 px numa peça só**, lâminas na rampa do ferro, punho na tábua do
cabo, sem acento e sem couro.

A regra vale para o resto da família: **o clássico serve de referência de leitura,
não de molde**. Mexer em 2–3 px não afasta a arte de ninguém — o que afasta é
proporção, silhueta e paleta próprias.

## 8. A picareta

A picareta foi a primeira ferramenta da família e a segunda a receber a passada
autoral. O que mudou foi a **cabeça**, não os contornos:

1. **fundo da cabeça mais fino** — as quatro fileiras de baixo da cabeça
   (`(6,4)`…`(9,4)`) saíram: a cabeça fica com **2 fileiras** no miolo em vez de
   3, e o fio aparece;
2. **ponta esquerda em bico** — o `1` em `(3,3)` estica o braço esquerdo, que
   deixa de terminar reto;
3. **colar no encaixe** — `(10,4)` sai e `(10,5)` vira `1`: a cabeça e o cabo se
   encontram num degrau, como peça montada.

Resultado: **66 px**, uma peça só, perfil
`[0,0,6,11,3,4,6,6,6,6,6,4,3,3,2,0]` — 3 linhas fora da silhueta clássica. O
desenho continua lido como picareta de longe, mas não é mais a figura do jogo.

## 9. O machado

O machado é a ferramenta mais difícil de afastar sem perder a leitura: a cabeça é
uma **mancha só**, e qualquer corte grande vira outra ferramenta (o "D" descolado
do cabo foi reprovado no #120). O que dá para mexer é a **borda** e o **contra-fio**:

1. **contra-fio curto** — a pontinha de trás da cabeça (`(13,6)` e `(13,7)`) sai:
   sobra a lâmina e um toco de encaixe, sem o rabo do clássico;
2. **fio reto** — `(6,3)` entra e `(7,3)` vira `4`: a borda de corte fica
   **vertical em três fileiras**, com o tom claro correndo pelo fio, em vez de
   degrau;
3. **topo sem degrau** — `(11,1)` sai;
4. **barba** — `(6,6)` vira `4` e `(5,6)`, `(6,7)` e `(5,7)` viram `O`: a lâmina
   **desce na direção do cabo**, como machado de barba.

Resultado: **64 px**, uma peça só, perfil
`[0,2,4,6,7,7,8,7,6,3,3,3,3,3,2,0]` — 4 linhas fora da silhueta clássica.

## 10. O que ainda é herdado

Blocos, minérios, lingotes e itens de minério já foram desenhados aqui (com
paletas escolhidas a dedo, nas rodadas de #104 a #118). Nenhuma ferramenta está
fora da régua desde 07/11/2026.

Das quatro ferramentas, **tesoura** (§7), **picareta** (§8) e **machado** (§9) já
passaram pela passada autoral.

A **pá** foi a última da fila e a decisão de 07/11/2026 foi **ficar como está**:
ela continua na base fiel com 2 px. Foram desenhadas quatro alternativas de
silhueta (lâmina comprida, lâmina larga, larga com colar) e nenhuma convenceu —
quanto mais larga a lâmina, mais a peça se aproxima de "espelho/placa", que é o
mesmo problema que reprovou a "pá em cogumelo" no #121. A pá de hoje lê como pá
de longe e não se confunde com o machado: fica.

Registro do comparador: `preview/comparador-pa-autoral.html` (fora do repo, como
os outros).

## 11. Aviso de boa-fé

O Voxelcraft é um jogo próprio, inspirado no gênero voxel — **não é um produto
oficial** e não tem vínculo com a Mojang ou a Microsoft. Ver o aviso no
[`README.md`](README.md).

---

## Parte II — A arte do mundo: realismo tátil voxel

A parte da arte que o jogador **anda sobre** e **mira de longe** segue uma direção
diferente da dos ícones: o mundo não é desenhado em grade 16×16, mas sim
**pintado pixel a pixel em 32×32** (a resolução real do atlas de terreno) e montado
num atlas de texturas. A regra geral de identidade da Parte I continua valendo —
a arte é nossa, inspirada no gênero, não cópia — mas o acabamento busca o
**realismo tátil**: cada material tem de parecer **composição física real**, com
granulado, variação e profundidade, e não um bloco liso ou plástico.

## 12. Filosofia visual — realismo tátil voxel

**O acabamento é orgânico, granulado e variado.** A grama e a areia aprovadas
são a referência central: não são manchas de cor única; carregam grãos, tufos,
cristas, sombras internas e pontos de luz que comunicam o material. **Abandona-se
o bloco liso/plástico**: um bloco de pedra, areia ou madeira que fique "chapado"
(superfície de cor uniforme, sem micro-relevo) está fora da direção.

**Cada material natural comunica a sua composição física:**

| material | o que o olho tem de ler |
| --- | --- |
| **grama / capim / folhas** | fibras e **variação clorofiliana**: manchas de verde natural, musgo, oliva suave, pontos de luz e sombra **interna** (não só no contorno) |
| **areia** | **grãos de quartzo** e **ondulações de vento** (*wind ripples*): cristas discretas que inclina a distribuição dos tons |
| **pedra** | **estratificação** (camadas) e **microfissuras**: faixas de estrato, grão fino e respingos escuros/claros |
| **cascalho** | **seixos e variação mineral**: malha de seixos com relevo, lacunas escuras e pontos claros de quartzo |
| **madeira / folhagem** | **veios fibrosos com profundidade**: fibras longitudinais, sombras entre as fibras, marcas naturais |

A leitura não depende de um pixel assinatura (como o acento amarelo que saiu das
ferramentas): a identidade do material vem da **agrupação de tons** e do
**micro-relevo**, que juntos contam a história física do bloco.

**O detalhe fica preso ao material.** Como decidido em
[`MELHORIA-20261203-granulado-no-terreno.md`](docs/melhorias/MELHORIA-20261203-granulado-no-terreno.md),
o granulado que variava com a **posição na tela** saiu: a cor da superfície vem da
**textura** e da **iluminação**, não de um ruído coordenado ao pixel. O que dá
vida é o ruído **intra-textura**, determinístico e coordenado ao material.

## 13. Regras técnicas de texturização procedural

A arte do mundo é gerada **proceduralmente** em `<canvas>` (atlas montado por
`createTextureTools`/`createAtlasTexture`, de [`texture-atlas.js`](src/textures/texture-atlas.js)),
mas o **pixel a pixel** é uma função pura `(x, y) → RGBA` — testável em Node sem
DOM (`createTilePixelSource`, em [`world-textures.js`](world-textures.js)). As regras
que valem para todo novo tile de mundo:

### 13.1 Micro-relevo e granulado determinístico

- **PRNG com `seed` fixa, proibido `Math.random()` puro.** Toda variação vem de
  `hash2(x, z, seed)` (e `mulberry32(seed)` / `Noise2D`) de
  [`world-math.js`](world-math.js): com a mesma seed, a mesma textura, em todo
  mundo e em toda recarga. `Math.random()` puro faria a arte mudar a cada
  chamada — e não é reproduzível pelos testes.
- **Múltiplas camadas de ruído fino.** Não um ruído só: empilha-se
  - uma camada **grossa** (macrorrelevo do material: seixo, estrato, tufo),
  - uma camada **fina** (**grãos claros**: microvariação de pixel a pixel),
  - **micropontos de oclusão suave** (pontos esparsos de sombra/brilho que
    quebram a uniformidade sem criar ruído visível em movimento).

  A areia usa os dois campos de ruído (grupos de 2×2 + grãos individuais); a
  pedra usa estrato + grão + respingo; o cascalho usa seixos + relevo radial +
  grão; são as camadas combinadas que dão a textura tátil.

### 13.2 Variação tonal orgânica e anti-saturação

- **Proibido cores puras e estoupadas.** Nada de `(255,255,255)` puro, `(0,0,0)`
  puro ou primárias saturadas: os tons vêm de **faixas calibradas** por família
  (ver §14), com matiz e luminosidade calibrados.
- **Calibrados para a iluminação do mundo.** As faixas de tons são pensadas
  para a luz de [`world-sky.js`](src/world/world-sky.js) e
  [`world-lighting.js`](src/world/world-lighting.js): sol, crepúsculo e tochas.
  Uma textura muito clara no claro do dia estoura com o sol; muito escura nas
  sombras vira um quadrado preto. O equilíbrio é desenhado para **não estourar o
  branco ao meio-dia** e não cancelar nas sombras — a textura é o que sobrevive
  à iluminação, e não o contrário.
- **Variação orgânica, não banding.** A transição entre tons é feita com
  camadas de ruído e deslocamento, não com faixas duras de valor fixo.

### 13.3 Direcionalidade natural

Cada material tem a sua **direção natural**, e o padrão direcional é discreto e
orgânico — nunca uma grade ou um veio reto artificiais:

- **areia** — *wind ripples*: onda periódica de fase variável que inclina
  discretamente a distribuição dos tons (como a areia soterrada pelo vento);
- **grama** — tufos e fibras: manchas alongadas, não manchas circulares;
- **tronco** — veios **longitudinais** nas fibras, ao longo da madeira;
- **pedra** — camadas **sedimentares** (estrato), horizontais com variação.

### 13.4 Continuidade *seamless* obrigatória

Texturas de terreno **repetíveis** fecham perfeitamente nas **4 bordas**:

- o tile é desenhado como **ladrilho (mosaico)**: o campo de ruído e as cristas
  envolvem por `% TILE_PX`, de modo que a emenda superior/inferior e
  esquerda/direita se conectem;
- validado em **mosaico 6×6 ou maior** (o teste mede a diferença entre pixels nas
  costuras e no interior nos dois eixos);
- **proibido** linhas de emenda ou padrão de grade visível quando blocos
  iguais são colocados lado a lado. A areia e o cascalho já usam malha
  envolvente (`% 4` / `% TILE_PX`) — é a regra geral.

## 14. Guia de paletas e materiais do mundo

As famílias abaixo definem a **paleta de referência** para os materiais do mundo.
Os tons são **âncoras** (referência da implementação aprovada); o que vale é a
**faixa** — variações dentro da família, sempre dentro das regras de §13.

### 14.1 Orgânicos vivos

| material | referência de tom | o que leva |
| --- | --- | --- |
| **grama** (topo e laterais) | verdes naturais: verde-musgo `#305830`, verde-claro `#508c40`, verde-oliva suave `#886440`, pontos de musgo/sombra interna | fibras, manchas clorofilianas, tufos; laterais misturam grama com terra e raízes |
| **folhas** | verdes naturais: `#294c24`, `#508337`, `#9bb555`, pontos claros | ovais, **aberturas arejadas** (pixel transparente) e sombra interna; profundidade entre folhas |
| **capim** (TALL_GRASS) | o mesmo verde da grama, em tufos mais altos | tufos em duas placas, vento vindo da raiz |

### 14.2 Sedimentos e solos

| material | referência de tom | o que leva |
| --- | --- | --- |
| **areia** | ocre suave `#c9b38b`, bege `#d4c0a0`, creme `#e8d7b6`, pontos de quartzo claro `#e8d7b6` | grãos de quartzo, **wind ripples**, dois campos de ruído; bege-quartzo predomina, ocre nas depressões |
| **terra / solo** | terrosos: verde-acinzentado a marrom-oliva (variação natural) | grãos, raízes, manchas de solo e pontos de luz; varia com o bioma |
| **cascalho** | cinza-ardósia `#68645f`, ardósia médio `#847f77`, **taupe** quente `#9c8f7e`, bege pedregulho `#b4a690`, pontos de quartzo claro `#d0ccc2` | seixos com relevo radial, lacunas escuras e granulação mineral; variação mineral visível |

### 14.3 Rochas e minérios

| material | referência de tom | o que leva |
| --- | --- | --- |
| **pedra** | base neutra esverdeada `#7c7d80`, com estratos e respingos | **estratificação** + grão fino + microfissuras; é a base que serve de fundo para todo minério |
| **cobble** | cinza quente com sombras entre as pedras | seixos irregulares, lacunas escuras, relevo |
| **carvão** | preto frio `#15151a` a cinza-azulado | pedaços densos, quase metade do bloco; relevo automático |
| **cobre** | laranja queimado `#784028` a `#f0b078` | veios em escamas diagonais (lascas de metal), relevo automático |
| **ferro** | pêssego `#96684c` a `#d8b08c` | pedaços arredondados, relevo automático |
| **ouro** | amarelo quente `#c89018` a `#f8d860` | pepitas miúdas espalhadas, relevo automático |
| **diamante** | ciano-gelo `#30979d` a `#d8f8ff` | estilhaços pequenos, relevo automático |

**Os veios não são "adesivos".** O minério é a **pedra de verdade** (`stonePixel`,
a mesma do bloco de pedra) com os veios por cima: o veio repousa **incrustado** na
pedra, com a sua própria relevo (beirada de cima/esquerda clara, baixo/direita
escura) — não é uma mancha de cor plana colada sobre um fundo qualquer. O fundo
de um bloco de minério tem de combinar com a pedra ao lado, senão parece outro
material com pintinhas.

### 14.4 Madeiras e construção

| material | referência de tom | o que leva |
| --- | --- | --- |
| **tronco** | veio claro `#b08252`, fibras `#9b7451`, sombra `#3d2617`, marcas naturais | **veios fibrosos com profundidade**: fibras longitudinais, sombra entre as fibras, marcas de tronco |
| **topo do tronco** | anéis de crescimento claros sobre a madeira | anéis do tronco, sombra suave |
| **tábuas** (PLANKS) | atlas original `assets/oak-planks-atlas-v1.png`; castanho calibrado ao tom médio da bancada (`#7a552f`) | seis células direcionais do atlas, reduzidas por nearest-neighbor; juntas, veios, nós e demais detalhes são os do arquivo, sem redesenho procedural |
| **baú de carvalho** | atlas original `assets/oak-chest-atlas-v1.png`; mesma referência de cor da bancada | faces, painéis e ferragens vêm do atlas; a variação do estado aberto reutiliza uma célula da própria imagem, sem inventar uma cavidade ou novos detalhes |
| **porta** | madeira escura, veio e encaixe | fibras, encaixe da porta, sombra |
| **lã / cama** | creme (não branco puro), cinza, preto-ardósia | tecido com grão suave, bordas e sombra; branco puro faz a peça desaparecer |
| **forno / mesa de craft** | madeira escura + metal/grade | madeira com fibras, moldura e detalhes metálicos |
| **vidro / água** | transparência limpa | transparência sem ruído de cor; a leitura vem da transparência, não de um veio |

Os dois PNGs do carvalho permanecem como enviados. A única alteração visual é
uma correção RGB por fonte, calibrada à média das áreas de madeira da bancada:
tábuas `[1,07; 1,17; 1,24]` e baú `[0,99; 1,07; 1,08]` (R, G, B). Os padrões,
juntas, veios e ferragens não são gerados nem redesenhados pelo código. Cada
célula de 416×416 é amostrada em 32×32 sem interpolação.

**Construção mantém a coerência de material:** a ferramenta na mão é da mesma
tábua do chão (§3, regra 5); um bloco de construção construído de madeira tem a
mesma fibra do tronco e das tábuas.

## 15. Coerência 3D, ícones e interface

**Contraste claro entre topo, face iluminada e face sombreada.** Os ícones
isométricos 3D de bloco (`createBlockIconPixels`, montados no inventário) aplicam
as **três intensidades de luz habituais** a um único desenho da textura do bloco:
topo claro, face iluminada no meio, face sombreada escura. O relevo da textura
do mundo e o relevo do ícone 3D são o **mesmo princípio**: a luz vem de cima e da
esquerda, e a diferença entre as três faces é o que faz o bloco ler como
**bloco 3D** e não como um plano.

**Os ícones 16×16 da Parte I obedecem à mesma direção.** A tesoura, a picareta,
o machado, a pá, a espada, as armaduras e as carnes continuam sob as regras da
Parte I (§1–§11): silhueta própria, contorno tingido, cabo de tábua, sem couro,
sem acento, paleta de família. **O realismo tátil da Parte II não relaxa a
identidade autoral da Parte I** — os ícones são identidade de forma e cor; o mundo
é identidade de matéria. A coerência entre os dois vem de **tons e materiais
comuns**: o cabo da ferramenta usa a tábua do mundo, e o minério no inventário
tem a cor do veio do bloco.

**Testes que fecham a régua.** `tests/art-style.test.mjs` valida a identidade
autoral dos ícones (silhueta, contorno, cabo, paleta); `tests/sand-texture.test.mjs`
e os testes de arte/atlas validam a textura do mundo (continuidade *seamless*,
leitura do ícone, versão de assets). Uma nova textura ou ícone entra pelo mesmo
caminho: arte nossa, regras deste guia, testes passando.

## 16. A rachadura de quebra: dano que é matéria, não interface

**A fratura é uma rede só, e o dano acumula.** Os dez estágios do decalque de
mineração (`src/textures/crack-textures.js`) não são dez desenhos sorteados: são
**uma única rede de fraturas** — ponto de impacto, ramificações primárias em
zigue-zague, linhas de clivagem secundárias e bolsões de lasca no núcleo — vista
em dez progressos. Cada amostra da rede nasce num progresso próprio, então o
estágio 5 contém o 4 inteiro: quebrar bloco é abrir caminho na pedra, não
trocar de carimbo. A consequência prática é testável: a tinta de qualquer pixel
só cresce de um estágio para o seguinte (`tests/block-break-cracks.test.mjs`).

**Três atos, como pede o olho.** Nos estágios 0–2, trincas finas irradiam do
centro de impacto sem sujar o bloco; nos 3–6, o zigue-zague ramifica rumo às
bordas; nos 7–9, o sulco abre e o núcleo ganha bolsões escuros. Só nos **8–9**
as pontas encostam nas arestas do quadro — e chegam finas e esmaecidas. A seed é
fixa (`mulberry32`) e o grão é `hash2`: nada de sorteio do sistema, pela regra do
§13.1.

**Impacto no centro, nada de guilhotina na margem.** O ponto de impacto nasce no
meio do quadro, com desvio determinístico mínimo, para os ramos crescerem
equilibrados para cima, para baixo e para os lados — fratura deslocada para o
topo deixa meia face morta e a outra cortada. E a faixa de 14% junto às quatro
bordas (`edgeTaper` em `CRACK_ART`) afina espessura e profundidade de quem
caminha para ela: nenhum sulco grosso termina interrompido no meio do traço na
linha do UV; o que toca a aresta é ponta fina, suavizada, nos estágios finais.
Corte reto e abrupto na borda é o olho lendo a emenda do tile como defeito do
bloco — e a moldura clara do destaque de seleção não pode lavar o contraste
dessas pontas: o decalque desenha com viés de profundidade −3 e `renderOrder`
próprio, à frente do branco.

**Sulco tem fundo, não traço preto chapado.** A rachadura é um sulco na matéria,
então leva o par gravura/relevo do §5 **invertido**: núcleo escuro
semitransparente (sombra, nunca preto fechado) e dois rebordos de 1 px — o claro
no lado que pega luz (baixo/direita), o escuro no lado oposto. É o que faz o
dano ler como profundidade em cima de pedra, madeira, minério ou terra, e não
como decalque colado. O rebordo claro fica abaixo do teto de arte 245/255 do
§13.2.

**A luz do decalque é a luz do voxel.** O decalque não se ilumina sozinho: a cor
dele vem de `skyLight`+`blockLight` da face miradas, pela mesma conta dos blocos
em queda (§13.2 vale aqui também — nada estoura, nada brilha no breu). Rachadura
em caverna é quase invisível; sob tocha, esquenta com ela; de noite, azula com o
céu. E a rotação discreta de UV (0/90/180/270°, derivada de `(x, y, z)` e da
face) existe para dois blocos vizinhos não mostrarem a mesma fratura carimbada.

**O decalque veste a hitbox, e some onde não há volume.** Cama, porta e
estalactite/estalagmite recebem a caixa das próprias formas de render; tocha,
flor, muda e cogumelo não recebem nada — um cubo de rachadura flutuando em volta
de um cabo de tocha lê como defeito, e o retorno desses blocos vem das lascas,
do som e do braço. Interromper a mineração zera tudo no mesmo quadro.

**Quem confere.** `tools/rachaduras-preview.html` mostra os dez estágios lado a
lado e a simulação animada sobre pedra, madeira, minério de diamante e terra,
com velocidade de ferramenta e luz dia/caverna; a mudança inteira está em
[[MELHORIA-20261209-animacao-rachaduras-quebra]].

## 17. O deserto: estratos quentes, espinhos e vida rara

**A areia não é um plano liso.** As dunas usam cristas largas, ondulações
secundárias e amostragem em coordenadas absolutas: a silhueta continua nas
bordas dos chunks. A areia clara fica na superfície; o arenito aparece em
camadas rasas abaixo dela. Sua lateral tem estratos quebrados, quartzo e grãos
ocres; o topo usa ondulação própria. As duas faces são tiles procedurais
32×32, não uma imagem importada.

**O verde é uma exceção legível.** Oásis nascem de células determinísticas de
64 blocos e ocupam uma bacia circular: água no centro, areia na margem e uma
faixa externa verde, com capim e árvores esparsas. A duna natural mistura-se à
bacia em vez de terminar numa parede. As mesmas funções puras calculam altura,
água e flora na thread principal e no Web Worker.

**Cacto é bloco e perigo; arbusto é passagem.** O cacto tem corpo estriado,
topo radial e espinhos claros; as colunas de 2–4 blocos viram uma instância só,
mas cada segmento continua no save, na mira e na colisão. Areia e arenito o
sustentam. Encostar causa 1 ponto de dano no primeiro toque e novamente a cada
0,9 s; sair do contato limpa a cadência. O arbusto seco usa galhos palha e
marrom, fica apoiado em areia/arenito e não bloqueia o jogador. Cactos e
arbustos são flora determinística, esparsa e ausente da área verde do oásis.

**Textura, geometria e cache têm a mesma fonte.** Os pixels ficam em
`src/textures/block-textures.js`, entram no atlas em `world-textures.js` e são
ampliados sem suavização no inventário. As formas instanciadas ficam em
`src/world/world-desert-render.js`; as regras de terreno, suporte e contato,
em `src/world/world-desert.js`. Os IDs novos (155–157) preservam os IDs antigos
e cabem no byte do chunk. O service worker pré-carrega os dois módulos de
integração offline e troca a versão do cache quando a casca muda.

**Quem confere.** `tools/deserto-preview.html` mostra um trecho isométrico com o
terreno real, oásis, flora e as amostras 3×3 do atlas; o controle aceita outra
semente. `tools/preview-current.txt` aponta para essa página. Os testes de
`world-desert`, `terrain-worker`, `caves`, chat, áudio e PWA guardam geração,
paridade, contato, comando e cache.
