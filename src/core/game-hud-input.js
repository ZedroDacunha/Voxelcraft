// HUD, ENTRADA (TECLADO/MOUSE/TOQUE) E INVENTÁRIO
// Extraído de src/core/game.js na modularização do núcleo.
// Reúne o HUD DOM (corações, fome, armadura, hotbar, crosshair, mensagens/toast),
// os listeners de teclado/mouse/scroll/touch (com ?touch) e o painel F3/window.dbg
// (?debug), além do inventário, do chat e da sobrevivência.
import { damageEquippedArmor } from '../../world-armor-durability.js';
import { armorPoints, armorToughness, damageAfterArmor } from '../../world-armor-protection.js';
import { itemRenderMode } from '../../world-block-icons.js';
import { COMMAND_PREFIX, runChatCommand } from '../../world-chat-commands.js';
import { createChatCompleter, visibleSuggestions } from '../../world-chat-completion.js';
import { WORLD_CLOUD_CONFIG } from '../../world-clouds.js';
import { creativeItems, creativeStack, parseGameMode } from '../../world-creative.js';
import { damageSoundFor } from '../../world-damage-sounds.js';
import { floorDiv } from '../../world-grid.js';
import { vibrationEnabled } from '../../world-haptics.js';
import { DEFAULT_INPUT_BINDINGS, loadInputBindings } from '../../world-input-bindings.js';
import { createFrameSamples } from '../../world-performance-samples.js';
import { resolutionLabel } from '../../world-render-resolution.js';
import { CHUNK_SIZE, DEATH_DROP_TTL, MAX_BREATH, MAX_HEALTH, MAX_HUNGER, WORLD_HEIGHT } from '../../world-save-settings.js';
import { stepPitch } from '../../world-step-sounds.js';
import { advanceStarvation, deathTitle, HUNGER_WARNINGS, hungerStage } from '../../world-survival-rules.js';
import { getBreakTime } from '../../world-tool-rules.js';
import { touchMoveAllowed } from '../../world-touch-collision.js';
import { touchLookSensitivity } from '../../world-touch-controls.js';
import { touchLayoutState } from '../../world-touch-layout.js';
import { clampOffsetPx, offsetPercent, saveTouchPositions } from '../../world-touch-positions.js';
import { getWorkerCoordinator } from './worker-coordinator.js';
import { createSoundEngine } from '../audio/sound-engine.js';
import { materialHardnessFor } from '../../world-block-materials.js';
import { keyToSlotAction, nextSlotIndex, slotLabel, statusLabels } from '../inventory/inventory-a11y.js';
import { armorClick, canEquipArmor } from '../inventory/inventory-armor.js';
import { craftSlotsAlongSegment, createCraftRightDrag } from '../inventory/inventory-craft-drag.js';
import { craftGridTemplateColumns } from '../inventory/inventory-layout.js';
import { craftConsume, invCollectSame, invFillRecipe, invLeftClick, invQuickMove, invQuickMoveToCraft, invRightClick, invSwapHotbar, invTouchRightClick, stackable } from '../inventory/inventory-logic.js';
import { renderInventoryPlayer } from '../inventory/inventory-player-preview.js';
import { createInventoryPlayerRotation } from '../inventory/inventory-player-rotation.js';
import { createRecipeBook } from '../inventory/inventory-recipe-book.js';
import { createInventoryTouchGesture } from '../inventory/inventory-touch-gesture.js';
import { stackHtml, updateSlotElement } from '../inventory/inventory-view.js';
import { eatBitePitch, sampleEatAnimation } from '../player/player-eat-animation.js';
import { advanceSuffocation, getSuffocatingBlockId } from '../player/player-physics.js';
import { BLOCKS, FUEL, ID, ITEMS, matchRecipe, RECIPES, SMELT } from '../world/world-catalog.js';
import { BIOME, DAY_LENGTH, INVULN_TIME, WATER_LEVEL } from '../world/world-constants.js';
import { createSuffocationFeedback } from './game-suffocation-feedback.js';
import { applyTouchPositions, armorSlots, breath, breathTimer, cancelEating, chat, chests, clearTouchAim, craftInv, currentHit, cursorHeld, dead, eat, exhaustion, fingerAimEnabled, furnaces, gfx, haptic, haptics, health, heldFlameMesh, heldId, heldMesh, hintTouchPortrait, hunger, inventory, inventoryOpen, isCrouching, isSprinting, itemEntities, mining, pendingAppleCrumbBites, perf, player, playerLighting, playing, publishLocalContainer, readObjectLight, refreshHeldItem, requestLock, resetInputFlags, resolutionMode, respawnOrigin, saturation, saveGame, saveManager, selectedSlot, setChestOpen, showToast, showTouchCollisionStatus, spawnItemEntity, startPlay, stopSleep, syncPauseMenu, syncTouchUi, tmpDir, touchActive, touchAim, touchAimMode, touchEditing, touchImmersive, touchMode, touchPositions, touchSafeBounds, touchStandalone, updateFurnaceBars, updateSky, updateTouchHotbar, viewportSize, visibleTouchPieces, waitForWorldRegion, worldClock, worldSaveReady, setInventoryOpen, setTouchPositions, setTouchEditingState, setTouchAimMode, setExhaustion, setHealth, setHunger, setSaturation, setBreath, setBreathTimer, setDead, setTouchActive, GAME_SETTINGS, HELD_TOOL_KINDS, SEED, camera, isCreative, online, onlineGuest, playerArmor, renderer, setFurnaceDirty, setGameMode, setStation, worldSky, EAT_TIME, world, audio, creativeFlight, station, worldClouds, THREE , setRefreshHotbarAfterDamage, controls} from './game-state.js';
import { readRainCeiling } from '../world/world-rain.js';
import { look, setPauseMenuShown, applyLook, MAX_PITCH, pauseMenuShown, sleep } from './game-state.js';
import { snapshotCraftingGrid, craftingGridChanged, buildCraftingGridChange } from '../player/crafting-camera.js';

// Estado da bancada 3x3 aberta no mundo. A câmera (posição) fica parada em 1ª
// pessoa, exatamente onde o jogador interagiu: só o olhar (yaw/pitch) é
// enquadrado no tampo, em ~150 ms, para a grade 3x3 e os itens 3D caberem à
// esquerda/centro da janela compacta; fechar devolve o olhar de origem. O
// painel compacto (classes no body) libera o tampo à vista e o gancho de
// mudanças da grade alimenta o display 3D sobre a bancada.
let craftingTableOpen = false;
let craftingTableStation = null; // { x, y, z }
let craftingGridChangeHandler = null;

// Enquadramento do olhar da bancada: duração do tween, inclinação mínima
// para baixo (~27,5°) para o tampo inteiro entrar no quadro e o estado do
// "olhar de casa" (onde o jogador estava antes de abrir).
const CRAFTING_LOOK_DURATION = 0.15;
const CRAFTING_LOOK_MIN_DOWN = 0.48;
let savedCraftingLook = null; // { yaw, pitch }
let craftingLookTween = null; // { fromYaw, fromPitch, toYaw, toPitch, t, duration, restore }

/** Menor diferença angular de `from` até `to`, em (-π, π]. */
function shortestYawDelta(from, to) {
    const full = Math.PI * 2;
    let delta = (Number(to) - Number(from)) % full;
    if (delta > Math.PI) delta -= full;
    if (delta < -Math.PI) delta += full;
    return delta;
}

/**
 * Yaw/pitch para mirar o centro do tampo da bancada a partir dos olhos do
 * jogador. A convenção é a do Three (Euler YXZ): a frente é
 * `(-sin yaw, sin pitch, -cos yaw)`, então `yaw = atan2(-dx, -dz)` e
 * `pitch = atan2(dy, distância horizontal)`. O pitch nunca fica mais raso que
 * `-CRAFTING_LOOK_MIN_DOWN` (a grade 3x3 precisa entrar no quadro) nem passa
 * de `MAX_PITCH`.
 */
function craftingLookTargetFor(table) {
    const dx = table.x + 0.5 - player.pos.x;
    const dy = table.y + 1.0 - (player.pos.y + player.eye);
    const dz = table.z + 0.5 - player.pos.z;
    const horizontal = Math.hypot(dx, dz);
    const yaw = horizontal > 1e-6 ? Math.atan2(-dx, -dz) : look.yaw;
    const aim = Math.atan2(dy, horizontal);
    const pitch = Math.max(-MAX_PITCH, Math.min(-CRAFTING_LOOK_MIN_DOWN, aim));
    return { yaw, pitch };
}

function startCraftingLookTween(target, restore) {
    if (!target) return;
    const targetYaw = Number.isFinite(Number(target.yaw)) ? Number(target.yaw) : look.yaw;
    const rawPitch = Number.isFinite(Number(target.pitch)) ? Number(target.pitch) : look.pitch;
    craftingLookTween = {
        fromYaw: look.yaw,
        fromPitch: look.pitch,
        toYaw: look.yaw + shortestYawDelta(look.yaw, targetYaw),
        toPitch: Math.max(-MAX_PITCH, Math.min(MAX_PITCH, rawPitch)),
        t: 0,
        duration: CRAFTING_LOOK_DURATION,
        restore: Boolean(restore),
    };
}

/** Abre o enquadramento: guarda o olhar de onde o jogador abriu e mira o tampo. */
function focusCraftingTableLook(tableStation) {
    if (!tableStation) return;
    // Reabrir no meio do retorno mantém o "olhar de casa" original.
    if (!savedCraftingLook) savedCraftingLook = { yaw: look.yaw, pitch: look.pitch };
    startCraftingLookTween(craftingLookTargetFor(tableStation), false);
}

/** Fecha o enquadramento: volta suave para o olhar de onde a bancada abriu. */
function restoreCraftingTableLook() {
    if (!savedCraftingLook) return;
    startCraftingLookTween(savedCraftingLook, true);
}

/**
 * Descarta o enquadramento sem animar (morte, sono ou pausa assumiram a tela):
 * devolve o olhar de onde a bancada abriu na hora, para o jogador não ficar
 * olhando para o tampo depois de renascer ou acordar.
 */
function cancelCraftingTableLook() {
    craftingLookTween = null;
    const home = savedCraftingLook;
    savedCraftingLook = null;
    if (!home) return;
    look.yaw = home.yaw;
    look.pitch = Math.max(-MAX_PITCH, Math.min(MAX_PITCH, home.pitch));
    applyLook();
}

/**
 * Um quadro do tween de olhar da bancada (chamado no laço principal, junto
 * de `updateCraftingTableItems`). Só gira `look.yaw`/`look.pitch` e aplica o
 * olhar — a posição da câmera nunca é tocada. Se morte, sono ou pausa
 * assumirem a tela, o enquadramento termina na hora no olhar de casa.
 */
function updateCraftingTableLook(dt) {
    const tween = craftingLookTween;
    if (!tween) return;
    if (dead || sleep?.active || pauseMenuShown) {
        cancelCraftingTableLook();
        return;
    }
    const step = Number.isFinite(dt) && dt > 0 ? dt : 0;
    tween.t = Math.min(1, tween.t + step / Math.max(0.001, tween.duration));
    const eased = 1 - (1 - tween.t) ** 3; // ease-out cúbico (o mesmo do pop-in)
    look.yaw = tween.fromYaw + (tween.toYaw - tween.fromYaw) * eased;
    look.pitch = tween.fromPitch + (tween.toPitch - tween.fromPitch) * eased;
    if (tween.t >= 1) {
        craftingLookTween = null;
        if (tween.restore) savedCraftingLook = null;
    }
    applyLook();
}

