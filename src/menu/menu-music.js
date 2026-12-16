// A faixa longa é reproduzida pelo elemento de áudio, em streaming.
export function bindMenuMusic(doc, track, initialVolume) {
    let inMenu = true;
    let interacted = false;
    let volume = initialVolume;
    track.preload = 'none';
    track.loop = true;
    track.src = new URL('../../assets/music/menu.mp3', import.meta.url).href;

    function sync() {
        if (!inMenu || doc.hidden || volume === 0) {
            track.pause();
        } else if (interacted && track.paused) {
            // Se o navegador bloquear, o próximo gesto tenta novamente.
            track.play().catch(() => {});
        }
    }

    function onGesture() {
        if (!inMenu) return;
        interacted = true;
        sync();
    }

    doc.addEventListener('click', onGesture, true);
    doc.addEventListener('keydown', onGesture, true);
    doc.addEventListener('visibilitychange', sync);
    track.volume = volume * 0.45;

    return {
        setVolume(value) {
            volume = value;
            track.volume = volume * 0.45;
            sync();
        },
        setInMenu(value) {
            inMenu = value;
            sync();
        },
    };
}
