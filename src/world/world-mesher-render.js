// Construção de materiais e geometrias de itens: apenas na thread de render.
import { TILE,ATLAS_COLUMNS,ATLAS_ROWS,atlasUV } from '../../world-catalog.js';
import { SAND_MASK_COLUMNS,getSandMaskTexture } from '../textures/block-textures.js';
import { windSwayAmount } from '../../world-wind.js';

/**
 * Uma máscara por face, interpolação constante nos quatro vértices.
 * A amostra do tile SAND usa as mesmas UVs locais/pad que a face superior,
 * antes de AO, luz de tocha, seleção, fog e transformação de cor.
 * Não há plano sobreposto, z-fighting, material extra ou draw call.
 */
export function configureSandConnection(THREE,material) {
    const original=material.onBeforeCompile,key=material.customProgramCacheKey();
    const sand=atlasUV(TILE.SAND,0),texture=getSandMaskTexture(THREE);
    material.customProgramCacheKey=()=>key+'-sand-connection-v1';
    material.onBeforeCompile=function(shader,renderer){
        original.call(this,shader,renderer);
        shader.uniforms.uSandMask={value:texture};
        shader.uniforms.uSandAtlasGrid={value:new THREE.Vector2(ATLAS_COLUMNS,ATLAS_ROWS)};
        shader.uniforms.uSandAtlasCell={value:new THREE.Vector2(sand.u0*ATLAS_COLUMNS,sand.v0*ATLAS_ROWS)};
        shader.vertexShader=shader.vertexShader.replace('#include <common>',
            '#include <common>\nattribute float sandConnection;\nvarying float vSandConnection;')
            .replace('#include <uv_vertex>','#include <uv_vertex>\nvSandConnection = sandConnection;');
        shader.fragmentShader=shader.fragmentShader.replace('#include <common>',
            '#include <common>\nuniform sampler2D uSandMask;\nuniform vec2 uSandAtlasGrid;\nuniform vec2 uSandAtlasCell;\nvarying float vSandConnection;')
            .replace('#include <map_fragment>',`#include <map_fragment>
                if (vSandConnection > 0.5) {
                    float sandCode = floor(vSandConnection + 0.5);
                    float flatMask = mod(sandCode, 256.0);
                    float raisedMask = floor(sandCode / 256.0);
                    vec2 localUV = fract(vMapUv * uSandAtlasGrid);
                    vec2 flatCell = vec2(mod(flatMask, 16.0), floor(flatMask / 16.0));
                    vec2 raisedCell = vec2(mod(raisedMask, 16.0), floor(raisedMask / 16.0));
                    float cover = 0.0;
                    if (flatMask > 0.5) cover = texture2D(uSandMask, (flatCell + localUV) / ${SAND_MASK_COLUMNS}.0).r;
                    if (raisedMask > 0.5 && cover < 0.5) cover = max(cover, texture2D(uSandMask, (raisedCell + localUV) / ${SAND_MASK_COLUMNS}.0).g);
                    if (cover > 0.5) {
                        vec3 sandRGB = texture2D(map, (uSandAtlasCell + localUV) / uSandAtlasGrid).rgb;
                        diffuseColor.rgb = diffuse * sandRGB;
                    }
                }`);
    };
}

// ---------------------------------------------------------------------------
// Shaders de ambiente: balanço do capim/folhagem e ondulação da água na GPU
// ---------------------------------------------------------------------------

/**
 * Os dois uniforms compartilhados por todos os materiais de ambiente.
 *
 * São **objetos** e não números: `onBeforeCompile` guarda a referência dentro
 * do `shader.uniforms` de cada programa, então escrever `uTime.value` aqui
 * atualiza o terreno, o recorte e a água de todos os chunks de uma vez — sem
 * recompilar nada e sem tocar em um único vértice.
 */
export const environmentUniforms = Object.freeze({
    uTime: { value: 0 },
    uWindStrength: { value: 0 },
});

