/**
 * A ovelha: a primeira criatura de **dia** do mundo.
 *
 * O Mofim é bicho de noite, com medo, luz e voo. A ovelha é o oposto em tudo: de
 * dia, mansa e devagar. Essa diferença é o motivo de existir este arquivo em vez
 * de mais um `if` dentro do Mofim — o que as duas compartilham (achar chão, dar
 * passo, subir degrau) já mora em `world-creature-base.js`.
 *
 * Neste primeiro recorte ela **existe, nasce e vaga**:
 *
 * - nasce de dia (o céu decide) em campo de grama, entre 16 e 30 blocos do
 *   jogador, no máximo quatro por vez — como o Mofim, nasce longe e chega
 *   andando, em vez de aparecer parada ao lado;
 * - vaga devagar (0,55 bloco/s, contra 0,72 do Mofim), sorteando um alvo perto a
 *   cada 3–8 s;
 * - **não foge**: é mansa. Quem chega perto, agachado ou correndo, não muda nada
 *   no pasto. O susto (e o golpe) entram depois, junto com a lã.
 *
 * Três cores de lã, sorteadas no nascimento: branca (68%), cinza (20%) e preta
 * (12%). A cor é decidida por `coatFor(roll)`, uma função pura — o teste confere
 * as faixas sem precisar de THREE nem de mundo.
 */

import { createCreatureBaseClass, glideHeightAt, hopHeightAt } from './world-creature-base.js';
// Susto (a regra do "quem chega perto") continua no Mofim, que a inventou; o
// golpe — mira, clarão, reação do corpo e morte — mora no kit compartilhado.
import { shouldFlee } from './world-creature.js';
import {
    creatureInReach, hurtFlashFor, hurtScaleFor,
    HIT_COOLDOWN, HURT_EAR_FLAT, HURT_FLASH, HURT_HEAD_KICK, KNOCKBACK_DISTANCE,
} from './world-mob-hit.js';
import { floorDiv as defaultFloorDiv } from './world-grid.js';
import { hash2 as defaultHash2 } from './world-math.js';
import { getWoolTexture, WOOL_PALETTES } from './src/textures/wool-textures.js';
import { getSheepFaceTexture } from './src/textures/sheep-face-textures.js';
import { getSheepLegTexture } from './src/textures/sheep-leg-textures.js';
import { groundDustKind } from './world-creature-dust.js';
import { ID as CATALOG_ID } from './world-catalog.js';
import { tryConsumeSensorBudget } from './src/entities/ai-sensor-budget.js';
import { createSheepAI, rememberGrazed, localFootY, safeDirection, safeHeading,
    coveredAt, findResource, nearestPredator, predatorAlert, advancePredator,
    nearestAdult, electLeader, shareHerdGoal, separatedHeading, AI_SCAN_MIN, AI_SCAN_MAX,
    AI_NIGHT, AI_RAIN, AI_PREDATOR_SCAN_MIN, AI_PREDATOR_SCAN_MAX } from './src/entities/sheep-ai.js';
import {
    SHEEP_STORM_RADIUS, stormThreatFor, withinStormRange,
} from './src/world/world-storm-reaction.js';

// O "predador" do trovão é o ponto do impacto. Objeto único do módulo: o
// susto passa por `predatorAlert` a cada ovelha e não pode alocar um por ovelha.
const STORM_THREAT = { x: 0, z: 0 };

/** Quantas ovelhas cabem no mundo ao mesmo tempo. */
export const SHEEP_LIMIT = 6;
/** O bando nasce junto: de 2 a 4 ovelhas no mesmo canto do pasto. */
export const SHEEP_HERD_MIN = 2;
export const SHEEP_HERD_MAX = 4;
/** Raio (blocos) em que as companheiras nascem em volta da primeira. */
export const SHEEP_HERD_SPREAD_MIN = 1.4;
export const SHEEP_HERD_SPREAD_MAX = 3.2;
/** Intervalo entre tentativas de nascimento (segundos). */
export const SHEEP_SPAWN_INTERVAL = 6;
/**
 * Distância em que ela nasce do jogador.
 *
 * Longe o suficiente para não aparecer no campo de visão e perto o suficiente
 * para ser encontrada andando — a mesma ideia do Mofim, com um pouco menos de
 * distância porque é de dia e ela não vem "chegando".
 */
export const SHEEP_SPAWN_MIN_DISTANCE = 16;
export const SHEEP_SPAWN_MAX_DISTANCE = 30;
/** Leque de desvios em volta do jogador, para as quatro não nascerem em fila. */
export const SHEEP_SPAWN_SPREAD = 1.6;
/** Longe demais, ela sai da cena (some sem morrer). */
export const SHEEP_DESPAWN_DISTANCE = 44;
/** Bandos diferentes não nascem colados. */
export const SHEEP_MIN_GAP = 6;
/** Distância do líder a partir da qual a seguidora vai atrás (blocos). */
export const SHEEP_FOLLOW_GAP = 7;
/**
 * Cada ovelha anda no **seu** ritmo: ±12% em volta do passo do pasto
 * (0,48 a 0,62 bloco/s). É o que impede o bando de andar como um pelotão.
 */
export const SHEEP_PACE_SPREAD = 0.12;
/**
 * O lugar de cada seguidora em volta da líder (blocos). Sem um lugar próprio,
 * todas miravam o **ponto exato** da líder e acabavam umas dentro das outras.
 */
export const SHEEP_SLOT_MIN = 1.3;
export const SHEEP_SLOT_MAX = 2.8;

// ---------------------------------------------------------------- o susto
//
// A regra de quando se assustar é a mesma do Mofim (`shouldFlee`): jogador
// correndo ou andando rápido e perto assusta; **agachado, não**. O que muda é a
// resposta, escolhida no P6: perto do jogador ela **para e encara**; no golpe ela
// **corre para longe**.

/** Raio e velocidade do jogador que assustam (blocos/s). */
export const SHEEP_ALERT_RADIUS = 4.5;
export const SHEEP_ALERT_SPEED = 2.2;
/** Quanto tempo ela fica parada, de cabeça erguida, encarando quem chegou. */
export const SHEEP_ALERT_TIME = 1.8;
/** Quanto a cabeça sobe no susto (radianos) e em quanto tempo ela corre. */
export const SHEEP_ALERT_HEAD_LIFT = 0.45;
export const SHEEP_FLEE_TIME = 3.5;
export const SHEEP_FLEE_SPEED = 1.55;

// Parte 2: alimento exibido, não consumido. Mantém os ids reais do catálogo.
export const SHEEP_CHEW_SECONDS = 2.8;
export const SHEEP_CHEW_HZ = 3;
export const SHEEP_ATTRACT_RADIUS = 7.8;
export const SHEEP_ATTRACT_STOP = 2.2;
export const SHEEP_ATTRACT_SPEED = .72;
export function isSheepAttractedItem(itemId, ids = CATALOG_ID) {
    return Number.isInteger(itemId) && itemId > 0 &&
        (itemId === ids.APPLE || itemId === ids.TALL_GRASS ||
         itemId === ids.WHEAT_SEEDS || itemId === ids.WHEAT);
}
export function sheepInterestFor(itemId, distance, playerSpeed, crouching, ids = CATALOG_ID) {
    return isSheepAttractedItem(itemId, ids) && distance <= SHEEP_ATTRACT_RADIUS &&
        (crouching || playerSpeed < SHEEP_ALERT_SPEED);
}
// Freia antes do círculo de segurança e limita o passo até sua borda.
// O limite radial é conservador mesmo quando o corpo ainda está girando.
export function sheepApproachDistance(distance, requested, stop = SHEEP_ATTRACT_STOP) {
    return Math.min(Math.max(0, requested), Math.max(0, distance - stop));
}
export function applySheepChewPose(e, timer = e.chewingTimer) {
    const remaining = Math.max(0, Math.min(SHEEP_CHEW_SECONDS, Number(timer) || 0));
    const elapsed = SHEEP_CHEW_SECONDS - remaining;
    const strength = Math.min(1, elapsed / .16, remaining / .22);
    const phase = elapsed * Math.PI * 2 * SHEEP_CHEW_HZ;
    if (e.jaw) {
        e.jaw.position.x = .012 * Math.sin(phase) * strength;
        e.jaw.position.y = .665 - SHEEP_NECK_Y - (.006 + .009 * Math.cos(phase)) * strength;
        e.jaw.rotation.z = .065 * Math.sin(phase) * strength;
    }
    if (e.muzzle) {
        e.muzzle.position.x = .004 * Math.sin(phase) * strength;
        e.muzzle.position.y = .73 - SHEEP_NECK_Y - .003 * (1 + Math.cos(phase)) * strength;
    }
    return .025 * Math.sin(phase) * strength;
}
function cancelSheepInterest(e) {
    e.curious = false;
    e.chewingTimer = 0;
    applySheepChewPose(e, 0);
}
/** Espera entre dois golpes na mesma ovelha (segundos). */
export const SHEEP_HIT_COOLDOWN = HIT_COOLDOWN;
/** O susto pega nas companheiras até esta distância (blocos). */
export const SHEEP_SCARE_SPREAD = 6;
/**
 * Vida da ovelha: **quatro** golpes (o Mofim, menor, cai em três).
 */
export const SHEEP_HEALTH = 4;
/** Clarão do dano no corpo dela — o mesmo tempo do Mofim. */
export const SHEEP_HURT_FLASH = HURT_FLASH;
/** Empurrão do golpe, em blocos: é o que dá peso à batida. */
export const SHEEP_KNOCKBACK = KNOCKBACK_DISTANCE;
/**
 * Altura do **centro do corpo** dela, que é o que a mira precisa acertar.
 * O Mofim usa 0,45 (é baixinho); a ovelha tem o lombo bem mais alto.
 */
export const SHEEP_BODY_OFFSET = 0.6;
export const LAMB_GROWTH_SECONDS = 480;
export const LAMB_GRAZE_BONUS = 12;
export const LAMB_BIRTH_CHANCE = .45;
export const LAMB_SCALE = .62;
export const LAMB_FOLLOW_GAP = 1.0;
export const LAMB_PITCH_SCALE = 1.45;
export function lambBirthFor(size, roll) {
    return size >= 3 && size <= 4 && roll < LAMB_BIRTH_CHANCE;
}
export function lambPitchScale(entity) {
    return entity?.isBaby ? 1 + (LAMB_PITCH_SCALE - 1) * (1 - entity.growthProgress) : 1;
}
export function lambBounce(phase, walking, speed, growth) {
    return .055 * Math.abs(Math.sin(phase)) * walking * Math.min(1, Math.max(0,speed)/.9) * (1-growth);
}
// Modelo adulto com velo reservado desde o nascimento. A forma muda
// continuamente, sem reconstruir meshes, materiais ou texturas por quadro.
export function applyLambGrowth(model, progress) {
    const p=Math.max(0,Math.min(1,Number(progress)||0)), young=1-p;
    const size=LAMB_SCALE+(1-LAMB_SCALE)*p;
    model.growthProgress=p;model.isBaby=p<1;model.sizeScale=size;
    model.group.scale.setScalar(size);
    model.head.scale.setScalar(1+.28*young);
    model.body.scale.set(.62-.065*young,.52-.10*young,.86-.085*young);
    model.bodyY=.64-.01*young;
    model.body.position.y=model.bodyY;
    model.body.geometry=p<.65?model.shortFleeceGeometry:model.fullFleeceGeometry;
    const fleece=Math.max(0,(p-.65)/.35);
    for(let i=0;i<model.tufts.length;i++){
        const mesh=model.tufts[i],base=SHEEP_TUFTS[i];
        mesh.visible=fleece>0;
        mesh.scale.set(base.sx*fleece,base.sy*fleece,base.sz*fleece);
    }
    const top=model.head.getObjectByName('topknot');
    if(top){top.visible=fleece>0;top.scale.set(.29*fleece,.136*fleece,.24*fleece);}
    for(let i=0;i<model.ruff.length;i++){
        const mesh=model.ruff[i],base=SHEEP_RUFF_PARTS[i];
        mesh.position.x=base.x*(1-.16*young);
        mesh.scale.set(base.sx*(1.12-.26*young),base.sy*(1.30-.58*young),base.sz*(1.18-.40*young));
    }
    for(let i=0;i<model.legs.length;i++){
        const leg=model.legs[i],spot=SHEEP_LEG_SPOTS[i],length=1+.10*young;
        leg.position.set(spot.x*(1-.10*young),SHEEP_LEG_HEIGHT*length,spot.z*(1-.10*young));
        // Escala uniforme do rig mantém a solução planar exata. A largura
        // juvenil anterior é mantida nas malhas, não no pivô.
        leg.scale.setScalar(length);
        const width=(.90+.10*p)/length;
        model.upperLegs[i].scale.x=model.upperLegs[i].scale.z=SHEEP_LEG_WIDTH*width;
        model.lowerLegs[i].scale.x=model.lowerLegs[i].scale.z=SHEEP_LEG_WIDTH*width;
        model.hooves[i].scale.x=model.hooves[i].scale.z=(SHEEP_LEG_WIDTH+.01)*width;
    }
    model.bodyOffset=SHEEP_BODY_OFFSET*size;
    // Envelope local do corpo, orelhas e cabeça. O kit usa sua projeção AABB
    // no mundo, ao invés do cone adulto, durante a fase juvenil.
    model.hitboxHalfX=model.isBaby?(.46+.06*young)*size:0;
    model.hitboxHalfZ=model.isBaby?(.79+.09*young)*size:0;
    model.hitboxHeight=model.isBaby?(1.08+.10*young)*size:0;
    return size;
}
/** Carne que ela solta ao morrer (a lã só sai de quem ainda tem velo). */
export const SHEEP_MUTTON_MIN = 1;
export const SHEEP_MUTTON_MAX = 2;

/** Velocidade do pasto (blocos por segundo) — devagar de propósito. */
export const SHEEP_WANDER_SPEED = 0.55;
/** De quanto em quanto tempo ela escolhe outro ponto (segundos). */
export const SHEEP_TURN_MIN = 3.2;
export const SHEEP_TURN_MAX = 8;
/** Raio do passeio em volta de onde ela está. */
export const SHEEP_ROAM_MIN = 1.4;
export const SHEEP_ROAM_MAX = 4.2;
/** Abaixo disto o alvo conta como alcançado. */
export const SHEEP_ARRIVE = 0.15;

/**
 * A partir de que ponto do dia ela aparece.
 *
 * O jogo passa `day` de 0 (noite fechada) a 1 (dia claro) — `worldSky.day`. O
 * limiar fica acima do meio para ela nascer com o sol já subindo e sumir de
 * cena só quando a noite chega (o Mofim aparece justamente aí).
 */
export const SHEEP_DAY_THRESHOLD = 0.45;

/** Passada das patas: velocidade do ciclo e amplitude (radianos). */
export const SHEEP_STRIDE_SPEED = 5.4;
export const SHEEP_LEG_SWING = 0.5;

// ---------------------------------------------------------------- o andar
//
// Andar era o ponto mais duro da ovelha: o rumo do corpo era **reatribuído** a
// cada quadro (`heading = atan2(...)`), então trocar de alvo a fazia girar 180°
// num quadro só; a velocidade ia de 0 a 0,55 no mesmo quadro; e a passada das
// patas andava por **tempo**, não por distância — na fuga, 2,8× mais rápida, os
// pés escorregavam na grama. As três contas moram aqui, puras e testáveis.

/** Quanto o corpo gira por segundo ao mudar de rumo (rad/s). */
export const SHEEP_TURN_RATE = 3.4;
/**
 * Acima deste desvio do alvo ela **para e gira** antes de andar (rad ≈ 52°):
 * quadrúpede não anda de lado nem de costas.
 */
