---
data: 2026-12-04
status: implementado
tipo: ajuste visual
arquivos_principais:
  - src/world/world-placed-torches.js
  - src/core/game.js
  - tests/placed-torches.test.mjs
---

# Tocha colocada com o modelo da mão

## Contexto

A mão usava a tocha de [[MELHORIA-20261203-labaredas-da-tocha]], enquanto a malha do chunk desenhava um cabo com uma chama plana separada.

## O que mudou

A tocha colocada usa a mesma fábrica e a mesma animação da mão. O cabo, o carvão e suas duas faixas compartilham as geometrias e texturas entre as instâncias do mundo. A base do cabo fica no centro do bloco no chão. Nas quatro paredes, a base toca o apoio e a ponta se inclina para fora.

Cada tipo de sprite aditivo usa um lote com os mesmos pivôs, cores, tamanhos e rotações do efeito original. A fumaça conserva a ordenação por distância. A cena ilumina a tocha com as luzes que o mundo já utiliza. A remoção da peça ou descarga do chunk retira o conjunto inteiro.

## Validação

O teste de modelo compara as geometrias e os estados animados com uma tocha da mão na mesma fase. Verifica as cinco orientações, a reutilização na remalha e a remoção. No navegador, a comparação renderiza os dois modelos com a mesma câmera e luz e mede a diferença nos pixels RGB. As referências de terreno continuam cobrindo os dois chunks de teste, com o desenho da tocha verificado separadamente.
