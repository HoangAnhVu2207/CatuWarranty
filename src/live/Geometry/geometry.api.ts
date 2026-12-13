import {request,ApiError} from '../core/http';
import {workPackage, type WorkPackage} from '../Project/Project.api';
export type Position=[longitude:number,latitude:number];
export type Line={type:'LineString';coordinates:Position[]};
type Polygon={type:'Polygon';coordinates:Position[][]};
type MultiPolygon={type:'MultiPolygon';coordinates:Position[][][]};
type Area=Polygon|MultiPolygon;
type Shape=Line|Area;
export type WidthProfile={fromOffsetMeters:number;toOffsetMeters:number;widthMeters:number};
export type Segment={
 id:string;sequence:number;startStationMeters:number|null;endStationMeters:number|null;
 fromOffsetMeters?:number|null;toOffsetMeters?:number|null;wgs84Geometry?:Shape;
};
export const segmentColors=['#b24d20','#226960','#794f92','#9a6305'];
function validPosition(point:unknown):point is Position {
 return Array.isArray(point)&&point.length>=2&&Number.isFinite(point[0])&&Number.isFinite(point[1])
   &&Math.abs(point[0])<=180&&Math.abs(point[1])<=90;
}
export function validLine(shape?:Shape):shape is Line {
 if(shape?.type!=='LineString'||!Array.isArray(shape.coordinates)||shape.coordinates.length<2) return false;
 const [start]=shape.coordinates;
 return shape.coordinates.every(validPosition)&&shape.coordinates.some(point=>point[0]!==start[0]||point[1]!==start[1]);
}
function validRings(rings:Position[][]) {
 return Array.isArray(rings)&&rings.length>0&&rings.every(ring=>{
   if(!Array.isArray(ring)||ring.length<4||!ring.every(validPosition)) return false;
   const [first]=ring,last=ring[ring.length-1];
   return first[0]===last[0]&&first[1]===last[1];
 });
}
export function validArea(shape?:Shape):shape is Area {
 if(shape?.type==='Polygon') return validRings(shape.coordinates);
 return shape?.type==='MultiPolygon'&&Array.isArray(shape.coordinates)&&shape.coordinates.length>0&&shape.coordinates.every(validRings);
}
type Submission={projectId:string;draftId:string;roadSectionId?:string;status:string;confirmedRouteVersionId?:string;version:string};
export type SubmissionRecord={
 projectId:string;
 draftId?:string|null;
 roadSectionId?:string|null;
 status:string;
 confirmedRouteVersionId?:string|null;
 version?:string;
};
export type Readiness={ready:boolean;missingFields:string[];errors:string[];warnings:string[];crsStatus:string;sampleOnly:boolean};
export type Draft={id:string;projectId:string;roadName:string;roadCode:string;version:string;status:string;sourceCrs:number;editedCoordinates:{x:number;y:number}[];readiness?:Readiness};
export type SegmentSet={id:string;routeVersionId:string;status:string;version:string};
type PublishedSegments=SegmentSet&{segments:Segment[]};
export type RouteGeometry={
 projectId:string;
 roadSectionId:string;
 routeVersionId:string;
 isCurrent?:boolean;
 sampleOnly?:boolean;
 crsStatus?:string|null;
 engineeringSrid?:number|null;
 sourceCrs?:number|null;
 lengthMeters?:number|null;
 surveyWidthMeters?:number|null;
 wgs84Centerline?:Line;
 metricCenterline?:{type:'LineString';coordinates:[number,number][]};
 widthProfile?:WidthProfile[]|null;
 sourceDraftId?:string|null;
 versionNo?:number|null;
};
type SegmentDetails={segments:Segment[];route?:RouteGeometry;warning?:string};
export type RouteGeometryMeta={
 sampleOnly:boolean;
 crsStatus:string|null;
 isSampleOrCandidate:boolean;
 metadataConflict:boolean;
 officialWgs84Eligible:boolean;
};
export type PavementLayoutSummary={
 id:string;
 name?:string;
 status?:string;
 slabCount?:number;
 jointCount?:number;
 slabsGeoJson?:{type:'FeatureCollection';features:unknown[]};
 jointsGeoJson?:{type:'FeatureCollection';features:unknown[]};
 geoJson?:{type:'FeatureCollection';features:unknown[]};
};
type PavementLayoutWire=Omit<PavementLayoutSummary,'id'>&{id?:string;layoutId?:string};
export type RoutePreviewResult={
 ready?:boolean;
 warnings?:string[];
 errors?:string[];
 effectiveFrom?:string;
 summary?:string;
 routeVersionNumber?:number;
};
type GeometrySourceContext='submission'|'draft'|'workPackage'|'canonicalGeometry'|'segmentSets'|'segmentPackage';
export type SourceErrorKind='unauthorized'|'forbidden'|'not_found'|'unavailable'|'error';
export type AuthorizedRoadSection={
 roadSectionId:string;
 code:string;
 name?:string;
 currentVersionId:string|null;
 versionNo:number|null;
};
export type WorkPackageCurrentRoute={
 roadSectionId:string;
 routeVersionId:string;
 code:string;
 name?:string;
 versionNo:number|null;
};
export type RouteTarget={
 roadSectionId:string;
 routeVersionId:string;
 code?:string;
 name?:string;
 versionNo?:number|null;
 sourceDraftId?:string;
};
export type WorkPackageReadResult=
 | {status:'ok';projectId:string;roadSections:AuthorizedRoadSection[];currentRoutes:WorkPackageCurrentRoute[];hasInvalidSections:boolean}
 | {status:SourceErrorKind|'invalid';message:string};
export type SubmissionReadResult=
 | {status:'ok';submission:SubmissionRecord}
 | {status:'empty'}
 | {status:SourceErrorKind|'invalid';message:string};
export type DraftReadResult=
 | {status:'ok';submission:SubmissionRecord;draft:Draft;draftPath:string;readiness?:Readiness;readinessError?:string}
 | {status:'empty';submission?:SubmissionRecord}
 | {status:'missing_draft';submission:SubmissionRecord}
 | {status:SourceErrorKind|'invalid';message:string;submission?:SubmissionRecord};
