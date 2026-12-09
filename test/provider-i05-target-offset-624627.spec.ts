import { describe, expect, it } from "vitest";
import { parseSig, importCanonicalCourse, nextDueDoses, nextDueDosesDetailed,
  calculateTotalUnits, toFhirR5Dosages } from "../src/index";
const cases = [
  {
    "id": "I05-choice-minimum",
    "source": "Take 1 tablet 30 minutes or 1 hour after breakfast and dinner for 7 days, then increase only the after-dinner dose to 2 tablets at least 2 hours after dinner for 7 days",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "replacement",
      "choice": true,
      "policy": "minimum"
    }
  },
  {
    "id": "I05-choice-maximum",
    "source": "Take 1 tablet 30 minutes or 1 hour after breakfast and dinner for 7 days, then increase only the after-dinner dose to 2 tablets at most 2 hours after dinner for 7 days",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "replacement",
      "choice": true,
      "policy": "maximum"
    }
  },
  {
    "id": "I05-choice-zero",
    "source": "Take 1 tablet 30 minutes or 1 hour after breakfast and dinner for 7 days, then increase only the after-dinner dose to 2 tablets immediately after dinner for 7 days",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "replacement",
      "choice": true,
      "policy": "zero"
    }
  },
  {
    "id": "I05-choice-inherited",
    "source": "Take 1 tablet 30 minutes or 1 hour after breakfast and dinner for 7 days, then increase only the after-dinner dose to 2 tablets for 7 days",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "replacement",
      "choice": true,
      "policy": "inherited"
    }
  },
  {
    "id": "I05-exact-minimum",
    "source": "Take 1 tablet 30 minutes after breakfast and dinner for 7 days, then increase only the after-dinner dose to 2 tablets at least 2 hours after dinner for 7 days",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "replacement",
      "choice": false,
      "policy": "minimum"
    }
  },
  {
    "id": "I05-exact-inherited",
    "source": "Take 1 tablet 30 minutes after breakfast and dinner for 7 days, then increase only the after-dinner dose to 2 tablets for 7 days",
    "parseOptions": {
      "locale": "en"
    },
    "expected": {
      "kind": "replacement",
      "choice": false,
      "policy": "inherited"
    }
  }
] as const;
const fresh = <T>(value:T):T => JSON.parse(JSON.stringify(value));
const q624627Query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
  timeZone: "UTC", limit: 2, eventClock: { CM: "08:00", CV: "18:00", HS: "22:00" } };
function q624627TimingRequired(operation: () => unknown) {
  let failure: unknown; try { operation(); } catch(error) { failure=error; }
  expect(failure).toMatchObject({ code: "timing-required" });
}
describe("FULL624627 current selected replacement offset", () => {
 for(const row of cases) it(row.id,()=>{
  const parsed=parseSig(row.source,row.parseOptions),parsedBefore=structuredClone(parsed),expected=row.expected;
  for(const input of [parsed.meta.canonical.course!,fresh(toFhirR5Dosages(parsed.fhir,parsed.course)),fresh(parsed.fhirNext)]) {
   const before=structuredClone(input),course=importCanonicalCourse(input),courseBefore=structuredClone(course);
      if (expected.kind === "replacement") {
        expect(course.stages).toHaveLength(2);
        const first = course.stages[0].administrations, final = course.stages[1].administrations;
        expect(first).toHaveLength(expected.choice ? 2 : 1);
        expect(final).toHaveLength(expected.choice ? 4 : 2);
        expect(first.map(member => member.schedule?.recurrence?.offset)).toEqual(expected.choice ? [30, 60] : [30]);
        for (const member of first) {
          expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
          expect(member.schedule?.recurrence?.anchors).toEqual(["PCM", "PCV"]);
        }
        const breakfast = final.filter(member => member.schedule?.recurrence?.anchors?.some(anchor => anchor === "PCM"));
        const dinner = final.filter(member => member.schedule?.recurrence?.anchors?.some(anchor => anchor === "PCV"));
        expect(breakfast).toHaveLength(expected.choice ? 2 : 1);
        expect(dinner).toHaveLength(expected.choice ? 2 : 1);
        for (const [index, original] of first.entries()) {
          const selectedBreakfast = expected.choice ? breakfast.find(member => member.choice?.branchId === original.choice?.branchId) : breakfast[0];
          const selectedDinner = expected.choice ? dinner.find(member => member.choice?.branchId === original.choice?.branchId) : dinner[0];
          expect(selectedBreakfast).toBeDefined(); expect(selectedDinner).toBeDefined();
          const morning = selectedBreakfast!, evening = selectedDinner!, recurrence = evening.schedule?.recurrence;
          expect(morning.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
          expect(evening.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
          expect(morning.schedule?.recurrence).toMatchObject({ anchors: ["PCM"], offset: index ? 60 : 30 });
          expect(recurrence?.anchors).toEqual(["PCV"]);
          if (expected.choice) {
            expect(original.choice).toBeDefined();
            expect(morning.choice).toStrictEqual(original.choice);
            expect(evening.choice).toStrictEqual(original.choice);
          } else {
            expect(morning.choice).toBeUndefined(); expect(evening.choice).toBeUndefined();
          }
          if (expected.policy === "minimum" || expected.policy === "maximum") {
            expect(recurrence?.offset).toBeUndefined();
            expect(recurrence?.offsetMin).toBe(expected.policy === "minimum" ? 120 : undefined);
            expect(recurrence?.offsetMax).toBe(expected.policy === "maximum" ? 120 : undefined);
          } else {
            expect(recurrence?.offset).toBe(expected.policy === "zero" ? 0 : index ? 60 : 30);
            expect(recurrence?.offsetMin).toBeUndefined(); expect(recurrence?.offsetMax).toBeUndefined();
          }
          const options = { ...q624627Query, from: "2027-01-08T00:00:00Z",
            ...(original.choice ? { alternativeChoices: { [original.choice.groupId]: original.choice.branchId } } : {}) };
          if (expected.policy === "minimum" || expected.policy === "maximum") {
            q624627TimingRequired(() => nextDueDoses(input, options));
            q624627TimingRequired(() => nextDueDosesDetailed(input, options));
            q624627TimingRequired(() => calculateTotalUnits({ dosage: input, ...options, durationValue: 7, durationUnit: "d" }));
          } else {
            const clocks = [index ? "09:00" : "08:30", expected.policy === "zero" ? "18:00" : index ? "19:00" : "18:30"];
            const times = clocks.map(clock => "2027-01-08T" + clock + ":00+00:00");
            expect(nextDueDoses(input, options)).toEqual(times);
            expect(nextDueDosesDetailed(input, options).map(value => ({ time: value.time, amount: value.administration.amounts?.[0].quantity?.value })))
              .toEqual(times.map((time, i) => ({ time, amount: i ? 2 : 1 })));
            expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 7, durationUnit: "d" }))
              .toMatchObject({ totalUnits: 21, unit: "tab" });
          }
        }
      }
   expect(course.instruction).toBe(row.source);
   expect(input).toStrictEqual(before);expect(course).toStrictEqual(courseBefore);
  }
  expect(parsed).toStrictEqual(parsedBefore);
 });
});
