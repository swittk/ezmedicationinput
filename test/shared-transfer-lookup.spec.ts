import { expect, it } from "vitest";
import { parseSig, parseSigAsync } from "../src";

it.each(["sync", "async"])("keeps the shared transfer on its two selected weekday sites (%s)", async kind => {
  const source = "Pour 3 mL into a cup; apply to the wound at 08:00 on Monday and at 19:00 on Friday.";
  const requests: object[] = [];
  const check = (r: { text: string }) => {
    expect(r.text).toBe("wound");
    requests.push(r);
    return undefined;
  };
  const p = kind === "sync" ? parseSig(source, { siteCodeResolvers: check })
    : await parseSigAsync(source, { siteCodeResolvers: async r => check(r) });
  expect(requests).toHaveLength(2);
  expect(requests[1]).toBe(requests[0]);
  expect(p.meta.canonical.clauses.map(c => [c.site?.text, c.dose?.value,
    c.schedule?.dayOfWeek, c.schedule?.timeOfDay])).toEqual([
    ["wound", 3, ["mon"], ["08:00:00"]], ["wound", 3, ["fri"], ["19:00:00"]]
  ]);
});
