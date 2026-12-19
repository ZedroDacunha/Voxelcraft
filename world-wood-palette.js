// Paleta comum das tábuas e das ferramentas de madeira. Os tons acompanham a
// referência de madeira castanha: veio escuro, corpo quente e luz discreta.
const rgb = (r, g, b) => Object.freeze([r, g, b]);

export const PLANKS_PALETTE = Object.freeze({
    contour: rgb(58, 34, 18),
    seam: rgb(80, 48, 23),
    vein: rgb(96, 58, 28),
    fiber: rgb(105, 64, 32),
    base: rgb(118, 75, 40),
    mid: rgb(132, 86, 49),
    light: rgb(150, 101, 60),
    knot: rgb(70, 40, 18),
    knotRim: rgb(91, 54, 26),
});
