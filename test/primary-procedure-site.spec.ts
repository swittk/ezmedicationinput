import { expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, formatSig, importCanonicalCourse, parseSig, projectCanonicalCourse, toFhirR5Dosages,
  type CanonicalAdministration
} from "../src/index";

function checkSites(row: CanonicalAdministration, en: string, th: string) {
  const wire = projectCanonicalCourse({ kind: "course", stages: [{ administrations: [row] }] });
  const fhir = JSON.parse(JSON.stringify(wire)) as typeof wire;
  for (const view of [row, fhir.fhir, fhir.fhirNext]) {
    expect(formatSig(view, "long", { locale: "en" })).toBe(en);
    expect(formatSig(view, "long", { locale: "th" })).toBe(th);
  }
}

it("uses a direct cleansing site as the object of the primary procedure", () => {
  const native = parseSig("Rinse the face", { locale: "en" });
  const row = importCanonicalCourse(native).stages[0].administrations[0];
  expect(row.syntax?.instructionGraph?.primaryOwnership?.administrationActionIndex).toBe(0);
  expect(native.items[0].longText).toBe("Rinse the face.");
  checkSites(row, "Rinse the face.", "ล้างบริเวณใบหน้า.");
  expect(formatSig(row, "short", { locale: "en" })).toBe("TOP to the face");
});

it("leaves a second timed procedure with its own object", () => {
  const native = parseSig("Rinse hands and clean the arm before use.", { locale: "en" });
  checkSites(importCanonicalCourse(native).stages[0].administrations[0],
    "Rinse the hands and clean the arm before use.", "ล้างบริเวณมือ และทำความสะอาดแขนก่อนใช้.");
});

it("keeps a supplied primary site beside its verb before an independent activity qualifier", () => {
  const system = "http://snomed.info/sct";
  const method = { system, code: "782155003", display: "Rinse", i18n: { th: "ล้าง" } };
  const site = { system, code: "85562004", display: "Hand", i18n: { en: "hands", th: "มือ" } };
  const span = { start: 0, end: 11 };
  const row: CanonicalAdministration = {
    kind: "administration", method: { text: "Rinse", coding: [method] },
    target: { text: "hands", coding: [site] },
    route: { text: "topical", coding: [{ code: "6064005" }] },
    schedule: { recurrence: { activityTiming: [
      { relation: "before", activity: { text: "use", i18n: { th: "ใช้" } } }
    ] } },
    syntax: {
      kind: "administration", rawText: "Rinse hands", raw: { ...span, text: "Rinse hands" },
      confidence: 1, evidence: [], leftovers: [],
      instructionGraph: {
        sourceText: "Rinse hands", sourceLocale: "en",
        primaryOwnership: { administrationActionIndex: 0 },
        actions: [{
          force: AdviceForce.Sequence, span, sourceText: "Rinse hands",
          predicate: { lemma: "rinse", semanticClass: "cleanse", realizer: "site-relation", codings: [method] },
          args: [{ role: AdviceArgumentRole.Site, text: "hands", coding: site, span: { start: 6, end: 11 } }]
        }]
      }
    }
  };
  checkSites(row, "Rinse the hands before use.", "ล้างบริเวณมือ ก่อนใช้.");
});

it("preserves an actual amount and its separate destination", () => {
  const row = importCanonicalCourse(parseSig("Rinse 5 mL to the arm once daily")).stages[0].administrations[0];
  expect(formatSig(row, "long", { locale: "en" })).toBe("Rinse 5 mL once daily to the arm.");
  expect(formatSig(row, "long", { locale: "th" })).toBe("ล้างครั้งละ 5 มิลลิลิตร วันละครั้ง บริเวณแขน.");
});

it.each([
  ["Apply 1 g to skin 30 minutes before 08:30.", "apply", 1, "skin", "before", 30, "08:30:00"],
  ["Instill 3 drops in left eye 15 minutes after 08:30.", "instill", 3, "left eye", "after", 15, "08:30:00"],
  ["หยอด 2 หยด ในตาขวา 30 นาที ก่อน 08:30.", "instill", 2, "right eye", "before", 30, "08:30:00"]
] as const)("keeps the original clinical owner of a measured clock: %s", (source, verb, amount, site, relation, minutes, clock) => {
  const parsed = parseSig(source);
  for (const input of [parsed.meta.canonical.course!, JSON.parse(JSON.stringify(parsed.fhir)),
    JSON.parse(JSON.stringify(parsed.fhirNext)), JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course)))]) {
    const rows = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(rows).toHaveLength(1);
    expect(rows[0].amounts?.[0].quantity.value).toBe(amount);
    expect(rows[0].target?.text).toBe(site);
    const actions = rows[0].syntax?.instructionGraph?.actions;
    expect(actions).toHaveLength(1);
    expect(actions?.[0].predicate.lemma).toBe(verb);
    const times = actions?.[0].args.filter(arg => arg.role === AdviceArgumentRole.Time);
    expect(times).toHaveLength(1);
    expect(times?.[0]).toMatchObject({ relation, normalized: clock, quantity: { value: minutes, unit: "min" } });
    expect(rows[0].schedule?.recurrence?.frequency).toBeUndefined();
  }
});

it("keeps both independently measured temporal bounds on their own eye administrations", () => {
  const first = "Instill 1 drop in right eye 15 minutes after 08:30.";
  const second = "Instill 2 drops in left eye 5 minutes before 10:15.";
  for (const reverse of [false, true]) {
    const p = parseSig(reverse ? second + " " + first : first + " " + second);
    const expected = [[1, "right eye", "after", 15, "08:30:00"], [2, "left eye", "before", 5, "10:15:00"]];
    if (reverse) expected.reverse();
    for (const w of [p.meta.canonical.course!, JSON.parse(JSON.stringify(p.fhir)), JSON.parse(JSON.stringify(p.fhirNext)),
      JSON.parse(JSON.stringify(toFhirR5Dosages(p.fhir, p.course)))]) {
      const rows = importCanonicalCourse(w).stages.flatMap(stage => stage.administrations);
      expect(rows.map(row => {
        const actions = row.syntax?.instructionGraph?.actions;
        expect(actions).toHaveLength(1);
        const times = actions?.[0].args.filter(arg => arg.role === AdviceArgumentRole.Time);
        expect(times).toHaveLength(1);
        expect(row.schedule?.recurrence?.timeOfDay).toBeUndefined();
        return [row.amounts?.[0].quantity.value, row.target?.text, times?.[0].relation, times?.[0].quantity?.value, times?.[0].normalized];
      })).toEqual(expected);
    }
  }
});
