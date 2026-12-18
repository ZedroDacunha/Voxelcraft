import { blockLightSource, COLOR_FULL } from '../../world-light-spectrum.js';
import { heldLightFor } from '../../world-point-lights.js';

// ---------------------------------------------------------------------------
// RGB canônico: quatro bits por canal, um Uint16 por célula.
//
// `blockLight` (o escalar histórico) continua sendo a intensidade máxima usada
// pelo BFS e pelo caminho quente do terreno. `blockLightRgb` é a representação
// canônica dos três canais: R nos bits 8..11, G nos bits 4..7 e B nos bits 0..3.
// Os quatro bits superiores ficam livres para futuras flags, mas nunca são
// descartados por uma máscara de byte. As views antigas de matiz são mantidas
// como compatibilidade para saves, mesher e consumidores que ainda não migraram.
// ---------------------------------------------------------------------------

/** Empacota três níveis inteiros 0..15 em um Uint16 (sem truncar o canal B). */
export function packRgbLight(r, g, b) {
    const channel = value => Math.max(0, Math.min(15, Math.round(Number.isFinite(value) ? value : 0)));
    return (channel(r) << 8) | (channel(g) << 4) | channel(b);
}

/** Desempacota em `out` (array reutilizável, para não alocar no hot-path). */
export function unpackRgbLight(packed, out = [0, 0, 0]) {
    const value = Number.isFinite(packed) ? packed & 0xffff : 0;
    out[0] = (value >>> 8) & 0x0f;
    out[1] = (value >>> 4) & 0x0f;
    out[2] = value & 0x0f;
    return out;
}

/** O buffer canônico de um chunk (ou de um halo do mesher). */
export function createRgbLightBuffer(length) {
    return new Uint16Array(Math.max(0, length | 0));
}

function packFromLegacy(level, color, index) {
    if (!(level > 0)) return 0;
    if (color) {
        const base = index * 3;
        const r = color[base] ?? 0, g = color[base + 1] ?? 0, b = color[base + 2] ?? 0;
        const peak = Math.max(r, g, b);
        if (peak > 0) {
            return packRgbLight(r * level / peak, g * level / peak, b * level / peak);
        }
    }
    return packRgbLight(level, level, level);
}

/** Lê o valor canônico sem exigir que um fixture antigo tenha `blockLightRgb`. */
export function readPackedRgbLight(chunk, index) {
    const packed = chunk?.blockLightRgb?.[index];
    const level = chunk?.blockLight?.[index] ?? 0;
    // Um buffer recém-alocado ainda é zero mesmo quando o nível já foi semeado;
    // nesse caso derivamos da view legada em vez de apagar a célula.
    if (packed !== undefined && (packed !== 0 || !(level > 0))) return packed;
    return packFromLegacy(level, chunk?.blockLightColor, index);
}

/**
 * Atualiza a view canônica depois da propagação. É o único ponto de conversão
 * entre a intensidade/matiz legadas e o pacote RGB; nenhum consumidor precisa
 * repetir a máscara ou a conta de canais.
 */
export function syncChunkRgbLighting(chunk) {
    if (!chunk?.blockLight) return null;
    const volume = chunk.blockLight.length;
    const packed = chunk.blockLightRgb ??= createRgbLightBuffer(volume);
    for (let i = 0; i < volume; i++) packed[i] = packFromLegacy(chunk.blockLight[i], chunk.blockLightColor, i);
    return packed;
}

/** Preenche uma célula de amostragem, mantendo os campos legados e o pacote. */
export function readRgbLightCell(chunk, index, out = {}) {
    const level = chunk?.blockLight?.[index] ?? 0;
    out.sky = chunk?.skyLight?.[index] ?? 0;
    out.block = level;
    out.packed = readPackedRgbLight(chunk, index);
    const color = chunk?.blockLightColor;
    const base = index * 3;
    const r = color?.[base] ?? 0, g = color?.[base + 1] ?? 0, b = color?.[base + 2] ?? 0;
    const peak = Math.max(r, g, b);
    if (level > 0 && peak > 0) {
        const hue = out.hue ??= [1, 1, 1];
        hue[0] = r / peak; hue[1] = g / peak; hue[2] = b / peak;
        out.hueStrength = (peak - Math.min(r, g, b)) / peak;
    } else {
        out.hue = null;
        out.hueStrength = 0;
    }
    return out;
}

