// Tempestade e relâmpagos — Parte 1.1.
//
// Três camadas, de dentro para fora:
//
// 1. O **clima** ([[world-rain.js]]): três estados (`clear`/`rain`/`storm`), a
//    rampa da tempestade e a chuva que acelera e inclina com ela.
// 2. Os **relâmpagos** ([[world-storm.js]]): módulo puro — agendamento,
//    envelope multi-pulso, distância/azimute/raio determinísticos e a fila que
//    a Parte 1.2 vai drenar para o trovão.
// 3. O **céu** ([[world-sky.js]]): o clarão na luz difusa e no fundo, e o raio
//    desenhado num buffer fixo, sem alocar no laço de quadro.
//
// O determinismo é requisito, não conveniência: dois mundos com a mesma semente
// veem os mesmos relâmpagos, e o teste pode afirmar números exatos.
import test from 'node:test';
import assert from 'node:assert/strict';

import * as THREE from '../vendor/three/three.module.js';
import { clamp01, smoothstep, mulberry32 } from '../world-math.js';
import {
    createRainWeather, createWorldRain, STORM_RISE_SECONDS, STORM_FALL_SECONDS, WEATHER_MODES,
    weatherModeOf,
} from '../src/world/world-rain.js';
import {
    createStormLightningSystem, createFlashEnvelope, createBoltShape, flashIntensityAt, pulseAt,
    STORM_FLASH_THRESHOLD, LIGHTNING_INTERVAL_MIN, LIGHTNING_INTERVAL_MAX,
    LIGHTNING_DISTANCE_MIN, LIGHTNING_DISTANCE_MAX, FLASH_MIN_SECONDS, FLASH_MAX_SECONDS,
} from '../src/world/world-storm.js';
import { createWorldSkySystem } from '../world-sky.js';
import { runChatCommand, WEATHER_WORDS } from '../world-chat-commands.js';
import { completionsFor, createChatCompleter } from '../world-chat-completion.js';
import { GAME_SETTING_FIELDS, DEFAULT_GAME_SETTINGS } from '../world-game-settings.js';

const FRAME = 1 / 60;

// ---------------------------------------------------------------------------
// 1. Clima: transição suave para `storm`
// ---------------------------------------------------------------------------

test('o clima tem três estados e `thunder`/`tempestade` caem em `storm`', () => {
    assert.deepEqual([...WEATHER_MODES], ['rain', 'storm', 'clear', 'auto']);
    assert.equal(weatherModeOf('thunder'), 'storm');
    assert.equal(weatherModeOf('storm'), 'storm');
    assert.equal(weatherModeOf('rain'), 'rain');
    // `tempestade` é palavra do `/clima` (traduzida na tabela do chat), não do
    // sistema puro — o teste 4.1 cobre essa metade.
    assert.equal(weatherModeOf('tempestade'), null);
    assert.equal(weatherModeOf('clear'), 'clear');
    assert.equal(weatherModeOf('auto'), 'auto');
    assert.equal(weatherModeOf('tornado'), null, 'modo desconhecido não vira estado');
});

test('a tempestade sobe devagar e a chuva chega ao máximo junto', () => {
    const weather = createRainWeather(7);
    assert.equal(weather.stormIntensity, 0);
    weather.set('storm');
    assert.equal(weather.mode, 'storm');
    // Logo de cara nada mudou: a rampa existe justamente para não haver estalo.
    weather.step(FRAME);
    assert.ok(weather.stormIntensity < 0.01, 'a tempestade não aparece num quadro');
    // Chuva: cinco segundos até o máximo, como sempre foi.
    for (let i = 0; i < 60 * 6; i++) weather.step(FRAME);
    assert.equal(weather.intensity, 1, 'tempestade implica chuva máxima');
    // Tempestade: rampa própria, mais lenta que a chuva.
    const afterSix = weather.stormIntensity;
    assert.ok(afterSix > 0.2 && afterSix < 1, `meio da rampa (${afterSix.toFixed(2)})`);
    // Doze segundos depois do comando, a rampa fechou.
    for (let i = 0; i < 60 * STORM_RISE_SECONDS; i++) weather.step(FRAME);
    assert.equal(weather.stormIntensity, 1, 'a tempestade chega ao máximo');
});

