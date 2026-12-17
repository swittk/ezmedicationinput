import { courseFromAdministrations as buildReviewCourse } from "../src/canonical/compile";
import { suppliedClockWindows } from "../src/instruction-action-parser";
import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceRelation, FhirPeriodUnit, compareDosages, combineMultilingualDosages,
  parseSig, importCanonicalCourse, toFhirR5Dosages, toDosageDetails, formatSig,
  nextDueDoses, calculateTotalUnits, type FhirDosage,
  EventTiming, FhirDayOfWeek, projectCanonicalCourse
} from "../src";

const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const forms = ["native", "r5", "r6"] as const;
const independentInput = (row: FhirDosage, form: typeof forms[number]) =>
  form === "native" ? importCanonicalCourse(row) : form === "r6" ? fresh(toDosageDetails([row])) : fresh(row);
const parsedViews = (source: string) => {
  const parsed = parseSig(source);
  return [parsed.meta.canonical.course!, fresh(toFhirR5Dosages(parsed.fhir, parsed.course)), fresh(parsed.fhirNext)];
};
const query = {
  from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
  frequencyDefaults: { byFrequency: { "freq:2/d": ["08:00", "20:00"] } }
};

describe("FULL621954 root independent clinical ownership", () => {
  for (const located of [true, false]) it.each(forms)(
    "retains the registered wound qualifier against code-only PRN in %s: located=" + located,
    form => {
      const code = located ? "418363000:363698007=82169009" : "418363000";
      const suffix = located ? " at left knee" : "";
      const reason = (text?: string): FhirDosage => ({
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
        asNeeded: true, asNeededFor: [{ ...(text ? { text } : {}),
          coding: [{ system: "http://snomed.info/sct", code }] }]
      });
      const qualified = independentInput(reason("wound itching" + suffix), form);
      const plain = independentInput(reason("itching" + suffix), form);
      const alias = independentInput(reason("itch" + suffix), form);
      const codeOnly = independentInput(reason(), form);
      const saved = structuredClone([qualified, plain, alias, codeOnly]);
      expect(compareDosages(qualified, codeOnly).status).toBe("different");
      expect(compareDosages(codeOnly, qualified).status).toBe("different");
      expect(combineMultilingualDosages({ en: qualified, th: codeOnly }).ok).toBe(false);
      expect(compareDosages(plain, codeOnly).status).toBe("equivalent");
      expect(compareDosages(alias, plain).status).toBe("equivalent");
      expect(formatSig(qualified, "long", { locale: "en" }).toLowerCase()).toContain("wound itching" + suffix);
      expect([qualified, plain, alias, codeOnly]).toStrictEqual(saved);
    }
  );

  it.each([", then please call your doctor if bleeding continues.", ", then please call your doctor."])(
    "keeps the measured rinse indication before %s", tail => {
      const source = "Rinse 10 mL twice daily for 30 seconds when pain starts" + tail;
      for (const input of parsedViews(source)) {
        const saved = structuredClone(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        const member = members[0], graph = member.syntax!.instructionGraph!;
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        expect(member.asNeeded).toBe(true);
        expect(member.predicate).toBeUndefined();
        expect(member.syntax?.prn?.reason).toMatchObject({ triggerPhase: "onset", coding: { code: "22253000" } });
        expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" }
        }));
        expect(graph.relations?.some(relation => relation.kind === AdviceRelation.When)).toBe(false);
        const call = graph.actions.findIndex(action => action.predicate.lemma === "call");
        expect(call).toBeGreaterThanOrEqual(0);
        if (tail.includes("if")) expect(graph.relations).toContainEqual(expect.objectContaining({
          kind: AdviceRelation.If, toActionIndex: call, condition: expect.objectContaining({ text: "bleeding continues" })
        }));
        expect(nextDueDoses(input, query)).toEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
          "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 40, unit: "mL", quantityKind: "maximum" });
        const en = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
        const th = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
        expect(en).toMatch(/rinse[^.;]*at onset of pain/iu);
        expect(th).toMatch(/ล้าง[^.;]*เมื่อเริ่ม(?:มี)?(?:อาการ)?ปวด/u);
        expect(en.split(/then call/iu)[0]).toMatch(/rinse[^.;]*(?<![\d.])30 seconds/iu);
        expect(th.split("จากนั้นโทร")[0]).toMatch(/ล้าง[^.;]*(?<![\d.])30 วินาที/u);
        expect(th).toMatch(/เมื่อเริ่ม(?:มี)?(?:อาการ)?ปวด/u);
        if (tail.includes("if")) {
          expect(en.split(/then call/iu)[0]).not.toMatch(/\bbleeding\b/iu);
          expect(en).toMatch(/[.;]\s*then call your doctor if bleeding continues[.]?$/iu);
          expect(th).toMatch(/จากนั้นโทรติดต่อแพทย์ของคุณถ้าbleeding continues[.]?$/u);
        } else {
          expect(en).toMatch(/[.;]\s*then call your doctor[.]?$/iu);
          expect(th).toMatch(/จากนั้นโทรติดต่อแพทย์ของคุณ[.]?$/u);
          for (const text of [en, th]) expect(text).not.toMatch(/bleeding|เลือด/iu);
        }
        expect(course.instruction).toBe(source);
        expect(input).toStrictEqual(saved);
      }
    }
  );

  it.each([
    "Sprinkle the granules in applesauce with 5 mL of water",
    "Sprinkle the granules with 5 mL of water",
    "Sprinkle the granules before breakfast in applesauce with 5 mL of water",
    "Sprinkle the granules with breakfast, in applesauce with 5 mL of water"
  ])("keeps the accompaniment amount with water in %s", source => {
    for (const input of parsedViews(source)) {
      const saved = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], action = member.syntax!.instructionGraph!.actions[0];
      expect(member.amounts).toBeUndefined();
      expect(action.predicate.lemma).toBe("sprinkle");
      expect(action.args.some(argument => argument.role === AdviceArgumentRole.Amount)).toBe(false);
      const water = action.args.find(argument => argument.role === AdviceArgumentRole.Material &&
        argument.relation === AdviceRelation.With);
      expect(water?.text).toBe("5 mL of water");
      if (source.includes("applesauce")) {
        const applesauce = action.args.find(argument => argument.role === AdviceArgumentRole.Material &&
          argument.relation === AdviceRelation.In);
        expect(applesauce?.text).toBe("applesauce");
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toMatch(/\bin applesauce\b/iu);
      }
      const text = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(text).toMatch(/with\s+5\s*mL\s+(?:of\s+)?water/iu);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .not.toMatch(/granules\s+5\s*mL/iu);
      const breakfast = action.args.filter(argument =>
        argument.role === AdviceArgumentRole.Time && argument.normalized === "CM");
      if (source.indexOf("before breakfast") >= 0) {
        expect(breakfast).toHaveLength(1);
        expect(breakfast[0].relation).toBe(AdviceRelation.Before);
        expect(text).toMatch(/\bbefore\s+breakfast\b/iu);
      } else if (source.indexOf("with breakfast") >= 0) {
        expect(breakfast).toHaveLength(1);
        expect(breakfast[0].relation).toBe(AdviceRelation.With);
        expect(text).toMatch(/\bwith\s+breakfast\b/iu);
      } else {
        expect(breakfast).toEqual([]);
        expect(text).not.toMatch(/\bbreakfast\b/iu);
      }
      expect(course.instruction).toBe(source);
      expect(input).toStrictEqual(saved);
    }
  });
});

import { areDosagesEquivalent } from "../src";

describe("FULL622223 root condition and complete symptom ownership", () => {
  it.each([", then call your doctor", ", call your doctor"])(
    "keeps the sore-throat antecedent with Call after %s", tail => {
      const source = "Rinse 10 mL twice daily for 30 seconds if sore throat" + tail;
      for (const input of parsedViews(source)) {
        const saved = structuredClone(input), course = importCanonicalCourse(input);
        const members = course.stages.flatMap(stage => stage.administrations);
        expect(members).toHaveLength(1);
        const member = members[0], graph = member.syntax!.instructionGraph!;
        expect(member.amounts?.[0].quantity).toMatchObject({ value: 10, unit: "mL" });
        expect(member.schedule?.recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
        expect(member.asNeeded).not.toBe(true);
        expect(member.predicate).toBeUndefined();
        expect(graph.actions[0].args).toContainEqual(expect.objectContaining({
          role: AdviceArgumentRole.Duration, quantity: { value: 30, unit: "s" }
        }));
        const call = graph.actions.findIndex(action => action.predicate.lemma === "call");
        expect(call).toBeGreaterThanOrEqual(0);
        expect(graph.relations).toContainEqual(expect.objectContaining({
          kind: AdviceRelation.If, toActionIndex: call,
          condition: expect.objectContaining({ text: "sore throat" })
        }));
        expect(nextDueDoses(input, query)).toEqual([
          "2027-01-01T08:00:00+00:00", "2027-01-01T20:00:00+00:00",
          "2027-01-02T08:00:00+00:00", "2027-01-02T20:00:00+00:00"
        ]);
        expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 2, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 40, unit: "mL" });
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
          .toMatch(/if sore throat,?\s+(?:then,?\s+)?call your doctor/iu);
        expect(course.instruction).toBe(source);
        expect(input).toStrictEqual(saved);
      }
    }
  );

  it.each(forms)("compares registered wound-itch aliases by their complete meaning in %s", form => {
    const reason = (text?: string): FhirDosage => ({
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { repeat: { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day } },
      asNeeded: true, asNeededFor: [{ ...(text ? { text } : {}),
        coding: [{ system: "http://snomed.info/sct", code: "418363000" }] }]
    });
    const left = independentInput(reason("wound itch"), form);
    const right = independentInput(reason("itching of wound"), form);
    const plain = independentInput(reason(), form);
    const saved = structuredClone([left, right, plain]);
    expect(compareDosages(left, right).status).toBe("equivalent");
    expect(compareDosages(right, left).status).toBe("equivalent");
    expect(areDosagesEquivalent(left, right)).toBe(true);
    expect(compareDosages(left, plain).status).toBe("different");
    expect(compareDosages(right, plain).status).toBe("different");
    expect([left, right, plain]).toStrictEqual(saved);
  });
});

// Retain the complete later Root review group beside the existing Root ownership controls.
import * as Q901 from "../src/index";
import type { CanonicalCourse, FhirR6DosageInstruction } from "../src/index";

