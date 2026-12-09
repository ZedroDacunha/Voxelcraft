// Luz dinâmica das partículas de quebra e das lascas de batida.
//
// Estes testes travam o contrato de [[world-particle-lighting.js]] +
// [[world-break-particles.js]]: os três canais separados (céu tintado pelo ciclo
// do dia, luz artificial quente das tochas colocadas e a tocha segurada pela
// distância), a reiluminação contínua em voo, o nascimento sem estilhaço preto e
// o pool sem nenhuma alocação em regime.
//
// Os números vêm de `PARTICLE_LIGHT_TUNING`, `HIT_CHIP_TUNING` e das funções
// puras — nada decorado aqui. Dois cuidados de método:
// - a luz injetada é a **mesma** função que o jogo injeta (`sampleVoxelLight` com
//   um `read` de voxels), então o teste percorre o caminho real de amostragem;
// - quando o assunto é a **tonalidade da luz**, o albedo é branco (a cor do
//   material passa a ser exatamente o vetor de luz); quando o assunto é a
//   paleta, compara-se com `baseColorAt`, a cor base pura que o pool guarda.

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from '../vendor/three/three.module.js';

import { createBreakParticleSystem, HIT_CHIP_TUNING } from '../world-break-particles.js';
import {
    brightestExposedLight, heldTorchWarmthAt, PARTICLE_LIGHT_TUNING, particleLightInto,
} from '../world-particle-lighting.js';
import {
    TORCH_FLICKER, warmLightRGB, WARM_LIGHT_GLSL, WARM_LIGHT_WEIGHT,
} from '../world-lighting-effects.js';
import { skyDaylightAt, skyLightTintInto, skyTwilightAt } from '../world-sky.js';
import { heldLightFor, heldLightIntensity } from '../world-point-lights.js';
import { daylightForObjects, sampleVoxelLight } from '../src/world/world-lighting.js';
import { ID } from '../world-catalog.js';

const ler = arquivo => readFileSync(new URL(`../${arquivo}`, import.meta.url), 'utf8');
const luminancia = cor => 0.2126 * cor.r + 0.7152 * cor.g + 0.0722 * cor.b;
const TEMPO = 12.5;
const PONTO = { x: 4.5, y: 7.0, z: 8.5 };
const MEIO_DIA = 0.958;      // elevação do sol no zênite (a trajetória tem z = 0.3)
const MEIA_NOITE = -0.958;
const SOL_ESPEC = heldLightFor(ID.TORCH);

/**
 * Sistema de partículas sobre um mundo de luz de brinquedo.
 *
 * `skyAt`/`blockAt` devolvem o nível 0..15 do voxel (a escala dos chunks) e
 * `solidAt` diz se a face está selada. Os três podem fechar sobre variáveis do
 * teste, e `clock`/`held` são objetos vivos: o mundo muda entre quadros sem
 * recriar o sistema.
 */
function makeSystem({
    skyAt = () => 15,
    blockAt = () => 0,
    solidAt = () => false,
    day = 1,
    elevation = MEIO_DIA,
    blockColor = 0xffffff,
    enabled = () => true,
    three = THREE,
} = {}) {
    const scene = new THREE.Scene();
    const cell = { sky: 0, block: 0 };
    const clock = { value: TEMPO };
    const skyState = { day, elevation };
    const held = { active: false, x: 0, y: 0, z: 0, intensity: 0, distance: SOL_ESPEC.distance, decay: SOL_ESPEC.decay };
    const readLight = (x, y, z, out) => sampleVoxelLight(x, y, z, (vx, vy, vz) => {
        cell.sky = skyAt(vx, vy, vz);
        cell.block = blockAt(vx, vy, vz);
        return cell;
    }, out);
    const particles = createBreakParticleSystem({
        THREE: three,
        getScene: () => scene,
        getBlockColor: () => blockColor,
        getImmersionAt: () => 0,
        isSolidAt: solidAt,
        enabled,
        readLight,
        getSkyState: () => skyState,
        getHeldLight: () => held,
        getTime: () => clock.value,
    });
    /** Acende a tocha da mão a `distancia` blocos de `(x, y, z)`. */
    function tochaNaMao(x, y, z, distancia = 1, time = clock.value) {
        held.active = true;
        held.x = x + distancia; held.y = y; held.z = z;
        held.intensity = heldLightIntensity(SOL_ESPEC, time);
        return held;
    }
    function apagarTocha() { held.active = false; held.intensity = 0; }
    return { scene, particles, skyState, clock, held, readLight, tochaNaMao, apagarTocha };
}

