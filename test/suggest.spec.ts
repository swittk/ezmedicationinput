import { describe, expect, it } from "vitest";
import {
  suggestSig, getSuggestLocaleAdapter, registerSuggestLocaleAdapter,
  getMedicationLexerLocalePack, registerMedicationLexerLocalePack
} from "../src";
import { parseSig } from "./helpers/r5-parser";
import { AdviceArgumentRole, RouteCode, type ParseOptions } from "../src/types";
import { parseClauseState } from "../src/parser";

const TAB_CONTEXT = { context: { dosageForm: "tablet" } } as const;

describe("suggestSig", () => {
  it("returns default suggestions when input empty", () => {
    const suggestions = suggestSig("", { limit: 5 });
    expect(suggestions.length).toBeGreaterThan(0);
    expect(suggestions[0]).toBe("1 tab po qd");
  });

  it("suggests completions for 1x shorthand", () => {
    const suggestions = suggestSig("1x");
    expect(suggestions).toContain("1x3 po pc");
    expect(suggestions).toContain("1x2 po bid");
  });

  it("extends existing tokens", () => {
    const suggestions = suggestSig("1 tab po q");
    expect(suggestions).toContain("1 tab po qd");
  });

  it("refreshes normalized Thai tail completions after a lexicon replacement", () => {
    const original = getMedicationLexerLocalePack("th")!;
    const input = "หยอดตาขวา 1 หยด วัน";
    const options = { locale: "th", limit: 12 };
    const before = suggestSig(input, options);
    expect(before).toContain(input + "เสาร์");
    try {
      registerMedicationLexerLocalePack({
        ...original,
        listLexemes: () => [...(original.listLexemes?.() ?? []), { surface: "วัน   เสาร์", canonical: "sat" }]
      });
      const updated = suggestSig(input, options);
      expect(updated).toContain(input + " เสาร์");
      expect(updated).not.toContain(input + "เสาร์");
      expect(suggestSig(input, options)).toEqual(updated);
    } finally {
      registerMedicationLexerLocalePack(original);
    }
    expect(suggestSig(input, options)).toEqual(before);
  });

  it("adapts to inferred units from context", () => {
    const suggestions = suggestSig("", { ...TAB_CONTEXT, limit: 3 });
    expect(suggestions).toContain("1 tab po qd");
    expect(suggestions[0]).toBe("1 tab po qd");
  });

  it("propagates numeric dose values from the prefix", () => {
    const suggestions = suggestSig("5 m", { limit: 10 });
    expect(suggestions).toContain("5 mL po qd");
    expect(suggestions[0]).toBe("5 mL po qd");
  });

  it("handles fractional doses without losing defaults", () => {
    const suggestions = suggestSig("0.5 tab", { limit: 10 });
    expect(suggestions).toContain("0.5 tab po qd");
    expect(suggestions[0]).toBe("0.5 tab po qd");
  });

  it("expands PRN suggestions with richer reasons", () => {
    const suggestions = suggestSig("1 tab po prn a", { limit: 10 });
    expect(suggestions).toContain("1 tab po prn anxiety");
  });

  it("accepts custom PRN reasons while keeping defaults", () => {
    const suggestions = suggestSig("1 tab po prn", {
      limit: 15,
      prnReasons: ["agitation", " Pain  "],
    });
    expect(suggestions).toContain("1 tab po prn agitation");
    expect(suggestions).toContain("1 tab po prn pain");
  });

  it("supports multi-token timing cues", () => {
    const suggestions = suggestSig("1 tab po morn hs", { limit: 20 });
    expect(suggestions).toContain("1 tab po morn hs");
  });

  it("supports compact oral meal timing shortcuts", () => {
    expect(suggestSig("1 poc", { limit: 10 })).toContain("1 po c");
    expect(suggestSig("1 popc", { limit: 10 })).toContain("1 po pc");
    expect(suggestSig("1 poac", { limit: 10 })).toContain("1 po ac");
    expect(suggestSig("1 po c", { limit: 10 })).toContain("1 po c");
  });

  it("only emits meal-dash suggestions when dash syntax is actively typed", () => {
    const noDash = suggestSig("1", { limit: 10, enableMealDashSyntax: true });
    expect(noDash.some((value) => value.includes("-"))).toBe(false);

    const dash = suggestSig("1-", { limit: 10, enableMealDashSyntax: true });
    expect(dash.some((value) => value.startsWith("1-0-1"))).toBe(true);
  });

  it("keeps matching when connectors and eye tokens are present", () => {
    const suggestions = suggestSig("1 drop to od q2h", { limit: 20 });
    expect(
      suggestions.some((value) => value.startsWith("1 drop") && value.includes("q2h")),
    ).toBe(true);
  });

  it("suggests interval ranges with PRN reasons", () => {
    const suggestions = suggestSig("500 mg po q4-6h prn pain", { limit: 20 });
    expect(suggestions).toContain("500 mg po q4-6h prn pain");
  });

  it("honors pluralized dose units", () => {
    const suggestions = suggestSig("5 tabs", { limit: 20 });
    expect(suggestions.some((value) => value.startsWith("5 tabs"))).toBe(true);
  });

  it("offers spelled metric unit suggestions", () => {
    const suggestions = suggestSig("500 millig", { limit: 25 });
    expect(suggestions).toContain("500 milligrams po qd");
  });

  it("suggests SI-prefixed mass and volume units", () => {
    const micrograms = suggestSig("50 microg", { limit: 30 });
    expect(micrograms).toContain("50 micrograms po qd");

    const microliters = suggestSig("10 mcl", { limit: 30 });
    expect(microliters).toContain("10 mcL po qd");

    const nanograms = suggestSig("2 ng", { limit: 30 });
    expect(nanograms).toContain("2 ng po qd");

    const liters = suggestSig("1 L", { limit: 30 });
    expect(liters).toContain("1 L po qd");

    const kilograms = suggestSig("0.5 kilogram", { limit: 30 });
    expect(kilograms.some((value) => value.startsWith("0.5 kg") || value.startsWith("0.5 kilograms"))).toBe(true);
  });

  it("suggests household measure units", () => {
    const teaspoons = suggestSig("1 teasp", { limit: 25 });
    expect(teaspoons.some((value) => value.startsWith("1 teaspoon"))).toBe(true);

    const tablespoons = suggestSig("2 tbsp", { limit: 25 });
    expect(tablespoons).toContain("2 tbsp po qd");
  });

  it("disables household measure suggestions when requested", () => {
    const suggestions = suggestSig("1 teasp", {
      limit: 25,
      allowHouseholdVolumeUnits: false,
    });
    expect(suggestions.some((value) => value.includes("teaspoon") || value.includes("tsp"))).toBe(
      false,
    );
  });

  it("uses Thai defaults when the requested locale is Thai", () => {
    const suggestions = suggestSig("", { locale: "th", limit: 5 });
    expect(suggestions[0]).toBe("รับประทาน 1 เม็ด วันละครั้ง");
    expect(suggestions.some((value) => value.includes("tab po"))).toBe(false);
  });

  it("matches mixed-case unit canonicals against Thai locale lexemes", () => {
    const suggestions = suggestSig("", {
      locale: "th",
      limit: 3,
      context: { dosageForm: "oral solution" }
    });
    expect(suggestions[0]).toBe("รับประทาน 1 มล วันละครั้ง");
    expect(suggestions.some((value) => value.includes("mL"))).toBe(false);
  });

  it("completes Thai PRN symptom tails from parser PRN terminology", () => {
    const suggestions = suggestSig("รับประทาน 1 เม็ด เมื่อมีอาการปว", { locale: "th", limit: 5 });
    expect(suggestions).toContain("รับประทาน 1 เม็ด เมื่อมีอาการปวด");
    expect(suggestions.some((value) => value.includes("tab po"))).toBe(false);
  });

  it("completes Thai dose-unit tails from the parser locale lexicon", () => {
    expect(suggestSig("รับประทาน 1 เม", { locale: "th", limit: 5 }))
      .toContain("รับประทาน 1 เม็ด");
  });

  it("prefers complete Thai schedule surfaces over parser-only abbreviated aliases", () => {
    const suggestions = suggestSig("รับประทาน 1 เม็ด ว", { locale: "th", limit: 10 });
    expect(suggestions[0]).toBe("รับประทาน 1 เม็ด วันละครั้ง");
    expect(suggestions).toContain("รับประทาน 1 เม็ด วันเสาร์");
    expect(suggestions).not.toContain("รับประทาน 1 เม็ด วันส");
  });

  it("uses multiword body-site prefixes and ocular abbreviations", () => {
    expect(suggestSig("apply to right e", { limit: 10 })).toContain("apply to right eye");
    const ocular = suggestSig("1 drop to o", { limit: 10 });
    expect(ocular).toEqual(expect.arrayContaining(["1 drop to od", "1 drop to os", "1 drop to ou"]));
  });

  it("keeps into intact as a body-site preposition", () => {
    const suggestions = suggestSig("instill into r", { limit: 10 });
    expect(suggestions).toContain("instill into rectum");
    expect(suggestions.some((value) => value.startsWith("instill in to"))).toBe(false);
  });

  it("completes natural before/after event tails through parser grammar vocabularies", () => {
    expect(suggestSig("รับประทาน 1 เม็ด ก่อนอ", { locale: "th", limit: 8 }))
      .toContain("รับประทาน 1 เม็ด ก่อนอาหาร");
    expect(suggestSig("รับประทาน 1 เม็ด หลังอ", { locale: "th", limit: 8 }))
      .toContain("รับประทาน 1 เม็ด หลังอาหาร");

    const before = suggestSig("take 1 tab bef", { limit: 8 });
    expect(before).toContain("take 1 tab before breakfast");
    const after = suggestSig("take 1 tab after b", { limit: 8 });
    expect(after).toContain("take 1 tab after breakfast");
    expect(after.some((value) => value.includes(" bid"))).toBe(false);
  });

  it("completes Thai body-site aliases from the canonical site terminology", () => {
    expect(suggestSig("ทาบริเวณผ", { locale: "th", limit: 8 }))
      .toContain("ทาบริเวณผิวหนัง");
  });

  it("does not suggest a second route when the parsed prefix already has one", () => {
    const suggestions = suggestSig("1 tab po b", { limit: 10 });
    expect(suggestions[0]).toBe("1 tab po bid");
    expect(suggestions).not.toContain("1 tab po by mouth");
    expect(suggestSig("wash ex", { limit: 10 })).toEqual([]);
  });

  it("exposes distinct semantic trajectories from action-only prefixes", () => {
    const thaiTake = suggestSig("กิน", { locale: "th", limit: 10 });
    expect(thaiTake).toEqual(expect.arrayContaining([
      "กิน 1 เม็ด",
      "กิน 1 เม็ด วันละครั้ง",
      "กิน วันละ 2 ครั้ง",
      "กิน ก่อนอาหาร",
      "กิน หลังอาหาร",
      "กิน ก่อนนอน",
      "กินเมื่อมีอาการปวด",
    ]));

    const thaiApply = suggestSig("ทา", { locale: "th", limit: 10 });
    expect(thaiApply).toEqual(expect.arrayContaining([
      "ทาบริเวณที่มีอาการ",
      "ทา วันละ 2 ครั้ง",
      "ทา ก่อนนอน",
      "ทาเมื่อมีอาการคัน",
    ]));
    expect(thaiApply.some((value) => value.includes("ก่อนอาหาร") || value.includes("หลังอาหาร"))).toBe(false);

    const englishTake = suggestSig("take", { limit: 10 });
    expect(englishTake).toEqual(expect.arrayContaining([
      "take 1 tab",
      "take 1 tab once daily",
      "take twice daily",
      "take before meals",
      "take after meals",
      "take at bedtime",
      "take as needed for pain",
    ]));

    const englishApply = suggestSig("apply", { limit: 10 });
    expect(englishApply).toEqual(expect.arrayContaining([
      "apply to affected area",
      "apply twice daily",
      "apply at bedtime",
      "apply as needed for itching",
    ]));
    expect(englishApply.some((value) => value.includes("before meals") || value.includes("after meals"))).toBe(false);

    for (const [candidate, locale] of [
      ...thaiTake.map((candidate) => [candidate, "th"] as const),
      ...thaiApply.map((candidate) => [candidate, "th"] as const),
      ...englishTake.map((candidate) => [candidate, "en"] as const),
      ...englishApply.map((candidate) => [candidate, "en"] as const),
    ]) {
      expect(parseSig(candidate, { locale }).meta.leftoverText).toBeUndefined();
    }
  });

  it("continues complete dose and classic sig states along semantic trajectories", () => {
    const naturalDose = suggestSig("take 1 tab", { limit: 10 });
    expect(naturalDose).toEqual(expect.arrayContaining([
      "take 1 tab twice daily",
      "take 1 tab before meals",
      "take 1 tab at bedtime",
      "take 1 tab as needed for pain",
    ]));

    const takeBeforeMeals = suggestSig("take before meals", { limit: 10 });
    expect(takeBeforeMeals).toContain("take before meals 1 tab");
    const applyAffectedArea = suggestSig("apply to affected area", { limit: 10 });
    expect(applyAffectedArea).toContain("apply to affected area 1 g");

    const compact = suggestSig("1 tab po", { limit: 10 });
    expect(compact).toEqual(expect.arrayContaining([
      "1 tab po twice daily",
      "1 tab po before meals",
      "1 tab po at bedtime",
      "1 tab po as needed for pain",
    ]));
    for (const candidate of [...naturalDose, ...compact, ...takeBeforeMeals, ...applyAffectedArea]) {
      expect(parseSig(candidate).meta.leftoverText).toBeUndefined();
    }
  });

  it("does not invent oral-tablet trajectories for route-ambiguous specialty verbs", () => {
    expect(suggestSig("inhale", { limit: 10 })).toEqual(expect.arrayContaining([
      "inhale 1 puff",
      "inhale once daily"
    ]));
    for (const action of ["instill", "spray", "inject", "insert"]) {
      const suggestions = suggestSig(action, { limit: 10 });
      expect(suggestions.some((value) => /\b(?:tab|tablet)\b/i.test(value))).toBe(false);
      expect(suggestions.some((value) => value.includes("before meals") || value.includes("after meals"))).toBe(false);
    }
  });

  it("continues lexical completions into the next semantic slot", () => {
    const suggestions = suggestSig("กิน ครั้งล", { locale: "th", limit: 10 });
    expect(suggestions[0]).toBe("กิน ครั้งละ");
    expect(suggestions).toContain("กิน ครั้งละ 1 เม็ด");
    expect(suggestions).toContain("กิน ครั้งละ 1 เม็ด วันละครั้ง");
  });

  it("uses the parser-owned Thai locale lexicon for partial grammar words", () => {
    const suggestions = suggestSig("คว", { locale: "th", limit: 5 });
    expect(suggestions).toContain("ควร");
    expect(suggestions.some((value) => value.includes("tab po"))).toBe(false);
  });

  it("keeps representative suggestions inside the parser language", () => {
    const cases = [
      { prefix: "", options: {} },
      { prefix: "1x", options: {} },
      { prefix: "1 tab po q", options: {} },
      { prefix: "1 tab po prn a", options: {} },
      { prefix: "at 14:3", options: {} },
      { prefix: "ทา", options: { locale: "th" } },
      { prefix: "รับประทาน 1 เม็ด เมื่อมีอาการปว", options: { locale: "th" } },
      { prefix: "รับประทาน 1 เม", options: { locale: "th" } },
      { prefix: "รับประทาน 1 เม็ด ว", options: { locale: "th" } },
      { prefix: "apply to right e", options: {} },
      { prefix: "1 drop to o", options: {} },
      { prefix: "1 tab po b", options: {} },
      { prefix: "รับประทาน 1 เม็ด ก่อนอ", options: { locale: "th" } },
      { prefix: "รับประทาน 1 เม็ด หลังอ", options: { locale: "th" } },
      { prefix: "take 1 tab bef", options: {} },
      { prefix: "take 1 tab after b", options: {} },
      { prefix: "ทาบริเวณผ", options: { locale: "th" } }
    ] as const;
    for (const { prefix, options } of cases) {
      const suggestions = suggestSig(prefix, { ...options, limit: 5 });
      expect(suggestions.length).toBeGreaterThan(0);
      for (const suggestion of suggestions) {
        expect(parseSig(suggestion, options).meta.leftoverText).toBeUndefined();
      }
    }
  });

  it("returns cheaply bounded no-match results instead of default noise", () => {
    expect(suggestSig("zzzz", { limit: 20 })).toEqual([]);
  });

  it("suggests from Thai action terminology instead of falling back to English defaults", () => {
    const suggestions = suggestSig("ทา", { locale: "th", limit: 5 });
    expect(suggestions[0]).toBe("ทา");
    expect(suggestions).toContain("ทา วันละครั้ง");
    expect(suggestions.some((value) => value.includes("tab po"))).toBe(false);
  });

  it("suggests complete administration actions understood by the HPSG parser", () => {
    expect(suggestSig("wash", { limit: 5 })).toContain("wash");
    expect(suggestSig("apply", { limit: 5 })).toContain("apply");
  });

  it("surfaces PRN reasons from the parser terminology rather than a suggester-only shortlist", () => {
    expect(suggestSig("1 tab po prn mig", { limit: 10 })).toContain("1 tab po prn migraine");
  });

  it("surfaces runtime PRN terminology", () => {
    expect(suggestSig("1 tab po prn restp", {
      limit: 10,
      prnReasonMap: { restpainz: { text: "Rest pain Z" } }
    })).toContain("1 tab po prn restpainz");
  });

  it("surfaces runtime route aliases from ParseOptions", () => {
    expect(suggestSig("1 tab cust", {
      limit: 10,
      routeMap: { customoral: RouteCode["Oral route"] }
    })).toContain("1 tab customoral");
  });

  it("surfaces runtime body-site vocabulary", () => {
    expect(suggestSig("apply to spec", {
      limit: 10,
      siteCodeMap: {
        "special spot": { text: "special spot" }
      }
    })).toContain("apply to special spot");
  });

  it("ranks built-in English body sites before matching runtime sites", () => {
    expect(suggestSig("apply to ar", {
      limit: 10,
      siteCodeMap: {
        "arm custom": { text: "arm custom" }
      }
    }).slice(0, 2)).toEqual(["apply to arm", "apply to arm custom"]);
  });

  it("surfaces runtime unit aliases without adding a suggester branch", () => {
    expect(suggestSig("5 sco", {
      limit: 10,
      unitMap: { scoop: "tab" }
    })).toContain("5 scoop po qd");
  });

  it("surfaces runtime custom action terminology without hard-coded suggester branches", () => {
    const suggestions = suggestSig("pai", {
      limit: 5,
      instructionActionMap: {
        paint: {
          code: "paint",
          display: "Paint",
          aliases: ["paint", "painting"]
        }
      }
    });
    expect(suggestions).toContain("paint");
    expect(suggestions).toContain("painting");
  });

  it("short-circuits already complete semantic directions", () => {
    const source = "500 mg po q4-6h prn pain";
    expect(suggestSig(source, { limit: 20 })[0]).toBe(source);
  });

  it("supports time-based suggestions", () => {
    const suggestions = suggestSig("at 9");
    // Should suggest 9:00 am and 9:00 pm at least
    expect(suggestions.some(s => s.includes("at 9:00 am"))).toBe(true);
    expect(suggestions.some(s => s.includes("at 9:00 pm"))).toBe(true);
  });

  it("completes partial times", () => {
    const suggestions = suggestSig("at 14:3");
    expect(suggestions.some(s => s.includes("at 14:30"))).toBe(true);
  });

  it("validates semantic trajectories against caller vocabulary", () => {
    const options = {
      limit: 10,
      context: { dosageForm: "tablet" },
      unitMap: { scoop: "tab" },
      prnReasonMap: { restpainz: { text: "Rest pain Z" } }
    };
    const suggestions = suggestSig("take", options);
    expect(suggestions.length).toBeGreaterThan(1);
    for (const candidate of suggestions) {
      expect(parseSig(candidate, options).meta.leftoverText).toBeUndefined();
    }
  });

  it("does not offer preposed-duration markers as standalone actions", () => {
    expect(suggestSig("of", { limit: 10 })).not.toContain("off");
    expect(suggestSig("pau", { limit: 10 })).not.toContain("pause use");
    expect(parseSig("take 1 tab daily x21d then 7 days off").meta.leftoverText).toBeUndefined();
  });

});