{

type Q901Fixture = {
  id: string; finding: string; family: "weekday" | "clinical" | "clock"; source: string;
  qualified?: boolean; metadataOnly?: boolean; physical?: boolean; warning?: string;
  native?: CanonicalCourse; row?: FhirDosage; expectedClocks?: string[];
  amount?: number; unit?: string; blockedDue?: string[]; blockedTotal?: number;
};
const packet = {
  "baseHead": "1045e0acf6c3414da8acab34f585abc11d190d3d",
  "fixtures": [
    {
      "id": "negated-take-qualified",
      "finding": "I05",
      "family": "weekday",
      "source": "Do not take on Mondays or on the day of your blood test",
      "qualified": true,
      "metadataOnly": false,
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "schedule": {
                  "recurrence": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "clocks": [
                      "08:00:00"
                    ]
                  }
                },
                "syntax": {
                  "kind": "administration",
                  "rawText": "Do not take on Mondays or on the day of your blood test",
                  "raw": {
                    "text": "Do not take on Mondays or on the day of your blood test",
                    "start": 0,
                    "end": 55
                  },
                  "leftovers": [],
                  "evidence": [],
                  "confidence": 1,
                  "instructionGraph": {
                    "sourceText": "Do not take on Mondays or on the day of your blood test",
                    "sourceLocale": "en",
                    "actions": [
                      {
                        "force": "instruction",
                        "predicate": {
                          "lemma": "take",
                          "display": "Take",
                          "semanticClass": "administration"
                        },
                        "sourceText": "Do not take on Mondays or on the day of your blood test",
                        "span": {
                          "start": 0,
                          "end": 55
                        },
                        "args": [
                          {
                            "role": "time",
                            "text": "Mondays",
                            "normalized": "mon",
                            "relation": "on",
                            "span": {
                              "start": 15,
                              "end": 22
                            }
                          }
                        ],
                        "polarity": "negate"
                      }
                    ]
                  }
                },
                "excludedWeekdays": [
                  "mon"
                ]
              }
            ]
          }
        ]
      },
      "row": {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "extension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
            "extension": [
              {
                "url": "sourceText",
                "valueString": "Do not take on Mondays or on the day of your blood test"
              },
              {
                "url": "sourceLocale",
                "valueCode": "en"
              },
              {
                "url": "action",
                "extension": [
                  {
                    "url": "force",
                    "valueCode": "instruction"
                  },
                  {
                    "url": "polarity",
                    "valueCode": "negate"
                  },
                  {
                    "url": "predicateLemma",
                    "valueString": "take"
                  },
                  {
                    "url": "predicateDisplay",
                    "valueString": "Take"
                  },
                  {
                    "url": "semanticClass",
                    "valueString": "administration"
                  },
                  {
                    "url": "spanStart",
                    "valueInteger": 0
                  },
                  {
                    "url": "spanEnd",
                    "valueInteger": 55
                  },
                  {
                    "url": "sourceText",
                    "valueString": "Do not take on Mondays or on the day of your blood test"
                  },
                  {
                    "url": "argument",
                    "extension": [
                      {
                        "url": "role",
                        "valueCode": "time"
                      },
                      {
                        "url": "text",
                        "valueString": "Mondays"
                      },
                      {
                        "url": "normalized",
                        "valueString": "mon"
                      },
                      {
                        "url": "relation",
                        "valueCode": "on"
                      },
                      {
                        "url": "spanStart",
                        "valueInteger": 15
                      },
                      {
                        "url": "spanEnd",
                        "valueInteger": 22
                      }
                    ]
                  }
                ]
              }
            ]
          },
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
            "extension": [
              {
                "url": "day",
                "valueCode": "mon"
              }
            ]
          }
        ]
      }
    },
    {
      "id": "negated-take-plain",
      "finding": "I05",
      "family": "weekday",
      "source": "Do not take on Mondays",
      "qualified": false,
      "metadataOnly": false,
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "schedule": {
                  "recurrence": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "clocks": [
                      "08:00:00"
                    ]
                  }
                },
                "syntax": {
                  "kind": "administration",
                  "rawText": "Do not take on Mondays",
                  "raw": {
                    "text": "Do not take on Mondays",
                    "start": 0,
                    "end": 22
                  },
                  "leftovers": [],
                  "evidence": [],
                  "confidence": 1,
                  "instructionGraph": {
                    "sourceText": "Do not take on Mondays",
                    "sourceLocale": "en",
                    "actions": [
                      {
                        "force": "instruction",
                        "predicate": {
                          "lemma": "take",
                          "display": "Take",
                          "semanticClass": "administration"
                        },
                        "sourceText": "Do not take on Mondays",
                        "span": {
                          "start": 0,
                          "end": 22
                        },
                        "args": [
                          {
                            "role": "time",
                            "text": "Mondays",
                            "normalized": "mon",
                            "relation": "on",
                            "span": {
                              "start": 15,
                              "end": 22
                            }
                          }
                        ],
                        "polarity": "negate"
                      }
                    ]
                  }
                },
                "excludedWeekdays": [
                  "mon"
                ]
              }
            ]
          }
        ]
      },
      "row": {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "extension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
            "extension": [
              {
                "url": "sourceText",
                "valueString": "Do not take on Mondays"
              },
              {
                "url": "sourceLocale",
                "valueCode": "en"
              },
              {
                "url": "action",
                "extension": [
                  {
                    "url": "force",
                    "valueCode": "instruction"
                  },
                  {
                    "url": "polarity",
                    "valueCode": "negate"
                  },
                  {
                    "url": "predicateLemma",
                    "valueString": "take"
                  },
                  {
                    "url": "predicateDisplay",
                    "valueString": "Take"
                  },
                  {
                    "url": "semanticClass",
                    "valueString": "administration"
                  },
                  {
                    "url": "spanStart",
                    "valueInteger": 0
                  },
                  {
                    "url": "spanEnd",
                    "valueInteger": 22
                  },
                  {
                    "url": "sourceText",
                    "valueString": "Do not take on Mondays"
                  },
                  {
                    "url": "argument",
                    "extension": [
                      {
                        "url": "role",
                        "valueCode": "time"
                      },
                      {
                        "url": "text",
                        "valueString": "Mondays"
                      },
                      {
                        "url": "normalized",
                        "valueString": "mon"
                      },
                      {
                        "url": "relation",
                        "valueCode": "on"
                      },
                      {
                        "url": "spanStart",
                        "valueInteger": 15
                      },
                      {
                        "url": "spanEnd",
                        "valueInteger": 22
                      }
                    ]
                  }
                ]
              }
            ]
          },
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
            "extension": [
              {
                "url": "day",
                "valueCode": "mon"
              }
            ]
          }
        ]
      }
    },
    {
      "id": "skip-plain-exclusion",
      "finding": "B16",
      "family": "weekday",
      "source": "Skip on Mondays",
      "qualified": false,
      "metadataOnly": false,
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "schedule": {
                  "recurrence": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "clocks": [
                      "08:00:00"
                    ]
                  }
                },
                "syntax": {
                  "kind": "administration",
                  "rawText": "Skip on Mondays",
                  "raw": {
                    "text": "Skip on Mondays",
                    "start": 0,
                    "end": 15
                  },
                  "leftovers": [],
                  "evidence": [],
                  "confidence": 1,
                  "instructionGraph": {
                    "sourceText": "Skip on Mondays",
                    "sourceLocale": "en",
                    "actions": [
                      {
                        "force": "instruction",
                        "predicate": {
                          "lemma": "skip",
                          "display": "Skip",
                          "semanticClass": "withhold-administration"
                        },
                        "sourceText": "Skip on Mondays",
                        "span": {
                          "start": 0,
                          "end": 15
                        },
                        "args": [
                          {
                            "role": "time",
                            "text": "Mondays",
                            "normalized": "mon",
                            "relation": "on",
                            "span": {
                              "start": 8,
                              "end": 15
                            }
                          }
                        ]
                      }
                    ]
                  }
                },
                "excludedWeekdays": [
                  "mon"
                ]
              }
            ]
          }
        ]
      },
      "row": {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "extension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
            "extension": [
              {
                "url": "sourceText",
                "valueString": "Skip on Mondays"
              },
              {
                "url": "sourceLocale",
                "valueCode": "en"
              },
              {
                "url": "action",
                "extension": [
                  {
                    "url": "force",
                    "valueCode": "instruction"
                  },
                  {
                    "url": "predicateLemma",
                    "valueString": "skip"
                  },
                  {
                    "url": "predicateDisplay",
                    "valueString": "Skip"
                  },
                  {
                    "url": "semanticClass",
                    "valueString": "withhold-administration"
                  },
                  {
                    "url": "spanStart",
                    "valueInteger": 0
                  },
                  {
                    "url": "spanEnd",
                    "valueInteger": 15
                  },
                  {
                    "url": "sourceText",
                    "valueString": "Skip on Mondays"
                  },
                  {
                    "url": "argument",
                    "extension": [
                      {
                        "url": "role",
                        "valueCode": "time"
                      },
                      {
                        "url": "text",
                        "valueString": "Mondays"
                      },
                      {
                        "url": "normalized",
                        "valueString": "mon"
                      },
                      {
                        "url": "relation",
                        "valueCode": "on"
                      },
                      {
                        "url": "spanStart",
                        "valueInteger": 8
                      },
                      {
                        "url": "spanEnd",
                        "valueInteger": 15
                      }
                    ]
                  }
                ]
              }
            ]
          },
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
            "extension": [
              {
                "url": "day",
                "valueCode": "mon"
              }
            ]
          }
        ]
      }
    },
    {
      "id": "skip-metadata-exclusion",
      "finding": "B16",
      "family": "weekday",
      "source": "Skip on Mondays",
      "qualified": false,
      "metadataOnly": true,
      "native": {
        "kind": "course",
        "stages": [
          {
            "administrations": [
              {
                "kind": "administration",
                "amounts": [
                  {
                    "quantity": {
                      "value": 1,
                      "unit": "tab"
                    }
                  }
                ],
                "schedule": {
                  "recurrence": {
                    "frequency": 1,
                    "period": 1,
                    "periodUnit": "d",
                    "clocks": [
                      "08:00:00"
                    ]
                  }
                },
                "syntax": {
                  "kind": "administration",
                  "rawText": "",
                  "raw": {
                    "text": "",
                    "start": 0,
                    "end": 0
                  },
                  "leftovers": [],
                  "evidence": [],
                  "confidence": 1,
                  "instructionGraph": {
                    "sourceText": "",
                    "sourceLocale": "en",
                    "actions": [
                      {
                        "force": "instruction",
                        "predicate": {
                          "lemma": "skip",
                          "display": "Skip",
                          "semanticClass": "withhold-administration"
                        },
                        "sourceText": "",
                        "span": {
                          "start": 0,
                          "end": 15
                        },
                        "args": [
                          {
                            "role": "time",
                            "text": "Mondays",
                            "normalized": "mon",
                            "relation": "on",
                            "span": {
                              "start": 8,
                              "end": 15
                            }
                          }
                        ],
                        "sourceExtensions": [
                          {
                            "url": "sourceText",
                            "_valueString": {
                              "id": "withholding-source-value",
                              "extension": [
                                {
                                  "url": "urn:clinic:source-note",
                                  "valueString": "retain source metadata"
                                }
                              ]
                            }
                          }
                        ]
                      }
                    ]
                  }
                },
                "excludedWeekdays": [
                  "mon"
                ]
              }
            ]
          }
        ]
      },
      "row": {
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "extension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
            "extension": [
              {
                "url": "sourceLocale",
                "valueCode": "en"
              },
              {
                "url": "action",
                "extension": [
                  {
                    "url": "force",
                    "valueCode": "instruction"
                  },
                  {
                    "url": "predicateLemma",
                    "valueString": "skip"
                  },
                  {
                    "url": "predicateDisplay",
                    "valueString": "Skip"
                  },
                  {
                    "url": "semanticClass",
                    "valueString": "withhold-administration"
                  },
                  {
                    "url": "spanStart",
                    "valueInteger": 0
                  },
                  {
                    "url": "spanEnd",
                    "valueInteger": 15
                  },
                  {
                    "url": "sourceText",
                    "_valueString": {
                      "id": "withholding-source-value",
                      "extension": [
                        {
                          "url": "urn:clinic:source-note",
                          "valueString": "retain source metadata"
                        }
                      ]
                    }
                  },
                  {
                    "url": "argument",
                    "extension": [
                      {
                        "url": "role",
                        "valueCode": "time"
                      },
                      {
                        "url": "text",
                        "valueString": "Mondays"
                      },
                      {
                        "url": "normalized",
                        "valueString": "mon"
                      },
                      {
                        "url": "relation",
                        "valueCode": "on"
                      },
                      {
                        "url": "spanStart",
                        "valueInteger": 8
                      },
                      {
                        "url": "spanEnd",
                        "valueInteger": 15
                      }
                    ]
                  }
                ]
              }
            ]
          },
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-excluded-weekdays",
            "extension": [
              {
                "url": "day",
                "valueCode": "mon"
              }
            ]
          }
        ]
      }
    },
    {
      "id": "gargle-with-swallow",
      "finding": "B20",
      "family": "clinical",
      "source": "Do not swallow if your throat is numb",
      "warning": "swallow",
      "row": {
        "method": {
          "coding": [
            {
              "system": "http://snomed.info/sct",
              "code": "782168006",
              "display": "gargle"
            }
          ],
          "text": "gargle"
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 10,
              "unit": "mL"
            }
          }
        ],
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00"
            ]
          }
        },
        "extension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
            "extension": [
              {
                "url": "sourceText",
                "valueString": "Do not swallow if your throat is numb"
              },
              {
                "url": "sourceLocale",
                "valueCode": "en"
              },
              {
                "url": "action",
                "extension": [
                  {
                    "url": "force",
                    "valueCode": "warning"
                  },
                  {
                    "url": "polarity",
                    "valueCode": "negate"
                  },
                  {
                    "url": "predicateLemma",
                    "valueString": "swallow"
                  },
                  {
                    "url": "predicateDisplay",
                    "valueString": "Swallow"
                  },
                  {
                    "url": "semanticClass",
                    "valueString": "ingest"
                  },
                  {
                    "url": "sourceText",
                    "valueString": "Do not swallow"
                  },
                  {
                    "url": "spanStart",
                    "valueInteger": 0
                  },
                  {
                    "url": "spanEnd",
                    "valueInteger": 14
                  }
                ]
              },
              {
                "url": "graphRelation",
                "extension": [
                  {
                    "url": "kind",
                    "valueCode": "if"
                  },
                  {
                    "url": "toActionIndex",
                    "valueInteger": 0
                  },
                  {
                    "url": "text",
                    "valueString": "if your throat is numb"
                  },
                  {
                    "url": "spanStart",
                    "valueInteger": 15
                  },
                  {
                    "url": "spanEnd",
                    "valueInteger": 37
                  },
                  {
                    "url": "condition",
                    "extension": [
                      {
                        "url": "role",
                        "valueCode": "condition"
                      },
                      {
                        "url": "text",
                        "valueString": "your throat is numb"
                      },
                      {
                        "url": "normalized",
                        "valueString": "your throat is numb"
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-conditional-dose",
            "extension": [
              {
                "url": "predicate",
                "extension": [
                  {
                    "url": "kind",
                    "valueCode": "not"
                  },
                  {
                    "url": "condition",
                    "extension": [
                      {
                        "url": "kind",
                        "valueCode": "state"
                      },
                      {
                        "url": "name",
                        "valueString": "your throat is numb"
                      },
                      {
                        "url": "text",
                        "valueString": "your throat is numb"
                      },
                      {
                        "url": "expected",
                        "valueBoolean": true
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      }
    },
    {
      "id": "gargle-with-hold",
      "finding": "B23",
      "family": "clinical",
      "source": "Hold if your throat is numb",
      "warning": "hold",
      "row": {
        "method": {
          "coding": [
            {
              "system": "http://snomed.info/sct",
              "code": "782168006",
              "display": "gargle"
            }
          ],
          "text": "gargle"
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 10,
              "unit": "mL"
            }
          }
        ],
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00"
            ]
          }
        },
        "extension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
            "extension": [
              {
                "url": "sourceText",
                "valueString": "Hold if your throat is numb"
              },
              {
                "url": "sourceLocale",
                "valueCode": "en"
              },
              {
                "url": "action",
                "extension": [
                  {
                    "url": "force",
                    "valueCode": "warning"
                  },
                  {
                    "url": "predicateLemma",
                    "valueString": "hold"
                  },
                  {
                    "url": "predicateDisplay",
                    "valueString": "Hold"
                  },
                  {
                    "url": "semanticClass",
                    "valueString": "withhold-administration"
                  },
                  {
                    "url": "sourceText",
                    "valueString": "Hold"
                  },
                  {
                    "url": "spanStart",
                    "valueInteger": 0
                  },
                  {
                    "url": "spanEnd",
                    "valueInteger": 4
                  }
                ]
              },
              {
                "url": "graphRelation",
                "extension": [
                  {
                    "url": "kind",
                    "valueCode": "if"
                  },
                  {
                    "url": "toActionIndex",
                    "valueInteger": 0
                  },
                  {
                    "url": "text",
                    "valueString": "if your throat is numb"
                  },
                  {
                    "url": "spanStart",
                    "valueInteger": 5
                  },
                  {
                    "url": "spanEnd",
                    "valueInteger": 27
                  },
                  {
                    "url": "condition",
                    "extension": [
                      {
                        "url": "role",
                        "valueCode": "condition"
                      },
                      {
                        "url": "text",
                        "valueString": "your throat is numb"
                      },
                      {
                        "url": "normalized",
                        "valueString": "your throat is numb"
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-conditional-dose",
            "extension": [
              {
                "url": "predicate",
                "extension": [
                  {
                    "url": "kind",
                    "valueCode": "not"
                  },
                  {
                    "url": "condition",
                    "extension": [
                      {
                        "url": "kind",
                        "valueCode": "state"
                      },
                      {
                        "url": "name",
                        "valueString": "your throat is numb"
                      },
                      {
                        "url": "text",
                        "valueString": "your throat is numb"
                      },
                      {
                        "url": "expected",
                        "valueBoolean": true
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      }
    },
    {
      "id": "clock-thai-suffix",
      "finding": "O01",
      "family": "clock",
      "source": "Take 1 tablet daily at 18:00 and 20:00. If dizzy, hold the 20 นาฬิกา dose.",
      "physical": false,
      "expectedClocks": [
        "20:00:00"
      ],
      "amount": 1,
      "unit": "tab",
      "blockedDue": [
        "2026-11-22T18:00:00+00:00",
        "2026-11-23T18:00:00+00:00"
      ],
      "blockedTotal": 1
    },
    {
      "id": "clock-colon-control",
      "finding": "O01",
      "family": "clock",
      "source": "Take 1 tablet daily at 18:00 and 20:00. If dizzy, hold the 20:00 dose.",
      "physical": false,
      "expectedClocks": [
        "20:00:00"
      ],
      "amount": 1,
      "unit": "tab",
      "blockedDue": [
        "2026-11-22T18:00:00+00:00",
        "2026-11-23T18:00:00+00:00"
      ],
      "blockedTotal": 1
    },
    {
      "id": "clock-meridiem-control",
      "finding": "O01",
      "family": "clock",
      "source": "Take 1 tablet daily at 18:00 and 20:00. If dizzy, hold the 8 PM dose.",
      "physical": false,
      "expectedClocks": [
        "20:00:00"
      ],
      "amount": 1,
      "unit": "tab",
      "blockedDue": [
        "2026-11-22T18:00:00+00:00",
        "2026-11-23T18:00:00+00:00"
      ],
      "blockedTotal": 1
    },
    {
      "id": "physical-quantity-control",
      "finding": "O01",
      "family": "clock",
      "source": "Take 20 mg daily at 18:00 and 20:00. If dizzy, hold the 20 mg dose.",
      "physical": true,
      "expectedClocks": [
        "18:00:00",
        "20:00:00"
      ],
      "amount": 20,
      "unit": "mg",
      "blockedDue": [],
      "blockedTotal": 0
    }
  ],
  "queries": {
    "weekday": {
      "orderedAt": "2027-01-03T00:00:00Z",
      "from": "2027-01-03T00:00:00Z",
      "timeZone": "UTC",
      "limit": 2
    },
    "clinical": {
      "orderedAt": "2027-01-01T00:00:00Z",
      "from": "2027-01-01T00:00:00Z",
      "timeZone": "UTC",
      "limit": 2
    },
    "clock": {
      "orderedAt": "2026-11-22T00:00:00Z",
      "from": "2026-11-22T00:00:00Z",
      "timeZone": "UTC",
      "limit": 2
    }
  }
} as unknown as { fixtures: Q901Fixture[]; queries: Record<Q901Fixture["family"],
  { orderedAt: string; from: string; timeZone: string; limit: number }> };
const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

describe("FULL622901 root complete withholding and suffix-clock siblings", () => {
  it.each(packet.fixtures)("$finding preserves complete $id wording and selectors", fixture => {
    const original = structuredClone(fixture);
    let parsed: ReturnType<typeof Q901.parseSig> | undefined;
    let inputs: (CanonicalCourse | FhirDosage[] | FhirR6DosageInstruction)[];
    if (fixture.family === "weekday") {
      inputs = [structuredClone(fixture.native!), fresh([fixture.row!]),
        fresh({ step: [{ component: [fixture.row!] }] }) as FhirR6DosageInstruction];
    } else if (fixture.family === "clinical") {
      const native = Q901.importCanonicalCourse(fresh([fixture.row!]));
      const projection = Q901.projectCanonicalCourse(native);
      inputs = [native, fresh([fixture.row!]), fresh(Q901.toFhirR5Dosages(projection.fhirNext)), fresh(projection.fhirNext)];
    } else {
      parsed = Q901.parseSig(fixture.source);
      inputs = [parsed.meta.canonical.course!, fresh(parsed.fhir), fresh(parsed.fhirNext)];
    }
    const parsedBefore = parsed && structuredClone(parsed);
    for (const [index, input] of inputs.entries()) {
      const before = structuredClone(input), course = Q901.importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      const en = Q901.formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      const th = Q901.formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      const query = packet.queries[fixture.family];
      if (fixture.family === "weekday") {
        if (fixture.metadataOnly) {
          const expected = { url: "sourceText", _valueString: { id: "withholding-source-value",
            extension: [{ url: "urn:clinic:source-note", valueString: "retain source metadata" }] } };
          const action = members[0].syntax!.instructionGraph!.actions[0];
          expect(action.sourceExtensions?.find(item => item.url === "sourceText")).toStrictEqual(expected);
          const { fhir, fhirNext } = Q901.projectCanonicalCourse(course);
          for (const row of [fresh(fhir[0]), fresh(fhirNext.step![0].component![0])]) {
            const graph = row.extension?.find(item => item.url.endsWith(":medication-instruction-graph"));
            const frame = graph?.extension?.find(item => item.url === "action");
            expect(frame?.extension?.find(item => item.url === "sourceText")).toStrictEqual(expected);
          }
        }
        expect.soft(members[0].excludedWeekdays, fixture.id + index).toEqual([Q901.FhirDayOfWeek.Monday]);
        if (fixture.qualified) {
          expect.soft(en.toLowerCase(), fixture.id + index).toContain(fixture.source.toLowerCase());
          expect.soft(th.toLowerCase(), fixture.id + index).toContain(fixture.source.toLowerCase());
        } else {
          expect.soft(en, fixture.id + index).toMatch(/\bexcept (?:on )?Mondays?\b/i);
          expect.soft(th, fixture.id + index).toMatch(/ยกเว้น\s*(?:วัน)?จันทร์/);
          expect.soft(en.toLowerCase().match(/monday/g), fixture.id + index).toHaveLength(1);
          expect.soft(th.match(/จันทร์/g), fixture.id + index).toHaveLength(1);
        }
        expect.soft(Q901.nextDueDoses(input, query), fixture.id + index).toEqual([
          "2027-01-03T08:00:00+00:00", "2027-01-05T08:00:00+00:00"
        ]);
        expect.soft(Q901.calculateTotalUnits({ dosage: input, ...query, durationValue: 3, durationUnit: "d" }), fixture.id + index)
          .toMatchObject({ totalUnits: 2, unit: "tab" });
      } else if (fixture.family === "clinical") {
        expect.soft(members[0].predicate, fixture.id + index).toMatchObject({ kind: "not", condition: { name: "your throat is numb" } });
        expect.soft(en, fixture.id + index).toMatch(/(?:^|[.!?;]\s*|\band\s+)gargle\b/i);
        expect.soft(en, fixture.id + index).toMatch(/\bgargle\b[^.!?;]*?(?<![\d.])10\s*mL\b/iu);
        expect.soft(th, fixture.id + index).toMatch(/กลั้วคอ[^.;]*?(?<![\d.])10\s*(?:มล\.|มิลลิลิตร|mL\b)/iu);
        const gargleGuard = /\bgargle\b[^.!?;]*(?:unless your throat is numb|if your throat is not numb|if not your throat is numb)/i;
        if (fixture.warning === "swallow") {
          expect.soft(en, fixture.id + index).toMatch(gargleGuard);
          expect.soft(th, fixture.id + index).toMatch(/กลั้วคอ[^.;]*เว้นแต่\s*your throat is numb(?=[.;]|$)/iu);
          expect.soft(en, fixture.id + index).toMatch(/\bdo not swallow if your throat is numb\b/i);
          expect.soft(th, fixture.id + index).toMatch(/(?:^|[.;]\s*)ห้ามกลืนถ้า\s*your throat is numb(?:[.]|$)/iu);
          expect.soft(th.match(/กลืน/gu), fixture.id + index).toHaveLength(1);
        } else {
          const positiveHold = /(?:^|[.!?;]\s*|\band\s+)hold\b[^.!?;]*\bif your throat is numb(?=[.!?;]|$)/i;
          const holds = en.match(/\bhold\b/giu) ?? [];
          if (holds.length) {
            expect.soft(holds, fixture.id + index).toHaveLength(1);
            expect.soft(en, fixture.id + index).toMatch(positiveHold);
          } else expect.soft(en, fixture.id + index).toMatch(gargleGuard);
          expect.soft(en, fixture.id + index).not.toMatch(/\bgargle\b(?:(?!\bhold\b)[^.!?;])*\bif your throat is numb\b/i);
          expect.soft(en, fixture.id + index).not.toMatch(/\b(?:do not|don't|not)\s+hold\b/i);
          expect.soft(th, fixture.id + index).toMatch(/(?:^|[.;]\s*)กลั้วคอ/u);
          expect.soft(th, fixture.id + index).toMatch(
            /(?:^|[.;]\s*)(?:กลั้วคอ[^.;]*เว้นแต่\s*your throat is numb|(?:งดยา|งดการใช้ยา)ถ้า\s*your throat is numb)(?=[.;]|$)/iu);
        }
        expect.soft(en, fixture.id + index).not.toMatch(/\b(?:do not|don't)\s+gargle\b|\bgargle\b[^.!?;]*only if your throat is numb/i);
        for (const numb of [false, true]) {
          const options = { ...query, evaluateCondition: (condition: Parameters<typeof Q901.evaluateMedicationCondition>[0]) =>
            Q901.evaluateMedicationCondition(condition, { "your throat is numb": numb }) };
          expect.soft(Q901.nextDueDoses(input, options), fixture.id + index + numb).toEqual(numb ? [] : [
            "2027-01-01T08:00:00+00:00", "2027-01-02T08:00:00+00:00"
          ]);
          expect.soft(Q901.calculateTotalUnits({ dosage: input, ...options, durationValue: 2, durationUnit: "d" }), fixture.id + index + numb)
            .toMatchObject({ totalUnits: numb ? 0 : 20, unit: "mL" });
        }
      } else {
        const guarded = members.filter(member => member.predicate);
        expect.soft(guarded.flatMap(member => member.schedule?.recurrence?.clocks ?? []), fixture.id + index).toEqual(fixture.expectedClocks);
        for (const member of members) {
          expect.soft(member.amounts?.[0].quantity, fixture.id + index).toMatchObject({ value: fixture.amount, unit: fixture.unit });
          expect.soft(member.schedule?.recurrence, fixture.id + index)
            .toMatchObject({ frequency: fixture.physical ? 2 : 1, period: 1, periodUnit: "d" });
        }
        for (const member of guarded) expect.soft(member.predicate, fixture.id + index).toMatchObject(
          { kind: "not", condition: { kind: "state", name: "dizzy", expected: true } });
        expect.soft(Q901.nextDueDoses(input, { ...query, evaluateCondition: () => false }), fixture.id + index).toEqual(fixture.blockedDue);
        expect.soft(Q901.calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d", evaluateCondition: () => false }), fixture.id + index)
          .toMatchObject({ totalUnits: fixture.blockedTotal, unit: fixture.unit });
        expect.soft(Q901.nextDueDoses(input, { ...query, evaluateCondition: () => true }), fixture.id + index).toEqual([
          "2026-11-22T18:00:00+00:00", "2026-11-22T20:00:00+00:00"
        ]);
        if (fixture.physical) expect.soft(Q901.calculateTotalUnits({ dosage: input, ...query,
          durationValue: 1, durationUnit: "d", evaluateCondition: () => true }), fixture.id + index)
          .toMatchObject({ totalUnits: 40, unit: "mg" });
      }
      expect.soft(input, fixture.id + index).toStrictEqual(before);
    }
    if (parsed) expect.soft(parsed).toStrictEqual(parsedBefore);
    expect.soft(fixture).toStrictEqual(original);
  });
});
}


describe("FULL623425 root selected administration ownership", () => {
  it.each(forms)("I06 leaves three positions unresolved after an independent Monday exclusion in %s", form => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast and dinner at bedtime. " +
      "Skip the bedtime dose on Mondays. Hold both doses on Fridays.";
    const parsed = parseSig(source), original = structuredClone(parsed);
    expect(parsed.warnings).toContain(
      "Unresolved medication-condition target: confirm which administration the instruction refers to.");
    const input = form === "native" ? parsed.meta.canonical.course!
      : form === "r5" ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext);
    const saved = structuredClone(input), members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members.map(member => member.schedule?.recurrence?.anchors))
      .toEqual([["HS"], ["ACM", "ACV"], ["PCM", "PCV"]]);
    expect(members.map(member => member.schedule?.recurrence?.dayOfWeek))
      .toEqual([["tue", "wed", "thu", "fri", "sat", "sun"], undefined, undefined]);
    expect(members.every(member => member.predicate === undefined)).toBe(true);
    for (const [index, hours] of [["07:30", "17:30"], ["09:00", "19:00"]].entries()) {
      const choice = members[index + 1].choice!;
      const options = {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 3,
        eventClock: { CM: "08:00", CV: "18:00", HS: "22:00" },
        alternativeChoices: { [choice.groupId]: choice.branchId }
      };
      expect(nextDueDoses(input, options))
        .toEqual([...hours, "22:00"].map(clock => "2027-01-01T" + clock + ":00+00:00"));
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 3, unit: "tab" });
      const monday = { ...options, from: "2027-01-04T00:00:00Z" };
      expect(nextDueDoses(input, monday).filter(date => date.startsWith("2027-01-04")))
        .toEqual(hours.map(clock => "2027-01-04T" + clock + ":00+00:00"));
      expect(calculateTotalUnits({ dosage: input, ...monday, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: 2, unit: "tab" });
    }
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toMatch(/hold both doses[^.]*on Fridays/iu);
    expect(input).toStrictEqual(saved);
    expect(parsed).toStrictEqual(original);
  });

  it.each(forms)("I06 preserves a real conjunctive site pair with one clock in %s", form => {
    const source = "Instill 1 drop into the right eye and left eye at 08:00. Hold both doses on Fridays.";
    const parsed = parseSig(source), original = structuredClone(parsed);
    expect(parsed.warnings).not.toContain(
      "Unresolved medication-condition target: confirm which administration the instruction refers to.");
    const input = form === "native" ? parsed.meta.canonical.course!
      : form === "r5" ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext);
    const saved = structuredClone(input);
    const options = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 2 };
    expect(nextDueDoses(input, options).filter(date => date.startsWith("2027-01-01"))).toEqual([]);
    expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 0, unit: "drop" });
    expect(calculateTotalUnits({ dosage: input, ...options, from: "2027-01-02T00:00:00Z", durationValue: 1, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 2, unit: "drop" });
    expect(input).toStrictEqual(saved);
    expect(parsed).toStrictEqual(original);
  });
});


describe("FULL623425 root complete state wording", () => {
  it.each(forms)("B05 retains unsupported onset without changing its finding or observation key in %s", form => {
    const source = "Take 1 tablet daily only when rash develops or itching persists.";
    const parsed = parseSig(source), original = structuredClone(parsed);
    const input = form === "native" ? parsed.meta.canonical.course!
      : form === "r5" ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext);
    const saved = structuredClone(input), member = importCanonicalCourse(input).stages[0].administrations[0];
    expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(member.schedule?.recurrence).toMatchObject({ frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day });
    const predicate = member.predicate;
    expect(predicate?.kind).toBe("any");
    if (predicate?.kind !== "any") throw new Error("Expected the selected OR predicate");
    expect(predicate.conditions).toHaveLength(2);
    expect(predicate.conditions[0]).toMatchObject({
      kind: "state", name: "rash develops", text: "rash develops", expected: true,
      finding: { system: "http://snomed.info/sct", code: "271807003" },
      wording: { role: AdviceArgumentRole.Condition, text: "rash develops" }
    });
    expect(predicate.conditions[1]).toMatchObject({
      kind: "state", name: "itching persists", expected: true, wording: { aspect: "persists" }
    });
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("rash develops");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" }))
      .toContain("rash develops หรือ ยังคัน");
    expect(Q901.hasUntranslatedText(input, "th")).toBe(true);
    for (const [onset, persistence] of [[false, false], [true, false], [false, true], [true, true]]) {
      const state = { rash: true, "rash develops": onset, "itching persists": persistence };
      const options = {
        orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 1,
        frequencyDefaults: { byFrequency: { "freq:1/d": ["08:00"] } },
        evaluateCondition: (condition: Parameters<typeof Q901.evaluateMedicationCondition>[0]) =>
          Q901.evaluateMedicationCondition(condition, state)
      };
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
        .toMatchObject({ totalUnits: onset || persistence ? 1 : 0, unit: "tab" });
    }
    const plain = parseSig("Take 1 tablet daily only when rash or itching.");
    const plainInput = form === "native" ? plain.meta.canonical.course!
      : form === "r5" ? fresh(toFhirR5Dosages(plain.fhir, plain.course)) : fresh(plain.fhirNext);
    expect(formatSig(plainInput, "long", { locale: "th", realizationMode: "normalized" }))
      .toContain("มีผื่น หรือ คัน");
    expect(input).toStrictEqual(saved);
    expect(parsed).toStrictEqual(original);
  });
});





describe("FULL623589 root source-date, onset and retained wording", () => {
  const view = (row: FhirDosage, form: typeof forms[number]) =>
    form === "native" ? importCanonicalCourse(row) : form === "r5" ? fresh(row)
      : fresh({ step: [{ component: [{ ...row }] }] });



  for (const condition of ["rash", "rash develops", "rash persists"]) it.each(forms)(
    "I04 retains the full procedural condition " + condition + " in %s", form => {
      const parsed = parseSig("Call your doctor if " + condition);
      const original = structuredClone(parsed);
      const input = form === "native" ? parsed.meta.canonical.course!
        : form === "r5" ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext);
      const saved = structuredClone(input), course = importCanonicalCourse(input);
      const graph = course.stages.flatMap(stage => stage.administrations)
        .map(member => member.syntax?.instructionGraph).find(item => item?.relations?.some(edge => edge.kind === AdviceRelation.If));
      const leaf = graph?.relations?.find(edge => edge.kind === AdviceRelation.If)?.condition;
      expect(leaf).toBeDefined();
      if (!leaf || "operator" in leaf) throw new Error("Expected the complete procedural condition leaf");
      expect(leaf.text).toBe(condition);
      expect(leaf.coding).toMatchObject({ system: "http://snomed.info/sct", code: "271807003" });
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain(condition);
      const thai = formatSig(input, "long", { locale: "th", realizationMode: "normalized" });
      if (condition === "rash develops") {
        expect(thai).toBe("โทรติดต่อแพทย์ของคุณถ้าrash develops.");
        expect(Q901.hasUntranslatedText(input, "th")).toBe(true);
      } else {
        expect(thai).toContain(condition === "rash persists" ? "ยัง" : "มีผื่น");
        expect(thai).not.toContain("rash");
      }
      expect(input).toStrictEqual(saved);
      expect(parsed).toStrictEqual(original);
    });

  it.each(forms)("I06 preserves concentration while removing the selected final dose occurrence in %s", form => {
    const theme = "cream (1 g per 100 g), 1 g", source = "Apply " + theme;
    const amountStart = source.lastIndexOf("1 g");
    const graph: Q901.CanonicalInstructionGraph = {
      sourceText: source, sourceLocale: "en",
      primaryAdministrationSpan: { start: 0, end: source.length },
      actions: [{
        force: Q901.AdviceForce.Instruction, predicate: { lemma: "apply", display: "Apply" },
        args: [
          { role: AdviceArgumentRole.Theme, text: theme, span: { start: 6, end: source.length } },
          { role: AdviceArgumentRole.Amount, text: "1 g", quantity: { value: 1, unit: "g" },
            span: { start: amountStart, end: amountStart + 3 } }
        ],
        span: { start: 0, end: source.length }, sourceText: source
      }]
    };
    const row: FhirDosage = {
      method: { text: "Apply" }, doseAndRate: [{ doseQuantity: { value: 1, unit: "g" } }],
      extension: [Q901.buildInstructionGraphExtension(graph)!]
    };
    const input = view(row, form), saved = structuredClone(input);
    const importedGraphBefore = structuredClone(
      importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph
    );
    expect(importedGraphBefore).toBeDefined();
    const english = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
    expect(english).toContain("cream (1 g per 100 g)");
    expect(english).not.toContain("( per 100 g)");
    expect(english.match(/1 g/g)).toHaveLength(2);
    const applied = english.replace("cream (1 g per 100 g)", "cream");
    expect(applied).toMatch(/^Apply (?:1 g cream|cream,\s*1 g)\.?$/iu);
    const imported = importCanonicalCourse(input).stages[0].administrations[0];
    expect(imported.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "g" });
    const importedGraph = imported.syntax?.instructionGraph;
    expect(importedGraph?.actions[0].args).toHaveLength(graph.actions[0].args.length);
    expect(importedGraph?.actions[0].args).toMatchObject(graph.actions[0].args);
    expect(importedGraph).toStrictEqual(importedGraphBefore);
    expect(input).toStrictEqual(saved);
  });

  for (const variant of ["qualified", "canonical", "translated"] as const) it.each(forms)(
    "B04 audits retained measurement wording " + variant + " in %s", form => {
      const text = variant === "canonical" ? "SBP < 90 mmHg" : "SBP below 90 mmHg when seated";
      const translation = "ความดันตัวบนต่ำกว่า 90 มม.ปรอท ขณะนั่ง";
      const graph: Q901.CanonicalInstructionGraph = {
        sourceText: "Call the clinic", sourceLocale: "en",
        actions: [{
          force: Q901.AdviceForce.Instruction, predicate: { lemma: "call", display: "Call" },
          args: [{ role: AdviceArgumentRole.Object, text: "the clinic", i18n: { th: "คลินิก" } }],
          span: { start: 0, end: 15 }, sourceText: "Call the clinic"
        }],
        relations: [{ kind: AdviceRelation.If, toActionIndex: 0,
          condition: {
            role: AdviceArgumentRole.Condition, text,
            ...(variant === "translated" ? { i18n: { "th-TH": translation } } : {}),
            measurement: { kind: "measurement", name: "sbp", operation: "lt", value: 90, unit: "mmHg", text }
          }
        }]
      };
      const row: FhirDosage = { extension: [Q901.buildInstructionGraphExtension(graph)!] };
      const input = view(row, form), saved = structuredClone(input);
      const thai = formatSig(input, "long", { locale: "th-TH", realizationMode: "normalized" });
      if (variant === "qualified") expect(thai).toContain(text);
      else if (variant === "translated") {
        expect(thai).toContain(translation);
        expect(thai).not.toContain("when seated");
      } else {
        expect(thai).toContain("90 mmHg");
        expect(thai).not.toContain("when seated");
      }
      expect(Q901.hasUntranslatedText(input, "th-TH")).toBe(variant === "qualified");
      expect(importCanonicalCourse(input).stages[0].administrations[0].syntax?.instructionGraph?.relations?.[0].condition)
        .toMatchObject({ measurement: { name: "sbp", operation: "lt", value: 90, unit: "mmHg", text } });
      expect(input).toStrictEqual(saved);
    });
});


describe("FULL623865 selected coded-warning carrier retention", () => {
  it.each(forms)("retains the complete selected stock-warning occurrence through %s", form => {
    const source = "May cause drowsiness";
    const input = parsedViews(source)[forms.indexOf(form)];
    const saved = structuredClone(input);
    const course = importCanonicalCourse(input);
    const instruction = course.stages[0].administrations[0].syntax?.additionalInstructions?.[0];
    expect(instruction?.coding?.code).toBe("418639000");
    expect(instruction?.frames).toHaveLength(1);
    const frame = instruction!.frames![0];
    expect(frame.sourceText).toBe(source);
    expect(frame.span).toStrictEqual({ start: 0, end: 20 });
    expect(frame.modality).toBe("may");
    expect(frame.force).toBe("warning");
    expect(frame.predicate).toMatchObject({ lemma: "cause", semanticClass: "effect" });
    expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
      .toBe("May cause drowsiness.");
    expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })
      .match(/อาจทำให้ง่วงซึม/gu)).toHaveLength(1);
    expect(input).toStrictEqual(saved);
  });
});

type Root623865Fixture = {
  id: string; kind: "source" | "independent-r5"; source?: string;
  input?: FhirDosage | FhirDosage[]; literalR6?: ReturnType<typeof toDosageDetails>;
  querySets: { kind: string; options: Parameters<typeof nextDueDoses>[1];
    supply: { durationValue: number; durationUnit: "d" }; expandChoices?: boolean }[];
  expectedDue?: string[]; expectedTotal?: number | "timing-required"; expectedAmounts?: number[];
  expectedClocks?: string[]; expectedDays?: number[]; expectedTargets?: string[];
  expectedThaiContains?: string;
};
const root623865Fixtures = [
  {
    "id": "I05 independent exact clock survives unresolved meal offset",
    "kind": "independent-r5",
    "input": {
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ],
      "timing": {
        "repeat": {
          "when": [
            "PCM"
          ],
          "boundsDuration": {
            "value": 1,
            "unit": "d",
            "code": "d",
            "system": "http://unitsofmeasure.org"
          },
          "extension": [
            {
              "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-min",
              "valueInteger": 30
            },
            {
              "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-max",
              "valueInteger": 60
            }
          ],
          "timeOfDay": [
            "08:00:00"
          ]
        }
      }
    },
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "repeat": {
                  "when": [
                    "PCM"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "code": "d",
                    "system": "http://unitsofmeasure.org"
                  },
                  "extension": [
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-min",
                      "valueInteger": 30
                    },
                    {
                      "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-max",
                      "valueInteger": 60
                    }
                  ],
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              }
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "complete due/detail/supply",
        "options": {
          "orderedAt": "2027-01-02T00:00:00Z",
          "from": "2027-01-02T00:00:00Z",
          "timeZone": "UTC",
          "limit": 6,
          "eventClock": {
            "CM": "07:00"
          }
        },
        "supply": {
          "durationValue": 3,
          "durationUnit": "d"
        }
      }
    ],
    "expectedDue": [
      "2027-01-02T08:00:00+00:00"
    ],
    "expectedTotal": "timing-required"
  },
  {
    "id": "B13 each finite successor occurrence owns its dose",
    "kind": "source",
    "source": "Take 1 tablet the next day 30 minutes before or 1 hour after breakfast, then take 2 tablets at the same times for 3 doses",
    "freshProjection": "parsed-wire",
    "querySets": [
      {
        "kind": "finite alternatives",
        "options": {
          "orderedAt": "2027-01-01T00:00:00Z",
          "from": "2027-01-01T00:00:00Z",
          "timeZone": "UTC",
          "eventClock": {
            "CM": "08:00"
          },
          "limit": 6
        },
        "supply": {
          "durationValue": 5,
          "durationUnit": "d"
        },
        "expandChoices": true
      }
    ],
    "expectedClocks": [
      "07:30",
      "09:00"
    ],
    "expectedAmounts": [
      1,
      2,
      2,
      2
    ],
    "expectedDays": [
      2,
      3,
      4,
      5
    ],
    "expectedTotal": 7
  },
  {
    "id": "B15 Saturday doses retain both eye targets",
    "kind": "source",
    "source": "Instill 1 drop into the right eye and left eye at 08:00. Hold both doses on Fridays.",
    "freshProjection": "parsed-wire",
    "querySets": [
      {
        "kind": "Friday exclusion",
        "options": {
          "orderedAt": "2027-01-01T00:00:00Z",
          "from": "2027-01-01T00:00:00Z",
          "timeZone": "UTC",
          "limit": 2
        },
        "supply": {
          "durationValue": 1,
          "durationUnit": "d"
        }
      },
      {
        "kind": "Saturday exact targets",
        "options": {
          "orderedAt": "2027-01-01T00:00:00Z",
          "from": "2027-01-02T00:00:00Z",
          "timeZone": "UTC",
          "limit": 2
        },
        "supply": {
          "durationValue": 1,
          "durationUnit": "d"
        }
      }
    ],
    "expectedTargets": [
      "1290032005",
      "1290031003"
    ]
  },
  {
    "id": "B16 Thai SBP retains the less-than threshold",
    "kind": "independent-r5",
    "input": {
      "extension": [
        {
          "url": "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
          "extension": [
            {
              "url": "sourceText",
              "valueString": "Call the clinic"
            },
            {
              "url": "sourceLocale",
              "valueCode": "en"
            },
            {
              "url": "action",
              "extension": [
                {
                  "url": "force",
                  "valueCode": "instruction"
                },
                {
                  "url": "predicateLemma",
                  "valueString": "call"
                },
                {
                  "url": "predicateDisplay",
                  "valueString": "Call"
                },
                {
                  "url": "spanStart",
                  "valueInteger": 0
                },
                {
                  "url": "spanEnd",
                  "valueInteger": 15
                },
                {
                  "url": "sourceText",
                  "valueString": "Call the clinic"
                },
                {
                  "url": "argument",
                  "extension": [
                    {
                      "url": "role",
                      "valueCode": "object"
                    },
                    {
                      "url": "text",
                      "valueString": "the clinic"
                    },
                    {
                      "url": "translation",
                      "extension": [
                        {
                          "url": "locale",
                          "valueCode": "th"
                        },
                        {
                          "url": "text",
                          "valueString": "คลินิก"
                        }
                      ]
                    }
                  ]
                }
              ]
            },
            {
              "url": "graphRelation",
              "extension": [
                {
                  "url": "kind",
                  "valueCode": "if"
                },
                {
                  "url": "toActionIndex",
                  "valueInteger": 0
                },
                {
                  "url": "condition",
                  "extension": [
                    {
                      "url": "role",
                      "valueCode": "condition"
                    },
                    {
                      "url": "text",
                      "valueString": "SBP < 90 mmHg"
                    },
                    {
                      "url": "measurement",
                      "extension": [
                        {
                          "url": "name",
                          "valueString": "sbp"
                        },
                        {
                          "url": "operation",
                          "valueCode": "lt"
                        },
                        {
                          "url": "value",
                          "valueDecimal": 90
                        },
                        {
                          "url": "text",
                          "valueString": "SBP < 90 mmHg"
                        },
                        {
                          "url": "unit",
                          "valueString": "mmHg"
                        }
                      ]
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "extension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-instruction-graph",
                  "extension": [
                    {
                      "url": "sourceText",
                      "valueString": "Call the clinic"
                    },
                    {
                      "url": "sourceLocale",
                      "valueCode": "en"
                    },
                    {
                      "url": "action",
                      "extension": [
                        {
                          "url": "force",
                          "valueCode": "instruction"
                        },
                        {
                          "url": "predicateLemma",
                          "valueString": "call"
                        },
                        {
                          "url": "predicateDisplay",
                          "valueString": "Call"
                        },
                        {
                          "url": "spanStart",
                          "valueInteger": 0
                        },
                        {
                          "url": "spanEnd",
                          "valueInteger": 15
                        },
                        {
                          "url": "sourceText",
                          "valueString": "Call the clinic"
                        },
                        {
                          "url": "argument",
                          "extension": [
                            {
                              "url": "role",
                              "valueCode": "object"
                            },
                            {
                              "url": "text",
                              "valueString": "the clinic"
                            },
                            {
                              "url": "translation",
                              "extension": [
                                {
                                  "url": "locale",
                                  "valueCode": "th"
                                },
                                {
                                  "url": "text",
                                  "valueString": "คลินิก"
                                }
                              ]
                            }
                          ]
                        }
                      ]
                    },
                    {
                      "url": "graphRelation",
                      "extension": [
                        {
                          "url": "kind",
                          "valueCode": "if"
                        },
                        {
                          "url": "toActionIndex",
                          "valueInteger": 0
                        },
                        {
                          "url": "condition",
                          "extension": [
                            {
                              "url": "role",
                              "valueCode": "condition"
                            },
                            {
                              "url": "text",
                              "valueString": "SBP < 90 mmHg"
                            },
                            {
                              "url": "measurement",
                              "extension": [
                                {
                                  "url": "name",
                                  "valueString": "sbp"
                                },
                                {
                                  "url": "operation",
                                  "valueCode": "lt"
                                },
                                {
                                  "url": "value",
                                  "valueDecimal": 90
                                },
                                {
                                  "url": "text",
                                  "valueString": "SBP < 90 mmHg"
                                },
                                {
                                  "url": "unit",
                                  "valueString": "mmHg"
                                }
                              ]
                            }
                          ]
                        }
                      ]
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "querySets": [],
    "expectedThaiContains": "SBP < 90 mmHg"
  },
  {
    "id": "B18 or clock rinse retains ordered disposal",
    "kind": "source",
    "source": "Swish 5 mL daily for 30 seconds after taking 1 tablet at 8 am or 8 pm, then spit out",
    "freshProjection": "parsed-wire",
    "querySets": []
  },
  {
    "id": "B18 and clock rinse retains ordered disposal",
    "kind": "source",
    "source": "Swish 5 mL daily for 30 seconds after taking 1 tablet at 8 am and 8 pm, then spit out",
    "freshProjection": "parsed-wire",
    "querySets": []
  },
  {
    "id": "I06 breakfast search extension does not occupy the next day",
    "kind": "independent-r5",
    "input": [
      {
        "sequence": 1,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "when": [
              "PCM"
            ],
            "boundsDuration": {
              "value": 1,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            }
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 0
              },
              {
                "url": "sequence",
                "valueInteger": 1
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              }
            ]
          }
        ]
      },
      {
        "sequence": 2,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 2,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 1
              },
              {
                "url": "sequence",
                "valueInteger": 2
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "step",
                "extension": [
                  {
                    "url": "start",
                    "extension": [
                      {
                        "url": "contextCode",
                        "valueCodeableConcept": {
                          "coding": [
                            {
                              "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                              "code": "previous-phase-next-day"
                            }
                          ]
                        }
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      }
    ],
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "when": [
                    "PCM"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "system": "http://unitsofmeasure.org",
                    "code": "d"
                  }
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        },
        {
          "start": {
            "contextCode": {
              "coding": [
                {
                  "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                  "code": "previous-phase-next-day"
                }
              ]
            }
          },
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 2,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "source-day predecessor completion",
        "options": {
          "orderedAt": "2027-01-02T00:00:00Z",
          "from": "2027-01-02T00:00:00Z",
          "timeZone": "UTC",
          "limit": 4,
          "eventClock": {
            "CM": "08:00"
          },
          "mealOffsets": {
            "PCM": 60
          }
        },
        "supply": {
          "durationValue": 3,
          "durationUnit": "d"
        }
      }
    ],
    "expectedDue": [
      "2027-01-02T09:00:00+00:00",
      "2027-01-03T08:00:00+00:00",
      "2027-01-04T08:00:00+00:00",
      "2027-01-05T08:00:00+00:00"
    ],
    "expectedAmounts": [
      1,
      2,
      2,
      2
    ],
    "expectedTotal": 5
  },
] as unknown as Root623865Fixture[];

function expectTabletClocks(text: string, locale: string, connector: "and" | "or" | "single") {
  const boundary = locale === "en" ? /;\s*then\s+swish\b/iu : /จากนั้นกลั้วปาก/u;
  const parts = text.split(boundary);
  expect(parts).toHaveLength(2);
  const tablets = parts[0].trim().replace(/\s+/gu, " ");
  if (locale === "en") {
    expect(tablets).toBe(connector === "single" ? "Taking 1 tablet at 8 am"
      : "Taking 1 tablet at 8 am " + connector + " 8 pm");
  } else if (connector === "or") {
    // The unlocalized alternative may be preserved as one authored time argument.
    expect(tablets).toMatch(/^รับประทาน 1 เม็ด(?:เมื่อ\s*8 am or 8 pm| เวลา 08:00(?::00)? หรือ เวลา 20:00(?::00)?)$/u);
  } else {
    expect(tablets).toMatch(connector === "single"
      ? /^รับประทาน 1 เม็ด เวลา 08:00(?::00)?$/u
      : /^รับประทาน 1 เม็ด เวลา 08:00(?::00)? และ เวลา 20:00(?::00)?$/u);
  }
}

function expectDailySwish(text: string, locale: string) {
  const rinse = (locale === "en" ? text.match(/\bswish\b[^.;]*/iu) : text.match(/กลั้วปาก(?:(?!จากนั้น|แล้ว|บ้วนทิ้ง|[.;]).)*/u))?.[0].trim();
  expect(rinse).toMatch(locale === "en"
    ? /^swish\s+5\s*mL\s+for\s+30\s+seconds(?: via swish and spit, oromucosal)?\s+once daily$/iu
    : /^กลั้วปาก\s*(?:ครั้งละ\s*)?5\s*มิลลิลิตร\s*นาน\s*30\s*วินาที(?: swish and spit, oromucosal)?\s*วันละ\s*(?:1\s*)?ครั้ง$/u);
}

describe("FULL623865 root scheduling boundaries and full output", () => {
  for (const fixture of root623865Fixtures) it.each(forms)(fixture.id + " in %s", form => {
    const parsed = fixture.kind === "source" ? parseSig(fixture.source!) : undefined;
    const parsedBefore = structuredClone(parsed);
    const input = parsed
      ? form === "native" ? parsed.meta.canonical.course!
        : form === "r5" ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext)
      : form === "native" ? importCanonicalCourse(fresh(fixture.input!))
        : form === "r5" ? fresh(fixture.input!) : fresh(fixture.literalR6!);
    const saved = structuredClone(input);
    const course = importCanonicalCourse(input), courseBefore = structuredClone(course);
    if (/^I0[4567] /.test(fixture.id)) {
      const recurrence = course.stages[0].administrations[0].schedule?.recurrence;

      expect(recurrence?.count).toBeUndefined();
      for (const query of fixture.querySets) {
        const options = structuredClone(query.options), optionsBefore = structuredClone(options);
        expect(nextDueDoses(input, options)).toEqual(fixture.expectedDue);
        expect(Q901.nextDueDosesDetailed(input, options).map(dose => ({
          time: dose.time, value: dose.administration.amounts?.[0].quantity.value,
          unit: dose.administration.amounts?.[0].quantity.unit
        }))).toEqual(fixture.expectedDue!.map((time, index) => ({
          time, value: fixture.expectedAmounts?.[index] ?? 1, unit: "tab"
        })));
        const supply = () => calculateTotalUnits({ dosage: input, ...options, ...query.supply });
        if (fixture.expectedTotal === "timing-required")
          expect(supply).toThrow("event offset range does not specify an exact administration time");
        else expect(supply()).toMatchObject({ totalUnits: fixture.expectedTotal, unit: "tab" });
        expect(options).toStrictEqual(optionsBefore);
      }
    } else if (fixture.id.startsWith("B13 ")) {
      const query = fixture.querySets[0];
      expect(() => Q901.nextDueDosesDetailed(input, query.options)).toThrow(/Choose one branch/);
      const members = course.stages[0].administrations;
      expect(members).toHaveLength(2);
      expect(course.stages[1].administrations.map(member => member.schedule?.recurrence?.count)).toEqual([3, 3]);
      for (const [index, clock] of fixture.expectedClocks!.entries()) {
        const choice = members[index].choice!;
        const options = { ...structuredClone(query.options),
          alternativeChoices: { [choice.groupId]: choice.branchId } };
        const before = structuredClone(options);
        const expected = fixture.expectedDays!.map((day, position) => ({
          time: "2027-01-" + String(day).padStart(2, "0") + "T" + clock + ":00+00:00",
          value: fixture.expectedAmounts![position], unit: "tab"
        }));
        expect(Q901.nextDueDosesDetailed(input, options).map(dose => ({
          time: dose.time, value: dose.administration.amounts?.[0].quantity.value,
          unit: dose.administration.amounts?.[0].quantity.unit
        }))).toEqual(expected);
        expect(nextDueDoses(input, options)).toEqual(expected.map(item => item.time));
        expect(calculateTotalUnits({ dosage: input, ...options, ...query.supply }))
          .toMatchObject({ totalUnits: 7, unit: "tab" });
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 7, durationUnit: "d" }))
          .toMatchObject({ totalUnits: 7, unit: "tab" });
        expect(options).toStrictEqual(before);
      }
    } else if (fixture.id.startsWith("B15 ")) {
      const friday = fixture.querySets[0], saturday = fixture.querySets[1];
      expect(nextDueDoses(input, friday.options).filter(time => time.startsWith("2027-01-01"))).toEqual([]);
      expect(calculateTotalUnits({ dosage: input, ...friday.options, ...friday.supply }))
        .toMatchObject({ totalUnits: 0, unit: "drop" });
      const actual = Q901.nextDueDosesDetailed(input, saturday.options).map(dose => ({
        time: dose.time,
        target: dose.administration.target?.coding?.find(coding => coding.system === "http://snomed.info/sct")?.code,
        value: dose.administration.amounts?.[0].quantity.value,
        unit: dose.administration.amounts?.[0].quantity.unit
      }));
      expect(actual).toEqual(fixture.expectedTargets!.map(target => ({
        time: "2027-01-02T08:00:00+00:00", target, value: 1, unit: "drop"
      })));
      expect(calculateTotalUnits({ dosage: input, ...saturday.options, ...saturday.supply }))
        .toMatchObject({ totalUnits: 2, unit: "drop" });
    } else if (fixture.id.startsWith("B16 ")) {
      const thai = formatSig(input, "long", { locale: "th-TH", realizationMode: "normalized" });
      expect(thai).toMatch(/โทรติดต่อคลินิกถ้า\s*SBP < 90 mmHg/u);
      expect(thai).toMatch(/(?:^|[.;]\s*)โทรติดต่อคลินิกถ้า\s*SBP < 90 mmHg/u);
      expect(thai).not.toMatch(/SBP\s*(?:>|≥|>=|เท่ากับ|มากกว่า)/u);
      expect(course.stages[0].administrations[0].syntax?.instructionGraph?.relations?.[0].condition)
        .toMatchObject({ measurement: { name: "sbp", operation: "lt", value: 90, unit: "mmHg" } });
      expect(Q901.hasUntranslatedText(input, "th-TH")).toBe(false);
    } else {
      expect(fixture.id.startsWith("B18 ")).toBe(true);
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expectTabletClocks(text, locale, fixture.id.startsWith("B18 and ") ? "and" : "or");
        if (fixture.id.startsWith("B18 or ")) expectDailySwish(text, locale);
        expect(text).toMatch(locale === "en"
          ? /\bswish\s+(?<![\d.])5\s*mL\b(?:(?![.;]|\btak(?:e|ing)\b|\bspit\b).)*?\bfor\s+(?<![\d.])30\s+seconds\b/iu
          : /กลั้วปาก\s*(?:ครั้งละ\s*)?(?<![\d.])5\s*มิลลิลิตร(?:(?![.;]|รับประทาน|บ้วนทิ้ง).)*?นาน\s*(?<![\d.])30\s*วินาที/u);
        expect(text).toMatch(locale === "en"
          ? /\bswish\b[\s\S]*\bthen\s+spit\s+out\b/iu
          : /กลั้วปาก[\s\S]*(?:จากนั้น|แล้ว)\s*บ้วนทิ้ง/u);
      }
    }
    expect(course).toStrictEqual(courseBefore);
    expect(input).toStrictEqual(saved);
    expect(parsed).toStrictEqual(parsedBefore);
  });
});





const root623865PartialCalendarFixtures = [
  {
    "id": "I04 later month is wholly outside the source window",
    "kind": "independent-r5",
    "input": {
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ],
      "timing": {
        "event": [
          "2027-02"
        ],
        "repeat": {
          "when": [
            "PCM"
          ],
          "boundsDuration": {
            "value": 1,
            "unit": "d",
            "code": "d",
            "system": "http://unitsofmeasure.org"
          }
        }
      }
    },
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "event": [
                  "2027-02"
                ],
                "repeat": {
                  "when": [
                    "PCM"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "code": "d",
                    "system": "http://unitsofmeasure.org"
                  }
                }
              }
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "complete due/detail/supply",
        "options": {
          "orderedAt": "2027-01-02T12:00:00Z",
          "from": "2027-01-03T12:30:00Z",
          "timeZone": "UTC",
          "limit": 6,
          "eventClock": {
            "CM": "11:00"
          },
          "mealOffsets": {
            "PCM": 120
          }
        },
        "supply": {
          "durationValue": 1,
          "durationUnit": "d"
        }
      }
    ],
    "expectedDue": [],
    "expectedTotal": 0
  }
] as unknown as Root623865Fixture[];

describe("FULL623865 partial calendar source-day possibilities", () => {
  for (const fixture of root623865PartialCalendarFixtures) it.each(forms)(fixture.id + " in %s", form => {
    const input = form === "native" ? importCanonicalCourse(fresh(fixture.input!))
      : form === "r5" ? fresh(fixture.input!) : fresh(fixture.literalR6!);
    const saved = structuredClone(input);
    const course = importCanonicalCourse(input), courseBefore = structuredClone(course);
    const timing = course.stages[0].administrations[0].schedule;

    expect(timing?.explicitEvents).toEqual((fixture.input as FhirDosage).timing!.event);
    for (const query of fixture.querySets) {
      const options = structuredClone(query.options), optionsBefore = structuredClone(options);
      expect(nextDueDoses(input, options)).toEqual([]);
      expect(Q901.nextDueDosesDetailed(input, options)).toEqual([]);
      if (fixture.expectedTotal === "timing-required") {
        let error: unknown;
        try { calculateTotalUnits({ dosage: input, ...options, ...query.supply }); }
        catch (caught) { error = caught; }
        expect(error).toMatchObject({ code: "timing-required" });
      } else {
        expect(calculateTotalUnits({ dosage: input, ...options, ...query.supply }))
          .toMatchObject({ totalUnits: 0, unit: "tab" });
      }
      expect(options).toStrictEqual(optionsBefore);
    }
    expect(input).toStrictEqual(saved);
    expect(course).toStrictEqual(courseBefore);
  });
});





// Keep the complete preview-oracle suite in the selected Root review file.
import { parseInstructionActions, realizeInstructionGraph, nextDueDosesDetailed, evaluateMedicationCondition } from "../src";

{
const fresh = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const forms = ["native", "r5", "r6"] as const;
function formOf(parsed: ReturnType<typeof parseSig>, form: typeof forms[number]) {
  return form === "native" ? parsed.meta.canonical.course!
    : form === "r5" ? fresh(toFhirR5Dosages(parsed.fhir, parsed.course)) : fresh(parsed.fhirNext);
}
const query = {
  orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z",
  timeZone: "UTC", eventClock: { CM: "08:00" }, limit: 3
};

const threshold = /(?:if|when)\s+(?:your\s+)?(?:systolic\s+(?:BP|blood pressure)|SBP)\s*(?:is\s+)?(?:over|above|greater\s+than|>)\s*100(?!\d|\.\d)/.source;
const hold = /(?:hold\s+the\s+before-breakfast\s+dose\s+and\s+)?/.source;
const call = /call\s+the\s+clinic/.source;
const affirmativeGuardedCall = new RegExp(
  "(?:^|[.;])\\s*(?:" + threshold + ",?\\s+" + hold + call + "|" + call + ",?\\s+" + threshold + ")(?=\\s*(?:[.;]|$))", "iu"
);
describe("FULL621954 complete clinical preview oracles", () => {
  it.each([
    "Swish 5 mL daily for 30 seconds after taking 1 tablet at 8 am, then spit out",
    "Swish 5 mL daily for 30 seconds after taking 1 tablet at 8 am, then immediately spit out",
    "Swish 5 mL daily for 30 seconds after taking 1 tablet at 8 am or 8 pm, then spit out",
    "Swish 5 mL daily for 30 seconds after taking 1 tablet at 8 am and 8 pm, then spit out"
  ])("binds the complete amount and seconds duration to swish in %s", source => {
    const parsed = parseSig(source), original = structuredClone(parsed);
    for (const form of forms) {
      const input = formOf(parsed, form), saved = structuredClone(input);
      for (const locale of ["en", "th"]) {
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        const connector = source.includes("8 am and 8 pm") ? "and" : source.includes("8 am or 8 pm") ? "or" : "single";
        expectTabletClocks(text, locale, connector);
        expectDailySwish(text, locale);
        expect(text.match(locale === "en" ? /spit out/giu : /บ้วนทิ้ง/gu)).toHaveLength(1);
        expect(text.match(locale === "en" ? /\bimmediately\b/giu : /ทันที/gu) ?? [])
          .toHaveLength(source.includes("immediately") ? 1 : 0);
        expect(text).toMatch(locale === "en"
          ? /(?:[.;,]\s*|\band\s+)then spit out(?: immediately)?\.?$/iu
          : /(?:จากนั้น|แล้ว)บ้วนทิ้ง(?:ทันที)?\.?$/u);
        expect(text).toMatch(locale === "en"
          ? /\bswish\s+(?<![\d.])5\s*mL\b(?:(?![.;]|\btak(?:e|ing)\b|\bspit\b).)*?\bfor\s+(?<![\d.])30\s+seconds\b/iu
          : /กลั้วปาก\s*(?:ครั้งละ\s*)?(?<![\d.])5\s*มิลลิลิตร(?:(?![.;]|รับประทาน|บ้วนทิ้ง).)*?นาน\s*(?<![\d.])30\s*วินาที/u);
      }
      expect(input).toStrictEqual(saved);
    }
    expect(parsed).toStrictEqual(original);
  });

  it("renders exactly one complete one-patch quantity in direct and public previews", () => {
    const source = "แปะ 1 แผ่น", actions = parseInstructionActions(source), actionBefore = structuredClone(actions);
    const parsed = parseSig(source), parsedBefore = structuredClone(parsed);
    expect(actions[0].args.filter(argument => argument.role === AdviceArgumentRole.Amount))
      .toMatchObject([{ quantity: { value: 1, unit: "patch" } }]);
    for (const locale of ["en", "th"]) {
      const quantity = locale === "en" ? /(?<![\d.])(\d+(?:\.\d+)?)\s*patch(?:es)?\b/giu
        : /(?<![\d.])(\d+(?:\.\d+)?)\s*แผ่น(?:แปะ)?/gu;
      const direct = realizeInstructionGraph({ sourceText: source, actions }, locale) ?? "";
      expect(Array.from(direct.matchAll(quantity), match => Number(match[1]))).toEqual([1]);
      for (const form of forms) {
        const input = formOf(parsed, form), saved = structuredClone(input);
        const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
        expect(Array.from(text.matchAll(quantity), match => Number(match[1]))).toEqual([1]);
        expect(input).toStrictEqual(saved);
      }
    }
    expect(actions).toStrictEqual(actionBefore);
    expect(parsed).toStrictEqual(parsedBefore);
  });

  it.each(forms)("keeps the complete 100 threshold with each call instruction in %s", form => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast. If systolic BP is over 100, hold the before-breakfast dose and call the clinic. Swallow whole.";
    const input = formOf(parseSig(source), form), saved = structuredClone(input);
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(2);
    for (const member of members) {
      const graph = member.syntax!.instructionGraph!, call = graph.actions.findIndex(action => action.predicate.lemma === "call");
      expect(call).toBeGreaterThanOrEqual(0);
      expect(graph.relations).toContainEqual(expect.objectContaining({
        kind: "if", toActionIndex: call,
        text: expect.stringMatching(/systolic BP is over (?<![\d.])100(?!\d|\.\d)/u)
      }));
      const single = { kind: "course" as const, stages: [{ administrations: [member] }] };
      const text = formatSig(single, "long", { locale: "en", realizationMode: "normalized" });
      expect(text.match(/\bcall\b/giu)).toHaveLength(1);
      expect(text).toMatch(affirmativeGuardedCall);
    }
    expect(input).toStrictEqual(saved);
  });

  it.each(forms)("binds each timing option to both complete eye doses in the %s preview", form => {
    const source = "Instill 1 drop in the left eye and 2 drops in the right eye 30 minutes before or 60 minutes after breakfast";
    const input = formOf(parseSig(source), form), saved = structuredClone(input);
    for (const locale of ["en", "th"]) {
      const text = formatSig(input, "long", { locale, realizationMode: "normalized" });
      const options = Array.from(text.matchAll(/\(([^()]*)\)/gu), match => match[1]);
      expect(options).toHaveLength(2);
      const selectedPlans = Array.from(text.matchAll(/\(([^()]*)\)/gu));
      expect(text).toContain(locale === "en" ? "Choose one: " : "เลือกอย่างใดอย่างหนึ่ง: ");
      expect(text.slice(0, selectedPlans[0].index).trim()).toBe(locale === "en" ? "Choose one:" : "เลือกอย่างใดอย่างหนึ่ง:");
      expect(text.slice(selectedPlans[1].index! + selectedPlans[1][0].length).trim()).toMatch(/^[.。]?$/u);
      expect(text.slice(selectedPlans[0].index! + selectedPlans[0][0].length, selectedPlans[1].index).trim())
        .toBe(locale === "en" ? "or" : "หรือ");
      for (const [index, option] of options.entries()) {
        if (locale === "en") {
          const timing = index === 0 ? "30 minutes before breakfast" : "(?:1 hour|60 minutes) after breakfast";
          expect(option).toMatch(new RegExp("\\bInstill\\s+(?<![\\d.])1\\s+drop\\s+" + timing + "\\s+in the left eye\\b", "iu"));
          expect(option).toMatch(new RegExp("\\bInstill\\s+(?<![\\d.])2\\s+drops\\s+" + timing + "\\s+in the right eye\\b", "iu"));
          expect(Array.from(option.matchAll(new RegExp("\\bInstill\\s+(?<![\\d.])1\\s+drop\\s+" + timing + "\\s+in the left eye\\b", "giu")))).toHaveLength(1);
          expect(Array.from(option.matchAll(new RegExp("\\bInstill\\s+(?<![\\d.])2\\s+drops\\s+" + timing + "\\s+in the right eye\\b", "giu")))).toHaveLength(1);
          expect(option.match(/\bInstill\b/giu)).toHaveLength(2);
          expect(option).toMatch(new RegExp("^Instill 1 drop " + timing + " in the left eye[,;] Instill 2 drops " + timing + " in the right eye$", "iu"));
        } else {
          const timing = index === 0 ? "ก่อนอาหารเช้า\\s*30\\s*นาที" : "หลังอาหารเช้า\\s*(?:1\\s*ชั่วโมง|60\\s*นาที)";
          expect(option).toMatch(new RegExp("หยอดตาซ้าย\\s*ครั้งละ\\s*(?<![\\d.])1\\s*หยด\\s*" + timing, "u"));
          expect(option).toMatch(new RegExp("หยอดตาขวา\\s*ครั้งละ\\s*(?<![\\d.])2\\s*หยด\\s*" + timing, "u"));
          expect(Array.from(option.matchAll(new RegExp("หยอดตาซ้าย\\s*ครั้งละ\\s*(?<![\\d.])1\\s*หยด\\s*" + timing, "gu")))).toHaveLength(1);
          expect(Array.from(option.matchAll(new RegExp("หยอดตาขวา\\s*ครั้งละ\\s*(?<![\\d.])2\\s*หยด\\s*" + timing, "gu")))).toHaveLength(1);
          expect(option.match(/หยอดตา/gu)).toHaveLength(2);
          expect(option).toMatch(new RegExp("^หยอดตาซ้าย ครั้งละ 1 หยด " + timing + "[,;] หยอดตาขวา ครั้งละ 2 หยด " + timing + "$", "u"));
        }
      }
    }
    expect(input).toStrictEqual(saved);
  });

  it.each(forms)("keeps eye-pain observations distinct from generic pain for both choices in %s", form => {
    const source = "Instill 1 drop in both eyes 30 minutes before or 60 minutes after breakfast; if eye pain, omit the right eye.";
    const input = formOf(parseSig(source), form), saved = structuredClone(input);
    const members = importCanonicalCourse(input).stages.flatMap(stage => stage.administrations);
    expect(members).toHaveLength(4);
    for (const [index, clock] of ["07:30", "09:00"].entries()) {
      const choice = members[index].choice!;
      for (const eyePain of [false, true]) {
        const observations = { "eye pain": eyePain, pain: !eyePain };
        const selected = { ...query, alternativeChoices: { [choice.groupId]: choice.branchId },
          evaluateCondition: (condition: Parameters<typeof evaluateMedicationCondition>[0]) =>
            evaluateMedicationCondition(condition, observations) };
        const due = nextDueDosesDetailed(input, selected), firstDay = due.filter(dose => dose.time.startsWith("2027-01-01T"));
        expect(firstDay.map(dose => dose.time)).toEqual(Array(eyePain ? 1 : 2).fill("2027-01-01T" + clock + ":00+00:00"));
        expect(firstDay.map(dose => dose.administration.target?.coding?.[0].code))
          .toEqual(eyePain ? ["1290031003"] : ["1290031003", "1290032005"]);
        expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 1, durationUnit: "d" }))
          .toMatchObject({ totalUnits: eyePain ? 1 : 2, unit: "drop" });
      }
    }
    expect(input).toStrictEqual(saved);
  });
});


