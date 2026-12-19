import { preserveSelectedActionOrigin } from "../src/action-origin";
import { expect, it } from "vitest";
import { appendIndependentSiteOwnerViews, orderedActionMembers, selectActionArguments, selectedActionOccurrences, selectedActionOwnsMethod, selectedSiteOwnerView } from "../src/hpsg/action-binding";
import { AdviceArgumentRole, AdviceForce, type AdviceFrame } from "../src/types";
import type { HpsgSiteFeature } from "../src/hpsg/signature";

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


it("keeps explicit Method and current-owner membership exact through long branched constructor histories", () => {
  const first: AdviceFrame = {
    predicate: { lemma: "use", semanticClass: "administration" },
    args: [], force: AdviceForce.Instruction, sourceText: "use", span: { start: 0, end: 3 }
  };
  const other: AdviceFrame = { ...first };
  const frames = [first, other];
  const parents = new Map<AdviceFrame, AdviceFrame>();
  // Actual native constructors form a deep branch and sibling refinements.
  // Equal fields on independent objects never establish owner membership.
  for (let i = 0; i < 128; i++) {
    const parent = i % 11 === 0 ? frames[Math.floor(i / 2)] : frames[frames.length - 1];
    const frame = preserveSelectedActionOrigin(parent, { ...parent });
    parents.set(frame, parent);
    frames.push(frame);
  }
  const unknown: AdviceFrame = { ...first };
  const owners = frames.concat(unknown);
  for (const frame of frames) {
    const selected = selectedActionOccurrences([frame]);
    for (const owner of owners) {
      let expected = false;
      for (let cursor: AdviceFrame | undefined = frame; cursor; cursor = parents.get(cursor)) {
        if (cursor === owner) { expected = true; break; }
      }
      expect(selectedActionOwnsMethod(frame, { verb: "use", actionOwner: owner })).toBe(expected);
      expect(selected.current(owner)).toBe(expected ? frame : undefined);
      expect(selected.get(owner)).toBe(expected ? 0 : undefined);
    }
  }
});

it("observes exact current Site ownership without borrowing a sibling or an ambiguous owner", () => {
  const action: AdviceFrame = {
    predicate: { lemma: "clean", semanticClass: "cleanse" },
    args: [{ role: AdviceArgumentRole.Site, text: "skin", span: { start: 6, end: 10 } }],
    force: AdviceForce.Sequence, sourceText: "clean skin", span: { start: 0, end: 10 }
  };
  const current = preserveSelectedActionOrigin(action, { ...action });
  const sibling = preserveSelectedActionOrigin(action, { ...action });
  const site: HpsgSiteFeature = {
    text: "skin", range: action.args[0].span, actionOwner: action,
    attachmentClass: "procedure", treatmentLocus: true
  };
  const selected = selectedSiteOwnerView({ site, instructionActions: [current] });
  expect(selected.site).toBe(site);
  expect(selected.tail).toBe(current);
  expect(selected.ownerAtTail).toBe(true);

  const siblingSite = { ...site, actionOwner: sibling };
  const independent = selectedSiteOwnerView({ site: siblingSite, instructionActions: [current] });
  expect(independent.site).toBe(siblingSite);
  expect(independent.ownerAtTail).toBe(false);
  expect(selectedSiteOwnerView({ site, instructionActions: [current, sibling] }).ownerAtTail).toBe(false);
  expect(selectedSiteOwnerView({ site, instructionActions: [] }).ownerAtTail).toBe(false);
  expect(selectedSiteOwnerView({ site: { ...site, actionOwner: undefined }, instructionActions: [current] })
    .ownerAtTail).toBe(false);
  expect(selectedSiteOwnerView({ instructionActions: [current] }).ownerAtTail).toBe(false);
});