describe("review language suggestion provider completion", () => {
  it("retains omitted registered English clock completion and honors a supplied override", () => {
    const original = getSuggestLocaleAdapter("en");
    const { directTimeSuggestions: _clock, ...directionsOnly } = original;
    try {
      registerSuggestLocaleAdapter({ ...directionsOnly, defaultDirections: () => ["custom directions"] });
      expect(suggestSig("1 tab po at 7:", { locale: "en", limit: 2 }))
        .toEqual(["1 tab po at 7:00 am", "1 tab po at 7:00 pm"]);
      registerSuggestLocaleAdapter({ ...original, directTimeSuggestions: () => ["custom clock"] });
      expect(suggestSig("1 tab po at 7:", { locale: "en", limit: 2 })).toEqual(["custom clock"]);
    } finally { registerSuggestLocaleAdapter(original); }
  });

  it.each([undefined, []] as (string[] | undefined)[])(
    "uses the English provider fallback when a custom PRN completion declines with %s", declined => {
    const original = getSuggestLocaleAdapter("en");
    try {
      registerSuggestLocaleAdapter({ ...original, directPrnCompletion: () => declined });
      expect(suggestSig("1 tab po prn pai", { locale: "en", prnReasons: ["pain"], limit: 2 }))
        .toContain("1 tab po prn pain");
      registerSuggestLocaleAdapter({ ...original, directPrnCompletion: () => ["custom PRN"] });
      expect(suggestSig("1 tab po prn pai", { locale: "en", prnReasons: ["pain"], limit: 2 }))
        .toEqual(["custom PRN"]);
    } finally { registerSuggestLocaleAdapter(original); }
  });

  it.each([
    ["รับประทาน 1 เม็ด @17:", ["รับประทาน 1 เม็ด เวลา 17:00"]],
    ["รับประทาน 1 เม็ด @7:", ["รับประทาน 1 เม็ด เวลา 07:00", "รับประทาน 1 เม็ด เวลา 19:00"]],
    ["รับประทาน 1 เม็ด เวลา 17:", ["รับประทาน 1 เม็ด เวลา 17:00"]],
    ["รับประทาน 1 เม็ด เวลา7", ["รับประทาน 1 เม็ด เวลา 07:00"]]
  ] as const)("keeps Thai clock completions localized: %s", (source, expected) => {
    expect(suggestSig(source, { locale: "th", limit: 2 })).toEqual(expected);
    expect(suggestSig("1 tab po at 7:", { locale: "en", limit: 2 }))
      .toEqual(["1 tab po at 7:00 am", "1 tab po at 7:00 pm"]);
  });
});

