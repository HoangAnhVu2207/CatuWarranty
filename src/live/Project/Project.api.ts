import {ApiError, errorText, pages, request} from '../core/http';
import {projectRoot} from '../core/schedule';

type Upload = {id:string; fileId:string; status:string; version:string; partSizeBytes:number};
type ProjectFields = {name:string; code:string; primaryPmId:string; handoverDate:string; warrantyEndDate:string};
export type Handover = {id:string; documentNo:string; handoverDate:string; fileId:string|null};

export const activeManagers = (signal:AbortSignal) => pages<{userId:string; displayName:string}>('/users?role=PM&status=ACTIVE', signal);
export const handovers = (project:string, signal:AbortSignal) => request<{items:Handover[]}>(projectRoot(project)+'/handover-documents', {signal});

export type Warranty = {id:string;roadSectionId?:string;handoverDate:string;startDate:string;endDate:string;status:string};
export type Overview = {projectId:string;locality?:string;version:string;warranties:Warranty[]};
export type WorkPackageRoadSection = {
  roadSectionId:string;
  code:string;
  name?:string;
  currentVersionId?:string|null;
  versionNo?:number|null;
};
export type WorkPackageWarranty = {
  warrantyId: string; roadSectionId?: string | null; warrantyStartDate: string; warrantyEndDate: string; status: string;
};
export type WorkPackage = {
  projectId:string;name:string;description?:string;status:string;engineeringUtmSrid?:number;
  startDate?:string;endDate?:string;rowVersion:string;
  roadSections:WorkPackageRoadSection[];
  warranties?: WorkPackageWarranty[];
};
export type Manager = {membershipId:string;userId:string;displayName:string;membershipVersion:string;validFrom:string;validTo?:string};
export const workPackage = (project:string, signal?:AbortSignal) => request<WorkPackage>(projectRoot(project)+'/work-package',{signal});
export const primaryManager = (project:string, signal?:AbortSignal) => request<{primaryProjectManager:Manager|null}>(projectRoot(project)+'/primary-project-manager',{signal});
export async function projectOverview(project:string,signal?:AbortSignal) {
  const rows = await request<Overview[]>('/projects/overviews?'+new URLSearchParams({ids:project}),{signal});
  const overview=rows.find(row=>row.projectId===project);
  if (!overview) throw Error('Chưa đọc được thông tin của dự án này.');
  return overview;
}

export type ProjectUpload = {
  file:File; keys:Record<string,string>; session?:Upload; tags:{partNumber:number; eTag:string}[];
};

export async function writeCommand<T>(path:string, body:unknown, key:string, signal:AbortSignal, version?:string, method='POST') {
  const {requestToken} = await request<{requestToken:string}>('/auth/web/csrf', {signal});
  const headers = new Headers({'Content-Type':'application/json','X-CSRF-TOKEN':requestToken,'Idempotency-Key':key});
  if (version) headers.set('If-Match', '"' + version + '"');
  return request<T>(path, {method, headers, body:JSON.stringify(body), signal});
}

export class ProjectPdfError extends Error {}

export async function verifyPdf(
  draft:ProjectUpload, signal:AbortSignal, progress:(text:string)=>void,
  destination?:{projectId:string; purpose:'DOCUMENT'|'MAINTENANCE_BASIS'},
){
  const {file, tags, keys} = draft;
  const keyFor = (step:string) => (keys[step] ||= crypto.randomUUID());
  progress('Đang kiểm tra PDF…');
  const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  const checksumSha256 = Array.from(new Uint8Array(hash), byte=>byte.toString(16).padStart(2,'0')).join('');
  const initial = draft.session ?? await writeCommand<Upload>(destination ? '/uploads' : '/projects/handover-upload-intents', {
    ...(destination && {projectId:destination.projectId,targetId:destination.projectId}),
    purpose:destination?.purpose ?? 'DOCUMENT',mediaType:'application/pdf',fileName:file.name,sizeBytes:file.size,checksumSha256,
  },keyFor('intent'),signal);
  draft.session = initial;
  const path = '/uploads/'+initial.id;
  let current = await request<Upload>(path,{signal});
  const uploadable = ['PENDING','UPLOADING'];
  if (uploadable.includes(current.status)){
    const size = current.partSizeBytes;
    if (!Number.isSafeInteger(size) || size <= 0) throw Error('BE thiếu kích thước phần PDF.');
    const total = Math.ceil(file.size / size);
    for (let partNumber = tags.length + 1; partNumber <= total; partNumber++){
      progress('Đang tải PDF · ' + partNumber + '/' + total);
      const step = 'grant-'+partNumber;
      const getGrant = () => writeCommand<{parts:{partNumber:number; url:string}[]}>(path+'/part-urls',{partNumbers:[partNumber]},keyFor(step),signal);
      const grant = await getGrant().catch(error => {
        if (!(error instanceof ApiError) || error.code !== 'upload_part_urls_expired' || !error.renewalAllowed) throw error;
        delete keys[step];
        return getGrant();
      });
      const part = grant.parts.find(item=>item.partNumber===partNumber);
      if (!part?.url) throw Error('BE thiếu URL tải PDF.');
      let res:Response;
      try {
        res = await fetch(part.url,{method:'PUT',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',signal,body:file.slice((partNumber-1)*size,partNumber*size)});
      } catch {
        throw Error('Không tải được PDF. Kiểm tra kết nối rồi thử lại.');
      }
      if (!res.ok) throw Error('Tệp PDF chưa được tiếp nhận · HTTP '+res.status);
      const eTag = res.headers.get('etag');
      if (!eTag) throw Error('Storage đã nhận PDF nhưng trình duyệt không đọc được ETag.');
      tags.push({partNumber,eTag});
    }
    current = await request<Upload>(path,{signal});
    if (uploadable.includes(current.status)){
      await writeCommand<Upload>(path+'/complete',{parts:tags,checksumSha256},keyFor('complete'),signal,current.version);
      current = await request<Upload>(path,{signal});
    }
  }
  for (let poll=0; current.status==='VERIFYING' && poll<66; poll++){
    progress('Đang chờ BE xác minh PDF…');
    await new Promise(resolve=>setTimeout(resolve,900));
    current = await request<Upload>(path,{signal});
  }
  if (current.status!=='VERIFIED' || !current.fileId || current.id!==initial.id || current.fileId!==initial.fileId)
    throw Error('PDF chưa được xác minh đúng hồ sơ · '+current.status);
  return current;
}

export async function createProject(fields:ProjectFields, draft:ProjectUpload, key:string, signal:AbortSignal, progress:(text:string)=>void){
  const current = await verifyPdf(draft,signal,progress).catch(error => {
    throw new ProjectPdfError(errorText(error),{cause:error});
  });
  progress('PDF đã xác minh · Đang lưu dự án…');
  return writeCommand<{projectId:string}>('/projects',{...fields,handoverFileIds:[current.fileId]},key,signal,current.version);
}

