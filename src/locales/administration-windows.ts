import source from "../hpsg/lexical-classes.json";
import {EventTiming} from "../types";
export const ADMINISTRATION_WINDOW_INSTRUCTIONS = (source.administrationWindowInstructions ?? [])
  .map((entry) => ({
    parts: [...entry.parts],
    text: entry.text,
    offsetOnly: (entry as { offsetOnly?: boolean }).offsetOnly === true,
    i18n: entry.i18n ? { ...entry.i18n } : undefined,
    relation: entry.relation as "before" | "after" | undefined,
    activity: entry.activity as string | undefined,
    eventWindow: (
      (entry as { when?: keyof typeof EventTiming }).when &&
      (entry as { windowEnd?: keyof typeof EventTiming }).windowEnd
    ) ? {
      start: EventTiming[(entry as { when: keyof typeof EventTiming }).when],
      end: EventTiming[(entry as { windowEnd: keyof typeof EventTiming }).windowEnd]
    } : undefined
  }))
  .sort((left, right) => right.parts.length - left.parts.length);

// The default rendering and the original lexicon share these named intervals.
// A custom formatter or an unlisted pair retains its distinct endpoint wording.
type Window={start:EventTiming;end:EventTiming};
const named=new Map<string,{text:string;i18n?:Record<string,string|undefined>}>();
for(const r of ADMINISTRATION_WINDOW_INSTRUCTIONS){
 if(!r.eventWindow)continue;
 const key=r.eventWindow.start+"|"+r.eventWindow.end,old=named.get(key);
 if(!old||r.text.length<old.text.length)named.set(key,r);
}
export function namedWindowText(w:Window,locale:string):string|undefined{
 const term=named.get(w.start+"|"+w.end);return locale==="en"?term?.text:term?.i18n?.[locale];
}
