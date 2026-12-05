import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import {ID,BLOCKS,TILE,atlasUV,ATLAS_COLUMNS,ATLAS_ROWS} from '../world-catalog.js';
import {SAND_EDGE_BITS as B,sandPixel,sandEdgeCoverage,sandEdgePixel,createSandMaskPixels,getSandMaskTexture} from '../src/textures/block-textures.js';
import {sandConnectionMaskAt,sandConnectionEligible} from '../src/world/world-mesher.js';
import {configureSandConnection} from '../src/world/world-mesher-render.js';
import {configureTorchFlicker} from '../world-lighting-effects.js';
import {configureBlockSelection} from '../world-block-selection.js';
import {meshBytes} from './helpers/chunk-mesh-fixture.mjs';
import {worldFixture} from './helpers/world-fixture.mjs';
import {chunkKey} from '../world-grid.js';
import {CHUNK_SIZE,WORLD_HEIGHT} from '../world-save-settings.js';
import {BlockFacingStore} from '../world-block-orientation.js';
import {isBedBlock} from '../world-bed.js';
import {createFallingBlocksSystem} from '../src/world/world-falling-blocks.js';
const coords=[[0,-1,B.N],[0,1,B.S],[1,0,B.E],[-1,0,B.W],[1,-1,B.NE],[-1,-1,B.NW],[1,1,B.SE],[-1,1,B.SW]];
function grid(){const m=new Map();return {set:(x,y,z,id)=>m.set([x,y,z].join(','),id),at:(x,y,z)=>m.get([x,y,z].join(','))??0};}
test('oito direções e desnível de um bloco, sem areia enterrada',()=>{
    for(const id of [ID.GRASS,ID.DIRT,ID.GRAVEL,ID.STONE]){
        assert.ok(sandConnectionEligible(id));
        for(const [dx,dz,bit] of coords){
            const g=grid();g.set(0,5,0,id);g.set(dx,5,dz,ID.SAND);
            assert.equal(sandConnectionMaskAt(g.at,0,5,0),bit);
            g.set(dx,6,dz,ID.STONE);assert.equal(sandConnectionMaskAt(g.at,0,5,0),0);
            g.set(dx,6,dz,ID.SAND);assert.equal(sandConnectionMaskAt(g.at,0,5,0),bit<<8);
            g.set(0,6,0,ID.STONE);assert.equal(sandConnectionMaskAt(g.at,0,5,0),0);
        }
    }
    for(const id of [0,ID.SAND,ID.WATER,ID.PLANKS,ID.BED_FOOT,ID.WOOD_DOOR_BOTTOM]){
        const g=grid();g.set(0,5,0,id);g.set(1,5,0,ID.SAND);
        assert.equal(sandConnectionMaskAt(g.at,0,5,0),0);
    }
});
test('máscaras combinam diagonais e níveis, inclusive coordenadas negativas',()=>{
    const g=grid();g.set(-1,5,-1,ID.GRASS);g.set(-1,5,-2,ID.SAND);g.set(-2,5,-1,ID.SAND);
    g.set(0,6,0,ID.SAND);
    assert.equal(sandConnectionMaskAt(g.at,-1,5,-1),B.N|B.W|(B.SE<<8));
    g.set(-1,5,-2,0);assert.equal(sandConnectionMaskAt(g.at,-1,5,-1),B.W|(B.SE<<8));
});
test('franja determinística e texels da própria areia, bordas cardeais e canto isolado',()=>{
    for(const [bit,edge] of [[B.N,i=>[i,31]],[B.S,i=>[i,0]],[B.E,i=>[0,i]],[B.W,i=>[31,i]]]){
        let count=0,step=0;
        for(let y=0;y<32;y++)for(let x=0;x<32;x++){
            const a=sandEdgeCoverage(bit,x,y);
            assert.equal(a,sandEdgeCoverage(bit,x,y));
            count+=a>0;step+=sandEdgeCoverage(bit,x,y,true)>0;
            const p=sandEdgePixel(bit,0,x,y);
            if(a)assert.deepEqual(p,[...sandPixel(x,y),255]);else assert.equal(p[3],0);
        }
        assert.ok(count>32*5&&count<32*12);assert.ok(step<count*.8);
        for(let i=0;i<32;i++){const [x,y]=edge(i);assert.equal(sandEdgeCoverage(bit,x,y),255);}
    }
    assert.equal(sandEdgeCoverage(B.NE,0,31),255);
    assert.equal(sandEdgeCoverage(B.NE,16,31),0);
    assert.equal(sandEdgeCoverage(B.NE,0,15),0);
    assert.equal(sandEdgeCoverage(0,0,0),0);
    // As bordas de cor avançam pelo mesmo período toroidal do sandPixel.
    for(let y=0;y<32;y++){assert.deepEqual(sandEdgePixel(B.E,0,0,y).slice(0,3),sandPixel(32,y));}
});
test('atlas auxiliar determinístico, sem mipmaps, um singleton e orientação correta',()=>{
    const data=createSandMaskPixels(),size=512;
    assert.equal(data.length,size*size*4);assert.deepEqual(data,createSandMaskPixels());
    for(const bit of Object.values(B))for(let y=0;y<32;y++)for(let x=0;x<32;x++){
        const i=((Math.floor(bit/16)*32+31-y)*size+(bit%16)*32+x)*4;
        assert.equal(data[i],sandEdgeCoverage(bit,x,y));assert.equal(data[i+1],sandEdgeCoverage(bit,x,y,true));
    }
    const texture=getSandMaskTexture(THREE);assert.equal(texture,getSandMaskTexture(THREE));
    assert.equal(texture.generateMipmaps,false);assert.equal(texture.magFilter,THREE.NearestFilter);
    assert.equal(texture.image.width,size);assert.equal(texture.colorSpace,THREE.NoColorSpace);
});
test('shader encadeia luz, seleção e areia antes da cor de vértice sem material extra',()=>{
    const material=new THREE.MeshLambertMaterial({map:new THREE.Texture(),vertexColors:true});
    configureTorchFlicker(material,null);configureBlockSelection(material,new THREE.Vector3());configureSandConnection(THREE,material);
    const shader={uniforms:{},vertexShader:'#include <common>\n#include <uv_vertex>\n#include <color_vertex>\n#include <begin_vertex>',
        fragmentShader:'#include <common>\n#include <map_fragment>\n#include <color_fragment>\n#include <colorspace_fragment>'};
    material.onBeforeCompile(shader);
    assert.ok(shader.uniforms.uSandMask.value.isDataTexture);assert.ok(shader.uniforms.uSelectionCenter);assert.ok(shader.uniforms.uTorchTime);
    assert.match(shader.vertexShader,/attribute float sandConnection/);
    assert.ok(shader.fragmentShader.indexOf('sandRGB')<shader.fragmentShader.indexOf('#include <color_fragment>'));
    const sand=atlasUV(TILE.SAND,0);
    assert.equal(shader.uniforms.uSandAtlasCell.value.x,sand.u0*ATLAS_COLUMNS);
    assert.equal(shader.uniforms.uSandAtlasCell.value.y,sand.v0*ATLAS_ROWS);
    assert.equal(material.transparent,false);assert.equal(material.depthWrite,true);
});
test('malha real preserva grupos e tem uma máscara constante por face superior',()=>{
    let connected=0;
    for(const seed of [42,137])meshBytes(seed,{inspectGeometry:g=>{
        const masks=g.attributes.sandConnection,n=g.attributes.normal,p=g.attributes.position;
        assert.ok(masks.array instanceof Uint16Array);assert.equal(masks.count,p.count);
        assert.ok(g.groups.every(group=>group.materialIndex<=2));
        for(let i=0;i<masks.count;i+=4){
            const a=masks.getX(i);
            for(let j=0;j<4;j++)assert.equal(masks.getX(i+j),a);
            if(a){connected++;assert.equal(n.getY(i),1);}
        }
    }});
    assert.ok(connected>0,'o terreno gerado deve conter conexões reais');
});