function packedFromSampleCell(cell) {
    if (cell.packed !== undefined) return cell.packed;
    const level = Math.max(0, Math.min(15, Math.round(cell.block ?? 0)));
    if (cell.hue && cell.hueStrength > 0 && level > 0) {
        return packRgbLight((cell.hue[0] ?? 1) * level, (cell.hue[1] ?? 1) * level, (cell.hue[2] ?? 1) * level);
    }
    return packRgbLight(level, level, level);
}

function hexChannels(hex) {
    return [(hex >>> 16) & 255, (hex >>> 8) & 255, hex & 255];
}

/**
 * Fonte única bloco → emissão. Inclui tochas, fornalha acesa, cogumelos e
 * demais blocos do catálogo, sem repetir paletas nos consumidores.
 */
export function getBlockLightEmission(blockId, { burning = false } = {}) {
    const source = blockLightSource(blockId, { burning });
    if (!source) return null;
    const peak = Math.max(...source.rgb, 1);
    return { ...source, rgbLevels: source.rgb.map(value => Math.round(value * 15 / peak)) };
}

/** A mesma tabela para o item segurado (tocha, lanterna ou cogumelo). */
export function getHeldLightEmission(itemId) {
    const spec = heldLightFor(itemId);
    if (!spec) return null;
    const rgb = hexChannels(spec.color);
    return { level: spec.base, rgb, rgbLevels: rgb.map(value => Math.round(value * 15 / 255)), spectrum: null };
}

// Propagação de luz solar: a reconstrução da coluna de sky light de um chunk.
// Função puramente funcional — opera apenas no `chunk` e nas tabelas de
// catálogo; não toca no estado do jogo e não cria dependência circular com
// `game.js`.
//
// Extraída de `src/core/game.js` para o fatiamento do subsistema de iluminação
// (`src/world/`). O comportamento não muda: a mesma coluna, a mesma atenuação.

/**
 * Reconstrói a coluna de sky light de um chunk a partir de cima (céu) para
 * baixo. O valor inicial é 15 (luz total); cada bloco oprimível (folha, água)
 * reduz a luz em 1; cada bloco sólido zera a coluna.
 *
 * `chunk` precisa de `data`, `skyLight` e `lightChanged`. As tabelas
 * `BLOCKS`, `ID`, `WORLD_HEIGHT` e a função `idx` entram por parâmetro.
 */
export function rebuildSkyLightColumn(chunk, lx, lz, deps) {
    const { WORLD_HEIGHT, ID, BLOCKS, idx, WaterSystem } = deps;
    let light = 15;
    for (let y = WORLD_HEIGHT - 1; y >= 0; y--) {
        const i = idx(lx, y, lz);
        const type = chunk.data[i];
        let value = 0;
        if (type === 0 || BLOCKS[type]?.render === 'torch' || isAirLikeVegetation(BLOCKS[type])
            || isLightTransparentDecoration(BLOCKS[type])) value = light;
        else if (type === ID.LEAVES || WaterSystem.isBlock(type)) {
            value = light;
            light = Math.max(0, light - 1);
        } else if (BLOCKS[type]?.solid !== false) {
            light = 0;
        }
        if (chunk.skyLight[i] !== value) {
            chunk.skyLight[i] = value;
            chunk.lightChanged = true;
        }
    }
}