function selectedItemText() {
    const s = inventory.slots[selectedSlot];
    if (!s) return 'mão vazia';
    const it = ITEMS[s.id];
    let t = `${it.name} x${s.count}`;
    if (it.maxDurability) t += ` (durabilidade ${it.maxDurability - (s.damage || 0)}/${it.maxDurability})`;
    return t;
}

function isCraftingTableOpen() { return craftingTableOpen; }
function getCraftingTableStation() { return craftingTableStation; }
function setCraftingGridChangeHandler(handler) {
    craftingGridChangeHandler = typeof handler === 'function' ? handler : null;
}

function emitCraftingGridChange(detail) {
    if (!craftingTableOpen) return;
    if (typeof craftingGridChangeHandler === 'function') craftingGridChangeHandler(detail);
}

/** Cópia rasa dos nove slots de um snapshot (o payload não compartilha estado). */
function craftingGridSlotsCopy(snapshot) {
    const slots = snapshot?.slots;
    return Array.from({ length: 9 }, (_, i) => (slots?.[i] ? { ...slots[i] } : null));
}

let lastCraftGridSnapshot = null;
let pendingCraftGridAction = null;
let pendingCraftResult = null;

function craftingTableStationFrom(stationData) {
    // Aceita as coords da estação aberta, do bloco na mira ou do estado ativo;
    // só vale o que aponta de fato para um bloco de bancada no mundo.
    const sources = [
        { value: stationData, name: 'stationData' },
        { value: currentHit, name: 'currentHit' },
        { value: station, name: 'station' },
    ];
    const selected = sources.find(({ value, name }) => {
        if (![value?.x, value?.y, value?.z].every(Number.isFinite)) return false;
        if (name === 'station' && value.type !== 'crafting') return false;
        return world?.getBlock(value.x, value.y, value.z) === ID.CRAFTING_TABLE;
    })?.value;
    return selected ? { x: selected.x, y: selected.y, z: selected.z } : null;
}

function openCraftingTablePanel(stationData) {
    const tableStation = craftingTableStationFrom(stationData);
    if (!tableStation) return false;
    craftingTableOpen = true;
    craftingTableStation = tableStation;
    lastCraftGridSnapshot = snapshotCraftingGrid(craftInv.slots, craftN);
    document.body.classList.add('crafting-table-compact-mode');
    document.body.classList.add('crafting-table-open');
    // Enquadra o olhar no tampo (suave, ~150 ms, sem mover a câmera).
    focusCraftingTableLook(tableStation);
    // Abriu a bancada: o display 3D do tampo recebe a estação e a grade atual.
    emitCraftingGridChange({
        action: 'open',
        station: { ...craftingTableStation },
        slots: craftingGridSlotsCopy(lastCraftGridSnapshot),
        changes: [],
    });
    return true;
}

function closeCraftingTablePanel() {
    // Avisa antes de limpar: o gancho ainda precisa ver `craftingTableOpen`.
    const wasOpen = craftingTableOpen;
    if (wasOpen) {
        emitCraftingGridChange({
            action: 'close',
            station: null,
            slots: Array(9).fill(null),
            changes: [],
        });
    }
    craftingTableOpen = false;
    craftingTableStation = null;
    lastCraftGridSnapshot = null;
    pendingCraftGridAction = null;
    pendingCraftResult = null;
    document.body.classList.remove('crafting-table-open');
    document.body.classList.remove('crafting-table-compact-mode');
    // Só quem fechou uma bancada devolve o olhar de origem (abrir um baú ou o
    // inventário comum chama este fechamento sem ter enquadrado nada).
    if (wasOpen) restoreCraftingTableLook();
}

let armorSlotEls = [], armorPlaceholders = [];

let inventoryTouchGesture = null;

let inventoryPlayerRotation = null;

let craftN = 2;

const craftRightDrag = createCraftRightDrag({ craftInv, cursor: cursorHeld, gridSize: () => craftN });

let craftDragPoint = null;

function cancelCraftRightDrag() {
    craftRightDrag.cancel();
    craftDragPoint = null;
}

function handleOutputClick(e) {
    const r = matchRecipe(craftInv, craftN);
    if (!r) return;
    const c = cursorHeld.stack;
    if (e.shiftKey && !c) {
        let crafted = false;
        for (let guard = 0; guard < 64; guard++) {
            const rr = matchRecipe(craftInv, craftN);
            if (!rr || inventory.spaceFor(rr.id) < rr.count) break;
            craftConsume(craftInv, craftN);
            inventory.add(rr.id, rr.count);
            crafted = true;
        }
        if (crafted) {
            pendingCraftGridAction = 'craft';
            pendingCraftResult = { id: r.id, count: r.count, damage: r.damage || 0 };
        }
        return;
    }
    if (!c) {
        craftConsume(craftInv, craftN);
        cursorHeld.stack = { id: r.id, count: r.count };
        pendingCraftGridAction = 'craft';
        pendingCraftResult = { id: r.id, count: r.count, damage: r.damage || 0 };
    } else if (c.id === r.id && stackable(c.id) && c.count + r.count <= ITEMS[c.id].maxStack) {
        craftConsume(craftInv, craftN);
        c.count += r.count;
        pendingCraftGridAction = 'craft';
        pendingCraftResult = { id: r.id, count: r.count, damage: r.damage || 0 };
    }
}

function furnaceClick(e, i) {
    const f = station.furnace, c = cursorHeld.stack;
    if (e.button !== 0 && e.button !== 2) return;
    if (i === 2) {
        const s = f.inv.slots[2];
        if (!s) return;
        if (e.shiftKey && !c) invQuickMove(f.inv, 2, inventory, 0, 36);
        else if (!c) { if (e.button === 2) invRightClick(f.inv, 2, cursorHeld); else invLeftClick(f.inv, 2, cursorHeld); }
        else if (c.id === s.id && stackable(c.id)) {
            const n = Math.min(ITEMS[c.id].maxStack - c.count, s.count);
            c.count += n; s.count -= n;
            if (s.count <= 0) f.inv.slots[2] = null;
        }
        return;
    }
    if (c && !(i === 0 ? SMELT[c.id] : FUEL[c.id])) return;
    if (e.shiftKey && !c) invQuickMove(f.inv, i, inventory, 0, 36);
    else if (e.button === 2) {
        if (e.touch) {
            if (!invTouchRightClick(f.inv, i, cursorHeld)) return;
        } else invRightClick(f.inv, i, cursorHeld);
    } else invLeftClick(f.inv, i, cursorHeld);
    if (i === 0) f.cook = 0;
}

function quickToFurnace(i) {
    const s = inventory.slots[i];
    if (!s) return;
    const dst = SMELT[s.id] ? 0 : FUEL[s.id] ? 1 : -1;
    if (dst < 0) return;
    invQuickMove(inventory, i, station.furnace.inv, dst, dst + 1);
    if (dst === 0) station.furnace.cook = 0;
}

let inventoryUnlockPending = false;

let invHover = null;

let invLastClick = { time: 0, key: '' };

const invMouse = { x: 0, y: 0, seen: false };

let invSlotEls = [], craftSlotEls = [], furnaceSlotEls = [], chestSlotEls = [], outSlotEl = null;

let craftResult = null;

let recipeBook = null;

let chatUnlockPending = false;

let chatRenderSignature = '';

const chatCompleter = createChatCompleter({ catalog: { ITEMS, BLOCKS, ID } });

function chatNow() {
    return performance.now() * 0.001;
}

function chatInputElement() {
    return document.getElementById('chat-input');
}

function openChat(text = '') {
    if (chat.open || inventoryOpen || dead || !playing()) return;
    resetInputFlags();
    const draft = chat.openChat({ text });
    const form = document.getElementById('chat-form');
    const input = chatInputElement();
    if (form) form.hidden = false;
    if (input) {
        input.value = draft;
        // Foco é o que abre o teclado virtual do celular.
        input.focus({ preventScroll: true });
        try { input.setSelectionRange(draft.length, draft.length); } catch { /* input sem seleção */ }
    }
    if (!touchMode) {
        chatUnlockPending = true;
        controls.unlock();
        setTimeout(() => { chatUnlockPending = false; }, 300);
    }
    chatCompleter.reset();
    syncPauseMenu();
    renderChat();
    renderChatSuggest();
}

function closeChat({ relock = true } = {}) {
    if (!chat.open) return;
    chat.close();
    const form = document.getElementById('chat-form');
    const input = chatInputElement();
    if (form) form.hidden = true;
    if (input) {
        input.value = '';
        input.blur();
    }
    chatCompleter.reset();
    renderChatSuggest();
    renderChat();
    if (!touchMode && relock) {
        startPlay({ preferMouse: lastPointerKind === 'mouse' });
        return;
    }
    syncPauseMenu();
}