test('dissipar é mais lento que formar, e o estado volta a `rain`/`clear`', () => {
    const weather = createRainWeather(3);
    weather.set('storm');
    for (let i = 0; i < 60 * 30; i++) weather.step(FRAME);
    assert.equal(weather.stormIntensity, 1);
    weather.set('rain');
    weather.step(FRAME);
    // Metade da rampa: a nuvem de trovoada já afinou, mas não sumiu.
    for (let i = 0; i < 60 * (STORM_FALL_SECONDS / 2); i++) weather.step(FRAME);
    assert.ok(Math.abs(weather.stormIntensity - 0.5) < 0.02, `meia rampa (${weather.stormIntensity.toFixed(2)})`);
    for (let i = 0; i < 60 * (STORM_FALL_SECONDS / 2 + 1); i++) weather.step(FRAME);
    assert.equal(weather.stormIntensity, 0);
    assert.equal(weather.mode, 'rain', 'sem tempestade, ainda chove');
    weather.set('clear');
    for (let i = 0; i < 60 * 8; i++) weather.step(FRAME);
    assert.equal(weather.intensity, 0);
    assert.equal(weather.mode, 'clear');
    // A rampa de dissipação é maior que a de formação — é o contrato do módulo.
    assert.ok(STORM_FALL_SECONDS > STORM_RISE_SECONDS);
});

test('a chuva comum evolui para tempestade às vezes e volta sozinha', () => {
    // "Ocasionalmente" é propriedade da **frente de chuva**, não do relógio:
    // medir por 900 s de jogo em 60 sementes daria 100% (cada semente passa por
    // umas dez frentes). O que se mede aqui é a taxa por frente.
    let frentes = 0, viraram = 0;
    for (let seed = 0; seed < 400; seed++) {
        const weather = createRainWeather(seed);
        let anterior = weather.intensity > 0;
        let dentroDeTempestade = false;
        // Uma hora de jogo em passos de 1 s: várias frentes por semente.
        for (let i = 0; i < 3600; i++) {
            weather.step(1);
            const chovendo = weather.intensity > 0.02;
            if (chovendo && !anterior) {
                frentes++;
                if (weather.stormIntensity > 0) viraram++;
            }
            anterior = chovendo;
            // Toda tempestade natural tem de dissipar: com o alvo em 0 a nuvem
            // desce pela rampa e o modo volta a `rain` (nunca fica em `storm`).
            if (weather.stormIntensity > 0.7) {
                dentroDeTempestade = true;
            } else if (dentroDeTempestade && weather.stormIntensity === 0) {
                // A tempestade dissipou. O estado que sobra depende da chuva: se
                // a frente ainda está de pé, é `rain`; se secou junto, `clear`.
                // O que não pode é continuar `storm`.
                assert.notEqual(weather.mode, 'storm', `semente ${seed}: a tempestade dissipou`);
                dentroDeTempestade = false;
            }
        }
    }
    assert.ok(frentes > 1000, `frentes suficientes para medir (${frentes})`);
    const taxa = viraram / frentes;
    assert.ok(taxa > 0.02, `alguma frente vira tempestade (${(taxa * 100).toFixed(1)}%)`);
    assert.ok(taxa < 0.25, `nem toda frente vira tempestade — é "ocasionalmente" (${(taxa * 100).toFixed(1)}%)`);
});

test('seguir o anfitrião não inventa relâmpago quando o pacote não traz `storm`', () => {
    const weather = createRainWeather(11);
    weather.follow(1);
    for (let i = 0; i < 60 * 10; i++) weather.step(FRAME);
    assert.equal(weather.intensity, 1);
    assert.equal(weather.stormIntensity, 0, 'chuva forte de anfitrião antigo não é tempestade');
    weather.follow(1, 0.6);
    for (let i = 0; i < 60 * 20; i++) weather.step(FRAME);
    assert.ok(weather.stormIntensity > 0.5, 'com `storm` no pacote, a tempestade acompanha');
});

