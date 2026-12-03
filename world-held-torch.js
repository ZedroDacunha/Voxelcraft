// Tocha realista segurada na mão (primeira pessoa).
// Funções de textura + buildTorch extraídas do preview (tools/tocha-na-mao.html).
// A tocha é construída como um grupo 3D (graveto + faixas + carvão + chama +
// fumaça + brasas + halo) e anexada ao anchor da mão; o tick anima fogo, fumaça,
// brasas, halo, carvão e faixas, e a luz do fogo (3 pontos ao redor).
let THREE;

// --- Texturas e buildTorch (ver preview tools/tocha-na-mao.html) ---
function woodBarkRefinado(x, y) {
    const gx = x % 32, gy = y % 32;
    // --- variação base: ruído pixel a pixel (fibra áspera da casca) ---
    const n = (Math.sin(gx * 0.6 + gy * 1.7) + Math.sin(gx * 1.9 - gy * 0.9) + Math.sin((gx + gy) * 2.6)) / 3;
    // --- cordões de casca (riscas verticais ao longo do bastão) ---
    // variam com x (ao redor do bastão); o wobble com y faz as cordas não ficarem
    // perfeitamente retas (casca orgânica, não reta).
    const cord = Math.sin(gx * 1.15 + Math.sin(gy * 0.35 + gx * 0.06) * 0.8);
    // --- fibras finas (linhas alongadas no comprimento) ---
    const fiber = Math.sin(gx * 6.4 + gy * 0.3 + n * 1.6);
    // --- manchas / pequenos nós (rugas da casca) ---
    const patch = Math.sin(gx * 2.2 + gy * 2.5) * Math.cos(gx * 1.2 - gy * 1.9);
    // tons base: marrom médio-claro.
    let r = 156 + n * 8, g = 116 + n * 7, b = 74 + n * 6;
    // cordões (relevos): mais claros.
    const ridge = Math.max(0, cord - 0.35) * 1.4;
    r += ridge * 22; g += ridge * 17; b += ridge * 12;
    // sulcos entre os cordões: mais escuros.
    const groove = Math.max(0, -cord - 0.35) * 1.5;
    r -= groove * 44; g -= groove * 36; b -= groove * 26;
    // fibras finas: linhas escuras/claras ao longo do comprimento.
    const fDark = Math.max(0, fiber - 0.72) * 2.2;
    const fLight = Math.max(0, -fiber - 0.72) * 2.2;
    r -= fDark * 30; g -= fDark * 24; b -= fDark * 18;
    r += fLight * 16; g += fLight * 12; b += fLight * 8;
    // manchas/pequenos nós: escurece (bordas suaves).
    const pk = Math.max(0, patch - 0.32);
    r -= pk * 40; g -= pk * 32; b -= pk * 22;
    // sombra vertical leve (toques de luz ao longo do bastão).
    const shade = Math.sin(gy * 0.5) * 4;
    return [Math.max(0, Math.round(r + shade)), Math.max(0, Math.round(g + shade * 0.9)), Math.max(0, Math.round(b + shade * 0.8)), 255];
}
// Madeira CARBONADA (queimada) no topo do bastão — pesquisa-driven: casca
// carbonizada POROSA/oxidada, rachaduras profundas (craquelure/pele de crocodilo),
// resíduos de CINZA clara, subtom AVERMELHADO nas fibras alteradas pelo calor e
// fissuras QUENTES (fogo ainda aceso no interior). Veios queimados ainda visíveis.
function woodCharred(x, y) {
    const gx = x % 32, gy = y % 32;
    // variação base porosa (micro-variação da crosta carbonizada).
    const n = (Math.sin(gx * 0.6 + gy * 1.7) + Math.sin(gx * 1.9 - gy * 0.9) + Math.sin((gx + gy) * 2.6)) / 3;
    const n2 = (Math.sin(gx * 3.1 + gy * 2.2) + Math.sin(gx * 5.3 - gy * 1.4)) / 2;
    const n3 = (Math.sin(gx * 7.2 + gy * 6.1) + Math.sin(gx * 11.0 - gy * 4.4)) / 2;   // micro-porosidade
    // veios/fibras queimadas (orientação das fibras, ainda visíveis).
    const cord = Math.sin(gx * 1.15 + Math.sin(gy * 0.35 + gx * 0.06) * 0.8);
    // rachaduras profundas (craquelure): múltiplas octaves (alligator/casca de crocodilo),
    // ramificações finas (micro-fissuras) e casca descascando/expansão.
    const crack1 = Math.sin(gx * 2.2 + gy * 1.4);
    const crack2 = Math.sin(gx * 3.7 - gy * 2.1);
    const crack3 = Math.sin((gx + gy) * 1.6 + gy * 0.8);
    const crack4 = Math.sin(gx * 5.0 + gy * 3.0);   // micro-fissuras finas
    const crack = crack1 > 0.78 || crack2 > 0.82 || crack3 > 0.80 || crack4 > 0.84;
    const deepCrack = crack1 > 0.90 || crack2 > 0.92;
    const fineCrack = crack4 > 0.90;                 // fissura fina (rachadura delicada)
    // cinza/fuligem (resíduos claros, casca descascando/oxidada) — camadas.
    const ash = Math.sin(gx * 1.7 + gy * 2.1) * Math.cos(gx * 0.9 - gy * 1.3) > 0.30;
    const ash2 = Math.sin(gx * 2.9 + gy * 1.1) > 0.55;
    const peeling = Math.sin(gx * 0.9 + gy * 2.4) > 0.72;   // casca descascando (resíduo claro)
    // subtom avermelhado (fibras alteradas pelo calor).
    const emberTone = Math.sin(gx * 1.3 + gy * 0.7) > 0.25;
    // MANCHAS DE FOGO (fire-kissed): relevos atingidos pelo fogo, mais claros/aquecidos
    // (manchas douradas/acinzentadas onde o fogo beijou a crosta).
    const fireKiss = Math.sin(gx * 2.4 - gy * 1.1) * Math.cos(gx * 1.6 + gy * 2.2) > 0.55;
    // base: preto/carvão (poroso, variação).
    let r = 26 + n * 10 + n2 * 3 + n3 * 2, g = 20 + n * 8 + n2 * 2 + n3 * 2, b = 17 + n * 7 + n2 * 2 + n3 * 2;
    // veios: relevo sutil (estritamente mais escuro, sem contraste forte).
    const ridge = Math.max(0, cord - 0.35) * 1.4;
    r += ridge * 10; g += ridge * 8; b += ridge * 6;
    const groove = Math.max(0, -cord - 0.35) * 1.5;
    r -= groove * 12; g -= groove * 10; b -= groove * 8;
    if (crack) { r -= 16; g -= 14; b -= 12; }        // rachaduras: preto profundo
    if (deepCrack) { r -= 22; g -= 18; b -= 15; }    // rachaduras mais profundas
    if (fineCrack) { r -= 10; g -= 8; b -= 7; }      // fissura fina: preto acentuado
    // fissuras profundas: toque QUENTE (fogo ainda aceso no interior da madeira).
    if (deepCrack && emberTone) { r += 46; g += 12; b += 4; }
    // cinza/fuligem: clareia (resíduos oxidados/descascando).
    if (ash) { r += 30; g += 28; b += 26; }
    if (ash2) { r += 18; g += 17; b += 16; }
    if (peeling) { r += 24; g += 22; b += 20; }      // casca descascando: resíduo claro
    // MANCHAS DE FOGO: relevos atingidos pelo fogo ficam mais claros/aquecidos
    // (dourado/acinzentado) — detalhe realista do fogo "beijando" a crosta.
    if (fireKiss) { r += 26; g += 16; b += 8; }
    // subtom avermelhado nas fibras alteradas pelo calor (sem rachadura).
    if (emberTone && !crack) { r += 8; g += 2; b -= 4; }
    return [Math.max(0, Math.round(r)), Math.max(0, Math.round(g)), Math.max(0, Math.round(b)), 255];
}