export type RouteSelectionResult=
 | {status:'resolved';source:'url'|'confirmed_submission'|'work_package';target:RouteTarget}
 | {status:'draft_priority';currentRoutes:WorkPackageCurrentRoute[]}
 | {status:'selection_required';options:WorkPackageCurrentRoute[]}
 | {status:'empty';message:string}
 | {status:'reference_error';reason:'incomplete_url_pair'|'url_not_in_work_package'|'url_unverifiable';message:string}
 | {status:'conflict';reason:'confirmed_missing_in_work_package'|'confirmed_mismatch_work_package';message:string;currentRoutes?:WorkPackageCurrentRoute[]}
 | {status:'unverified';reason:SourceErrorKind|'invalid';message:string}
 | {status:'invalid';message:string};
export type CanonicalInvalidReason='identity'|'not_current'|'invalid_flags'|'malformed_wgs84';
export type CanonicalGeometryReadResult=
 | {status:'idle'}
 | {status:'ok';routePath:string;route:RouteGeometry;line:Line;widthProfile:WidthProfile[];metadata:RouteGeometryMeta}
 | {status:'missing_wgs84';routePath:string;route:RouteGeometry;widthProfile:WidthProfile[];metadata:RouteGeometryMeta;message:string}
 | {status:'sample';routePath:string;route:RouteGeometry;line?:Line;widthProfile:WidthProfile[];metadata:RouteGeometryMeta;message:string}
 | {status:'conflict';routePath:string;route:RouteGeometry;line?:Line;widthProfile:WidthProfile[];metadata:RouteGeometryMeta;message:string}
 | {status:'invalid';reason:CanonicalInvalidReason;routePath:string;route?:RouteGeometry;metadata?:RouteGeometryMeta;message:string}
 | {status:SourceErrorKind;routePath:string;message:string};
export type SegmentSetsReadResult=
 | {status:'idle';items:SegmentSet[]}
 | {status:'ok';items:SegmentSet[]}
 | {status:SourceErrorKind|'invalid';items:SegmentSet[];message:string};
export type ConfirmedGeometrySnapshot={
 projectId:string;
 submissionState:SubmissionReadResult;
 draftState:DraftReadResult;
 workPackageState:WorkPackageReadResult;
 routeSelection:RouteSelectionResult;
 canonicalState:CanonicalGeometryReadResult;
 segmentSetsState:SegmentSetsReadResult;
 authorizedSections:AuthorizedRoadSection[];
 currentRoutes:WorkPackageCurrentRoute[];
};
export type ConfirmedSegmentSetResult=
 | {
     status:'ok';
     source:'geometry_package'|'segment_set_detail';
     segments:Segment[];
     route?:RouteGeometry;
     routeMetadata?:RouteGeometryMeta;
     metadataConflict:boolean;
     warning?:string;
     discardedPackage:boolean;
   }
 | {
     status:SourceErrorKind|'invalid';
     segments:Segment[];
     message:string;
     warning?:string;
     discardedPackage:boolean;
   };
export type ConfirmedGeometryDeps={
 request?:typeof request;
 workPackage?:typeof workPackage;
};
export type LoadConfirmedGeometryOptions={
 roadSectionId?:string|null;
 routeVersionId?:string|null;
 includeDraft?:boolean;
 deps?:ConfirmedGeometryDeps;
};
export type LoadConfirmedSegmentSetOptions={
 canonicalRoute?:RouteGeometry;
 sourceDraftId?:string;
 deps?:ConfirmedGeometryDeps;
};

const packageMismatch='Gói hình học không khớp tuyến và bộ đoạn đã chọn.';
const UUID_PATTERN=/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const TECHNICAL_ERROR_PATTERN=/\b(?:HTTP\s*\d{3}|status\s*\d{3}|ERR_[A-Z0-9_]+|ECONN[A-Z]+|TypeError|SyntaxError|ReferenceError|Failed to fetch|NetworkError|[a-z]+(?:_[a-z0-9]+)+)\b|(?:^|[\s:(])(?:40[01349]|412|42[289]|50[0-4])(?=$|[\s:.,)])/i;

const FORBIDDEN_MESSAGES:Record<GeometrySourceContext,string>={
 submission:'Bạn không có quyền xem bản trình tim tuyến của dự án này.',
 draft:'Bạn không có quyền xem chi tiết bản trình tim tuyến của dự án này.',
 workPackage:'Bạn không có quyền xem danh sách tuyến thuộc gói công việc của dự án này.',
 canonicalGeometry:'Bạn không có quyền xem hình học của phiên bản tuyến đã chọn.',
 segmentSets:'Bạn không có quyền xem danh sách bộ đoạn đã công bố của tuyến này.',
 segmentPackage:'Bạn không có quyền xem gói hình học của bộ đoạn đã chọn.',
};
const NOT_FOUND_MESSAGES:Record<GeometrySourceContext,string>={
 submission:'Không tìm thấy hồ sơ dự án hoặc bản trình tim tuyến.',
 draft:'Không tìm thấy bản trình tim tuyến trong dự án này.',
 workPackage:'Không tìm thấy gói công việc của dự án đã chọn.',
 canonicalGeometry:'Không tìm thấy hình học của phiên bản tuyến đã chọn.',
 segmentSets:'Tuyến chưa có bộ đoạn đã công bố.',
 segmentPackage:'Không tìm thấy bộ đoạn đã công bố của tuyến này.',
};
const UNAVAILABLE_MESSAGES:Record<GeometrySourceContext,string>={
 submission:'Hệ thống tạm thời gián đoạn, chưa thể tải thông tin bản trình tim tuyến. Vui lòng thử lại sau.',
 draft:'Hệ thống tạm thời gián đoạn, chưa thể tải chi tiết bản trình tim tuyến. Vui lòng thử lại sau.',
 workPackage:'Hệ thống tạm thời gián đoạn, chưa thể xác minh danh sách tuyến của dự án. Vui lòng thử lại sau.',
 canonicalGeometry:'Hệ thống tạm thời gián đoạn, chưa thể tải hình học tuyến. Vui lòng thử lại sau.',
 segmentSets:'Hệ thống tạm thời gián đoạn, chưa thể tải danh sách bộ đoạn. Vui lòng thử lại sau.',
 segmentPackage:'Hệ thống tạm thời gián đoạn, chưa thể tải dữ liệu bộ đoạn. Vui lòng thử lại sau.',
};
const GENERIC_ERROR_MESSAGES:Record<GeometrySourceContext,string>={
 submission:'Chưa thể tải thông tin bản trình tim tuyến. Vui lòng thử lại.',
 draft:'Chưa thể tải chi tiết bản trình tim tuyến. Vui lòng thử lại.',
 workPackage:'Chưa thể tải gói công việc của dự án. Vui lòng thử lại.',
 canonicalGeometry:'Chưa thể tải hình học của phiên bản tuyến đã chọn. Vui lòng thử lại.',
 segmentSets:'Chưa thể tải danh sách bộ đoạn đã công bố. Vui lòng thử lại.',
 segmentPackage:'Chưa thể tải chi tiết bộ đoạn đã chọn. Vui lòng thử lại.',
};