describe("FULL622901 complete affirmative SBP call guards", () => {
  it.each(forms)("binds the positive over-100 guard to every Call in %s", form => {
    const source = "Take 1 tablet 30 minutes before or 1 hour after breakfast. If systolic BP is over 100, hold the before-breakfast dose and call the clinic. Swallow whole.";
    const input = formOf(parseSig(source), form), saved = structuredClone(input);
    expect("If SBP is over 100, call the clinic.").toMatch(affirmativeGuardedCall);
    expect("If SBP is over 100, hold the before-breakfast dose and call the clinic.").toMatch(affirmativeGuardedCall);
    expect("Call the clinic if SBP is over 100.").toMatch(affirmativeGuardedCall);
    for (const altered of [
      "If SBP is not over 100, call the clinic.", "If SBP is over 1000, call the clinic.",
      "If SBP is over 100 and below 150, call the clinic.", "If SBP is over 100, do not call the clinic.",
      "Do not call the clinic if SBP is over 100.", "If SBP is over 100, hold the before-breakfast dose and do not call the clinic."
    ]) expect(altered).not.toMatch(affirmativeGuardedCall);
    const members = importCanonicalCourse(input).stages[0].administrations;
    expect(members).toHaveLength(2);
    for (const member of members) {
      const text = formatSig({ kind: "course", stages: [{ administrations: [member] }] }, "long",
        { locale: "en", realizationMode: "normalized" });
      expect(text.match(/\bcall\b/giu)).toHaveLength(1);
      expect(text).toMatch(affirmativeGuardedCall);
    }
    expect(input).toStrictEqual(saved);
  });
});
}


