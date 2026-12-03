// Construtores de geometria do mundo: caixas de bloco, sprites de item,
// tocha na mão e chama da tocha. Todos são funções puras (desenhadas a partir
// de tabelas de catálogo e arrays do THREE) e não tocam no estado do jogo —
// o game.js desempenha o THREE e a dependência e usa as funções devolvidas.
//
// Extraídos de `src/core/game.js` para o fatiamento do subsistema de malhas
// (`src/world/`). A aparência da malha não muda: o mesmo canto, a mesma UV.

/**
 * Cria a factory dos construtores de geometria. O THREE e as tabelas de
 * catálogo entram por parâmetro, de modo que o módulo não depende de nenhum
 * estado global do jogo e não cria dependência circular com `game.js`.
 */
export function createMesher(THREE, deps) {
    const { BLOCKS, FACES, atlasUV, ATLAS_UV_PAD_PX, tileForBlockFace, DEFAULT_BLOCK_FACING, bedHandGeometry } = deps;

    function createTorchFlameTexture() {
        const canvas = document.createElement('canvas'); canvas.width = 16; canvas.height = 32;
        const ctx = canvas.getContext('2d'); ctx.imageSmoothingEnabled = false;
        for (let y = 0; y < 32; y++) {
            const center = 8 + Math.sin(y * 0.48) * 1.2;
            const width = y < 5 ? 1.5 + y * 0.55 : y < 15 ? 5 + (y - 5) * 0.2 : y < 25 ? 7 - (y - 15) * 0.22 : 4 - (y - 25) * 0.25;
            for (let x = 0; x < 16; x++) {
                const dx = Math.abs(x + 0.5 - center);
                if (dx > width) continue;
                const color = y < 6 ? (dx < width * 0.45 ? '#ff7a18' : '#d92e18') : y < 14 ? (dx < width * 0.42 ? '#fff06a' : '#ff7b12') : y < 25 ? (dx < width * 0.48 ? '#fff5a0' : '#ffd52b') : (dx < width * 0.45 ? '#fff9df' : '#ffdc42');
                ctx.fillStyle = color; ctx.fillRect(x, y, 1, 1);
            }
        }
        const texture = new THREE.CanvasTexture(canvas);
        texture.magFilter = THREE.NearestFilter; texture.minFilter = THREE.NearestFilter; texture.generateMipmaps = false;
        if ('colorSpace' in texture && THREE.SRGBColorSpace) texture.colorSpace = THREE.SRGBColorSpace;
        texture.needsUpdate = true;
        return texture;
    }

    function buildTorchFlameGeometry(centers) {
        const positions = [], uvs = [], phases = [], indices = [], half = 0.16, bottom = 0.66, height = 0.36;
        for (const [x, y, z, phase] of centers) for (let plane = 0; plane < 2; plane++) {
            const base = positions.length / 3;
            if (plane === 0) positions.push(x-half,y+bottom,z, x+half,y+bottom,z, x-half,y+bottom+height,z, x+half,y+bottom+height,z);
            else positions.push(x,y+bottom,z-half, x,y+bottom,z+half, x,y+bottom+height,z-half, x,y+bottom+height,z+half);
            uvs.push(0,0, 1,0, 0,1, 1,1); phases.push(phase, phase, phase, phase); indices.push(base,base+1,base+2, base+2,base+1,base+3);
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geometry.setAttribute('flamePhase', new THREE.Float32BufferAttribute(phases, 1));
        geometry.setIndex(indices); geometry.computeVertexNormals();
        return geometry;
    }

    function buildHeldTorchFlameGeometry() {
        const positions = [], uvs = [], phases = [], indices = [];
        const halfWidth = 0.119, halfDepth = 0.055, bottom = 0, height = 0.272, phase = 1.9;
        for (let plane = 0; plane < 2; plane++) {
            const base = positions.length / 3;
            if (plane === 0) positions.push(-halfWidth,bottom,0.002, halfWidth,bottom,0.002, -halfWidth,bottom+height,0.002, halfWidth,bottom+height,0.002);
            else positions.push(0,bottom,-halfDepth, 0,bottom,halfDepth, 0,bottom+height,-halfDepth, 0,bottom+height,halfDepth);
            uvs.push(0,0, 1,0, 0,1, 1,1); phases.push(phase, phase, phase, phase);
            indices.push(base,base+1,base+2, base+2,base+1,base+3);
        }
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geometry.setAttribute('flamePhase', new THREE.Float32BufferAttribute(phases, 1));
        geometry.setIndex(indices); geometry.computeVertexNormals();
        return geometry;
    }

    function buildCubeGeo(tiles, size, facing = DEFAULT_BLOCK_FACING) {
        const positions = [], normals = [], uvs = [], indices = [];
        for (const f of FACES) {
            const tile = tileForBlockFace(tiles, f.kind, f.dir, facing);
            const { u0, v0, uWidth, vHeight } = atlasUV(tile, ATLAS_UV_PAD_PX);
            const ndx = positions.length / 3;
            for (const c of f.corners) {
                positions.push((c.pos[0] - 0.5) * size, (c.pos[1] - 0.5) * size, (c.pos[2] - 0.5) * size);
                normals.push(f.dir[0], f.dir[1], f.dir[2]);
                uvs.push(u0 + c.uv[0] * uWidth, v0 + c.uv[1] * vHeight);
            }
            indices.push(ndx, ndx + 1, ndx + 2, ndx + 2, ndx + 1, ndx + 3);
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        return geo;
    }

    function buildSpriteGeo(pix, px, depth) {
        const pos = [], nor = [], col = [], ind = [];
        // O lado vem da própria arte: o ícone de bloco é 32×32 e os itens, 16×16.
        // Fixar 16 cortava a arte maior e esticava o pedaço que sobrava.
        const n = pix.length, meio = n / 2;
        const filled = (cx, cy) => cx >= 0 && cx < n && cy >= 0 && cy < n && pix[cy][cx];
        const tmp = new THREE.Color();
        for (let cy = 0; cy < n; cy++) {
            for (let cx = 0; cx < n; cx++) {
                const c = pix[cy][cx];
                if (!c) continue;
                tmp.setRGB(c[0] / 255, c[1] / 255, c[2] / 255, THREE.SRGBColorSpace);
                const gy = n - 1 - cy;
                for (const f of FACES) {
                    if (f.dir[2] === 0 && filled(cx + f.dir[0], cy - f.dir[1])) continue;
                    const base = pos.length / 3;
                    for (const k of f.corners) {
                        pos.push((cx - meio + k.pos[0]) * px, (gy - meio + k.pos[1]) * px, (k.pos[2] - 0.5) * depth);
                        nor.push(f.dir[0], f.dir[1], f.dir[2]);
                        col.push(tmp.r, tmp.g, tmp.b);
                    }
                    ind.push(base, base + 1, base + 2, base + 2, base + 1, base + 3);
                }
            }
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
        geo.setIndex(ind);
        return geo;
    }

    /**
     * A cama na mão: o modelo de duas células, montado a partir dos arrays puros
     * de `world-bed-hand.js` (é lá que mora a conta e o teste).
     */
    function buildHeldBedGeo(color) {
        const { positions, normals, uvs, indices } = bedHandGeometry(color);
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
        geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
        geo.setIndex(indices);
        return geo;
    }

    return {
        createTorchFlameTexture,
        buildTorchFlameGeometry,
        buildHeldTorchFlameGeometry,
        buildCubeGeo,
        buildSpriteGeo,
        buildHeldBedGeo,
    };
}