function nonEmptyId(value:unknown):string|undefined{
 if(typeof value!=='string') return undefined;
 const trimmed=value.trim();
 return trimmed?trimmed:undefined;
}
function isAbortError(error:unknown,signal?:AbortSignal):boolean{
 if(signal?.aborted) return true;
 if(typeof DOMException!=='undefined'&&error instanceof DOMException&&error.name==='AbortError') return true;
 if(error instanceof Error&&error.name==='AbortError') return true;
 return false;
}
function throwIfAborted(signal?:AbortSignal):void{
 if(!signal?.aborted) return;
 if(typeof signal.throwIfAborted==='function') signal.throwIfAborted();
 throw signal.reason ?? new DOMException('The operation was aborted.','AbortError');
}
function sanitizeGeometryError(message:string|undefined,fallback:string):string{
 if(!message) return fallback;
 const trimmed=message.trim();
 if(!trimmed||UUID_PATTERN.test(trimmed)||TECHNICAL_ERROR_PATTERN.test(trimmed)) return fallback;
 return trimmed;
}
function classifySourceError(error:unknown,context:GeometrySourceContext,signal?:AbortSignal):{kind:SourceErrorKind;message:string}{
 if(isAbortError(error,signal)) throw error;
 if(error instanceof ApiError){
   if(error.status===401) return {kind:'unauthorized',message:'Phiên đăng nhập đã hết hiệu lực. Hãy đăng nhập lại.'};
   if(error.status===403) return {kind:'forbidden',message:FORBIDDEN_MESSAGES[context]};
   if(error.status===404) return {kind:'not_found',message:NOT_FOUND_MESSAGES[context]};
   if(error.status===429||error.status>=500) return {kind:'unavailable',message:UNAVAILABLE_MESSAGES[context]};
   return {kind:'error',message:sanitizeGeometryError(error.message,GENERIC_ERROR_MESSAGES[context])};
 }
 return {kind:'unavailable',message:UNAVAILABLE_MESSAGES[context]};
}
function hasInvalidRouteFlags(route:RouteGeometry|undefined):boolean{
 if(!route||typeof route!=='object') return true;
 if(route.isCurrent!==undefined&&typeof route.isCurrent!=='boolean') return true;
 if(route.sampleOnly!==undefined&&typeof route.sampleOnly!=='boolean') return true;
 if(route.crsStatus!==undefined&&route.crsStatus!==null&&(typeof route.crsStatus!=='string'||!route.crsStatus.trim())) return true;
 return false;
}
function parseCrsStatus(crsStatus:unknown):{normalized:string|null;isUnverified:boolean}{
 if(crsStatus===undefined||crsStatus===null) return {normalized:null,isUnverified:false};
 if(typeof crsStatus!=='string'||!crsStatus.trim()) return {normalized:null,isUnverified:true};
 const normalized=crsStatus.trim().toUpperCase();
 // Chỉ giữ trạng thái có nguồn hợp đồng: null (legacy WGS84), APPROVED, CANDIDATE; giá trị khác giữ bảo thủ là chưa xác thực.
 if(normalized==='APPROVED') return {normalized,isUnverified:false};
 return {normalized,isUnverified:true};
}
function evaluateRouteMeta(
 primary:RouteGeometry|undefined,
 ...extraSources:Array<{sampleOnly?:boolean;crsStatus?:string|null}|undefined>
):RouteGeometryMeta{
 const present=[primary,...extraSources].filter((item):item is {sampleOnly?:boolean;crsStatus?:string|null}=>Boolean(item));
 let hasSampleTrue=false;
 let hasSampleFalse=false;
 let hasUnverifiedCrs=false;
 let hasNonUnverifiedCrs=false;
 let crsRaw:string|null|undefined=primary?.crsStatus;
 for(const source of present){
   if(source.sampleOnly===true) hasSampleTrue=true;
   else if(source.sampleOnly===false) hasSampleFalse=true;
   if(source.crsStatus!==undefined){
     const parsed=parseCrsStatus(source.crsStatus);
     if(parsed.isUnverified){
       hasUnverifiedCrs=true;
       crsRaw=source.crsStatus;
     } else {
       hasNonUnverifiedCrs=true;
       if(crsRaw===undefined) crsRaw=source.crsStatus;
     }
   }
 }
 const crsInfo=parseCrsStatus(crsRaw);
 const sampleOnly=hasSampleTrue;
 const metadataConflict=(hasSampleTrue&&hasSampleFalse)||(hasUnverifiedCrs&&hasNonUnverifiedCrs);
 const isSampleOrCandidate=sampleOnly||crsInfo.isUnverified;
 const officialWgs84Eligible=!isSampleOrCandidate&&!metadataConflict&&validLine(primary?.wgs84Centerline);
 return {
   sampleOnly,
   crsStatus:crsInfo.normalized,
   isSampleOrCandidate,
   metadataConflict,
   officialWgs84Eligible,
 };
}
function validateRouteIdentity(
 route:RouteGeometry|undefined,
 expected:{
   projectId:string;
   roadSectionId:string;
   routeVersionId:string;
   sourceDraftId?:string;
   requireCurrent?:boolean;
   allowMissingIsCurrent?:boolean;
 },
):{valid:boolean;reason?:CanonicalInvalidReason}{
 if(hasInvalidRouteFlags(route)) return {valid:false,reason:'invalid_flags'};
 if(route?.projectId!==expected.projectId||route.roadSectionId!==expected.roadSectionId||route.routeVersionId!==expected.routeVersionId){
   return {valid:false,reason:'identity'};
 }
 const expectedDraft=nonEmptyId(expected.sourceDraftId);
 const actualDraft=nonEmptyId(route.sourceDraftId);
 if(expectedDraft&&actualDraft&&actualDraft!==expectedDraft) return {valid:false,reason:'identity'};
 const requireCurrent=expected.requireCurrent??true;
 const allowMissingIsCurrent=expected.allowMissingIsCurrent??false;
 if(route.isCurrent===false) return {valid:false,reason:'not_current'};
 if(requireCurrent&&route.isCurrent!==true&&!allowMissingIsCurrent) return {valid:false,reason:'not_current'};
 return {valid:true};
}
function parseWorkPackageRoutes(raw:WorkPackage|null|undefined,expectedProjectId:string):WorkPackageReadResult{
 if(!raw||typeof raw!=='object'){
   return {status:'invalid',message:'Dữ liệu gói công việc không hợp lệ.'};
 }
 const projectId=nonEmptyId((raw as {projectId?:unknown}).projectId);
 if(!projectId||projectId!==expectedProjectId||!Array.isArray(raw.roadSections)){
   return {status:'invalid',message:'Dữ liệu gói công việc không khớp với dự án đang chọn.'};
 }
 const roadSections:AuthorizedRoadSection[]=[];
 const currentRoutes:WorkPackageCurrentRoute[]=[];
 const seenPairs=new Set<string>();
 let hasInvalidSections=false;
 for(const section of raw.roadSections){
   if(!section||typeof section!=='object'){
     hasInvalidSections=true;
     continue;
   }
   const roadSectionId=nonEmptyId(section.roadSectionId);
   if(!roadSectionId){
     hasInvalidSections=true;
     continue;
   }
   let currentVersionId:string|null=null;
   if(section.currentVersionId!==undefined&&section.currentVersionId!==null){
     const parsedVersionId=nonEmptyId(section.currentVersionId);
     if(!parsedVersionId){
       hasInvalidSections=true;
     } else {
       currentVersionId=parsedVersionId;
     }
   }
   const code=typeof section.code==='string'?section.code.trim():'';
   const name=typeof section.name==='string'&&section.name.trim()?section.name.trim():undefined;
   const versionNo=typeof section.versionNo==='number'&&Number.isFinite(section.versionNo)?section.versionNo:null;
   roadSections.push({roadSectionId,code,name,currentVersionId,versionNo});
   if(currentVersionId){
     const key=roadSectionId+':'+currentVersionId;
     if(!seenPairs.has(key)){
       seenPairs.add(key);
       currentRoutes.push({roadSectionId,routeVersionId:currentVersionId,code,name,versionNo});
     }
   }
 }
 return {status:'ok',projectId,roadSections,currentRoutes,hasInvalidSections};
}
function submissionStatusUpper(submissionState:SubmissionReadResult):string{
 if(submissionState.status!=='ok') return '';
 return nonEmptyId(submissionState.submission.status)?.toUpperCase()??'';
}
function confirmedRefFromSubmission(submissionState:SubmissionReadResult):RouteTarget|undefined{
 if(submissionState.status!=='ok'||submissionStatusUpper(submissionState)!=='CONFIRMED') return undefined;
 const {submission}=submissionState;
 const roadSectionId=nonEmptyId(submission.roadSectionId);
 const routeVersionId=nonEmptyId(submission.confirmedRouteVersionId);
 if(!roadSectionId||!routeVersionId) return undefined;
 return {roadSectionId,routeVersionId,sourceDraftId:nonEmptyId(submission.draftId)};
}
function resolveConfirmedRouteSelection(input:{
 requestedUrl?:{roadSectionId?:string|null;routeVersionId?:string|null};
 submissionState:SubmissionReadResult;
 workPackageState:WorkPackageReadResult;
}):RouteSelectionResult{
 const urlSection=nonEmptyId(input.requestedUrl?.roadSectionId);
 const urlVersion=nonEmptyId(input.requestedUrl?.routeVersionId);
 const subStatus=submissionStatusUpper(input.submissionState);
 const confirmedRef=confirmedRefFromSubmission(input.submissionState);
 const hasConfirmedSubmission=subStatus==='CONFIRMED';
 const pendingDraft=subStatus==='DRAFT'||subStatus==='SUBMITTED';

 if((urlSection&&!urlVersion)||(!urlSection&&urlVersion)){
   return {status:'reference_error',reason:'incomplete_url_pair',message:'Tham chiếu tuyến trong đường dẫn chưa đầy đủ.'};
 }
 if(urlSection&&urlVersion){
   if(input.workPackageState.status==='ok'){
     const matched=input.workPackageState.currentRoutes.find(
       item=>item.roadSectionId===urlSection&&item.routeVersionId===urlVersion,
     );
     if(!matched){
       return {
         status:'reference_error',
         reason:'url_not_in_work_package',
         message:'Tuyến trong đường dẫn không còn là phiên bản hiện hành hoặc không thuộc dự án này.',
       };
     }
     const matchingDraftId=confirmedRef
       &&confirmedRef.roadSectionId===matched.roadSectionId
       &&confirmedRef.routeVersionId===matched.routeVersionId
       ? confirmedRef.sourceDraftId
       : undefined;
     return {status:'resolved',source:'url',target:{...matched,sourceDraftId:matchingDraftId}};
   }
   if(input.workPackageState.status==='forbidden'||input.workPackageState.status==='unavailable'||input.workPackageState.status==='unauthorized'||input.workPackageState.status==='error'){
     return {status:'unverified',reason:input.workPackageState.status,message:input.workPackageState.message};
   }
   return {status:'reference_error',reason:'url_unverifiable',message:'Không thể xác minh tham chiếu tuyến trong đường dẫn.'};
 }

 if(input.workPackageState.status==='ok'){
   const {currentRoutes,hasInvalidSections}=input.workPackageState;
   if(currentRoutes.length===0){
     if(confirmedRef||hasConfirmedSubmission){
       return {
         status:'conflict',
         reason:'confirmed_missing_in_work_package',
         message:'Thông tin bản trình đã xác nhận và gói công việc của dự án chưa khớp nhau.',
       };
     }
     if(hasInvalidSections){
       return {status:'invalid',message:'Dữ liệu danh sách tuyến trong gói công việc chưa đầy đủ danh tính.'};
     }
     if(pendingDraft){
       return {status:'draft_priority',currentRoutes:[]};
     }
     if(input.submissionState.status!=='empty'&&input.submissionState.status!=='ok'){
       return {status:'unverified',reason:input.submissionState.status,message:input.submissionState.message};
     }
     return {status:'empty',message:'Dự án chưa có tuyến đã xác nhận.'};
   }
   if(pendingDraft){
     return {status:'draft_priority',currentRoutes};
   }
   if(confirmedRef){
     const matched=currentRoutes.find(
       item=>item.roadSectionId===confirmedRef.roadSectionId&&item.routeVersionId===confirmedRef.routeVersionId,
     );
     if(!matched){
       return {
         status:'conflict',
         reason:'confirmed_mismatch_work_package',
         currentRoutes,
         message:'Thông tin bản trình đã xác nhận và tuyến hiện hành trong gói công việc chưa khớp nhau.',
       };
     }
     return {status:'resolved',source:'confirmed_submission',target:{...matched,sourceDraftId:confirmedRef.sourceDraftId}};
   }
   if(currentRoutes.length===1){
     return {status:'resolved',source:'work_package',target:currentRoutes[0]};
   }
   return {status:'selection_required',options:currentRoutes};
 }

 if(confirmedRef){
   return {status:'resolved',source:'confirmed_submission',target:confirmedRef};
 }
 if(pendingDraft){
   return {status:'draft_priority',currentRoutes:[]};
 }
 return {status:'unverified',reason:input.workPackageState.status,message:input.workPackageState.message};
}

