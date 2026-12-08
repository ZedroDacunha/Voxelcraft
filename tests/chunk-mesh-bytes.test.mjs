import test from 'node:test';
import assert from 'node:assert/strict';
import { meshBytes } from './helpers/chunk-mesh-fixture.mjs';

for (const seed of [42, 137]) {
    test(`malha da semente ${seed}: geometria e iluminação determinísticas com cavernas`, () => {
        const inspectGeometry = geometry => {
            const color = geometry.attributes.color, artificial = geometry.attributes.torchInfluence;
            assert.equal(color.count, artificial.count);
            for (let i = 0; i < color.count; i++) {
                assert.equal(color.getX(i), color.getY(i));
                assert.equal(color.getY(i), color.getZ(i));
                assert.ok(color.getX(i) >= 0 && color.getX(i) <= 1.000001);
                assert.ok(artificial.getX(i) >= 0 && artificial.getX(i) <= 1.000001);
            }
        };
        const actual = meshBytes(seed, { inspectGeometry });
        assert.ok(actual.length > 0, 'a malha contém geometria');
        assert.ok(actual.equals(meshBytes(seed, { inspectGeometry })),
            'mesma seed produz exatamente os mesmos bytes em execuções consecutivas');
    });
}
