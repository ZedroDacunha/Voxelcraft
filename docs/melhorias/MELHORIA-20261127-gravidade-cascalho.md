---
data: 2026-11-27
status: implementado
tipo: melhoria de jogabilidade e física
esfera: blocos e mundo
arquivos_principais:
  - src/world/world-falling-blocks.js
  - src/core/game.js
  - tests/gravel-gravity.test.mjs
---

# Gravidade no cascalho

## Contexto

O [[MELHORIA-20261204-bloco-de-cascalho]] introduziu o bloco **cascalho** (`GRAVEL`) como um sólido quebravel com textura e som próprios, mas ele nascia estático: bastava escavar o voxel de apoio para o cascalho ficar flutuando no ar, quebrando a verossimilhança do mundo. O motor já tinha um modelo de areia cadente ([[MELHORIA-20261204-bloco-de-cascalho]] herda o padrão de `updateFallingSand`), mas o cascalho precisa de **física de queda real** — aceleração, velocidade terminal e solidificação no grid — e não de um tween de posição fixo.

## O que mudou

O cascalho agora responde à gravidade. Quando perde o apoio inferior, ele sai do grid estático, vira uma entidade cadente e desce em tempo real até encontrar um suporte, encaixando-se de volta no mundo ou se transformando em item dropado quando não há onde encaixar.

**Perda de apoio e reação em cadeia.** Um voxel `GRAVEL` perde apoio quando a célula abaixo é não sólida (ar `AIR` ou água `WATER`). O agendamento dispara ao **colocar** cascalho no ar/água, ao **quebrar** o bloco de apoio e ao **alterar** um voxel (o `setBlock` verifica a célula colocada e a célula imediatamente acima). A verificação percorre a coluna verticalmente e a **reação em cadeia é escalonada**: cada tick (60 ms) inicia no máximo 2 quedas, evitando que uma escavação derrube uma torre inteira no mesmo frame. **A geração inicial do terreno não dispara avalanches** — o terreno natural nasce apoiado e só reage a colocação, quebra ou alterações.

**Queda em tempo real.** Ao iniciar a queda, o voxel é removido do grid estático (chunk e região de luz marcados sujos) e uma entidade é criada no centro da célula `(x + 0.5, y + 0.5, z + 0.5)` com a **geometria e o material compartilhados** do cascalho (`buildCubeGeo(BLOCKS[ID.GRAVEL].tiles, 1)` e o `MeshLambertMaterial` do atlas). A física aplica `vy -= gravidade · dt` com **velocidade terminal limitada** (`TERMINAL_VELOCITY`), então a queda acelera mas não fica irreal. A entidade se mantém alinhada à coluna `(x, z)`. A geometria compartilhada é criada uma única vez e só `.dispose()` é chamado de recursos exclusivos ao finalizar, **sem vazamento de VRAM**.

**Pouso, solidificação e bordas.** O bloco desce atravessando ar e água. Ao atingir um voxel **sólido**, encaixa na célula imediatamente acima: grava o `GRAVEL` no grid, atualiza a malha e a iluminação (chunk `dirty` + `lightDirty`) e invalida o cache de teto da [[MELHORIA-20261204-sistema-de-chuva]], além de tocar o som suave de colocação (`place-gravel`). Se a célula de destino estiver ocupada por um **não-cheio/quebrável**, ou a queda atingir **abaixo de `y < 0`**, o cascalho **vira item dropado** (`GRAVEL`) — não apaga e não sobrescreve sólidos. Dois cascalhos da mesma coluna não se ultrapassam: o de cima fica suspenso e desce só quando o de baixo pousa.

**Travamento.** Se o cascalho se solidificar onde o jogador ou uma criatura está, o sistema empurra o sufocado para cima/lado (um pulo de descompressão suave para o jogador e um knockback para as criaturas), evitando o travamento AABB, em vez de preencher a cela e prender o alvo.

**Performance e salvamento.** O número de blocos caindo simultaneamente é limitado por `MAX_FALLING_BLOCKS = 96`, protegendo o FPS em grandes escavações. Ao salvar, os blocos ainda caindo são **assentos no grid antes da serialização** (o save persiste apenas `world.edits`), então nenhum cascalho se perde entre o início e o fim da queda; os que não encaixaram viram item.

## Arquivos afetados

- `src/world/world-falling-blocks.js` — o subsistema puro e desacoplado: detecção de perda de apoio, entidade cadente, física com velocidade terminal, solidificação/item e assentamento para save. Testável em Node sem DOM (o `THREE`, o `buildCubeGeo` e o material entram por parâmetro).
- `src/core/game.js` — integra o sistema: cria `world.gravity` com a geometria/material compartilhados e os callbacks de som, item e empurrão; agenda as verificações de apoio no `setBlock`; executa a simulação no `World.update(dt)` (chamado com o `dt` do frame principal); assenta os blocos caindo antes de `buildSave`; e adiciona `pushEntitiesOutOf` para destrancar o jogador/criaturas.
- `tests/gravel-gravity.test.mjs` — cobre queda e solidificação no ar/água, desabamento em sequência ao quebrar o apoio, item dropado em não-cheio e em `y < 0`, ausência de avalanche na geração, o teto `MAX_FALLING_BLOCKS`, e o assentamento antes do save.
- `index.html` — carimbo do importmap (hash do novo módulo) após `npm run stamp`.

## Validação

- `npm run check`: **310/310 arquivos** de sintaxe e importmap em dia.
- `npm test`: **1530 pass / 0 fail** (incluindo os 10 novos de `tests/gravel-gravity.test.mjs`).