function utmPointToWgs84(easting:number,northing:number,srid:number):Position|null{
 const isNorth=srid>=32601&&srid<=32660;
 const isSouth=srid>=32701&&srid<=32760;
 if(!isNorth&&!isSouth) return null;
 const zone=isNorth?srid-32600:srid-32700;
 const a=6378137.0,f=1/298.257223563,k0=0.9996;
 const e2=2*f-f*f,e1=(1-Math.sqrt(1-e2))/(1+Math.sqrt(1-e2)),ep2=e2/(1-e2);
 const x=easting-500000.0;
 const y=isSouth?northing-10000000.0:northing;
 const M=y/k0;
 const mu=M/(a*(1-e2/4-3*e2*e2/64-5*e2*e2*e2/256));
 const phi1=mu
  +(3*e1/2-27*e1*e1*e1/32)*Math.sin(2*mu)
  +(21*e1*e1/16-55*e1*e1*e1*e1/32)*Math.sin(4*mu)
  +(151*e1*e1*e1/96)*Math.sin(6*mu)
  +(1097*e1*e1*e1*e1/512)*Math.sin(8*mu);
 const sinPhi=Math.sin(phi1),cosPhi=Math.cos(phi1),tanPhi=Math.tan(phi1);
 const N1=a/Math.sqrt(1-e2*sinPhi*sinPhi);
 const T1=tanPhi*tanPhi,C1=ep2*cosPhi*cosPhi;
 const R1=a*(1-e2)/Math.pow(1-e2*sinPhi*sinPhi,1.5);
 const D=x/(N1*k0);
 const latRad=phi1-(N1*tanPhi/R1)*(
  D*D/2
  -(5+3*T1+10*C1-4*C1*C1-9*ep2)*Math.pow(D,4)/24
  +(61+90*T1+298*C1+45*T1*T1-252*ep2-3*C1*C1)*Math.pow(D,6)/720
 );
 const lon0=((zone-1)*6-180+3)*Math.PI/180;
 const lonRad=lon0+(
  D
  -(1+2*T1+C1)*Math.pow(D,3)/6
  +(5-2*C1+28*T1-3*C1*C1+8*ep2+24*T1*T1)*Math.pow(D,5)/120
 )/cosPhi;
 const lng=lonRad*180/Math.PI,lat=latRad*180/Math.PI;
 return validPosition([lng,lat])?[lng,lat]:null;
}