// Textura do bastão COMPLETA: madeira NORMAL na base, CARBONADA no topo (onde o
// fogo queima), com linha de carbonização IRREGULAR (onda por coluna — o fogo
// carboniza de forma desigual, não é uma linha reta).
function woodStickColor(x, y) {
    const gx = x % 32, gy = y % 32;
    // no BoxGeometry a linha y=0 da tela mapeia para o TOPO do bastão (flipY);
    // então ny=1 (carbonizada) deve estar em gy=0 (topo da tela = topo do bastão).
    const ny = 1 - gy / 31;                          // 1 (topo/canvas y=0) .. 0 (base)
    // linha de carbonização: onda irregular (o fogo queima de forma desigual).
    const wave = Math.sin(gx * 0.5) * 0.04 + Math.sin(gx * 1.3) * 0.02;
    let t = (ny - (0.70 + wave)) / (0.86 - 0.70);  // 0 (madeira) .. 1 (carbonizada)
    t = Math.max(0, Math.min(1, t));
    const tt = t * t * (3 - 2 * t);               // smoothstep
    const wood = woodBarkRefinado(gx, gy);
    const char = woodCharred(gx, gy);
    // MICROFISSURAS no bastão: pequenas rachaduras ao longo do comprimento
    // (rachaduras finas provocadas pelo calor que desce pela madeira).
    const micro = Math.sin(gx * 5.0 + Math.sin(gy * 0.8) * 2.0)
                + Math.sin(gx * 9.0 - gy * 2.0) * 0.5;
    const crack = Math.max(0, micro - 0.85);       // apenas nos pontos mais extremos
    // RESIDUOS DE FULIGEM/GORDURA: riscos escuros que descem da parte carbonizada
    // (o fogo derrama fuligem e gordura que escorrem pelo bastão).
    const streak = Math.max(0, Math.sin(gx * 1.7 + Math.sin(gy * 0.6 + gx * 0.05) * 1.2) - 0.75) * (ny - 0.15);
    // manchas desgastadas de fuligem (mais intensas perto da parte queimada).
    const soot = Math.max(0, Math.sin(gx * 2.6 + gy * 3.0) * Math.cos(gx * 1.1 - gy * 2.2)) * (ny - 0.1);
    let rr = Math.round(wood[0] * (1 - tt) + char[0] * tt);
    let gg = Math.round(wood[1] * (1 - tt) + char[1] * tt);
    let bb = Math.round(wood[2] * (1 - tt) + char[2] * tt);
    rr -= crack * 70; gg -= crack * 58; bb -= crack * 46;          // fissuras escuras
    rr -= streak * 50; gg -= streak * 42; bb -= streak * 34;        // riscos de fuligem
    rr -= soot * 30; gg -= soot * 24; bb -= soot * 18;              // manchas de fuligem
    return [Math.max(0, rr), Math.max(0, gg), Math.max(0, bb), 255];
}

// Amarro: corda enrolada, clara (visível).
function ragTie(x, y) {
    const gx = x % 32, gy = y % 32;
    const spiral = Math.sin((gx + gy) * 1.5) > 0.2;
    const c = spiral ? [120, 88, 56] : [150, 114, 72];
    return [c[0], c[1], c[2], 255];
}
// Faixa: tecido TRAÇADO realista (pano de algodão/linho encardido, sujo de fuligem/gordura
// de fogo). Trançado simples (warp × weft): fios verticais × horizontais, cruzamentos
// escuros, vãos, slubs (fios irregulares), fuligem e bordas desgastadas.
function bandCloth(x, y) {
    const gx = x % 32, gy = y % 32;
    // --- Trançado simples (plain weave) ---
    const pitch = 4, tw = 2;                 // passo e largura do fio
    const warp = (gx % pitch) < tw;          // fio vertical
    const weft = (gy % pitch) < tw;          // fio horizontal
    const inter = warp && weft;              // cruzamento dos fios (mais escuro)
    // --- Slubs: irregularidade/espessura dos fios (ruído) ---
    const slub = (Math.sin(gx * 0.8 + gy * 1.4) + 1) / 2;
    // --- Fuligem / gordura: listras escuras (sujeira de fogo) ---
    const soot = Math.sin(gy * 0.45 + Math.sin(gx * 0.3) * 1.2) * 0.5 + 0.5;
    // --- Bordas desgastadas/desfiadas (proximidade das bordas da faixa) ---
    const edge = Math.min(gx, 32 - gx) / 16;   // 0 na borda, 1 no meio
    const fray = Math.max(0, (0.5 - edge) * 2); // 1 na borda, 0 no meio
    let r, g, b;
    if (inter) {
        // Cruzamento dos fios: sombra do trançado (mais escuro).
        r = 60; g = 56; b = 50;
    } else if (warp || weft) {
        // Corpo do fio: fibra clara, com relevo/slubs; atenuada pela fuligem.
        const f = 0.82 + slub * 0.32;
        const s = soot * 0.28;
        r = (118 * f) * (1 - s) + 56 * s;
        g = (109 * f) * (1 - s) + 52 * s;
        b = (98 * f) * (1 - s) + 46 * s;
    } else {
        // Vão do trançado (fio ausente): mais escuro, com fuligem.
        const s = soot * 0.55;
        r = 76 * (1 - s) + 46 * s;
        g = 72 * (1 - s) + 42 * s;
        b = 65 * (1 - s) + 38 * s;
    }
    // Bordas desfiadas/queimadas: escurece e avermelha levemente nas pontas.
    r = r * (1 - fray * 0.45) + 40 * fray * 0.45;
    g = g * (1 - fray * 0.45) + 36 * fray * 0.45;
    b = b * (1 - fray * 0.45) + 32 * fray * 0.45;
    return [Math.max(0, r), Math.max(0, g), Math.max(0, b), 255];
}
// Carvão em brasa: corpo de GRAFITE (tons escuros, variação pixel a pixel) + brilho
// CONCENTRADO nas rachaduras (vermelho-escuro na borda, laranja no interior, poucos
// pontos amarelos nos mais quentes). Preto mais profundo só em frestas pequenas.
// n = intensidade da brasa (1 = normal, 2 = intensa).
function coalEmber(x, y, n) {
    const gx = x % 64, gy = y % 64;
    // variação da pasta de grafite (poroso, irregular, pequena variação entre pixels)
    const grain = (Math.sin(gx * 0.9 + gy * 0.4) + Math.sin(gx * 1.7 - gy * 0.8)) / 2;
    // rachaduras de brasa: rede RICA (múltiplas octaves, ramificações) com GRORRA
    // (rebordo claro + fissura profunda) para sugerir RELEVO — carvão rachado de
    // verdade, não só linhas finas.
    const crackA = Math.sin(gx * 0.85 + gy * 0.35) > (0.84 - n * 0.02);
    const crackB = Math.sin(gx * 0.48 - gy * 0.62) > (0.82 - n * 0.02);
    const crackC = Math.sin((gx + gy) * 0.55) > (0.85 - n * 0.02);
    const crackD = Math.sin(gx * 1.3 + gy * 0.75) > 0.80;
    const crack = crackA || crackB || crackC || crackD;
    // fissura profunda (centro da rachadura): preto mais profundo (depth/relevo).
    const fissure = crack && Math.sin(gx * 3.1 + gy * 1.7) > 0.86;
    // rebordo claro da rachadura (grorrra/relevo).
    const crackEdge = crack && !fissure && Math.sin(gx * 1.8 + gy * 2.3) > 0.25;
    // calor dentro da rachadura (determina a cor da brasa)
    const hot = (Math.sin(gx * 1.3 + gy * 0.6) + 1) / 2;
    // ponto mais ardente (poucos pontos amarelos)
    const hotSpot = n >= 2 && Math.sin(gx * 0.6 + gy * 0.85) > 0.82;
    let c, r, g, b;
    if (hotSpot) {
      c = [255, 230, 140];                       // amarelo (partes mais quentes)
    } else if (crack) {
      if (hot > 0.7) { r = 255; g = 180; b = 70; }        // laranja — interior
      else if (hot > 0.35) { r = 235; g = 110; b = 50; }  // laranja
      else { r = 170; g = 45; b = 30; }                  // vermelho-escuro — borda
      // relevo: fissura profunda (escura) + rebordo claro (grorrra da rachadura).
      if (fissure) { r = Math.min(r, 120); g = Math.min(g, 40); b = Math.min(b, 25); }
      if (crackEdge) { r = Math.min(255, r + 30); g = Math.min(255, g + 25); b = Math.min(255, b + 18); }
      c = [r, g, b];
    } else {
        // corpo de grafite (tons escuros, variação pixel a pixel)
        let r = 54 + grain * 14, g = 54 + grain * 13, b = 58 + grain * 13;
        // frestas pequenas: preto mais profundo
        if (Math.sin(gx * 2.1 + gy * 1.7) > 0.86) { r = 20; g = 18; b = 18; }
        c = [r, g, b];
    }
    return [c[0], c[1], c[2], 255];
}
// Carvão SEM brasa (desligado): carvão frio/morto, SEM brilho. Corpo de grafite/carvão
// escuro, fendas escuras (não reluzentes), cinza/fuligem. Nada reluzente — só carvão cru.
function coalCold(x, y) {
    const gx = x % 64, gy = y % 64;
    // variação da pasta de grafite (poroso, irregular, variação pixel a pixel)
    const grain = (Math.sin(gx * 0.9 + gy * 0.4) + Math.sin(gx * 1.7 - gy * 0.8)) / 2;
    // fendas escuras (rachaduras, mas NÃO reluzentes)
    const crackA = Math.sin(gx * 0.85 + gy * 0.35) > 0.84;
    const crackB = Math.sin(gx * 0.48 - gy * 0.62) > 0.82;
    const crackC = Math.sin((gx + gy) * 0.55) > 0.85;
    const crack = crackA || crackB || crackC;
    // cinza / fuligem
    const ash = Math.sin(gx * 0.3 + gy * 0.25) > 0.48;
    const soot = Math.sin(gx * 2.0 + gy * 1.6) > 0.8;
    let c;
    if (crack) {
        c = [26, 24, 22];                 // fenda escura (não reluzente)
    } else if (ash) {
        c = [70, 66, 62];                 // cinza
    } else {
        // corpo de carvão/grafite frio (tons escuros, variação pixel a pixel)
        let r = 40 + grain * 12, g = 38 + grain * 11, b = 36 + grain * 11;
        if (soot) { r = 22; g = 20; b = 19; }   // fuligem escura
        c = [r, g, b];
    }
    return [c[0], c[1], c[2], 255];
}

