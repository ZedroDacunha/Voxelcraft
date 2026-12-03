// Construtor parametrizado de armadura.
//
// A geometria das peças (capacete, peitoral, calça, botas) é idêntica entre
// os materiais (cobre, ferro, ouro, diamante): apenas as cores dos painéis
// mudam. Este módulo centraliza essa geometria e a recebe como **paleta** de
// 5 tons, eliminando a duplicação dos arquivos individuais por material.
//
// Paleta (array de 5 cores RGB):
//   [0] dark   — borda/vão escuro (edge, rim, dark)
//   [1] shadow — sombra (shadow, shade)
//   [2] main   — tom principal do metal (copper)
//   [3] mid    — meio (mid, highlight, light)
//   [4] bright — brilho/reflexo (light, glint, bright)
//
// A aparência 3D resultante é exatamente a mesma dos arquivos individuais.
import { pixelFabric, fabricBox } from '../../../player-outfit-tecido-textura-preview.js';

/** Paletas de cores por material (as 5 tons usadas pelas peças). */
export const ARMOR_PALETTES = Object.freeze({
    copper: Object.freeze([[91, 42, 29], [137, 57, 31], [182, 79, 42], [205, 105, 61], [237, 157, 105]]),
    iron: Object.freeze([[65, 72, 77], [96, 106, 111], [155, 168, 173], [184, 195, 199], [239, 244, 244]]),
    gold: Object.freeze([[88, 57, 15], [125, 82, 19], [192, 132, 27], [218, 163, 39], [255, 226, 112]]),
    diamond: Object.freeze([[24, 88, 112], [32, 119, 145], [62, 174, 197], [80, 196, 216], [216, 253, 255]]),
});

/** Cria um material pixelado a partir de uma cor RGB da paleta. */
function matOf(THREE, palette, index) {
    return pixelFabric(THREE, palette[index]);
}

/** Adiciona um box pixelado a um pai. */
function addBox(parent, THREE, unit, name, material, size, pos) {
    const mesh = new THREE.Mesh(fabricBox(THREE, size, unit), material);
    mesh.name = name;
    mesh.position.set(...pos.map(v => v * unit));
    parent.add(mesh);
}

/**
 * Capacete. Cúpula em degraus + silhueta U frontal, olhos livres.
 * O cabelo do modelo é ocultado quando o capacete está visível.
 */
export function buildHelmet(THREE, model, unit, palette, { name, coverHair = true } = {}) {
    const mEdge = matOf(THREE, palette, 0);
    const mShadow = matOf(THREE, palette, 1);
    const mCopper = matOf(THREE, palette, 2);
    const mMid = matOf(THREE, palette, 3);
    const mLight = matOf(THREE, palette, 4);
    const helmet = new THREE.Group();
    helmet.name = name;
    model.head.add(helmet);
    function box(boxName, mat, size, pos) {
        addBox(helmet, THREE, unit, boxName, mat, size, pos);
    }
    // Cúpula em degraus: faixa superior mais estreita, corpo mais largo.
    box('top-step', mEdge, [8.2, .32, 8.15], [0, 8.92, 0]);
    box('top-plate', mMid, [8.7, .75, 8.7], [0, 8.385, 0]);
    // Laterais e nuca terminam nas bordas do painel frontal: sem coplanaridade.
    box('back-plate', mCopper, [8.7, 6.15, .55], [0, 4.935, -4.075]);
    for (const side of [-1, 1]) {
        box('side-plate', mCopper, [.55, 6.15, 7.6], [side * 4.075, 4.935, 0]);
        // As duas pernas da silhueta U descem pelas bordas do rosto.
        box('front-side', mCopper, [1.3, 4.75, .55], [side * 3.7, 4.235, 4.075]);
        box('side-dark-bottom', mShadow, [.07, .85, 6.7], [side * 4.385, 2.35, 0]);
        box('front-bottom', mShadow, [1.3, .72, .07], [side * 3.7, 2.25, 4.385]);
        box('front-inner-border', mEdge, [.16, 4.3, .07], [side * 2.97, 4.1, 4.385]);
        box('front-glint', mLight, [.8, .55, .07], [side * 2.5, 7.25, 4.385]);
    }
    box('front-brow', mCopper, [8.7, 1.4, .55], [0, 7.31, 4.075]);
    // Bordas em degraus sugerem o arco do ícone, deixando olhos livres.
    box('brow-inner', mEdge, [5.8, .20, .07], [0, 6.53, 4.385]);
    for (const side of [-1, 1]) box('brow-step', mShadow, [.65, .30, .07], [side * 2.65, 6.35, 4.385]);
    box('brow-shine', mMid, [4.1, .50, .07], [0, 7.55, 4.385]);
    const hair = model.head.getObjectByName('player-hair'), originalHair = hair?.visible;
    function setVisible(value) {
        helmet.visible = !!value;
        if (hair && coverHair) hair.visible = value ? false : originalHair;
    }
    setVisible(true);
    return { helmet, setVisible };
}