function resolveRouteWgs84Line(shape?:RouteGeometry):Line|undefined{
 if(!shape) return undefined;
 if(validLine(shape.wgs84Centerline)) return shape.wgs84Centerline;
 const srid=shape.engineeringSrid??shape.sourceCrs;
 const mc=shape.metricCenterline;
 if(!srid||mc?.type!=='LineString'||!Array.isArray(mc.coordinates)||mc.coordinates.length<2) return undefined;
 const coords:Position[]=[];
 for(const pt of mc.coordinates){
  if(!Array.isArray(pt)||pt.length<2) return undefined;
  const converted=utmPointToWgs84(Number(pt[0]),Number(pt[1]),srid);
  if(!converted) return undefined;
  coords.push(converted);
 }
 const candidate:Line={type:'LineString',coordinates:coords};
 return validLine(candidate)?candidate:undefined;
}

function resolveRouteWidthProfile(shape?:RouteGeometry):WidthProfile[]{
 if(Array.isArray(shape?.widthProfile)&&shape.widthProfile.length>0) return shape.widthProfile;
 const w=shape?.surveyWidthMeters;
 const len=shape?.lengthMeters;
 if(typeof w==='number'&&w>0&&typeof len==='number'&&len>0){
  return [{fromOffsetMeters:0,toOffsetMeters:len,widthMeters:w}];
 }
 return [];
}