test('a tempestade inclina e acelera as gotas sem alocar no laço', () => {
    // O sistema de chuva pede a textura do atlas ao nascer; fora do navegador
    // basta um canvas falso — a física das gotas não toca nele.
    const anterior = globalThis.document;
    globalThis.document = {
        createElement: () => ({
            width: 0, height: 0,
            getContext: () => ({
                fillRect() {}, fillStyle: '', createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
                putImageData() {}, drawImage() {}, getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }),
            }),
        }),
    };
    try {
        return verificarGotas();
    } finally {
        if (anterior === undefined) delete globalThis.document;
        else globalThis.document = anterior;
    }
});

function verificarGotas() {
    const scene = new THREE.Scene();
    // Sem altura de teto: todas as gotas ficam visíveis, nada é descartado.
    const rain = createWorldRain({ scene, seed: 5, readCeiling: () => Infinity });
    const eye = { x: 0, y: 40, z: 0 };
    const dropAttr = rain.mesh.geometry.getAttribute('rainDrop');
    // Um quadro parado: as gotas nascem em volta do olho.
    rain.update(0, eye, 2, 1, 1, 0.2, 0.1, 0);
    assert.ok(rain.mesh.geometry.instanceCount > 0);
    const before = Float32Array.from(dropAttr.array.subarray(0, 4 * 40));
    // O mesmo quadro, agora em tempestade: o vento é o mesmo do chamador, mas o
    // sistema multiplica o deslocamento das gotas.
    rain.update(0.1, eye, 2, 1, 1, 0.2, 0.1, 1);
    const after = dropAttr.array;
    let deslocou = 0;
    for (let i = 0; i < 40; i++) {
        if (Math.abs(after[i * 4] - before[i * 4]) > 1e-6 || Math.abs(after[i * 4 + 2] - before[i * 4 + 2]) > 1e-6) deslocou++;
    }
    assert.ok(deslocou > 0, 'as gotas andam com o vento da tempestade');
    // Nenhum buffer novo: os arrays são os mesmos objetos do primeiro quadro.
    assert.equal(rain.mesh.geometry.getAttribute('rainDrop').array, dropAt(rain.mesh));
    function dropAt(mesh) { return mesh.geometry.getAttribute('rainDrop').array; }
}

// ---------------------------------------------------------------------------
// 2. Relâmpagos: envelope multi-pulso
// ---------------------------------------------------------------------------

test('o envelope tem clarão principal e um ou dois repiques', () => {
    for (const seed of [1, 2, 3, 17, 99]) {
        const random = mulberry32(seed);
        const envelope = createFlashEnvelope(random);
        const pulses = envelope.pulses;
        assert.ok(pulses.length === 2 || pulses.length === 3, `seed ${seed}: 1–2 repiques`);
        assert.equal(pulses[0].at, 0, 'o principal começa no instante zero');
        for (let i = 1; i < pulses.length; i++) {
            assert.ok(pulses[i].at > pulses[i - 1].at, 'os repiques vêm depois, em ordem');
            assert.ok(pulses[i].peak < pulses[0].peak, 'cada repique é mais fraco que o principal');
        }
        assert.ok(envelope.duration >= FLASH_MIN_SECONDS && envelope.duration <= FLASH_MAX_SECONDS + 1e-9,
            `seed ${seed}: duração ${envelope.duration.toFixed(3)}s na janela de 0,25–0,45s`);
    }
});

test('a intensidade sobe no pulso principal e cai até sumir', () => {
    const envelope = createFlashEnvelope(mulberry32(42));
    assert.equal(flashIntensityAt(envelope, -1), 0, 'antes do raio não há clarão');
    const pico = flashIntensityAt(envelope, 0);
    assert.ok(pico > 0.8, 'o principal abre forte');
    // Entre o principal e o primeiro repique o clarão não pode sumir de vez:
    // é isso que o olho lê como "relâmpago", e não como três piscas avulsos.
    const meio = (envelope.pulses[0].at + envelope.pulses[1].at) / 2;
    assert.ok(flashIntensityAt(envelope, meio) > 0.05, 'o clarão respira entre os pulsos');
    // Depois do envelope, zero — o céu pode desligar o raio sem resíduo.
    assert.equal(flashIntensityAt(envelope, envelope.duration + 0.5), 0);
    // O pulso isolado é monotônico: só decai.
    let anterior = Infinity;
    for (let t = 0; t < 0.06; t += 0.002) {
        const atual = pulseAt(t, 0.02);
        assert.ok(atual <= anterior, 'decay nunca sobe');
        anterior = atual;
    }
});

