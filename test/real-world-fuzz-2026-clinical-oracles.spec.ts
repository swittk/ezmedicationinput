import { describe, expect, it } from "vitest";
import casesJson from "./real-world-fuzz-2026-cases.json";
import expectedJson from "./real-world-fuzz-2026-oracles.json";
import {
  calculateTotalUnits, fromFhirDosage, getDosageCondition,
  getDosageAlternativeChoice, nextDueDoses,nextDueDosesDetailed, parseSig, toFhirR5Dosages,
  formatSig, formatSigBatch, fromFhir, importCanonicalCourse, toDosageDetails
} from "../src";
import type { FhirR6DosageInstruction } from "../src";
import { cloneStructuredValue } from "../src/stable-structure";

interface FuzzCase { id: string; category: string; input: string }
interface Oracle {
  dose?: number; unit?: string; conflictingCode?:string;
  pairedTargets?:{left:string;right:string;firstAmount:number;lastAmount:number;frequency:number;when?:string};
  rate?: number; rateUnit?: string;
  frequency?: number; frequencyMax?: number;
  period?: number; periodMax?: number; periodUnit?: string;
  duration?: number; durationLow?: number; durationHigh?: number;
  administrationDuration?: boolean;
  rows?: number; countMax?: number;
  route?: string; site?: string;
  prn?: boolean; condition?: boolean;
  conditionKind?: string; conditionOperation?: string; conditionValue?: number;
  review?: string;
  invalidSupply?: boolean; maxSupply?: number; threeDaySupply?: number;
}
const cases = new Map((casesJson as FuzzCase[]).map(item => [item.id, item]));
const oracles = expectedJson as Record<string, Oracle>;
const options = {
  from: "2026-10-22T08:00:00+07:00",
  orderedAt: "2026-10-22T08:00:00+07:00",
  timeZone: "Asia/Bangkok",
  durationValue: 3,
  durationUnit: "d" as const
};