describe("review suggestion provider replacement ownership", () => {
  const clockInput = "1 tab po at 7:";
  const stockClocks = ["1 tab po at 7:00 am", "1 tab po at 7:00 pm"];
  const prnInput = "1 tab po prn pai";

  it.each([
    ["custom", () => ["previous clinic clock"]],
    ["empty", () => []],
    ["declined", () => undefined]
  ] as const)("resolves the same English replacement after a %s clock provider", (_name, previousClock) => {
    const original = getSuggestLocaleAdapter("en");
    const { directTimeSuggestions: _clock, ...replacement } = original;
    try {
      registerSuggestLocaleAdapter({ ...original, directTimeSuggestions: previousClock });
      registerSuggestLocaleAdapter({ ...replacement, defaultDirections: () => ["replacement directions"] });
      expect(getSuggestLocaleAdapter("en").directTimeSuggestions?.(clockInput, 2)).toEqual(stockClocks);
      expect(suggestSig(clockInput, { locale: "en", limit: 2 })).toEqual(stockClocks);
    } finally { registerSuggestLocaleAdapter(original); }
  });

  it.each(["en", "th", "xy"])("drops omitted prior optional capabilities when replacing %s", locale => {
    const original = getSuggestLocaleAdapter(locale);
    const replacement = { ...getSuggestLocaleAdapter("generic"), locale };
    try {
      registerSuggestLocaleAdapter({ ...replacement,
        directTimeSuggestions: () => ["previous clock"],
        directRelationSuggestions: () => ["previous relation"],
        actionDisplay: () => "previous action",
        allowsAdjacentArgument: () => true,
        prnReasonLocale: () => "previous locale"
      });
      registerSuggestLocaleAdapter(replacement);
      const resolved = getSuggestLocaleAdapter(locale);
      expect(resolved.directRelationSuggestions).toBe(locale === "en" ? original.directRelationSuggestions : undefined);
      expect(resolved.actionDisplay).toBe(locale === "en" ? original.actionDisplay : undefined);
      expect(resolved.allowsAdjacentArgument).toBeUndefined();
      expect(resolved.prnReasonLocale).toBeUndefined();
      if (locale === "en") expect(resolved.directTimeSuggestions?.(clockInput, 2)).toEqual(stockClocks);
      else expect(resolved.directTimeSuggestions).toBeUndefined();
    } finally { registerSuggestLocaleAdapter({ ...original, locale }); }
  });

  it.each([undefined, []] as (string[] | undefined)[])(
    "keeps an explicitly supplied English clock hook authoritative when returning %s", result => {
    const original = getSuggestLocaleAdapter("en");
    const clock = () => result;
    try {
      registerSuggestLocaleAdapter({ ...original, directTimeSuggestions: clock });
      const resolved = getSuggestLocaleAdapter("en");
      expect(resolved.directTimeSuggestions).toBe(clock);
      expect(resolved.directTimeSuggestions?.(clockInput, 2)).toBe(result);
    } finally { registerSuggestLocaleAdapter(original); }
  });

  it.each([undefined, []] as (string[] | undefined)[])(
    "resolves a declining English PRN provider into a portable capability: %s", declined => {
    const original = getSuggestLocaleAdapter("en"), external = getSuggestLocaleAdapter("qv");
    let calls = 0;
    try {
      registerSuggestLocaleAdapter({ ...original, directPrnCompletion: () => { calls++; return declined; } });
      const resolved = getSuggestLocaleAdapter("en");
      expect(resolved.directPrnCompletion(prnInput, ["pain"], 2)).toEqual(["1 tab po prn pain"]);
      expect(calls).toBe(1);
      registerSuggestLocaleAdapter({ ...resolved, locale: "qv" });
      expect(getSuggestLocaleAdapter("qv").directPrnCompletion(prnInput, ["pain"], 2))
        .toEqual(["1 tab po prn pain"]);
      expect(calls).toBe(2);
      const english = suggestSig(prnInput, { locale: "en", prnReasons: ["pain"], limit: 2 });
      const portable = suggestSig(prnInput, { locale: "qv", prnReasons: ["pain"], limit: 2 });
      expect(english).toContain("1 tab po prn pain");
      expect(portable).toEqual(english);
      expect(calls).toBe(4);
    } finally {
      registerSuggestLocaleAdapter(original);
      registerSuggestLocaleAdapter({ ...external, locale: "qv" });
    }
  });

  it("preserves a successful custom PRN completion inside the resolved portable provider", () => {
    const original = getSuggestLocaleAdapter("en"), external = getSuggestLocaleAdapter("qv");
    let calls = 0;
    try {
      registerSuggestLocaleAdapter({ ...original, directPrnCompletion: () => { calls++; return ["custom PRN"]; } });
      const resolved = getSuggestLocaleAdapter("en");
      expect(resolved.directPrnCompletion(prnInput, ["pain"], 2)).toEqual(["custom PRN"]);
      registerSuggestLocaleAdapter({ ...resolved, locale: "qv" });
      expect(suggestSig(prnInput, { locale: "qv", prnReasons: ["pain"], limit: 2 })).toEqual(["custom PRN"]);
      expect(calls).toBe(2);
    } finally {
      registerSuggestLocaleAdapter(original);
      registerSuggestLocaleAdapter({ ...external, locale: "qv" });
    }
  });

  it("leaves a declining external provider's callback unchanged", () => {
    const original = getSuggestLocaleAdapter("qv");
    const decline = () => undefined;
    try {
      registerSuggestLocaleAdapter({ ...getSuggestLocaleAdapter("generic"), locale: "qv", directPrnCompletion: decline });
      expect(getSuggestLocaleAdapter("qv").directPrnCompletion).toBe(decline);
      expect(getSuggestLocaleAdapter("qv").directPrnCompletion(prnInput, ["pain"], 2)).toBeUndefined();
    } finally { registerSuggestLocaleAdapter({ ...original, locale: "qv" }); }
  });
});


