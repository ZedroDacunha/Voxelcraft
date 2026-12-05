import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import { meshBytes } from './helpers/chunk-mesh-fixture.mjs';

// A iluminação foi intencionalmente alterada. Conserva a referência histórica
// de posições, normais, UV, índices, grupos e máscara de fornalha sem comparar
// os dois canais de luz antigos com os canais separados atuais.
function withoutLighting(bytes) {
    let offset = bytes.indexOf(10) + 1;
    const parts = [bytes.subarray(0, offset)];
    const sizes = { Float32Array: 4, Uint32Array: 4, Uint16Array: 2 };
    while (offset < bytes.length) {
        const line = bytes.indexOf(10, offset);
        assert.ok(line > offset);
        const [name, type, , length] = bytes.subarray(offset, line).toString().split(':');
        assert.ok(sizes[type] && Number.isInteger(Number(length)));
        const end = line + 1 + sizes[type] * Number(length);
        assert.ok(end <= bytes.length);
        if (name !== 'color' && name !== 'torchInfluence') parts.push(bytes.subarray(offset, end));
        offset = end;
    }
    return Buffer.concat(parts);
}

for (const seed of [42, 137]) {
    test(`malha da semente ${seed}: geometria estável e iluminação separada determinística`, () => {
        const actual = meshBytes(seed, {inspectGeometry(geometry) {
            const color = geometry.attributes.color, artificial = geometry.attributes.torchInfluence;
            assert.equal(color.count, artificial.count);
            for (let i = 0; i < color.count; i++) {
                assert.equal(color.getX(i), color.getY(i));
                assert.equal(color.getY(i), color.getZ(i));
                assert.ok(color.getX(i) >= 0 && color.getX(i) <= 1.000001);
                assert.ok(artificial.getX(i) >= 0 && artificial.getX(i) <= 1.000001);
            }
        }});
        if (seed === 137) {
            // A origem da areia já mudou desde o golden histórico; mantém
            // um checksum de todos os bytes do pipeline após corrigir AO do capim.
            const digest = createHash('sha256').update(actual).digest('hex');
            assert.equal(digest, '145268cae25e5a62f4238636ff2e414f176793f52c4b39da3e68160d351cc505');
            assert.ok(actual.equals(meshBytes(seed)), 'mesma luz/mesmos bytes a cada execução');
            return;
        }
        const golden = gunzipSync(readFileSync(new URL(`./fixtures/mesh-${seed}.bin.gz`, import.meta.url)));
        assert.equal(actual.length, golden.length);
        assert.ok(withoutLighting(actual).equals(withoutLighting(golden)), 'diferença fora dos atributos de iluminação');
        assert.ok(actual.equals(meshBytes(seed)), 'mesma luz/mesmos bytes a cada execução');
    });
}
