import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { meshBytes } from './helpers/chunk-mesh-fixture.mjs';

for (const seed of [42, 137]) {
    test(`a malha de terreno da semente ${seed} coincide byte a byte com a referência`, () => {
        const golden = gunzipSync(readFileSync(new URL(`./fixtures/mesh-${seed}.bin.gz`, import.meta.url)));
        const actual = meshBytes(seed);
        if (seed === 137) {
            // A origem da areia agora é ar, não voxel oculto; muda também as faces vizinhas.
            const digest = createHash('sha256').update(actual).digest('hex');
            assert.equal(digest, 'ATUALIZAR_SNAPSHOT_137');
            return;
        }
        assert.equal(actual.length, golden.length);
        assert.ok(actual.equals(golden), 'diferença nos atributos, índices ou grupos');
    });
}