describe("review89 language completion ownership", () => {
  it.each(["custom", "empty", "declined"])("fills an omitted legacy English relation hook independently of prior %s registration", previous => {
    const original = getSuggestLocaleAdapter("en");
    const { directRelationSuggestions: _relation, ...legacy } = original;
    try {
      registerSuggestLocaleAdapter({ ...original, directRelationSuggestions: () =>
        previous === "custom" ? ["prior relation"] : previous === "empty" ? [] : undefined });
      registerSuggestLocaleAdapter({ ...legacy, locale: "en-GB", unitSurface: () => "tablet" });
      expect(suggestSig("Take 1 tablet before bre", { locale: "en-GB", limit: 5 }))
        .toContain("Take 1 tablet before breakfast");
      expect(suggestSig("Take 1 tablet before b", { locale: "en-GB", limit: 5 }))
        .toEqual(["Take 1 tablet before bed", "Take 1 tablet before bedtime", "Take 1 tablet before breakfast"]);
      expect(suggestSig("Take 1 tablet bef", { locale: "en-GB", limit: 20 }))
        .toContain("Take 1 tablet before breakfast");
    } finally { registerSuggestLocaleAdapter(original); }
  });

  it.each([undefined, [], ["clinic relation"]] as (string[] | undefined)[])(
    "preserves an explicitly supplied English relation hook returning %s", result => {
    const original = getSuggestLocaleAdapter("en");
    const relation = () => result;
    try {
      registerSuggestLocaleAdapter({ ...original, directRelationSuggestions: relation });
      const resolved = getSuggestLocaleAdapter("en");
      expect(resolved.directRelationSuggestions).toBe(relation);
      expect(resolved.directRelationSuggestions?.("Take 1 tablet before b", ["breakfast"], () => true, 5)).toBe(result);
    } finally { registerSuggestLocaleAdapter(original); }
  });

  it.each([undefined, "th"])("retains both readings after English at in Thai input (locale=%s)", locale => {
    expect(suggestSig("รับประทาน 1 เม็ด at 8", { locale, limit: 2 }))
      .toEqual(["รับประทาน 1 เม็ด at 8:00 am", "รับประทาน 1 เม็ด at 8:00 pm"]);
    expect(suggestSig("รับประทาน 1 เม็ด AT 8:3", { locale, limit: 2 }))
      .toEqual(["รับประทาน 1 เม็ด at 8:30 am", "รับประทาน 1 เม็ด at 8:30 pm"]);
    expect(suggestSig("รับประทาน 1 เม็ด เวลา8", { locale, limit: 2 }))
      .toEqual(["รับประทาน 1 เม็ด เวลา 08:00"]);
    expect(suggestSig("รับประทาน 1 เม็ด @8", { locale, limit: 2 }))
      .toEqual(["รับประทาน 1 เม็ด เวลา 08:00", "รับประทาน 1 เม็ด เวลา 20:00"]);
    expect(suggestSig("รับประทาน 1 เม็ด at 20", { locale, limit: 2 }))
      .toEqual(["รับประทาน 1 เม็ด at 20:00"]);
  });

  it.each([undefined, "th"])("uses the active final PRN lead and vocabulary together (locale=%s)", locale => {
    for (const lead of ["PRN", "as needed for"]) {
      const prefix = `รับประทาน 1 เม็ด เมื่อปวด; 1 tab ${lead}`;
      expect(suggestSig(`${prefix} hea`, { locale, prnReasons: ["headache"], limit: 5 }))
        .toContain(`${prefix} headache`);
    }
    const thaiPrefix = "1 tab PRN pain; รับประทาน 1 เม็ด เมื่อมีอาการ";
    expect(suggestSig(`${thaiPrefix}ปว`, { locale, prnReasons: ["ปวด"], limit: 5 }))
      .toContain(`${thaiPrefix}ปวด`);
    const repeated = "รับประทาน 1 เม็ด เมื่อปวด; รับประทาน 1 เม็ด เมื่อ";
    expect(suggestSig(`${repeated}คั`, { locale, prnReasons: ["คัน"], limit: 5 }))
      .toContain(`${repeated}คัน`);
  });
});