function chatCommandContext() {
    return {
        getPosition: () => ({ x: player.pos.x, y: player.pos.y, z: player.pos.z }),
        getBiome() {
            const id = world?.generator?.biomeAt(Math.floor(player.pos.x), Math.floor(player.pos.z));
            return ({
                [BIOME.PLAINS]: 'Planície',
                [BIOME.FOREST]: 'Floresta',
                [BIOME.DESERT]: 'Deserto',
                [BIOME.ROCKY]: 'Terras rochosas',
            })[id] ?? null;
        },
        teleport(x, y, z) {
            if (![x, y, z].every(value => Number.isFinite(value))) return false;
            if (y < 0 || y > WORLD_HEIGHT - 2) return false;
            player.pos.set(x, y, z);
            player.vel.set(0, 0, 0);
            player.fallDistance = 0;
            camera.position.set(x, y + player.eye, z);
            clearSuffocationFeedback();
            syncSuffocationFeedback(camera.position);
            return true;
        },
        /**
         * `/raio` e `/lightning`: dispara um raio físico onde o jogador mira.
         *
         * O alvo é o bloco atingido pelo raycast (`currentHit`); olhando para o
         * céu, cai a ~14 blocos à frente no chão — senão o comando não faria
         * nada justamente quando o jogador olha para cima procurando o raio.
         *
         * A coluna é **descoberta**: se o ponto mirado estiver sob um teto, o
         * raio sobe até a superfície exposta, para o feixe não nascer dentro de
         * uma casa. Devolve a posição atingida, ou `false` se não deu.
         */
        /**
         * `/raio` e `/lightning`: dispara um raio físico onde o jogador mira.
         *
         * O alvo é o bloco atingido pelo raycast (`currentHit`). Olhando para o
         * céu (`currentHit === null`), projeta **16 blocos à frente** no plano
         * horizontal do olhar — o pedido da 1.3.1, e o que evita o comando não
         * fazer nada justamente quando o jogador olha para cima procurando o raio.
         *
         * A coluna é **resolvida no chão**: `readRainCeiling` devolve a altura da
         * superfície exposta ao céu daquela coluna, então um alvo mirado no
         * telhado de uma casa faz o raio cair na laje (o teto), não no interior.
         * Superfície inexistente (chunk não carregado, coluna só de ar) devolve
         * `Infinity`/`-Infinity`, e aí o comando falha em vez de inventar
         * coordenada — nunca `y <= 0` enterrado.
         *
         * Devolve `{ x, y, z, block }` do impacto, ou `false`.
         */
        spawnLightning() {
            if (!world || !world.storm) return false;
            const alvo = currentHit;
            let x, z;
            if (alvo && Number.isFinite(alvo.x) && Number.isFinite(alvo.z)) {
                // Mira num bloco: a coluna é a dele.
                x = alvo.x;
                z = alvo.z;
            } else {
                // Mira no céu: 16 blocos à frente, no plano horizontal do olhar.
                // `look.yaw` gira em torno de Y no sentido do Three, então o
                // vetor da frente é `(-sin, 0, -cos)` — a mesma convenção do
                // resto do jogo (`cameraRight`/`cameraForward`).
                x = Math.floor(player.pos.x - Math.sin(look.yaw) * 16);
                z = Math.floor(player.pos.z - Math.cos(look.yaw) * 16);
            }
            const teto = readRainCeiling(world, x, z, null, 0);
            // `Infinity` = chunk não carregado; `-Infinity` = coluna sem nada
            // sólido. Nos dois casos não há superfície para o raio atingir.
            if (!Number.isFinite(teto) || teto <= 1) return false;
            const y = Math.floor(teto) - 1;
            if (y <= 0) return false;
            const bloco = world.getBlock(x, y, z);
            const disparo = world.storm.strikeAt(x, y, z, player.pos, world);
            if (!disparo) return false;
            return { x: x + 0.5, y: y + 1, z: z + 0.5, block: bloco };
        },
        setWeather(mode) {
            if (onlineGuest) online.send({ kind: 'weather', mode });
            else world.rain.weather.set(mode);
        },
        setTime(fraction) {
            worldClock.time = fraction;
            updateSky();
            return worldClock.time;
        },
        // "minutos" é do relógio do jogo: um dia inteiro são 1440 minutos.
        addTime(minutes) {
            worldClock.advance((minutes * DAY_LENGTH) / 1440);
            updateSky();
            return worldClock.time;
        },
        giveItem(id, count) {
            const leftover = inventory.add(id, count, 0, inventory.slots.length);
            updateHotbarUI();
            return count - Math.max(0, leftover || 0);
        },
        clearInventory() {
            let removed = 0;
            for (let i = 0; i < inventory.slots.length; i++) {
                if (!inventory.slots[i]) continue;
                inventory.slots[i] = null;
                removed++;
            }
            updateHotbarUI();
            return removed;
        },
        setGameMode(mode) {
            if (online || !parseGameMode(mode)) return false;
            setGameMode(parseGameMode(mode));
            creativeFlight.flying = false; creativeFlight.lastTap = -Infinity;
            player.vel.y = 0; player.fallDistance = 0;
            document.getElementById('survival-hud').style.display = isCreative() ? 'none' : '';
            saveGame(true, true);
            return true;
        },
        killPlayer() {
            invuln = 0;
            takeDamage(999, 'kill');
        },
        getSeed: () => world.seed,
    };
}

function submitChat() {
    const text = chat.send();
    const input = chatInputElement();
    if (input) input.value = '';
    if (!text) { closeChat(); return; }
    const at = chatNow();
    if (text.startsWith(COMMAND_PREFIX)) {
        // O comando digitado fica no log, como no Minecraft: sem isso o jogador
        // não tem como reler o que pediu.
        chat.add(text, { kind: 'input', at });
        const result = runChatCommand(text, chatCommandContext(), { ITEMS, BLOCKS, ID });
        for (const line of result.messages) chat.add(line, { kind: result.ok ? 'system' : 'error', at });
    } else {
        online?.send({ kind: 'chat', text });
        chat.add(`Jogador: ${text}`, { kind: 'say', at });
    }
    chatRenderSignature = '';
    closeChat();
}

function renderChat() {
    const log = document.getElementById('chat-log');
    if (!log) return;
    const lines = chat.visible(chatNow());
    const signature = `${chat.open ? '1' : '0'}|${lines.map(line => `${line.kind}#${line.text}`).join('\n')}`;
    if (signature === chatRenderSignature) return;
    chatRenderSignature = signature;
    const items = lines.map(line => {
        const item = document.createElement('li');
        item.className = `chat-line ${line.kind}`;
        item.textContent = line.text;
        return item;
    });
    log.replaceChildren(...items);
}

function renderChatSuggest() {
    const list = document.getElementById('chat-suggest');
    const input = chatInputElement();
    if (!list || !input) return;
    if (!chat.open) {
        list.hidden = true;
        list.replaceChildren();
        return;
    }
    const state = chatCompleter.suggest(input.value);
    const windowed = visibleSuggestions(state.matches, state.activeIndex);
    if (!windowed.items.length) {
        list.hidden = true;
        list.replaceChildren();
        return;
    }
    const items = windowed.items.map((match, offset) => {
        const index = windowed.offset + offset;
        const item = document.createElement('li');
        item.className = index === state.activeIndex ? 'chat-suggestion active' : 'chat-suggestion';
        item.dataset.index = String(index);
        const value = document.createElement('span');
        value.className = 'chat-suggestion-value';
        value.textContent = match.value;
        item.append(value);
        if (match.hint) {
            const hint = document.createElement('span');
            hint.className = 'chat-suggestion-hint';
            hint.textContent = match.hint;
            item.append(hint);
        }
        return item;
    });
    const restantes = windowed.total - windowed.items.length;
    if (restantes > 0) {
        const more = document.createElement('li');
        more.className = 'chat-suggestion-more';
        more.textContent = `+${restantes} — Tab percorre todas`;
        items.push(more);
    }
    list.hidden = false;
    list.replaceChildren(...items);
}

function completeChat(backwards = false) {
    const input = chatInputElement();
    if (!input) return;
    const result = chatCompleter.complete(input.value, { backwards });
    if (result.text !== input.value) {
        input.value = result.text;
        chat.setDraft(result.text);
    }
    try { input.setSelectionRange(input.value.length, input.value.length); } catch { /* sem seleção */ }
    renderChatSuggest();
}

function pickChatSuggestion(index) {
    const input = chatInputElement();
    if (!input) return;
    const state = chatCompleter.suggest(input.value);
    const match = state.matches[index];
    if (!match) return;
    const next = state.base + match.insert;
    input.value = next;
    chat.setDraft(next);
    chatCompleter.reset();
    try { input.setSelectionRange(next.length, next.length); } catch { /* sem seleção */ }
    renderChatSuggest();
}

function throwStack(id, count, damage = 0) {
    camera.getWorldDirection(tmpDir);
    const pos = camera.position.clone().addScaledVector(tmpDir, 0.6);
    pos.y -= 0.2;
    const vel = tmpDir.clone().multiplyScalar(5);
    vel.y += 2;
    spawnItemEntity(id, count, pos, vel, 1.5, damage);
}

function buildInventoryUI() {
    const main = document.getElementById('inv-main');
    const bar = document.getElementById('inv-hotbar');
    const craft = document.getElementById('inv-craft');
    const out = document.getElementById('inv-out');
    invSlotEls = new Array(36);
    craftSlotEls = new Array(9);
    furnaceSlotEls = new Array(3);
    const make = (name, i, parent) => {
        const el = document.createElement('div');
        el.className = 'islot';
        el.dataset.inv = name;
        el.dataset.index = i;
        // Acessibilidade: cada slot é uma célula de grade com nome em texto e
        // alcançável pelo teclado (um slot por grade fica no Tab, os demais são
        // alcançados com as setas).
        el.setAttribute('role', 'gridcell');
        el.setAttribute('aria-label', 'Vazio');
        el.tabIndex = -1;
        parent.appendChild(el);
        return el;
    };
    for (let i = 9; i < 36; i++) invSlotEls[i] = make('main', i, main);
    for (let i = 0; i < 9; i++) invSlotEls[i] = make('main', i, bar);
    for (let i = 0; i < 9; i++) craftSlotEls[i] = make('craft', i, craft);
    armorSlotEls = [...document.querySelectorAll('#inv-armor .islot')];
    armorPlaceholders = armorSlotEls.map(el => el.innerHTML);
    outSlotEl = make('out', 0, out);
    outSlotEl.classList.add('out');
    furnaceSlotEls[0] = make('furnace', 0, document.getElementById('fur-in'));
    furnaceSlotEls[1] = make('furnace', 1, document.getElementById('fur-fuel'));
    furnaceSlotEls[2] = make('furnace', 2, document.getElementById('fur-out'));
    furnaceSlotEls[2].classList.add('out');
    const chestEl = document.getElementById('inv-chest');
    chestSlotEls = new Array(27);
    for (let i = 0; i < 27; i++) chestSlotEls[i] = make('chest', i, chestEl);

    document.getElementById('recipe-book-toggle').addEventListener('click', () => {
        setRecipeBookOpen(document.getElementById('recipe-book').hidden === true);
    });
    document.getElementById('recipe-book-close').addEventListener('click', () => setRecipeBookOpen(false));
    document.getElementById('inv-close').addEventListener('click', () => {
        // Pede antes de qualquer await: este clique é o gesto exigido pela API.
        restoreTouchFullscreen();
        closeInventory(true);
    });

    const markGrid = (el, columns, label) => {
        if (!el) return;
        el.setAttribute('role', 'grid');
        el.setAttribute('aria-label', label);
        el.dataset.columns = String(columns);
    };
    markGrid(main, 9, 'Inventário');
    markGrid(bar, 9, 'Barra rápida');
    markGrid(craft, 2, 'Grade de criação');
    markGrid(out, 1, 'Resultado da criação');
    markGrid(chestEl, 9, 'Baú');
    markGrid(document.getElementById('fur-in'), 1, 'Forno: entrada');
    markGrid(document.getElementById('fur-fuel'), 1, 'Forno: combustível');
    markGrid(document.getElementById('fur-out'), 1, 'Forno: resultado');
    // HUD: a hotbar continua sem foco (o mouse está travado no jogo), mas cada
    // casinha ganha nome para leitores de tela.
    for (let i = 0; i < 9; i++) document.getElementById(`slot-${i}`)?.setAttribute('role', 'img');
    resetRovingTabIndex();

    document.getElementById('creative-search').addEventListener('input', renderCreativeCatalog);
    const overlay = document.getElementById('inventory');
    const playerCanvas = document.getElementById('inv-player');
    inventoryPlayerRotation = createInventoryPlayerRotation({ canvas: playerCanvas, render: angle => {
        try {
            refreshHeldItem();
            const heldInfo = ITEMS[heldId];
            // A prévia tem iluminação de estúdio; neutraliza apenas o uniforme
            // dos itens compartilhados durante esta renderização síncrona.
            const previewLight=playerLighting.uniform.value;
            const previousSky=previewLight.x,previousBlock=previewLight.y;
            previewLight.set(1,0);
            try { renderInventoryPlayer({
                THREE,
                renderer,
                canvas: playerCanvas,
                angle,
                armor: armorSlots,
                heldItem: heldId && heldMesh ? {
                    id: heldId,
                    mesh: heldMesh,
                    flame: heldFlameMesh,
                    isSprite: Boolean(heldInfo && heldInfo.sprite?.kind !== 'bed' && itemRenderMode(heldInfo) === 'sprite'),
                    isTool: Boolean(heldInfo && HELD_TOOL_KINDS.has(heldInfo.sprite?.kind)),
                } : null,
            }); } finally { previewLight.set(previousSky,previousBlock); }
        }
        catch (error) {
            playerCanvas.hidden = true;
            inventoryPlayerRotation?.close();
            console.warn('Não foi possível desenhar o personagem no inventário:', error);
        }
    } });
    window.addEventListener('blur', () => inventoryPlayerRotation.cancel());
    document.addEventListener('visibilitychange', () => { if (document.hidden) inventoryPlayerRotation.cancel(); });
    inventoryTouchGesture = createInventoryTouchGesture({ activate: (slot, button) => {
        if (!inventoryOpen || !overlay.contains(slot)) return;
        invMouse.seen = false;
        haptic('button');
        activateSlot(slot, { button, touch: true });
    } });
    overlay.addEventListener('pointerdown', event => {
        if (event.pointerType !== 'touch' || !inventoryOpen) return;
        const slot = event.target.closest?.('.islot');
        if (slot && overlay.contains(slot)) {
            // Impede a sequência sintética de mouse; rolar cancela pelo movimento.
            event.preventDefault();
            inventoryTouchGesture.start({ pointerId: event.pointerId, x: event.clientX, y: event.clientY, slot });
        } else if (!event.target.closest?.('#inv-panel')) {
            // Não jogar fora uma pilha por um toque acidental no fundo.
            event.preventDefault();
        }
    });
    document.addEventListener('pointermove', event => {
        if (event.pointerType === 'touch') inventoryTouchGesture.move({ pointerId: event.pointerId, x: event.clientX, y: event.clientY });
    });
    document.addEventListener('pointerup', event => {
        if (event.pointerType !== 'touch') return;
        const slot = document.elementFromPoint(event.clientX, event.clientY)?.closest?.('.islot');
        inventoryTouchGesture.end({ pointerId: event.pointerId, slot });
    });
    document.addEventListener('pointercancel', event => inventoryTouchGesture.pointerCancel(event.pointerId));
    window.addEventListener('blur', () => inventoryTouchGesture.cancel());
    document.addEventListener('visibilitychange', () => { if (document.hidden) inventoryTouchGesture.cancel(); });
    overlay.addEventListener('mousedown', onInventoryMouseDown);
    overlay.addEventListener('mousemove', onInventoryMouseMove);
    document.addEventListener('mousemove', onCraftDragMove);
    document.addEventListener('mouseup', event => { if (event.button === 2) cancelCraftRightDrag(); });
    window.addEventListener('blur', cancelCraftRightDrag);
    document.addEventListener('visibilitychange', () => { if (document.hidden) cancelCraftRightDrag(); });
    overlay.addEventListener('keydown', onInventoryKeyDown);
}

