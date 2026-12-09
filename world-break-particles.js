import { atlasUV, BLOCKS, ID, TILE_PX } from './world-catalog.js';
import { createTilePixelSource } from './src/textures/block-textures.js';
import { DEFAULT_BLOCK_FACING, tileForBlockFace } from './world-block-orientation.js';
import { crackShadeInto } from './src/world/world-block-crack.js';

/**
 * Números de projeto das lascas de batida. Tudo o que os testes conferem vem
 * daqui — nada decorado do outro lado.
 *
 * São miúdas e curtas de propósito: a leitura é tátil ("a picareta mordeu"),
 * sem tampar a mira nem o decalque da rachadura que cresce na mesma face.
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
    lightSteps: 6,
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

export function chipPaletteFor(type, faceKind = 'side') {
    const key = `${type}|${faceKind}`;
    const cached = chipPalettes.get(key);
    if (cached) return cached;
    const block = BLOCKS[type];
    const tiles = block?.tiles;
    let palette = null;
    if (tiles) {
        const direction = faceKind === 'top' ? [0, 1, 0] : faceKind === 'bottom' ? [0, -1, 0] : [1, 0, 0];
        const tile = tileForBlockFace(tiles, faceKind, direction, DEFAULT_BLOCK_FACING);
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
}) {
    const particles = [];
    const geometry = new THREE.BoxGeometry(0.1, 0.1, 0.1);
    const materials = new Map();
    let gravelGeometry;

    // Um material por bloco (quebrar) ou por cor (golpe num bicho): o golpe não
    // tem tipo de bloco, tem cor — a lã da ovelha, o pó do Mofim.
    function materialFor(blockType, color) {
        const key = color == null ? `b${blockType}` : `c${color}`;
        if (!materials.has(key)) {
            materials.set(key, color == null
                ? new THREE.MeshLambertMaterial({ color: getBlockColor(blockType) })
                : new THREE.MeshBasicMaterial({ color }));
        }
        return materials.get(key);
    }

    /**
     * Solta um punhado de lascas.
     *
     * `blockType` é o caminho da quebra de bloco (a cor vem do catálogo). Para
     * o golpe num bicho, passe `color` — e, se quiser um estouro mais junto que
     * o de um bloco, `count`, `spread` e `speed` (0..1 na prática).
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
        const material = terrain ?? materialFor(blockType, color);
        const total = Math.max(0, Math.min(Math.round(count), maxParticles - particles.length));
        for (let i = 0; i < total; i++) {
            const mesh = new THREE.Mesh(fragment, material);
            const isBlock = blockType != null;
            const velocity = new THREE.Vector3(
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
            scene.add(mesh);
            particles.push({
                mesh, velocity, isBlock, scale,
                spin: isBlock ? (Math.random() - 0.5) * 10 : 0,
                canBounce: remnant,
                life: (remnant ? 2.8 : 0.6) + Math.random() * 0.4,
            });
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
     * - a cor vem da paleta do tile da face atingida, multiplicada pela luz do
     *   voxel vizinho (`light` = `{ sky, block }` normalizados), então lasca em
     *   caverna escura é sombra e lasca sob tocha é quente;
     * - mesmo pool, mesma geometria e materiais em cache por
     *   (bloco, face, cor da paleta, luz quantizada): nada de material novo por
     *   lasca, nada de Vector3/Matrix4 no laço de render.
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
        const faceKind = ny > 0.5 ? 'top' : ny < -0.5 ? 'bottom' : 'side';
        const palette = chipPaletteFor(type, faceKind);
        const [skyQ, blockQ] = quantizeLight(light);
        const faceLength = Math.max(1e-6, Math.hypot(nx, ny, nz));
        const fx = nx / faceLength, fy = ny / faceLength, fz = nz / faceLength;
        for (let i = 0; i < total; i++) {
            const colorIndex = (Math.random() * palette.length) | 0;
            const material = chipMaterial(type, faceKind, colorIndex, skyQ, blockQ);
            const mesh = new THREE.Mesh(geometry, material);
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
            const velocity = new THREE.Vector3(
                fx * speed + (Math.random() - 0.5) * tuning.coneSpread * speed,
                fy * speed + (Math.random() - 0.5) * tuning.coneSpread * speed + tuning.lift,
                fz * speed + (Math.random() - 0.5) * tuning.coneSpread * speed,
            );
            const scale = tuning.scaleMin + Math.random() * (tuning.scaleMax - tuning.scaleMin);
            mesh.scale.setScalar(scale);
            mesh.rotation.y = Math.random() * Math.PI;
            scene.add(mesh);
            particles.push({
                mesh, velocity, isBlock: true, scale,
                spin: (Math.random() - 0.5) * 12,
                canBounce: false,
                life: tuning.lifeMin + Math.random() * (tuning.lifeMax - tuning.lifeMin),
            });
        }
        return total;
    }

    function quantizeLight(light) {
        const steps = HIT_CHIP_TUNING.lightSteps;
        if (!light) return [steps, 0];
        return [
            Math.round(Math.max(0, Math.min(1, light.sky)) * steps),
            Math.round(Math.max(0, Math.min(1, light.block)) * steps),
        ];
    }

    const chipMaterials = new Map();
    const chipShadeScratch = { r: 1, g: 1, b: 1 };
    function chipMaterial(type, faceKind, colorIndex, skyQ, blockQ) {
        const key = `${type}|${faceKind}|${colorIndex}|${skyQ}|${blockQ}`;
        const cached = chipMaterials.get(key);
        if (cached) return cached;
        const palette = chipPaletteFor(type, faceKind);
        const base = palette[Math.min(colorIndex, palette.length - 1)];
        crackShadeInto(skyQ / HIT_CHIP_TUNING.lightSteps, blockQ / HIT_CHIP_TUNING.lightSteps, chipShadeScratch);
        // `setRGB` cru, como nos blocos em queda: a paleta do tile já é sRGB de
        // arte e o shade entra por cima, sem conversão dupla de color space.
        const material = new THREE.MeshBasicMaterial();
        material.color.setRGB(
            Math.min(1, (base[0] / 255) * chipShadeScratch.r),
            Math.min(1, (base[1] / 255) * chipShadeScratch.g),
            Math.min(1, (base[2] / 255) * chipShadeScratch.b),
        );
        chipMaterials.set(key, material);
        return material;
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

    function update(dt) {
        const scene = getScene();
        for (let i = particles.length - 1; i >= 0; i--) {
            const particle = particles[i];
            particle.life -= dt;
            if (particle.life <= 0) {
                scene?.remove(particle.mesh);
                particles.splice(i, 1);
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
        }
    }

    function clear() {
        const scene = getScene();
        for (const particle of particles) scene?.remove(particle.mesh);
        particles.length = 0;
    }

    return {
        spawn, spawnHitChips, update, clear,
        warmupMaterials: () => [materialFor(ID.STONE, null), materialFor(null, 0xffffff)],
        get count() { return particles.length; },
        get chipMaterialCount() { return chipMaterials.size; },
    };
}