it("review89 honors the registered PRN vocabulary selector and uses explicit locale only as its fallback", () => {
  const original = getSuggestLocaleAdapter("th");
  let supplied: string[] = [];
  const complete = (_input: string, reasons: string[]) => {
    supplied = reasons;
    return ["clinic PRN completion"];
  };
  try {
    registerSuggestLocaleAdapter({ ...original, prnReasonLocale: () => "en", directPrnCompletion: complete });
    expect(getSuggestLocaleAdapter("th").directPrnCompletion).toBe(complete);
    expect(suggestSig("รับประทาน 1 เม็ด PRN hea", {
      locale: "th", prnReasons: ["headache", "ปวด"], limit: 5
    })).toEqual(["clinic PRN completion"]);
    expect(supplied).toContain("headache");
    expect(supplied).not.toContain("ปวด");
    registerSuggestLocaleAdapter({ ...original, prnReasonLocale: () => undefined, directPrnCompletion: complete });
    expect(suggestSig("รับประทาน 1 เม็ด เมื่อปว", {
      locale: "th", prnReasons: ["headache", "ปวด"], limit: 5
    })).toEqual(["clinic PRN completion"]);
    expect(supplied).toContain("ปวด");
    expect(supplied).not.toContain("headache");
  } finally { registerSuggestLocaleAdapter(original); }
});


describe("mixed-script PRN reason completion", () => {
  it.each([undefined, "th"])("completes custom Thai reasons after English leads (locale=%s)", locale => {
    for (const lead of ["PRN", "as needed", "as needed for"]) {
      for (const prescription of ["รับประทาน 1 เม็ด", "รับประทาน 1 เม็ด เมื่อปวด; 1 tab"]) {
        const prefix = `${prescription} ${lead}`;
        const options = { locale, prnReasons: ["ปวดเข่า", "pain"], limit: 5 };
        const before = structuredClone(options);
        expect(suggestSig(`${prefix} ปว`, options)).toContain(`${prefix} ปวดเข่า`);
        expect(options).toStrictEqual(before);
      }
    }
  });

  it.each([undefined, "th"])("keeps English reason tails English after a Thai prefix (locale=%s)", locale => {
    for (const lead of ["PRN", "as needed", "as needed for"]) {
      for (const prescription of ["รับประทาน 1 เม็ด", "รับประทาน 1 เม็ด เมื่อปวด; 1 tab"]) {
        const prefix = `${prescription} ${lead}`;
        const options = { locale, prnReasons: ["ปวดเข่า", "pain"], limit: 5 };
        const before = structuredClone(options);
        expect(suggestSig(`${prefix} pa`, options)).toContain(`${prefix} pain`);
        expect(options).toStrictEqual(before);
      }
    }
  });

  it("keeps reason-tail selection with the registered provider under another locale", () => {
    const original = getSuggestLocaleAdapter("qv");
    registerSuggestLocaleAdapter({ ...getSuggestLocaleAdapter("th"), locale: "qv" });
    try {
      const options = { locale: "qv", prnReasons: ["ปวดเข่า", "pain"], limit: 5 };
      const before = structuredClone(options);
      expect(suggestSig("1 tab PRN ปว", options)).toContain("1 tab PRN ปวดเข่า");
      expect(suggestSig("1 tab PRN pa", options)).toContain("1 tab PRN pain");
      expect(options).toStrictEqual(before);
    } finally { registerSuggestLocaleAdapter({ ...original, locale: "qv" }); }
  });

  it("honors an explicit provider vocabulary override for a Thai partial reason", () => {
    const original = getSuggestLocaleAdapter("th");
    let offered: string[] = [];
    registerSuggestLocaleAdapter({ ...original, prnReasonLocale: () => "en", directPrnCompletion(_input, reasons) {
      offered = reasons;
      return ["clinic PRN completion"];
    } });
    try {
      const options = { locale: "th", prnReasons: ["ปวดเข่า", "pain"], limit: 5 };
      const before = structuredClone(options);
      expect(suggestSig("รับประทาน 1 เม็ด PRN ปว", options)).toEqual(["clinic PRN completion"]);
      expect(offered).toContain("pain");
      expect(offered).not.toContain("ปวดเข่า");
      expect(options).toStrictEqual(before);
    } finally { registerSuggestLocaleAdapter(original); }
  });
});


