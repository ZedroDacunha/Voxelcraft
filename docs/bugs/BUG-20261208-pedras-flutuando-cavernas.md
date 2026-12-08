---
type: bug-report
status: em validação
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

## 📌 Contexto e Sintomas

Blocos isolados e pequenos cachos de pedra apareciam suspensos no vazio de túneis e câmaras subterrâneas, principalmente nas interseções dos campos de ruído 3D. Alguns veios de minério também podiam perder o suporte depois da escavação.

## 🔍 Causa Raiz

A escavação avalia o campo de ruído por voxel. Quando galerias e câmaras se cruzam, o padrão descontínuo entre células sólidas pode deixar componentes pequenos de `STONE` completamente separados das paredes, teto e piso. A geração original não executava uma poda de conectividade após a escavação.

## 🛠️ Solução Aplicada

- Após escavar, a geração valida componentes subterrâneos de pedra e minério com BFS de 6 vizinhos cardeais.
- Componentes com menos de 10 voxels só são removidos quando todos os seus blocos estão expostos ao ar da caverna.
- Componentes com 10 ou mais blocos, contato com material sólido estrutural, fundo protegido ou borda do chunk são preservados. A borda atua como halo conservador para não cortar arcos e pilares que continuam no chunk vizinho.
- A fila e a marcação de visitados usam buffers tipados reutilizados no `CaveGenerator`.
- A poda roda no mesmo módulo serializado para o Web Worker e na thread principal; a limpeza de minério sem apoio continua integrada ao pipeline.
- O preview usa `TerrainGenerator.fill()`, portanto apresenta automaticamente o terreno pós-poda.

## 🤖 Regra de Evolução para a IA

> Ao limpar artefatos de geração procedural, valide conectividade em 3D e não confunda uma pequena amostra local com uma ilha: preserve componentes que alcançam o limite de tamanho, material estrutural ou halo entre chunks. Reutilize buffers tipados, mantenha o pipeline idêntico no worker e na thread principal e teste seeds e coordenadas negativas.

## 🔗 Relações

- [[MELHORIA-20261208-cavernas-naturais]]
- [[world-caves.js]]
- [[world-terrain.js]]
- [[world-terrain-worker.js]]
- [[world-ore-generation.js]]
- [[cavernas-preview.html]]