type Root624627Fixture = {
  id: string; kind: "independent-r5";
  input: Parameters<typeof importCanonicalCourse>[0];
  literalR6: Parameters<typeof importCanonicalCourse>[0];
  expectedTrack?: { members: number[]; interval: { value: number; unit: string }; count: number };
  expectedWeekdays?: string[] | null;
  querySets: Array<{ kind: string; options: Parameters<typeof nextDueDoses>[1];
    supply: { durationValue: number; durationUnit: FhirPeriodUnit };
    expectedDue?: string[]; expectedAmounts?: number[]; expectedDueError?: "timing-required"; expectedTotal: number | "timing-required" }>;
};
const root624627Fixtures = [
  {
    "id": "I03 omitted history retains the source day completion",
    "kind": "independent-r5",
    "input": [
      {
        "sequence": 1,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "when": [
              "PCM"
            ],
            "boundsDuration": {
              "value": 1,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            }
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 0
              },
              {
                "url": "sequence",
                "valueInteger": 1
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              }
            ]
          }
        ]
      },
      {
        "sequence": 2,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 2,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 1
              },
              {
                "url": "sequence",
                "valueInteger": 2
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "step",
                "extension": [
                  {
                    "url": "start",
                    "extension": [
                      {
                        "url": "contextCode",
                        "valueCodeableConcept": {
                          "coding": [
                            {
                              "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                              "code": "previous-phase-next-day"
                            }
                          ]
                        }
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      }
    ],
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "when": [
                    "PCM"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "system": "http://unitsofmeasure.org",
                    "code": "d"
                  }
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        },
        {
          "start": {
            "contextCode": {
              "coding": [
                {
                  "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                  "code": "previous-phase-next-day"
                }
              ]
            }
          },
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 2,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "source-day predecessor completion",
        "options": {
          "orderedAt": "2027-01-02T00:00:00Z",
          "from": "2027-01-02T00:00:00Z",
          "timeZone": "UTC",
          "limit": 4,
          "eventClock": {
            "CM": "08:00"
          },
          "mealOffsets": {
            "PCM": 60
          }
        },
        "supply": {
          "durationValue": 3,
          "durationUnit": "d"
        },
        "expectedDue": [
          "2027-01-02T09:00:00+00:00",
          "2027-01-03T08:00:00+00:00",
          "2027-01-04T08:00:00+00:00",
          "2027-01-05T08:00:00+00:00"
        ],
        "expectedAmounts": [
          1,
          2,
          2,
          2
        ],
        "expectedTotal": 5
      }
    ]
  },
  {
    "id": "I03 empty history retains the same source day completion",
    "kind": "independent-r5",
    "input": [
      {
        "sequence": 1,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "when": [
              "PCM"
            ],
            "boundsDuration": {
              "value": 1,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            }
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 0
              },
              {
                "url": "sequence",
                "valueInteger": 1
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              }
            ]
          }
        ]
      },
      {
        "sequence": 2,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 2,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 1
              },
              {
                "url": "sequence",
                "valueInteger": 2
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "step",
                "extension": [
                  {
                    "url": "start",
                    "extension": [
                      {
                        "url": "contextCode",
                        "valueCodeableConcept": {
                          "coding": [
                            {
                              "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                              "code": "previous-phase-next-day"
                            }
                          ]
                        }
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      }
    ],
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "when": [
                    "PCM"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d",
                    "system": "http://unitsofmeasure.org",
                    "code": "d"
                  }
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        },
        {
          "start": {
            "contextCode": {
              "coding": [
                {
                  "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                  "code": "previous-phase-next-day"
                }
              ]
            }
          },
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 2,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "source-day predecessor completion",
        "options": {
          "orderedAt": "2027-01-02T00:00:00Z",
          "from": "2027-01-02T00:00:00Z",
          "timeZone": "UTC",
          "limit": 4,
          "eventClock": {
            "CM": "08:00"
          },
          "mealOffsets": {
            "PCM": 60
          },
          "priorDoseTimes": []
        },
        "supply": {
          "durationValue": 3,
          "durationUnit": "d"
        },
        "expectedDue": [
          "2027-01-02T09:00:00+00:00",
          "2027-01-03T08:00:00+00:00",
          "2027-01-04T08:00:00+00:00",
          "2027-01-05T08:00:00+00:00"
        ],
        "expectedAmounts": [
          1,
          2,
          2,
          2
        ],
        "expectedTotal": 5
      }
    ]
  },
  {
    "id": "I04 moved prelude monday to thursday",
    "kind": "independent-r5",
    "input": [
      {
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ],
            "count": 2,
            "dayOfWeek": [
              "mon"
            ]
          }
        },
        "sequence": 1,
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 0
              },
              {
                "url": "sequence",
                "valueInteger": 1
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "course",
                "extension": [
                  {
                    "url": "modifierExtension",
                    "extension": [
                      {
                        "url": "urn:ezmedicationinput:StructureDefinition:medication-track-cycle",
                        "extension": [
                          {
                            "url": "interval",
                            "valueQuantity": {
                              "value": 31,
                              "unit": "d",
                              "code": "d",
                              "system": "http://unitsofmeasure.org"
                            }
                          },
                          {
                            "url": "sourceMember",
                            "valueInteger": 1
                          },
                          {
                            "url": "count",
                            "valueInteger": 2
                          }
                        ]
                      }
                    ]
                  }
                ]
              },
              {
                "url": "context",
                "valueString": "root624627-I04-moved-prelude-monday-to-thursday"
              }
            ]
          }
        ]
      },
      {
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 10,
              "unit": "tab"
            }
          }
        ],
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "12:00:00"
            ],
            "boundsDuration": {
              "value": 1,
              "unit": "d"
            }
          }
        },
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-parallel-component-phase-origin",
            "extension": [
              {
                "url": "sourceMember",
                "valueInteger": 1
              }
            ]
          },
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 1
              },
              {
                "url": "sequence",
                "valueInteger": 2
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "context",
                "valueString": "root624627-I04-moved-prelude-monday-to-thursday"
              }
            ]
          }
        ],
        "sequence": 2
      }
    ],
    "literalR6": {
      "modifierExtension": [
        {
          "url": "urn:ezmedicationinput:StructureDefinition:medication-track-cycle",
          "extension": [
            {
              "url": "interval",
              "valueQuantity": {
                "value": 31,
                "unit": "d",
                "code": "d",
                "system": "http://unitsofmeasure.org"
              }
            },
            {
              "url": "sourceMember",
              "valueInteger": 1
            },
            {
              "url": "count",
              "valueInteger": 2
            }
          ]
        }
      ],
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ],
                  "count": 2,
                  "dayOfWeek": [
                    "mon"
                  ]
                }
              }
            }
          ]
        },
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 10,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "12:00:00"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d"
                  }
                }
              },
              "modifierExtension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-parallel-component-phase-origin",
                  "extension": [
                    {
                      "url": "sourceMember",
                      "valueInteger": 1
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "expectedTrack": {
      "members": [
        1
      ],
      "interval": {
        "value": 31,
        "unit": "d"
      },
      "count": 2
    },
    "expectedWeekdays": [
      "mon"
    ],
    "querySets": [
      {
        "kind": "moved independent prelude scheduling and supply",
        "options": {
          "orderedAt": "2027-01-04T00:00:00Z",
          "from": "2027-01-04T00:00:00Z",
          "timeZone": "UTC",
          "limit": 8
        },
        "supply": {
          "durationValue": 60,
          "durationUnit": "d"
        },
        "expectedDue": [
          "2027-01-04T08:00:00+00:00",
          "2027-01-11T08:00:00+00:00",
          "2027-01-11T12:00:00+00:00",
          "2027-02-15T12:00:00+00:00"
        ],
        "expectedAmounts": [
          1,
          1,
          10,
          10
        ],
        "expectedTotal": 22
      }
    ]
  },
  {
    "id": "I04 moved prelude sunday to monday",
    "kind": "independent-r5",
    "input": [
      {
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ],
            "count": 2,
            "dayOfWeek": [
              "mon"
            ]
          }
        },
        "sequence": 1,
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 0
              },
              {
                "url": "sequence",
                "valueInteger": 1
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "course",
                "extension": [
                  {
                    "url": "modifierExtension",
                    "extension": [
                      {
                        "url": "urn:ezmedicationinput:StructureDefinition:medication-track-cycle",
                        "extension": [
                          {
                            "url": "interval",
                            "valueQuantity": {
                              "value": 29,
                              "unit": "d",
                              "code": "d",
                              "system": "http://unitsofmeasure.org"
                            }
                          },
                          {
                            "url": "sourceMember",
                            "valueInteger": 1
                          },
                          {
                            "url": "count",
                            "valueInteger": 2
                          }
                        ]
                      }
                    ]
                  }
                ]
              },
              {
                "url": "context",
                "valueString": "root624627-I04-moved-prelude-sunday-to-monday"
              }
            ]
          }
        ]
      },
      {
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 10,
              "unit": "tab"
            }
          }
        ],
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "12:00:00"
            ],
            "boundsDuration": {
              "value": 1,
              "unit": "d"
            }
          }
        },
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-parallel-component-phase-origin",
            "extension": [
              {
                "url": "sourceMember",
                "valueInteger": 1
              }
            ]
          },
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 1
              },
              {
                "url": "sequence",
                "valueInteger": 2
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "context",
                "valueString": "root624627-I04-moved-prelude-sunday-to-monday"
              }
            ]
          }
        ],
        "sequence": 2
      }
    ],
    "literalR6": {
      "modifierExtension": [
        {
          "url": "urn:ezmedicationinput:StructureDefinition:medication-track-cycle",
          "extension": [
            {
              "url": "interval",
              "valueQuantity": {
                "value": 29,
                "unit": "d",
                "code": "d",
                "system": "http://unitsofmeasure.org"
              }
            },
            {
              "url": "sourceMember",
              "valueInteger": 1
            },
            {
              "url": "count",
              "valueInteger": 2
            }
          ]
        }
      ],
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ],
                  "count": 2,
                  "dayOfWeek": [
                    "mon"
                  ]
                }
              }
            }
          ]
        },
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 10,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "12:00:00"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d"
                  }
                }
              },
              "modifierExtension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-parallel-component-phase-origin",
                  "extension": [
                    {
                      "url": "sourceMember",
                      "valueInteger": 1
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "expectedTrack": {
      "members": [
        1
      ],
      "interval": {
        "value": 29,
        "unit": "d"
      },
      "count": 2
    },
    "expectedWeekdays": [
      "mon"
    ],
    "querySets": [
      {
        "kind": "moved independent prelude scheduling and supply",
        "options": {
          "orderedAt": "2027-01-03T00:00:00Z",
          "from": "2027-01-03T00:00:00Z",
          "timeZone": "UTC",
          "limit": 8
        },
        "supply": {
          "durationValue": 60,
          "durationUnit": "d"
        },
        "expectedDue": [
          "2027-01-04T08:00:00+00:00",
          "2027-01-11T08:00:00+00:00",
          "2027-01-11T12:00:00+00:00",
          "2027-02-08T12:00:00+00:00"
        ],
        "expectedAmounts": [
          1,
          1,
          10,
          10
        ],
        "expectedTotal": 22
      }
    ]
  },
  {
    "id": "I04 moved prelude unfiltered count control",
    "kind": "independent-r5",
    "input": [
      {
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ],
            "count": 2
          }
        },
        "sequence": 1,
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 0
              },
              {
                "url": "sequence",
                "valueInteger": 1
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "course",
                "extension": [
                  {
                    "url": "modifierExtension",
                    "extension": [
                      {
                        "url": "urn:ezmedicationinput:StructureDefinition:medication-track-cycle",
                        "extension": [
                          {
                            "url": "interval",
                            "valueQuantity": {
                              "value": 31,
                              "unit": "d",
                              "code": "d",
                              "system": "http://unitsofmeasure.org"
                            }
                          },
                          {
                            "url": "sourceMember",
                            "valueInteger": 1
                          },
                          {
                            "url": "count",
                            "valueInteger": 2
                          }
                        ]
                      }
                    ]
                  }
                ]
              },
              {
                "url": "context",
                "valueString": "root624627-I04-moved-prelude-unfiltered-count-control"
              }
            ]
          }
        ]
      },
      {
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 10,
              "unit": "tab"
            }
          }
        ],
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "12:00:00"
            ],
            "boundsDuration": {
              "value": 1,
              "unit": "d"
            }
          }
        },
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-parallel-component-phase-origin",
            "extension": [
              {
                "url": "sourceMember",
                "valueInteger": 1
              }
            ]
          },
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 1
              },
              {
                "url": "sequence",
                "valueInteger": 2
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "context",
                "valueString": "root624627-I04-moved-prelude-unfiltered-count-control"
              }
            ]
          }
        ],
        "sequence": 2
      }
    ],
    "literalR6": {
      "modifierExtension": [
        {
          "url": "urn:ezmedicationinput:StructureDefinition:medication-track-cycle",
          "extension": [
            {
              "url": "interval",
              "valueQuantity": {
                "value": 31,
                "unit": "d",
                "code": "d",
                "system": "http://unitsofmeasure.org"
              }
            },
            {
              "url": "sourceMember",
              "valueInteger": 1
            },
            {
              "url": "count",
              "valueInteger": 2
            }
          ]
        }
      ],
      "step": [
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ],
                  "count": 2
                }
              }
            }
          ]
        },
        {
          "component": [
            {
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 10,
                    "unit": "tab"
                  }
                }
              ],
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "12:00:00"
                  ],
                  "boundsDuration": {
                    "value": 1,
                    "unit": "d"
                  }
                }
              },
              "modifierExtension": [
                {
                  "url": "urn:ezmedicationinput:StructureDefinition:medication-parallel-component-phase-origin",
                  "extension": [
                    {
                      "url": "sourceMember",
                      "valueInteger": 1
                    }
                  ]
                }
              ]
            }
          ]
        }
      ]
    },
    "expectedTrack": {
      "members": [
        1
      ],
      "interval": {
        "value": 31,
        "unit": "d"
      },
      "count": 2
    },
    "expectedWeekdays": null,
    "querySets": [
      {
        "kind": "moved independent prelude scheduling and supply",
        "options": {
          "orderedAt": "2027-01-04T00:00:00Z",
          "from": "2027-01-04T00:00:00Z",
          "timeZone": "UTC",
          "limit": 8
        },
        "supply": {
          "durationValue": 60,
          "durationUnit": "d"
        },
        "expectedDue": [
          "2027-01-04T08:00:00+00:00",
          "2027-01-05T08:00:00+00:00",
          "2027-01-05T12:00:00+00:00",
          "2027-02-05T12:00:00+00:00"
        ],
        "expectedAmounts": [
          1,
          1,
          10,
          10
        ],
        "expectedTotal": 22
      }
    ]
  },
  {
    "id": "B01 daily year course retains its first requested dose",
    "kind": "independent-r5",
    "input": [
      {
        "sequence": 1,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "boundsDuration": {
              "value": 365,
              "unit": "d",
              "system": "http://unitsofmeasure.org",
              "code": "d"
            },
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 1,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 0
              },
              {
                "url": "sequence",
                "valueInteger": 1
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              }
            ]
          }
        ]
      },
      {
        "sequence": 2,
        "timing": {
          "repeat": {
            "frequency": 1,
            "period": 1,
            "periodUnit": "d",
            "timeOfDay": [
              "08:00:00"
            ]
          }
        },
        "doseAndRate": [
          {
            "doseQuantity": {
              "value": 2,
              "unit": "tab"
            }
          }
        ],
        "modifierExtension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-r6-course-details",
            "extension": [
              {
                "url": "rowIndex",
                "valueInteger": 1
              },
              {
                "url": "sequence",
                "valueInteger": 2
              },
              {
                "url": "stepCount",
                "valueInteger": 2
              },
              {
                "url": "countScope",
                "valueCode": "step"
              },
              {
                "url": "step",
                "extension": [
                  {
                    "url": "start",
                    "extension": [
                      {
                        "url": "contextCode",
                        "valueCodeableConcept": {
                          "coding": [
                            {
                              "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                              "code": "previous-phase-next-day"
                            }
                          ]
                        }
                      }
                    ]
                  }
                ]
              }
            ]
          }
        ]
      }
    ],
    "literalR6": {
      "step": [
        {
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "boundsDuration": {
                    "value": 365,
                    "unit": "d",
                    "system": "http://unitsofmeasure.org",
                    "code": "d"
                  },
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 1,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        },
        {
          "start": {
            "contextCode": {
              "coding": [
                {
                  "system": "urn:ezmedicationinput:CodeSystem:course-phase-event",
                  "code": "previous-phase-next-day"
                }
              ]
            }
          },
          "component": [
            {
              "timing": {
                "repeat": {
                  "frequency": 1,
                  "period": 1,
                  "periodUnit": "d",
                  "timeOfDay": [
                    "08:00:00"
                  ]
                }
              },
              "doseAndRate": [
                {
                  "doseQuantity": {
                    "value": 2,
                    "unit": "tab"
                  }
                }
              ]
            }
          ]
        }
      ]
    },
    "querySets": [
      {
        "kind": "source-day predecessor completion",
        "options": {
          "orderedAt": "2027-01-02T00:00:00Z",
          "from": "2027-01-02T00:00:00Z",
          "timeZone": "UTC",
          "limit": 1
        },
        "supply": {
          "durationValue": 3,
          "durationUnit": "d"
        },
        "expectedDue": [
          "2027-01-02T08:00:00+00:00"
        ],
        "expectedAmounts": [
          1
        ],
        "expectedTotal": 3
      }
    ]
  }
] as unknown as Root624627Fixture[];
describe("FULL624627 root completion and calendar ownership", () => {
  for (const fixture of root624627Fixtures) it.each(forms)(fixture.id + " in %s", form => {
    const input = form === "native" ? importCanonicalCourse(fresh(fixture.input))
      : form === "r5" ? fresh(fixture.input) : fresh(fixture.literalR6);
    const before = structuredClone(input), course = importCanonicalCourse(input), courseBefore = structuredClone(course);
    if (fixture.expectedTrack) {
      expect(course.trackCycles).toStrictEqual([{
        ...fixture.expectedTrack,
        interval: { ...fixture.expectedTrack.interval, code: "d", system: "http://unitsofmeasure.org" }
      }]);
      expect(course.stages[0].administrations[0].schedule?.recurrence?.dayOfWeek)
        .toEqual(fixture.expectedWeekdays ?? undefined);
      expect(course.stages[0].administrations[0].schedule?.recurrence?.count).toBe(2);
    }
    for (const query of fixture.querySets) {
      const options = structuredClone(query.options), optionsBefore = structuredClone(options);
      const supply = structuredClone(query.supply), supplyBefore = structuredClone(supply);
      if (query.expectedDueError) {
        expect(() => nextDueDoses(input, options))
          .toThrow(expect.objectContaining({ code: query.expectedDueError }));
        expect(() => Q901.nextDueDosesDetailed(input, options))
          .toThrow(expect.objectContaining({ code: query.expectedDueError }));
      } else {
        expect(nextDueDoses(input, options)).toEqual(query.expectedDue);
        expect(Q901.nextDueDosesDetailed(input, options).map(dose => ({
          time: dose.time, value: dose.administration.amounts?.[0].quantity.value,
          unit: dose.administration.amounts?.[0].quantity.unit
        }))).toEqual(query.expectedDue!.map((time, index) => ({
          time, value: query.expectedAmounts![index], unit: "tab"
        })));
      }
      const total = () => calculateTotalUnits({ dosage: input, ...options, ...supply });
      if (query.expectedTotal === "timing-required")
        expect(total).toThrow(expect.objectContaining({ code: "timing-required" }));
      else expect(total()).toMatchObject({ totalUnits: query.expectedTotal, unit: "tab" });
      expect(options).toStrictEqual(optionsBefore);
      expect(supply).toStrictEqual(supplyBefore);
    }
    expect(input).toStrictEqual(before);
    expect(course).toStrictEqual(courseBefore);
  });
});

import * as Review624627B02 from "../src/index";

const expectedPersistenceWording = {
  en: {
    long: "Take 1 tablet orally once daily only if rash persists or itching persists.",
    short: "1 tab PO 1x/d only if rash persists or itching persists."
  },
  th: {
    long: "รับประทานครั้งละ 1 เม็ด วันละครั้ง เฉพาะเมื่อ ยังมีผื่น หรือ ยังคัน.",
    short: "1 เม็ด PO วันละครั้ง เฉพาะเมื่อ ยังมีผื่น หรือ ยังคัน."
  }
};

