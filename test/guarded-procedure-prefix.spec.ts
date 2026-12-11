import { expect, it } from "vitest";
import { formatSig, getInstructionActionLocaleAdapter, hasUntranslatedText, importCanonicalCourse, nextDueDoses,
  parseSig, registerInstructionActionLocaleAdapter, toFhirR5Dosages } from "../src";

function views(source: string) {
  const result = parseSig(source, { locale: "th" });
  return [result.meta.canonical.course!, structuredClone(toFhirR5Dosages(result.fhir, result.course)),
    structuredClone(result.fhirNext)];
}
const en = { locale: "en", realizationMode: "normalized" } as const;
const from = "2027-01-01T00:00:00Z";
const program = "เอาแผ่นแปะออกก่อนนอนแล้วแปะแผ่นใหม่ตอนเช้า";

it.each(["ให้", " ให้", "ให้ ", " ให้  "])("selects the whole guarded sequence across '%s'", prefix => {
  for (const input of views("ถ้ามีผื่น" + prefix + program)) {
    const original = JSON.stringify(input);
    const course = importCanonicalCourse(input);
    expect(course.stages).toHaveLength(1);
    const members = course.stages[0].administrations;
    expect(members).toHaveLength(1);
    const m = members[0], graph = m.syntax?.instructionGraph;
    expect(m.method).toBeUndefined();
    expect(m.schedule).toBeUndefined();
    expect(m.amounts).toBeUndefined();
    expect(m.asNeeded).toBeUndefined();
    expect(graph?.actions.map(f => f.predicate.lemma)).toEqual(["remove", "apply_patch"]);
    expect(graph?.relations?.filter(r => r.kind === "if").map(r => r.toActionIndex)).toEqual([0, 1]);
    expect(formatSig(input, "long", en))
      .toBe("If rash, remove patch before sleep, then apply new patch in the morning.");
    expect(nextDueDoses(input, { from, orderedAt: from, timeZone: "UTC", limit: 2 })).toEqual([]);
    expect(JSON.stringify(input)).toBe(original);
  }
});

it("preserves an unregistered predicate while translating both selected actions", () => {
  for (const input of views("หากฝันชัดเจนให้" + program)) {
    expect(formatSig(input, "long", en))
      .toBe("If ฝันชัดเจน, remove patch before sleep, then apply new patch in the morning.");
    expect(hasUntranslatedText(input, "en")).toBe(true);
  }
});

it("keeps an actual administration with its measured object", () => {
  for (const input of views("ถ้ามีผื่นให้ยา 1 เม็ดทุกวัน")) {
    const m = importCanonicalCourse(input).stages[0].administrations[0];
    expect(m.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(m.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
    expect(m.asNeeded).toBe(true);
  }
});

it("lets the configured action wording keep its object and external condition", () => {
  const original = getInstructionActionLocaleAdapter("en");
  try {
    registerInstructionActionLocaleAdapter({ ...original, render(kind, input) {
      if (input.frame.predicate.lemma === "apply_patch") return "Fit the replacement";
      return original.render(kind, input);
    } });
    for (const input of views("ถ้ามีผื่นให้" + program))
      expect(formatSig(input, "long", en)).toBe("If rash, remove patch before sleep, then fit the replacement.");
  } finally { registerInstructionActionLocaleAdapter(original); }
});
