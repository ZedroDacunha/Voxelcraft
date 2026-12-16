---
data: 2026-12-03
status: implementado
tipo: refatoração
esfera: modularização
arquivos_principais:
  - src/entities/creature-entity.js
  - src/entities/sheep-entity.js
  - src/entities/zombie-entity.js
  - src/audio/haptics.js
  - src/audio/sound-engine.js
  - src/core/game.js
  - service-worker.js
  - index.html
---

# Extração de entidades e áudio (`src/entities/`, `src/audio/`) e sincronização PWA

3 de dezembro de 2026 · Refatoração para fatiar os dois subsistemas que ainda
viviam em `src/core/game.js` — as **entidades** (criatura, ovelha, zumbi) e o
**áudio** (vibração/haptics e motor de som) — em módulos canônicos sob `src/`,
e sincronizar o pré-cache do PWA. Conclui a trilha de
[[MELHORIA-20261203-extracao-catalogo-e-texturas]].

## Contexto

`src/core/game.js` (~6234 linhas) ainda concentrava a lógica de duas classes de
entidades (`CreatureSystem`, `SheepSystem`) e de todo o áudio do jogo (haptics,
ambiente, batidas de mineração e passos), enquanto as rotinas canônicas dessas
entidades já existiam nos módulos raiz (`world-creature.js`, `world-sheep.js`,
`world-zombie-*.js`, `world-haptics.js`, `world-step-sounds.js`,
`world-ambient-sounds.js`). O objetivo é isolar a **fiação** (callbacks,
acesso ao mundo/áudio/jogador) em `src/entities/` e `src/audio/`, deixando
`game.js` apenas como o orquestrador que instancia e atualiza esses sistemas.

## O que mudou

### 1. `src/entities/` — as classes de entidade

Três módulos concentram a **instância** dos sistemas, recebendo as dependências
e os callbacks por parâmetro (padrão de extração: dependências por argumento,
evitando circularidade entre `src/` e `src/core/game.js`). A lógica canônica
fica nos módulos raiz, que estes simplesmente re-exportam/instanciam.

- **`src/entities/creature-entity.js`** — `createCreatureSystem({ THREE, ID,
  BLOCKS, CHUNK_SIZE, floorDiv, hash2, audio, spawnItemEntity,
  getParticlesSetting, getGfxMode, getWind })` → classe `CreatureSystem`. Os
  callbacks `onChirp`, `dustQuality` e `getWind` recebem **getters** para o
  estado mutável do jogo (`GAME_SETTINGS.particles`, `gfx.mode`, vento), então
  uma mudança entra no efeito na hora. O vento chega como
  `getWind: () => ({ x, z, level, time })`.
- **`src/entities/sheep-entity.js`** — `createSheepSystem({ THREE, ID, BLOCKS,
  CHUNK_SIZE, floorDiv, hash2, audio, spawnItemEntity })` → classe
  `SheepSystem`. Concentra `onBleat` (balido com queda de volume por
  distância) e `onDeath` (gera os itens de lã e carne no chão).
- **`src/entities/zombie-entity.js`** — três exportações:
  - `createZombieVisibilitySystem({ THREE, world })` → `{ eyeTarget, canSee }`
    (substitui o `zombieEyeTarget`/`zombieCanSee` inline).
  - `createZombiePopulationSystem({ THREE, scene, world, ID, BLOCKS,
    CHUNK_SIZE, WORLD_HEIGHT, floorDiv, idx, WaterSystem, collidesInWorld,
    takeDamage })` → população de zumbis (criação, remoção, lógica de spawn,
    que antes era o bloco `zombiePopulation = createZombiePopulation({...})`).
  - `updateZombiePopulation({ zombiePopulation, eyeTarget, canSee, player,
    now, sightRevision, dead, creative, PLAYER_RADIUS }, dt, day, spawn)` —
    avança um quadro da população: mira, visão e passo de cada zumbi (o loop
    inline que percorria `zombiePopulation.entities` foi substituído por esta
    chamada).

`game.js` passou a importar `createCreatureSystem`, `createSheepSystem`,
`createZombieVisibilitySystem`, `createZombiePopulationSystem` e
`updateZombiePopulation` dos novos módulos e a instanciar os sistemas a partir
deles.

### 2. `src/audio/` — haptics e motor de som

- **`src/audio/haptics.js`** — `createHaptics({ touchMode, navigator,
  initialOn })` → `{ haptic, stopHaptics, setHapticOn }`. Substitui o bloco
  inline (`hapticState`, `hapticOn`, `haptic`, `stopHaptics`). A síntese dos
  padrões continua em `world-haptics.js`; este módulo só **liga** os padrões ao
  aparelho. A opção de vibração é controlada pelo jogo via `setHapticOn`,
  então uma mudança nas configurações entra no efeito na hora (a linha
  `hapticOn = vibrationEnabled(settings)` virou `haptics.setHapticOn(...)`).
