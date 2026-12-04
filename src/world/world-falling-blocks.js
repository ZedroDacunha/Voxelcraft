// Física de blocos com gravidade: o cascalho (`GRAVEL`) perde o apoio quando o
// voxel imediatamente abaixo fica não sólido (ar ou água) e cai em tempo real
// até encontrar um suporte, solidificando-se no grid ou se transformando em
// item dropado quando não há onde encaixar.
//
// O módulo é puro e desacoplado: recebe o `THREE`, as tabelas de catálogo e
// funções de fábrica por parâmetro e opera apenas através dos métodos do
// `world` (`getBlock`, `setBlock`, `scene`). Não toca no estado do jogo e não
// cria dependência circular com `game.js` — o game.js desempenha o THREE, a
// geometria, o material e os callbacks de som/item/empurrão.

/** Teto de blocos caindo simultaneamente: protege o FPS em grandes escavações. */
export const MAX_FALLING_BLOCKS = 96;

/** Aceleração gravitacional (blocos/s²). A mesma do jogador, para consistência. */
export const FALLING_BLOCK_GRAVITY = 30;

/** Velocidade terminal (negativa = para baixo). Evita que a queda fique irreal. */
export const TERMINAL_VELOCITY = -24;

/** Intervalo do tick de suporte: evita que uma torre inteira caia no mesmo frame. */
export const GRAVITY_TICK_MS = 60;

/** Quantos blocos iniciam queda por tick (a reação em cadeia é escalonada). */
export const GRAVITY_STARTS_PER_TICK = 2;

/**
 * Cria o sistema de blocos cadentes. `deps` entra por parâmetro para manter o
 * módulo testável em Node sem DOM: `THREE` e `buildCubeGeo` podem ser nulos
 * (a lógica de física continua a mesma, só sem o mesh visível).
 *
 * @param {object} deps
 * @param {object} deps.BLOCKS         Tabela de blocos.
 * @param {object} deps.ID             Identificação dos tipos (precisa de GRAVEL).
 * @param {number} deps.WORLD_HEIGHT   Altura máxima do mundo.
 * @param {object|null} deps.THREE     THREE (opcional; nulo em testes sem DOM).
 * @param {Function|null} deps.buildCubeGeo  Fábrica da geometria do bloco.
 * @param {object|null} deps.material  Material compartilhado (do jogo).
 * @param {Function} [deps.playSound]  Toca um som por nome.
 * @param {Function} [deps.spawnDrop]  Cria um item dropado em (x, y, z).
 * @param {Function} [deps.onLanded]   Chamado ao solidificar: empurra entidades.
 * @param {Function} [deps.now]        Relógio (padrão `performance.now`).
 */
