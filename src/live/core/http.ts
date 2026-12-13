const apiMessages: Record<string, string> = {
  repair_binding_not_current: 'Chưa có phân công đội sửa chữa hiện hành. Hãy kiểm tra lại sau khi Quản lý dự án cập nhật phân công.',
  repair_scope_source_unavailable: 'Chưa xác minh được phạm vi sửa chữa. Hãy kiểm tra lại hồ sơ tuyến.',
  survey_active_plan_conflict: 'Đã có kế hoạch đang mở cho tuyến và loại khảo sát này. Hãy kiểm tra danh sách kế hoạch.',
  survey_task_plan_mismatch: 'Phạm vi hoặc loại khảo sát không còn khớp với kế hoạch. Hãy mở lại kế hoạch để kiểm tra.',
  survey_plan_state_conflict: 'Kế hoạch đã chuyển trạng thái và không còn nhận phân công. Hãy tải lại kế hoạch.',
  identity_user_not_found: 'Người điều khiển không còn đủ điều kiện trong dự án. Hãy tải lại danh sách.',
  survey_source_scope_invalid: 'Phạm vi tuyến đã thay đổi. Hãy kiểm tra lại bộ đoạn và đoạn tuyến đã chọn.',
  survey_schedule_conflict: 'Khung giờ này trùng với lịch khảo sát đã có. Hãy chọn giờ khác.',
  survey_occurrence_materialized: 'Lượt này đã gắn với một nhiệm vụ. Hãy mở nhiệm vụ để kiểm tra lịch.',
  survey_scope_incompatible: 'Kế hoạch này dùng phạm vi cũ. Vui lòng kiểm tra lại hồ sơ tuyến.',
  survey_outside_warranty: 'Lịch mới nằm ngoài thời hạn bảo hành. Hãy chọn giờ trong kỳ bảo hành.',
  survey_time_range_invalid: 'Giờ bắt đầu không hợp lệ. Hãy kiểm tra lại lịch khảo sát.',
  survey_validation_failed: 'Thông tin khảo sát chưa hợp lệ. Hãy kiểm tra phạm vi, thời gian và bảo hành.',
  access_forbidden: 'Bạn không có quyền thực hiện thao tác này. Hãy liên hệ người phụ trách hồ sơ.',
  csrf_failed: 'Biểu mẫu đã hết hiệu lực. Hãy tải lại trang rồi thử lại.',
};

const apiStatusMessages: Record<number, string> = {
  400: 'Thông tin gửi chưa hợp lệ. Hãy kiểm tra lại dữ liệu đã nhập.',
  401: 'Phiên đăng nhập đã hết hiệu lực. Hãy đăng nhập lại.',
  403: apiMessages.access_forbidden,
  404: 'Hồ sơ có thể đã chuyển khỏi dự án. Hãy tải lại danh sách.',
  409: 'Hồ sơ không còn ở trạng thái phù hợp. Hãy tải lại và kiểm tra thông tin mới nhất.',
  412: 'Hồ sơ vừa thay đổi. Hãy tải lại và kiểm tra trước khi tiếp tục.',
  428: 'Thiếu phiên bản hiện tại của hồ sơ. Hãy tải lại trước khi tiếp tục.',
  429: 'Máy chủ đang nhận quá nhiều yêu cầu. Hãy thử lại sau ít phút.',
};

export class ApiError extends Error {
  constructor(readonly status:number, readonly code?:string, readonly correlation?:string, readonly userMessage?:string,
    readonly renewalAllowed=false) {
    super(userMessage ?? (code && Object.hasOwn(apiMessages, code) ? apiMessages[code] : apiStatusMessages[status])
      ?? 'Máy chủ chưa xử lý được yêu cầu. Vui lòng thử lại.');
  }
}
export async function request<T>(path:string, options:RequestInit = {}):Promise<T> {
  const deadline = AbortSignal.timeout(20_000);
  const signal = options.signal ? AbortSignal.any([options.signal, deadline]) : deadline;
  let res: Response;
  try {
    res = await fetch('/api/v1'+path,{credentials:'same-origin',cache:'no-store',...options,signal});
  } catch (error) {
    if (deadline.aborted && !options.signal?.aborted) throw Error('Máy chủ phản hồi quá lâu. Vui lòng thử lại.');
    if (error instanceof TypeError) throw Error('Không kết nối được máy chủ. Vui lòng thử lại.');
    throw error;
  }
  if(!res.ok){
    const problem=await res.json().catch(()=>({}));
    throw new ApiError(res.status, problem.code, problem.correlationId ?? res.headers.get('x-correlation-id') ?? undefined,
      undefined, problem.renewalAllowed === true);
  }
  return res.status===204 ? undefined as T : res.json();
}
export async function pages<T>(path:string,signal:AbortSignal,cursorKey='cursor'):Promise<T[]>{
  const items:T[]=[]; const seen=new Set<string>(); let cursor:string|null=null;
  do{
    const query=new URLSearchParams({limit:'100'});
    if(cursor) query.set(cursorKey,cursor);
    const page:{items:T[],nextCursor?:string}=await request(path+(path.includes('?')?'&':'?')+query,{signal});
    if(!Array.isArray(page.items))throw Error('API thiếu danh sách kết quả');
    items.push(...page.items); cursor=page.nextCursor || null;
    if(cursor && seen.has(cursor))throw Error('API trả lại cùng trang dữ liệu');
    if(cursor)seen.add(cursor);
  }while(cursor);
  return items;
}
export const errorText=(error:unknown)=>error instanceof Error ? error.message : 'Không kết nối được API';

export async function writeJson<T>(path:string,method:'POST'|'PATCH'|'PUT',body:string,key:string,version?:string):Promise<T>{
  const {requestToken}=await request<{requestToken:string}>('/auth/web/csrf');
  return request<T>(path,{method,body,headers:{
    'Content-Type':'application/json',
    'X-CSRF-TOKEN':requestToken,
    'Idempotency-Key':key,
    ...(version ? {'If-Match': '"'+version.replaceAll('"','')+'"'} : {}),
  }});
}
