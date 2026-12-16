// Planeja uma subida vertical e depois horizontal de até um bloco. As amostras
// incluem o corpo inteiro; canOccupy e canStand são fornecidos pelo mundo.
function writeStep(out,position,x,y,z,descending) {
    const step=out??{from:{},to:{}};
    step.from.x=position.x;step.from.y=position.y;step.from.z=position.z;
    step.to.x=x;step.to.y=y;step.to.z=z;step.time=0;
    if(descending||out)step.descending=descending;
    return step;
}
export function planZombieStep(position, direction, canOccupy, canStand, out=null) {
    if (!position || !direction || typeof canOccupy !== 'function' || typeof canStand !== 'function' ||
        !Number.isFinite(position.x)||!Number.isFinite(position.y)||!Number.isFinite(position.z)||
        !Number.isFinite(direction.x)||!Number.isFinite(direction.z)) return null;
    const length = Math.hypot(direction.x, direction.z);
    if (length < 1e-6) return null;
    const dx = direction.x / length, dz = direction.z / length;
    const tx=position.x+dx*.8,ty=position.y+1,tz=position.z+dz*.8;
    if(!canStand(tx,ty,tz))return null;
    // Subida primeiro, sem subir através de teto; depois move sobre a borda.
    for (let i = 1; i <= 8; i++) {
        if (!canOccupy(position.x, position.y + i / 8, position.z)) return null;
        if (!canOccupy(position.x + dx * .8 * i / 8, ty, position.z + dz * .8 * i / 8)) return null;
    }
    return writeStep(out,position,tx,ty,tz,false);
}

// Sai da borda na altura atual e só então desce até apoio um bloco abaixo.
export function planZombieDescent(position, direction, canOccupy, canStand, out=null) {
    if (!position || !direction || typeof canOccupy !== 'function' || typeof canStand !== 'function' ||
        !Number.isFinite(position.x)||!Number.isFinite(position.y)||!Number.isFinite(position.z)||
        !Number.isFinite(direction.x)||!Number.isFinite(direction.z)) return null;
    const length = Math.hypot(direction.x, direction.z);
    if (length < 1e-6) return null;
    const dx = direction.x / length, dz = direction.z / length;
    const tx=position.x+dx*.8,ty=position.y-1,tz=position.z+dz*.8;
    if(!canStand(tx,ty,tz))return null;
    for (let i = 1; i <= 8; i++) {
        if (!canOccupy(position.x + dx * .8 * i / 8, position.y, position.z + dz * .8 * i / 8)) return null;
        if (!canOccupy(tx, position.y - i / 8, tz)) return null;
    }
    return writeStep(out,position,tx,ty,tz,true);
}

export function zombieStepPosition(step, progress, out=null) {
    const p = Math.max(0, Math.min(1, progress));
    const result=out??{};
    if(p===1){result.x=step.to.x;result.y=step.to.y;result.z=step.to.z;return result;}
    const vertical = step.descending ? Math.max(0, (p - .55) / .45) : Math.min(1, p / .45);
    const forward = step.descending ? Math.min(1, p / .55) : Math.max(0, (p - .45) / .55);
    result.x=step.from.x+(step.to.x-step.from.x)*forward;
    result.y=step.from.y+(step.to.y-step.from.y)*vertical;
    result.z=step.from.z+(step.to.z-step.from.z)*forward;
    return result;
}

// Curvas visuais não modificam o trajeto físico validado pelo planejador.
export const ZOMBIE_LANDING_TIME = .10;
export const ZOMBIE_STEP_VISUAL_TIME = .16;
export function zombieStepVisualY(step, progress) {
    const p = Math.max(0, Math.min(1, progress));
    const t = step.descending ? Math.max(0, (p - .55) / .45) : Math.min(1, p / .45);
    // Sobe com impulso e desacelera; desce acelerando e freia no contato.
    // A janela de 160 ms suaviza o meio do movimento sem atrasar o pé na borda.
    const span = ZOMBIE_STEP_VISUAL_TIME / (.65 * .45);
    const blend = Math.min(1, span);
    const eased = t * t * (3 - 2 * t);
    const vertical = t + (eased - t) * blend;
    return step.from.y + (step.to.y - step.from.y) * vertical;
}
export function zombieLandingDip(elapsed) {
    const p = Math.max(0, Math.min(1, elapsed / ZOMBIE_LANDING_TIME));
    return p <= 0 || p >= 1 ? 0 : .055 * Math.sin(Math.PI * p);
}
