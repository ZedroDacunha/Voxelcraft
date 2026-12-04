// Regras do experimento; o caminho é limitado ao terreno plano neste recorte.
export * from './world-zombie-awareness.js';
export * from './world-zombie-combat.js';
export * from './world-zombie-navigation.js';
export * from './world-zombie-pursuit.js';

import { zombieNoticesPlayer } from './world-zombie-awareness.js';
import { ZOMBIE_ATTACK_DAMAGE, ZOMBIE_ATTACK_INTERVAL, zombieAttackInReach } from './world-zombie-combat.js';
import { zombiePursuitStep } from './world-zombie-pursuit.js';
import { zombieFindPath } from './world-zombie-navigation.js';
import { dyingPoseFor, KNOCK_TIME } from './world-creature-base.js';
import { KNOCKBACK_DISTANCE } from './world-mob-hit.js';
import { planZombieStep, planZombieDescent, zombieStepPosition, zombieStepVisualY, zombieLandingDip, ZOMBIE_LANDING_TIME } from './world-zombie-step.js';

// Orientação e passada são independentes do relógio de animação e da colisão.
const PI = Math.PI, TAU = 2 * PI;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
export const ZOMBIE_HEAD_LIMIT = 55 * PI / 180;
export const ZOMBIE_BANK_LIMIT = 6 * PI / 180;
export const ZOMBIE_PATROL_TURN = 3.2;
export const ZOMBIE_CHASE_TURN = 6.5;
export function zombieWrapAngle(a) { return Math.atan2(Math.sin(a), Math.cos(a)); }
export function zombieDampAngle(current, target, rate, dt) {
    return zombieWrapAngle(current + zombieWrapAngle(target - current) * (1 - Math.exp(-rate * dt)));
}
const damp = (value, target, rate, dt) => value + (target - value) * (1 - Math.exp(-rate * dt));
export function zombieTurnSpeedScale(delta) {
    const error = Math.abs(zombieWrapAngle(delta));
    return 1 - .85 * clamp((error - PI / 4) / (PI * .75), 0, 1);
}

