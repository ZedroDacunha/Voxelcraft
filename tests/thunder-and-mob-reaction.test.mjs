// Trovões procedurais e reação dos mobs — Parte 1.2.
//
// Três camadas, de dentro para fora:
//
// 1. A **acústica** ([[world-thunder.js]]): atraso luz→som, ganho e corte pela
//    distância, abafamento sob teto, e a fila que o `game.js` bombeia.
// 2. A **síntese** ([[world-audio.js]]): três camadas (estalo, estrondo,
//    ecos), variação orgânica por semente e proteção de ganho.
// 3. A **reação da fauna** ([[world-storm-reaction.js]] e os três mobs): quem
//    reage, a que distância e — o mais importante — quem **não** reage.
//
// O que o teste exige do áudio é a **forma do grafo** (quantas fontes, que
// cortes, que atrasos), não o som: o contexto é o falso de
// `tests/helpers/fake-audio.mjs`.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
    THUNDER_AUDIBLE_RANGE, THUNDER_CRACK_RANGE, THUNDER_DELAY_MAX, THUNDER_DELAY_MIN,
    THUNDER_DELAY_PER_BLOCK, THUNDER_QUEUE_LIMIT, createThunderQueue, thunderCrackGainFor,
    thunderCutoffFor, thunderDelayFor, thunderGainFor, thunderProfileFor, thunderShelter,
} from '../src/world/world-thunder.js';
import {
    MOFIM_STORM_RADIUS, SHEEP_STORM_RADIUS, ZOMBIE_STORM_RADIUS,
    armStormReaction, consumeStormReaction, createStormReaction, withinStormRange,
} from '../src/world/world-storm-reaction.js';
import { ZOMBIE_SOUND_RADIUS, alertZombieBySound, createZombieAI } from '../src/entities/zombie-ai.js';
import { createFakeAudio } from './helpers/fake-audio.mjs';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { readCoreSource } from './helpers/core-source.mjs';

const game = readCoreSource();
const raiz = path.join(import.meta.dirname, '..');
const ler = arquivo => readFileSync(path.join(raiz, arquivo), 'utf8');
const ovelha = ler('world-sheep.js');
const mofim = ler('world-creature.js');

// ---------------------------------------------------------------------------
// 1. Atraso, atenuação e fila
// ---------------------------------------------------------------------------

test('o trovão chega depois do clarão, mais tarde quanto mais longe o raio', () => {
    // Perto: quase simultâneo, mas nunca instantâneo (o piso existe).
    assert.equal(thunderDelayFor(0), THUNDER_DELAY_MIN);
    assert.equal(thunderDelayFor(5), THUNDER_DELAY_MIN, 'abaixo do piso, o piso manda');
    // A conta é linear na distância até o teto.
    assert.ok(Math.abs(thunderDelayFor(100) - 100 * THUNDER_DELAY_PER_BLOCK) < 1e-9);
    // e monótona: raio mais longe nunca toca antes.
    let anterior = -1;
    for (let d = 0; d <= 400; d += 7) {
        const atraso = thunderDelayFor(d);
        assert.ok(atraso >= anterior, `distância ${d}: ${atraso} s veio antes do anterior`);
        anterior = atraso;
    }
    // Os dois horizontes do pedido: ~0,15–0,4 s perto, até ~4 s longe.
    assert.ok(thunderDelayFor(10) < 0.4, 'raio próximo toca em menos de 0,4 s');
    assert.ok(thunderDelayFor(THUNDER_AUDIBLE_RANGE) > 2.8, 'raio no horizonte passa de 2,8 s');
    assert.equal(thunderDelayFor(5000), THUNDER_DELAY_MAX, 'o teto segura a distância enorme');
    assert.equal(thunderDelayFor(NaN), THUNDER_DELAY_MIN, 'distância inválida não vira NaN');
});