describe("manually specified clinical semantic oracles for the independent 200-case real-world corpus", () => {
  it("has at least 100 independently authored clinical expectations, every ID unique", () => {
    expect(Object.keys(oracles).length).toBeGreaterThanOrEqual(100);
    for (const id in oracles) expect(cases.has(id)).toBe(true);
  });

  for (const [id, oracle] of Object.entries(oracles)) {
    const original = cases.get(id)!;
    it(id + " — " + original.input, () => {
      const parsed = parseSig(original.input, {
        locale: original.category === "thai" ? "th" : "en",
        datePolicy: { referenceDate: "2026-10-22" }
      });
      const dosage = parsed.fhir[0];
      const entries = dosage?.doseAndRate?.[0];
      const repeat = dosage?.timing?.repeat;
      expect(parsed.input).toBe(original.input);

      if (oracle.rows !== undefined) expect(parsed.fhir).toHaveLength(oracle.rows);
      if (oracle.dose !== undefined) expect(entries?.doseQuantity?.value).toBeCloseTo(oracle.dose, 8);
      if (oracle.unit !== undefined && !oracle.pairedTargets) expect(entries?.doseQuantity?.unit).toBe(oracle.unit);
      if (oracle.rate !== undefined) expect(entries?.rateQuantity?.value).toBeCloseTo(oracle.rate, 8);
      if (oracle.rateUnit !== undefined) expect(entries?.rateQuantity?.unit).toBe(oracle.rateUnit);
      if (oracle.frequency !== undefined) expect(repeat?.frequency).toBe(oracle.frequency);
      if (oracle.frequencyMax !== undefined) expect(repeat?.frequencyMax).toBe(oracle.frequencyMax);
      if (oracle.period !== undefined) expect(repeat?.period).toBe(oracle.period);
      if (oracle.periodMax !== undefined) expect(repeat?.periodMax).toBe(oracle.periodMax);
      if (oracle.periodUnit !== undefined) expect(repeat?.periodUnit).toBe(oracle.periodUnit);
      if (oracle.countMax !== undefined) expect(repeat?.countMax).toBe(oracle.countMax);
      if (oracle.duration !== undefined) {
        if (oracle.administrationDuration) expect(repeat?.duration).toBe(oracle.duration);
        else expect(repeat?.boundsDuration?.value).toBe(oracle.duration);
      }
      if (oracle.administrationDuration) {
        expect(repeat?.duration).toBeGreaterThan(0);
        expect(repeat?.durationUnit).toBeDefined();
      }
      if (oracle.durationLow !== undefined) expect(repeat?.boundsRange?.low?.value).toBe(oracle.durationLow);
      if (oracle.durationHigh !== undefined) expect(repeat?.boundsRange?.high?.value).toBe(oracle.durationHigh);
      if (oracle.route) expect(dosage.route?.text?.toLowerCase()).toContain(oracle.route.toLowerCase());
      if (oracle.site) expect(dosage.site?.text?.toLowerCase()).toContain(oracle.site.toLowerCase());
      if (oracle.prn !== undefined) expect(Boolean(dosage.asNeeded)).toBe(oracle.prn);
      const condition = getDosageCondition(dosage);
      if (oracle.condition !== undefined) expect(Boolean(condition)).toBe(oracle.condition);
      if (oracle.conditionKind !== undefined) expect(condition?.kind).toBe(oracle.conditionKind);
      if (oracle.conditionOperation !== undefined) {
        expect(condition).toMatchObject({ operation: oracle.conditionOperation });
      }
      if (oracle.conditionValue !== undefined) {
        expect(condition).toMatchObject({ value: oracle.conditionValue });
      }

      if (oracle.review) {
        expect(dosage.text).toBeTruthy();
        expect(Boolean(
          dosage.doseAndRate?.length || dosage.timing || dosage.route || dosage.site || dosage.text
        )).toBe(true);
        if (oracle.review === "timing-code-repeat-conflict") {
          expect(dosage.timing?.code).toMatchObject({ text: "OD BID", coding: [{ code: "QD" }] });
          expect(repeat).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
          const error = expect.objectContaining({ code: oracle.review });
          for (const label of [parsed.shortText, parsed.longText, parsed.items[0].shortText,
            parsed.items[0].longText, dosage.text, parsed.fhirNext.step?.[0].component[0].text]) {
            expect(label).toContain("OD BID");
            expect(label).toContain("Timing requires review");
          }
          const views = [parsed.meta.canonical.course!, dosage, JSON.parse(JSON.stringify(parsed.fhir)),
            JSON.parse(JSON.stringify(parsed.fhirNext)), JSON.parse(JSON.stringify(toFhirR5Dosages(parsed.fhir, parsed.course)))];
          for (const input of [parsed, ...views]) {
            expect(() => nextDueDoses(input, { ...options, limit: 12 })).toThrowError(error);
            expect(() => calculateTotalUnits({ ...options, dosage: input })).toThrowError(error);
          }
          for (const input of views) {
            for (const locale of ["en", "th"]) {
              const label = formatSig(input, "long", { locale, realizationMode: "normalized" });
              expect(label).toContain("OD BID");
              expect(label).toContain(locale === "en" ? "Timing requires review" : "ต้องตรวจสอบช่วงเวลา");
            }
          }
        } else if (oracle.review === "unresolved-external-course-start" || oracle.review === "order-relative-next-day") {
          for (const wire of [parsed.meta.canonical.course!,parsed.fhir,parsed.fhirNext,toFhirR5Dosages(parsed.fhirNext)]) {
            const step=importCanonicalCourse(wire).stages[0],start=step.administrations[0].phaseStart??step.start;
            if(oracle.review==="unresolved-external-course-start"){
              expect(start).toMatchObject({anchor:"unresolved",description:"beginning on the date of discharge"});
              expect(()=>nextDueDoses(wire,{...options,limit:3})).toThrow(/requires a treatment-start offset/);
              expect(()=>calculateTotalUnits({...options,dosage:wire})).toThrow(/requires a treatment-start offset/);
            }else{
              expect(start).toMatchObject({anchor:"treatment-day-start",displacement:{value:1,unit:"d"}});
              expect(nextDueDoses(wire,{...options,limit:3}).map(t=>t.slice(0,10))).toEqual(["2026-10-23","2026-10-25","2026-10-27"]);
            }
          }
        } else if(oracle.review==="incompatible-coded-cadences"){
          expect(dosage.timing?.code?.coding?.[0]?.code).toBe(oracle.conflictingCode);
          const err=expect.objectContaining({code:"timing-code-repeat-conflict"});
          for(const w of [parsed.meta.canonical.course!,parsed.fhir,parsed.fhirNext,toFhirR5Dosages(parsed.fhirNext)]){
            const input=cloneStructuredValue(w);expect(()=>nextDueDoses(input,{...options,limit:3})).toThrowError(err);
            expect(()=>calculateTotalUnits({...options,dosage:input})).toThrowError(err);
          }
        } else if (oracle.review === "calendar-start-after-end") {
          expect(repeat?.boundsPeriod).toEqual({
            start: "2026-11-08", end: "2026-11-01"
          });
          expect(() => nextDueDoses(parsed, {
            from: options.from, orderedAt: options.orderedAt,
            timeZone: options.timeZone, limit: 12
          })).toThrow(/end must be after its start/i);
        } else {
          const groups = new Map<string, Set<string>>();
          for (const item of parsed.fhir) {
            const choice = getDosageAlternativeChoice(item);
            if (!choice) continue;
            const branches = groups.get(choice.groupId) ?? new Set<string>();
            branches.add(choice.branchId); groups.set(choice.groupId, branches);
          }
          const scheduleOptions = {
            from: options.from, orderedAt: options.orderedAt,
            timeZone: options.timeZone, limit: 12
          };
          if (groups.size) {
            // An editable OR suggestion is NOT a concurrent regimen. Check
            // the explicit selection path for EVERY branch rather than
            // treating default enumeration of all alternatives as success.
            expect(() => nextDueDoses(parsed, scheduleOptions))
              .toThrow(/alternativeChoices/u);
            const defaults: Record<string, string> = {};
            for (const [group, branches] of groups) defaults[group] = [...branches][0];
            for (const [group, branches] of groups) {
              expect(branches.size).toBeGreaterThan(1);
              for (const branch of branches) {
                expect(nextDueDoses(parsed, {
                  ...scheduleOptions,
                  alternativeChoices: { ...defaults, [group]: branch }
                })).toBeInstanceOf(Array);
              }
            }
            expect(parsed.input).toBe(original.input);
            expect(parsed.fhir.some(item => getDosageAlternativeChoice(item))).toBe(true);
          } else {
            expect(nextDueDoses(parsed, scheduleOptions)).toBeInstanceOf(Array);
          }
        }
      }

      if (oracle.invalidSupply) {
        const result = calculateTotalUnits({ ...options, dosage: parsed });
        expect(result.totalUnits).toBeGreaterThanOrEqual(0);
        expect(result.quantityKind).toBe("maximum");
        if (dosage.maxDosePerPeriod?.length) {
          expect(dosage.maxDosePerPeriod[0].numerator?.value).toBe(0.5);
          expect(result.explanation).toMatch(/retained but could not be applied/i);
        } else {
          expect(repeat?.periodMax).toBeGreaterThan(repeat?.period ?? 0);
          expect(result.explanation).toMatch(/shortest executable period bound/i);
        }
      }
      if(oracle.pairedTargets){
        // “One on the left and two on the right twice daily” permits a
        // local or shared final schedule, never missing or swapped amounts.
        const pair=oracle.pairedTargets;
        const wires=(p:ReturnType<typeof parseSig>)=>[p.meta.canonical.course!,p.fhir,p.fhirNext,toFhirR5Dosages(p.fhirNext)].map(cloneStructuredValue);
        const check=(w:ReturnType<typeof wires>[number])=>{
          const meds=importCanonicalCourse(w).stages.flatMap(s=>s.administrations).filter(a=>a.amounts?.length);
          expect(meds).toHaveLength(2);
          const target=(code:string)=>meds.find(a=>a.target?.coding?.some(c=>c.code===code))!;
          const left=target(pair.left),right=target(pair.right);
          expect(left?.amounts?.[0].quantity).toMatchObject({value:pair.firstAmount,unit:oracle.unit});
          expect(right?.amounts?.[0].quantity).toMatchObject({value:pair.lastAmount,unit:oracle.unit});
          const lr=left.schedule?.recurrence,rr=right.schedule?.recurrence;
          const visits=(r:typeof rr)=>r?.frequency??(pair.when&&r?.anchors?.length===1&&r.anchors[0]===pair.when&&!r.clocks?.length?1:undefined);
          expect(rr).toMatchObject({period:1,periodUnit:"d"});expect(visits(rr)).toBe(pair.frequency);if(pair.when)expect(rr?.anchors).toEqual([pair.when]);
          const shared=visits(lr)===pair.frequency;
          if(shared){
            expect(lr).toMatchObject({period:1,periodUnit:"d"});
            if(pair.when)expect(lr?.anchors).toEqual([pair.when]);
            expect(calculateTotalUnits({...options,dosage:w}).totalUnits).toBe(3*pair.frequency*(pair.firstAmount+pair.lastAmount));
          }else{
            expect(left.schedule).toBeUndefined();
            expect(()=>calculateTotalUnits({...options,dosage:w})).toThrowError(expect.objectContaining({code:"timing-required"}));
          }
          const due=nextDueDosesDetailed(w,{...options,limit:12}).map(d=>{
            const site=d.administration.target?.coding?.find(c=>c.code===pair.left||c.code===pair.right)?.code;
            expect(site).toBeDefined();
            return {time:d.time,site,amount:d.administration.amounts?.[0]?.quantity?.value};
          }).sort((a,b)=>a.time.localeCompare(b.time)||(a.site??"").localeCompare(b.site??""));
          expect(due.some(x=>x.site===pair.right)).toBe(true);
          expect(due.some(x=>x.site===pair.left)).toBe(shared);
          for(const d of due)expect(d.amount).toBe(d.site===pair.left?pair.firstAmount:pair.lastAmount);
          const recurrence=(r:typeof rr)=>r&&({visits:visits(r),period:r.period,periodUnit:r.periodUnit,
            anchors:[...(r.anchors??[])].sort(),clocks:[...(r.clocks??[])].sort()});
          return {left:recurrence(lr),right:recurrence(rr),due};
        };
        // Accept either grammatical reading of the original only once. Every
        // serialization and fresh normalized label must keep that reading.
        const originals=wires(parsed),meaning=check(originals[0]);
        for(const [i,w] of originals.entries()){
          if(i>0)expect(check(w),`original carrier ${i}`).toEqual(meaning);
          for(const locale of ["en","th"]){
            const label=formatSig(w,"long",{locale,realizationMode:"normalized"});
            for(const [j,c] of wires(parseSig(label,{locale})).entries())
              expect(check(c),`carrier ${i} → ${locale} → carrier ${j}: ${label}`).toEqual(meaning);
          }
        }
      }
      if (oracle.maxSupply !== undefined) {
        const supply = calculateTotalUnits({ ...options, dosage: parsed });
        expect(supply.totalUnits).toBeCloseTo(oracle.maxSupply, 8);
        expect(supply.quantityKind).toBe("maximum");
      }
      if (oracle.threeDaySupply !== undefined) {
        expect(calculateTotalUnits({ ...options, dosage: parsed }).totalUnits)
          .toBeCloseTo(oracle.threeDaySupply, 8);
      }
    });
  }
});


