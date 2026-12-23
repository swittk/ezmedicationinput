import {expect,it} from "vitest";
import {install,families} from "../../src/composition/registry";
import {completedUtterance} from "../../src/composition/grammar/program/completion";
import {projectProgram} from "../../src/composition/projection";
import {ParserState} from "../../src/parser-state";
import {tokenize} from "../../src/parser";
import {selectedUtteranceClauseSigns} from "../../src/hpsg/utterance-model";
it("reports only each selected alternative's own clock and does not recopy a common prefix per source position",()=>{
 const points=Array.from({length:32},(_,i)=>"01:"+String(i).padStart(2,"0")),text="Take 1 tablet at "+points.join(" or at ")+".";
 const tokens=tokenize(text,{}),context={tokens,state:new ParserState(text,tokens),limit:tokens.length,dateSpans:[]};
 const chosen=install(families,[completedUtterance])(context).best(completedUtterance)!;
 let copied=0;const tape=new Proxy(tokens,{get(a,key){if(key==="slice")return(start:number,end:number)=>{copied+=end-start;return a.slice(start,end);};return Reflect.get(a,key);}});
 const q=projectProgram({...context,tokens:tape},chosen),actual=selectedUtteranceClauseSigns(q)??[];
 const all=new Set(points),seen=new Set<string>();let exposed=0;
 for(const s of actual){expect(s).toBeDefined();const when=s!.synsem.head.schedule?.timeOfDay!;expect(when).toHaveLength(1);
  const clock=when[0].slice(0,5);expect(all.has(clock)).toBe(true);seen.add(clock);
  const indices=new Set(s!.consumedTokenIndices);exposed+=indices.size;
  const witnessed=tokens.filter(t=>indices.has(t.index)&&all.has(t.original)).map(t=>t.original);
  expect(witnessed).toEqual([clock]);
 }
 expect(seen).toEqual(all);
 // Common drug text and each exact source interval can legitimately be
 // exposed again with its recipient; a whole prefix of rivals cannot.
 expect(copied).toBeLessThanOrEqual(tokens.length+exposed);
});