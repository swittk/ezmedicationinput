import { expect, it } from "vitest";
import {
  formatSig, getAdviceLocaleAdapter, getInstructionActionLocaleAdapter, parseSig,
  registerAdviceLocaleAdapter, registerInstructionActionLocaleAdapter, registerMedicationLocaleDetector
} from "../src/index";

it("keeps each selected argument with its own action when other locale capabilities change", () => {
  const sources = [
    "Use after meals; rinse with clean water after use",
    "Take 1 tablet after meals; rinse with clean water before use",
    "Use after meals; rinse with clean water after use; rinse with clean water before use"
  ];
  const saved = sources.map(source => {
    const result = parseSig(source, { locale: "en" });
    return [result.meta.canonical.course!, result.fhir, result.fhirNext].map(input => JSON.parse(JSON.stringify(input)));
  });
  const custom = JSON.parse(JSON.stringify(saved[0][0]));
  const rows = custom.stages[0].administrations[0].syntax.additionalInstructions;
  rows[0].i18n = { th: "ชำระด้วยน้ำสะอาด" };
  rows[1].i18n = { th: "เมื่อใช้เสร็จแล้ว" };
  saved.push([custom]);
  const snapshot = JSON.stringify(saved);
  const render = () => saved.map(inputs => inputs.map(input => ["en", "th"].map(locale =>
    formatSig(input, "long", { locale, realizationMode: "normalized" }))));
  const before = render();
  for (const [english, thai] of before[0]) {
    expect(english).toContain("Rinse with clean water after use");
    expect(thai).toBe("ใช้ยา หลังอาหาร. ล้างด้วยน้ำสะอาดหลังใช้.");
  }
  expect(before[3][0][1]).toContain("ชำระด้วยน้ำสะอาด. เมื่อใช้เสร็จแล้ว");
  registerMedicationLocaleDetector({ locale: "zz", priority: 1000, test: text => text.includes("¤zz¤") });
  expect(render()).toEqual(before);
  const en = getInstructionActionLocaleAdapter("en");
  registerInstructionActionLocaleAdapter({ ...en, locale: "zz", render() { throw Error("inactive action"); } });
  registerAdviceLocaleAdapter({ ...getAdviceLocaleAdapter("en"), locale: "zz",
    finalize() { throw Error("inactive advice"); } });
  expect(render()).toEqual(before);
  try {
    registerInstructionActionLocaleAdapter({ ...en,
      parseConditionPersistence(value) { return en.parseConditionPersistence(value); },
      renderNegated() { throw Error("affirmative action"); }
    });
    expect(render()).toEqual(before);
  } finally {
    registerInstructionActionLocaleAdapter(en);
  }
  expect(JSON.stringify(saved)).toBe(snapshot);
});