/** Quebra um bloco de albedo branco: a cor do material é o próprio vetor de luz. */
function luzDe(mundo, x = 4, y = 7, z = 8) {
    mundo.particles.spawn(x, y, z, ID.STONE);
    return mundo.scene.children[0].material.color;
}

// ------------------------------------------------------- os três canais de luz
test('dia, noite, tocha na parede e tocha na mão têm tonalidade e intensidade próprias', () => {
    // Dia: céu aberto ao meio-dia — a tinta é neutra, então a luz é o branco de
    // sempre (o jogo no meio-dia não muda).
    const dia = luzDe(makeSystem({ skyAt: () => 15, day: 1, elevation: MEIO_DIA })).clone();
    assert.ok(Math.abs(dia.r - 1) < 1e-6 && Math.abs(dia.g - 1) < 1e-6 && Math.abs(dia.b - 1) < 1e-6,
        `ao meio-dia a luz é neutra: ${dia.r.toFixed(3)} ${dia.g.toFixed(3)} ${dia.b.toFixed(3)}`);

    // Noite sem tocha: escuro **azulado** (tinta lunar), não cinza chapado.
    const noite = luzDe(makeSystem({ skyAt: () => 15, day: 0, elevation: MEIA_NOITE })).clone();
    assert.ok(luminancia(noite) < luminancia(dia) * 0.5, 'a noite escurece de verdade');
    assert.ok(noite.b > noite.r && noite.b > noite.g, 'a noite é azul-fria');
    assert.ok(luminancia(noite) > 0, 'e não é preta: o piso celeste continua lá');

    // Breu de caverna: mais escuro que a noite a céu aberto, ainda azulado.
    const breu = luzDe(makeSystem({ skyAt: () => 0, day: 0, elevation: MEIA_NOITE })).clone();
    assert.ok(luminancia(breu) < luminancia(noite), 'a caverna é mais escura que a noite aberta');

    // Tocha colocada na parede: o âmbar do projeto domina e levanta o breu.
    const tocha = luzDe(makeSystem({
        skyAt: () => 0, blockAt: () => 14, day: 0, elevation: MEIA_NOITE,
    })).clone();
    assert.ok(tocha.r > tocha.g && tocha.g > tocha.b, 'a tocha colocada é quente');
    assert.ok(luminancia(tocha) > luminancia(breu) * 2.5, 'e muito mais clara que o breu');

    // Tocha segurada no mesmo breu: ilumina o que voa à frente do jogador.
    const mundo = makeSystem({ skyAt: () => 0, day: 0, elevation: MEIA_NOITE });
    const semMao = luzDe(mundo).clone();
    assert.ok(Math.abs(luminancia(semMao) - luminancia(breu)) < 1e-9, 'sem tocha, o breu é o mesmo');
    mundo.particles.clear();
    mundo.tochaNaMao(4.5, 7.5, 8.5, 1);
    const comMao = luzDe(mundo).clone();
    assert.ok(comMao.r > comMao.g && comMao.g > comMao.b, 'a tocha da mão também é quente');
    assert.ok(luminancia(comMao) > luminancia(semMao) * 2, 'a mão ilumina o que está perto dela');
    // Longe do corte da chama, a mão deixa de contribuir.
    mundo.particles.clear();
    mundo.tochaNaMao(4.5, 7.5, 8.5, SOL_ESPEC.distance + 2);
    const longe = luzDe(mundo).clone();
    assert.ok(Math.abs(luminancia(longe) - luminancia(semMao)) < 1e-9, 'a 20 blocos a mão não alcança');
});

test('a tocha da mão cai com a distância e nunca satura a lasca', () => {
    const calor = d => heldTorchWarmthAt(
        { active: true, x: 0, y: 0, z: 0, intensity: heldLightIntensity(SOL_ESPEC, TEMPO),
            distance: SOL_ESPEC.distance, decay: SOL_ESPEC.decay },
        d, 0, 0,
    );
    assert.ok(calor(0.5) > calor(2), 'perto da chama é mais quente');
    assert.ok(calor(2) > calor(6), 'o halo cai devagar, sem buraco');
    assert.ok(calor(6) > calor(12), 'e continua caindo até o corte');
    assert.equal(calor(SOL_ESPEC.distance + 1), 0, 'além do corte, nada');
    // O teto é o do avatar: a mão nunca encosta em 1 nem apaga de vez.
    assert.ok(calor(0.5) <= 0.72 && calor(0.5) > 0.4, `calor ${calor(0.5).toFixed(3)} no teto do avatar`);
    assert.ok(calor(12) > 0, 'a 12 blocos ainda há um resto de calor');
    assert.equal(heldTorchWarmthAt({ active: false, x: 0, y: 0, z: 0, intensity: 2 }, 1, 0, 0), 0,
        'tocha apagada não ilumina');
    assert.equal(heldTorchWarmthAt(null, 1, 0, 0), 0);
});

