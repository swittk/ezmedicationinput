import { expect, it } from "vitest";
import { formatSig, parseSig } from "../src/index";

const locale = "th";
const options = { locale, realizationMode: "normalized" as const };

it.each([
  ["If skin irritation occurs, do not apply the patch; do not lie down immediately",
    "If skin irritation occurs ห้ามแปะแผ่นแปะ. ห้ามนอนราบทันที."],
  ["Do not apply the patch if skin irritation occurs", "ห้ามแปะแผ่นแปะ if skin irritation occurs."],
  ["If rash occurs, do not apply the patch. Do not lie down immediately",
    "ถ้ามีผื่นห้ามแปะแผ่นแปะ. ห้ามนอนราบทันที."],
  ["If skin irritation occurs, do not apply the cream", "If skin irritation occurs ห้ามทาครีม."]
])("uses the selected noun and preserves the scope of %s", (source, expected) => {
  const parsed = parseSig(source, { locale });
  for (const input of [parsed.meta.canonical.course!, parsed.fhir, parsed.fhirNext]) {
    const saved = JSON.stringify(input);
    expect(formatSig(input, "long", options)).toBe(expected);
    expect(formatSig(JSON.parse(saved), "long", options)).toBe(expected);
    expect(JSON.stringify(input)).toBe(saved);
  }
});

it.each(["another patch", "the other patch", "your patch"])("keeps the reference in %s", object => {
  const parsed = parseSig("Do not apply " + object, { locale });
  const text = formatSig(parsed.meta.canonical.course!, "long", options);
  expect(text).toContain(object);
});

it("honors a saved independent translation of a warning containing an article", () => {
  const course = JSON.parse(JSON.stringify(parseSig("Do not apply the patch", { locale }).meta.canonical.course));
  const row = course.stages[0].administrations[0].syntax.additionalInstructions[0];
  row.i18n = { th: "งดใช้แผ่นแปะนี้" };
  const text = formatSig(course, "long", options);
  expect(text).toContain("งดใช้แผ่นแปะนี้");
  expect(text).not.toContain("ห้ามแปะแผ่นแปะ");
});
