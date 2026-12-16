# Reuso do raio de visão dos zumbis

1 de dezembro de 2026 · Implementado em `animate`, `World` e `world-zombie-visibility.js`.

## Antes

Cada quadro copiava a lista de zumbis e criava três vetores por entidade. Dentro do raio de atenção, a linha de visão era recalculada mesmo com os dois pontos e o terreno parados.

## Depois

Vetores de trabalho e acessores do raycast são compartilhados. Um WeakMap guarda a amostra de cada entidade por até 100 ms. O cache exige as mesmas posições exatas dos dois olhos e a mesma revisão do mundo. Mudança de tipo de bloco, instalação ou descarregamento de chunk invalidam a revisão. Mover os olhos, mesmo dentro do mesmo voxel, exige novo raio imediatamente. A distância máxima e o desconto de 0,01 bloco no fim do raio são os mesmos.

Um limite rígido de 10 Hz durante o movimento poderia atrasar perseguição ou dano ao virar uma esquina. O intervalo de 100 ms só vale enquanto a resposta pode ser reutilizada com segurança. Estados que ignoram a visão, como morte, recuo e salto, dispensam o teste. A cópia da lista em `animate` continua necessária porque `onDeathComplete` remove a entidade com `splice` durante a iteração.

## Validação

`tests/zombie-visibility.test.mjs` usa o DDA real. Verifica reuso por entidade, expiração aos 100 ms, perda de alcance, mudança de terreno e o efeito de pequenos movimentos diante de uma quina. Os testes de World verificam a revisão ao editar, instalar e descarregar. Passaram 1.485 testes, incluindo perseguição e combate. O importmap inclui o módulo novo e o service worker usa a versão 28 da casca offline.

## Como medir

Em um mundo solo, use o mesmo encontro com zumbis, primeiro parado e depois passando por uma esquina e colocando um bloco entre o jogador e o zumbi. Compare no F3 o FPS médio, o p95 e os quadros acima de 50 ms em intervalos iguais. O teste automatizado mede a reutilização da consulta e não estima FPS.