test('o céu empresta a tinta: meio-dia neutro, crepúsculo dourado, noite lunar', () => {
    const out = { r: 0, g: 0, b: 0 };
    skyLightTintInto(skyDaylightAt(MEIO_DIA), skyTwilightAt(MEIO_DIA), out);
    assert.deepEqual(out, { r: 1, g: 1, b: 1 }, 'ao meio-dia a tinta é exatamente branca');
    skyLightTintInto(skyDaylightAt(0), skyTwilightAt(0), out);
    assert.ok(out.r > out.g && out.g > out.b, 'no crepúsculo a tinta é dourada');
    skyLightTintInto(skyDaylightAt(MEIA_NOITE), skyTwilightAt(MEIA_NOITE), out);
    assert.ok(out.b > out.r && out.b > out.g, 'na noite a tinta é azul-fria');
    assert.ok(out.r > 0.4 && out.g > 0.4, 'azul lunar, não um filtro preto');

    // Uma fonte só: o céu usa as mesmas constantes e as mesmas curvas.
    const ceu = ler('world-sky.js');
    assert.match(ceu, /export const SKY_SUNSET_HEX = 0xffb070;/, 'o dourado é o do sol baixo do céu');
    assert.match(ceu, /export const SKY_MOON_HEX = 0x8fa6ff;/, 'o azul é o da lua do céu');
    assert.match(ceu, /new THREE\.Color\(SKY_SUNSET_HEX\)/, 'o céu pinta com a constante exportada');
    assert.match(ceu, /new THREE\.Color\(SKY_MOON_HEX\)/);
    assert.match(ceu, /const day = skyDaylightAt\(elevation\);/, 'a curva de dia é a mesma função');
    assert.match(ceu, /const twilight = skyTwilightAt\(elevation\);/);
});

test('a temperatura quente em JS é a do shader, termo a termo', () => {
    const out = { r: 0, g: 0, b: 0 };
    // Os marcos explícitos do GLSL: o núcleo #ffcf87 em 1.0 e o zero em 0.
    assert.deepEqual(warmLightRGB(1, out), { r: 1, g: 0.624, b: 0.242 });
    assert.deepEqual(warmLightRGB(0, out), { r: 0, g: 0, b: 0 }, 'sem luz artificial, sem calor');
    let anterior = -1;
    for (let nivel = 0; nivel <= 1.0001; nivel += 0.05) {
        warmLightRGB(nivel, out);
        const brilho = luminancia(out);
        assert.ok(brilho >= anterior - 1e-9, `a curva não pode voltar em ${nivel.toFixed(2)}`);
        anterior = brilho;
        if (nivel > 0.05) assert.ok(out.r > out.g && out.g > out.b, `âmbar em ${nivel.toFixed(2)}`);
    }
    assert.equal(WARM_LIGHT_WEIGHT, 0.86, 'o peso do emissivo é o do shader de objetos');
    assert.ok(WARM_LIGHT_GLSL.includes('vec3(1.0, 0.624, 0.242)'), 'o GLSL tem o mesmo núcleo');
    assert.ok(WARM_LIGHT_GLSL.includes('t * (0.72 + 0.28 * t)'), 'e o mesmo ganho');

    // O tremor das tochas colocadas existe nos dois lados, com os mesmos números.
    const efeitos = ler('world-lighting-effects.js');
    assert.ok(efeitos.includes(`${TORCH_FLICKER.a} * sin(uTorchTime * ${TORCH_FLICKER.wa})`),
        'o shader tremula com os coeficientes exportados');
    assert.ok(efeitos.includes(`${TORCH_FLICKER.b} * sin(uTorchTime * ${TORCH_FLICKER.wb} + ${TORCH_FLICKER.phase})`));
    const envelope = [];
    for (let t = 0; t < 10; t += 0.05) {
        warmLightRGB(0.9 * (1 + (TORCH_FLICKER.a * Math.sin(t * TORCH_FLICKER.wa)
            + TORCH_FLICKER.b * Math.sin(t * TORCH_FLICKER.wb + TORCH_FLICKER.phase))), out);
        envelope.push(luminancia(out));
    }
    const minimo = Math.min(...envelope), maximo = Math.max(...envelope);
    assert.ok(maximo > minimo, 'a chama respira');
    assert.ok(maximo - minimo < 0.12, 'e respira sutilmente, sem piscar');
});