describe("FULL624627 exact configured persistence finding identity", () => {
  for (const configured of [true, false]) it(
    "keeps complete persistence wording with " + (configured ? "the exact configured finding" : "the stock finding"),
    () => {
      const source = "Take 1 tablet daily only when rash persists or itching persists";
      const coding = { system: "urn:clinic:findings", code: "persistent-rash", display: "Clinic persistent rash" };
      const options = configured ? { prnReasonMap: { "rash persists": { text: "rash persists", coding } } } : undefined;
      const parsed = Review624627B02.parseSig(source, options);
      const inputs = [
        parsed.meta.canonical.course!,
        JSON.parse(JSON.stringify(Review624627B02.toFhirR5Dosages(parsed.fhir, parsed.course))),
        JSON.parse(JSON.stringify(parsed.fhirNext))
      ];
      const original = structuredClone({ parsed, inputs, options });
      const expected = configured ? coding : {
        system: "http://snomed.info/sct", code: "271807003", display: "Eruption of skin"
      };
      for (const input of inputs) {
        const course = Review624627B02.importCanonicalCourse(input);
        const before = structuredClone(course);
        const predicate = course.stages[0].administrations[0].predicate;
        if (!predicate || predicate.kind !== "any") throw new Error("Expected the complete selected Boolean persistence guard");
        const first = predicate.conditions[0];
        if (first.kind !== "state") throw new Error("Expected the selected rash state");
        expect(first).toMatchObject({ name: "rash persists", text: "rash persists", expected: true });
        expect(first.wording).toMatchObject({ text: "rash persists", aspect: "persists", coding: expected });
        expect(first.wording?.codings?.map(value => ({ system: value.system, code: value.code })))
          .toStrictEqual([{ system: expected.system, code: expected.code }]);
        expect(predicate.conditions).toHaveLength(2);
        for (const state of predicate.conditions) {
          if (state.kind !== "state") throw new Error("Expected the selected persistence state");
          expect(state.wording?.aspect).toBe("persists");
          expect(state.wording?.components?.filter(part => part.role === "qualifier"))
            .toEqual([{ role: "qualifier", text: "Persistence (finding)" }]);
        }
        if (configured) expect(first.finding).toStrictEqual(coding);
        else expect(first.finding).toBeUndefined();
        for (const rash of [false, true]) for (const itching of [false, true])
          expect(Review624627B02.evaluateMedicationCondition(predicate, {
            "rash persists": rash, "itching persists": itching
          })).toBe(rash || itching);
        for (const locale of ["en", "th"] as const) for (const style of ["long", "short"] as const)
          expect(Review624627B02.formatSig(input, style, { locale })).toBe(expectedPersistenceWording[locale][style]);
        expect(course).toStrictEqual(before);
      }
      expect({ parsed, inputs, options }).toStrictEqual(original);
    }
  );
});


describe("Scalar supply native-date key equivalence", () => {
  it("deduplicates configured BID submillisecond clock aliases in one day", () => {
    const dosage: FhirDosage = {
      "doseAndRate": [
        {
          "doseQuantity": {
            "value": 1,
            "unit": "tab"
          }
        }
      ],
      "timing": {
        "code": {
          "coding": [
            {
              "system": "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation",
              "code": "BID"
            }
          ]
        },
        "repeat": {
          "frequency": 2,
          "period": 1,
          "periodUnit": FhirPeriodUnit.Day
        }
      }
    };
    const options = {
      ...{
        "from": "2027-01-01T00:00:00Z",
        "orderedAt": "2027-01-01T00:00:00Z",
        "timeZone": "UTC",
        "limit": 2,
        "frequencyDefaults": {
          "byCode": {
            "BID": [
              "08:00:00.0001",
              "08:00:00.0002"
            ]
          }
        }
      },
      dosage,
      durationValue: 1,
      durationUnit: "d" as const,
    };
    const before = structuredClone({ dosage, options });
    expect(calculateTotalUnits(options)).toStrictEqual({ totalUnits: 1, unit: "tab" });
    expect({ dosage, options }).toStrictEqual(before);
  });
});

describe("FULL625031 coordinated persistence finding identity", () => {
  for (const configured of [true, false]) it(
    "keeps shared persistence wording with " + (configured ? "the exact configured finding" : "the stock finding"),
    () => {
      const source = "Take 1 tablet daily only when rash or itching persists";
      const coding = { system: "urn:clinic:findings", code: "clinic-rash", display: "Clinic rash" };
      const options = configured ? { prnReasonMap: { rash: { text: "rash", coding } } } : undefined;
      const parsed = Review624627B02.parseSig(source, options);
      const inputs = [
        parsed.meta.canonical.course!,
        JSON.parse(JSON.stringify(Review624627B02.toFhirR5Dosages(parsed.fhir, parsed.course))),
        JSON.parse(JSON.stringify(parsed.fhirNext))
      ];
      const original = structuredClone({ parsed, inputs, options });
      const expected = configured ? coding : {
        system: "http://snomed.info/sct", code: "271807003", display: "Eruption of skin"
      };
      for (const input of inputs) {
        const course = Review624627B02.importCanonicalCourse(input);
        const before = structuredClone(course);
        const predicate = course.stages[0].administrations[0].predicate;
        if (!predicate || predicate.kind !== "any") throw new Error("Expected the complete selected Boolean persistence guard");
        const first = predicate.conditions[0];
        if (first.kind !== "state") throw new Error("Expected the selected rash state");
        expect(first).toMatchObject({ name: "rash persists", text: "rash", expected: true });
        expect(first.wording).toMatchObject({ text: "rash", aspect: "persists", coding: expected });
        expect(first.wording?.codings?.map(value => ({ system: value.system, code: value.code })))
          .toStrictEqual([{ system: expected.system, code: expected.code }]);
        expect(predicate.conditions).toHaveLength(2);
        for (const state of predicate.conditions) {
          if (state.kind !== "state") throw new Error("Expected the selected persistence state");
          expect(state.wording?.aspect).toBe("persists");
          expect(state.wording?.components?.filter(part => part.role === "qualifier"))
            .toEqual([{ role: "qualifier", text: "Persistence (finding)" }]);
        }
        expect(first.finding).toStrictEqual(expected);
        for (const rash of [false, true]) for (const itching of [false, true])
          expect(Review624627B02.evaluateMedicationCondition(predicate, {
            "rash persists": rash, "itching persists": itching
          })).toBe(rash || itching);
        for (const locale of ["en", "th"] as const) for (const style of ["long", "short"] as const)
          expect(Review624627B02.formatSig(input, style, { locale })).toBe(expectedPersistenceWording[locale][style]);
        expect(course).toStrictEqual(before);
      }
      expect({ parsed, inputs, options }).toStrictEqual(original);
    }
  );
});










const root625429IndependentClock = {
  "id": "B12 distinct breakfast range preserves the independent 08:00 clock",
  "kind": "independent-r5",
  "input": {
    "doseAndRate": [
      {
        "doseQuantity": {
          "value": 1,
          "unit": "tab"
        }
      }
    ],
    "timing": {
      "repeat": {
        "when": [
          "PCM"
        ],
        "boundsDuration": {
          "value": 1,
          "unit": "d",
          "code": "d",
          "system": "http://unitsofmeasure.org"
        },
        "extension": [
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-min",
            "valueInteger": 30
          },
          {
            "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-max",
            "valueInteger": 60
          }
        ],
        "timeOfDay": [
          "08:00:00"
        ]
      }
    }
  },
  "literalR6": {
    "step": [
      {
        "component": [
          {
            "doseAndRate": [
              {
                "doseQuantity": {
                  "value": 1,
                  "unit": "tab"
                }
              }
            ],
            "timing": {
              "repeat": {
                "when": [
                  "PCM"
                ],
                "boundsDuration": {
                  "value": 1,
                  "unit": "d",
                  "code": "d",
                  "system": "http://unitsofmeasure.org"
                },
                "extension": [
                  {
                    "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-min",
                    "valueInteger": 30
                  },
                  {
                    "url": "urn:ezmedicationinput:StructureDefinition:medication-timing-offset-max",
                    "valueInteger": 60
                  }
                ],
                "timeOfDay": [
                  "08:00:00"
                ]
              }
            }
          }
        ]
      }
    ]
  },
  "querySets": [
    {
      "kind": "complete due/detail/supply",
      "options": {
        "orderedAt": "2027-01-02T00:00:00Z",
        "from": "2027-01-02T00:00:00Z",
        "timeZone": "UTC",
        "limit": 6,
        "eventClock": {
          "CM": "06:00"
        }
      },
      "supply": {
        "durationValue": 3,
        "durationUnit": "d"
      }
    }
  ],
  "expectedDue": [
    "2027-01-02T08:00:00+00:00"
  ],
  "expectedTotal": "timing-required"
} as unknown as Root623865Fixture;
describe("FULL6254296665 distinct independent clock ownership", () => {
  it.each(forms)("B12 keeps 08:00 separate from the breakfast range in %s", form => {
    const fixture = root625429IndependentClock;
    const input = form === "native" ? importCanonicalCourse(fresh(fixture.input!))
      : form === "r5" ? fresh(fixture.input!) : fresh(fixture.literalR6!);
    const query = fixture.querySets[0], options = fresh(query.options);
    const before = structuredClone({ input, options });
    const recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence;
    expect(recurrence).toMatchObject({
      anchors: ["PCM"], clocks: ["08:00:00"], offsetMin: 30, offsetMax: 60
    });
    expect(options.eventClock).toEqual({ CM: "06:00" });
    expect(nextDueDoses(input, options)).toEqual(["2027-01-02T08:00:00+00:00"]);
    expect(Q901.nextDueDosesDetailed(input, options).map(dose => ({
      time: dose.time, value: dose.administration.amounts?.[0].quantity.value,
      unit: dose.administration.amounts?.[0].quantity.unit
    }))).toEqual([{ time: "2027-01-02T08:00:00+00:00", value: 1, unit: "tab" }]);
    expect(() => calculateTotalUnits({ dosage: input, ...options, ...query.supply }))
      .toThrowError(expect.objectContaining({ code: "timing-required" }));
    expect({ input, options }).toStrictEqual(before);
  });
});

import * as Release626717 from "../src/index";

type Release626717Input = Parameters<typeof Release626717.formatSig>[0];
type Release626717Fixture = {
  id: string;
  finding: string;
  r5?: Release626717.FhirDosage[];
  r6?: Release626717.FhirR6DosageInstruction;
  source?: string;
  parseOptions?: Parameters<typeof Release626717.parseSig>[1];
  formatOptions?: Release626717.FormatOptions;
  callbackDefaults?: boolean;
  callbackOptions?: Release626717.FormatOptions;
  queryOptions?: Parameters<typeof Release626717.nextDueDoses>[1];
  prnPair?: {
    r5: Release626717.FhirDosage[];
    r6: Release626717.FhirR6DosageInstruction;
    options?: Parameters<typeof Release626717.compareDosages>[2];
  };
  expected: Record<string, unknown>;
};
function release626717Views(fixture: Release626717Fixture): Array<{
  kind: "native" | "R5" | "R6"; input: Release626717Input;
}> {
  if (fixture.r5) return [
    { kind: "native", input: Release626717.importCanonicalCourse(structuredClone(fixture.r5)) },
    { kind: "R5", input: structuredClone(fixture.r5) },
    { kind: "R6", input: structuredClone(fixture.r6!) }
  ];
  return [
    { kind: "native", input: Release626717.importCanonicalCourse(structuredClone(fixture.r6!)) },
    { kind: "R5", input: Release626717.toFhirR5Dosages(structuredClone(fixture.r6!)) },
    { kind: "R6", input: structuredClone(fixture.r6!) }
  ];
}
const release626717Cases: Release626717Fixture[] = JSON.parse("[{\"id\":\"I02-onset-versus-presence\",\"finding\":\"I02\",\"r5\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"modifierExtension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-conditional-dose\",\"extension\":[{\"url\":\"predicate\",\"extension\":[{\"url\":\"kind\",\"valueCode\":\"state\"},{\"url\":\"name\",\"valueString\":\"rash develops\"},{\"url\":\"text\",\"valueString\":\"rash develops\"},{\"url\":\"expected\",\"valueBoolean\":true},{\"url\":\"finding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}},{\"url\":\"wording\",\"extension\":[{\"url\":\"role\",\"valueCode\":\"condition\"},{\"url\":\"text\",\"valueString\":\"rash develops\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}}]}]}]}]}],\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"condition\":[{\"code\":{\"coding\":[{\"system\":\"http://hl7.org/fhir/CodeSystem/dosage-condition-code\",\"code\":\"problem-presents\",\"display\":\"Problem Presents\"}]},\"details\":{\"text\":\"rash develops\",\"coding\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}]},\"operation\":\"eq\",\"valueBoolean\":true,\"text\":\"rash develops\",\"extension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic\",\"extension\":[{\"url\":\"predicate\",\"extension\":[{\"url\":\"kind\",\"valueCode\":\"state\"},{\"url\":\"name\",\"valueString\":\"rash develops\"},{\"url\":\"text\",\"valueString\":\"rash develops\"},{\"url\":\"expected\",\"valueBoolean\":true},{\"url\":\"finding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}},{\"url\":\"wording\",\"extension\":[{\"url\":\"role\",\"valueCode\":\"condition\"},{\"url\":\"text\",\"valueString\":\"rash develops\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}}]}]}]}]}]}]}]},\"prnPair\":{\"r5\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"modifierExtension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-conditional-dose\",\"extension\":[{\"url\":\"predicate\",\"extension\":[{\"url\":\"kind\",\"valueCode\":\"state\"},{\"url\":\"name\",\"valueString\":\"rash\"},{\"url\":\"text\",\"valueString\":\"rash\"},{\"url\":\"expected\",\"valueBoolean\":true},{\"url\":\"finding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}},{\"url\":\"wording\",\"extension\":[{\"url\":\"role\",\"valueCode\":\"condition\"},{\"url\":\"text\",\"valueString\":\"rash\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}}]}]}]}]}],\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"condition\":[{\"code\":{\"coding\":[{\"system\":\"http://hl7.org/fhir/CodeSystem/dosage-condition-code\",\"code\":\"problem-presents\",\"display\":\"Problem Presents\"}]},\"details\":{\"text\":\"rash\",\"coding\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}]},\"operation\":\"eq\",\"valueBoolean\":true,\"text\":\"rash\",\"extension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic\",\"extension\":[{\"url\":\"predicate\",\"extension\":[{\"url\":\"kind\",\"valueCode\":\"state\"},{\"url\":\"name\",\"valueString\":\"rash\"},{\"url\":\"text\",\"valueString\":\"rash\"},{\"url\":\"expected\",\"valueBoolean\":true},{\"url\":\"finding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}},{\"url\":\"wording\",\"extension\":[{\"url\":\"role\",\"valueCode\":\"condition\"},{\"url\":\"text\",\"valueString\":\"rash\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}}]}]}]}]}]}]}]},\"options\":{\"mode\":\"clinical\"}},\"expected\":{\"kind\":\"typed-state-comparison\",\"equivalent\":false,\"left\":{\"kind\":\"state\",\"name\":\"rash develops\",\"text\":\"rash develops\",\"expected\":true,\"finding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"},\"wording\":{\"role\":\"condition\",\"text\":\"rash develops\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}}},\"right\":{\"kind\":\"state\",\"name\":\"rash\",\"text\":\"rash\",\"expected\":true,\"finding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"},\"wording\":{\"role\":\"condition\",\"text\":\"rash\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}}},\"observationKeys\":[\"rash develops\",\"rash\"],\"independentOracle\":\"Onset is a different observation from presence; registered translations of the same unqualified finding retain the existing comparison contract.\"}},{\"id\":\"I02-registered-translated-finding-control\",\"finding\":\"I02\",\"r5\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"modifierExtension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-conditional-dose\",\"extension\":[{\"url\":\"predicate\",\"extension\":[{\"url\":\"kind\",\"valueCode\":\"state\"},{\"url\":\"name\",\"valueString\":\"rash\"},{\"url\":\"text\",\"valueString\":\"rash\"},{\"url\":\"expected\",\"valueBoolean\":true},{\"url\":\"finding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}},{\"url\":\"wording\",\"extension\":[{\"url\":\"role\",\"valueCode\":\"condition\"},{\"url\":\"text\",\"valueString\":\"rash\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}}]}]}]}]}],\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"condition\":[{\"code\":{\"coding\":[{\"system\":\"http://hl7.org/fhir/CodeSystem/dosage-condition-code\",\"code\":\"problem-presents\",\"display\":\"Problem Presents\"}]},\"details\":{\"text\":\"rash\",\"coding\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}]},\"operation\":\"eq\",\"valueBoolean\":true,\"text\":\"rash\",\"extension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic\",\"extension\":[{\"url\":\"predicate\",\"extension\":[{\"url\":\"kind\",\"valueCode\":\"state\"},{\"url\":\"name\",\"valueString\":\"rash\"},{\"url\":\"text\",\"valueString\":\"rash\"},{\"url\":\"expected\",\"valueBoolean\":true},{\"url\":\"finding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}},{\"url\":\"wording\",\"extension\":[{\"url\":\"role\",\"valueCode\":\"condition\"},{\"url\":\"text\",\"valueString\":\"rash\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}}]}]}]}]}]}]}]},\"prnPair\":{\"r5\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"modifierExtension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-conditional-dose\",\"extension\":[{\"url\":\"predicate\",\"extension\":[{\"url\":\"kind\",\"valueCode\":\"state\"},{\"url\":\"name\",\"valueString\":\"ผื่น\"},{\"url\":\"text\",\"valueString\":\"ผื่น\"},{\"url\":\"expected\",\"valueBoolean\":true},{\"url\":\"finding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}},{\"url\":\"wording\",\"extension\":[{\"url\":\"role\",\"valueCode\":\"condition\"},{\"url\":\"text\",\"valueString\":\"ผื่น\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}}]}]}]}]}],\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"condition\":[{\"code\":{\"coding\":[{\"system\":\"http://hl7.org/fhir/CodeSystem/dosage-condition-code\",\"code\":\"problem-presents\",\"display\":\"Problem Presents\"}]},\"details\":{\"text\":\"ผื่น\",\"coding\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}]},\"operation\":\"eq\",\"valueBoolean\":true,\"text\":\"ผื่น\",\"extension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic\",\"extension\":[{\"url\":\"predicate\",\"extension\":[{\"url\":\"kind\",\"valueCode\":\"state\"},{\"url\":\"name\",\"valueString\":\"ผื่น\"},{\"url\":\"text\",\"valueString\":\"ผื่น\"},{\"url\":\"expected\",\"valueBoolean\":true},{\"url\":\"finding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}},{\"url\":\"wording\",\"extension\":[{\"url\":\"role\",\"valueCode\":\"condition\"},{\"url\":\"text\",\"valueString\":\"ผื่น\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}}]}]}]}]}]}]}]},\"options\":{\"mode\":\"clinical\"}},\"expected\":{\"kind\":\"typed-state-comparison\",\"equivalent\":true,\"left\":{\"kind\":\"state\",\"name\":\"rash\",\"text\":\"rash\",\"expected\":true,\"finding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"},\"wording\":{\"role\":\"condition\",\"text\":\"rash\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}}},\"right\":{\"kind\":\"state\",\"name\":\"ผื่น\",\"text\":\"ผื่น\",\"expected\":true,\"finding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"},\"wording\":{\"role\":\"condition\",\"text\":\"ผื่น\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}}},\"observationKeys\":[\"rash\",\"ผื่น\"],\"independentOracle\":\"Onset is a different observation from presence; registered translations of the same unqualified finding retain the existing comparison contract.\"}},{\"id\":\"I02-identical-onset-control\",\"finding\":\"I02\",\"r5\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"modifierExtension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-conditional-dose\",\"extension\":[{\"url\":\"predicate\",\"extension\":[{\"url\":\"kind\",\"valueCode\":\"state\"},{\"url\":\"name\",\"valueString\":\"rash develops\"},{\"url\":\"text\",\"valueString\":\"rash develops\"},{\"url\":\"expected\",\"valueBoolean\":true},{\"url\":\"finding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}},{\"url\":\"wording\",\"extension\":[{\"url\":\"role\",\"valueCode\":\"condition\"},{\"url\":\"text\",\"valueString\":\"rash develops\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}}]}]}]}]}],\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"condition\":[{\"code\":{\"coding\":[{\"system\":\"http://hl7.org/fhir/CodeSystem/dosage-condition-code\",\"code\":\"problem-presents\",\"display\":\"Problem Presents\"}]},\"details\":{\"text\":\"rash develops\",\"coding\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}]},\"operation\":\"eq\",\"valueBoolean\":true,\"text\":\"rash develops\",\"extension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic\",\"extension\":[{\"url\":\"predicate\",\"extension\":[{\"url\":\"kind\",\"valueCode\":\"state\"},{\"url\":\"name\",\"valueString\":\"rash develops\"},{\"url\":\"text\",\"valueString\":\"rash develops\"},{\"url\":\"expected\",\"valueBoolean\":true},{\"url\":\"finding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}},{\"url\":\"wording\",\"extension\":[{\"url\":\"role\",\"valueCode\":\"condition\"},{\"url\":\"text\",\"valueString\":\"rash develops\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}}]}]}]}]}]}]}]},\"prnPair\":{\"r5\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"modifierExtension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-conditional-dose\",\"extension\":[{\"url\":\"predicate\",\"extension\":[{\"url\":\"kind\",\"valueCode\":\"state\"},{\"url\":\"name\",\"valueString\":\"rash develops\"},{\"url\":\"text\",\"valueString\":\"rash develops\"},{\"url\":\"expected\",\"valueBoolean\":true},{\"url\":\"finding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}},{\"url\":\"wording\",\"extension\":[{\"url\":\"role\",\"valueCode\":\"condition\"},{\"url\":\"text\",\"valueString\":\"rash develops\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}}]}]}]}]}],\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"condition\":[{\"code\":{\"coding\":[{\"system\":\"http://hl7.org/fhir/CodeSystem/dosage-condition-code\",\"code\":\"problem-presents\",\"display\":\"Problem Presents\"}]},\"details\":{\"text\":\"rash develops\",\"coding\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}]},\"operation\":\"eq\",\"valueBoolean\":true,\"text\":\"rash develops\",\"extension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic\",\"extension\":[{\"url\":\"predicate\",\"extension\":[{\"url\":\"kind\",\"valueCode\":\"state\"},{\"url\":\"name\",\"valueString\":\"rash develops\"},{\"url\":\"text\",\"valueString\":\"rash develops\"},{\"url\":\"expected\",\"valueBoolean\":true},{\"url\":\"finding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}},{\"url\":\"wording\",\"extension\":[{\"url\":\"role\",\"valueCode\":\"condition\"},{\"url\":\"text\",\"valueString\":\"rash develops\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}}]}]}]}]}]}]}]},\"options\":{\"mode\":\"clinical\"}},\"expected\":{\"kind\":\"typed-state-comparison\",\"equivalent\":true,\"left\":{\"kind\":\"state\",\"name\":\"rash develops\",\"text\":\"rash develops\",\"expected\":true,\"finding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"},\"wording\":{\"role\":\"condition\",\"text\":\"rash develops\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}}},\"right\":{\"kind\":\"state\",\"name\":\"rash develops\",\"text\":\"rash develops\",\"expected\":true,\"finding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"},\"wording\":{\"role\":\"condition\",\"text\":\"rash develops\",\"coding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}}},\"observationKeys\":[\"rash develops\",\"rash develops\"],\"independentOracle\":\"Onset is a different observation from presence; registered translations of the same unqualified finding retain the existing comparison contract.\"}},{\"id\":\"I02-unknown-logic-annotation-control\",\"finding\":\"I02\",\"r5\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"modifierExtension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-conditional-dose\",\"extension\":[{\"url\":\"predicate\",\"extension\":[{\"url\":\"kind\",\"valueCode\":\"state\"},{\"url\":\"name\",\"valueString\":\"rash\"},{\"url\":\"text\",\"valueString\":\"rash\"},{\"url\":\"expected\",\"valueBoolean\":true},{\"url\":\"finding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}},{\"url\":\"wording\",\"extension\":[{\"url\":\"role\",\"valueCode\":\"condition\"},{\"url\":\"text\",\"valueString\":\"rash\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}}]}]}]}]}],\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"condition\":[{\"code\":{\"coding\":[{\"system\":\"http://hl7.org/fhir/CodeSystem/dosage-condition-code\",\"code\":\"problem-presents\",\"display\":\"Problem Presents\"}]},\"details\":{\"text\":\"rash\",\"coding\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}]},\"operation\":\"eq\",\"valueBoolean\":true,\"text\":\"rash\",\"extension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic\",\"extension\":[{\"url\":\"predicate\",\"extension\":[{\"url\":\"kind\",\"valueCode\":\"state\"},{\"url\":\"name\",\"valueString\":\"rash\"},{\"url\":\"text\",\"valueString\":\"rash\"},{\"url\":\"expected\",\"valueBoolean\":true},{\"url\":\"finding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}},{\"url\":\"wording\",\"extension\":[{\"url\":\"role\",\"valueCode\":\"condition\"},{\"url\":\"text\",\"valueString\":\"rash\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}}]}]}],\"id\":\"independent-condition-note\"}]}]}]}]},\"prnPair\":{\"r5\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"modifierExtension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-conditional-dose\",\"extension\":[{\"url\":\"predicate\",\"extension\":[{\"url\":\"kind\",\"valueCode\":\"state\"},{\"url\":\"name\",\"valueString\":\"rash\"},{\"url\":\"text\",\"valueString\":\"rash\"},{\"url\":\"expected\",\"valueBoolean\":true},{\"url\":\"finding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}},{\"url\":\"wording\",\"extension\":[{\"url\":\"role\",\"valueCode\":\"condition\"},{\"url\":\"text\",\"valueString\":\"rash\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}}]}]}]}]}],\"r6\":{\"step\":[{\"component\":[{\"method\":{\"text\":\"Take\"},\"timing\":{\"repeat\":{\"frequency\":1,\"period\":1,\"periodUnit\":\"d\",\"timeOfDay\":[\"08:00:00\"]}},\"doseAndRate\":[{\"doseQuantity\":{\"value\":1,\"unit\":\"tab\"}}],\"condition\":[{\"code\":{\"coding\":[{\"system\":\"http://hl7.org/fhir/CodeSystem/dosage-condition-code\",\"code\":\"problem-presents\",\"display\":\"Problem Presents\"}]},\"details\":{\"text\":\"rash\",\"coding\":[{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}]},\"operation\":\"eq\",\"valueBoolean\":true,\"text\":\"rash\",\"extension\":[{\"url\":\"urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic\",\"extension\":[{\"url\":\"predicate\",\"extension\":[{\"url\":\"kind\",\"valueCode\":\"state\"},{\"url\":\"name\",\"valueString\":\"rash\"},{\"url\":\"text\",\"valueString\":\"rash\"},{\"url\":\"expected\",\"valueBoolean\":true},{\"url\":\"finding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}},{\"url\":\"wording\",\"extension\":[{\"url\":\"role\",\"valueCode\":\"condition\"},{\"url\":\"text\",\"valueString\":\"rash\"},{\"url\":\"coding\",\"valueCoding\":{\"system\":\"http://snomed.info/sct\",\"code\":\"271807003\"}}]}]}]}]}]}]}]},\"options\":{\"mode\":\"clinical\"}},\"expected\":{\"kind\":\"retained-unknown-condition-annotation\",\"annotation\":{\"id\":\"independent-condition-note\"},\"r6ClinicalEquivalentMustNotBeTrue\":true}}]");
const release626717Query: NonNullable<Parameters<typeof Release626717.nextDueDoses>[1]> = JSON.parse("{\"orderedAt\":\"2027-01-01T00:00:00Z\",\"from\":\"2027-01-01T00:00:00Z\",\"timeZone\":\"UTC\",\"limit\":6,\"eventClock\":{\"CM\":\"08:00\",\"CV\":\"18:00\",\"HS\":\"22:00\",\"MORN\":\"08:00\"},\"frequencyDefaults\":{\"byFrequency\":{\"freq:1/d\":[\"08:00\"],\"freq:2/d\":[\"08:00\",\"20:00\"]}}}");

