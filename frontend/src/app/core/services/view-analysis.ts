import type { PreviewRecord } from '../models/dynamic-view-schema.model';
export interface ViewFilter {fieldId:string; value:string;}
export interface SummaryRow {group:string; count:number; numericCount:number; sum:number; average:number|null; min:number|null; max:number|null;}
export function summarizeRows(rows:PreviewRecord[], groupField:string, numericField:string, value:(row:PreviewRecord,id:string)=>unknown):SummaryRow[] {
 const groups=new Map<string,SummaryRow>();
 for(const row of rows){
  const raw=groupField?value(row,groupField):'All records';
  const group=raw===null||raw===undefined||raw===''?'(Blank)':String(raw);
  let result=groups.get(group);
  if(!result){result={group,count:0,numericCount:0,sum:0,average:null,min:null,max:null};groups.set(group,result);}
  result.count++;
  const v=numericField?value(row,numericField):null;
  const n=typeof v==='number'?v:typeof v==='string'&&v.trim()!==''?Number(v):NaN;
  if(Number.isFinite(n)){result.numericCount++;result.sum+=n;result.min=result.min===null?n:Math.min(result.min,n);result.max=result.max===null?n:Math.max(result.max,n);result.average=result.sum/result.numericCount;}
 }
 return [...groups.values()];
}
