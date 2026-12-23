import {expect,it} from "vitest";
import {install,families} from "../../src/composition/registry";
import {distributiveSite} from "../../src/composition/grammar/anatomy/certified-nominal";
import {ParserState} from "../../src/parser-state";
import {tokenize} from "../../src/parser";
import {RouteCode,type ParseOptions} from "../../src";
const scan=install(families,[distributiveSite]);
function get(text:string,opts?:ParseOptions){const tokens=tokenize(text,opts),r=scan({tokens,state:new ParserState(text,tokens),options:opts,limit:tokens.length,dateSpans:[]});return r.at(distributiveSite,0,tokens.length).map(x=>x.value);}
it("only an original per-recipient noun with an existing route-specific unit can license a classified number",()=>{
 for(const [text,unit,route] of [["each eye","drop",RouteCode["Ophthalmic route"]],["รูจมูกข้างละ","spray",RouteCode["Nasal route"]]] as const){
  const [n]=get(text);expect(n,text).toBeDefined();expect(n.unit).toBe(unit);expect(n.nominal.site?.distributive).toBe(true);expect(n.nominal.source.text).toBe(text);if(unit==="spray")expect(n.route).toBe(route);
 }
 for(const text of ["both eyes","both nostrils","รูจมูกทั้งสองข้าง","each elbow","skin","water","2 times"])expect(get(text),text).toEqual([]);
 const opts:ParseOptions={siteCodeMap:{"clinic's paired recipient":{text:"paired recipient",perTargetText:"each clinic recipient",aliases:["each clinic recipient","all clinic recipients"],routeHint:RouteCode["Otic route"],administrationTargetCount:2}}};
 expect(get("each clinic recipient",opts)[0]?.unit).toBe("drop");expect(get("all clinic recipients",opts)).toEqual([]);
});