test('cada relâmpago sorteia distância, azimute e raio dentro das faixas', () => {
    const system = createStormLightningSystem({ seed: 1234 });
    const vistos = [];
    // Bombeia até 20 relâmpagos, forçando a tempestade no máximo.
    for (let i = 0; i < 60 * 60 * 12 && vistos.length < 20; i++) {
        system.update(FRAME, 1);
        for (const trigger of system.consumeTriggeredLightnings()) vistos.push(trigger);
    }
    assert.equal(vistos.length, 20, 'a tempestade produz relâmpagos em sequência');
    for (const trigger of vistos) {
        assert.ok(trigger.distance >= LIGHTNING_DISTANCE_MIN && trigger.distance <= LIGHTNING_DISTANCE_MAX,
            `distância ${trigger.distance.toFixed(1)} na faixa de 35–260`);
        assert.ok(trigger.azimuth >= 0 && trigger.azimuth < Math.PI * 2, 'azimute no círculo inteiro');
        // A intensidade cresce com a proximidade: é o que o céu usa para o brilho
        // e o que o trovão da 1.2 vai usar para o volume.
        const perto = trigger.distance <= LIGHTNING_DISTANCE_MIN + 1;
        const longe = trigger.distance >= LIGHTNING_DISTANCE_MAX - 1;
        if (perto) assert.ok(trigger.intensity > 0.95, 'perto é mais forte');
        if (longe) assert.ok(trigger.intensity < 0.6, 'longe é mais fraco');
    }
    // O formato do raio acompanha: o `current` traz o do relâmpago em curso.
    assert.ok(system.current.shape.main.length > 0);
});

test('os intervalos entre relâmpagos ficam entre 6 e 18 segundos', () => {
    const system = createStormLightningSystem({ seed: 2024 });
    let desde = 0, ultimo = 0;
    const intervalos = [];
    for (let i = 0; i < 60 * 300; i++) {
        system.update(FRAME, 1);
        desde += FRAME;
        if (system.consumeTriggeredLightnings().length) {
            if (ultimo) intervalos.push(desde);
            desde = 0; ultimo = 1;
        }
    }
    assert.ok(intervalos.length > 10, 'tempo suficiente para vários raios');
    for (const intervalo of intervalos) {
        assert.ok(intervalo >= LIGHTNING_INTERVAL_MIN - 0.05 && intervalo <= LIGHTNING_INTERVAL_MAX + 0.05,
            `intervalo ${intervalo.toFixed(2)}s fora da janela de 6–18s`);
    }
    // E não é um metrônomo: os intervalos variam.
    assert.ok(new Set(intervalos.map(v => v.toFixed(1))).size > 3, 'os intervalos são variáveis');
});

test('sem tempestade não há relâmpago, nem clarão residual', () => {
    const system = createStormLightningSystem({ seed: 5 });
    // Chuva comum (abaixo do limiar): passa muito tempo e nada acontece.
    for (let i = 0; i < 60 * 120; i++) system.update(FRAME, STORM_FLASH_THRESHOLD - 0.01);
    assert.equal(system.consumeTriggeredLightnings().length, 0);
    assert.equal(system.flash, 0);
    // Acende: aparece raio.
    let disparou = false;
    for (let i = 0; i < 60 * 30 && !disparou; i++) {
        system.update(FRAME, 1);
        disparou = system.consumeTriggeredLightnings().length > 0;
    }
    assert.ok(disparou, 'com tempestade, dispara');
    // Apaga no meio do clarão: o clarão morre na hora.
    for (let i = 0; i < 5; i++) system.update(FRAME, 1);
    assert.ok(system.flash >= 0, 'há clarão em curso');
    system.update(FRAME, 0);
    assert.equal(system.flash, 0, 'céu limpo não mantém clarão');
});

