import test from 'node:test';
import assert from 'node:assert/strict';
import * as craftModule from '../src/player/crafting-camera.js';
import {
    buildCraftingGridChange,
    craftingGridChanged,
    craftingTableFocus,
    snapshotCraftingGrid,
} from '../src/player/crafting-camera.js';

function approx(actual, expected, eps = 1e-6) {
    assert.ok(Math.abs(actual - expected) <= eps, `esperado ${expected}, recebeu ${actual}`);
}

/** O nome está no bloco `export { ... }` do fim do módulo? */
function exportBlockHas(source, name) {
    const block = source.slice(source.lastIndexOf('export {'));
    return new RegExp(`\\b${name}\\b`).test(block);
}

test('o módulo da bancada guarda só utilitários puros (sem controlador de câmera)', () => {
    assert.deepEqual(
        Object.keys(craftModule).sort(),
        ['buildCraftingGridChange', 'craftingGridChanged', 'craftingTableFocus', 'snapshotCraftingGrid'],
        'a câmera sobre o ombro foi removida: nada de controlador/pose/interpolação no módulo',
    );
});

test('foco da bancada é o centro do tampo 3x3', () => {
    const focus = craftingTableFocus(10, 5, -3);
    assert.deepEqual(focus, { x: 10.5, y: 6.0, z: -2.5 });
});

test('detecta mudança na grade 3x3 ao inserir, remover e mover item', () => {
    const empty = snapshotCraftingGrid(Array(9).fill(null), 3);
    const withPlank = snapshotCraftingGrid([
        { id: 5, count: 1 }, null, null,
        null, null, null,
        null, null, null,
    ], 3);
    const moved = snapshotCraftingGrid([
        null, { id: 5, count: 1 }, null,
        null, null, null,
        null, null, null,
    ], 3);

    assert.equal(craftingGridChanged(empty, empty), false);
    assert.equal(craftingGridChanged(empty, withPlank), true);

    const place = buildCraftingGridChange(empty, withPlank, { craftResult: null });
    assert.equal(place.action, 'fill');
    assert.equal(place.toSlot, 0);
    assert.equal(place.itemId, 5);
    assert.equal(place.count, 1);
    assert.equal(place.slots[0].id, 5);

    const remove = buildCraftingGridChange(withPlank, empty, { craftResult: null });
    assert.equal(remove.action, 'empty');
    assert.equal(remove.fromSlot, 0);
    assert.equal(remove.itemId, 5);

    const move = buildCraftingGridChange(withPlank, moved, { craftResult: null });
    assert.equal(move.action, 'move');
    assert.equal(move.toSlot, 1);
    assert.equal(move.fromSlot, 0);
    assert.equal(move.slots[1].id, 5);
    assert.equal(move.slots[0], null);

    // Consumo de múltiplos slots (craft) também é detectado.
    const beforeCraft = snapshotCraftingGrid([
        { id: 1, count: 1 }, { id: 1, count: 1 }, null,
        { id: 1, count: 1 }, { id: 1, count: 1 }, null,
        null, null, null,
    ], 3);
    const afterCraft = snapshotCraftingGrid(Array(9).fill(null), 3);
    const craft = buildCraftingGridChange(beforeCraft, afterCraft, { craftResult: { id: 50, count: 1 } });
    assert.equal(craft.action, 'craft');
    assert.deepEqual(craft.result, { id: 50, count: 1, damage: 0 });
});

