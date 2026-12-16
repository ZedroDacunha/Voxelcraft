import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { samplePlayerLightingAt, smoothPlayerLighting } from '../src/world/world-lighting.js';
import { createPlayerLighting } from '../src/player/player-lighting.js';
import { createPlayerModel, PLAYER_MODEL_HEIGHT } from '../src/player/player-model.js';
import { createPlayerArmor } from '../src/player/player-armor.js';
import { createFirstPersonArms } from '../src/player/player-first-person-arms.js';
import { rigLocomotion } from '../src/player/player-locomotion.js';
import { ID } from '../world-catalog.js';
import { createHeldPointLight, updateHeldPointLight, heldLightFor, heldLightIntensity, HELD_LIGHT_WARMTH } from '../world-point-lights.js';
import { configureTorchFlicker } from '../world-lighting-effects.js';

test('amostragem nos olhos, torso e pés mantém luz artificial à noite, suave entre voxels',()=>{
    const out={sky:0,block:0}, scratch={sky:0,block:0};
    const cell={sky:15,block:0};
    const read=x=>{cell.block=x<=0?14:0;return cell;};
    for(const first of [true,false]){
        samplePlayerLightingAt(.5,0,.5,1.8,1.65,0,first,read,out,scratch);
        assert.ok(Math.abs(out.sky-.18)<1e-9);assert.ok(Math.abs(out.block-14/15)<1e-9);
        samplePlayerLightingAt(1,0,.5,1.8,1.65,0,first,read,out,scratch);
        assert.ok(Math.abs(out.block-7/15)<1e-9);
        samplePlayerLightingAt(1.5,0,.5,1.8,1.65,1,first,read,out,scratch);
        assert.ok(Math.abs(out.sky-1)<1e-9);assert.equal(out.block,0);
    }
    const a={sky:0,block:0},b={sky:0,block:0},target={sky:1,block:1};
    smoothPlayerLighting(a,target,.1);
    for(let i=0;i<10;i++)smoothPlayerLighting(b,target,.01);
    assert.ok(Math.abs(a.block-b.block)<1e-12);assert.ok(a.block>.6&&a.block<.7);
});

test('avatar, mangas, armaduras e item usam luz estável sem modificar material do mundo',()=>{
    const model=createPlayerModel(THREE),armor=createPlayerArmor(THREE,model,PLAYER_MODEL_HEIGHT/32);
    const rig=rigLocomotion(THREE,model),lighting=createPlayerLighting(THREE);
    lighting.prepareModel(model.root);
    const arms=createFirstPersonArms(THREE,model,rig);
    const uniforms=new Set();
    const inspect=root=>root.traverse(part=>{
        if(!part.isMesh)return;
        for(const material of Array.isArray(part.material)?part.material:[part.material]){
            if(!material.isMeshLambertMaterial&&!material.isMeshStandardMaterial&&!material.isMeshBasicMaterial)continue;
            const shader={uniforms:{},fragmentShader:'#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>\n#include <opaque_fragment>'};
            material.onBeforeCompile(shader);
            assert.ok(shader.uniforms.uVoxelObjectLight);
            assert.match(shader.fragmentShader,/voxelWarmLight/);
            assert.ok(!shader.fragmentShader.includes('\\n'), 'GLSL não recebe escapes literais');
            uniforms.add(shader.uniforms.uVoxelObjectLight);
        }
    });
    for(const metal of ['COPPER','IRON','GOLD','DIAMOND']){
        armor.setEquipment(['HELMET','CHESTPLATE','LEGGINGS','BOOTS'].map(piece=>({id:ID[metal+'_'+piece]})));
        inspect(model.root);inspect(arms.left);inspect(arms.right);
    }
    const terrain=new THREE.MeshLambertMaterial(),first=new THREE.Mesh(new THREE.BoxGeometry(),terrain),third=first.clone();
    lighting.syncHeld(ID.STONE,first,third);inspect(first);inspect(third);
    assert.notEqual(first.material,terrain);assert.equal(first.material,third.material);assert.equal(uniforms.size,1);
    const plain={uniforms:{},fragmentShader:''};terrain.onBeforeCompile(plain);assert.equal(plain.uniforms.uVoxelObjectLight,undefined);
    lighting.update({sky:0,block:0});assert.equal(lighting.uniform.value.x,.2);assert.equal(lighting.uniform.value.y,0);
    lighting.update({sky:0,block:.8});assert.ok(lighting.uniform.value.y>.79);
    const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(),light=createHeldPointLight(THREE,scene);
    updateHeldPointLight(light,camera,ID.TORCH,false,1);
    lighting.update({sky:0,block:0},light.intensity);assert.ok(lighting.uniform.value.y>.5);
    updateHeldPointLight(light,camera,0,false,1);
    lighting.update({sky:0,block:0},light.intensity);assert.equal(lighting.uniform.value.y,0);
    assert.deepEqual(scene.children,[light]);assert.equal(light.intensity,0);
    lighting.clearHeld();assert.equal(first.material,terrain);
    armor.dispose();model.dispose();first.geometry.dispose();terrain.dispose();
});

test('item com material de terreno não herda atributos de chunk nem duplica a função GLSL',()=>{
    const terrain=new THREE.MeshLambertMaterial({map:new THREE.Texture(),vertexColors:true});
    configureTorchFlicker(terrain);
    const mesh=new THREE.Mesh(new THREE.BoxGeometry(),terrain),lighting=createPlayerLighting(THREE);
    lighting.syncHeld(ID.LEAVES,mesh,null);
    const shader={uniforms:{},vertexShader:'#include <common>',fragmentShader:'#include <common>\n#include <color_fragment>\n#include <emissivemap_fragment>'};
    mesh.material.onBeforeCompile(shader);
    assert.equal((shader.fragmentShader.match(/vec3 voxelWarmLight\(/g)??[]).length,1);
    assert.equal(shader.uniforms.uTorchTime,undefined);
    assert.ok(shader.uniforms.uVoxelObjectLight);
    lighting.clearHeld();mesh.geometry.dispose();terrain.map.dispose();terrain.dispose();
});

test('o braço de primeira pessoa recebe o tremor da chama sem saturar',()=>{
    // Antes a candela (~1,05) vezes 0,66 já encostava no teto de 0,78 no pico do
    // tremor: a manga congelava saturada. Agora o calor é a razão sobre o pico
    // teórico dos itens, então o tremor atravessa e o teto nunca é atingido.
    const lighting=createPlayerLighting(THREE);
    const spec=heldLightFor(ID.TORCH);
    let lo=Infinity,hi=-Infinity;
    for(let i=0;i<2000;i++){
        lighting.update({sky:0,block:0},heldLightIntensity(spec,i*0.005));
        lo=Math.min(lo,lighting.uniform.value.y);hi=Math.max(hi,lighting.uniform.value.y);
    }
    assert.ok(lo>0.5,`a mão nunca apaga no breu (${lo.toFixed(3)})`);
    assert.ok(hi<=HELD_LIGHT_WARMTH.max+1e-12,`e nunca satura no teto (${hi.toFixed(3)} de ${HELD_LIGHT_WARMTH.max})`);
    assert.ok(hi-lo>0.02,`o tremor chega à manga e ao item (${(hi-lo).toFixed(3)})`);
    lighting.update({sky:0,block:0},0);
    assert.equal(lighting.uniform.value.y,0,'guardada a tocha, o calor some');
    lighting.dispose();
});