/**
 * Amostragem volumétrica única de céu + luz artificial RGB.
 *
 * `read(x,y,z)` devolve a célula (`sky`, `block` normalizado e, quando houver,
 * `packed`). `out` e os arrays nele são reutilizados pelo chamador: oito
 * amostras trilineares, nenhuma alocação depois da primeira chamada. Os campos
 * `hue`/`hueStrength` preservam a matiz legada usada pelos shaders; `rgb` e
 * `packed` expõem os canais canônicos normalizados e empacotados.
 */
export function sampleRgbLightingAt(x, y, z, read, out = {}) {
    const bx = Math.floor(x - 0.5), by = Math.floor(y - 0.5), bz = Math.floor(z - 0.5);
    const tx = x - 0.5 - bx, ty = y - 0.5 - by, tz = z - 0.5 - bz;
    let sky = 0, block = 0, weight = 0;
    let red = 0, green = 0, blue = 0;
    let hueR = 0, hueG = 0, hueB = 0, hueWeight = 0, hueStrength = 0;
    const outHue = out.hue && typeof out.hue === 'object' && out.hue.length === 3 ? out.hue : null;
    for (let dz = 0; dz < 2; dz++) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const w = (dx ? tx : 1 - tx) * (dy ? ty : 1 - ty) * (dz ? tz : 1 - tz);
        if (w === 0) continue;
        const cell = read(bx + dx, by + dy, bz + dz);
        if (!cell) continue;
        sky += w * cell.sky;
        block += w * cell.block;
        weight += w;
        const packed = packedFromSampleCell(cell);
        red += w * ((packed >>> 8) & 15) / 15;
        green += w * ((packed >>> 4) & 15) / 15;
        blue += w * (packed & 15) / 15;
        const hue = cell.hue;
        if (hue && cell.hueStrength > 0) {
            const lit = w * cell.block;
            hueR += hue[0] * lit; hueG += hue[1] * lit; hueB += hue[2] * lit;
            hueWeight += lit;
            hueStrength += w * cell.hueStrength;
        }
    }
    out.sky = weight ? sky / (15 * weight) : 0;
    out.block = weight ? block / (15 * weight) : 0;
    const rgb = out.rgb ??= [0, 0, 0];
    if (weight > 0) {
        rgb[0] = red / weight; rgb[1] = green / weight; rgb[2] = blue / weight;
    } else rgb[0] = rgb[1] = rgb[2] = 0;
    out.packed = packRgbLight(rgb[0] * 15, rgb[1] * 15, rgb[2] * 15);
    if (hueWeight > 0) {
        const peak = Math.max(hueR, hueG, hueB) || 1;
        const hue = outHue ?? (out.hue = [0, 0, 0]);
        hue[0] = hueR / peak; hue[1] = hueG / peak; hue[2] = hueB / peak;
        out.hue = hue;
        out.hueStrength = (peak - Math.min(hueR, hueG, hueB)) / peak * Math.min(1, hueStrength);
    } else {
        out.hue = null;
        out.hueStrength = 0;
    }
    return out;
}

/** Compatibilidade: a API antiga agora passa pela mesma amostragem RGB. */
export function sampleVoxelLight(x, y, z, read, out = { sky: 0, block: 0 }) {
    const result = sampleRgbLightingAt(x, y, z, read, out);
    // O contrato antigo tem exatamente estes campos (testes e consumidores usam
    // deepEqual). Quem precisa dos canais canônicos chama sampleRgbLightingAt.
    delete result.rgb;
    delete result.packed;
    return result;
}

/** Média de quatro amostras; duas paredes fecham a diagonal. */
export function averageCornerLight(center, sideA, sideB, diagonal, opaqueA, opaqueB) {
    return (center + sideA + sideB + (opaqueA && opaqueB ? 0 : diagonal)) / 60;
}

/** Amostra o torso/olhos na primeira pessoa e pés/torso/cabeça na terceira.
 * read, out e scratch são fornecidos pelo chamador e reutilizados por quadro.
 * Mantém blockLight independente do ciclo solar; níveis continuam em 0..1. */
