import { buildChunkMeshBuffers,meshResultTransfers,meshSnapshotTransfers,createMeshPacketPool } from './world-mesher.js';

// Função testável em Node com structuredClone; a instância real vive no Worker.
export function createMesherWorkerHandler(post){
    const scratch={},pool=createMeshPacketPool();
    return ({data})=>{
        if(data?.kind==='recycle'){pool.release(data.result);return;}
        try{
            const snapshot=data.snapshot,meshVersion=data.meshVersion??snapshot.meshVersion??snapshot.revision;
            if(meshVersion!==(snapshot.meshVersion??snapshot.revision))throw Error('meshVersion incompatível');
            const result=pool.pack(buildChunkMeshBuffers(snapshot,scratch,true));
            const snapshotBuffers={voxels:snapshot.voxels,sky:snapshot.sky,light:snapshot.light,states:snapshot.states};
            const transfers=[...meshResultTransfers(result),...meshSnapshotTransfers(snapshotBuffers)];
            post({jobId:data.jobId,meshVersion,result,snapshotBuffers,pooled:true,poolReused:pool.stats.reused},[...new Set(transfers)]);
        }catch(error){post({jobId:data?.jobId,error:String(error)},[]);}
    };
}
if(typeof WorkerGlobalScope!=='undefined'&&self instanceof WorkerGlobalScope)
    self.onmessage=createMesherWorkerHandler((message,transfers)=>self.postMessage(message,transfers));
