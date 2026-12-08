import { describe, expect, it } from "vitest";
import {
  AdviceArgumentRole, AdviceRelation, FhirPeriodUnit, compareDosages, combineMultilingualDosages,
  parseSig, importCanonicalCourse, toFhirR5Dosages, toDosageDetails, formatSig,
  nextDueDoses, calculateTotalUnits, type FhirDosage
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
        expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" })).toContain("at onset of pain");
        expect(formatSig(input, "long", { locale: "th", realizationMode: "normalized" })).toMatch(/เมื่อเริ่ม(?:มี)?(?:อาการ)?ปวด/u);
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
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .toMatch(/with\s+5\s*mL\s+(?:of\s+)?water/iu);
      expect(formatSig(input, "long", { locale: "en", realizationMode: "normalized" }))
        .not.toMatch(/granules\s+5\s*mL/iu);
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
      inputs = [native, fresh(Q901.toFhirR5Dosages(projection.fhirNext)), fresh(projection.fhirNext)];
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
        const gargleGuard = /\bgargle\b[^.!?;]*(?:unless your throat is numb|if your throat is not numb|if not your throat is numb)/i;
        if (fixture.warning === "swallow") {
          expect.soft(en, fixture.id + index).toMatch(gargleGuard);
          expect.soft(en, fixture.id + index).toMatch(/\bdo not swallow if your throat is numb\b/i);
        } else {
          const positiveHold = /(?:^|[.!?;]\s*|\band\s+)hold\b[^.!?;]*\bif your throat is numb\b/i;
          expect.soft(gargleGuard.test(en) || positiveHold.test(en), fixture.id + index).toBe(true);
          expect.soft(en, fixture.id + index).not.toMatch(/\b(?:do not|don't|not)\s+hold\b/i);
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
          expect.soft(member.schedule?.recurrence, fixture.id + index).toMatchObject({ frequency: 1, period: 1, periodUnit: "d" });
        }
        for (const member of guarded) expect.soft(member.predicate, fixture.id + index).toMatchObject(
          { kind: "not", condition: { kind: "state", name: "dizzy", expected: true } });
        expect.soft(Q901.nextDueDoses(input, { ...query, evaluateCondition: () => false }), fixture.id + index).toEqual(fixture.blockedDue);
        expect.soft(Q901.calculateTotalUnits({ dosage: input, ...query, durationValue: 1, durationUnit: "d", evaluateCondition: () => false }), fixture.id + index)
          .toMatchObject({ totalUnits: fixture.blockedTotal, unit: fixture.unit });
        expect.soft(Q901.nextDueDoses(input, { ...query, evaluateCondition: () => true }), fixture.id + index).toEqual([
          "2026-11-22T18:00:00+00:00", "2026-11-22T20:00:00+00:00"
        ]);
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


describe("FULL623425 root configured meal source-day ownership", () => {
  const row = (elapsed: boolean): FhirDosage => ({
    doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
    timing: { repeat: {
      count: 2, when: [Q901.EventTiming["After Breakfast"], Q901.EventTiming["After Dinner"]],
      ...(elapsed ? { offset: 60 } : {}),
      boundsDuration: { value: 1, unit: "d", code: "d", system: "http://unitsofmeasure.org" },
      extension: [{ url: "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
        valueCode: "event-source-day" }]
    } }
  });
  const scenarios = [
    { name: "configured UTC", timeZone: "UTC", from: "2027-01-02T00:00:00Z", breakfast: "08:00", elapsed: false,
      expected: ["2027-01-02T09:00:00+00:00", "2027-01-03T00:30:00+00:00"], withinOneDay: 1 },
    { name: "configured fall-back civil clock", timeZone: "America/New_York", from: "2027-11-07T00:00:00-04:00",
      breakfast: "01:30", elapsed: false,
      expected: ["2027-11-07T02:30:00-05:00", "2027-11-08T00:30:00-05:00"], withinOneDay: 1 },
    { name: "authored fall-back elapsed offset", timeZone: "America/New_York", from: "2027-11-07T00:00:00-04:00",
      breakfast: "01:30", elapsed: true,
      expected: ["2027-11-07T01:30:00-05:00", "2027-11-08T00:30:00-05:00"], withinOneDay: 1 },
    { name: "configured spring-gap civil clock", timeZone: "America/New_York", from: "2027-03-14T00:00:00-05:00",
      breakfast: "01:30", elapsed: false,
      expected: ["2027-03-15T00:30:00-04:00"], withinOneDay: 0 },
    { name: "authored spring-gap elapsed offset", timeZone: "America/New_York", from: "2027-03-14T00:00:00-05:00",
      breakfast: "01:30", elapsed: true,
      expected: ["2027-03-14T03:30:00-04:00", "2027-03-15T00:30:00-04:00"], withinOneDay: 1 }
  ];
  for (const scenario of scenarios) it.each(forms)("I01 retains " + scenario.name + " in %s", form => {
    const wire = row(scenario.elapsed);
    const input = form === "native" ? importCanonicalCourse(wire) : form === "r5" ? fresh(wire)
      : fresh({ step: [{ component: [{ doseAndRate: wire.doseAndRate, timing: wire.timing }] }] });
    const saved = structuredClone(input);
    const options = {
      orderedAt: scenario.from, from: scenario.from, timeZone: scenario.timeZone, limit: 6,
      eventClock: { CM: scenario.breakfast, CV: "23:30" }, mealOffsets: { PCM: 60, PCV: 60 }
    };
    expect(importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence?.offset)
      .toBe(scenario.elapsed ? 60 : undefined);
    expect(nextDueDoses(input, options)).toEqual(scenario.expected);
    expect(Q901.nextDueDosesDetailed(input, options).map(item => item.time)).toEqual(scenario.expected);
    expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 4, durationUnit: "d" }))
      .toMatchObject({ totalUnits: scenario.expected.length, unit: "tab" });
    expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 1, durationUnit: "d" }))
      .toMatchObject({ totalUnits: scenario.withinOneDay, unit: "tab" });
    expect(input).toStrictEqual(saved);
  });

  it.each(forms)("I01 retains an independent actual phase end in %s", form => {
    const course = importCanonicalCourse(row(false));
    course.stages[0].end = { anchor: "treatment-start", displacement: { value: 1, unit: "d", code: "d",
      system: "http://unitsofmeasure.org" } };
    const projected = Q901.projectCanonicalCourse(course);
    const input = form === "native" ? course : form === "r5" ? fresh(projected.fhir) : fresh(projected.fhirNext);
    const saved = structuredClone(input);
    const options = { orderedAt: "2027-01-02T00:00:00Z", from: "2027-01-02T00:00:00Z", timeZone: "UTC", limit: 6,
      eventClock: { CM: "08:00", CV: "23:30" }, mealOffsets: { PCM: 60, PCV: 60 } };
    expect(nextDueDoses(input, options)).toEqual(["2027-01-02T09:00:00+00:00"]);
    expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 4, durationUnit: "d" }))
      .toMatchObject({ totalUnits: 1, unit: "tab" });
    expect(input).toStrictEqual(saved);
  });
});


