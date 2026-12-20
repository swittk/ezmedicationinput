import { describe, expect, it } from "vitest";
import { formatSig, importCanonicalCourse, parseSig } from "../src/index";

describe("a written sequence word before a prohibition keeps the dose", () => {
  it.each([
    "Take 1 tablet then do not eat for 30 minutes",
    "Take 1 tablet then do not eat food",
    "Take 1 tablet then do not drive for 8 hours",
    "Take 1 tablet then do not eat",
    "Take 1 tablet, then do not eat for 30 minutes",
    "Take 1 tablet. Then do not eat for 30 minutes",
    "Take 1 tablet after that do not eat for 30 minutes",
    "กินยา 1 เม็ด แล้วห้ามกินอาหาร 30 นาที"
  ])("%s", (input) => {
    const result = parseSig(input);
    expect(result.items.map((item) => item.fhir.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1]);
    expect(result.meta.leftoverText).toBeUndefined();
  });

  it("leaves the prohibition's clock off the dose", () => {
    const [item, ...rest] = parseSig("Take 1 tablet then do not eat at 8 pm").items;
    expect(rest).toEqual([]);
    expect(item.fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(item.fhir.timing?.repeat?.timeOfDay).toBeUndefined();
  });
});

describe("a standalone positive warning beside the dose", () => {
  it.each([
    "Take 1 tablet. Avoid food for 30 minutes",
    "Take 1 tablet, avoid food for 30 minutes",
    "Take 1 tablet then avoid food for 30 minutes",
    "Avoid food for 30 minutes. Take 1 tablet"
  ])("keeps the dose: %s", (input) => {
    const result = parseSig(input);
    expect(result.items.map((item) => item.fhir.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1]);
    expect(result.meta.leftoverText).toBeUndefined();
  });

  it.each(["Avoid coffee.", "Avoid alcohol."])("keeps a shared indication on both doses before %s", (warning) => {
    const result = parseSig(`Take 2 tablets at 06:00 and take 2 tablets at 07:00 if dizzy. ${warning}`);
    expect(result.items.map((item) => item.fhir.asNeededFor?.[0]?.text)).toEqual(["dizziness", "dizziness"]);
  });
});

describe("a warning joined by a written conjunction", () => {
  it.each([
    "Take 1 tablet and avoid alcohol",
    "Take 1 tablet and avoid driving",
    "Take 1 tablet and do not drive",
    "Take 1 tablet and do not eat for 30 minutes",
    "Take 1 tablet daily and avoid alcohol",
    "กินยา 1 เม็ด และงดแอลกอฮอล์",
    "กินยา 1 เม็ด และห้ามขับรถ"
  ])("is read beside the dose: %s", (input) => {
    const result = parseSig(input);
    expect(result.items.map((item) => item.fhir.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1]);
    expect(result.meta.leftoverText).toBeUndefined();
  });

  it("does not strand the warning's own cadence", () => {
    const result = parseSig("Dissolve 1 sachet in water and do not drink twice daily");
    expect(result.meta.leftoverText).toBeUndefined();
    expect(formatSig(result.fhir, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("Dissolve 1 sachet in water. Do not drink twice daily.");
  });
});

describe("a closing drinking or positioning step after the dose", () => {
  it.each([
    "Take 1 tablet. Drink plenty of water",
    "Take 1 tablet then drink plenty of water",
    "Take 1 tablet and drink plenty of water",
    "Take 1 tablet. Drink water",
    "Take 1 tablet and stay upright for 30 minutes",
    "กินยา 1 เม็ด แล้วดื่มน้ำตาม"
  ])("keeps the dose and reads the step: %s", (input) => {
    const result = parseSig(input);
    expect(result.items.map((item) => item.fhir.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1]);
    expect(result.meta.leftoverText).toBeUndefined();
  });
});

describe("a closing course or application step after the dose", () => {
  it.each([
    ["Take 1 tablet and finish the course", 1],
    ["Apply 1 g and rub in well", 1],
    ["Inject 10 units and rotate sites", 10]
  ] as const)("keeps the dose and reads the step: %s", (input, dose) => {
    const result = parseSig(input);
    expect(result.items.map((item) => item.fhir.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([dose]);
    expect(result.meta.leftoverText).toBeUndefined();
  });
});

describe("a closing wait after the dose", () => {
  it.each(["Take 1 tablet and wait 30 minutes", "Take 1 tablet. Wait 30 minutes"])("keeps the dose: %s", (input) => {
    const result = parseSig(input);
    expect(result.items.map((item) => item.fhir.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1]);
    expect(result.meta.leftoverText).toBeUndefined();
  });
});

describe("a closing rinse after punctuation", () => {
  it("keeps the dose beside a gargle", () => {
    const result = parseSig("Take 1 tablet. Gargle for 30 seconds");
    expect(result.items.map((item) => item.fhir.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1]);
    expect(result.meta.leftoverText).toBeUndefined();
  });
});

describe("a closing timed removal or eye-closing step", () => {
  it.each([
    "Apply 1 patch and remove after 12 hours",
    "Apply 1 patch. Remove after 12 hours",
    "Instill 1 drop and close eyes for 1 minute",
    "แปะ 1 แผ่น แล้วลอกออกหลัง 12 ชั่วโมง"
  ])("stays beside the dose: %s", (input) => {
    const result = parseSig(input);
    expect(result.items.map((item) => item.fhir.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1]);
    expect(result.meta.leftoverText).toBeUndefined();
    expect(result.items[0].fhir.timing?.repeat).toBeUndefined();
  });
});

it("attaches a closing position instruction only to the final measured phase", () => {
  const result = parseSig("Take 1 tablet then take 2 tablets, then lie down");
  expect(result.items.map(item => item.fhir.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1, 2]);
  const phases = result.meta.canonical!.course!.stages;
  expect(phases).toHaveLength(2);
  expect(phases[0].administrations[0].syntax?.instructionGraph?.actions ?? []).toHaveLength(0);
  expect(phases[1].administrations[0].syntax?.instructionGraph?.actions).toMatchObject([
    { predicate: { lemma: "lie-down" } }
  ]);
});

describe("a several-dose regimen before a closing direction", () => {
  const regimen = "Take 1 tablet in the morning and 2 tablets at bedtime";
  it.each([
    "then lie down", "then wait 30 minutes", "then remove after 1 hour",
    "then avoid alcohol", "then avoid food for 30 minutes"
  ])("preserves both doses, their timing and the closing instruction: %s", (tail) => {
    const result = parseSig(`${regimen}, ${tail}`);
    expect(result.items.map(({ fhir }) => [fhir.doseAndRate?.[0]?.doseQuantity?.value, fhir.timing?.repeat?.when]))
      .toEqual([[1, ["MORN"]], [2, ["HS"]]]);
    const last = result.items[1];
    expect([last.fhir.text, last.meta.leftoverText].join(" ")).toContain(tail);
  });
});

describe("a scheduled dose before a closing direction and its final period", () => {
  it.each([
    "; rotate injection sites.", ". Rotate injection sites.", ", then rotate injection sites.",
    "; wait 30 minutes.", " and lie down for 30 minutes.", "; rinse mouth.", ", then avoid alcohol."
  ])("keeps the dose and reads the direction: %s", (tail) => {
    const result = parseSig(`Take 1 tablet twice daily${tail}`);
    expect(result.items.map((item) => item.fhir.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([1]);
    expect(result.meta.leftoverText ?? "").toBe("");
  });
});

describe("handling advice after a verbless regimen keeps the dose", () => {
  it.each([
    ["1 tab bid, you may crush the tablet", "crush", "may"],
    ["1 tab bid. You may crush the tablet.", "crush", "may"],
    ["1 tab bid, you should shake well", "shake", "should"],
    ["1 tab bid, may crush tablet", "crush", "may"],
    ["1 tab bid, you should not drive", "drive", "should"],
    ["1 tab bid, you may not crush the tablet", "crush", "may"],
    ["1 tab bid, you may take it with food", "take", "may"],
    ["1 tab bid, you should not take it with milk", "take", "should"]
  ])("%s", (input, lemma, modality) => {
    const result = parseSig(input);
    expect(result.items).toHaveLength(1);
    expect(result.items[0].fhir.doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(result.items[0].fhir.timing?.repeat?.frequency).toBe(2);
    expect(result.meta.canonical.clauses[0].instructionGraph?.actions).toMatchObject([
      { predicate: { lemma }, modality }
    ]);
    expect(result.meta.leftoverText ?? "").toBe("");
  });

  it("does not absorb a stopping permission as handling advice", () => {
    const result = parseSig("1 tab bid, you may stop when better");
    expect(result.items).toHaveLength(1);
    expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(result.fhir[0].timing?.repeat?.frequency).toBe(2);
    expect(result.meta.canonical.course?.instruction).toBe("1 tab bid, you may stop when better");
  });
});

describe("splitting a tablet is a registered handling verb", () => {
  it.each(["split", "halve"])("keeps %s as advice on the twice-daily tablet", verb => {
    const result = parseSig(`1 tab bid, you may ${verb} the tablet`);
    expect(result.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(result.fhir[0].timing?.repeat?.frequency).toBe(2);
    expect(result.meta.leftoverText ?? "").toBe("");
    expect(formatSig(result.fhir, "long", { locale: "en", realizationMode: "normalized" })).toContain(verb);
  });

  it.each(["mustn't", "mustn’t"])("preserves %s across both registered actions", prefix => {
    const source = "Take 1 tablet daily; " + prefix + " crush or split";
    const result = parseSig(source);
    for (const view of [result.meta.canonical.course!, result.fhir, result.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(view)));
      const actions = course.stages.flatMap(stage => stage.administrations.flatMap(member =>
        member.syntax?.instructionGraph?.actions ?? []));
      expect(actions).toMatchObject([
        { predicate: { lemma: "crush" }, polarity: "negate", modality: "must" },
        { predicate: { lemma: "split" }, polarity: "negate", modality: "must" }
      ]);
      const en = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
      expect(en).toMatch(/must(?: not|n['’]t)/iu);
      expect(en).toContain("split");
      expect(course.instruction).toBe(source);
    }
  });

  it.each(["split", "halve"])("keeps a separate tablet amount in modal %s advice", verb => {
    const text = `1 tab daily. You may ${verb} 2 tablets.`;
    const p = parseSig(text);
    for (const view of [p.meta.canonical.course!, p.fhir, p.fhirNext]) {
      const course = importCanonicalCourse(JSON.parse(JSON.stringify(view)));
      const rows = course.stages.flatMap(stage => stage.administrations);
      expect(rows).toHaveLength(1);
      expect(rows[0].amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(rows[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
      expect(rows[0].syntax?.instructionGraph?.actions).toMatchObject([{ predicate: { lemma: verb }, modality: "may" }]);
      expect(course.instruction).toBe(text);
    }
  });

  it.each(["Split", "Halve"])("keeps the material of %s out of medication quantities", verb => {
    const result = parseSig(verb + " 1 tablet");
    const row = result.meta.canonical.course!.stages[0].administrations[0];
    expect(row.amounts?.length ?? 0).toBe(0);
    expect(row.syntax?.instructionGraph?.actions?.[0].predicate.lemma).toBe(verb.toLowerCase());
  });
});
