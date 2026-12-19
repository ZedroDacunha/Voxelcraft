// Decodificador mínimo de PNG RGB 8-bit para validar amostras dos atlas sem
// dependências nativas ou arredondamento de uma biblioteca de imagem.
import { inflateSync } from 'node:zlib';

export function decodeRgbPng(buffer) {
    const signature = [137, 80, 78, 71, 13, 10, 26, 10];
    if (signature.some((byte, index) => buffer[index] !== byte)) throw new Error('assinatura PNG inválida');

    let width = 0, height = 0, bitDepth = 0, colorType = 0;
    const compressed = [];
    for (let offset = 8; offset < buffer.length;) {
        const length = buffer.readUInt32BE(offset);
        const type = buffer.toString('ascii', offset + 4, offset + 8);
        const data = buffer.subarray(offset + 8, offset + 8 + length);
        if (type === 'IHDR') {
            width = data.readUInt32BE(0);
            height = data.readUInt32BE(4);
            bitDepth = data[8];
            colorType = data[9];
        } else if (type === 'IDAT') {
            compressed.push(data);
        } else if (type === 'IEND') {
            break;
        }
        offset += length + 12;
    }
    if (bitDepth !== 8 || colorType !== 2) throw new Error('esperado PNG RGB de 8 bits');

    const stride = width * 3;
    const filtered = inflateSync(Buffer.concat(compressed));
    const rgb = Buffer.alloc(stride * height);
    const paeth = (a, b, c) => {
        const predictor = a + b - c;
        const da = Math.abs(predictor - a), db = Math.abs(predictor - b), dc = Math.abs(predictor - c);
        return da <= db && da <= dc ? a : db <= dc ? b : c;
    };
    for (let y = 0; y < height; y++) {
        const input = y * (stride + 1), filter = filtered[input];
        if (filter > 4) throw new Error(`filtro PNG desconhecido: ${filter}`);
        for (let i = 0; i < stride; i++) {
            const raw = filtered[input + 1 + i];
            const left = i >= 3 ? rgb[y * stride + i - 3] : 0;
            const up = y ? rgb[(y - 1) * stride + i] : 0;
            const upperLeft = y && i >= 3 ? rgb[(y - 1) * stride + i - 3] : 0;
            const predictor = filter === 0 ? 0 : filter === 1 ? left : filter === 2 ? up
                : filter === 3 ? Math.floor((left + up) / 2) : paeth(left, up, upperLeft);
            rgb[y * stride + i] = (raw + predictor) & 255;
        }
    }
    return { width, height, rgb };
}
