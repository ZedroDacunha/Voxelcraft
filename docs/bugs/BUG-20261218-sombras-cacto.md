---
type: bug-report
date: 2026-12-18
status: resolvido
area: cactus-rendering
tags: [bug, cacto, sombras, iluminacao, ao, mesher]
---

# BUG-20261218 — Sombras e iluminação do cacto

## Contexto e Sintomas

Cactos colocados produziam manchas pretas duras no terreno e oclusão de ambiente
(AO) como se fossem cubos opacos. Colunas empilhadas mostravam emendas escuras e
tampas internas; topo, laterais e espinhos não respondiam à luz com equilíbrio.
O cacto segurado também precisava acompanhar a luz ambiente do jogador e a luz
quente próxima sem material duplicado, saturação nem alocação por atualização.

A correção complementa [[BUG-20261216-cacto-colocado-e-na-mao]] e preserva a
arte e o atlas originais, conforme [[GUIA-DE-ARTE]].

## Causa Raiz

- O catálogo mantém `CACTUS` sólido para colisão, mas a propagação do céu, da luz
de bloco e de RGB rejeitava qualquer sólido que não fosse folha/água. O caminho
de AO também dava peso de cubo cheio a decorações sólidas instanciadas.
- A coluna era renderizada como uma única instância com tampas em segmentos
sobrepostos; a amostra do topo era diluída pela altura.
- A sombra de contato existente era um blob sem alvo para cactos colocados e sem
modulação pela luz local.
- O material compartilhado da decoração já podia ser preparado pelo pipeline
de iluminação de objetos do jogador; era necessário proteger a combinação do
shader contra a função de luz quente duplicada e preservar os uniformes durante
as atualizações.

## Solução Aplicada

- Decorações instanciadas não opacas agora deixam passar iluminação e têm peso
zero de AO, sem alterar `CACTUS.solid`, colisão ou hitbox. A regra mantém as
atenuações específicas de folhas e água e cobre sky light, luz escalar e RGB nas
divisas de chunk.
- Segmentos intermediários do tronco omitem a face superior; só o topo real da
coluna recebe tampa. A luz lateral é promediada pela altura e a amostra do topo
verdadeiro não é diluída. Tronco e espinhos compartilham a mesma iluminação de
instância e não emitem luz própria.
- Cada coluna ganha uma sombra radial instanciada de baixa opacidade, com
projeção de 14 px em X/Z para acompanhar a pegada 14×16×14. Ela só é criada na
base apoiada em bloco sólido diferente de cacto, mede a luz local junto à base e
fica transparente em escuridão total. Geometria, textura, material e scratch
colors são reutilizados; a atualização escreve somente a cor da instância.
- O cacto segurado continua usando `playerLighting` para luz ambiente e luz
quente próxima. A cópia do material mantém a curva quente única e o uniforme
estável, sem alterar o material do mundo nem criar vetores, matrizes ou cores
por atualização.

A arte, o catálogo, o atlas e a física não foram alterados. A sombra reutiliza a
infraestrutura de [[MELHORIA-20261127-sombra-de-contato]]; o sombreamento mantém o
piso AO existente e não altera o dithering de [[MELHORIA-20261127-antibandas-de-luz]].

## Validação

- `node --test tests/cactus-lighting.test.mjs tests/cactus-render.test.mjs`: **11/11 aprovados** — AO e piso mínimo, luz escalar/RGB na divisa, paridade worker/thread, coluna/topo/espinhos, sombra na base e no escuro, shader e atualizações do item segurado.
- `npm run stamp`: concluído; carimbos de importmap/cache atualizados.
- `npm run check`: **518/518 arquivos** com sintaxe válida; importmap e hashes em dia.
- `npm test`: **2247/2247 aprovados**, 0 falhas.