describe("FULL626717 typed observation comparison and retained annotations", () => {
  for (const fixture of release626717Cases) it(fixture.id, () => {
    const savedFixture = structuredClone(fixture);
    for (const { kind, input } of release626717Views(fixture)) {
      const other = kind === "native"
        ? Release626717.importCanonicalCourse(structuredClone(fixture.prnPair!.r5))
        : kind === "R5" ? structuredClone(fixture.prnPair!.r5) : structuredClone(fixture.prnPair!.r6);
      const before = structuredClone({ input, other });
      const unknownR6 = fixture.id === "I02-unknown-logic-annotation-control" && kind === "R6";
      const differentState = fixture.id === "I02-onset-versus-presence";
      const expected = unknownR6 || differentState ? "indeterminate" : "equivalent";
      expect(Release626717.compareDosages(input, other, fixture.prnPair!.options).status).toBe(expected);
      expect(Release626717.areDosagesEquivalent(input, other, fixture.prnPair!.options))
        .toBe(expected === "equivalent");
      expect(Release626717.compareDosages(other, input, fixture.prnPair!.options).status).toBe(expected);
      if (fixture.id !== "I02-unknown-logic-annotation-control") {
        const left = Release626717.importCanonicalCourse(input).stages[0].administrations[0].predicate!;
        const right = Release626717.importCanonicalCourse(other).stages[0].administrations[0].predicate!;
        expect(left).toMatchObject(fixture.expected.left);
        expect(right).toMatchObject(fixture.expected.right);
        if (differentState) {
          expect(Release626717.evaluateMedicationCondition(left, { rash: true, "rash develops": false })).toBe(false);
          expect(Release626717.evaluateMedicationCondition(right, { rash: true, "rash develops": false })).toBe(true);
          expect(Release626717.evaluateMedicationCondition(left, { rash: false, "rash develops": true })).toBe(true);
          for (const onset of [false, true]) {
            const patientQuery = {
              ...release626717Query,
              evaluateCondition: (condition: Release626717.MedicationCondition) =>
                Release626717.evaluateMedicationCondition(condition, { rash: true, "rash develops": onset })
            };
            expect(Release626717.calculateTotalUnits({
              dosage: input, ...patientQuery, durationValue: 1, durationUnit: "d"
            }).totalUnits).toBe(onset ? 1 : 0);
          }
        }
      } else if (unknownR6) {
        const differences = Release626717.compareDosages(input, other, fixture.prnPair!.options).differences;
        expect(differences).toContainEqual(expect.objectContaining({
          path: "stages[0].administrations[0].condition[0].extension", reason: "unknown-content"
        }));
        const projected = Release626717.projectCanonicalCourse(Release626717.importCanonicalCourse(input));
        const originalCondition = fixture.r6!.step![0].component![0].condition![0];
        const exportedCondition = projected.fhirNext.step![0].component![0].condition![0];
        const originalNote = originalCondition.extension!.find(extension => extension.id === "independent-condition-note");
        expect(originalNote).toBeDefined();
        expect(exportedCondition.extension?.find(extension => extension.id === "independent-condition-note"))
          .toStrictEqual(originalNote);
      }
      expect({ input, other }).toStrictEqual(before);
    }
    expect(fixture).toStrictEqual(savedFixture);
  });
});

import { cadenceNominalEnd as release628CadenceEnd } from "../src/hpsg/rules/timing-rules";
import { lexInput as release628Lex } from "../src/lexer/lex";