/**
 * Peitoral articulado. Placas frontais/back/laterais + ombreiras que
 * seguem o tronco (não os braços). A manga da roupa é encoberta.
 */
export function buildChest(THREE, model, unit, palette) {
    const mCopper = matOf(THREE, palette, 2);
    const mRim = matOf(THREE, palette, 0);
    const mShade = matOf(THREE, palette, 1);
    const mHighlight = matOf(THREE, palette, 3);
    const mGlint = matOf(THREE, palette, 4);
    const root = new THREE.Group();
    root.name = 'block-chest-preview';
    model.root.add(root);
    const torso = new THREE.Group(), left = new THREE.Group(), right = new THREE.Group();
    torso.name = 'chest-torso-pivot';
    left.name = 'chest-left-pivot';
    right.name = 'chest-right-pivot';
    root.add(torso, left, right);
    function box(parent, name, material, size, pos) {
        addBox(parent, THREE, unit, name, material, size, pos);
    }
    // Duas placas simples e laterais envolvendo a roupa. O centro superior é
    // aberto em V por blocos, conforme a preferência já expressa pelo usuário.
    // A faixa inferior é dividida nos cantos para conectar as três faces
    // sem criar duas superfícies coplanares na mesma posição.
    box(torso, 'front', mCopper, [8.76, 10.92, .22], [0, 4.14, 2.715]);
    box(torso, 'front-bottom-base', mCopper, [8.28, .18, .22], [0, -1.41, 2.715]);
    const steps = [[9.6, 10.2, .9], [10.2, 10.8, 1.9], [10.8, 11.4, 2.9], [11.4, 12.1, 3.9]];
    for (const [lo, hi, opening] of steps) {
        const width = (8.76 - opening) / 2, x = (opening + width) / 2;
        for (const side of [-1, 1]) {
            box(torso, 'front-neck', mCopper, [width, hi - lo, .22], [side * x, (lo + hi) / 2, 2.715]);
            // Borda curta na abertura, no mesmo tom sombreado do capacete.
            box(torso, 'neck-rim', mRim, [.12, hi - lo, .06], [side * (opening / 2 + .06), (lo + hi) / 2, 2.855]);
        }
    }
    box(torso, 'neck-tip', mRim, [.9, .12, .06], [0, 9.54, 2.855]);
    box(torso, 'back', mCopper, [8.76, 13.42, .22], [0, 5.39, -2.715]);
    box(torso, 'back-bottom-base', mCopper, [8.28, .18, .22], [0, -1.41, -2.715]);
    for (const side of [-1, 1]) {
        box(torso, 'side', mCopper, [.24, 13.42, 5.21], [side * 4.26, 5.39, 0]);
        box(torso, 'side-bottom-rim', mRim, [.24, .18, 5.65], [side * 4.26, -1.41, 0]);
    }
    // Borda curta nas extremidades da placa, tom próximo ao metal.
    box(torso, 'front-bottom', mRim, [8.76, .18, .08], [0, -1.41, 2.865]);
    box(torso, 'back-bottom', mRim, [8.76, .18, .08], [0, -1.41, -2.865]);
    // Pequenos blocos de luz mantêm a leitura pixelada sem molduras fechadas.
    for (const side of [-1, 1]) {
        box(torso, 'front-reflection', mHighlight, [.7, .55, .06], [side * 2.9, 8.9, 2.855]);
        box(torso, 'front-glint', mGlint, [.28, .25, .05], [side * 2.9, 9.0, 2.91]);
        box(torso, 'back-reflection', mHighlight, [.7, .55, .06], [side * 2.9, 8.9, -2.855]);
        box(torso, 'back-glint', mGlint, [.28, .25, .05], [side * 2.9, 9.0, -2.91]);
        // Pequenas áreas de luz fazem a placa ler como cobre, também atrás.
        box(torso, 'front-lower-light', mHighlight, [.36, .72, .06], [side * 2.9, 4.0, 2.855]);
        box(torso, 'back-lower-light', mHighlight, [.36, .72, .06], [side * 2.9, 4.0, -2.855]);
        box(torso, 'front-dark-pixel', mShade, [.32, .28, .06], [side * 3.2, 1.25, 2.855]);
        box(torso, 'back-dark-pixel', mShade, [.32, .28, .06], [side * 3.2, 1.25, -2.855]);
    }
    for (const [arm, side] of [[left, -1], [right, 1]]) {
        // Face interna mais próxima do torso e barra abaixo da manga: não
        // deixar superfícies coplanares no torso ou na junção do braço.
        box(arm, 'sleeve-armor', mCopper, [3.95, 5.28, 5.0], [side * .315, -2.42, 0]);
        box(arm, 'front-cuff', mRim, [3.95, .18, .08], [side * .315, -4.97, 2.54]);
        box(arm, 'back-cuff', mRim, [3.95, .18, .08], [side * .315, -4.97, -2.54]);
        box(arm, 'outer-cuff', mRim, [.08, .18, 5], [side * 2.33, -4.97, 0]);
        box(arm, 'front-reflection', mHighlight, [.65, .6, .06], [side * .9, -1.25, 2.53]);
        box(arm, 'front-glint', mGlint, [.25, .25, .05], [side * .9, -1.1, 2.585]);
        box(arm, 'back-reflection', mHighlight, [.65, .6, .06], [side * .9, -1.25, -2.53]);
        box(arm, 'back-glint', mGlint, [.25, .25, .05], [side * .9, -1.1, -2.585]);
        // Detalhes sobre as faces expostas, sem mudar a face interna da manga.
        box(arm, 'front-lower-light', mHighlight, [.45, .48, .06], [side * 1.10, -3.35, 2.53]);
        box(arm, 'back-lower-light', mHighlight, [.45, .48, .06], [side * 1.10, -3.35, -2.53]);
        box(arm, 'shoulder-top-light', mHighlight, [.9, .06, .8], [side * .9, .25, 0]);
        box(arm, 'front-dark-pixel', mShade, [.38, .26, .06], [side * 1.1, -4.3, 2.53]);
        box(arm, 'back-dark-pixel', mShade, [.38, .26, .06], [side * 1.1, -4.3, -2.53]);
    }
    // As ombreiras pertencem ao peitoral e seguem o tronco, nunca a rotação
    // dos braços. As posições de repouso são as já aprovadas para os ombros.
    const offsets = [model.leftArm.position.clone().sub(model.torso.position),
        model.rightArm.position.clone().sub(model.torso.position)];
    const scratch = new THREE.Vector3();
    function sync() {
        torso.position.copy(model.torso.position);
        torso.quaternion.copy(model.torso.quaternion);
        torso.scale.copy(model.torso.scale);
        for (const [i, shoulder] of [left, right].entries()) {
            scratch.copy(offsets[i]).multiply(model.torso.scale).applyQuaternion(model.torso.quaternion);
            shoulder.position.copy(model.torso.position).add(scratch);
            shoulder.quaternion.copy(model.torso.quaternion);
            shoulder.scale.copy(model.torso.scale);
        }
    }
    // A manga verde está totalmente encoberta pela armadura. Suas faces
    // internas coincidiam exatamente com as da ombreira. Apenas sua exibição
    // é suspensa quando equipada; a geometria/material da roupa é preservada.
    const covered = [];
    for (const arm of [model.leftArm, model.rightArm]) arm.traverse(object => {
        if (['shoulder', 'shoulder-cap', 'shoulder-hem', 'shoulder-back-hem'].includes(object.name))
            covered.push({ object, original: object.visible });
    });
    function setVisible(value) {
        root.visible = !!value;
        for (const { object, original } of covered) object.visible = value ? false : original;
    }
    sync();
    setVisible(true);
    return { root, sync, setVisible };
}

