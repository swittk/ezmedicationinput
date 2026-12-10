import { expect, it } from "vitest";
import { fromFhir, parseSig } from "../src/index";
import { parseInstructionGraphExtension } from "../src/instruction-graph-fhir";

it.each(["and", "or"])("keeps separate guarded Activity recipients across %s", join => {
  const source = "If irritated, clean skin after rinse with warm water " + join +
    " if redness develops, wash hands after rinse with clean water.";
  const parsed = parseSig(source, { locale: "en" });
  for (const value of [parsed, fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext)), { locale: "en" })]) {
    if (join === "or") expect(value.longText).toContain("warm water or if redness develops");
    for (const graph of [value.meta.canonical.clauses[0].instructionGraph!,
      parseInstructionGraphExtension(value.fhir[0].extension)!]) {
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["clean", "wash"]);
      expect(graph.relations?.filter(r => r.kind === "if").map(r => r.toActionIndex)).toEqual([0, 1]);
      expect(graph.actions.map(a => a.args.find(arg => arg.role === "activity")?.text))
        .toEqual(["rinse with warm water", "rinse with clean water"]);
    }
  }
});

it.each(["เขย่าขวด", "เขย่าขวดก่อนใช้"])("preserves two separately guarded procedures after %s", activity => {
  const source = "ถ้าระคายเคือง ล้างหน้า หลัง" + activity + " และถ้าผิวแดง ล้างมือ หลัง" + activity;
  const parsed = parseSig(source, { locale: "th" });
  for (const value of [parsed, fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext)), { locale: "th" })]) {
    for (const graph of [value.meta.canonical.clauses[0].instructionGraph!,
      parseInstructionGraphExtension(value.fhir[0].extension)!]) {
      expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["wash", "wash"]);
      expect(graph.relations?.filter(r => r.kind === "if").map(r => [r.toActionIndex, r.text]))
        .toEqual([[0, "ถ้าระคายเคือง"], [1, "ถ้าผิวแดง"]]);
      for (const action of graph.actions) {
        const local = action.args.find(a => a.role === "activity" && a.relation === "after")!;
        expect(local.text).toContain("เขย่าขวด");
        expect(source.slice(local.span!.start, local.span!.end)).toBe(local.text);
      }
    }
  }
}, 60000);

it("retains coordinated predicates without a first consequent", () => {
  const result = parseSig("ถ้าระคายเคืองและถ้าผิวแดง ล้างมือ", { locale: "th" });
  const graph = result.meta.canonical.clauses[0].instructionGraph!;
  expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["wash"]);
  expect(graph.relations?.filter(r => r.kind === "if").map(r => r.toActionIndex)).toEqual([0]);
  expect(graph.relations?.find(r => r.kind === "if")?.condition).toMatchObject({ operator: "all" });
});

it("keeps a complete Boolean condition when a word can also be a procedure", () => {
  const parsed = parseSig("If the wound is wet and if the skin feels hot, do not shake", { locale: "en" });
  const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
  expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["shake"]);
  expect(graph.relations?.find(r => r.kind === "if")?.condition).toMatchObject({
    operator: "all", operands: [{ text: "the wound is wet" }, { text: "the skin feels hot" }]
  });
});

it("preserves an explicitly registered predicate over a possible pair of actions", () => {
  const source = "If irritated wash hands and if redness develops clean skin";
  const text = "irritated wash hands";
  const coding = { code: "fixture-1", system: "urn:test:condition" };
  const parsed = parseSig(source, { locale: "en", symptomMap: { [text]: { text, coding } } });
  const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
  expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["clean"]);
  expect(graph.relations?.find(r => r.kind === "if")?.condition).toMatchObject({
    operator: "all", operands: [{ text, coding }, { text: "redness develops" }]
  });
});

it("keeps an after-use condition as one guard, not a use-then-stop sequence", () => {
  const parsed = parseSig("ถ้าอาการไม่ดีขึ้นหลังใช้ยา หยุดยา", { locale: "th" });
  for (const graph of [parsed.meta.canonical.clauses[0].instructionGraph!,
    parseInstructionGraphExtension(parsed.fhir[0].extension)!]) {
    expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["stop"]);
    expect(graph.relations?.find(r => r.kind === "if")).toMatchObject({
      toActionIndex: 0, condition: { text: "อาการไม่ดีขึ้น" },
      conditionTiming: { relation: "after", text: "ใช้ยา" }
    });
  }
});

it("keeps two local opaque conditions on their own actions", () => {
  const parsed = parseSig("If mild wash hands and if severe stop use", { locale: "en" });
  const graph = parsed.meta.canonical.clauses[0].instructionGraph!;
  expect(graph.actions.map(a => a.predicate.lemma)).toEqual(["wash", "stop"]);
  expect(graph.relations?.filter(r => r.kind === "if").map(r => [r.toActionIndex, r.text]))
    .toEqual([[0, "If mild"], [1, "if severe"]]);
});

it.each([
  ["If the wound is wet, do not shake", "shake", "the wound is wet"],
  ["If the dressings are wet, do not shake", "shake", "the dressings are wet"],
  ["If the skin is dry, wash hands", "wash", "the skin is dry"],
  ["If irritated, wet the gauze", "moisten", "irritated"]
])("keeps state complements distinct from actual directives: %s", (source, lemma, predicate) => {
  const value = parseSig(source, { locale: "en" });
  for (const graph of [value.meta.canonical.clauses[0].instructionGraph!,
    parseInstructionGraphExtension(value.fhir[0].extension)!,
    fromFhir(JSON.parse(JSON.stringify(value.fhirNext)), { locale: "en" }).meta.canonical.clauses[0].instructionGraph!]) {
    expect(graph.actions.map(action => action.predicate.lemma)).toEqual([lemma]);
    if (lemma === "shake") expect(graph.actions[0].polarity).toBe("negate");
    expect(graph.relations?.find(edge => edge.kind === "if")).toMatchObject({
      toActionIndex: 0, condition: { text: predicate }
    });
  }
});
