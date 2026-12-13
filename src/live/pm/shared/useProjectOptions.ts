import {useEffect, useState} from 'react';
import {defectName, statusLabel} from '../../core/labels';
import {request} from '../../core/http';
import {workPackage} from '../../Project/Project.api';
import {listProjectSurveyTasks, listSurveyTaskDatasets} from '../Survey/Survey.api';
import type {DefectPageDto, DefectViewDto} from '../Defects/defects.api';

export type ProjectSelectOption = {
  id: string;
  label: string;
  status?: string;
  meta?: string;
};

export type DefectSelectOption = ProjectSelectOption & {
  verified: boolean;
  severity?: string | null;
  defectTypeCode?: string | null;
};

export type RouteVersionOption = {
  roadSectionId: string;
  routeVersionId: string;
  code: string;
  name: string;
  versionNo: number | null;
  label: string;
};

export type SegmentSetOption = {
  id: string;
  roadSectionId: string;
  routeVersionId: string;
  roadCode: string;
  label: string;
};

const SURVEY_TYPE_VI: Record<string, string> = {
  BASELINE: 'Khảo sát cơ sở',
  PERIODIC: 'Khảo sát định kỳ',
  AD_HOC: 'Khảo sát đột xuất',
};

const DEFECT_STATUS_VI: Record<string, string> = {
  VERIFIED: 'Đã xác minh',
  OPEN: 'Đang mở',
  RESOLVED: 'Đã xử lý',
  CLOSED: 'Đã đóng',
  REJECTED: 'Từ chối',
};

const SEVERITY_VI: Record<string, string> = {
  CRITICAL: 'Nghiêm trọng',
  HIGH: 'Cao',
  MEDIUM: 'Trung bình',
  LOW: 'Thấp',
};

function shortTag(id: string): string {
  return id.length >= 6 ? `#${id.slice(0, 4)}` : `#${id}`;
}

function fmtKm(m: number | null | undefined): string {
  if (m == null || !Number.isFinite(m)) return '';
  const r = Math.round(Math.abs(m));
  return `Km ${Math.floor(r / 1000)}+${String(r % 1000).padStart(3, '0')}`;
}