describe("FULL6282200340 complete transition and cadence ownership", () => {
  const day = FhirPeriodUnit.Day, hour = FhirPeriodUnit.Hour;
  const daily = () => ({ frequency: 1, period: 1, periodUnit: day });
  const start = "2027-01-02T00:00:00Z";
  const utc = { orderedAt: start, from: start, timeZone: "UTC", limit: 8 };
  const clip = (value = 1) => ({ value, unit: "d", comparator: "~" as const });
  const first = "2027-01-02T08:00:00+00:00", appointment = "2027-01-04T09:00:00+00:00";
  const views = (course: CanonicalCourse) => {
    const output = Q901.projectCanonicalCourse(course);
    return [course, fresh(output.fhir), fresh(output.fhirNext)];
  };
  const due = (input: ReturnType<typeof views>[number], options: typeof utc & {
    priorDoseTimes?: string[]; priorCount?: number
  }, points: [string, number][], unit: string) => {
    const saved = structuredClone(options);
    expect(nextDueDoses(input, options)).toStrictEqual(points.map(([time]) => time));
    expect(nextDueDosesDetailed(input, options).map(item => [
      item.time, item.administration.amounts?.[0].quantity?.value, item.administration.amounts?.[0].quantity?.unit
    ])).toStrictEqual(points.map(([time, value]) => [time, value, unit]));
    expect(options).toStrictEqual(saved);
  };

  it("I05 keeps the exact January appointment before an unresolved February in either list order", () => {
    for (const reverse of [false, true]) {
      const events = ["2027-01-04T09:00:00Z", "2027-02"];
      if (reverse) events.reverse();
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [{
          kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
          schedule: { recurrence: { ...daily(), clocks: ["08:00:00"], courseLength: clip() } }
        }] },
        { administrations: [{
          kind: "administration", amounts: [{ quantity: { value: 2, unit: "tab" } }],
          schedule: { explicitEvents: events }
        }] }
      ] };
      const original = structuredClone(course);
      for (const input of views(course)) {
        const saved = structuredClone(input);
        expect(importCanonicalCourse(input).stages[1].administrations[0].schedule?.explicitEvents).toEqual(events);
        due(input, utc, [[first, 1], [appointment, 2]], "tab");
        due(input, { ...utc, from: "2027-02-01T00:00:00Z" }, [], "tab");
        expect(calculateTotalUnits({ dosage: input, ...utc, durationValue: 72, durationUnit: hour }))
          .toMatchObject({ totalUnits: 3, unit: "tab" });
        expect(() => calculateTotalUnits({ dosage: input, ...utc, from: "2027-02-01T00:00:00Z",
          durationValue: 24, durationUnit: hour })).toThrowError(expect.objectContaining({ code: "timing-required" }));
        expect(input).toStrictEqual(saved);
      }
      expect(course).toStrictEqual(original);
    }
  });

  it("I06 distinguishes a clipped shared-count subtotal from an unresolved NEXT and disjoint zero", () => {
    const course: CanonicalCourse = { kind: "course", stages: [
      { administrations: [{
        kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
        schedule: { recurrence: { ...daily(), clocks: ["08:00:00"], courseLength: clip(),
          sharedCount: { groupId: "induction", count: 2 } } }
      }] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [{
        kind: "administration", amounts: [{ quantity: { value: 2, unit: "tab" } }],
        schedule: { recurrence: { ...daily(), clocks: ["09:00:00"], count: 1 } }
      }] }
    ] };
    const original = structuredClone(course);
    for (const input of views(course)) {
      const saved = structuredClone(input);
      const supply = (from: string, durationValue: number) => calculateTotalUnits({
        dosage: input, ...utc, from, durationValue, durationUnit: hour
      });
      due(input, utc, [[first, 1]], "tab");
      const known = supply(start, 48);
      expect(known).toMatchObject({ totalUnits: 1, unit: "tab" });
      expect(known.explanation).toContain("Later stages were not counted");
      expect(supply("2027-01-02T12:00:00Z", 12).totalUnits).toBe(0);
      expect(() => supply("2027-01-03T00:00:00Z", 24))
        .toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
      expect(input).toStrictEqual(saved);
    }
    expect(course).toStrictEqual(original);
  });

  it.each(["dated", "parallel", "weekly"] as const)(
    "FULL6288888445 keeps the %s transition unresolved past a clipped induction", kind => {
      const induction = { ...daily(), clocks: ["08:00:00"], courseLength: clip() };
      const course: CanonicalCourse = { kind: "course",
        ...(kind === "weekly" ? { cycleCount: 2, cycleInterval: { value: 7, unit: "d" } } : {}),
        stages: [
          { administrations: [{
            kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
            schedule: { recurrence: { ...induction, sharedCount: { groupId: "induction", count: 2 } } }
          }, ...(kind === "parallel" ? [{
            kind: "administration" as const, amounts: [{ quantity: { value: 3, unit: "tab" } }],
            schedule: { recurrence: { ...induction, clocks: ["14:00:00"] } }
          }] : [])] },
          { start: { anchor: "previous-phase-next-day" }, administrations: [{
            kind: "administration", amounts: [{ quantity: { value: 2, unit: "tab" } }],
            schedule: kind === "dated" ? { explicitEvents: ["2027-01-04T09:00:00Z"] }
              : { recurrence: { ...daily(), clocks: ["09:00:00"], count: 1 } }
          }] }
        ] };
      const original = structuredClone(course);
      for (const input of views(course)) {
        const saved = structuredClone(input);
        const supply = (from: string, durationValue: number) => calculateTotalUnits({
          dosage: input, ...utc, from, durationValue, durationUnit: hour
        });
        const points: [string, number][] = [[first, 1]];
        if (kind === "parallel") points.push(["2027-01-02T14:00:00+00:00", 3]);
        if (kind === "weekly") points.push(["2027-01-09T08:00:00+00:00", 1]);
        due(input, utc, points, "tab");
        expect(supply("2027-01-02T16:00:00Z", 8).totalUnits).toBe(0);
        const from = kind === "dated" ? "2027-01-04T00:00:00Z" : "2027-01-03T00:00:00Z";
        expect(() => supply(from, 24)).toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
        const known = supply(start, 72);
        expect(known).toMatchObject({ totalUnits: kind === "parallel" ? 4 : 1, unit: "tab" });
        expect(known.explanation).toContain("Later stages were not counted");
        if (kind === "weekly") {
          // Opening the second cycle does not settle the first cycle's missing transition.
          const both = supply(start, 8 * 24);
          expect(both.totalUnits).toBe(2);
          expect(both.explanation).toContain("Later stages were not counted");
          expect(() => supply("2027-01-10T00:00:00Z", 24))
            .toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
        }
        expect(input).toStrictEqual(saved);
      }
      if (kind === "dated") {
        const independent: CanonicalCourse = { ...course, stages: [course.stages[0],
          { administrations: course.stages[1].administrations }] };
        for (const input of views(independent)) {
          due(input, utc, [[first, 1], [appointment, 2]], "tab");
          expect(calculateTotalUnits({ dosage: input, ...utc, from: "2027-01-04T00:00:00Z",
            durationValue: 24, durationUnit: hour })).toMatchObject({ totalUnits: 2, unit: "tab" });
        }
      }
      expect(course).toStrictEqual(original);
    });

  it("I07 spends dated use once and closes the phase after the last admitted twelve-hour infusion", () => {
    const course: CanonicalCourse = { kind: "course", stages: [
      { administrations: [{
        kind: "administration", sourceMember: 0, amounts: [{ quantity: { value: 250, unit: "mL" } }],
        schedule: { explicitEvents: ["2027-01-02T14:00:00Z", "2027-01-03T14:00:00Z"],
          recurrence: { courseLength: clip(2), occurrenceDuration: 12, occurrenceDurationUnit: hour, countMax: 2 } }
      }] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [{
        kind: "administration", sourceMember: 1, amounts: [{ quantity: { value: 500, unit: "mL" } }],
        schedule: { recurrence: { ...daily(), clocks: ["09:00:00"], count: 1 } }
      }] }
    ] };
    const original = structuredClone(course), dose = "2027-01-02T14:00:00+00:00";
    for (const input of views(course)) {
      const saved = structuredClone(input);
      for (const history of ["in-phase", "absent", "earlier", "explicit-zero"]) {
        const selected = { ...utc, from: "2027-01-02T01:00:00Z",
          ...(history === "absent" ? {} : {
            priorDoseTimes: [history === "earlier" ? "2027-01-01T23:30:00Z" : "2027-01-02T00:30:00Z"]
          }), ...(history === "explicit-zero" ? { priorCount: 0 } : {}) };
        const prior = structuredClone(selected);
        if (history === "in-phase") due(input, selected, [[dose, 250], [appointment, 500]], "mL");
        else due(input, selected, [[dose, 250], ["2027-01-03T14:00:00+00:00", 250],
          ["2027-01-05T09:00:00+00:00", 500]], "mL");
        expect(calculateTotalUnits({ dosage: input, ...selected, durationValue: 72, durationUnit: hour }))
          .toMatchObject({ totalUnits: history === "in-phase" ? 750 : 500, unit: "mL" });
        expect(selected).toStrictEqual(prior);
      }
      expect(input).toStrictEqual(saved);
    }
    expect(course).toStrictEqual(original);
  });

  it("I12 restores a complete three-position same-times successor after a selective breakfast hold", () => {
    const source = "Take 1 tablet three times daily 30 minutes before or 1 hour after breakfast and dinner at 20:00 for 7 days; hold the before-breakfast dose if dizzy; then take 2 tablets at the same times for 7 days.";
    for (const input of parsedViews(source)) {
      const saved = structuredClone(input), course = importCanonicalCourse(input);
      expect(course.stages).toHaveLength(2);
      const prior = course.stages[0].administrations, next = course.stages[1].administrations;
      expect(prior.find(x => x.schedule?.recurrence?.anchors?.[0] === "ACM")?.predicate)
        .toMatchObject({ kind: "not", condition: { kind: "state", name: "dizzy" } });
      expect(prior.filter(x => x.predicate)).toHaveLength(1);
      expect(next.every(x => !x.predicate)).toBe(true);
      expect(next.filter(x => !x.choice)).toHaveLength(1);
      expect(next.find(x => !x.choice)?.schedule?.recurrence?.clocks).toEqual(["20:00:00"]);
      for (const member of next) {
        expect(member.amounts[0].quantity).toMatchObject({ value: 2, unit: "tab" });
        expect(member.schedule?.recurrence?.courseLength?.value).toBe(7);
      }
      for (const after of [false, true]) {
        const anchors = after ? ["PCM", "PCV"] : ["ACM", "ACV"];
        const branch = prior.find(member => member.schedule?.recurrence?.anchors?.[0] === anchors[0])!.choice!;
        const members = next.filter(member => member.choice?.branchId === branch.branchId);
        // The targeted hold partitions rows, not the chronological order of administrations.
        const positions = members.map(item => item.schedule!.recurrence!.anchors!).reduce((a, b) => a.concat(b), [] as string[]);
        expect(positions).toHaveLength(2);
        expect(positions).toEqual(expect.arrayContaining(anchors));
        for (const member of members) {
          expect(member.choice).toStrictEqual(branch);
          expect(member.schedule?.recurrence?.offset).toBe(after ? 60 : 30);
        }
        const times = after ? ["09:00", "19:00", "20:00"] : ["07:30", "17:30", "20:00"];
        const options = { from: "2027-01-08T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 3,
          eventClock: { CM: "08:00", CV: "18:00" }, alternativeChoices: { [branch.groupId]: branch.branchId } };
        const before = structuredClone(options);
        const dueTimes = times.map(t => "2027-01-08T" + t + ":00+00:00");
        expect(nextDueDoses(input, options)).toStrictEqual(dueTimes);
        expect(nextDueDosesDetailed(input, options).map(item => [
          item.time, item.administration.amounts[0].quantity?.value, item.administration.amounts[0].quantity?.unit
        ])).toStrictEqual(dueTimes.map(time => [time, 2, "tab"]));
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 7, durationUnit: day }))
          .toMatchObject({ totalUnits: 42, unit: "tab" });
        expect(options).toStrictEqual(before);
      }
      expect(input).toStrictEqual(saved);
    }
  });

  it("I14 preserves independent twice-daily bedtime and clock positions and an unqualified clock", () => {
    for (const independent of [true, false]) {
      const row: FhirDosage = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: { frequency: independent ? 2 : 1, period: 1, periodUnit: day,
          timeOfDay: ["22:00:00"], ...(independent ? { when: [Q901.EventTiming["Before Sleep"]] } : {}) } } };
      for (const form of forms) {
        const input = independentInput(row, form), before = structuredClone(input);
        const options = { ...utc, limit: independent ? 2 : 1, eventClock: { HS: "21:00" } };
        const expected = independent ? ["21:00", "22:00"] : ["22:00"];
        expect(nextDueDoses(input, options)).toEqual(expected.map(t => "2027-01-02T" + t + ":00+00:00"));
        expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: day }))
          .toMatchObject({ totalUnits: independent ? 2 : 1, unit: "tab" });
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("B03 returns the whole registered night feed up to the condition while retaining ordinary Night", () => {
    const options: Q901.ParseOptions = { instructionConceptMap: {
      "night feed": { code: "night-feed", display: "night feed", role: AdviceArgumentRole.MealState }
    } };
    const saved = structuredClone(options);
    const source = "Take 1 tablet every night feed if nausea persists";
    const tokens = release628Lex(source);
    const from = tokens.findIndex(x => x.original === "every");
    const limit = tokens.findIndex(x => x.original === "if");
    expect(from).toBeGreaterThan(0);
    expect(release628CadenceEnd({ tokens, options, limit }, from)).toBe(limit);
    const counted = release628Lex("once every night feed");
    expect(release628CadenceEnd({ tokens: counted, options }, 0)).toBe(counted.length);
    const plain = parseSig("Take 1 tablet every night", options);
    const slot = plain.meta.canonical.course!.stages[0].administrations[0];
    expect(slot.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
    expect(slot.schedule?.recurrence?.anchors).toEqual(["NIGHT"]);
    expect(options).toStrictEqual(saved);
  });

  it("B05 keeps an opaque pulse observation beside the independent typed pressure threshold", () => {
    const head = "Take 1 tablet daily only if ";
    const sbp = "SBP is below 90 mmHg";
    const observation = "pulse is over 100 bpm for 2 hours";
    for (const scope of ["combined", "standalone", "threshold"]) {
      const source = head + (scope === "standalone" ? observation :
        sbp + " and " + (scope === "combined" ? observation : "pulse > 100"));
      for (const input of parsedViews(source)) {
        const before = structuredClone(input);
        const member = importCanonicalCourse(input).stages[0].administrations[0];
        expect(member.amounts[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(member.schedule?.recurrence).toMatchObject(daily());
        expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
        const opaque = { kind: "text", text: observation };
        if (scope === "standalone") expect(member.predicate).toMatchObject(opaque);
        else expect(member.predicate).toMatchObject({ kind: "all", conditions: [
          { kind: "measurement", name: "sbp", operation: "lt", value: 90, unit: "mmHg" },
          scope === "combined" ? opaque : { kind: "measurement", name: "pulse", operation: "gt", value: 100 }
        ] });
        expect(input).toStrictEqual(before);
      }
    }
  });
});

describe("standalone prohibition cadence ownership", () => {
  const utc = {
    from: "2026-11-23T00:00:00Z", orderedAt: "2026-11-23T00:00:00Z", timeZone: "UTC", limit: 20
  };

  for (const fixture of [
    {"id": "w10", "source": "Do not shake twice daily", "options": {"locale": "en"}, "lemma": "shake", "time": "twice daily", "duration": null, "en": "Do not shake twice daily.", "th": "ห้ามเขย่าวันละ 2 ครั้ง."},
    {"id": "w11", "source": "Do not swallow twice daily", "options": {"locale": "en"}, "lemma": "swallow", "time": "twice daily", "duration": null, "en": "Do not swallow twice daily.", "th": "ห้ามกลืนวันละ 2 ครั้ง."},
    {"id": "w12", "source": "Do not shake twice daily for 5 days", "options": {"locale": "en"}, "lemma": "shake", "time": "twice daily", "duration": "for 5 days", "en": "Do not shake twice daily for 5 days.", "th": "ห้ามเขย่าวันละ 2 ครั้ง เป็นเวลา 5 วัน."},
    {"id": "w13", "source": "ห้ามเขย่าวันละ 2 ครั้ง", "options": {"locale": "th"}, "lemma": "shake", "time": "วันละ 2 ครั้ง", "duration": null, "en": "Do not shake twice daily.", "th": "ห้ามเขย่าวันละ 2 ครั้ง."},
    {"id": "w14", "source": "ห้ามเขย่าวันละ 2 ครั้ง เป็นเวลา 5 วัน", "options": {"locale": "th"}, "lemma": "shake", "time": "วันละ 2 ครั้ง", "duration": "เป็นเวลา 5 วัน", "en": "Do not shake twice daily for 5 days.", "th": "ห้ามเขย่าวันละ 2 ครั้ง เป็นเวลา 5 วัน."}
  ] as const) it(fixture.id + " keeps the prohibition intact in " + fixture.source, () => {
    const original = structuredClone(fixture);
    const parsed = parseSig(fixture.source, fixture.options), saved = structuredClone(parsed);
    for (const input of [fresh(parsed.meta.canonical.course!), fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], actions = member.syntax!.instructionGraph!.actions;
      expect(actions).toHaveLength(1);
      expect(actions[0]).toMatchObject({ predicate: { lemma: fixture.lemma }, polarity: "negate" });
      expect.soft(actions[0].args.map(arg => [arg.role, arg.text])).toEqual([
        [AdviceArgumentRole.Time, fixture.time],
        ...(fixture.duration ? [[AdviceArgumentRole.Duration, fixture.duration]] : [])
      ]);
      expect.soft(member.amounts ?? []).toHaveLength(0);
      expect.soft(member.schedule?.recurrence).toBeUndefined();
      expect.soft(nextDueDoses(input, utc)).toEqual([]);
      expect.soft(() => calculateTotalUnits({ dosage: input, ...utc, durationValue: 7, durationUnit: "d" }))
        .toThrowError(expect.objectContaining({ code: "missing-dose" }));
      expect.soft(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toBe(fixture.en);
      expect.soft(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toBe(fixture.th);
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
    expect(fixture).toStrictEqual(original);
  });

  for (const fixture of [
    {"id": "separate-en", "source": "Take 1 tablet twice daily for 5 days. Do not chew.", "options": {"locale": "en"}, "finite": true, "warning": "chew"},
    {"id": "separate-th", "source": "รับประทาน 1 เม็ด วันละ 2 ครั้ง เป็นเวลา 5 วัน ห้ามเคี้ยว", "options": {"locale": "th"}, "finite": true, "warning": "chew"},
    {"id": "standing-en", "source": "Take 1 tablet twice daily", "options": {"locale": "en"}, "finite": false, "warning": null},
    {"id": "standing-th", "source": "รับประทาน 1 เม็ด วันละ 2 ครั้ง", "options": {"locale": "th"}, "finite": false, "warning": null}
  ] as const) it(fixture.id + " preserves the tablet order in " + fixture.source, () => {
    const original = structuredClone(fixture);
    const parsed = parseSig(fixture.source, fixture.options), saved = structuredClone(parsed);
    const days = ["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27",
      "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"];
    const appointments = days.slice(0, fixture.finite ? 5 : 10)
      .flatMap(day => [day + "T08:00:00+00:00", day + "T20:00:00+00:00"]);
    for (const input of [fresh(parsed.meta.canonical.course!), fresh(parsed.fhir), fresh(parsed.fhirNext)]) {
      const before = structuredClone(input), course = importCanonicalCourse(input);
      const members = course.stages.flatMap(stage => stage.administrations);
      expect(members).toHaveLength(1);
      const member = members[0], recurrence = member.schedule?.recurrence;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(recurrence).toMatchObject({ frequency: 2, period: 1, periodUnit: "d" });
      expect(recurrence?.courseLength?.value).toBe(fixture.finite ? 5 : undefined);
      const negative = (member.syntax?.instructionGraph?.actions ?? []).filter(action => action.polarity === "negate");
      expect(negative.map(action => action.predicate.lemma)).toEqual(fixture.warning ? [fixture.warning] : []);
      if (fixture.warning) {
        expect(negative[0].args.some(arg => arg.role === AdviceArgumentRole.Time ||
          arg.role === AdviceArgumentRole.Duration)).toBe(false);
      }
      expect(nextDueDoses(input, utc)).toEqual(appointments);
      expect(calculateTotalUnits({ dosage: input, ...utc, durationValue: 7, durationUnit: "d" }))
        .toMatchObject({ totalUnits: fixture.finite ? 10 : 14, unit: "tab" });
      expect(input).toStrictEqual(before);
    }
    expect(parsed).toStrictEqual(saved);
    expect(fixture).toStrictEqual(original);
  });
});

describe("PR16 6286757495 observation keys and accepted administration history", () => {
  const start = "2027-01-02T00:00:00Z";
  const utc = { from: start, orderedAt: start, timeZone: "UTC", limit: 8 };
  const day = FhirPeriodUnit.Day, hour = FhirPeriodUnit.Hour;
  const daily = { frequency: 1, period: 1, periodUnit: day };
  const clip = (days: number) => ({ value: days, unit: "d", comparator: "~" as const });
  function views(course: CanonicalCourse) {
    const output = Q901.projectCanonicalCourse(course);
    return [course, fresh(output.fhir), fresh(output.fhirNext)];
  }

  it("I01 distinguishes exact observation keys behind the same finding and selected label", () => {
    const state = (key: string): FhirR6DosageInstruction => fresh({ step: [{ component: [{
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      condition: [{ text: "rash", extension: [{
        url: "urn:ezmedicationinput:StructureDefinition:medication-r6-condition-logic",
        extension: [{ url: "predicate", extension: [
          { url: "kind", valueCode: "state" }, { url: "name", valueString: key },
          { url: "text", valueString: "rash" }, { url: "expected", valueBoolean: true },
          { url: "finding", valueCoding: { system: "urn:clinic:observations", code: "rash" } }
        ] }]
      }] }]
    }] }] });
    const exact = { mode: "custom", policy: { unknownContent: "exact" } } as const;
    const home = state("rash at home"), clinic = state("rash at clinic");
    const observed = { "rash at home": true, "rash at clinic": false };
    const before = structuredClone([home, clinic, exact]);
    for (const [a, b] of [[home, clinic], [clinic, home]]) {
      const member = Q901.importCanonicalCourse(a).stages[0].administrations[0];
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
      expect(evaluateMedicationCondition(member.predicate!, observed)).toBe(a === home);
      expect(Q901.compareDosages(a, b, exact).status).toBe("different");
      expect(Q901.areDosagesEquivalent(a, b, exact)).toBe(false);
      expect(Q901.compareDosages(a, fresh(a), exact).status).toBe("equivalent");
      expect(Q901.compareDosages(a, b).status).toBe("indeterminate");
    }
    expect([home, clinic, exact]).toStrictEqual(before);
  });

  it("O01 includes independently dated tablets in the known subtotal without opening a dependent phase", () => {
    const appointment = "2027-01-04T09:00:00Z";
    const dated = { kind: "administration" as const, amounts: [{ quantity: { value: 2, unit: "tab" } }],
      schedule: { explicitEvents: [appointment] } };
    const relative = { kind: "administration" as const, amounts: [{ quantity: { value: 3, unit: "tab" } }],
      schedule: { recurrence: { ...daily, clocks: ["20:00:00"], count: 1 } } };
    for (const order of [[dated, relative], [relative, dated]]) {
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [{ kind: "administration", amounts: [{ quantity: { value: 1, unit: "tab" } }],
          schedule: { recurrence: { ...daily, clocks: ["08:00:00"], courseLength: clip(1) } } }] },
        { administrations: order },
        { start: { anchor: "previous-phase-next-day" }, administrations: [structuredClone(relative)] }
      ] };
      for (const input of views(course)) {
        const before = structuredClone(input);
        expect(nextDueDosesDetailed(input, utc).map(dose => [dose.time, dose.administration.amounts?.[0].quantity?.value]))
          .toStrictEqual([["2027-01-02T08:00:00+00:00", 1], ["2027-01-04T09:00:00+00:00", 2]]);
        for (const durationValue of [72, 120]) {
          const result = calculateTotalUnits({ dosage: input, ...utc, durationValue, durationUnit: hour });
          expect(result).toMatchObject({ totalUnits: 3, unit: "tab" });
          expect(result.explanation).toContain("independently dated appointments");
          expect(result.explanation).toContain("were not counted");
        }
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("O02 and O03 complete recorded infusions without turning an exhausted count into a timestamp", () => {
    for (const [days, countMax, next] of [
      [1, 1, "2027-01-03T09:00:00+00:00"],
      [2, 2, "2027-01-05T09:00:00+00:00"],
      [1, 2, "2027-01-04T09:00:00+00:00"]
    ] as const) {
      const stamps = days === 1 ? ["2027-01-02T08:00:00Z", "2027-01-02T20:00:00Z"]
        : ["2027-01-02T14:00:00Z", "2027-01-03T14:00:00Z"];
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [{ kind: "administration", sourceMember: 0,
          amounts: [{ quantity: { value: 250, unit: "mL" } }],
          schedule: { explicitEvents: stamps, recurrence: { courseLength: clip(days),
            occurrenceDuration: 12, occurrenceDurationUnit: hour, countMax } } }] },
        { start: { anchor: "previous-phase-next-day" }, administrations: [{
          kind: "administration", sourceMember: 1, amounts: [{ quantity: { value: 500, unit: "mL" } }],
          schedule: { recurrence: { ...daily, clocks: ["09:00:00"], count: 1 } }
        }] }
      ] };
      const from = days === 1 ? "2027-01-02T21:00:00Z" : "2027-01-04T01:00:00Z";
      for (const input of views(course)) {
        const before = structuredClone(input);
        for (const priorCount of [undefined, countMax]) {
          const query = { ...utc, from, priorDoseTimes: stamps.slice(0, countMax).reverse(), priorCount };
          const saved = structuredClone(query);
          expect(nextDueDoses(input, query)).toStrictEqual([next]);
          expect(nextDueDosesDetailed(input, query).map(dose => [dose.time, dose.administration.amounts?.[0].quantity?.value]))
            .toStrictEqual([[next, 500]]);
          expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 48, durationUnit: hour }))
            .toMatchObject({ totalUnits: 500, unit: "mL" });
          expect(query).toStrictEqual(saved);
        }
        // I01. Both infusions were given, but only the first start was recorded.
        const undated = { ...utc, from, priorCount: countMax };
        const unknownEnd = [undated, ...(days === 1 && countMax === 2
          ? [{ ...undated, priorDoseTimes: [stamps[0]] }] : [])];
        for (const query of unknownEnd) {
          const saved = structuredClone(query);
          expect(nextDueDoses(input, query)).toStrictEqual([]);
          expect(nextDueDosesDetailed(input, query)).toStrictEqual([]);
          expect(() => calculateTotalUnits({ dosage: input, ...query, durationValue: 48, durationUnit: hour }))
            .toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
          expect(query).toStrictEqual(saved);
        }
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("INC6291747763 I01 requires a final start for an uncounted infusion phase with partial history", () => {
    const morning = "2027-01-02T08:00:00Z", evening = "2027-01-02T20:00:00Z";
    const course: CanonicalCourse = { kind: "course", stages: [
      { administrations: [{ kind: "administration", sourceMember: 0,
        amounts: [{ quantity: { value: 250, unit: "mL" } }],
        schedule: { explicitEvents: [morning, evening], recurrence: {
          courseLength: clip(1), occurrenceDuration: 12, occurrenceDurationUnit: hour } } }] },
      { start: { anchor: "previous-phase-next-day" }, administrations: [{
        kind: "administration", sourceMember: 1, amounts: [{ quantity: { value: 500, unit: "mL" } }],
        schedule: { recurrence: { ...daily, clocks: ["09:00:00"], count: 1 } }
      }] }
    ] };
    const original = structuredClone(course);
    for (const input of views(course)) {
      const before = structuredClone(input);
      const history = { ...utc, from: "2027-01-02T21:00:00Z", priorCount: 2 };
      const complete = { ...history, priorDoseTimes: [morning, evening] };
      const partial = { ...history, priorDoseTimes: [morning] };
      const saved = structuredClone([complete, partial]);
      // The evening infusion runs until 08:00 on January 3. The next day starts on January 4.
      const next = "2027-01-04T09:00:00+00:00";
      expect(nextDueDoses(input, complete)).toStrictEqual([next]);
      expect(nextDueDosesDetailed(input, complete).map(dose => [dose.time, dose.administration.amounts?.[0].quantity?.value]))
        .toStrictEqual([[next, 500]]);
      expect(calculateTotalUnits({ dosage: input, ...complete, durationValue: 48, durationUnit: hour }))
        .toMatchObject({ totalUnits: 500, unit: "mL" });
      expect(nextDueDoses(input, partial)).toStrictEqual([]);
      expect(nextDueDosesDetailed(input, partial)).toStrictEqual([]);
      expect(() => calculateTotalUnits({ dosage: input, ...partial, durationValue: 48, durationUnit: hour }))
        .toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
      expect([complete, partial]).toStrictEqual(saved);
      expect(input).toStrictEqual(before);
    }
    expect(course).toStrictEqual(original);
  });
});

import * as Q628888 from "../src";
import { setDosageAlternativeChoice as q628888Choice } from "../src/dosage-course";

describe("FULL6288888445 course directions and branch scope", () => {
  const fresh = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
  const en = { locale: "en-GB", realizationMode: "normalized" } as const;
  const translation = (text: string) => Q628888.withPrimitiveTranslation(undefined, "en-GB", text);
  const tablet = (clock: string, once = false): Q628888.FhirDosage => ({
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: { ...(once ? { count: 1 } : {}), frequency: 1, period: 1, periodUnit: Q628888.FhirPeriodUnit.Day,
      timeOfDay: [clock] } }
  });

  it("I01 retains the selected dialysis session beside the typed offset for definition and path anchors", () => {
    const sentence = "Two hours after the second dialysis session.";
    for (const [key, id, anchor] of [
      ["contextDefinition", "urn:clinic:dialysis", "definition"],
      ["contextPath", "Procedure.occurrence", "path"]
    ] as const) for (const translated of [true, false]) {
      const end = { [key]: id, offsetDuration: { value: 2, system: "http://unitsofmeasure.org", code: "h" },
        ...(translated ? { _text: translation(sentence) } : {}) };
      const wire: Q628888.FhirR6DosageInstruction = fresh({ step: [{ end, component: [tablet("08:00:00")] }] });
      const native = Q628888.importCanonicalCourse(wire);
      expect(native.stages[0].end).toMatchObject({ anchor, [key]: id, displacement: { value: 2, code: "h" } });
      for (const input of [wire, native]) {
        const before = structuredClone(input);
        for (const style of ["short", "long"] as const) {
          const text = Q628888.formatSig(input, style, en);
          expect(text.split(sentence)).toHaveLength(translated ? 2 : 1);
          expect(text).toContain("2 hours after " + id);
        }
        expect(input).toStrictEqual(before);
      }
    }
  });

  it("I02 retains a plain application header beside a distinct selected component and covers equal wording once", () => {
    const header = "Apply a thin layer", site = "Apply on the left cheek";
    for (const selected of [site, header]) {
      const wire: Q628888.FhirR6DosageInstruction = fresh({ renderedInstruction: header,
        step: [{ component: [{ text: header, _text: translation(selected) }] }] });
      const before = structuredClone(wire), imported = Q628888.fromFhir(wire, en);
      const explicit = fresh(Q628888.toFhirR5Dosages(wire));
      const single = fresh([{ text: header, _text: translation(selected) }]);
      const lifted = Q628888.importCanonicalCourse(single);
      const converted = Q628888.projectCanonicalCourse(lifted);
      const saved = structuredClone([explicit, single, lifted, converted]);
      for (const style of ["short", "long"] as const) {
        for (const text of [Q628888.formatSig(wire, style, en),
          style === "long" ? imported.longText : imported.shortText]) {
          expect(text.split(header)).toHaveLength(2);
          expect(text.split(site)).toHaveLength(selected === site ? 2 : 1);
        }
        const paired = Q628888.formatSig(explicit, style, en);
        expect(paired.split(header)).toHaveLength(2);
        expect(paired.split(site)).toHaveLength(selected === site ? 2 : 1);
        for (const input of [single, lifted, fresh(converted.fhir), fresh(converted.fhirNext)])
          expect(Q628888.formatSig(input, style, en)).toBe(selected);
      }
      expect([explicit, single, lifted, converted]).toStrictEqual(saved);
      expect(wire).toStrictEqual(before);
    }
  });

  it("I03 qualifies each shared appointment option by its own phase choice without requiring it for standard doses", () => {
    function step(groupId: string, days: number, branchId: string, clock: string) {
      const standard = tablet("08:00:00", true), timed = tablet(clock, true);
      q628888Choice(standard, { groupId, branchId: "standard" });
      q628888Choice(timed, { groupId, branchId: "appointment", nested: { groupId: "slot", branchId } });
      return { start: { contextCode: { coding: [
        { system: "http://hl7.org/fhir/evidence-variable-event", code: "treatment-start" }
      ] }, offsetDuration: { value: days, system: "http://unitsofmeasure.org", code: "d" } },
        component: [standard, timed] };
    }
    const source: Q628888.FhirR6DosageInstruction = { step: [
      step("first", 0, "early", "10:00:00"), step("second", 1, "late", "16:00:00")
    ] };
    const query = { orderedAt: "2027-01-01T00:00:00Z", from: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 6 };
    for (const input of [Q628888.importCanonicalCourse(source), fresh(Q628888.toFhirR5Dosages(source)), fresh(source)]) {
      const before = structuredClone(input);
      for (const locale of ["en", "th"] as const) for (const style of ["short", "long"] as const) {
        const text = Q628888.formatSig(input, style, { ...en, locale });
        const prefix = locale === "en" ? "Choose one: " : "เลือกอย่างใดอย่างหนึ่ง: ";
        const conditional = locale === "en" ? " only if " : " เฉพาะเมื่อ ";
        const branches = (text.match(/\(\d+\) \(\d+\)/gu) ?? []).map(pair => pair.match(/\d+/gu)!);
        expect(branches).toHaveLength(2);
        expect(new Set([...branches[0], ...branches[1]]).size).toBe(4);
        const choices = branches.map(([parent, child]) => "(" + child + ")" + conditional + "(" + parent + ")");
        expect(text).toContain(prefix + choices.join(locale === "en" ? " or " : " หรือ ") + ".");
        expect(text.split(conditional)).toHaveLength(3);
        const clocks = branches.map(([parent, child]) => {
          const option = text.split("(" + parent + ") (" + child + ")")[1].split(/[.;(\n]/u)[0];
          return option.match(/\b\d{1,2}:\d{2}(?: (?:am|pm))?\b/gu) ?? [];
        });
        expect(clocks).toEqual(locale === "en" && style === "long"
          ? [["10:00 am"], ["4:00 pm"]] : [["10:00"], ["16:00"]]);
      }
      for (const [slot, time] of [
        ["early", "2027-01-01T10:00:00+00:00"], ["late", "2027-01-02T16:00:00+00:00"]
      ]) {
        const alternativeChoices = { first: "appointment", second: "appointment", slot };
        expect(Q628888.nextDueDosesDetailed(input, { ...query, alternativeChoices }).map(dose => dose.time))
          .toEqual([time]);
        expect(Q628888.calculateTotalUnits({ dosage: input, ...query, alternativeChoices,
          durationValue: 2, durationUnit: Q628888.FhirPeriodUnit.Day })).toMatchObject({ totalUnits: 1, unit: "tab" });
      }
      for (const [first, second, slot, hours] of [
        ["standard", "standard", undefined, ["08", "08"]],
        ["appointment", "standard", "early", ["10", "08"]],
        ["standard", "appointment", "late", ["08", "16"]]
      ] as const) {
        const alternativeChoices = { first, second, ...(slot ? { slot } : {}) };
        const due = Q628888.nextDueDosesDetailed(input, { ...query, alternativeChoices });
        expect(due.map(event => [event.time, event.administration.amounts?.[0].quantity?.value]))
          .toEqual(hours.map((hour, index) => ["2027-01-0" + (index + 1) + "T" + hour + ":00:00+00:00", 1]));
      }
      expect(input).toStrictEqual(before);
    }
  });
});

describe("FULL6292439675 known doses across a clipped transition", () => {
  type Member = CanonicalCourse["stages"][number]["administrations"][number];
  const start = "2027-01-02T00:00:00Z";
  const noon = "2027-01-02T12:00:00Z";
  const jan4 = "2027-01-04T00:00:00Z";
  const daily = { frequency: 1, period: 1, periodUnit: FhirPeriodUnit.Day };
  const tablets = (value: number) => [{ quantity: { value, unit: "tab" } }];
  const induction = (shared = false): Member => ({
    kind: "administration", amounts: tablets(1), schedule: { recurrence: {
      ...daily, clocks: ["08:00:00"], courseLength: { value: 1, unit: "d", comparator: "~" },
      ...(shared ? { sharedCount: { groupId: "induction", count: 2 } } : {})
    } }
  });
  const later = (): Member => ({ kind: "administration", amounts: tablets(3),
    schedule: { recurrence: { ...daily, clocks: ["20:00:00"], count: 1 } } });
  const parallel = (member: Member): CanonicalCourse => ({ kind: "course", stages: [
    { administrations: [induction(true), member] },
    { start: { anchor: "previous-phase-next-day" }, administrations: [later()] }
  ] });
  function views(course: CanonicalCourse) {
    const projection = Q901.projectCanonicalCourse(course);
    return [course, fresh(projection.fhir), fresh(projection.fhirNext)];
  }
  type Input = ReturnType<typeof views>[number];
  const utc = { timeZone: "UTC", orderedAt: start, limit: 8 };
  function due(input: Input, from: string, expected: [string, number][]) {
    const options = { ...utc, from };
    const before = structuredClone(options);
    expect(nextDueDoses(input, options)).toEqual(expected.map(([time]) => time));
    expect(nextDueDosesDetailed(input, options).map(item => [
      item.time, item.administration.amounts?.[0].quantity?.value, item.administration.amounts?.[0].quantity?.unit
    ])).toEqual(expected.map(([time, amount]) => [time, amount, "tab"]));
    expect(options).toStrictEqual(before);
  }
  function supply(input: Input, from: string, durationValue = 24, frequencyDefaults?: typeof query.frequencyDefaults) {
    const options = { ...utc, from, durationValue, durationUnit: FhirPeriodUnit.Hour, frequencyDefaults };
    const before = structuredClone(options);
    try {
      return calculateTotalUnits({ dosage: input, ...options });
    } finally {
      expect(options).toStrictEqual(before);
    }
  }
  const unresolved = expect.objectContaining({ code: "course-duration-unresolved" });

  it("I05 keeps the February visit and January uncertainty in either event order", () => {
    const exact = "2027-02-04T09:00:00Z", feb4 = "2027-02-04T00:00:00Z";
    for (const events of [["2027-01", exact], [exact, "2027-01"]]) {
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [induction()] },
        { administrations: [{ kind: "administration", amounts: tablets(2), schedule: { explicitEvents: events } }] }
      ] };
      for (const input of views(course)) {
        const saved = structuredClone(input);
        expect(importCanonicalCourse(input).stages[1].administrations[0].schedule?.explicitEvents).toEqual(events);
        due(input, feb4, [["2027-02-04T09:00:00+00:00", 2]]);
        expect(supply(input, feb4)).toMatchObject({ totalUnits: 2, unit: "tab" });
        expect(() => supply(input, jan4)).toThrowError(expect.objectContaining({ code: "timing-required" }));
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("I06 requires a real predecessor for an appointment's relative end", () => {
    const visit: Member = { kind: "administration", amounts: tablets(2),
      schedule: { explicitEvents: ["2027-01-04T09:00:00Z"] } };
    const bounded: Member = { ...visit, phaseEnd: {
      anchor: "previous-phase-end", displacement: { value: 1, unit: "d" }
    } };
    for (const group of [[bounded, later()], [later(), bounded], [bounded]]) {
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [induction()] }, { administrations: group }
      ] };
      for (const input of views(course)) {
        const saved = structuredClone(input);
        due(input, start, [["2027-01-02T08:00:00+00:00", 1]]);
        expect(supply(input, start, 72)).toMatchObject({ totalUnits: 1, unit: "tab" });
        expect(() => supply(input, jan4)).toThrowError(unresolved);
        expect(input).toStrictEqual(saved);
      }
    }
    for (const proved of [true, false]) {
      const first = induction();
      if (proved) first.schedule!.recurrence!.courseLength = { value: 2, unit: "d" };
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [first] }, { administrations: proved ? [bounded] : [visit, later()] }
      ] };
      for (const input of views(course)) {
        const saved = structuredClone(input);
        due(input, jan4, [["2027-01-04T09:00:00+00:00", 2]]);
        expect(supply(input, jan4)).toMatchObject({ totalUnits: 2, unit: "tab" });
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("I07 counts available PRN tablets before rejecting empty timed supply", () => {
    const course = parallel({ kind: "administration", amounts: tablets(2), asNeeded: true,
      schedule: { recurrence: { occurrenceCap: { max: 1, period: 1, periodUnit: FhirPeriodUnit.Day },
        courseLength: { value: 1, unit: "d" } } } });
    for (const input of views(course)) {
      const saved = structuredClone(input);
      due(input, start, [["2027-01-02T08:00:00+00:00", 1]]);
      const known = supply(input, noon);
      expect(known).toMatchObject({ totalUnits: 2, unit: "tab", quantityKind: "scheduled", incomplete: true });
      expect(known.explanation?.match(/Later stages were not counted/g)).toHaveLength(1);
      expect(() => supply(input, "2027-01-03T00:00:00Z")).toThrowError(unresolved);
      expect(input).toStrictEqual(saved);
    }
  });

  it("I08 compares the authored 14:00 visit with an empty upper clock plan", () => {
    const frequencyDefaults = { byFrequency: { "freq:2/d": ["08:00", "10:00"] } };
    const course = parallel({ kind: "administration", amounts: tablets(2),
      schedule: { recurrence: { ...daily, frequencyMax: 2, clocks: ["14:00:00"],
        courseLength: { value: 1, unit: "d" } } } });
    for (const input of views(course)) {
      const saved = structuredClone(input);
      due(input, noon, [["2027-01-02T14:00:00+00:00", 2]]);
      const known = supply(input, noon, 24, frequencyDefaults);
      expect(known).toMatchObject({ totalUnits: 2, unit: "tab" });
      expect(known.explanation?.match(/Later stages were not counted/g)).toHaveLength(1);
      expect(() => supply(input, "2027-01-02T15:00:00Z", 24, frequencyDefaults)).toThrowError(unresolved);
      expect(supply(input, start, 24, frequencyDefaults)).toMatchObject({ totalUnits: 5, unit: "tab" });
      expect(input).toStrictEqual(saved);
    }
  });

  it("FULL6293349824 retains known doses while a same-stage NEXT member waits on a clipped count", () => {
    const jan3 = "2027-01-03T00:00:00Z";
    for (const shared of [false, true]) {
      const first = induction(shared);
      first.sourceMember = 0;
      first.schedule!.recurrence!.count = 2;
      const next: Member = { ...later(), sourceMember: 1, phasePredecessors: [0],
        phaseStart: { anchor: "previous-phase-next-day" } };
      const course: CanonicalCourse = { kind: "course", stages: [{ administrations: [first, next] }] };
      for (const input of views(course)) {
        const saved = structuredClone(input);
        due(input, start, [["2027-01-02T08:00:00+00:00", 1]]);
        expect(supply(input, start, 48)).toMatchObject({ totalUnits: 1, unit: "tab" });
        expect(supply(input, noon, 12).totalUnits).toBe(0);
        expect(() => supply(input, jan3)).toThrowError(unresolved);
        expect(input).toStrictEqual(saved);
      }
    }
  });

  it("FULL6293349824 counts the fixed visit separately from an uncertain infusion handoff", () => {
    const volume = (value: number) => [{ quantity: { value, unit: "mL" } }];
    const infusion: Member = { kind: "administration", amounts: volume(250),
      schedule: { explicitEvents: ["2027-01-02T08:00:00Z"], recurrence: {
        occurrenceDurationRange: { low: { value: 12, unit: "h" }, high: { value: 24, unit: "h" } },
        courseLength: { value: 1, unit: "d", comparator: "~" }
      } } };
    const appointment: Member = { kind: "administration", amounts: volume(500),
      schedule: { explicitEvents: ["2027-01-04T09:00:00Z"] } };
    const dependent: Member = { kind: "administration", amounts: volume(100),
      schedule: { recurrence: { count: 1 } } };
    for (const group of [[appointment, dependent], [dependent, appointment]]) {
      const course: CanonicalCourse = { kind: "course", stages: [
        { administrations: [infusion] }, { administrations: group }
      ] };
      for (const input of views(course)) {
        const saved = structuredClone(input);
        expect(nextDueDosesDetailed(input, { ...utc, from: jan4 })
          .map(dose => [dose.time, dose.administration.amounts?.[0].quantity?.value]))
          .toEqual([["2027-01-04T09:00:00+00:00", 500]]);
        expect(supply(input, jan4)).toMatchObject({ totalUnits: 500, unit: "mL" });
        expect(() => supply(input, noon)).toThrowError(unresolved);
        expect(input).toStrictEqual(saved);
      }
    }
  });
});

describe("prospective course, presentation and occurrence", () => {
  it("limits treatment while keeping fever as an observable condition", () => {
    for (const input of parsedViews("Give 5 mL every 6 hours only if fever for the next 2 days")) {
      const [member] = importCanonicalCourse(input).stages[0].administrations;
      expect(member.predicate).toMatchObject({ kind: "state", name: "fever" });
      expect(evaluateMedicationCondition(member.predicate!, { fever: true })).toBe(true);
      expect(evaluateMedicationCondition(member.predicate!, { fever: false })).toBe(false);
      const recurrence = member.schedule?.recurrence;
      expect(recurrence).toMatchObject({ period: 6, periodUnit: "h", courseLength: { value: 2 } });
      expect(recurrence?.courseLength?.code ?? recurrence?.courseLength?.unit).toBe("d");
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day,
        evaluateCondition: () => true })).toMatchObject({ totalUnits: 40, unit: "mL" });
    }
    for (const input of parsedViews("Give 5 mL every 6 hours only if fever for 2 days")) {
      const [member] = importCanonicalCourse(input).stages[0].administrations;
      expect(member.schedule?.recurrence?.courseLength).toBeUndefined();
      expect(member.predicate).toMatchObject({ text: "fever for 2 days" });
    }
  });

  it.each([
    ["Take at most 2 5 mg tablets daily", "<="],
    ["Take 2 5 mg tablets daily", undefined]
  ] as const)("keeps the strength distinct from the prescribed count in %s", (source, comparator) => {
    if (comparator) {
      const suggestions = Q901.suggestSig(source);
      expect(suggestions).toContain(source);
      expect(suggestions.every(s => s.includes("at most 2 5 mg tablets"))).toBe(true);
    }
    for (const input of parsedViews(source)) {
      const [member] = importCanonicalCourse(input).stages[0].administrations;
      expect(member.amounts?.[0].quantity).toMatchObject({ value: 2, unit: "tab" });
      expect(member.amounts?.[0].quantity?.comparator).toBe(comparator);
      expect(member.patientInstruction).toBe("5 mg");
      const label = formatSig(input, "long", { locale: "en", realizationMode: "normalized" });
      expect(label).toContain(comparator ? "at most 2 tablets" : "Take 2 tablets");
      expect(label).toContain("5 mg");
      expect(calculateTotalUnits({ dosage: input, ...query, durationValue: 7, durationUnit: FhirPeriodUnit.Day }))
        .toMatchObject({ totalUnits: 14, unit: "tab", quantityKind: comparator ? "maximum" : "scheduled" });
    }
  });

  it.each(["the scheduled surgery", "surgery"])("keeps one relative position for %s", event => {
    const input: FhirR6DosageInstruction = { step: [{
      start: { text: "2 days before " + event, contextCode: { text: "surgery" }, offsetDuration: { value: -2, unit: "d" } },
      component: [{ doseAndRate: [{ doseQuantity: { value: 1, unit: "tablet" } }] }]
    }] };
    for (const view of [fresh(input), importCanonicalCourse(input)]) {
      const label = formatSig(view, "long", { locale: "en", realizationMode: "normalized" });
      expect(label).toContain("2 days before " + event);
      expect(label.match(/before/gu)).toHaveLength(1);
      expect(label.match(/surgery/gu)).toHaveLength(1);
    }
  });
});