test('a luz composta é a do shader de objetos: piso celeste + emissivo quente, com teto que guarda a matiz', () => {
    const out = { r: 0, g: 0, b: 0 };
    const tuning = PARTICLE_LIGHT_TUNING;
    // Sem luz artificial e com o céu a pino: `0.20 + 0.80·sky`, a curva de
    // `setVoxelObjectLight`, devolve o neutro.
    particleLightInto({ sky: 1, block: 0, day: 1, elevation: MEIO_DIA, time: TEMPO, held: null }, out);
    assert.ok(Math.abs(out.r - 1) < 1e-9 && Math.abs(out.g - 1) < 1e-9 && Math.abs(out.b - 1) < 1e-9);
    particleLightInto({ sky: 0, block: 0, day: 1, elevation: MEIO_DIA, time: TEMPO, held: null }, out);
    assert.ok(Math.abs(out.r - tuning.skyFloor) < 1e-9, 'o piso celeste é o dos objetos soltos');
    assert.equal(tuning.skyFloor + tuning.skySpan, 1, 'piso + vão = 1, como no shader');
    // Só luz artificial: o emissivo quente entra com o peso do shader.
    particleLightInto({ sky: 0, block: 1, day: 1, elevation: MEIO_DIA, time: 0, held: null }, out);
    const quente = { ...out };
    assert.ok(quente.r > quente.g && quente.g > quente.b, 'a tocha domina o neutro');
    // Céu claro + tocha na parede + tocha na mão passa de 1: o teto escala os
    // três canais juntos e a matiz quente sobrevive (nada de estourar em branco).
    particleLightInto({
        sky: 1, block: 1, day: 1, elevation: MEIO_DIA, time: 0,
        held: { active: true, x: 0, y: 0, z: 0, intensity: heldLightIntensity(SOL_ESPEC, 0),
            distance: SOL_ESPEC.distance, decay: SOL_ESPEC.decay },
        x: 0.5, y: 0, z: 0,
    }, out);
    assert.ok(Math.max(out.r, out.g, out.b) <= tuning.ceiling + 1e-9, 'não estoura o teto');
    assert.ok(out.r > out.g && out.g > out.b, 'e continua quente no teto');
    assert.ok(luminancia(out) > luminancia(quente) * 0.9, 'duas fontes quentes ainda somam');
});

// --------------------------------------------------------- reiluminação em voo
test('o estilhaço escurece em voo ao cair da entrada iluminada para o poço', () => {
    const mundo = makeSystem({
        skyAt: (x, y, z) => (y >= 8 ? 15 : 0),
        solidAt: (x, y, z) => y < 0,
        day: 1, elevation: MEIO_DIA,
    });
    mundo.particles.spawn(4, 12, 8, ID.STONE);
    const mesh = mundo.scene.children[0];       // i = 0 é remanescente: vida longa
    const material = mesh.material;
    const base = mundo.particles.baseColorAt(0);
    const trilha = [];
    for (let frame = 0; frame < 150; frame++) {
        mundo.particles.update(1 / 60);
        trilha.push(luminancia(material.color));
    }
    assert.ok(mesh.material === material, 'a cor é reescrita no mesmo material, não trocada');
    assert.ok(trilha[0] > luminancia(base) * 0.85, 'nasce iluminado na entrada da caverna');
    const minima = Math.min(...trilha);
    assert.ok(minima < trilha[0] * 0.45, `escurece no poço: ${trilha[0].toFixed(3)} → ${minima.toFixed(3)}`);
    // A transição passa por valores intermediários: não é um salto de um quadro.
    const distintos = new Set(trilha.map(valor => valor.toFixed(4)));
    assert.ok(distintos.size >= 3, `a luz muda em tempo real (${distintos.size} valores)`);
    assert.ok(minima > 0, 'e no poço a partícula existe: piso celeste, nunca preto');
});