it("exhausts the nine admitted Site-state pairs against actual joined current ownership", () => {
  const group = (start: number) => {
    const roots: AdviceFrame[] = [];
    const actions: AdviceFrame[] = [];
    for (let i = 0; i < 2; i++) {
      const begin = start + i * 15;
      const frame: AdviceFrame = {
        predicate: { lemma: "clean", semanticClass: "cleanse" },
        args: [{ role: AdviceArgumentRole.Site, text: "skin", span: { start: begin + 6, end: begin + 10 } }],
        force: AdviceForce.Sequence, sourceText: "clean skin", span: { start: begin, end: begin + 10 }
      };
      roots.push(frame);
      actions.push(preserveSelectedActionOrigin(frame, { ...frame }));
    }
    const variants: {
      site?: HpsgSiteFeature; actions: AdviceFrame[];
      view: ReturnType<typeof selectedSiteOwnerView> & { tail: AdviceFrame };
    }[] = [];
    // No Site, or one exact Site with each current-tail/treatment state.
    for (let owner = -1; owner < 2; owner++) {
      for (let treatment = 0; treatment < (owner < 0 ? 1 : 2); treatment++) {
        const site: HpsgSiteFeature | undefined = owner < 0 ? undefined : {
          text: "skin", range: roots[owner].args[0].span, actionOwner: roots[owner],
          attachmentClass: "procedure", treatmentLocus: treatment ? true : undefined
        };
        const value = selectedSiteOwnerView({ site, instructionActions: actions });
        expect(value.tail).toBe(actions[actions.length - 1]);
        variants.push({ site, actions, view: { ...value, tail: actions[actions.length - 1] } });
      }
    }
    return variants;
  };
  const left = group(0), right = group(30);
  let admitted = 0;
  for (const first of left) for (const second of right) {
    // The original independent-Action producer excludes two Site operands.
    if (first.site && second.site) continue;
    const actual = appendIndependentSiteOwnerViews(first.view, second.view);
    const expected = selectedSiteOwnerView({
      site: first.site ?? second.site, instructionActions: first.actions.concat(second.actions)
    });
    expect(actual.site).toBe(expected.site);
    expect(actual.tail).toBe(expected.tail);
    expect(actual.ownerAtTail).toBe(expected.ownerAtTail);
    admitted++;
  }
  expect(admitted).toBe(9);
});

it("retains every owner relation on certified ordered Action sources", () => {
  for (const count of [2, 4, 8, 16]) {
    const roots: AdviceFrame[] = [], current: AdviceFrame[] = [], siblings: AdviceFrame[] = [];
    const owners: AdviceFrame[] = [];
    const parents = new Map<AdviceFrame, AdviceFrame>();
    const derive = (prior: AdviceFrame): AdviceFrame => {
      const frame = preserveSelectedActionOrigin(prior, { ...prior });
      parents.set(frame, prior);
      return frame;
    };
    for (let i = 0; i < count; i++) {
      const root: AdviceFrame = {
        predicate: { lemma: "use", semanticClass: "administration" },
        args: [], force: AdviceForce.Sequence, sourceText: "use",
        span: { start: i * 10, end: i * 10 + 3 }
      };
      const ancestor = derive(root), selected = derive(ancestor), sibling = derive(root);
      roots.push(root); current.push(selected); siblings.push(sibling);
      owners.push(root, ancestor, selected, sibling, { ...root });
    }
    const verify = (actions: AdviceFrame[]) => {
      const index = selectedActionOccurrences(actions);
      for (const owner of owners) {
        const exact: number[] = [], inherited: number[] = [];
        for (let i = 0; i < actions.length; i++) {
          if (actions[i] === owner) exact.push(i);
          for (let parent = parents.get(actions[i]); parent; parent = parents.get(parent))
            if (parent === owner) inherited.push(i);
        }
        const positions = exact.length ? exact : inherited;
        const unique = positions.length === 1 ? positions[0] : undefined;
        let selected = positions.length ? actions[positions[0]] : undefined;
        for (const at of positions) if (actions[at] !== selected) selected = undefined;
        expect(index.get(owner)).toBe(unique);
        expect(index.has(owner)).toBe(unique !== undefined);
        expect(index.current(owner)).toBe(selected);
      }
      return index;
    };
    let prefix = [current[0]];
    for (let length = 2; length <= count; length++) {
      prefix = orderedActionMembers(prefix, [current[length - 1]]);
      const index = verify(prefix);
      // Explicit enumeration still exposes every demanded original group.
      expect(index.origins.size).toBe(length);
      for (let i = 0; i < length; i++) {
        expect(index.origins.get(roots[i])).toHaveLength(1);
        expect(index.origins.get(roots[i])![0]).toBe(current[i]);
      }
    }
    let suffix = [current[count - 1]];
    for (let i = count - 2; i >= 0; i--) suffix = orderedActionMembers([current[i]], suffix);
    verify(suffix);
    // These actual readings cannot carry the unique ordered certificate.
    verify([current[0], current[0], current[1]]);
    verify([current[0], siblings[0]]);
    verify([roots[0], current[0], current[1]]);
    verify(prefix.slice());
  }
});