test('a mesma semente dá os mesmos relâmpagos, e sementes diferentes não', () => {
    const rodar = seed => {
        const system = createStormLightningSystem({ seed });
        const out = [];
        for (let i = 0; i < 60 * 200 && out.length < 6; i++) {
            system.update(FRAME, 1);
            for (const t of system.consumeTriggeredLightnings()) out.push([t.distance, t.azimuth, t.intensity]);
        }
        return out;
    };
    assert.deepEqual(rodar(77), rodar(77), 'mesma semente, mesmos raios');
    assert.notDeepEqual(rodar(77), rodar(78), 'sementes diferentes, raios diferentes');
});

test('o conforto visual suaviza o pico sem mudar o relógio do relâmpago', () => {
    const normal = createStormLightningSystem({ seed: 8 });
    const suave = createStormLightningSystem({ seed: 8, comfort: 0.5 });
    let picoNormal = 0, picoSuave = 0, disparoNormal = -1, disparoSuave = -1;
    for (let i = 0; i < 60 * 120; i++) {
        normal.update(FRAME, 1);
        suave.update(FRAME, 1);
        if (disparoNormal < 0 && normal.consumeTriggeredLightnings().length) disparoNormal = i;
        if (disparoSuave < 0 && suave.consumeTriggeredLightnings().length) disparoSuave = i;
        normal.consumeTriggeredLightnings(); suave.consumeTriggeredLightnings();
        picoNormal = Math.max(picoNormal, normal.flash);
        picoSuave = Math.max(picoSuave, suave.flash);
    }
    assert.equal(disparoNormal, disparoSuave, 'o raio acontece no mesmo instante');
    assert.ok(picoNormal > 0.8, 'normal abre quase inteiro');
    assert.ok(picoSuave <= picoNormal * 0.55, `suave corta o pico (${picoSuave.toFixed(2)} vs ${picoNormal.toFixed(2)})`);
    // O ajuste vale na hora, no relâmpago que já está no ar.
    suave.setComfort(1);
    assert.equal(suave.comfort, 1);
    suave.setComfort(-5);
    assert.equal(suave.comfort, 0, 'conforto fica preso em 0..1');
});

test('o raio é determinístico e cabe no buffer do céu', () => {
    // O céu reserva 256 vértices; o formato do módulo puro nunca pode passar.
    for (let seed = 0; seed < 200; seed++) {
        const shape = createBoltShape(mulberry32(seed));
        const vertices = shape.main.length / 3;
        assert.ok(vertices >= 9 * 2 && vertices <= 15 * 2, `seed ${seed}: tronco com ${vertices / 2} segmentos`);
        // Pares consecutivos: o fim de um segmento é o começo do seguinte.
        for (let i = 0; i < vertices - 2; i += 2) {
            const fim = i * 3 + 3, comeco = (i + 2) * 3;
            assert.equal(shape.main[fim], shape.main[comeco], `seed ${seed}: raio contínuo em x`);
            assert.equal(shape.main[fim + 1], shape.main[comeco + 1], `seed ${seed}: raio contínuo em y`);
        }
        assert.ok(shape.branches.length >= 1 && shape.branches.length <= 3, 'um a três ramos');
        let total = vertices;
        for (const branch of shape.branches) total += branch.length / 3;
        assert.ok(total <= 256, `seed ${seed}: ${total} vértices cabem no buffer`);
        // O raio desce (y negativo no fim) e fica na moldura do céu.
        for (let i = 0; i < shape.main.length; i += 3) {
            assert.ok(Math.abs(shape.main[i]) <= 0.81 && Math.abs(shape.main[i + 2]) <= 0.81, 'dentro do quadro');
        }
    }
    assert.deepEqual(
        [...createBoltShape(mulberry32(9)).main],
        [...createBoltShape(mulberry32(9)).main],
        'mesma semente, mesmo raio',
    );
});