test('a luz do mundo que muda sem a partícula se mover entra no intervalo de reamostragem', () => {
    let nivel = 0;
    const mundo = makeSystem({
        skyAt: () => 0,
        blockAt: () => nivel,
        solidAt: (x, y, z) => y < 6,            // o estilhaço para no chão já no primeiro quadro
        day: 0, elevation: MEIA_NOITE,
    });
    mundo.particles.spawn(4, 6, 8, ID.STONE);
    const mesh = mundo.scene.children[0];
    const semLuz = luminancia(mesh.material.color);
    const quadros = Math.ceil(PARTICLE_LIGHT_TUNING.resampleInterval * 60) + 4;
    // Acende uma tocha na parede: a partícula não sai do voxel, mas a cor sobe.
    nivel = 14;
    for (let frame = 0; frame < quadros; frame++) mundo.particles.update(1 / 60);
    const acesa = luminancia(mesh.material.color);
    assert.ok(acesa > semLuz * 1.6, `a tocha nova chega: ${semLuz.toFixed(3)} → ${acesa.toFixed(3)}`);
    assert.ok(acesa <= 1, 'e não estoura');
    // Apaga: volta ao breu pelo mesmo caminho.
    nivel = 0;
    for (let frame = 0; frame < quadros; frame++) mundo.particles.update(1 / 60);
    assert.ok(Math.abs(luminancia(mesh.material.color) - semLuz) < 1e-6, 'apagou, voltou ao breu');
});

test('a tocha da mão reilumina a cada quadro, pela posição — não pelo voxel', () => {
    const mundo = makeSystem({
        skyAt: () => 0, blockAt: () => 0,
        solidAt: (x, y, z) => y < 6,
        day: 0, elevation: MEIA_NOITE,
    });
    mundo.particles.spawn(4, 6, 8, ID.STONE);
    const mesh = mundo.scene.children[0];
    const material = mesh.material;
    const breu = luminancia(material.color);
    // A chama se aproxima: o estilhaço não muda de voxel, mas a distância até a
    // tocha muda — e a cor acompanha, quadro a quadro.
    const trilhas = [];
    for (let passo = 10; passo >= 1; passo--) {
        mundo.tochaNaMao(mesh.position.x, mesh.position.y, mesh.position.z, passo);
        mundo.particles.update(1 / 60);
        trilhas.push({ passo, luz: luminancia(material.color), cor: material.color.clone() });
    }
    for (let i = 1; i < trilhas.length; i++) {
        assert.ok(trilhas[i].luz >= trilhas[i - 1].luz - 1e-9,
            `a ${trilhas[i].passo} blocos deveria ser mais escuro que a ${trilhas[i - 1].passo}`);
    }
    assert.ok(trilhas.at(-1).luz > breu * 1.5, 'a um bloco da chama o estilhaço acende');
    assert.ok(trilhas.at(-1).cor.r > trilhas.at(-1).cor.b, 'e acende quente');
    assert.ok(mesh.material === material, 'nenhum material novo no caminho');

    // O tremor da chama aparece na cor com o relógio andando, sem a partícula se
    // mover: a luz é refeita de verdade a cada quadro.
    mundo.tochaNaMao(mesh.position.x, mesh.position.y, mesh.position.z, 2);
    const oscilacao = new Set();
    for (let frame = 0; frame < 30; frame++) {
        mundo.clock.value += 1 / 60;
        mundo.particles.update(1 / 60);
        oscilacao.add(luminancia(material.color).toFixed(5));
    }
    assert.ok(oscilacao.size > 3, 'a cor respira com a chama da mão');
    // E apagar a tocha devolve o estilhaço ao breu.
    mundo.apagarTocha();
    mundo.particles.update(1 / 60);
    assert.ok(Math.abs(luminancia(material.color) - breu) < 1e-6, 'apagou a tocha, voltou ao breu');
});

