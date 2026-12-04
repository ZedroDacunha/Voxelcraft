// Montagem do atlas de texturas e renderização de ícones 3D de blocos no
// inventário. A rotina já vive em `createTextureTools(THREE)` de
// `world-textures.js`; este módulo é a **facade canônica** sob `src/textures/`.
//
// `createTextureTools(THREE)` devolve:
//  - `spritePixels(kind, mat)`: sprites determinísticos em canvas de cada item
//    (ícones 3D de bloco, cama, armadura, minérios, maçã, carne, ferramentas
//    e lingotes) — a base da renderização de ícones no inventário.
//  - `createAtlasTexture()`: monta o atlas de texturas (blocos + itens) num
//    único canvas e devolve a `CanvasTexture`.
//  - `createNoiseTexture(rgb, seed, jitter)`: textura de ruído determinística.
//
// Não duplica a rotina de desenho: apenas re-exporta a factory canônica.

export { createTextureTools } from '../../world-textures.js';

// Máscara procedural auxiliar: a arte de areia continua no atlas principal.
export { getSandMaskTexture } from './block-textures.js';
