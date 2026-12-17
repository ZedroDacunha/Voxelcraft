import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { ID } from '../world-catalog.js';
import {
    SMOKE_ACTIVE_FRAME_COUNT,
    SMOKE_FRAME_COUNT,
    SMOKE_FRAMES,
    SMOKE_GRID_COLS,
    SMOKE_GRID_ROWS,
    SMOKE_PALETTE,
    SMOKE_TILE_PX,
    createSmokeFrameTextures,
    decodeSmokeFrameRGBA,
} from '../world-smoke-textures.js';
import { FurnaceSmokeSystem, computeSmokeFrameIndex } from '../world-furnace-effects.js';

function countOpaque(rgba) {
    let count = 0;
    for (let i = 3; i < rgba.length; i += 4) if (rgba[i] > 0) count++;
    return count;
}

test('folha de fumaça tem grade 4×4 completa de quadros 32×32 com paleta válida', () => {
    assert.equal(SMOKE_TILE_PX, 32);
    assert.equal(SMOKE_GRID_COLS * SMOKE_GRID_ROWS, SMOKE_FRAME_COUNT);
    assert.equal(SMOKE_FRAMES.length, SMOKE_FRAME_COUNT);
    assert.equal(SMOKE_ACTIVE_FRAME_COUNT, 15);

    for (let f = 0; f < SMOKE_FRAME_COUNT; f++) {
        assert.equal(SMOKE_FRAMES[f].length, SMOKE_TILE_PX);
        for (const row of SMOKE_FRAMES[f]) {
            assert.equal(row.length, SMOKE_TILE_PX);
            for (const ch of row) {
                assert.ok(ch in SMOKE_PALETTE, `caractere inválido '${ch}' no quadro ${f}`);
            }
        }
    }

    const counts = Array.from({ length: SMOKE_FRAME_COUNT }, (_, f) => countOpaque(decodeSmokeFrameRGBA(f)));
    for (let f = 0; f < SMOKE_ACTIVE_FRAME_COUNT; f++) {
        assert.ok(counts[f] > 0, `quadro ${f} deveria conter fumaça`);
    }
    assert.equal(counts[15], 0, 'quadro 15 deveria estar vazio');
    const peakFrame = counts.indexOf(Math.max(...counts));
    assert.equal(peakFrame, 5, 'pico de volume da nuvem fica no quadro 5');
});

test('decodeSmokeFrameRGBA remove fundo escuro e mantém coroa clara no topo', () => {
    const f0 = decodeSmokeFrameRGBA(0);
    assert.equal(f0.length, SMOKE_TILE_PX * SMOKE_TILE_PX * 4);
    assert.equal(f0[3], 0, 'canto superior esquerdo deve ser transparente');

    const f5 = decodeSmokeFrameRGBA(5);
    assert.equal(f5[3], 0, 'fundo do quadro 5 deve ser transparente');
    let creamPixels = 0;
    let wispPixels = 0;
    for (let i = 0; i < f5.length; i += 4) {
        if (f5[i + 3] === 0) continue;
        if (f5[i] >= 230 && f5[i + 1] >= 215) creamPixels++;
        if (f5[i + 3] > 0 && f5[i + 3] < 160) wispPixels++;
    }
    assert.ok(creamPixels > 20, 'deve preservar destaques creme do topo da fumaça');
    assert.ok(wispPixels > 10, 'deve ter fiapos translúcidos suaves');
});

test('createSmokeFrameTextures gera DataTextures 32×32 com NearestFilter e flipY', () => {
    const textures = createSmokeFrameTextures(THREE);
    assert.equal(textures.length, SMOKE_FRAME_COUNT);
    for (const tex of textures) {
        assert.ok(tex.isDataTexture);
        assert.equal(tex.image.width, SMOKE_TILE_PX);
        assert.equal(tex.image.height, SMOKE_TILE_PX);
        assert.equal(tex.magFilter, THREE.NearestFilter);
        assert.equal(tex.minFilter, THREE.NearestFilter);
        assert.equal(tex.generateMipmaps, false);
        assert.equal(tex.colorSpace, THREE.SRGBColorSpace);
        assert.equal(tex.flipY, true);
        tex.dispose();
    }
});

test('computeSmokeFrameIndex mapeia progresso 0..1 nos 15 quadros visíveis', () => {
    assert.equal(computeSmokeFrameIndex(-0.2), 0);
    assert.equal(computeSmokeFrameIndex(0), 0);
    assert.equal(computeSmokeFrameIndex(0.35), 5);
    assert.equal(computeSmokeFrameIndex(0.99), 14);
    assert.equal(computeSmokeFrameIndex(1.2), 14);
});

test('FurnaceSmokeSystem anima sprites quadro a quadro, respeita limite e limpa ao desligar', () => {
    const scene = new THREE.Scene();
    const system = new FurnaceSmokeSystem(THREE, scene);
    const furnaces = new Map([['0,5,0', { burn: 10 }]]);
    const world = { getBlock: (_x, y, _z) => (y === 5 ? ID.FURNACE : 0) };
    const near = { x: 0.5, y: 5, z: 2.5 };

    system.update(0.016, furnaces, world, near);
    assert.equal(system.particles.length, 1);
    const p = system.particles[0];
    assert.ok(p.mesh.isSprite, 'partícula deve ser Sprite, não cubo BoxGeometry');
    assert.equal(p.frameIndex, 0);
    assert.equal(p.material.map, system.textures[0]);
    assert.equal(p.mesh.center.x, 0.5);
    assert.ok(p.mesh.center.y < 0.2, 'âncora próxima da base do sprite');

    const startY = p.mesh.position.y;
    const seen = new Set([0]);
    let disposed = false;
    const origDispose = p.material.dispose.bind(p.material);
    p.material.dispose = () => { disposed = true; origDispose(); };

    // Drena com mapa vazio (equivalente a GAME_SETTINGS.particles === 'off').
    const empty = new Map();
    for (let step = 0; step < 30 && system.particles.length > 0; step++) {
        system.update(0.1, empty, world, near);
        if (system.particles[0] === p) {
            seen.add(p.frameIndex);
            assert.equal(p.material.map, system.textures[p.frameIndex]);
            assert.ok(p.mesh.position.y > startY);
        }
    }
    assert.ok(seen.has(5) && seen.has(14), `quadros esperados não atingidos: ${[...seen]}`);
    assert.equal(system.particles.length, 0);
    assert.equal(scene.children.length, 0);
    assert.ok(disposed, 'material da partícula deve ser descartado ao morrer');

    // Respeita limite maxParticles e não consulta mundo fora do raio.
    for (let i = 0; i < 60; i++) system.spawn(0, 5, 0);
    assert.equal(system.particles.length, system.maxParticles);

    let reads = 0;
    const countedWorld = { getBlock: () => { reads++; return ID.FURNACE; } };
    system.update(0.1, furnaces, countedWorld, { x: 100, y: 5, z: 0 });
    assert.equal(reads, 0, 'forno longe não deve consultar world.getBlock');

    system.dispose();
    assert.equal(system.particles.length, 0);
    assert.equal(scene.children.length, 0);
});
