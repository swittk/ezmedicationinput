import {expect} from "vitest";
import {inspectConfigured} from "../../src/composition/registry";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {standingTime} from "../../src/composition/grammar/temporal/intersection";
import {ParserState} from "../../src/parser-state";import {tokenize} from "../../src/parser";
function source(text:string){const tokens=tokenize(text,{});return {tokens,ctx:{state:new ParserState(text,tokens),tokens,limit:tokens.length,dateSpans:[]}};}
export function verifyStandingTimeTape(prepare:ReturnType<typeof inspectConfigured>,text:string){
  const {tokens,ctx}=source(text), original=prepare(ctx),cert=original.certificate(),measured=original.chart(),reference=prepare(ctx).chart(),n=tokens.length;
  expect(cert.supported,text).toBe(true);
  const row=cert.rows.find(r=>r.id==="time.independent-slot-union")!;
  const starts=Array(n+1).fill(0) as number[],ends=starts.slice();
  for(let i=0;i<n;i++)for(let j=i+1;j<=n;j++){
   const found=measured.at(standingTime,i,j).length;starts[i]+=found;ends[j]+=found;
   expect(reference.at(standingTime,i,j).length).toBe(found);
  }
  expect(Math.max(...starts),text).toBeLessThanOrEqual(Number(row.rightBucket));
  expect(Math.max(...ends),text).toBeLessThanOrEqual(Number(row.leftBucket));
  expect(measured.best(completedUtterance),text).toBeDefined();
  expect(measured.best(completedUtterance)?.score).toBe(reference.best(completedUtterance)?.score);
}
