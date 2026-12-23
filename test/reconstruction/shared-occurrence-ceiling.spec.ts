import {expect,it} from "vitest";
import {install,families} from "../../src/composition/registry";
import {tokenize} from "../../src/parser";import {ParserState} from "../../src/parser-state";
import {occurrenceCeiling} from "../../src/composition/grammar/temporal/course-bounds";
it("publishes only an actual upper count of administrations, independently of what will receive it",()=>{
 const recognize=install(families,[occurrenceCeiling]);
 for(const [s,expected] of [["max 3 doses",{countMax:3}],["maximum 3 doses/day",{occurrenceCap:{max:3,period:1,periodUnit:"d"}}],
 ["max 3 doses in 24 hours",{occurrenceCap:{max:3,period:24,periodUnit:"h"}}],["for 3 doses",null],["max 3 tablets",null],["max 3 tablets per day",null],["max 3–5 doses/day",null]] as const){
   const options={locale:"en"},tokens=tokenize(s,options),state=new ParserState(s,tokens);
   // Request this particular installed constituent, not a fabricated medication or final parse.
   const result=recognize({options,tokens,state,limit:tokens.length,dateSpans:[]});
   const v=result.best(occurrenceCeiling)?.value;if(!expected){expect(v,s).toBeUndefined();continue;}
   expect(v?.schedule,s).toMatchObject(expected);expect(v?.daughters?.[0]?.argument,s).toMatchObject({role:"time",text:s,span:{start:0,end:s.length}});
 }
});