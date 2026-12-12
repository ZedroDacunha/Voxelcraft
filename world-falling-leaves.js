import { ID, BLOCKS } from './world-catalog.js';
import { LEAF_COLLISION_RADIUS as R, sweepLeaf, leafSurfaceBelow, leafOverlaps } from './world-falling-leaf-collision.js';
import { particleLightInto, sceneAmbientInto, PARTICLE_LIGHT_TUNING } from './world-particle-lighting.js';

// Arte escolhida na prévia: oval pequena, nervura suave (12×12).
export const LEAF_PIXELS = Object.freeze([
    '............', '.....h......', '....hlm.....', '...hlvmm....',
    '..hllvmm....', '..hlmvmms...', '..hlmmvsd...', '...mmmvsd...',
    '....msadd...', '.....sdd....', '......s.....', '......s.....',
]);
// Paleta mais escura, no mesmo verde da copa das árvores (world-leaf-textures.js),
// para a folha caindo não parecer mais clara que a árvore onde nasceu.
export const LEAF_PALETTE = Object.freeze({
    '.': [0, 0, 0, 0], h: [104, 133, 57, 255], l: [84, 118, 48, 255],
    m: [67, 101, 43, 255], s: [46, 77, 34, 255], d: [30, 58, 26, 255],
    v: [92, 125, 54, 255], a: [57, 90, 37, 255],
});
export const LEAF_SIZE = 0.25;
export const LEAF_MAX = 24;
/**
 * Albedo de referência da folha em **linear** — o tom médio da paleta, o mesmo
 * que o desenho 12×12 carrega na textura. A textura multiplica este tom, então
 * guardar o médio evita que a cor final derive para o verde errado quando a luz
 * é composta por cima.
 *
 * Valores derivados dos 45 pixels opacos de [[LEAF_PIXELS]]: a média sRGB é
 * (68,6 · 100,5 · 43,0) = `#45642b`, convertida para linear. Não são números
 * escolhidos à mão — se a paleta mudar, este albedo acompanha na mesma conta.
 */
export const LEAF_ALBEDO = Object.freeze([0.0587, 0.1288, 0.0241]);
/**
 * Piso de escuridão da folha, em **espaço de exibição (sRGB)**.
 *
 * A folha é um pedaço solto do mundo: no breu absoluto ela tem de ser tão
 * preta quanto a parede de onde caiu. O piso existe só para ela não virar um
 * recorte preto chapado contra o cenário — nunca para simular luz.
 *
 * O número é 0 e a escala toda vem da luz real; o antigo piso de 0,14 era
 * aplicado em espaço **linear**, onde a curva gama o exibe como ~0,41 sRGB —
 * exatamente o "verde-claro no breu" do
 * [[BUG-20261212-iluminacao-folhas-caindo]]. Um verde (67,101,43) com fator
 * linear 0,14 saía na tela como (27,41,18): legível de noite no fundo de uma
 * caverna.
 */
export const LEAF_DARK_FLOOR = 0;

// Iluminação do ambiente no ponto de uma folha: combina o céu bloqueado
// (skyLight, 0..15) e a luz de tochas (blockLight, 0..15) como os blocos fazem.
// `light` é o fator de dia/noite global (0..1). Retorna a escala 0..1 aplicada
// à cor da folha.
export function leafAmbientLight({ sky, block }, light) {
    // Compatibilidade: a API antiga recebe níveis crus 0..15. Os dois canais
    // entram normalizados e com **zero fallback**: leitura ausente, NaN ou fora
    // da escala vira 0, nunca 1 — um fallback diurno aqui é o que acendia a
    // folha numa caverna sem sol.
    const skyN = level01(Number.isFinite(sky) ? sky / 15 : 0);
    const blockN = level01(Number.isFinite(block) ? block / 15 : 0);
    // A curva do mesher: o mesmo `0.18 + sky * 0.82` do terreno, e o canal
    // artificial entra como no shader quente. Sem a luz do dia (`light`), a
    // folha é a folha — quem manda é o voxel.
    const illumination = Math.max(
        PARTICLE_LIGHT_TUNING.skyFloor + skyN * PARTICLE_LIGHT_TUNING.skySpan,
        PARTICLE_LIGHT_TUNING.skyFloor + blockN * PARTICLE_LIGHT_TUNING.skySpan,
    );
    const day = Number.isFinite(light) ? clamp(light, 0, 1) : 0;
    return clamp(day * illumination, LEAF_DARK_FLOOR, 1);
}