export const SHEEP_TURN_DEADZONE = 0.9;
/** Arranque e freio (blocos/s²). O freio é maior: ela para mais rápido do que sai. */
export const SHEEP_ACCEL = 2.4;
export const SHEEP_BRAKE = 3.6;
/**
 * Radianos de passada por bloco andado. Sai da conta antiga
 * (`SHEEP_STRIDE_SPEED` a `SHEEP_WANDER_SPEED`), então **andando** o passo
 * ficou exatamente como estava — o que muda é que agora ele acompanha a
 * distância em qualquer velocidade.
 */
export const SHEEP_STRIDE_PER_BLOCK = SHEEP_STRIDE_SPEED / SHEEP_WANDER_SPEED;
/** Duração do arco ao subir/decer degrau (segundos e blocos). */
export const SHEEP_HOP_TIME = 0.24;
export const SHEEP_GLIDE_TIME = 0.3;

// ---------------------------------------------------------------- pastar
//
// Ela come a grama **à frente do focinho**: para, abaixa a cabeça, morde o bloco
// do chão logo adiante e ele vira terra. A terra volta a ser grama sozinha, entre
// cinco e dez minutos — devagar o bastante para a marca do pasto durar, e sem
// deixar o campo esburacado para sempre.

/** A primeira pastagem chega antes: o jogador precisa ver acontecer. */
export const SHEEP_GRAZE_FIRST_MIN = 8;
export const SHEEP_GRAZE_FIRST_MAX = 20;
/** Depois disso, ela pasta de vez em quando (segundos entre uma e outra). */
export const SHEEP_GRAZE_REST_MIN = 30;
export const SHEEP_GRAZE_REST_MAX = 60;
/** Quanto tempo fica com a cabeça baixa em cada pastagem (segundos). */
export const SHEEP_GRAZE_TIME_MIN = 4;
export const SHEEP_GRAZE_TIME_MAX = 6;
/** Onde, dentro da pastagem, a mordida acontece (fração do tempo). */
export const SHEEP_GRAZE_BITE = 0.45;
/** Que fração do começo e do fim ela leva para descer e subir a cabeça. */
export const SHEEP_GRAZE_DIP = 0.2;
/** Até onde o focinho alcança, à frente do centro dela (blocos). */
export const SHEEP_GRAZE_REACH = 0.8;

/** Pivô do pescoço: a cabeça gira e desce em volta daqui. */
export const SHEEP_NECK_Y = 0.68;
export const SHEEP_NECK_Z = 0.4;
/** Inclinação da cabeça em repouso (radianos) — a mesma de antes do pasto. */
export const SHEEP_HEAD_REST = 0.1;
/** Quanto a cabeça desce e quanto o focinho inclina na pastagem completa. */
export const SHEEP_HEAD_DROP = 0.36;
export const SHEEP_HEAD_TILT = 1.0;

// ---------------------------------------------------------------- o pescoço

/**
 * O pescoço: a caixa que liga o corpo à cabeça.
 *
 * Sem ela, a cabeça descia 0,36 bloco para pastar e **flutuava solta** no ar —
 * o bicho parecia desmontar. O pescoço nasce no ombro, encontra a cabeça e
 * estica o quanto for preciso, então o vão é sempre zero.
 *
 * Grosso de propósito: no primeiro desenho ele tinha 0,2 de lado e, esticado,
 * virava um cano fino saindo da lã. Agora tem quase a largura do crânio (0,36) e
 * assenta na gola.
 */
export const SHEEP_NECK_WIDTH = 0.32;
export const SHEEP_NECK_DEPTH = 0.3;
/** Onde o pescoço nasce (dentro do corpo, na frente de cima). */
export const SHEEP_NECK_ANCHOR_Y = 0.72;
export const SHEEP_NECK_ANCHOR_Z = 0.3;
/** Onde ele encontra a cabeça (relativo ao pivô dela). */
export const SHEEP_NECK_HEAD_Y = 0.06;
export const SHEEP_NECK_HEAD_Z = -0.02;

/**
 * A gola: lã em volta do ombro, onde o pescoço entra no corpo.
 *
 * O pescoço é um bloco liso; sozinho, ele atravessa a lã do corpo numa linha
 * reta e o encaixe aparece como uma costura. Três peças em volta do ombro
 * escondem a junta e fazem o peito parecer fofo — é o que dá o volume que a
 * caixa do corpo não tem. Elas ficam paradas no corpo (não seguem a cabeça).
 */
export const SHEEP_RUFF_PARTS = Object.freeze([
    Object.freeze({ x: 0, y: 0.78, z: 0.34, sx: 0.46, sy: 0.18, sz: 0.2 }),
    Object.freeze({ x: -0.25, y: 0.74, z: 0.31, sx: 0.14, sy: 0.18, sz: 0.18 }),
    Object.freeze({ x: 0.25, y: 0.74, z: 0.31, sx: 0.14, sy: 0.18, sz: 0.18 }),
]);

// ---------------------------------------------------------------- o olhar

/** Até onde a ovelha repara no jogador (blocos) — mais longe que o susto. */
export const SHEEP_NOTICE_RADIUS = 7;
/**
 * Campo de visão: cosseno do meio ângulo. -0,34 ≈ 140° de abertura — ela vê o
 * que está à frente e dos lados, não o que está atrás.
 */
export const SHEEP_VIEW_MIN_DOT = -0.34;
/** Nem toda ovelha repara no jogador: com atenção abaixo disso, ela percebe. */
export const SHEEP_NOTICE_CHANCE = 0.6;
/** A reação não é instantânea: a cabeça vira depois de um instante. */
export const SHEEP_NOTICE_DELAY_MIN = 0.12;
export const SHEEP_NOTICE_DELAY_MAX = 0.5;
/** O vizinho assustado puxa o outro, mas com atraso. */
export const SHEEP_CONTAGION_DELAY_MIN = 0.18;
export const SHEEP_CONTAGION_DELAY_MAX = 0.45;
/**
 * Quem entra no susto alheio: atenção abaixo disso. É mais frouxo que
 * `SHEEP_NOTICE_CHANCE` de propósito (o bicho sente a vizinha correndo mesmo
 * sem ter visto o jogador), mas não pega o bando inteiro.
 */
export const SHEEP_CONTAGION_CHANCE = 0.8;
/** Giro do corpo ao encarar (rad/s) e suavização do olhar (1/s). */
export const SHEEP_BODY_TURN_SPEED = 1.8;
export const SHEEP_LOOK_SMOOTH = 9;
/** Além deste ângulo a cabeça não vira mais sozinha: o corpo acompanha. */
export const SHEEP_LOOK_MAX_YAW = 1.1;
/** Curiosidade: a cabeça inclina de lado enquanto olha. */
export const SHEEP_LOOK_TILT = 0.22;
/**
 * Quão rápido a cabeça **sai** do pasto (1/s). Descer acompanha o envelope do
 * pasto na hora — o que precisa de animação é a subida, quando algo a
 * interrompe no meio da mordida.
 */
export const SHEEP_PASTO_SMOOTH = 7;

// ---------------------------------------------------------------- a vida parada
//
// Parada, a ovelha era uma estátua: só a cabeça do pasto se mexia. Respiração,
// cauda, orelha e o espiar entram aqui — devagar e fora de fase entre as
// ovelhas, para o bando não parecer um coral.

/** Ciclos de respiração por segundo (≈ 2,4 s cada) e o quanto a lã sobe. */
export const SHEEP_BREATH_RATE = 0.42;
export const SHEEP_BREATH_LIFT = 0.012;
/** Cauda: velocidade do vai e vem (rad/s) e amplitude (rad). */
export const SHEEP_TAIL_RATE = 2.1;
export const SHEEP_TAIL_SWAY = 0.14;
/** Tremor de orelha: amplitude, duração e o intervalo entre um e outro. */
export const SHEEP_EAR_TWITCH = 0.22;
export const SHEEP_EAR_TWITCH_TIME = 0.32;
export const SHEEP_EAR_TWITCH_MIN = 3.2;
export const SHEEP_EAR_TWITCH_MAX = 6.5;
/** Espiar: quanto a cabeça vira (rad) e de quanto em quanto tempo (s). */
export const SHEEP_IDLE_LOOK = 0.4;
export const SHEEP_IDLE_LOOK_MIN = 5;
export const SHEEP_IDLE_LOOK_MAX = 9;

/** A grama comida volta a crescer entre cinco e dez minutos (segundos). */
export const SHEEP_REGROW_MIN = 300;
export const SHEEP_REGROW_MAX = 600;
/** Quantas células ficam na fila de crescimento; as mais antigas saem. */
export const SHEEP_REGROW_LIMIT = 128;

// ---------------------------------------------------------------- a lã e a tesoura

/** Quantos fardos de lã saem de uma tosquia. */
export const SHEEP_WOOL_MIN = 1;
export const SHEEP_WOOL_MAX = 4;
/** Quantos fardos saem ao morrer com velo. */
export const SHEEP_DEATH_WOOL_MIN = 2;
export const SHEEP_DEATH_WOOL_MAX = 4;
/** Depois de tosquiada, a lã volta entre cinco e oito minutos. */
export const SHEEP_WOOL_REGROW_MIN = 300;
export const SHEEP_WOOL_REGROW_MAX = 480;
/** Cada pastagem enquanto tosquiada adianta o crescimento (segundos). */
export const SHEEP_WOOL_GRAZE_BONUS = 90;
// ---------------------------------------------------------------- o balido
//
// Duas situações, dois sons: o **chamado** de passeio (de vez em quando, andando
// ou pastando) e o **"cheguei perto"** (quando o jogador entra no raio dela). O
// silêncio é o padrão: bicho que bale sem parada vira zumbido.

/** De quanto em quanto tempo ela bale sozinha (segundos). */
export const SHEEP_BLEAT_IDLE_MIN = 14;
export const SHEEP_BLEAT_IDLE_MAX = 34;
/** Distância (blocos) em que o jogador "chega perto" e ela bale. */
export const SHEEP_BLEAT_NEAR_RADIUS = 5;
/** Espera entre dois balidos de "chegou perto", e entre dois balidos quaisquer. */
export const SHEEP_BLEAT_NEAR_COOLDOWN = 22;
export const SHEEP_BLEAT_COOLDOWN = 4;
/** Além desta distância o balido não é ouvido — quem chama decide o volume. */
export const SHEEP_BLEAT_RANGE = 20;

/**
 * Cor da lã → nome do item no catálogo. Fica aqui, e não no jogo, para o teste
 * conferir que as três cores têm item; quem troca o nome pelo ID é o `game.js`,
 * que é o único que conhece o catálogo.
 */
export const SHEEP_WOOL_ITEMS = Object.freeze({
    white: 'WOOL_WHITE', gray: 'WOOL_GRAY', black: 'WOOL_BLACK',
});

// ---------------------------------------------------------------- a arte da ovelha
//
// Medidas em blocos, com o **pé no y = 0** (o grupo é posto na altura do chão).
// O desenho escolhido no comparativo de opções foi o "fofinho": a lã não é um
// bloco só, e sim um miolo com tufos em volta — é o que faz a silhueta ser de
// ovelha e não de porco de caixa. Junto vieram o casco escuro e o brilho no
// olho, que dão leitura de bicho de perto.

/**
 * Altura da pata e do casco (blocos). A pata gira no quadril, o casco vai junto.
 *
 * A pata entra um dedo dentro da lã (a barriga fica em 0,39): sem essa sobra
 * aparecia uma fresta entre a perna e o corpo, e a ovelha parecia flutuar.
 */
export const SHEEP_LEG_HEIGHT = 0.4;
export const SHEEP_HOOF_HEIGHT = 0.08;
export const SHEEP_KNEE_HEIGHT = SHEEP_LEG_HEIGHT / 2;
const SHEEP_UPPER_LINK = SHEEP_LEG_HEIGHT / 2;
const SHEEP_LOWER_LINK = SHEEP_KNEE_HEIGHT - SHEEP_HOOF_HEIGHT / 2;
const SHEEP_JOINT_NAMES = Object.freeze(['frontLeft','frontRight','backLeft','backRight']);
const SHEEP_LEG_WIDTH = 0.16;

/** Os quatro cantos onde ficam as patas (frente-esquerda, frente-direita, trás…). */
export const SHEEP_LEG_SPOTS = Object.freeze([
    Object.freeze({ x: 0.18, z: 0.27 }),
    Object.freeze({ x: -0.18, z: 0.27 }),
    Object.freeze({ x: 0.18, z: -0.27 }),
    Object.freeze({ x: -0.18, z: -0.27 }),
]);

/**
 * Os tufos de lã em volta do corpo.
 *
 * Cada um é uma caixa de tamanho diferente: é a irregularidade deles que dá o
 * "fofinho". Mexer aqui muda a silhueta sem tocar em mais nada.
 */
export const SHEEP_TUFTS = Object.freeze([
    // Ombros e traseiro: sobreposição com o núcleo, assimetria discreta.
    Object.freeze({ x: -0.25, y: 0.65, z: 0.31, sx: 0.29, sy: 0.29, sz: 0.29 }),
    Object.freeze({ x: 0.25, y: 0.63, z: 0.30, sx: 0.28, sy: 0.27, sz: 0.30 }),
    Object.freeze({ x: -0.25, y: 0.64, z: -0.32, sx: 0.28, sy: 0.29, sz: 0.30 }),
    Object.freeze({ x: 0.26, y: 0.66, z: -0.30, sx: 0.28, sy: 0.30, sz: 0.31 }),
    // Flancos largos e arredondados, com barriga baixa mas patas livres.
    Object.freeze({ x: -0.30, y: 0.62, z: 0.00, sx: 0.25, sy: 0.36, sz: 0.43 }),
    Object.freeze({ x: 0.30, y: 0.63, z: -0.02, sx: 0.26, sy: 0.34, sz: 0.42 }),
    // Lombo em camadas, sem torre de cubinhos.
    Object.freeze({ x: -0.13, y: 0.86, z: -0.10, sx: 0.30, sy: 0.23, sz: 0.36 }),
    Object.freeze({ x: 0.14, y: 0.87, z: 0.08, sx: 0.29, sy: 0.22, sz: 0.35 }),
    Object.freeze({ x: 0.02, y: 0.85, z: -0.37, sx: 0.32, sy: 0.23, sz: 0.28 }),
]);

/**
 * As três lãs, com a fatia de sorteio de cada uma.
 *
 * `upTo` é cumulativo: o sorteio é um número em [0, 1) e vale a primeira faixa
 * que o alcança. Somar as fatias (0,68 / 0,20 / 0,12) é o que o teste confere.
 */
export const SHEEP_COATS = [
    { key: 'white', label: 'branca', wool: WOOL_PALETTES.white.tint, upTo: 0.68 },
    { key: 'gray', label: 'cinza', wool: WOOL_PALETTES.gray.tint, upTo: 0.88 },
    { key: 'black', label: 'preta', wool: WOOL_PALETTES.black.tint, upTo: 1 },
];

/** Cor da lã sorteada para um número em [0, 1). */
export function coatFor(roll) {
    const value = Number.isFinite(roll) ? roll : 0;
    const clamped = value < 0 ? 0 : value >= 1 ? 0.999999 : value;
    return SHEEP_COATS.find(coat => clamped < coat.upTo) ?? SHEEP_COATS[SHEEP_COATS.length - 1];
}

/** É hora de ovelha no pasto? O céu diz (`day` de 0 a 1); sem céu, não é. */
export function isPastureTime(day) {
    const value = Number(day);
    return Number.isFinite(value) && value >= SHEEP_DAY_THRESHOLD;
}

/**
 * Onde ela nasce: um ponto em volta do jogador, sorteado por tentativa.
 *
 * Separado do sistema para o teste poder conferir distância e espalhamento sem
 * mundo nenhum.
 */
