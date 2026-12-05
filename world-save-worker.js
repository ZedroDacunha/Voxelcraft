import { encodeSaveSnapshot } from './world-save-codec.js';
import { createWorldSaveLock } from './world-save-lock.js';
import { openDatabase } from './world-storage.js';
import { META_PREFIX } from './world-list-store.js';

/** Mesmo codec v1 e mesma transação de lease, backup e principal. */
export function createSaveWorkerHandler({ post, open = openDatabase }) {
    let busy = false;
    return async ({ data: message }) => {
        if (message?.type !== 'SAVE') return;
        const { id, snapshot, saveKey, backupKey, tabId, worldId, preservePrevious, saveToken } = message;
        if (busy) {
            post({ type: 'SAVE_ERROR', id, error: { name: 'Error', message: 'Worker ocupado' } });
            return;
        }
        busy = true;
        try {
            post({ type: 'SAVE_STARTED', id });
            const data = encodeSaveSnapshot(snapshot);
            const lock = createWorldSaveLock({ openDatabase: open, saveKey, backupKey, tabId, borrowed: true });
            const wrote = await lock.write(data, { preservePrevious, saveToken,
                metaKey: worldId ? META_PREFIX + worldId : undefined });
            // Devolve só a data, não clona novamente o save gigante.
            post({ type: 'SAVE_SUCCESS', id, wrote, time: data.time });
        } catch (error) {
            post({ type: 'SAVE_ERROR', id, error: { name: error?.name ?? 'Error', message: error?.message ?? String(error), code: error?.code } });
        } finally { busy = false; }
    };
}

if (typeof WorkerGlobalScope !== 'undefined' && self instanceof WorkerGlobalScope) {
    self.onmessage = createSaveWorkerHandler({ post: message => self.postMessage(message) });
}