/** Nível 0..1; o que não é número válido ou sai da escala vira 0. */
function level01(value) {
    return Number.isFinite(value) && value > 0 ? (value > 1 ? 1 : value) : 0;
}

const SCAN_RADIUS = 10, SCAN_BATCH = 24, SCAN_INTERVAL = 0.2, TREE_TTL = 4;
const offsets = [];
for (let z = -SCAN_RADIUS; z <= SCAN_RADIUS; z++) for (let x = -SCAN_RADIUS; x <= SCAN_RADIUS; x++) {
    if (x * x + z * z <= SCAN_RADIUS * SCAN_RADIUS) offsets.push([x, z]);
}
offsets.sort((a, b) => a[0] ** 2 + a[1] ** 2 - b[0] ** 2 - b[1] ** 2);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smooth = v => v * v * (3 - 2 * v);

export function leafInterval(level) {
    const w = clamp(Number.isFinite(level) ? level : 0, 0, 1);
    if (w <= 0.2) return 2.8 + (1.6 - 2.8) * smooth(w / 0.2);
    return 1.6 + (1 - 1.6) * smooth((w - 0.2) / 0.8);
}
export function leafLimit(quality) {
    if (quality <= 0.5) return 0;
    if (quality <= 0.75) return 12;
    return LEAF_MAX;
}
export function leafBlockKind(type) {
    if (type === 0) return 'pass';
    if (BLOCKS[type]?.render === 'liquid') return 'water';
    // Portas e camas não ocupam o voxel inteiro: evita atravessar a peça ou
    // deixar uma folha flutuando sobre uma superfície simplificada.
    if (BLOCKS[type]?.render === 'door' || BLOCKS[type]?.render === 'bed') return 'obstacle';
    return BLOCKS[type]?.solid === false ? 'pass' : 'solid';
}

/**
 * Folhas caindo com **iluminação RGB volumétrica**.
 *
 * Dependências de luz (todas opcionais; sem elas a folha usa só o fator
 * `light` do quadro, como as prévias de `tools/` esperam):
 * - `readLight(x, y, z, out)`: a célula do voxel — `sampleVoxelLight` com o
 *   `readObjectLight` dos chunks no jogo. Devolve `sky`/`block` 0..1 e, com
 *   `blockLightColor`, a matiz do cogumelo;
 * - `getSceneLights()`: `{ hemi, sun }` com as **luzes reais da cena**, que
 *   [[world-sky.js]] pilota a cada quadro (ciclo do dia, chuva e mergulho já
 *   entram nelas);
 * - `getHeldLight()`: retrato reutilizado da `PointLight` da mão
 *   (`{ active, x, y, z, intensity, distance, decay }`);
 * - `getTime()`: segundos, para o tremor das chamas.
 */