- **`src/audio/sound-engine.js`** — `createSoundEngine(ctx)` → `{
  applyAmbientLevels, updateAmbient, playMiningHits, playFootsteps,
  getAmbientLevels }`. Concentra o que antes era o bloco de áudio inline:
  níveis de ambiente (`applyAmbientLevels`, `updateAmbient`), a batida de cada
  golpe (`playMiningHits`) e o som dos passos (`playFootsteps`). Como o motor é
  criado **antes** de `audio`/`player`/`world` serem definidos em `game.js`,
  todo o estado que ele lê entra por **getters** (`getAudio`, `getPlayer`,
  `getWorld`, `getCurrentHit`, `getDay`, `isDead`, `isHidden`, `isSprinting`,
  `isCrouching`) — só `ID`, `WATER_LEVEL`, `playing` e `haptic` são referências
  fixas. `getAmbientLevels()` expede os níveis aplicados para o vento
  **visível** (`updateGrassWind` passou a usar
  `windTargetFor(soundEngine.getAmbientLevels())` em vez do antigo
  `ambientApplied`).

> **Nota de ordem de inicialização:** o motor e o controlador de vibração são
> criados logo após `let dead = false` — o ponto em que todos os estados
> não-getter (`GAME_SETTINGS`, `touchMode`, `dead`, `isSprinting`, `isCrouching`,
> `playing`) já existem. Os getters adiam a leitura de `audio`/`player`/`world`
> até a primeira chamada, então não há `ReferenceError` de inicialização.
> O bloco de criação foi colocado **depois** do local original (anterior à
> definição de `audio`/`player`) porque `createSoundEngine` é uma chamada
> imediata (avaliada na criação), não uma definição de função lazy como o bloco
> inline original.

`game.js` extrai `{ applyAmbientLevels, updateAmbient, playMiningHits,
playFootsteps }` do `soundEngine` e remove as definições inline. **Redução de
`src/core/game.js`: 6234 → 6126 linhas (−108).**

### 3. Sincronização PWA

O `service-worker.js` extrai todos os arquivos do `index.html` via
`pageFilesFromHtml` (importmap), então os novos módulos entram no pré-cache
offline automaticamente após o re-stamp (`node tools/stamp-importmap.mjs`):

- `src/entities/creature-entity.js`, `sheep-entity.js`, `zombie-entity.js`
- `src/audio/haptics.js`, `sound-engine.js`

`CACHE_VERSION` foi bumpado **v28 → v29**: mudou a estrutura de módulos, e a
ativação apaga as versões antigas do cache. Não há caminhos antigos
inexistentes; `asset-versions.js` (gerado, só cobre PNGs de `assets/`) não
precisa de alterações.

## Adaptação dos testes

Os testes que faziam **leitura estática de `game.js**` (fatiamento por
`readFileSync`) para os subsistemas extraídos foram atualizados para mirar os
novos módulos, mantendo o mesmo contrato:

- `tests/haptics.test.mjs` — `haptic`, `stopHaptics` agora fatiados de
  `src/audio/haptics.js`; `playFootsteps` de `src/audio/sound-engine.js`; a
  configuração da opção checa `setHapticOn`/`initialOn`.
- `tests/block-sounds.test.mjs` — `playMiningHits` fatiado de
  `src/audio/sound-engine.js`.
- `tests/ambient-sounds.test.mjs` — `updateAmbient`/`applyAmbientLevels`
  fatiados de `src/audio/sound-engine.js`; os getters de ligação
  (`isDead`, `isHidden`, `getDay`) checados em `game.js`.
- `tests/sheep.test.mjs` — `onBleat` fatiado de `src/entities/sheep-entity.js`.
- `tests/mob-hit.test.mjs` — `onDeath` (drops da ovelha) fatiado de
  `src/entities/sheep-entity.js`.
- `tests/options-effects.test.mjs` — `dustQuality` fatiado de
  `src/entities/creature-entity.js` (via getters).
- `tests/step-sounds.test.mjs` — síntese do passo fatiada de
  `src/audio/sound-engine.js`.
- `tests/wind.test.mjs` — `windStep` checa `soundEngine.getAmbientLevels()`; o
  getter de vento agora é `getWind`.

A lógica puramente funcional (padrões de vibração, cadência dos passos,
distribuição das rajadas, visão dos zumbis) continua testada diretamente nos
módulos raiz, sem mudança.

## Validação

- `node tools/check.mjs`: **304/304** arquivos com sintaxe ok, importmap
  carimbado, versões de cache e imagens batem com os arquivos
- `npm test`: **1495 testes, 0 falhas** (incluindo `pwa.test.mjs`,
  `cache-versioning.test.mjs`, `service-worker-runtime.test.mjs`, `hygiene.test.mjs`
  e os testes de haptics/áudio/entidades atualizados)

## Relação com outras melhorias

- [[MELHORIA-20261203-extracao-catalogo-e-texturas]] — extração do catálogo e
  das texturas (PR #247)
- [[MELHORIA-20261203-extracao-subsistemas-world]] — fatiamento de
  `src/core/game.js` em `src/world/`
- [[MELHORIA-20261203-modularizacao-world]] — extração inicial de
  `src/world/` (constantes e geometria pura)
- [[MELHORIA-20261203-estrutura-src]] — reestruturação que criou `src/`
