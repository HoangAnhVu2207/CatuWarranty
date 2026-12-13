const listRoots: Record<string,string> = {
  dashboard:'dashboard', profile:'profile',
  approvals:'approvals', urgent:'urgent', duties:'urgent',
  survey:'surveys', surveys:'surveys', field:'', plan:'',
  ai:'ai', dataset:'ai', datasets:'ai', 'ai-models':'ai-models',
  repairs:'repairs', cases:'cases', geometry:'geometry', coverage:'geometry',
  project:'project', lifecycle:'lifecycle', offline:'offline',
  reports:'reports', activity:'activity', personnel:'personnel', drones:'drones',
  system:'system', notifications:'notifications', 'create-project':'project',
};

export function readRoute(path: string) {
  const [cleanPath] = path.split('?');
  if (!cleanPath || cleanPath === 'dashboard') return {projectId:'', kind:'dashboard'};
  if (cleanPath === 'profile') return {projectId:'', kind:'profile'};
  if (cleanPath === 'projects/new' || cleanPath === '/create-project') return {projectId:'', kind:'create-project'};
  if (cleanPath === 'calendar' || cleanPath === 'schedule') return {projectId:'', kind:''};
  const [projectId, rawKind = '', id, tail, runId] = cleanPath.split('/');
  const kind = rawKind === 'routes' ? 'geometry'
    : rawKind === 'schedule' || rawKind === 'calendar' ? ''
    : rawKind === 'reports' && id === 'retention' ? 'system'
    : rawKind === 'datasets' || (rawKind === 'dataset' && id) ? 'dataset'
    : rawKind === 'videos' || rawKind === 'analysis' ? 'ai'
    : rawKind === 'surveys' && id ? 'survey' : rawKind;
  return {
    projectId,
    kind,
    id: rawKind === 'reports' && id === 'retention' ? 'retention' : id,
    workId: tail === 'runs' ? runId : tail,
  };
}

export const navSection = (kind: string) => listRoots[kind] ?? '';
export const workspaceHref = (project: string, kind = '') => {
  if (kind === 'dashboard') return '#/dashboard';
  if (kind === 'profile') return '#/profile';
  return '#/' + project + (kind ? '/' + kind : '');
};