// ------------------------------------------------------- nascimento sem preto
test('a quebra não nasce preta: o voxel recém-liberado herda a luz das faces expostas', () => {
    // O voxel (4,7,8) acabou de virar ar e a propagação regional ainda não
    // chegou: ele lê 0, mas os vizinhos estão num campo ensolarado.
    const mundo = makeSystem({
        skyAt: (x, y, z) => (x === 4 && y === 7 && z === 8 ? 0 : 15),
        day: 1, elevation: MEIO_DIA,
    });
    mundo.particles.spawn(4, 7, 8, ID.STONE);
    assert.equal(mundo.scene.children.length, 12, 'a quebra continua com doze estilhaços');
    for (const mesh of mundo.scene.children) {
        const cor = mesh.material.color;
        assert.ok(luminancia(cor) > 0.8, `estilhaço escuro demais no sol: ${luminancia(cor).toFixed(3)}`);
        assert.notDeepEqual([cor.r, cor.g, cor.b], [0, 0, 0], 'nunca preto');
    }

    // A função pura: o máximo das faces expostas, e a face selada não conta.
    const scratch = { sky: 0, block: 0 };
    const out = { sky: 0, block: 0 };
    const luzDoVizinho = 14 / 15;
    // `readLight` recebe coordenadas de mundo (o centro do voxel (i,j,k) é
    // (i+0.5, j+0.5, k+0.5)), como o `sampleVoxelLight` do jogo.
    const read = (x, y, z, destino) => {
        destino.sky = (Math.floor(x - 0.5) === 4 && Math.floor(y - 0.5) === 7 && Math.floor(z - 0.5) === 8)
            ? 0 : luzDoVizinho;
        destino.block = 0;
        return destino;
    };
    brightestExposedLight(read, () => false, 4, 7, 8, out, scratch);
    assert.ok(Math.abs(out.sky - luzDoVizinho) < 1e-9, 'herda o vizinho exposto');
    brightestExposedLight(read, () => true, 4, 7, 8, out, scratch);
    assert.equal(out.sky, 0, 'caverna selada continua escura — sem inventar luz');
    // Sem `readLight`, o contrato de inspeção: luz neutra cheia.
    brightestExposedLight(null, () => false, 4, 7, 8, out, scratch);
    assert.deepEqual(out, { sky: 1, block: 0 });
});

test('no breu absoluto a partícula existe: piso celeste, nunca (0, 0, 0)', () => {
    const mundo = makeSystem({
        skyAt: () => 0, blockAt: () => 0, solidAt: () => true,
        day: 0, elevation: MEIA_NOITE, blockColor: 0x745238,
    });
    mundo.particles.spawn(4, 7, 8, ID.STONE);
    mundo.particles.spawnHitChips({ point: PONTO, ny: 1, type: ID.GRASS });
    assert.ok(mundo.scene.children.length >= 12 + HIT_CHIP_TUNING.countMin);
    for (let i = 0; i < mundo.scene.children.length; i++) {
        const cor = mundo.scene.children[i].material.color;
        const base = mundo.particles.baseColorAt(i);
        assert.ok(luminancia(cor) > 0, 'alguma luz sempre chega');
        assert.notDeepEqual([cor.r, cor.g, cor.b], [0, 0, 0], 'nunca (0, 0, 0)');
        assert.ok(luminancia(cor) < luminancia(base) * 0.3,
            `no breu fica sombra: ${luminancia(cor).toFixed(3)} de ${luminancia(base).toFixed(3)}`);
    }
    for (let frame = 0; frame < 30; frame++) mundo.particles.update(1 / 60);
    for (const mesh of mundo.scene.children) assert.ok(luminancia(mesh.material.color) > 0);
});

