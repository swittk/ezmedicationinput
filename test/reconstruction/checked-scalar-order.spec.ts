import {expect,it} from "vitest";
import {finiteRational,combineRational,rationalOrder} from "../../src/composition/kernel/exact-finite";
import {boundedPort,oneOf,observedScalar,deriveBinary,literal} from "../../src/composition/bounded";
function checked(n:number){return finiteRational(n)!;}
const times=(a:number,b:number)=>combineRational("multiply",checked(a),checked(b))!;
it("orders genuine decimal and quotient contributions without JS-rounding related inversions or an ES2020 BigInt dependency",()=>{
 const plus=combineRational("add",checked(.1),checked(.2))!;
 expect(rationalOrder(plus,checked(.3))).toBe(0);
 expect(rationalOrder(combineRational("divide",checked(1),checked(3))!,checked(.3333333333333333))).toBeGreaterThan(0);
 expect(rationalOrder(times(1e300,1e100),times(1e250,1e149))).toBeGreaterThan(0);
 expect(rationalOrder(times(1e-200,1e-150),times(1e-200,1e-151))).toBeGreaterThan(0);
 expect(rationalOrder(combineRational("add",checked(-1e100),checked(1e100))!,checked(0))).toBe(0);
 expect(combineRational("divide",checked(1),checked(0))).toBeUndefined();
 for(let a=-21;a<=21;a++)for(let b=1;b<=15;b++)for(const c of [-11,0,1,7,13])for(const d of [1,2,9]){
   const r=combineRational("divide",checked(a),checked(b))!,s=combineRational("divide",checked(c),checked(d))!;
   expect(Math.sign(rationalOrder(r,s))).toBe(Math.sign(a*d-c*b));
 }
});
it("rejects ordered admission over nonnumeric or unrelated semantic value domains; no scoring/selection can repair an invalid comparison",()=>{
 const n=observedScalar("number"),q=boundedPort<{k:number},number>("test.q",{k:n}),t=boundedPort<{k:string},string>("test.t",{k:observedScalar("string")}),
  other=boundedPort<{k:number},number>("test.other",{k:observedScalar("number")}),out=boundedPort<{ok:true},boolean>("test.bool",{ok:oneOf(true)});
 for(const r of [t,other])expect(()=>deriveBinary({id:"test.compare",left:q,right:r as typeof q,out,atMost:{lower:"k",upper:"k"},assign:{ok:literal(true)},selectedInputs:"none",realize:()=>true})).toThrow(/numeric/);
});
