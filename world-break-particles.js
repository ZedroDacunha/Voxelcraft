import { atlasUV, BLOCKS, ID, TILE_PX } from './world-catalog.js';
import { createTilePixelSource } from './src/textures/block-textures.js';
import { DEFAULT_BLOCK_FACING, tileForBlockFace } from './world-block-orientation.js';
import { stoneTileForFace, cobbleTileForFace } from './src/world/world-geometry.js';
import {
    brightestExposedLight, lightLevelOrZero, particleLightInto, sceneAmbientInto,
    PARTICLE_LIGHT_TUNING,
} from './world-particle-lighting.js';

/**
 * Números de projeto das lascas de batida. Tudo o que os testes conferem vem
 * daqui — nada decorado do outro lado.
 *
 * São miúdas e curtas de propósito: a leitura é tátil ("a picareta mordeu"),
 * sem tampar a mira nem o decalque da rachadura que cresce na mesma face.
 *
 * A **luz** delas (e a dos estilhaços da quebra) mora em
 * [[world-particle-lighting.js]] › `PARTICLE_LIGHT_TUNING`.
 */
export const HIT_CHIP_TUNING = Object.freeze({
    countMin: 3,
    countMax: 6,
    /** Fração do tamanho dos estilhaços da quebra final (0,35–0,55). */
    scaleMin: 0.35,
    scaleMax: 0.55,
    /** Vida curta, em segundos: farelo, não entulho. */
    lifeMin: 0.18,
    lifeMax: 0.32,
    /** Deslocamento na direção da normal: nunca nascem presas no voxel. */
    offsetMin: 0.03,
    offsetMax: 0.05,
    /** Ferramenta certa morde mais fundo: lascas um pouco mais vivas. */
    energyTool: 1.25,
    energyBare: 0.9,
    /** Abertura do cone em volta da normal, e o soquezinho para cima. */
    coneSpread: 0.85,
    lift: 0.4,
});

/**
 * Plano determinístico de uma batida: quantas lascas nascem (3–5) e com quanta
 * energia. O `+1` sorteado fica no `spawnHitChips`, para o plano ser testável;
 * o teto de 6 vale lá.
 */
export function planHitChips({ strikes = 1, toolMatch = false } = {}) {
    const tuning = HIT_CHIP_TUNING;
    let count = tuning.countMin;
    if (toolMatch) count += 1;
    if (strikes > 1) count += 1;
    return { count, energy: toolMatch ? tuning.energyTool : tuning.energyBare };
}

// Paleta de lascas por (bloco, família de face): médias dos quatro quadrantes
// do tile da face atingida — o topo da grama sai verde, o minério sai com o
// tom do veio, a madeira com o tom da tábua. Cache por tile, assado uma vez.
const chipPalettes = new Map();
let chipPixelSource = null;

export function chipPaletteFor(type, faceKind = 'side', faceDirection = null) {
    const block = BLOCKS[type];
    const tiles = block?.tiles;
    const direction = faceDirection ?? (faceKind === 'top' ? [0, 1, 0]
        : faceKind === 'bottom' ? [0, -1, 0] : [1, 0, 0]);
    const tile = tiles
        ? type === ID.STONE
            ? stoneTileForFace(direction)
            : type === ID.COBBLE ? cobbleTileForFace(direction)
                : tileForBlockFace(tiles, faceKind, direction, DEFAULT_BLOCK_FACING)
        : null;
    const key = `${type}|${faceKind}|${tile ?? 'none'}`;
    const cached = chipPalettes.get(key);
    if (cached) return cached;
    let palette = null;
    if (tiles) {
        chipPixelSource ??= createTilePixelSource();
        const seen = new Set();
        palette = [];
        for (const [qx, qy] of [[0, 0], [16, 0], [0, 16], [16, 16]]) {
            let r = 0, g = 0, b = 0, n = 0;
            for (let y = qy; y < qy + 16; y += 4) {
                for (let x = qx; x < qx + 16; x += 4) {
                    const cor = chipPixelSource(tile, x, y);
                    r += cor[0]; g += cor[1]; b += cor[2]; n++;
                }
            }
            const media = [Math.round(r / n), Math.round(g / n), Math.round(b / n)];
            const chave = media.join(',');
            if (!seen.has(chave)) { seen.add(chave); palette.push(media); }
        }
    }
    palette = palette?.length ? palette : [[128, 128, 128]];
    chipPalettes.set(key, palette);
    return palette;
}