describe("held-out Parkinsonian dose-addition phases", () => {
  it("keeps the new 19:00 dose out of week one, then adds it from week two", () => {
    const input = "Take 1 tablet at 07:00, 11:00 and 15:00 for week 1; add a 19:00 dose from week 2.";
    const parsed = parseSig(input);
    const clocks = (step: number) => [...new Set(
      (parsed.fhirNext.step[step]?.component ?? []).flatMap(c =>
        c.timing?.repeat?.timeOfDay ?? [])
    )].sort();
    expect(parsed.fhirNext.step).toHaveLength(2);
    expect(clocks(0)).toEqual(["07:00:00", "11:00:00", "15:00:00"]);
    expect(clocks(1)).toEqual(["07:00:00", "11:00:00", "15:00:00", "19:00:00"]);
    expect(parsed.fhirNext.renderedInstruction).toBe(input);
  });

  it("adds noon only after the waking/bedtime first-week regimen", () => {
    const input = "Take 1 tablet upon waking and 1 tablet at bedtime for a week, then add a noon dose.";
    const parsed = parseSig(input);
    const events = (step: number) => [...new Set(
      (parsed.fhirNext.step[step]?.component ?? []).flatMap(c =>
        c.timing?.repeat?.when ?? [])
    )].sort();
    expect(parsed.fhirNext.step).toHaveLength(2);
    expect(events(0)).toEqual(["HS", "WAKE"]);
    expect(events(1)).toEqual(["HS", "NOON", "WAKE"]);
    expect(parsed.fhirNext.renderedInstruction).toBe(input);
  });
});