test('colocar, remover e assentar areia na divisa atualiza quatro chunks sem repetir remalha',()=>{
    const world=worldFixture({BLOCKS,ID,isBedBlock,online:null,onlineGuest:false,isGravityBlock:t=>BLOCKS[t]?.hasGravity===true});
    const calls=[];
    Object.assign(world,{sandConnectionMaskAt,editCache:new Map(),blockFacings:new BlockFacingStore(),
        meshChunk(c){this.dirty.delete(c);calls.push(chunkKey(c.cx,c.cz));}});
    for(const [cx,cz] of [[0,0],[1,0],[0,1],[1,1]]){
        world.chunks.set(chunkKey(cx,cz),{cx,cz,mesh:{},data:new Uint8Array(CHUNK_SIZE**2*WORLD_HEIGHT),maxY:0,tallGrassCount:0});
    }
    const x=CHUNK_SIZE-1,z=x;
    world.setBlock(x,10,z,ID.STONE);
    world.setBlock(x+1,11,z+1,ID.GRASS);
    calls.length=0;
    const all=['0,0','0,1','1,0','1,1'];
    assert.ok(world.setBlock(x,11,z,ID.SAND));
    assert.deepEqual(calls.slice().sort(),all);
    assert.equal(sandConnectionMaskAt(world.getBlock.bind(world),x+1,11,z+1),B.NW);
    world.remeshGranular(x,z);assert.equal(calls.length,4);
    calls.length=0;world.setBlock(x,11,z,0);
    assert.deepEqual(calls.slice().sort(),all);
    assert.equal(sandConnectionMaskAt(world.getBlock.bind(world),x+1,11,z+1),0);
    let clock=0;
    const gravity=createFallingBlocksSystem({BLOCKS,ID,WORLD_HEIGHT,THREE:null,buildCubeGeo:null,material:null,
        now:()=>clock,remesh:(w,gx,gy,gz)=>w.remeshGranular(gx,gz)});
    world.setBlock(x,15,z,ID.SAND);
    calls.length=0;
    gravity.scheduleGravityCheck(world,x,15,z);
    for(let i=0;i<100&&(gravity.activeCount||gravity.pendingCount);i++){clock+=50;gravity.update(world,.05);}
    assert.equal(world.getBlock(x,15,z),0);
    assert.equal(world.getBlock(x,11,z),ID.SAND);
    assert.equal(sandConnectionMaskAt(world.getBlock.bind(world),x+1,11,z+1),B.NW);
    assert.equal(calls.length,8,'uma remalha por chunk na saída e outra no assentamento');
});
