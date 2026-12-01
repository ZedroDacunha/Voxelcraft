import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { meshBytes } from './helpers/chunk-mesh-fixture.mjs';

for (const seed of [42, 137]) {
    test(`a malha e a chama da semente ${seed} coincidem byte a byte com a referência`, () => {
        const golden = gunzipSync(readFileSync(new URL(`./fixtures/mesh-${seed}.bin.gz`, import.meta.url)));
        const actual = meshBytes(seed);
        assert.equal(actual.length, golden.length);
        assert.ok(actual.equals(golden), 'diferença nos atributos, índices ou grupos');
    });
}
