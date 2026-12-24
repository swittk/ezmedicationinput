/** Authored sources shared by the public/ownership checks and their whole-registry proofs. */
export const measuredExclusion=["Instill 1 drop into left eye at noon, not into right eye.","Instill 1 drop into left eye, not into right eye, at noon.",
 "Instill 1 drop into left eye at noon and not into right eye."] as const;
export const unrelatedExclusion=["Take 1 tablet daily, not into wound.","Apply 1 g twice daily, not into wound.","Do not apply 1 g around wound, not into eyes.",
 "Apply 1 g to skin, not twice daily.","Apply 1 g to skin. Not into eyes.","Apply 1 g to skin, do not wash eyes.","Apply 1 g to skin or not into eyes."] as const;
export const unmeasuredExclusion=["Instill into left eye, not into right eye, at noon.","Instill into left eye at noon, not into right eye."] as const;
export const exclusionLengths=[1,2,4,8,16] as const;
export const exclusions=(n:number)=>Array.from({length:n},()=>"Instill 1 drop into left eye, not into right eye, at noon.").join(" ");
export const fringeLengths=[2,4,8,16,32,64,128] as const;
export function fringe(n:number){const times=Array.from({length:n},(_,i)=>String((i/60)|0).padStart(2,"0")+":"+String(i%60).padStart(2,"0"));
    const text="Take 1 tablet at "+times.join(" and at ")+" on Monday from 2027-01-04 through 2027-01-31, maximum 3 tablets per day.";return {times,text};}
export const mixedCare=[
  ["Do not crush and take 2 tablets at noon.",2,"crush",false,"and"],["Take 2 tablets at noon and do not crush.",2,"crush",false,"and"],
  ["If dizzy, do not crush and take 2 tablets at noon.",2,"crush",true,"and"],["Take 2 tablets at noon and if dizzy do not crush.",2,"crush",true,"and"],
  ["Do not take 3 tablets at 08:00 and take 1 tablet at noon.",1,"take",false,"and"],
  ["If dizzy, do not crush, then take 1 tablet at noon.",1,"crush",true,"administrationTarget"],
  ["Take 1 tablet at noon, then do not crush.",1,"crush",false,"administrationSource"],
  ["Take 1 tablet at noon then if dizzy do not take 3 tablets at 08:00.",1,"take",true,"administrationSource"],
 ] as const;
export const careLengths=[1,2,4,8,16,32] as const;
export const careSeries=(n:number)=>Array.from({length:n},()=> "Do not crush and take 1 tablet at noon").join(". ")+".";

export const calendarExceptionLengths=[2,4,8,16,32,64];
export function calendarExceptionCase(n:number){
 const start=Date.UTC(2027,0,5),days=Array.from({length:n},(_,i)=>new Date(start+86400000*i).toISOString().slice(0,10));
 return {days,source:"Take 1 tablet daily maximum 3 tablets per day except "+days.join(" and ")+".",options:{locale:"en"}};
}
export const requiredRelativeLengths=[1,2,4,8,16];
export const requiredRelativeChain=(n:number)=>Array(n).fill("1 tablet now then repeat 2 tablets after 6 hours").join("; ");
export const unmeasuredTreatmentCases=[
 ["Instill into left eye.","1290031003",undefined],["Apply to skin twice daily.","181469002",2],
 ["Apply around wound once daily.","around",1],["If dizzy, apply to skin twice daily.","181469002",2]
] as const;

export const cycleSource='Take 1 tablet at noon for 2 days then stop for 3 days repeat for 2 cycles';
