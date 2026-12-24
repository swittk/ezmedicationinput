/** Shared source data only: the ordinary chart and independent prospective
 * checks receive the same authored strings, never one another's answers. */
export const anatomicalLengths=[1,2,4,8,16] as const,intervalLengths=[1,2,4,8,16,32] as const,partitiveLengths=[1,4,16,64,256] as const;
export const anatomicalSource=(n:number)=>Array.from({length:n},()=>"Apply 1 g to skin below the left knee where itchy at noon.").join(" ");
export const intervalSource=(n:number)=>Array.from({length:n},(_,i)=>"Take "+(i+1)+" mg through "+(i+2)+" mg at noon.").join(" ");
export const partitiveSource=(n:number)=>"Give 1 mg through 2 mg in 500 "+"of ".repeat(n)+"mL over 4 hours.";
