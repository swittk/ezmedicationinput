import { expect, it } from "vitest";
import { importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const when = {from:"2027-01-04T00:00:00Z", orderedAt:"2027-01-04T00:00:00Z", timeZone:"UTC", limit:2};
it.each([
  ["Do not take 1 tablet, give 2 mL or take 3 tablets.", ["take","give","take"], []],
  ["ห้ามรับประทาน 1 เม็ด, รับประทาน 2 เม็ด หรือรับประทาน 3 เม็ด", ["take","take","take"], []],
  ["Do not take 1 tablet, give 2 mL, take 3 tablets, or give 4 mL", ["take","give","take","give"], []],
  ["Do not take 1 tablet, give 2 mL, take 3 tablets, or give 4 mL.", ["take","give","take","give"], []],
  ["Do not take 1 tablet, give 2 mL or take 3 tablets. Take 4 tablets daily.", ["take","give","take"], [4]],
  ["Take 4 tablets daily. Do not take 1 tablet, give 2 mL or take 3 tablets.", ["take","give","take"], [4]],
] as const)("keeps the typed list under its shared negative governor: %s", (text, lemmas, positive) => {
  const p = parseSig(text);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const form of [p.meta.canonical.course!, p.fhir, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const w=JSON.parse(JSON.stringify(form)), rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
    expect(rows.flatMap(r=>r.amounts?.map(a=>a.quantity?.value)??[])).toEqual(positive);
    expect(nextDueDoses(w,when)).toHaveLength(positive.length ? 2 : 0);
    const graph = rows[0].syntax!.instructionGraph!;
    expect(graph.actions.map(a=>[a.predicate.lemma,a.polarity,a.args.find(x=>x.role==="amount")?.quantity?.value]))
      .toEqual(lemmas.map((l,i)=>[l,"negate",i+1]));
    expect(graph.connectorSpans?.find(c=>c.coordination==="disjunction")?.actionEndpoints).toEqual(
      {leftActionIndex:lemmas.length-2,rightActionIndex:lemmas.length-1});
  }
});

it.each([
  ["Take 1 tablet, take 2 tablets or take 3 tablets.", [1,2,3]],
  ["Do not take 1 tablet. Take 2 tablets or take 3 tablets.", [2,3]],
] as const)("does not invent a negative governor for a positive list: %s", (text, expected) => {
  const p=parseSig(text);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const form of [p.meta.canonical.course!,p.fhir,toFhirR5Dosages(p.fhir,p.course),p.fhirNext]) {
    const rows=importCanonicalCourse(JSON.parse(JSON.stringify(form))).stages.flatMap(s=>s.administrations);
    expect(rows.flatMap(r=>r.amounts?.map(a=>a.quantity?.value)??[])).toEqual(expected);
  }
});

it.each([
  "Take 4 tablets daily. Do not take 1 tablet, give 2 mL or take 3 tablets. Take 5 tablets daily.",
  "Take 4 tablets daily. Do not take 1 tablet, give 2 mL, or take 3 tablets. Take 5 tablets daily.",
])("keeps the two independent administrations outside the intervening signed list: %s", text => {
  const p = parseSig(text);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const f of [p.meta.canonical.course!,p.fhir,toFhirR5Dosages(p.fhir,p.course),p.fhirNext]) {
    const w=JSON.parse(JSON.stringify(f)), rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
    expect(rows.flatMap(r=>r.amounts?.map(a=>a.quantity?.value)??[])).toEqual([4,5]);
    expect(rows.flatMap(r=>r.syntax?.instructionGraph?.actions??[]).map(a=>
      [a.predicate.lemma,a.polarity,a.args.find(x=>x.role==="amount")?.quantity?.value]))
      .toEqual([["take","negate",1],["give","negate",2],["take","negate",3]]);
  }
});

it.each([
  ["Do not take 1 tablet, give 2 mL and take 3 tablets.", ["take","give","take"], []],
  ["Do not take 1 tablet, give 2 mL, and take 3 tablets.", ["take","give","take"], []],
  ["Do not inject 1 mL, give 2 mL, and apply 3 drops.", ["inject","give","apply"], []],
  ["ห้ามรับประทาน 1 เม็ด, รับประทาน 2 เม็ด และรับประทาน 3 เม็ด", ["take","take","take"], []],
  ["Take 4 tablets daily. Do not take 1 tablet, give 2 mL, and take 3 tablets. Take 5 tablets daily.",
    ["take","give","take"], [4,5]],
] as const)("closes independent measured warnings under an overt conjunction: %s", (text, lemmas, positive) => {
  const p = parseSig(text);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const f of [p.meta.canonical.course!,p.fhir,toFhirR5Dosages(p.fhir,p.course),p.fhirNext]) {
    const w=JSON.parse(JSON.stringify(f)), rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
    expect(rows.flatMap(r=>r.amounts?.map(a=>a.quantity?.value)??[])).toEqual(positive);
    const graph = rows[0].syntax!.instructionGraph!;
    expect(graph.actions.map(a=>[a.predicate.lemma,a.polarity,a.args.find(x=>x.role==="amount")?.quantity?.value]))
      .toEqual(lemmas.map((l,i)=>[l,"negate",i+1]));
    expect(graph.connectorSpans?.find(c=>c.coordination==="conjunction")?.actionEndpoints).toEqual(
      {leftActionIndex:1,rightActionIndex:2});
    if (!positive.length) expect(nextDueDoses(w,when)).toHaveLength(0);
  }
});