test('longe, o trovão é mais baixo e muito mais grave', () => {
    const perto = thunderProfileFor(20);
    const longe = thunderProfileFor(250);
    assert.ok(longe.gain < perto.gain, 'o ganho cai com a distância');
    assert.ok(longe.cutoff < perto.cutoff, 'o corte de agudos cai com a distância');
    assert.ok(perto.cutoff > 3000 && longe.cutoff < 800, 'perto estala, longe ribomba');
    // Mesmo no horizonte o som não é silêncio: é grave e baixo.
    assert.ok(longe.gain > 0.05, 'o horizonte ainda é audível');
    // A queda é monótona nos dois.
    let ganho = Infinity, corte = Infinity;
    for (let d = 0; d <= THUNDER_AUDIBLE_RANGE; d += 10) {
        assert.ok(thunderGainFor(d) <= ganho, `ganho subiu em ${d}`);
        assert.ok(thunderCutoffFor(d) <= corte, `corte subiu em ${d}`);
        ganho = thunderGainFor(d); corte = thunderCutoffFor(d);
    }
});

test('o estalo só existe em raio próximo', () => {
    assert.ok(thunderCrackGainFor(5) > 0.3, 'perto há estalo');
    assert.equal(thunderCrackGainFor(THUNDER_CRACK_RANGE), 0, 'na borda do alcance ele já sumiu');
    assert.equal(thunderCrackGainFor(120), 0, 'longe não há estalo');
    assert.equal(thunderProfileFor(120).crack, 0);
    assert.ok(thunderProfileFor(8).crack > 0);
});

test('sob teto o trovão abaixa e abafa, sem sumir', () => {
    const aberto = thunderProfileFor(80, { sheltered: false });
    const abafado = thunderProfileFor(80, { sheltered: true });
    assert.ok(abafado.gain < aberto.gain, 'mais baixo');
    assert.ok(abafado.cutoff < aberto.cutoff, 'mais abafado');
    assert.ok(abafado.gain > aberto.gain * 0.3, 'continua audível dentro de casa');
    assert.equal(abafado.sheltered, true);
    // Os fatores vêm de uma função só, reaproveitada sem alocar.
    const out = { gain: 1, cutoff: 1 };
    assert.equal(thunderShelter(out, true), out, 'escreve no objeto do chamador');
    assert.deepEqual(out, { gain: 0.42, cutoff: 0.33 });
});

test('a fila toca cada trovão uma vez, no instante certo', () => {
    const queue = createThunderQueue();
    const perto = thunderProfileFor(10);
    const longe = thunderProfileFor(240);
    queue.schedule(0, 10, 1, perto);      // vence em ~0,16 s
    queue.schedule(0, 240, 1, longe);     // vence em ~3,8 s
    assert.equal(queue.pending, 2);
    // Antes de qualquer um vencer, nada sai.
    assert.equal(queue.advance(0.1), 0);
    // O próximo em ordem é o perto — a distância decide a ordem, não o disparo.
    assert.equal(queue.next.distance, 10);
    // Em 0,2 s o perto venceu e o longe não.
    assert.equal(queue.advance(0.2), 1);
    assert.equal(queue.ready(0).distance, 10);
    queue.consume(1);
    assert.equal(queue.pending, 1);
    // Em 4 s o longe também venceu.
    assert.equal(queue.advance(4), 1);
    assert.equal(queue.ready(0).distance, 240);
    queue.consume(1);
    assert.equal(queue.pending, 0);
    assert.equal(queue.next, null);
});

test('a fila não cresce sem limite e limpa tudo no reset', () => {
    const queue = createThunderQueue();
    const profile = thunderProfileFor(60);
    for (let i = 0; i < THUNDER_QUEUE_LIMIT + 6; i++) queue.schedule(i, 60, 1, profile);
    assert.equal(queue.pending, THUNDER_QUEUE_LIMIT, 'a fila segura o limite');
    // O descarte tira o mais antigo: o mais novo (agendado por último) é o que
    // está mais longe na fila, e o mais antigo dos sobreviventes é o 6º.
    assert.equal(queue.advance(Infinity), THUNDER_QUEUE_LIMIT);
    queue.clear();
    assert.equal(queue.pending, 0);
    assert.equal(queue.advance(1e9), 0);
});