// ------------------------------------------------- pool sem alocação em regime
test('em regime o pool não aloca: malhas, materiais, vetores e cores são reutilizados', () => {
    const contagem = {};
    const embrulho = Base => class extends Base {
        constructor(...args) {
            super(...args);
            contagem[Base.name] = (contagem[Base.name] ?? 0) + 1;
        }
    };
    const threeContado = {
        ...THREE,
        Vector3: embrulho(THREE.Vector3),
        Mesh: embrulho(THREE.Mesh),
        MeshBasicMaterial: embrulho(THREE.MeshBasicMaterial),
        Color: embrulho(THREE.Color),
    };
    const mundo = makeSystem({ three: threeContado, elevation: MEIA_NOITE, day: 0, skyAt: () => 0 });
    mundo.tochaNaMao(4.5, 12.5, 8.5, 2);
    const malhas = new Set(), materiais = new Set();
    // Satura o pool de propósito: com o teto de fragmentos vivos, todas as malhas
    // e materiais que existirão já foram criados — o regime não pode alocar nada,
    // e a prova não depende de sorteio de vida/contagem.
    while (mundo.particles.count < 150) mundo.particles.spawn(4, 12, 8, ID.STONE);
    for (const mesh of mundo.scene.children) { malhas.add(mesh); materiais.add(mesh.material); }
    assert.equal(mundo.particles.count, 150, 'o pool enche até o teto');
    mundo.particles.clear();
    assert.equal(mundo.particles.freeSlotCount, 150, 'e a limpeza devolve todos os fragmentos');
    function rodada() {
        mundo.particles.spawn(4, 12, 8, ID.STONE);
        mundo.particles.spawn(2.3, 10, 5.5, null, { color: 0x884422, count: 5, spread: 0.3, speed: 0.6 });
        mundo.particles.spawnHitChips({ point: PONTO, ny: 1, type: ID.GRASS, strikes: 1, toolMatch: true });
        for (const mesh of mundo.scene.children) { malhas.add(mesh); materiais.add(mesh.material); }
        mundo.clock.value += 40 / 60;
        for (let frame = 0; frame < 40; frame++) mundo.particles.update(1 / 60);
    }
    for (let i = 0; i < 40; i++) rodada();
    const teto = { ...contagem };
    for (let i = 0; i < 60; i++) rodada();
    for (const [classe, antes] of Object.entries(teto)) {
        assert.equal(contagem[classe], antes, `${classe} foi alocado em regime`);
    }
    assert.ok(mundo.particles.materialCount <= 150, `materiais: ${mundo.particles.materialCount}`);
    assert.equal(materiais.size, mundo.particles.materialCount, 'todo material criado já foi visto vivo');
    assert.ok(malhas.size <= 150, `malhas: ${malhas.size}`);
    for (const material of materiais) {
        assert.ok(material.isMeshBasicMaterial, 'um programa só: a luz vem do pool, não das luzes da cena');
        assert.notEqual(material.toneMapped, false, 'o Brilho (gama do renderer) continua valendo');
    }
    assert.ok(mundo.particles.freeSlotCount > 0, 'a morte devolve o fragmento ao pool');
});

test('a luz das lascas é amostrada do lado de fora da face atingida', () => {
    // Só o voxel (5,7,8) está no sol; o bloco mirado (4,7,8) e o resto do mundo
    // estão no breu. A lasca herda a luz do lado em que a face foi atingida.
    const mundo = makeSystem({
        skyAt: (x, y, z) => (x === 5 && y === 7 && z === 8 ? 15 : 0),
        day: 1, elevation: MEIO_DIA,
    });
    mundo.particles.spawnHitChips({ point: { x: 4.98, y: 7.5, z: 8.5 }, nx: 1, ny: 0, nz: 0, type: ID.STONE });
    const clara = mundo.scene.children.map(mesh => luminancia(mesh.material.color));
    mundo.particles.clear();
    mundo.particles.spawnHitChips({ point: { x: 4.02, y: 7.5, z: 8.5 }, nx: -1, ny: 0, nz: 0, type: ID.STONE });
    const escura = mundo.scene.children.map(mesh => luminancia(mesh.material.color));
    assert.ok(clara.length >= HIT_CHIP_TUNING.countMin && clara.length <= HIT_CHIP_TUNING.countMax);
    assert.ok(escura.length >= HIT_CHIP_TUNING.countMin && escura.length <= HIT_CHIP_TUNING.countMax);
    assert.ok(Math.min(...clara) > Math.max(...escura) * 1.5,
        `a face voltada para o sol lasca clara: ${Math.min(...clara).toFixed(3)} × ${Math.max(...escura).toFixed(3)}`);
    // A base (paleta do tile) não tem luz nenhuma dentro: é o albedo puro.
    const base = mundo.particles.baseColorAt(0);
    assert.ok(luminancia(base) > luminancia(mundo.scene.children[0].material.color),
        'no breu a cor fica abaixo do albedo');
});

test('o ciclo do dia inteiro muda a luz das partículas: manhã, meio-dia, poente e noite', () => {
    const cores = [];
    for (const elevacao of [0.06, MEIO_DIA, 0.02, MEIA_NOITE]) {
        const mundo = makeSystem({
            skyAt: () => 15, day: skyDaylightAt(elevacao), elevation: elevacao,
        });
        cores.push(luzDe(mundo).clone());
    }
    const [manha, meioDia, poente, noite] = cores;
    assert.ok(luminancia(meioDia) > luminancia(manha), 'o meio-dia é o mais claro');
    assert.ok(luminancia(manha) > luminancia(noite), 'e a noite o mais escuro');
    assert.ok(manha.r > manha.b, 'sol baixo é dourado');
    assert.ok(poente.r > poente.b, 'o poente também');
    assert.ok(noite.b > noite.r, 'a noite é azul-fria');
    // O fator solar/lunar continua sendo o do resto dos objetos do mundo.
    const esperado = PARTICLE_LIGHT_TUNING.skyFloor
        + PARTICLE_LIGHT_TUNING.skySpan * daylightForObjects(skyDaylightAt(MEIA_NOITE));
    assert.ok(esperado < 0.4, 'a noite vem do fator lunar do repo');
    assert.ok(Math.abs(luminancia(noite) - esperado * luminancia({ r: 0.601, g: 0.66, b: 1 })) < 0.02,
        'e a tinta lunar entra na conta');
});