function gravelFragmentGeometry(cube) {
    const fragment = cube.clone();
    const uv = fragment.attributes.uv;
    const tile = atlasUV(BLOCKS[ID.GRAVEL].tiles.side);
    // Cada face do cubinho mostra quatro texels de uma região diferente do tile.
    for (let i = 0; i < uv.count; i++) {
        const face = Math.floor(i / 4);
        const x = (0.12 + (face % 3) * 0.29) * TILE_PX;
        const y = (0.24 + Math.floor(face / 3) * 0.46) * TILE_PX;
        uv.setXY(i, tile.u0 + (x + 0.5 + 3 * uv.getX(i)) / TILE_PX * tile.uWidth,
                    tile.v0 + (y + 0.5 + 3 * uv.getY(i)) / TILE_PX * tile.vHeight);
    }
    return fragment;
}

/**
 * Pool único de fragmentos: os estilhaços da quebra completa, o efeito de golpe
 * num bicho e as lascas miúdas de cada batida de mineração.
 *
 * **Luz.** Cada fragmento guarda a própria **cor base pura** (albedo em linear) em
 * `Float32Array` e recebe por cima, a cada quadro, o vetor RGB composto por
 * [[world-particle-lighting.js]]: a curva de `skyLight` do **mesher** vezes a
 * irradiância das luzes reais da cena (o ciclo do dia, a chuva e o mergulho vêm
 * nelas), `blockLight` pela curva quente âmbar das tochas colocadas com o tremor da
 * chama, e a tocha segurada pela atenuação de distância até o fragmento. Assim o
 * estilhaço que cai da entrada iluminada da caverna para o poço escuro escurece
 * **em voo**, a lasca que salta perto da tocha da mão esquenta com ela, e no breu
 * fechado o farelo é exatamente o breu da parede de onde saiu
 * ([[BUG-20261209-particulas-claras-caverna-fechada]]).
 *
 * Para isso cada fragmento tem material próprio, e materiais, malhas, registros
 * e vetores vêm de um pool de reuso: em regime nada é alocado — nem no
 * nascimento, nem no `update`. O teto de materiais é o `maxParticles`.
 *
 * Os fragmentos são `MeshBasicMaterial`: **nenhuma luz da cena chega neles** —
 * nem a hemisférica/direcional do céu, nem a PointLight da mão. É o que impede a
 * luz global de vazar para dentro de uma caverna fechada
 * ([[BUG-20261209-particulas-claras-caverna-fechada]]), e é por isso que toda a
 * iluminação vem das dependências abaixo e termina escrita na cor do material.
 *
 * Dependências de luz (todas opcionais; sem `readLight` o pool pinta a cor base
 * pura, como as ferramentas de inspeção e os testes de física esperam):
 * - `readLight(x, y, z, out)`: `{ sky, block }` normalizados 0..1 do ponto — no
 *   jogo, `sampleVoxelLight` com o `readObjectLight` dos chunks;
 * - `getSceneLights()`: `{ hemi, sun }` com as luzes **reais** da cena, que
 *   [[world-sky.js]] pilota a cada quadro (ciclo, chuva, tempestade e mergulho já
 *   estão nelas). Sem elas o canal celeste é escuro — nunca um fallback diurno;
 * - `getHeldLight()`: retrato reutilizado da PointLight da mão
 *   `{ active, x, y, z, intensity, distance, decay }`;
 * - `getTime()`: segundos, para o tremor das chamas.
 *
 * A cor base é sempre o albedo em **espaço linear**: o hex do catálogo via
 * `setHex` (que o three já converte de sRGB) e a paleta das lascas via
 * `setRGB(..., THREE.SRGBColorSpace)` — escrever 0..255 cru num espaço de
 * trabalho linear faz o `ColorManagement` devolver o dobro do brilho na tela.
 */
