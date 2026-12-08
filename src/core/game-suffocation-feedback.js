import { BLOCKS, BlockCatalog, atlasTileRect, TILE_PX } from '../world/world-catalog.js';
import { createDamageJolt, triggerDamageJolt, advanceDamageJolt, resetDamageJolt } from '../../world-gait.js';
import { suffocationImpactFor } from '../../world-damage-sounds.js';

/** Recorta os pixels finais do atlas real apenas no carregamento. */
export function createSuffocationTextureCache(createCanvas=()=>document.createElement('canvas')){
    const textures=new Map();
    let baked=false;
    return {
        bake(atlasCanvas){
            if(baked||!atlasCanvas)return textures;
            const canvas=createCanvas();
            canvas.width=canvas.height=TILE_PX;
            const ctx=canvas.getContext('2d',{alpha:false});
            if(!ctx)return textures;
            ctx.imageSmoothingEnabled=false;
            for(const [key,block] of Object.entries(BLOCKS)){
                const id=Number(key);
                if(!BlockCatalog.isOpaque(id)||block.solid===false||!block.tiles)continue;
                const tile=block.tiles.side??block.tiles.top;
                if(!Number.isFinite(tile))continue;
                const {x,y,size}=atlasTileRect(tile);
                ctx.fillStyle='#181410';ctx.fillRect(0,0,TILE_PX,TILE_PX);
                ctx.drawImage(atlasCanvas,x,y,size,size,0,0,TILE_PX,TILE_PX);
                textures.set(id,canvas.toDataURL('image/png'));
            }
            baked=true;return textures;
        },
        get:id=>textures.get(id),
        get size(){return textures.size;},
    };
}
export const suffocationTextures=createSuffocationTextureCache();
export function suffocationShade(light){
    return Math.round((.28+.52*Math.min(1,Math.max(0,Number(light)||0)))*32)/32;
}
export function createSuffocationFeedback({overlay,audio,textures=suffocationTextures}){
    const jolt=createDamageJolt();
    let blockId=null,shade=-1,flash=0,buried=false,shiftX=0,shiftY=0;
    // O mundo está oculto pelo HUD opaco: desloca o mosaico também para
    // que o impacto seja visível, sem mover as bordas da camada.
    function syncJolt(){
        const x=Math.round(jolt.roll*160),y=Math.round(jolt.pitch*160);
        if(x!==shiftX){overlay.style.setProperty('--burial-shift-x',x+'px');shiftX=x;}
        if(y!==shiftY){overlay.style.setProperty('--burial-shift-y',y+'px');shiftY=y;}
    }
    function resetPulse(){
        flash=0;resetDamageJolt(jolt);syncJolt();
    }
    function clear(){
        if(blockId!==null){overlay.hidden=true;overlay.style.backgroundImage='none';}
        if(buried)audio.setSuffocating(false);
        blockId=null;shade=-1;buried=false;resetPulse();
    }
    function setBlock(id,light=0,headInside=id!==null){
        if(id===null){clear();return;}
        if(id!==blockId){
            const url=textures.get(id);
            overlay.style.backgroundImage=url?'url("'+url+'")':'none';
            overlay.hidden=false;
            blockId=id;
        }
        if(buried!==headInside){buried=headInside;audio.setSuffocating(buried);}
        if(!headInside)resetPulse();
        const next=suffocationShade(light);
        if(next!==shade){overlay.style.setProperty('--burial-light',String(next));shade=next;}
    }
    function tick(sound,rate,id,settings,reducedMotion=false){
        if(sound)audio.play(sound.name,{gainScale:sound.gainScale,rate});
        const impact=suffocationImpactFor(id);
        audio.play(impact.name,{gainScale:impact.gainScale,rate:impact.rate});
        triggerDamageJolt(jolt,settings.cameraBob!=='off'&&!reducedMotion);
        syncJolt();
        flash=settings.hurtFlash!=='off'?1:0;
    }
    function advance(dt,settings,reducedMotion=false){
        advanceDamageJolt(jolt,dt,settings.cameraBob!=='off'&&!reducedMotion);
        syncJolt();
        flash=settings.hurtFlash==='off'?0:Math.max(0,flash-dt*2);
    }
    return {setBlock,clear,tick,advance,jolt,get flash(){return flash;},get blockId(){return blockId;}};
}
