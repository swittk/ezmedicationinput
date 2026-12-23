// Test-only observer of the actual public bundle. The production source is not modified.
import { build } from 'esbuild';
import { mkdtemp,rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join,resolve } from 'node:path';
export async function withObservedPublicKernel(checkout,decorate,run,comparePlain=false){
  const root=resolve(checkout),kernel=join(root,'src/composition/kernel.ts');
  const dir=await mkdtemp(join(tmpdir(),'ezmed-composition-observe-')),key=Symbol.for(dir);
  try{
    globalThis[key]=decorate;
    const outfile=join(dir,'index.cjs');
    await build({entryPoints:[join(root,'src/index.ts')],outfile,bundle:true,platform:'node',logLevel:'silent',plugins:[
      {name:'observe-original-kernel',setup(b){
        b.onResolve({filter:/^audit-original-kernel$/},()=>({path:kernel}));
        b.onResolve({filter:/(?:^|\/)kernel(?:\.ts)?$/},a=>{
          if(a.kind==='entry-point')return;
          const f=resolve(a.resolveDir,a.path);
          if(f===kernel||f+'.ts'===kernel)return {path:kernel,namespace:'observer'};
        });
        b.onLoad({filter:/.*/,namespace:'observer'},()=>({loader:'js',resolveDir:root,contents:`
          import { compileGrammar as original } from "audit-original-kernel";
          export * from "audit-original-kernel";
          import {pairedRelations} from ${JSON.stringify(join(root,'src/composition/kernel/paired-rule.ts'))};
          export function compileGrammar(...args){return globalThis[Symbol.for(${JSON.stringify(dir)})](original,args[0],{pairedRelations},...args.slice(1));}`}));
      }}]});
    const load=createRequire(import.meta.url),observed=load(outfile);
    if(!comparePlain)return await run(observed);
    const plain=join(dir,'plain.cjs');
    await build({entryPoints:[join(root,'src/index.ts')],outfile:plain,bundle:true,platform:'node',logLevel:'silent'});
    return await run(observed,load(plain));
  }finally{delete globalThis[key];await rm(dir,{recursive:true,force:true});}
}