test('partículas desligadas não nascem nem gastam luz', () => {
    let ligado = false;
    const mundo = makeSystem({ enabled: () => ligado });
    mundo.tochaNaMao(4.5, 7.5, 8.5, 1);
    mundo.particles.spawn(4, 7, 8, ID.STONE);
    assert.equal(mundo.particles.spawnHitChips({ point: PONTO, ny: 1, type: ID.STONE }), 0);
    assert.equal(mundo.scene.children.length, 0);
    const materiais = mundo.particles.materialCount;
    mundo.particles.update(1 / 60);
    assert.equal(mundo.particles.materialCount, materiais, 'o update sem partículas não aloca');
    ligado = true;
    mundo.particles.spawn(4, 7, 8, ID.STONE);
    assert.equal(mundo.scene.children.length, 12, 'religou, voltou a quebrar com luz');
    assert.ok(luminancia(mundo.scene.children[0].material.color) > 0);
});

test('sem `readLight` o pool pinta a cor base pura — o contrato das ferramentas e dos testes antigos', () => {
    const scene = new THREE.Scene();
    const particles = createBreakParticleSystem({
        THREE, getScene: () => scene, getBlockColor: () => 0x00ff00, getImmersionAt: () => 0,
    });
    particles.spawn(1, 2, 3, 7);
    assert.equal(scene.children.at(-1).material.color.getHex(), 0x00ff00, 'a cor vem do catálogo');
    particles.spawn(1, 2, 3, null, { color: 0x884422, count: 1, spread: 0 });
    assert.equal(scene.children.at(-1).material.color.getHex(), 0x884422, 'e do bicho, no golpe');
    for (let frame = 0; frame < 30; frame++) particles.update(1 / 60);
    for (const mesh of scene.children) {
        assert.ok([0x00ff00, 0x884422].includes(mesh.material.color.getHex()), 'o update não repinta sem luz');
    }
    particles.clear();
    assert.equal(scene.children.length, 0);
});

// ---------------------------------------------------------------- empacotamento
test('módulo novo no importmap, na casca offline e no jogo', () => {
    const html = ler('index.html');
    const inicio = html.indexOf('<script type="importmap">') + '<script type="importmap">'.length;
    const importmap = JSON.parse(html.slice(inicio, html.indexOf('</script>', inicio)));
    const sw = ler('service-worker.js');
    for (const arquivo of ['world-particle-lighting.js', 'world-break-particles.js']) {
        assert.ok(importmap.imports[`./${arquivo}`], `${arquivo} fora do importmap`);
        assert.ok(sw.includes(`'./${arquivo}'`), `${arquivo} fora do MINIMUM_SHELL`);
    }
    assert.match(sw, /const CACHE_VERSION = 'v\d+';/, 'a casca offline tem versão');

    // O jogo injeta os quatro canais: voxel, céu, tocha da mão e relógio.
    const jogo = ler('src/core/game.js');
    assert.match(jogo, /readLight: \(x, y, z, out\) => sampleVoxelLight\(x, y, z, readObjectLight, out\)/,
        'a luz do voxel entra pela mesma amostragem dos objetos');
    assert.match(jogo, /getSkyState: \(\) => worldSky/, 'o ciclo do dia entra pelo céu');
    assert.match(jogo, /getHeldLight: readParticleHeldLight/, 'a tocha segurada entra pela PointLight da mão');
    assert.match(jogo, /getTime: \(\) => performance\.now\(\) \* 0\.001/, 'e o tremor pelo relógio do jogo');
    assert.match(jogo, /const particleHeldLight = \{ active: false/,
        'o retrato da tocha é reutilizado: nada de objeto novo por quadro');
    assert.match(jogo, /particleHeldLight\.intensity = light\.intensity;/, 'a candela tremulante é a da PointLight real');
});