test('o quadro sem raio não aloca a fila de disparos', () => {
    // O laço de render chama isto 60 vezes por segundo, mas há ~8 relâmpagos
    // por tempestade: se `consume` criasse um `[]` novo a cada chamada, seriam
    // milhares de arrays por tempestade para nada. O teste exige a **mesma**
    // instância vazia enquanto não há raio.
    const system = createStormLightningSystem({ seed: 21 });
    assert.equal(system.pendingTriggers, 0);
    const vazio1 = system.consumeTriggeredLightnings();
    const vazio2 = system.consumeTriggeredLightnings();
    assert.equal(vazio1, vazio2, 'o vazio é reaproveitado, não um array novo por quadro');
    assert.equal(vazio1.length, 0);
    // Quando há raio, a drenagem devolve o conteúdo e a fila conta zero.
    for (let i = 0; i < 60 * 25 && system.pendingTriggers === 0; i++) system.update(FRAME, 1);
    assert.ok(system.pendingTriggers > 0, 'houve relâmpago na janela');
    const disparos = system.consumeTriggeredLightnings();
    assert.ok(disparos.length > 0);
    assert.equal(system.pendingTriggers, 0, 'depois de drenar, a fila está vazia');
});

test('a fila de disparos é drenada uma vez por relâmpago', () => {
    const system = createStormLightningSystem({ seed: 15 });
    for (let i = 0; i < 60 * 25; i++) system.update(FRAME, 1);
    const primeira = system.consumeTriggeredLightnings();
    assert.ok(primeira.length > 0, 'houve relâmpagos');
    assert.deepEqual(system.consumeTriggeredLightnings(), [], 'a segunda leitura não repete');
    // O disparo carrega exatamente o que a Parte 1.2 do trovão precisa — mais o
    // `physical` da 1.3, que diz se o raio atingiu o terreno ou caiu como
    // template de céu (aqui não há mundo, então é sempre `false`).
    for (const trigger of primeira) {
        assert.deepEqual(Object.keys(trigger).sort(), ['azimuth', 'distance', 'intensity', 'physical']);
        assert.ok(Number.isFinite(trigger.distance) && Number.isFinite(trigger.azimuth) && Number.isFinite(trigger.intensity));
        assert.equal(trigger.physical, false, 'sem mundo, cai no formato de céu');
    }
});

// ---------------------------------------------------------------------------
// 3. Céu: clarão atmosférico e o raio
// ---------------------------------------------------------------------------

function makeSkyScene() {
    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog(0, 1, 100);
    scene.background = new THREE.Color();
    return scene;
}

function makeSky() {
    return createWorldSkySystem({
        THREE, clamp01, smoothstep, mulberry32, skyColor: 0x87ceeb,
        renderDistance: 8, chunkSize: 16,
    });
}

function makeSkyArgs(scene) {
    return {
        scene,
        camera: new THREE.PerspectiveCamera(),
        hemiLight: new THREE.HemisphereLight(),
        sunLight: new THREE.DirectionalLight(),
    };
}

// Roda um céu do zero já com a tempestade e o clarão dados.
function rodarSky(extra) {
    const scene = makeSkyScene();
    const sky = makeSky();
    sky.create(scene);
    const args = makeSkyArgs(scene);
    sky.update({ ...args, worldTime: 0.25, ...extra });
    return { scene, sky, args };
}

test('a tempestade escurece mais que a chuva, no céu e na neblina', () => {
    const chuva = rodarSky({ rainIntensity: 1 });
    const tempestade = rodarSky({ rainIntensity: 1, stormIntensity: 1 });
    assert.ok(tempestade.scene.background.r < chuva.scene.background.r, 'o fundo fica mais escuro');
    assert.ok(tempestade.scene.fog.far < chuva.scene.fog.far, 'a neblina fecha');
    assert.ok(tempestade.args.hemiLight.intensity >= 0, 'a luz difusa continua válida');
    assert.ok(tempestade.args.sunLight.intensity < chuva.args.sunLight.intensity, 'o sol/lua some atrás da nuvem');
    // A rampa acompanha: no meio, fica entre os dois.
    const meio = rodarSky({ rainIntensity: 1, stormIntensity: 0.5 });
    assert.ok(meio.scene.background.r < chuva.scene.background.r);
    assert.ok(meio.scene.background.r > tempestade.scene.background.r);
    // Sem tempestade nada muda em relação à chuva de sempre.
    assert.equal(chuva.sky.storm, 0);
    assert.equal(tempestade.sky.storm, 1);
});