/** Quanto a tempestade (`world-storm.js`) puxa a amplitude do vento. */
export const STORM_WIND_BOOST = 0.5;

/**
 * Escreve os dois uniforms do quadro. É a **única** escrita por quadro do
 * balanço do capim e da água: o tempo anda e a força vem do nível de vento já
 * calculado por `world-wind.js`, corrigido pela intensidade de tempestade.
 *
 * `effects` é a opção de efeitos gráficos (Efeitos → Partículas). Desligada,
 * a força vai a zero e o shader continua o mesmo — a opção nunca recompila.
 */
export function updateEnvironmentUniforms({ time = 0, wind = 0, storm = 0, effects = true } = {}) {
    environmentUniforms.uTime.value = Number.isFinite(Number(time)) ? Number(time) : 0;
    const level = Math.min(1, Math.max(0, Number(wind) || 0));
    const stormLevel = Math.min(1, Math.max(0, Number(storm) || 0));
    environmentUniforms.uWindStrength.value = effects
        ? windSwayAmount(level) * (1 + STORM_WIND_BOOST * stormLevel)
        : 0;
    return environmentUniforms;
}

const WIND_VERTEX_DECLARATIONS = `#include <common>
attribute float aWindWeight;
uniform float uTime;
uniform float uWindStrength;`;

/**
 * Balanço do capim e da folhagem no **vertex shader** do grupo recortado.
 *
 * O peso `aWindWeight` nasce no mesher (0 na raiz, 1 na ponta) e aqui vira
 * deslocamento: ondas espaciais contínuas em `position.x/z/y` + `uTime`,
 * multiplicadas por `aWindWeight² · uWindStrength` — a raiz fica presa e a
 * ponta solta verga. O quadrado suaviza a curva, como em `world-wind.js`.
 *
 * `modelMatrix[3].xyz` soma a origem do chunk à fase: as coordenadas de vértice
 * são locais ao chunk, e sem esse deslocamento a onda recomeçaria do zero na
 * divisa e cortaria a folhagem ao meio.
 *
 * Encadeia o `onBeforeCompile` e o `customProgramCacheKey` já instalados
 * (seleção de bloco, tocha, luz RGB, oclusão e neblina) em vez de substituí-los.
 */
export function configureGrassWindShader(material, { uniforms = environmentUniforms } = {}) {
    if (!material) return material;
    const original = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    material.defaultAttributeValues ??= {};
    // Geometrias sem o atributo (itens, mão, fundo do menu) caem no neutro.
    material.defaultAttributeValues.aWindWeight = [0];
    material.customProgramCacheKey = () => key + '-grass-wind-glsl-v1';
    material.onBeforeCompile = function (shader, renderer) {
        original.call(this, shader, renderer);
        shader.uniforms.uTime = uniforms.uTime;
        shader.uniforms.uWindStrength = uniforms.uWindStrength;
        shader.vertexShader = shader.vertexShader
            .replace('#include <common>', WIND_VERTEX_DECLARATIONS)
            .replace('#include <begin_vertex>', `#include <begin_vertex>
float windCell = (position.x + modelMatrix[3].x) * 0.85
    + (position.z + modelMatrix[3].z) * 1.15
    + position.y * 0.6;
float windWave = sin(uTime * 1.90 + windCell) * 0.62
    + sin(uTime * 3.05 - windCell * 1.37) * 0.26
    + sin(uTime * 5.30 + windCell * 0.61) * 0.12;
float windBend = aWindWeight * aWindWeight * uWindStrength * windWave;
transformed.x += windBend;
transformed.z += windBend * 0.6;`);
    };
    return material;
}

