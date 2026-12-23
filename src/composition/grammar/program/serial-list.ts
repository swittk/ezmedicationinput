import type {ControlMarker} from "../../domain";
/** List commas take the following overt coordinator in the very same list.
 * An explicit AND, independent semicolon, or sealed group never does. */
export function disjunctiveLink(marker:ControlMarker,governor:ControlMarker){return marker.kind==="or"||!!marker.listDelimiter&&governor.kind==="or";}
export function disjunctiveLinks(markers:Iterable<ControlMarker>){
 const out=new Set<ControlMarker>(),pending:ControlMarker[]=[];
 for(const m of markers){if(m.listDelimiter){pending.push(m);continue;}
  if(disjunctiveLink(m,m)){out.add(m);for(const comma of pending)out.add(comma);}
  pending.length=0;
 }return out;
}