describe("registered completion defaults for unfinished input", () => {
  it.each([undefined, "th"])("uses the selected Thai vocabulary for an empty PRN reason (locale=%s)", locale => {
    const options = { locale, prnReasons: ["ปวดศีรษะ"], limit: 1 };
    const before = structuredClone(options);
    expect(suggestSig("รับประทาน 1 เม็ด PRN", options)).toEqual(["รับประทาน 1 เม็ด PRN ปวดศีรษะ"]);
    expect(options).toEqual(before);
    expect(suggestSig("1 tab PRN", { prnReasons: ["headache"], limit: 1 })).toEqual(["1 tab PRN headache"]);
  });

  it.each([undefined, "th"])("offers both halves of an unqualified Thai @ clock (locale=%s)", locale => {
    const options = { locale, limit: 2 }, before = structuredClone(options);
    expect(suggestSig("รับประทาน 1 เม็ด @8", options))
      .toEqual(["รับประทาน 1 เม็ด เวลา 08:00", "รับประทาน 1 เม็ด เวลา 20:00"]);
    expect(suggestSig("รับประทาน 1 เม็ด @8:3", options))
      .toEqual(["รับประทาน 1 เม็ด เวลา 08:30", "รับประทาน 1 เม็ด เวลา 20:30"]);
    expect(suggestSig("รับประทาน 1 เม็ด เวลา8", options)).toEqual(["รับประทาน 1 เม็ด เวลา 08:00"]);
    expect(suggestSig("รับประทาน 1 เม็ด @20", options)).toEqual(["รับประทาน 1 เม็ด เวลา 20:00"]);
    expect(options).toEqual(before);
  });

  it("honors a supplied Thai clock provider", () => {
    const original = getSuggestLocaleAdapter("th");
    const options = { locale: "th", limit: 2 }, before = structuredClone(options);
    const completion = "รับประทาน 1 เม็ด เวลา 09:30";
    const clock = () => [completion];
    try {
      registerSuggestLocaleAdapter({ ...original, directTimeSuggestions: clock });
      expect(getSuggestLocaleAdapter("th").directTimeSuggestions).toBe(clock);
      expect(suggestSig("รับประทาน 1 เม็ด @7", options)).toEqual([completion]);
      expect(options).toEqual(before);
    } finally { registerSuggestLocaleAdapter(original); }
  });

  it("completes an authored Thai action display and respects registered display transforms", () => {
    const original = getSuggestLocaleAdapter("th");
    const display = "ล้างสายสวน";
    const options = { locale: "th", limit: 5, instructionActionMap: {
      "irrigate-catheter": { code: "irrigate-catheter", semanticClass: "administration" as const,
        display, procedural: false, acceptsAmount: true, definesDose: true }
    } };
    const before = structuredClone(options);
    try {
      expect(suggestSig("ล้างสาย", options)).toContain(display);
      registerSuggestLocaleAdapter({
        ...original,
        actionDisplay: (surface, custom) => custom && surface === display ? "ล้างสายตามคลินิก" : undefined
      });
      const transformed = suggestSig("ล้างสาย", options);
      expect(transformed).toContain("ล้างสายตามคลินิก");
      expect(transformed).not.toContain(display);
      registerSuggestLocaleAdapter({ ...original, actionDisplay: () => undefined });
      expect(suggestSig("ล้างสาย", options)).not.toContain(display);
      expect(options).toStrictEqual(before);
    } finally { registerSuggestLocaleAdapter(original); }
  });

  it("supplies the stock English display hook for a legacy replacement while honoring explicit overrides", () => {
    const original = getSuggestLocaleAdapter("en");
    const { actionDisplay: _display, ...replacement } = original;
    const options = { locale: "en", limit: 5, instructionActionMap: {
      "flush-line": { code: "flush-line", semanticClass: "administration" as const, display: "Irrigate the catheter",
        aliases: ["flush-line"], procedural: false, acceptsAmount: true, definesDose: true }
    } };
    const before = structuredClone(options);
    try {
      registerSuggestLocaleAdapter(replacement);
      expect(suggestSig("Irrig", options)).toEqual(["Irrigate the catheter"]);
      registerSuggestLocaleAdapter({ ...replacement, actionDisplay: () => "Clinic irrigation" });
      expect(suggestSig("Clinic irr", options)).toEqual(["Clinic irrigation"]);
      expect(suggestSig("Irrig", options)).toEqual([]);
      expect(options).toEqual(before);
    } finally { registerSuggestLocaleAdapter(original); }
  });
});

describe("focused review authored clock completions", () => {
  it.each(["en", "th"])("does not reinterpret a word ending in at as a clock lead (%s)", locale => {
    const input = "Take 1 tablet now; repeat 1";
    expect(getSuggestLocaleAdapter(locale).directTimeSuggestions?.(input, 2)).toBeUndefined();
  });

  it.each([
    ["Take 1 tablet at 08:30", "en", ["Take 1 tablet at 08:30"]],
    ["Take 1 tablet at 8:30", "en", ["Take 1 tablet at 8:30 am", "Take 1 tablet at 8:30 pm"]],
    ["รับประทาน 1 เม็ด @07:30", "th", ["รับประทาน 1 เม็ด เวลา 07:30"]],
    ["รับประทาน 1 เม็ด @7:30", "th", ["รับประทาน 1 เม็ด เวลา 07:30", "รับประทาน 1 เม็ด เวลา 19:30"]],
    ["รับประทาน 1 เม็ด เวลา08:30", "th", ["รับประทาน 1 เม็ด เวลา 08:30"]]
  ] as const)("preserves the authored clock in %s", (input, locale, expected) => {
    expect(getSuggestLocaleAdapter(locale).directTimeSuggestions?.(input, 2)).toEqual(expected);
    const suggestions = suggestSig(input, { locale, limit: 2 });
    expect(suggestions.slice(0, expected.length)).toEqual(expected);
    if (expected.length === 1) expect(suggestions.join(" ")).not.toMatch(/\bpm\b/iu);
  });
});


describe("lazy PRN vocabulary ownership", () => {
  it.each([
    ["en", "1 tab po at 7:", "cliniclazyreason"],
    ["th", "รับประทาน 1 เม็ด เวลา 17:", "ปวดคลินิกเฉพาะ"]
  ])("does not construct PRN vocabulary for an unrelated direct completion (%s)", (locale, input, reason) => {
    const original = getSuggestLocaleAdapter(locale);
    let reasonVisits = 0;
    registerSuggestLocaleAdapter({ ...original, acceptsSurface(surface) {
      if (surface === reason) reasonVisits++;
      return original.acceptsSurface(surface);
    } });
    try {
      const expected = original.directTimeSuggestions!(input, 2)!;
      expect(suggestSig(input, { locale, prnReasons: [reason], limit: 2 })).toEqual(expected);
      expect(reasonVisits).toBe(0);
    } finally { registerSuggestLocaleAdapter(original); }
  });

  it.each([
    ["en", "1 tab po PRN cli", "cliniclazyreason", "1 tab po PRN cliniclazyreason"],
    ["th", "รับประทาน 1 เม็ด เมื่อปว", "ปวดคลินิกเฉพาะ", "รับประทาน 1 เม็ด เมื่อปวดคลินิกเฉพาะ"]
  ])("constructs the selected vocabulary once for a recognized PRN lead (%s)", (locale, input, reason, expected) => {
    const original = getSuggestLocaleAdapter(locale);
    let reasonVisits = 0;
    registerSuggestLocaleAdapter({ ...original, acceptsSurface(surface) {
      if (surface === reason) reasonVisits++;
      return original.acceptsSurface(surface);
    } });
    try {
      expect(suggestSig(input, { locale, prnReasons: [reason], limit: 1 })).toEqual([expected]);
      expect(reasonVisits).toBe(1);
    } finally { registerSuggestLocaleAdapter(original); }
  });

  it("keeps recognition and vocabulary choice inside a registered lazy provider", () => {
    const original = getSuggestLocaleAdapter("qv");
    let calls = 0;
    let offered: string[] = [];
    registerSuggestLocaleAdapter({ ...getSuggestLocaleAdapter("generic"), locale: "qv",
      completePrn(_input, reasons, limit) {
        calls++;
        offered = reasons("en");
        return ["clinic completion"].slice(0, limit);
      },
      directPrnCompletion() { throw new Error("The lazy provider owns completion"); }
    });
    try {
      expect(suggestSig("clinic reason", { locale: "qv", prnReasons: ["headache", "ปวด"], limit: 1 }))
        .toEqual(["clinic completion"]);
      expect(calls).toBe(1);
      expect(offered).toContain("headache");
      expect(offered).not.toContain("ปวด");
    } finally { registerSuggestLocaleAdapter({ ...original, locale: "qv" }); }
  });
});