// --- Texturas dedicadas por slot ---
const SLOT = {
  WOOD_R: 0, TIE: 1, COAL: 2, BAND: 3,
};
const COAL_DENSITY = { COAL: 1, COAL_HOT: 2 };
function slotTexture(slot, coalDensity) {
  const size = 32;
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  const fn = slot === SLOT.WOOD_R ? woodStickColor
          : slot === SLOT.TIE ? ragTie
          : slot === SLOT.BAND ? bandCloth
          : (x, y) => coalEmber(x, y, coalDensity);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const c = fn(x, y);
    const i = (y * size + x) * 4;
    img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = c[3];
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false; tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true;
  return tex;
}
// Textura do carvão em 64×64 (mais detalhe nas fendas de brasa).
function coalTexture64(coalDensity) {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const c = coalEmber(x, y, coalDensity);
    const i = (y * size + x) * 4;
    img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = c[3];
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false; tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true;
  return tex;
}
// Textura do carvão FRIO (sem brasa) em 64×64 — sem brilho.
function coalTexture64Cold(coalDensity) {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size; canvas.height = size;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const c = coalCold(x, y);
    const i = (y * size + x) * 4;
    img.data[i] = c[0]; img.data[i + 1] = c[1]; img.data[i + 2] = c[2]; img.data[i + 3] = c[3];
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false; tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true;
  return tex;
}
function matFromSlot(slot, coalDensity) {
  return new THREE.MeshLambertMaterial({ map: slotTexture(slot, coalDensity) });
}
// Material do carvão: glow=true → carvão em brasa (textura reluzente + emissive);
// glow=false → carvão frio/sem brasa (textura sem brilho, sem emissive).
function coalMat(slot, coalDensity, glow) {
  if (glow) {
    const tex = coalTexture64(coalDensity);
    return new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: 0xff2a10, emissiveIntensity: 1.0, roughness: 0.9 });
  }
  const tex = coalTexture64Cold(coalDensity);
  return new THREE.MeshStandardMaterial({ map: tex, emissive: 0x000000, emissiveIntensity: 0, roughness: 0.95 });
}

// Geometria irregular (improvisada).
function jitterGeometry(geo, amount) {
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    pos.setX(i, pos.getX(i) + (Math.random() - 0.5) * amount);
    pos.setY(i, pos.getY(i) + (Math.random() - 0.5) * amount);
    pos.setZ(i, pos.getZ(i) + (Math.random() - 0.5) * amount);
  }
  geo.computeVertexNormals();
  return geo;
}

// Cubo com cantos arredondados: quadrado suavizado para simular um círculo (tema quadrado do jogo).
// Algoritmo: para cada vértice de um cubo subdividido, aproxima-o da "caixa interna"
// (cubo recuado pelo raio) e o reposiciona na superfície arredondada.
function roundedBox(size, radius, segments) {
  const geo = new THREE.BoxGeometry(size, size, size, segments, segments, segments);
  const pos = geo.attributes.position;
  const inner = size / 2 - radius;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const cx = Math.max(-inner, Math.min(inner, x));
    const cy = Math.max(-inner, Math.min(inner, y));
    const cz = Math.max(-inner, Math.min(inner, z));
    const dx = x - cx, dy = y - cy, dz = z - cz;
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    let nx, ny, nz;
    if (len > 0.0001) { nx = dx / len; ny = dy / len; nz = dz / len; }
    else { nx = 0; ny = 0; nz = 0; }
    pos.setXYZ(i, cx + nx * radius, cy + ny * radius, cz + nz * radius);
  }
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  return geo;
}

// Geometria do carvão por formato.
function coalGeometry(shape) {
  const size = 0.27;
  if (shape === 'rounded') return roundedBox(size, 0.06, 5);
  if (shape === 'irregular') return jitterGeometry(new THREE.BoxGeometry(size, size, size), 0.04);
  // 'voxel': cubo quadrado nítido (cantos afiados, tema quadrado puro).
  return new THREE.BoxGeometry(size, size, size);
}

// Ponto de um SQUIRCLE: quadrado que simula um círculo, arredondado nas pontas.
// O mesmo princípio do carvão (roundedBox): cantos arredondados, formato arredondado.
function squirclePoint(half, a, e) {
  const ct = Math.cos(a), st = Math.sin(a);
  return [
    half * (ct >= 0 ? 1 : -1) * Math.pow(Math.abs(ct), e),
    half * (st >= 0 ? 1 : -1) * Math.pow(Math.abs(st), e),
  ];
}
// Faixa em relevo: tubo de seção quadrada ARREDONDADA (pontas arredondadas), varrido ao
// redor do carvão seguindo um percurso SQUIRCLFE — o mesmo formato do carvão (quadrado
// simulando círculo, pontas arredondadas). Acompanha o tamanho do cubo do carvão.
function roundedBand(coalHalf, relief, bandThick, bandH, exponent, bandMat) {
  const innerHalf = coalHalf + relief;              // lado interno (fora do carvão, sem interseção)
  const outerHalf = innerHalf + bandThick;          // lado externo
  const centerline = (innerHalf + outerHalf) / 2;   // linha central da faixa
  const e = 2 / exponent;
  const N = 96;   // amostragem do percurso (squircle)
  const C = 20;   // amostragem da seção transversal (quadrado arredondado)
  // Seção transversal: quadrado arredondado (espessura radial × altura, pontas arredondadas).
  const cs = [];
  for (let i = 0; i < C; i++) {
    const a = (i / C) * Math.PI * 2;
    const ct = Math.cos(a), st = Math.sin(a);
    const u = (bandThick / 2) * (ct >= 0 ? 1 : -1) * Math.pow(Math.abs(ct), e);  // radial
    const v = (bandH / 2) * (st >= 0 ? 1 : -1) * Math.pow(Math.abs(st), e);      // vertical
    cs.push([u, v]);
  }
  // Percurso squircle (centro da faixa) no plano XZ — mesmo formato do carvão.
  const path = [];
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const [x, z] = squirclePoint(centerline, a, e);
    path.push(new THREE.Vector3(x, 0, z));
  }
  // Varredura: seção posicionada em cada ponto (normal radial, binormal vertical).
  const pos = [], uv = [], idx = [];
  for (let i = 0; i < N; i++) {
    const P = path[i];
    const Pn = path[(i + 1) % N];
    const Pp = path[(i - 1 + N) % N];
    const T = new THREE.Vector3().subVectors(Pn, Pp).normalize();        // tangente
    const Nrm = new THREE.Vector3(P.x, 0, P.z);                          // radial (para fora)
    if (Nrm.lengthSq() < 1e-8) Nrm.set(1, 0, 0);
    Nrm.normalize();
    const B = new THREE.Vector3().crossVectors(T, Nrm).normalize();      // vertical
    for (let j = 0; j < C; j++) {
      const [u, v] = cs[j];
      const vert = new THREE.Vector3().addScaledVector(Nrm, u).addScaledVector(B, v).add(P);
      pos.push(vert.x, vert.y, vert.z);
      uv.push(j / C, i / N);
    }
  }
  for (let i = 0; i < N; i++) {
    const A = i * C, Bn = ((i + 1) % N) * C;
    for (let j = 0; j < C; j++) {
      const jn = (j + 1) % C;
      const a = A + j, b = A + jn, c = Bn + jn, d = Bn + j;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, bandMat);
}

