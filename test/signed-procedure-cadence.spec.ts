import { expect, it } from "vitest";
import { calculateTotalUnits, formatSig, importCanonicalCourse, nextDueDoses, parseSig, toFhirR5Dosages } from "../src";

const timing = { from: "2027-01-04T00:00:00Z", orderedAt: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };

function views(p: ReturnType<typeof parseSig>) {
  return [p.meta.canonical.course!, p.fhir, p.fhirNext, toFhirR5Dosages(p.fhir, p.course)];
}

const query = { ...timing, frequencyDefaults: {
  byCode: { QD: ["08:00"], BID: ["08:00", "20:00"] },
  byFrequency: { "freq:1/d": ["08:00"], "freq:2/d": ["08:00", "20:00"] }
} };
const week = { durationUnit: "d" as const, durationValue: 7 };
const daily = ["2027-01-04T08:00:00+00:00", "2027-01-05T08:00:00+00:00"];

type Input = ReturnType<typeof views>[number];

function onlyWarnings(input: Input) {
  const members = importCanonicalCourse(input).stages[0].administrations;
  expect(members).toHaveLength(1);
  expect(members[0].schedule).toBeUndefined();
  expect(nextDueDoses(input, query)).toEqual([]);
  expect(() => calculateTotalUnits({ dosage: input, ...query, ...week }))
    .toThrow(expect.objectContaining({ code: "missing-dose" }));
  return members[0].syntax!.instructionGraph!;
}

const timedTablet = { predicate: { lemma: "take" }, polarity: "negate", args: [
  { role: "amount", quantity: { value: 1, unit: "tab" } },
  { role: "time", coding: { code: "QD" } }
] };

it("keeps the pressure technique and the prohibited tablet on their own times", () => {
  for (const source of [
    "Do not press patch on skin for 10 seconds or take 1 tablet daily.",
    "Do not press patch on skin 10 seconds twice daily or take 1 tablet daily.",
    "Do not press patch on skin 10 seconds twice daily or do not take 1 tablet daily.",
    "ห้ามกดแผ่นแปะบนผิวหนัง 10 วินาที หรือรับประทาน 1 เม็ด วันละครั้ง",
    "ห้ามกดแผ่นแปะบนผิวหนัง 10 วินาที วันละสองครั้ง หรือรับประทาน 1 เม็ด วันละครั้ง"
  ]) for (const input of views(parseSig(source))) {
    const original = structuredClone(input);
    const graph = onlyWarnings(input);
    expect(graph.actions).toMatchObject([
      { predicate: { lemma: "press" }, polarity: "negate" }, timedTablet
    ]);
    const times = graph.actions[0].args.filter(arg => arg.role === "time");
    expect(times.map(arg => arg.coding?.code)).toEqual(
      source.includes("twice daily") || source.includes("วันละสองครั้ง") ? ["BID"] : []
    );
    for (const [locale, negative] of [["en", /do not/gi], ["th", /ห้าม/g]] as const) {
      expect(formatSig(input, "long", { locale, realizationMode: "normalized" }).match(negative)).toHaveLength(2);
    }
    expect(input).toEqual(original);
  }
});

it("never schedules a measured complement under the selected prohibition", () => {
  for (const [source, lemma, value, unit, code] of [
    ["Do not crush or take 1 tablet daily.", "take", 1, "tab", "QD"],
    ["ห้ามบดหรือรับประทาน 1 เม็ด วันละครั้ง", "take", 1, "tab", "QD"],
    ["Do not crush or swallow 1 tablet twice daily.", "swallow", 1, "tab", "BID"],
    ["Do not crush or give 5 mL every 6 hours.", "give", 5, "mL", "Q6H"]
  ] as const) for (const input of views(parseSig(source))) {
    expect(onlyWarnings(input).actions).toMatchObject([
      { predicate: { lemma: "crush" }, polarity: "negate" },
      { predicate: { lemma }, polarity: "negate", args: [
        { role: "amount", quantity: { value, unit } }, { role: "time", coding: { code } }
      ] }
    ]);
  }
});

it("keeps a single complete frequency on the prohibited anatomical procedure", () => {
  for (const input of views(parseSig("Do not wash hands or rub the skin twice daily."))) {
    expect(onlyWarnings(input).actions).toMatchObject([
      { predicate: { lemma: "wash" }, polarity: "negate" },
      { predicate: { lemma: "rub" }, polarity: "negate", args: [
        { role: "site", coding: { code: "181469002" } },
        { role: "time", text: "twice daily", coding: { code: "BID" } }
      ] }
    ]);
  }
});

