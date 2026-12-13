import {useEffect, useMemo, useState} from 'react';
import {BookOpenCheck, ShieldAlert} from 'lucide-react';
import {DefectCatalogPanel, LegalHoldPanel, RetentionPanel} from '../Operations/ReportAncillary';
import {PageHeader} from '../shared/PageHeader/PageHeader';
import {TabBar} from '../shared/TabBar/TabBar';
import './SystemAdmin.scss';

type AdminTab = 'catalog' | 'governance';

function readAdminTab(queryString: string, retentionFile?: string): AdminTab {
  const fromQuery = new URLSearchParams(queryString).get('tab');
  if (fromQuery === 'catalog' || fromQuery === 'governance') return fromQuery;
  return retentionFile ? 'governance' : 'catalog';
}

export default function SystemAdmin({
  project,
  projectName,
  retentionFile,
  preferRetentionFocus = false,
  canAutoFocusRetention,
  onRetentionFocused,
  onRetentionFileChange,
  focusSeq = 0,
  queryString = '',
  onQueryChange,
}: {
  project: string;
  projectName?: string;
  retentionFile?: string;
  preferRetentionFocus?: boolean;
  canAutoFocusRetention?: () => boolean;
  onRetentionFocused?: () => void;
  onRetentionFileChange?: (fileId: string) => void;
  focusSeq?: number;
  queryString?: string;
  onQueryChange?: (query: string) => void;
}) {
  const initialTab = useMemo(() => readAdminTab(queryString, retentionFile), [queryString, retentionFile]);
  const [tab, setTabState] = useState<AdminTab>(initialTab);

  useEffect(() => {
    setTabState(readAdminTab(queryString, retentionFile));
  }, [queryString, retentionFile]);

  function setTab(next: AdminTab) {
    setTabState(next);
    const defaultTab: AdminTab = retentionFile ? 'governance' : 'catalog';
    onQueryChange?.(next === defaultTab ? '' : 'tab=' + next);
  }

  return <section className="stack systemAdminPage">
    <PageHeader
      title="Danh mục & Phong tỏa"
      subtitle="Tách riêng Danh mục khiếm khuyết (song ngữ đối chiếu) với Phong tỏa pháp lý và lưu giữ hồ sơ dự án."
    />
    <TabBar
      ariaLabel="Phân mục quản trị hệ thống"
      active={tab}
      onChange={setTab}
      items={[
        {id: 'catalog', label: 'Danh mục khiếm khuyết', icon: <BookOpenCheck size={16} aria-hidden="true"/>},
        {id: 'governance', label: 'Phong tỏa và lưu giữ', icon: <ShieldAlert size={16} aria-hidden="true"/>},
      ]}
    />
    {tab === 'catalog' ? (
      <div className="panel systemAdminPanel" role="tabpanel" aria-label="Danh mục khiếm khuyết">
        <DefectCatalogPanel/>
      </div>
    ) : (
      <div className="stack" role="tabpanel" aria-label="Phong tỏa và lưu giữ">
        {retentionFile ? <>
          <div className="panel systemAdminPanel">
            <RetentionPanel
              project={project}
              initialFile={retentionFile}
              autoFocusHeading={Boolean(preferRetentionFocus)}
              canAutoFocusHeading={canAutoFocusRetention}
              onHeadingFocused={onRetentionFocused}
              onFileRouteSync={onRetentionFileChange}
              focusSeq={focusSeq}
              hideDuplicateHolds
            />
          </div>
          <div className="panel systemAdminPanel">
            <LegalHoldPanel project={project} projectName={projectName} file={retentionFile}/>
          </div>
        </> : <>
          <div className="panel systemAdminPanel">
            <LegalHoldPanel project={project} projectName={projectName} file={retentionFile}/>
          </div>
          <div className="panel systemAdminPanel">
            <RetentionPanel project={project} initialFile={retentionFile} hideDuplicateHolds/>
          </div>
        </>}
      </div>
    )}
  </section>;
}