export function samplePlayerLightingAt(x,y,z,height,eye,day,firstPerson,read,out,scratch) {
    sampleVoxelLight(x,y+height*0.55,z,read,scratch);
    const torsoWeight=firstPerson?0.6:0.55;
    let sky=scratch.sky*torsoWeight, block=scratch.block*torsoWeight;
    let hr=(scratch.hue?.[0]??1)*scratch.block*torsoWeight*(scratch.hueStrength??0);
    let hg=(scratch.hue?.[1]??1)*scratch.block*torsoWeight*(scratch.hueStrength??0);
    let hb=(scratch.hue?.[2]??1)*scratch.block*torsoWeight*(scratch.hueStrength??0);
    let hw=scratch.block*torsoWeight*(scratch.hueStrength??0);
    sampleVoxelLight(x,y+eye,z,read,scratch);
    const eyeWeight=firstPerson?0.4:0.25;
    sky+=scratch.sky*eyeWeight;block+=scratch.block*eyeWeight;
    if(scratch.hueStrength>0){hr+=(scratch.hue[0]??1)*scratch.block*eyeWeight*scratch.hueStrength;hg+=(scratch.hue[1]??1)*scratch.block*eyeWeight*scratch.hueStrength;hb+=(scratch.hue[2]??1)*scratch.block*eyeWeight*scratch.hueStrength;hw+=scratch.block*eyeWeight*scratch.hueStrength;}
    if(!firstPerson){
        sampleVoxelLight(x,y+height*0.14,z,read,scratch);
        sky+=scratch.sky*0.2;block+=scratch.block*0.2;
        if(scratch.hueStrength>0){hr+=(scratch.hue[0]??1)*scratch.block*0.2*scratch.hueStrength;hg+=(scratch.hue[1]??1)*scratch.block*0.2*scratch.hueStrength;hb+=(scratch.hue[2]??1)*scratch.block*0.2*scratch.hueStrength;hw+=scratch.block*0.2*scratch.hueStrength;}
    }
    out.sky=sky*daylightForObjects(day); out.block=block;
    if(hw>0){const peak=Math.max(hr,hg,hb)||1;const hue=out.hue&&out.hue.length===3?out.hue:(out.hue=[1,1,1]);hue[0]=hr/peak;hue[1]=hg/peak;hue[2]=hb/peak;out.hue=hue;out.hueStrength=Math.min(1,hw);}else{out.hue=null;out.hueStrength=0;}
    return out;
}

/** Lua fornece pequena parcela da luz do céu, nunca da luz artificial. */
export function daylightForObjects(day) {
    return 0.18+0.82*Math.min(1,Math.max(0,day));
}

/** Constante de tempo de 100 ms, independente da taxa de quadros. */
export function smoothPlayerLighting(current,target,dt) {
    const a=1-Math.exp(-Math.max(0,dt)*10);
    current.sky+=(target.sky-current.sky)*a;
    current.block+=(target.block-current.block)*a;
    return current;
}

/** Plantas não sólidas instanciadas não interrompem luz nem ocluem cantos. */
export function isAirLikeVegetation(block) {
    return block?.render === 'instanced' && block.solid === false;
}

/**
 * Decoração instanciada não opaca deixa a luz e o AO atravessarem, mesmo que
 * continue sólida para colisão (caso do cacto). Não se aplica a portas/folhas:
 * elas têm renderizadores próprios e preservam suas regras de atenuação.
 */
export function isLightTransparentDecoration(block) {
    return block?.render === 'instanced' && block.opaque === false;
}

/** Mantém a oclusão parcial das folhas, portas e camas. */
export function voxelOcclusionWeight(block) {
    const render=block?.render;
    if (!block || render==='liquid' || render==='torch' || isAirLikeVegetation(block)
        || isLightTransparentDecoration(block)) return 0;
    return render==='cutout'||render==='door'||render==='bed'?0.35:1;
}
