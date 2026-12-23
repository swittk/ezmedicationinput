import {expect,it} from "vitest";
import {functionalSource} from "../../src/composition/vocabulary";

/** A functional correct count is not a work bound. Keep this real quadratic
 * producer as the negative when adding a registration-time lexical-cost proof. */
it("distinguishes one output per start from linear recognition work across starts",()=>{
 const measurements=[];
 for(const n of [16,32,64,128]){
  const tokens=Array.from({length:n},()=>Object.freeze({word:"x"})),ctx={tokens};let reads=0,produced=0;
  const table=functionalSource<typeof tokens[number],number,typeof ctx>((input,i)=>{
   let count=0;for(let j=i;j<input.length;j++){reads++;if(input[j].word==="x")count++;}
   return {end:i+1,row:count};
  });
  for(let i=0;i<n;i++)if(table.at(tokens,i,ctx))produced++;
  measurements.push([produced,reads]);expect(table.perStart).toBe(1);
 }
 expect(measurements).toEqual([[16,136],[32,528],[64,2080],[128,8256]]);
});
