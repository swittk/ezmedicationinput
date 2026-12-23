import {expect,it} from "vitest";
import {checkSpelling as check,literalSpelling,spellingWork} from "../src/composition/lexical-spelling";
it("compares only nominated physical spellings, with explicit per-original whitespace incidence",()=>{
 const text=["written"],p=literalSpelling({text,mode:{field:["space"]},caseFold:true,requireFollowingGap:{field:["gap"]},followingPrefix:{field:["following"]}});
 text[0]="replaced";
 expect(spellingWork(p).needsFollowing).toBe(true);
 const row={written:"only if",space:"fold-whitespace"};
 for(const spelling of ["ONLY IF","Only       IF","only\u00a0If"])expect(check(p,row,spelling)).toBe(true);
 for(const wrong of ["onlyif","on ly if","only, if","x only if","only if "])expect(check(p,row,wrong)).toBe(false);
 const loose={written:"shortness of breath",space:"loose-phrase"};
 for(const v of ["shortness of breath","SHORTNESS—of.breath","  (shortness OF breath) "])expect(check(p,loose,v)).toBe(true);
 for(const v of ["short ness of breath","shortnessofbreath","shortness of breathing"])expect(check(p,loose,v)).toBe(false);
 const compact={written:"ยกเว้น กรณีที่",space:"optional-whitespace"};
 expect(check(p,compact,"ยกเว้นกรณีที่")).toBe(true);
 expect(check(p,compact,"ยกเว้น     กรณีที่")).toBe(true);
 expect(check(p,compact,"ยก เว้นกรณีที่")).toBe(false);
 expect(check(p,{written:"if",space:"literal",gap:true},"If",{gap:"[",token:{original:"dizzy"}})).toBe(false);
 expect(check(p,{written:"if",space:"literal",gap:true},"If",{gap:" ",token:{original:"dizzy"}})).toBe(true);
 const prefix={written:"เฉพาะวันที่",space:"literal",following:"มี"};
 for(const gap of [""," ","   \t"])expect(check(p,prefix,"เฉพาะวันที่",{gap,token:{original:"มียา"}})).toBe(true);
 for(const gap of ["["," [","!]"])expect(check(p,prefix,"เฉพาะวันที่",{gap,token:{original:"มียา"}})).toBe(false);
 expect(check(p,prefix,"เฉพาะวันที่",{gap:" ",token:{original:"ของ"}})).toBe(false);
 expect(()=>check(p,{get written(){throw Error("invoked")},space:"literal"},"only if")).toThrow("computed");
 expect(()=>spellingWork({} as never)).toThrow("registered");
});

it("can distinguish a registered word boundary from unrelated punctuation in either polarity",()=>{
 const d={text:["surface"],mode:"separated-words" as const,caseFold:true as const,extraWordSeparators:["{","}"]};
 const exact=literalSpelling(d),other=literalSpelling({...d,comparison:"different"}),row={surface:"suck on"};
 for(const [s,yes] of [["Suck on",true],["{Suck}{on}",true],["  Suck \t on  ",true],["suck-on",false],["suckon",false],["suck.on",false]] as const){
   expect(check(exact,row,s)).toBe(yes);expect(check(other,row,s)).toBe(!yes);
 }
});

it("an authored suffix can require its actual preceding whitespace unit but not a coincident token boundary",()=>{
 const p=literalSpelling({text:["text"],mode:"literal",requirePrecedingGap:{field:["needs"]}});
 const row={text:"t",needs:true};
 expect(spellingWork(p).needsPreceding).toBe(true);
 for(const gap of [" ","\t","\u00a0"])expect(check(p,row,"t",undefined,gap)).toBe(true);
 for(const gap of ["a","—","",undefined])expect(check(p,row,"t",undefined,gap)).toBe(false);
 expect(check(p,{...row,needs:false},"t",undefined,"a")).toBe(true);
});