describe("review73ba mixed-language PRN completion", () => {
  it.each(["prn", "PRN", "as needed"])("completes a Thai symptom containing a marker after %s", lead => {
    expect(suggestSig(`1 tab po ${lead} เมื่อยกล้าม`, { locale: "th", limit: 5 }))
      .toContain(`1 tab po ${lead} เมื่อยกล้ามเนื้อ`);
  });
  it.each([
    ["1 tab po prn เมื่อยกล้าม", "เมื่อยกล้ามเนื้อ", "1 tab po prn เมื่อยกล้ามเนื้อ"],
    ["1 tab po prn เมื่อปว", "ปวดหัว", "1 tab po prn เมื่อปวดหัว"]
  ])("uses one selected vocabulary and preserves successful Thai completion: %s", (input, reason, expected) => {
    const calls: Array<string | undefined> = [];
    const result = getSuggestLocaleAdapter("th").completePrn!(input, locale => {
      calls.push(locale); return [reason];
    }, 2);
    expect(result).toEqual([expected]);
    expect(calls).toEqual(["th"]);
  });
});

describe("combined and legacy PRN provider fallback", () => {
  it.each([undefined, [] as string[]])("uses the selected legacy hook when combined completion declines with %s", declined => {
    const original = getSuggestLocaleAdapter("en");
    const calls: string[] = [];
    try {
      registerSuggestLocaleAdapter({ ...original,
        completePrn(input) { calls.push("combined"); return input === "hospital lead" ? ["hospital completion"] : declined; },
        directPrnCompletion(input, reasons, limit) {
          calls.push("legacy"); return original.directPrnCompletion(input, reasons, limit);
        }
      });
      expect(suggestSig("Take 1 tablet as needed for pa", { locale: "en", limit: 1 }))
        .toEqual(["Take 1 tablet as needed for pain"]);
      expect(calls).toEqual(["combined", "legacy"]);
      calls.length = 0;
      expect(suggestSig("hospital lead", { locale: "en", limit: 1 })).toEqual(["hospital completion"]);
      expect(calls).toEqual(["combined"]);
    } finally { registerSuggestLocaleAdapter(original); }
  });

  it("does not let a reused stock combined hook bypass an overridden legacy provider", () => {
    const original = getSuggestLocaleAdapter("qv");
    let calls = 0;
    try {
      registerSuggestLocaleAdapter({ ...getSuggestLocaleAdapter("en"), locale: "qv",
        directPrnCompletion() { calls++; return ["selected legacy wording"]; }
      });
      expect(suggestSig("hospital lead", { locale: "qv", limit: 1 })).toEqual(["selected legacy wording"]);
      expect(calls).toBe(1);
    } finally { registerSuggestLocaleAdapter({ ...original, locale: "qv" }); }
  });

  it("retains registered vocabulary when the provider reuses English PRN recognition", () => {
    const original = getSuggestLocaleAdapter("fr");
    try {
      registerSuggestLocaleAdapter({ ...getSuggestLocaleAdapter("en"), locale: "fr", acceptsSurface: () => true });
      expect(suggestSig("1 tab PRN mau", { locale: "fr", prnReasons: ["maux de tête"], limit: 1 }))
        .toEqual(["1 tab PRN maux de tête"]);
    } finally { registerSuggestLocaleAdapter({ ...original, locale: "fr" }); }
  });
});

describe("providerless clock fallback", () => {
  it("keeps ordinary English clocks when no provider owns the requested locale", () => {
    expect(getSuggestLocaleAdapter("fy-CA").locale).toBe("generic");
    expect(suggestSig("Take 1 tablet at 8:", { locale: "fy-CA", limit: 2 }))
      .toEqual(["Take 1 tablet at 8:00 am", "Take 1 tablet at 8:00 pm"]);
  });
  it.each([undefined, [] as string[]])("honors a registered provider's clock decline with %s", declined => {
    const original = getSuggestLocaleAdapter("qv");
    try {
      registerSuggestLocaleAdapter({ ...getSuggestLocaleAdapter("generic"), locale: "qv",
        directTimeSuggestions: () => declined });
      const suggestions = suggestSig("Take 1 tablet at 8:", { locale: "qv", limit: 2 });
      expect(suggestions).not.toContain("Take 1 tablet at 8:00 am");
      expect(suggestions).not.toContain("Take 1 tablet at 8:00 pm");
    } finally { registerSuggestLocaleAdapter({ ...original, locale: "qv" }); }
  });
});


describe("complete clock and PRN fragment ownership", () => {
  it.each([undefined, "th"])("keeps a matched Thai reason attached to its existing lead (%s)", locale => {
    for (const prefix of [
      "รับประทาน 1 เม็ด prn ",
      "รับประทาน 1 เม็ด เมื่อ",
      "1 tab PRN pain; รับประทาน 1 เม็ด เมื่อ",
      "1 tab PRN pain; รับประทาน 1 เม็ดเมื่อ"
    ]) {
      const options = { locale, prnReasons: ["ปวดเมื่อย"], limit: 1 };
      const saved = JSON.stringify(options);
      expect(suggestSig(prefix + "ปวดเมื่อ", options)).toEqual([prefix + "ปวดเมื่อย"]);
      expect(JSON.stringify(options)).toBe(saved);
    }
    expect(suggestSig("รับประทาน 1 เม็ด prn เมื่อ", { locale, prnReasons: ["เมื่อย"], limit: 1 }))
      .toEqual(["รับประทาน 1 เม็ด prn เมื่อย"]);
  });

  it("keeps the registered Thai capability portable and declines an unlicensed embedded lead", () => {
    const original = getSuggestLocaleAdapter("qv");
    try {
      registerSuggestLocaleAdapter({ ...getSuggestLocaleAdapter("th"), locale: "qv" });
      expect(suggestSig("1 tab prn ปวดเมื่อ", { locale: "qv", prnReasons: ["ปวดเมื่อย"], limit: 1 }))
        .toEqual(["1 tab prn ปวดเมื่อย"]);
      const provider = getSuggestLocaleAdapter("qv");
      expect(provider.completePrn?.("1 tab prn clinicianเมื่อ", () => ["ปวด"], 1)).toBeUndefined();
      expect(provider.directPrnCompletion("1 tab prn clinicianเมื่อ", ["ปวด"], 1)).toBeUndefined();
    } finally { registerSuggestLocaleAdapter({ ...original, locale: "qv" }); }
  });

  it.each([
    ["รับประทาน 1 เม็ด @12:00", "รับประทาน 1 เม็ด เวลา 12:00", "12:00:00"],
    ["รับประทาน 1 เม็ด @01:30", "รับประทาน 1 เม็ด เวลา 01:30", "01:30:00"],
    ["รับประทาน 1 เม็ด @23:15", "รับประทาน 1 เม็ด เวลา 23:15", "23:15:00"],
    ["1 tab @12:00", "1 tab at 12:00 pm", "12:00:00"],
    ["1 tab at 12:00", "1 tab at 12:00 pm", "12:00:00"]
  ])("preserves the complete authored clock in %s", (input, expected, clock) => {
    expect(suggestSig(input, { limit: 1 })).toEqual([expected]);
    expect(parseSig(expected).fhir.timing?.repeat?.timeOfDay).toEqual([clock]);
    expect(parseSig(input).fhir.timing?.repeat?.timeOfDay).toEqual([clock]);
  });

  it("retains alternatives for an unfinished hour and the selected time provider", () => {
    expect(suggestSig("รับประทาน 1 เม็ด @12", { limit: 2 }))
      .toEqual(["รับประทาน 1 เม็ด เวลา 00:00", "รับประทาน 1 เม็ด เวลา 12:00"]);
    expect(suggestSig("1 tab @12", { limit: 2 })).toEqual(["1 tab at 12:00 am", "1 tab at 12:00 pm"]);
    const original = getSuggestLocaleAdapter("th");
    try {
      registerSuggestLocaleAdapter({ ...original, directTimeSuggestions: () => ["provider clock"] });
      expect(suggestSig("รับประทาน 1 เม็ด @12:00", { locale: "th", limit: 1 })).toEqual(["provider clock"]);
    } finally { registerSuggestLocaleAdapter(original); }
  });
});


