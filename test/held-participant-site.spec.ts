import { expect, it } from "vitest";
import { formatSig, parseSig, toFhirR5Dosages } from "../src";
import { AdviceArgumentRole } from "../src/types";

it("retains the held container and both hands beside a separate elapsed duration", () => {
  const source = "Hold the bottle with both hands for 10 seconds.";
  const result = parseSig(source);
  const actions = result.meta.canonical.clauses[0].instructionGraph?.actions;
  expect(actions).toHaveLength(1);
  expect(actions?.[0].args).toEqual(expect.arrayContaining([
    expect.objectContaining({ role: "container", conceptId: "bottle" }),
    expect.objectContaining({ role: "site", conceptId: "both hands", relation: "with" }),
    expect.objectContaining({ role: "duration", quantity: expect.objectContaining({ value: 10, unit: "s" }) })
  ]));
  for (const input of [result.meta.canonical.course!, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(source);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe("ถือขวดด้วยมือทั้งสองข้าง 10 วินาที.");
  }
});

it("keeps an actual held object distinct from the hands used to hold it", () => {
  const source = "Hold the inhaler with both hands.";
  const result = parseSig(source);
  expect(result.meta.canonical.clauses[0].instructionGraph?.actions[0].args).toMatchObject([
    { role: "object", conceptId: "inhaler" }, { role: "site", relation: "with", conceptId: "both hands" }
  ]);
  for (const input of [result.meta.canonical.course!, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(source);
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe("ถือยาสูดพ่นด้วยมือทั้งสองข้าง.");
  }
});

it("uses the registered hand site without retargeting the bottle", () => {
  const result = parseSig("Hold the bottle with both hands.", {
    instructionConceptMap: { "both hands": {
      role: AdviceArgumentRole.Site, code: "two-custom", display: "both gloved hands",
      i18n: { th: "มือที่สวมถุงมือทั้งสองข้าง" }
    } }
  });
  expect(result.meta.canonical.clauses[0].instructionGraph?.actions[0].args).toMatchObject([
    { role: "container", conceptId: "bottle" }, { role: "site", relation: "with", conceptId: "two-custom" }
  ]);
  for (const input of [result.meta.canonical.course!, result.fhirNext, toFhirR5Dosages(result.fhir, result.course)]) {
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe("Hold the bottle with both gloved hands.");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe("ถือขวดด้วยมือที่สวมถุงมือทั้งสองข้าง.");
  }
});