export function createBreakParticleSystem({
    THREE,
    getScene,
    getBlockColor,
    getTerrainMaterial,
    getImmersionAt,
    isSolidAt = () => false,
    maxParticles = 150,
    particlesPerBreak = 12,
    // Opção Partículas do menu de Efeitos: quando desligada, nada nasce — o que
    // já está no ar termina sozinho, sem congelar no meio do caminho.
    enabled = () => true,
    readLight = null,
    getSceneLights = null,
    getHeldLight = null,
    getTime = null,
}) {
    const particles = [];
    const geometry = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    let gravelGeometry;
    const lightEnabled = typeof readLight === 'function';

    // --- buffers do pool: cor base pura e luz amostrada, por fragmento --------
    const baseRGB = new Float32Array(maxParticles * 3);
    const lightSky = new Float32Array(maxParticles);
    const lightBlock = new Float32Array(maxParticles);
    const lightHue = new Float32Array(maxParticles * 3);
    const lightHueStrength = new Float32Array(maxParticles);
    const sampleAge = new Float32Array(maxParticles);
    const voxelX = new Int32Array(maxParticles);
    const voxelY = new Int32Array(maxParticles);
    const voxelZ = new Int32Array(maxParticles);
    // Objetos de trabalho: um só de cada, preenchidos e reutilizados — nenhuma
    // alocação no nascimento nem no laço de render.
    const baseScratch = [0, 0, 0];
    const ambientScratch = { r: 0, g: 0, b: 0 };
    const lightInput = {
        sky: 0, block: 0, ambient: ambientScratch, time: 0, held: null, x: 0, y: 0, z: 0,
        // Matiz do cogumelo da célula (Etapa 2): três canais 0..1 e a força.
        hue: [1, 1, 1], hueStrength: 0,
    };
    const lightOut = { r: 0, g: 0, b: 0 };
    const sampleOut = { sky: 0, block: 0 };
    const sampleScratch = { sky: 0, block: 0 };
    const colorScratch = new THREE.Color();

    // --- pool de fragmentos: malha + material próprios + velocidade -----------
    const freeSlots = [];
    const warmupSlots = [];
    let materialCount = 0;

    /** Recicla um fragmento do pool (ou cria o primeiro lote). `shared` é o
     * material do terreno, no caminho especial do cascalho. */
    function acquireSlot(fragment, shared = null) {
        let slot = freeSlots.pop();
        if (slot) {
            slot.mesh.geometry = fragment;
        } else {
            const material = new THREE.MeshBasicMaterial();
            // O padrão do three é branco: um material reciclado ou ainda não
            // pintado apareceria como um clarão de um quadro. Nasce preto — quem
            // diz a cor é a luz, escrita antes de a malha entrar na cena.
            material.color.setRGB(0, 0, 0);
            slot = {
                mesh: new THREE.Mesh(fragment, material),
                material: null, velocity: new THREE.Vector3(),
                isBlock: false, scale: 1, spin: 0, canBounce: false, life: 0,
                lit: false, ownMaterial: true,
            };
            slot.material = slot.mesh.material;
            materialCount += 1;
        }
        slot.mesh.material = shared ?? slot.material;
        slot.ownMaterial = !shared;
        return slot;
    }

    /** Devolve malha, material e registro ao pool, e desloca os buffers junto. */
    function releaseSlot(i) {
        const slot = particles[i];
        getScene()?.remove(slot.mesh);
        slot.mesh.material = slot.material;
        slot.lit = false;
        freeSlots.push(slot);
        const count = particles.length;
        particles.splice(i, 1);
        baseRGB.copyWithin(i * 3, (i + 1) * 3, count * 3);
        lightSky.copyWithin(i, i + 1, count);
        lightBlock.copyWithin(i, i + 1, count);
        sampleAge.copyWithin(i, i + 1, count);
        voxelX.copyWithin(i, i + 1, count);
        voxelY.copyWithin(i, i + 1, count);
        voxelZ.copyWithin(i, i + 1, count);
    }

    /** Cor base pura (albedo) do fragmento corrente, em `baseScratch`. */
    function baseFromHex(hex) {
        colorScratch.setHex((Number.isFinite(hex) ? hex : 0xffffff) >>> 0);
        baseScratch[0] = colorScratch.r;
        baseScratch[1] = colorScratch.g;
        baseScratch[2] = colorScratch.b;
    }

    function storeBase(i) {
        const j = i * 3;
        baseRGB[j] = baseScratch[0];
        baseRGB[j + 1] = baseScratch[1];
        baseRGB[j + 2] = baseScratch[2];
    }

/** Lê a luz do ponto e garante o contrato: ausente, não numérica ou fora de
     * 0..1 vira 0 — nunca um nível diurno herdado da leitura anterior. */
    function readLightInto(x, y, z) {
        sampleOut.sky = 0;
        sampleOut.block = 0;
        sampleOut.hue = null;
        sampleOut.hueStrength = 0;
        readLight(x, y, z, sampleOut);
        sampleOut.sky = lightLevelOrZero(sampleOut.sky);
        sampleOut.block = lightLevelOrZero(sampleOut.block);
        return sampleOut;
    }

    function storeLight(i, position) {
        lightSky[i] = sampleOut.sky;
        lightBlock[i] = sampleOut.block;
        const hueAt=i*3, hue=sampleOut.hue;
        lightHue[hueAt]=hue?.[0]??1; lightHue[hueAt+1]=hue?.[1]??1; lightHue[hueAt+2]=hue?.[2]??1;
        lightHueStrength[i]=sampleOut.hueStrength>0?sampleOut.hueStrength:0;
        voxelX[i] = Math.floor(position.x);
        voxelY[i] = Math.floor(position.y);
        voxelZ[i] = Math.floor(position.z);
        sampleAge[i] = 0;
    }

    /** Estado do céu, relógio e tocha da mão: uma leitura por quadro. */
    function beginLightFrame() {
        sceneAmbientInto(getSceneLights ? getSceneLights() : null, ambientScratch);
        lightInput.time = getTime ? getTime() : 0;
        lightInput.held = getHeldLight ? getHeldLight() : null;
    }

    /** Cor final = albedo × luz RGB. Escreve no material, sem alocar. */
    function writeLitColor(i, slot) {
        particleLightInto(lightInput, lightOut);
        const j = i * 3;
        slot.mesh.material.color.setRGB(
            baseRGB[j] * lightOut.r,
            baseRGB[j + 1] * lightOut.g,
            baseRGB[j + 2] * lightOut.b,
        );
    }

    function writeBaseColor(slot) {
        slot.mesh.material.color.setRGB(baseScratch[0], baseScratch[1], baseScratch[2]);
    }

    /**
     * Solta um punhado de estilhaços.
     *
     * `blockType` é o caminho da quebra de bloco (a cor base vem do catálogo).
     * Para o golpe num bicho, passe `color` — e, se quiser um estouro mais junto
     * que o de um bloco, `count`, `spread` e `speed` (0..1 na prática).
     *
     * As lascas miúdas de **cada batida** (antes da quebra) têm caminho próprio:
     * `spawnHitChips`, que nasce no ponto de contato do raycast e voa num cone
     * em volta da normal da face atingida.
     */
    function spawn(x, y, z, blockType, { color = null, count = particlesPerBreak, spread = 1, speed = 1, impact = false } = {}) {
        if (!enabled()) return;
        if (particles.length >= maxParticles) return;
        const scene = getScene();
        if (!scene) return;

        const terrain = blockType === ID.GRAVEL && color == null ? getTerrainMaterial?.() : null;
        const fragment = terrain ? (gravelGeometry ??= gravelFragmentGeometry(geometry)) : geometry;
        const total = Math.max(0, Math.min(Math.round(count), maxParticles - particles.length));
        if (total === 0) return;
        baseFromHex(color != null ? color : getBlockColor?.(blockType));
        // O cascalho desenha com o material do terreno (a textura do atlas), que
        // é compartilhado com os chunks: esse caminho não recebe luz própria.
        const lit = lightEnabled && !terrain;
        if (lit) {
            // Quebra completa: o voxel acabou de virar ar e a propagação regional
            // ainda não chegou — combina com as faces vizinhas expostas para os
            // estilhaços não nascerem pretos num campo ensolarado.
            if (blockType != null) {
                brightestExposedLight(readLight, isSolidAt, Math.floor(x), Math.floor(y), Math.floor(z), sampleOut, sampleScratch);
            } else {
                readLightInto(x, y, z);
            }
            beginLightFrame();
            lightInput.sky = sampleOut.sky;
            lightInput.block = sampleOut.block;
            const sampleHue = sampleOut.hue;
            if (sampleHue) {
                lightInput.hue[0] = sampleHue[0];
                lightInput.hue[1] = sampleHue[1];
                lightInput.hue[2] = sampleHue[2];
                lightInput.hueStrength = sampleOut.hueStrength > 0 ? sampleOut.hueStrength : 0;
            } else {
                lightInput.hueStrength = 0;
            }
        }
        for (let i = 0; i < total; i++) {
            const slot = acquireSlot(fragment, terrain);
            const mesh = slot.mesh;
            const isBlock = blockType != null;
            const velocity = slot.velocity;
            velocity.set(
                (Math.random() - 0.5) * 3 * speed,
                (Math.random() * 3 + 1) * speed,
                (Math.random() - 0.5) * 3 * speed,
            );
            const remnant = isBlock && !impact && i % 4 === 0;
            let scale = 1;
            if (isBlock) {
                // Distribui as origens pelos oito octantes do bloco quebrado.
                const dx = i % 2 ? 1 : -1;
                const dy = Math.floor(i / 2) % 2 ? 1 : -1;
                const dz = Math.floor(i / 4) % 2 ? 1 : -1;
                mesh.position.set(
                    x + 0.5 + dx * (0.14 + Math.random() * 0.18),
                    y + 0.5 + dy * (0.14 + Math.random() * 0.18),
                    z + 0.5 + dz * (0.14 + Math.random() * 0.18),
                );
                velocity.x = dx * (0.55 + Math.random() * 1.25);
                velocity.z = dz * (0.55 + Math.random() * 1.25);
                scale = (remnant ? 1.4 : 0.7) + Math.random() * 0.45;
                mesh.scale.setScalar(scale);
                mesh.rotation.y = Math.random() * Math.PI;
                if (impact) {
                    const angle = i / total * Math.PI * 2;
                    mesh.position.set(x + 0.5 + Math.cos(angle) * 0.46, y + 0.06, z + 0.5 + Math.sin(angle) * 0.46);
                    velocity.set(Math.cos(angle) * speed * 1.7, 0.5 + Math.random() * speed, Math.sin(angle) * speed * 1.7);
                    scale *= 0.55; mesh.scale.setScalar(scale);
                }
            } else {
                mesh.position.set(
                    x + (Math.random() - 0.5) * spread,
                    y + (Math.random() - 0.5) * spread,
                    z + (Math.random() - 0.5) * spread,
                );
            }
            const index = particles.length;
            particles.push(slot);
            slot.isBlock = isBlock;
            slot.scale = scale;
            slot.spin = isBlock ? (Math.random() - 0.5) * 10 : 0;
            slot.canBounce = remnant;
            slot.life = (remnant ? 2.8 : 0.6) + Math.random() * 0.4;
            slot.lit = lit;
            storeBase(index);
            if (lit) {
                storeLight(index, mesh.position);
                lightInput.x = mesh.position.x;
                lightInput.y = mesh.position.y;
                lightInput.z = mesh.position.z;
                writeLitColor(index, slot);
            } else if (slot.ownMaterial) {
                writeBaseColor(slot);
            }
            // Só entra na cena com a cor final escrita: um fragmento reciclado
            // carrega a cor do anterior, e o material novo nasce preto — em
            // nenhum dos dois casos o primeiro quadro desenha outra coisa.
            scene.add(mesh);
        }
    }

    /**
     * Lascas da **batida** de mineração: o farelo que salta no instante em que a
     * ferramenta morde o bloco, antes de ele cair.
     *
     * - `point` é o contato do raycast sobre a face; as lascas nascem
     *   `offsetMin..offsetMax` adiante na `normal`, nunca presas no voxel;
     * - saem num cone curto em volta da normal, com gravidade e vida de
     *   180–320 ms — curvas naturais, sem poluir a mira;
     * - a cor base vem da paleta do tile da face atingida, e a luz é amostrada
     *   **exatamente nesse ponto de nascimento**, fora da face: a lasca já nasce
     *   na sombra da caverna, no calor da tocha da parede ou no da tocha da mão;
     * - `light` (`{ sky, block }`) substitui a amostragem quando o chamador não
     *   injeta `readLight` — é como os testes e as ferramentas de inspeção usam.
     */
    function spawnHitChips({ point, nx = 0, ny = 1, nz = 0, type, strikes = 1, toolMatch = false, light = null }) {
        if (!enabled()) return 0;
        const scene = getScene();
        if (!scene || particles.length >= maxParticles) return 0;
        const plan = planHitChips({ strikes, toolMatch });
        const tuning = HIT_CHIP_TUNING;
        let total = plan.count + (Math.random() < 0.5 ? 1 : 0);
        total = Math.max(0, Math.min(total, tuning.countMax, maxParticles - particles.length));
        if (total === 0) return 0;
        const faceLength = Math.max(1e-6, Math.hypot(nx, ny, nz));
        const fx = nx / faceLength, fy = ny / faceLength, fz = nz / faceLength;
        const faceKind = fy > 0.5 ? 'top' : fy < -0.5 ? 'bottom' : 'side';
        const palette = chipPaletteFor(type, faceKind, [fx, fy, fz]);
        // `sampled`: o jogo injetou `readLight`, então a luz é lida no ponto de
        // nascimento e refeita a cada quadro. Sem ele, vale a luz que o chamador
        // informou (testes e ferramentas de inspeção), pintada só no nascimento.
        const sampled = lightEnabled;
        const painted = sampled || Boolean(light);
        // A irradiância da cena vale nos dois caminhos: sem ela o canal celeste
        // não tem o que multiplicar e a lasca sairia preta até no sol.
        if (sampled || light) beginLightFrame();
        if (!sampled && light) {
            // Luz informada pelo chamador (testes e ferramentas de inspeção):
            // sem tremor nem mão — pintada só no nascimento, já que não há
            // `readLight` para reiluminar em voo.
            lightInput.time = 0; lightInput.held = null;
            sampleOut.sky = lightLevelOrZero(light.sky);
            sampleOut.block = lightLevelOrZero(light.block);
            lightInput.sky = sampleOut.sky;
            lightInput.block = sampleOut.block;
            const sampleHue = sampleOut.hue;
            if (sampleHue) {
                lightInput.hue[0] = sampleHue[0];
                lightInput.hue[1] = sampleHue[1];
                lightInput.hue[2] = sampleHue[2];
                lightInput.hueStrength = sampleOut.hueStrength > 0 ? sampleOut.hueStrength : 0;
            } else {
                lightInput.hueStrength = 0;
            }
        }
        for (let i = 0; i < total; i++) {
            const colorIndex = (Math.random() * palette.length) | 0;
            const base = palette[Math.min(colorIndex, palette.length - 1)];
            // A paleta vem do texel do atlas, que é sRGB. O espaço de trabalho do
            // three é linear: gravar `base / 255` cru faz o `ColorManagement`
            // devolver ~2,4× o brilho na tela (0,04 vira 0,23), e é assim que uma
            // lasca aparece clara numa caverna fechada. `setRGB` com
            // `SRGBColorSpace` faz a conversão de entrada, como o `setHex` do
            // catálogo e a amostragem da textura do terreno.
            colorScratch.setRGB(base[0] / 255, base[1] / 255, base[2] / 255, THREE.SRGBColorSpace);
            baseScratch[0] = colorScratch.r;
            baseScratch[1] = colorScratch.g;
            baseScratch[2] = colorScratch.b;
            const slot = acquireSlot(geometry, null);
            const mesh = slot.mesh;
            // Jitter tangencial: a distância à face fica só com o offset na
            // normal (projetamos o sorteio fora do eixo da face).
            let jx = (Math.random() - 0.5) * 0.12;
            let jy = (Math.random() - 0.5) * 0.12;
            let jz = (Math.random() - 0.5) * 0.12;
            const dot = jx * fx + jy * fy + jz * fz;
            jx -= fx * dot; jy -= fy * dot; jz -= fz * dot;
            const offset = tuning.offsetMin + Math.random() * (tuning.offsetMax - tuning.offsetMin);
            mesh.position.set(point.x + fx * offset + jx, point.y + fy * offset + jy, point.z + fz * offset + jz);
            // Cone curto em volta da normal + soquezinho para cima.
            const speed = (1.5 + Math.random() * 1.1) * plan.energy;
            slot.velocity.set(
                fx * speed + (Math.random() - 0.5) * tuning.coneSpread * speed,
                fy * speed + (Math.random() - 0.5) * tuning.coneSpread * speed + tuning.lift,
                fz * speed + (Math.random() - 0.5) * tuning.coneSpread * speed,
            );
            const scale = tuning.scaleMin + Math.random() * (tuning.scaleMax - tuning.scaleMin);
            mesh.scale.setScalar(scale);
            mesh.rotation.y = Math.random() * Math.PI;
            const index = particles.length;
            particles.push(slot);
            slot.isBlock = true;
            slot.scale = scale;
            slot.spin = (Math.random() - 0.5) * 12;
            slot.canBounce = false;
            slot.life = tuning.lifeMin + Math.random() * (tuning.lifeMax - tuning.lifeMin);
            slot.lit = sampled;
            storeBase(index);
            if (sampled) {
                // Luz incidente exatamente na face atingida, do lado de fora.
                readLightInto(mesh.position.x, mesh.position.y, mesh.position.z);
                lightInput.sky = sampleOut.sky;
                lightInput.block = sampleOut.block;
            }
            if (painted) {
                storeLight(index, mesh.position);
                lightInput.x = mesh.position.x;
                lightInput.y = mesh.position.y;
                lightInput.z = mesh.position.z;
                writeLitColor(index, slot);
            } else {
                writeBaseColor(slot);
            }
            // Cor final escrita antes de a lasca entrar na cena (ver `spawn`).
            scene.add(mesh);
        }
        return total;
    }

    // Avança cada eixo até a primeira face sólida. O passo do jogo é limitado a 0,05 s.
    function moveFragment(particle, dt) {
        const { mesh, velocity } = particle;
        const scale = particle.scale * Math.min(1, particle.life / 0.25);
        mesh.scale.setScalar(scale);
        const pos = mesh.position;
        mesh.rotation.y += particle.spin * dt;
        const half = 0.05 * scale;
        const horizontalRadius = half * (Math.abs(Math.cos(mesh.rotation.y)) + Math.abs(Math.sin(mesh.rotation.y)));
        for (const axis of ['x', 'z', 'y']) {
            if (velocity[axis] === 0) continue;
            const direction = Math.sign(velocity[axis]);
            const next = pos[axis] + velocity[axis] * dt;
            const radius = axis === 'y' ? half : horizontalRadius;
            const edge = Math.floor(next + direction * radius);
            if (isSolidAt(axis === 'x' ? edge : Math.floor(pos.x),
                          axis === 'y' ? edge : Math.floor(pos.y),
                          axis === 'z' ? edge : Math.floor(pos.z))) {
                pos[axis] = edge + (direction < 0 ? 1 + radius : -radius);
                const impact = Math.abs(velocity[axis]);
                velocity[axis] = 0;
                if (axis === 'y' && direction < 0) {
                    if (particle.canBounce && impact > 2) {
                        velocity.y = impact * 0.23;
                        velocity.x *= 0.4;
                        velocity.z *= 0.4;
                        particle.spin *= 0.4;
                        particle.canBounce = false;
                    } else {
                        velocity.x = 0;
                        velocity.z = 0;
                        particle.spin = 0;
                    }
                }
            } else {
                pos[axis] = next;
            }
        }
    }

    /**
     * Reiluminação em voo: a cor final é refeita a cada quadro na posição atual
     * do fragmento. A leitura dos oito cantos do voxel fica em cache e só repete
     * quando ele muda de voxel ou vence o intervalo de reamostragem (para pegar
     * luz que mudou sem ele se mover: tocha colocada, propagação depois da
     * quebra). A tocha da mão entra pela distância exata, sempre.
     */
    function relight(i, slot, dt) {
        const position = slot.mesh.position;
        const vx = Math.floor(position.x), vy = Math.floor(position.y), vz = Math.floor(position.z);
        sampleAge[i] += dt;
        if (vx !== voxelX[i] || vy !== voxelY[i] || vz !== voxelZ[i]
            || sampleAge[i] >= PARTICLE_LIGHT_TUNING.resampleInterval) {
            readLightInto(position.x, position.y, position.z);
            lightSky[i] = sampleOut.sky;
            lightBlock[i] = sampleOut.block;
            voxelX[i] = vx; voxelY[i] = vy; voxelZ[i] = vz;
            sampleAge[i] = 0;
        }
        lightInput.sky = lightSky[i];
        lightInput.block = lightBlock[i];
        const hueAt=i*3; lightInput.hue[0]=lightHue[hueAt]; lightInput.hue[1]=lightHue[hueAt+1]; lightInput.hue[2]=lightHue[hueAt+2];
        lightInput.hueStrength=lightHueStrength[i];
        lightInput.x = position.x;
        lightInput.y = position.y;
        lightInput.z = position.z;
        writeLitColor(i, slot);
    }

    function update(dt) {
        if (particles.length > 0 && lightEnabled) beginLightFrame();
        for (let i = particles.length - 1; i >= 0; i--) {
            const particle = particles[i];
            particle.life -= dt;
            if (particle.life <= 0) {
                releaseSlot(i);
                continue;
            }

            particle.velocity.y -= 18 * dt;
            const position = particle.mesh.position;
            const immersion = getImmersionAt(position.x, position.y, position.z, 0.05);
            if (immersion > 0) {
                particle.velocity.y += 20 * immersion * dt;
                particle.velocity.multiplyScalar(Math.exp(-4.5 * immersion * dt));
            }
            if (particle.isBlock) moveFragment(particle, dt);
            else position.addScaledVector(particle.velocity, dt);
            if (particle.lit) relight(i, particle, dt);
        }
    }

    function clear() {
        for (let i = particles.length - 1; i >= 0; i--) releaseSlot(i);
    }

    /** Materiais representativos para o pré-aquecimento do jogo (o programa de
     * shader é um só: todos os fragmentos são `MeshBasicMaterial`). */
    function warmupMaterials() {
        if (warmupSlots.length === 0) {
            // O aquecimento só precisa dos materiais (o programa é um só), e eles
            // ficam **pretos**: a cor de um fragmento é escrita quando ele nasce,
            // e um material de pré-aquecimento branco seria um clarão de um quadro
            // se algum dia entrasse na cena sem pintura. As malhas voltam ao pool
            // em vez de ficar reservadas.
            for (let i = 0; i < 2; i++) warmupSlots.push(acquireSlot(geometry, null));
            for (const slot of warmupSlots) freeSlots.push(slot);
        }
        return warmupSlots.map(slot => slot.material);
    }

    return {
        spawn, spawnHitChips, update, clear, warmupMaterials,
        get count() { return particles.length; },
        /** Materiais criados desde o início: o teto é `maxParticles` (+ o
         * pré-aquecimento) e em regime o número para de subir — nada de material
         * novo por lasca ou por quadro. */
        get materialCount() { return materialCount; },
        /** Fragmentos livres no pool: prova de que a morte devolve ao reuso. */
        get freeSlotCount() { return freeSlots.length; },
        /** Cor base pura (albedo) do fragmento `i`, como os testes a leem. */
        baseColorAt(i) {
            const j = i * 3;
            return { r: baseRGB[j], g: baseRGB[j + 1], b: baseRGB[j + 2] };
        },
    };
}
