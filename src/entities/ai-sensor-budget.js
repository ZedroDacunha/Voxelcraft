// Orçamento compartilhado das sondagens caras da IA. Sem dependências e sem
// alocações no caminho quente: os contadores são escalares e o frame é externo.
export const AI_SENSOR_BUDGET = Object.freeze({
    los: 18,
    volume: 2,
});
let currentFrame = -1;
let losUsed = 0;
let volumeUsed = 0;

export function beginAiSensorFrame(frameId) {
    if (frameId === currentFrame) return false;
    currentFrame = frameId;
    losUsed = 0;
    volumeUsed = 0;
    return true;
}

export function tryConsumeSensorBudget(priority = 'normal', kind = 'los') {
    if (kind !== 'los' && kind !== 'volume') return false;
    const limit = AI_SENSOR_BUDGET[kind];
    const used = kind === 'los' ? losUsed : volumeUsed;
    const reserve = kind === 'volume' || priority === 'critical' ? 0 : priority === 'high' ? Math.ceil(limit * .10) : Math.ceil(limit * .25);
    if (used >= limit - reserve) return false;
    if (kind === 'los') losUsed++;
    else volumeUsed++;
    return true;
}

export function isLosCacheValid(now, until, cachedRevision, revision,
    cachedX, cachedY, cachedZ, x, y, z,
    cachedFromX, cachedFromY, cachedFromZ, fromX, fromY, fromZ, tolerance = .35) {
    return now < until && cachedRevision === revision &&
        Math.abs(cachedX - x) < tolerance &&
        Math.abs(cachedY - y) < tolerance &&
        Math.abs(cachedZ - z) < tolerance &&
        Math.abs(cachedFromX - fromX) < tolerance &&
        Math.abs(cachedFromY - fromY) < tolerance &&
        Math.abs(cachedFromZ - fromZ) < tolerance;
}

export function shouldRunStaggeredTick(entityId, tickCounter, intervalTicks) {
    if (!Number.isFinite(intervalTicks) || intervalTicks <= 0) return true;
    const interval = Math.max(1, Math.floor(intervalTicks));
    const id = Math.abs(Math.trunc(entityId)) || 0;
    return ((Math.floor(tickCounter) + id) % interval) === 0;
}

export function getAiSensorBudgetUsage() {
    return { frame: currentFrame, los: losUsed, volume: volumeUsed };
}