function matchesRoute(route:RouteGeometry|undefined,project:string,roadSectionId:string,routeVersionId:string){
 return route?.projectId===project&&route.roadSectionId===roadSectionId&&route.routeVersionId===routeVersionId;
}
function publishedFor(set:SegmentSet|undefined,routeVersionId:string){
 return set?.routeVersionId===routeVersionId&&set.status==='PUBLISHED';
}
function matchesSet(set:PublishedSegments|undefined,routeVersionId:string,id:string){
 return set?.id===id&&publishedFor(set,routeVersionId)&&Array.isArray(set.segments);
}
export async function geometry(project:string,signal:AbortSignal){
 const base='/projects/'+project;
 let submission:Submission;
 try{ submission=await request(base+'/road-geometry-submission',{signal}); }
 catch(e){if(e instanceof ApiError&&e.status===404)return null;throw e;}
 if(!submission?.draftId)return null;
 if(submission.projectId!==project) throw Error('Bản trình tim tuyến không thuộc dự án đã chọn.');
 const projectDraftPath=base+'/road-geometry-drafts/'+submission.draftId;
 const sectionDraftPath=submission.roadSectionId
   ? base+'/road-sections/'+submission.roadSectionId+'/geometry-drafts/'+submission.draftId
   : undefined;
 let draft:Draft;
 let draftPath=projectDraftPath;
 try {
   draft=await request<Draft>(projectDraftPath,{signal});
 } catch(e) {
   if (sectionDraftPath && e instanceof ApiError && e.status===404) {
     draftPath=sectionDraftPath;
     draft=await request<Draft>(sectionDraftPath,{signal});
   } else {
     throw e;
   }
 }
 if(draft.projectId!==project||draft.id!==submission.draftId) throw Error('Bản trình tim tuyến không khớp dự án đã chọn.');
 const readiness=draft.readiness ?? (draft.status==='SUBMITTED' ? await request<Readiness>(projectDraftPath+'/readiness',{signal}) : undefined);
 let line:Line|undefined;
 let widthProfile:WidthProfile[]=[];
 let sampleOnly=readiness?.sampleOnly===true;
 let sets:SegmentSet[]=[];
 let routePath:string|undefined;
 const {roadSectionId,confirmedRouteVersionId}=submission;
 let routeWarning:string|undefined;
 let routeMetadata:RouteGeometryMeta|undefined;
 if(roadSectionId&&confirmedRouteVersionId){
   routePath=base+'/road-sections/'+roadSectionId+'/versions/'+confirmedRouteVersionId;
   const [shape,setsPage]=await Promise.all([
     request<RouteGeometry>(routePath+'/geometry',{signal}),
     request<{items:SegmentSet[]}>(routePath+'/segment-sets?status=PUBLISHED&pageSize=50',{signal}),
   ]);
   if(matchesRoute(shape,project,roadSectionId,confirmedRouteVersionId)){
     sampleOnly=shape.sampleOnly===true;
     line=resolveRouteWgs84Line(shape);
     widthProfile=resolveRouteWidthProfile(shape);
     routeMetadata=evaluateRouteMeta(shape,readiness);
   } else {
     routeWarning='Hình học không khớp phiên bản tuyến đã chọn.';
   }
   sets=setsPage.items.filter(set=>publishedFor(set,confirmedRouteVersionId));
 } else if (draft.sourceCrs===4326 && !sampleOnly && Array.isArray(draft.editedCoordinates)){
   line={type:'LineString',coordinates:draft.editedCoordinates.map(point=>[point.x,point.y])};
 }
 if(!routeMetadata&&readiness){
   routeMetadata=evaluateRouteMeta(undefined,readiness);
 }
 return {draft,draftPath,submission,sets,line,readiness,routePath,widthProfile,sampleOnly,routeWarning,routeMetadata};
}
export async function loadConfirmedGeometry(
 project:string,
 signal:AbortSignal,
 options:LoadConfirmedGeometryOptions={},
):Promise<ConfirmedGeometrySnapshot>{
 throwIfAborted(signal);
 const req=options.deps?.request??request;
 const loadWp=options.deps?.workPackage??workPackage;
 const base='/projects/'+project;
 const includeDraft=options.includeDraft??true;

 const submissionPromise:Promise<SubmissionReadResult>=includeDraft
   ? (async():Promise<SubmissionReadResult>=>{
       try{
         const sub=await req<SubmissionRecord>(base+'/road-geometry-submission',{signal});
         if(!sub||typeof sub!=='object'){
           return {status:'invalid',message:'Dữ liệu bản trình tim tuyến chưa hợp lệ.'};
         }
         if(nonEmptyId(sub.projectId)!==project){
           return {status:'invalid',message:'Bản trình tim tuyến không thuộc dự án đã chọn.'};
         }
         if(!nonEmptyId(sub.status)){
           return {status:'invalid',message:'Dữ liệu trạng thái bản trình tim tuyến chưa hợp lệ.'};
         }
         return {status:'ok',submission:sub};
       }catch(error){
         if(isAbortError(error,signal)) throw error;
         if(error instanceof ApiError&&error.status===404&&(!error.code||error.code==='road_geometry_submission_not_found')){
           return {status:'empty'};
         }
         const classified=classifySourceError(error,'submission',signal);
         return {status:classified.kind,message:classified.message};
       }
     })()
   : Promise.resolve<SubmissionReadResult>({status:'empty'});

 const workPackagePromise:Promise<WorkPackageReadResult>=(async():Promise<WorkPackageReadResult>=>{
   try{
     const wp=await loadWp(project,signal);
     return parseWorkPackageRoutes(wp,project);
   }catch(error){
     const classified=classifySourceError(error,'workPackage',signal);
     return {status:classified.kind,message:classified.message};
   }
 })();

 const [submissionState,workPackageState]=await Promise.all([submissionPromise,workPackagePromise]);
 throwIfAborted(signal);

 const draftPromise:Promise<DraftReadResult>=(async():Promise<DraftReadResult>=>{
   if(submissionState.status==='empty') return {status:'empty'};
   if(submissionState.status!=='ok') return {status:submissionState.status,message:submissionState.message};
   const {submission}=submissionState;
   const draftId=nonEmptyId(submission.draftId);
   if(!draftId) return {status:'missing_draft',submission};
   const projectDraftPath=base+'/road-geometry-drafts/'+draftId;
   const sectionId=nonEmptyId(submission.roadSectionId);
   const sectionDraftPath=sectionId
     ? base+'/road-sections/'+sectionId+'/geometry-drafts/'+draftId
     : undefined;
   let draft:Draft|null|undefined;
   let draftPath=projectDraftPath;
   try{
     draft=await req<Draft>(projectDraftPath,{signal});
   }catch(error){
     if(isAbortError(error,signal)) throw error;
     if(sectionDraftPath&&error instanceof ApiError&&error.status===404){
       draftPath=sectionDraftPath;
       try{
         draft=await req<Draft>(sectionDraftPath,{signal});
       }catch(fallbackError){
         const classified=classifySourceError(fallbackError,'draft',signal);
         return {status:classified.kind,message:classified.message,submission};
       }
     } else {
       const classified=classifySourceError(error,'draft',signal);
       return {status:classified.kind,message:classified.message,submission};
     }
   }
   if(!draft||typeof draft!=='object'||draft.projectId!==project||draft.id!==draftId){
     return {status:'invalid',message:'Bản trình tim tuyến không khớp dự án đã chọn.',submission};
   }
   let readiness=draft.readiness;
   let readinessError:string|undefined;
   if(!readiness&&draft.status==='SUBMITTED'){
     try{
       readiness=await req<Readiness>(projectDraftPath+'/readiness',{signal});
     }catch(error){
       const classified=classifySourceError(error,'draft',signal);
       readinessError=classified.message;
     }
   }
   return {status:'ok',submission,draft,draftPath,readiness,readinessError};
 })();

 const routeSelection=resolveConfirmedRouteSelection({
   requestedUrl:{roadSectionId:options.roadSectionId,routeVersionId:options.routeVersionId},
   submissionState,
   workPackageState,
 });

 let canonicalPromise:Promise<CanonicalGeometryReadResult>=Promise.resolve({status:'idle'});
 let segmentSetsPromise:Promise<SegmentSetsReadResult>=Promise.resolve({status:'idle',items:[]});

 if(routeSelection.status==='resolved'){
   const {target}=routeSelection;
   const routePath=base+'/road-sections/'+target.roadSectionId+'/versions/'+target.routeVersionId;
   canonicalPromise=(async():Promise<CanonicalGeometryReadResult>=>{
     try{
       const shape=await req<RouteGeometry>(routePath+'/geometry',{signal});
       const identity=validateRouteIdentity(shape,{
         projectId:project,
         roadSectionId:target.roadSectionId,
         routeVersionId:target.routeVersionId,
         sourceDraftId:target.sourceDraftId,
         requireCurrent:true,
       });
       if(!identity.valid){
         const message=identity.reason==='not_current'
           ? 'Phiên bản hình học không còn là tuyến hiện hành của dự án.'
           : identity.reason==='invalid_flags'
             ? 'Dữ liệu trạng thái hình học không hợp lệ.'
             : 'Hình học không khớp phiên bản tuyến đã chọn.';
         return {status:'invalid',reason:identity.reason??'identity',routePath,message};
       }
       const draftResult=target.sourceDraftId ? await draftPromise : undefined;
       const matchingReadiness=draftResult?.status==='ok'
         &&draftResult.readiness
         &&target.sourceDraftId
         &&draftResult.draft.id===target.sourceDraftId
         ? draftResult.readiness
         : undefined;
       const metadata=evaluateRouteMeta(shape,matchingReadiness);
       const widthProfile=resolveRouteWidthProfile(shape);
       const rawLine=shape.wgs84Centerline??resolveRouteWgs84Line(shape);
       const line=validLine(rawLine)?rawLine:undefined;
       if(metadata.metadataConflict){
         return {
           status:'conflict',
           routePath,
           route:shape,
           line,
           widthProfile,
           metadata,
           message:'Thông tin hệ tọa độ hoặc trạng thái dữ liệu mẫu giữa các nguồn chưa thống nhất.',
         };
       }
       if(metadata.isSampleOrCandidate){
         return {
           status:'sample',
           routePath,
           route:shape,
           line,
           widthProfile,
           metadata,
           message:'Hình học minh họa · Hệ tọa độ chưa xác thực.',
         };
       }
       if(rawLine===undefined||rawLine===null){
         return {
           status:'missing_wgs84',
           routePath,
           route:shape,
           widthProfile,
           metadata,
           message:'Chưa có tọa độ WGS84.',
         };
       }
       if(!line){
         return {
           status:'invalid',
           reason:'malformed_wgs84',
           routePath,
           route:shape,
           metadata,
           message:'Tọa độ tim tuyến WGS84 không hợp lệ.',
         };
       }
       return {status:'ok',routePath,route:shape,line,widthProfile,metadata};
     }catch(error){
       const classified=classifySourceError(error,'canonicalGeometry',signal);
       return {status:classified.kind,routePath,message:classified.message};
     }
   })();

   segmentSetsPromise=(async():Promise<SegmentSetsReadResult>=>{
     try{
       const page=await req<{items?:SegmentSet[]}>(routePath+'/segment-sets?status=PUBLISHED&pageSize=50',{signal});
       if(!Array.isArray(page?.items)){
         return {status:'invalid',items:[],message:'Danh sách bộ đoạn trả về chưa hợp lệ.'};
       }
       return {status:'ok',items:page.items.filter(set=>publishedFor(set,target.routeVersionId))};
     }catch(error){
       const classified=classifySourceError(error,'segmentSets',signal);
       return {status:classified.kind,items:[],message:classified.message};
     }
   })();
 }

 const [draftState,canonicalState,segmentSetsState]=await Promise.all([draftPromise,canonicalPromise,segmentSetsPromise]);
 throwIfAborted(signal);

 return {
   projectId:project,
   submissionState,
   draftState,
   workPackageState,
   routeSelection,
   canonicalState,
   segmentSetsState,
   authorizedSections:workPackageState.status==='ok'?workPackageState.roadSections:[],
   currentRoutes:workPackageState.status==='ok'?workPackageState.currentRoutes:[],
 };
}