export function createFallingLeaves({
    THREE, scene, readBlock, readLight = null, random = Math.random, texture = null,
    getSceneLights = null, getHeldLight = null, getTime = null,
}) {
    const geometry = new THREE.PlaneGeometry(1, 1);
    let map = texture;
    if (!map) {
        const data = new Uint8Array(12 * 12 * 4);
        for (let y = 0; y < 12; y++) for (let x = 0; x < 12; x++) data.set(LEAF_PALETTE[LEAF_PIXELS[y][x]], (y * 12 + x) * 4);
        map = new THREE.DataTexture(data, 12, 12, THREE.RGBAFormat);
        // CanvasTexture da prévia usa origem superior; DataTexture não inverte por padrão.
        map.flipY = true;
        map.magFilter = THREE.NearestFilter; map.minFilter = THREE.NearestFilter;
        map.generateMipmaps = false; map.colorSpace = THREE.SRGBColorSpace; map.needsUpdate = true;
    }
    const slots = [];
    // Cor base (albedo) de cada folha em **linear**, uma vez, na criação: a
    // paleta é sRGB e o `setRGB(..., SRGBColorSpace)` faz a conversão de entrada
    // que o `ColorManagement` espera. Guardar o albedo separado da leitura de luz
    // é o que permite recompor a cor a cada quadro sem acumular gama (write-back
    // sobre a própria cor exibida escureceria a folha a cada frame).
    const baseColor = new Float32Array(LEAF_MAX * 3);
    for (let i = 0; i < LEAF_MAX; i++) {
        // Todas as folhas usam a paleta; guardamos o tom médio dela como albedo
        // de referência. A textura continua carregando o desenho pixel a pixel.
        baseColor[i * 3] = LEAF_ALBEDO[0];
        baseColor[i * 3 + 1] = LEAF_ALBEDO[1];
        baseColor[i * 3 + 2] = LEAF_ALBEDO[2];
    }
    for (let i = 0; i < LEAF_MAX; i++) {
        // Sem opt-out do tone mapping: a folha é parte do mundo e acompanha o
        // Brilho das opções (gama identidade a 100% não muda a cor de sempre).
        //
        // `MeshBasicMaterial` não recebe luz da cena: nem a hemisférica do céu,
        // nem a `PointLight` da mão. É o que impede a luz global de vazar para
        // dentro de uma caverna fechada ([[BUG-20261209-particulas-claras-caverna-fechada]])
        // e é por isso que toda a iluminação vem de `particleLightInto` e
        // termina escrita na cor do material.
        //
        // **Bilhete de cor do pool**: a folha é desenhada uma vez por material,
        // então o tom sai do próprio material (não de `instanceColor`). O
        // contrato é o mesmo: a cor final é escrita em sRGB e a textura guarda o
        // alfa e o recorte (`alphaTest`).
        const material = new THREE.MeshBasicMaterial({
            map,
            color: 0xffffff,
            vertexColors: false,
            transparent: true,
            alphaTest: 0.01,
            depthWrite: false,
            side: THREE.DoubleSide,
        });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.visible = false; scene.add(mesh);
        // Cor já inicializada **antes do primeiro quadro**: uma folha que nasce
        // escura não pode aparecer branca no primeiro `update` nem compilar o
        // shader com o tom errado.
        material.color.setRGB(baseColor[i * 3], baseColor[i * 3 + 1], baseColor[i * 3 + 2], THREE.LinearSRGBColorSpace);
        slots.push({ mesh, active: false, index: i });
    }
    const trees = new Map();
    let clock = 0, scanTimer = 0, scanIndex = 0, centerX = Infinity, centerZ = Infinity, centerY = Infinity;
    const face = new THREE.Quaternion(), spin = new THREE.Quaternion(), target = new THREE.Quaternion();
    const flat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
    const axisZ = new THREE.Vector3(0, 0, 1), axisX = new THREE.Vector3(), axisY = new THREE.Vector3();

    function scanColumn(x, z, y0) {
        for (let y = y0 + 10; y >= y0 - 6; y--) {
            if (readBlock(x, y, z) !== ID.LEAVES || readBlock(x, y - 1, z) !== 0) continue;
            let best = null;
            for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
                const d = dx * dx + dz * dz;
                if (d === 0 || (best && d >= best.d)) continue;
                if (readBlock(x + dx, y, z + dz) === ID.LOG) best = { x: x + dx, z: z + dz, d };
            }
            if (!best) continue;
            const key = `${best.x},${best.z}`;
            let tree = trees.get(key);
            if (!tree) {
                if (trees.size >= 32) return;
                tree = { x: best.x, z: best.z, sites: new Map(), lastSeen: clock, next: clock + random() * leafInterval(0) };
                trees.set(key, tree);
            }
            tree.lastSeen = clock;
            const siteKey = `${x},${y},${z}`;
            tree.sites.set(siteKey, { x, y, z, time: clock });
            if (tree.sites.size > 24) tree.sites.delete(tree.sites.keys().next().value);
            return;
        }
    }
    function scan(player, dt) {
        const px = Math.floor(player.x), pz = Math.floor(player.z), py = Math.floor(player.y);
        if (Math.abs(px - centerX) > 3 || Math.abs(pz - centerZ) > 3 || Math.abs(py - centerY) > 4) {
            centerX = px; centerZ = pz; centerY = py; scanIndex = 0;
        }
        scanTimer -= dt;
        if (scanTimer > 0) return;
        scanTimer = SCAN_INTERVAL;
        for (let n = 0; n < SCAN_BATCH; n++) {
            const [dx, dz] = offsets[scanIndex++];
            if (scanIndex >= offsets.length) scanIndex = 0;
            scanColumn(centerX + dx, centerZ + dz, centerY);
        }
        for (const [key, tree] of trees) {
            if (clock - tree.lastSeen > TREE_TTL || (tree.x - px) ** 2 + (tree.z - pz) ** 2 > (SCAN_RADIUS + 3) ** 2) trees.delete(key);
        }
    }
    function emit(tree, limit) {
        const slot = slots.slice(0, limit).find(s => !s.active);
        if (!slot || !tree.sites.size) return;
        const sites = [...tree.sites.values()];
        const site = sites[Math.floor(random() * sites.length)];
        if (clock - site.time > TREE_TTL || readBlock(site.x, site.y, site.z) !== ID.LEAVES ||
            readBlock(site.x, site.y - 1, site.z) !== 0 || readBlock(tree.x, site.y, tree.z) !== ID.LOG) return;
        const pos = { x: site.x + 0.22 + random() * 0.56, y: site.y - R - 0.012, z: site.z + 0.22 + random() * 0.56 };
        if (leafOverlaps(pos, readBlock, leafBlockKind)) return;
        Object.assign(slot, { active: true, pos, origin: { ...pos }, age: 0, speed: 0.9 + random() * 0.2,
            phase: random() * Math.PI * 2, rotation: random() * Math.PI * 2, landed: false, landAge: 0, support: null });
        slot.mesh.visible = true;
    }
    function hide(slot) { slot.active = false; slot.mesh.visible = false; }
    function advance(slot, dt) {
        if (slot.landed) {
            slot.landAge += dt;
            const support = readBlock(slot.support.x, slot.support.y, slot.support.z);
            if (support === null || leafBlockKind(support) !== 'solid' || support !== slot.support.type || slot.landAge >= 4.2 ||
                leafOverlaps({ x: slot.pos.x, y: slot.pos.y + R + 0.012, z: slot.pos.z }, readBlock, leafBlockKind)) hide(slot);
            return;
        }
        if (leafOverlaps(slot.pos, readBlock, leafBlockKind)) { hide(slot); return; }
        const age = slot.age + dt, progress = age / (5 * slot.speed);
        const wave = Math.sin(progress * Math.PI * 4 + slot.phase);
        const wave0 = Math.sin(slot.phase);
        const waveZ = Math.sin(progress * Math.PI * 3 + slot.phase * 0.7);
        const waveZ0 = Math.sin(slot.phase * 0.7);
        const next = { x: slot.origin.x + 0.22 * (wave - wave0) + 0.25 * progress,
            y: slot.origin.y - 0.408 * age / slot.speed,
            z: slot.origin.z + 0.08 * (waveZ - waveZ0) };
        const hit = sweepLeaf(slot.pos, next, readBlock, leafBlockKind);
        slot.age = age;
        if (age > 15 || (hit && (hit.kind !== 'solid' || hit.normal?.axis !== 'y' || hit.normal.sign !== 1))) { hide(slot); return; }
        if (hit) {
            slot.pos.x += (next.x - slot.pos.x) * hit.t;
            slot.pos.z += (next.z - slot.pos.z) * hit.t;
            slot.pos.y = hit.y + 1;
            slot.landed = true; slot.landAge = 0;
            slot.support = { x: hit.x, y: hit.y, z: hit.z, type: hit.type };
        } else slot.pos = next;
    }
    // ---------------------------------------------------------------------
    // Luz RGB da folha, por quadro.
    //
    // O objeto e os retratos abaixo são de módulo/pool: o laço não aloca nada.
    // A leitura dos oito cantos do voxel é a parte cara; o resto é aritmética.
    // ---------------------------------------------------------------------
    const lightInput = { sky: 0, block: 0, ambient: null, held: null, hue: null,
        hueStrength: 0, x: 0, y: 0, z: 0, time: 0 };
    const lightOut = { r: 0, g: 0, b: 0 };
    const ambientScratch = { r: 0, g: 0, b: 0 };
    const cellScratch = { sky: 0, block: 0 };
    let sceneLights = null;
    let heldRetrato = null;

    /**
     * Leitura segura do voxel em que a folha está.
     *
     * Folha **pousada** sobre bloco sólido amostra o ar imediatamente acima da
     * superfície (`floor(y + 0.05)`): ler dentro do bloco devolve `skyLight = 0`
     * e a folha no gramado de dia ficaria preta. É o §2.2 do
     * [[BUG-20261212-iluminacao-folhas-caindo]].
     */
    function readLeafCell(slot) {
        const x = slot.pos.x, z = slot.pos.z;
        const y = slot.landed ? slot.pos.y + 0.05 : slot.pos.y;
        if (!readLight) return null;
        const cell = readLight(x, y, z, cellScratch);
        if (!cell) return null;
        // Normalização defensiva. `particleLightInto` -> `lightLevelOrZero`
        // rejeita qualquer nível acima de 1 devolvendo **0** — correto para a
        // API, que contratou 0..1, mas catastrófico para quem passa nível de
        // chunk (0..15): uma tocha colocada com nível 12 apagava a folha em vez
        // de acendê-la ([[BUG-20261212-tocha-nao-ilumina-folhas-caindo]]).
        //
        // O `readLight` do jogo já entrega normalizado; esta linha existe para
        // que um chamador antigo, uma prévia em `tools/` ou um fixture de teste
        // com nível cru também funcione. Valores > 1 só podem ser nível de
        // chunk — não existe luz 15× no contrato 0..1.
        if (cell.sky > 1) cell.sky /= 15;
        if (cell.block > 1) cell.block /= 15;
        return cell;
    }

    function leafLightInto(slot, time) {
        const cell = readLeafCell(slot);
        lightInput.time = time;
        lightInput.x = slot.pos.x; lightInput.y = slot.pos.y; lightInput.z = slot.pos.z;
        lightInput.held = heldRetrato;
        lightInput.sky = cell ? cell.sky : 0;
        lightInput.block = cell ? cell.block : 0;
        lightInput.hue = cell && cell.hue ? cell.hue : null;
        lightInput.hueStrength = cell && cell.hueStrength > 0 ? cell.hueStrength : 0;
        // O `sceneAmbientInto` divide a irradiância pelo `1/π` do `BRDF_Lambert`
        // — correto para material **lit**, onde o shader do three multiplica de
        // volta. A folha é `MeshBasicMaterial`: não há BRDF nenhum, e o `/π`
        // escureceria o dia em 3,14×. Desfazemos a divisão aqui, uma vez por
        // quadro, para a folha ler a mesma irradiância que o terreno.
        const amb = sceneAmbientInto(sceneLights, ambientScratch);
        amb.r *= Math.PI; amb.g *= Math.PI; amb.b *= Math.PI;
        lightInput.ambient = amb;
        const lit = particleLightInto(lightInput, lightOut);
        // **Piso zero da folha.** O `skyFloor` de 0,18 das partículas existe
        // porque um caco solto no ar não tem canto para ocluir e sumiria no
        // breu. A folha é outra: ela é um pedaço do mundo e tem de escurecer
        // **junto** com o terreno, até o preto. A contribuição do piso é
        // retirada inteira e o resto é reescalado para 0..1, de modo que
        // `sky = 0` dê zero e `sky = 1` continue dando 1.
        const floor = PARTICLE_LIGHT_TUNING.skyFloor;
        const br = floor * ambientScratch.r, bg = floor * ambientScratch.g, bb = floor * ambientScratch.b;
        lit.r = Math.max(0, lit.r - br) / floor;
        lit.g = Math.max(0, lit.g - bg) / floor;
        lit.b = Math.max(0, lit.b - bb) / floor;
        // Teto proporcional **depois** do piso: o canal quente do
        // `particleLightInto` soma sobre o celeste e de dia estourava o verde em
        // 1,77. Escalar os três juntos preserva a matiz (o calor da tocha não
        // vira branco), como o `CRACK_TUNING.lightCeiling` do decalque.
        const peak = lit.r > lit.g ? (lit.r > lit.b ? lit.r : lit.b) : (lit.g > lit.b ? lit.g : lit.b);
        if (peak > 1) {
            const k = 1 / peak;
            lit.r *= k; lit.g *= k; lit.b *= k;
        }
        return lit;
    }
    function render(slot, camera, light, time) {
        const mesh = slot.mesh;
        const p = slot.age / (5 * slot.speed);
        const wave = Math.sin(p * Math.PI * 4 + slot.phase);
        const rotation = slot.rotation + wave * 0.22 + 0.8 * Math.PI * 2 * p;
        let tilt = 1, width = 1, y = slot.pos.y + 0.012;
        const surface = slot.landed ? null : leafSurfaceBelow(slot.pos, readBlock, leafBlockKind, 0.55);
        if (!slot.landed) {
            const t = surface ? clamp(1 - (slot.pos.y - R - surface.top) / 0.55, 0, 1) : 0;
            tilt = smooth(t);
            width = (1 - 0.35 * (0.5 + 0.5 * Math.sin(p * Math.PI * 4 + slot.phase))) * (1 - tilt) + tilt;
            y = slot.pos.y - (R - 0.012) * tilt;
        }
        spin.setFromAxisAngle(axisZ, rotation);
        face.copy(camera.quaternion).multiply(spin);
        target.copy(flat).multiply(spin);
        mesh.quaternion.copy(face).slerp(target, tilt);
        if (surface) {
            axisX.set(1, 0, 0).applyQuaternion(mesh.quaternion);
            axisY.set(0, 1, 0).applyQuaternion(mesh.quaternion);
            y = Math.max(y, surface.top + 0.012 + LEAF_SIZE * 0.5 * (Math.abs(axisX.y) * width + Math.abs(axisY.y)));
        }
        mesh.position.set(slot.pos.x, y, slot.pos.z);
        mesh.scale.set(LEAF_SIZE * width, LEAF_SIZE, 1);
        mesh.material.opacity = slot.landed ? clamp(1 - Math.max(0, slot.landAge - 3) / 1.2, 0, 1) : clamp(slot.age / 0.4, 0, 1);

        // Cor final = albedo (linear) × luz RGB composta. A luz chega em linear,
        // então o produto é escrito de volta com `SRGBColorSpace`: o
        // `ColorManagement` converte na entrada, e sem isso valores escuros
        // sobem na curva gama e a folha noturna sai lavada — o defeito
        // exato do [[BUG-20261212-iluminacao-folhas-caindo]].
        const i3 = slot.index * 3;
        if (sceneLights) {
            // Caminho do jogo: a luz RGB vem da cena real (céu + tocha + mão),
            // que já carrega o ciclo do dia. Multiplicar por `light` de novo
            // escureceria a folha duas vezes ao entardecer.
            const rgb = leafLightInto(slot, time);
            // Entrada em **linear**: albedo e luz já foram convertidos na
            // origem. Marcar `SRGBColorSpace` aqui faria o `ColorManagement`
            // converter uma segunda vez e escurecer a folha (0,26 -> 0,055 no
            // canal R). O pedido fala em evitar inflação de gama noturna; a
            // conversão dupla é o mesmo erro com o sinal trocado.
            mesh.material.color.setRGB(
                baseColor[i3] * rgb.r,
                baseColor[i3 + 1] * rgb.g,
                baseColor[i3 + 2] * rgb.b,
                THREE.LinearSRGBColorSpace,
            );
        } else {
            // Caminho das prévias (`tools/`) e dos testes de física: sem luz de
            // cena o único sinal é o fator de dia/noite, e o voxel entra pela
            // curva do mesher — sempre com **zero fallback**.
            const day = Number.isFinite(light) ? clamp(light, 0, 1) : 0;
            const cell = readLight ? readLeafCell(slot) : null;
            const shade = cell
                ? day * (PARTICLE_LIGHT_TUNING.skyFloor + PARTICLE_LIGHT_TUNING.skySpan * level01(cell.sky))
                : day;
            mesh.material.color.setRGB(
                baseColor[i3] * shade,
                baseColor[i3 + 1] * shade,
                baseColor[i3 + 2] * shade,
                THREE.LinearSRGBColorSpace,
            );
        }
    }
    function update(dt, { player, camera, wind = 0, quality = 1, light = 1 } = {}) {
        const limit = leafLimit(quality);
        if (!limit) { clear(); return; }
        if (!(dt > 0) || !player || !camera) return;
        dt = Math.min(dt, 0.1); clock += dt;
        // Retratos de luz do quadro: uma chamada por quadro, não por folha.
        sceneLights = typeof getSceneLights === 'function' ? getSceneLights() : null;
        heldRetrato = typeof getHeldLight === 'function' ? getHeldLight() : null;
        const time = typeof getTime === 'function' ? getTime() : clock;
        scan(player, dt);
        for (const tree of trees.values()) if (clock >= tree.next) {
            emit(tree, limit);
            tree.next = clock + leafInterval(wind) * (0.75 + random() * 0.5);
        }
        for (let i = 0; i < slots.length; i++) {
            const slot = slots[i];
            if (!slot.active) continue;
            if (i >= limit || (slot.pos.x - player.x) ** 2 + (slot.pos.z - player.z) ** 2 > 18 ** 2) { hide(slot); continue; }
            advance(slot, dt);
            if (slot.active) render(slot, camera, light, time);
        }
    }
    function clear() {
        for (const slot of slots) hide(slot);
        trees.clear(); centerX = centerY = centerZ = Infinity; scanIndex = 0; scanTimer = 0;
    }
    return { update, clear, get count() { return slots.filter(s => s.active).length; }, get treeCount() { return trees.size; } };
}
