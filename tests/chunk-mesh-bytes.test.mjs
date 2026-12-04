import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { meshBytes } from './helpers/chunk-mesh-fixture.mjs';

for (const seed of [42, 137]) {
    test(`a malha de terreno da semente ${seed} coincide byte a byte com a referência`, () => {
        const actual = meshBytes(seed);
        if (seed === 137) {
            // A origem da areia agora é ar, não voxel oculto; muda também as faces vizinhas.
            const digest = createHash('sha256').update(actual).digest('hex');
            assert.equal(digest, 'd869e2054c3715a5d0abbdcc6c9c6655413b8f4e4e1692470a680e1b5c6b8e9e');
            return;
        }
        const golden = gunzipSync(readFileSync(new URL(`./fixtures/mesh-${seed}.bin.gz`, import.meta.url)));
        assert.equal(actual.length, golden.length);
        assert.ok(actual.equals(golden), 'diferença nos atributos, índices ou grupos');
    });
}
