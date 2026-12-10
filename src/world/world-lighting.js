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
        if (type === 0 || BLOCKS[type]?.render === 'torch' || isAirLikeVegetation(BLOCKS[type])) value = light;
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

/** Interpola os canais em torno dos centros de oito voxels, sem misturá-los.
 * Células ausentes não são consideradas iluminadas artificialmente. */
export function sampleVoxelLight(x, y, z, read, out = { sky: 0, block: 0 }) {
    const bx = Math.floor(x - 0.5), by = Math.floor(y - 0.5), bz = Math.floor(z - 0.5);
    const tx = x - 0.5 - bx, ty = y - 0.5 - by, tz = z - 0.5 - bz;
    let sky = 0, block = 0, weight = 0;
    // Matiz da luz artificial (Etapa 2): o `read` pode devolver `hue` (três
    // canais 0..1) e `hueStrength` quando a célula tem cor própria — cogumelo
    // vermelho/azul. A coleção é ponderada pelo **nível** da célula, então quem
    // ilumina mais manda na cor; sem nenhuma célula colorida a força fica 0 e o
    // resultado é o âmbar de sempre.
    let hueR = 0, hueG = 0, hueB = 0, hueWeight = 0, hueStrength = 0;
    // O `hue` de `out` é um array **reutilizado** (não um literal por chamada):
    // este laço roda várias vezes por quadro para o jogador
    // (`samplePlayerLightingAt`) e a regra da casa é zero alocação no caminho
    // de render.
    const outHue = out.hue && typeof out.hue === 'object' && out.hue.length === 3 ? out.hue : null;
    for (let dz = 0; dz < 2; dz++) for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
        const w = (dx ? tx : 1-tx) * (dy ? ty : 1-ty) * (dz ? tz : 1-tz);
        if (w === 0) continue;
        const cell = read(bx+dx, by+dy, bz+dz);
        if (!cell) continue;
        sky += w * cell.sky;
        block += w * cell.block;
        weight += w;
        const hue = cell.hue;
        if (hue && cell.hueStrength > 0) {
            const lit = w * cell.block;
            hueR += hue[0] * lit; hueG += hue[1] * lit; hueB += hue[2] * lit;
            hueWeight += lit;
            hueStrength += w * cell.hueStrength;
        }
    }
    out.sky = weight ? sky / (15*weight) : 0;
    out.block = weight ? block / (15*weight) : 0;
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

/** Mantém a oclusão parcial das folhas, portas e camas. */
export function voxelOcclusionWeight(block) {
    const render=block?.render;
    if (!block || render==='liquid' || render==='torch' || isAirLikeVegetation(block)) return 0;
    return render==='cutout'||render==='door'||render==='bed'?0.35:1;
}
