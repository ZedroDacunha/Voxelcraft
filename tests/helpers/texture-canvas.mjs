// Canvas de mentira para os testes que assam textura em Node.
//
// O bake de textura do jogo usa `document.createElement('canvas')` + `putImageData`,
// que não existem fora do navegador. O que os testes querem conferir é o **resultado**
// do bake (tamanho, potência de dois, cores, quantas vezes ele acontece), então o
// stub guarda os pixels escritos num `ImageData` de verdade e devolve um objeto com
// a mesma cara de canvas — sem biblioteca de imagem nenhuma.
//
// `THREE.CanvasTexture` só guarda a referência do canvas, então o THREE real de
// `vendor/three` funciona em cima do stub sem tocar em WebGL.

/** Cria um canvas falso que registra o último `putImageData`. */
export function createStubCanvas(width = 1, height = 1) {
    const canvas = {
        width, height,
        /** Pixels do último `putImageData` — é o que os testes leem. */
        painted: null,
        paints: 0,
        getContext() {
            return {
                imageSmoothingEnabled: true,
                createImageData(w, h) {
                    canvas.width = w;
                    canvas.height = h;
                    return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4) };
                },
                putImageData(image) {
                    canvas.painted = image;
                    canvas.paints++;
                },
                fillRect() {},
                drawImage() {},
                getImageData: (x, y, w, h) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
            };
        },
    };
    return canvas;
}

/**
 * Instala `globalThis.document` com o canvas falso e chama `fn(canvasFactory)`.
 *
 * A factory entra como argumento para o teste decidir quantos canvases quer
 * contar (o bake singleton precisa de um só; um teste de vazamento pode pedir
 * vários). Sempre restaura o `document` anterior no final.
 */
export async function withStubCanvas(fn) {
    const previous = globalThis.document;
    const created = [];
    globalThis.document = {
        createElement: () => {
            const canvas = createStubCanvas();
            created.push(canvas);
            return canvas;
        },
    };
    try {
        return await fn({ created, canvas: () => created[created.length - 1] });
    } finally {
        if (previous === undefined) delete globalThis.document;
        else globalThis.document = previous;
    }
}

/** Pixel (RGBA) de um canvas já assado, nas coordenadas do próprio canvas. */
export function stubPixel(canvas, x, y) {
    const image = canvas.painted;
    if (!image) return null;
    const at = (y * image.width + x) * 4;
    return [image.data[at], image.data[at + 1], image.data[at + 2], image.data[at + 3]];
}
