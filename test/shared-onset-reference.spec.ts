import { describe, it, expect } from "vitest";
import * as Api from "../src";
import { encodeR6SourceMetadata, PARALLEL_COMPONENT_PHASE_ORIGIN_URL } from "../src/dosage-course";

describe("Shared independent onset reference codec", () => {
  const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  it.each(["future-phase", "previous-phase-end"] as const)(
    "preserves the supplied %s reference beside an independently known offset", reference => {
      for (const days of [undefined, 3]) {
        const marker = encodeR6SourceMetadata(PARALLEL_COMPONENT_PHASE_ORIGIN_URL, { start: {
          contextCode: { coding: [{ system: "http://snomed.info/sct", code: "32485007", display: "Admission" }] }
        } }, "step");
        const authored = { url: "onsetReference", valueCode: reference, _valueCode: {
          id: "supplied-onset", extension: [{ url: "urn:clinic:annotation", valueString: "retain this reference" }]
        } };
        marker.extension = [...(marker.extension ?? []), authored,
          ...(days === undefined ? [] : [{ url: "onsetDays", valueDecimal: days }])];
        const order: Api.FhirR6DosageInstruction = { step: [{ component: [{
          doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
          timing: { repeat: { frequency: 1, period: 1, periodUnit: Api.FhirPeriodUnit.Day } },
          modifierExtension: [marker]
        }] }] };
        const native = Api.importCanonicalCourse(fresh(order));
        const projected = Api.projectCanonicalCourse(native);
        for (const input of [native, fresh(projected.fhir), fresh(projected.fhirNext)]) {
          const member = Api.importCanonicalCourse(input).stages[0].administrations[0];
          expect(member.onsetReference).toBe(reference === "previous-phase-end" ? reference : undefined);
          expect(member.onsetDays).toBe(days);
          expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
          const output = Api.projectCanonicalCourse(Api.importCanonicalCourse(input));
          for (const rows of [output.fhir, output.fhirNext.step![0].component!]) {
            const children = rows[0].modifierExtension?.find(item => item.url === PARALLEL_COMPONENT_PHASE_ORIGIN_URL)?.extension;
            expect(children?.find(item => item.url === "onsetReference")).toEqual(authored);
            expect(children?.find(item => item.url === "onsetDays")?.valueDecimal).toBe(days);
          }
        }
      }
    }
  );
});