export function createFallingBlocksSystem(deps) {
    const {
        BLOCKS, ID, WORLD_HEIGHT,
        THREE = null, buildCubeGeo = null, material = null,
        playSound = () => {}, spawnDrop = () => {}, onLanded = () => {},
        now = () => performance.now(),
    } = deps;

    // Células marcadas para verificação de gravidade (reação em cadeia escalonada).
    const queue = [];
    const queued = new Set();
    // Blocos em queda: { x, z, cellY, center, vy, mesh }.
    const falling = [];
    let geometry = null;
    let nextGravityStepAt = 0;

    /** Geometria compartilhada entre todos os blocos cadentes (zero vazamento). */
    function geometryFor() {
        if (!THREE || !buildCubeGeo) return null;
        if (!geometry) geometry = buildCubeGeo(BLOCKS[ID.GRAVEL].tiles, 1);
        return geometry;
    }

    /**
     * Células que o cascalho **atravessa** enquanto cai: ar e água
     * (substituíveis). Qualquer outro bloco é uma barreira.
     */
    function canFallThrough(type) {
        if (type === 0) return true;
        return BLOCKS[type]?.render === 'liquid';
    }

    /**
     * Um voxel é **suporte sólido válido** (sobre ele o cascalho se solidifica)
     * quando é cheio e não líquido. Não-cheios (folhagem, etc.) ocupam espaço
     * (barreira) mas não são suporte: o cascalho não encaixa sobre eles.
     */
    function isSolidSupport(type) {
        if (type === 0) return false;
        const b = BLOCKS[type];
        return b ? (b.render !== 'liquid' && b.solid !== false) : false;
    }

    /** Um GRAVEL tem apoio quando a célula abaixo é suporte sólido. */
    function isSupported(world, x, y, z) {
        if (y <= 0) return false;
        return isSolidSupport(world.getBlock(x, y - 1, z));
    }

    function enqueue(x, y, z) {
        const key = `${x},${y},${z}`;
        if (queued.has(key)) return;
        queued.add(key);
        queue.push({ x, y, z, key });
    }

    /**
     * Verifica a coluna de cascalho a partir de (x, y, z) e acima: cada célula
     * GRAVEL sem apoio entra na fila, e a verificação só para no primeiro
     * GRAVEL apoiado ou no fim da coluna. A verificação real (início da queda)
     * acontece no tick, escalonada.
     */
    function scheduleGravityCheck(world, x, y, z) {
        let cy = y;
        while (cy < WORLD_HEIGHT) {
            const type = world.getBlock(x, cy, z);
            if (type !== ID.GRAVEL) break;
            if (isSupported(world, x, cy, z)) break;
            enqueue(x, cy, z);
            cy++;
        }
    }

    /** Remove o voxel estático e cria a entidade cadente na coluna (x, z). */
    function startFall(world, x, y, z) {
        if (falling.length >= MAX_FALLING_BLOCKS) return false;
        if (!world.setBlock(x, y, z, 0)) return false;
        const geo = geometryFor();
        const mesh = geo && THREE ? new THREE.Mesh(geo, material) : null;
        if (mesh) {
            mesh.position.set(x + 0.5, y + 0.5, z + 0.5);
            world.scene?.add(mesh);
        }
        falling.push({ x, z, cellY: y, center: y + 0.5, vy: 0, mesh });
        // A célula acima perdeu o apoio: reage em cadeia (no tick seguinte).
        scheduleGravityCheck(world, x, y + 1, z);
        return true;
    }

    /**
     * Encaixa o bloco no grid na célula de destino, ou dropa o item. Só
     * solidifica quando a célula é livre **e** o voxel abaixo é suporte
     * sólido — sobre não-cheio (barreira, não suporte) vira item.
     */
    function land(world, block) {
        const target = world.getBlock(block.x, block.cellY, block.z);
        const below = block.cellY > 0 ? world.getBlock(block.x, block.cellY - 1, block.z) : 0;
        if (canFallThrough(target) && isSolidSupport(below)) {
            world.setBlock(block.x, block.cellY, block.z, ID.GRAVEL);
            playSound('place-gravel');
            onLanded(world, block.x, block.cellY, block.z);
        } else {
            // Célula ocupada ou suporte não sólido: não sobrescreve; vira item.
            spawnDrop(block.x, block.cellY, block.z);
        }
        if (block.mesh && world.scene) world.scene.remove(block.mesh);
        block.mesh = null;
    }

    /** Acha a barreira mais alta abaixo de `fromY` (ou -1 se não há). */
    function findSupportBelow(world, x, fromY, z) {
        for (let y = fromY - 1; y >= 0; y--) {
            const type = world.getBlock(x, y, z);
            if (!canFallThrough(type)) return y;
        }
        return -1;
    }

    /**
     * Célula do bloco caindo **mais próximo abaixo** de `b` na mesma coluna,
     * ou -1 se não há. O bloco não pode ultrapassar o que está abaixo dele,
     * senão dois cascalhos da mesma torre tentarem ocupar a mesma célula.
     */
    function cellBelow(b) {
        let best = -1;
        for (const o of falling) {
            if (o === b || o.cellY >= b.cellY) continue;
            if (o.x === b.x && o.z === b.z && o.cellY > best) best = o.cellY;
        }
        return best;
    }

    /**
     * Avança a simulação: inicia as quedas da fila (tick escalonado) e aplica
     * a física aos blocos caindo.
     *
     * @param {object} world  World do jogo (getBlock/setBlock/scene).
     * @param {number} dt     Delta-tempo em segundos.
     */
    function update(world, dt) {
        const t = now();
        // 1. Reação em cadeia: inicia (escalonadamente) os blocos sem apoio.
        if (t >= nextGravityStepAt) {
            nextGravityStepAt = t + GRAVITY_TICK_MS;
            for (let i = 0; i < GRAVITY_STARTS_PER_TICK && queue.length; i++) {
                const cell = queue.pop();
                queued.delete(cell.key);
                if (world.getBlock(cell.x, cell.y, cell.z) !== ID.GRAVEL) continue;
                if (isSupported(world, cell.x, cell.y, cell.z)) continue;
                startFall(world, cell.x, cell.y, cell.z);
            }
        }

        // 2. Física dos blocos cadentes.
        for (let i = falling.length - 1; i >= 0; i--) {
            const b = falling[i];
            b.vy = Math.max(TERMINAL_VELOCITY, b.vy - FALLING_BLOCK_GRAVITY * dt);
            b.center += b.vy * dt;

            // Quando o centro cruza a fronteira inferior da célula atual, o
            // bloco desce para a célula abaixo (se for atravessável) ou pousa
            // (se for uma barreira: suporte sólido ou não-cheio).
            let guard = 0;
            while (b.center < b.cellY && guard++ < WORLD_HEIGHT) {
                const belowY = b.cellY - 1;
                if (belowY < 0) {
                    // Caiu abaixo do chão do mundo: vira item, não desaparece.
                    spawnDrop(b.x, 0, b.z);
                    if (b.mesh && world.scene) world.scene.remove(b.mesh);
                    falling.splice(i, 1);
                    break;
                }
                if (canFallThrough(world.getBlock(b.x, belowY, b.z))) {
                    // Não ultrapassar outro bloco caindo abaixo na mesma coluna:
                    // fica suspenso e desce quando o de baixo pousar.
                    const below = cellBelow(b);
                    if (below !== -1 && belowY <= below) break;
                    b.cellY = belowY;
                    continue;
                }
                // Barreira: pousa na célula atual (acima da barreira).
                b.center = b.cellY + 0.5;
                land(world, b);
                falling.splice(i, 1);
                break;
            }
            if (i < falling.length && falling[i] === b && b.mesh && THREE) {
                b.mesh.position.y = b.center;
            }
        }
    }

    /**
     * Assenta todos os blocos ainda caindo antes de serializar o save, para
     * nenhum cascalho se perder entre o início e o fim da queda.
     */
    function settleForSave(world) {
        for (let i = falling.length - 1; i >= 0; i--) {
            const b = falling[i];
            const barrierY = findSupportBelow(world, b.x, b.cellY, b.z);
            if (barrierY < 0) {
                spawnDrop(b.x, 0, b.z);
                if (b.mesh && world.scene) world.scene.remove(b.mesh);
                falling.splice(i, 1);
                continue;
            }
            b.cellY = barrierY + 1;
            b.center = b.cellY + 0.5;
            land(world, b);
            falling.splice(i, 1);
        }
    }

    /** Limpa os recursos exclusivos do sistema (geometria) e remove os meshes. */
    function dispose(world) {
        for (const b of falling) {
            if (b.mesh && world?.scene) world.scene.remove(b.mesh);
        }
        falling.length = 0;
        queue.length = 0;
        queued.clear();
        if (geometry && THREE) geometry.dispose();
        geometry = null;
    }

    return {
        scheduleGravityCheck,
        update,
        settleForSave,
        dispose,
        get activeCount() { return falling.length; },
        get pendingCount() { return queue.length; },
        // Explícitos para testes.
        canFallThrough,
        isSolidSupport,
        isSupported,
        findSupportBelow,
        _falling: falling,
    };
}