type PacketReadResult={
 source:'geometry_package'|'segment_set_detail';
 segments:Segment[];
 route?:RouteGeometry;
 warning?:string;
 discardedPackage:boolean;
};
async function readSegmentSetWithFallback(
 project:string,
 roadSectionId:string,
 routeVersionId:string,
 routePath:string,
 id:string,
 signal:AbortSignal,
 opts:{
   req:typeof request;
   validateRoute:(route:RouteGeometry|undefined)=>boolean;
   state?:{warning?:string;discardedPackage:boolean};
 },
):Promise<PacketReadResult>{
 const query=new URLSearchParams({routeVersionId,segmentSetId:id});
 let warning:string|undefined;
 let discardedPackage=false;
 try{
   const packet=await opts.req<{projectId:string;route:RouteGeometry;segmentSet:PublishedSegments}>(
     '/projects/'+project+'/geometry-package?'+query,{signal});
   if(packet?.projectId===project&&opts.validateRoute(packet.route)&&matchesSet(packet.segmentSet,routeVersionId,id)){
     return {source:'geometry_package',segments:packet.segmentSet.segments,route:packet.route,discardedPackage:false};
   }
   warning=packageMismatch;
   discardedPackage=true;
   if(opts.state){opts.state.warning=warning;opts.state.discardedPackage=true;}
 }catch(error){
   if(!(error instanceof ApiError)||error.status!==404) throw error;
 }
 const fallback=await opts.req<PublishedSegments>(routePath+'/segment-sets/'+id,{signal});
 if(!matchesSet(fallback,routeVersionId,id)) throw Error('Bộ đoạn không khớp phiên bản tuyến đã chọn.');
 return {source:'segment_set_detail',segments:fallback.segments,warning,discardedPackage};
}
export async function segmentSet(project:string,roadSectionId:string,routeVersionId:string,routePath:string,id:string,signal:AbortSignal):Promise<SegmentDetails>{
 const res=await readSegmentSetWithFallback(project,roadSectionId,routeVersionId,routePath,id,signal,{
   req:request,
   validateRoute:route=>matchesRoute(route,project,roadSectionId,routeVersionId),
 });
 return res.route ? {segments:res.segments,route:res.route} : {segments:res.segments,warning:res.warning};
}
export async function loadConfirmedSegmentSet(
 project:string,
 roadSectionId:string,
 routeVersionId:string,
 routePath:string,
 id:string,
 signal:AbortSignal,
 options:LoadConfirmedSegmentSetOptions={},
):Promise<ConfirmedSegmentSetResult>{
 throwIfAborted(signal);
 const req=options.deps?.request??request;
 const state:{warning?:string;discardedPackage:boolean}={discardedPackage:false};
 try{
   const res=await readSegmentSetWithFallback(project,roadSectionId,routeVersionId,routePath,id,signal,{
     req,
     state,
     validateRoute:route=>validateRouteIdentity(route,{
       projectId:project,
       roadSectionId,
       routeVersionId,
       sourceDraftId:options.sourceDraftId,
       requireCurrent:true,
       allowMissingIsCurrent:true,
     }).valid,
   });
   if(res.source==='geometry_package'){
     const routeMetadata=evaluateRouteMeta(res.route,options.canonicalRoute);
     return {
       status:'ok',
       source:'geometry_package',
       segments:res.segments,
       route:res.route,
       routeMetadata,
       metadataConflict:routeMetadata.metadataConflict,
       discardedPackage:false,
     };
   }
   return {
     status:'ok',
     source:'segment_set_detail',
     segments:res.segments,
     route:undefined,
     metadataConflict:false,
     warning:res.warning,
     discardedPackage:res.discardedPackage,
   };
 }catch(error){
   if(isAbortError(error,signal)) throw error;
   if(error instanceof Error&&!(error instanceof ApiError)&&error.message==='Bộ đoạn không khớp phiên bản tuyến đã chọn.'){
     return {status:'invalid',segments:[],message:error.message,warning:state.warning,discardedPackage:state.discardedPackage};
   }
   const classified=classifySourceError(error,'segmentPackage',signal);
   return {status:classified.kind,segments:[],message:classified.message,warning:state.warning,discardedPackage:state.discardedPackage};
 }
}
function validLayoutId(...candidates:Array<string|undefined>):string|undefined{
 for(const value of candidates){
   if(typeof value==='string'){
     const trimmed=value.trim();
     if(trimmed) return trimmed;
   }
 }
 return undefined;
}
function normalizePavementLayout(item:PavementLayoutWire,fallbackId?:string):PavementLayoutSummary|null{
 const id=validLayoutId(item.id,item.layoutId,fallbackId);
 if(!id) return null;
 const {layoutId:_wireId,...rest}=item;
 return {...rest,id};
}
export async function loadPavementLayouts(project:string,routePath:string,segmentSetId:string,signal:AbortSignal):Promise<PavementLayoutSummary[]>{
 try{
   const res=await request<{items?:PavementLayoutWire[]}|PavementLayoutWire[]>(
     routePath+'/segment-sets/'+segmentSetId+'/pavement-layouts',{signal});
   const raw=Array.isArray(res)?res:(res?.items??[]);
   const items=raw.map(item=>normalizePavementLayout(item)).filter((item):item is PavementLayoutSummary=>item!==null);
   if(!items.length) return [];
   return await Promise.all(items.slice(0,4).map(async item=>{
     if(item.slabsGeoJson||item.jointsGeoJson||item.geoJson) return item;
     try {
       const detail=await request<PavementLayoutWire>(
         '/projects/'+project+'/pavement-layouts/'+encodeURIComponent(item.id),{signal});
       const normalized=normalizePavementLayout(detail,item.id);
       return normalized?{...item,...normalized,id:normalized.id}:item;
     } catch {
       return item;
     }
   }));
 }catch{
   return [];
 }
}
export async function previewRouteDraft(project:string,draft:string,version:string,reason:string,date:string,roadSectionId?:string):Promise<RoutePreviewResult>{
 const {requestToken}=await request<{requestToken:string}>('/auth/web/csrf');
 const headers={'Content-Type':'application/json','X-CSRF-TOKEN':requestToken,'If-Match':version.startsWith('"')?version:'"'+version+'"'};
 const body=JSON.stringify({expectedCurrentVersionId:null,effectiveFrom:date?date+'T00:00:00+07:00':undefined,reason:reason||undefined});
 const path=roadSectionId
   ?'/projects/'+project+'/road-sections/'+roadSectionId+'/geometry-drafts/'+draft+'/preview'
   :'/projects/'+project+'/road-geometry-drafts/'+draft+'/preview';
 try{
   return await request<RoutePreviewResult>(path,{method:'POST',headers,body});
 }catch(error){
   if(roadSectionId&&error instanceof ApiError&&error.status===404){
     return request<RoutePreviewResult>('/projects/'+project+'/road-geometry-drafts/'+draft+'/preview',{method:'POST',headers,body});
   }
   throw error;
 }
}
export async function decideRoute(project:string,draft:string,version:string,action:'confirm'|'reject',reason:string,date:string,key:string){
 const {requestToken}=await request<{requestToken:string}>('/auth/web/csrf');
 const headers={'Content-Type':'application/json','X-CSRF-TOKEN':requestToken,'Idempotency-Key':key,'If-Match':version.startsWith('"')?version:'"'+version+'"'};
 return request('/projects/'+project+'/road-geometry-drafts/'+draft+'/'+action,{method:'POST',headers,
 body:JSON.stringify(action==='confirm'?{expectedCurrentVersionId:null,effectiveFrom:date+'T00:00:00+07:00',reason}:{reason})});
}