/**
 * Calça. Cada placa segue o pivô da própria perna; o tecido das pernas é
 * encoberto. Faixas de cintura segmentadas acompanham a animação.
 */
export function buildLeggings(THREE, model, unit, palette, { name } = {}) {
    const mCopper = matOf(THREE, palette, 2);
    const mShade = matOf(THREE, palette, 1);
    const mRim = matOf(THREE, palette, 0);
    const mLight = matOf(THREE, palette, 3);
    const mGlint = matOf(THREE, palette, 4);
    const groups = [], covered = [];
    function box(parent, boxName, mat, size, pos) {
        addBox(parent, THREE, unit, boxName, mat, size, pos);
    }
    for (const [leg, side] of [[model.leftLeg, -1], [model.rightLeg, 1]]) {
        const piece = new THREE.Group();
        piece.name = name;
        leg.add(piece);
        groups.push(piece);
        // O tecido e seus painéis de dobra são cobertos pela armadura. Deixar
        // os dois visíveis fazia o painel lateral atravessar o metal e piscar.
        for (const garmentName of ['trousers-preview', 'trousers']) {
            const garment = leg.getObjectByName(garmentName);
            if (garment) covered.push({ garment, original: garment.visible });
        }
        // A superfície interna mantém uma fresta para as pernas nunca piscarem
        // quando se encontram; o metal envolve tecido à frente, atrás e fora.
        box(piece, 'copper-leg', mCopper, [3.96, 8.0, 4.5], [side * .04, -4.2, 0]);
        // Camada de cintura segmentada em cada perna: acompanha a animação sem
        // criar uma peça rígida atravessando o vão das pernas.
        for (const z of [-1, 1]) {
            box(piece, 'waist-copper', mShade, [3.96, 1.02, .10], [side * .04, -.73, z * 2.31]);
            box(piece, 'waist-light', mLight, [3.96, .24, .08], [side * .04, -.37, z * 2.40]);
            box(piece, 'waist-glint', mGlint, [2.2, .16, .05], [side * .10, -.38, z * 2.46]);
            box(piece, 'waist-dark-line', mRim, [3.96, .18, .08], [side * .04, -1.21, z * 2.40]);
        }
        box(piece, 'waist-side', mShade, [.10, 1.02, 4.52], [side * 2.07, -.73, 0]);
        box(piece, 'waist-side-top', mLight, [.08, .24, 4.54], [side * 2.16, -.37, 0]);
        box(piece, 'waist-side-line', mRim, [.08, .18, 4.54], [side * 2.16, -1.21, 0]);
        // Bordas laterais escuras e reflexos em blocos como no ícone.
        for (const z of [-1, 1]) {
            box(piece, 'outer-edge', mShade, [.25, 6.4, .08], [side * 1.84, -4.7, z * 2.30]);
            box(piece, 'thigh-plate-highlight', mLight, [1.2, 1.0, .08], [side * .6, -2.55, z * 2.31]);
            box(piece, 'thigh-plate-glint', mGlint, [.50, .32, .05], [side * .6, -2.30, z * 2.38]);
            box(piece, 'knee-facet', mShade, [.7, .22, .07], [-side * .65, -5.0, z * 2.30]);
        }
        box(piece, 'side-thigh-light', mLight, [.07, 1.0, 1.05], [side * 2.08, -2.55, .65]);
        // Faixas envolventes, como a barra inferior do peitoral aprovado.
        for (const z of [-1, 1]) {
            box(piece, 'hem-front-back', mRim, [3.96, .18, .08], [side * .04, -8.12, z * 2.29]);
            box(piece, 'lower-reflection', mLight, [.38, .62, .06], [-side * .58, -6.25, z * 2.29]);
            box(piece, 'lower-dark-pixel', mShade, [.35, .25, .06], [side * 1.2, -7.65, z * 2.29]);
        }
        box(piece, 'hem-outer', mRim, [.08, .18, 4.6], [side * 2.06, -8.12, 0]);
    }
    function setVisible(value) {
        groups.forEach(g => { g.visible = !!value; });
        for (const { garment, original } of covered) garment.visible = value ? false : original;
    }
    setVisible(true);
    return { setVisible, groups };
}

