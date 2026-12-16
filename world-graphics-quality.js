export const QUALITY_MODES = Object.freeze(['auto', 'max', 1, 0.75, 0.5]);

const SLOW_SECONDS = 2.75;
const FAST_SECONDS = 5.5;
const EPSILON = 1e-6;

export function createWorldGraphicsQuality({ max, min = 0.5, notify = () => {} }) {
    const state = {
        auto: true, max: Math.max(min, max), min, scale: Math.max(min, max),
        slow: 0, fast: 0, lastFps: null, noGain: 0, pending: null,
        fxaaEmergency: false, headroom: false, headroomFast: 0, headroomSlow: 0,
        locked: false,
    };
    let qualityIndex = 0;

    function setScale(value) {
        state.scale = Math.max(state.min, Math.min(state.max, value));
        state.pending = state.scale;
    }

    function resetTiming() {
        state.slow = state.fast = state.headroomFast = state.headroomSlow = 0;
        state.lastFps = null;
    }

    // elapsed é a janela real de FPS em segundos; suspensões não contam.
    function adapt(fpsNow, cpuMs, isHidden = false, elapsed = 1, { lockScale = false } = {}) {
        if (isHidden || !Number.isFinite(fpsNow) || !Number.isFinite(cpuMs) ||
            fpsNow < 0 || cpuMs < 0 || !Number.isFinite(elapsed) || elapsed <= 0 || elapsed > 2) {
            resetTiming();
            state.headroom = false;
            return;
        }
        if (state.locked !== lockScale) {
            state.locked = lockScale;
            resetTiming();
            state.noGain = 0;
            state.auto = QUALITY_MODES[qualityIndex] === 'auto';
        }
        const gpuBound = cpuMs < 0.6 * 1000 / Math.max(fpsNow, 1);
        // Margem de FPS e CPU é um proxy, não uma medição direta da GPU.
        if (fpsNow >= 58 && gpuBound) {
            state.headroomSlow = 0;
            state.headroomFast = Math.min(FAST_SECONDS, state.headroomFast + elapsed);
            if (state.headroomFast >= FAST_SECONDS) state.headroom = true;
        } else if (fpsNow < 55 || !gpuBound) {
            state.headroomFast = 0;
            state.headroomSlow = Math.min(SLOW_SECONDS, state.headroomSlow + elapsed);
            if (state.headroomSlow >= SLOW_SECONDS) state.headroom = false;
        } else {
            state.headroomFast = state.headroomSlow = 0;
        }
        if (QUALITY_MODES[qualityIndex] !== 'auto') return;

        if (fpsNow < 55 && gpuBound) {
            state.fast = 0;
            state.slow += elapsed;
            if (state.slow < SLOW_SECONDS) return;
            state.slow = 0;
            if (lockScale || !state.auto) {
                state.fxaaEmergency = true;
                return;
            }
            if (state.lastFps !== null) {
                state.noGain = fpsNow < state.lastFps * 1.1 ? state.noGain + 1 : 0;
                state.lastFps = null;
                if (state.noGain >= 3) {
                    state.auto = false;
                    state.fxaaEmergency = true;
                    notify('Escala mantida: FPS não melhorou com menos resolução; verifique aceleração gráfica');
                    return;
                }
            }
            if (state.scale > state.min + EPSILON) {
                state.lastFps = fpsNow;
                setScale(state.scale - 0.15);
            }
            if (state.scale <= state.min + EPSILON) state.fxaaEmergency = true;
        } else if (fpsNow >= 58) {
            state.slow = 0;
            state.lastFps = null;
            state.noGain = 0;
            if (!state.fxaaEmergency && (!state.auto || lockScale || state.scale >= state.max - EPSILON)) {
                state.fast = 0;
                return;
            }
            state.fast += elapsed;
            if (state.fast < FAST_SECONDS) return;
            state.fast = 0;
            // Restaura FXAA antes de subir o DPR.
            if (state.fxaaEmergency) state.fxaaEmergency = false;
            else if (state.auto && !lockScale) setScale(state.scale + 0.1);
        } else {
            state.slow = state.fast = 0;
        }
    }

    function applyMode(mode, quiet = false) {
        state.noGain = 0;
        resetTiming();
        state.fxaaEmergency = false;
        state.headroom = false;
        if (mode === 'auto') {
            state.auto = true;
            setScale(state.max);
            if (!quiet) notify('Qualidade: automática');
            return;
        }
        state.auto = false;
        setScale(mode === 'max' ? state.max : mode);
        if (!quiet) notify('Qualidade: ' + (mode === 'max' ? 'máxima' : Math.round(mode * 100) + '%'));
    }

    function cycle() {
        qualityIndex = (qualityIndex + 1) % QUALITY_MODES.length;
        applyMode(QUALITY_MODES[qualityIndex]);
        return QUALITY_MODES[qualityIndex];
    }

    function setMode(mode, { quiet = false } = {}) {
        const index = QUALITY_MODES.indexOf(mode);
        if (index < 0) return false;
        qualityIndex = index;
        applyMode(mode, quiet);
        return true;
    }

    function setMax(max) {
        if (!Number.isFinite(max) || max <= 0) return false;
        const next = Math.max(state.min, max);
        if (next === state.max) return false;
        const old = state.max;
        state.max = next;
        const mode = QUALITY_MODES[qualityIndex];
        if (mode === 'max' || (mode === 'auto' && state.scale === old)) setScale(next);
        else setScale(mode === 'auto' ? state.scale : mode);
        resetTiming();
        state.noGain = 0;
        if (mode === 'auto') state.auto = true;
        return true;
    }

    function consumePending() {
        const pending = state.pending;
        state.pending = null;
        return pending;
    }

    return {
        get auto() { return state.auto; },
        get scale() { return state.scale; },
        get mode() { return QUALITY_MODES[qualityIndex]; },
        get fxaaAllowed() { return QUALITY_MODES[qualityIndex] !== 'auto' || !state.fxaaEmergency; },
        get headroom() { return state.headroom; },
        setMax, adapt, resetTiming, consumePending, cycle, setMode,
    };
}
