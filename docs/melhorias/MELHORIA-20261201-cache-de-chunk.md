# Cache do último chunk consultado

1 de dezembro de 2026 · Implementado em `game.js`, classe `World`.

## Antes

Cada leitura de `getChunk` construía a chave textual, inclusive quando a leitura anterior atingira o mesmo chunk.

## Depois

O mundo conserva uma referência ao último chunk encontrado. Compara suas coordenadas antes de consultar o mapa. A instalação de um chunk gerado atualiza a referência, inclusive em uma substituição. O descarregamento limpa a referência quando remove o chunk apontado. Uma busca sem resultado continua consultando o mapa na próxima tentativa.

## Validação

`tests/chunk-cache.test.mjs` conta consultas no mapa e exercita a remoção e a reinstalação pelos métodos de produção. Passaram 1.477 testes. Carimbos regenerados e sintaxe validada.

## Como medir

No mesmo mundo, com a mesma resolução, distância de renderização e modo de qualidade, abra o F3. Após o aquecimento, repita o mesmo trajeto perto de tochas nas duas versões por períodos iguais. Compare FPS médio, p95 em ms e número de quadros acima de 50 ms.