test('o clarão acende a luz difusa e o fundo, e apaga ao terminar', () => {
    // Noite: é onde o relâmpago tem de iluminar o relevo.
    const noite = rodarSky({ worldTime: 0.75 });
    const noiteClarao = rodarSky({ worldTime: 0.75, stormIntensity: 1, flash: 1 });
    assert.ok(noiteClarao.args.hemiLight.intensity > noite.args.hemiLight.intensity * 3,
        'à noite o clarão acende o mundo de verdade');
    assert.ok(noiteClarao.scene.background.r > noite.scene.background.r, 'o céu clareia junto');
    // A cor puxa para o azul-violeta, não para o branco do sol.
    assert.ok(noiteClarao.args.hemiLight.color.b > noiteClarao.args.hemiLight.color.r, 'clarão azulado');
    // O brilho é proporcional ao clarão: metade do pulso, menos luz.
    const meio = rodarSky({ worldTime: 0.75, stormIntensity: 1, flash: 0.5 });
    assert.ok(meio.args.hemiLight.intensity < noiteClarao.args.hemiLight.intensity);
    assert.ok(meio.args.hemiLight.intensity > noite.args.hemiLight.intensity);
    // De dia também acende, mas com menos contraste (o sol já iluminava).
    const dia = rodarSky({ worldTime: 0.25 });
    const diaClarao = rodarSky({ worldTime: 0.25, stormIntensity: 1, flash: 1 });
    assert.ok(diaClarao.args.hemiLight.intensity > dia.args.hemiLight.intensity);
    // E depois do clarão o céu volta exatamente ao que era.
    const depois = rodarSky({ worldTime: 0.75, stormIntensity: 1, flash: 0 });
    assert.ok(Math.abs(depois.args.hemiLight.intensity - rodarSky({ worldTime: 0.75 }).args.hemiLight.intensity) < 1e-9,
        'sem clarão, a luz é a de sempre');
    assert.equal(rodarSky({ flash: 1 }).sky.flash, 1);
    assert.equal(depois.sky.flash, 0);
});

test('o céu não desenha mais o raio: ele virou geometria no mundo (1.3)', () => {
    // Este teste afirmava o contrário: que o céu acendia um `LineSegments` colado
    // na câmera quando o clarão passava de 0,05. Esse raio foi **removido de
    // propósito** na Parte 1.3 — ele não tocava o chão e acompanhava o jogador.
    // O raio agora é geometria sólida em coordenadas de mundo
    // ([[world-lightning-render.js]]), e o céu fica só com o clarão.
    //
    // O contrato novo: seja qual for o clarão, o raio do céu **nunca** aparece.
    const scene = makeSkyScene();
    const sky = makeSky();
    sky.create(scene);
    const args = makeSkyArgs(scene);
    const flash = { rainIntensity: 1, stormIntensity: 1 };
    const bolt = sky.bolt;
    for (const amount of [0, 0.02, 0.5, 1]) {
        sky.update({ ...args, worldTime: 0.25, ...flash, flash: amount });
        assert.equal(bolt.mesh.visible, false,
            `clarão ${amount}: o céu não pode desenhar o raio antigo`);
    }
    // Mesmo com um formato sorteado no buffer, ele continua escondido: o buffer
    // segue existindo só para o teste da 1.1 conferir `drawRange` e o material.
    sky.setBolt(createBoltShape(mulberry32(4)), Math.PI / 3, 80);
    sky.update({ ...args, worldTime: 0.25, ...flash, flash: 1 });
    assert.equal(bolt.mesh.visible, false, 'nem com formato sorteado');
    // E os atributos do material continuam os de um raio de céu — o teste da
    // 1.1 que os confere não perdeu o objeto, só a visibilidade.
    assert.equal(bolt.material.blending, THREE.AdditiveBlending);
    assert.equal(bolt.material.depthWrite, false);
    assert.equal(bolt.material.fog, false);
    // O clarão em si continua existindo no céu: é ele que dá a tempestade.
    assert.ok(sky.flash > 0, 'o clarão atmosférico permanece');
});