/**
 * Ondulação da superfície e o fluxo da textura da água, também na GPU.
 *
 * **Vértice:** `transformed.y` sobe e desce em ondas cruzadas, sempre
 * multiplicadas por `aWaterTop` — laterais e base do bloco não se mexem, então
 * a lâmina continua colada na parede do terreno. A crista vai para
 * `vWaterCrest` e o fragmento usa `max(vWaterCrest, 0.0)` para realçar só a
 * onda para cima.
 *
 * **Fragmento:** o fluxo é amostrado **dentro da célula `TILE.WATER` do atlas**.
 * `fract()` devolve a UV local do tile antes de somar a célula e dividir pela
 * grade (`ATLAS_COLUMNS × ATLAS_ROWS`), de modo que a onda desliza pelo tile da
 * água sem nunca puxar a textura do bloco vizinho.
 *
 * Encadeia os callbacks anteriores, como `configureSandConnection`.
 */
export function configureWaterShader(THREE, material, { uniforms = environmentUniforms, atlas = null } = {}) {
    if (!material) return material;
    const original = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    const cell = atlas ? atlasUV(TILE.WATER, 0) : null;
    material.defaultAttributeValues ??= {};
    material.defaultAttributeValues.aWaterTop = [0];
    material.customProgramCacheKey = () => key + '-water-glsl-v1';
    material.onBeforeCompile = function (shader, renderer) {
        original.call(this, shader, renderer);
        shader.uniforms.uTime = uniforms.uTime;
        shader.uniforms.uWindStrength = uniforms.uWindStrength;
        if (cell) {
            shader.uniforms.uWaterAtlas = { value: atlas };
            shader.uniforms.uWaterAtlasGrid = { value: new THREE.Vector2(ATLAS_COLUMNS, ATLAS_ROWS) };
            shader.uniforms.uWaterAtlasCell = { value: new THREE.Vector2(cell.u0 * ATLAS_COLUMNS, cell.v0 * ATLAS_ROWS) };
        }
        shader.vertexShader = shader.vertexShader
            .replace('#include <fog_pars_vertex>', `#include <fog_pars_vertex>
attribute float aWaterTop;
uniform float uTime;
uniform float uWindStrength;
varying float vWaterCrest;`)
            .replace('vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);', `vec3 waterVertex = position;
float waterPhase = (position.x + modelMatrix[3].x) * 1.15
    + (position.z + modelMatrix[3].z) * 0.90;
float waterCrest = aWaterTop * uWindStrength * (
      0.55 * sin(uTime * 1.70 + waterPhase)
    + 0.30 * sin(uTime * 2.60 - waterPhase * 1.30)
    + 0.15 * sin(uTime * 4.10 + waterPhase * 0.70));
waterVertex.y += waterCrest * 0.5;
vWaterCrest = waterCrest;
vec4 mvPosition = modelViewMatrix * vec4(waterVertex, 1.0);`);
        shader.fragmentShader = shader.fragmentShader
            .replace('#include <common>', `#include <common>
uniform float uTime;
${cell ? 'uniform sampler2D uWaterAtlas;\nuniform vec2 uWaterAtlasGrid;\nuniform vec2 uWaterAtlasCell;\n' : ''}varying float vWaterCrest;`)
            .replace('gl_FragColor = vec4(water, alpha);', `${cell ? `// Fluxo preso à célula TILE.WATER: o fract() mantém a amostra dentro do
// tile, então a onda nunca vaza para a textura do bloco vizinho.
vec2 waterFlowUV = fract(waterPosition.xz * 0.25 - vec2(uTime * 0.035, uTime * 0.022));
vec3 waterFlowTex = texture2D(uWaterAtlas, (uWaterAtlasCell + waterFlowUV) / uWaterAtlasGrid).rgb;
float waterFlowLuma = dot(waterFlowTex, vec3(0.2126, 0.7152, 0.0722));
water *= 0.90 + 0.20 * waterFlowLuma;
water += waterFlowTex * 0.05;` : ''}
// Realce sutil só nas cristas que subiram (max(vWaterCrest, 0.0)).
water += vec3(0.06, 0.11, 0.13) * max(vWaterCrest, 0.0) * 6.0;
gl_FragColor = vec4(water, alpha);`);
    };
    return material;
}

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

