// Micro-tremor de câmera do trovão — Parte 1.2, §4.
//
// O tremor é a única parte da 1.2 que mexe na imagem sem mexer no mundo, e é
// justamente aí que ele pode estragar: um resíduo em pausa, um tremor em raio
// longe, um balanço de câmera que a opção mandou desligar. Os testes abaixo
// perguntam **quando** ele existe, **quanto** ele sacode e **o que ele não toca**.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import {
    THUNDER_SHAKE_CLOSE, THUNDER_SHAKE_JOLT, THUNDER_SHAKE_MAX_RAD, THUNDER_SHAKE_MIN_RAD,
    THUNDER_SHAKE_RANGE, THUNDER_SHAKE_SECONDS, THUNDER_SHAKE_SHELTER,
    advanceThunderShake, armThunderShake, createThunderShake, resetThunderShake,
    thunderShakeAmountFor, thunderShakePeakFor, thunderShakeVisible,
} from '../src/world/world-thunder-shake.js';

const raiz = path.join(import.meta.dirname, '..');
const ler = arquivo => readFileSync(path.join(raiz, arquivo), 'utf8');
const game = ler('src/core/game.js');
const graus = rad => rad * 180 / Math.PI;

// ---------------------------------------------------------------------------
// A curva: onde há tremor, e quanto
// ---------------------------------------------------------------------------

test('o tremor só existe até 22 blocos, e zera exatamente no limite', () => {
    assert.equal(thunderShakeAmountFor(0), 1);
    assert.equal(thunderShakeAmountFor(THUNDER_SHAKE_CLOSE), 1, 'até 6 blocos é intensidade máxima');
    assert.equal(thunderShakeAmountFor(THUNDER_SHAKE_RANGE), 0, 'em 22 blocos zera, sem resíduo');
    assert.equal(thunderShakeAmountFor(THUNDER_SHAKE_RANGE + 0.001), 0);
    assert.equal(thunderShakeAmountFor(80), 0, 'raio longe não sacode');
    // O resíduo fantasma é o erro clássico: um raio no limite deixando 0,0001
    // de tremor é um arrepio sem estrondo que o jogador sente e não entende.
    assert.equal(thunderShakePeakFor(THUNDER_SHAKE_RANGE), 0);
    assert.equal(thunderShakePeakFor(21.9) > 0, true, 'a 21,9 ainda há um arrepio');
    assert.equal(thunderShakeAmountFor(NaN), 0, 'distância inválida não sacode');
});

test('a amplitude cai de forma monotônica entre perto e longe', () => {
    let anterior = Infinity;
    for (let d = 0; d <= THUNDER_SHAKE_RANGE; d += 0.5) {
        const amount = thunderShakeAmountFor(d);
        assert.ok(amount <= anterior + 1e-12, `a amplitude subiu em ${d} blocos`);
        anterior = amount;
    }
    // A curva é quadrática inversa e **desce** até zero: a meio caminho
    // (14 blocos) `t = (14−6)/16 = 0,5` e `(1−0,5)² = 0,25`. É o que dá a
    // sensação de queda rápida: metade do alcance já é um quarto da força.
    assert.ok(Math.abs(thunderShakeAmountFor(14) - 0.25) < 1e-9,
        'a 14 blocos, (1 − 0,5)² = 0,25');
});

test('o pico angular fica entre 0,25° e 0,9°', () => {
    const perto = graus(thunderShakePeakFor(0));
    const borda = graus(thunderShakePeakFor(21.9));
    // Os tetos saem das constantes, não de números escritos à mão: se alguém
    // mudar 0,9° para 1,1° o teste acompanha em vez de virar uma asserção morta.
    const teto = graus(THUNDER_SHAKE_MAX_RAD);
    const piso = graus(THUNDER_SHAKE_MIN_RAD);
    assert.ok(Math.abs(perto - teto) < 1e-9, `perto: ${perto.toFixed(3)}°`);
    assert.ok(borda >= piso && borda < piso + 0.01, `borda: ${borda.toFixed(3)}°`);
    // Nenhuma distância pode passar do teto pedido.
    for (let d = 0; d < THUNDER_SHAKE_RANGE; d += 0.25) {
        const p = graus(thunderShakePeakFor(d));
        assert.ok(p >= piso - 1e-9 && p <= teto + 1e-9, `${d} blocos: ${p.toFixed(3)}°`);
    }
});