describe("Selected clock leads and administration counts", () => {
  const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const views = (source: string, options?: Parameters<typeof parseSig>[1]) => {
    const parsed = parseSig(source, options);
    return [parsed.meta.canonical.course!, wire(toFhirR5Dosages(parsed.fhir, parsed.course)), wire(parsed.fhirNext)];
  };
  const query = {
    from: "2027-01-01T00:00:00Z", orderedAt: "2027-01-01T00:00:00Z", timeZone: "UTC", limit: 4,
    eventClock: { HS: "22:00" }
  };

  describe("Selected findings, counts and procedure times", () => {
    it.each(["you have a rash", "rash", "fever or you have a rash"])(
      "ends the recognized observation before the prospective course in %s", phrase => {
        for (const dosage of views("Take 1 tablet daily only when " + phrase + " for the next 2 days")) {
          const a = importCanonicalCourse(dosage).stages[0].administrations[0];
          const state = a.predicate?.kind === "any" ? a.predicate.conditions[1] : a.predicate;
          if (phrase === "fever or you have a rash") {
            expect(a.predicate).toMatchObject({ kind: "any", conditions: [
              { kind: "state", expected: true, name: "fever", finding: { code: "386661006" } },
              { kind: "state", expected: true, name: "you have a rash", finding: { code: "271807003" } }
            ] });
          } else expect(a.predicate?.kind).toBe("state");
          expect(state).toMatchObject({ kind: "state", name: phrase === "rash" ? "rash" : "you have a rash",
            finding: { code: "271807003" } });
          const length = a.schedule?.recurrence?.courseLength;
          expect([length?.value, length?.code ?? length?.unit]).toEqual([2, "d"]);
        }
      });

    it.each(["you have flurg for the next 2 days", "you have a rash for 2 days"])(
      "keeps unrecognized or historical wording in %s", observation => {
        const a = parseSig("Take 1 tablet daily only when " + observation)
          .meta.canonical.course!.stages[0].administrations[0];
        expect(a.predicate).toMatchObject({ kind: "state", name: observation });
        expect(a.predicate).not.toHaveProperty("finding");
        expect(a.schedule?.recurrence?.courseLength).toBeUndefined();
      });

    it.each(["1 วันครึ่งและ 2 วันครึ่ง", "1 วันครึ่ง และ 2 วันครึ่ง", "๑ วันครึ่งกับ ๒ วันครึ่ง"])(
      "retains both day endpoints of %s", range => {
        for (const dosage of views("กิน 1 เม็ด ทุก 8 ชั่วโมง นานระหว่าง " + range)) {
          const a = importCanonicalCourse(dosage).stages[0].administrations[0];
          expect(a.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
          const recurrence = a.schedule?.recurrence, bounds = recurrence?.courseLengthRange;
          expect(recurrence).toMatchObject({ period: 8, periodUnit: "h" });
          expect([bounds?.low?.value, bounds?.low?.code ?? bounds?.low?.unit,
            bounds?.high?.value, bounds?.high?.code ?? bounds?.high?.unit]).toEqual([1.5, "d", 2.5, "d"]);
          expect(calculateTotalUnits({ dosage, ...query, durationValue: 3, durationUnit: FhirPeriodUnit.Day }).totalUnits).toBe(8);
        }
      });

    it.each(["วันละครั้ง", "once daily", "ทุกวัน", "daily"])(
      "keeps the prescribed count across a separate timed medication action for %s", word => {
        const explicit = word === "วันละครั้ง" || word === "once daily";
        for (const dosage of views("Take 1 tablet at 08:00 " + word + "; drink the medicine at bedtime")) {
          const a = importCanonicalCourse(dosage).stages[0].administrations[0];
          expect(a.schedule?.recurrence).toMatchObject({ frequency: explicit ? 1 : 2,
            anchors: ["HS"], clocks: ["08:00:00"] });
          if (explicit) expect(() => nextDueDoses(dosage, query)).toThrow(/frequency-clock-count-conflict/);
          else expect(nextDueDoses(dosage, query).map(t => t.slice(11, 16))).toEqual(["08:00", "22:00", "08:00", "22:00"]);
        }
      });

    it.each([".5 mg", ".5mg", "0.5 mg"])("keeps one tablet and its exact strength %s", strength => {
      for (const dosage of views("Take one " + strength + " tablet twice daily")) {
        const a = importCanonicalCourse(dosage).stages[0].administrations[0];
        expect(a.amounts?.[0].quantity).toMatchObject({ value: 1, unit: "tab" });
        expect(a.schedule?.recurrence?.frequency).toBe(2);
        const text = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
        expect(text).toContain(strength);
        expect(text.match(/(?<![\w.])(?:\d+(?:\.\d+)?|\.\d+)\s*mg\b/giu)).toEqual([strength]);
      }
    });

    it("preserves an actual fractional mass dose without a counted noun", () => {
      const a = parseSig("Take .5 mg twice daily").meta.canonical.course!.stages[0].administrations[0];
      expect(a.amounts?.[0].quantity).toMatchObject({ value: 0.5, unit: "mg" });
    });

    it.each(["before noon or after 17:00", "after 17:00 or before noon"])(
      "recognizes both bounds of %s in authored order", phrase => {
        const before = { relation: "before", time: "12:00:00" }, after = { relation: "after", time: "17:00:00" };
        const expected = phrase.startsWith("before") ? [before, after] : [after, before];
        expect(suppliedClockWindows(phrase)).toEqual(expected);
        for (const dosage of views("Reinsert the ring " + phrase)) {
          const a = importCanonicalCourse(dosage).stages[0].administrations[0];
          expect(a.syntax?.instructionGraph?.actions[0].args).toMatchObject([
            { role: "object", text: "the ring" }, { role: "time", clockAlternatives: expected }
          ]);
        }
      });

    it("keeps a standalone named noon outside clock alternatives", () => {
      expect(suppliedClockWindows("before noon")).toBeUndefined();
      for (const dosage of views("Reinsert the ring before noon", { eventClock: { [EventTiming.Noon]: "12:30" } })) {
        const a = importCanonicalCourse(dosage).stages[0].administrations[0];
        const time = a.syntax?.instructionGraph?.actions[0].args[1];
        expect(time?.clockAlternatives).toBeUndefined();
        expect(time?.text).toBe("noon");
      }
    });

    it.each(["45 minutes to 1 hour", "15 minutes"])(
      "attaches %s to the first governed limit and retains the entire choice", lead => {
        const phrase = lead + " before 08:00 or after 17:00";
        for (const dosage of views("Reinsert the ring " + phrase)) {
          const a = importCanonicalCourse(dosage).stages[0].administrations[0];
          const args = a.syntax?.instructionGraph?.actions[0].args;
          expect(args).toMatchObject([{ role: "object", text: "the ring" }, { role: "time", text: phrase,
            clockAlternatives: [{ relation: "before", time: "08:00:00" }, { relation: "after", time: "17:00:00" }] }]);
          const limits = args?.[1].clockAlternatives;
          if (lead === "15 minutes") expect(limits?.[0].quantity).toMatchObject({ value: 15, unit: "min" });
          else expect(limits?.[0].quantity).toBeUndefined();
          expect(limits?.[1].quantity).toBeUndefined();
          expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
            .toBe("Reinsert the ring " + phrase + ".");
        }
      });
  });
});

describe("Weekly alternatives and explicit appointments", () => {
  const tablet = { doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }] };
  const start = "2027-01-04T00:00:00Z";
  const query = { from: start, orderedAt: start, timeZone: "UTC" };
  const system = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";

  function forms(row: FhirDosage) {
    const details: FhirR6DosageInstruction = { step: [{ component: [row] }] };
    return [row, details, importCanonicalCourse(row)];
  }

  it.each([
    ["QD", 1, system, 0],
    ["BID", 2, system, 1],
    ["Q6H", 1, system, 1],
    ["QD", 1, "https://clinic.example/local", 1]
  ] as const)("checks a partial repeat against actual use for %s %i in %s", (code, frequency, system, remaining) => {
    const instant = "2027-01-04T20:00:00Z", due = [instant.replace("Z", "+00:00")];
    for (const dosage of forms({ ...tablet, asNeeded: true, timing: {
      code: { coding: [{ code, system }] }, repeat: { frequency }, event: [instant] }
    })) {
      for (const recorded of [false, true]) {
        const options = { ...query, from: "2027-01-04T12:00:00Z",
          priorDoseTimes: recorded ? ["2027-01-04T08:00:00Z"] : undefined };
        const expected = recorded && !remaining ? [] : due;
        expect(nextDueDoses(dosage, options)).toEqual(expected);
        expect(nextDueDosesDetailed(dosage, options).map(x => x.time)).toEqual(expected);
        expect(calculateTotalUnits({ ...options, dosage, durationValue: 12, durationUnit: FhirPeriodUnit.Hour })
          .totalUnits).toBe(expected.length);
      }
    }
  });

  it.each([undefined, 1, 2])("keeps the two-week reminder positions and preview together at frequency %s", frequency => {
    const input: FhirDosage = { ...tablet, timing: { repeat: { period: 2, periodUnit: FhirPeriodUnit.Week,
      dayOfWeek: [FhirDayOfWeek.Monday, FhirDayOfWeek.Thursday], timeOfDay: ["08:00:00", "20:00:00"],
      ...(frequency === undefined ? {} : { frequency }) } } };
    const positions = ["04T08", "04T20"].slice(0, frequency ?? 1);
    const expected = [...positions, "18T08"].map(part => "2027-01-" + part + ":00:00+00:00");
    for (const dosage of forms(input)) {
      const options = { ...query, limit: expected.length };
      const en = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      const th = formatSig(dosage, "long", { locale: "th", realizationMode: "normalized" });
      expect(en).toMatch(/Monday.*Thursday/);
      expect(/Monday or Thursday/i.test(en)).toBe((frequency ?? 1) === 1);
      expect(/จันทร์.*หรือ.*พฤหัส/.test(th)).toBe((frequency ?? 1) === 1);
      if (frequency === 2) {
        expect(en).toContain("twice in total every 2 weeks at 8:00 am, 8:00 pm on eligible days (Monday and Thursday)");
        expect(th).toContain("รวม 2 ครั้ง ทุก 2 สัปดาห์ เวลา 08:00, 20:00 ในวันที่ให้ยาได้ (วันจันทร์ และ วันพฤหัสบดี)");
      }
      if (frequency === undefined) {
        expect(en).not.toMatch(/once/i);
        expect(th).not.toContain("1 ครั้ง");
      }
      expect(en).toMatch(/8:00 am.*8:00 pm/i);
      expect(/8:00 am or 8:00 pm/i.test(en)).toBe((frequency ?? 1) === 1);
      expect(/08:00 หรือ 20:00/.test(th)).toBe((frequency ?? 1) === 1);
      expect(nextDueDoses(dosage, options)).toEqual(expected);
      expect(nextDueDosesDetailed(dosage, options).map(d => d.time)).toEqual(expected);
      expect(calculateTotalUnits({ ...options, dosage, durationValue: 14, durationUnit: FhirPeriodUnit.Day })
        .totalUnits).toBe(positions.length);
    }
  });

  it.each(["surgery", "the second surgery"])("keeps the occurrence after prior to for %s", event => {
    const raw: FhirR6DosageInstruction = { step: [{
      start: { text: "2 days prior to " + event, contextCode: { text: "surgery" }, offsetDuration: { value: -2, unit: "d" } },
      component: [tablet]
    }] };
    for (const dosage of [raw, importCanonicalCourse(raw)]) {
      const label = formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" });
      expect(label).toContain("2 days before " + event);
      expect(label.match(/surgery/gu)).toHaveLength(1);
    }
  });
});

describe("Interval coverage and replacement weekdays", () => {
  describe("Completion uncertainty and selected treatment days", () => {
    const day = FhirPeriodUnit.Day;
    const hour = FhirPeriodUnit.Hour;
    const amount = (value: number) => [{ quantity: { value, unit: "tab" } }];

    it.each([[hour, false], [day, false], [hour, true]] as const)(
      "distinguishes a clock list from a grid after a clipped visit (%s, stage restart %s)", (unit, restart) => {
        const opening = { anchor: "treatment-start" as const, displacement: { value: 1, unit: day } };
        const daily = { frequency: 1, period: 1, periodUnit: day };
        const course: CanonicalCourse = { kind: "course", stages: [
          { administrations: [{ kind: "administration", amounts: amount(1), schedule: { recurrence: {
            ...daily, clocks: ["08:00:00"], count: 2, courseLength: { value: 1, unit: "d", comparator: "~" }
          } } }] },
          // A visit can start independently without restarting the whole stage.
          { start: restart ? opening : undefined,
            administrations: [{ kind: "administration", amounts: amount(2),
              phaseStart: restart ? undefined : opening, schedule: { recurrence: {
              ...daily, clocks: ["07:00:00"], count: 1
            } } }] },
          { administrations: [{ kind: "administration", amounts: amount(3), schedule: { recurrence: {
            frequency: 1, period: unit === hour ? 6 : 1, periodUnit: unit, clocks: ["08:00:00"]
          } } }] }
        ] };
        const exported = projectCanonicalCourse(course);
        for (const dosage of [course, exported.fhir, exported.fhirNext]) {
          const supply = () => calculateTotalUnits({ dosage, timeZone: "UTC", orderedAt: "2027-01-02T00:00:00Z",
            from: "2027-01-03T13:30:00Z", durationValue: 1, durationUnit: hour });
          if (restart) expect(supply().totalUnits).toBe(3);
          else if (unit === hour) expect(supply).toThrowError(expect.objectContaining({ code: "course-duration-unresolved" }));
          else expect(supply().totalUnits).toBe(0);
        }
      });

    it.each(["", " every Tuesday"])("uses the selected meal's treatment days unless replaced%s", change => {
      const parsed = parseSig("Take 1 tablet every Monday Wednesday and Friday 30 minutes before or 1 hour after breakfast for 2 weeks, " +
        "then increase only the before-breakfast dose to 2 tablets" + change + " for 2 weeks, " +
        "then take 3 tablets at the same times for 2 weeks.");
      const start = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-18T00:00:00Z", timeZone: "UTC",
        eventClock: { CM: "08:00", ACM: "08:00", PCM: "08:00" } };
      const inputs = [parsed.meta.canonical.course!, toFhirR5Dosages(parsed.fhir, parsed.course), parsed.fhirNext];
      for (const dosage of inputs) for (const before of [true, false]) {
        const settings = { ...start, alternativeChoices: { "event-choice-1": before ? "branch-1" : "branch-2" } };
        const dates = before && change ? [19, 26] : [18, 20, 22, 25, 27, 29];
        const expected = dates.map(date => ["2027-01-" + date + (before ? "T07:30" : "T09:00") + ":00+00:00", before ? 2 : 1]);
        const due = nextDueDosesDetailed(dosage, { ...settings, limit: dates.length });
        expect(due.map(row => [row.time, row.administration.amounts?.[0].quantity?.value])).toEqual(expected);
        expect(calculateTotalUnits({ dosage, ...settings, durationValue: 14, durationUnit: day }).totalUnits)
          .toBe(dates.length * (before ? 2 : 1));
        const final = { ...settings, from: "2027-02-01T00:00:00Z" };
        const finalDates = before && change ? [2, 9] : [1, 3, 5, 8, 10, 12];
        const finalTimes = finalDates.map(date => "2027-02-" + (date < 10 ? "0" : "") + date +
          (before ? "T07:30" : "T09:00") + ":00+00:00");
        expect(nextDueDosesDetailed(dosage, { ...final, limit: finalDates.length }).map(row =>
          [row.time, row.administration.amounts?.[0].quantity?.value])).toEqual(finalTimes.map(time => [time, 3]));
        expect(calculateTotalUnits({ dosage, ...final, durationValue: 14, durationUnit: day }).totalUnits)
          .toBe(finalDates.length * 3);
      }
    });
  });
});

describe("Bedtime exceptions and mixed clock bounds", () => {
  const { parseSig, toFhirR5Dosages, formatSig, importCanonicalCourse, nextDueDoses, calculateTotalUnits, FhirPeriodUnit, EventTiming } = Q628888;
  const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  function views(source: string) {
    const p = parseSig(source);
    return [p.meta.canonical.course!, wire(toFhirR5Dosages(p.fhir, p.course)), wire(p.fhirNext)];
  }
  const query = {
    orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2,
    durationUnit: FhirPeriodUnit.Day, durationValue: 14, eventClock: { HS: "22:00", MORN: "08:00" }
  };
  const initial = "Take 1 tablet in the morning and at bedtime";

  describe("Relative event exceptions and clock limits", () => {
    it.each(["bedtime dose", "dose before sleep", "dose before bedtime"])(
      "removes only the %s on Mondays", exception => {
        for (const dosage of views(initial + " every Monday except the " + exception)) {
          expect(nextDueDoses(dosage, query)).toEqual(["2027-01-04T08:00:00+00:00", "2027-01-11T08:00:00+00:00"]);
          expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(2);
        }
      });

    it.each(["sleep", "bedtime"])("removes the dose before %s only from the successor", event => {
      const source = initial + " for 7 days, then take 2 tablets at the same times except the dose before " + event;
      for (const dosage of views(source)) {
        const stages = importCanonicalCourse(dosage).stages;
        expect(stages.map(s => s.administrations[0].schedule?.recurrence?.anchors))
          .toEqual([[EventTiming.Morning, EventTiming["Before Sleep"]], [EventTiming.Morning]]);
        expect(nextDueDoses(dosage, { ...query, from: "2027-01-11T00:00:00Z" }))
          .toEqual(["2027-01-11T08:00:00+00:00", "2027-01-12T08:00:00+00:00"]);
        expect(calculateTotalUnits({ dosage, ...query }).totalUnits).toBe(28);
      }
    });

    it.each(["", "15 minutes "])("preserves both clocks after the lead %s", lead => {
      const phrase = lead + "before 08:00 or 20 minutes after 17:00";
      for (const dosage of views("Reinsert the ring " + phrase)) {
        const graph = importCanonicalCourse(dosage).stages[0].administrations[0].syntax!.instructionGraph!;
        const limits = graph.actions[0].args[1].clockAlternatives!;
        expect(limits).toHaveLength(2);
        expect(limits[0]).toMatchObject({ relation: "before", time: "08:00:00" });
        expect(limits[0].quantity).toEqual(lead === "15 minutes " ? { value: 15, unit: "min" } : undefined);
        expect(limits[1]).toMatchObject({ relation: "after", time: "17:00:00", quantity: { value: 20, unit: "min" } });
        expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain(phrase);
      }
    });

    it("keeps an unsupported after-bedtime exclusion unresolved", () => {
      const source = initial + " every Monday except the dose after bedtime";
      for (const dosage of views(source)) {
        expect(nextDueDoses(dosage, query)).toEqual([]);
        expect(importCanonicalCourse(dosage).stages[0].administrations[0].provisionalSchedule?.recurrence)
          .toMatchObject({ anchors: ["MORN", "HS"], dayOfWeek: ["mon"] });
        expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" }))
          .toContain("except the dose after bedtime");
      }
    });

    it.each(["", " and after 06:00"])("keeps the mixed-unit clock window%s before another option", extra => {
      const phrase = "45 minutes to 1 hour before 08:00" + extra + " or 20 minutes after 17:00";
      for (const dosage of views("Reinsert the ring " + phrase)) {
        const graph = importCanonicalCourse(dosage).stages[0].administrations[0].syntax!.instructionGraph!;
        // This authored procedure has no primary medication or daily rounds.
        const member = importCanonicalCourse(dosage).stages[0].administrations[0];
        expect(graph.primaryOwnership?.administrationActionIndex).toBeUndefined();
        expect(member.amounts).toBeUndefined();
        expect(member.schedule).toBeUndefined();
        expect(nextDueDoses(dosage, { ...query,
          frequencyDefaults: { byFrequency: { "freq:1/d": ["07:55"] } } })).toEqual([]);
        const limits = graph.actions[0].args[1].clockAlternatives!;
        expect(limits[0].time).toBe("08:00:00");
        expect(limits[0].quantity).toBeUndefined();
        expect(limits[0].and).toEqual(extra ? [{ relation: "after", time: "06:00:00" }] : undefined);
        expect(limits[1]).toMatchObject({ relation: "after", time: "17:00:00", quantity: { value: 20, unit: "min" } });
        expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain(phrase);
      }
    });

    it("keeps the authored range alongside its first structured clock in a conjunction", () => {
      const phrase = "45 minutes to 1 hour before 08:00";
      for (const dosage of views("Reinsert the ring " + phrase + " and after 06:00")) {
        const graph = importCanonicalCourse(dosage).stages[0].administrations[0].syntax!.instructionGraph!;
        // This authored procedure has no primary medication or daily rounds.
        const member = importCanonicalCourse(dosage).stages[0].administrations[0];
        expect(graph.primaryOwnership?.administrationActionIndex).toBeUndefined();
        expect(member.amounts).toBeUndefined();
        expect(member.schedule).toBeUndefined();
        expect(nextDueDoses(dosage, { ...query,
          frequencyDefaults: { byFrequency: { "freq:1/d": ["07:55"] } } })).toEqual([]);
        const limits = graph.actions[0].args.slice(1);
        expect(limits).toMatchObject([
          { relation: "before", text: phrase, normalized: "08:00:00" },
          { relation: "after", normalized: "06:00:00" }
        ]);
        expect(limits[0].quantity).toBeUndefined();
        expect(formatSig(dosage, "long", { locale: "en", realizationMode: "normalized" })).toContain(phrase + " and after 06:00");
      }
    });
  });
});

describe("Translated conditions and Thai time expressions", () => {
  const { AdviceArgumentRole, AdviceForce, AdviceRelation, buildInstructionGraphExtension, formatSig, hasUntranslatedText, importCanonicalCourse, parseSig, projectCanonicalCourse, withPrimitiveTranslation } = Q628888;
  type CanonicalInstructionGraph = Q628888.CanonicalInstructionGraph;
  describe("Supplied conditions and Thai time tokens", () => {
    const parent = "dizziness or nausea";
    const thai = "วิงเวียนหรือรู้สึกคลื่นไส้";
    function call(edge?: string, translated = true) {
      const role = AdviceArgumentRole.Condition;
      const system = "http://snomed.info/sct";
      const graph: CanonicalInstructionGraph = {
        sourceLocale: "en", sourceText: "Call " + (edge ?? "if " + parent),
        actions: [{ force: AdviceForce.Instruction, sourceText: "Call", span: { start: 0, end: 4 },
          predicate: { lemma: "call", semanticClass: "communication", display: "Call" }, args: [] }],
        relations: [{ kind: AdviceRelation.If, toActionIndex: 0, text: edge, condition: {
          operator: "any", text: parent, operands: [
            { role, text: "dizziness", coding: { system, code: "404640003" }, i18n: { th: "เวียนศีรษะ" } },
            { role, text: "nausea", coding: { system, code: "422587007" }, i18n: { th: "คลื่นไส้" } }
          ],
          sourceExtensions: translated ? [{ url: "text", valueString: parent,
            _valueString: withPrimitiveTranslation(undefined, "th", thai) }] : undefined
        } }]
      };
      const rows = [{ extension: [buildInstructionGraphExtension(graph)!] }];
      const course = importCanonicalCourse(rows);
      const wire = projectCanonicalCourse(course);
      return [rows, course, wire.fhir, wire.fhirNext];
    }

    it("prefers supplied wording for an entire typed alternative condition", () => {
      for (const edge of ["if " + parent, undefined]) for (const row of call(edge)) {
        const th = formatSig(row, "long", { locale: "th" });
        expect(th).toContain(thai);
        expect(th).not.toContain("เวียนศีรษะ หรือ คลื่นไส้");
        expect(formatSig(row, "long", { locale: "en" })).toMatch(/dizziness or nausea/i);
        expect(hasUntranslatedText(row, "th")).toBe(false);
      }
    });

    it("keeps a separate clinical restriction and allows untranslated parents to use their leaves", () => {
      for (const row of call("if " + parent + " after dialysis")) {
        const text = formatSig(row, "long", { locale: "th" });
        expect(text).toContain("after dialysis");
        expect(text).not.toContain(thai);
        expect(hasUntranslatedText(row, "th")).toBe(true);
      }
      for (const row of call("if " + parent, false))
        expect(formatSig(row, "long", { locale: "th" })).toContain("เวียนศีรษะ หรือ คลื่นไส้");
    });

    it("keeps the authored clock operands and positions across Thai slash suffixes", () => {
      for (const source of [
        "รับประทาน 1 เม็ด เวลา 8 น./12 น./20 น.",
        "รับประทาน 1 เม็ด เวลา ๘.๐๐ น./12 น./๒๐:๐๐ น."
      ]) {
        const tokens = release628Lex(source);
        for (const clock of source.includes("๘") ? ["๘.๐๐", "12", "๒๐:๐๐"] : ["8", "12", "20"]) {
          const start = source.indexOf(clock);
          expect(tokens.some(t => t.sourceStart === start && t.sourceEnd === start + clock.length)).toBe(true);
        }
        const course = importCanonicalCourse(parseSig(source));
        expect(course.stages[0].administrations[0].schedule?.recurrence?.clocks)
          .toEqual(["08:00:00", "12:00:00", "20:00:00"]);
      }
    });
  });
});

describe("Independent daily clock positions and appointment origins", () => {
  const { calculateTotalUnits, EventTiming, FhirPeriodUnit, importCanonicalCourse, nextDueDoses, projectCanonicalCourse } = Q628888;
  type CanonicalAdministration = Q628888.CanonicalAdministration;
  type FhirDosage = Q628888.FhirDosage;
  describe("Breakfast clocks and event openings", () => {
    const day = FhirPeriodUnit.Day;
    const query = { orderedAt: "2027-01-04T00:00:00Z", from: "2027-01-04T00:00:00Z", timeZone: "UTC", limit: 2 };
    const system = "http://terminology.hl7.org/CodeSystem/v3-GTSAbbreviation";
    const breakfast = (code: string, frequency?: number): FhirDosage => ({
      doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
      timing: { code: { coding: [{ system, code }] }, repeat: {
        ...(frequency === undefined ? {} : { frequency }), period: 1, periodUnit: day,
        when: [EventTiming.Breakfast], timeOfDay: ["09:00:00"]
      } }
    });

    it.each([["QD", undefined, 1], ["QD", 1, 1], ["BID", undefined, 2]] as const)(
      "keeps the written breakfast clock and only independently prescribed doses (%s, frequency %s)",
      (code, frequency, units) => {
        const row = breakfast(code, frequency);
        const expected = units === 1
          ? ["2027-01-04T09:00:00+00:00", "2027-01-05T09:00:00+00:00"]
          : ["2027-01-04T08:00:00+00:00", "2027-01-04T09:00:00+00:00"];
        for (const dosage of [row, { step: [{ component: [breakfast(code, frequency)] }] }, importCanonicalCourse(row)]) {
          expect(nextDueDoses(dosage, query)).toEqual(expected);
          expect(calculateTotalUnits({ dosage, ...query, durationValue: 1, durationUnit: day }).totalUnits).toBe(units);
        }
      }
    );

    it("keeps unequal waits on their own members and refuses an unresolved dialysis opening", () => {
      const event = { coding: [{ system: "urn:clinic:events", code: "dialysis-slot" }] };
      const scheduled = (wait: number, value: number): CanonicalAdministration => ({
        kind: "administration", onsetDays: wait, amounts: [{ quantity: { value, unit: "tab" } }],
        schedule: { recurrence: { frequency: 1, period: 1, periodUnit: day, clocks: ["09:00:00"] } }
      });
      const dialysis: CanonicalAdministration = {
        ...scheduled(3, 2), phaseStart: { anchor: "coded-event", contextCode: event }
      };
      const course = buildReviewCourse([scheduled(1, 1), dialysis], "");
      const exported = projectCanonicalCourse(course);
      for (const dosage of [course, exported.fhir, exported.fhirNext]) {
        const [stage] = importCanonicalCourse(dosage).stages;
        expect(stage.start).toBeUndefined();
        expect(stage.administrations[0].phaseOrigin).toMatchObject({ value: 1, unit: "d" });
        expect(stage.administrations[1]).toMatchObject({
          onsetDays: 3, phaseStart: { anchor: "coded-event", contextCode: event }
        });
        expect(() => nextDueDoses(dosage, query)).toThrowError("requires a treatment-start offset");
        expect(() => calculateTotalUnits({ dosage, ...query, durationValue: 4, durationUnit: day }))
          .toThrowError("requires a treatment-start offset");
      }
    });
  });
});