export function spawnPointFor({
    origin = { x: 0, z: 0 },
    seed = 0,
    attempt = 0,
    hash2 = defaultHash2,
} = {}) {
    const angle = hash2(seed, attempt, 41) * Math.PI * 2;
    const distance = SHEEP_SPAWN_MIN_DISTANCE
        + hash2(seed, attempt, 89) * (SHEEP_SPAWN_MAX_DISTANCE - SHEEP_SPAWN_MIN_DISTANCE);
    return {
        x: origin.x + Math.cos(angle) * distance,
        z: origin.z + Math.sin(angle) * distance,
        angle,
        distance,
    };
}

/** Alvo do próximo trecho de pasto, em volta de onde ela está. */
export function wanderTargetFor({
    x = 0, z = 0, seed = 0, id = 0, at = 0, hash2 = defaultHash2,
} = {}) {
    const sorteio = seed + id * 104729 + Math.floor(at * 0.25);
    const angle = hash2(sorteio, id, 7) * Math.PI * 2;
    const distance = SHEEP_ROAM_MIN + hash2(sorteio, id, 13) * (SHEEP_ROAM_MAX - SHEEP_ROAM_MIN);
    const duration = SHEEP_TURN_MIN + hash2(seed + id * 7919, Math.floor(at * 0.5), 23)
        * (SHEEP_TURN_MAX - SHEEP_TURN_MIN);
    return { x: x + Math.cos(angle) * distance, z: z + Math.sin(angle) * distance, duration };
}

/**
 * Rotação das quatro patas para uma fase da passada.
 *
 * Em diagonal (frente-esquerda com trás-direita, e vice-versa): é assim que um
 * quadrúpede anda, e é o que faz quatro patas parecerem um passo em vez de um
 * trem. Ordem: frente-esquerda, frente-direita, trás-esquerda, trás-direita.
 */
/**
 * Cinemática planar de dois elos. Fase 0 é contato da diagonal FL/BR;
 * fase π é contato FR/BL, exatamente como sheepFootstepMask.
 * Na fase de apoio o alvo longitudinal recua pela distância andada.
 * A altura do quadril é resolvida pela extensão real da cadeia, de modo
 * que a sola horizontal permanece no plano y=0, mesmo com microflexão.
 * Durante o balanço a flexão encurta a cadeia e levanta a sola.
 * out pode ser reutilizado pelo chamador, sem alocação no loop.
 */
export function sheepJointPose(phase,index,speed,walking=1,pasto=0,step=0,length=1,out={}) {
    const tau=2*Math.PI,rad=Math.PI/180;
    const wave=((phase+(index===0||index===3?0:Math.PI))%tau+tau)%tau;
    const stance=wave<Math.PI;
    const t=stance?wave/Math.PI:(wave-Math.PI)/Math.PI;
    const w=Math.max(0,Math.min(1,walking)),run=Math.max(0,Math.min(1,(speed-SHEEP_WANDER_SPEED)/(SHEEP_FLEE_SPEED-SHEEP_WANDER_SPEED)));
    // A diferença traseira vive dentro da fase aérea: contato diagonal
    // permanece exato, sem alterar o relógio da poeira.
    const organic=t+(index>=2?.075:0)*Math.sin(Math.PI*t);
    const smooth=organic*organic*(3-2*organic);
    const travel=Math.PI/(2*SHEEP_STRIDE_PER_BLOCK)*w;
    const z=travel*(stance?1-2*t:-1+2*smooth);
    const support=stance?2.5+3.5*(1-t)**4+1.5*t**4:4+2*t;
    const grazing=index<2?4*Math.max(0,Math.min(1,pasto))*(1-w):0;
    const baseline=(support*w+grazing)*rad;
    const peak=(28+22*run)*(index>=2?.94:1);
    const swing=stance?0:Math.max(0,peak-support)*Math.sin(Math.PI*organic)**1.35*w;
    const climb=index<2?16*Math.max(0,Math.min(1,step)):0;
    const knee=Math.min(65*rad,baseline+(swing+climb)*rad);
    const a=SHEEP_UPPER_LINK*length,b=SHEEP_LOWER_LINK*length;
    const r=Math.hypot(a+b*Math.cos(knee),b*Math.sin(knee));
    const rBase=Math.hypot(a+b*Math.cos(baseline),b*Math.sin(baseline));
    const targetZ=Math.max(-r+.00001,Math.min(r-.00001,z));
    const hip=Math.asin(-targetZ/r)-Math.atan2(b*Math.sin(knee),a+b*Math.cos(knee));
    const centerY=Math.sqrt(Math.max(0,rBase*rBase-targetZ*targetZ));
    out.hipAngle=hip;out.kneeAngle=knee;
    out.hipY=SHEEP_HOOF_HEIGHT*length/2+centerY;
    out.soleZ=targetZ;
    out.soleY=centerY-Math.sqrt(Math.max(0,r*r-targetZ*targetZ));
    out.stance=stance;
    return out;
}

/** Aplica a cadeia e devolve o balanço do tronco no mesmo referencial local. */
export function applySheepLegPose(model,phase,speed,walking,pasto=0,step=0) {
    let bob=0;
    for(let i=0;i<model.legs.length;i++){
        const hip=model.legs[i],knee=model.knees[i],hoof=model.hooves[i];
        const length=hip.scale.y;
        const pose=sheepJointPose(phase,i,speed,walking,pasto,step,length,hip.userData.jointPose);
        hip.rotation.x=pose.hipAngle;hip.position.y=pose.hipY;
        knee.rotation.x=pose.kneeAngle;
        // Sola nivelada: cancela o ângulo acumulado dos dois elos.
        hoof.rotation.x=-pose.hipAngle-pose.kneeAngle;
        bob+=pose.hipY-SHEEP_LEG_HEIGHT*length;
    }
    return bob/model.legs.length;
}

// Contrato histórico da função pura: mantido para consumidores/testes antigos.
export function legPose(stride) {
    const swing = Math.sin(stride) * SHEEP_LEG_SWING;
    return [swing, -swing, -swing, swing];
}

/**
 * O passo para o alvo: vira o corpo sem estalo e só anda de frente.
 *
 * Devolve o rumo novo, a distância a andar neste quadro (0 quando está só
 * girando) e se ainda está girando. O rumo gira no máximo `turnRate * dt` por
 * quadro — é a diferença entre uma ovelha e uma peça de tabuleiro.
 */
export function walkStep(heading, dirX, dirZ, speed, dt, {
    turnRate = SHEEP_TURN_RATE, deadzone = SHEEP_TURN_DEADZONE,
} = {}) {
    const atual = Number(heading) || 0;
    const dx = Number(dirX) || 0;
    const dz = Number(dirZ) || 0;
    const comprimento = Math.hypot(dx, dz);
    const passo = Math.max(0, Number(speed) || 0) * Math.max(0, Number(dt) || 0);
    if (!(comprimento > 1e-6)) return { heading: atual, distance: 0, turning: false };
    const alvo = Math.atan2(dx, dz);
    const rumo = turnTowardAngle(atual, alvo, Math.max(0, turnRate) * Math.max(0, Number(dt) || 0));
    const desvio = Math.abs(wrapAngle(alvo - rumo));
    return {
        heading: rumo,
        // Alvo muito para o lado: gira no lugar e anda depois.
        distance: desvio > deadzone ? 0 : passo,
        turning: desvio > 1e-3,
    };
}

/**
 * A velocidade andando até a desejada, sem pulo: acelera a `accel` e freia a
 * `brake` (blocos/s²). Devolve a velocidade do quadro.
 */
export function approachSpeed(current, target, dt, {
    accel = SHEEP_ACCEL, brake = SHEEP_BRAKE,
} = {}) {
    const atual = Math.max(0, Number(current) || 0);
    const querida = Math.max(0, Number(target) || 0);
    const passo = Math.max(0, dt) * (querida > atual ? Math.max(0, accel) : Math.max(0, brake));
    if (Math.abs(querida - atual) <= passo) return querida;
    return atual + Math.sign(querida - atual) * passo;
}

/**
 * A fase da passada anda pela **distância**: dois passos por bloco rendem a
 * mesma cadência a 0,55 ou a 1,55 bloco/s — o pé nunca escorrega.
 */
// Contato: a diagonal que começa o apoio cruza zero no seno da passada.
// O casco fica exatamente sob o quadril no cruzamento. O bitmask evita
// arrays/callbacks por frame e limita a dois contatos diagonais num engasgo.
export const SHEEP_DUST_MIN_SPEED = .90;
export function sheepFootstepMask(previous,next) {
    if(!Number.isFinite(previous)||!Number.isFinite(next)||next<=previous)return 0;
    const first=Math.floor(previous/Math.PI)+1,last=Math.floor(next/Math.PI);
    if(last<first)return 0;
    if(last>first)return 15;
    return last%2===0?9:6;
}
export function sheepGroundStepMask(previous,next,distance,dt,fleeing,grounded,quality) {
    if(!fleeing||!grounded||!(quality>0)||!(dt>0)||!(distance/dt>=SHEEP_DUST_MIN_SPEED))return 0;
    return sheepFootstepMask(previous,next);
}
export function strideAdvance(phase, distance) {
    const andado = Math.max(0, Number(distance) || 0);
    return (Number(phase) || 0) + andado * SHEEP_STRIDE_PER_BLOCK;
}

/**
 * A vida parada, em números prontos para o modelo.
 *
 * Cada ovelha tem a **sua** fase (sorteada do `id`), então o bando não respira,
 * não balança a cauda nem treme a orelha em uníssono. Devolve:
 *
 * - `breath`: quanto a lã sobe (metros, ±`SHEEP_BREATH_LIFT`);
 * - `tail`: giro da cauda (rad, ±`SHEEP_TAIL_SWAY`);
 * - `ear` / `earSide`: tremor de **uma** orelha, em janelas curtas;
 * - `look`: o espiar de lado (rad), que some com a cabeça no pasto (`pasto`).
 */
export function idlePoseFor(at, id, { pasto = 0 } = {}) {
    const t = Math.max(0, Number(at) || 0);
    const seed = Number(id) || 0;
    const fase = defaultHash2(seed, 7, 907) * Math.PI * 2;

    // Respiração e cauda: dois vaivéns, a cauda mais rápida.
    const respiracao = Math.sin(t * SHEEP_BREATH_RATE * Math.PI * 2 + fase);
    const cauda = Math.sin(t * SHEEP_TAIL_RATE + fase * 0.7);

    // Orelha: uma janela curta de tremor a cada 3–6 s, num lado só, sorteado.
    const intervalo = SHEEP_EAR_TWITCH_MIN
        + defaultHash2(seed, 11, 911) * (SHEEP_EAR_TWITCH_MAX - SHEEP_EAR_TWITCH_MIN);
    const dentroDaJanela = (t + fase) % intervalo;
    const tremor = dentroDaJanela < SHEEP_EAR_TWITCH_TIME
        ? Math.sin((dentroDaJanela / SHEEP_EAR_TWITCH_TIME) * Math.PI) * SHEEP_EAR_TWITCH
        : 0;
    const lado = defaultHash2(seed, Math.floor((t + fase) / intervalo), 913) < 0.5 ? 0 : 1;

    // Espiar: a cada 5–9 s a cabeça vira para um lado, segura e volta.
    const ciclo = SHEEP_IDLE_LOOK_MIN
        + defaultHash2(seed, 13, 917) * (SHEEP_IDLE_LOOK_MAX - SHEEP_IDLE_LOOK_MIN);
    const volta = (t + fase * 0.5) / ciclo;
    const ponto = volta - Math.floor(volta);
    const envelope = ponto < 0.12 ? ponto / 0.12
        : ponto < 0.4 ? 1
            : ponto < 0.52 ? (0.52 - ponto) / 0.12
                : 0;
    const ladoDoOlhar = defaultHash2(seed, Math.floor(volta), 919) < 0.5 ? -1 : 1;
    // Focinho na grama: espiar fica para depois (a cabeça já está ocupada).
    const naGrama = Math.min(1, Math.max(0, Number(pasto) || 0));

    return {
        breath: SHEEP_BREATH_LIFT * respiracao,
        tail: SHEEP_TAIL_SWAY * cauda,
        ear: tremor,
        earSide: lado,
        look: ladoDoOlhar * SHEEP_IDLE_LOOK * envelope * (1 - naGrama),
    };
}

/** Quantas ovelhas nascem juntas, a partir de um sorteio de 0 a 1. */
export function herdSizeFor(roll) {
    const r = Math.min(0.999999, Math.max(0, Number(roll) || 0));
    return SHEEP_HERD_MIN + Math.floor(r * (SHEEP_HERD_MAX - SHEEP_HERD_MIN + 1));
}

/**
 * Onde nasce uma companheira do bando: um ponto em volta da primeira, em ângulo
 * e raio sorteados. Função pura — o teste confere o espaçamento sem mundo.
 */
export function herdSpotFor({ x, z, seed = 0, attempt = 0, member = 1, hash2: hash = defaultHash2 }) {
    const angle = hash(seed, attempt * 31 + member, 167) * Math.PI * 2;
    const radius = SHEEP_HERD_SPREAD_MIN
        + hash(seed, attempt * 17 + member, 191) * (SHEEP_HERD_SPREAD_MAX - SHEEP_HERD_SPREAD_MIN);
    return { x: x + Math.cos(angle) * radius, z: z + Math.sin(angle) * radius };
}

/**
 * A velocidade de passeio **desta** ovelha (blocos/s).
 *
 * Sai de `SHEEP_WANDER_SPEED` com ±`SHEEP_PACE_SPREAD`, sorteado uma vez pelo
 * `id`: no bando cada uma anda no seu ritmo, e a que ficou para trás alcança as
 * outras em vez de andar colada.
 */
export function walkSpeedFor(id, { base = SHEEP_WANDER_SPEED, spread = SHEEP_PACE_SPREAD } = {}) {
    const sorteio = defaultHash2(Number(id) || 0, 5, 929);
    return Math.max(0, Number(base) || 0) * (1 + (sorteio * 2 - 1) * Math.max(0, Number(spread) || 0));
}

/**
 * O lugar dela no bando: um ângulo e um raio próprios em volta da líder.
 *
 * Fixo por ovelha (sorteado do `id`), então o bando se abre num círculo em vez
 * de formar fila atrás da líder.
 */
export function herdSlotFor(id) {
    const seed = Number(id) || 0;
    return {
        angle: defaultHash2(seed, 3, 937) * Math.PI * 2,
        radius: SHEEP_SLOT_MIN + defaultHash2(seed, 9, 941) * (SHEEP_SLOT_MAX - SHEEP_SLOT_MIN),
    };
}

/** O ponto do lugar dela, relativo ao lugar onde a líder está. */
export function herdSlotSpot(x, z, id) {
    const lugar = herdSlotFor(id);
    return {
        x: (Number(x) || 0) + Math.cos(lugar.angle) * lugar.radius,
        z: (Number(z) || 0) + Math.sin(lugar.angle) * lugar.radius,
    };
}

/**
 * A célula de chão que o focinho alcança, dado o rumo dela.
 *
 * `heading` é o mesmo ângulo do `group.rotation.y`: o modelo olha para +z, então
 * à frente é `(sin, cos)`. Função pura de propósito — o teste confere a conta sem
 * precisar de mundo nem de THREE.
 */
export function grazeCellFor({ x, z, heading, reach = SHEEP_GRAZE_REACH }) {
    return {
        x: Math.floor(x + Math.sin(heading) * reach),
        z: Math.floor(z + Math.cos(heading) * reach),
    };
}

/**
 * O quanto a cabeça está abaixada dentro da pastagem: 0 no começo, 1 no meio,
 * 0 no fim. Ela desce nos primeiros 20% do tempo, fica embaixo e sobe nos
 * últimos 20% — o miolo parado é onde acontece a mordida.
 */