it.each([
  ["Do not crush 1 tablet, chew 2 tablets, or take 3 tablets.", ["crush","chew","take"], [1,2,3]],
  ["Do not take 1 tablet, chew 2 tablets, or give 3 mL.", ["take","chew","give"], [1,2,3]],
  ["Do not press 1 tablet, chew 2 tablets, or take 3 tablets.", ["press","chew","take"], ["1 tablet",2,3]],
  ["Do not take 1 tablet, chew 2 tablets, and give 3 mL.", ["take","chew","give"], [1,2,3]],
  ["ห้ามบด 1 เม็ด, เคี้ยว 2 เม็ด หรือรับประทาน 3 เม็ด", ["crush","chew","take"], [1,2,3]],
] as const)("lets a measured manipulation retain its actual negative owner: %s", (text, lemmas, values) => {
  const p = parseSig(text);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const f of [p.meta.canonical.course!,p.fhir,toFhirR5Dosages(p.fhir,p.course),p.fhirNext]) {
    const w=JSON.parse(JSON.stringify(f)), rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
    expect(rows.every(row=>!row.amounts?.length)).toBe(true);
    expect(nextDueDoses(w,when)).toHaveLength(0);
    expect(rows.flatMap(row=>row.syntax?.instructionGraph?.actions??[])
      .map(a=>[a.predicate.lemma,a.polarity,a.args.find(x=>x.role==="amount")?.quantity?.value ?? a.args.find(x=>x.role==="object")?.text]))
      .toEqual(lemmas.map((lemma,i)=>[lemma,"negate",values[i]]));
  }
});

it.each([
  ["Do not crush 1 tablet, chew 2 tablets, or dissolve 3 tablets.", ["crush","chew","dissolve"], []],
  ["Do not take 1 tablet, dissolve 2 tablets, and take 3 tablets.", ["take","dissolve","take"], []],
  ["ห้ามรับประทาน 1 เม็ด, ละลาย 2 เม็ด หรือรับประทาน 3 เม็ด", ["take","dissolve","take"], []],
  ["Take 4 tablets daily. Do not take 1 tablet, dissolve 2 tablets, or take 3 tablets.", ["take","dissolve","take"], [4]],
  ["Do not take 1 tablet, dissolve 2 tablets, or take 3 tablets. Take 5 tablets daily.", ["take","dissolve","take"], [5]],
  ["Take 4 tablets daily. Do not take 1 tablet, dissolve 2 tablets, or take 3 tablets. Take 5 tablets daily.",
    ["take","dissolve","take"], [4,5]],
] as const)("keeps the selected preparation Amount inside the prohibition: %s", (text, lemmas, positive) => {
  const p = parseSig(text);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const f of [p.meta.canonical.course!,p.fhir,toFhirR5Dosages(p.fhir,p.course),p.fhirNext]) {
    const w=JSON.parse(JSON.stringify(f)), rows=importCanonicalCourse(w).stages.flatMap(s=>s.administrations);
    expect(rows.flatMap(row=>row.amounts?.map(a=>a.quantity?.value)??[])).toEqual(positive);
    if (!positive.length) expect(nextDueDoses(w,when)).toHaveLength(0);
    const actions=rows.flatMap(row=>row.syntax?.instructionGraph?.actions??[]);
    expect(actions.map(a=>[a.predicate.lemma,a.polarity,a.args.find(x=>x.role==="amount")?.quantity?.value]))
      .toEqual(lemmas.map((lemma,i)=>[lemma,"negate",i+1]));
    const object = actions.find(a=>a.predicate.lemma==="dissolve")?.args.find(a=>a.role==="object");
    expect(object?.text).toContain(lemmas[2] === "dissolve" ? "3" : "2");
  }
});

it.each([
  ["Do not take 1 tablet, open 2 capsules, or take 3 tablets.", ["take","open","take"], [1,"2 capsules",3], []],
  ["Do not take 1 tablet, open 2 capsules, and take 3 tablets.", ["take","open","take"], [1,"2 capsules",3], []],
  ["Do not take 1 tablet, press 2 tablets, or give 3 mL.", ["take","press","give"], [1,"2 tablets",3], []],
  ["Do not press 1 tablet, open 2 capsules, and take 3 tablets.", ["press","open","take"], ["1 tablet","2 capsules",3], []],
  ["Do not take 1 tablet, open 2 capsules, or take 3 tablets. Take 5 tablets daily.",
    ["take","open","take"], [1,"2 capsules",3], [5]],
  ["Take 4 tablets daily. Do not take 1 tablet, open 2 capsules, or take 3 tablets. Take 5 tablets daily.",
    ["take","open","take"], [1,"2 capsules",3], [4,5]],
] as const)("retains the original literal Object and every complete prohibition: %s", (text, lemmas, expected, positive) => {
  const p = parseSig(text);
  expect(p.meta.leftoverText).toBeFalsy();
  for (const f of [p.meta.canonical.course!, p.fhir, toFhirR5Dosages(p.fhir, p.course), p.fhirNext]) {
    const w = JSON.parse(JSON.stringify(f));
    const rows = importCanonicalCourse(w).stages.flatMap(stage => stage.administrations);
    expect(rows.flatMap(row => row.amounts?.map(a => a.quantity?.value) ?? [])).toEqual(positive);
    if (!positive.length) expect(nextDueDoses(w, when)).toHaveLength(0);
    const actions = rows.flatMap(row => row.syntax?.instructionGraph?.actions ?? []);
    expect(actions.map(action => [
      action.predicate.lemma, action.polarity,
      action.args.find(a => a.role === "amount")?.quantity?.value ??
        action.args.find(a => a.role === "object")?.text,
    ])).toEqual(lemmas.map((lemma, i) => [lemma, "negate", expected[i]]));
  }
});
