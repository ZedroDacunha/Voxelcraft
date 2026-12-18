"""Teste de duas sessões reais. Requer Playwright e o jogo em localhost:8000."""
import asyncio
import os
import sys
import traceback

from playwright.async_api import async_playwright

# Diagnóstico de CI: cada etapa anuncia o nome antes de rodar. Quando o job
# falha, a última linha "etapa:" do log diz exatamente onde — sem isso o
# rastro do Playwright aponta para a linha do assert e não para o bloco.
_etapa = "início"
_erros_pagina = []


def etapa(nome):
    global _etapa
    _etapa = nome
    print(f"etapa: {nome}", flush=True)


def registrar_erro_pagina(error):
    _erros_pagina.append(str(error))
    print("Erro no jogo:", error, flush=True)


async def copy_code(page):
    await page.wait_for_function("document.querySelector('#online-output').value.length > 0")
    return await page.locator("#online-output").input_value()


async def main():
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(
            executable_path=os.getenv("CHROME_BIN"),
            args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader",
                  "--disable-renderer-backgrounding", "--disable-background-timer-throttling"],
        )
        # Cada página tem armazenamento independente, como em dois computadores.
        host = await browser.new_page(viewport={"width": 800, "height": 520})
        guest = await browser.new_page(viewport={"width": 800, "height": 520}, has_touch=True)
        for page in (host, guest):
            page.on("pageerror", registrar_erro_pagina)
            await page.add_init_script("""localStorage.setItem('voxel-sandbox/game-settings/v1',
                JSON.stringify({renderDistance: 2, graphics: '0.5', volume: 0}))""")
            await page.goto("http://localhost:8000/?debug&sw=0&mesherWorkers=2" + ("&touch=1" if page == guest else ""))
            await page.locator("#online-open").click()

        etapa("convite: host abre a sala")
        await host.locator("#online-host").click()
        await guest.locator("#online-join").click()
        await guest.locator("#online-input").fill(await copy_code(host))
        await guest.locator("#online-next").click()
        await host.locator("#online-input").fill(await copy_code(guest))
        await host.locator("#online-next").click()
        etapa("convite: os dois se encontram (peerPosition)")
        for page in (host, guest):
            await page.wait_for_function("window.dbg?.peerPosition()", timeout=120000)
        assert await host.evaluate("ACTIVE_WORLD.seed") == await guest.evaluate("ACTIVE_WORLD.seed")

        etapa("blocos: réplica nas duas pontas")
        coords = await guest.evaluate("dbg.position().map(Math.floor)")
        coords[1] = min(61, coords[1] + 3)
        for sender, receiver, block in [(host, guest, 3), (guest, host, 1), (guest, host, 0)]:
            assert await sender.evaluate("([b, pos]) => dbg.setBlock(b, ...pos)", [block, coords])
            await receiver.wait_for_function("([b, pos]) => dbg.blockAt(...pos) === b", arg=[block, coords])

        # O HUD real precisa cobrir a câmera dentro de sólidos e sumir ao
        # restaurar o voxel. O host está pausado, então não há dano nem queda.
        etapa("sufocamento: overlay cobre e limpa")
        await host.bring_to_front()
        eye = await host.evaluate("""async () => {
            const { EYE_STAND } = await import('/src/world/world-constants.js');
            const p=dbg.position();return [Math.floor(p[0]),Math.floor(p[1]+EYE_STAND),Math.floor(p[2])];
        }""")
        original = await host.evaluate("p => dbg.blockAt(...p)", eye)
        stone, dirt = await host.evaluate("async () => {const {ID}=await import('/world-catalog.js');return [ID.STONE,ID.DIRT]}")
        try:
            textures = []
            for block in (stone, dirt):
                assert await host.evaluate("([id,p]) => dbg.setBlock(id,...p)", [block, eye])
                await host.wait_for_function("""() => {
                    const el=document.querySelector('#suffocation-overlay');
                    return !el.hidden && getComputedStyle(el).backgroundImage.includes('data:image/png');
                }""")
                style = await host.locator("#suffocation-overlay").evaluate("""el => {
                    const s=getComputedStyle(el),r=el.getBoundingClientRect();
                    return {image:s.backgroundImage,opacity:s.opacity,background:s.backgroundColor,
                        pointer:s.pointerEvents,width:r.width,height:r.height};
                }""")
                if textures:
                    await host.wait_for_function("old => getComputedStyle(document.querySelector('#suffocation-overlay')).backgroundImage !== old", arg=textures[-1])
                    style["image"] = await host.locator("#suffocation-overlay").evaluate("el => getComputedStyle(el).backgroundImage")
                textures.append(style["image"])
                assert style["opacity"] == "1" and style["pointer"] == "none", style
                assert style["background"] == "rgb(32, 27, 22)" and style["width"] >= 800 and style["height"] >= 520, style
            assert textures[0] != textures[1]
        finally:
            assert await host.evaluate("([id,p]) => dbg.setBlock(id,...p)", [original, eye])
        await host.wait_for_function("document.querySelector('#suffocation-overlay').hidden")
        print("Overlay de sufocamento: cobertura, textura e limpeza verificadas em navegador", flush=True)

        # O jogo real mantém a luz da mão mesmo guardada; tocha colocada
        # altera apenas o mapa de luz, sem objetos PointLight extras.
        etapa("luz: tocha colocada e removida")
        torch_id = await host.evaluate("async () => (await import('/world-catalog.js')).ID.TORCH")
        assert await host.evaluate("dbg.pointLights()") == {"count": 1, "active": 0}
        assert await host.evaluate("([id,pos]) => dbg.setBlock(id,...pos)", [torch_id, coords])
        await host.wait_for_function("pos => dbg.lightAt(...pos)?.block === 14", arg=coords)
        assert await host.evaluate("dbg.pointLights()") == {"count": 1, "active": 0}
        assert await host.evaluate("pos => dbg.setBlock(0,...pos)", coords)
        await host.wait_for_function("pos => dbg.lightAt(...pos)?.block === 0", arg=coords)
        await host.wait_for_function("pos => {const v=dbg.meshVersionAt(pos[0],pos[2]);return v && v.applied===v.version}", arg=coords)
        stats = await host.evaluate("dbg.meshWorker()")
        assert stats["available"] and stats["completed"] > 0 and stats["recycled"] > 0 and stats["poolReused"] > 0, stats
        assert stats["workers"] == 2 and stats["averageMs"] > 0, stats
        print("Worker mesher:", stats)

        etapa("chat: colega envia e host recebe")
        await guest.locator("#btn-play").tap()
        await guest.locator('[data-touch="chat"]').tap()
        await guest.locator("#chat-input").fill("Oi, colega!")
        await guest.locator("#chat-input").press("Enter")
        await host.get_by_text("Colega: Oi, colega!", exact=True).wait_for()

        etapa("saída: host volta ao menu e a sala do colega encerra")
        # O botão do título já existe no HTML antes de world-menu.js ligar o clique.
        async with host.expect_event("domcontentloaded"):
            await host.locator("#btn-worlds").click()
        await guest.locator("#online-ended").wait_for()
        await host.locator("#btn-open-worlds").click()
        await host.locator("#world-list .world-card h2").filter(has_text="Dupla ·").wait_for()
        async with guest.expect_event("domcontentloaded"):
            await guest.locator("#online-leave").click()
        await guest.locator("#btn-open-worlds").click()
        await guest.locator("#world-list .world-empty").wait_for()
        etapa("save: IndexedDB em worker de módulo")
        # Prova IndexedDB real em Worker de módulo, sem fallback da página.
        worker_save = await host.evaluate("""async () => {
            const { openDatabase, storeRequest } = await import('/world-storage.js');
            const { createWorldSaveLock } = await import('/world-save-lock.js');
            const { createSaveWorkerClient } = await import('/world-save-worker-client.js');
            const { createWorldSaveCodec } = await import('/world-save-codec.js');
            const { PLAYER_INVENTORY_SIZE } = await import('/world-save-settings.js');
            const saveKey='ci-save-worker',backupKey=saveKey+'-backup',worldId='ci-save-worker',tabId='ci';
            const lock=createWorldSaveLock({openDatabase,saveKey,backupKey,tabId});
            const client=createSaveWorkerClient();
            await lock.acquire();
            try {
                await storeRequest('readwrite',store=>store.put({id:worldId},'world-meta:'+worldId));
                const snapshot={v:1,seed:7,time:123,worldTime:.4,player:{x:0,y:30,z:0,health:20,hunger:20},
                    inventory:Array(PLAYER_INVENTORY_SIZE).fill(null),edits:[['0,0',new Map([[5,0]])]]};
                const ack=await client.save({saveKey,backupKey,worldId,tabId,saveToken:'ci:1'},snapshot);
                const raw=await storeRequest('readonly',store=>store.get(saveKey));
                const meta=await storeRequest('readonly',store=>store.get('world-meta:'+worldId));
                return {wrote:ack.wrote,valid:!!createWorldSaveCodec().validate(raw,7),time:meta.lastSavedAt};
            } finally {
                client.close();await lock.release();
                await storeRequest('readwrite',store=>{store.delete(saveKey);store.delete(backupKey);store.delete('world-meta:'+worldId);});
            }
        }""")
        assert worker_save == {"wrote": True, "valid": True, "time": 123}, worker_save
        etapa("render: água, terreno, capim, jogador, tocha, chuva, FXAA")
        pixels = await host.evaluate("""async () => {
            const { testWaterRender } = await import('/tools/test-water-render.mjs');
            return testWaterRender();
        }""")
        assert pixels["motion"] > 48 and pixels["depth"] > 48, pixels
        light = await host.evaluate("""async () => {
            const { testTerrainLight } = await import('/tools/test-terrain-light.mjs');
            return testTerrainLight();
        }""")
        print("Iluminação do terreno:", light)
        assert light["before"] == light["after"] == 1, light
        assert light["night"] == light["baseline"] and light["torch"] == light["oldTorch"] == light["torchNight"], light
        assert light["torchNight"][0] >= light["torchNight"][2], light
        assert light["torchNoSceneLight"][0] > light["torchNoSceneLight"][1] > light["torchNoSceneLight"][2] > 0, light
        assert light["sun"][0] > light["baseline"][0] > light["shade"][0], light
        assert light["sun"][2] < light["baseline"][2] < light["shade"][2], light
        assert light["neighbor"] == light["cleared"] == light["baseline"], light
        assert light["probeCalls"] == 1, light
        # O destaque é medido na GPU comparando a placa com o alvo marcado e com ele
        # limpo: a região que muda tem de ser exatamente uma célula (128x128 px na
        # sonda de 256, 128 px por bloco), sem um pixel de vizinho. O miolo fica no
        # véu do dia e o canto, onde as duas arestas se somam, satura no contorno —
        # os dois lidos do módulo (com a tinta do brilho), não decorados aqui.
        probe, fill, edge, tint = light["probe"], light["fill"], light["edge"], light["tint"]
        assert probe["box"][2:] == [128, 128], probe
        assert probe["box"][0] == 128, probe
        assert probe["litPixels"] == 128 * 128, probe
        assert fill <= 0.04 and edge <= 0.22, light
        for channel in range(3):
            base = probe["clean"][channel]
            assert abs(probe["low"][channel] - (base + (tint[channel] - base) * fill)) <= 1, probe
            assert abs(probe["high"][channel] - (base + (tint[channel] - base) * edge)) <= 1, probe
            assert probe["high"][channel] > probe["low"][channel], probe
        for channel, (base, selected) in enumerate(zip(light["baseline"][:3], light["selected"][:3])):
            assert abs(selected - (base + (tint[channel] - base) * fill)) <= 1, light

        # Breu: a mesma placa com o brilho do lugar em zero. O véu cai para o piso e
        # a tinta esfria para o cinza-ardósia. A placa da sonda é apagada (a textura
        # de 180 entra como linear, o alvo não aplica a codificação de saída e o
        # Lambert divide por pi: ~57/255), então a ardósia ainda fica ACIMA dela e o
        # destaque clareia de leve — o mesmo sinal da pedra da caverna (23 -> miolo
        # 24, aresta 35). O que se cobra aqui é que marque muito menos que de dia.
        dark = light["darkProbe"]
        dark_fill, dark_edge, dark_tint = light["darkFill"], light["darkEdge"], light["darkTint"]
        assert dark_fill < fill and dark_edge < edge, light
        assert dark_fill <= 0.015 and dark_edge <= 0.14, light
        # Tinta fria (azul acima do vermelho) e mais escura que o branco do dia.
        assert dark_tint[0] < dark_tint[1] < dark_tint[2] < tint[0], light
        # Continua dentro da célula apontada, sem tocar em vizinho.
        assert dark["box"] == probe["box"], dark
        assert dark["litPixels"] <= probe["litPixels"], dark
        for channel in range(3):
            base = dark["clean"][channel]
            # Miolo com o véu do piso, faixa das arestas com o contorno do piso.
            assert abs(dark["low"][channel] - (base + (dark_tint[channel] - base) * dark_fill)) <= 1, dark
            assert abs(dark["high"][channel] - (base + (dark_tint[channel] - base) * dark_edge)) <= 1, dark
            # Contraste do breu abaixo do de dia, canal a canal.
            assert dark["high"][channel] - dark["low"][channel] < probe["high"][channel] - probe["low"][channel], dark
        for channel, (base, selected) in enumerate(zip(light["baseline"][:3], light["darkSelected"][:3])):
            assert abs(selected - (base + (dark_tint[channel] - base) * dark_fill)) <= 1, light
            assert abs(selected - base) < abs(light["selected"][channel] - base), light
        cactus_ground = await host.evaluate("""async () => {
            const { testCactusGroundLightingRender } = await import('/tools/test-cactus-ground-lighting-render.mjs');
            return testCactusGroundLightingRender();
        }""")
        print("Areia/cactos/tocha em WebGL:", cactus_ground)
        assert cactus_ground["faceCount"] > 100 and cactus_ground["pixelsPerCell"] == 32, cactus_ground
        for patch in cactus_ground["skyOnly"]:
            assert all(abs(delta) <= 5 for delta in patch["delta"]), patch
        torch_ground = cactus_ground["torch"]
        assert torch_ground["boost"][0] > 20 and torch_ground["boost"][0] > torch_ground["boost"][1] > torch_ground["boost"][2] > 0, cactus_ground
        weak_torch = cactus_ground["lowTorch"]
        assert abs(weak_torch["influence"] - (1 / 15)) < 1e-6, weak_torch
        assert weak_torch["redDelta"]["minimum"] >= 0 and weak_torch["redDelta"]["mean"] > 0.5, weak_torch
        grass_light = await host.evaluate("""async () => {
            const { testGrassLightingRender } = await import("/tools/test-grass-lighting-render.mjs");
            return await testGrassLightingRender();
        }""")
        print("Iluminação do capim:", grass_light)
        assert grass_light["day"][1] >= 18 and grass_light["day"][1] > grass_light["day"][0] > 0 and grass_light["day"][1] > grass_light["day"][2], grass_light
        assert grass_light["back"][1] > 0 and abs(grass_light["day"][1] - grass_light["back"][1]) < 5, grass_light
        assert grass_light["selected"][1] > grass_light["selected"][0] and grass_light["selected"][1] > grass_light["selected"][2], grass_light
        assert grass_light["dark"][1] < grass_light["day"][1] and grass_light["night"][1] < grass_light["day"][1], grass_light
        assert grass_light["torch"][0] > grass_light["dark"][0] + 5 and grass_light["torch"][0]/grass_light["torch"][1] > grass_light["day"][0]/grass_light["day"][1], grass_light
        player_light = await host.evaluate("""async () => {
            const { testPlayerTorchRender } = await import('/tools/test-player-torch-render.mjs');
            return testPlayerTorchRender();
        }""")
        print("Iluminação do jogador:", player_light)
        for result in player_light.values():
            for key in ["placed", "held"]:
                assert result[key][0] > result["dark"][0] + 10, result
                assert result[key][0] > result[key][1] > result[key][2], result
            assert result["day"][0] > result["dark"][0], result
        torch = await host.evaluate("""async () => {
            const { testPlacedTorchRender } = await import('/tools/test-placed-torch-render.mjs');
            return testPlacedTorchRender();
        }""")
        print("Tocha colocada comparada com a da mão:", torch)
        assert torch["signal"] > 10000 and torch["difference"] < 0.08 and torch["empty"], torch
        rain = await host.evaluate("""async () => {
            const { testRainRender } = await import('/tools/test-rain-render.mjs');
            return testRainRender();
        }""")
        print("Chuva em WebGL:", rain)
        for key, triangles in [("open", 4400), ("low", 900)]:
            assert rain[key]["calls"] == 1 and rain[key]["triangles"] == triangles and rain[key]["lit"] > 0, rain
        for key in ["minimum", "cave"]:
            assert rain[key] == {"calls": 0, "triangles": 0, "lit": 0}, rain
        fxaa = await host.evaluate("""async () => {
            const { testFXAARender } = await import('/tools/test-fxaa-render.mjs');
            return testFXAARender();
        }""")
        print("FXAA em WebGL:", fxaa, flush=True)
        assert fxaa["before"]["calls"] == 1 and fxaa["after"]["calls"] == 2, fxaa
        assert fxaa["before"]["edge"] == 0 and fxaa["after"]["edge"] > 10, fxaa
        assert all(fxaa[key]["error"] == 0 for key in fxaa), fxaa
        assert all(abs(a-b) <= 2 for a,b in zip(fxaa["directColor"]["center"],fxaa["filteredColor"]["center"])), fxaa
        etapa("preview: chuva, sem erro de shader")
        await guest.close()
        shader_errors = []
        host.on("console", lambda msg: shader_errors.append(msg.text) if "Shader Error" in msg.text else None)
        await host.goto("http://localhost:8000/tools/chuva-textura-preview.html")
        assert await host.locator("#samples canvas").count() == 8
        await host.locator("#climate").select_option("night")
        await host.locator("#density").select_option("2048")
        await host.wait_for_function("document.querySelector('#stats').textContent.includes('1 chamada')")
        print("Preview com 2048 gotas:", await host.locator("#stats").inner_text())
        await host.locator("#density").select_option("0")
        await host.wait_for_function("document.querySelector('#stats').textContent.includes('0 chamada')")
        print("Preview sem gotas:", await host.locator("#stats").inner_text())
        assert not shader_errors, shader_errors
        await browser.close()


def _publicar_diagnostico(exc):
    """Grava o rastro onde o CI consegue ler.

    O sandbox de desenvolvimento não alcança o host dos logs do Actions, mas a
    API de *annotations* do check run é pública para quem tem o token. O
    workflow lê este arquivo e o publica; sem ele, uma falha do Playwright só
    aparece como "exit 1" na linha do assert.
    """
    linha = f"etapa: {_etapa}"
    detalhe = "".join(traceback.format_exception_only(type(exc), exc)).strip()
    corpo = [linha, detalhe]
    if _erros_pagina:
        corpo.append("erros de página: " + " | ".join(_erros_pagina[:5]))
    texto = "\n".join(corpo)
    print("DIAGNOSTICO " + texto.replace("\n", " / "), flush=True)
    try:
        with open("ci-diagnostico.txt", "w", encoding="utf-8") as arquivo:
            arquivo.write(texto + "\n")
    except OSError:
        pass


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except BaseException as exc:  # noqa: BLE001 — qualquer falha vira diagnóstico
        _publicar_diagnostico(exc)
        raise