// Nó (amarra) detalhado e QUADRADO (mais quadrado, menos redondo): curva FIGURA-8
// com LOBOS SQUIRCLE (o mesmo "quadrado arredondado" das faixas) que se cruzam no
// centro, e tubo com SECÇÃO QUADRADA (como fita/tecido amarrado de verdade) — não é
// tubo redondo.
function makeKnot(bandThick, bandMat) {
  const size = bandThick * 1.7;              // tamanho do nó (proporcional à faixa)
  const L = size * 0.5;                      // distância dos centros dos lobos
  const R = L;                              // raio dos lobos = L: os lobos se cruzam no centro
  const e = 0.5;                            // expoente squircle: quadrado arredondado (mesmo das faixas)
  const halfW = bandThick * 0.5;            // meia-largura da fita (no plano)
  const halfH = bandThick * 0.34;           // meia-espessura (fora do plano)
  const N = 96, C = 16;                     // amostragem do percurso × seção
  // Percurso: figura-8 — dois lobos squircle (esquerdo/direito) que se cruzam no centro.
  const raw = [];
  for (let i = 0; i < N; i++) {
    const loop = i < N / 2 ? -1 : 1;                          // lobo esquerdo / direito
    const a = ((i % (N / 2)) / (N / 2)) * Math.PI * 2;       // percorre o squircle do lobo
    const [lx, ly] = squirclePoint(R, a, e);
    raw.push(new THREE.Vector3(loop * L + lx, ly, 0));
  }
  const curve = new THREE.CatmullRomCurve3(raw, true);
  // Seção transversal: quadrado arredondado (largura × espessura, pontas arredondadas).
  const cs = [];
  for (let j = 0; j < C; j++) {
    const a = (j / C) * Math.PI * 2;
    const ct = Math.cos(a), st = Math.sin(a);
    const u = halfW * (ct >= 0 ? 1 : -1) * Math.pow(Math.abs(ct), e);   // largura (no plano)
    const v = halfH * (st >= 0 ? 1 : -1) * Math.pow(Math.abs(st), e);   // espessura (fora do plano)
    cs.push([u, v]);
  }
  // Varredura: seção quadrada posicionada em cada ponto do percurso (frame da curva).
  const pos = [], uv = [], idx = [];
  const up = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i < N; i++) {
    const P = curve.getPointAt(i / N);
    const T = curve.getTangentAt(i / N).normalize();
    const Nrm = new THREE.Vector3().crossVectors(T, up).normalize();    // normal no plano (largura)
    const B = new THREE.Vector3().crossVectors(Nrm, T).normalize();    // binormal (espessura)
    for (let j = 0; j < C; j++) {
      const [u, v] = cs[j];
      const vert = new THREE.Vector3().addScaledVector(Nrm, u).addScaledVector(B, v).add(P);
      pos.push(vert.x, vert.y, vert.z);
      uv.push(j / C, i / N);
    }
  }
  for (let i = 0; i < N; i++) {
    const A = i * C, Bn = ((i + 1) % N) * C;
    for (let j = 0; j < C; j++) {
      const jn = (j + 1) % C;
      const a = A + j, b = A + jn, c = Bn + jn, d = Bn + j;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, bandMat);
}

// Faixa em SQUIRCLE em relevo (o mesmo formato do carvão: quadrado arredondado),
// ROTACIADA (tilt + diag) — cruza em X sobre o carvão, aspecto amarrado. Nó na frente.
function makeStrip(y, cx, cz, coalHalf, relief, bandThick, bandH, exponent, tilt, diag, bandMat) {
  const g = new THREE.Group();
  // Grupo rotacionado: a faixa cruza em X (tilt = inclinação, diag = azimute).
  const rot = new THREE.Group();
  rot.rotation.set(tilt, diag, 0);

  // Faixa squircle (plano XZ, centrada), em relevo ao redor do carvão.
  const frame = roundedBand(coalHalf, relief, bandThick, bandH, exponent, bandMat);
  rot.add(frame);

  // Nó (amarra) detalhado na frente (+Z), borda inferior — rotacionado junto com a faixa.
  const outerHalf = (coalHalf + relief) + bandThick;
  const knot = makeKnot(bandThick, bandMat);
  knot.position.set(0, -bandH * 0.5 + bandThick * 0.4, outerHalf);
  knot.rotation.y = 0.3;
  rot.add(knot);

  g.add(rot);
  rot.position.set(cx, y, cz);
  return g;
}

// --- Construção: bastão (eixo vertical) + carvão em brasa + 2 faixas quadradas ---
// Constantes da moldura quadrada arredondada (acompanha o carvão; sem interseção).
const COAL_HALF = 0.135;        // meia-extensão do carvão (cubo 0.27)
const BAND_RELIEF = 0.016;      // relevo para fora do carvão (suficiente para a faixa inclinada NÃO atravessar o carvão)
const BAND_THICK = 0.022;       // espessura radial da faixa (relevo)
const BAND_H = 0.06;            // altura (Y) da faixa
const BAND_EXPONENT = 4;        // expoente do squircle: o mesmo "quadrado arredondado" do carvão
// Carvão centrado em y=0.72 (meia-altura 0.135 → 0.585..0.855).
const COAL_Y = 0.72;
const COAL_CX = 0.02, COAL_CZ = 0.015;   // centro XZ do carvão (eixo da faixa)