describe("held-out finite Parkinsonian dose/time phase transitions", () => {
  it.each([
    [
      "Take 1 tablet at 08:00, half a tablet at 14:00 and 1 tablet at 20:00 for 7 days, then take 1 tablet at 08:00, 14:00 and 20:00 for 7 days",
      38.5
    ],
    [
      "For 7 days take 1 tablet at 08:00 and 20:00. For the next 7 days, take 1 tablet at 08:00, 14:00 and 20:00",
      35
    ],
    [
      "Take 1 tablet at 08:00 and 20:00 for 7 days, then add half a tablet at 14:00 for 7 days",
      31.5
    ]
  ] as const)("keeps finite sequential and added doses on their proper weeks: %s", (input, expectedUnits) => {
    const parsed = parseSig(input);
    expect(parsed.fhirNext.step).toHaveLength(2);
    const orderedAt = "2026-11-02T00:00:00+07:00";
    for (const dosage of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      expect(calculateTotalUnits({
        dosage, from: orderedAt, orderedAt, timeZone: "Asia/Bangkok",
        durationValue: 21, durationUnit: "d"
      }).totalUnits).toBe(expectedUnits);
      expect(nextDueDoses(dosage, {
        from: "2026-11-16T00:00:00+07:00",
        orderedAt, timeZone: "Asia/Bangkok", limit: 12
      })).toEqual([]);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(input);
  });
});


describe("source-scoped multi-daughter course duration", () => {
  it.each([
    ["Take 1 tablet at 08:00, half a tablet at 14:00 and 2 tablets at 20:00 for 7 days.", [1, 0.5, 2], 24.5],
    ["Take 0.5 tablet at 06:00, 1 tablet at 10:00, 1.5 tablets at 14:00 and 2 tablets at 18:00 for 7 days.", [0.5, 1, 1.5, 2], 35]
  ] as const)("shares a final course across every coordinated dose: %s", (input, amounts, total) => {
    const parsed = parseSig(input);
    expect(parsed.fhir.map(d => d.doseAndRate?.[0]?.doseQuantity?.value)).toEqual(amounts);
    for (const row of toFhirR5Dosages(parsed.fhirNext)) {
      expect(row.timing?.repeat?.boundsDuration?.value).toBe(7);
    }
    const orderedAt = "2026-11-02T00:00:00+07:00";
    for (const dosage of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      expect(calculateTotalUnits({ dosage, orderedAt, from: orderedAt,
        timeZone: "Asia/Bangkok", durationValue: 14, durationUnit: "d" }).totalUnits).toBe(total);
      expect(nextDueDoses(dosage, { orderedAt, from: "2026-11-09T00:00:00+07:00",
        timeZone: "Asia/Bangkok", limit: 8 })).toEqual([]);
    }
  });

  it("keeps explicitly local durations in a comma-delimited dose list", () => {
    const parsed = parseSig("Take 1 tablet at 08:00 for 3 days, half a tablet at 14:00 for 5 days and 2 tablets at 20:00 for 7 days.");
    expect(parsed.fhir.map(d => d.timing?.repeat?.boundsDuration?.value)).toEqual([3, 5, 7]);
  });
});


describe("fronted following-course constituent ownership", () => {
  it.each(["the next 4 days", "next four days", "the following 4 days"])(
    "keeps %s with the succeeding administration", modifier => {
      const input = `For 3 days take 1 tablet at 08:00. For ${modifier}, take 2 tablets at 08:00 and 20:00.`;
      const parsed = parseSig(input);
      expect(parsed.fhirNext.step).toHaveLength(2);
      expect(parsed.fhir.map(d => d.timing?.repeat?.boundsDuration?.value)).toEqual([3, 4]);
      const orderedAt = "2026-11-02T00:00:00+07:00";
      for (const dosage of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
        expect(calculateTotalUnits({ dosage, orderedAt, from: orderedAt, timeZone: "Asia/Bangkok",
          durationValue: 14, durationUnit: "d" }).totalUnits).toBe(19);
        expect(nextDueDoses(dosage, { orderedAt, from: "2026-11-09T00:00:00+07:00",
          timeZone: "Asia/Bangkok", limit: 8 })).toEqual([]);
      }
    }
  );

  it("does not turn ordinary independently headed sentences into a taper", () => {
    const parsed = parseSig("For 7 days take 1 tablet at 08:00. Take 2 tablets at 20:00 for 14 days.");
    const orderedAt = "2026-11-02T00:00:00+07:00";
    expect(calculateTotalUnits({ dosage: parsed.fhirNext, orderedAt, from: orderedAt,
      timeZone: "Asia/Bangkok", durationValue: 14, durationUnit: "d" }).totalUnits).toBe(35);
  });
});


describe("typed daily interval origin composition", () => {
  it("counts the waking origin once across both FHIR representations", () => {
    const input = "Take 1 tablet on waking, then 1 tablet every 4 hours while awake.";
    const parsed = parseSig(input);
    const orderedAt = "2026-11-02T00:00:00+07:00";
    const config = { orderedAt, from: orderedAt, timeZone: "Asia/Bangkok",
      eventClock: { WAKE: "06:30", HS: "22:00" } };
    for (const dosage of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      expect(nextDueDoses(dosage, { ...config, limit: 4 })).toEqual([
        "2026-11-02T06:30:00+07:00", "2026-11-02T10:30:00+07:00",
        "2026-11-02T14:30:00+07:00", "2026-11-02T18:30:00+07:00"
      ]);
      expect(calculateTotalUnits({ dosage, ...config, durationValue: 21, durationUnit: "d" }).totalUnits).toBe(84);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(input);
  });

  it("does not absorb a different-sized waking dose", () => {
    const parsed = parseSig("Take 2 tablets on waking, then 1 tablet every 4 hours while awake.");
    expect(parsed.fhir.map(d => d.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([2, 1]);
  });

  it("does not absorb independently headed instructions across a semicolon", () => {
    const parsed = parseSig("Take 1 tablet on waking; take 1 tablet every 4 hours while awake.");
    expect(parsed.fhir).toHaveLength(2);
    expect(parsed.fhir[0].timing?.repeat?.when).toEqual(["WAKE"]);
  });
});


describe("source-typed previous-time phase references", () => {
  it.each(["at the same times", "at those times", "at same times"])(
    "inherits recurrence but not the preceding duration: %s", reference => {
      const input = `Take half a tablet at 07:00 and 19:00 for 7 days; increase to one tablet ${reference} thereafter.`;
      const parsed = parseSig(input);
      expect(parsed.fhir.map(row => row.doseAndRate?.[0]?.doseQuantity?.value)).toEqual([0.5, 1]);
      expect(parsed.fhir.map(row => row.timing?.repeat?.timeOfDay))
        .toEqual([["07:00:00", "19:00:00"], ["07:00:00", "19:00:00"]]);
      expect(parsed.fhir.map(row => row.timing?.repeat?.boundsDuration?.value)).toEqual([7, undefined]);
      expect(parsed.meta.canonical.clauses[1].schedule?.timingReference).toBeUndefined();
      expect(parsed.fhirNext.renderedInstruction).toBe(input);
    }
  );

  it("does not manufacture previous clocks when no predecessor exists", () => {
    const input = "Take 1 tablet at the same times.";
    const parsed = parseSig(input);
    expect(parsed.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(parsed.fhir[0].timing?.repeat?.timeOfDay).toBeUndefined();
    expect(parsed.fhirNext.renderedInstruction).toBe(input);
  });
});


describe("typed phase addition contrasting instructions", () => {
  it("retains the exact standard ADD coding and internal predicate identity", () => {
    const parsed = parseSig("Take 1 tablet daily; do not add an extra tablet at bedtime.");
    const action = parsed.meta.canonical.clauses[0].instructionGraph?.actions
      .find(item => item.predicate.lemma === "add");
    expect(action?.predicate.lemma).toBe("add");
    expect(action?.predicate.codings).toEqual([
      expect.objectContaining({ system: "urn:ezmedicationinput:CodeSystem:medication-instruction-action", code: "add" })
    ]);
    expect(action?.predicate.semanticComponents).toContainEqual(expect.objectContaining({
      role: "operation", coding: expect.objectContaining({ system: "http://snomed.info/sct", code: "422106007" })
    }));
    expect(parsed.fhir[0].timing?.repeat?.when).toBeUndefined();
    // The internal operator identity and standard coding both survive FHIR persistence.
    const strictR5 = toFhirR5Dosages(parsed.fhirNext)[0];
    for (const saved of [parsed.fhir[0], strictR5]) {
      const reopened = fromFhirDosage(saved).meta.normalized.instructionGraph?.actions
        .find(frame => frame.predicate.lemma === "add");
      expect(reopened?.predicate.lemma).toBe("add");
      expect(reopened?.predicate.codings).toEqual([
        expect.objectContaining({
          system: "urn:ezmedicationinput:CodeSystem:medication-instruction-action",
          code: "add"
        })
      ]);
      expect(reopened?.predicate.semanticComponents).toContainEqual(expect.objectContaining({
        role: "operation",
        coding: expect.objectContaining({ system: "http://snomed.info/sct", code: "422106007" })
      }));
    }
  });
  it.each([
    "Take 1 tablet daily; do not add an extra tablet at bedtime.",
    "Take 1 tablet daily; never add a bedtime dose."
  ])("does not execute a prohibited addition: %s", input => {
    const parsed = parseSig(input);
    expect(parsed.fhir).toHaveLength(1);
    expect(parsed.fhir[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(1);
    expect(parsed.fhir[0].timing?.repeat?.frequency).toBe(1);
    expect(parsed.fhir[0].timing?.repeat?.when).toBeUndefined();
    expect(parsed.longText.toLowerCase()).toMatch(/do not add|never add/);
    expect(parsed.fhirNext.renderedInstruction).toBe(input);
  });

  it("never guesses an omitted added dose from unequal predecessor amounts", () => {
    const input = "Take half a tablet in the morning and one tablet at bedtime for 7 days, then add a noon dose.";
    const parsed = parseSig(input);
    const noon = parsed.fhir.filter(row => row.timing?.repeat?.when?.indexOf("NOON") !== -1 && row.timing?.repeat?.when);
    expect(noon.every(row => row.doseAndRate?.[0]?.doseQuantity?.value === undefined)).toBe(true);
    // A new dose with no unique antecedent stays editable, but must not
    // terminate the already prescribed unequal morning/bedtime administrations.
    expect(parsed.fhirNext.step.map(step => step.component.length)).toEqual([2, 3]);
    const continued = parsed.fhirNext.step[1].component;
    expect(continued).toEqual(expect.arrayContaining([
      expect.objectContaining({
        doseAndRate: [expect.objectContaining({ doseQuantity: expect.objectContaining({ value: 0.5, unit: "tab" }) })]
      }),
      expect.objectContaining({
        doseAndRate: [expect.objectContaining({ doseQuantity: expect.objectContaining({ value: 1, unit: "tab" }) })]
      })
    ]));
    expect(toFhirR5Dosages(parsed.fhirNext)).toHaveLength(5);
    expect(parsed.fhirNext.renderedInstruction).toBe(input);
  });

  it("does not carry old administrations into an explicit replacement", () => {
    const parsed = parseSig("Take 1 tablet daily for 7 days, then take half a tablet at noon for 7 days.");
    expect(parsed.fhirNext.step.map(step => step.component.length)).toEqual([1, 1]);
    expect(parsed.fhirNext.step[1].component[0].doseAndRate?.[0]?.doseQuantity?.value).toBe(0.5);
  });
});


describe("clinical sequential phases across strong punctuation", () => {
  const orderedAt = "2026-11-02T00:00:00+07:00";
  const cases = [
    {
      first: "Take 1 tablet at 08:00, 13:00, and 19:00 for 7 days",
      second: "take 1 tablet at 08:00 and 19:00 for 7 days.",
      firstClocks: ["08:00", "13:00", "19:00"],
      nextClocks: ["08:00", "19:00"],
      total: 35
    },
    {
      first: "Take 1 tablet 30 minutes before breakfast, lunch, and dinner for 7 days",
      second: "take 1 tablet at breakfast, lunch, and dinner for 7 days.",
      firstClocks: ["07:30", "12:00", "18:00"],
      nextClocks: ["08:00", "12:30", "18:30"],
      total: 42
    }
  ] as const;
  for (const treatment of cases) {
    it.each([", then", "; then", ". Then"])(
      "keeps two finite phases with %s between complete clinical schedules",
      separator => {
        const input = treatment.first + separator + " " + treatment.second;
        const parsed = parseSig(input);
        expect(parsed.fhirNext.step).toHaveLength(2);
        expect(parsed.fhirNext.renderedInstruction).toBe(input);
        for (const dosage of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
          const execution = (day: string) => nextDueDoses(dosage, {
            orderedAt,
            from: day + "T00:00:00+07:00",
            timeZone: "Asia/Bangkok",
            eventClock: { CM: "08:00", CD: "12:30", CV: "18:30" },
            limit: 15
          }).filter(stamp => stamp.startsWith(day)).map(stamp => stamp.slice(11, 16));
          expect(execution("2026-11-02")).toEqual(treatment.firstClocks);
          expect(execution("2026-11-09")).toEqual(treatment.nextClocks);
          expect(execution("2026-11-16")).toEqual([]);
          expect(calculateTotalUnits({
            dosage, orderedAt, from: orderedAt, timeZone: "Asia/Bangkok",
            eventClock: { CM: "08:00", CD: "12:30", CV: "18:30" },
            durationValue: 21, durationUnit: "d"
          }).totalUnits).toBe(treatment.total);
        }
      }
    );
  }

  it("does not manufacture a sequence without a typed sequencing connector", () => {
    const input = "Take 1 tablet at 08:00 for 7 days; take 1 tablet at 20:00 for 7 days.";
    const parsed = parseSig(input);
    expect(parsed.fhirNext.step).toHaveLength(1);
    const onFirstDay = nextDueDoses(parsed.fhirNext, {
      orderedAt, from: orderedAt, timeZone: "Asia/Bangkok", limit: 5
    }).filter(stamp => stamp.startsWith("2026-11-02")).map(stamp => stamp.slice(11, 16));
    expect(onFirstDay).toEqual(["08:00", "20:00"]);
  });
});


describe("clock-targeted phase changes", () => {
  const orderedAt = "2026-11-02T00:00:00+07:00";
  it.each([
    ["increase", "20:00", "08:00", 2],
    ["increase", "08:00", "20:00", 2],
    ["reduce", "20:00", "08:00", 0.5]
  ] as const)(
    "changes only the explicitly selected %s time %s",
    (operation, targetClock, unchangedClock, replacementDose) => {
      const newDose = replacementDose === 0.5 ? "half a tablet" : "2 tablets";
      const input = `Take 1 tablet at 08:00 and 20:00 for 7 days, then ${operation} only the ${targetClock} dose to ${newDose} for 7 days.`;
      const parsed = parseSig(input);
      expect(parsed.fhirNext.step).toHaveLength(2);
      const second = parsed.fhirNext.step[1].component.flatMap(c =>
        (c.timing?.repeat?.timeOfDay ?? []).map(time => ({
          time, dose: c.doseAndRate?.[0]?.doseQuantity?.value
        }))
      ).sort((a, b) => a.time.localeCompare(b.time));
      expect(second).toEqual([
        { time: "08:00:00", dose: targetClock === "08:00" ? replacementDose : 1 },
        { time: "20:00:00", dose: targetClock === "20:00" ? replacementDose : 1 }
      ]);
      const total = 14 + 7 * (1 + replacementDose);
      for (const dosage of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
        expect(calculateTotalUnits({ dosage, orderedAt, from: orderedAt, timeZone: "Asia/Bangkok",
          durationValue: 21, durationUnit: "d" }).totalUnits).toBe(total);
        const day = (date: string) => nextDueDoses(dosage, {
          orderedAt, from: date + "T00:00:00+07:00",
          timeZone: "Asia/Bangkok", limit: 8
        }).filter(stamp => stamp.startsWith(date)).map(stamp => stamp.slice(11, 16));
        expect(day("2026-11-02")).toEqual(["08:00", "20:00"]);
        expect(day("2026-11-09")).toEqual(["08:00", "20:00"]);
        expect(day("2026-11-16")).toEqual([]);
      }
      expect(parsed.fhirNext.renderedInstruction).toBe(input);
    }
  );

  it("does not preserve an omitted old clock when the new phase is a full replacement", () => {
    const parsed = parseSig("Take 1 tablet at 08:00 and 20:00 for 7 days, then take 2 tablets at 20:00 for 7 days.");
    expect(parsed.fhirNext.step).toHaveLength(2);
    expect(parsed.fhirNext.step[1].component.flatMap(c => c.timing?.repeat?.timeOfDay ?? []))
      .toEqual(["20:00:00"]);
  });
});


describe("composed clinical sequence connectors", () => {
  const first = "Take 1 tablet at 08:00 and 20:00 for 7 days";
  const second = "take 1 tablet at 08:00 for 7 days.";
  const orderedAt = "2026-11-02T00:00:00+07:00";

  it.each([", and then ", "; after that ", "; subsequently ", "; followed by "])(
    "keeps %s as a source-licensed sequential phase relation",
    separator => {
      const input = first + separator + second;
      const parsed = parseSig(input);
      expect(parsed.fhirNext.step).toHaveLength(2);
      for (const dosage of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
        const day = (date: string) => nextDueDoses(dosage, {
          orderedAt, from: date + "T00:00:00+07:00",
          timeZone: "Asia/Bangkok", limit: 12
        }).filter(x => x.startsWith(date)).map(x => x.slice(11, 16));
        expect(day("2026-11-02")).toEqual(["08:00", "20:00"]);
        expect(day("2026-11-09")).toEqual(["08:00"]);
        expect(day("2026-11-16")).toEqual([]);
        expect(calculateTotalUnits({ dosage, orderedAt, from: orderedAt,
          timeZone: "Asia/Bangkok", durationValue: 21, durationUnit: "d" }).totalUnits).toBe(21);
      }
      expect(parsed.fhirNext.renderedInstruction).toBe(input);
    }
  );

  it("does not infer a week transition from conjunction without a sequencing head", () => {
    const parsed = parseSig(first + " and take 1 tablet at 13:00 for 7 days.");
    expect(parsed.fhirNext.step).toHaveLength(1);
  });
});


describe("R6 course marker in-memory persistence fidelity", () => {
  it("retains a typed STOP / zero-administration gap / RESUME without undefined nested FHIR values", () => {
    const input = "Take 1 tablet at 08:00 and 20:00 for 7 days, then stop for 7 days, then resume 1 tablet at 08:00 and 20:00 for 7 days.";
    const parsed = parseSig(input);
    expect(parsed.fhirNext.step).toHaveLength(2);
    expect(parsed.fhirNext.step[1].start?.offsetDuration?.value).toBe(14);

    const assertFhirJsonTree = (value: unknown, path: string): void => {
      expect(value, path).not.toBeUndefined();
      if (Array.isArray(value)) {
        value.forEach((child, index) => assertFhirJsonTree(child, path + "." + index));
      } else if (value && typeof value === "object") {
        for (const [key, child] of Object.entries(value)) {
          assertFhirJsonTree(child, path + "." + key);
        }
      }
    };
    for (const [route, rows] of [
      ["parseSig.fhir", parsed.fhir],
      ["strict.toFhirR5Dosages", toFhirR5Dosages(parsed.fhirNext)]
    ] as const) {
      rows.forEach((dosage, index) => {
        const marker = dosage.modifierExtension?.find(extension =>
          extension.url.includes("medication-r6-course-details"));
        expect(marker).toBeDefined();
        assertFhirJsonTree(marker, route + ".modifierExtension." + index);
      });
    }
    for (const dosage of [parsed.fhirNext, toFhirR5Dosages(parsed.fhirNext)]) {
      const from = "2026-11-02T00:00:00+07:00";
      const times = (day: string) => nextDueDoses(dosage, {
        from: day + "T00:00:00+07:00", orderedAt: from,
        timeZone: "Asia/Bangkok", limit: 9
      }).filter(value => value.startsWith(day)).map(value => value.slice(11, 16));
      expect(times("2026-11-02")).toEqual(["08:00", "20:00"]);
      expect(times("2026-11-09")).toEqual([]);
      expect(times("2026-11-16")).toEqual(["08:00", "20:00"]);
      expect(calculateTotalUnits({
        dosage, from, orderedAt: from, timeZone: "Asia/Bangkok",
        durationValue: 28, durationUnit: "d"
      }).totalUnits).toBe(28);
    }
  });
});


describe("source-less R6 treatment-relative step display", () => {
  const phaseDose = (secondStart: number) => ({
    en: [
      /^From treatment start until 7 days after treatment start: (?:Take|Use) 1 tablet at 8:00 am\.$/u,
      new RegExp("^From " + secondStart + " days after treatment start until " +
        (secondStart + 7) + " days after treatment start: (?:Take|Use) 2 tablets at 8:00 am\\.$", "u")
    ],
    th: [
      /^ตั้งแต่เริ่มการรักษาจนถึง7 วันหลังเริ่มการรักษา: ใช้ครั้งละ 1 เม็ด เวลา 08:00\.$/u,
      new RegExp("^ตั้งแต่" + secondStart + " วันหลังเริ่มการรักษาจนถึง" +
        (secondStart + 7) + " วันหลังเริ่มการรักษา: ใช้ครั้งละ 2 เม็ด เวลา 08:00\\.$", "u")
    ]
  });
  const relative = (days: number) => ({
    contextCode: { coding: [{ system: "http://hl7.org/fhir/evidence-variable-event",
      code: "treatment-start" }] },
    offsetDuration: { value: days, unit: "d", code: "d",
      system: "http://unitsofmeasure.org" }
  });
  const component = (dose: number) => ({
    timing: { repeat: { timeOfDay: ["08:00:00"] } },
    doseAndRate: [{ doseQuantity: { value: dose, unit: "tab" } }]
  });

  it.each([7, 14])("renders source-less relative day bounds with a start on day %i", secondStart => {
    const course: FhirR6DosageInstruction = { step: [
      { end: relative(7), component: [component(1)] },
      { start: relative(secondStart), end: relative(secondStart + 7),
        component: [component(2)] }
    ] };
    const matchers = phaseDose(secondStart);
    const english = formatSig(course, "long");
    expect(english).toContain("From treatment start until 7 days after treatment start");
    expect(english).toContain(`From ${secondStart} days after treatment start until ${secondStart + 7} days after treatment start`);
    if (secondStart === 14) expect(english).toContain("No doses from 7 days after treatment start until 14 days after treatment start");
    else expect(english).not.toContain("No doses");
    const thai = formatSig(course, "long", { locale: "th" });
    expect(thai).toContain("ตั้งแต่เริ่มการรักษาจนถึง7 วันหลังเริ่มการรักษา");
    expect(thai).toContain(`ตั้งแต่${secondStart} วันหลังเริ่มการรักษาจนถึง${secondStart + 7} วันหลังเริ่มการรักษา`);
    if (secondStart === 14) expect(thai).toContain("งดยาตั้งแต่7 วันหลังเริ่มการรักษาจนถึง14 วันหลังเริ่มการรักษา");
    else expect(thai).not.toContain("งดยา");
    const strict = toFhirR5Dosages(course);
    const strictEnglish = formatSigBatch(strict, "long");
    const strictThai = formatSigBatch(strict, "long", { locale: "th" });
    expect(strictEnglish).toContain("From treatment start until 7 days after treatment start");
    expect(strictEnglish).toContain(`From ${secondStart} days after treatment start until ${secondStart + 7} days after treatment start`);
    expect(strictThai).toContain("ตั้งแต่เริ่มการรักษาจนถึง7 วันหลังเริ่มการรักษา");
    expect(strictThai).toContain(`ตั้งแต่${secondStart} วันหลังเริ่มการรักษาจนถึง${secondStart + 7} วันหลังเริ่มการรักษา`);
    if (secondStart === 14) {
      expect(strictEnglish).toContain("No doses from 7 days after treatment start until 14 days after treatment start");
      expect(strictThai).toContain("งดยาตั้งแต่7 วันหลังเริ่มการรักษาจนถึง14 วันหลังเริ่มการรักษา");
    } else {
      expect(strictEnglish).not.toContain("No doses");
      expect(strictThai).not.toContain("งดยา");
    }
    for (const text of [english, strictEnglish]) {
      const split = text.indexOf("From " + secondStart + " days after treatment start");
      expect(text.slice(0, split).trim()).toMatch(matchers.en[0]);
      const [second, pause, ...extra] = text.slice(split).trim().split(" No doses ");
      expect(second.trim()).toMatch(matchers.en[1]);
      expect(extra).toEqual([]);
      expect(pause).toBe(secondStart === 14
        ? "from 7 days after treatment start until 14 days after treatment start." : undefined);
    }
    for (const text of [thai, strictThai]) {
      const split = text.indexOf("ตั้งแต่" + secondStart + " วันหลังเริ่มการรักษา");
      expect(text.slice(0, split).trim()).toMatch(matchers.th[0]);
      const [second, pause, ...extra] = text.slice(split).trim().split(" งดยา");
      expect(second.trim()).toMatch(matchers.th[1]);
      expect(extra).toEqual([]);
      expect(pause).toBe(secondStart === 14
        ? "ตั้งแต่7 วันหลังเริ่มการรักษาจนถึง14 วันหลังเริ่มการรักษา." : undefined);
    }
    const source = "keep the clinician-authored dosing text exactly";
    const authored = { ...course, renderedInstruction: source };
    expect(formatSig(authored, "long")).toBe(`Current: ${english}; original directions: ${source}`);
    const imported = fromFhir(authored);
    expect(imported.fhirNext.renderedInstruction).toBe(source);
    const saved = JSON.parse(JSON.stringify(imported.fhir));
    expect(toDosageDetails(saved).renderedInstruction).toBe(source);
  });

  it.each(["en", "th"] as const)("rejects decimal and multi-digit substitutes with the actual %s phase matchers", locale => {
    for (const secondStart of [7, 14]) for (const phase of [0, 1]) {
      const matcher = phaseDose(secondStart)[locale][phase];
      const prefix = phase === 0
        ? locale === "en" ? "From treatment start until 7 days after treatment start: Take "
          : "ตั้งแต่เริ่มการรักษาจนถึง7 วันหลังเริ่มการรักษา: ใช้ครั้งละ "
        : locale === "en" ? "From " + secondStart + " days after treatment start until " +
          (secondStart + 7) + " days after treatment start: Take "
          : "ตั้งแต่" + secondStart + " วันหลังเริ่มการรักษาจนถึง" +
            (secondStart + 7) + " วันหลังเริ่มการรักษา: ใช้ครั้งละ ";
      const suffix = locale === "en" ? (phase === 0 ? " tablet" : " tablets") + " at 8:00 am." : " เม็ด เวลา 08:00.";
      const injectedHeading = prefix.replace(": ", locale === "en" ? "; Take 3 tablets: " : "; ใช้ครั้งละ 3 เม็ด: ");
      expect(matcher.test(injectedHeading + String(phase + 1) + suffix)).toBe(false);
      const conflicting = locale === "en" ? "3 tablets and " : "3 เม็ด และ ";
      expect(matcher.test(prefix + conflicting + String(phase + 1) + suffix)).toBe(false);
      const appended = locale === "en" ? " Take 3 tablets at 8:00 am." : " ใช้ครั้งละ 3 เม็ด เวลา 08:00.";
      expect(matcher.test(prefix + String(phase + 1) + suffix + appended)).toBe(false);
      for (const quantity of ["1.2", "2.1", "12", "1", "2"]) {
        const matches = matcher.test(prefix + quantity + suffix);
        expect(matches, locale + " phase " + phase + " quantity " + quantity).toBe(quantity === String(phase + 1));
      }
    }
  });
});


describe("source-relative onset survives edits to an earlier phase", () => {
  const orderedAt = "2026-11-02T00:00:00+07:00";
  it.each([
    {
      input: "Take 1 tablet at 08:00 and 20:00 daily. From week 2 add half a tablet at 14:00 daily.",
      weekTwoClocks: ["08:00", "14:00", "20:00"],
      secondDoses: [[1, ["08:00:00", "20:00:00"]], [0.5, ["14:00:00"]]],
      editedTotal: 27.5
    },
    {
      input: "Take 1 tablet at 08:00 and 20:00 daily; from week 2 increase only the 20:00 dose to 2 tablets daily.",
      weekTwoClocks: ["08:00", "20:00"],
      secondDoses: [[1, ["08:00:00"]], [2, ["20:00:00"]]],
      editedTotal: 31
    }
  ])("does not advance an explicitly week-two operation when the prior phase is edited: $input", spec => {
    const parsed = parseSig(spec.input);
    expect(parsed.fhirNext.step).toHaveLength(2);
    // This is a SOURCE-SPECIFIED onset independent of the first-phase duration.
    // Its explicit R6 meaning must survive a later clinician edit to that phase.
    expect(parsed.fhirNext.step[1]?.start?.offsetDuration?.value).toBe(7);
    const edited = cloneStructuredValue(parsed.fhirNext);
    // Week two is the next step's own onset. Add a shorter limit to the
    // earlier row without moving that independently authored start.
    const first = edited.step[0]?.component[0]?.timing?.repeat;
    expect(first?.boundsDuration).toBeUndefined();
    if (!first) throw new Error("Missing first administration timing");
    first.boundsDuration = { value: 5, unit: "d", code: "d", system: "http://unitsofmeasure.org" };
    expect(edited.step[1]?.start?.offsetDuration).toMatchObject({ value: 7, code: "d" });
    for (const dosage of [edited, toFhirR5Dosages(edited)]) {
      const on = (date: string) => nextDueDoses(dosage, {
        orderedAt, from: date + "T00:00:00+07:00",
        timeZone: "Asia/Bangkok", limit: 12
      }).filter(value => value.startsWith(date)).map(value => value.slice(11, 16));
      expect(on("2026-11-07")).toEqual([]);
      expect(on("2026-11-08")).toEqual([]);
      expect(on("2026-11-09")).toEqual(spec.weekTwoClocks);
      const next = importCanonicalCourse(dosage).stages[1];
      expect(next.administrations.map(a => [
        a.amounts?.[0]?.quantity?.value, a.schedule?.recurrence?.clocks
      ])).toEqual(spec.secondDoses);
      expect(calculateTotalUnits({ dosage, orderedAt, from: orderedAt,
        timeZone: "Asia/Bangkok", durationValue: 14, durationUnit: "d"
      }).totalUnits).toBe(spec.editedTotal);
    }
    expect(parsed.fhirNext.renderedInstruction).toBe(spec.input);
  });
});

describe("round38 implicit successor with calendar end", () => {
  const relative = (value: number, code: string) => ({
    contextCode: { coding: [{ system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" }] },
    offsetDuration: { value, unit: code, code, system: "http://unitsofmeasure.org" }
  });
  it.each([false, true])("shows the predecessor dependency unless an exact start is known (%s)", exactPredecessor => {
    const first = { component: [{ doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: "d",
        boundsDuration: { value: 7, unit: "d", code: "d" } } } }],
      ...(exactPredecessor ? { end: relative(7, "d") } : {}) };
    const second = { end: relative(1, "mo"), component: [{
      doseAndRate: [{ doseQuantity: { value: 2, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: "d" } }
    }] };
    const course = { step: [first, second] };
    for (const input of [course, JSON.parse(JSON.stringify(toFhirR5Dosages(course)))]) {
      const english = formatSig(input, "long");
      const thai = formatSig(input, "long", { locale: "th" });
      const englishStart = exactPredecessor ? "From 7 days after treatment start" : "After the previous phase";
      const thaiStart = exactPredecessor ? "ตั้งแต่7 วันหลังเริ่มการรักษา" : "หลังขั้นตอนก่อนหน้า";
      expect(english.indexOf(englishStart)).toBeGreaterThanOrEqual(0);
      expect(thai.indexOf(thaiStart)).toBeGreaterThanOrEqual(0);
      expect(english.slice(0, english.indexOf(englishStart)).trim()).toBe(exactPredecessor
        ? "From treatment start until 7 days after treatment start: Use 1 tablet once daily for 7 days."
        : "treatment start: Use 1 tablet once daily for 7 days.");
      expect(thai.slice(0, thai.indexOf(thaiStart)).trim()).toBe(exactPredecessor
        ? "ตั้งแต่เริ่มการรักษาจนถึง7 วันหลังเริ่มการรักษา: ใช้ครั้งละ 1 เม็ด วันละครั้ง เป็นเวลา 7 วัน."
        : "เริ่มการรักษา: ใช้ครั้งละ 1 เม็ด วันละครั้ง เป็นเวลา 7 วัน.");
      const englishSuccessor = english.slice(english.indexOf(englishStart)).trim();
      const thaiSuccessor = thai.slice(thai.indexOf(thaiStart)).trim();
      expect(englishSuccessor).toMatch(exactPredecessor
        ? /^From 7 days after treatment start until 1 month after treatment start: (?:Take|Use) 2 tablets once daily\.$/u
        : /^After the previous phase; Until 1 month after treatment start: (?:Take|Use) 2 tablets once daily\.$/u);
      expect(thaiSuccessor).toMatch(exactPredecessor
        ? /^ตั้งแต่7 วันหลังเริ่มการรักษาจนถึง1 เดือนหลังเริ่มการรักษา: ใช้ครั้งละ 2 เม็ด วันละครั้ง\.$/u
        : /^หลังขั้นตอนก่อนหน้า; จนถึง1 เดือนหลังเริ่มการรักษา: ใช้ครั้งละ 2 เม็ด วันละครั้ง\.$/u);
      if (exactPredecessor) expect(english).not.toContain("After the previous phase");
    }
  });


});