function resetRovingTabIndex() {
    for (const gridEl of document.querySelectorAll('#inventory [role="grid"]')) {
        focusableSlots(gridEl).forEach((slot, i) => { slot.tabIndex = i === 0 ? 0 : -1; });
    }
}

function focusableSlots(gridEl) {
    return [...gridEl.querySelectorAll('.islot')].filter(slot => slot.style.display !== 'none');
}

function focusSlot(el) {
    const gridEl = el.closest('[role="grid"]');
    if (gridEl) for (const slot of gridEl.querySelectorAll('.islot')) slot.tabIndex = -1;
    el.tabIndex = 0;
    el.focus();
}

function onInventoryKeyDown(event) {
    if (event.target.closest?.('button, input, textarea, select')) return;
    const el = event.target.closest?.('.islot');
    if (!el) return;
    const gridEl = el.closest('[role="grid"]');
    const slots = gridEl ? focusableSlots(gridEl) : [el];
    const target = nextSlotIndex({
        index: slots.indexOf(el),
        total: slots.length,
        columns: Number(gridEl?.dataset.columns) || 1,
        key: event.key,
    });
    if (target !== null) {
        event.preventDefault();
        focusSlot(slots[target]);
        return;
    }
    const action = keyToSlotAction(event.key, { shiftKey: event.shiftKey });
    if (!action) return;
    event.preventDefault();
    // Feedback visual para quem usa teclado: a pilha segurada e a dica do item
    // aparecem ao lado do slot focado, como se o mouse estivesse em cima dele.
    const rect = el.getBoundingClientRect();
    invMouse.x = rect.left + rect.width / 2;
    invMouse.y = rect.top + rect.height / 2;
    invMouse.seen = true;
    activateSlot(el, action);
    focusSlot(el);
}

function buildRecipeList() {
    recipeBook = createRecipeBook({
        root: document.getElementById('inv-recipes'),
        search: document.getElementById('recipe-search'),
        empty: document.getElementById('recipe-empty'),
        recipes: RECIPES,
        smelting: SMELT,
        fuels: FUEL,
        items: ITEMS,
        getAvailableCount: id => [...inventory.slots, ...craftInv.slots]
            .reduce((total, stack) => total + (stack?.id === id ? stack.count : 0), 0),
        onSelectCrafting: recipe => {
            const result = invFillRecipe(inventory, craftInv, recipe, craftN);
            if (result.ok) {
                renderInventory();
                return { ok: true, message: 'Ingredientes colocados na grade de criação.' };
            }
            const messages = {
                'requires-table': 'Esta receita precisa de uma bancada 3×3.',
                'inventory-full': 'Libere espaço para guardar os itens que já estão na grade.',
                'missing-items': 'Faltam ingredientes no inventário.',
            };
            return { ok: false, message: messages[result.reason] ?? 'Não foi possível preparar esta receita.' };
        },
    });
}

function setRecipeBookOpen(isOpen) {
    const panel = document.getElementById('recipe-book');
    const toggle = document.getElementById('recipe-book-toggle');
    panel.hidden = !isOpen;
    toggle.setAttribute('aria-expanded', String(isOpen));
    if (isOpen) document.getElementById('recipe-search').focus();
}

function hoveredStack() {
    if (!invHover) return null;
    if (invHover.inv === 'creative') return creativeStack(invHover.i, true);
    if (invHover.inv === 'armor') return armorSlots[invHover.i];
    if (invHover.inv === 'main') return inventory.slots[invHover.i];
    if (invHover.inv === 'craft') return craftInv.slots[invHover.i];
    if (invHover.inv === 'chest') return station && station.chest ? station.chest.inv.slots[invHover.i] : null;
    if (invHover.inv === 'furnace') return station && station.furnace ? station.furnace.inv.slots[invHover.i] : null;
    return craftResult;
}

function updateInventoryFloaters() {
    const cursorEl = document.getElementById('inv-cursor');
    const tip = document.getElementById('inv-tooltip');
    if (cursorHeld.stack && invMouse.seen) {
        cursorEl.innerHTML = stackHtml(cursorHeld.stack);
        cursorEl.style.left = (invMouse.x - 15) + 'px';
        cursorEl.style.top = (invMouse.y - 15) + 'px';
        cursorEl.style.display = 'block';
    } else {
        cursorEl.style.display = 'none';
    }
    const hovered = hoveredStack();
    if (hovered && !cursorHeld.stack && invMouse.seen) {
        const it = ITEMS[hovered.id];
        let text = it.name + (hovered.count > 1 ? ` (x${hovered.count})` : '');
        if (it.maxDurability) text += `\nDurabilidade: ${it.maxDurability - (hovered.damage || 0)}/${it.maxDurability}`;
        if (it.food) text += `\nRecupera ${it.food.hunger} de fome`;
        if (FUEL[hovered.id]) text += `\nCombustível: ${FUEL[hovered.id]}s`;
        tip.textContent = text;
        tip.style.display = 'block';
        const margin = 8;
        const tipW = tip.offsetWidth || 0;
        const tipH = tip.offsetHeight || 0;
        let tipX = invMouse.x + 14;
        let tipY = invMouse.y + 14;
        if (tipX + tipW > window.innerWidth - margin) tipX = invMouse.x - tipW - 12;
        if (tipY + tipH > window.innerHeight - margin) tipY = invMouse.y - tipH - 12;
        tip.style.left = Math.max(margin, Math.min(tipX, Math.max(margin, window.innerWidth - tipW - margin))) + 'px';
        tip.style.top = Math.max(margin, Math.min(tipY, Math.max(margin, window.innerHeight - tipH - margin))) + 'px';
    } else {
        tip.style.display = 'none';
    }
}

function renderCreativeCatalog() {
    const grid = document.getElementById('creative-items');
    const query = document.getElementById('creative-search').value;
    grid.replaceChildren();
    for (const id of creativeItems(query)) {
        const el = document.createElement('div');
        el.className = 'islot'; el.dataset.inv = 'creative'; el.dataset.index = id;
        el.setAttribute('role', 'gridcell'); el.setAttribute('aria-label', ITEMS[id].name);
        el.tabIndex = grid.children.length ? -1 : 0;
        el.innerHTML = stackHtml({ id, count: 1 });
        grid.appendChild(el);
    }
}

function applyInventoryLayout() {
    const catalogue = document.getElementById('creative-catalog');
    catalogue.hidden = !isCreative() || Boolean(station);
    if (!catalogue.hidden) renderCreativeCatalog();
    const isFurnace = !!station && station.type === 'furnace';
    const isChest = !!station && station.type === 'chest';
    document.getElementById('craft-row').style.display = (isFurnace || isChest) ? 'none' : 'flex';
    document.getElementById('inv-player').hidden = Boolean(station);
    document.getElementById('inv-armor').hidden = Boolean(station);
    document.getElementById('furnace-row').style.display = isFurnace ? 'flex' : 'none';
    document.getElementById('chest-row').style.display = isChest ? 'block' : 'none';
    document.getElementById('inv-title').textContent =
        isFurnace ? 'Forno' : isChest ? 'Baú' : station ? 'Bancada de criação (3×3)' : 'Inventário (criação 2×2)';
    document.getElementById('recipe-book-toggle').hidden = isFurnace || isChest;
    document.getElementById('inv-craft').style.gridTemplateColumns = craftGridTemplateColumns(craftN);
    craftSlotEls.forEach((el, i) => { el.style.display = i < craftN * craftN ? '' : 'none'; });
    document.getElementById('inv-craft').dataset.columns = String(craftN);
    resetRovingTabIndex();
}

function refreshSlot(el, stack) {
    updateSlotElement(el, stack);
    const label = slotLabel(stack);
    if (el.getAttribute('aria-label') !== label) el.setAttribute('aria-label', label);
}

function renderInventoryTouchHeld() {
    const indicator = document.getElementById('inv-touch-held');
    if (!indicator) return;
    const stack = cursorHeld.stack;
    indicator.hidden = !touchMode || !inventoryOpen || !stack;
    if (!indicator.hidden) indicator.textContent = `Segurando: ${ITEMS[stack.id].name} × ${stack.count}`;
}

