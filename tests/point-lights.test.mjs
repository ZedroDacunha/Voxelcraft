import test from 'node:test';
import assert from 'node:assert/strict';

import { BLOCKS, ID } from '../world-catalog.js';
import * as THREE from '../vendor/three/three.module.js';
import { rebuildLocalBlockLight } from '../world-light-region.js';
import {
    HELD_LIGHTS, HELD_LIGHT_WARMTH, heldLightFor, heldLightIntensity, heldLightFlicker,
    heldLightAttenuation, heldLightIrradiance, heldLightReach, heldLightWarmth,
    createHeldPointLight, updateHeldPointLight,
} from '../world-point-lights.js';

// ---------------------------------------------------------------- referência
// Parede de túnel das medições: pedra (`stonePixel` ≈ 124/255 → albedo linear
// 0,201) no breu — a sombra de voxel 0,18 do mesher — com incidência
// perpendicular. "Legível" = 20× o piso do hemiLight noturno (0,22,
// world-sky.js) sobre essa parede. O mesmo critério na tocha colocada dá 12,45
// blocos; o nível 14 de `BLOCKS[TORCH]` some no 13º bloco.
const ALBEDO_PEDRA = 0.201;
const ALBEDO_CLARO = 0.672;   // areia seca (paleta média de `sandPixel`)
const SOMBRA_BREU = 0.18;
const linear = hex => new THREE.Color(hex);
const bit8 = linear_ => {
    const c = Math.min(1, Math.max(0, linear_));
    return Math.round((c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055) * 255);
};
const hemiParede = (ceu, chao, intensidade) => {
    const c = linear(ceu).multiplyScalar(intensidade), g = linear(chao).multiplyScalar(intensidade);
    return [(c.r + g.r) / 2, (c.g + g.g) / 2, (c.b + g.b) / 2]; // parede vertical: mistura 50/50
};
const NOITE = hemiParede(0x2a3d66, 0x161f33, 0.22);
const DIA = hemiParede(0xffffff, 0x444444, 0.8);
const SOL = 0.62 * 0.408;     // sol do meio-dia numa parede vertical voltada a ele
const PISO_BREU = NOITE[1] / Math.PI * ALBEDO_PEDRA * SOMBRA_BREU;
const LEGIVEL = 20 * PISO_BREU;
const verdeDaMao = (spec, candela, d) =>
    heldLightIrradiance(spec, candela, d) * linear(spec.color).g / Math.PI * ALBEDO_PEDRA * SOMBRA_BREU;
const vermelhoDaMao = (spec, candela, d, albedo, sombra) =>
    heldLightIrradiance(spec, candela, d) * linear(spec.color).r / Math.PI * albedo * sombra;
const pisoDeIrradiancia = spec =>
    LEGIVEL * Math.PI / (ALBEDO_PEDRA * SOMBRA_BREU * linear(spec.color).g);
/** Pico real do tremor (envelope amostrado em 200 s), para medir o pior caso. */
function picoDoTremor() {
    let pico = 0;
    for (let i = 0; i < 40000; i++) pico = Math.max(pico, heldLightFlicker(i * 0.005));
    return pico;
}
// A luz fica em `offset` no espaço da câmera; uma parede reta à frente, a W
// blocos do olho, está a esta distância da chama. O deslocamento lateral (x, y)
// é o piso geométrico: a chama nunca encosta na parede que se está olhando.
const distanciaDaChama = (spec, W) =>
    Math.hypot(Math.max(0, W + spec.offset.z), Math.hypot(spec.offset.x, spec.offset.y));
const pisoGeometrico = spec => Math.hypot(spec.offset.x, spec.offset.y);

/** Alcance real da tocha colocada: BFS de níveis do jogo num corredor de ar. */
function alcanceDaTochaColocada() {
    const celulas = new Map();
    const chave = x => `${x},40,0`;
    for (let x = -20; x <= 20; x++) celulas.set(chave(x), { type: x === 0 ? ID.TORCH : 0, light: 0 });
    rebuildLocalBlockLight({
        x: 0, y: 40, z: 0,
        read: (x, y, z) => celulas.get(`${x},${y},${z}`) ?? null,
        emission: type => BLOCKS[type]?.light ?? 0,
        attenuation: type => (type === 0 || BLOCKS[type]?.solid === false ? 1 : 0),
        write: (x, y, z, value) => { celulas.get(chave(x)).light = value; },
    });
    let ultimo = 0;
    const niveis = [];
    for (let x = 1; x <= 20; x++) {
        const { light } = celulas.get(chave(x));
        niveis.push(light);
        if (light >= 1) ultimo = x;
    }
    return { ultimo, niveis };
}

// ---------------------------------------------- luz do item na mão

