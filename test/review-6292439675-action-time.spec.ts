import { describe, expect, it } from "vitest";
import {
  FhirPeriodUnit, calculateTotalUnits, formatSig, hasUntranslatedText, importCanonicalCourse,
  nextDueDoses, nextDueDosesDetailed, projectCanonicalCourse, toFhirR5Dosages,
  type FhirDosage, type FhirExtension, type FhirR6DosageInstruction, type FormatOptions
} from "../src/index";

describe("FULL6292439675 measured event and clock qualifiers", () => {
  type Field = FhirExtension;
  const fresh = <T>(input: unknown): T => JSON.parse(JSON.stringify(input));
  const str = (url: string, valueString: string): Field => ({ url, valueString });
  const code = (url: string, valueCode: string): Field => ({ url, valueCode });
  const group = (url: string, ...extension: Field[]): Field => ({ url, extension });
  const guard = (...fields: Field[]) => group("graphRelation", code("kind", "if"),
    { url: "toActionIndex", valueInteger: 0 }, ...fields);
  const dose = () => ({ timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] });

  const thaiLabel = (label: string) => group("translation", code("locale", "th"), str("text", label));
  function thaiCallViews(time?: Field, condition?: Field) {
    const action = group("action", code("force", "instruction"), str("predicateLemma", "call"),
      str("predicateDisplay", "Call"), str("semanticClass", "communication"),
      { url: "spanStart", valueInteger: 0 }, { url: "spanEnd", valueInteger: 15 },
      str("sourceText", "Call the clinic"),
      group("argument", code("role", "object"), str("text", "the clinic"), thaiLabel("คลินิก")),
      ...(time ? [time] : []));
    const row = { ...dose(), extension: [group("urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
      code("sourceLocale", "en"), action, ...(condition ? [guard(condition)] : []))] };
    return [fresh<FhirDosage[]>([row]), fresh<FhirR6DosageInstruction>({ step: [{ component: [row] }] })];
  }

  it("retains the complete point or event when a supplied time covers only part of the direction", () => {
    for (const [relation, source, complete, short] of [
      ["after", "15 minutes after checking blood pressure", "15 นาทีหลังตรวจความดันโลหิต", "15 นาที"],
      ["before", "15 minutes before 08:00 on dialysis days", "15 นาทีก่อน 08:00 เฉพาะวันที่ฟอกไต", "ก่อน 08:00"]
    ]) for (const label of [short, complete]) {
      const time = group("argument", code("role", "time"), code("relation", relation), str("text", source),
        ...(relation === "before" ? [str("normalized", "08:00")] : []),
        group("quantity", { url: "value", valueDecimal: 15 }, str("unit", "min")), thaiLabel(label));
      for (const input of thaiCallViews(time)) {
        const before = structuredClone(input);
        const text = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(text.split(label === complete ? complete : source)).toHaveLength(2);
        expect(text.match(/15/g)).toHaveLength(1);
        expect(hasUntranslatedText(input, "th")).toBe(label === short);
        expect(input).toStrictEqual(before);
      }
    }
  });
});

describe("FULL6292439675 missed-dose translation audit", () => {
  const base = "If you miss a dose, resume at the usual time the next day";
  const partial = "หากลืมยาให้กลับมาใช้ตามเวลาปกติในวันถัดไป";
  const complete = "หากลืมยาให้ทำตามเวลาที่คลินิกระบุในวันถัดไป";
  const qualified = base + " only on non-dialysis days";
  const translation = (valueString: string) => ({
    url: "http://hl7.org/fhir/StructureDefinition/translation",
    extension: [{ url: "lang", valueCode: "th" }, { url: "content", valueString }]
  });
  const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
    timeZone: "UTC", limit: 2 } as const;
  const expectedTimes = ["2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"];

  for (const [name, body, expected, audit] of [
    ["B08-different-qualifier", qualified, qualified, true],
    ["B08-whole-translation", base, complete, false]
  ] as const) it(name, () => {
    const fixture: { r6: FhirR6DosageInstruction; options: FormatOptions } = {
      r6: { step: [{ component: [{
        method: { text: "Take" },
        timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day, timeOfDay: ["08:00:00"] } },
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        additionalInstruction: [{
          id: "selected-time", text: body + ".",
          coding: [{
            system: "urn:ezmedicationinput:CodeSystem:medication-instruction-concept", code: "usual-regimen-time",
            display: base, _display: { id: "time-display", extension: [translation(partial)] }, version: "clinic-2027"
          }],
          extension: [{ url: "urn:clinic:time-note", valueString: "retain complete time label" }],
          ...(audit ? {} : { _text: { extension: [translation(complete)] } })
        }]
      }] }] },
      options: { locale: "th", realizationMode: "normalized" }
    };
    const originalFixture = structuredClone(fixture);
    const source = structuredClone(fixture.r6);
    const original = structuredClone(source);
    const views = [
      importCanonicalCourse(source), structuredClone(toFhirR5Dosages(source)), structuredClone(source)
    ];
    expect(source).toStrictEqual(original);
    for (const input of views) {
      const before = structuredClone(input), options = structuredClone(fixture.options);
      const course = importCanonicalCourse(input);
      const savedCourse = structuredClone(course);
      const short = formatSig(input, "short", options), long = formatSig(input, "long", options);
      expect(short).toContain("1");
      expect(short).toContain("08:00");
      expect(long.split(expected)).toHaveLength(2);
      expect(long).not.toContain(partial);
      if (!audit) expect(long).not.toContain(base);
      const projected = projectCanonicalCourse(course);
      expect(projected.fhirNext.step![0].component[0].additionalInstruction)
        .toStrictEqual(fixture.r6.step![0].component[0].additionalInstruction);
      expect(hasUntranslatedText(input, "th")).toBe(audit);
      expect(nextDueDoses(input, query)).toStrictEqual(expectedTimes);
      expect(nextDueDosesDetailed(input, query).map(value => value.time)).toStrictEqual(expectedTimes);
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }).totalUnits).toBe(2);
      expect(options).toStrictEqual(fixture.options);
      expect(course).toStrictEqual(savedCourse);
      expect(input).toStrictEqual(before);
    }
    expect(fixture).toStrictEqual(originalFixture);
  });
});
