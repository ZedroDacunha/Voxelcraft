import * as THREE from '../vendor/three/three.module.js';
import {createTextureTools} from '../world-textures.js';
import {FACES} from '../world-faces.js';
import {BLOCKS,ID,ATLAS_UV_PAD_PX,atlasUV} from '../world-catalog.js';
import {configureSandConnection,sandConnectionMaskAt} from '../src/world/world-mesher.js';
const atlas=createTextureTools(THREE).createAtlasTexture(),width=13,depth=10,blocks=new Map();
const key=(x,y,z)=>x+','+y+','+z;
const put=(x,y,z,id)=>blocks.set(key(x,y,z),id);
const at=(x,y,z)=>blocks.get(key(x,y,z))??0;
for(let z=0;z<depth;z++)for(let x=0;x<width;x++){
    const shore=4.7+1.1*Math.sin(z*.72)+.8*Math.cos(z*1.3);
    const id=x<shore?ID.SAND:z<3?ID.GRASS:z<5?ID.DIRT:z<8?ID.GRAVEL:ID.STONE;
    put(x,0,z,id);
    if(x<shore-2.5&&z>2&&z<8)put(x,1,z,ID.SAND);
}
put(7,0,2,ID.SAND);put(8,0,3,ID.SAND);put(8,0,4,ID.SAND);put(9,0,4,ID.SAND);
put(6,1,6,ID.SAND);put(6,0,6,ID.SAND);
function build(){
    const pos=[],normal=[],uvs=[],masks=[],indices=[];
    for(const [k,t] of blocks){
        const [x,y,z]=k.split(',').map(Number);
        for(const face of FACES){
            const [dx,dy,dz]=face.dir;if(at(x+dx,y+dy,z+dz))continue;
            const uv=atlasUV(BLOCKS[t].tiles[face.kind],ATLAS_UV_PAD_PX),n=pos.length/3;
            const mask=face.kind==='top'?sandConnectionMaskAt(at,x,y,z,t):0;
            for(const c of face.corners){
                pos.push(x+c.pos[0],y+c.pos[1],z+c.pos[2]);normal.push(dx,dy,dz);
                uvs.push(uv.u0+c.uv[0]*uv.uWidth,uv.v0+c.uv[1]*uv.vHeight);masks.push(mask);
            }
            indices.push(n,n+1,n+2,n+2,n+1,n+3);
        }
    }
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(normal,3));
    g.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));g.setAttribute('sandConnection',new THREE.Uint16BufferAttribute(masks,1));g.setIndex(indices);return g;
}
const geometry=build(),views=[];
let yaw=.8,top=false,drag=false;
for(const id of ['before','after']){
    const canvas=document.querySelector('#'+id),renderer=new THREE.WebGLRenderer({canvas,antialias:true});
    renderer.setPixelRatio(Math.min(devicePixelRatio,2));
    const scene=new THREE.Scene();scene.background=new THREE.Color(0x8a9eab);
    const material=new THREE.MeshLambertMaterial({map:atlas});
    if(id==='after')configureSandConnection(THREE,material);
    const mesh=new THREE.Mesh(geometry,material);mesh.position.set(-width/2,0,-depth/2);scene.add(mesh);
    const sun=new THREE.DirectionalLight(0xffecd0,1.45);sun.position.set(-8,12,7);scene.add(sun,new THREE.HemisphereLight(0xe5edf5,0x6b6558,1.35));
    const camera=new THREE.OrthographicCamera(-8,8,8,-8,.1,100);
    new ResizeObserver(()=>{const w=canvas.clientWidth,h=canvas.clientHeight;renderer.setSize(w,h,false);camera.left=-8*Math.max(1,w/h);camera.right=-camera.left;camera.top=8*Math.max(1,h/w);camera.bottom=-camera.top;camera.updateProjectionMatrix();draw();}).observe(canvas);
    canvas.onpointerdown=e=>{drag=true;canvas.setPointerCapture(e.pointerId);};
    canvas.onpointerup=canvas.onpointercancel=()=>{drag=false;};
    canvas.onpointermove=e=>{if(drag){yaw+=e.movementX*.008;draw();}};
    views.push({renderer,scene,camera});
}
function draw(){for(const {renderer,scene,camera} of views){
    const r=top?.001:20;camera.position.set(Math.sin(yaw)*r,top?25:17,Math.cos(yaw)*r);
    camera.lookAt(0,0,0);renderer.render(scene,camera);
}}
document.querySelector('#top').onclick=()=>{top=!top;draw();};draw();
