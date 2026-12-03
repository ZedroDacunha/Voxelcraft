// Constantes do mundo e do jogador, extraídas de `src/core/game.js`.
//
// São tabelas de dados puros (valores numéricos, matrizes, configurações
// imutáveis) que não dependem de estado mutável do jogo. Centralizar aqui
// permite que o `game.js` e os módulos de world compartilhem os mesmos
// valores sem reatribuir literais.

// ---- Física do jogador ----
export const GRAVITY = 30;
export const JUMP_SPEED = 9.5;
export const WALK_SPEED = 4.3;
export const SPRINT_SPEED = 5.6;
export const CROUCH_SPEED = 1.3;
export const PLAYER_RADIUS = 0.3;
export const H_STAND = 1.8;
export const H_CROUCH = 1.5;
export const EYE_STAND = 1.62;
export const EYE_CROUCH = 1.27;
export const WATER_LEVEL = 26; // Nível base do mar

// ---- Regras de sobrevivência ----
export const SPRINT_MIN_HUNGER = 7;
export const INVULN_TIME = 0.5;

// ---- Ciclo dia/noite ----
export const DAY_LENGTH = 1200;

// ---- Terrain e biomas ----
export const BIOME = Object.freeze({ PLAINS: 0, FOREST: 1, DESERT: 2, ROCKY: 3 });
export const TREE_CHANCE_FOREST = 0.035;
export const TREE_CHANCE_PLAINS = 0.008;

// ---- Renderização e performance ----
export const ACTIVE_FURNACE_LIGHT = 13;
export const BLOCK_LIGHT_GAIN = 3.4;
export const BLOCK_LIGHT_MAX = 2.5;
export const SKY_COLOR = 0x87CEEB;
export const FRAME_BUDGET_MS = 7;     // tempo máximo por quadro gasto gerando/montando chunks
export const MAX_PIXEL_RATIO = 1.5;