it("retains the selected guard on both prohibited actions in either order", () => {
  for (const source of [
    "If dizzy, do not press patch on skin 10 seconds twice daily or take 1 tablet daily.",
    "Do not press patch on skin 10 seconds or take 1 tablet daily if dizzy."
  ]) for (const input of views(parseSig(source))) {
    const graph = onlyWarnings(input);
    expect(graph.actions).toMatchObject([{ polarity: "negate" }, timedTablet]);
    expect(graph.relations).toMatchObject([{ kind: "if", toActionIndex: 0 }, { kind: "if", toActionIndex: 1 }]);
  }
});

it("still supplies the separate daily tablet before and after a timed warning", () => {
  for (const source of [
    "Take 1 tablet daily and do not crush or chew 1 tablet twice daily.",
    "Take 1 tablet daily. Do not crush or take 2 tablets twice daily.",
    "Do not press patch on skin 10 seconds twice daily then take 1 tablet daily.",
    "ห้ามกดแผ่นแปะบนผิวหนัง 10 วินาที แล้วรับประทาน 1 เม็ด วันละครั้ง"
  ]) for (const input of views(parseSig(source))) {
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    const actions = members[0].syntax!.instructionGraph!.actions;
    expect(actions.length).toBeGreaterThan(0);
    for (const action of actions) expect(action.polarity).toBe("negate");
    expect(nextDueDoses(input, query)).toEqual(daily);
    expect(calculateTotalUnits({ dosage: input, ...query, ...week }))
      .toMatchObject({ totalUnits: 7, unit: "tab", quantityKind: "scheduled" });
  }
});

it("does not schedule either of two separate complete signed warnings in English or Thai", () => {
  const sources = [
    "Do not press patch on skin 9 seconds twice daily or take 1 tablet daily. " +
      "Do not press patch on skin 10 seconds twice daily or take 2 tablets daily.",
    "ห้ามกดแผ่นแปะบนผิวหนัง 9 วินาที วันละสองครั้ง หรือรับประทาน 1 เม็ด วันละครั้ง. " +
      "ห้ามกดแผ่นแปะบนผิวหนัง 10 วินาที วันละสองครั้ง หรือรับประทาน 2 เม็ด วันละครั้ง."
  ];
  for (const source of sources) {
    const parsed = parseSig(source);
    expect(parsed.meta.leftoverText).toBeUndefined();
    for (const input of views(parsed)) {
      const stages = importCanonicalCourse(input).stages;
      const graphs: NonNullable<ReturnType<typeof onlyWarnings>>[] = [];
      for (const stage of stages) for (const member of stage.administrations) {
        expect(member.schedule).toBeUndefined();
        expect(member.amounts ?? []).toHaveLength(0);
        if (member.syntax?.instructionGraph) graphs.push(member.syntax.instructionGraph);
      }
      expect(graphs).toHaveLength(2);
      for (let i = 0; i < graphs.length; i++) {
        const [pressure, tablet] = graphs[i].actions;
        expect(graphs[i].actions).toHaveLength(2);
        expect(pressure).toMatchObject({ predicate: { lemma: "press" }, polarity: "negate" });
        expect(pressure.args.find(arg => arg.role === "duration")?.quantity).toMatchObject({ value: 9 + i, unit: "s" });
        expect(pressure.args.find(arg => arg.role === "time")?.coding?.code).toBe("BID");
        expect(tablet).toMatchObject({ predicate: { lemma: "take" }, polarity: "negate", args: [
          { role: "amount", quantity: { value: i + 1, unit: "tab" } }, { role: "time", coding: { code: "QD" } }
        ] });
      }
      expect(nextDueDoses(input, query)).toEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...query, ...week })).toThrow();
    }
  }
});

it("keeps a real separately authored amount executable beside the local cadenced warning", () => {
  const source = "Take 3 capsules at 8 am. Do not press patch on skin 9 seconds twice daily or take 1 tablet daily.";
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const input of views(parsed)) {
    expect(nextDueDoses(input, query)).toEqual(daily);
    expect(calculateTotalUnits({ dosage: input, ...query, ...week })).toMatchObject({ totalUnits: 21, unit: "cap" });
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(1);
    expect(members[0].syntax?.instructionGraph?.actions).toMatchObject([
      { predicate: { lemma: "press" }, polarity: "negate" }, { predicate: { lemma: "take" }, polarity: "negate" }
    ]);
  }
});