/**
 * Botas. Quatro opções de detalhe (option 0..3); cada bota acompanha o
 * pivô da sua perna e encobre o tecido da bota.
 */
export function buildBoots(THREE, model, unit, palette, { name, option = 0 } = {}) {
    const mCopper = matOf(THREE, palette, 2);
    const mShade = matOf(THREE, palette, 1);
    const mDark = matOf(THREE, palette, 0);
    const mLight = matOf(THREE, palette, 3);
    const mBright = matOf(THREE, palette, 4);
    const groups = [], originals = [];
    function box(parent, boxName, mat, size, pos) {
        addBox(parent, THREE, unit, boxName, mat, size, pos);
    }
    for (const [leg, side] of [[model.leftLeg, -1], [model.rightLeg, 1]]) {
        const group = new THREE.Group();
        group.name = name;
        leg.add(group);
        groups.push(group);
        for (const garmentName of ['boot-preview', 'boot']) {
            const o = leg.getObjectByName(garmentName);
            if (o) originals.push({ o, visible: o.visible });
        }
        // Volume fechado, com fresta entre as faces internas e sola na mesma altura.
        box(group, 'shaft', mCopper, [3.94, 3.55, 4.45], [0, -10.18, 0]);
        // A ponteira começa exatamente na frente do cano: não sobrepõe as faces laterais.
        box(group, 'toe', mCopper, [3.94, 1.46, .70], [0, -11.12, 2.575]);
        // A sola envolve o cano e a ponteira sem faces coincidentes na borda inferior.
        box(group, 'sole', mDark, [4.04, .22, 5.23], [0, -11.91, .34]);
        // Luzes em pequenos blocos e faixa superior em volta do cano.
        for (const z of [-1, 1]) {
            box(group, 'upper-rim', option === 1 ? mDark : mShade, [3.94, .22, .08], [0, -8.45, z * 2.27]);
            box(group, 'front-reflection', mLight, [.65, .60, .07], [side * .86, -9.4, z * 2.27]);
            box(group, 'front-glint', mBright, [.25, .24, .05], [side * .86, -9.28, z * 2.33]);
        }
        box(group, 'side-rim', option === 1 ? mDark : mShade, [.08, .22, 4.5], [side * 2.01, -8.45, 0]);
        if (option === 0) {
            // A: pequena faixa clara nas ponteiras e superfícies limpas.
            box(group, 'toe-light', mLight, [2.6, .28, .07], [0, -10.82, 2.94]);
            box(group, 'outer-light', mLight, [.06, .55, .6], [side * 2.02, -9.45, .6]);
        } else if (option === 1) {
            // B: aro escuro conectado nas quatro faces e reflexo da ponteira.
            for (const z of [-1, 1]) box(group, 'ankle-band', mShade, [3.94, .3, .08], [0, -10.15, z * 2.27]);
            box(group, 'ankle-outer', mShade, [.08, .3, 4.5], [side * 2.01, -10.15, 0]);
            box(group, 'toe-light', mLight, [3.0, .28, .07], [0, -10.82, 2.94]);
            box(group, 'toe-glint', mBright, [.8, .15, .05], [side * .6, -10.73, 2.99]);
        } else if (option === 2) {
            // C: cano e ponteira iluminados como no ícone brilhante.
            for (const z of [-1, 1]) box(group, 'upper-bright', mLight, [3.94, .25, .08], [0, -8.72, z * 2.27]);
            box(group, 'upper-bright-outer', mLight, [.08, .25, 4.5], [side * 2.01, -8.72, 0]);
            box(group, 'toe-light', mLight, [3.30, .35, .07], [0, -10.85, 2.94]);
            box(group, 'toe-glint', mBright, [1.4, .20, .05], [side * .55, -10.78, 2.99]);
            box(group, 'outer-glint', mBright, [.05, .3, .4], [side * 2.04, -9.1, .6]);
        } else {
            // D: barra inferior escura e blocos de luz mais discretos.
            for (const z of [-1, 1]) box(group, 'lower-rim', mShade, [3.94, .32, .08], [0, -11.55, z * 2.27]);
            box(group, 'lower-outer', mShade, [.08, .32, 4.5], [side * 2.01, -11.55, 0]);
            box(group, 'toe-dark', mShade, [3.94, .25, .07], [0, -11.55, 2.94]);
            box(group, 'toe-light', mLight, [2.2, .22, .07], [0, -10.84, 2.94]);
        }
    }
    function setVisible(v) {
        groups.forEach(g => { g.visible = !!v; });
        for (const { o, visible } of originals) o.visible = v ? false : visible;
    }
    setVisible(true);
    return { groups, setVisible };
}