test('tocha e lanterna iluminam; o resto não', () => {
    assert.ok(heldLightFor(ID.TORCH), 'a tocha ilumina');
    assert.ok(heldLightFor(ID.MOFIM_LANTERN), 'a lanterna ilumina');
    // Os cogumelos da Etapa 2 **também** iluminam na mão — fraco e da cor
    // deles — então saíram da lista do "não ilumina" e ganharam o próprio teste
    // (glow-mushrooms.test.mjs). O resto continua apagado.
    for (const other of [undefined, null, 0, ID.STONE, ID.PLANKS, ID.MOFIM_DUST, ID.COBBLE]) {
        assert.equal(heldLightFor(other), null, `${other} não ilumina`);
    }
    for (const mushroom of [ID.RED_GLOW_MUSHROOM, ID.BLUE_GLOW_MUSHROOM]) {
        const spec = heldLightFor(mushroom);
        assert.ok(spec, `${mushroom} ilumina fraco na mão`);
        assert.ok(spec.base < heldLightFor(ID.TORCH).base * 0.2, 'bem mais fraco que a tocha');
        assert.ok(spec.distance < heldLightFor(ID.TORCH).distance, 'e de alcance curto');
    }
});

test('a lanterna é mais firme e alcança mais que a tocha', () => {
    const torch = heldLightFor(ID.TORCH);
    const lantern = heldLightFor(ID.MOFIM_LANTERN);
    assert.ok(lantern.distance > torch.distance, 'a lanterna joga a luz mais longe');
    assert.ok(lantern.flicker < torch.flicker, 'e tremula menos (pó, não chama)');
    assert.notEqual(lantern.color, torch.color, 'tonalidades diferentes');
    for (const spec of HELD_LIGHTS.values()) {
        const { x, y, z } = spec.offset;
        assert.ok(z < 0, 'a luz fica à frente da câmera');
        assert.ok(y < 0, 'e um pouco abaixo do olho, na altura do objeto');
        assert.ok(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z));
        assert.ok(Number.isFinite(spec.base) && spec.base > 0, 'candela positiva');
        assert.ok(Number.isFinite(spec.decay) && spec.decay > 0, 'decaimento válido');
        assert.ok(Number.isFinite(spec.distance) && spec.distance > 0, 'corte válido');
    }
});

test('a intensidade da mão respira em volta da base', () => {
    const torch = heldLightFor(ID.TORCH);
    let min = Infinity, max = -Infinity;
    for (let i = 0; i < 400; i++) {
        const value = heldLightIntensity(torch, i * 0.013);
        min = Math.min(min, value);
        max = Math.max(max, value);
    }
    assert.ok(min > 0.6, `nunca apaga (min ${min.toFixed(2)})`);
    assert.ok(max < torch.base + torch.flicker * 1.5, 'nem estoura');
    assert.ok(max - min > 0.05, 'e tremula de verdade');

    // A lanterna varia bem menos que a tocha no mesmo intervalo.
    const lantern = heldLightFor(ID.MOFIM_LANTERN);
    const ranges = spec => {
        let lo = Infinity, hi = -Infinity;
        for (let i = 0; i < 400; i++) {
            const v = heldLightIntensity(spec, i * 0.013);
            lo = Math.min(lo, v); hi = Math.max(hi, v);
        }
        return hi - lo;
    };
    assert.ok(ranges(lantern) < ranges(torch));
    assert.equal(heldLightIntensity(null, 1), 0, 'sem item, sem luz');
    assert.equal(heldLightFlicker(Number.NaN), heldLightFlicker(0), 'tempo inválido cai em t=0');
    assert.ok(Number.isFinite(heldLightIntensity(torch, Number.NaN)), 'nunca devolve NaN');
});

// ---------------------------------------------- calibração do alcance

test('a tocha colocada continua intacta e alcança mais que a luz da mão', () => {
    const { ultimo, niveis } = alcanceDaTochaColocada();
    assert.equal(BLOCKS[ID.TORCH].light, 14, 'a emissão da tocha colocada não muda');
    assert.equal(ultimo, 13, 'o nível 14 caminha 13 blocos no ar');
    for (const [i, nivel] of niveis.entries()) {
        assert.equal(nivel, Math.max(0, 13 - i), `cai 1 por bloco (${i + 1} blocos de distância)`);
    }

    const torch = heldLightFor(ID.TORCH);
    const lantern = heldLightFor(ID.MOFIM_LANTERN);
    const alcanceTocha = heldLightReach(torch, torch.base, pisoDeIrradiancia(torch));
    const alcanceLanterna = heldLightReach(lantern, lantern.base, pisoDeIrradiancia(lantern));
    assert.ok(alcanceTocha < ultimo, 'a equipada fica aquém da colocada');
    assert.ok(alcanceLanterna > alcanceTocha, 'a lanterna alcança mais que a tocha');
    const razao = alcanceTocha / ultimo;
    assert.ok(razao >= 0.65 && razao <= 0.75,
        `alcance da mão em 65–75% da colocada (${alcanceTocha.toFixed(2)} de ${ultimo} = ${(razao * 100).toFixed(1)}%)`);
    assert.ok(alcanceTocha >= 7 && alcanceTocha <= 10,
        `visibilidade confortável à frente (${alcanceTocha.toFixed(2)} blocos da chama)`);
    for (const spec of [torch, lantern]) {
        assert.ok(spec.distance > alcanceTocha, 'o corte fica além do alcance útil (sem degrau visível)');
        assert.ok(spec.decay < 2, 'decaimento mais suave que o físico (1/d²)');
        assert.ok(spec.decay > 0.5, 'mas ainda com gradiente (não é névoa uniforme)');
    }
});

