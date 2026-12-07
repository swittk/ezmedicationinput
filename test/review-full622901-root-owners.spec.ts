import { describe, expect, it } from "vitest";
import * as Q901 from "../src/index";
import type { CanonicalCourse, FhirDosage, FhirR6DosageInstruction } from "../src/index";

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
