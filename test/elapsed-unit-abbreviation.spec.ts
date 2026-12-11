import { expect, it } from "vitest";
import { calculateTotalUnits, FhirPeriodUnit, formatSig, importCanonicalCourse, nextDueDoses, parseSig } from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 4 };
const immediate = "2027-01-04T00:00:00+00:00";
const later = "2027-01-04T04:00:00+00:00";

function check(source: string, kind: "object" | "amount" | "sequence", object?: string) {
  const result = parseSig(source);
  for (const input of [result.meta.canonical.course!, JSON.parse(JSON.stringify(result.fhir)),
    JSON.parse(JSON.stringify(result.fhirNext))]) {
    const saved = JSON.stringify(input);
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    const total = () => calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day });
    if (kind === "sequence") {
      expect(members.map(m => m.amounts?.[0].quantity)).toMatchObject([
        { value: 5, unit: "mL" }, { value: 2, unit: "mL" }
      ]);
      expect(nextDueDoses(input, query)).toEqual([immediate, later]);
      expect(total()).toMatchObject({ totalUnits: 7, unit: "mL" });
    } else {
      expect(members).toHaveLength(1);
      expect(members[0].amounts?.[0].quantity).toMatchObject(kind === "object"
        ? { value: 1, unit: "tab" } : { value: 5, unit: "mL" });
      expect(members[0].unresolvedFollowUpDose).toBe(true);
      const actions = members[0].syntax?.instructionGraph?.actions;
      expect(actions).toHaveLength(1);
      expect(actions?.[0]).toMatchObject({ predicate: { lemma: "repeat" }, args: [
        kind === "object" ? { role: "object", text: object } : { role: "amount", quantity: { value: 2, unit: "mL" } },
        { role: "duration", relation: "after", quantity: { value: 4, unit: "h" } }
      ] });
      expect(nextDueDoses(input, query)).toEqual([immediate]);
      expect(total).toThrowError(expect.objectContaining({ code: "timing-required" }));
      const label = (locale: "en" | "th") => formatSig(input, "long", { locale, realizationMode: "normalized" });
      expect(label("en")).toContain("after 4 hours");
      if (kind === "amount") {
        expect(label("en").match(/2 mL/g)).toHaveLength(1);
        expect(label("th").match(/2 มิลลิลิตร/g)).toHaveLength(1);
        expect(label("th")).toContain("หลัง 4 ชั่วโมง");
      }
    }
    expect(JSON.stringify(input)).toBe(saved);
  }
}

it("keeps the elapsed duration outside an unknown Thai medication nominal ending in an abbreviation", () => {
  check("1 เม็ดทันที, กินซ้ำ ยาเอ 5 มล.หลัง 4 ชั่วโมง", "object", "ยาเอ 5 มล");
});
it("retains the complete unidentified product before an abbreviated elapsed repeat", () => {
  check("1 tablet now, repeat Zorbix 5 mL. after 4 hours", "object", "Zorbix 5 mL");
});
it("keeps a dotted Thai measured repeat local to the immediate administration", () => {
  check("5 มล.ทันที, กินซ้ำ 2 มล.หลัง 4 ชั่วโมง", "amount");
});
it("selects the elapsed repeat amount once across the unit period", () => {
  check("5 mL now, repeat 2 mL. after 4 hours", "amount");
});
it("schedules the later Thai volume once after explicit sequencing", () => {
  check("กิน 5 มล. ทันที แล้วกินซ้ำ 2 มล. หลัง 4 ชั่วโมง", "sequence");
});
it("keeps both measured administrations when then orders the abbreviated repeat", () => {
  check("5 mL now then repeat 2 mL. after 4 hours", "sequence");
});