test('o halo da mão cai devagar, sem buraco depois de 3–4 blocos', () => {
    const torch = heldLightFor(ID.TORCH);
    const em = W => verdeDaMao(torch, torch.base, distanciaDaChama(torch, W));
    const marcos = [1, 1.5, 2, 3, 4, 6, 8, 9, 10, 12];
    for (let i = 1; i < marcos.length; i++) {
        assert.ok(em(marcos[i]) < em(marcos[i - 1]), `monótono até ${marcos[i]} blocos`);
    }
    // Com decay 2 e distance 7 estas razões eram 0,18 / 0,14 / 0,20 / 0,00.
    assert.ok(em(2) / em(1) >= 0.40, `a 2 blocos resta ${(em(2) / em(1) * 100).toFixed(0)}% de 1 bloco`);
    assert.ok(em(4) / em(2) >= 0.40, `a 4 blocos resta ${(em(4) / em(2) * 100).toFixed(0)}% de 2`);
    assert.ok(em(6) / em(4) >= 0.50, `a 6 blocos resta ${(em(6) / em(4) * 100).toFixed(0)}% de 4`);
    assert.ok(em(8) / em(6) >= 0.50, `a 8 blocos resta ${(em(8) / em(6) * 100).toFixed(0)}% de 6`);
    assert.ok(em(8) >= LEGIVEL, 'a 8 blocos à frente a parede ainda é legível no breu');
    assert.ok(bit8(em(9) + PISO_BREU) - bit8(PISO_BREU) >= 3,
        'a 9 blocos o halo ainda move o verde em pelo menos 3/255');
});

test('a 1–2 blocos a parede ganha relevo quente sem estourar', () => {
    const pico = picoDoTremor();
    // Tocha e lanterna: as duas luzes de **trabalho** que precisam segurar a
    // parede clara sem estourar. O cogumelo é um brilho fraco de cor (~11% da
    // candela) e tem o próprio teste de calibração em glow-mushrooms.test.mjs;
    // ele nunca chega perto destes limites.
    for (const spec of [heldLightFor(ID.TORCH), heldLightFor(ID.MOFIM_LANTERN)]) {
        const piso = pisoGeometrico(spec);
        const picoCandela = spec.base + spec.flicker * pico;
        assert.ok(piso >= 0.5, `o deslocamento lateral segura a chama a ${piso.toFixed(2)} bloco da parede à frente`);
        // Pedra (o caso real de mineração e dos espeleotemas): nunca satura,
        // nem a 15 cm da chama, nem no pico do tremor.
        for (const d of [piso, 0.30, 0.15]) {
            const dia = bit8(vermelhoDaMao(spec, picoCandela, d, ALBEDO_PEDRA, 1) + DIA[0] / Math.PI * ALBEDO_PEDRA);
            assert.ok(dia <= 244, `pedra clara a ${d} blocos não satura (${dia}/255)`);
            const breu = bit8(vermelhoDaMao(spec, picoCandela, d, ALBEDO_PEDRA, SOMBRA_BREU) + NOITE[0] / Math.PI * ALBEDO_PEDRA * SOMBRA_BREU);
            assert.ok(breu <= 244, `pedra no breu a ${d} blocos não satura (${breu}/255)`);
        }
        // Textura clara: segura no piso geométrico, com sol e no pico do tremor.
        const clara = vermelhoDaMao(spec, picoCandela, piso, ALBEDO_CLARO, 1) + (DIA[0] + SOL) / Math.PI * ALBEDO_CLARO;
        assert.ok(bit8(clara) <= 250, `areia sob sol no pico fica em ${bit8(clara)}/255, âmbar e não branco`);
        assert.ok(bit8(vermelhoDaMao(spec, spec.base, piso, ALBEDO_CLARO, 1) + DIA[0] / Math.PI * ALBEDO_CLARO) <= 244,
            'areia sob o hemiLight do dia não passa do limite de arte (245)');
        // E o relevo existe: a parede a 1 bloco sai do breu sem virar um branco.
        const relevo = bit8(verdeDaMao(spec, spec.base, distanciaDaChama(spec, 1)) + PISO_BREU);
        assert.ok(relevo >= 30 && relevo <= 200, `parede a 1 bloco no breu lê quente e inteira (${relevo}/255)`);
    }
});

