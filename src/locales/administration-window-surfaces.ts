import {ADMINISTRATION_WINDOW_INSTRUCTIONS} from "./administration-windows";
import {lexInput} from "../lexer/lex";
import {EN_EVENT_POSITION_TERMS,TH_EVENT_POSITION_TERMS} from "./event-terms";
import {ENGLISH_COURSE} from "./course/en";
import {THAI_COURSE} from "./course/th";
import type {EventTiming} from "../types";
type Window={start:EventTiming;end:EventTiming};
export type NamedWindowSurface={surface:string;parts:string[];window:Window};
const rows:NamedWindowSurface[]=[],known=new Set<string>();
function add(surface:string|undefined,locale:string,window:Window){
 if(!surface)return;const key=JSON.stringify([surface,locale,window.start,window.end]);if(known.has(key))return;
 known.add(key);const parts=lexInput(surface,{locale}).map(t=>t.lower);
 if(parts.length)rows.push({surface,parts,window});
}
// One source dictionary, not a second pair of event selectors. For a named
// interval, the stock locale's long spelling must denote the same endpoints.
for(const entry of ADMINISTRATION_WINDOW_INSTRUCTIONS){const w=entry.eventWindow;if(!w)continue;
 add(entry.parts.join(" "),"en",w);add(entry.i18n?.th,"th",w);
 for(const [locale,words,terms] of [["en",ENGLISH_COURSE,EN_EVENT_POSITION_TERMS],["th",THAI_COURSE,TH_EVENT_POSITION_TERMS]]as const)
  add(words.eventWindow(terms[w.start]??w.start,terms[w.end]??w.end),locale,w);
}
export const stockWindowSurfaces:readonly NamedWindowSurface[]=rows;