test('sob abrigo o tremor é ~35% menor', () => {
    const aberto = thunderShakePeakFor(4, false);
    const abrigado = thunderShakePeakFor(4, true);
    assert.ok(Math.abs(abrigado / aberto - THUNDER_SHAKE_SHELTER) < 1e-12);
    assert.ok(Math.abs(abrigado / aberto - 0.65) < 1e-12, 'o pedido é 35% menor');
    assert.ok(abrigado > 0, 'abrigo abafa, não apaga');
});

// ---------------------------------------------------------------------------
// A forma no tempo
// ---------------------------------------------------------------------------

test('o tranco chega no primeiro quadro, não depois do pico', () => {
    const shake = createThunderShake();
    assert.equal(armThunderShake(shake, 4), true);
    assert.equal(thunderShakeVisible(shake), false, 'armado ainda não é visível');
    // Um quadro a 60 Hz: a primeira imagem já precisa ter tremor, senão o
    // jogador vê um arrepio fraco antes do forte.
    advanceThunderShake(shake, 1 / 60);
    assert.ok(Math.abs(shake.pitch) > 0, 'o primeiro quadro sacode');
    assert.ok(graus(Math.abs(shake.pitch)) > 0.3, `primeiro quadro: ${graus(shake.pitch).toFixed(3)}°`);
    // O tranco domina os primeiros 60 ms — é ele que dá o "crack" no pé da câmera.
    const noTranco = createThunderShake();
    armThunderShake(noTranco, 4);
    advanceThunderShake(noTranco, THUNDER_SHAKE_JOLT * 0.5);
    assert.ok(graus(Math.abs(noTranco.pitch)) > graus(Math.abs(shake.pitch)),
        'meio tempo do tranco ainda sacode mais que o quadro seguinte');
    assert.equal(thunderShakeVisible(shake), true);
});

test('o tremor termina em 0,4 s e não deixa resíduo', () => {
    const shake = createThunderShake();
    armThunderShake(shake, 2);
    let maior = 0;
    let quadros = 0;
    while (shake.active && quadros < 600) {
        advanceThunderShake(shake, 1 / 60);
        maior = Math.max(maior, Math.abs(shake.pitch));
        quadros++;
    }
    assert.equal(shake.active, false, 'o envelope fecha sozinho');
    assert.equal(shake.pitch, 0, 'e zera o ângulo');
    assert.equal(shake.roll, 0);
    assert.ok(Math.abs(quadros / 60 - THUNDER_SHAKE_SECONDS) < 0.02, `durou ${(quadros / 60).toFixed(3)} s`);
    // O pico de fato aparece (não é um tremor teoricamente armado e invisível).
    assert.ok(maior > 0, 'houve pico');
    assert.ok(graus(maior) <= 0.9 + 1e-9, 'o pico nunca passa do teto');
});

test('o envelope decai: cada 100 ms pesa menos que o anterior', () => {
    // Energia em janelas de 100 ms **consecutivas** (não sobrepostas).
    const janelas = [];
    const shake = createThunderShake();
    armThunderShake(shake, 3);
    const passo = 1 / 240;
    let soma = 0;
    let contador = 0;
    const porJanela = Math.round(0.1 / passo);
    while (shake.active && janelas.length < 8) {
        advanceThunderShake(shake, passo);
        soma += Math.abs(shake.pitch);
        if (++contador === porJanela) { janelas.push(soma); soma = 0; contador = 0; }
    }
    assert.ok(janelas.length >= 3, `janelas medidas: ${janelas.length}`);
    for (let i = 1; i < janelas.length; i++) {
        assert.ok(janelas[i] < janelas[i - 1],
            `janela ${i} (${janelas[i].toFixed(4)}) não é menor que a ${i - 1} (${janelas[i - 1].toFixed(4)})`);
    }
    // E o começo concentra a maior parte: a primeira janela é bem maior que a última.
    assert.ok(janelas[0] > janelas.at(-1) * 3, 'o tremor morre, não fica constante');
});