test('a cor da mão é o núcleo âmbar-dourado da tocha colocada', () => {
    const torch = heldLightFor(ID.TORCH);
    assert.equal(torch.color, 0xffcf87, '#ffcf87, o núcleo quente de voxelWarmLight(1.0)');
    const cor = linear(torch.color);
    assert.ok(Math.abs(cor.r - 1) < 1e-3 && Math.abs(cor.g - 0.624) < 1e-3 && Math.abs(cor.b - 0.242) < 1e-3,
        `mesma cromática da luz quente cozida (linear ${cor.r.toFixed(3)}/${cor.g.toFixed(3)}/${cor.b.toFixed(3)})`);
    assert.equal(heldLightFor(ID.MOFIM_LANTERN).color, 0xffdc9a, 'a lanterna segue mais pálida');
});

test('o calor do avatar acompanha a candela sem encostar no teto', () => {
    const pico = picoDoTremor();
    // Tocha e lanterna: o avatar e a manga ficam no âmbar cheio. O cogumelo
    // brilha bem menos por projeto (a mão não pode virar um lustre) e a
    // calibração dele mora em glow-mushrooms.test.mjs.
    for (const spec of [heldLightFor(ID.TORCH), heldLightFor(ID.MOFIM_LANTERN)]) {
        let lo = Infinity, hi = -Infinity;
        for (let i = 0; i < 4000; i++) {
            const calor = heldLightWarmth(heldLightIntensity(spec, i * 0.005));
            lo = Math.min(lo, calor); hi = Math.max(hi, calor);
        }
        assert.ok(lo > 0.5, `braço e item nunca apagam (${lo.toFixed(3)})`);
        assert.ok(hi <= HELD_LIGHT_WARMTH.max + 1e-12, `nunca saturam no teto (${hi.toFixed(3)} de ${HELD_LIGHT_WARMTH.max})`);
        assert.ok(hi - lo > 0.02, `o tremor chega ao avatar (${(hi - lo).toFixed(3)})`);
        assert.ok(heldLightWarmth(spec.base + spec.flicker * 1.5) <= HELD_LIGHT_WARMTH.max,
            'nem um pico além do envelope estoura o calor');
    }
    assert.equal(heldLightWarmth(0), 0, 'sem luz equipada, sem calor');
    assert.equal(heldLightWarmth(Number.NaN), 0, 'candela inválida não vaza');
});

test('a atenuação reproduz o ramo físico do three', () => {
    assert.equal(heldLightAttenuation(0, 2, 3), 1 / 9, 'sem corte, só 1/d^decay');
    assert.equal(heldLightAttenuation(13.5, 0.82, 13.5), 0, 'o corte zera no raio');
    assert.ok(heldLightAttenuation(13.5, 0.82, 13.4) > 0, 'e é contínuo antes dele');
    assert.ok(Math.abs(heldLightAttenuation(7, 2, 0.05) - 100) < 1e-4, 'o three limita a atenuação a 1/0,01');
    assert.equal(heldLightIrradiance(null, 2, 1), 0, 'sem item, sem irradiância');
    assert.equal(heldLightReach(null, 2, 0.1), 0, 'e sem alcance');
});

test('a luz da mão permanece única e estável ao guardar, equipar e mergulhar', () => {
    const scene=new THREE.Scene(), camera=new THREE.PerspectiveCamera();
    const light=createHeldPointLight(THREE,scene);
    assert.ok(light.isPointLight && light.castShadow===false && light.intensity===0);
    assert.equal(light.visible,true,'começa visível e nunca é escondida');
    for(const [id,underwater,active] of [[ID.TORCH,false,true],[ID.STONE,false,false],[ID.MOFIM_LANTERN,false,true],[ID.TORCH,true,false]]){
        updateHeldPointLight(light,camera,id,underwater,1);
        assert.equal(light.intensity>0,active);
        assert.equal(light.visible,true,'a quantidade de luz nunca muda por .visible');
        assert.deepEqual(scene.children,[light]);
        const spec=heldLightFor(id);
        if(active&&spec&&!underwater){
            assert.equal(light.distance,spec.distance,'o corte acompanha o item');
            assert.equal(light.decay,spec.decay,'o decaimento acompanha o item');
            assert.equal(light.color.getHex(),spec.color,'e a cor também');
        }
    }
    updateHeldPointLight(light,camera,ID.STONE,false,1);
    assert.equal(light.intensity,0,'guardada, a candela é zero e a luz continua na cena');
});
