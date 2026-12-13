import { expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceForce, formatSig, importCanonicalCourse, parseSig, projectCanonicalCourse,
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
