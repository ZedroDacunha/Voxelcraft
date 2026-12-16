// Calcula se a hotbar compacta cabe centralizada entre os controles de toque
// em paisagem sem sobrepor nenhum botão visível nem invadir o centro.
const MIN_SLOT_PX = 28;
const MAX_SLOT_PX = 38;
const SLOT_COUNT = 9;
const SLOT_GAP_PX = 3;
const BAR_PADDING_PX = 12;
const CONTROL_MARGIN_PX = 8;

export function compactTouchHotbar({ width, height, controls = [] } = {}) {
    if (!Number.isFinite(width) || !Number.isFinite(height) || width <= height) return null;
    const center = width / 2;
    let maxHalf = center;
    let measured = 0;
    for (const rect of controls) {
        if (!rect || !Number.isFinite(rect.left) || !Number.isFinite(rect.right)) continue;
        measured++;
        if (rect.left <= center && rect.right >= center) return null;
        if (rect.right < center) maxHalf = Math.min(maxHalf, center - (rect.right + CONTROL_MARGIN_PX));
        else maxHalf = Math.min(maxHalf, (rect.left - CONTROL_MARGIN_PX) - center);
    }
    if (measured === 0 || maxHalf <= 0) return null;
    const available = maxHalf * 2;
    const fixed = (SLOT_COUNT - 1) * SLOT_GAP_PX + BAR_PADDING_PX;
    const slot = Math.floor((available - fixed) / SLOT_COUNT);
    if (slot < MIN_SLOT_PX) return null;
    return { slot: Math.min(MAX_SLOT_PX, slot) };
}
