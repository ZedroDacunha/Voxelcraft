/**
 * Pede pointer lock com fallback para navegadores sem unadjustedMovement.
 * A promessa resolve true somente quando o lock é confirmado; falhas,
 * ausência da API ou timeout resolvem false para a UI poder reagir.
 */
export function createPointerLockRequester({
    element,
    doc = element?.ownerDocument,
    setTimeout: schedule = globalThis.setTimeout,
    clearTimeout: cancel = globalThis.clearTimeout,
    timeoutMs = 1500,
    warn = () => {},
}) {
    if (!element || !doc || typeof element.requestPointerLock !== 'function') {
        return async () => false;
    }

    return function requestPointerLock() {
        if (doc.pointerLockElement === element) return Promise.resolve(true);

        return new Promise(resolve => {
            let settled = false;
            let timer = null;

            const cleanup = () => {
                doc.removeEventListener('pointerlockchange', onChange);
                doc.removeEventListener('pointerlockerror', onError);
                if (timer !== null) cancel(timer);
            };
            const finish = ok => {
                if (settled) return;
                settled = true;
                cleanup();
                resolve(ok);
            };
            const onChange = () => {
                if (doc.pointerLockElement === element) finish(true);
            };
            const onError = () => finish(false);

            doc.addEventListener('pointerlockchange', onChange);
            doc.addEventListener('pointerlockerror', onError);
            timer = schedule(() => finish(doc.pointerLockElement === element), timeoutMs);

            const reject = (error, options) => {
                if (options && error?.name === 'NotSupportedError') {
                    attempt(undefined);
                    return;
                }
                warn('Não foi possível capturar o mouse:', error);
                finish(false);
            };
            const attempt = options => {
                let result;
                try {
                    result = options ? element.requestPointerLock(options) : element.requestPointerLock();
                } catch (error) {
                    reject(error, options);
                    return;
                }
                if (result && typeof result.then === 'function') {
                    result.then(() => finish(true), error => reject(error, options));
                }
            };

            attempt({ unadjustedMovement: true });
        });
    };
}

/** Reset de intenção de controle, sem DOM, independente do binding escolhido. */
export function resetInputState(state) {
    for (const key of ['moveForward', 'moveBackward', 'moveLeft', 'moveRight',
        'jumpHeld', 'swimStrokeLocked', 'isSprinting', 'wantToCrouch', 'leftHeld', 'mouseLeftHeld']) {
        state[key] = false;
    }
    state.pressedKeys?.clear();
    if (state.mining) Object.assign(state.mining, { active: false, progress: 0, cooldown: 0 });
    if (state.eat) Object.assign(state.eat, { active: false, progress: 0, lastStage: 0 });
    return state;
}

/** O alvo do lock é o elemento realmente passado ao PointerLockControls.
 * A perda de foco não depende de um keyup que talvez nunca chegue. */
export function bindInputFocusReset({ win, doc, lockElement, reset }) {
    const hidden = () => { if (doc.visibilityState === 'hidden') reset(); };
    const unlocked = () => { if (doc.pointerLockElement !== lockElement) reset(); };
    win.addEventListener('blur', reset);
    doc.addEventListener('visibilitychange', hidden);
    doc.addEventListener('pointerlockchange', unlocked);
    return () => {
        win.removeEventListener('blur', reset);
        doc.removeEventListener('visibilitychange', hidden);
        doc.removeEventListener('pointerlockchange', unlocked);
    };
}
