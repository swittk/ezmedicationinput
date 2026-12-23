import {expect,it} from "vitest";
import {capacities} from "../src/composition/cardinality";
it("does not confuse a proven but large symbolic finite coefficient with an unconstrained axis",()=>{
 const c=capacities(),q=c.product([1<<25,1<<25,1<<25]);expect(c.show(q)).toMatch(/^finite#/);
 const v=c.add(q,q);expect(c.min(q,11)).toBe(11);expect(c.max(11,v)).toBe(v);expect(c.product([0,v])).toBe(0);
 expect(c.expressions).toEqual([{op:"*",a:1125899906842624,b:33554432},{op:"+",a:{ref:0},b:{ref:0}}]);
});
