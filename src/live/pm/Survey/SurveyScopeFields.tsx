import {useState} from 'react';
import {request} from '../../core/http';
import {useResource} from '../../core/resource';
import type {WorkPackageRoadSection} from '../../Project/Project.api';
import type {Segment, SegmentSet} from '../../Geometry/geometry.api';
import {ResourceState} from '../../shared/ResourceState/ResourceState';
import {listPublishedSegmentSets} from './Survey.api';
import type {SurveyBandScope} from './Survey.types';

export const surveyBands = [
  ['SURFACE', 'Mặt đường'], ['LEFT_EDGE', 'Mép trái'], ['RIGHT_EDGE', 'Mép phải'],
] as const;
const numberLabel = new Intl.NumberFormat('vi-VN', {maximumFractionDigits: 3});
const roadName = (row: WorkPackageRoadSection) => row.name || row.code;

export function useSurveyScopeFields(projectId: string, roads: WorkPackageRoadSection[]) {
  const [roadId, setRoadId] = useState('');
  const [setId, setSetId] = useState('');
  const road = roads.find(row => row.roadSectionId === roadId);
  const routeVersionId = road?.currentVersionId;
  const sets = useResource('survey-scope-sets:' + projectId + ':' + roadId + ':' + (routeVersionId ?? ''), signal =>
    road && routeVersionId ? listPublishedSegmentSets(projectId, roadId, routeVersionId, signal) : Promise.resolve([]));
  const segments = useResource('survey-scope-segments:' + projectId + ':' + roadId + ':' + (routeVersionId ?? '') + ':' + setId, async signal => {
    if (!road || !routeVersionId || !setId) return [];
    const response = await request<SegmentSet & {segments: Segment[]}>(
      '/projects/' + projectId + '/road-sections/' + roadId + '/versions/' + routeVersionId + '/segment-sets/' + setId, {signal},
    );
    if (response.id !== setId || response.routeVersionId !== routeVersionId || response.status !== 'PUBLISHED' ||
      !Array.isArray(response.segments)) throw Error('Bộ đoạn trả về không khớp với tuyến đã chọn.');
    return response.segments;
  });

  function selectRoad(value: string) {
    setRoadId(value);
    setSetId('');
  }

  function getScope(fields: FormData) {
    if (!routeVersionId || !setId || !sets.data?.some(row => row.id === setId)) return [];
    const segmentIds = fields.getAll('segment').map(String).filter(id => segments.data?.some(segment => segment.id === id));
    if (!segmentIds.length) return [];
    return surveyBands.filter(([id]) => fields.getAll('band').includes(id))
      .map(([targetBand]) => ({routeVersionId, segmentSetId: setId, segmentIds, targetBand}));
  }

  return {roads, road, roadId, setId, setSetId, selectRoad, sets, segments, getScope,
    ready: Boolean(setId && segments.data?.length)};
}

type ScopeFields = ReturnType<typeof useSurveyScopeFields>;

export function SurveyScopeSelectors({selection, onRoadChange, autoFocus}: {selection: ScopeFields; onRoadChange?: () => void; autoFocus?: boolean}) {
  const {roads, road, roadId, setId, setSetId, selectRoad, sets} = selection;
  return <>
    <label>Tuyến khảo sát
      <select aria-label="Tuyến khảo sát" required autoFocus={autoFocus} value={roadId} onChange={event => {
        selectRoad(event.target.value);
        onRoadChange?.();
      }}>
        <option value="">Chọn tuyến</option>
        {roads.map(row => <option key={row.roadSectionId} value={row.roadSectionId}>{roadName(row)}</option>)}
      </select>
      {road && <span className="pmSurveySelectedRoad">{roadName(road)}</span>}
    </label>
    {road && <label>Bộ đoạn đã công bố
      <select aria-label="Bộ đoạn đã công bố" required value={setId} disabled={!sets.data} onChange={event => setSetId(event.target.value)}>
        <option value="">Chọn bộ đoạn</option>
        {sets.data?.map((row, index) => <option key={row.id} value={row.id}>Bộ đoạn {index + 1}</option>)}
      </select>
    </label>}
  </>;
}

export function SurveyScopeOptions({selection}: {selection: ScopeFields}) {
  const {road, setId, sets, segments} = selection;
  return <>
    {road && <ResourceState state={sets} loading="Đang tải các bộ đoạn đã công bố…"/>}
    {road && sets.data?.length === 0 && <p>Tuyến này chưa có bộ đoạn đã công bố.</p>}
    {setId && <ResourceState state={segments} loading="Đang tải các đoạn tuyến…"/>}
    {setId && segments.data?.length === 0 && <p>Bộ đoạn này chưa có đoạn tuyến.</p>}
    {setId && Boolean(segments.data?.length) && <div key={setId} className="pmSurveyCreateOptions">
      <fieldset><legend>Đoạn tuyến khảo sát</legend>
        {segments.data?.map(row => <label key={row.id} className="inlineControl"><input type="checkbox" name="segment" value={row.id}/>
          Đoạn {row.sequence}{segmentDistance(row)}
        </label>)}
      </fieldset>
      <fieldset><legend>Vị trí khảo sát</legend>
        {surveyBands.map(([id, label]) => <label key={id} className="inlineControl"><input type="checkbox" name="band" value={id}/>{label}</label>)}
      </fieldset>
    </div>}
  </>;
}

export function readPinnedSurveyScope(scope: SurveyBandScope[], fields: FormData) {
  return scope.flatMap((entry, index) => {
    const segmentIds = fields.getAll('plan-scope-' + index).map(String).filter(id => entry.segmentIds?.includes(id));
    return segmentIds.length ? [{...entry, segmentIds}] : [];
  });
}

export function PinnedSurveyScopeOptions({scope, source}: {scope: SurveyBandScope[]; source: 'kế hoạch' | 'nhiệm vụ gốc' | 'bộ dữ liệu'}) {
  return <div className="pmSurveyCreateOptions">
    {scope.map((row, index) => <fieldset key={row.routeVersionId + ':' + row.segmentSetId + ':' + row.targetBand}>
      <legend>{surveyBands.find(([band]) => band === row.targetBand)?.[1] ?? 'Phạm vi khảo sát'}</legend>
      {row.segmentIds?.map((id, segmentIndex) => <label key={id} className="inlineControl">
        <input type="checkbox" name={'plan-scope-' + index} value={id} defaultChecked/>
        Đoạn {segmentIndex + 1} trong {source}
      </label>)}
    </fieldset>)}
  </div>;
}

export function SurveyTypeSelect() {
  return <label>Loại khảo sát
    <select name="surveyType">
      <option value="BASELINE">Cơ sở</option><option value="PERIODIC">Định kỳ</option><option value="AD_HOC">Bổ sung</option>
    </select>
  </label>;
}

function segmentDistance(row: Segment) {
  const start = row.startStationMeters ?? row.fromOffsetMeters;
  const end = row.endStationMeters ?? row.toOffsetMeters;
  return typeof start === 'number' && typeof end === 'number'
    ? ' · ' + numberLabel.format(start) + '–' + numberLabel.format(end) + ' m' : '';
}
