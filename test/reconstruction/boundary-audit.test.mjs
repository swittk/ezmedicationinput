import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,mkdirSync,writeFileSync,rmSync } from 'node:fs';
import { dirname,join } from 'node:path';
import { tmpdir } from 'node:os';
import { auditCompositionBoundary } from '../../build/check-composition-boundary.mjs';
test('reports executable indirect legacy edges, not dormant source or erased type imports',()=>{
  const dir=mkdtempSync(join(tmpdir(),'ezmed-audit-fixture-'));
  const write=(p,text)=>{const f=join(dir,p);mkdirSync(dirname(f),{recursive:true});writeFileSync(f,text);};
  try{
    write('src/index.ts','export { parseSig } from "./composition/parse";');
    write('src/hpsg/chart.ts','export interface Old { n:number }; export const useOld=1;');
    write('src/composition/parse.ts','import type {Old} from "../hpsg/chart"; import {compileGrammar} from "./kernel"; export const parseSig=():Old=>({n:compileGrammar()});');
    write('src/composition/kernel.ts','export function compileGrammar(){ return 2; }');
    const good=auditCompositionBoundary(dir);assert.equal(good.violations.length,0);
    write('src/util.ts','export {useOld} from "./hpsg/chart";');
    write('src/index.ts','export {parseSig} from "./composition/parse"; export {useOld} from "./util";');
    const bad=auditCompositionBoundary(dir);
    assert.ok(bad.violations.some(v=> v.reason.includes('retired')&&
      JSON.stringify(v.chain)===JSON.stringify(['src/index.ts','src/util.ts','src/hpsg/chart.ts'])));
    write('src/composition/kernel.ts','import {useOld} from "../util"; export function compileGrammar(f){ return f.id==="fixture" ? useOld : 0; }');
    const leaked=auditCompositionBoundary(dir);
    assert.ok(leaked.violations.some(v=>v.reason.includes('literal family')));
    assert.ok(leaked.violations.some(v=>v.reason.includes('grammar-neutral boundary')));
  } finally {rmSync(dir,{recursive:true,force:true});}
});
