import { expect, it } from "vitest";
import { importCanonicalCourse, parseSig } from "../src";

const days = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

// 7 × 6 ordered pairs, two frequencies, two links, optional clock and final period.
// Keep the expected calendar independent of the parser's own weekday inventory.
it.each(days)("preserves frequency and choice for every weekly pair starting with %s", first => {
  for (const second of days) {
    if (first === second) continue;
    const expected = [first, second].map(day => day.slice(0, 3).toLowerCase());
    for (const frequency of [1, 2]) for (const link of ["and", "or"])
      for (const clock of ["", " at 09:00"]) for (const stop of ["", "."]) {
        const count = frequency === 1 ? "once" : "twice";
        const source = `Take 1 tab ${count} weekly on ${first} ${link} ${second}${clock}${stop}`;
        const parsed = parseSig(source);
        expect(parsed.meta.leftoverText, source).toBeFalsy();
        const choice = link === "or";
        const members = importCanonicalCourse(parsed.meta.canonical.course!).stages.flatMap(s => s.administrations);
        expect(members, source).toHaveLength(choice ? 2 : 1);
        if (choice) {
          expect(members[0].choice?.groupId, source).toBeTruthy();
          expect(members[1].choice?.groupId, source).toBe(members[0].choice?.groupId);
          expect(members[1].choice?.branchId, source).not.toBe(members[0].choice?.branchId);
        } else expect(members[0].choice, source).toBeUndefined();
        expect(parsed.items, source).toHaveLength(members.length);
        for (let i = 0; i < members.length; i++) {
          const dosage = parsed.items[i].fhir;
          expect(dosage.doseAndRate?.[0]?.doseQuantity?.value, source).toBe(1);
          const repeat = dosage.timing?.repeat;
          expect(repeat, source).toMatchObject({ frequency, period: 1, periodUnit: "wk" });
          expect(repeat?.dayOfWeek?.slice().sort(), source).toEqual(choice ? [expected[i]] : expected.slice().sort());
          expect(repeat?.timeOfDay ?? [], source).toEqual(clock ? ["09:00:00"] : []);
        }
      }
  }
}, 30000);