function renderInventory() {
    saveManager.markDirty();
    for (let i = 0; i < armorSlotEls.length; i++) {
        const el = armorSlotEls[i], stack = armorSlots[i];
        refreshSlot(el, stack);
        if (!stack) el.innerHTML = armorPlaceholders[i];
        el.setAttribute('aria-label', `${['Capacete', 'Peitoral', 'Calças', 'Botas'][i]}: ${stack ? ITEMS[stack.id].name : 'vazio'}`);
    }
    for (let i = 0; i < 36; i++) {
        const el = invSlotEls[i];
        refreshSlot(el, inventory.slots[i]);
        el.classList.toggle('sel', i === selectedSlot);
    }
    if (station && station.type === 'chest') {
        for (let i = 0; i < 27; i++) refreshSlot(chestSlotEls[i], station.chest.inv.slots[i]);
        craftResult = null;
    } else if (station && station.type === 'furnace') {
        for (let i = 0; i < 3; i++) refreshSlot(furnaceSlotEls[i], station.furnace.inv.slots[i]);
        craftResult = null;
        updateFurnaceBars();
    } else {
        for (let i = 0; i < craftN * craftN; i++) refreshSlot(craftSlotEls[i], craftInv.slots[i]);
        craftResult = matchRecipe(craftInv, craftN);
        refreshSlot(outSlotEl, craftResult);
        const snap = snapshotCraftingGrid(craftInv.slots, craftN);
        if (craftingTableOpen && craftingTableStation && craftingGridChanged(lastCraftGridSnapshot, snap)) {
            const change = buildCraftingGridChange(lastCraftGridSnapshot, snap, {
                craftResult: pendingCraftResult ?? craftResult,
            });
            if (pendingCraftGridAction) {
                change.action = pendingCraftGridAction;
                pendingCraftGridAction = null;
            }
            pendingCraftResult = null;
            lastCraftGridSnapshot = snap;
            // Cada alteração da grade (clique, arraste com botão direito,
            // shift-clique, livro de receitas, consumo do craft) sai com a
            // estação e os nove slots para o display 3D do tampo. Os campos
            // do diff (`toSlot`, `fromSlot`, `itemId`, `craftN`, `result`)
            // seguem no topo do payload, como no contrato anterior.
            emitCraftingGridChange({
                ...change,
                station: { ...craftingTableStation },
                changes: [change],
            });
        } else if (craftingTableOpen && craftingTableStation) {
            pendingCraftGridAction = null;
            pendingCraftResult = null;
            lastCraftGridSnapshot = snap;
        } else {
            pendingCraftGridAction = null;
            pendingCraftResult = null;
        }
    }
    updateInventoryFloaters();
    renderInventoryTouchHeld();
    updateHotbarUI();
    if (station && (station.type === 'chest' || station.type === 'furnace'))
        publishLocalContainer(station.type, station.type === 'chest' ? station.chestKey : station.furnaceKey);
    recipeBook?.refreshAvailability();
    if (inventoryOpen && !station && (inventory.slots[selectedSlot]?.id || 0) !== heldId) {
        inventoryPlayerRotation?.refresh();
    }
}

function onInventoryMouseMove(e) {
    invMouse.x = e.clientX; invMouse.y = e.clientY; invMouse.seen = true;
    const el = e.target.closest('.islot');
    invHover = el ? { inv: el.dataset.inv, i: Number(el.dataset.index) } : null;
    updateInventoryFloaters();
}

function onCraftDragMove(e) {
    if (!craftRightDrag.active) return;
    if (!inventoryOpen || !(e.buttons & 2) || (station && station.type !== 'crafting')) {
        cancelCraftRightDrag();
        return;
    }
    const point = { x: e.clientX, y: e.clientY };
    const slots = craftSlotEls.slice(0, craftN * craftN).map((el, index) => {
        const rect = el.getBoundingClientRect();
        return { index, left: rect.left, right: rect.right, top: rect.top, bottom: rect.bottom };
    });
    const indices = craftSlotsAlongSegment(craftDragPoint, point, slots);
    craftDragPoint = point;
    let changed = false;
    for (const index of indices) changed = craftRightDrag.visit(index) || changed;
    if (changed) renderInventory();
    if (!cursorHeld.stack) cancelCraftRightDrag();
}

function onInventoryMouseDown(e) {
    cancelCraftRightDrag();
    if (e.target.closest('button, input, textarea, select')) return;
    e.preventDefault();
    invMouse.x = e.clientX; invMouse.y = e.clientY; invMouse.seen = true;
    const el = e.target.closest('.islot');

    if (!el) {
        if (e.target.closest('#inv-panel')) {
            if (e.button === 2 && (!station || station.type === 'crafting') && craftRightDrag.start()) {
                craftDragPoint = { x: e.clientX, y: e.clientY };
            }
            return;
        }
        const c = cursorHeld.stack;
        if (c) {
            const dmg = c.damage || 0;
            if (e.button === 0) { throwStack(c.id, c.count, dmg); cursorHeld.stack = null; }
            else if (e.button === 2) { throwStack(c.id, 1, dmg); c.count--; if (c.count <= 0) cursorHeld.stack = null; }
            renderInventory();
        }
        return;
    }

    if (e.button === 2 && el.dataset.inv === 'craft' && craftRightDrag.start(Number(el.dataset.index))) {
        craftDragPoint = { x: e.clientX, y: e.clientY };
        invHover = { inv: 'craft', i: Number(el.dataset.index) };
        renderInventory();
        if (!cursorHeld.stack) cancelCraftRightDrag();
        return;
    }
    activateSlot(el, { button: e.button, shiftKey: e.shiftKey });
}

function activateSlot(el, { button = 0, shiftKey = false, touch = false } = {}) {
    const name = el.dataset.inv, i = Number(el.dataset.index);
    invHover = { inv: name, i };
    if (touch) invLastClick = { time: 0, key: '' };

    if (name === 'creative') {
        if (!isCreative() || station || cursorHeld.stack) return;
        const stack = creativeStack(i, button === 2);
        if (!stack) return;
        if (shiftKey) inventory.add(stack.id, stack.count);
        else cursorHeld.stack = stack;
        renderInventory();
        return;
    }

    if (name === 'armor') {
        let changed = false;
        if (shiftKey && !cursorHeld.stack && armorSlots[i]) {
            const stack = armorSlots[i];
            if (inventory.add(stack.id, stack.count, 0, inventory.slots.length, stack.damage || 0) === 0) { armorSlots[i] = null; changed = true; }
        } else if (button === 0 || button === 2) changed = armorClick(armorSlots, i, cursorHeld);
        if (changed) { playerArmor?.setEquipment(armorSlots); inventoryPlayerRotation?.refresh(); updateArmorUI(); }
        renderInventory();
        return;
    }

    if (name === 'out') {
        if (button === 0 || button === 2) handleOutputClick({ button, shiftKey });
        renderInventory();
        return;
    }
    if (name === 'furnace') {
        if (station && station.furnace) furnaceClick({ button, shiftKey, touch }, i);
        renderInventory();
        return;
    }

    const target = name === 'craft' ? craftInv : name === 'chest' ? station.chest.inv : inventory;
    const key = name + i;
    if (button === 0) {
        const now = performance.now();
        if (shiftKey && !cursorHeld.stack) {
            if (name === 'main' && station && station.type === 'furnace') quickToFurnace(i);
            else if (name === 'main' && station && station.type === 'chest') invQuickMove(inventory, i, station.chest.inv, 0, 27);
            else if (name === 'main' && !station && inventory.slots[i] && [0,1,2,3].some(index => !armorSlots[index] && canEquipArmor(index, inventory.slots[i]))) {
                const index = [0,1,2,3].find(index => !armorSlots[index] && canEquipArmor(index, inventory.slots[i]));
                armorSlots[index] = inventory.slots[i]; inventory.slots[i] = null;
                playerArmor?.setEquipment(armorSlots); inventoryPlayerRotation?.refresh(); updateArmorUI();
            }
            else if (name === 'main' && !station && ITEMS[inventory.slots[i]?.id]?.armorSlot) { /* slot já ocupado */ }
            else if (name === 'main') invQuickMoveToCraft(inventory, craftInv, i, craftN);
            else if (name === 'chest') invQuickMove(station.chest.inv, i, inventory, 0, 36);
            else invQuickMove(craftInv, i, inventory, 0, 36);
        }
        else if (!touch && cursorHeld.stack && invLastClick.key === key && now - invLastClick.time < 350) invCollectSame(target, cursorHeld);
        else invLeftClick(target, i, cursorHeld);
        invLastClick = touch ? { time: 0, key: '' } : { time: now, key };
    } else if (button === 2) {
        if (touch) invTouchRightClick(target, i, cursorHeld);
        else invRightClick(target, i, cursorHeld);
    }
    renderInventory();
}

function openInventory(st = null, { focusFirst = false } = {}) {
    if (!playing() || inventoryOpen) return;
    resetInputFlags();
    setRecipeBookOpen(false);
    setStation(st);
    craftN = st && st.type === 'crafting' ? 3 : 2;
    setInventoryOpen(true);
    invHover = null;
    invMouse.seen = false;
    invLastClick = { time: 0, key: '' };
    if (st && st.type === 'crafting') {
        // Bancada do mundo: valida as coords e liga o painel compacto.
        // A câmera não muda de pose — o jogador continua olhando de onde abriu.
        if (!openCraftingTablePanel(st)) closeCraftingTablePanel();
    } else {
        pendingCraftGridAction = null;
        pendingCraftResult = null;
        closeCraftingTablePanel();
    }
    applyInventoryLayout();
    document.getElementById('inventory').style.display = 'flex';
    if (!station) inventoryPlayerRotation.open();
    renderInventory();
    // Aberto pelo teclado: o foco entra direto no primeiro slot do inventário,
    // em vez de começar fora da grade.
    if (focusFirst) {
        const first = document.querySelector('#inv-main .islot');
        if (first) focusSlot(first);
    }
    inventoryUnlockPending = true;
    controls.unlock();
    setTimeout(() => { inventoryUnlockPending = false; }, 300);
    syncTouchUi();
}

function giveBack(s) {
    if (!s) return;
    const left = inventory.add(s.id, s.count, 0, inventory.slots.length, s.damage || 0);
    if (left > 0) throwStack(s.id, left, s.damage || 0);
}

function closeInventory(relock) {
    if (!inventoryOpen) return;
    inventoryTouchGesture?.cancel();
    const wasCraftingTable = craftingTableOpen;
    cancelCraftRightDrag();
    inventoryPlayerRotation?.close();
    setInventoryOpen(false);
    renderInventoryTouchHeld();
    const panel = document.getElementById('inventory');
    if (panel.contains(document.activeElement)) document.activeElement.blur();
    setRecipeBookOpen(false);

    if (station && station.type === 'chest') setChestOpen(station.chestKey, false);

    giveBack(cursorHeld.stack);
    cursorHeld.stack = null;
    for (let i = 0; i < 9; i++) { giveBack(craftInv.slots[i]); craftInv.slots[i] = null; }
    setStation(null);
    setFurnaceDirty(false);
    craftN = 2;

    document.getElementById('inventory').style.display = 'none';
    document.getElementById('inv-cursor').style.display = 'none';
    document.getElementById('inv-tooltip').style.display = 'none';
    // O modo compacto e o esconder da retícula saem na hora: não há transição
    // de câmera para esperar, a 1ª pessoa já é a vista final.
    closeCraftingTablePanel();
    updateHotbarUI();
    saveGame(true);

    syncTouchUi();

    const shouldRelock = Boolean(relock) && !touchMode;

    if (wasCraftingTable) {
        // Fechar a bancada é gesto do usuário: o lock é pedido na hora. Se o
        // navegador recusar (cooldown do Esc), o jogador volta direto à 1ª
        // pessoa, sem menu de pausa; o lock volta no próximo clique no canvas.
        if (shouldRelock) requestLock().catch(() => {});
        if (touchMode || controls?.isLocked) {
            syncPauseMenu({ locked: true });
            return;
        }
        document.body.classList.remove('is-paused');
        setPauseMenuShown(false);
        const menu = document.getElementById('menu');
        if (menu) menu.style.display = 'none';
        return;
    }

    // No toque não há lock para reaver: o menu já fica escondido por playing().
    if (touchMode) {
        syncPauseMenu();
        return;
    }
    if (relock) {
        requestLock().then(ok => {
            if (!ok) syncPauseMenu({ locked: false });
        });
    } else {
        syncPauseMenu({ locked: false });
    }
}