test('contrato de integração: bancada abre e fecha sem mover a câmera em 1ª pessoa', async () => {
    const fs = await import('node:fs');
    const game = fs.readFileSync(new URL('../src/core/game.js', import.meta.url), 'utf8');
    const hud = fs.readFileSync(new URL('../src/core/game-hud-input.js', import.meta.url), 'utf8');
    const stateSrc = fs.readFileSync(new URL('../src/core/game-state.js', import.meta.url), 'utf8');
    const sessionSrc = fs.readFileSync(new URL('../src/core/game-world-session.js', import.meta.url), 'utf8');
    const camSrc = fs.readFileSync(new URL('../src/player/crafting-camera.js', import.meta.url), 'utf8');

    // HUD: só os utilitários puros da grade; nenhum controlador/pose de câmera.
    assert.match(hud, /import \{ snapshotCraftingGrid, craftingGridChanged, buildCraftingGridChange \} from '\.\.\/player\/crafting-camera\.js';/);
    assert.doesNotMatch(hud, /createCraftingCameraController|computeCraftingCameraTarget|createPose/,
        'não pode existir controlador de transição de câmera no HUD');
    assert.doesNotMatch(hud, /craftingCamera|Bancada cam|cancelCraftingTableCamera|closeCraftingTableCamera|openCraftingTableCamera/);

    // Abrir: valida coords do bloco, guarda a estação e liga as classes do painel compacto.
    assert.match(hud, /function craftingTableStationFrom\(stationData\)/);
    assert.match(hud, /value: currentHit, name: 'currentHit'/);
    assert.match(hud, /value: station, name: 'station'/);
    assert.match(hud, /world\?\.getBlock\(value\.x, value\.y, value\.z\) === ID\.CRAFTING_TABLE/);
    const openPanel = hud.match(/function openCraftingTablePanel\(stationData\) \{[\s\S]*?\n\}/);
    assert.ok(openPanel, 'openCraftingTablePanel deve existir');
    assert.match(openPanel[0], /craftingTableOpen = true;/);
    assert.match(openPanel[0], /craftingTableStation = tableStation;/);
    assert.match(openPanel[0], /lastCraftGridSnapshot = snapshotCraftingGrid\(craftInv\.slots, craftN\);/);
    assert.match(openPanel[0], /document\.body\.classList\.add\('crafting-table-compact-mode'\)/);
    assert.match(openPanel[0], /document\.body\.classList\.add\('crafting-table-open'\)/);
    assert.match(openPanel[0], /focusCraftingTableLook\(tableStation\);/,
        'abrir a bancada enquadra o olhar no tampo (tween suave)');
    assert.doesNotMatch(openPanel[0], /camera\.(position|rotation|quaternion)|applyLook\(|look\.(yaw|pitch)\s*=/,
        'abrir a bancada não pode mexer na câmera nem atribuir o olhar direto');

    // Fechar: limpa estado e classes na hora e devolve o olhar de origem.
    const closePanel = hud.match(/function closeCraftingTablePanel\(\) \{[\s\S]*?\n\}/);
    assert.ok(closePanel, 'closeCraftingTablePanel deve existir');
    assert.match(closePanel[0], /craftingTableOpen = false;/);
    assert.match(closePanel[0], /craftingTableStation = null;/);
    assert.match(closePanel[0], /document\.body\.classList\.remove\('crafting-table-open'\)/);
    assert.match(closePanel[0], /document\.body\.classList\.remove\('crafting-table-compact-mode'\)/);
    assert.match(closePanel[0], /restoreCraftingTableLook\(\);/,
        'fechar a bancada devolve o olhar de onde o jogador abriu');
    assert.doesNotMatch(closePanel[0], /camera\.(position|rotation|quaternion)|applyLook\(|look\.(yaw|pitch)\s*=/,
        'fechar a bancada não pode mexer na câmera nem atribuir o olhar direto');

    // Enquadramento do olhar: mira o centro do tampo, impõe a inclinação mínima
    // para baixo (~27,5°) e respeita MAX_PITCH, sem tocar em camera.position.
    assert.match(hud, /const CRAFTING_LOOK_DURATION = 0\.15;/);
    assert.match(hud, /const CRAFTING_LOOK_MIN_DOWN = 0\.48;/);
    const lookTarget = hud.match(/function craftingLookTargetFor\(table\) \{[\s\S]*?\n\}/);
    assert.ok(lookTarget, 'craftingLookTargetFor deve existir');
    assert.match(lookTarget[0], /table\.x \+ 0\.5 - player\.pos\.x/);
    assert.match(lookTarget[0], /table\.y \+ 1\.0 - \(player\.pos\.y \+ player\.eye\)/);
    assert.match(lookTarget[0], /table\.z \+ 0\.5 - player\.pos\.z/);
    assert.match(lookTarget[0], /Math\.atan2\(-dx, -dz\)/, 'yaw segue a convenção do Three (frente -sin/-cos)');
    assert.match(lookTarget[0], /Math\.max\(-MAX_PITCH, Math\.min\(-CRAFTING_LOOK_MIN_DOWN, aim\)\)/);
    const lookUpdate = hud.match(/function updateCraftingTableLook\(dt\) \{[\s\S]*?\n\}/);
    assert.ok(lookUpdate, 'updateCraftingTableLook deve existir');
    assert.match(lookUpdate[0], /look\.yaw = /, 'o tween gira o olhar (yaw)');
    assert.match(lookUpdate[0], /look\.pitch = /, 'o tween gira o olhar (pitch)');
    assert.match(lookUpdate[0], /applyLook\(\);/);
    const lookBlock = hud.slice(hud.indexOf('let savedCraftingLook'), hud.indexOf('function isCraftingTableOpen'));
    assert.ok(lookBlock.includes('updateCraftingTableLook'), 'bloco do enquadramento isolado');
    const lookCode = lookBlock
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/^\s*\/\/[^\n]*$/gm, '');
    assert.doesNotMatch(lookCode, /camera\.(position|rotation|quaternion)/,
        'o enquadramento da bancada nunca toca na câmera (só em look + applyLook)');
    assert.doesNotMatch(openPanel[0] + closePanel[0], /camera\.(position|rotation|quaternion)/,
        'abrir/fechar a bancada não toca na câmera');
    assert.ok(exportBlockHas(hud, 'updateCraftingTableLook'), 'o laço principal importa o passo do tween');

    // openInventory / closeInventory usam o painel, não a câmera.
    assert.match(hud, /if \(st && st\.type === 'crafting'\) \{(?:\s*\/\/[^\n]*)*\s*if \(!openCraftingTablePanel\(st\)\) closeCraftingTablePanel\(\);/);
    assert.match(hud, /function openInventory\(st = null, \{ focusFirst = false \} = \{\}\) \{\s*if \(!playing\(\) \|\| inventoryOpen\) return;\s*resetInputFlags\(\);/,
        'openInventory não cancela mais câmera de bancada pendente');
    assert.match(hud, /const wasCraftingTable = craftingTableOpen;/);
    assert.doesNotMatch(hud, /isCraftingViewActive|crafting-table-open[\s\S]{0,400}finishCraftingClose/);

    // Gancho da grade preservado para a etapa futura de itens 3D sobre a mesa.
    const exportBlock = hud.slice(hud.lastIndexOf('export {'));
    for (const name of ['isCraftingTableOpen', 'getCraftingTableStation', 'setCraftingGridChangeHandler', 'updateCraftingTableLook']) {
        assert.ok(exportBlock.includes(name), `${name} continua exportado pelo HUD`);
    }
    for (const gone of ['getCraftingCamera', 'openCraftingTableCamera', 'closeCraftingTableCamera', 'cancelCraftingTableCamera']) {
        assert.ok(!exportBlock.includes(gone), `${gone} foi removido do HUD`);
    }

    // Fechamento da bancada no desktop: pede lock no gesto e não abre pausa se o navegador recusar.
    assert.match(hud, /if \(shouldRelock\) requestLock\(\)\.catch\(\(\) => \{\}\);/);
    assert.match(hud, /setPauseMenuShown\(false\);/);
    assert.match(hud, /syncPauseMenu\(\{ locked: true \}\);/);
    assert.doesNotMatch(hud, /finishCraftingClose|arriveHome|realCameraPose/);

    // game.js: nenhuma atualização/aplicação de pose de câmera de bancada, nem override de corpo/3ª pessoa.
    assert.doesNotMatch(game, /craftingCam|applyCraftingCamPose|craftingViewActive|realCameraPose/);
    assert.doesNotMatch(game, /craftingCamera:\s*\(\)\s*=>/);
    assert.match(game, /import \{ isCraftingTableOpen \} from '\.\/game-hud-input\.js';/);
    // A 3ª pessoa volta a depender só de updateThirdPerson(), sem ramo da bancada.
    const thirdMatch = game.match(/const thirdViewActive = updateThirdPerson\(\);[\s\S]*?updatePlayerVoxelLight\(dt, firstPersonBodyView\);/);
    assert.ok(thirdMatch, 'bloco de visão de 1ª/3ª pessoa deve existir');
    assert.doesNotMatch(thirdMatch[0], /crafting/i, 'bancada não altera visibilidade do corpo nem a 3ª pessoa');
    assert.match(game, /const thirdViewActive = updateThirdPerson\(\);/);
    // Com a bancada aberta os dois braços em 1ª pessoa continuam visíveis (só
    // o item segurado sai para não cobrir o slot 8); durante a animação do braço
    // articulado pela esquerda, o braço esquerdo de `handScene` cede vez.
    assert.match(game, /if \(!pauseMenuShown && !sleep\.active && !thirdViewActive\) \{[\s\S]*?if \(hideHeldForTable\) heldAnchor\.visible = false;[\s\S]*?if \(hideLeftForArm\) firstPersonArms\.left\.visible = false;[\s\S]*?renderer\.render\(handScene, handCamera\);/);

    // O laço principal roda o tween do olhar todo quadro, antes do display 3D.
    assert.match(game, /updateCraftingTableLook\(dt\);\s*\/\/[^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*updateCraftingTableItems\(dt\);/,
        'animate() avança o enquadramento do olhar e os itens 3D do tampo');
    assert.match(game, /import \{[^}]*updateCraftingTableLook[^}]*\} from '\.\/game-hud-input\.js';/);

    // Init com a bancada já aberta: estação e grade entram na hora, sem pop-in.
    const initItems = game.match(/function initCraftingTableItems\(\) \{[\s\S]*?\n\}/);
    assert.ok(initItems, 'initCraftingTableItems deve existir');
    assert.match(initItems[0], /if \(isCraftingTableOpen\(\) && inventoryOpen\) \{/);
    assert.match(initItems[0], /setCraftingTableItemsStation\(activeStation\);/);
    assert.match(initItems[0], /craftingTableItems\.syncSlots\(craftInv\.slots, \{ animate: false \}\);/);

    // Mundo ambiente continua com a bancada aberta (craftingAmbient) e a física fica em worldRunning.
    assert.match(game, /const inventoryWorldActive = Boolean\(inventoryOpen && !pauseMenuShown && !dead\);/);
    assert.match(game, /const ambientWorldRunning = worldRunning;/);
    assert.doesNotMatch(game, /craftingAmbient/);
    assert.match(game, /function handleCraftingGridChange\(change\) \{\s*const display = initCraftingTableItems\(\);/);
    assert.match(game, /function updateCraftingTableItemsUnsafe\(dt\) \{\s*const display = initCraftingTableItems\(\);/);
    assert.match(game, /function setCraftingTableItemsStation\(station\) \{[\s\S]*?previous\.x === station\.x && previous\.y === station\.y && previous\.z === station\.z\) return false;/);
    const updateItems = game.match(/function updateCraftingTableItems\(dt\) \{[\s\S]*?\n\}/)?.[0];
    assert.ok(updateItems, 'updateCraftingTableItems existe');
    assert.doesNotMatch(updateItems, /\.setStation\(/, 'a estação só muda quando as coordenadas mudam');
    assert.match(game, /if \(previous && previous\.x === station\.x && previous\.y === station\.y && previous\.z === station\.z\) return false;/);
    assert.match(game, /if \(worldRunning\) \{\s*\/\/ Dormindo[\s\S]*?if \(!sleep\.active\) updatePhysics\(dt\);\s*\}/);

    // game-state.js e game-world-session.js: sem resquícios do retorno de câmera.
    assert.doesNotMatch(stateSrc, /crafting-table-open|craftingLeaving/);
    assert.doesNotMatch(sessionSrc, /getCraftingCamera|cancelCraftingTableCamera/);
    assert.doesNotMatch(camSrc, /createCraftingCameraController|computeCraftingCameraTarget|interpolatePose/);

    // openStation deve passar coords.
    const actions = fs.readFileSync(new URL('../src/core/game-block-actions.js', import.meta.url), 'utf8');
    assert.match(actions, /openInventory\(\{\s*type,\s*x:\s*hit\.x,\s*y:\s*hit\.y,\s*z:\s*hit\.z\s*\}\)/);
});

test('abrir/fechar a bancada mantém a câmera parada em 1ª pessoa e o painel compacto ativo', async () => {
    const { spawnSync } = await import('node:child_process');
    const { readFileSync, writeFileSync, mkdtempSync, rmSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { fileURLToPath } = await import('node:url');
    const path = await import('node:path');

    const ROOT = fileURLToPath(new URL('..', import.meta.url)).replace(/[\\/]$/, '');

    const STUB = `
const makeClassList = () => {
    const classes = new Set();
    return {
        add(...names) { for (const name of names) classes.add(name); },
        remove(...names) { for (const name of names) classes.delete(name); },
        toggle(name, force) {
            const next = force === undefined ? !classes.has(name) : Boolean(force);
            if (next) classes.add(name); else classes.delete(name);
            return next;
        },
        contains(name) { return classes.has(name); },
    };
};
const makeEl = (id = '') => ({
    id,
    style: { setProperty() {}, removeProperty() {}, display: '' },
    hidden: false, textContent: '', innerHTML: '', value: '',
    dataset: {},
    classList: makeClassList(),
    addEventListener() {}, removeEventListener() {},
    appendChild() {}, append() {}, replaceChildren() {},
    setAttribute() {}, getAttribute: () => null,
    querySelector: () => null, querySelectorAll: () => [],
    closest: () => null, contains: () => false,
    setSelectionRange() {}, focus() {}, blur() {},
    getBoundingClientRect: () => ({ width: 1, height: 1, left: 0, top: 0, right: 1, bottom: 1 }),
});
const elements = new Map();
const el = (id) => {
    if (!elements.has(id)) elements.set(id, makeEl(id));
    return elements.get(id);
};
const body = el('body');
globalThis.__elements = elements;
globalThis.window = {
    ACTIVE_WORLD: { seed: 1, saveKey: 'teste', online: null },
    addEventListener() {}, innerWidth: 800, innerHeight: 600, devicePixelRatio: 1,
    matchMedia: () => ({ matches: false, addEventListener() {} }),
};
globalThis.document = {
    getElementById: el, addEventListener() {}, removeEventListener() {},
    createElement: () => makeEl(''), createTextNode: () => makeEl(''),
    body, documentElement: el('html'), hidden: false, fullscreenElement: null,
    querySelector: () => null, querySelectorAll: () => [],
    exitPointerLock() {},
    pointerLockElement: null, visibilityState: 'visible',
};
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.location = { search: '', href: 'http://localhost/' };
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.requestAnimationFrame = () => 0;
globalThis.cancelAnimationFrame = () => {};
`;

    const dir = mkdtempSync(path.join(tmpdir(), 'vc-craft-panel-'));
    try {
        const core = path.join(ROOT, 'src/core');
        const rewrite = text => text
            // `./game-state.js` fica relativo: as duas cópias no diretório temporário
            // precisam compartilhar o MESMO módulo de estado.
            .replace(/from '\.\/([\w-]+\.js)'/g, (m, name) =>
                name === 'game-state.js' ? "from './game-state.js'" : `from '${core}/${name}'`)
            .replace(/^import ([^\n]*) from '\.\.\/\.\.\/([^']+)';$/gm, `import $1 from '${ROOT}/$2';`)
            .replace(/^import ([^\n]*) from '\.\.\/([^']+)';$/gm, `import $1 from '${ROOT}/src/$2';`)
            .replace(/^import ([^\n]*) from 'three';$/gm, `import $1 from '${ROOT}/vendor/three/three.module.js'`);
        for (const name of ['game-state.js', 'game-hud-input.js']) {
            const texto = rewrite(readFileSync(path.join(core, name), 'utf8'))
                .split('../../vendor/').join(ROOT + '/vendor/');
            writeFileSync(path.join(dir, name), texto);
        }

        const runner = path.join(dir, 'runner.mjs');
        writeFileSync(runner, `${STUB}
const estado = await import('./game-state.js');
const hud = await import('./game-hud-input.js');
const THREE = await import('${ROOT}/vendor/three/three.module.js');
const { ID } = await import('${ROOT}/world-catalog.js');

const camera = new THREE.PerspectiveCamera();
estado.setCamera(camera);
hud.buildInventoryUI();
const controlsStub = { isLocked: true, unlock() { this.isLocked = false; } };
estado.setControls(controlsStub);

// Mundo mínimo: o tampo da bancada é o único bloco sólido (o entorno é livre).
const table = { x: 0, y: 0, z: 0 };
estado.setWorld({
    getBlock: (x, y, z) => (x === table.x && y === table.y && z === table.z ? ID.CRAFTING_TABLE : 0),
    isSolidForPhysics: (x, y, z, type) => type === ID.CRAFTING_TABLE && x === table.x && y === table.y && z === table.z,
});

// Jogador em 1ª pessoa olhando para a bancada.
const HOME = { x: 0.5, y: 0, z: 2, eye: estado.player.eye, yaw: 0.42, pitch: -0.17 };
estado.player.pos.set(HOME.x, HOME.y, HOME.z);
estado.look.yaw = HOME.yaw;
estado.look.pitch = HOME.pitch;
camera.position.set(HOME.x, HOME.y + HOME.eye, HOME.z);
estado.applyLook();
camera.updateMatrixWorld();
const expectedQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(HOME.pitch, HOME.yaw, 0, 'YXZ'));
const currentQuat = () => new THREE.Quaternion().setFromEuler(new THREE.Euler(estado.look.pitch, estado.look.yaw, 0, 'YXZ'));
const snapshotCamera = () => ({
    pos: camera.position.toArray(),
    quatError: camera.quaternion.angleTo(expectedQuat),
    lookQuatError: camera.quaternion.angleTo(currentQuat()),
    look: { yaw: estado.look.yaw, pitch: estado.look.pitch },
});
const baseline = snapshotCamera();

// 1) Inventário comum (sem bancada): nada de classes especiais.
hud.openInventory(null);
const plainOpen = {
    inventoryOpen: estado.inventoryOpen,
    craftingOpen: hud.isCraftingTableOpen(),
    station: hud.getCraftingTableStation(),
    compactClass: document.body.classList.contains('crafting-table-compact-mode'),
    openClass: document.body.classList.contains('crafting-table-open'),
};
hud.closeInventory(false);
const plainClosed = {
    inventoryOpen: estado.inventoryOpen,
    menuDisplay: document.getElementById('menu').style.display,
};
controlsStub.isLocked = true;
estado.syncPauseMenu({ locked: true });

// 2) Bancada do mundo: painel compacto sem tocar na câmera.
const gridEvents = [];
hud.setCraftingGridChangeHandler(detail => gridEvents.push(detail));
hud.openInventory({ type: 'crafting', x: table.x, y: table.y, z: table.z });
const opened = {
    inventoryOpen: estado.inventoryOpen,
    craftingOpen: hud.isCraftingTableOpen(),
    station: hud.getCraftingTableStation(),
    compactClass: document.body.classList.contains('crafting-table-compact-mode'),
    openClass: document.body.classList.contains('crafting-table-open'),
    camera: snapshotCamera(),
    crosshairHidden: true,
};

// Gancho da grade: colocar e tirar item emite fill/empty com craftN=3.
estado.craftInv.slots[0] = { id: ID.PLANKS, count: 2 };
hud.renderInventory();
estado.craftInv.slots[0] = null;
hud.renderInventory();
hud.setCraftingGridChangeHandler(null);
const gridAfter = snapshotCamera();

// O fechamento também avisa o gancho (ação close) antes de limpar o estado.
const closeEvents = [];
hud.setCraftingGridChangeHandler(detail => closeEvents.push(detail));

// 3) Coords inválidas (bloco não é bancada): não liga o modo compacto.
hud.closeInventory(false);
controlsStub.isLocked = true;
estado.syncPauseMenu({ locked: true });
hud.openInventory({ type: 'crafting', x: 99, y: 0, z: 99 });
const invalidOpen = {
    inventoryOpen: estado.inventoryOpen,
    craftingOpen: hud.isCraftingTableOpen(),
    station: hud.getCraftingTableStation(),
    compactClass: document.body.classList.contains('crafting-table-compact-mode'),
    openClass: document.body.classList.contains('crafting-table-open'),
};
hud.closeInventory(false);
controlsStub.isLocked = true;
estado.syncPauseMenu({ locked: true });

// 4) Reabre a bancada e fecha com Esc: requestPointerLock rejeita (cooldown).
hud.openInventory({ type: 'crafting', x: table.x, y: table.y, z: table.z });
let lockRequests = 0;
document.body.requestPointerLock = () => {
    lockRequests++;
    return Promise.reject(Object.assign(new Error('cooldown do Esc'), { name: 'SecurityError' }));
};
// O menu pode ter ficado visível num frame anterior de pausa; o fechamento não pode deixá-lo aparecer.
document.getElementById('menu').style.display = 'grid';
document.body.classList.add('is-paused');
hud.closeInventory(true);
await new Promise(resolve => setTimeout(resolve, 0));
hud.setCraftingGridChangeHandler(null);
const closed = {
    inventoryOpen: estado.inventoryOpen,
    craftingOpen: hud.isCraftingTableOpen(),
    station: hud.getCraftingTableStation(),
    compactClass: document.body.classList.contains('crafting-table-compact-mode'),
    openClass: document.body.classList.contains('crafting-table-open'),
    pausedClass: document.body.classList.contains('is-paused'),
    pauseMenuShown: estado.pauseMenuShown,
    menuDisplay: document.getElementById('menu').style.display,
    camera: snapshotCamera(),
    lockRequests,
};

// 5) Bancada fechada por morte (relock=false): limpa tudo sem abrir pausa.
controlsStub.isLocked = true;
estado.syncPauseMenu({ locked: true });
hud.openInventory({ type: 'crafting', x: table.x, y: table.y, z: table.z });
hud.closeInventory(false);
const closedByDeath = {
    craftingOpen: hud.isCraftingTableOpen(),
    station: hud.getCraftingTableStation(),
    compactClass: document.body.classList.contains('crafting-table-compact-mode'),
    openClass: document.body.classList.contains('crafting-table-open'),
    camera: snapshotCamera(),
};

// 6) Enquadramento do olhar: abrir mira o tampo sem mover a câmera; fechar devolve o olhar.
controlsStub.isLocked = true;
estado.syncPauseMenu({ locked: true });
hud.openInventory({ type: 'crafting', x: table.x, y: table.y, z: table.z });
const lookJustOpen = snapshotCamera();
hud.updateCraftingTableLook(0.075); // metade do tween (~150 ms)
const lookMid = { yaw: estado.look.yaw, pitch: estado.look.pitch };
hud.updateCraftingTableLook(0.5);
const lookAimed = snapshotCamera();
hud.closeInventory(false);
controlsStub.isLocked = true;
estado.syncPauseMenu({ locked: true });
hud.updateCraftingTableLook(0.075);
const lookRestoring = { yaw: estado.look.yaw, pitch: estado.look.pitch };
hud.updateCraftingTableLook(0.5);
const lookRestored = snapshotCamera();

console.log(JSON.stringify({ planksId: ID.PLANKS, baseline, plainOpen, plainClosed, opened, gridAfter, gridEvents, closeEvents, invalidOpen, closed, closedByDeath,
    lookJustOpen, lookMid, lookAimed, lookRestoring, lookRestored }));
`);

        const run = spawnSync(process.execPath, [runner], { encoding: 'utf8', timeout: 60_000 });
        const linha = (run.stdout || '').trim().split('\n').pop();
        let r;
        try {
            r = JSON.parse(linha);
        } catch {
            assert.fail(`o harness da bancada quebrou: ${run.stderr?.slice(-1500)}`);
        }

        // 1) Inventário comum segue comportamento antigo.
        assert.equal(r.plainOpen.inventoryOpen, true);
        assert.equal(r.plainOpen.craftingOpen, false);
        assert.equal(r.plainOpen.station, null);
        assert.equal(r.plainOpen.compactClass, false);
        assert.equal(r.plainOpen.openClass, false);
        assert.equal(r.plainClosed.inventoryOpen, false);
        assert.equal(r.plainClosed.menuDisplay, 'grid', 'inventário comum sem relock mostra pausa como antes');

        // 2) Bancada aberta: estado + classes, câmera intacta.
        assert.equal(r.opened.inventoryOpen, true);
        assert.equal(r.opened.craftingOpen, true);
        assert.deepEqual(r.opened.station, { x: 0, y: 0, z: 0 });
        assert.equal(r.opened.compactClass, true, 'modo compacto ativo');
        assert.equal(r.opened.openClass, true, 'classe da bancada ativa (retícula escondida)');
        approx(r.opened.camera.pos[0], r.baseline.pos[0], 1e-6);
        approx(r.opened.camera.pos[1], r.baseline.pos[1], 1e-6);
        approx(r.opened.camera.pos[2], r.baseline.pos[2], 1e-6);
        assert.ok(r.opened.camera.quatError < 1e-6, 'abrir a bancada não gira a câmera');
        approx(r.opened.camera.look.yaw, r.baseline.look.yaw, 1e-12);
        approx(r.opened.camera.look.pitch, r.baseline.look.pitch, 1e-12);

        // Gancho da grade: abrir (open), alterar (fill/empty) e fechar (close).
        assert.equal(r.gridEvents.length, 3, 'gancho recebe abertura e as duas mudanças da grade');
        assert.equal(r.gridEvents[0].action, 'open', 'abrir a bancada avisa o display 3D do tampo');
        assert.deepEqual(r.gridEvents[0].station, { x: 0, y: 0, z: 0 });
        assert.deepEqual(r.gridEvents[0].slots, Array(9).fill(null));
        assert.deepEqual(r.gridEvents[0].changes, []);
        assert.equal(r.gridEvents[1].action, 'fill');
        assert.equal(r.gridEvents[1].toSlot, 0);
        assert.equal(r.gridEvents[1].itemId, r.planksId);
        assert.equal(r.gridEvents[1].craftN, 3);
        assert.deepEqual(r.gridEvents[1].station, { x: 0, y: 0, z: 0 });
        assert.equal(r.gridEvents[1].slots[0].id, r.planksId);
        assert.equal(r.gridEvents[1].slots[0].count, 2);
        assert.equal(r.gridEvents[1].changes.length, 1);
        assert.equal(r.gridEvents[1].changes[0].action, 'fill');
        assert.equal(r.gridEvents[2].action, 'empty');
        assert.equal(r.gridEvents[2].fromSlot, 0);
        assert.equal(r.gridEvents[2].changes[0].action, 'empty');
        assert.ok(r.gridEvents[2].slots.every(slot => slot === null), 'slots do payload refletem a grade vazia');
        approx(r.gridAfter.pos[0], r.baseline.pos[0], 1e-6);
        assert.ok(r.gridAfter.quatError < 1e-6);

        // Fechar emite close com station/slots limpos antes de zerar o estado.
        assert.ok(r.closeEvents.length >= 1, 'fechar a bancada avisa o display');
        const closeEvent = r.closeEvents[r.closeEvents.length - 1];
        assert.equal(closeEvent.action, 'close');
        assert.equal(closeEvent.station, null);
        assert.deepEqual(closeEvent.slots, Array(9).fill(null));
        assert.deepEqual(closeEvent.changes, []);

        // 3) Coordenadas que não são bancada não ativam o modo compacto.
        assert.equal(r.invalidOpen.inventoryOpen, true);
        assert.equal(r.invalidOpen.craftingOpen, false);
        assert.equal(r.invalidOpen.station, null);
        assert.equal(r.invalidOpen.compactClass, false);
        assert.equal(r.invalidOpen.openClass, false);

        // 4) Fechamento com cooldown do Esc.
        assert.equal(r.closed.inventoryOpen, false);
        assert.equal(r.closed.craftingOpen, false);
        assert.equal(r.closed.station, null);
        assert.equal(r.closed.compactClass, false, 'modo compacto sai na hora (sem leaving)');
        assert.equal(r.closed.openClass, false, 'classe da bancada sai na hora');
        assert.equal(r.closed.pausedClass, false, 'is-paused não pode sobrar');
        assert.equal(r.closed.pauseMenuShown, false, 'pause menu não aparece no cooldown do Esc');
        assert.equal(r.closed.menuDisplay, 'none', '#menu deve ficar oculto');
        assert.equal(r.closed.lockRequests, 1, 'pede lock imediato no gesto do usuário');
        approx(r.closed.camera.pos[0], r.baseline.pos[0], 1e-6);
        approx(r.closed.camera.pos[1], r.baseline.pos[1], 1e-6);
        approx(r.closed.camera.pos[2], r.baseline.pos[2], 1e-6);
        assert.ok(r.closed.camera.quatError < 1e-6, 'fechar a bancada não gira a câmera');
        approx(r.closed.camera.look.yaw, r.baseline.look.yaw, 1e-12);
        approx(r.closed.camera.look.pitch, r.baseline.look.pitch, 1e-12);

        // 5) Fechamento sem relock (morte/sono): limpa estado e classes, câmera intacta.
        assert.equal(r.closedByDeath.craftingOpen, false);
        assert.equal(r.closedByDeath.station, null);
        assert.equal(r.closedByDeath.compactClass, false);
        assert.equal(r.closedByDeath.openClass, false);
        approx(r.closedByDeath.camera.pos[0], r.baseline.pos[0], 1e-6);
        assert.ok(r.closedByDeath.camera.quatError < 1e-6);

        // 6) Enquadramento do olhar da bancada: o tampo é o alvo, a câmera fica parada.
        // Abrir só guarda o estado: o olhar só muda quando o laço principal avança o tween.
        approx(r.lookJustOpen.look.yaw, r.baseline.look.yaw, 1e-12);
        approx(r.lookJustOpen.look.pitch, r.baseline.look.pitch, 1e-12);
        approx(r.lookJustOpen.pos[0], r.baseline.pos[0], 1e-6);
        approx(r.lookJustOpen.pos[1], r.baseline.pos[1], 1e-6);
        approx(r.lookJustOpen.pos[2], r.baseline.pos[2], 1e-6);
        // Alvo: jogador em (0.5, 0, 2) olhando para o centro do tampo (0.5, 1.0, 0.5).
        // yaw = atan2(-0, 1.5) = 0; pitch bruto ~ -22.4° é forçado ao mínimo -0.48 rad.
        approx(r.lookAimed.look.yaw, 0, 1e-9, 'mira o centro do tampo no eixo Z: ');
        approx(r.lookAimed.look.pitch, -0.48, 1e-12, 'inclinação mínima para baixo: ');
        // Metade do tween fica estritamente entre o olhar de casa e o alvo
        // (em qualquer sentido, sem passar do alvo).
        const between = (mid, from, to) => Math.min(from, to) < mid && mid < Math.max(from, to);
        assert.ok(between(r.lookMid.yaw, r.baseline.look.yaw, r.lookAimed.look.yaw),
            `meio do enquadramento em transição (yaw ${r.lookMid.yaw})`);
        assert.ok(between(r.lookMid.pitch, r.baseline.look.pitch, r.lookAimed.look.pitch),
            `meio do enquadramento em transição (pitch ${r.lookMid.pitch})`);
        // A câmera visual acompanha o olhar, mas continua no mesmo ponto dos olhos.
        approx(r.lookAimed.pos[0], r.baseline.pos[0], 1e-6);
        approx(r.lookAimed.pos[1], r.baseline.pos[1], 1e-6);
        approx(r.lookAimed.pos[2], r.baseline.pos[2], 1e-6);
        assert.ok(r.lookAimed.lookQuatError < 1e-6, 'quaternion = olhar enquadrado; ' + JSON.stringify(r.lookAimed));
        // Fechar devolve suavemente o olhar de onde a bancada abriu.
        assert.ok(between(r.lookRestoring.pitch, r.lookAimed.look.pitch, r.baseline.look.pitch),
            'retorno em transição');
        approx(r.lookRestored.look.yaw, r.baseline.look.yaw, 1e-12, 'olhar restaurado (yaw): ');
        approx(r.lookRestored.look.pitch, r.baseline.look.pitch, 1e-12, 'olhar restaurado (pitch): ');
        approx(r.lookRestored.pos[0], r.baseline.pos[0], 1e-6);
        approx(r.lookRestored.pos[1], r.baseline.pos[1], 1e-6);
        approx(r.lookRestored.pos[2], r.baseline.pos[2], 1e-6);
        assert.ok(r.lookRestored.quatError < 1e-6, 'câmera de volta ao olhar de casa');
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});

test('consumir o último craft na bancada preserva o item fabricado no payload e ignora shift-click sem espaço', async () => {
    const { readFileSync } = await import('node:fs');
    const { fileURLToPath } = await import('node:url');
    const path = await import('node:path');
    const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    const hudSrc = readFileSync(path.join(ROOT, 'src/core/game-hud-input.js'), 'utf8');
    assert.match(hudSrc, /let pendingCraftResult = null;/);
    assert.match(hudSrc, /pendingCraftResult = \{ id: r\.id, count: r\.count, damage: r\.damage \|\| 0 \};/);
    assert.match(hudSrc, /craftResult: pendingCraftResult \?\? craftResult/);
    assert.match(hudSrc, /let crafted = false;[\s\S]{0,280}crafted = true;[\s\S]{0,120}if \(crafted\) \{/);
    const camSrc = readFileSync(path.join(ROOT, 'src/player/crafting-camera.js'), 'utf8');
    assert.doesNotMatch(camSrc, /A câmera da bancada não se move:/, 'comentário desatualizado removido');
});
