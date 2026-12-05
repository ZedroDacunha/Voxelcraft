import { configureVoxelObjectLighting, setVoxelObjectLight, voxelObjectMaterial } from '../../world-lighting-effects.js';

/** Materiais do avatar são exclusivos do jogador e compartilhados com as
 * cópias da manga/armadura em primeira pessoa. Itens usam cópias isoladas,
 * pois o original pode pertencer ao terreno, inventário ou outro mob. */
export function createPlayerLighting(THREE) {
    const uniform={value:new THREE.Vector2(1,0)};
    const modelMaterials=new WeakSet(), heldCopies=new Map(), heldParts=[];
    const composed={sky:1,block:0};
    let heldId=-1;
    function prepareModel(root) {
        root.traverse(part=>{
            if(!part.isMesh)return;
            for(const material of Array.isArray(part.material)?part.material:[part.material]){
                if(!voxelObjectMaterial(material)||modelMaterials.has(material))continue;
                modelMaterials.add(material);
                configureVoxelObjectLighting(material,uniform);
            }
        });
    }
    function clearHeld(){
        for(const {part,original,replacement} of heldParts)if(part.material===replacement)part.material=original;
        heldParts.length=0;
        for(const copy of heldCopies.values())copy.dispose();
        heldCopies.clear();
    }
    function syncHeld(id,first,third) {
        if(id===heldId)return;
        clearHeld();heldId=id;
        const clone=source=>{
            if(!voxelObjectMaterial(source)||modelMaterials.has(source))return source;
            let copy=heldCopies.get(source);
            if(!copy){
                copy=source.clone();
                // A malha da mão não contém torchInfluence/furnaceFlame.
                // O efeito voxel do objeto substitui o hook de terreno,
                // sem modificar o material compartilhado.
                const fromTerrain=source.customProgramCacheKey().startsWith('voxel-terrain-daylight')||
                    source.customProgramCacheKey().startsWith('voxel-torch-flicker');
                configureVoxelObjectLighting(copy,uniform,fromTerrain?copy:source);
                heldCopies.set(source,copy);
            }
            return copy;
        };
        const collect=part=>{
            if(!part.isMesh)return; // sprites da chama são auto-iluminados
            const original=part.material;
            const replacement=Array.isArray(original)?original.map(clone):clone(original);
            part.material=replacement;
            heldParts.push({part,original,replacement});
        };
        first?.traverse(collect);third?.traverse(collect);
    }
    function update(light, heldIntensity=0){
        // A contribuição direta da mão reaproveita a intensidade tremulante
        // da PointLight real; não soma energia ilimitadamente.
        const held=Math.min(0.78,Math.max(0,heldIntensity)*0.66);
        composed.sky=light.sky;
        composed.block=1-(1-light.block)*(1-held);
        setVoxelObjectLight(uniform,composed);
        for(const [source,copy] of heldCopies){
            copy.color.copy(source.color);
            if(copy.emissive){copy.emissive.copy(source.emissive);copy.emissiveIntensity=source.emissiveIntensity;}
            copy.opacity=source.opacity;
            if(copy.map!==source.map){copy.map=source.map;copy.needsUpdate=true;}
        }
    }
    return {prepareModel,syncHeld,update,clearHeld,uniform};
}