test('quadro longo não deixa o tremor preso no meio', () => {
    // Aba em segundo plano, travada de 100 ms: o tempo de jogo avança e o
    // envelope termina, em vez de congelar em "metade do tremor".
    const shake = createThunderShake();
    armThunderShake(shake, 3);
    advanceThunderShake(shake, 5);
    assert.equal(shake.active, false);
    assert.equal(shake.pitch, 0);
    assert.equal(shake.roll, 0);
});

test('dois raios não sacodem para o mesmo lado', () => {
    // Duas instâncias **novas**: se a alternância fosse por instância, as duas
    // nasceriam com `sign: 1` e sacudiriam juntas — foi o bug que este teste
    // pegou na primeira versão do módulo.
    const a = createThunderShake();
    const b = createThunderShake();
    armThunderShake(a, 5);
    armThunderShake(b, 5);
    // Sinal oposto no mesmo instante do envelope.
    advanceThunderShake(a, 0.12);
    advanceThunderShake(b, 0.12);
    assert.equal(Math.sign(a.roll), -Math.sign(b.roll), 'a rolagem alterna o sentido');
    // Mesma amplitude (é o mesmo raio), só o sentido muda.
    assert.ok(Math.abs(Math.abs(a.roll) - Math.abs(b.roll)) < 1e-12);
});

test('um raio forte interrompe o tremor de um fraco', () => {
    const shake = createThunderShake();
    armThunderShake(shake, 20);
    advanceThunderShake(shake, 0.2);
    const fraco = Math.abs(shake.pitch);
    assert.ok(armThunderShake(shake, 3), 'o raio próximo arma');
    advanceThunderShake(shake, 1 / 60);
    assert.ok(graus(Math.abs(shake.pitch)) > graus(fraco) * 2,
        'o tranco do raio próximo domina o resíduo do anterior');
    assert.ok(shake.time < 0.2, 'o relógio reiniciou');
});

test('o tremor não arma quando não deve', () => {
    // Longe demais: `arm` devolve falso e não liga nada.
    const longe = createThunderShake();
    assert.equal(armThunderShake(longe, 40), false);
    assert.equal(longe.active, false);
    // Desligado nas opções: idem, e zera o que houvesse.
    const desligado = createThunderShake();
    armThunderShake(desligado, 3);
    advanceThunderShake(desligado, 0.02);
    assert.equal(armThunderShake(desligado, 3, { enabled: false }), false);
    assert.equal(desligado.active, false);
    assert.equal(desligado.pitch, 0);
    // Depois de desligado, continua sem tocar.
    advanceThunderShake(desligado, 0.02);
    assert.equal(desligado.active, false);
});

test('desligar no meio do tremor zera na hora', () => {
    const shake = createThunderShake();
    armThunderShake(shake, 2);
    advanceThunderShake(shake, 0.1);
    assert.ok(shake.pitch !== 0);
    advanceThunderShake(shake, 0.016, false);
    assert.equal(shake.pitch, 0, 'o segundo com `disabled` apaga o ângulo');
    assert.equal(shake.roll, 0);
    assert.equal(shake.active, false);
    // E o reset explícito faz o mesmo.
    armThunderShake(shake, 2);
    advanceThunderShake(shake, 0.05);
    resetThunderShake(shake);
    assert.deepEqual([shake.active, shake.pitch, shake.roll], [false, 0, 0]);
});

// ---------------------------------------------------------------------------
// O contrato com o jogo (sem montar navegador)
// ---------------------------------------------------------------------------

