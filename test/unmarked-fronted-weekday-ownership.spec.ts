import { expect, it } from "vitest";
import {
  calculateTotalUnits, FhirPeriodUnit, importCanonicalCourse, nextDueDosesDetailed, parseSig, toFhirR5Dosages
} from "../src";

const from = "2027-01-04T00:00:00Z";
const query = { from, orderedAt: from, timeZone: "UTC", limit: 128, durationValue: 7,
  durationUnit: FhirPeriodUnit.Day, eventClock: { MORN: "08:00", HS: "22:00" } };
const dates = ["2027-01-04","2027-01-05","2027-01-06","2027-01-07","2027-01-08","2027-01-09","2027-01-10"];
const weekday = ["วันจันทร์", "วันอังคาร", "วันพุธ", "วันพฤหัสบดี", "วันศุกร์", "วันเสาร์", "วันอาทิตย์"];
const pair = (i: number) => [i % weekday.length, (i + 2) % weekday.length];
const body = (i: number) => {
  const [left,right] = pair(i);
  return "รับประทาน " + (i + 1) + " เม็ด วันละ 2 ครั้ง เช้า และ ก่อนนอน เป็นเวลา 7 วัน " +
    weekday[left] + "และ" + weekday[right] + " งดยามื้อก่อนนอน";
};
function fresh(source: string) {
  const parsed = parseSig(source, { locale: "th" });
  expect(parsed.meta.leftoverText).toBeFalsy();
  return [parsed.meta.canonical.course!, structuredClone(parsed.fhir), structuredClone(parsed.fhirNext),
    structuredClone(toFhirR5Dosages(parsed.fhirNext))];
}
it.each([1, 4, 8])("keeps each unmarked weekday group on its original locally completed finite standing course (%i originals)", count => {
  const source = Array.from({length:count},(_,i)=>body(i)).join(". ") + (count === 1 ? "" : ".");
  for (const view of fresh(source)) {
    const due = nextDueDosesDetailed(view,query);
    const course = importCanonicalCourse(view);
    expect(course.instruction).toBe(source);
    const rows = course.stages.flatMap(stage=>stage.administrations);
    expect(rows).toHaveLength(count * 2);
    for (let i = 0; i < count; i++) {
      const excluding = new Set(pair(i));
      const asAuthored = dates.flatMap((day,index) => (excluding.has(index)?["08:00"]:["08:00","22:00"])
        .map(t=>day+"T"+t+":00+00:00"));
      expect(due.filter(a=>a.administration.amounts?.[0]?.quantity?.value===i+1).map(a=>a.time)).toEqual(asAuthored);
    }
    expect(calculateTotalUnits({...query,dosage:view})).toMatchObject({
      totalUnits: 6 * count * (count + 1), unit:"tab"
    });
  }
});
