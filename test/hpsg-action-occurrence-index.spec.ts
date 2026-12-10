import { expect, it } from "vitest";
import { selectActionArguments, selectedActionOccurrences } from "../src/hpsg/action-binding";
import { AdviceArgumentRole, AdviceForce, type AdviceFrame } from "../src/types";

it("retains exact precedence, current aliases and ordered origin fibers", () => {
  const make = (i: number): AdviceFrame => ({
    predicate: { lemma: "use", semanticClass: "ingest" },
    args: [
      {role: AdviceArgumentRole.Object, text: "A", span:{start:i+1,end:i+2}},
      {role: AdviceArgumentRole.Object, text: "B", span:{start:i+2,end:i+3}},
      {role: AdviceArgumentRole.Object, text: "C", span:{start:i+3,end:i+4}}
    ],
    force: AdviceForce.Sequence, sourceText: "use A B C", span:{start:i,end:i+4}
  });
  const parent = new Map<AdviceFrame, AdviceFrame>();
  const roots = [make(0), make(10), make(20)];
  const derive = (frame: AdviceFrame, index: number) => {
    const x = selectActionArguments(frame, [frame.args[index]]); parent.set(x, frame); return x;
  };
  const [a,b,c] = roots;
  const x = derive(a,0), y = derive(a,1), z = derive(x,0), q = derive(b,0);
  const possible = [a,b,c,x,y,z,q];
  const refs = [...possible,make(10)];
  let seed=7123;
  const next = (n: number) => (seed = (Math.imul(seed,1664525)+1013904223)>>>0) % n;
  for (let trial=0;trial<512;trial++) {
    const input: AdviceFrame[]=[];
    for (let i=0,n=next(12); i<n; i++) input.push(possible[next(possible.length)]);
    const index=selectedActionOccurrences(input);
    for (const wanted of refs) {
      const exact: number[]=[], inherited: number[]=[];
      for (let i=0;i<input.length;i++) {
        if (input[i]===wanted) exact.push(i);
        for(let at=parent.get(input[i]);at;at=parent.get(at)) if(at===wanted) inherited.push(i);
      }
      const hits=exact.length?exact:inherited;
      const one=hits.length===1?hits[0]:undefined;
      expect(index.get(wanted)).toBe(one);
      expect(index.has(wanted)).toBe(one!==undefined);
      expect(index.current(wanted)).toBe(hits.length && hits.every(i=>input[i]===input[hits[0]])?input[hits[0]]:undefined);
    }
    const groups=new Map<AdviceFrame,AdviceFrame[]>();
    for (const frame of input) {
      let root=frame;
      while (parent.has(root)) root=parent.get(root)!;
      const group=groups.get(root);
      if (group) group.push(frame); else groups.set(root,[frame]);
    }
    expect(Array.from(index.origins.keys())).toEqual(Array.from(groups.keys()));
    for (const [root, group] of groups)
      expect(index.origins.get(root)?.every((frame,i)=>frame===group[i]) && index.origins.get(root)?.length).toBe(group.length);
  }
});