/**
 * Detalhes adicionais por material (geometria própria de cada minério).
 * `variant` seleciona o conjunto: 'iron', 'gold' ou 'diamond'.
 */
export function addArmorDetails(THREE, unit, { helmet, chest, leggings, boots }, variant) {
    function detail(parent, name, material, size, pos) {
        const mesh = new THREE.Mesh(fabricBox(THREE, size, unit), material);
        mesh.name = name;
        mesh.position.set(...pos.map(v => v * unit));
        parent.add(mesh);
    }
    if (variant === 'iron') {
        const dark = matOf(THREE, ARMOR_PALETTES.iron, 1);
        const mid = matOf(THREE, ARMOR_PALETTES.iron, 3);
        // Capacete B: os mesmos detalhes da comparação aprovada.
        detail(helmet.helmet, 'b-brow-rim', mid, [5.7, .25, .07], [0, 6.83, 4.46]);
        for (const side of [-1, 1]) {
            detail(helmet.helmet, 'b-face-rim', mid, [.27, 4.0, .07], [side * 3.2, 4.35, 4.46]);
            detail(helmet.helmet, 'b-bottom-edge', mid, [.07, .24, 7.0], [side * 4.4, 2.78, 0]);
        }
        // Peitoral B, com gola aberta e ombreiras fixas no tronco.
        const torso = chest.root.getObjectByName('chest-torso-pivot');
        for (const side of [-1, 1]) {
            for (const face of [-1, 1]) detail(torso, 'b-vertical', mid, [.32, 8.8, .06], [side * 3.7, 4.2, face * 2.98]);
            detail(torso, 'b-side', mid, [.06, .36, 5.0], [side * 4.46, -.95, 0]);
        }
        for (const face of [-1, 1]) detail(torso, 'b-bottom', mid, [8.3, .36, .06], [0, -.95, face * 2.98]);
        [chest.root.getObjectByName('chest-left-pivot'), chest.root.getObjectByName('chest-right-pivot')].forEach((shoulder, i) => {
            const side = i === 0 ? -1 : 1;
            for (const face of [-1, 1]) detail(shoulder, 'b-shoulder-band', mid, [3.75, .32, .06], [side * .315, -4.55, face * 2.64]);
            detail(shoulder, 'b-shoulder-side', mid, [.06, .32, 4.8], [side * 2.41, -4.55, 0]);
        });
        // Calça B: barras discretas sem fechar o vão entre as pernas.
        leggings.groups.forEach((leg, i) => {
            const side = i === 0 ? -1 : 1;
            for (const face of [-1, 1]) {
                detail(leg, 'b-outer-edge', dark, [.24, 5.5, .06], [side * 1.58, -4.75, face * 2.48]);
                detail(leg, 'b-hem', mid, [3.65, .25, .06], [side * .04, -7.82, face * 2.48]);
            }
            detail(leg, 'b-side-hem', mid, [.06, .25, 4.2], [side * 2.23, -7.82, 0]);
        });
        // Botas B, usando a base com a correção da linha inferior aprovada.
        boots.groups.forEach((boot, i) => {
            const side = i === 0 ? -1 : 1;
            for (const z of [-1, 1]) detail(boot, 'b-upright', dark, [.23, 1.45, .06], [side * 1.55, -9.55, z * 2.40]);
            detail(boot, 'b-bottom-back', dark, [3.6, .20, .06], [0, -11.48, -2.38]);
            detail(boot, 'b-bottom-front', dark, [3.6, .20, .06], [0, -11.48, 3.04]);
            detail(boot, 'b-bottom-side', dark, [.06, .20, 4.2], [side * 2.16, -11.48, 0]);
        });
        return;
    }
    if (variant === 'gold') {
        const mid = matOf(THREE, ARMOR_PALETTES.gold, 3);
        const bright = pixelFabric(THREE, [255, 218, 86]);
        const dark = matOf(THREE, ARMOR_PALETTES.gold, 1);
        function box(parent, name, material, size, pos) {
            detail(parent, name, material, size, pos);
        }
        // Capacete D escolhido.
        box(helmet.helmet, 'd-top', bright, [7.5, .18, 7.5], [0, 9.17, 0]);
        for (const side of [-1, 1]) {
            box(helmet.helmet, 'd-side', mid, [.07, 4.0, .42], [side * 4.39, 4.65, -1.1]);
            box(helmet.helmet, 'd-front', bright, [.38, 2.7, .07], [side * 3.85, 4.55, 4.46]);
        }
        // Peitoral B detalhado aprovado.
        const torso = chest.root.getObjectByName('chest-torso-pivot');
        const shoulders = [chest.root.getObjectByName('chest-left-pivot'), chest.root.getObjectByName('chest-right-pivot')];
        for (const side of [-1, 1]) {
            for (const face of [-1, 1]) box(torso, 'b-vertical', mid, [.32, 8.8, .06], [side * 3.7, 4.2, face * 2.98]);
            box(torso, 'b-side-bottom', mid, [.06, .36, 5], [side * 4.46, -.95, 0]);
        }
        for (const face of [-1, 1]) box(torso, 'b-bottom', mid, [8.3, .36, .06], [0, -.95, face * 2.98]);
        shoulders.forEach((shoulder, i) => {
            const side = i === 0 ? -1 : 1;
            for (const face of [-1, 1]) box(shoulder, 'b-cuff', mid, [3.75, .32, .06], [side * .315, -4.55, face * 2.64]);
            box(shoulder, 'b-cuff-side', mid, [.06, .32, 4.8], [side * 2.41, -4.55, 0]);
        });
        for (const face of [-1, 1]) {
            for (const side of [-1, 1]) {
                box(torso, 'refined-brow-light', bright, [1.15, .25, .06], [side * 2.55, 8.15, face * 3.06]);
                box(torso, 'refined-vertical-light', mid, [.24, 4.5, .06], [side * 2.82, 4.6, face * 3.06]);
                box(torso, 'refined-lower-step', bright, [.9, .22, .06], [side * 2.35, 1.45, face * 3.06]);
            }
            box(torso, 'refined-lower-line', dark, [7.45, .20, .06], [0, -.50, face * 3.06]);
        }
        for (const side of [-1, 1]) {
            box(torso, 'refined-side-vertical', mid, [.06, 5.0, .35], [side * 4.53, 4.5, -.8]);
            box(torso, 'refined-side-light', bright, [.06, .24, 2.7], [side * 4.53, 7.55, 0]);
            box(torso, 'refined-side-bottom', dark, [.06, .20, 4.8], [side * 4.53, -.5, 0]);
        }
        shoulders.forEach((shoulder, i) => {
            const side = i === 0 ? -1 : 1;
            for (const face of [-1, 1]) {
                box(shoulder, 'refined-shoulder-light', bright, [1.55, .25, .06], [side * .45, -1.85, face * 2.72]);
                box(shoulder, 'refined-shoulder-edge', dark, [.20, 2.5, .06], [side * 1.7, -3.05, face * 2.72]);
            }
            box(shoulder, 'refined-shoulder-side', mid, [.06, .25, 3.2], [side * 2.49, -1.85, 0]);
        });
        // Calça A detalhada, com relevos integrados às placas.
        leggings.groups.forEach((leg, i) => {
            const side = i === 0 ? -1 : 1;
            for (const face of [-1, 1]) {
                box(leg, 'a-upper-band', bright, [3.65, .24, .13], [side * .04, -1.65, face * 2.305]);
                box(leg, 'refined-outer-line', dark, [.20, 5.3, .20], [side * 1.57, -4.75, face * 2.34]);
                box(leg, 'refined-upper-step', mid, [1.2, .25, .20], [side * .45, -2.12, face * 2.34]);
                box(leg, 'refined-lower-light', bright, [.34, .75, .20], [-side * .55, -6.25, face * 2.34]);
                box(leg, 'refined-hem-light', mid, [3.55, .21, .20], [side * .04, -7.8, face * 2.34]);
            }
            box(leg, 'a-side-band', bright, [.10, .24, 4.2], [side * 2.06, -1.65, 0]);
            box(leg, 'refined-side-vertical', mid, [.14, 4.7, .32], [side * 2.08, -4.65, -.9]);
            box(leg, 'refined-side-upper', mid, [.14, .22, 2.7], [side * 2.08, -2.1, 0]);
            box(leg, 'refined-side-hem', mid, [.14, .21, 4.1], [side * 2.08, -7.8, 0]);
        });
        // Botas C escolhidas.
        boots.groups.forEach((boot, i) => {
            const side = i === 0 ? -1 : 1;
            box(boot, 'c-side-panel', mid, [.06, 1.25, 2.5], [side * 2.16, -9.75, 0]);
            for (const face of [-1, 1]) box(boot, 'c-edge', mid, [.25, 1.25, .06], [side * 1.55, -9.75, face * 2.42]);
        });
        return;
    }
    if (variant === 'diamond') {
        const dark = matOf(THREE, ARMOR_PALETTES.diamond, 1);
        const mid = matOf(THREE, ARMOR_PALETTES.diamond, 3);
        const bright = pixelFabric(THREE, [190, 246, 250]);
        function box(parent, name, material, size, pos) {
            detail(parent, name, material, size, pos);
        }
        // Modelos D, A facetado, A detalhado e C detalhado do conjunto de diamante.
        {
            const addHelmet = (name, material, size, pos) => box(helmet.helmet, name, material, size, pos);
            // Base D idêntica à prévia escolhida.
            addHelmet('d-top', bright, [7.5, .18, 7.5], [0, 9.14, 0]);
            for (const side of [-1, 1]) {
                addHelmet('d-side', mid, [.16, 4.0, .42], [side * 4.40, 4.65, -1.1]);
                addHelmet('d-front', bright, [.38, 2.7, .16], [side * 3.85, 4.55, 4.40]);
            }
            {
                // Relevos ligados ao metal, com profundidade diferente dos detalhes existentes.
                addHelmet('refined-front-top', mid, [3.7, .18, .20], [0, 7.95, 4.42]);
                addHelmet('refined-back-band', mid, [7.2, .22, .20], [0, 7.05, -4.42]);
                for (const side of [-1, 1]) {
                    addHelmet('refined-side-lower', dark, [.20, .20, 6.4], [side * 4.42, 2.92, 0]);
                    addHelmet('refined-side-glint', bright, [.20, .28, 1.65], [side * 4.42, 6.4, 1.55]);
                    addHelmet('refined-back-edge', dark, [.32, 3.6, .20], [side * 3.35, 4.7, -4.42]);
                    addHelmet('refined-front-glint', mid, [.26, .9, .20], [side * 3.35, 5.15, 4.42]);
                }
                addHelmet('refined-top-glint', mid, [2.6, .08, 1.4], [0, 9.25, 1.1]);
            }
        }
        {
            const torso = chest.root.getObjectByName('chest-torso-pivot');
            const shoulders = [chest.root.getObjectByName('chest-left-pivot'), chest.root.getObjectByName('chest-right-pivot')];
            // Base A como na opção escolhida: faixa sobre a placa e ombreiras fixas.
            for (const face of [-1, 1]) box(torso, 'a-band', bright, [8.3, .42, .20], [0, 6.65, face * 2.90]);
            for (const side of [-1, 1]) box(torso, 'a-side', bright, [.16, .42, 5], [side * 4.43, 6.65, 0]);
            shoulders.forEach((shoulder, i) => {
                const side = i === 0 ? -1 : 1;
                for (const face of [-1, 1]) box(shoulder, 'a-shoulder-band', bright, [3.75, .36, .16], [side * .315, -2.35, face * 2.56]);
                box(shoulder, 'a-shoulder-side', bright, [.16, .36, 4.8], [side * 2.34, -2.35, 0]);
            });
            {
                // Relevos entram ligeiramente na placa, sem ocultar a abertura da gola.
                for (const face of [-1, 1]) {
                    for (const side of [-1, 1]) {
                        box(torso, 'refined-upper-glint', mid, [1.05, .24, .22], [side * 2.55, 8.35, face * 2.91]);
                        box(torso, 'refined-edge', dark, [.26, 4.1, .22], [side * 3.3, 3.7, face * 2.91]);
                        box(torso, 'refined-lower-glint', mid, [.85, .26, .22], [side * 2.3, 1.05, face * 2.91]);
                    }
                    box(torso, 'refined-bottom', mid, [7.5, .23, .22], [0, -.70, face * 2.91]);
                }
                for (const side of [-1, 1]) {
                    box(torso, 'refined-side-edge', mid, [.20, 4.6, .30], [side * 4.45, 3.6, -.8]);
                    box(torso, 'refined-side-light', mid, [.20, .24, 2.7], [side * 4.45, 8.05, 0]);
                    box(torso, 'refined-side-bottom', mid, [.20, .23, 4.8], [side * 4.45, -.70, 0]);
                }
                shoulders.forEach((shoulder, i) => {
                    const side = i === 0 ? -1 : 1;
                    for (const face of [-1, 1]) {
                        box(shoulder, 'refined-shoulder-glint', mid, [1.4, .23, .22], [side * .4, -1.35, face * 2.57]);
                        box(shoulder, 'refined-shoulder-edge', dark, [.20, 1.3, .22], [side * 1.55, -3.55, face * 2.57]);
                    }
                    box(shoulder, 'refined-shoulder-side', mid, [.20, .23, 3.0], [side * 2.36, -1.35, 0]);
                });
            }
            {
                // Uma segunda camada de facetas, como relevo ligado à peça, destaca
                // o diamante sem fechar a gola ou separar as ombreiras do tronco.
                for (const face of [-1, 1]) {
                    box(torso, 'elite-center-upper', bright, [2.4, .30, .30], [0, 5.8, face * 2.96]);
                    box(torso, 'elite-center-mid', mid, [1.6, .30, .30], [0, 5.49, face * 2.96]);
                    box(torso, 'elite-center-lower', bright, [.8, .30, .30], [0, 5.18, face * 2.96]);
                    for (const side of [-1, 1]) {
                        box(torso, 'elite-shoulder-facing', bright, [.9, .24, .30], [side * 3.35, 9.35, face * 2.96]);
                        box(torso, 'elite-lower-facing', bright, [1.05, .24, .30], [side * 2.2, .35, face * 2.96]);
                    }
                }
                for (const side of [-1, 1]) {
                    box(torso, 'elite-side-upper', bright, [.30, .26, 3.8], [side * 4.48, 7.32, 0]);
                    box(torso, 'elite-side-facet', dark, [.30, 2.0, 1.1], [side * 4.48, 4.3, 1.0]);
                    box(torso, 'elite-side-lower', bright, [.30, .24, 3.8], [side * 4.48, .35, 0]);
                }
                shoulders.forEach((shoulder, i) => {
                    const side = i === 0 ? -1 : 1;
                    for (const face of [-1, 1]) {
                        box(shoulder, 'elite-shoulder-facet', mid, [2.0, .24, .30], [side * .30, -3.05, face * 2.60]);
                        box(shoulder, 'elite-shoulder-glint', bright, [.8, .23, .30], [side * .35, -.78, face * 2.60]);
                    }
                    box(shoulder, 'elite-shoulder-side', bright, [.30, .24, 3.4], [side * 2.39, -3.05, 0]);
                });
            }
        }
        leggings.groups.forEach((leg, i) => {
            const side = i === 0 ? -1 : 1;
            for (const face of [-1, 1]) box(leg, 'a-upper-band', bright, [3.65, .24, .20], [side * .04, -1.65, face * 2.34]);
            box(leg, 'a-side-band', bright, [.14, .24, 4.2], [side * 2.08, -1.65, 0]);
            {
                // Relevos entram na placa e acompanham sua perna, sem peças soltas.
                for (const face of [-1, 1]) {
                    box(leg, 'refined-outer-edge', dark, [.23, 4.5, .23], [side * 1.55, -4.75, face * 2.365]);
                    box(leg, 'refined-upper-facet', bright, [1.25, .23, .23], [side * .28, -2.15, face * 2.365]);
                    box(leg, 'refined-lower-facet', mid, [.75, .23, .23], [-side * .10, -2.44, face * 2.365]);
                    box(leg, 'refined-lower-glint', bright, [.34, .7, .23], [-side * .55, -6.15, face * 2.365]);
                    box(leg, 'refined-hem', mid, [3.55, .23, .23], [side * .04, -7.8, face * 2.365]);
                }
                box(leg, 'refined-side-line', mid, [.18, 4.2, .32], [side * 2.10, -4.6, -.9]);
                box(leg, 'refined-side-upper', bright, [.18, .24, 2.7], [side * 2.10, -2.1, 0]);
                box(leg, 'refined-side-lower', mid, [.18, .23, 4.0], [side * 2.10, -7.8, 0]);
            }
        });
        boots.groups.forEach((boot, i) => {
            const side = i === 0 ? -1 : 1;
            // Base C escolhida, com painel lateral e contornos ligados ao cano.
            box(boot, 'c-side-panel', mid, [.14, 1.25, 2.5], [side * 2.035, -9.75, 0]);
            for (const face of [-1, 1]) box(boot, 'c-edge', mid, [.25, 1.25, .16], [side * 1.55, -9.75, face * 2.30]);
            {
                // Facetas e linhas são relevos que entram no cano e na ponteira.
                for (const face of [-1, 1]) {
                    box(boot, 'refined-cuff-glint', bright, [1.5, .20, .20], [side * .15, -9.15, face * 2.32]);
                    box(boot, 'refined-shaft-edge', dark, [.22, .7, .20], [-side * 1.42, -9.95, face * 2.32]);
                    box(boot, 'refined-lower-band', mid, [3.25, .18, .16], [0, -11.30, face === 1 ? 3.00 : -2.30]);
                    box(boot, 'refined-toe-glint', bright, [1.1, .18, .16], [side * .45, -10.57, face === 1 ? 3.00 : -2.30]);
                }
                box(boot, 'refined-side-upper', bright, [.23, .20, 2.8], [side * 2.08, -9.10, 0]);
                box(boot, 'refined-side-facet', dark, [.23, .70, .35], [side * 2.08, -10.0, -.75]);
                box(boot, 'refined-side-lower', mid, [.23, .18, 3.8], [side * 2.08, -11.30, 0]);
            }
        });
        return;
    }
}