describe("FULL623589 root source-date, onset and retained wording", () => {
  const view = (row: FhirDosage, form: typeof forms[number]) =>
    form === "native" ? importCanonicalCourse(row) : form === "r5" ? fresh(row)
      : fresh({ step: [{ component: [{ ...row }] }] });

  for (const from of ["2026-12-09T08:00:00Z", "2026-12-09T08:45:00Z", "2026-12-09T09:01:00Z"])
    it.each(forms)("I03 keeps configured source-date eligibility from " + from + " in %s", form => {
      const row: FhirDosage = {
        doseAndRate: [{ doseQuantity: { value: 1, unit: "tab" } }],
        timing: { repeat: {
          when: [Q901.EventTiming["After Breakfast"]],
          boundsDuration: { value: 1, unit: "d", code: "d", system: "http://unitsofmeasure.org" },
          extension: [{ url: "urn:ezmedicationinput:StructureDefinition:timing-course-length-reference",
            valueCode: "event-source-day" }]
        } }
      };
      const input = view(row, form), saved = structuredClone(input);
      const options = { orderedAt: "2026-12-08T08:30:00Z", from, timeZone: "UTC", limit: 4,
        eventClock: { CM: "08:00" }, mealOffsets: { PCM: 60 } };
      const expected = from === "2026-12-09T09:01:00Z" ? [] : ["2026-12-09T09:00:00+00:00"];
      const recurrence = importCanonicalCourse(input).stages[0].administrations[0].schedule?.recurrence;
      expect(recurrence?.offset).toBeUndefined();
      expect(recurrence?.count).toBeUndefined();
      expect(nextDueDoses(input, options)).toEqual(expected);
      expect(Q901.nextDueDosesDetailed(input, options).map(item => item.time)).toEqual(expected);
      expect(calculateTotalUnits({ dosage: input, ...options, durationValue: 4, durationUnit: "d" }))
        .toMatchObject({ totalUnits: expected.length, unit: "tab" });
      expect(input).toStrictEqual(saved);
    });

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
        expect(thai).toBe("โทรติดต่อแพทย์ของคุณถ้ามีผื่น.");
        expect(Q901.hasUntranslatedText(input, "th")).toBe(false);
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
