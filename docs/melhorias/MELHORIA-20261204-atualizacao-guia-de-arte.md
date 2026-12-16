---
data: 2026-12-04
status: implementado
tipo: melhoria visual
esfera: direção de arte e documentação
arquivos_principais:
  - GUIA-DE-ARTE.md
  - src/textures/block-textures.js
  - src/textures/texture-atlas.js
  - world-textures.js
  - world-ground-textures.js
  - world-mineral-textures.js
  - tests/art-style.test.mjs
---

# Atualização do guia de arte com a direção realista e tátil

## Contexto

O [[GUIA-DE-ARTE]] era um documento focado na **identidade autoral dos ícones e
ferramentas** — as regras de silhueta, contorno tingido, cabo de tábua e paleta
de família validadas por [[art-style.test.mjs]]. Com a suíte de texturas do
mundo crescendo, a direção de arte para os **blocos e o terreno** ganhou
decisões próprias e aprovadas: a grama
([[[BUG-20261105-textura-da-grama]]), a areia
([[MELHORIA-20261203-textura-areia]]), o granulado do terreno
([[MELHORIA-20261203-granulado-no-terreno]]) e o cascalho
([[MELHORIA-20261127-gravidade-cascalho]]).

Essas decisões não estavam consolidadas em um guia permanente: cada doc guardava
a sua rotina, mas não havia um **referencial único** do que é o acabamento
realístico e tátil do mundo, nem as regras técnicas de texturização procedural
que o jogador vê ao andar sobre grama, areia, cascalho, pedra, madeira e minério.
O guia precisava incorporar essa direção **sem quebrar** as regras de identidade
autoral das ferramentas.

## O que mudou

O [[GUIA-DE-ARTE]] foi dividido em duas partes:

- **Parte I — Ícones e ferramentas (§1–§11):** as regras existentes foram
  **preservadas integralmente**. Silhueta própria, contorno tingido, quatro tons,
  cabo de tábua, sem couro, sem acento, paleta de família — nada mudou. A
  identidade autoral validada por [[art-style.test.mjs]] continua intocada.
- **Parte II — A arte do mundo: realismo tátil voxel (§12–§15):** nova direção
  para a arte dos blocos e do terreno, consolidando as decisões aprovadas.

A Parte II define:

1. **Filosofia visual (§12).** Acabamento orgânico, granulado e variado; a grama
   e a areia são a referência central; abandona-se o bloco liso/plástico. Cada
   material natural comunica a sua composição física — fibras e variação
   clorofiliana na grama, grãos de quartzo e *wind ripples* na areia,
   estratificação e microfissuras na pedra, seixos e variação mineral no cascalho,
   veios fibrosos com profundidade na madeira/folhagem. O detalhe fica preso ao
   material, não à posição na tela.
2. **Regras técnicas de texturização procedural (§13).**
   - *Micro-relevo e granulado determinístico:* PRNG com seed fixa
     ([[world-math.js]] `hash2`/`mulberry32`; proibido `Math.random()` puro) e
     múltiplas camadas de ruído fino (grãos claros + micropontos de oclusão).
   - *Variação tonal orgânica e anti-saturação:* proibido cores puras/estoupadas;
     faixas de matiz/luminosidade calibradas para a iluminação de
     [[world-sky.js]] e [[world-lighting.js]]; sem branco estourado ao meio-dia.
   - *Direcionalidade natural:* padrões direcionais sutis conforme material
     (*wind ripples* na areia, tufos/fibras na grama, veios longitudinais nos
     troncos, camadas sedimentares na pedra).
   - *Continuidade seamless obrigatória:* texturas repetíveis fecham nas 4 bordas
     em mosaico (6×6 ou maior), sem linhas de emenda ou padrão de grade.
3. **Guia de paletas e materiais do mundo (§14).** Tabelas por família — Orgânicos
   Vivos, Sedimentos e Solos, Rochas e Minérios, Madeiras e Construção — com
   tons de referência das implementações aprovadas (grama, areia, cascalho,
   pedra, minérios, tronco, tábuas). Os veios de minério são incrustados na
   pedra real, não "adesivos".
4. **Coerência 3D/Ícones/Interface (§15).** Contraste claro entre topo, face
   iluminada e face sombreada nos ícones isométricos 3D; os ícones 16×16 da
   Parte I obedecem à mesma direção sem relaxar a identidade autoral.

## Arquivos afetados

- `GUIA-DE-ARTE.md` — documento permanente: nova introdução de revisão
  (27/11/2026), divisão em Parte I e Parte II, e as novas seções §12–§15. As
  seções §1–§11 (ferramentas e ícones) permanecem como eram.
- `src/textures/block-textures.js` — referência às texturas procedurais da areia
  (`sandPixel`) e do cascalho (`gravelPixel`), que o guia cita como a direção
  aprovada.
- `src/textures/texture-atlas.js` e `world-textures.js` — o atlas de texturas e
  a fonte pura de pixels por tile (`createTilePixelSource`) citados nas regras
  técnicas de texturização procedural.
- `world-ground-textures.js`, `world-mineral-textures.js` — as paletas de grama,
  solo, folhas, tronco e minérios citadas no guia de paletas.
- `tests/art-style.test.mjs` — **não foi alterado**. É a régua que a Parte I
  precisa manter passando; o guia foi expandido, não substituído.
- `docs/melhorias/MELHORIA-20261204-atualizacao-guia-de-arte.md` — este documento.

## Validação

- `npm run check`: validação de sintaxe e importmap (310/310).
- `npm test`: suíte completa passando, com foco em:
  - `tests/art-style.test.mjs` — as regras de identidade autoral dos ícones e
    ferramentas continuam válidas e passam (silhueta, contorno tingido, cabo de
    tábua, sem couro, sem acento, paleta de família);
  - `tests/hygiene.test.mjs` — higiene do repo sem falhas.
- Nenhuma alteração em módulo `.js`: a mudança é documental, e o guia foi
  rescrito para refletir a direção já implementada nas texturas do mundo.