function handleInventoryKey(event) {
    if (event.target.closest('input, textarea, select') && event.code !== 'Escape') return;
    if (event.code === 'Escape' && !document.getElementById('recipe-book').hidden) {
        event.preventDefault(); event.stopPropagation(); setRecipeBookOpen(false); return;
    }
    if (event.code === 'KeyE') { event.preventDefault(); if (!event.repeat) closeInventory(true); return; }
    if (event.code === 'Escape') { event.preventDefault(); event.stopPropagation(); closeInventory(true); return; }
    if (!invHover || invHover.inv === 'out' || invHover.inv === 'furnace' || cursorHeld.stack) return;
    if (event.code.startsWith('Digit')) {
        const n = parseInt(event.key);
        if (n >= 1 && n <= 9 && invHover.inv === 'main') { invSwapHotbar(inventory, invHover.i, n - 1); renderInventory(); }
        else if (n >= 1 && n <= 9 && invHover.inv === 'chest' && station && station.chest) {
            const cs = station.chest.inv.slots;
            [cs[invHover.i], inventory.slots[n - 1]] = [inventory.slots[n - 1], cs[invHover.i]];
            renderInventory();
        }
    } else if (event.code === 'KeyQ') {
        const inv = invHover.inv === 'main' ? inventory : invHover.inv === 'chest' ? station.chest.inv : craftInv;
        const s = inv.slots[invHover.i];
        if (s) {
            throwStack(s.id, 1, s.damage || 0);
            inv.removeOne(invHover.i);
            renderInventory();
        }
    }
}

function restoreTouchFullscreen() {
    if (!touchActive || document.fullscreenElement || touchStandalone()) return;
    touchImmersive.enter().then(() => { if (touchActive) hintTouchPortrait(); });
}

let lastPointerKind = 'touch';

const touchRaycaster = new THREE.Raycaster();

const touchNdc = new THREE.Vector2();

function setFingerAim(x, y) { touchAim.x = x; touchAim.y = y; touchAim.on = true; }

let touchScale = 1;

let touchLookScale = touchLookSensitivity(GAME_SETTINGS);

const touchDrag = { pointerId: null, piece: null, el: null, rect: null, natural: null, start: null, offset: null };

function beginPieceDrag(event, piece, el) {
    if (!touchEditing) return false;
    if (touchDrag.pointerId !== null) return false;
    event.preventDefault();
    event.stopPropagation();
    const offset = { x: parseFloat(el.style.getPropertyValue('--touch-dx')) || 0,
        y: parseFloat(el.style.getPropertyValue('--touch-dy')) || 0 };
    const rect = el.getBoundingClientRect();
    touchDrag.pointerId = event.pointerId;
    touchDrag.piece = piece;
    touchDrag.el = el;
    touchDrag.rect = { width: rect.width, height: rect.height };
    touchDrag.natural = { left: rect.left - offset.x, top: rect.top - offset.y };
    touchDrag.start = { x: event.clientX, y: event.clientY };
    touchDrag.offset = offset;
    el.classList.add('dragging');
    el.setPointerCapture?.(event.pointerId);
    return true;
}

function movePieceDrag(event) {
    if (touchDrag.pointerId === null || event.pointerId !== touchDrag.pointerId) return;
    event.preventDefault();
    const viewport = viewportSize();
    const bounds = touchSafeBounds();
    const next = clampOffsetPx({
        naturalLeft: touchDrag.natural.left - bounds.left,
        naturalTop: touchDrag.natural.top - bounds.top,
        width: touchDrag.rect.width,
        height: touchDrag.rect.height,
        offsetX: touchDrag.offset.x + (event.clientX - touchDrag.start.x),
        offsetY: touchDrag.offset.y + (event.clientY - touchDrag.start.y),
        viewportWidth: bounds.right - bounds.left,
        viewportHeight: bounds.bottom - bounds.top,
        margin: 0,
    });
    const current = touchDrag.el.getBoundingClientRect();
    const left = touchDrag.natural.left + next.x, top = touchDrag.natural.top + next.y;
    const candidate = { left, top, right: left + touchDrag.rect.width, bottom: top + touchDrag.rect.height };
    const others = visibleTouchPieces().filter(entry => entry.piece !== touchDrag.piece).map(entry => entry.rect);
    if (!touchMoveAllowed(current, candidate, others)) {
        touchDrag.el.classList.add('touch-blocked');
        showTouchCollisionStatus(true);
        return;
    }
    touchDrag.el.classList.remove('touch-blocked');
    touchPositions[touchDrag.piece] = offsetPercent(next, viewport);
    touchDrag.el?.style.setProperty('--touch-dx', `${next.x.toFixed(1)}px`);
    touchDrag.el?.style.setProperty('--touch-dy', `${next.y.toFixed(1)}px`);
    showTouchCollisionStatus();
    updateTouchHotbar();
}

function endPieceDrag(event) {
    if (touchDrag.pointerId === null) return;
    if (event && event.pointerId !== touchDrag.pointerId) return;
    touchDrag.el?.classList.remove('dragging', 'touch-blocked');
    touchDrag.pointerId = null;
    touchDrag.piece = null;
    touchDrag.el = null;
    showTouchCollisionStatus();
    // grava a cada solta: se o navegador fechar, o que ficou arrastado ficou
    setTouchPositions(saveTouchPositions(touchPositions));
}

function setTouchEditing(on) {
    if (!touchMode || touchEditing === on) return;
    // O modo de edição é da pausa: entrar com o mundo correndo deixaria o jogo
    // rodando atrás de peças arrastáveis (e o jogador parado sem saber por quê).
    if (on && playing()) return;
    setTouchEditingState(on);
    document.body.classList.toggle('touch-editing', on);
    endPieceDrag();
    resetInputFlags();
    if (on) applyTouchPositions();
    syncPauseMenu();
    showTouchCollisionStatus();
}

function applyTouchLayout(settings = GAME_SETTINGS) {
    const state = touchLayoutState(settings);
    touchScale = state.size;
    setTouchAimMode(settings.touchAimMode === 'finger' ? 'finger' : 'center');
    if (!fingerAimEnabled()) clearTouchAim();
    document.body.classList.toggle('touch-aim-finger', fingerAimEnabled());
    const hint = document.getElementById('touch-hint');
    if (hint) hint.textContent = touchAimMode === 'finger'
        ? 'Arraste para olhar · toque ou segure no alvo · mão para usar'
        : 'Arraste para olhar · toque para golpear · segure para cavar pela mira · mão para usar';
    const menuHint = document.getElementById('menu-touch-hint');
    if (menuHint) menuHint.textContent = touchAimMode === 'finger'
        ? 'No toque: joystick à esquerda; arraste para olhar, toque ou segure no alvo. Use o botão da mão para usar ou colocar.'
        : 'No toque: joystick à esquerda; arraste para olhar, toque para golpear e segure para cavar pela mira central. Use o botão da mão para usar ou colocar.';
    document.body.classList.toggle('touch-left', state.lefty);
    document.body.classList.toggle('touch-right', !state.lefty);
    document.body.style.setProperty('--touch-scale', String(state.size));
    haptics.setHapticOn(vibrationEnabled(settings));
    touchLookScale = touchLookSensitivity(settings);
}

const MAX_EVENT_DELTA = 350;

const LOOK_SPEED = 0.002;

let LOOK_SENSITIVITY = GAME_SETTINGS.sensitivity;

const LIE_PITCH = 1.15;

let inputBindings = loadInputBindings();

const bindingCode = (action) => inputBindings[action] || DEFAULT_INPUT_BINDINGS[action];

let regenTimer = 0, starveTimer = 0, invuln = 0, hurtFlash = 0;

// O caveFactor vem do render por injeção (o render já importa este módulo;
// importar de volta criaria ciclo). Até o primeiro quadro, vale 0: sem eco.
let caveFactorReader = () => 0;

const soundEngine = createSoundEngine({
    getAudio: () => audio,
    getPlayer: () => player,
    getWorld: () => world,
    getCurrentHit: () => currentHit,
    ID,
    getDay: () => worldSky.day,
    isDesert: () => world?.generator?.biomeAt(Math.floor(player.pos.x), Math.floor(player.pos.z)) === BIOME.DESERT,
    WATER_LEVEL,
    playing: (...a) => playing(...a),
    isDead: () => dead,
    isHidden: () => document.hidden,
    isSprinting: () => isSprinting,
    isCrouching: () => isCrouching,
    haptic,
    getCaveFactor: () => caveFactorReader(),
    materialHardness: materialHardnessFor,
});

// Quem chama isto é `game-render-environment.js`, uma vez, na inicialização.
export function setCaveFactorReader(reader) {
    caveFactorReader = typeof reader === 'function' ? reader : () => 0;
}

const { applyAmbientLevels, updateAmbient, playMiningHits, playFootsteps, playCraftingTableSound } = soundEngine;

let hungerStageShown = 'ok';

const hurtEl = document.getElementById('hurt');

const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)');

const suffocationFeedback=createSuffocationFeedback({overlay:document.getElementById('suffocation-overlay'),audio});

function clearSuffocationFeedback(){
    suffocationFeedback.clear();player.suffocationTimer=0;
    hurtEl.style.opacity=GAME_SETTINGS.hurtFlash==='off'?'0':String(hurtFlash);
}

function syncSuffocationFeedback(visualEye){
    if(dead||document.hidden||!worldSaveReady){suffocationFeedback.clear();return;}
    const p=player.pos,eyeY=p.y+player.eye;
    const id=getSuffocatingBlockId(world,visualEye.x,visualEye.y,visualEye.z);
    const headId=getSuffocatingBlockId(world,p.x,eyeY,p.z);
    const blockId=id??headId;
    if(blockId===null){suffocationFeedback.clear();return;}
    // Luz da célula opaca costuma ser zero; considera a vizinhança imediata.
    const x=Math.floor(id!==null?visualEye.x:p.x),y=Math.floor(id!==null?visualEye.y:eyeY),z=Math.floor(id!==null?visualEye.z:p.z);
    let light=0;
    for(let i=0;i<7;i++){
        const sample=readObjectLight(x+(i===1?1:i===2?-1:0),y+(i===3?1:i===4?-1:0),z+(i===5?1:i===6?-1:0));
        if(sample)light=Math.max(light,sample.block,sample.sky*worldSky.day);
    }
    suffocationFeedback.setBlock(blockId,light/15,headId!==null);
}

