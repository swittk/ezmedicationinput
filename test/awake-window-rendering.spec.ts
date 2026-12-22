import { describe, expect, it } from "vitest";
import { parseSig } from "./helpers/r5-parser";

describe("a while-awake window is stated once in English", () => {
  it.each([
    ["Take 1 tablet every 4 hours while awake", "Take 1 tablet orally every 4 hours. While awake."],
    ["2 gtt OU q4h while awake", "Instill 2 drops every 4 hours in each eye. While awake."]
  ])("renders %s without a duplicate window phrase", (sig, text) => {
    const result = parseSig(sig);
    expect(result.longText).toBe(text);
    const window = result.fhir.timing?.repeat?.extension?.find(part => part.url.endsWith("medication-timing-event-window"));
    expect(window?.extension).toEqual([{ url: "start", valueCode: "WAKE" }, { url: "end", valueCode: "HS" }]);
  });
});
