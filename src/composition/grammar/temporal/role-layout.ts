import {oneOf} from "../../bounded";
const flag=oneOf(false,true);
export interface Occupancy {readonly immediate:boolean;readonly position:boolean;readonly calendar:boolean;readonly cadence:boolean;readonly course:boolean;readonly count:boolean;readonly limit:boolean;readonly start:boolean;readonly end:boolean;readonly exclusion:boolean}
export const roleLayout={immediate:flag,position:flag,calendar:flag,cadence:flag,course:flag,count:flag,limit:flag,start:flag,end:flag,exclusion:flag};
export const occupiedRoleNames=Object.keys(roleLayout) as (keyof Occupancy)[];
export function roleEquations<T>(f:(key:keyof Occupancy)=>T):{[K in keyof Occupancy]:T}{
 const out={} as Record<keyof Occupancy,T>;for(const k of occupiedRoleNames)out[k]=f(k);return out;
}