const deathEl = document.getElementById('death');

const uiShown = { h: -1, f: -1, b: -1, armor: -1, breathVisible: null };

const survivalIcons = { hearts: [], food: [], bubbles: [], armor: [] };

function ensureSurvivalIcons(bar, cache, className) {
    if (cache.length) return;
    for (let i = 0; i < 10; i++) {
        const icon = document.createElement('div');
        icon.className = className;
        bar.appendChild(icon);
        cache.push(icon);
    }
}

function updateSurvivalIcons(cache, kind, value) {
    for (let i = 0; i < 10; i++) {
        const state = value >= (i + 1) * 2 ? '' : value >= i * 2 + 1 ? 'half' : 'empty-stat';
        const className = state ? `${kind} ${state}` : kind;
        if (cache[i].className !== className) cache[i].className = className;
    }
}

function updateBreathUI() {
    const breathBar = document.getElementById('breath-bar');
    if (!breathBar) return;
    const visible = !(breath >= MAX_BREATH && !world.water.headInWater);
    if (uiShown.breathVisible !== visible) {
        breathBar.style.display = visible ? 'flex' : 'none';
        uiShown.breathVisible = visible;
    }
    setAriaLabel(breathBar, statusLabels({
        health, hunger, breath, maxHealth: MAX_HEALTH, maxHunger: MAX_HUNGER, maxBreath: MAX_BREATH,
    }).breath);
    if (!visible || uiShown.b === breath) return;
    ensureSurvivalIcons(breathBar, survivalIcons.bubbles, 'bubble');
    for (let i = 0; i < 10; i++) {
        const className = breath > i * 2 ? 'bubble' : 'bubble empty-stat';
        if (survivalIcons.bubbles[i].className !== className) survivalIcons.bubbles[i].className = className;
    }
    uiShown.b = breath;
}

function updateArmorUI() {
    const bar = document.getElementById('armor-bar');
    if (!bar) return;
    const points = armorPoints(armorSlots);
    bar.hidden = points === 0;
    setAriaLabel(bar, `Armadura: ${points} de 20`);
    if (points > 0 && points !== uiShown.armor) {
        ensureSurvivalIcons(bar, survivalIcons.armor, 'armor-stat');
        updateSurvivalIcons(survivalIcons.armor, 'armor-stat', points);
    }
    uiShown.armor = points;
}

function updateSurvivalUI() {
    document.getElementById('survival-hud').style.display = isCreative() ? 'none' : '';
    const healthBar = document.getElementById('health-bar');
    const hungerBar = document.getElementById('hunger-bar');
    if (!healthBar || !hungerBar) return;
    updateBreathUI();
    updateArmorUI();
    if (health !== uiShown.h) {
        ensureSurvivalIcons(healthBar, survivalIcons.hearts, 'heart');
        updateSurvivalIcons(survivalIcons.hearts, 'heart', Math.ceil(health));
        uiShown.h = health;
    }
    if (hunger !== uiShown.f) {
        ensureSurvivalIcons(hungerBar, survivalIcons.food, 'food');
        updateSurvivalIcons(survivalIcons.food, 'food', hunger);
        uiShown.f = hunger;
    }
    const labels = statusLabels({
        health, hunger, breath, maxHealth: MAX_HEALTH, maxHunger: MAX_HUNGER, maxBreath: MAX_BREATH,
    });
    setAriaLabel(healthBar, labels.health);
    setAriaLabel(hungerBar, labels.hunger);
    syncHungerWarning();
}

function setAriaLabel(el, label) {
    if (el && el.getAttribute('aria-label') !== label) el.setAttribute('aria-label', label);
}

function syncHungerWarning() {
    const stage = hungerStage(hunger);
    const bar = document.getElementById('hunger-bar');
    if (bar) {
        bar.classList.toggle('low', stage === 'low');
        bar.classList.toggle('starving', stage === 'empty');
    }
    if (stage === hungerStageShown) return;
    hungerStageShown = stage;
    if (stage !== 'ok') showToast(HUNGER_WARNINGS[stage]);
}

const hotbarEls = [], hotbarHtml = new Array(9).fill('');

setRefreshHotbarAfterDamage(updateHotbarUI);

function updateHotbarUI() {
    saveManager.markDirty();
    for (let i = 0; i < 9; i++) {
        const slot = hotbarEls[i] || (hotbarEls[i] = document.getElementById(`slot-${i}`));
        slot.classList.toggle('active', i === selectedSlot);
        const html = `<span class="slot-number">${i + 1}</span>` + stackHtml(inventory.slots[i]);
        if (html !== hotbarHtml[i]) { slot.innerHTML = html; hotbarHtml[i] = html; }
        setAriaLabel(slot, `${i + 1}: ${slotLabel(inventory.slots[i])}${i === selectedSlot ? ' (selecionado)' : ''}`);
    }
}

function addExhaustion(x) { if (!isCreative()) setExhaustion(exhaustion + (x)); }

function resetStats() {
    setHealth(MAX_HEALTH); setHunger(MAX_HUNGER); setSaturation(5); setExhaustion(0);
    setBreath(MAX_BREATH); setBreathTimer(0);
    regenTimer = 0; starveTimer = 0; hurtFlash = 0;
    clearSuffocationFeedback();
    hungerStageShown = 'ok';
    updateSurvivalUI();
}

function takeDamage(amount, source = 'generic') {
    if (dead || amount <= 0 || (isCreative() && source !== 'kill')) return;
    if (invuln > 0 && source !== 'starve' && source !== 'drown' && source !== 'suffocation') return;
    // A peça que quebra ainda protege contra o golpe que a quebrou.
    const reducedDamage = damageAfterArmor(amount, armorPoints(armorSlots), source, armorToughness(armorSlots));
    const brokenArmor = damageEquippedArmor(armorSlots, amount, source);
    if (brokenArmor.length) {
        playerArmor?.setEquipment(armorSlots);
        inventoryPlayerRotation?.refresh();
        showToast(brokenArmor.length === 1 ? `${brokenArmor[0]} quebrou!` : 'Peças de armadura quebraram!');
    }
    if (inventoryOpen) renderInventory();
    setHealth(Math.max(0, health - reducedDamage));
    invuln = INVULN_TIME;
    if(source!=='suffocation')hurtFlash = 1;
    addExhaustion(0.1);
    updateSurvivalUI();
    // Som único para ferimento, queda, fome e afogamento; a morte tem o seu.
    // Dano bloqueado por invulnerabilidade sai antes, sem som.
    const sound = damageSoundFor({ damage: amount, dead: health <= 0, source });
    if(source==='suffocation'){
        const id=getSuffocatingBlockId(world,player.pos.x,player.pos.y+player.eye,player.pos.z);
        suffocationFeedback.tick(sound,stepPitch(),id,GAME_SETTINGS,reducedMotion.matches);
    }else if (sound) audio.play(sound.name, { gainScale: sound.gainScale, rate: stepPitch() });
    haptic('hurt');
    if (health <= 0) die(source);
}

function die(source = 'generic') {
    if (inventoryOpen) closeInventory(false);
    else closeCraftingTablePanel();
    // A morte assume a tela: o enquadramento do olhar da bancada não anima.
    cancelCraftingTableLook();
    if (chat.open) closeChat({ relock: false });
    setDead(true);
    setTouchActive(false);
    resetInputFlags();
    creativeFlight.flying = false; creativeFlight.lastTap = -Infinity;
    cancelEating();
    // Morrer dormindo (um bicho pode chegar) não pode deixar a tela preta.
    stopSleep();
    const dx = Math.floor(player.pos.x), dy = Math.floor(player.pos.y), dz = Math.floor(player.pos.z);
    const origin = new THREE.Vector3(player.pos.x, player.pos.y + 0.8, player.pos.z);
    let lost = 0;
    inventory.slots.forEach((st, i) => {
        if (!st) return;
        inventory.slots[i] = null;
        lost += st.count;
        spawnItemEntity(st.id, st.count, origin,
            new THREE.Vector3((Math.random() - 0.5) * 5, 3 + Math.random() * 3, (Math.random() - 0.5) * 5),
            1.5, st.damage || 0, { ttl: DEATH_DROP_TTL, noMerge: true });
    });

    armorSlots.forEach((st, i) => {
        if (!st) return;
        armorSlots[i] = null; lost += st.count;
        spawnItemEntity(st.id, st.count, origin,
            new THREE.Vector3((Math.random() - 0.5) * 5, 3 + Math.random() * 3, (Math.random() - 0.5) * 5),
            1.5, st.damage || 0, { ttl: DEATH_DROP_TTL, noMerge: true });
    });
    playerArmor?.setEquipment(armorSlots);
    resetStats();
    invuln = 2;
    // Cama do último sonho (se ela ainda está de pé) ou o ponto de partida.
    const spawnAt = respawnOrigin();
    player.pos.copy(spawnAt);
    world.water.updateSubmersion(world, player);
    player.vel.set(0, 0, 0);
    player.fallDistance = 0;
    world.update(spawnAt.x, spawnAt.z);
    camera.position.set(player.pos.x, player.pos.y + player.eye, player.pos.z);
    updateHotbarUI();
    updateSurvivalUI();

    document.getElementById('death-cause').textContent = deathTitle(source);
    document.getElementById('death-info').textContent = lost
        ? `Seus ${lost} itens caíram em X ${dx}, Y ${dy}, Z ${dz}. Volte lá para recuperá-los antes que sumem (10 min).`
        : 'Você não tinha itens.';
    const btn = document.getElementById('btn-respawn');
    btn.disabled = true;
    btn.textContent = 'Preparando...';
    waitForWorldRegion(spawnAt.x, spawnAt.z, { driveUpdates: false })
        .then(() => new Promise(resolve => setTimeout(resolve, 1200)))
        .then(() => {
            if (dead) {
                btn.disabled = false; btn.textContent = 'Renascer';
                // Só leva o foco para o botão se o jogador ainda estiver na tela
                // de morte (não rouba o foco de quem já navegou para outro lugar).
                if (deathEl.contains(document.activeElement) || document.activeElement === document.body) btn.focus();
            }
        })
        .catch(error => console.error('Falha ao preparar o respawn:', error));
    deathEl.style.display = 'flex';
    deathEl.focus();
    syncPauseMenu();
    controls.unlock();
    saveGame(true, true);
}

function updateEating(dt) {
    if (!eat.active) return;
    const st = inventory.slots[selectedSlot];
    const food = st && ITEMS[st.id].food;
    if (!food || selectedSlot !== eat.slot || st.id !== eat.id || hunger >= MAX_HUNGER) { cancelEating(); return; }
    eat.progress += dt / EAT_TIME;
    const eatSprite = ITEMS[eat.id]?.sprite;
    const isApple = eatSprite?.kind === 'apple';
    const isMutton = eatSprite?.kind === 'mutton';
    const crumbKind = isApple ? 'apple' : (isMutton ? (eatSprite.mat === 'cooked' ? 'mutton-cooked' : 'mutton-raw') : null);
    const sample = sampleEatAnimation(Math.min(0.9999, eat.progress));
    if (sample.stage > eat.lastStage) {
        for (let s = eat.lastStage + 1; s <= sample.stage; s++) {
            audio.play(isApple ? 'eat-crunch' : 'eat-chew', { rate: eatBitePitch(s) });
            if (crumbKind) pendingAppleCrumbBites.push({ bite: s, kind: crumbKind });
        }
        eat.lastStage = sample.stage;
    }
    if (eat.progress >= 1) {
        audio.play('eat-swallow', { rate: 0.98 + Math.random() * 0.06 });
        setHunger(Math.min(MAX_HUNGER, hunger + food.hunger));
        setSaturation(Math.min(hunger, saturation + food.sat));
        inventory.removeOne(selectedSlot);
        updateHotbarUI();
        updateSurvivalUI();
        cancelEating();
    }
}