describe("incomplete registered-provider advice prefixes", () => {
  it.each([
    { tail: "ว", locale: "th" },
    { tail: "วั", locale: "th" },
    { tail: "ก่", locale: "th" },
    { tail: "ว", locale: undefined }
  ])("leaves the unfinished $tail prefix available for locale completion ($locale)", fixture => {
    const source = "รับประทาน 1 เม็ด " + fixture.tail;
    const options = fixture.locale ? { locale: fixture.locale } : undefined;
    const parsed = parseSig(source, options);
    expect(parsed.meta.leftoverText).toBe(fixture.tail);
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "tab" });
    expect(parsed.fhir.additionalInstruction ?? []).toEqual([]);
    const suggestions = suggestSig(source, { ...options, limit: 10 });
    expect(suggestions.length).toBeGreaterThan(0);
    expect(suggestions[0]).not.toBe(source);
    expect(suggestions.every(candidate => candidate.startsWith("รับประทาน 1 เม็ด "))).toBe(true);
  });

  it.each([
    { source: "รับประทาน 1 เม็ด เก็บในตู้เย็น", text: "เก็บในตู้เย็น" },
    { source: "รับประทาน 1 เม็ด; ว", text: "ว" },
    { source: "Take 1 tablet quasar", text: "quasar" }
  ])("retains complete unknown or explicitly detached advice: $source", fixture => {
    const parsed = parseSig(fixture.source);
    expect(parsed.meta.leftoverText).toBeUndefined();
    expect(parsed.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "tab" });
    expect(parsed.fhir.additionalInstruction?.some(row => row.text?.toLowerCase().includes(fixture.text))).toBe(true);
  });

  it("uses the current provider vocabulary and gives complete spellings precedence", () => {
    const locale = "qpc", original = getMedicationLexerLocalePack(locale);
    const english = getMedicationLexerLocalePack("en")!;
    const install = (surfaces: string[]) => registerMedicationLexerLocalePack({
      locale, apply: english.apply, completeTokens: english.completeTokens,
      listLexemes: () => surfaces.map(surface => ({ surface, canonical: "provider-cadence" }))
    });
    const source = "Take 1 tablet velo";
    try {
      install(["velorum"]);
      expect(parseSig(source, { locale }).meta.leftoverText).toBe("velo");
      const whole = parseSig(source + " instructions", { locale });
      expect(whole.meta.leftoverText).toBeUndefined();
      expect(whole.fhir.additionalInstruction?.some(row => row.text?.includes("velo instructions"))).toBe(true);

      install(["vetuma"]);
      const replaced = parseSig(source, { locale });
      expect(replaced.meta.leftoverText).toBeUndefined();
      expect(replaced.fhir.additionalInstruction?.some(row => row.text?.toLowerCase() === "velo")).toBe(true);

      install(["velorum", "velo"]);
      const complete = parseSig(source, { locale });
      expect(complete.meta.leftoverText).toBeUndefined();
      expect(complete.fhir.additionalInstruction?.some(row => row.text?.toLowerCase() === "velo")).toBe(true);
      expect(complete.meta.canonical.clauses[0].dose).toMatchObject({ value: 1, unit: "tab" });
    } finally {
      registerMedicationLexerLocalePack(original ?? {
        locale, apply: english.apply, completeTokens: english.completeTokens, listLexemes: () => []
      });
    }
  });
});

describe("reviewc88 PRN and site suggestion ownership", () => {
  it("completes the caller vocabulary for an unregistered locale", () => {
    expect(suggestSig("1 tab po prn doul", { locale: "eo", prnReasons: ["douleur"], limit: 5 }))
      .toContain("1 tab po prn douleur");
  });

  it("preserves a registered provider's declining PRN hook", () => {
    const previous = getSuggestLocaleAdapter("qvn");
    let calls = 0;
    const decline = () => { calls++; return undefined; };
    try {
      registerSuggestLocaleAdapter({ ...getSuggestLocaleAdapter("generic"), locale: "qvn",
        directPrnCompletion: decline });
      expect(suggestSig("1 tab po prn doul", { locale: "qvn", prnReasons: ["douleur"], limit: 5 }))
        .not.toContain("1 tab po prn douleur");
      expect(calls).toBeGreaterThan(0);
      expect(getSuggestLocaleAdapter("qvn").directPrnCompletion).toBe(decline);
    } finally { registerSuggestLocaleAdapter({ ...previous, locale: "qvn" }); }
  });

  it.each([
    ["apply to แข", "apply to แขน", "apply toแขน"],
    ["ทาที่แข", "ทาที่แขน", "ทาที่ แขน"]
  ])("keeps the recognized lead's spacing for %s", (input, expected, rejected) => {
    const suggestions = suggestSig(input, { locale: "th", limit: 10 });
    expect(suggestions).toContain(expected);
    expect(suggestions).not.toContain(rejected);
  });
});


describe("connector and nominal ownership in unfinished directions", () => {
  it.each([
    { source: "กิน ครั้งละ", locale: "th", amount: "กิน ครั้งละ 1 เม็ด" },
    { source: "Take per-dose", locale: "en", amount: "Take per-dose 1 tab" }
  ])("keeps a declared connector outside the selected Object: $source", fixture => {
    const state = parseClauseState(fixture.source, { locale: fixture.locale });
    expect(state.primaryClause.method?.coding?.code).toBe("738990001");
    expect(state.primaryClause.dose).toBeUndefined();
    expect(state.primaryClause.evidence).toContainEqual(expect.objectContaining({
      rule: "hpsg.lex.connector", lexicalCategory: "connector"
    }));
    expect(state.selectedHpsgSign?.synsem.valence.instructionActions?.[0]?.args).toEqual([]);
    expect(state.tokens.every(token => state.consumed.has(token.index))).toBe(true);
    expect(suggestSig(fixture.source, { locale: fixture.locale })).toContain(fixture.amount);
  });

  it("preserves a caller-defined Object whose surface also names a connector", () => {
    const options: ParseOptions = { locale: "en", instructionConceptMap: {
      per: { code: "clinic-object", role: AdviceArgumentRole.Object, display: "clinic object" }
    } };
    const before = structuredClone(options);
    const state = parseClauseState("Take per", options);
    expect(state.selectedHpsgSign?.synsem.valence.instructionActions?.[0]?.args)
      .toContainEqual(expect.objectContaining({ role: AdviceArgumentRole.Object,
        text: "per", conceptId: "clinic-object" }));
    expect(state.primaryClause.method).toBeUndefined();
    expect(suggestSig("Take per", options)).toEqual([]);
    expect(options).toEqual(before);
  });

  it("preserves an unresolved complete noun without adding an oral dose", () => {
    const state = parseClauseState("Take blue cap", { locale: "en" });
    expect(state.selectedHpsgSign?.synsem.valence.instructionActions?.[0]?.args)
      .toEqual([expect.objectContaining({ role: AdviceArgumentRole.Object, text: "blue cap" })]);
    expect(state.primaryClause.method).toBeUndefined();
    expect(suggestSig("Take blue cap", { locale: "en" })).toEqual([]);
  });
});
