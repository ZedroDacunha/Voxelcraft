---
type: bug-report
date: 2026-12-08
status: resolvido
component:
  - "[[Geração de cavernas]]"
  - "[[Terreno procedural]]"
tags:
  - bug-report
  - voxel
  - cavernas
  - geração-procedural
---

# Pedras flutuantes nas cavernas naturais

> [!warning] Superado em parte por [[BUG-20261208-ilha-borda-chunk-cavernas]]
> A poda descrita aqui eliminou as ilhas no **interior** do chunk, mas tratava a
> divisa `x = 0/15` e `z = 0/15` como âncora — o que deixou sobrevivendo ilhas
> de 1–2 blocos encostadas na fronteira — e rodava em passe único, com limiar 10.
> A correção definitiva (halo real de 4 blocos, limiar 12, conectividade de 6
> faces e poda iterativa em cascata de até 4 passes) está em
> [[BUG-20261208-ilha-borda-chunk-cavernas]]. Os dois pontos abaixo que
> continuam valendo: a poda roda após a escavação com buffers tipados
> reutilizados e é idêntica na thread principal e no worker.

## 📌 Contexto e Sintomas

Blocos isolados e pequenos cachos de pedra apareciam suspensos no vazio de túneis e câmaras subterrâneas, principalmente nas interseções dos campos de ruído 3D. Alguns veios de minério também podiam perder o suporte depois da escavação.

## 🔍 Causa Raiz

A escavação avalia o campo de ruído por voxel. Quando galerias e câmaras se cruzam, o padrão descontínuo entre células sólidas pode deixar componentes pequenos de `STONE` completamente separados das paredes, teto e piso. A geração original não executava uma poda de conectividade após a escavação.

## 🛠️ Solução Aplicada

- Após escavar, a geração valida componentes subterrâneos de pedra e minério com BFS de 6 vizinhos cardeais.
- Componentes pequenos só eram removidos quando todos os seus blocos estavam expostos ao ar da caverna.
- Componentes grandes, com contato com material sólido estrutural, fundo protegido ou borda do chunk eram preservados — a borda atuava como halo conservador para não cortar arcos e pilares que continuam no chunk vizinho. **Esse critério se mostrou um falso positivo** e foi substituído pelo halo real de 4 blocos (ver [[BUG-20261208-ilha-borda-chunk-cavernas]]).
- A fila e a marcação de visitados usam buffers tipados reutilizados no `CaveGenerator`.
- A poda roda no mesmo módulo serializado para o Web Worker e na thread principal; a limpeza de minério sem apoio continua integrada ao pipeline.
- O preview usa `TerrainGenerator.fill()`, portanto apresenta automaticamente o terreno pós-poda.

## 🤖 Regra de Evolução para a IA

> Ao limpar artefatos de geração procedural, valide conectividade em 3D e não confunda uma pequena amostra local com uma ilha: preserve componentes que alcançam o limite de tamanho, material estrutural ou halo entre chunks. Reutilize buffers tipados, mantenha o pipeline idêntico no worker e na thread principal e teste seeds e coordenadas negativas.

## 🔗 Relações

- [[BUG-20261208-ilha-borda-chunk-cavernas]]
- [[MELHORIA-20261208-cavernas-naturais]]
- [[world-caves.js]]
- [[world-terrain.js]]
- [[world-terrain-worker.js]]
- [[world-ore-generation.js]]
- [[cavernas-preview.html]]
