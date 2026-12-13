import {request} from '../../core/http';
import {projectRoot} from '../../core/schedule';
import type {BoundingBox} from '../../Analysis/AnalysisPlayer';
import type {Position} from '../../Geometry/geometry.api';

export type SurfaceFrame = {
  id: string;
  frameFileId: string;
  taskId: string;
  datasetId: string;
  workId: string;
  jobId: string;
  typeCode: string | null;
  confidence: number;
  timestampMs: number;
  boundingBox?: BoundingBox;
  position?: Position;
  gpsAvailable: boolean;
};

export type ProjectSurfaceFrames = {
  frames: SurfaceFrame[];
  fallbackVideoHref?: string;
  scannedWorks: number;
};

export function framePreviewSrc(frame?: SurfaceFrame) {
  return frame && '/api/v1/files/' + encodeURIComponent(frame.frameFileId) + '/content';
}

type TaskItem = {id: string; taskId?: string; status?: string};
type DatasetItem = {id: string; datasetId?: string};
type WorkItem = {workId: string; sourceVideoFileId: string; jobId: string; currentAttemptId: string; state: string};
type DetectionRow = {detectionId: string; frameFileId?: string; typeCode?: string | null; confidence?: number; timestampMs?: number};
type CandidateDetail = {
  detectionId: string;
  frameFileId: string;
  projectId: string;
  jobId: string;
  runId: string;
  attemptId: string;
  sourceVideoFileId: string;
  typeCode: string | null;
  confidence: number;
  timestampMs: number;
  boundingBox?: BoundingBox;
};
type TelemetryTrack = {
  workId: string;
  attemptId: string;
  sourceVideoFileId: string;
  positionMeaning: string;
  measuredTelemetryStatus: string;
  intervals?: {startMs: number; endMs: number; latitude: number; longitude: number}[];
};

const cache = new Map<string, Promise<ProjectSurfaceFrames>>();

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const current = idx++;
      out[current] = await fn(items[current]);
    }
  }
  await Promise.all(Array.from({length: Math.min(limit, items.length)}, worker));
  return out;
}

function matchTelemetry(track: TelemetryTrack | undefined, candidate: CandidateDetail): Position | undefined {
  if (!track ||
    track.workId !== candidate.runId ||
    track.attemptId !== candidate.attemptId ||
    track.sourceVideoFileId !== candidate.sourceVideoFileId ||
    track.positionMeaning !== 'DRONE_REFERENCE_NOT_GROUND_LOCATION' ||
    !['PAIRED_SRT', 'EMBEDDED_SRT', 'EXTERNAL_SRT'].includes(track.measuredTelemetryStatus)) {
    return undefined;
  }
  const cue = track.intervals?.find(row => row.startMs <= candidate.timestampMs && row.endMs > candidate.timestampMs)
    ?? track.intervals?.find(row => Math.abs(row.startMs - candidate.timestampMs) <= 1500);
  if (!cue || !Number.isFinite(cue.latitude) || Math.abs(cue.latitude) > 90 ||
    !Number.isFinite(cue.longitude) || Math.abs(cue.longitude) > 180) {
    return undefined;
  }
  return [cue.longitude, cue.latitude];
}

