import test from 'node:test';
import assert from 'node:assert/strict';
import { BLOCKS, ID } from '../world-catalog.js';
import { CHUNK_SIZE } from '../world-save-settings.js';
import { blockLightSource } from '../world-light-spectrum.js';
import { propagateBlockLightSpectrum } from '../world-light-region.js';

const HEIGHT = 24;
const PLANE = CHUNK_SIZE * CHUNK_SIZE;
const VOLUME = PLANE * HEIGHT;
const cell = (x, y, z) => x + z * CHUNK_SIZE + y * PLANE;

function fixture(sourceX, y, sourceZ, mushroom, torch = null) {
    const sourceCX = Math.floor(sourceX / CHUNK_SIZE);
    const sourceCZ = Math.floor(sourceZ / CHUNK_SIZE);
    const region = [];
    // Deliberately mirror production's collectChunkRegion traversal (X outer,
    // Z inner); the former kernel incorrectly treated it as Z outer, X inner.
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
        const cx = sourceCX + dx, cz = sourceCZ + dz;
        region.push({
            cx, cz,
            data: new Uint8Array(VOLUME),
            blockLight: new Uint8Array(VOLUME),
            blockLightColor: new Uint8Array(VOLUME * 3),
        });
    }
    const atWorld = (x, yy, z) => {
        const cx = Math.floor(x / CHUNK_SIZE), cz = Math.floor(z / CHUNK_SIZE);
        const chunk = region.find(part => part.cx === cx && part.cz === cz);
        if (!chunk || yy < 0 || yy >= HEIGHT) return null;
        const lx = x - cx * CHUNK_SIZE, lz = z - cz * CHUNK_SIZE;
        return { chunk, index: cell(lx, yy, lz) };
    };
    const mushroomCell = atWorld(sourceX, y, sourceZ);
    mushroomCell.chunk.data[mushroomCell.index] = mushroom;
    const emitters = [[sourceX, y, sourceZ, BLOCKS[mushroom].light]];
    if (torch) {
        const torchCell = atWorld(torch.x, torch.y ?? y, torch.z);
        torchCell.chunk.data[torchCell.index] = ID.TORCH;
        emitters.push([torch.x, torch.y ?? y, torch.z, BLOCKS[ID.TORCH].light]);
    }
    for (let cz = sourceCZ - 1; cz <= sourceCZ + 1; cz++) {
        for (let cx = sourceCX - 1; cx <= sourceCX + 1; cx++) {
            const chunk = region.find(part => part.cx === cx && part.cz === cz);
            for (let yy = 0; yy < HEIGHT; yy++) for (let lz = 0; lz < CHUNK_SIZE; lz++) for (let lx = 0; lx < CHUNK_SIZE; lx++) {
                const wx = cx * CHUNK_SIZE + lx, wz = cz * CHUNK_SIZE + lz;
                let level = 0;
                for (const [sx, sy, sz, power] of emitters) {
                    level = Math.max(level, power - Math.abs(wx - sx) - Math.abs(yy - sy) - Math.abs(wz - sz));
                }
                chunk.blockLight[cell(lx, yy, lz)] = Math.max(0, level);
            }
        }
    }
    const read = (x, yy, z) => {
        const found = atWorld(x, yy, z);
        return found ? { chunk: found.chunk, index: found.index } : null;
    };
    const sourcesOf = chunk => {
        const sources = [];
        for (let i = 0; i < chunk.data.length; i++) if (BLOCKS[chunk.data[i]]?.light > 0) sources.push(i);
        return sources;
    };
    const scratch = {};
    const propagate = () => propagateBlockLightSpectrum(region, region.map(c => c.blockLightColor), {
        chunkSize: CHUNK_SIZE,
        blocks: BLOCKS,
        leavesId: ID.LEAVES,
        emission: type => blockLightSource(type),
        sourcesOf,
        scratch,
    });
    const spectrumAt = (x, yy, z) => {
        const found = read(x, yy, z);
        if (!found) return [0, 0, 0];
        const offset = found.index * 3;
        return [found.chunk.blockLightColor[offset], found.chunk.blockLightColor[offset + 1], found.chunk.blockLightColor[offset + 2]];
    };
    return { region, atWorld, propagate, spectrumAt, mushroomCell, read };
}