function updateSurvival(dt) {
    invuln = Math.max(0, invuln - dt);
    if (isCreative() || dead) { player.suffocationTimer=0; return; }

    const suffocation=advanceSuffocation(player,dt,
        getSuffocatingBlockId(world,player.pos.x,player.pos.y+player.eye,player.pos.z)!==null);
    if(suffocation)takeDamage(suffocation,'suffocation');
    if(dead)return;

    // --- Lógica de Fôlego e Afogamento ---
    if (world.water.headInWater) {
        setBreathTimer(breathTimer + (dt));
        if (breathTimer >= 1.5) { // 1.5s por cada bolha consumida
            setBreathTimer(0);
            setBreath(breath - 1);
            if (breath <= 0) {
                setBreath(0);
                takeDamage(1, 'drown');
            }
            updateBreathUI();
        }
    } else if (breath < MAX_BREATH) {
        setBreathTimer(breathTimer + (dt));
        if (breathTimer >= 0.2) { // Recupera rápido fora d'água
            setBreathTimer(0);
            setBreath(breath + 1);
            updateBreathUI();
        }
    } else {
        if (breathTimer !== 0) {
            setBreathTimer(0);
            updateBreathUI();
        }
    }

    if (exhaustion >= 4) {
        setExhaustion(exhaustion - (4));
        if (saturation > 0) setSaturation(Math.max(0, saturation - 1));
        else if (hunger > 0) { setHunger(hunger - 1); updateSurvivalUI(); }
    }
    if (hunger >= 18 && health < MAX_HEALTH) {
        const fast = hunger >= MAX_HUNGER && saturation > 0;
        regenTimer += dt;
        if (regenTimer >= (fast ? 0.5 : 4)) {
            regenTimer = 0;
            setHealth(health + 1);
            addExhaustion(fast ? 1.5 : 3);
            updateSurvivalUI();
        }
        starveTimer = 0;
    } else {
        regenTimer = 0;
        const starve = advanceStarvation({ hunger, timer: starveTimer, dt });
        starveTimer = starve.timer;
        if (starve.damage > 0) takeDamage(starve.damage, 'starve');
    }
}

const debugEl = document.getElementById('debug');

// Telemetria do coordenador no F3. O import é tardio de propósito: o painel só
// precisa do módulo quando está aberto, e assim ele não entra no caminho de
// carregamento do menu.

const debugFrameSamples = createFrameSamples();

let debugVisible = false, fpsFrames = 0, fpsTime = 0, fps = 0;

const debugOption = document.getElementById('opt-debug');

function setDebugVisible(visible) {
    if (debugVisible === visible) return;
    debugVisible = visible;
    debugFrameSamples.reset();
    debugEl.style.display = visible ? 'block' : 'none';
    document.body.classList.toggle('debug-visible', visible);
    debugOption?.setAttribute('aria-pressed', String(visible));
    const value = document.getElementById('opt-debug-value');
    if (value) value.textContent = visible ? 'Ligado' : 'Desligado';
}

function updateDebug(rawDt) {
    fpsFrames++; fpsTime += rawDt;
    if (fpsTime < 0.25) return;
    fps = Math.round(fpsFrames / fpsTime);
    fpsFrames = 0; fpsTime = 0;
    if (!debugVisible) return;
    const frameSample = debugFrameSamples.summary();
    const meshStats=world.meshQueue?.stats;
    const meshText=meshStats?`Mesher workers: ${meshStats.busy}/${meshStats.workers} ocupados | HIGH ${meshStats.high} (+${meshStats.highReady} prontas) | NORMAL ${meshStats.normal} (+${meshStats.normalReady} prontas) | obsoletas ${meshStats.stale} | média ${meshStats.averageMs.toFixed(1)} ms`:'Mesher síncrono';
    const sampleText = frameSample ? `${frameSample.frames} quadros / ${frameSample.seconds.toFixed(1)} s | FPS médio ${frameSample.fps.toFixed(1)} | p95 ${frameSample.p95.toFixed(1)} ms | >50 ms: ${frameSample.slow}` : 'aguardando quadros';
    // Linha do coordenador: núcleos, workers ativos/alvo, modo de vazão e
    // quantos jobs NORMAL foram adiados. Compacta para caber no F3.
    let workerLine = '';
    try {
        workerLine = getWorkerCoordinator().formatTelemetry();
    } catch { workerLine = 'Workers: indisponível'; }
    if (document.body.classList.contains('touch-mode')) {
        debugEl.textContent = `Diagnóstico | FPS: ${fps}
${sampleText}
Filas: geração ${world.genQueue.length} | malha ${world.meshPending??world.dirty.size} | GLSL ${renderer.info.programs?.length??0}
${meshText}
CPU ${perf.avg.toFixed(1)} ms | malha ${world.lastMeshMs.toFixed(1)} ms | luz ${world.lastLightMs.toFixed(1)} ms
Escala ${gfx.scale.toFixed(2)} (${gfx.auto ? 'auto' : 'manual'})
${workerLine}`;
        return;
    }
    const p = player.pos;
    const target = currentHit
        ? `${BLOCKS[currentHit.type].name} (${currentHit.x}, ${currentHit.y}, ${currentHit.z})`
        : '—';
    const tt = currentHit ? getBreakTime(currentHit.type, inventory.slots[selectedSlot]).toFixed(2) + 's' : '—';
    debugEl.textContent =
`Voxel Sandbox — Parte 11 (Mares)
Amostra recente: ${sampleText}
FPS: ${fps} | Água: ${world.water.headInWater ? 'Mergulhado' : (world.water.feetInWater ? 'Cintura' : 'Não')}
Nuvens: ${worldClouds.cells} células (de ${WORLD_CLOUD_CONFIG.gridSize * WORLD_CLOUD_CONFIG.gridSize}) | altura ${WORLD_CLOUD_CONFIG.height}
Seed: ${SEED}
XYZ: ${p.x.toFixed(2)} ${p.y.toFixed(2)} ${p.z.toFixed(2)}
Chunk: ${floorDiv(p.x, CHUNK_SIZE)}, ${floorDiv(p.z, CHUNK_SIZE)}
Chunks: ${world.chunks.size} | fila geração: ${world.genQueue.length} | fila malha: ${world.meshPending??world.dirty.size} | programas GLSL: ${renderer.info.programs?.length??0}
${meshText}
No chão: ${player.onGround}
Hora do mundo: ${worldClock.format()} (tempo ${worldClock.time.toFixed(3)}) | sol ${worldSky.elevation.toFixed(2)} | luz do dia ${worldSky.day.toFixed(2)}
Alvo: ${target} | tempo p/ quebrar: ${tt}
Mineração: ${Math.round(mining.progress * 100)}% | Drops no mundo: ${itemEntities.length} | Fornos: ${furnaces.size} | Baús: ${chests.size}
Item na mão: ${selectedItemText()}
Vida ${health} | Fome ${hunger} | Fôlego ${breath} | Saturação ${saturation.toFixed(1)} | Exaustão ${exhaustion.toFixed(2)}
CPU/quadro: média ${perf.avg.toFixed(1)} ms | pior ${perf.worstShown.toFixed(1)} ms | mesherMs ${world.lastMeshMs.toFixed(1)} ms | luz ${world.lastLightMs.toFixed(1)} ms | último save: ${perf.buildMs.toFixed(1)} ms
Última pausa >60 ms: ${perf.lastLong}
${workerLine}
Desenho: ${renderer.info.render.calls} chamadas | ${(renderer.info.render.triangles / 1000).toFixed(0)}k triângulos | escala de render ${gfx.scale.toFixed(2)} (${gfx.auto ? 'auto' : 'manual'}) · resolução ${resolutionLabel(resolutionMode)} · F4 muda`;
}

// Escritas vindas de fora: o binding mora aqui e o setter é a porta.
export function setLOOK_SENSITIVITY(valor) { LOOK_SENSITIVITY = valor; }
export function setHurtFlash(valor) { hurtFlash = valor; }
export function setInputBindings(valor) { inputBindings = valor; }
export function setInventoryUnlockPending(valor) { inventoryUnlockPending = valor; }
export function setInvuln(valor) { invuln = valor; }
export function setLastPointerKind(valor) { lastPointerKind = valor; }

export {
    LIE_PITCH, LOOK_SENSITIVITY, LOOK_SPEED, MAX_EVENT_DELTA, activateSlot, addExhaustion, applyAmbientLevels, applyInventoryLayout, applyTouchLayout, armorPlaceholders, armorSlotEls, beginPieceDrag, bindingCode, buildInventoryUI, buildRecipeList, cancelCraftRightDrag, chatCommandContext, chatCompleter, chatInputElement, chatNow, chatRenderSignature, chatUnlockPending, chestSlotEls, clearSuffocationFeedback, closeChat, closeInventory, completeChat, craftDragPoint, craftN, craftResult, craftRightDrag, craftSlotEls, deathEl, debugEl, debugFrameSamples, debugOption, debugVisible, die, endPieceDrag, ensureSurvivalIcons, focusSlot, focusableSlots, fps, fpsFrames, fpsTime, furnaceClick, furnaceSlotEls, getCraftingTableStation, giveBack, handleInventoryKey, handleOutputClick, hotbarEls, hotbarHtml, hoveredStack, hungerStageShown, hurtEl, hurtFlash, inputBindings, invHover, invLastClick, invMouse, invSlotEls, inventoryPlayerRotation, inventoryTouchGesture, inventoryUnlockPending, isCraftingTableOpen, invuln, lastPointerKind, movePieceDrag, onCraftDragMove, onInventoryKeyDown, onInventoryMouseDown, onInventoryMouseMove, openChat, openInventory, outSlotEl, pickChatSuggestion, playCraftingTableSound, playFootsteps, playMiningHits, quickToFurnace, recipeBook, reducedMotion, refreshSlot, regenTimer, renderChat, renderChatSuggest, renderCreativeCatalog, renderInventory, renderInventoryTouchHeld, resetRovingTabIndex, resetStats, restoreTouchFullscreen, setAriaLabel, setCraftingGridChangeHandler, setDebugVisible, setFingerAim, setRecipeBookOpen, setTouchEditing, soundEngine, starveTimer, submitChat, suffocationFeedback, survivalIcons, syncHungerWarning, syncSuffocationFeedback, takeDamage, throwStack, touchDrag, touchLookScale, touchNdc, touchRaycaster, touchScale, uiShown, updateAmbient, updateArmorUI, updateBreathUI, updateDebug, updateEating, updateHotbarUI, updateInventoryFloaters, updateCraftingTableLook, updateSurvival, updateSurvivalIcons, updateSurvivalUI,
};
