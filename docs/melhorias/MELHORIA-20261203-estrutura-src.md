---
data: 2026-12-03
status: implementado
tipo: refatoração
esfera: higiene e reestruturação
arquivos_principais:
  - src/core/game.js
  - src/player/player-model.js
  - src/inventory/inventory-model.js
  - src/menu/menu-panorama.js
  - service-worker.js
  - tools/stamp-importmap.mjs
  - tests/hygiene.test.mjs
  - tests/helpers/world-fixture.mjs
---

# Completar a estrutura de `src/`: migrar módulos da raiz

3 de dezembro de 2026 · Refatoração para organizar os módulos da raiz do projeto
em subdiretórios de `src/`, complementando a unificação de armaduras da
[[MELHORIA-20261203-higiene-e-reestruturacao]].

## Contexto

A raiz do projeto tinha 163 arquivos `.js` — os módulos de jogador, inventário,
menu e núcleo do jogo estavam misturados com os 121 módulos `world-*.js`. A
refatoração de armaduras ([[MELHORIA-20261203-higiene-e-reestruturacao]]) já
havia criado o subdiretório `src/player/armor/`, mas a raiz ainda mantinha a
maioria dos módulos. O objetivo era completar a organização, movendo todos os
módulos não-`world-*` para subdiretórios de `src/` e deixando na raiz apenas os
arquivos de configuração e assets.

## O que mudou

### Diretórios criados e conteúdo

| Diretório | Conteúdo | Quantidade |
|-----------|----------|------------|
| `src/core/` | `game.js`, `game-pause-menu.js`, `game-pointer-lock.js` | 3 |
| `src/player/` | todos os `player-*.js` | 23 |
| `src/player/armor/` | `armor-builder.js` (já existia) | 1 |
| `src/inventory/` | todos os `inventory-*.js` | 12 |
| `src/menu/` | todos os `menu-*.js` | 4 |

Os 8 arquivos de proposta/preview (`player-outfit-proposta-*.js` e
`player-outfit-tecido-textura-preview.js`) foram movidos junto com os demais
`player-*.js` — a auditoria confirmou que são importados pelo jogo
(`player-outfit.js` importa as propostas; `armor-builder.js` importa o tecido).

### Raiz após a migração

Mantêm-se na raiz **apenas** os 9 arquivos permitidos: `index.html`,
`styles.css`, `inventory.css`, `service-worker.js`, `manifest.webmanifest`,
`asset-versions.js`, `menu-panorama.webp`, `package.json`, `.nojekyll`

Os 121 módulos `world-*.js` **permanecem na raiz** — são a camada de mundo
compartilhada entre todos os subsistemas.

### Sincronização obrigatória

**Imports relativos** — todos ajustados para refletir as novas posições:
- Módulos em `src/core/` importam `world-*.js` com `../../world-*.js`
- Módulos em `src/player/` importam `world-*.js` com `../../world-*.js`
- Módulos em `src/inventory/` importam `world-*.js` com `../../world-*.js`
- Módulos em `src/menu/` importam `world-*.js` com `../../world-*.js`
- Imports entre módulos de `src/` usam caminhos relativos apropriados

**Importmap** — regenerado via `tools/stamp-importmap.mjs`, que já varre
subdiretórios de `src/` (exceto `tests/`, `tools/`, `vendor/`, `assets/`,
`docs/`, `icons/`). Cada módulo em `src/` recebe uma entrada no importmap com
`?v=<hash>`.

**Service Worker** — `MINIMUM_SHELL` no `service-worker.js` foi atualizado para
apontar `./game.js` → `./src/core/game.js`. O `pageFilesFromHtml` extrai os
caminhos dinamicamente do importmap, então o cache offline cobre todos os
módulos de `src/` automaticamente.

**Testes** — `tests/*.test.mjs` (85 arquivos) e `tests/helpers/world-fixture.mjs`
atualizados com os novos caminhos. `tests/hygiene.test.mjs` foi ajustado para
incluir `src/` em `SHIPPED` e para detectar imports com qualquer prefixo relativo
(`./`, `../`, `../../`).

**Previews em `tools/`** — 17 HTMLs de preview com imports dos arquivos movidos
atualizados para os novos caminhos.

## Validação

- `node tools/check.mjs`: **300/300** arquivos com sintaxe ok, importmap carimbado
- `npm test`: **1485 testes, 0 falhas** (inclui `hygiene`, `pwa`, `cache-versioning`,
  `service-worker-runtime`)

## Relação com outras melhorias

- [[MELHORIA-20261203-higiene-e-reestruturacao]] — unificação das armaduras,
  que criou `src/player/armor/`
- [[MELHORIA-20261201-cache-de-chunk]] — cache de chunk, cujos testes usam
  `world-fixture.mjs` (atualizado nesta refatoração)
- [[MELHORIA-20261031-animacao-picareta]] — animação da picareta, outro
  exemplo de consolidação de código