test('o buffer do raio tem tamanho fixo — nenhuma alocação por quadro', () => {
    const scene = makeSkyScene();
    const sky = makeSky();
    sky.create(scene);
    const args = makeSkyArgs(scene);
    sky.update({ ...args, worldTime: 0.25, rainIntensity: 1, stormIntensity: 1, flash: 1 });
    const bolt = sky.bolt;
    const geometria = bolt.geometry, posicoes = bolt.attribute.array, material = bolt.material;
    const shape = createBoltShape(mulberry32(6));
    // Um clarão inteiro: 40 quadros variando o pulso e rodeando com a câmera.
    for (let i = 0; i < 40; i++) {
        if (i === 4) sky.setBolt(shape, 1.2, 200);
        args.camera.position.set(i, 30, -i);
        sky.update({ ...args, worldTime: 0.25, rainIntensity: 1, stormIntensity: 1, flash: Math.max(0, 1 - i / 40) });
    }
    assert.equal(sky.bolt.geometry, geometria, 'a geometria é a mesma');
    assert.equal(sky.bolt.material, material, 'o material é o mesmo');
    assert.equal(sky.bolt.attribute.array, posicoes, 'o buffer é o mesmo');
    // Trocar de raio reescreve o mesmo buffer, sem crescer.
    sky.setBolt(createBoltShape(mulberry32(7)), 2.4, 40);
    assert.equal(sky.bolt.attribute.array, posicoes);
    assert.ok(sky.bolt.geometry.drawRange.count <= 256, 'nunca passa do buffer reservado');
});

// ---------------------------------------------------------------------------
// 4. Comandos e Tab
// ---------------------------------------------------------------------------

test('/weather thunder, /weather storm e /clima tempestade acendem a tempestade', () => {
    const weather = createRainWeather(21);
    const ctx = { setWeather: mode => weather.set(mode) };
    for (const comando of ['/weather thunder', '/weather storm', '/clima tempestade']) {
        weather.set('clear');
        const resposta = runChatCommand(comando, ctx);
        assert.equal(resposta.ok, true, `${comando} é aceito`);
        assert.equal(weather.mode, 'storm', `${comando} vira tempestade`);
        assert.match(resposta.messages[0], /tempestade/i, `${comando} responde sobre a tempestade`);
    }
    // Modo desconhecido continua recusado, com o uso na resposta.
    const recusado = runChatCommand('/weather tornado', ctx);
    assert.equal(recusado.ok, false);
    assert.match(recusado.messages[0], /Uso: \/weather/);
});

test('o Tab oferece tempestade nos dois comandos', () => {
    assert.deepEqual(completionsFor('/weather ').matches.map(m => m.insert),
        ['thunder ', 'storm ', 'rain ', 'clear ', 'auto ']);
    assert.deepEqual(completionsFor('/clima ').matches.map(m => m.insert),
        ['tempestade ', 'chuva ', 'limpo ', 'auto ']);
    // O prefixo recorta: `/weather th` → só `thunder`.
    assert.deepEqual(completionsFor('/weather th').matches.map(m => m.insert), ['thunder ']);
    assert.deepEqual(completionsFor('/clima t').matches.map(m => m.insert), ['tempestade ']);
    // A palavra está na tabela que o /help usa — nada digitado fora dela.
    assert.ok(WEATHER_WORDS.weather.includes('thunder'));
    assert.ok(WEATHER_WORDS.weather.includes('storm'));
    assert.ok(WEATHER_WORDS.clima.includes('tempestade'));
    // E o Tab de verdade completa a linha até o espaço final.
    const completer = createChatCompleter();
    assert.equal(completer.complete('/clima temp').text, '/clima tempestade ');
});

// ---------------------------------------------------------------------------
// 5. Conforto visual
// ---------------------------------------------------------------------------

test('o clarão do relâmpago é um campo de acessibilidade nas opções', () => {
    const field = GAME_SETTING_FIELDS.lightningFlash;
    assert.deepEqual([...field.choices], ['on', 'suave']);
    assert.equal(field.default, 'on');
    assert.equal(DEFAULT_GAME_SETTINGS.lightningFlash, 'on');
    assert.equal(field.format('on'), 'Normal');
    assert.equal(field.format('suave'), 'Suave');
    // `suave` é o multiplicador 0,5 que o sistema puro recebe — o mesmo usado
    // pelo painel de opções (ver o teste do conforto acima).
});
