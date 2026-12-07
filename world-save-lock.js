export function isQuotaExceededError(error) {
    return error?.name === 'QuotaExceededError' || error?.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
        error?.code === 22 || error?.code === 1014;
}

// Lease de escrita por mundo. Todas as decisões de posse e gravação passam
// por transações readwrite para impedir que duas abas sobrescrevam o mesmo save.
export function createWorldSaveLock({
    openDatabase,
    saveKey,
    backupKey,
    tabId,
    ttl = 30000,
    heartbeatMs = 5000,
    borrowed = false,
    onLost = () => {},
    onError = () => {},
}) {
    const lockKey = `${saveKey}-writer-lock`;
    let owned = false;
    let heartbeatTimer = null;
    let heartbeatRunning = false;

    function stopHeartbeat() {
        if (heartbeatTimer !== null) clearInterval(heartbeatTimer);
        heartbeatTimer = null;
    }

    async function transact(action) {
        const db = await openDatabase();
        return new Promise((resolve, reject) => {
            const tx = db.transaction('worlds', 'readwrite');
            const store = tx.objectStore('worlds');
            let value;
            let failed = false;
            const request = store.get(lockKey);

            // Um erro pode vir de dois lugares: da própria `action` (síncrona) ou de
            // um request criado por ela e resolvido depois (o `preservePrevious` grava
            // dentro de um `onsuccess`). O navegador engole exceção que escapa de um
            // handler de evento — a transação então commita sem gravar e o save seria
            // dado como bem-sucedido. Por isso `fail` é exposto à `action`: qualquer
            // erro no caminho assíncrono aborta a transação e rejeita.
            const fail = (error) => {
                if (failed) return;
                failed = true;
                try { tx.abort(); } catch {}
                try { db.close(); } catch {}
                reject(error);
            };

            request.onsuccess = () => {
                try { value = action(store, request.result, fail); }
                catch (error) { fail(error); }
            };
            request.onerror = () => {
                fail(request.error || new Error('Falha ao verificar o bloqueio do save.'));
            };
            tx.oncomplete = () => { db.close(); if (!failed) resolve(value); };
            // O error do request sobe até a transação antes de tx.error
            // necessariamente estar preenchido (quota, por exemplo). Não
            // transforme o DOMException original em um erro genérico.
            tx.onerror = event => {
                fail(event?.target?.error || tx.error || new Error('Falha na transação do save.'));
            };
            tx.onabort = () => {
                db.close();
                if (!failed) reject(tx.error || new Error('Falha na transação do save.'));
            };
        });
    }

    async function heartbeat() {
        if (!owned || heartbeatRunning) return;
        heartbeatRunning = true;
        try {
            const refreshed = await transact((store, lease) => {
                if (lease?.id !== tabId) return false;
                store.put({ ...lease, id: tabId, heartbeat: Date.now() }, lockKey);
                return true;
            });
            if (!refreshed) loseOwnership();
        } catch (error) {
            loseOwnership();
            onError(error);
        } finally {
            heartbeatRunning = false;
        }
    }

    function loseOwnership() {
        if (!owned) return;
        owned = false;
        stopHeartbeat();
        onLost();
    }

    function startHeartbeat() {
        stopHeartbeat();
        heartbeatTimer = setInterval(heartbeat, heartbeatMs);
    }

    async function acquire() {
        const acquired = await transact((store, lease) => {
            const expired = !lease || !Number.isFinite(lease.heartbeat) || Date.now() - lease.heartbeat > ttl;
            if (!expired && lease.id !== tabId) return false;
            store.put({ id: tabId, heartbeat: Date.now() }, lockKey);
            return true;
        });
        const wasOwned = owned;
        owned = acquired;
        if (owned) startHeartbeat();
        else {
            stopHeartbeat();
            if (wasOwned) onLost();
        }
        return owned;
    }

    async function write(data, { preservePrevious = false, deleteKey, metaKey, saveToken } = {}) {
        // O worker não adquire lease nem inicia heartbeat: só usa a posse
        // conferida na mesma transação que grava. Token evita duplicar backup
        // se a transação terminou mas a confirmação do worker se perdeu.
        if (!owned && !borrowed) return false;
        return transact((store, lease, fail) => {
            if (lease?.id !== tabId) return false;
            if (saveToken && lease.saveToken === saveToken) return true;
            const writePrimary = () => {
                store.put(data, saveKey);
                if (deleteKey) store.delete(deleteKey);
                store.put({ id: tabId, heartbeat: Date.now(), ...(saveToken ? { saveToken } : {}) }, lockKey);
                if (metaKey) {
                    const meta = store.get(metaKey);
                    meta.onsuccess = () => {
                        try {
                            if (meta.result) store.put({ ...meta.result, lastSavedAt: data.time }, metaKey);
                        } catch (error) { fail(error); }
                    };
                }
            };
            if (preservePrevious && backupKey) {
                const previous = store.get(saveKey);
                previous.onsuccess = () => {
                    try {
                        if (previous.result !== undefined) store.put(previous.result, backupKey);
                        writePrimary();
                    } catch (error) {
                        // Sem isso a exceção sairia do handler, a transação commitaria
                        // sem gravar e o manager registraria o save como concluído.
                        fail(error);
                    }
                };
                return true;
            }
            writePrimary();
            return true;
        }).then(wrote => {
            if (!wrote) loseOwnership();
            return wrote;
        });
    }

    async function writeWithQuotaRecovery(data, options = {}) {
        try { return await write(data, options); }
        catch (error) {
            if (!isQuotaExceededError(error)) throw error;
            // Existe um único backup rotativo por mundo. Só o removemos se
            // o principal era conhecido como válido; importados/rejeitados e
            // outros mundos jamais são candidatos. Lease conferido na limpeza.
            if (options.preservePrevious && backupKey) {
                const cleaned = await transact((store, lease) => {
                    if (lease?.id !== tabId) return false;
                    if (options.saveToken && lease.saveToken === options.saveToken) return true;
                    store.delete(backupKey);
                    return true;
                });
                if (!cleaned) { loseOwnership(); return false; }
            }
            // Transação separada libera espaço antes da tentativa única.
            // Não recria o backup que acabamos de remover.
            return write(data, { ...options, preservePrevious: false });
        }
    }

    async function release() {
        stopHeartbeat();
        if (!owned) return false;
        owned = false;
        try {
            return await transact((store, lease) => {
                if (lease?.id !== tabId) return false;
                store.delete(lockKey);
                return true;
            });
        } catch (error) {
            onError(error);
            return false;
        }
    }

    return {
        acquire,
        write,
        writeWithQuotaRecovery,
        release,
        get isOwned() { return owned; },
    };
}
