import test from 'node:test';
import assert from 'node:assert/strict';
import { buildChunkMeshBuffers, extractChunkMeshSnapshot } from '../src/world/world-mesher.js';
import { createMesherWorkerHandler } from '../src/world/world-mesher-worker.js';
import {
    cactusPositions, cardinal, faceMean, faceSamples, groundFixture, mean, topSandFaces, torchPosition,
} from '../tools/cactus-ground-lighting-fixture.mjs';

test('piso de areia mantém RGB contínuo e sem quadrados de céu sob cactos perto de uma tocha', () => {
    const chunk = groundFixture();
    const snapshot = extractChunkMeshSnapshot(chunk, () => null);
    const mainThread = buildChunkMeshBuffers(snapshot, {}, false);
    const faces = topSandFaces(mainThread);
    assert.ok(faces.size > 100, 'o fixture contém uma área de areia plana');

    // Cada canto compartilhado por faces superiores deve carregar a mesma luz
    // RGB, intensidade quente e matiz, independentemente de qual quad o emite.
    const shared = new Map();
    for (const face of faces.values()) {
        const samples = faceSamples(mainThread, face);
        for (let corner = 0; corner < 4; corner++) {
            const vertex = face.first + corner, offset = vertex * 3;
            const key = [mainThread.positions[offset], mainThread.positions[offset + 1], mainThread.positions[offset + 2]].join(',');
            const value = [...samples.colors[corner], ...samples.torch[corner], ...samples.hue[corner]];
            const values = shared.get(key) ?? [];
            values.push(value);
            shared.set(key, values);
        }
    }
    let sharedCoordinates = 0;
    for (const [coordinate, values] of shared) {
        if (values.length < 2) continue;
        sharedCoordinates++;
        const first = values[0];
        for (const value of values.slice(1)) {
            for (let channel = 0; channel < first.length; channel++) {
                assert.ok(Math.abs(first[channel] - value[channel]) <= 1e-6,
                    `luz descontínua em ${coordinate}, canal ${channel}: ${first[channel]} != ${value[channel]}`);
            }
        }
    }
    assert.ok(sharedCoordinates > 50, 'o teste comparou muitos cantos entre quads');

    // A face superior da areia não deve herdar um pico de céu de uma única célula
    // instanciada: ela cobre o voxel inteiro, enquanto o cacto ocupa só uma fração.
    for (const cactus of cactusPositions) {
        const under = faces.get(`${cactus.x},${cactus.z}`);
        assert.ok(under, `há uma face SAND sob o cacto (${cactus.x}, ${cactus.z})`);
        const neighbors = cardinal.map(([dx, dz]) => faces.get(`${cactus.x + dx},${cactus.z + dz}`)).filter(Boolean);
        const underSky = faceMean(mainThread, under, color => color[0]);
        const neighborSky = mean(neighbors.map(face => faceMean(mainThread, face, color => color[0])));
        assert.ok(underSky <= neighborSky + 0.05,
            `quadrado pálido sob cacto (${cactus.x}, ${cactus.z}): ${underSky.toFixed(3)} vs vizinhos ${neighborSky.toFixed(3)}`);
        for (const rgb of faceSamples(mainThread, under).colors) {
            assert.ok(rgb[0] < 0.45 && rgb[1] < 0.45 && rgb[2] < 0.45,
                `a luz direta do voxel do cacto não deve lavar a areia: ${rgb}`);
        }
    }

    // A luz artificial da tocha continua a iluminar o piso sob o próprio bloco;
    // a correção de céu acima não pode criar um corte escuro na face de apoio.
    const underTorch = faces.get(`${torchPosition.x},${torchPosition.z}`);
    assert.ok(underTorch, 'há uma face SAND sob a tocha colocada');
    const torchNeighbors = cardinal.map(([dx, dz]) => faces.get(`${torchPosition.x + dx},${torchPosition.z + dz}`)).filter(Boolean);
    const torchUnder = faceMean(mainThread, underTorch, (_color, torch) => torch[0]);
    const torchAround = mean(torchNeighbors.map(face => faceMean(mainThread, face, (_color, torch) => torch[0])));
    assert.ok(torchUnder >= torchAround - 1e-6,
        `a face sob a tocha não pode ficar mais escura (${torchUnder.toFixed(3)} < ${torchAround.toFixed(3)})`);
    assert.ok(torchUnder > 0.8, 'a emissão de nível 14 chega à face sob a tocha');

    // As faces expostas de areia ficam acima do mínimo de luz ambiente mesmo em
    // céu baixo; nenhuma amostra vira preto por uma célula decorativa adjacente.
    for (const face of faces.values()) {
        for (const rgb of faceSamples(mainThread, face).colors) {
            assert.ok(rgb.every(channel => Number.isFinite(channel) && channel > 0.20),
                `vértice aberto perto do preto em (${face.x}, ${face.z}): ${rgb}`);
        }
    }

    let workerReply = null;
    const worker = createMesherWorkerHandler((message, transfers) => {
        workerReply = structuredClone(message, { transfer: transfers });
    });
    worker({
        data: {
            jobId: 1,
            meshVersion: snapshot.meshVersion ?? snapshot.revision,
            snapshot: structuredClone(snapshot),
        },
    });
    assert.ok(workerReply?.result, 'o worker devolveu a malha do fixture');
    assert.deepEqual(workerReply.result, mainThread, 'worker e thread mantêm buffers RGB, AO e índices idênticos');
});
