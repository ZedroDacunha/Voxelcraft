import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.js';
import { ID,BLOCKS } from '../world-catalog.js';
import { CHUNK_SIZE as S,WORLD_HEIGHT as H } from '../world-save-settings.js';
import { idx } from '../world-grid.js';
import { rebuildSkyLightColumn,voxelOcclusionWeight } from '../src/world/world-lighting.js';
import { extractChunkMeshSnapshot,buildChunkMeshBuffers } from '../src/world/world-mesher.js';
import { createTallGrassGeometry,createTallGrassMaterial,configureTallGrassLighting } from '../world-tall-grass.js';
import { InstancedBlockManager } from '../world-instanced-manager.js';
import { configureBlockSelection } from '../world-block-selection.js';
import { configureWindSway } from '../world-wind.js';
import { cornerShade } from '../src/menu/menu-panorama.js';
import { FACES } from '../world-faces.js';

const chunk=(cx=0,cz=0)=>({cx,cz,maxY:6,data:new Uint8Array(S*S*H),skyLight:new Uint8Array(S*S*H),blockLight:new Uint8Array(S*S*H)});
const deps={WORLD_HEIGHT:H,ID,BLOCKS,idx,WaterSystem:{isBlock:()=>false}};
function light(c){for(let z=0;z<S;z++)for(let x=0;x<S;x++)rebuildSkyLightColumn(c,x,z,deps);}
function floor(c){for(let z=0;z<S;z++)for(let x=0;x<S;x++)c.data[idx(x,4,z)]=ID.GRASS;}
const mesh=(c,map)=>buildChunkMeshBuffers(extractChunkMeshSnapshot(c,(x,z)=>map.get(x+','+z)));
function top(m,x,z){const out=[];for(let i=0;i<m.vertexCount;i+=4){
    const j=i*3;if(m.normals[j+1]!==1||m.positions[j+1]!==5)continue;
    const xs=[m.positions[j],m.positions[j+3],m.positions[j+6],m.positions[j+9]],zs=[m.positions[j+2],m.positions[j+5],m.positions[j+8],m.positions[j+11]];
    if(Math.min(...xs)===x&&Math.min(...zs)===z)for(let n=0;n<4;n++)out.push({x:xs[n],z:zs[n],sky:m.colors[(i+n)*3],block:m.torchInfluence[(i+n)*2]});
}return out;}
test('capim é AIR para luz vertical e AO, sem afetar atenuação de folha',()=>{
    const c=chunk();floor(c);c.data[idx(5,5,5)]=ID.TALL_GRASS;light(c);
    assert.equal(c.skyLight[idx(5,5,5)],15);assert.equal(c.skyLight[idx(5,4,5)],0);
    assert.equal(voxelOcclusionWeight(BLOCKS[ID.TALL_GRASS]),0);assert.equal(voxelOcclusionWeight(undefined),0);
    assert.equal(voxelOcclusionWeight(BLOCKS[ID.LEAVES]),.35);
    c.data[idx(5,6,5)]=ID.STONE;light(c);assert.equal(c.skyLight[idx(5,5,5)],0);
});
test('capim não muda nenhum byte de iluminação nem AO das faces, inclusive divisa diagonal',()=>{
    const map=new Map();for(let z=-1;z<=1;z++)for(let x=-1;x<=2;x++){const c=chunk(x,z);floor(c);light(c);map.set(x+','+z,c);}
    const a=map.get('0,0'),b=map.get('1,0');
    const first=mesh(a,map),second=mesh(b,map);
    for(const [c,x,z] of [[a,5,5],[a,S-1,5],[b,0,5],[b,0,6],[map.get('1,1'),0,0]]){c.data[idx(x,5,z)]=ID.TALL_GRASS;light(c);}
    const next=mesh(a,map),other=mesh(b,map);
    assert.deepEqual(next,first);assert.deepEqual(other,second);
    const edgeA=top(next,S-1,5).filter(v=>v.x===S),edgeB=top(other,0,5).filter(v=>v.x===0);
    assert.equal(edgeA.length,2);assert.equal(edgeB.length,2);
    assert.deepEqual(edgeA.map(v=>[v.z,v.sky,v.block]).sort(),edgeB.map(v=>[v.z,v.sky,v.block]).sort());
    assert.ok(top(next,5,5).every(v=>Math.abs(v.sky-1)<1e-6));
});
test('mesma face escurece em caverna e recebe canal artificial sem lavar RGB',()=>{
    const c=chunk(),map=new Map([['0,0',c]]);floor(c);c.data[idx(5,5,5)]=ID.TALL_GRASS;
    const dark=top(mesh(c,map),5,5);assert.equal(dark.length,4);assert.ok(dark.every(v=>Math.abs(v.sky-.18)<1e-6&&v.block===0));
    for(let x=4;x<=6;x++)for(let z=4;z<=6;z++)c.blockLight[idx(x,5,z)]=12;
    const lit=top(mesh(c,map),5,5);assert.ok(lit.every(v=>Math.abs(v.block-.8)<1e-6&&Math.abs(v.sky-.18)<1e-6));
});
test('vertexColors verdes, normais verticais e shader conserva tint, luz artificial, vento e seleção',()=>{
    const geometry=createTallGrassGeometry({THREE});
    for(let n=0;n<8;n++){const c=geometry.attributes.color,normal=geometry.attributes.normal;
        assert.ok(c.getY(n)>c.getX(n)&&c.getY(n)>c.getZ(n)&&c.getX(n)>0);
        assert.deepEqual([normal.getX(n),normal.getY(n),normal.getZ(n)],[0,1,0]);}
    const material=createTallGrassMaterial(THREE,new THREE.Texture());
    configureWindSway(material);configureTallGrassLighting(material);configureBlockSelection(material,new THREE.Vector3(),false,true);
    const shader={uniforms:{},vertexShader:'#include <common>\n#include <color_vertex>\n#include <begin_vertex>',fragmentShader:'#include <common>\n#include <color_fragment>\n#include <normal_fragment_begin>\n#include <emissivemap_fragment>\n#include <colorspace_fragment>'};
    material.onBeforeCompile(shader);
    assert.ok(material.vertexColors);assert.match(shader.vertexShader,/vColor.rgb=color\*\(0.18\+0.82\*instanceColor.r\)/);
    assert.match(shader.fragmentShader,/voxelWarmLight\(vGrassBlock\*grassFlicker\)/);
    assert.match(shader.fragmentShader,/normal \*= faceDirection/);assert.match(shader.fragmentShader,/gl_FragColor.rgb \*= 1.10/);
    assert.doesNotMatch(shader.fragmentShader,/mix\(gl_FragColor.rgb, vec3\(1.0\)/);
    assert.ok(shader.uniforms.uWindTime&&shader.uniforms.uSelectionCenter);
    geometry.dispose();material.map.dispose();material.dispose();
});
test('cores por instância sobrevivem a crescimento e swap-and-pop',()=>{
    const scene=new THREE.Scene(),geo=createTallGrassGeometry({THREE}),mat=new THREE.MeshLambertMaterial();
    const mgr=new InstancedBlockManager(THREE,scene,{maxCapacity:1});mgr.registerType('grass',geo,mat);
    const a=mgr.addInstance('grass',[0,0,0],null,1,[1,0,1]),b=mgr.addInstance('grass',[1,0,0],null,1,[0,.75,1]);
    mgr.removeInstance('grass',a);const c=mgr.getMesh('grass').instanceColor;
    assert.equal(mgr.getInstanceIndex('grass',b),0);assert.deepEqual([c.getX(0),c.getY(0),c.getZ(0)],[0,.75,1]);
    mgr.dispose();geo.dispose();mat.dispose();
});
test('panorama usa mesma regra de AO para tufo vizinho',()=>{
    const face=FACES.find(f=>f.kind==='top'),corner=face.corners[0];
    assert.equal(cornerShade(()=>null,0,0,0,face,corner),cornerShade(()=>({kind:'tallGrass'}),0,0,0,face,corner));
});