test('a fila é bombeada pelo jogo e limpa quando o clima abre', () => {
    // O `game.js` agenda no disparo do raio, toca no vencimento e zera no limpo.
    assert.match(game, /thunderQueue\?\.schedule\(thunderClock/, 'agenda no relâmpago');
    assert.match(game, /thunderQueue\.advance\(thunderClock\)/, 'avança no laço');
    assert.match(game, /audio\.playThunder\(/, 'toca o trovão vencido');
    assert.match(game, /thunderQueue\.clear\(\)/, 'limpa a fila');
    assert.match(game, /world\.rain\.weather\.stormIntensity === 0\) thunderQueue\.clear\(\)/,
        'limpa quando a tempestade dissipa por completo');
    // O abrigo do trovão é o mesmo mapa de teto da chuva, não uma segunda ideia.
    assert.match(game, /world\.rain\.ceilings\.get\(Math\.floor\(eye\.x\), Math\.floor\(eye\.z\)\) > eye\.y/,
        'abrigo vem do mapa de teto da chuva');
});

// ---------------------------------------------------------------------------
// 2. Síntese: três camadas, variação e proteção de ganho
// ---------------------------------------------------------------------------

test('o trovão próximo tem estalo, estrondo e ecos; o distante perde o estalo', async () => {
    const { audio, factory } = createFakeAudio();
    await audio.unlock();
    // Perto: estalo + estrondo + 2–3 ecos = 4–5 fontes.
    let antes = factory.context.sources.length;
    const perto = audio.playThunder({ distance: 10, intensity: 1, seed: 1 });
    const fontesPerto = factory.context.sources.length - antes;
    assert.ok(fontesPerto >= 4 && fontesPerto <= 5, `perto tem ${fontesPerto} camadas`);
    assert.ok(perto.crack > 0, 'o perfil tem estalo');
    // Longe: sem estalo, só estrondo + ecos.
    antes = factory.context.sources.length;
    audio.playThunder({ distance: 200, intensity: 1, seed: 1 });
    const fontesLonge = factory.context.sources.length - antes;
    assert.equal(fontesLonge, fontesPerto - 1, 'longe tem uma camada a menos (o estalo)');
    assert.equal(audio.thunderCount, 2);
});

test('cada trovão varia: dois raios iguais não soam iguais', async () => {
    const { audio, factory } = createFakeAudio();
    await audio.unlock();
    const assinatura = seed => {
        const antes = factory.context.sources.length;
        const inicio = factory.context.filters.length;
        audio.playThunder({ distance: 60, intensity: 1, seed });
        // Assinatura: os cortes e as durações das fontes criadas.
        return factory.context.sources.slice(antes)
            .map(s => `${s.stoppedAt.toFixed(4)}`)
            .join(',') + '|' + factory.context.filters.slice(inicio)
            .map(f => f.frequency.events.map(e => e[1].toFixed(1)).join('/')).join(';');
    };
    const a = assinatura(1);
    const b = assinatura(2);
    const c = assinatura(3);
    assert.notEqual(a, b, 'sementes diferentes dão trovões diferentes');
    assert.notEqual(b, c);
    // Mas a mesma semente reproduz o mesmo trovão.
    assert.equal(assinatura(1), a, 'mesma semente, mesmo trovão');
});

test('o estrondo dura de 1,8 a 4,2 s e o corte cai durante ele', async () => {
    const { audio, factory } = createFakeAudio();
    await audio.unlock();
    for (const seed of [1, 2, 3, 4, 5]) {
        const antes = factory.context.sources.length;
        const filtros = factory.context.filters.length;
        // Distância 10: perto o bastante para ter estalo, então o estrondo é a
        // segunda fonte. (A 30 blocos o estalo já não existe e o estrondo seria
        // a primeira — o teste fixa o caso com as três camadas.)
        assert.ok(thunderProfileFor(10).crack > 0, 'o caso do teste tem estalo');
        audio.playThunder({ distance: 10, intensity: 1, seed });
        const fontes = factory.context.sources.slice(antes);
        const estrondo = fontes[1];
        const duracao = estrondo.stoppedAt - estrondo.started[0];
        assert.ok(duracao >= 1.75 && duracao <= 4.3, `seed ${seed}: estrondo de ${duracao.toFixed(2)} s`);
        // O estrondo toca em laço: o buffer de ruído tem só 0,5 s.
        assert.equal(estrondo.loop, true, `seed ${seed}: o ruído curto entra em laço`);
        // O filtro do estrondo desce de frequência (rampa exponencial). Ele é
        // localizado pela rampa em si, e não por índice: o estalo insere um
        // filtro extra antes dele, e um índice fixo quebraria em silêncio.
        const filtro = factory.context.filters.slice(filtros)
            .find(f => f.frequency.events.some(e => e[0] === 'exp'));
        assert.ok(filtro, `seed ${seed}: o estrondo precisa ter um filtro com queda`);
        const rampa = filtro.frequency.events.find(e => e[0] === 'exp');
        assert.ok(rampa[1] < filtro.frequency.events[0][1], 'o destino é mais grave que o início');
    }
});

test('o barramento do trovão protege o ganho quando há compressor', async () => {
    const { audio, factory } = createFakeAudio();
    await audio.unlock();
    const context = factory.context;
    // O contexto falso não tem compressor; adiciona um para o teste.
    let criado = null;
    context.createDynamicsCompressor = () => {
        criado = {
            threshold: { value: 0 }, knee: { value: 0 }, ratio: { value: 0 },
            attack: { value: 0 }, release: { value: 0 },
            connect() {},
        };
        return criado;
    };
    audio.playThunder({ distance: 15, intensity: 1, seed: 1 });
    assert.ok(criado, 'o barramento cria o compressor');
    assert.equal(criado.ratio.value, 3.5, 'compressão leve, não limitador duro');
    assert.ok(criado.threshold.value < 0, 'o limiar fica abaixo do teto: comprime picos');
    // Um segundo trovão reaproveita o barramento em vez de criar outro.
    const primeiro = criado;
    audio.playThunder({ distance: 15, intensity: 1, seed: 2 });
    assert.equal(criado, primeiro, 'nada de nó novo por trovão');
});

test('sem volume ou com áudio indisponível, o trovão não toca', async () => {
    const { audio } = createFakeAudio();
    // Antes do `unlock` o contexto existe? `playThunder` cria sob demanda, então
    // o caso que importa é o volume zerado.
    await audio.unlock();
    audio.setVolume(0);
    assert.equal(audio.playThunder({ distance: 10, seed: 1 }), false, 'volume zero = silêncio');
    audio.setVolume(0.7);
    assert.ok(audio.playThunder({ distance: 10, seed: 1 }), 'com volume, toca');
});

// ---------------------------------------------------------------------------
// 3. Reação dos mobs
// ---------------------------------------------------------------------------

test('cada criatura tem o seu raio, e ele é menor que o alcance do trovão', () => {
    for (const [nome, raio] of Object.entries({
        ovelha: SHEEP_STORM_RADIUS, mofim: MOFIM_STORM_RADIUS, zumbi: ZOMBIE_STORM_RADIUS,
    })) {
        assert.ok(raio >= 22 && raio <= 30, `${nome}: ${raio} blocos na faixa pedida`);
        assert.ok(raio < THUNDER_AUDIBLE_RANGE, `${nome}: a fauna é mais surda que o jogador`);
    }
    // O zumbi usa a mesma tabela de sons dos outros estímulos.
    assert.equal(ZOMBIE_SOUND_RADIUS.storm, 24);
    assert.ok(ZOMBIE_SOUND_RADIUS.storm > ZOMBIE_SOUND_RADIUS.door, 'o trovão alcança mais que a porta');
});

test('o alcance é por distância real, e quem está longe não reage', () => {
    assert.equal(withinStormRange(0, 0, SHEEP_STORM_RADIUS, 0, SHEEP_STORM_RADIUS), true, 'na borda entra');
    assert.equal(withinStormRange(0, 0, SHEEP_STORM_RADIUS + 1, 0, SHEEP_STORM_RADIUS), false, 'um bloco além, não');
    // Diagonal respeita o círculo, não o quadrado: um ponto a (0,70r, 0,70r)
    // está a 0,99r do centro (dentro); a (0,76r, 0,76r), a 1,07r (fora). Se a
    // conta fosse "|dx| ≤ r e |dz| ≤ r" — o teste do quadrado — os dois
    // passariam, e é justamente esse o erro que este caso pega.
    const raio = 20;
    assert.equal(withinStormRange(0, 0, raio * 0.70, raio * 0.70, raio), true, 'diagonal dentro do círculo');
    assert.equal(withinStormRange(0, 0, raio * 0.76, raio * 0.76, raio), false, 'diagonal fora do círculo');
    // Um ponto no eixo, na borda, continua dentro.
    assert.equal(withinStormRange(0, 0, raio, 0, raio), true);
    // Coordenada inválida nunca reage (o mundo ainda está carregando, p. ex.).
    assert.equal(withinStormRange(NaN, 0, 0, 0, 20), false);
});

test('o relâmpago arma a reação uma vez e ela é consumida', () => {
    const reaction = createStormReaction();
    assert.equal(reaction.active, false, 'começa desarmada');
    armStormReaction(reaction, { boltX: 40, boltZ: -20, at: 12.5 });
    assert.equal(reaction.active, true);
    assert.deepEqual({ x: reaction.boltX, z: reaction.boltZ }, { x: 40, z: -20 });
    // Os três contadores começam zerados e são do encontro, não do módulo.
    assert.deepEqual([reaction.sheep, reaction.mofim, reaction.zombie], [0, 0, 0]);
    const consumida = consumeStormReaction(reaction);
    assert.equal(consumida, reaction);
    assert.equal(reaction.active, false, 'consumida não volta a disparar');
    assert.equal(consumeStormReaction(reaction), null, 'consumir de novo devolve nada');
    // Coordenada inválida não arma.
    armStormReaction(reaction, { boltX: NaN, boltZ: 0, at: 1 });
    assert.equal(reaction.active, false);
});

test('o zumbi investiga o estrondo pelos sons que já existiam', () => {
    const population = { entities: [], onGroan() {} };
    const zumbi = (id, x, y, z, time = 0) => ({
        id, state: { x, y, z, time, dying: false }, ai: createZombieAI(id),
    });
    // Um zumbi dentro do raio…
    const perto = zumbi(1, 10, 20, 0);
    // …um fora…
    const longe = zumbi(2, 90, 20, 0);
    // …e um ocupado (já viu o jogador).
    const ocupado = zumbi(3, 5, 20, 0);
    ocupado.ai.visible = true;
    population.entities = [perto, longe, ocupado];
    const avisados = alertZombieBySound(population, 0, 20, 0, 'storm');
    assert.equal(avisados, 1, 'só o zumbi perto e livre investiga');
    assert.equal(perto.ai.mode, 'investigating', 'ele vai olhar de onde veio o estrondo');
    assert.equal(perto.ai.source, 'sound');
    assert.equal(longe.ai.mode, 'patrolling', 'longe demais não reage');
    assert.equal(ocupado.ai.mode, 'patrolling', 'quem já tem alvo visto não troca');
    // A recarga impede que dois trovões no mesmo segundo virem duas ordens.
    assert.equal(alertZombieBySound(population, 0, 20, 0, 'storm'), 0, 'recarga de 0,8 s respeitada');
    perto.state.time = 1;
    assert.equal(alertZombieBySound(population, 0, 20, 0, 'storm'), 1, 'passada a recarga, investiga de novo');
});

test('os três mobs recebem a reação e ela é consumida depois', () => {
    // O game.js passa a reação para o Mofim, a ovelha e o zumbi, e consome
    // depois — sem deixar o susto repetir no quadro seguinte.
    assert.match(game, /mofimFrame\.storm=world\.stormReaction/);
    assert.match(game, /sheepFrame\.storm=world\.stormReaction/);
    assert.match(game, /alertZombieBySound\(zombiePopulation, world\.stormReaction\.boltX, player\.pos\.y,\s*\n?\s*world\.stormReaction\.boltZ, 'storm'\)/);
    assert.match(game, /consumeStormReaction\(world\.stormReaction\)/,
        'a reação é consumida depois de os três verem');
});

test('a ovelha usa o susto que já existe (contágio único, sem cadeia infinita)', () => {
    // A reação não inventa um segundo contágio: passa pela `predatorAlert`, que
    // espalha uma vez por rebanho, com atraso, dentro de um raio curto — a
    // mesma que a fuga de zumbi usa.
    assert.match(ovelha, /withinStormRange\(e\.x,e\.z,storm\.boltX,storm\.boltZ,SHEEP_STORM_RADIUS\)/);
    assert.match(ovelha, /predatorAlert\(this,e,at,STORM_THREAT,SHEEP_SCARE_SPREAD,/,
        'usa a mesma propagação do predador');
    // O susto interrompe a pastagem e para o balido de rotina.
    assert.match(ovelha, /cancelSheepInterest\(e\)/);
    // E não reage de novo enquanto já está fugindo — senão o rebanho nunca
    // pararia de correr durante uma tempestade.
    assert.match(ovelha, /at>=e\.fleeUntil&&/, 'não reinicia o susto de quem já foge');
    // A origem do susto é um objeto do módulo, não um por ovelha.
    assert.match(ovelha, /const STORM_THREAT = \{ x: 0, z: 0 \};/);
});

test('o Mofim se assusta e grita pelo caminho que já existia', () => {
    assert.match(mofim, /withinStormRange\(e\.x, e\.z, storm\.boltX, storm\.boltZ, MOFIM_STORM_RADIUS\)/);
    // `scare` é quem agenda o chilreio de susto (`chirpPending = 'startle'`).
    assert.match(mofim, /this\.scare\(e, at, STORM_ORIGIN\)/);
    assert.match(mofim, /e\.scaredUntil = at \+ MOFIM_STORM_SCARE_TIME/);
    // O grito vem do `chirpFor`, que trata `scared` como 'panic' e o pendente
    // como 'startle' — o trovão entra no mesmo caminho, não num som novo.
    assert.match(mofim, /scared: fleeing,/);
    assert.match(mofim, /pending: e\.chirpPending,/);
    assert.match(mofim, /const STORM_ORIGIN = \{ x: 0, z: 0 \};/);
});

test('ninguém aloca no laço de quadro', () => {
    // As origens do susto são objetos do módulo, não `{}` por criatura, e a
    // consulta de distância usa `withinStormRange` (números, sem `Vector3`).
    for (const [nome, fonte] of [['ovelha', ovelha], ['Mofim', mofim]]) {
        assert.match(fonte, /stormThreatFor\(STORM_/, `${nome}: escreve no objeto reaproveitado`);
        assert.doesNotMatch(fonte, /new THREE\.Vector3\(storm/, `${nome}: nada de vetor por trovão`);
    }
    // O módulo de reação também oferece o `out` reaproveitado.
    const reaction = createStormReaction();
    assert.equal(armStormReaction(reaction, { boltX: 1, boltZ: 2, at: 0 }), reaction,
        'armar devolve o mesmo objeto');
    // E a fila do trovão só aloca no disparo: `advance`/`ready`/`consume` não
    // criam nada.
    const queue = createThunderQueue();
    const perfil = thunderProfileFor(50);
    queue.schedule(0, 50, 1, perfil);
    const entrada = queue.next;
    assert.equal(queue.advance(1), 1);
    assert.equal(queue.ready(0), entrada, 'o `ready` devolve a mesma entrada, sem cópia');
});