export function useProjectDatasets(projectId: string) {
  const [options, setOptions] = useState<ProjectSelectOption[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!projectId) {
      setOptions([]);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    listProjectSurveyTasks(projectId, ctrl.signal)
      .then(async tasks => {
        const withData = tasks.filter(t => t.datasetCount > 0 || t.status === 'SUBMITTED' || t.status === 'COMPLETED');
        const settled = await Promise.allSettled(
          withData.slice(0, 15).map(async task => {
            const dsList = await listSurveyTaskDatasets(projectId, task.id, ctrl.signal);
            const taskTitle = SURVEY_TYPE_VI[task.surveyType ?? ''] || 'Khảo sát';
            return dsList.map(ds => {
              const dt = ds.submittedAt ? new Date(ds.submittedAt).toLocaleDateString('vi-VN') : '';
              const op = task.operatorDisplayName ? ` · ${task.operatorDisplayName}` : '';
              const datePart = dt ? ` · ${dt}` : '';
              return {
                id: ds.id,
                label: `${taskTitle}${op}${datePart} (${shortTag(ds.id)})`,
              } satisfies ProjectSelectOption;
            });
          }),
        );
        if (ctrl.signal.aborted) return;
        const flat: ProjectSelectOption[] = [];
        const seen = new Set<string>();
        for (const r of settled) {
          if (r.status === 'fulfilled') {
            for (const item of r.value) {
              if (!seen.has(item.id)) {
                seen.add(item.id);
                flat.push(item);
              }
            }
          }
        }
        setOptions(flat);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setOptions([]);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [projectId]);

  return {options, loading};
}

export function useProjectDefects(projectId: string) {
  const [options, setOptions] = useState<DefectSelectOption[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!projectId) {
      setOptions([]);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    request<DefectPageDto | DefectViewDto[]>(
      `/projects/${encodeURIComponent(projectId)}/defects?pageSize=100`,
      {signal: ctrl.signal},
    )
      .then(res => {
        if (ctrl.signal.aborted) return;
        const rows = Array.isArray(res) ? res : (res?.items ?? []);
        const mapped: DefectSelectOption[] = rows.map(d => {
          const stKey = (d.status ?? '').toUpperCase();
          const verified = stKey === 'VERIFIED' || stKey === 'RESOLVED' || stKey === 'CLOSED';
          const stText = DEFECT_STATUS_VI[stKey] || statusLabel(d.status ?? '');
          const typeText = d.defectTypeCode ? defectName(d.defectTypeCode) : 'Khiếm khuyết';
          const sevText = d.severity ? (SEVERITY_VI[d.severity.toUpperCase()] || d.severity) : '';
          const parts = [
            stText ? `[${stText}]` : '',
            typeText,
            sevText ? `Mức ${sevText}` : '',
            `(${shortTag(d.id)})`,
          ].filter(Boolean);
          return {
            id: d.id,
            label: parts.join(' · '),
            status: d.status ?? undefined,
            verified,
            severity: d.severity,
            defectTypeCode: d.defectTypeCode,
          };
        });
        mapped.sort((a, b) => Number(b.verified) - Number(a.verified));
        setOptions(mapped);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setOptions([]);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [projectId]);

  const verifiedOptions = options.filter(o => o.verified);
  return {options, verifiedOptions, loading};
}

export function useProjectRouteVersions(projectId: string) {
  const [options, setOptions] = useState<RouteVersionOption[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!projectId) {
      setOptions([]);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    workPackage(projectId, ctrl.signal)
      .then(wp => {
        if (ctrl.signal.aborted) return;
        const routes: RouteVersionOption[] = (wp.roadSections ?? [])
          .filter(rs => Boolean(rs.currentVersionId))
          .map(rs => ({
            roadSectionId: rs.roadSectionId,
            routeVersionId: rs.currentVersionId!,
            code: rs.code,
            name: rs.name || rs.code,
            versionNo: rs.versionNo ?? null,
            label: `${rs.name || rs.code} (${rs.code}${rs.versionNo != null ? ` · v${rs.versionNo}` : ''}) · ${shortTag(rs.currentVersionId!)}`,
          }));
        setOptions(routes);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setOptions([]);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [projectId]);

  return {options, loading};
}

type FieldTaskLite = {
  id: string;
  taskType?: string | null;
  status?: string | null;
  title?: string | null;
  assigneeDisplayName?: string | null;
};

export function useProjectFieldTasks(projectId: string) {
  const [options, setOptions] = useState<ProjectSelectOption[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!projectId) {
      setOptions([]);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    request<{items?: FieldTaskLite[]} | FieldTaskLite[]>(
      `/projects/${encodeURIComponent(projectId)}/field-tasks?pageSize=50`,
      {signal: ctrl.signal},
    )
      .then(res => {
        if (ctrl.signal.aborted) return;
        const rows = Array.isArray(res) ? res : (res?.items ?? []);
        setOptions(
          rows.map(t => ({
            id: t.id,
            status: t.status ?? undefined,
            label: `${t.title || statusLabel(t.taskType ?? 'FIELD')} · ${statusLabel(t.status ?? '')}${t.assigneeDisplayName ? ` · ${t.assigneeDisplayName}` : ''} (${shortTag(t.id)})`,
          })),
        );
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setOptions([]);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [projectId]);

  return {options, loading};
}

type CaseLite = {
  id: string;
  status?: string | null;
  reportIds?: string[] | null;
  createdAt?: string | null;
};

export function useProjectReports(projectId: string) {
  const [options, setOptions] = useState<ProjectSelectOption[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!projectId) {
      setOptions([]);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    request<{items?: CaseLite[]} | CaseLite[]>(
      `/cases?projectId=${encodeURIComponent(projectId)}&pageSize=50`,
      {signal: ctrl.signal},
    )
      .then(res => {
        if (ctrl.signal.aborted) return;
        const cases = Array.isArray(res) ? res : (res?.items ?? []);
        const list: ProjectSelectOption[] = [];
        const seen = new Set<string>();
        for (const c of cases) {
          const dt = c.createdAt ? new Date(c.createdAt).toLocaleDateString('vi-VN') : '';
          for (const rid of c.reportIds ?? []) {
            if (!rid || seen.has(rid)) continue;
            seen.add(rid);
            list.push({
              id: rid,
              status: c.status ?? undefined,
              label: `Phản ánh ${shortTag(rid)} · Hồ sơ ${shortTag(c.id)} · ${statusLabel(c.status ?? '')}${dt ? ` · ${dt}` : ''}`,
            });
          }
        }
        setOptions(list);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setOptions([]);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [projectId]);

  return {options, loading};
}

type SegSetLite = {
  id?: string;
  segmentSetId?: string;
  status?: string | null;
  segmentCount?: number | null;
  targetLengthMeters?: number | null;
};

export function useProjectSegmentSets(projectId: string) {
  const [options, setOptions] = useState<SegmentSetOption[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!projectId) {
      setOptions([]);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    workPackage(projectId, ctrl.signal)
      .then(async wp => {
        const roads = (wp.roadSections ?? []).filter(r => Boolean(r.currentVersionId));
        const settled = await Promise.allSettled(
          roads.map(async r => {
            const res = await request<{items?: SegSetLite[]} | SegSetLite[]>(
              `/projects/${encodeURIComponent(projectId)}/road-sections/${encodeURIComponent(r.roadSectionId)}/versions/${encodeURIComponent(r.currentVersionId!)}/segment-sets?status=PUBLISHED&pageSize=20`,
              {signal: ctrl.signal},
            );
            const items = Array.isArray(res) ? res : (res?.items ?? []);
            return items
              .map(s => {
                const sid = s.id || s.segmentSetId || '';
                if (!sid) return null;
                const countTxt = s.segmentCount != null ? `${s.segmentCount} đoạn` : (s.targetLengthMeters ? `mỗi ${s.targetLengthMeters}m` : 'Đã công bố');
                return {
                  id: sid,
                  roadSectionId: r.roadSectionId,
                  routeVersionId: r.currentVersionId!,
                  roadCode: r.code,
                  label: `${r.name || r.code} (${r.code}) · ${countTxt} · ${shortTag(sid)}`,
                } satisfies SegmentSetOption;
              })
              .filter((x): x is SegmentSetOption => x !== null);
          }),
        );
        if (ctrl.signal.aborted) return;
        const flat: SegmentSetOption[] = [];
        for (const s of settled) {
          if (s.status === 'fulfilled') flat.push(...s.value);
        }
        setOptions(flat);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setOptions([]);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [projectId]);

  return {options, loading};
}

type SegmentItemWire = {
  id: string;
  sequence?: number | null;
  startStationMeters?: number | null;
  endStationMeters?: number | null;
  fromOffsetMeters?: number | null;
  toOffsetMeters?: number | null;
};

export function useSegmentSetSegments(projectId: string, segmentSet?: SegmentSetOption) {
  const [options, setOptions] = useState<ProjectSelectOption[]>([]);
  const [loading, setLoading] = useState(false);

  const roadSectionId = segmentSet?.roadSectionId ?? '';
  const routeVersionId = segmentSet?.routeVersionId ?? '';
  const setId = segmentSet?.id ?? '';

  useEffect(() => {
    if (!projectId || !roadSectionId || !routeVersionId || !setId) {
      setOptions([]);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    request<{segments?: SegmentItemWire[]}>(
      `/projects/${encodeURIComponent(projectId)}/road-sections/${encodeURIComponent(roadSectionId)}/versions/${encodeURIComponent(routeVersionId)}/segment-sets/${encodeURIComponent(setId)}`,
      {signal: ctrl.signal},
    )
      .then(res => {
        if (ctrl.signal.aborted) return;
        const rows = Array.isArray(res?.segments) ? res.segments : [];
        setOptions(
          rows.map((seg, idx) => {
            const seq = seg.sequence ?? idx + 1;
            const s = seg.startStationMeters ?? seg.fromOffsetMeters;
            const e = seg.endStationMeters ?? seg.toOffsetMeters;
            const span = s != null && e != null ? ` · ${fmtKm(s)} → ${fmtKm(e)}` : '';
            return {
              id: seg.id,
              label: `Đoạn ${seq}${span} (${shortTag(seg.id)})`,
            };
          }),
        );
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setOptions([]);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [projectId, roadSectionId, routeVersionId, setId]);

  return {options, loading};
}

export function useProjectAllSegments(projectId: string) {
  const {options: segmentSets, loading: setsLoading} = useProjectSegmentSets(projectId);
  const [options, setOptions] = useState<ProjectSelectOption[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!projectId || segmentSets.length === 0) {
      setOptions([]);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    Promise.allSettled(
      segmentSets.slice(0, 6).map(async ss => {
        const res = await request<{segments?: SegmentItemWire[]}>(
          `/projects/${encodeURIComponent(projectId)}/road-sections/${encodeURIComponent(ss.roadSectionId)}/versions/${encodeURIComponent(ss.routeVersionId)}/segment-sets/${encodeURIComponent(ss.id)}`,
          {signal: ctrl.signal},
        );
        const rows = Array.isArray(res?.segments) ? res.segments : [];
        return rows.map((seg, idx) => {
          const seq = seg.sequence ?? idx + 1;
          const s = seg.startStationMeters ?? seg.fromOffsetMeters;
          const e = seg.endStationMeters ?? seg.toOffsetMeters;
          const span = s != null && e != null ? ` · ${fmtKm(s)} → ${fmtKm(e)}` : '';
          return {
            id: seg.id,
            label: `${ss.roadCode} · Đoạn ${seq}${span} (${shortTag(seg.id)})`,
          } satisfies ProjectSelectOption;
        });
      }),
    )
      .then(settled => {
        if (ctrl.signal.aborted) return;
        const flat: ProjectSelectOption[] = [];
        const seen = new Set<string>();
        for (const r of settled) {
          if (r.status === 'fulfilled') {
            for (const item of r.value) {
              if (!seen.has(item.id)) {
                seen.add(item.id);
                flat.push(item);
              }
            }
          }
        }
        setOptions(flat);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [projectId, segmentSets]);

  return {options, loading: setsLoading || loading};
}

type HandoverDocLite = {
  id: string;
  documentNo?: string | null;
  handoverDate?: string | null;
  fileId?: string | null;
};

type ExportJobLite = {
  id: string;
  fileId?: string | null;
  outputFileId?: string | null;
  status?: string | null;
  format?: string | null;
  createdAt?: string | null;
};

/**
 * Tải danh sách tệp hợp lệ (fileId) của dự án từ hồ sơ bàn giao & các tệp đã xuất
 * dùng cho dropdown chọn tệp ở màn Lưu giữ / Lệnh phong tỏa / Ngoại tuyến (cả SUP & PM).
 */
export function useProjectFiles(projectId: string) {
  const [options, setOptions] = useState<ProjectSelectOption[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!projectId) {
      setOptions([]);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    Promise.allSettled([
      request<{items?: HandoverDocLite[]}>(
        `/projects/${encodeURIComponent(projectId)}/handover-documents`,
        {signal: ctrl.signal},
      ),
      request<{items?: ExportJobLite[]}>(
        `/projects/${encodeURIComponent(projectId)}/exports?pageSize=30`,
        {signal: ctrl.signal},
      ),
    ])
      .then(([hoRes, expRes]) => {
        if (ctrl.signal.aborted) return;
        const list: ProjectSelectOption[] = [];
        const seen = new Set<string>();
        if (hoRes.status === 'fulfilled') {
          for (const doc of hoRes.value?.items ?? []) {
            if (!doc.fileId || seen.has(doc.fileId)) continue;
            seen.add(doc.fileId);
            const dt = doc.handoverDate ? ` · ${doc.handoverDate}` : '';
            list.push({
              id: doc.fileId,
              label: `PDF bàn giao${doc.documentNo ? ` ${doc.documentNo}` : ''}${dt} (${shortTag(doc.fileId)})`,
            });
          }
        }
        if (expRes.status === 'fulfilled') {
          for (const ex of expRes.value?.items ?? []) {
            const fid = ex.fileId || ex.outputFileId;
            if (!fid || seen.has(fid)) continue;
            seen.add(fid);
            const dt = ex.createdAt ? ` · ${new Date(ex.createdAt).toLocaleDateString('vi-VN')}` : '';
            list.push({
              id: fid,
              label: `Tệp xuất ${ex.format ?? ''}${dt} (${shortTag(fid)})`,
            });
          }
        }
        setOptions(list);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [projectId]);

  return {options, loading};
}

/**
 * Tải toàn bộ danh sách nhiệm vụ (khảo sát + đo đạc hiện trường) của dự án
 * để chọn trong dropdown gói ngoại tuyến thay vì bắt nhập danh sách UUID.
 */
export function useProjectAllTasks(projectId: string) {
  const {options: fieldTasks, loading: fieldLoading} = useProjectFieldTasks(projectId);
  const [surveyTasks, setSurveyTasks] = useState<ProjectSelectOption[]>([]);
  const [surveyLoading, setSurveyLoading] = useState(false);

  useEffect(() => {
    if (!projectId) {
      setSurveyTasks([]);
      return;
    }
    const ctrl = new AbortController();
    setSurveyLoading(true);
    listProjectSurveyTasks(projectId, ctrl.signal)
      .then(tasks => {
        if (ctrl.signal.aborted) return;
        setSurveyTasks(
          tasks.map(t => ({
            id: t.id,
            status: t.status,
            label: `[Khảo sát] ${SURVEY_TYPE_VI[t.surveyType ?? ''] || 'Khảo sát'} · ${statusLabel(t.status)}${t.operatorDisplayName ? ` · ${t.operatorDisplayName}` : ''} (${shortTag(t.id)})`,
          })),
        );
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setSurveyTasks([]);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setSurveyLoading(false);
      });
    return () => ctrl.abort();
  }, [projectId]);

  const options = [
    ...surveyTasks,
    ...fieldTasks.map(t => ({...t, label: `[Hiện trường] ${t.label}`})),
  ];
  return {options, loading: surveyLoading || fieldLoading};
}

export type AiDetectionOption = ProjectSelectOption & {
  jobId: string;
  frameFileId?: string | null;
  typeCode?: string | null;
  confidence?: number | null;
};

type AiVideoLite = {
  workId: string;
  jobId?: string | null;
  state?: string | null;
};

type AiDetectionWire = {
  detectionId?: string;
  id?: string;
  typeCode?: string | null;
  confidence?: number | null;
  frameFileId?: string | null;
};

/**
 * Tải toàn bộ danh sách phát hiện AI thật từ các video đã phân tích của dự án
 * (theo chuẩn luồng FE_Drone_Web: survey-tasks -> datasets -> ai-videos -> ai-jobs/{jobId}/detections).
 */
export function useProjectAiDetections(projectId: string) {
  const {options: datasets, loading: dsLoading} = useProjectDatasets(projectId);
  const [options, setOptions] = useState<AiDetectionOption[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!projectId || datasets.length === 0) {
      setOptions([]);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    Promise.allSettled(
      datasets.slice(0, 6).map(ds =>
        request<{items?: AiVideoLite[]} | AiVideoLite[]>(
          `/projects/${encodeURIComponent(projectId)}/ai-videos?datasetId=${encodeURIComponent(ds.id)}`,
          {signal: ctrl.signal},
        ),
      ),
    )
      .then(async vidResults => {
        const jobIds = new Set<string>();
        for (const r of vidResults) {
          if (r.status !== 'fulfilled') continue;
          const items = Array.isArray(r.value) ? r.value : (r.value?.items ?? []);
          for (const v of items) {
            if (v.jobId) jobIds.add(v.jobId);
          }
        }
        const detSettled = await Promise.allSettled(
          Array.from(jobIds).slice(0, 6).map(async jobId => {
            const res = await request<{items?: AiDetectionWire[]} | AiDetectionWire[]>(
              `/projects/${encodeURIComponent(projectId)}/ai-jobs/${encodeURIComponent(jobId)}/detections?pageSize=60`,
              {signal: ctrl.signal},
            );
            const rows = Array.isArray(res) ? res : (res?.items ?? []);
            return rows.flatMap<AiDetectionOption>(d => {
              const id = d.detectionId || d.id || '';
              if (!id) return [];
              const name = d.typeCode ? defectName(d.typeCode) : 'Phát hiện AI';
              const conf = typeof d.confidence === 'number' ? ` · ${Math.round(d.confidence * 100)}%` : '';
              return [{
                id,
                jobId,
                frameFileId: d.frameFileId ?? null,
                typeCode: d.typeCode ?? null,
                confidence: d.confidence ?? null,
                label: `${name}${conf} (${shortTag(id)})`,
              }];
            });
          }),
        );
        if (ctrl.signal.aborted) return;
        const flat: AiDetectionOption[] = [];
        const seen = new Set<string>();
        for (const r of detSettled) {
          if (r.status === 'fulfilled') {
            for (const item of r.value) {
              if (!seen.has(item.id)) {
                seen.add(item.id);
                flat.push(item);
              }
            }
          }
        }
        // Sắp xếp độ tin cậy AI cao nhất lên đầu
        flat.sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0));
        setOptions(flat);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [projectId, datasets]);

  return {options, loading: dsLoading || loading};
}

type FieldObsWire = {
  id: string;
  defectTypeCode?: string | null;
  severity?: string | null;
  state?: string | null;
  status?: string | null;
};

/**
 * Tải danh sách lỗi hiện trường (field-observations) của dự án.
 */
export function useProjectFieldObservations(projectId: string) {
  const [options, setOptions] = useState<ProjectSelectOption[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!projectId) {
      setOptions([]);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    request<{items?: FieldObsWire[]} | FieldObsWire[]>(
      `/projects/${encodeURIComponent(projectId)}/field-observations?pageSize=50`,
      {signal: ctrl.signal},
    )
      .then(res => {
        if (ctrl.signal.aborted) return;
        const rows = Array.isArray(res) ? res : (res?.items ?? []);
        setOptions(
          rows.map(o => {
            const name = o.defectTypeCode ? defectName(o.defectTypeCode) : 'Lỗi hiện trường';
            const st = statusLabel(o.state ?? o.status ?? '');
            return {
              id: o.id,
              status: o.state ?? o.status ?? undefined,
              label: `${name}${st ? ` · ${st}` : ''} (${shortTag(o.id)})`,
            };
          }),
        );
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setOptions([]);
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setLoading(false);
      });
    return () => ctrl.abort();
  }, [projectId]);

  return {options, loading};
}
