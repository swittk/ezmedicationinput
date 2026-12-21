import { expect, it } from "vitest";
import { calculateTotalUnits, fromFhir, parseSig, toFhirR5Dosages } from "../src";

const english = "instill 1 drop in left eye for 3 days and 2 drops in right eye twice daily";
const thai = "หยอด 1 หยด ตาซ้าย เป็นเวลา 3 วัน และ 2 หยด ตาขวา วันละ 2 ครั้ง";
const clock = {
  from: "2026-10-22T08:00:00+07:00",
  orderedAt: "2026-10-22T08:00:00+07:00",
  timeZone: "Asia/Bangkok",
  durationValue: 7,
  durationUnit: "d" as const
};

function report(dosages: readonly ReturnType<typeof parseSig>["items"][number]["fhir"][]) {
  return dosages.map(fhir => [
    fhir.doseAndRate?.[0]?.doseQuantity?.value,
    fhir.site?.coding?.[0]?.code,
    fhir.timing?.repeat?.frequency,
    fhir.timing?.repeat?.boundsDuration?.value
  ]);
}

it.each([english, thai])("keeps the local eye Course in every fresh representation: %s", source => {
  const parsed = parseSig(source);
  expect(parsed.meta.leftoverText).toBeUndefined();
  for (const view of [parsed.items.map(item => item.fhir), JSON.parse(JSON.stringify(parsed.fhir)),
    fromFhir(JSON.parse(JSON.stringify(parsed.fhirNext))).items.map(item => item.fhir),
    JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course)))]) {
    expect(report(view)).toEqual([
      [1, "1290031003", 2, 3],
      [2, "1290032005", 2, undefined]
    ]);
    expect(calculateTotalUnits({ dosage: view[0], ...clock }).totalUnits).toBe(6);
    expect(calculateTotalUnits({ dosage: view[1], ...clock }).totalUnits).toBe(28);
  }
});

it("does not donate the right cadence to an independent Method or a distinct provider site", () => {
  expect(report(parseSig("instill 1 drop in left eye for 3 days and instill 2 drops in right eye twice daily").items.map(item => item.fhir)))
    .toEqual([[1, "1290031003", undefined, 3], [2, "1290032005", 2, undefined]]);
  const provider = parseSig("instill 1 drop in clinic eye for 3 days and 2 drops in right eye twice daily", {
    siteCodeMap: { "clinic eye": { text: "Clinic eye", coding: { system: "urn:clinic", code: "CE" } } }
  });
  expect(provider.meta.leftoverText).toBeUndefined();
  expect(report(provider.items.map(item => item.fhir))).toEqual([[1, "CE", undefined, 3], [2, "1290032005", 2, undefined]]);
});