const positions = [
    [0, 12, 0], [15, 12, 8], [16, 12, 8], [8, 12, 15], [8, 12, 16],
    [15, 12, 15], [16, 12, 16], [-1, 12, -1], [-16, 12, -16],
    [31, 6, 15], [16, 19, 31],
];

test('cogumelos azuis/vermelhos conservam espectro ao atravessar bordas e cantos de chunk', () => {
    for (const [type, dominant] of [[ID.BLUE_GLOW_MUSHROOM, 2], [ID.RED_GLOW_MUSHROOM, 0]]) {
        for (const [x, y, z] of positions) {
            const world = fixture(x, y, z, type);
            assert.ok(world.propagate() > 0, `sem fontes coloridas em ${x},${y},${z}`);
            for (const [dx, dz] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]]) {
                const color = world.spectrumAt(x + dx, y, z + dz);
                assert.ok(color[dominant] > color[(dominant + 1) % 3], `${type} perdeu matiz em (${x + dx},${y},${z + dz}): ${color}`);
                assert.ok(color[dominant] > 0, `${type} sofreu corte de alcance em (${x + dx},${y},${z + dz})`);
            }
        }
    }
});

test('cogumelo e tocha coexistem sem a tocha contaminar a cor e com luz local adjacente', () => {
    for (const [type, dominant] of [[ID.BLUE_GLOW_MUSHROOM, 2], [ID.RED_GLOW_MUSHROOM, 0]]) {
        for (const [x, y, z] of [[15, 12, 15], [16, 12, 0], [-1, 12, 16]]) {
            const world = fixture(x, y, z, type, { x: x + 2, z });
            world.propagate();
            const adjacent = world.spectrumAt(x + 1, y, z);
            assert.ok(adjacent[dominant] > adjacent[(dominant + 1) % 3], `tocha lavou ${type}: ${adjacent}`);
            assert.ok(adjacent[dominant] > 0 && adjacent[dominant] < 254, `luz ambiente não ficou localizada: ${adjacent}`);
            const acrossBoundary = world.spectrumAt(x + (x % CHUNK_SIZE === CHUNK_SIZE - 1 ? 1 : -1), y, z);
            assert.ok(acrossBoundary[dominant] > 0, `corte abrupto na borda (${x},${z})`);
        }
    }
});

test('quebrar e recolocar na mesma coordenada limpa o espectro antigo e semeia a cor nova', () => {
    for (const [x, y, z] of positions) {
        const world = fixture(x, y, z, ID.BLUE_GLOW_MUSHROOM);
        world.propagate();
        const sampleBefore = world.spectrumAt(x + 1, y, z);
        assert.ok(sampleBefore[2] > sampleBefore[0]);
        world.mushroomCell.chunk.data[world.mushroomCell.index] = 0;
        // A chamada seguinte usa o mesmo scratch e os mesmos buffers de chunk.
        world.propagate();
        assert.deepEqual(world.spectrumAt(x + 1, y, z), [0, 0, 0], 'a cor antiga ficou fantasma após quebrar');
        world.mushroomCell.chunk.data[world.mushroomCell.index] = ID.RED_GLOW_MUSHROOM;
        world.propagate();
        const replaced = world.spectrumAt(x + 1, y, z);
        assert.ok(replaced[0] > replaced[2], `recolocação não atualizou para vermelho: ${replaced}`);
    }
});

test('não cria nem consome PointLights ambientais: o cenário usa o voxel RGB existente', async () => {
    const { HELD_LIGHTS } = await import('../world-point-lights.js');
    assert.equal(HELD_LIGHTS.size, 4, 'não altere o pool/luz da mão para iluminar cogumelos colocados');
    assert.ok(blockLightSource(ID.RED_GLOW_MUSHROOM).spectrum);
    assert.ok(blockLightSource(ID.BLUE_GLOW_MUSHROOM).spectrum);
    assert.notDeepEqual(blockLightSource(ID.RED_GLOW_MUSHROOM).rgb, blockLightSource(ID.BLUE_GLOW_MUSHROOM).rgb);
});