export function grazeEnvelope(progress) {
    const p = Math.min(1, Math.max(0, Number(progress) || 0));
    if (p <= 0 || p >= 1) return 0;
    if (p < SHEEP_GRAZE_DIP) return p / SHEEP_GRAZE_DIP;
    if (p > 1 - SHEEP_GRAZE_DIP) return (1 - p) / SHEEP_GRAZE_DIP;
    return 1;
}

/**
 * A pose da cabeça para um envelope de pastagem (0 em pé, 1 com o focinho no
 * chão). Fica numa função só porque o teste e a animação precisam da mesma
 * conta: com o pescoço em `SHEEP_NECK_Y`, descer `SHEEP_HEAD_DROP` e inclinar
 * `SHEEP_HEAD_TILT` deixa o focinho encostado na grama da frente.
 */
export function headPoseFor(envelope) {
    const e = Math.min(1, Math.max(0, Number(envelope) || 0));
    return {
        rotationX: SHEEP_HEAD_REST + SHEEP_HEAD_TILT * e,
        y: SHEEP_NECK_Y - SHEEP_HEAD_DROP * e,
        z: SHEEP_NECK_Z + 0.04 * e,
    };
}

/**
 * Onde o pescoço fica, dado o pivô da cabeça.
 *
 * Devolve o centro (y, z), o comprimento e a inclinação em X — o jogo escala a
 * caixa em Y e gira em X com isso. É a peça que impede a cabeça de desgrudar do
 * corpo quando ela pasta.
 */
export function neckPoseFor(headY, headZ) {
    const y0 = SHEEP_NECK_ANCHOR_Y;
    const z0 = SHEEP_NECK_ANCHOR_Z;
    const y1 = (Number(headY) || 0) + SHEEP_NECK_HEAD_Y;
    const z1 = (Number(headZ) || 0) + SHEEP_NECK_HEAD_Z;
    const dy = y1 - y0;
    const dz = z1 - z0;
    return {
        y: (y0 + y1) / 2,
        z: (z0 + z1) / 2,
        length: Math.max(0.02, Math.hypot(dy, dz)),
        // O cubo é vertical: girar em X leva o +Y para a direção do pescoço.
        rotationX: Math.atan2(dz, dy),
    };
}

/** Ângulo no intervalo de -π a π (para comparar rumos sem dar a volta). */
export function wrapAngle(angle) {
    const a = Number(angle) || 0;
    const volta = Math.PI * 2;
    return ((a + Math.PI) % volta + volta) % volta - Math.PI;
}

/** Rumo de `de` para `para`, no mesmo sistema do `heading` (0 = +z). */
export function angleTo(fromX, fromZ, toX, toZ) {
    return Math.atan2((Number(toX) || 0) - (Number(fromX) || 0), (Number(toZ) || 0) - (Number(fromZ) || 0));
}

/**
 * Gira `current` na direção de `target` sem passar do alvo e sem dar um pulo:
 * no máximo `maxStep` radianos por chamada.
 */
export function turnTowardAngle(current, target, maxStep) {
    const delta = wrapAngle((Number(target) || 0) - (Number(current) || 0));
    const step = Math.max(0, Number(maxStep) || 0);
    if (Math.abs(delta) <= step) return wrapAngle(Number(target) || 0);
    return wrapAngle((Number(current) || 0) + Math.sign(delta) * step);
}

/**
 * Ela repara no jogador? Três condições, todas de uma vez:
 *
 * - **raio**: longe demais, não vê;
 * - **campo de visão**: `viewDot` é o cosseno do ângulo entre a cara dela e a
 *   direção do jogador — pastando de costas, não vê;
 * - **atenção**: cada ovelha tem a sua (`attention`, 0..1). Acima de
 *   `SHEEP_NOTICE_CHANCE` ela está distraída e continua no pasto. É o que faz
 *   o bando **não** reagir em uníssono.
 */
export function sheepNotices({
    distance,
    viewDot = 1,
    attention = 0,
    radius = SHEEP_NOTICE_RADIUS,
    minDot = SHEEP_VIEW_MIN_DOT,
    chance = SHEEP_NOTICE_CHANCE,
} = {}) {
    const d = Number(distance);
    if (!(d <= radius)) return false;
    if (!(Number(viewDot) >= minDot)) return false;
    return Number(attention) < chance;
}

/** Quanto tempo a reação demora (sorteado por ovelha e por instante). */
export function noticeDelayFor(id, at, {
    min = SHEEP_NOTICE_DELAY_MIN, max = SHEEP_NOTICE_DELAY_MAX,
} = {}) {
    const roll = defaultHash2(Number(id) || 0, Math.round(Number(at) || 0), 631);
    return min + roll * (max - min);
}

/**
 * Vale um balido agora? Devolve o motivo — `'near'` (o jogador chegou perto) ou
 * `'call'` (chamado de passeio) — ou `null` para ficar quieta.
 *
 * `'near'` só acontece na **transição** de longe para perto (`near && !wasNear`):
 * ficar parado do lado dela não faz a ovelha balir a cada quadro. O chamado de
 * passeio segue um relógio sorteado, e os dois respeitam uma espera comum para
 * não saírem colados.
 */
export function bleatFor({
    at,
    distance,
    near = false,
    wasNear = false,
    pending = null,
    lastBleatAt = -Infinity,
    nextIdleAt = Infinity,
    cooldown = SHEEP_BLEAT_COOLDOWN,
    range = SHEEP_BLEAT_RANGE,
    nearCooldown = SHEEP_BLEAT_NEAR_COOLDOWN,
} = {}) {
    if (!(distance <= range)) return null;
    if (at - lastBleatAt < cooldown) return null;
    if (pending) return pending;
    if (near && !wasNear) {
        // O "chegou perto" tem espera própria e mais longa: sem ela, sair e
        // voltar do raio dela viraria uma metralhadora de balidos.
        return at - lastBleatAt < nearCooldown ? null : 'near';
    }
    return at >= nextIdleAt ? 'call' : null;
}

/**
 * Quantos fardos saem de uma tosquia, de um a quatro em partes iguais.
 */
export function woolCountFor(roll) {
    const r = Math.min(0.999999, Math.max(0, Number(roll) || 0));
    return SHEEP_WOOL_MIN + Math.floor(r * (SHEEP_WOOL_MAX - SHEEP_WOOL_MIN + 1));
}

/**
 * O que uma ovelha solta ao morrer.
 *
 * A **carne sai sempre** (com velo ou tosquiada); a **lã só sai de quem ainda
 * tem velo** — tosquiar antes de matar rende a lã na mão, matar uma tosquiada
 * não rende lã nenhuma. É a regra combinada com o jogador.
 */
export function sheepDropsFor({ coat = 'white', sheared = false, isBaby = false, woolRoll = 0, meatRoll = 0 } = {}) {
    if (isBaby) return { coat, wool: 0, mutton: 0 };
    const rWool = Math.min(0.999999, Math.max(0, Number(woolRoll) || 0));
    const wool = sheared ? 0 : SHEEP_DEATH_WOOL_MIN + Math.floor(rWool * (SHEEP_DEATH_WOOL_MAX - SHEEP_DEATH_WOOL_MIN + 1));
    const r = Math.min(0.999999, Math.max(0, Number(meatRoll) || 0));
    const mutton = SHEEP_MUTTON_MIN + Math.floor(r * (SHEEP_MUTTON_MAX - SHEEP_MUTTON_MIN + 1));
    return { coat, wool, mutton };
}

/** Quanto tempo até a próxima pastagem, a partir de um sorteio de 0 a 1. */
export function grazeDelayFor(roll, first = false) {
    const r = Math.min(1, Math.max(0, Number(roll) || 0));
    const [min, max] = first
        ? [SHEEP_GRAZE_FIRST_MIN, SHEEP_GRAZE_FIRST_MAX]
        : [SHEEP_GRAZE_REST_MIN, SHEEP_GRAZE_REST_MAX];
    return min + r * (max - min);
}

// Molde voxel chanfrado: seis faces planas, faixas de bevel nas arestas e
// cantos arredondados. Os nomes e escalas dos meshes continuam os mesmos.
export function createWoolVolumeGeometry(THREE, clipped = false) {
    const radius = clipped ? .09 : .18;
    const core = .5 - radius;
    const geometry = new THREE.BoxGeometry(1, 1, 1, 3, 3, 3);
    const pos = geometry.attributes.position, normal = geometry.attributes.normal;
    const uv = geometry.attributes.uv;
    const snap = v => Math.abs(v) > .49 ? Math.sign(v) * .5 : Math.sign(v) * core;
    const bound = v => Math.max(-core, Math.min(core, v));
    for (let i = 0; i < pos.count; i++) {
        const x = snap(pos.getX(i)), y = snap(pos.getY(i)), z = snap(pos.getZ(i));
        const bx = bound(x), by = bound(y), bz = bound(z);
        const dx = x - bx, dy = y - by, dz = z - bz;
        const len = Math.hypot(dx, dy, dz);
        pos.setXYZ(i, bx + radius * dx / len, by + radius * dy / len, bz + radius * dz / len);
        normal.setXYZ(i, dx / len, dy / len, dz / len);
        // A lã cortada lê como fibra mais curta e densa, sem outro material.
        const repeat = clipped ? 1.65 : 1;
        const map = v => (v < .1 ? 0 : v > .9 ? 1 : v < .5 ? radius : 1 - radius) * repeat;
        uv.setXY(i, map(uv.getX(i)), map(uv.getY(i)));
    }
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
}

// Piscadas de ~180 ms, com período e fase próprios de cada animal.
// O relógio é absoluto: não depende do FPS nem gera objetos por quadro.
export function sheepBlinkFor(at, id) {
    const period=3.2+defaultHash2(id,17,741)*3.6;
    const phase=defaultHash2(id,23,743)*period;
    const t=Math.max(0,at)+phase;
    const cycle=Math.floor(t/period), local=t-cycle*period;
    const start=.18+defaultHash2(id,cycle,747)*(period-.55);
    const p=(local-start)/.18;
    return p>0&&p<1?Math.sin(Math.PI*p)**.7:0;
}
export function sheepGrazeBlink(progress) {
    // Uma piscada na descida, outra na mordida; não fecha durante todo o pasto.
    return Math.max(0,1-Math.abs(progress-.18)/.045,1-Math.abs(progress-.52)/.035);
}
export function applySheepFacePose(e, at, dt, curious=0, fleeing=false, grazeProgress=-1, hurt=0, forcedBlink=0) {
    if (!e.lids) return;
    const blink=Math.max(sheepBlinkFor(at,e.id??0),sheepGrazeBlink(grazeProgress),Math.min(1,hurt*2.4),forcedBlink);
    for(let i=0;i<e.lids.length;i++) {
        const lid=e.lids[i], eye=e.eyes[i], pupil=e.pupils[i], glint=e.glints[i];
        lid.visible=blink>.015;
        lid.scale.y=.052*Math.max(.001,blink);
        // Pálpebra desce de cima; olhos permanecem no lugar e não encolhem.
        lid.position.y=eye.position.y+.026-lid.scale.y*.5;
        pupil.visible=blink<.65;glint.visible=blink<.32;
    }
    const target=fleeing||hurt>.1?-.30:.23*Math.max(0,Math.min(1,curious));
    const blend=1-Math.exp(-9*Math.max(0,dt));
    for(const ear of e.ears) {
        const side=ear.userData.side;
        ear.rotation.y+=(-side*target-ear.rotation.y)*blend;
        ear.rotation.x+=((fleeing?.12:0)-ear.rotation.x)*blend;
    }
}
export function applySheepFaceFlash(e, flash) {
    e.woolMaterial?.emissive.setRGB(flash*.85,flash*.32,flash*.24);
    if(e.faceMaterials) for(const mat of e.faceMaterials.all)
        mat.emissive.setRGB(flash*.85,flash*.32,flash*.24);
}

// Casco de envelope unitário: dois dígitos chanfrados e ponte posterior.
// A abertura real no terço frontal dá relevo inclusive vista de baixo.
export function createSheepHoofGeometry(THREE) {
    const source=createWoolVolumeGeometry(THREE,true);
    const solid=source.toNonIndexed();source.dispose();
    const positions=[],normals=[],uvs=[];
    const p=solid.attributes.position,n=solid.attributes.normal,uv=solid.attributes.uv;
    const add=(cx,cy,cz,sx,sy,sz)=>{
        for(let i=0;i<p.count;i++){
            positions.push(cx+p.getX(i)*sx,cy+p.getY(i)*sy,cz+p.getZ(i)*sz);
            const nx=n.getX(i)/sx,ny=n.getY(i)/sy,nz=n.getZ(i)/sz,len=Math.hypot(nx,ny,nz);
            normals.push(nx/len,ny/len,nz/len);
            uvs.push(uv.getX(i)/1.65,uv.getY(i)/1.65);
        }
    };
    add(-.266,0,0,.468,1,1);add(.266,0,0,.468,1,1);
    // A ponte une atrás, sem tampar a fenda frontal nem criar z-fighting.
    add(0,0,-.265,.16,.94,.45);
    solid.dispose();
    const geometry=new THREE.BufferGeometry();
    geometry.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    geometry.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3));
    geometry.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
    geometry.computeBoundingBox();geometry.computeBoundingSphere();return geometry;
}