// --- Fogo (labaredas) para carvão e faixas quando a brasa está ON ---
// PARTE 1 (refinada) — Textura de labareda REALISTA com silhueta natural.
// Formato de gota/teardrop: fina na base, larga no 1/3 inferior, afunilando para
// uma ponta fina e ondulada no topo; leve curvatura assimétrica; bordas irregulares.
// Gradiente de cor de fogo real + detalhes internos (turbulência, núcleo quente, borda suave).
function flameTexture() {
  const w = 32, h = 48;
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  // interpola entre duas cores [r,g,b] por t (0..1).
  const lerp = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  const smooth = t => t * t * (3 - 2 * t);   // smoothstep para bordas suaves
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    let nx = (x - w / 2) / (w / 2);     // -1..1 (horizontal)
    const ny = y / h;                    // 0 (base) .. 1 (topo)
    // Silhueta de chama real: LARGA/CHEIA na base (muito volume), corpo MAIS CHEIO
    // ao subir (mais volume em cima), afunilando suavemente para uma PONTA FINA no topo.
    let half = 0.72 * Math.pow(1 - ny, 0.85) + 0.10 * Math.sin(Math.PI * ny) * Math.sqrt(1 - ny);
    // PROTUBERÂNCIAS NA BASE: a chama não tem base reta — o fogo projeta saliências
    // irregulares para os lados na base (patas de chama), mais fortes perto da base.
    half += 0.09 * Math.sin(nx * 3.0 + ny * 2.0) * Math.pow(1 - ny, 1.6);
    half += 0.05 * Math.sin(nx * 6.5 - ny * 3.0) * Math.pow(1 - ny, 2.0);
    // Curvatura ORGÂNICA: a chama desvia/inclina de lado de forma irregular (múltiplas
    // octaves), não é uma linha perfeitamente reta — mais real.
    nx -= 0.12 * Math.pow(ny, 1.6);
    nx -= 0.06 * Math.sin(ny * 4.2) * Math.pow(ny, 0.8);
    nx -= 0.03 * Math.sin(ny * 9.0 + 1.5) * Math.pow(ny, 1.2);
    // BORDAS ORGÂNICAS DETALHADAS: múltiplas octaves de ruído + tufos finos no topo.
    // (a) ondulação grossa da borda; (b) ondulação média; (c) tufos finos (pontas)
    // que ficam mais fortes quanto mais perto do topo — a chama "tremeluz" de forma
    // irregular, não é uma linha lisa.
    const edge1 = Math.sin(ny * 6.2 + Math.sin(nx * 4.1) * 1.9) * (0.5 + ny);
    const edge2 = Math.sin(ny * 11.0 - Math.sin(nx * 7.3) * 2.2) * (0.3 + ny * 1.1);
    const edge3 = Math.sin(ny * 18.0 + Math.sin(nx * 12.0) * 2.8) * (0.15 + ny * 1.4);
    half += 0.07 * edge1 + 0.045 * edge2 + 0.03 * edge3;
    // Saca-nada da borda para fora (pontas que saem da silhueta principal).
    half = Math.max(0.02, half);
    let r = 0, g = 0, b = 0, a = 0;
    const ax = Math.abs(nx);
    if (ax <= half) {
      const t = 1 - ny;                  // 1 na base, 0 no topo
      // gradiente vertical: NÚCLEO AZULADO (base, mais quente) -> amarelo -> laranja -> vermelho (topo).
      // O azul da base tem VARIações RICHAS: azul intenso (mais escuro/profundo) no centro
      // e azul claro/branco-azulado nas bordas da base — o núcleo azulado não é plano.
      let col;
      if (t > 0.78) {
        // base: azul intenso -> branco-quente. densidade do azul concentrada no centro (core).
        const baseT = (t - 0.78) / 0.22;
        col = lerp([205, 220, 255], [252, 253, 248], baseT);
      }
      else if (t > 0.5) col = lerp([252, 253, 248], [255, 225, 110], (0.78 - t) / 0.28);  // branco -> amarelo
      else if (t > 0.25) col = lerp([255, 225, 110], [255, 140, 42], (0.5 - t) / 0.25);  // amarelo -> laranja
      else col = lerp([255, 140, 42], [200, 50, 18], (0.25 - t) / 0.25);                 // laranja -> vermelho
      // TURBULÊNCIA INTERNA RICA (listras de brilho que dançam): múltiplas frequências.
      const turb = 0.05 * Math.sin(nx * 9.0 + ny * 5.0)
                 + 0.03 * Math.sin(nx * 17.0 - ny * 9.0 + 1.3)
                 + 0.02 * Math.sin(nx * 24.0 + ny * 14.0);
      // TURBULÊNCIA AZUL: variação rica DENTRO do núcleo azul (listras azuladas que dançam
      // na base). Só afeta a base azul (t alto), não o corpo da chama.
      const blueTurb = Math.max(0, t - 0.70) * (
        0.10 * Math.sin(nx * 8.0 + ny * 6.0)
        + 0.06 * Math.sin(nx * 14.0 - ny * 10.0 + 0.7)
        + 0.04 * Math.sin(nx * 20.0 + ny * 18.0));
      // núcleo mais quente: concentrado NA BASE (o ponto mais quente, azulado).
      const core = Math.max(0, 1 - ax / half);
      const coreGlow = Math.max(0, 1 - ny / 0.5);
      const br = 1 + turb + blueTurb + core * 0.6 * coreGlow;
      // realce do azul: no núcleo azulado, intensifica o azul (mais azul) onde a turbulência azul é alta.
      if (t > 0.78) {
        col = [col[0] * (1 - 0.06 * blueTurb), col[1] * (1 - 0.04 * blueTurb), col[2] * (1 + 0.06 * blueTurb)];
      }
      r = Math.min(255, col[0] * br);
      g = Math.min(255, col[1] * br);
      b = Math.min(255, col[2] * br);
      // alpha: borda suave (smoothstep), corpo cheio, ponta desfocada.
      const edgeFade = smooth(1 - (ax / half));
      a = (1 - ny) * (0.55 + 0.45 * core) * edgeFade;
      a = Math.min(1, a);
    }
    img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = a * 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.flipY = false;   // IMPORTANTE: a base da chama (y=0 do canvas) deve aparecer na
                       // BASE do sprite. O flipY padrão do Three.js inverte a chama
                       // (ponta fina em baixo) — sem isso a chama fica de ponta-cabeça.
  tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false; tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true;
  return tex;
}
// PARTE 2 — Labareda EM CAMADAS (núcleo + chama principal + pontas).
// Cada chama é um aglomerado de sprites sobrepostos:
//   - núcleo (core): pequeno, branco-quente, na base;
//   - chama principal: volume médio (laranja/amarelo);
//   - ponta (tip): alta, vermelha, mais transparente, dançando no topo;
//   - satélites: menores ao redor, com balanço lateral.
// Mais qualidade: sobreposição de camadas dá profundidade e aspeto real de fogo.
function makeFlame(tex, scale, phase, x, y, z, opts) {
  const o = Object.assign({ color: 0xff9a45, opacity: 0.8, hMul: 1.5, sway: 0.012, rot: 0 }, opts || {});
  const mat = new THREE.SpriteMaterial({ map: tex, color: o.color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(scale, scale * o.hMul, 1);
  // inclinação da chama (rotação no plano) — o fogo tem chamas que desviam para o lado.
  sp.rotation.z = o.rot;
  // O sprite é CENTRALIZADO: para a BASE da chama (bottom do sprite) ficar exatamente
  // no ponto y (onde ela nasce — carvão/faixa), o centro do sprite deve estar em
  // y + altura/2. Sem isso, a base fica ABAIXO do ponto e a chama parece flutuar.
  sp.position.set(x, y + scale * o.hMul * 0.5, z);
  return { sprite: sp, baseScale: scale, baseX: x, baseY: y, baseZ: z, phase, sway: o.sway, hMul: o.hMul, opacity: o.opacity, rot: o.rot };
}

// Aglomerado de labaredas (núcleo + principal + chamas secundárias).
// REGRA: TODAS as chamas nascem DA MESMA BASE (ponto y), ancoradas no carvão/faixa —
// nada "flutua" no ar sem sair de um ponto. O volume concentra-se na chama
// principal (cheia e alta); as secundárias nascem da mesma base com leves
// offsets horizontais, dando volume sem parecer chamas soltas.
// mainHmul: altura da chama principal (default 1.9 — chamas mais altas/com mais fogo).
function makeFlameCluster(tex, x, y, z, mainScale, seed, mainHmul) {
  const flames = [];
  const phase = (seed === undefined ? Math.random() : seed) * 6.28;
  const H = mainHmul === undefined ? 1.9 : mainHmul;
  // chama principal — o volume principal (alta, cheia), base EXATA em y (no carvão).
  flames.push(makeFlame(tex, mainScale, phase + 0.0, x, y, z, { color: 0xff9a45, opacity: 0.9, hMul: H, sway: 0.020 }));
  // núcleo AZUL PROFUNDO (base): camada azul mais intensa/escura, abaixo do núcleo
  // azulado — dá profundidade e contraste ao núcleo azul do fogo.
  flames.push(makeFlame(tex, mainScale * 0.72, phase + 0.6, x, y, z, { color: 0x4a7bff, opacity: 0.55, hMul: 0.92, sway: 0.014 }));
  // núcleo AZULADO (base): ponto mais quente do fogo, branco-azulado, brilhante.
  flames.push(makeFlame(tex, mainScale * 0.55, phase + 1.1, x, y, z, { color: 0xe6efff, opacity: 1.0, hMul: 0.85, sway: 0.012 }));
  // núcleo intenso (base): ponto branco-azulado ainda mais brilhante (o mais quente).
  flames.push(makeFlame(tex, mainScale * 0.32, phase + 1.8, x, y, z, { color: 0xffffff, opacity: 0.95, hMul: 0.6, sway: 0.010 }));
  // PONTA(S) FINA(S) no topo: nascem DA MESMA BASE (não flutuam), são altas/finas e
  // vermelhas — dão o detalhe das pontas da chama que se estendem acima do volume.
  flames.push(makeFlame(tex, mainScale * 0.52, phase + 2.3, x + 0.004, y, z + 0.003, { color: 0xff4a1a, opacity: 0.5, hMul: H * 1.45, sway: 0.022 }));
  flames.push(makeFlame(tex, mainScale * 0.38, phase + 2.9, x - 0.006, y, z - 0.004, { color: 0xff5522, opacity: 0.45, hMul: H * 1.25, sway: 0.025 }));
  // CHAMAS INCLINADAS para os lados: nascem DA MESMA BASE e se inclinam/desviam
  // para um lado (contorno orgânico do fogo, não só chamas perfeitamente retas).
  flames.push(makeFlame(tex, mainScale * 0.62, phase + 4.1, x + 0.020, y, z + 0.010, { color: 0xff7a2a, opacity: 0.55, hMul: H * 1.05, sway: 0.02, rot: 0.30 }));
  flames.push(makeFlame(tex, mainScale * 0.46, phase + 4.8, x - 0.022, y, z - 0.011, { color: 0xff6a28, opacity: 0.5, hMul: H * 0.95, sway: 0.022, rot: -0.26 }));
  flames.push(makeFlame(tex, mainScale * 0.40, phase + 5.4, x + 0.014, y, z - 0.016, { color: 0xff8a35, opacity: 0.45, hMul: H * 0.9, sway: 0.024, rot: -0.22 }));
  // chamas secundárias: nascem DA MESMA BASE, com offsets horizontais pequenos —
  // dão volume/profundidade sem flutuar (nenhuma ponta solta no ar).
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * 6.283 + phase * 0.5;
    const rad = mainScale * 0.5 * (0.7 + (i % 2) * 0.4);
    flames.push(makeFlame(tex, mainScale * (0.42 + (i % 2) * 0.16), phase + 3.1 + i * 0.7,
      x + Math.cos(a) * rad, y, z + Math.sin(a) * rad,
      { color: 0xff8a3a, opacity: 0.7, hMul: H * 0.9, sway: 0.018 }));
  }
  return flames;
}

// PARTE 3 — Brasas/faíscas (embers): partículas quentes que sobem da chama.
// Textura REALISTA com orientação CORRETA (igual à chama): mini-labareda com
// BASE LARGA E BRILHANTE em baixo (branco-quente) e PONTA FINA em cima
// (afunilando para o topo, mais vermelha) — NÃO fica de ponta-cabeça.
function emberTexture() {
  const w = 10, h = 18;
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(w, h);
  // coordenadas NORMALIZADAS (como a textura da chama): nx em [-1,1], half em unidades normalizadas.
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    const nx = (x - w / 2) / (w / 2);             // -1..1 (horizontal)
    const ny = y / (h - 1);                       // 0 (topo) .. 1 (base)
    // Silhueta da chama: LARGA/CHEIA na base, afunilando para PONTA FINA no topo.
    let half = 0.46 * Math.pow(ny, 0.6);       // ny=0 (topo) -> 0 (ponta fina); ny=1 (base) -> 0.46 (base larga)
    // BORDAS ORGÂNICAS: ondulação irregular da borda (múltiplas octaves), mais forte
    // no topo — a faísca tem bordas irregulares, não é uma mini-labareda lisa.
    half += 0.08 * Math.sin(ny * 9.0 + Math.sin(nx * 5.0) * 1.6) * (0.4 + ny);
    half += 0.04 * Math.sin(ny * 15.0 - Math.sin(nx * 9.0) * 2.2) * (0.2 + ny);
    half = Math.max(0.01, half);
    const ax = Math.abs(nx);
    let r = 0, g = 0, b = 0, a = 0;
    if (ax <= half && half > 0.001) {
      const edge = 1 - ax / half;                  // 1 no centro, 0 na borda
      // brilho: BASE (embaixo) mais brilhante (núcleo quente no combustível);
      // PONTA (em cima) mais escura (vermelho) — orientação correta, não invertida.
      // TURBULÊNCIA INTERNA: listras que variam o brilho da faísca.
      const turb = 0.10 * Math.sin(nx * 12.0 + ny * 8.0);
      const f = edge * (0.45 + 0.55 * ny) * (1 + turb);
      const aF = Math.pow(f, 1.2);
      const t = ny;                                // 0 topo, 1 base
      r = 255;
      g = Math.round(80 + 165 * t);               // topo vermelho -> base branco-quente
      b = Math.round(30 + 185 * t);
      a = aF;
    }
    img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = a * 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false; tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true;
  return tex;
}

// Uma brasa/faísca: sobe da chama, deriva, tremeluz e RESFRIA (cor passa de
// branco-quente para laranja-vermelho) antes de desvanecer (se recicla).
// Aspecto: mini-labareda com base larga embaixo e ponta fina em cima (igual à chama).
function makeEmber(tex, x, y, z, size, life, height, seed) {
  // variação de temperatura: cada brasa nasce mais ou menos quente (branco-quente
  // -> laranja). cor inicial = "hot", e o tick a resfria em direção a "cool".
  const hot = new THREE.Color().setHSL(0.085 + Math.random() * 0.02, 1, 0.68 + Math.random() * 0.12);
  const cool = new THREE.Color().setHSL(0.07, 1, 0.42 + Math.random() * 0.06);
  const mat = new THREE.SpriteMaterial({ map: tex, color: hot, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(size, size * 1.8, 1);
  sp.position.set(x, y, z);
  return { sprite: sp, baseX: x, baseY: y, baseZ: z, size, life, height, hot, cool, phase: (seed === undefined ? Math.random() : seed) * 6.28, sway: 0.015 + Math.random() * 0.02, spin: (Math.random() - 0.5) * 0.9, age: Math.random() * life };
}

// PARTE 4 — Halo de brilho (glow): sprite grande e suave ao redor do fogo,
// dando o aspeto de luz difusa emitida pela chama (visível de dia e de noite).
function glowTexture() {
  const s = 64;
  const canvas = document.createElement('canvas');
  canvas.width = s; canvas.height = s;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(s, s);
  const cx = s / 2 - 0.5, cy = s / 2 - 0.5;
  const maxD = Math.sqrt(cx * cx + cy * cy);
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const i = (y * s + x) * 4;
    const dx = (x - cx) / maxD, dy = (y - cy) / maxD;
    const d = Math.sqrt(dx * dx + dy * dy);   // 0 centro .. 1 borda
    // TURBULÊNCIA INTERNA: manchas quentes (branco) e frias (laranja) no halo,
    // para o brilho não ficar plano. Frequências altas dão o "ardor" granulado.
    const tx = dx * 3.0, ty = dy * 3.0;
    const turb = 0.10 * Math.sin(tx * 6.0 + ty * 4.0)
               + 0.06 * Math.sin(tx * 11.0 - ty * 8.0 + 1.2)
               + 0.04 * Math.sin(tx * 17.0 + ty * 15.0 + 2.1);
    // falloff suave: centro quente -> laranja -> transparente.
    const f = Math.max(0, 1 - d) * (1 + turb);
    const a = Math.pow(Math.max(0, f), 2.4);
    let r, g, b;
    if (f > 0.66) { r = 255; g = 242; b = 215; }     // centro: branco-quente (mais quente)
    else if (f > 0.33) { r = 255; g = 170; b = 80; }  // meio: laranja
    else { r = 255; g = 115; b = 50; }                // borda: laranja-escuro
    // realce azulado no núcleo (mistura com o núcleo azul do fogo).
    if (f > 0.78) { r = r * 0.82; g = g * 0.86; b = b * 1.10; }
    img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = a * 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false; tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true;
  return tex;
}

function makeGlow(tex, scale, x, y, z, color, opacity, phase) {
  const mat = new THREE.SpriteMaterial({ map: tex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(scale, scale, 1);
  sp.position.set(x, y, z);
  return { sprite: sp, baseScale: scale, baseX: x, baseY: y, baseZ: z, opacity,
    phase: phase === undefined ? Math.random() * 6.28 : phase, sway: 0.02 + Math.random() * 0.03 };
}

// FUMO (smoke): penacho acima da chama. Texturas de puffs MACIOS com bordas
// wispy orgânicas (3 variantes, para os puffs não ficarem idênticos). Fumaça de
// verdade: blending NORMAL (não aditiva — não emite luz), bordas macias, cinza.
function smokeTextures() {
  const out = [];
  const seeds = [0, 1.7, 3.1];
  for (const sd of seeds) {
    const s = 64;
    const canvas = document.createElement('canvas');
    canvas.width = s; canvas.height = s;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(s, s);
    const cx = s / 2 - 0.5, cy = s / 2 - 0.5;
    const maxD = Math.sqrt(cx * cx + cy * cy);
    for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
      const i = (y * s + x) * 4;
      const dx = x - cx, dy = y - cy;
      const d = Math.sqrt(dx * dx + dy * dy) / maxD;
      const ang = Math.atan2(dy, dx);
      // base radial suave com Bordas ORGÂNICAS: múltiplos lobos angulares de
      // diferentes frequências — a fumaça não é um círculo perfeito.
      const base = Math.max(0, 1 - d);
      const wisp = 0.70 + 0.20 * Math.sin(ang * 3 + sd) + 0.10 * Math.sin(ang * 7 + sd * 1.7);
      const lobe = 1.0 + 0.07 * Math.sin(ang * 4 + sd * 2.3) + 0.05 * Math.sin(ang * 11 + sd * 0.7);
      // MOTILHÕES INTERNOS SÚAVES: nuvens dentro da fumaça, mais densas no centro
      // e esparsas nas bordas (turbulência radial + angular).
      const nx = dx / maxD * 6.0, ny = dy / maxD * 6.0;
      const mottle = 1.0 + 0.16 * Math.sin(nx * 2.3 + ny * 1.7 + sd)
                     + 0.10 * Math.sin(nx * 5.1 - ny * 4.2 + sd * 1.4)
                     + 0.06 * Math.sin(nx * 9.0 + ny * 8.0 + sd * 0.5);
      const edge = Math.pow(base, 1.6) * Math.max(0, wisp) * lobe * Math.max(0, mottle);
      const a = Math.min(1, edge);
      img.data[i] = 255; img.data[i + 1] = 255; img.data[i + 2] = 255;
      img.data[i + 3] = a * 255;
    }
    ctx.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(canvas);
    tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearFilter;   // fumaça é macia
    tex.generateMipmaps = false; tex.colorSpace = THREE.SRGBColorSpace; tex.needsUpdate = true;
    out.push(tex);
  }
  return out;
}

// Cor do fogo: bafos de fumo próximos à chama são iluminados por ela (brilho
// quente que tremeluz com a chama e esmaece conforme a fumaça sobe).
// Criado lazily: THREE só está disponível depois de createHeldTorch() atribuí-lo.
let FIRE_GLOW = null;
function fireGlow() { if (!FIRE_GLOW) FIRE_GLOW = new THREE.Color(0xff8a3a); return FIRE_GLOW; }

// Um puff de fumo: sobe (mais rápido no início, desacelera), deriva (drift cresce
// com a altura), cresce, gira devagar e desvanece; cor resfria de quente/claro
// (perto da chama) para frio/cinza (no alto).
function makeSmoke(tex, x, y, z, size, life, height, driftX, driftZ, spin, seed) {
  const hot = new THREE.Color(0xc9c2b8);    // quente/iluminado pelo fogo (na base)
  const cool = new THREE.Color(0x6e6e76);   // frio/cinza (no alto)
  const mat = new THREE.SpriteMaterial({ map: tex, color: hot, blending: THREE.NormalBlending, depthWrite: false, transparent: true });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(size, size, 1);
  sp.position.set(x, y, z);
  return { sprite: sp, baseX: x, baseY: y, baseZ: z, size, life, height, driftX, driftZ, spin, hot, cool, peak: 0.28 + Math.random() * 0.14, phase: (seed === undefined ? Math.random() : seed) * 6.28, age: Math.random() * life };
}

function buildTorch(coalDensity, shape, strips) {
  const group = new THREE.Group();
  const woodMat = matFromSlot(SLOT.WOOD_R, coalDensity);
  const bandMat = matFromSlot(SLOT.BAND, coalDensity);
  bandMat.side = THREE.DoubleSide;   // visível de qualquer ângulo da câmera
  // REFLEXO DO FOGO na faixa: brilho quente (emissive) que tremeluz com o fogo —
  // como a luz do fogo se refletindo/rebatendo no tecido da faixa.
  bandMat.emissive = new THREE.Color(0xff5a1e);
  bandMat.emissiveIntensity = 0.0;

  // Bastão QUADRADO (haste quadrada, estilo bloco) — eixo vertical.
  // Mais alto: a ponta superior penetra a base do carvão, conectando os dois (não fica solto).
  // Centralizado NO CENTRO do carvão (COAL_CX/COAL_CZ) — alinha o graveto com o eixo do carvão.
  const stick = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.60, 0.1), woodMat);
  stick.position.set(COAL_CX, 0.30, COAL_CZ);
  group.add(stick);

  // Carvão (formato arredondado — opção 2 aprovada), alinhado ao eixo (sem rotação,
  // para a moldura encaixar nas 4 faces). Topo livre. glow=true = em brasa (início).
  const coal = new THREE.Mesh(coalGeometry('rounded'), coalMat(SLOT.COAL, coalDensity, true));
  coal.position.set(COAL_CX, COAL_Y, COAL_CZ);
  group.add(coal);

  // 2 faixas squircle em relevo (mesmo formato do carvão), cruzando em X sobre o carvão.
  for (const s of strips) {
    group.add(makeStrip(s.y, COAL_CX, COAL_CZ, COAL_HALF, BAND_RELIEF, BAND_THICK, BAND_H, BAND_EXPONENT, s.tilt, s.diag, bandMat));
  }

  // PARTE 7 — FOGO ENVOLVENDO o carvão e as faixas (como as faixas envolvem o carvão):
  // chamas distribuídas em ANÉIS ao redor da superfície do carvão e ao redor do anel
  // de cada faixa, com bases NA SUPERFÍCIE (encaixadas, sem flutuar) + central + secundária.
  // Ativa quando a brasa está ON.
  const flameTex = flameTexture();
  const emberTex = emberTexture();
  const glowTex = glowTexture();
  const fire = [];
  const embers = [];
  const glows = [];
  const coalTop = COAL_Y + 0.135;   // topo do carvão (0.855)

  // Chama central: grande, alta e cheia — base EXATA no topo do carvão (sem flutuar).
  const C_SCALE = 0.25, C_HMUL = 2.3;
  const C_H = C_SCALE * C_HMUL;                // altura da chama central
  const C_Y = coalTop - 0.04;   // base da chama (encaixada no carvão)
  for (const f of makeFlameCluster(flameTex, 0.02, C_Y, 0.015, C_SCALE, Math.random(), C_HMUL)) {
    group.add(f.sprite); fire.push(f);
  }
  // Chama secundária atrás (profundidade): base também no carvão.
  const S_SCALE = 0.16, S_HMUL = 2.8;
  const S_Y = coalTop - 0.03;   // base da chama (encaixada no carvão)
  for (const f of makeFlameCluster(flameTex, 0.05, S_Y, -0.02, S_SCALE, Math.random(), S_HMUL)) {
    group.add(f.sprite); fire.push(f);
  }

  // ANEL de chamas ENVOLVENDO o carvão: bases na superfície (rim), saindo para cima.
  const wrapN = 11;
  const wrapR = COAL_HALF * 0.85;
  for (let i = 0; i < wrapN; i++) {
    const a = (i / wrapN) * Math.PI * 2;
    const wx = COAL_CX + Math.cos(a) * wrapR;
    const wz = COAL_CZ + Math.sin(a) * wrapR;
    const wy = coalTop - 0.03;                   // base na superfície do carvão (encaixada)
    const fs = 0.085 + (i % 2) * 0.015;
    for (const f of makeFlameCluster(flameTex, wx, wy, wz, fs, Math.random(), 1.9)) {
      group.add(f.sprite); fire.push(f);
    }
    // brasa dessa chama do anel (tamanhos variados).
    const ebY = wy + fs * 1.9;
    const e = makeEmber(emberTex, wx, ebY, wz, 0.012 + (i % 3) * 0.004, 2.0, 0.18 + (i % 3) * 0.05, Math.random());
    group.add(e.sprite); embers.push(e);
  }
  // Brasas da chama central (mais intensas, pontos em variação de temperatura).
  for (let k = 0; k < 8; k++) {
    const e = makeEmber(emberTex, (Math.random() - 0.5) * 0.06, C_Y + C_H * 0.4, (Math.random() - 0.5) * 0.06,
      0.016 + Math.random() * 0.010, 2.2 + Math.random() * 0.8, 0.26 + Math.random() * 0.16, Math.random());
    group.add(e.sprite); embers.push(e);
  }
  // Brilho ENVOLVENDO o carvão (anel, mesma forma squircle das faixas):
  // sprites de glow distribuídos ao redor da superfície do carvão, envolvendo-o.
  const coalGlowE = 2 / BAND_EXPONENT;
  const coalGlowN = 10;
  const coalGlowR = COAL_HALF * 0.92;
  for (let i = 0; i < coalGlowN; i++) {
    const a = (i / coalGlowN) * Math.PI * 2;
    const [gx, gz] = squirclePoint(coalGlowR, a, coalGlowE);
    const gy = coalTop - 0.01;   // no nível da superfície (envolvendo, sem flutuar)
    const g = makeGlow(glowTex, 0.34, COAL_CX + gx, gy, COAL_CZ + gz, 0xffb070, 0.12);
    group.add(g.sprite); glows.push(g);
  }
  // brilho baixo no centro do topo (para a chama central, próximo ao carvão).
  const coalTopGlow = makeGlow(glowTex, 0.5, 0.02, coalTop + 0.05, 0.015, 0xffb070, 0.13);
  group.add(coalTopGlow.sprite); glows.push(coalTopGlow);

  // FAIXAS: fogo ENVOLVENDO o anel de cada faixa (como a faixa envolve o carvão).
  for (const s of strips) {
    const outerHalf = (COAL_HALF + BAND_RELIEF) + BAND_THICK;
    const e = 2 / BAND_EXPONENT;
    const bandN = 6;
    for (let i = 0; i < bandN; i++) {
      const a = (i / bandN) * Math.PI * 2;
      const [bx, bz] = squirclePoint(outerHalf + 0.008, a, e);
      // posição local no anel da faixa, depois rotacionada pela faixa.
      const local = new THREE.Vector3(bx, -BAND_H * 0.5 + BAND_THICK * 0.4, bz);
      local.applyEuler(new THREE.Euler(s.tilt, s.diag, 0));
      const fx = local.x + COAL_CX, fy = local.y + s.y, fz = local.z + COAL_CZ;
      for (const f of makeFlameCluster(flameTex, fx, fy, fz, 0.065, Math.random(), 1.7)) {
        group.add(f.sprite); fire.push(f);
      }
      // brasa da faixa.
      const be = makeEmber(emberTex, fx, fy + 0.07, fz, 0.012, 1.8, 0.16, Math.random());
      group.add(be.sprite); embers.push(be);
    }
    // Brilho ENVOLVENDO o anel da faixa (mesma forma squircle, como a faixa envolve o carvão).
    const bandGlowN = 5;
    for (let i = 0; i < bandGlowN; i++) {
      const a = (i / bandGlowN) * Math.PI * 2;
      const [bgx, bgz] = squirclePoint(outerHalf + 0.008, a, e);
      const bgLocal = new THREE.Vector3(bgx, -BAND_H * 0.5 + BAND_THICK * 0.4, bgz);
      bgLocal.applyEuler(new THREE.Euler(s.tilt, s.diag, 0));
      const bgxw = bgLocal.x + COAL_CX, bgyw = bgLocal.y + s.y + 0.02, bgzw = bgLocal.z + COAL_CZ;
      const bg = makeGlow(glowTex, 0.17, bgxw, bgyw, bgzw, 0xff9a55, 0.10);
      group.add(bg.sprite); glows.push(bg);
    }
  }

  // FUMO (smoke): penacho acima da chama central — puffs macios subindo com deriva.
  const smokeTex = smokeTextures();
  const smoke = [];
  const smokeY = C_Y + C_H * 0.5;   // topo da chama central (origem do fumo)
  for (let i = 0; i < 12; i++) {
    const a = Math.random() * Math.PI * 2;
    const rad = Math.random() * 0.09;
    const s = makeSmoke(smokeTex[i % smokeTex.length],
      COAL_CX + Math.cos(a) * rad, smokeY + Math.random() * 0.06, COAL_CZ + Math.sin(a) * rad,
      0.16 + Math.random() * 0.10,        // size (cresce ao subir)
      3.0 + Math.random() * 2.0,         // life
      0.9 + Math.random() * 0.7,         // altura de subida
      (Math.random() - 0.5) * 0.10,      // deriva X
      (Math.random() - 0.5) * 0.10,      // deriva Z
      0.15 + Math.random() * 0.25,       // rotação lenta
      Math.random());
    group.add(s.sprite); smoke.push(s);
  }

  // LUZ DO FOGO: pequenos pontos quentes EM CÍRCULO ao redor do carvão (frente,
  // trás e lateral), iluminando TODAS as faces do bastão + carvão/faixas com luz
  // quente e trêmula — o fogo iluminando o objeto que ele emana de todos os lados,
  // não apenas uma face. Todos os pontos tremem com a mesma faixa da chama.
  const fireLightRing = [];
  for (let i = 0; i < 3; i++) {
    const ang = (Math.PI * 2 * i) / 3;          // frente, lateral, trás
    const light = new THREE.PointLight(0xff8a3a, 0, 5.5, 2);
    light.position.set(
      COAL_CX + Math.sin(ang) * 0.28,
      coalTop - 0.02,
      COAL_CZ + Math.cos(ang) * 0.28
    );
    fireLightRing.push(light);
    group.add(light);
  }

  return { group, coal, emberLight: new THREE.PointLight(0xff9a4e, 0, 8, 2), fireLightRing, fire, embers, glows, smoke, bandMat };
}

// ===================== WRAPPERS =====================

// Pose da tocha na mão (primeira pessoa). A origem da tocha é a BASE do graveto
// (y=0); o grupo é posicionado com essa base NA palma e rotacionado de modo que
// o carvão + a chama fiquem ERGUEIDOS (quase na vertical), levemente inclinados
// para a frente para a chama ficar visível. A rotação é aplicada APENAS no
// grupo — o anchor da mão permanece na identidade (não se acumula rotação).
export const HELD_TORCH_POSE = Object.freeze({
    position: [0.14, -0.28, -0.12],          // base do graveto NA palma (abaixo do cotovelo/grip)
    rotation: [-6 * Math.PI / 180, 0, 0],    // pitch: leve inclinação para a frente
    scale: 0.88,
});

/** Constrói a tocha realista. Retorna o grupo + partes animáveis + luzes.
 *  As luzes (emberLight, fireLightRing) são crianças do grupo (iluminam a tocha
 *  localmente em todas as faces). A iluminação do MUNDO é feita pelo heldTorchLight
 *  existente no game.js. */
export function createHeldTorch(THREE_) {
    THREE = THREE_;
    const torch = buildTorch(COAL_DENSITY.COAL_HOT, 'rounded', [
        { y: COAL_Y - 0.08, tilt: 0.0, diag: 0.0 },
        { y: COAL_Y + 0.04, tilt: 0.3, diag: 0.4 },
    ]);
    torch.group.position.set(...HELD_TORCH_POSE.position);
    torch.group.rotation.set(...HELD_TORCH_POSE.rotation, 'YXZ');
    torch.group.scale.setScalar(HELD_TORCH_POSE.scale);
    return torch;
}

/** Aplica a pose da tocha ao anchor da mão (rotação/escalar do anchor). */
export function applyHeldTorchPose(anchor) {
    anchor.rotation.set(...HELD_TORCH_POSE.rotation, 'YXZ');
    anchor.scale.setScalar(HELD_TORCH_POSE.scale);
}

/** Animação da tocha na mão: fogo, brasas, halo, fumaça, carvão, faixas e luz.
 *  `now` = performance.now(); `dt` = segundos; `lit` = a chama está acesa. */
export function updateHeldTorch(torch, now, dt, lit = true) {
    if (!torch) return;
    if (lit) {
        torch.fire.forEach(f => {
            const t = now * 0.008 + f.phase;
            const flick = Math.max(0, 0.6 + 0.4 * Math.sin(t * 3.3 + f.phase) * Math.sin(t * 7.1 + f.phase * 1.3)
                + 0.12 * Math.sin(t * 11.7 + f.phase * 2.1) + 0.06 * Math.sin(t * 15.3 + f.phase * 3.1));
            f.sprite.scale.set(f.baseScale * flick, f.baseScale * f.hMul * flick, 1);
            f.sprite.material.opacity = f.opacity * (0.65 + 0.35 * flick);
            f.sprite.position.x = f.baseX + Math.sin(t * 2.0 + f.phase * 1.7) * f.sway * 0.7
                                 + Math.sin(t * 3.1 + f.phase * 2.2) * f.sway * 0.35;
            f.sprite.position.z = f.baseZ + Math.cos(t * 1.7 + f.phase * 2.3) * f.sway * 0.7
                                 + Math.cos(t * 2.6 + f.phase * 1.9) * f.sway * 0.35;
            f.sprite.position.y = f.baseY + f.baseScale * f.hMul * 0.5 + Math.sin(t * 2.2 + f.phase) * 0.006;
        });
        torch.embers.forEach(e => {
            e.age += dt;
            if (e.age > e.life) e.age -= e.life;
            const p = e.age / e.life;
            const twinkle = 0.5 + 0.5 * Math.sin(now * 0.022 + e.phase) * Math.sin(now * 0.013 + e.phase * 1.7);
            const fadeIn = Math.min(1, p / 0.12);
            const fadeOut = 1 - Math.min(1, Math.max(0, (p - 0.75) / 0.25));
            const s = e.size * (0.65 + 0.75 * twinkle) * (1 - p * 0.35);
            const sw = e.sway * (1 - p * 0.3);
            const dx = Math.sin(now * 0.003 + e.phase) * sw + Math.sin(now * 0.0051 + e.phase * 2.2) * sw * 0.5;
            const dz = Math.cos(now * 0.0027 + e.phase * 1.4) * sw + Math.cos(now * 0.0043 + e.phase * 1.9) * sw * 0.5;
            e.sprite.position.set(e.baseX + dx, e.baseY + p * e.height + Math.sin(now * 0.004 + e.phase * 1.6) * 0.004 * p, e.baseZ + dz);
            e.sprite.scale.set(s, s * 1.8, 1);
            e.sprite.rotation.z = e.spin * e.age;
            const tt = Math.min(1, p * 0.9);
            e.sprite.material.color.copy(e.hot).lerp(e.cool, tt * tt * (3 - 2 * tt));
            e.sprite.material.opacity = Math.max(0, twinkle * fadeIn * fadeOut);
        });
        const lightFlick = 0.75 + 0.25 * Math.sin(now * 0.013) * Math.sin(now * 0.007 + 1.7) + 0.08 * Math.sin(now * 0.022);
        torch.glows.forEach(g => {
            const t = now * 0.006 + g.phase;
            const breathe = 0.9 + 0.10 * Math.sin(t * 2.3 + g.phase) * Math.sin(t * 5.0 + g.phase * 1.3);
            const s = g.baseScale * (0.90 + 0.10 * lightFlick) * (0.97 + 0.03 * breathe);
            g.sprite.scale.set(s, s, 1);
            g.sprite.material.opacity = g.opacity * (0.40 + 0.30 * lightFlick) * (0.9 + 0.1 * breathe);
            g.sprite.position.x = g.baseX + Math.sin(t * 1.6 + g.phase) * g.sway * 0.5 + Math.sin(t * 2.7 + g.phase * 1.7) * g.sway * 0.25;
            g.sprite.position.z = g.baseZ + Math.cos(t * 1.4 + g.phase * 1.2) * g.sway * 0.5 + Math.cos(t * 2.4 + g.phase * 1.5) * g.sway * 0.25;
        });
        const fireFlick = Math.max(0, 0.55 + 0.45 * Math.sin(now * 0.008 + 1.1) * Math.sin(now * 0.014 + 0.7) + 0.12 * Math.sin(now * 0.022 + 2.3));
        torch.smoke.forEach(s => {
            s.age += dt;
            if (s.age > s.life) s.age -= s.life;
            const p = s.age / s.life;
            const rise = s.height * (1 - (1 - p) * (1 - p));
            const sway = 0.02 + p * 0.05;
            const wob = Math.sin(now * 0.0022 + s.phase * 1.8) * 0.006 * (1 - p * 0.4);
            s.sprite.position.set(s.baseX + s.driftX * p * p + Math.sin(now * 0.0016 + s.phase) * sway,
                                  s.baseY + rise + wob,
                                  s.baseZ + s.driftZ * p * p + Math.cos(now * 0.0014 + s.phase * 1.3) * sway);
            const breathe = 1 + 0.05 * Math.sin(now * 0.003 + s.phase * 2.1) * (1 - p);
            const sc = s.size * (0.5 + p * 1.7) * breathe;
            s.sprite.scale.set(sc, sc, 1);
            s.sprite.rotation.z = s.spin * s.age;
            s.sprite.material.opacity = Math.max(0, s.peak * Math.sin(Math.PI * p));
            const baseC = s.hot.clone().lerp(s.cool, Math.min(1, p * 0.9));
            s.sprite.material.color.copy(baseC).lerp(fireGlow(), (1 - p) * fireFlick * 0.35);
        });
        const base = 1.3;
        torch.emberLight.intensity = base * Math.max(0.7, lightFlick);
        torch.coal.material.emissiveIntensity = (1.2 + 0.9 * fireFlick) + 0.2 * Math.sin(now * 0.012);
        torch.bandMat.emissiveIntensity = 0.32 * fireFlick;
        const fireI = 0.6 * fireFlick;
        for (const l of torch.fireLightRing) l.intensity = fireI;
    } else {
        torch.fire.forEach(f => { f.sprite.scale.set(0, 0, 1); f.sprite.material.opacity = 0; });
        torch.embers.forEach(e => { e.sprite.material.opacity = 0; });
        torch.glows.forEach(g => { g.sprite.scale.set(0, 0, 1); g.sprite.material.opacity = 0; });
        torch.smoke.forEach(s => { s.sprite.material.opacity = 0; s.sprite.scale.set(0, 0, 1); });
        torch.emberLight.intensity = 0;
        torch.bandMat.emissiveIntensity = 0;
        for (const l of torch.fireLightRing) l.intensity = 0;
    }
}