// A busca é plana; subida e descida locais de um bloco exigem espaço e apoio.
export function createZombieTest({ model, position, canStand, canOccupy = () => false, speed = 0.55, chaseSpeed = 1, onHit = () => {}, onDeathComplete = () => {} }) {
    const state = { x: position.x, y: position.y, z: position.z, heading: Math.PI, time: 0, turnTime: 4, attention: 0, noticing: false, attackTime: -1, attackCooldown: 0, hitDone: false, health: 20, dying: false, bodyOffset: 0.9, hurtTime: 0, dieTime: 0, removed: false, jump: null, knock: null, chaseTime: 0,
        targetYaw: PI, patrolYaw: PI, headYaw: 0, headPitch: 0, turnRate: 0, bank: 0, twist: 0,
        moveSpeed: 0, gaitPhase: 0, gaitAmplitude: 0, visualY: position.y, visualStepOffsetY: 0,
        stepPitch: 0, stepImpulse: 0, landingTime: ZOMBIE_LANDING_TIME, landingDip: 0 };
    let route = [], routeGoal = null, retry = 0;
    const pose = { phase: 0, amplitude: 0, bank: 0, twist: 0, headPitch: 0, stepPitch: 0, stepImpulse: 0, landingDip: 0, hurt: 0 };
    function orient(dt, desired, look, pitch, chase, turnBody = true) {
        const previous = state.heading;
        const relative = clamp(zombieWrapAngle(look - previous), -ZOMBIE_HEAD_LIMIT, ZOMBIE_HEAD_LIMIT);
        const absoluteHead = previous + damp(state.headYaw, relative, chase ? 15 : 10, dt);
        if (turnBody) state.heading = zombieDampAngle(previous, desired, chase ? ZOMBIE_CHASE_TURN : ZOMBIE_PATROL_TURN, dt);
        state.headYaw = clamp(zombieWrapAngle(absoluteHead - state.heading), -ZOMBIE_HEAD_LIMIT, ZOMBIE_HEAD_LIMIT);
        state.headPitch = damp(state.headPitch, clamp(pitch, -.28, .28), 9, dt);
        state.turnRate = damp(state.turnRate, zombieWrapAngle(state.heading - previous) / dt, 10, dt);
    }
    function present(dt, distance, walking, stepping = false) {
        const actualSpeed = distance / dt;
        const stride = 1.1 + .45 * state.attention;
        state.gaitPhase = (state.gaitPhase + distance * TAU / stride) % (TAU * 2);
        state.gaitAmplitude = damp(state.gaitAmplitude, walking ? clamp(actualSpeed / Math.max(.01, speed + (chaseSpeed - speed) * state.attention), 0, 1) : 0, walking ? 10 : 9, dt);
        state.bank = damp(state.bank, walking ? clamp(-state.turnRate * actualSpeed * .055, -ZOMBIE_BANK_LIMIT, ZOMBIE_BANK_LIMIT) : 0, 9, dt);
        state.twist = damp(state.twist, walking ? clamp(state.turnRate * .035, -.13, .13) : 0, 10, dt);
        state.landingTime = Math.min(ZOMBIE_LANDING_TIME, state.landingTime + dt);
        state.landingDip = zombieLandingDip(state.landingTime);
        if (!stepping) {
            state.visualStepOffsetY = damp(state.visualStepOffsetY, 0, 22, dt);
            state.stepPitch = damp(state.stepPitch, 0, 13, dt);
            state.stepImpulse = damp(state.stepImpulse, 0, 13, dt);
        }
        state.visualY = state.y + state.visualStepOffsetY - state.landingDip;
        model.root.position.set(state.x, state.visualY, state.z);
        model.root.rotation.y = state.heading;
        pose.phase = state.gaitPhase; pose.amplitude = state.gaitAmplitude;
        pose.bank = state.bank; pose.twist = state.twist; pose.headPitch = state.headPitch;
        pose.stepPitch = state.stepPitch; pose.stepImpulse = state.stepImpulse;
        pose.landingDip = state.landingDip; pose.hurt = clamp(state.hurtTime / .22, 0, 1);
        model.animate(state.time, walking, state.attention, state.headYaw, state.attackTime, state.chaseTime, pose);
    }
    model.root.position.set(state.x, state.y, state.z);
    model.root.rotation.y = state.heading;
    return {
        state,
        hit(damage = 1, from = null) {
            if (state.dying || state.hurtTime > 0 || !Number.isFinite(damage) || damage <= 0) return null;
            state.health = Math.max(0, state.health - damage);
            state.hurtTime = .35;
            state.dying = state.health <= 0;
            state.attackTime = -1;
            state.moveSpeed = 0;
            if (!state.dying && !state.jump && Number.isFinite(from?.x) && Number.isFinite(from?.z)) {
                const dx = state.x - from.x, dz = state.z - from.z, distance = Math.hypot(dx, dz);
                if (distance > 1e-6) state.knock = { x: dx / distance, z: dz / distance, elapsed: 0 };
            }
            model.setHurt?.(true);
            return { entity: state, killed: state.dying };
        },
        update(dt, player = null) {
            if (!Number.isFinite(dt) || dt <= 0) return;
            dt = Math.min(dt, 0.05);
            if (state.dying) {
                if (state.removed) return;
                state.dieTime += dt;
                if (state.dieTime >= .22) model.setHurt?.(false);
                const pose = dyingPoseFor(state.dieTime);
                model.animateDeath?.(pose);
                if (pose.done) { state.removed = true; onDeathComplete(); }
                return;
            }
            state.hurtTime = Math.max(0, state.hurtTime - dt);
            if (state.hurtTime === 0) model.setHurt?.(false);
            state.time += dt;
            state.attackCooldown = Math.max(0, state.attackCooldown - dt);
            const oldX = state.x, oldZ = state.z;
            if (state.knock) {
                const knock = state.knock, part = Math.min(dt, KNOCK_TIME - knock.elapsed);
                const start = knock.elapsed / KNOCK_TIME, end = (knock.elapsed + part) / KNOCK_TIME;
                const distance = KNOCKBACK_DISTANCE * ((1 - start) ** 2 - (1 - end) ** 2);
                const nx = state.x + knock.x * distance, nz = state.z + knock.z * distance;
                if (canStand(nx, state.y, nz)) { state.x = nx; state.z = nz; knock.elapsed += part; }
                else knock.elapsed = KNOCK_TIME;
                if (knock.elapsed >= KNOCK_TIME - 1e-9) state.knock = null;
                state.moveSpeed = 0;
                orient(dt, state.heading, state.heading, 0, false);
                present(dt, 0, false);
                return;
            }
            if (state.jump) {
                const jump = state.jump, nextTime = Math.min(.65, jump.time + dt);
                const next = zombieStepPosition(jump, nextTime / .65);
                if (!canOccupy(next.x, next.y, next.z) || (nextTime >= .65 && !canStand(next.x, next.y, next.z))) {
                    // Se o cenário mudou, só volta quando a origem ainda é segura.
                    if (canStand(jump.from.x, jump.from.y, jump.from.z)) {
                        Object.assign(state, jump.from); state.jump = null;
                    }
                } else {
                    Object.assign(state, next); jump.time = nextTime;
                    if (nextTime >= .65) state.jump = null;
                }
                const progress = jump.time / .65;
                if (state.jump || jump.time >= .65) {
                    const visual = zombieStepVisualY(jump, progress);
                    state.visualStepOffsetY = canOccupy(state.x, visual, state.z) ? visual - state.y : 0;
                    state.stepPitch = (jump.descending ? -.045 : .18) * Math.sin(Math.PI * progress);
                    state.stepImpulse = (jump.descending ? -.20 : .60) * Math.sin(Math.PI * progress);
                    if (!state.jump && jump.descending) state.landingTime = 0;
                } else {
                    state.visualStepOffsetY = 0; state.stepPitch = 0; state.stepImpulse = 0;
                }
                const direction = Math.atan2(jump.to.x - jump.from.x, jump.to.z - jump.from.z);
                orient(dt, direction, direction, 0, state.noticing);
                state.moveSpeed = 0;
                present(dt, Math.hypot(state.x - oldX, state.z - oldZ), false, true);
                return;
            }
            const validTarget = player && Number.isFinite(player.x) && Number.isFinite(player.y) && Number.isFinite(player.z);
            const dx = validTarget ? player.x - state.x : 0;
            const dz = validTarget ? player.z - state.z : 0;
            const distance = validTarget ? Math.hypot(dx, player.y - (state.y + 1.55), dz) : Infinity;
            state.noticing = !!validTarget && zombieNoticesPlayer({ distance, hasLineOfSight: player.hasLineOfSight,
                creative: player.creative, dead: player.dead });
            state.attention = Math.max(0, Math.min(1, state.attention + dt * (state.noticing ? 1 : -1) / 1.5));
            const bounds = (x, y, z, radius, height) => ({ min: { x: x - radius, y, z: z - radius }, max: { x: x + radius, y: y + height, z: z + radius } });
            const inReach = state.noticing && player.box && zombieAttackInReach(
                bounds(state.x, state.y, state.z, .3, 1.8), player.box, player.hasLineOfSight);
            let walking = false, desiredYaw = state.patrolYaw, lookYaw = state.patrolYaw, lookPitch = 0, speedTarget = 0;
            retry = Math.max(0, retry - dt);
            if (!state.noticing) { state.attackTime = -1; route = []; routeGoal = null; }
            if (state.noticing) {
                desiredYaw = lookYaw = Math.atan2(dx, dz);
                lookPitch = -Math.atan2(player.y - (state.visualY + 1.55), Math.max(.1, Math.hypot(dx, dz)));
                if (state.attention >= 1) {
                    if (state.attackTime >= 0) {
                        const before = state.attackTime;
                        state.attackTime += dt;
                        if (!state.hitDone && before < .45 && state.attackTime >= .45) {
                            state.hitDone = true;
                            if (inReach) onHit(ZOMBIE_ATTACK_DAMAGE);
                        }
                        if (state.attackTime >= .9) state.attackTime = -1;
                    } else if (inReach && state.attackCooldown <= 0) {
                        state.attackTime = 0; state.hitDone = false;
                        state.attackCooldown = ZOMBIE_ATTACK_INTERVAL;
                    } else if (!inReach) {
                        const goalKey = `${Math.floor(player.x)},${Math.floor(player.z)}`;
                        if (routeGoal && routeGoal !== goalKey) { route = []; routeGoal = null; }
                        while (route.length && Math.hypot(route[0].x - state.x, route[0].z - state.z) < .025) route.shift();
                        const waypoint = route[0] || player;
                        desiredYaw = Math.atan2(waypoint.x - state.x, waypoint.z - state.z);
                        lookYaw = route.length ? desiredYaw : lookYaw;
                        speedTarget = chaseSpeed * zombieTurnSpeedScale(desiredYaw - state.heading);
                        state.moveSpeed = damp(state.moveSpeed, speedTarget, speedTarget > state.moveSpeed ? 7 : 14, dt);
                        let step = zombiePursuitStep({ position: state, target: waypoint, speed: state.moveSpeed, dt });
                        let nx = state.x + step.dx, nz = state.z + step.dz;
                        walking = step.moving && canStand(nx, state.y, nz);
                        if (!walking && retry === 0) {
                            const direction = { x: step.dx, z: step.dz };
                            const jump = planZombieStep(state, direction, canOccupy, canStand)
                                || planZombieDescent(state, direction, canOccupy, canStand);
                            if (jump) { state.jump = jump; route = []; routeGoal = null; retry = .75; }
                        }
                        if (!walking && !state.jump && retry === 0) {
                            const start = { x: Math.floor(state.x), y: 0, z: Math.floor(state.z) };
                            const goal = { x: Math.floor(player.x), y: 0, z: Math.floor(player.z) };
                            const path = zombieFindPath(start, goal, (p, previous) => p.y === 0 &&
                                canStand(p.x + .5, state.y, p.z + .5) &&
                                canStand((p.x + previous.x) / 2 + .5, state.y, (p.z + previous.z) / 2 + .5),
                            { maxVisited: 512, maxDistance: 20 });
                            route = path ? [{ x: start.x + .5, z: start.z + .5 },
                                ...path.map(p => ({ x: p.x + .5, z: p.z + .5 }))] : [];
                            routeGoal = path ? goalKey : null;
                            retry = .75;
                            const next = route[0];
                            if (next) {
                                desiredYaw = Math.atan2(next.x - state.x, next.z - state.z);
                                lookYaw = desiredYaw;
                                speedTarget = chaseSpeed * zombieTurnSpeedScale(desiredYaw - state.heading);
                                state.moveSpeed = Math.min(state.moveSpeed, speedTarget);
                                step = zombiePursuitStep({ position: state, target: next, speed: state.moveSpeed, dt });
                                nx = state.x + step.dx; nz = state.z + step.dz;
                                walking = step.moving && canStand(nx, state.y, nz);
                            }
                        }
                        if (walking) {
                            state.x = nx; state.z = nz;
                            desiredYaw = Math.atan2(step.dx, step.dz);
                        }
                    }
                }
            } else if (state.attention === 0) {
                state.turnTime -= dt;
                if (state.turnTime <= 0) {
                    state.patrolYaw = zombieWrapAngle(state.patrolYaw + PI / 2);
                    state.turnTime = 4;
                }
                desiredYaw = lookYaw = state.patrolYaw;
                speedTarget = speed * zombieTurnSpeedScale(desiredYaw - state.heading);
                state.moveSpeed = damp(state.moveSpeed, speedTarget, speedTarget > state.moveSpeed ? 6 : 13, dt);
                // Avança na direção do corpo, não na direção ainda não alcançada.
                const nx = state.x + Math.sin(state.heading) * state.moveSpeed * dt;
                const nz = state.z + Math.cos(state.heading) * state.moveSpeed * dt;
                walking = canStand(nx, state.y, nz);
                if (walking) { state.x = nx; state.z = nz; }
                else {
                    state.moveSpeed = 0;
                    if (Math.abs(zombieWrapAngle(state.patrolYaw - state.heading)) < .25) {
                        state.patrolYaw = zombieWrapAngle(state.patrolYaw + PI / 2);
                        state.turnTime = 4;
                    }
                    desiredYaw = lookYaw = state.patrolYaw;
                }
            } else {
                desiredYaw = lookYaw = state.heading;
                state.patrolYaw = state.heading;
            }
            state.targetYaw = desiredYaw;
            if (!walking) state.moveSpeed = damp(state.moveSpeed, 0, 14, dt);
            orient(dt, desiredYaw, lookYaw, lookPitch, state.noticing, !state.noticing || state.attention > .20);
            state.chaseTime = state.noticing && walking ? state.chaseTime + dt : 0;
            present(dt, Math.hypot(state.x - oldX, state.z - oldZ), walking);
        },
    };
}