export function createSheepSystemClass({
    THREE,
    ID,
    BLOCKS = {},
    CHUNK_SIZE,
    floorDiv = defaultFloorDiv,
    hash2 = defaultHash2,
    now = () => performance.now() * 0.001,
    // Avisa quem chamou que a ovelha baleu (e por quê). O módulo não conhece
    // áudio: o `game.js` é quem toca, com o volume caindo pela distância.
    onBleat = null,
    // Avisa quando ela morre, com o que ela solta. O módulo não conhece itens
    // nem cena: quem põe a lã e a carne no chão é o `game.js`.
    onDeath = null,
    onFootstep = null,
    dustQuality = () => 1,
}) {
    const CreatureBase = createCreatureBaseClass({ THREE, BLOCKS, CHUNK_SIZE, floorDiv });

    class SheepSystem extends CreatureBase {
        constructor(world) {
            super(world);
            this.aiChunkSize = CHUNK_SIZE;
            this.nextSpawnAt = 0;
            this.spawnAttempt = 0;
            this.nextHerd = 1;
            // Células de grama comida esperando crescer de volta (5–10 min).
            this.regrow = [];
            // Pele do focinho, olho e casco: iguais em todas, então são
            // compartilhados. A lã é uma por cor e também é compartilhada (a
            // ovelha não pisca nem leva golpe neste recorte: nada pinta o corpo
            // dela em tempo de execução).
            this.materials = {
                skin: new THREE.MeshLambertMaterial({ color: 0xd8c7ae }),
                eye: new THREE.MeshLambertMaterial({ color: 0x1c1a17 }),
                // Brilho do olho: um ponto claro que só se vê de perto, mas é o
                // que faz a cara parecer viva em vez de dois buracos.
                glint: new THREE.MeshLambertMaterial({ color: 0xf4f4f4 }),
                hoof: new THREE.MeshLambertMaterial({ color: 0x4a4038 }),
            };
            this.woolVolume = createWoolVolumeGeometry(THREE);
            this.clippedVolume = createWoolVolumeGeometry(THREE, true);
            this.hoofGeometry=createSheepHoofGeometry(THREE);
            this.shinGeometry=this.clippedVolume.clone();
            const shinPos=this.shinGeometry.attributes.position,shinUV=this.shinGeometry.attributes.uv;
            // A canela termina dentro do topo do casco e não preenche a fenda.
            for(let i=0;i<shinPos.count;i++){
                shinPos.setY(i,.5+(shinPos.getY(i)-.5)*.82);
                shinUV.setXY(i,shinUV.getX(i)/1.65,shinUV.getY(i)/1.65);
            }
            this.shinGeometry.computeBoundingBox();this.shinGeometry.computeBoundingSphere();
            // O mesmo mapa de pelo percorre os dois elos: punho em cima,
            // joelho na emenda, região escura do tornozelo abaixo.
            this.upperLegGeometry=this.clippedVolume.clone();
            const upperUV=this.upperLegGeometry.attributes.uv;
            for(let i=0;i<upperUV.count;i++)upperUV.setXY(i,upperUV.getX(i)/1.65,.5+upperUV.getY(i)/3.3);
            for(let i=0;i<shinUV.count;i++)shinUV.setY(i,shinUV.getY(i)*.5);
            // O focinho tem narinas somente na frente (+Z); laterais usam
            // uma amostra de pele sem marcas, evitando narinas repetidas.
            this.muzzleVolume = this.clippedVolume.clone();
            const uv=this.muzzleVolume.attributes.uv, normal=this.muzzleVolume.attributes.normal;
            for(let i=0;i<uv.count;i++) {
                const front=normal.getZ(i)>.55;
                uv.setXY(i,front?uv.getX(i)/1.65:.12+uv.getX(i)*.06,
                    front?uv.getY(i)/1.65:.85+uv.getY(i)*.05);
            }
            this.coatMaterials = new Map(SHEEP_COATS.map(coat => [
                coat.key, new THREE.MeshLambertMaterial({ color: coat.wool, map: getWoolTexture(THREE, coat.key) }),
            ]));
        }

        /**
         * A lã de **uma** ovelha: um clone da cor dela.
         *
         * O material por cor é compartilhado (economiza material, que é o que
         * importa num rebanho), mas o clarão do golpe pinta o `emissive` — e se
         * ele fosse o compartilhado o rebanho inteiro piscava junto. Um clone
         * por bicho resolve: seis no mundo dão seis materiais, e cada golpe
         * acende só o corpo de quem levou.
         */
        woolMaterialFor(coatKey) {
            const base = this.coatMaterials.get(coatKey) ?? this.coatMaterials.get('white');
            return base.clone();
        }

        /**
         * O corpo da ovelha.
         *
         * Tudo caixa — o estilo do jogo —, mas a lã não é um bloco só: é um
         * miolo com nove tufos em volta (`SHEEP_TUFTS`), um topete entre as
         * orelhas e um rabo. É essa irregularidade que faz a silhueta ler como
         * ovelha a vinte blocos de distância.
         *
         * Cada peça tem um trabalho e um nome, porque o teste e a animação
         * dependem deles: `body` (miolo), `tuft`, `head` (o grupo do pescoço, com
         * `skull`, `topknot`, `muzzle`, `eye`, `glint` e `ear` dentro),
         * `leg` (com `shin` e `hoof` dentro) e `tail`.
         *
         * As patas são **grupos** com o pivô no quadril: ao girar, a pata e o
         * casco andam juntos, como perna de verdade — antes a caixa girava no
         * próprio centro e o casco ficaria plantado no chão.
         */
        faceMaterialsFor(coatKey) {
            const make=part=>new THREE.MeshLambertMaterial({color:0xffffff,map:getSheepFaceTexture(THREE,coatKey,part)});
            const face=make('face'),muzzle=make('muzzle'),inner=make('ear');
            const eye=new THREE.MeshLambertMaterial({color:0x4e4032});
            const pupil=new THREE.MeshLambertMaterial({color:0x201c19});
            const glint=new THREE.MeshLambertMaterial({color:0xece6d8});
            // Mapas singleton; clones de material por animal isolam emissive.
            const leg=new THREE.MeshLambertMaterial({map:getSheepLegTexture(THREE,coatKey,'leg')});
            const hoof=new THREE.MeshLambertMaterial({map:getSheepLegTexture(THREE,coatKey,'hoof')});
            return {face,muzzle,inner,eye,pupil,glint,leg,hoof,all:[face,muzzle,inner,eye,pupil,glint,leg,hoof]};
        }

        // Despawn/morte libera só materiais individuais; mapas e moldes
        // são compartilhados e continuam válidos para o restante do rebanho.
        removeEntity(entity) {
            if(this.entities.includes(entity)) {
                for(const mat of entity.faceMaterials?.all??[]) mat.dispose();
                entity.woolMaterial?.dispose();
            }
            if(entity.leader && !entity.dying) {
                const successor=nearestAdult(this.entities,entity);
                if(successor) successor.leader=true;
            }
            super.removeEntity(entity);
        }

        createModel(coatKey = 'white', { sheared = false, woolMaterial = null, faceMaterials = null, isBaby = false, growthProgress = 0 } = {}) {
            if (isBaby) sheared=false;
            const group = new THREE.Group();
            const wool = woolMaterial
                ?? this.coatMaterials.get(coatKey)
                ?? this.coatMaterials.get('white');
            const fleeceGeometry = sheared ? this.clippedVolume : this.woolVolume;
            const face = faceMaterials ?? this.faceMaterialsFor(coatKey);
            const part = (x, y, z, sx, sy, sz, material, name) => {
                const mesh = this.addPart(group, material, x, y, z, sx, sy, sz);
                mesh.name = name;
                if (material === wool) mesh.geometry = fleeceGeometry;
                return mesh;
            };

            // Tosquiada: a lã vira **uma camada baixa e lisa** (corpo menor, sem
            // tufos e sem topete). É o desenho escolhido no comparativo: parece
            // corte de cabelo, e não outro bicho. Com lã, o corpo é o miolo mais
            // os nove tufos.
            const body = sheared
                ? { x: 0, y: 0.60, z: 0, sx: 0.49, sy: 0.42, sz: 0.72 }
                : { x: 0, y: 0.64, z: 0, sx: 0.62, sy: 0.52, sz: 0.86 };
            // O miolo da lã é guardado: é ele (com os tufos) que respira.
            const torso = part(body.x, body.y, body.z, body.sx, body.sy, body.sz, wool, 'body');
            const tufts = sheared ? [] : SHEEP_TUFTS.map(tuft => part(
                tuft.x, tuft.y, tuft.z, tuft.sx, tuft.sy, tuft.sz, wool, 'tuft',
            ));

            // A cabeça é um **grupo** com o pivô no pescoço, e não peças soltas:
            // é o que permite baixar o focinho até o chão para pastar sem a cara
            // se desmontar. As posições aqui dentro são relativas ao pescoço.
            // Pescoço: uma caixa de 1 bloco de altura, escalada e girada a cada
            // quadro por `neckPoseFor`. Em pé ela fica quase toda dentro da lã;
            // pastando, estica e aparece — é o que segura a cabeça no corpo.
            const inicio = neckPoseFor(SHEEP_NECK_Y, SHEEP_NECK_Z);
            const neck = this.addPart(group, wool, 0, inicio.y, inicio.z,
                SHEEP_NECK_WIDTH, 1, SHEEP_NECK_DEPTH);
            neck.name = 'neck';
            neck.geometry = this.clippedVolume; // extremidades ainda alcançam a cabeça e o ombro
            neck.rotation.x = inicio.rotationX;
            neck.scale.y = inicio.length;

            // A gola em volta do ombro: as três peças que escondem onde o
            // pescoço entra no corpo (e dão o peito fofo).
            const ruff = SHEEP_RUFF_PARTS.map(pedaco => part(
                pedaco.x * (sheared ? .84 : 1), pedaco.y, pedaco.z,
                pedaco.sx * (sheared ? .86 : 1.12), pedaco.sy * (sheared ? .72 : 1.30),
                pedaco.sz * (sheared ? .78 : 1.18), wool, 'ruff',
            ));

            const head = new THREE.Group();
            head.name = 'head';
            head.position.set(0, SHEEP_NECK_Y, SHEEP_NECK_Z);
            head.rotation.x = SHEEP_HEAD_REST;
            group.add(head);
            const naCabeca = (x, y, z, sx, sy, sz, material, name) => {
                const mesh = this.addPart(head, material, x, y - SHEEP_NECK_Y, z - SHEEP_NECK_Z, sx, sy, sz);
                mesh.name = name;
                if (material === wool && name !== 'ear') mesh.geometry = fleeceGeometry;
                return mesh;
            };

            const skull=naCabeca(0,0.8,0.52,0.36,0.32,0.32,face.face,'skull');
            skull.geometry=this.clippedVolume;
            if (!sheared) naCabeca(-0.015,0.982,0.48,0.29,0.136,0.24,wool,'topknot');
            // Centro histórico do focinho preservado para a mordida.
            const muzzle=naCabeca(0,.73,.7,.25,.146,.105,face.muzzle,'muzzle');
            muzzle.geometry=this.muzzleVolume;
            const jaw=naCabeca(0,.665,.68,.212,.052,.113,face.face,'jaw');
            jaw.geometry=this.clippedVolume;

            const eyes=[],glints=[],pupils=[],lids=[];
            for(const side of [1,-1]) {
                const eye=naCabeca(side*.117,.85,.683,.074,.056,.026,face.eye,'eye');
                const pupil=naCabeca(side*.117,.85,.698,.053,.021,.008,face.pupil,'pupil');
                const glint=naCabeca(side*.105,.861,.704,.014,.012,.006,face.glint,'glint');
                const lid=naCabeca(side*.117,.876,.708,.079,.052,.008,face.face,'eyelid');
                lid.visible=false;
                eyes.push(eye);pupils.push(pupil);glints.push(glint);lids.push(lid);
            }

            // Pivô na raiz da orelha: orelha inteira e forro giram juntos.
            // Mantém o nome ear como filho direto da cabeça e baseZ do tremor.
            const ears=[1,-1].map(side=>{
                const ear=new THREE.Group();ear.name='ear';
                ear.position.set(side*.135,.8-SHEEP_NECK_Y,.48-SHEEP_NECK_Z);
                head.add(ear);
                const outer=this.addPart(ear,wool,side*.125,0,0,.28,.075,.13);
                outer.name='ear-shell';outer.geometry=this.clippedVolume;
                const inner=this.addPart(ear,face.inner,side*.135,.002,.062,.21,.051,.016);
                inner.name='ear-inner';inner.geometry=this.clippedVolume;
                ear.rotation.z=-side*.34;
                ear.userData.baseZ=ear.rotation.z;ear.userData.side=side;
                return ear;
            });

            const knees=[],upperLegs=[],lowerLegs=[],hooves=[];
            const legs = SHEEP_LEG_SPOTS.map((spot,i) => {
                const hip = new THREE.Group();
                hip.name = 'leg';hip.userData.joint=SHEEP_JOINT_NAMES[i];
                hip.userData.jointPose={};
                hip.position.set(spot.x,SHEEP_LEG_HEIGHT,spot.z);
                const upper=this.addPart(hip,face.leg,0,-SHEEP_UPPER_LINK/2,0,
                    SHEEP_LEG_WIDTH,SHEEP_UPPER_LINK+.025,SHEEP_LEG_WIDTH);
                upper.name='upperLeg';upper.geometry=this.upperLegGeometry;
                const knee=new THREE.Group();knee.name='knee';knee.position.y=-SHEEP_UPPER_LINK;hip.add(knee);
                const shin=this.addPart(knee,face.leg,0,-SHEEP_LOWER_LINK/2,0,
                    SHEEP_LEG_WIDTH,SHEEP_LOWER_LINK,SHEEP_LEG_WIDTH);
                shin.name='shin';shin.geometry=this.shinGeometry;
                const hoof=this.addPart(knee,face.hoof,0,-SHEEP_LOWER_LINK,0,
                    SHEEP_LEG_WIDTH+.01,SHEEP_HOOF_HEIGHT,SHEEP_LEG_WIDTH+.01);
                hoof.name='hoof';hoof.geometry=this.hoofGeometry;
                knees.push(knee);upperLegs.push(upper);lowerLegs.push(shin);hooves.push(hoof);
                group.add(hip);return hip;
            });

            const tailY = sheared ? 0.74 : 0.78;
            const tail = sheared
                ? part(0, tailY, -0.43, 0.12, 0.14, 0.14, wool, 'tail')
                : part(0, tailY, -0.49, 0.17, 0.18, 0.18, wool, 'tail');

            const model = {
                group, head, neck, ruff, tufts, eyes, glints, pupils, lids, ears, legs, knees, upperLegs, lowerLegs, hooves, tail, muzzle, jaw, faceMaterials: face,
                contactPose:{},
                // Base da respiração: a lã sobe e desce em cima destes valores.
                body: torso, bodyY: body.y, tailY,
                coat: coatKey, sheared, woolMaterial: wool,
                isBaby:false,growthProgress:1,sizeScale:1,age:LAMB_GROWTH_SECONDS,
                fullFleeceGeometry:this.woolVolume,shortFleeceGeometry:this.clippedVolume,
            };
            if(isBaby){applyLambGrowth(model,growthProgress);model.age=model.growthProgress*LAMB_GROWTH_SECONDS;}
            return model;
        }

        // ------------------------------------------------------------ pastar

        /**
         * Come a grama à frente do focinho: o bloco do chão vira terra e a grama
         * alta que estiver nele sai. Devolve `true` se comeu.
         *
         * Nunca come no escuro: só grama. Areia, pedra e terra viram um "não" —
         * é o que impede a ovelha de "comer" a praia.
         */
        eatAhead(entity, at) {
            const cell = grazeCellFor({ x: entity.x, z: entity.z, heading: entity.heading,
                reach: SHEEP_GRAZE_REACH*(entity.sizeScale??1)*(entity.isBaby?1+.13*(1-entity.growthProgress):1) });
            const front = this.surfaceAt(cell.x, cell.z);
            if (front === null) return false;
            const gy = front - 1;
            if (this.world.getBlock(cell.x, gy, cell.z) !== ID.GRASS) return false;
            if (!this.world.setBlock?.(cell.x, gy, cell.z, ID.DIRT)) return false;
            // Touceira em cima da grama: come a planta junto.
            if (this.world.getBlock(cell.x, gy + 1, cell.z) === ID.TALL_GRASS) {
                this.world.setBlock(cell.x, gy + 1, cell.z, 0);
            }
            this.queueRegrow(cell.x, gy, cell.z, at);
            for(const other of this.entities)if(other.herd===entity.herd&&other.ai)
                rememberGrazed(other.ai,cell.x,gy,cell.z);
            // Tosquiada, cada pastagem adianta o crescimento da lã.
            if (entity.sheared) entity.woolAt -= SHEEP_WOOL_GRAZE_BONUS;
            // Só uma mordida que realmente alterou grama em terra arma o ciclo.
            entity.chewingTimer = SHEEP_CHEW_SECONDS;
            if(entity.isBaby) this.growLamb(entity,LAMB_GRAZE_BONUS);
            return true;
        }

        /** Põe a célula comida na fila de crescimento (5–10 min, sorteado). */
        queueRegrow(x, y, z, at) {
            const roll = hash2(x, z, (this.world.seed ?? 0) + 613);
            const delay = SHEEP_REGROW_MIN + roll * (SHEEP_REGROW_MAX - SHEEP_REGROW_MIN);
            this.regrow.push({ x, y, z, at: at + delay });
            if (this.regrow.length > SHEEP_REGROW_LIMIT) {
                this.regrow.splice(0, this.regrow.length - SHEEP_REGROW_LIMIT);
            }
        }

        /**
         * Faz a grama voltar. Só devolve terra → grama: se o jogador construiu em
         * cima (ou pôs outro bloco ali), o bloco dele manda e a célula sai da fila.
         * Célula em chunk que não está na memória fica para a próxima.
         */
        growBack(at) {
            for (let i = this.regrow.length - 1; i >= 0; i--) {
                const cell = this.regrow[i];
                if (at < cell.at) continue;
                const loaded = this.world.getChunk?.(
                    floorDiv(cell.x, CHUNK_SIZE), floorDiv(cell.z, CHUNK_SIZE),
                );
                if (!loaded) continue;
                if (this.world.getBlock(cell.x, cell.y, cell.z) !== ID.DIRT) {
                    this.regrow.splice(i, 1);
                    continue;
                }
                if (this.world.setBlock?.(cell.x, cell.y, cell.z, ID.GRASS)) this.regrow.splice(i, 1);
            }
        }

        // ------------------------------------------------------------ a lã

        /**
         * Veste ou tira a lã: troca o modelo inteiro e acerta o relógio do
         * crescimento.
         *
         * Trocar o modelo (em vez de esconder peças) é o que deixa a ovelha
         * tosquiada ser **menor** que a com lã: são dois corpos diferentes, não
         * o mesmo corpo com peças apagadas. Acontece duas vezes na vida de cada
         * tosquia, então o custo de remontar não aparece.
         */
        setSheared(entity, sheared, at) {
            if(entity.isBaby)return entity;
            const where = { x: entity.x, y: entity.visualY, z: entity.z, rot: entity.group.rotation.y };
            this.world.scene.remove(entity.group);
            const model = this.createModel(entity.coat, { sheared, woolMaterial: entity.woolMaterial, faceMaterials: entity.faceMaterials });
            model.group.position.set(where.x, where.y, where.z);
            model.group.rotation.y = where.rot;
            this.world.scene.add(model.group);
            Object.assign(entity, model);
            entity.sheared = sheared;
            entity.woolAt = sheared
                ? at + SHEEP_WOOL_REGROW_MIN
                    + hash2(entity.id, 617) * (SHEEP_WOOL_REGROW_MAX - SHEEP_WOOL_REGROW_MIN)
                : 0;
            return entity;
        }

        /**
         * A ovelha na mira que ainda tem lã, ou `null`.
         *
         * Reaproveita a mira do golpe (`creatureInReach`): tosquiar é acertar o
         * mesmo alvo que o golpe acertaria, só que com tesoura na mão.
         */
        sheepInReach(origin, direction, options = {}) {
            return creatureInReach(this.entities.filter(entity => !entity.sheared && !entity.isBaby), origin, direction, options);
        }

        /**
         * Tosquia a ovelha na mira. Devolve `{ entity, coat, count }` — com a cor
         * da lã, que é o que o jogo precisa para soltar o fardo certo — ou `null`
         * quando não há ovelha com lã ali.
         */
        shearAt(origin, direction, options = {}) {
            const target = this.sheepInReach(origin, direction, options);
            if (!target) return null;
            const at = now();
            const count = woolCountFor(hash2(target.id, Math.round(at * 10), 941));
            this.setSheared(target, true, at);
            return { entity: target, coat: target.coat, count };
        }

        trySpawn(playerPos, at, day = 1) {
            if (!isPastureTime(day)) return;
            if (at < this.nextSpawnAt || this.entities.length >= SHEEP_LIMIT) return;
            this.nextSpawnAt = at + SHEEP_SPAWN_INTERVAL;
            const seed = this.world.seed + this.spawnAttempt++ * 7919;
            for (let attempt = 0; attempt < 12; attempt++) {
                const point = spawnPointFor({ origin: playerPos, seed, attempt, hash2 });
                const y = this.surfaceAt(point.x, point.z);
                if (y === null) continue;
                // Só em pasto: areia, pedra e água ficam de fora — é ovelha, não
                // bicho de deserto.
                if (this.groundTypeAt(point.x, point.z) !== ID.GRASS) continue;
                if (this.countNear(point.x, point.z, SHEEP_MIN_GAP) > 0) continue;

                // O bando nasce junto (2–4), em volta do mesmo ponto: a primeira
                // é a líder e as outras ficam com ela. Companheiras com chão ruim
                // (água, encosta) simplesmente não nascem — o bando pode sair
                // menor que o sorteado.
                const size = herdSizeFor(hash2(seed, attempt, 271));
                const herd = this.nextHerd++;
                const wantsLamb=lambBirthFor(size,hash2(seed,attempt,1741));
                let adultCount=0, parent=null;
                for (let member = 0; member < size && this.entities.length < SHEEP_LIMIT; member++) {
                    const spot = member === 0
                        ? { x: point.x, z: point.z }
                        : herdSpotFor({ x: point.x, z: point.z, seed, attempt, member, hash2 });
                    const spotY = member === 0 ? y : this.surfaceAt(spot.x, spot.z);
                    if (spotY === null) continue;
                    if (member > 0) {
                        if (this.groundTypeAt(spot.x, spot.z) !== ID.GRASS) continue;
                        // Uma companheira não nasce dentro de outra.
                        if (this.countNear(spot.x, spot.z, 1.2) > 0) continue;
                    }
                    const baby=wantsLamb&&member===size-1&&adultCount>=2;
                    this.spawnSheep(spot, spotY, { at, seed, attempt, member, herd, leader: member === 0,
                        isBaby:baby, inheritedCoat:baby?parent.coat:null, motherId:baby?parent.id:null });
                    if(!baby){adultCount++;parent??=this.entities[this.entities.length-1];}
                }
                if (this.entities.length >= SHEEP_LIMIT) return;
                return;
            }
        }

        /** Põe uma ovelha no mundo, com o estado todo zerado. */
        spawnSheep(spot, y, { at, seed, attempt, member, herd, leader, isBaby=false, inheritedCoat=null, motherId=null }) {
            const coat = SHEEP_COATS.find(c=>c.key===inheritedCoat) ?? coatFor(hash2(seed, attempt + member * 13, 173));
            const model = this.createModel(coat.key, { woolMaterial: this.woolMaterialFor(coat.key),isBaby });
            model.group.position.set(spot.x, y, spot.z);
            this.world.scene.add(model.group);
            const id = this.nextId++;
            this.entities.push({
                id,
                ai: createSheepAI(id,at),
                // O ritmo dela: cada uma anda um pouco mais devagar ou mais rápido.
                walkSpeed: walkSpeedFor(id),
                x: spot.x, y, z: spot.z,
                visualY: y,
                targetX: spot.x, targetZ: spot.z,
                heading: hash2(seed, attempt + member, 211) * Math.PI * 2,
                turnAt: at,
                // Rebanho: quem é do mesmo bando e quem manda nele.
                herd,
                leader,
                motherId,
                // Passada das patas: fase e quanto ela está andando (0..1),
                // para as pernas voltarem devagar ao repouso quando ela para.
                stride: hash2(seed, attempt + member, 307) * Math.PI * 2,
                walking: 0,
                // Balido: o primeiro chamado vem depois de um tempo, e ela
                // começa "longe" (quem sabe se o jogador já está colado).
                nextBleatAt: at + SHEEP_BLEAT_IDLE_MIN
                    + hash2(seed, attempt + member, 577) * (SHEEP_BLEAT_IDLE_MAX - SHEEP_BLEAT_IDLE_MIN),
                lastBleatAt: -Infinity,
                wasNear: false,
                // Susto: relógios do alerta (parar e encarar) e da fuga (golpe).
                alertUntil: 0,
                alertFrom: null,
                fleeUntil: 0,
                fleeFrom: null,
                lastHitAt: -Infinity,
                // Velocidade atual (blocos/s): sobe e desce por rampa.
                speed: 0,
                // Olhar: cada uma repara no jogador por conta própria — atenção
                // sorteada (0..1), relógio do alerta e o quanto a cabeça já
                // virou (`lookYaw`) e inclinou (`lookTilt`).
                attention: hash2(seed, attempt + member * 17, 613),
                alertAt: 0,
                lookYaw: 0,
                lookTilt: 0,
                lookAmount: 0,
                // Quanto do pasto ainda está de pé na cabeça (0 = em pé, 1 =
                // focinho no chão). Só a **subida** é suavizada: a descida segue
                // o envelope do pasto, que já tem a sua rampa.
                pastoAmount: 0,
                // Vida: quatro golpes. `hurtUntil` é o clarão que o golpe acende
                // no corpo (mesma ideia do Mofim) e `bodyOffset` é a altura que
                // a mira tem de acertar.
                health: SHEEP_HEALTH,
                hurtUntil: 0,
                bodyOffset: model.bodyOffset??SHEEP_BODY_OFFSET,
                // Pasto: a primeira vem cedo (para o jogador ver), depois de
                // vez em quando. `grazeT` é o relógio da pastagem em curso
                // (null quando não está pastando) e `bit`, se já mordeu.
                grazeAt: at + grazeDelayFor(hash2(seed, attempt + member, 401), true),
                grazeT: null,
                grazeFor: 0,
                bit: false,
                chewingTimer: 0, curious: false,
                hopFrom: y, hopT: SHEEP_HOP_TIME,
                glideFrom: y, glideT: SHEEP_GLIDE_TIME,
                coat: coat.key,
                ...model,
            });
        }

        /**
         * Quem manda no bando desta ovelha? `null` quando ela mesma é a líder.
         *
         * Se a líder saiu de cena, a companheira mais antiga (menor id) assume —
         * sem isso o bando ficaria sem cabeça e cada uma voltaria a vagar só.
         */
        growLamb(entity, seconds) {
            if(!entity.isBaby||entity.dying)return;
            entity.age=Math.min(LAMB_GROWTH_SECONDS,Math.max(entity.age,entity.growthProgress*LAMB_GROWTH_SECONDS)+Math.max(0,seconds));
            applyLambGrowth(entity,entity.age/LAMB_GROWTH_SECONDS);
        }

        adultFor(entity) {
            let best=null,dist=Infinity;
            for(const other of this.entities){
                if(other===entity||other.herd!==entity.herd||other.isBaby||other.dying)continue;
                if(other.id===entity.motherId)return other;
                const d=(other.x-entity.x)**2+(other.z-entity.z)**2;
                if(d<dist){best=other;dist=d;}
            }
            entity.motherId=best?.id??null;return best;
        }

        herdLeaderOf(entity) {
            return electLeader(this,entity);
        }

        // Conserva os relógios de pulo e planeio do kit.
        moveTo(e,nx,nz) {
            const ny=localFootY(this,nx,nz,e.y,BLOCKS,Boolean(e.ai?.panic));
            if(e.granularAffected||ny===null){
                const escaped=this.moveBuried(e,nx,nz);
                if(escaped!==null)return escaped;
            }
            if(ny===null)return false;
            if(ny>e.y){e.hopFrom=e.visualY;e.hopTo=ny;e.hopT=0;}
            else if(ny<e.y){e.glideFrom=e.visualY;e.glideT=0;}
            e.x=nx;e.z=nz;e.y=ny;return true;
        }

        scanSheep(e,at,day,rainIntensity,zombies,skyLight,distanceToPlayer,storm=null) {
            const ai=e.ai;
            if(!ai)return;
            advancePredator(e,at,SHEEP_FLEE_TIME);
            // Trovão: o rebanho perto do impacto para tudo e corre para longe
            // dele. Passa pela **mesma** `predatorAlert` do zumbi, então o
            // contágio continua sendo um só por rebanho, com atraso — e não um
            // efeito dominó a cada relâmpago.
            if(storm&&storm.active&&!e.dying&&at>=e.fleeUntil&&
                withinStormRange(e.x,e.z,storm.boltX,storm.boltZ,SHEEP_STORM_RADIUS)) {
                stormThreatFor(STORM_THREAT,storm.boltX,storm.boltZ);
                if(predatorAlert(this,e,at,STORM_THREAT,SHEEP_SCARE_SPREAD,
                    SHEEP_CONTAGION_DELAY_MIN,SHEEP_CONTAGION_DELAY_MAX,hash2)) {
                    cancelSheepInterest(e);
                    e.lastBleatAt=at;
                    onBleat?.({reason:'alert',distance:distanceToPlayer,entity:e});
                    storm.sheep++;
                }
            }
            if(at>=e.fleeUntil)ai.panic=false;
            if(at>=ai.nextPredatorScan&&tryConsumeSensorBudget('normal','volume')) {
                ai.nextPredatorScan=at+AI_PREDATOR_SCAN_MIN+hash2(e.id,Math.floor(at*10),917)*(AI_PREDATOR_SCAN_MAX-AI_PREDATOR_SCAN_MIN);
                const predator=nearestPredator(e,zombies,SHEEP_VIEW_MIN_DOT);
                if(predator&&predatorAlert(this,e,at,predator,SHEEP_SCARE_SPREAD,
                SHEEP_CONTAGION_DELAY_MIN,SHEEP_CONTAGION_DELAY_MAX,hash2)) {
                cancelSheepInterest(e);
                e.lastBleatAt=at;
                    onBleat?.({reason:'alert',distance:distanceToPlayer,entity:e});
                }
            }
            if(at<ai.nextScan||!tryConsumeSensorBudget('normal','volume'))return;
            ai.nextScan=at+AI_SCAN_MIN+hash2(e.id,Math.floor(at*10),913)*(AI_SCAN_MAX-AI_SCAN_MIN);
            const leader=this.herdLeaderOf(e);
            ai.night=day<AI_NIGHT;ai.rain=rainIntensity>AI_RAIN;
            if(at<e.fleeUntil||at<e.alertUntil||e.curious||e.grazeT!==null)return;
            if(ai.mode==='shelter'&&!ai.rain){ai.mode='';e.turnAt=at;}
            if(ai.mode==='forage'&&(at>=ai.deadline||Math.hypot(e.x-ai.goalX,e.z-ai.goalZ)<.45)){
                ai.mode='';e.grazeAt=Math.min(e.grazeAt,at);
            }
            if(e.isBaby)return;
            if(leader) {
                const shared=leader.ai;
                if(shareHerdGoal(shared,ai,at)) {
                    e.targetX=ai.goalX;e.targetZ=ai.goalZ;e.turnAt=Math.max(e.turnAt,at+1);
                }
                if(ai.rain&&leader.ai?.mode==='shelter') {
                    if(ai.mode!=='follow')e.turnAt=Math.min(e.turnAt,at+(e.id%5)*.09);
                    ai.mode='follow';
                } else if(ai.mode==='follow'){ai.mode='';e.turnAt=at;}
                return;
            }
            if(ai.rain) {
                if(coveredAt(this,e.x,e.y,e.z,BLOCKS,ID)) {
                    ai.mode='shelter';e.targetX=e.x;e.targetZ=e.z;e.turnAt=at+1;
                    return;
                }
                if(findResource(this,e,'shelter',BLOCKS,ID,skyLight)) {
                    ai.mode='shelter';e.targetX=ai.goalX;e.targetZ=ai.goalZ;e.turnAt=at+1;
                    ai.sharedMode='shelter';ai.sharedGoalX=ai.goalX;ai.sharedGoalZ=ai.goalZ;ai.sharedUntil=at+8;
                    return;
                }
            }
            if(ai.mode==='forage'||ai.mode==='shelter'||!Number.isFinite(e.grazeAt)||e.grazeAt-at>(e.sheared?4:2))return;
            const reach=SHEEP_GRAZE_REACH*(e.sizeScale??1);
            const gx=Math.floor(e.x+Math.sin(e.heading)*reach),gz=Math.floor(e.z+Math.cos(e.heading)*reach);
            if(this.world.getBlock(gx,Math.floor(e.y)-1,gz)===ID.GRASS)return;
            if(findResource(this,e,'forage',BLOCKS,ID,skyLight)) {
                ai.mode='forage';ai.deadline=at+16;e.targetX=ai.goalX;e.targetZ=ai.goalZ;e.turnAt=ai.deadline;
                ai.sharedMode='forage';ai.sharedGoalX=ai.goalX;ai.sharedGoalZ=ai.goalZ;ai.sharedUntil=at+8;
            }
        }

        /**
         * Sorteia o próximo trecho de pasto.
         *
         * A seguidora passeia em volta da **líder**, não de si mesma, e vai atrás
         * quando fica para trás (`SHEEP_FOLLOW_GAP`). É o que faz um rebanho
         * parecer um rebanho em vez de quatro ovelhas por acaso no mesmo campo.
         */
        pickTarget(entity, at) {
            const leader = this.herdLeaderOf(entity);
            const ai=entity.ai;
            // O desvio é escolhido no quadro anterior, mas só começa a
            // valer no próximo: abortar o destino inseguro não desloca o corpo.
            if(ai && Number.isFinite(ai.detourHeading)) {
                const heading=ai.detourHeading;
                ai.detourHeading=NaN;
                entity.targetX=entity.x+Math.sin(heading)*2.5;
                entity.targetZ=entity.z+Math.cos(heading)*2.5;
                entity.turnAt=at+2;
                ai.steerUntil=at;
                return;
            }
            if(ai?.mode==='shelter'||ai?.mode==='forage') {
                entity.turnAt=at+1;return;
            }
            if (leader) {
                const distanceToLeader = Math.hypot(leader.x - entity.x, leader.z - entity.z);
                if (distanceToLeader > (ai?.night?3:SHEEP_FOLLOW_GAP)||ai?.mode==='follow') {
                    // Ficou para trás: vai para o **seu** lugar em volta da líder
                    // (não para o ponto exato dela, senão o bando vira um monte).
                    const lugar = herdSlotSpot(leader.x, leader.z, entity.id);
                    entity.targetX = lugar.x;
                    entity.targetZ = lugar.z;
                    entity.turnAt = at + 1.2;
                    return;
                }
            }
            const center = leader ?? entity;
            const target = wanderTargetFor({
                x: center.x, z: center.z, seed: this.world.seed, id: entity.id, at, hash2,
            });
            const radius=ai?.night ? .35 : 1;
            entity.targetX = center.x+(target.x-center.x)*radius;
            entity.targetZ = center.z+(target.z-center.z)*radius;
            entity.turnAt = at + target.duration*(ai?.night?2.5:1);
        }

        /**
         * Susto de chegada: para, ergue a cabeça e encara quem chegou.
         *
         * `delay` é a **reação**: a ovelha não vira no mesmo quadro do susto
         * (quem percebeu leva de 0,12 a 0,5 s; quem só sentiu a vizinha, um
         * pouco mais). `spread` deixa o contágio dar **um** passo: a vizinha
         * que entra no susto não sai contaminando as outras, senão o bando
         * inteiro acabava encarando de qualquer jeito.
         */
        alert(entity, at, from, { delay = 0, spread = true } = {}) {
            const start = at + Math.max(0, Number(delay) || 0);
            if (start < entity.alertUntil) return false;
            cancelSheepInterest(entity);
            entity.alertAt = start;
            entity.alertUntil = start + SHEEP_ALERT_TIME;
            entity.alertFrom = from ? { x: from.x, z: from.z } : null;
            // Pastando? a cabeça sobe na hora em que ela reage.
            if (start <= at) entity.grazeT = null;
            if (!spread) return true;

            for (const other of this.entities) {
                if (other === entity || other.herd !== entity.herd) continue;
                if (Math.hypot(other.x - entity.x, other.z - entity.z) > SHEEP_SCARE_SPREAD) continue;
                if (at < other.alertUntil) continue;
                // Só entra quem sente a vizinha: atenção abaixo do limite do
                // contágio. As distraídas continuam pastando.
                if (!(other.attention < SHEEP_CONTAGION_CHANCE)) continue;
                const atraso = SHEEP_CONTAGION_DELAY_MIN
                    + hash2(other.id, Math.round(at) + entity.id, 743)
                        * (SHEEP_CONTAGION_DELAY_MAX - SHEEP_CONTAGION_DELAY_MIN);
                this.alert(other, at, entity.alertFrom, { delay: atraso, spread: false });
            }
            return true;
        }

        /**
         * Golpe: corre para longe de quem bateu, e leva o bando junto. A fuga é
         * só um passo rápido para uma direção — nada de vida ou morte nesta
         * parte (a ovelha não morre, ela sai de perto).
         */
        flee(entity, at, from) {
            cancelSheepInterest(entity);
            entity.fleeUntil = at + SHEEP_FLEE_TIME;
            entity.fleeFrom = from ? { x: from.x, z: from.z } : { x: entity.x - 1, z: entity.z };
            entity.alertUntil = 0;
            entity.alertAt = 0;
            entity.grazeT = null;
            const dx = entity.x - entity.fleeFrom.x;
            const dz = entity.z - entity.fleeFrom.z;
            const length = Math.hypot(dx, dz) || 1;
            entity.targetX = entity.x + (dx / length) * 4;
            entity.targetZ = entity.z + (dz / length) * 4;
            entity.turnAt = at + SHEEP_FLEE_TIME;
            for (const other of this.entities) {
                if (other === entity || other.herd !== entity.herd) continue;
                if (Math.hypot(other.x - entity.x, other.z - entity.z) > SHEEP_SCARE_SPREAD) continue;
                cancelSheepInterest(other);
                if (at < other.fleeUntil) continue;
                other.fleeUntil = at + SHEEP_FLEE_TIME;
                other.fleeFrom = entity.fleeFrom;
                other.alertUntil = 0;
                other.grazeT = null;
                other.turnAt = at + SHEEP_FLEE_TIME;
            }
            return entity;
        }

        /**
         * Golpe na ovelha: tira um de vida, acende o clarão, empurra o corpo e
         * manda ela correr (com o bando junto).
         *
         * A vida, o clarão, o recuo e a morte com queda vêm do kit da base
         * (`takeHit`); o que é da ovelha é a fuga em bando e o que ela solta.
         * Devolve `{ entity, herd, killed, drops }` — `drops` só vem preenchido
         * quando ela morre, e quem põe os itens no chão é o `game.js` (via
         * `onDeath`). `null` quando não há ovelha na mira, o golpe anterior
         * ainda está no cooldown ou o corpo já está caindo.
         */
        takeHit(entity, options = {}) {
            // Também protege golpes que entram diretamente pelo kit comum.
            // O callback roda somente quando o cooldown aceita o golpe.
            return super.takeHit(entity, { ...options, onHurt: (target, hit) => {
                this.flee(target, hit.at, hit.from);
                applySheepFaceFlash(target,1);
                applySheepFacePose(target,hit.at,0,0,true,-1,1);
                options.onHurt?.(target, hit);
            } });
        }

        suffocationHit(e,at,damage) {
            return this.takeHit(e,{at,damage,flash:SHEEP_HURT_FLASH,cooldown:SHEEP_HIT_COOLDOWN,knockback:0,
                dropsFor:entity=>sheepDropsFor({coat:entity.coat,sheared:entity.sheared,isBaby:entity.isBaby,
                    woolRoll:hash2(entity.id,419),meatRoll:hash2(entity.id,421)}),
                onDeath:morte=>onDeath?.({...morte,herd:e.herd})});
        }

        hitAt(origin, direction, options = {}) {
            const target = creatureInReach(this.entities, origin, direction, options);
            if (!target) return null;
            const at = now();
            const golpe = this.takeHit(target, {
                at,
                from: origin,
                damage: options.damage ?? 1,
                flash: SHEEP_HURT_FLASH,
                cooldown: SHEEP_HIT_COOLDOWN,
                knockback: SHEEP_KNOCKBACK,
                // takeHit já cancela a mastigação e dispara a fuga do bando.
                // Sem vida: solta o que tinha (lã, se ainda tiver velo, e carne).
                dropsFor: entity => sheepDropsFor({
                    coat: entity.coat,
                    sheared: entity.sheared,
                    isBaby: entity.isBaby,
                    woolRoll: hash2(entity.id, 419),
                    meatRoll: hash2(entity.id, 421),
                }),
                // O corpo tomba no lugar e só some no fim da queda: os itens
                // caem agora, com a ovelha ainda no chão.
                onDeath: morte => onDeath?.({ ...morte, herd: target.herd }),
            });
            if (!golpe) return null;
            return { entity: golpe.entity, herd: target.herd, killed: golpe.killed, drops: golpe.drops };
        }

        update(dt, player, active, { day = 1, heldItemId = player?.heldItemId, rainIntensity=0, zombies=null, skyLight=null, storm=null } = {}) {
            if (!active) return;
            const at = now();
            const stepDustQuality=onFootstep?Math.max(0,Number(dustQuality())||0):0;
            const playerPos = player?.pos ?? { x: 0, z: 0 };
            const dayNow = Number.isFinite(Number(day)) ? Number(day) : 1;
            // A mesma conta do Mofim: o susto depende de o jogador estar perto e
            // **andando rápido**. Agachado não assusta ninguém.
            const playerSpeed = Math.hypot(Number(player?.vel?.x) || 0, Number(player?.vel?.z) || 0);
            const crouching = Boolean(player?.crouching);

            this.trySpawn(playerPos, at, dayNow);
            this.growBack(at);

            for (let i = this.entities.length - 1; i >= 0; i--) {
                const e = this.entities[i];
                const distanceToPlayer = Math.hypot(e.x - playerPos.x, e.z - playerPos.z);
                if (distanceToPlayer > SHEEP_DESPAWN_DISTANCE) {
                    this.removeEntity(e);
                    continue;
                }

                // Caindo: o corpo tomba de lado, encolhe no fim e sai do mundo.
                // Nada de pasto, susto ou passo enquanto isso.
                if (e.dying) {
                    cancelSheepInterest(e);
                    const pose = this.stepDying(e, dt);
                    e.group.rotation.z = pose.roll;
                    e.group.scale.setScalar(pose.scale*(e.sizeScale??1));
                    e.group.position.set(e.x, e.visualY, e.z);
                    // O clarão do golpe continua apagando enquanto o corpo cai:
                    // congelado, ele deixaria o cadáver aceso por 0,8 s.
                    const clarao = hurtFlashFor(e.hurtUntil, at, SHEEP_HURT_FLASH);
                    if(!pose.done) {
                        applySheepFaceFlash(e,clarao);
                        applySheepFacePose(e,at,dt,0,true,-1,clarao,1);
                    }
                    continue;
                }

                if(e.isBaby)this.growLamb(e,dt);
                if(this.escapeBuried(e,dt,at)){
                    const flash=hurtFlashFor(e.hurtUntil,at,SHEEP_HURT_FLASH);
                    applySheepFaceFlash(e,flash);
                    applySheepFacePose(e,at,dt,0,true,-1,flash,1);
                    continue;
                }
                this.scanSheep(e,at,dayNow,rainIntensity,zombies,skyLight,distanceToPlayer,storm);
                const mother=e.isBaby?this.adultFor(e):null;
                // Susto: chegou perto correndo (ou andando rápido) e não está
                // agachado → ela para, ergue a cabeça e encara. O bando encara
                // junto.
                if (shouldFlee({
                    distance: distanceToPlayer,
                    playerSpeed,
                    crouching,
                    scareRadius: SHEEP_ALERT_RADIUS,
                    scareSpeed: SHEEP_ALERT_SPEED,
                })) {
                    // Mas só reage quem **percebe**: raio, campo de visão e a
                    // atenção dela. Pastando de costas (ou distraída), continua
                    // no pasto mesmo com o jogador passando correndo.
                    const distancia = distanceToPlayer || 1;
                    const viewDot = (
                        Math.sin(e.heading) * (playerPos.x - e.x)
                        + Math.cos(e.heading) * (playerPos.z - e.z)
                    ) / distancia;
                    if (sheepNotices({ distance: distanceToPlayer, viewDot, attention: e.attention })) {
                        this.alert(e, at, playerPos, { delay: noticeDelayFor(e.id, at) });
                    }
                }

                // Balido: chamado de vez em quando e um "cheguei perto" quando o
                // jogador entra no raio dela.
                const near = distanceToPlayer <= SHEEP_BLEAT_NEAR_RADIUS;
                const motivo = bleatFor({
                    at,
                    distance: distanceToPlayer,
                    near,
                    wasNear: e.wasNear,
                    lastBleatAt: e.lastBleatAt,
                    nextIdleAt: e.nextBleatAt,
                });
                if (motivo) {
                    e.lastBleatAt = at;
                    e.nextBleatAt = at + SHEEP_BLEAT_IDLE_MIN
                        + hash2(e.id, Math.round(at), 577) * (SHEEP_BLEAT_IDLE_MAX - SHEEP_BLEAT_IDLE_MIN);
                    onBleat?.({ reason: motivo, distance: distanceToPlayer, entity: e });
                }
                e.wasNear = near;

                // Lã de volta: a ovelha tosquiada cresce de novo quando o
                // relógio (adiantado pelas pastagens) chega.
                if (e.sheared && at >= e.woolAt) this.setSheared(e, false, at);

                const fugindo = at < e.fleeUntil;
                const encarando = !fugindo && at >= e.alertAt && at < e.alertUntil;
                // A atração não supera nem um susto ainda aguardando sua reação.
                const wasCurious = e.curious;
                e.curious = !fugindo && at >= e.alertUntil &&
                    (playerPos.y == null || Math.abs(playerPos.y-e.y) <= 2.5) &&
                    sheepInterestFor(heldItemId,distanceToPlayer,playerSpeed,crouching,ID);
                if (wasCurious && !e.curious && !fugindo && !encarando) e.turnAt = at;
                if (e.curious && e.grazeT !== null) {
                    e.grazeT = null;
                    e.grazeAt = at + grazeDelayFor(hash2(e.id,Math.round(at),733),false);
                }

                // Pasto: mantém o relógio, a única mordida e o recrescimento.
                if (e.grazeT !== null) {
                    e.grazeT += dt;
                    const progress = e.grazeT / e.grazeFor;
                    if (!e.bit && progress >= SHEEP_GRAZE_BITE) {
                        e.bit = true;
                        if (!fugindo && !encarando && at >= e.alertUntil) this.eatAhead(e, at);
                    }
                    if (e.grazeT >= e.grazeFor) {
                        e.grazeT = null;
                        e.grazeAt = at + grazeDelayFor(hash2(e.id, Math.round(at), 733), false);
                    }
                } else if (!e.curious && at >= e.grazeAt && e.ai?.mode!=='forage' && e.ai?.mode!=='shelter' && e.ai?.mode!=='follow') {
                    e.grazeT = 0;
                    e.grazeFor = SHEEP_GRAZE_TIME_MIN
                        + hash2(e.id, Math.round(at), 811) * (SHEEP_GRAZE_TIME_MAX - SHEEP_GRAZE_TIME_MIN);
                    e.bit = false;
                }
                const pastando = e.grazeT !== null && !encarando && !fugindo && !e.curious;
                // Reserva os 2,8 s para a subida e o período de cabeça erguida;
                // enquanto ainda está mordendo, o timer fica armado.
                const chewing = e.chewingTimer > 0 && !fugindo && at >= e.alertUntil &&
                    (!pastando || e.grazeT/e.grazeFor >= 1-SHEEP_GRAZE_DIP);
                if (fugindo || at < e.alertUntil) cancelSheepInterest(e);
                else if (chewing) e.chewingTimer = Math.max(0,e.chewingTimer-dt);
                const chewEar = applySheepChewPose(e,chewing?e.chewingTimer:0);
                const looking = encarando || e.curious;
                // 0 = cabeça no pasto, 1 = cabeça erguida olhando: a passagem é
                // suave, então ela "levanta a cabeça" em vez de dar um pulo.
                e.lookAmount += ((looking ? 1 : 0) - e.lookAmount) * Math.min(1, SHEEP_LOOK_SMOOTH * dt);
                // Recuo do golpe (se houver) anda por baixo do passo normal.
                this.stepKnock(e, dt);

                // Para onde ela quer ir e com que pressa. O rumo em si é o
                // `walkStep` que decide — o corpo não gira num estalo.
                let rumoX = 0, rumoZ = 0, pressa = 0, followingMother=false;
                if (fugindo) {
                    // Golpe: corre para longe de quem bateu. Encurralada (água,
                    // parede), a fuga acaba ali.
                    rumoX = e.fleeFrom ? e.x - e.fleeFrom.x : 1;
                    rumoZ = e.fleeFrom ? e.z - e.fleeFrom.z : 0;
                    // A fuga guarda o ritmo dela: quem anda mais devagar também
                    // corre um pouco menos (ninguém vira pelotão).
                    pressa = SHEEP_FLEE_SPEED * ((e.walkSpeed ?? SHEEP_WANDER_SPEED) / SHEEP_WANDER_SPEED);
                    if(mother){
                        // Busca o lado protegido da adulta, oposto à ameaça.
                        const ax=mother.x-(e.fleeFrom?.x??playerPos.x),az=mother.z-(e.fleeFrom?.z??playerPos.z),len=Math.hypot(ax,az)||1;
                        rumoX=mother.x+ax/len*1.15-e.x;rumoZ=mother.z+az/len*1.15-e.z;
                        pressa=Math.min(1.75,Math.hypot(rumoX,rumoZ)*2.5);
                    }
                } else if (encarando) {
                    // Susto de chegada: para de andar e vira para quem chegou —
                    // mas **devagar** (o corpo leva o seu tempo; a cabeça é que
                    // chega primeiro).
                    if (e.alertFrom) {
                        const querRumo = angleTo(e.x, e.z, e.alertFrom.x, e.alertFrom.z);
                        e.heading = turnTowardAngle(e.heading, querRumo, SHEEP_BODY_TURN_SPEED * dt);
                    }
                } else if (e.curious) {
                    // O alvo do rebanho não é sobrescrito pela isca.
                    rumoX=playerPos.x-e.x;rumoZ=playerPos.z-e.z;
                    const gap=Math.max(0,Math.hypot(rumoX,rumoZ)-SHEEP_ATTRACT_STOP);
                    pressa=Math.min(SHEEP_ATTRACT_SPEED,gap*2.2);
                    if (gap<.025) {
                        pressa=0;
                        e.heading=turnTowardAngle(e.heading,Math.atan2(rumoX,rumoZ),SHEEP_BODY_TURN_SPEED*dt);
                    }
                } else if (!pastando && mother) {
                    followingMother=true;
                    rumoX=mother.x-e.x;rumoZ=mother.z-e.z;
                    const gap=Math.max(0,Math.hypot(rumoX,rumoZ)-LAMB_FOLLOW_GAP);
                    pressa=Math.min(.95,gap*1.8);
                } else if (!pastando) {
                    // Hora de sortear outro trecho de pasto (ou de voltar para o
                    // lado da líder, se ficou para trás).
                    if (at >= e.turnAt) this.pickTarget(e, at);
                    const dx = e.targetX - e.x, dz = e.targetZ - e.z;
                    if (Math.hypot(dx, dz) > SHEEP_ARRIVE) {
                        rumoX = dx; rumoZ = dz;
                    pressa = (e.walkSpeed ?? SHEEP_WANDER_SPEED)*(e.ai?.night ? .55 : 1);
                    }
                }

                // Alerta tem prioridade sobre a navegação social. Durante o
                // atraso da reação, mantenha o rumo original (sem repulsão).
                // Um novo alvo invalida o cache, mesmo dentro do intervalo.
                if(e.ai&&pressa>0&&!e.curious&&!followingMother) {
                    const ai=e.ai;
                    const wanted=Math.atan2(rumoX,rumoZ);
                    if(!fugindo && at<e.alertUntil) {
                        ai.steerUntil=at;ai.detourHeading=NaN;
                    } else {
                        if(at>=ai.steerUntil||ai.steerTargetX!==e.targetX||
                            ai.steerTargetZ!==e.targetZ||ai.steerFleeing!==fugindo) {
                            const distance=fugindo?2.5:Math.min(2.5,Math.hypot(e.targetX-e.x,e.targetZ-e.z));
                            ai.steerTargetX=e.targetX;ai.steerTargetZ=e.targetZ;ai.steerFleeing=fugindo;
                            ai.steerUntil=at+AI_SCAN_MIN+(e.id%7)*.02;
                            // Teste o destino real antes da separação. Repulsão
                            // não pode mascarar um caminho que já está bloqueado.
                            if(!fugindo&&!safeDirection(this,e,wanted,distance,BLOCKS)) {
                                ai.detourHeading=safeHeading(this,e,wanted,2.5,BLOCKS);
                                ai.steer=NaN;ai.mode='';e.turnAt=at;
                            } else {
                                const separated=fugindo?wanted:separatedHeading(this,e,wanted);
                                ai.steer=safeHeading(this,e,separated,distance,BLOCKS,ai.panic);
                                if(!Number.isFinite(ai.steer)&&!fugindo)e.turnAt=at;
                            }
                        }
                        if(Number.isFinite(ai.steer)) {
                            rumoX=Math.sin(ai.steer);rumoZ=Math.cos(ai.steer);
                        } else {
                            // Freio de segurança: não deslizar na direção antiga
                            // após rejeitar um destino (nem em quadros longos).
                            pressa=0;e.speed=0;
                        }
                    }
                }

                // Arranque e freio em rampa, e o passo é dado **no rumo do
                // corpo**: alvo muito para o lado, ela gira parada e anda depois.
                e.speed = approachSpeed(e.speed, pressa, dt);
                let andou = 0;
                const previousX=e.x,previousZ=e.z;
                if (e.speed > 1e-4) {
                    // Sem alvo (freando), o passo termina no rumo em que ela está.
                    const dx = rumoX || Math.sin(e.heading);
                    const dz = rumoZ || Math.cos(e.heading);
                    const passo = walkStep(e.heading, dx, dz, e.speed, dt);
                    e.heading = passo.heading;
                    let safeStep=e.curious? sheepApproachDistance(Math.hypot(e.x-playerPos.x,e.z-playerPos.z),passo.distance):passo.distance;
                    if(followingMother)safeStep=sheepApproachDistance(Math.hypot(e.x-mother.x,e.z-mother.z),safeStep,LAMB_FOLLOW_GAP);
                    if (safeStep > 0) {
                        andou = this.stepHeading(e, safeStep);
                        // Barrada (água, encosta, buraco): a fuga acaba ali e o
                        // pasto sorteia outro alvo, em vez de empurrar a parede.
                        if (!andou) {
                            if (fugindo && !e.ai?.panic) e.fleeUntil = 0;
                            else if(e.ai?.panic)e.ai.steerUntil=at;
                            else if (!e.curious) e.turnAt = at;
                        }
                    }
                }

                // O chão manda na altura: subir degrau é um arco, descer é um
                // planeio curto (o mesmo desenho do Mofim, vindo da base).
                e.hopT = Math.min(SHEEP_HOP_TIME, e.hopT + dt);
                e.glideT = Math.min(SHEEP_GLIDE_TIME, e.glideT + dt);
                if (e.hopT < SHEEP_HOP_TIME) e.visualY = hopHeightAt(e.hopFrom, e.y, e.hopT / SHEEP_HOP_TIME);
                else if (e.glideT < SHEEP_GLIDE_TIME) e.visualY = glideHeightAt(e.glideFrom, e.y, e.glideT / SHEEP_GLIDE_TIME);
                else e.visualY = e.y;

                // Passada: a fase só anda quando ela anda, e a amplitude entra e
                // sai suave para a pata não congelar no meio do passo.
                // A passada anda pela distância andada — correr não faz o pé
                // escorregar, faz a perna passar mais rápido.
                const previousStride=e.stride;
                e.stride = strideAdvance(e.stride, andou/(e.sizeScale??1));
                const alvoAmplitude = andou ? 1 : 0;
                e.walking += (alvoAmplitude - e.walking) * Math.min(1, 8 * dt);
                const stepFlex=e.hopT<SHEEP_HOP_TIME?Math.sin(Math.PI*e.hopT/SHEEP_HOP_TIME):0;
                const bodyBobY=applySheepLegPose(e,e.stride,e.speed,e.walking,e.pastoAmount,stepFlex);
                if(e.isBaby&&andou&&e.hopT>=SHEEP_HOP_TIME&&e.glideT>=SHEEP_GLIDE_TIME)
                    e.visualY+=lambBounce(e.stride,e.walking,e.speed,e.growthProgress);
                const contacts=sheepGroundStepMask(previousStride,e.stride,andou,dt,fugindo,
                    e.hopT>=SHEEP_HOP_TIME&&e.glideT>=SHEEP_GLIDE_TIME,stepDustQuality);
                if(contacts&&distanceToPlayer<=18) {
                    const c=Math.cos(e.heading),sn=Math.sin(e.heading);
                    const last=Math.floor(e.stride/Math.PI);
                    for(let i=0;i<SHEEP_LEG_SPOTS.length;i++)if(contacts&(1<<i)) {
                        const spot=e.legs[i].position;
                        const size=e.sizeScale??1;
                        // Interpola a raiz até o instante de contato da diagonal.
                        const even=i===0||i===3, crossing=(last%2===0)===even?last:last-1;
                        const fraction=Math.max(0,Math.min(1,(crossing*Math.PI-previousStride)/(e.stride-previousStride)));
                        const contact=sheepJointPose(crossing*Math.PI,i,e.speed,e.walking,0,0,e.legs[i].scale.y,e.contactPose);
                        const footZ=spot.z+contact.soleZ;
                        const px=previousX+(e.x-previousX)*fraction+size*(spot.x*c+footZ*sn);
                        const pz=previousZ+(e.z-previousZ)*fraction+size*(-spot.x*sn+footZ*c);
                        const bx=Math.floor(px),bz=Math.floor(pz),by=Math.floor(e.y-.01);
                        const kind=groundDustKind(this.world.getBlock(bx,by,bz));
                        // Não emite em água, pedra, ar, ou sob bloco que cobre o casco.
                        if(kind>=0&&this.world.getBlock(bx,by+1,bz)===0)
                            onFootstep(px,e.y+.018,pz,stepDustQuality>=1?2:1,kind);
                    }
                }
                // Olhar: a cabeça vira primeiro e o corpo acompanha devagar. A
                // inclinação de curiosidade entra junto e tudo volta suave
                // quando o susto passa.
                const lookTarget=e.curious?playerPos:encarando?e.alertFrom:null;
                const querOlhar = lookTarget
                    ? Math.max(-SHEEP_LOOK_MAX_YAW, Math.min(SHEEP_LOOK_MAX_YAW,
                        wrapAngle(angleTo(e.x, e.z, lookTarget.x, lookTarget.z) - e.heading)))
                    : 0;
                const suave = Math.min(1, SHEEP_LOOK_SMOOTH * dt);
                e.lookYaw += (querOlhar - e.lookYaw) * suave;
                e.lookTilt += ((looking ? SHEEP_LOOK_TILT : 0) - e.lookTilt) * suave;

                // Vida parada: respiração, cauda, orelha e o espiar. Só a lã se
                // mexe — as patas continuam plantadas no chão.
                const vida = idlePoseFor(at, e.id, { pasto: e.pastoAmount });
                const respiro = e.body ? vida.breath : 0;
                if (e.body) e.body.position.y = e.bodyY + respiro + bodyBobY;
                for (let tufo = 0; tufo < e.tufts.length; tufo++) {
                    e.tufts[tufo].position.y = SHEEP_TUFTS[tufo].y + respiro + bodyBobY;
                }
                if (e.tail) {
                    e.tail.position.y = e.tailY + respiro * 0.6 + bodyBobY;
                    e.tail.rotation.y = vida.tail;
                }
                const trancada = hurtFlashFor(e.hurtUntil, at, SHEEP_HURT_FLASH);
                for (let orelha = 0; orelha < e.ears.length; orelha++) {
                    const repouso = e.ears[orelha].userData.baseZ ?? 0;
                    const lado = e.ears[orelha].userData.side ?? 1;
                    e.ears[orelha].rotation.z = repouso
                        // No golpe, as duas orelhas deitam de vez.
                        - lado * HURT_EAR_FLAT * trancada
                        + (orelha === vida.earSide ? vida.ear : 0) + lado * chewEar
                        + (e.ai?.alarmUntil>at&&encarando?lado*.25:0);
                }

                // Cabeça: balanço curto junto com a passada e, no pasto, o
                // focinho descendo até o chão com uma mastigadinha no meio.
                if (e.head) {
                    // O pasto desce na hora (o envelope já é a rampa), mas sobe
                    // suave: se o susto interrompe a mordida, a cabeça se ergue
                    // em vez de teleportar. `lookAmount` completa o movimento.
                    const pasto = pastando ? grazeEnvelope(e.grazeT / e.grazeFor) : 0;
                    if (pasto >= e.pastoAmount) e.pastoAmount = pasto;
                    else e.pastoAmount += (pasto - e.pastoAmount) * Math.min(1, SHEEP_PASTO_SMOOTH * dt);
                    const envelope = e.pastoAmount * (1 - e.lookAmount);
                    const pose = headPoseFor(envelope);
                    const mascando = Math.sin((pastando ? e.grazeT / e.grazeFor : 0) * Math.PI * 6) * 0.05;
                    e.head.rotation.x = pose.rotationX
                        + Math.sin(e.stride * 2) * 0.06 * e.walking
                        + mascando * envelope
                        // Golpe: a cabeça dá um tranco para cima.
                        + HURT_HEAD_KICK * hurtFlashFor(e.hurtUntil, at, SHEEP_HURT_FLASH)
                        // No susto a cabeça sobe (focinho para cima, olhando
                        // quem chegou) e na fuga ela desce um pouco, como quem
                        // corre de cabeça baixa.
                        - SHEEP_ALERT_HEAD_LIFT * e.lookAmount * (e.curious?.45:1)
                        + 0.18 * (fugindo ? 1 : 0);
                    // A cabeça olha: vira no rumo do jogador e inclina de lado.
                    // Parada, ela também espia em volta — mas o susto manda.
                    e.head.rotation.y = e.lookYaw + vida.look * (1 - e.lookAmount);
                    e.head.rotation.z = e.lookTilt;
                    // A cabeça estabilizada preserva a altura de pasto e de alerta.
                    e.head.position.y = pose.y;
                    e.head.position.z = pose.z;

                    // Pescoço: estica o necessário para ligar o corpo à cabeça.
                    // É o que impede a cabeça de desgrudar quando ela pasta.
                    if (e.neck) {
                        const pescoco = neckPoseFor(e.head.position.y, e.head.position.z);
                        e.neck.position.y = pescoco.y;
                        e.neck.position.z = pescoco.z;
                        e.neck.rotation.x = pescoco.rotationX;
                        e.neck.scale.y = pescoco.length;
                    }
                }

                // Clarão do golpe: a lã dela acende por um instante. Como o
                // material é só dela, quem pisca é a ovelha que levou o golpe.
                const clarao = hurtFlashFor(e.hurtUntil, at, SHEEP_HURT_FLASH);
                applySheepFaceFlash(e,clarao);
                applySheepFacePose(e,at,dt,e.lookAmount,fugindo,
                    pastando?e.grazeT/e.grazeFor:-1,clarao);

                e.group.position.set(e.x, e.visualY, e.z);
                e.group.rotation.y = e.heading;
                // Impacto: amassa o corpo na altura e alarga nos lados, junto
                // com o clarão do material (0,22 s).
                const impacto = hurtFlashFor(e.hurtUntil, at, SHEEP_HURT_FLASH);
                const amassado = hurtScaleFor(impacto);
                const size=e.sizeScale??1;
                e.group.scale.set(amassado.x*size, amassado.y*size, amassado.z*size);
            }
        }
    }
    return SheepSystem;
}
