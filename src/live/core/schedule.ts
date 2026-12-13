import {pages,request} from './http';
export type Project={projectId:string,name:string,projectCode:string,primaryProjectManagerName?:string};
export type Task={id:string,projectId:string,status:string,planId?:string,operatorId?:string,operatorDisplayName?:string,dueAt?:string,surveyType?:string,instructions?:string,taskCode?:string,latestSubmissionId?:string};
export type Occurrence={id:string,plannedStartAt:string,plannedEndAt?:string,surveyPlanId?:string,status:string,version?:string};
export type Plan={id:string,projectId:string,plannedAt:string,status:string,surveyType?:string,occurrences?:Occurrence[]};
export type Dataset={id:string,versionNo:number,integrityStatus:string,submittedAt?:string};
export type Event={id:string,at:string,dueAt?:string,label:string,href:string,kind:'survey'|'field'|'plan',status?:string,code?:string};
export function projectRoot(id:string){return '/projects/'+encodeURIComponent(id);}
export const projects=(signal:AbortSignal)=>pages<Project>('/projects',signal);
export const surveys=(id:string,signal:AbortSignal)=>pages<Task>(projectRoot(id)+'/survey-tasks',signal);
export const fields=(id:string,signal:AbortSignal)=>pages<Task>(projectRoot(id)+'/field-inspection-tasks',signal,'afterId');
export async function plans(id:string,signal:AbortSignal){
 const summaries=await pages<Plan>(projectRoot(id)+'/survey-plans',signal),rows:Plan[]=[];
 for(let i=0;i<summaries.length;i+=6){
   const chunk=await Promise.all(summaries.slice(i,i+6).map(p=>request<Plan>('/survey-plans/'+p.id,{signal})));
   rows.push(...chunk);
 }
 return rows;
}
export const taskLabel=(task:Task)=>({BASELINE:'Khảo sát cơ sở',PERIODIC:'Khảo sát định kỳ',AD_HOC:'Khảo sát bổ sung'}[task.surveyType||''] || 'Nhiệm vụ khảo sát');
export function schedule(project:string,plans:Plan[],tasks:Task[],fields:Task[]){
 const results=new Map<string,Event>();const children=new Set(plans.flatMap(p=>(p.occurrences||[]).map(o=>o.surveyPlanId)));
 for(const plan of plans){
   const occurrences=plan.occurrences?.length?plan.occurrences:children.has(plan.id)?[]:[{id:plan.id,plannedStartAt:plan.plannedAt,surveyPlanId:plan.id,status:plan.status}];
   for(const o of occurrences){
     const assigned=tasks.filter(t=>t.planId===(o.surveyPlanId || o.id));
     if(assigned.length){for(const task of assigned)results.set(task.id,{id:task.id,at:o.plannedStartAt,dueAt:task.dueAt,label:taskLabel(task),href:'#/'+project+'/survey/'+task.id,kind:'survey',status:task.status,code:task.id.slice(0,4)});}
     else {
       const href='#/'+project+'/plan/'+plan.id+(plan.occurrences?.length?'/'+o.id:'');
       results.set(o.id,{id:o.id,at:o.plannedStartAt,label:'Kế hoạch bay',href,kind:'plan',status:o.status,code:o.id.slice(0,4)});
     }
   }
 }
 for(const task of tasks)if(task.dueAt&&!results.has(task.id))results.set(task.id,{id:task.id,at:task.dueAt,dueAt:task.dueAt,label:'Hạn nộp khảo sát',href:'#/'+project+'/survey/'+task.id,kind:'survey',status:task.status,code:task.id.slice(0,4)});
 for(const task of fields)if(task.dueAt)results.set(task.id,{id:task.id,at:task.dueAt,dueAt:task.dueAt,label:'Hạn đo đạc',href:'#/'+project+'/field/'+task.id,kind:'field',status:task.status,code:task.id.slice(0,4)});
 return Array.from(results.values()).sort((a,b)=>Date.parse(a.at)-Date.parse(b.at));
}
export const day=86400000;
export function monday(){const now=new Date(Date.now()+7*3600000);return Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()-(now.getUTCDay()+6)%7);}
export const weekDate=(stamp:number)=>new Intl.DateTimeFormat('vi-VN',{weekday:'short',day:'2-digit',month:'2-digit',timeZone:'UTC'}).format(stamp);
