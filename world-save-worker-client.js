import { transferableSaveSnapshot } from './world-save-codec.js';

export function createSaveWorkerClient({
    workerFactory = () => new Worker(new URL('./world-save-worker.js', import.meta.url), { type: 'module' }),
    timeoutMs = 10000, onStarted = () => {},
} = {}) {
    let worker = null, pending = null, disabled = false, nextId = 0;
    const destroy = () => { if (worker) worker.terminate(); worker = null; };
    function settle(error, result) {
        if (!pending) return;
        const job = pending;
        pending = null;
        clearTimeout(job.timer);
        if (error) job.reject(error); else job.resolve(result);
    }
    function fail(error) {
        disabled = true;
        destroy();
        settle(error instanceof Error ? error : new Error('Worker de save indisponível'));
    }
    function ensure() {
        if (disabled) return false;
        if (worker) return true;
        try {
            worker = workerFactory();
            worker.onmessage = ({ data }) => {
                if (!pending || data?.id !== pending.id) return;
                if (data.type === 'SAVE_STARTED') onStarted();
                else if (data.type === 'SAVE_SUCCESS') settle(null, data);
                else if (data.type === 'SAVE_ERROR') {
                    const error = new Error(data.error?.message);
                    error.name = data.error?.name ?? 'Error';
                    error.code = data.error?.code;
                    fail(error);
                }
            };
            worker.onerror = event => { event.preventDefault?.(); fail(new Error(event.message || 'Falha no Worker')); };
            worker.onmessageerror = () => fail(new Error('Resposta ilegível do Worker'));
            return true;
        } catch (error) { fail(error); return false; }
    }
    function save(message, snapshot, critical = false) {
        if (pending) return Promise.reject(new Error('Já há um save em andamento'));
        if (!ensure()) return Promise.reject(new Error('Worker de save indisponível'));
        return new Promise((resolve, reject) => {
            const id = ++nextId;
            pending = { id, resolve, reject, timer: setTimeout(() => fail(new Error('Timeout no Worker de save')), critical ? 1200 : timeoutMs) };
            try {
                const packet = transferableSaveSnapshot(snapshot);
                worker.postMessage({ ...message, type: 'SAVE', id, snapshot: packet.snapshot }, packet.transfer);
            } catch (error) { fail(error); }
        });
    }
    function expedite() {
        if (!pending) return;
        clearTimeout(pending.timer);
        pending.timer = setTimeout(() => fail(new Error('Timeout no flush de save')), 1200);
    }
    return { save, expedite, close: () => fail(new Error('Worker encerrado')), get available() { return !disabled; } };
}