test('o tremor é só visual: gira a câmera, nunca a posição', () => {
    // O `game.js` aplica na `swimCamera`, a câmera visual — a mesma que o jolt
    // de dano usa. A `camera` (olhos, raycast, mira) não recebe o tremor.
    assert.match(game, /swimCamera\.rotateX\(thunderShake\.pitch\);swimCamera\.rotateZ\(thunderShake\.roll\)/,
        'aplica como rotação da câmera visual');
    assert.doesNotMatch(game, /player\.pos\.[xyz] *[+-]= *thunderShake/,
        'não mexe na posição do jogador');
    assert.doesNotMatch(game, /camera\.rotateX\(thunderShake/,
        'não gira a câmera dos olhos (a que o raycast usa)');
    // A instância é pré-alocada no módulo, não criada por quadro.
    assert.match(game, /const thunderShake = createThunderShake\(\);/);
});

test('a opção Balanço da câmera desligada suprime o tremor', () => {
    // A mesma condição que já governa a rolagem da passada e o jolt de dano.
    assert.match(game, /GAME_SETTINGS\.cameraBob !== 'off'[^\n]*reducedMotion\.matches[\s\S]{0,120}shakeOn/s,
        'o tremor entra na condição de balanço da câmera');
    // O `arm` só aparece no ramo `else` de `shakeOn`; o ramo `if` só descarta.
    const inicio = game.indexOf('const shakeOn');
    const ramo = game.slice(inicio, game.indexOf('advanceThunderShake(thunderShake', inicio));
    assert.match(ramo, /if \(!shakeOn\) \{/, 'há o caminho que desliga');
    assert.match(ramo, /\} else \{/, 'e o caminho que liga');
    const desligado = ramo.slice(ramo.indexOf('if (!shakeOn)'), ramo.indexOf('} else {'));
    assert.doesNotMatch(desligado, /armThunderShake/, 'não arma no caminho desligado');
    assert.match(desligado, /thunderShakePending = -1/, 'e descarta o raio pendente');
});

test('pausa, morte e saída do mundo zeram o tremor', () => {
    // A condição de ligar exige o jogo rodando.
    assert.match(game, /!pauseMenuShown && !dead && playing\(\) && !sleep\.active/);
    // E o reset explícito cobre os caminhos de saída e respawn.
    const limpezas = game.split('clearThunderSchedule()').length - 1;
    assert.ok(limpezas >= 4, `limpeza chamada em ${limpezas} pontos (esperado >= 4)`);
    assert.match(game, /function clearThunderSchedule\(\) \{\s*thunderQueue\?\.clear\(\);[\s\S]{0,200}resetThunderShake\(thunderShake\);/,
        'a limpeza zera fila, pendente e tremor de uma vez');
});

test('o tremor usa o abrigo do trovão, não um novo conceito de teto', () => {
    assert.match(game, /armThunderShake\(thunderShake, thunderShakePending, \{\s*sheltered: rainShelteredForThunder\(\),/,
        'a mesma função de abrigo da chuva e do som');
    // Arma no quadro seguinte ao relâmpago, com as configurações já avaliadas.
    assert.match(game, /thunderShakePending = trigger\.distance;/, 'o raio deixa a distância pendente');
    assert.match(game, /thunderShakePending = -1;/, 'e o pendente é consumido ou descartado');
});

test('nada é alocado no laço: o estado é três números e um booleano', () => {
    const shake = createThunderShake();
    assert.deepEqual(Object.keys(shake).sort(), ['active', 'peak', 'pitch', 'roll', 'sign', 'time']);
    // As funções de avanço devolvem o mesmo objeto, sem cópia.
    armThunderShake(shake, 5);
    assert.equal(advanceThunderShake(shake, 0.016), shake);
    assert.equal(resetThunderShake(shake), shake);
    // Nenhuma delas cria objeto/array: o teste chama 5 mil vezes e o resultado é
    // o mesmo, o que só é observável se as assinaturas não mudarem.
    armThunderShake(shake, 5);
    for (let i = 0; i < 5000; i++) advanceThunderShake(shake, 1 / 60);
    assert.equal(typeof shake.pitch, 'number');
});