async function fetchProjectSurfaceFrames(project: string, signal?: AbortSignal): Promise<ProjectSurfaceFrames> {
  const root = projectRoot(project);
  const frames: SurfaceFrame[] = [];
  let fallbackVideoHref: string | undefined;
  let scannedWorks = 0;

  try {
    const taskPage = await request<{items?: TaskItem[]}>(root + '/survey-tasks?limit=12', {signal});
    const tasks = taskPage.items ?? [];
    const datasets = new Map<string, string>();

    for (const t of tasks.slice(0, 6)) {
      const tid = t.id || t.taskId;
      if (!tid) continue;
      try {
        const dsRes = await request<{items?: DatasetItem[]} | DatasetItem[]>(`/survey-tasks/${tid}/datasets`, {signal});
        const dsList = Array.isArray(dsRes) ? dsRes : dsRes.items ?? [];
        for (const ds of dsList) {
          const dsid = ds.id || ds.datasetId;
          if (dsid && !datasets.has(dsid)) datasets.set(dsid, tid);
        }
      } catch {
        // Bỏ qua nhiệm vụ không đọc được dataset
      }
      if (datasets.size >= 4) break;
    }

    for (const [datasetId, taskId] of [...datasets].slice(0, 3)) {
      let works: WorkItem[] = [];
      try {
        const workPage = await request<{items?: WorkItem[]}>(`${root}/ai-videos?datasetId=${datasetId}&offset=0&limit=10`, {signal});
        works = workPage.items ?? [];
      } catch {
        continue;
      }

      for (const work of works) {
        if (!fallbackVideoHref && work.workId) {
          fallbackVideoHref = `#/${project}/dataset/${datasetId}/${work.workId}`;
        }
        if (work.state !== 'Ingested' && work.state !== 'ArtifactsReady') continue;
        scannedWorks++;

        const [track, detPage] = await Promise.all([
          request<TelemetryTrack>(`${root}/ai-videos/${work.workId}/telemetry`, {signal}).catch(() => undefined),
          request<{items?: DetectionRow[]; jobId?: string; attemptId?: string}>(`${root}/ai-jobs/${work.jobId}/detections?offset=0&limit=30`, {signal}).catch(() => undefined),
        ]);

        const dets = (detPage?.items ?? []).slice(0, 24);
        const candidates = await mapLimit(dets, 4, async det => {
          try {
            const candidate = await request<CandidateDetail>(`${root}/ai-candidates/${det.detectionId}`, {signal});
            if (candidate.detectionId === det.detectionId && candidate.projectId === project && candidate.jobId === work.jobId &&
                candidate.runId === work.workId && candidate.attemptId === work.currentAttemptId && candidate.sourceVideoFileId === work.sourceVideoFileId) {
              return candidate;
            }
          } catch {
            if (det.frameFileId && detPage?.jobId === work.jobId && detPage.attemptId === work.currentAttemptId) {
              return {
                detectionId: det.detectionId,
                frameFileId: det.frameFileId,
                projectId: project,
                jobId: work.jobId,
                runId: work.workId,
                attemptId: work.currentAttemptId,
                sourceVideoFileId: work.sourceVideoFileId,
                typeCode: det.typeCode ?? null,
                confidence: det.confidence ?? 0,
                timestampMs: det.timestampMs ?? 0,
              } satisfies CandidateDetail;
            }
          }
        });

        for (const c of candidates) {
          if (!c?.frameFileId) continue;
          const pos = matchTelemetry(track, c);
          frames.push({
            id: c.detectionId,
            frameFileId: c.frameFileId,
            taskId,
            datasetId,
            workId: work.workId,
            jobId: work.jobId,
            typeCode: c.typeCode,
            confidence: c.confidence,
            timestampMs: c.timestampMs,
            boundingBox: c.boundingBox,
            position: pos,
            gpsAvailable: Boolean(pos),
          });
        }
        if (frames.length >= 48) break;
      }
      if (frames.length >= 48) break;
    }
  } catch {
    // Trả về danh sách đã thu thập (hoặc rỗng) để bản đồ vẫn hoạt động bình thường
  }

  frames.sort((a, b) => a.workId.localeCompare(b.workId) || a.timestampMs - b.timestampMs);
  return {frames, fallbackVideoHref, scannedWorks};
}

export function loadProjectSurfaceFrames(project: string, force = false): Promise<ProjectSurfaceFrames> {
  if (!force && cache.has(project)) return cache.get(project)!;
  const promise = fetchProjectSurfaceFrames(project);
  cache.set(project, promise);
  return promise;
}
