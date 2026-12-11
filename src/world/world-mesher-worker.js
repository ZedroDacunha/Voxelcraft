import { buildChunkMeshBuffers,meshResultTransfers,meshSnapshotTransfers,createMeshPacketPool } from './world-mesher.js';

// Função testável em Node com structuredClone; a instância real vive no Worker.
export function createMesherWorkerHandler(post){
    const scratch={};let pool=null;
    return ({data})=>{
        if(data?.kind==='recycle'){pool?.release(data.result);return;}
        try{
            const snapshot=data.snapshot,meshVersion=data.meshVersion??snapshot.meshVersion??snapshot.revision;
            if(meshVersion!==(snapshot.meshVersion??snapshot.revision))throw Error('meshVersion incompatível');
            pool??=createMeshPacketPool(Number.isFinite(data.poolBytes)?Math.max(0,Math.min(32*1024*1024,data.poolBytes)):undefined);
            const start=performance.now();
            const result=pool.pack(buildChunkMeshBuffers(snapshot,scratch,true));
            const meshingMs=performance.now()-start;
            const snapshotBuffers={voxels:snapshot.voxels,sky:snapshot.sky,light:snapshot.light,states:snapshot.states,hue:snapshot.hue,lightRgb:snapshot.lightRgb};
            // Deduplica também entre o pacote de malha e o snapshot devolvido.
            const transferSet=new Set([...meshResultTransfers(result),...meshSnapshotTransfers(snapshotBuffers)]);
            post({jobId:data.jobId,meshVersion,result,snapshotBuffers,pooled:true,poolReused:pool.stats.reused,meshingMs},[...transferSet]);
        }catch(error){post({jobId:data?.jobId,error:String(error)},[]);}
    };
}
if(typeof WorkerGlobalScope!=='undefined'&&self instanceof WorkerGlobalScope)
    self.onmessage=createMesherWorkerHandler((message,transfers)=>self.postMessage(message,transfers));
