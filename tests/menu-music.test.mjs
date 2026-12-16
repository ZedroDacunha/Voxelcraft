import test from 'node:test';
import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { bindMenuMusic } from '../src/menu/menu-music.js';

function fixture(volume) {
    const doc = new EventTarget();
    const track = {
        paused: true, starts: 0,
        async play() { this.starts++; this.paused = false; },
        pause() { this.paused = true; },
    };
    const music = bindMenuMusic(doc, track, volume);
    return { doc, track, music, emit: name => doc.dispatchEvent(new Event(name)) };
}

test('a faixa do menu existe, repete e inicia no primeiro gesto com som habilitado', async () => {
    const { track, music, emit } = fixture(0);
    await access(new URL(track.src));
    assert.equal(track.loop, true);
    assert.equal(track.preload, 'none');
    emit('click');
    assert.equal(track.starts, 0);
    music.setVolume(1);
    assert.equal(track.starts, 1);
    const maximum = track.volume;
    music.setVolume(0.5);
    assert.equal(track.volume, maximum / 2);
    emit('keydown');
    assert.equal(track.starts, 1);
    music.setVolume(0);
    assert.ok(track.paused);
});

test('a música pausa fora do menu e pode retomar ao voltar à aba ou ao menu', () => {
    const { doc, track, music, emit } = fixture(0.7);
    emit('keydown');
    doc.hidden = true; emit('visibilitychange');
    assert.ok(track.paused);
    doc.hidden = false; emit('visibilitychange');
    assert.equal(track.paused, false);
    music.setInMenu(false);
    emit('click'); emit('visibilitychange'); music.setVolume(1);
    assert.ok(track.paused);
    music.setInMenu(true);
    assert.equal(track.paused, false);
});
