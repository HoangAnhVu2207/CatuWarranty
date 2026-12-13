import {useMemo, useState, type FormEvent} from 'react';
import {
  KeyRound, Package, RefreshCw, ShieldBan, ShieldCheck, Smartphone, WifiOff,
} from 'lucide-react';
import {errorText, pages, request, writeJson} from '../core/http';
import {projectRoot} from '../core/schedule';
import {useResource} from '../core/resource';
import {usePreviewConfig} from '../core/preview';
import {EmptyState, ResourceState} from '../shared/ResourceState/ResourceState';
import {ShortId, StatusPill} from '../shared/RecordMeta/RecordMeta';
import {LockHint} from '../shared/LockHint/LockHint';
import {PageHeader} from '../shared/PageHeader/PageHeader';
import {KpiCard, KpiStrip} from '../shared/KpiCard/KpiCard';
import {TabBar} from '../shared/TabBar/TabBar';
import {formatDateTime, roleLabel, statusLabel} from '../core/labels';
import {useProjectAllTasks, useProjectFiles} from '../pm/shared/useProjectOptions';
import './OfflineCoordination.scss';

type OfflineDevice = {
  id: string;
  projectId: string;
  actorId: string;
  deviceId: string;
  revision: number;
  role: string;
  registeredAt: string;
  revokedAt?: string | null;
};

type OfflinePackage = {
  id: string;
  projectId: string;
  originalActorId: string;
  sourceDeviceRegistrationId: string;
  sourceBatchId: string;
};

type OfflineGrant = {
  id: string;
  projectId: string;
  packageId: string;
  issuedAt: string;
  expiresAt: string;
  revokedAt?: string | null;
};

type PackageDetail = {
  id?: string;
  packageId?: string;
  version?: string;
  items?: {
    originId: string;
    kind: string;
    corePayloadHash: string;
    envelopeHash: string;
    taskId: string;
    assignmentId: string;
    snapshotId: string;
    repairResourceId?: string | null;
  }[];
};

type GrantDetail = OfflineGrant & {version?: string; recipientDeviceRegistrationId?: string; reason?: string};

type OfflineTab = 'grants' | 'packages' | 'devices';

export default function OfflineCoordination({project}: {project: string}) {
  const {capabilities} = usePreviewConfig();
  const [tab, setTab] = useState<OfflineTab>('grants');
  const [refresh, setRefresh] = useState(0);
  const [notice, setNotice] = useState('');

  // Form state for issuing a new handover grant
  const [packageId, setPackageId] = useState('');
  const [recipientDeviceId, setRecipientDeviceId] = useState('');
  const [grantReason, setGrantReason] = useState('');
  const [busy, setBusy] = useState(false);

  // Revoke state
  const [revokeTarget, setRevokeTarget] = useState<string>('');
  const [revokeReason, setRevokeReason] = useState('');

  // Detail inspection state
  const [selectedPkg, setSelectedPkg] = useState<PackageDetail | null>(null);
  const [selectedPkgId, setSelectedPkgId] = useState('');

  // Prepare package form state
  const [prepDeviceId, setPrepDeviceId] = useState('');
  const [prepTaskIds, setPrepTaskIds] = useState('');
  const [prepReason, setPrepReason] = useState('');

  // Register offline artifact form state
  const [artPackageId, setArtPackageId] = useState('');
  const [artFileId, setArtFileId] = useState('');
  const [artKind, setArtKind] = useState('EVIDENCE_PHOTO');
  const [artChecksum, setArtChecksum] = useState('');

  const root = projectRoot(project) + '/offline';
  const grantsState = useResource(`offline-grants/${project}/${refresh}`, signal => pages<OfflineGrant>(root + '/grants', signal));
  const packagesState = useResource(`offline-packages/${project}/${refresh}`, signal => pages<OfflinePackage>(root + '/packages', signal));
  const devicesState = useResource(`offline-devices/${project}/${refresh}`, signal => pages<OfflineDevice>(root + '/devices', signal));

  const grants = grantsState.data ?? [];
  const packages = packagesState.data ?? [];
  const devices = devicesState.data ?? [];
  const activeDevices = devices.filter(d => !d.revokedAt);
  const {options: taskOptions, loading: tasksLoading} = useProjectAllTasks(project);
  const {options: fileOptions, loading: filesLoading} = useProjectFiles(project);
  const activeGrants = grants.filter(g => !g.revokedAt && new Date(g.expiresAt).getTime() > Date.now());

  async function inspectPackage(id: string) {
    setSelectedPkgId(id);
    setSelectedPkg(null);
    try {
      const detail = await request<PackageDetail>(`${root}/packages/${id}`);
      setSelectedPkg(detail);
    } catch (e) {
      setNotice(errorText(e));
    }
  }

  async function issueGrant(e: FormEvent) {
    e.preventDefault();
    if (!capabilities.manageOffline || busy) return;
    const pkg = packageId.trim();
    const dev = recipientDeviceId.trim();
    const reason = grantReason.trim();
    if (!pkg || !dev || !reason) {
      setNotice('Vui lòng chọn gói dữ liệu, thiết bị nhận và nhập lý do cấp quyền bàn giao.');
      return;
    }
    setBusy(true);
    setNotice('');
    try {
      const detail = await request<PackageDetail>(`${root}/packages/${pkg}`);
      const items = (detail.items ?? []).map(item => ({
        originId: item.originId,
        kind: item.kind,
        corePayloadHash: item.corePayloadHash,
        envelopeHash: item.envelopeHash,
        taskId: item.taskId,
        assignmentId: item.assignmentId,
        snapshotId: item.snapshotId,
        ...(item.repairResourceId ? {repairResourceId: item.repairResourceId} : {}),
      }));
      if (!items.length) {
        setNotice('Gói dữ liệu ngoại tuyến chưa có mục thao tác (items) hợp lệ để cấp quyền bàn giao.');
        return;
      }
      await writeJson(`${root}/grants`, 'POST', JSON.stringify({
        packageId: pkg,
        recipientDeviceRegistrationId: dev,
        items,
        reason,
      }), crypto.randomUUID());
      setNotice('Đã cấp quyền bàn giao ngoại tuyến thành công.');
      setGrantReason('');
      setRefresh(v => v + 1);
    } catch (err) {
      setNotice(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function revokeGrant(grantId: string) {
    if (!capabilities.manageOffline || busy) return;
    const reason = revokeReason.trim();
    if (!reason) {
      setNotice('Vui lòng nhập lý do thu hồi quyền bàn giao.');
      return;
    }
    setBusy(true);
    setNotice('');
    try {
      const detail = await request<GrantDetail>(`${root}/grants/${grantId}`);
      await writeJson(`${root}/grants/${grantId}/revoke`, 'POST', JSON.stringify({reason}), crypto.randomUUID(), detail.version);
      setNotice(`Đã thu hồi quyền bàn giao #${grantId.slice(0, 4)}.`);
      setRevokeTarget('');
      setRevokeReason('');
      setRefresh(v => v + 1);
    } catch (err) {
      setNotice(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function preparePackage(e: FormEvent) {
    e.preventDefault();
    if (!capabilities.manageOffline || busy) return;
    const deviceRegId = prepDeviceId.trim();
    const taskIds = prepTaskIds.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean);
    const reason = prepReason.trim();
    if (!deviceRegId || !taskIds.length) {
      setNotice('Vui lòng chọn thiết bị nhận gói và nhập ít nhất một mã nhiệm vụ.');
      return;
    }
    setBusy(true);
    setNotice('');
    try {
      await writeJson(
        `${root}/packages/prepare`,
        'POST',
        JSON.stringify({
          deviceRegistrationId: deviceRegId,
          taskIds,
          ...(reason ? {reason} : {}),
        }),
        crypto.randomUUID(),
      );
      setNotice('Đã gửi yêu cầu chuẩn bị gói dữ liệu ngoại tuyến thành công.');
      setPrepTaskIds('');
      setPrepReason('');
      setRefresh(v => v + 1);
    } catch (err) {
      setNotice(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function registerArtifact(e: FormEvent) {
    e.preventDefault();
    if (!capabilities.manageOffline || busy) return;
    const pkgId = artPackageId.trim();
    const fileId = artFileId.trim();
    const checksum = artChecksum.trim();
    if (!pkgId || !fileId) {
      setNotice('Vui lòng chọn gói dữ liệu và nhập mã tệp minh chứng ngoại tuyến.');
      return;
    }
    setBusy(true);
    setNotice('');
    try {
      await writeJson(
        `${root}/artifacts`,
        'POST',
        JSON.stringify({
          packageId: pkgId,
          fileId,
          kind: artKind,
          ...(checksum ? {checksumSha256: checksum} : {}),
        }),
        crypto.randomUUID(),
      );
      setNotice('Đã đăng ký tệp minh chứng ngoại tuyến thành công.');
      setArtFileId('');
      setArtChecksum('');
      setRefresh(v => v + 1);
    } catch (err) {
      setNotice(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  const revokedGrants = useMemo(() => grants.filter(g => Boolean(g.revokedAt)).length, [grants]);

  const steps = [
    {
      id: 'devices' as const,
      step: 'Bước 1',
      title: 'Đăng ký thiết bị',
      done: activeDevices.length > 0,
      statusText: devicesState.error
        ? 'Chưa tải được danh sách thiết bị'
        : activeDevices.length > 0
          ? `${activeDevices.length}/${devices.length} thiết bị đang hoạt động`
          : 'Thiếu thiết bị hoạt động',
      nextText: activeDevices.length > 0
        ? 'Tiếp theo: kiểm tra hoặc chuẩn bị gói ngoại tuyến'
        : 'Tiếp theo: đăng ký thiết bị hiện trường trước khi xuất gói',
    },
    {
      id: 'packages' as const,
      step: 'Bước 2',
      title: 'Xuất gói',
      done: packages.length > 0,
      statusText: packagesState.error
        ? 'Chưa tải được gói dữ liệu'
        : packages.length > 0
          ? `${packages.length} gói dữ liệu sẵn sàng`
          : 'Chưa có gói ngoại tuyến',
      nextText: packages.length > 0
        ? 'Tiếp theo: cấp quyền bàn giao gói cho thiết bị nhận'
        : 'Tiếp theo: chuẩn bị gói ngoại tuyến hoặc nhận gói từ hiện trường',
    },
    {
      id: 'grants' as const,
      step: 'Bước 3',
      title: 'Cấp quyền',
      done: activeGrants.length > 0,
      statusText: grantsState.error
        ? 'Chưa tải được quyền bàn giao'
        : activeGrants.length > 0
          ? `${activeGrants.length} quyền đang hiệu lực`
          : revokedGrants > 0
            ? `Đã thu hồi (${revokedGrants} quyền)`
            : 'Chưa cấp quyền bàn giao',
      nextText: activeGrants.length > 0
        ? 'Tiếp theo: theo dõi đồng bộ hoặc thu hồi quyền khi hoàn tất'
        : 'Tiếp theo: cấp quyền cho thiết bị nhận từ gói sẵn có',
    },
  ];

  return <section className="stack offlinePage">
    <PageHeader
      title="Điều phối ngoại tuyến"
      subtitle="Theo dõi tiến trình Đăng ký thiết bị → Xuất gói → Cấp quyền và tra cứu trạng thái đồng bộ khi hiện trường mất mạng."
      actions={<button type="button" className="secondary" onClick={() => setRefresh(v => v + 1)}>
        <RefreshCw size={15} aria-hidden="true"/>Tải lại
      </button>}
    />

    <ol className="offlineStepper" aria-label="Tiến trình điều phối ngoại tuyến">
      {steps.map(item => (
        <li key={item.id}>
          <button
            type="button"
            className={'offlineStepCard' + (tab === item.id ? ' isActive' : '') + (item.done ? ' isDone' : '')}
            aria-current={tab === item.id ? 'step' : undefined}
            onClick={() => setTab(item.id)}
          >
            <div className="offlineStepTop">
              <span className="offlineStepIndex">{item.step}</span>
              <StatusPill tone={item.done ? 'ok' : 'wait'}>{item.statusText}</StatusPill>
            </div>
            <strong>{item.title}</strong>
            <small>{item.nextText}</small>
          </button>
        </li>
      ))}
    </ol>

    <KpiStrip>
      <KpiCard label="Thiết bị hiện trường hoạt động" value={`${activeDevices.length} / ${devices.length}`}
        hint="Thiết bị di động đã đăng ký khóa" tone={activeDevices.length > 0 ? 'ok' : 'default'} icon={<Smartphone size={18}/>}/>
      <KpiCard label="Gói dữ liệu ngoại tuyến" value={packages.length}
        hint="Gói đã mã hóa & ký từ hiện trường" icon={<Package size={18}/>}/>
      <KpiCard label="Quyền bàn giao đang hiệu lực" value={`${activeGrants.length} / ${grants.length}`}
        hint={revokedGrants > 0 ? `${revokedGrants} quyền đã thu hồi` : 'Cấp phép đồng bộ giữa các thiết bị'} tone={activeGrants.length > 0 ? 'ok' : 'default'} icon={<KeyRound size={18}/>}/>
    </KpiStrip>

    {notice && <p className="offlineNotice" role="status">{notice}</p>}

    <TabBar
      ariaLabel="Phân mục điều phối ngoại tuyến"
      active={tab}
      onChange={setTab}
      items={[
        {id: 'devices', label: `Thiết bị ngoại tuyến (${devices.length})`, icon: <Smartphone size={15} aria-hidden="true"/>},
        {id: 'packages', label: `Gói dữ liệu (${packages.length})`, icon: <Package size={15} aria-hidden="true"/>},
        {id: 'grants', label: `Quyền bàn giao (${grants.length})`, icon: <KeyRound size={15} aria-hidden="true"/>},
      ]}
    />

    {tab === 'grants' && <div className="stack">
      <section className="panel stack offlineFormCard">
        <h2><ShieldCheck size={17} aria-hidden="true"/>Cấp quyền bàn giao ngoại tuyến mới</h2>
        {!capabilities.manageOffline ? <LockHint
          title="Cấp quyền bàn giao ngoại tuyến đang khóa"
          reason="Phiên hiện tại đang ở chế độ chỉ đọc."
          solution="Đăng nhập bằng tài khoản có quyền điều phối ngoại tuyến để cấp hoặc thu hồi quyền bàn giao."
        /> : packages.length === 0 || activeDevices.length === 0 ? <LockHint compact
          title="Chưa đủ dữ liệu để cấp quyền bàn giao"
          reason={packages.length === 0
            ? 'Dự án chưa có gói dữ liệu ngoại tuyến nào được xuất từ thiết bị nguồn.'
            : 'Dự án chưa có thiết bị ngoại tuyến đang hoạt động để làm thiết bị nhận.'}
          solution="PM hoặc Đội sửa chữa cần đăng ký thiết bị và xuất gói ngoại tuyến trên ứng dụng di động trước khi Giám sát viên cấp quyền bàn giao."
        /> : <form className="offlineGrantForm" onSubmit={issueGrant}>
          <label>
            <span>Gói dữ liệu ngoại tuyến</span>
            <select value={packageId} onChange={e => setPackageId(e.target.value)} required>
              <option value="">— Chọn gói dữ liệu —</option>
              {packages.map(p => <option key={p.id} value={p.id}>Gói #{p.id.slice(0, 8)} (Lô #{p.sourceBatchId.slice(0, 4)})</option>)}
            </select>
          </label>
          <label>
            <span>Thiết bị nhận bàn giao</span>
            <select value={recipientDeviceId} onChange={e => setRecipientDeviceId(e.target.value)} required>
              <option value="">— Chọn thiết bị đang hoạt động —</option>
              {activeDevices.map(d => <option key={d.id} value={d.id}>Thiết bị #{d.deviceId.slice(0, 8)} ({roleLabel(d.role)})</option>)}
            </select>
          </label>
          <label className="offlineReasonField">
            <span>Lý do cấp quyền bàn giao</span>
            <input value={grantReason} onChange={e => setGrantReason(e.target.value)} required
              placeholder="Ví dụ: Bàn giao ca sửa chữa khu vực mất sóng Km 0+400…"/>
          </label>
          <button type="submit" disabled={busy}>Cấp quyền bàn giao</button>
        </form>}
      </section>

      <section className="panel stack">
        <h2>Danh sách quyền bàn giao</h2>
        <ResourceState state={grantsState} loading="Đang tải danh sách quyền bàn giao ngoại tuyến…"/>
        {grantsState.data && !grants.length && <EmptyState title="Chưa có quyền bàn giao ngoại tuyến nào.">
          Khi Giám sát viên cấp quyền bàn giao gói dữ liệu giữa các thiết bị hiện trường, bản ghi sẽ hiển thị tại đây.
        </EmptyState>}
        {grants.length > 0 && <div className="offlineTableWrap">
          <table className="offlineTable">
            <thead>
              <tr>
                <th>Mã quyền</th>
                <th>Gói dữ liệu</th>
                <th>Ngày cấp</th>
                <th>Hết hạn</th>
                <th>Trạng thái</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {grants.map(g => {
                const revoked = Boolean(g.revokedAt);
                const expired = !revoked && new Date(g.expiresAt).getTime() <= Date.now();
                return <tr key={g.id}>
                  <td><ShortId value={g.id} label="mã quyền bàn giao" compact/></td>
                  <td><ShortId value={g.packageId} label="mã gói" compact/></td>
                  <td>{formatDateTime(g.issuedAt)}</td>
                  <td>{formatDateTime(g.expiresAt)}</td>
                  <td>
                    <StatusPill tone={revoked ? 'issue' : expired ? 'neutral' : 'ok'}>
                      {revoked ? 'Đã thu hồi' : expired ? 'Hết hạn' : 'Đang hiệu lực'}
                    </StatusPill>
                  </td>
                  <td>
                    {!revoked && !expired ? (
                      revokeTarget === g.id ? <div className="offlineRevokeInline">
                        <input value={revokeReason} onChange={e => setRevokeReason(e.target.value)}
                          placeholder="Lý do thu hồi…" aria-label="Lý do thu hồi quyền bàn giao"/>
                        <button type="button" disabled={busy} onClick={() => void revokeGrant(g.id)}>Xác nhận</button>
                        <button type="button" className="secondary" onClick={() => setRevokeTarget('')}>Hủy</button>
                      </div> : <button type="button" className="secondary" disabled={!capabilities.manageOffline}
                        onClick={() => { setRevokeTarget(g.id); setRevokeReason(''); }}>
                        <ShieldBan size={14} aria-hidden="true"/>Thu hồi
                      </button>
                    ) : <span className="offlineMuted">—</span>}
                  </td>
                </tr>;
              })}
            </tbody>
          </table>
        </div>}
      </section>
    </div>}

    {tab === 'packages' && <div className="stack">
      <section className="panel stack offlineFormCard">
        <h2><Package size={17} aria-hidden="true"/>Chuẩn bị gói dữ liệu ngoại tuyến</h2>
        {!capabilities.manageOffline ? <LockHint compact
          title="Chuẩn bị gói ngoại tuyến đang khóa"
          reason="Phiên hiện tại đang ở chế độ chỉ đọc."
          solution="Bật chế độ cho phép ghi để chuẩn bị gói ngoại tuyến hoặc đăng ký tệp minh chứng."
        /> : activeDevices.length === 0 ? <LockHint compact
          title="Chưa có thiết bị hiện trường đang hoạt động"
          reason="Cần ít nhất một thiết bị ngoại tuyến đã đăng ký khóa để chuẩn bị gói dữ liệu."
          solution="Thiết bị di động của PM hoặc Đội sửa chữa đăng ký khóa trên ứng dụng trước khi chuẩn bị gói."
        /> : <form className="offlineGrantForm" onSubmit={preparePackage}>
          <label>
            <span>Thiết bị nhận gói</span>
            <select value={prepDeviceId} onChange={e => setPrepDeviceId(e.target.value)} required>
              <option value="">— Chọn thiết bị đang hoạt động —</option>
              {activeDevices.map(d => <option key={d.id} value={d.id}>Thiết bị #{d.deviceId.slice(0, 8)} ({roleLabel(d.role)})</option>)}
            </select>
          </label>
          <label>
            <span>Nhiệm vụ trong gói</span>
            <select
              value={
                taskOptions.length > 0 && prepTaskIds === taskOptions.map(t => t.id).join(', ')
                  ? '__ALL__'
                  : (taskOptions.some(t => t.id === prepTaskIds.trim()) ? prepTaskIds.trim() : '')
              }
              onChange={e => {
                if (e.target.value === '__ALL__') {
                  setPrepTaskIds(taskOptions.map(t => t.id).join(', '));
                } else if (e.target.value) {
                  setPrepTaskIds(e.target.value);
                }
              }}
              disabled={tasksLoading}
            >
              <option value="">
                {tasksLoading
                  ? 'Đang tải danh sách nhiệm vụ…'
                  : taskOptions.length > 0
                    ? `— Chọn nhiệm vụ trong dự án (${taskOptions.length}) —`
                    : '— Chưa có nhiệm vụ nào trong dự án —'}
              </option>
              {taskOptions.length > 1 && (
                <option value="__ALL__">{`★ Chọn tất cả ${taskOptions.length} nhiệm vụ`}</option>
              )}
              {taskOptions.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
            </select>
          </label>
          <label className="offlineReasonField">
            <span>Ghi chú / Lý do (tùy chọn)</span>
            <input value={prepReason} onChange={e => setPrepReason(e.target.value)}
              placeholder="Ví dụ: Chuẩn bị gói khảo sát đoạn Km 12–18 mất sóng…"/>
          </label>
          <button type="submit" disabled={busy}>Chuẩn bị gói ngoại tuyến</button>
        </form>}
      </section>

      <section className="panel stack offlineFormCard">
        <h2>Đăng ký tệp minh chứng ngoại tuyến</h2>
        {!capabilities.manageOffline ? <LockHint compact
          title="Đăng ký tệp minh chứng ngoại tuyến đang khóa"
          reason="Phiên hiện tại đang ở chế độ chỉ đọc."
          solution="Bật chế độ cho phép ghi để đăng ký tệp minh chứng ngoại tuyến."
        /> : packages.length === 0 ? <LockHint compact
          title="Chưa có gói dữ liệu ngoại tuyến để gắn tệp"
          reason="Dự án chưa có gói dữ liệu ngoại tuyến nào."
          solution="Chuẩn bị hoặc chờ thiết bị hiện trường xuất gói ngoại tuyến trước khi đăng ký tệp minh chứng."
        /> : <form className="offlineGrantForm" onSubmit={registerArtifact}>
          <label>
            <span>Gói dữ liệu ngoại tuyến</span>
            <select value={artPackageId} onChange={e => setArtPackageId(e.target.value)} required>
              <option value="">— Chọn gói dữ liệu —</option>
              {packages.map(p => <option key={p.id} value={p.id}>Gói #{p.id.slice(0, 8)} (Lô #{p.sourceBatchId.slice(0, 4)})</option>)}
            </select>
          </label>
          <label>
            <span>Chọn tệp trong dự án</span>
            <select
              value={fileOptions.some(f => f.id === artFileId) ? artFileId : ''}
              onChange={e => setArtFileId(e.target.value)}
              disabled={filesLoading}
            >
              <option value="">
                {filesLoading
                  ? 'Đang tải danh sách tệp…'
                  : fileOptions.length > 0
                    ? `— Chọn tệp của dự án (${fileOptions.length} tệp) —`
                    : '— Chưa có tệp bàn giao / xuất nào —'}
              </option>
              {fileOptions.map(f => <option key={f.id} value={f.id}>{f.label}</option>)}
            </select>
          </label>
          <label>
            <span>Loại tệp</span>
            <select value={artKind} onChange={e => setArtKind(e.target.value)}>
              <option value="EVIDENCE_PHOTO">Ảnh minh chứng hiện trường</option>
              <option value="DOCUMENT">Tài liệu / Biên bản PDF</option>
              <option value="TELEMETRY">Dữ liệu hành trình / SRT</option>
            </select>
          </label>
          <label>
            <span>Mã băm SHA-256 (tùy chọn)</span>
            <input value={artChecksum} onChange={e => setArtChecksum(e.target.value)} placeholder="64 ký tự hex…"/>
          </label>
          <button type="submit" disabled={busy}>Đăng ký tệp minh chứng</button>
        </form>}
      </section>

      <section className="panel stack">
        <h2>Danh sách gói dữ liệu ngoại tuyến</h2>
        <ResourceState state={packagesState} loading="Đang tải danh sách gói ngoại tuyến…"/>
        {packagesState.data && !packages.length && <EmptyState title="Chưa có gói dữ liệu ngoại tuyến nào.">
          Các gói dữ liệu đồng bộ ngoại tuyến được xuất hoặc chuẩn bị trong dự án sẽ hiện tại đây.
        </EmptyState>}
        {packages.length > 0 && <div className="offlineTableWrap">
          <table className="offlineTable">
            <thead>
              <tr>
                <th>Mã gói</th>
                <th>Nhân sự gốc</th>
                <th>Thiết bị nguồn</th>
                <th>Lô nguồn</th>
                <th>Chi tiết</th>
              </tr>
            </thead>
            <tbody>
              {packages.map(p => <tr key={p.id}>
                <td><ShortId value={p.id} label="mã gói" compact/></td>
                <td><ShortId value={p.originalActorId} label="mã nhân sự" compact/></td>
                <td><ShortId value={p.sourceDeviceRegistrationId} label="mã thiết bị nguồn" compact/></td>
                <td><ShortId value={p.sourceBatchId} label="mã lô" compact/></td>
                <td>
                  <button type="button" className="secondary" onClick={() => void inspectPackage(p.id)}>
                    Kiểm tra gói
                  </button>
                </td>
              </tr>)}
            </tbody>
          </table>
        </div>}
        {selectedPkgId && <div className="offlineDetailBox">
          <h3>Chi tiết gói #{selectedPkgId.slice(0, 8)}</h3>
          {!selectedPkg ? <p>Đang đọc thông tin gói từ BE…</p> : <>
            <p>Số mục thao tác trong gói: <b>{selectedPkg.items?.length ?? 0}</b></p>
            {Boolean(selectedPkg.items?.length) && <ul>
              {selectedPkg.items!.map(it => <li key={it.originId}>
                <b>{it.kind}</b> · Nguồn <code>{it.originId.slice(0, 8)}</code> · Nhiệm vụ <code>{it.taskId.slice(0, 8)}</code>
              </li>)}
            </ul>}
          </>}
        </div>}
      </section>
    </div>}

    {tab === 'devices' && <section className="panel stack">
      <h2>Thiết bị hiện trường đã đăng ký ngoại tuyến</h2>
      <ResourceState state={devicesState} loading="Đang tải danh sách thiết bị ngoại tuyến…"/>
      {devicesState.data && !devices.length && <EmptyState title="Chưa có thiết bị ngoại tuyến nào đăng ký trong dự án.">
        <WifiOff size={16} aria-hidden="true"/> PM và Đội sửa chữa đăng ký thiết bị trên ứng dụng di động khi chuẩn bị làm việc ngoại tuyến.
      </EmptyState>}
      {devices.length > 0 && <div className="offlineTableWrap">
        <table className="offlineTable">
          <thead>
            <tr>
              <th>Mã đăng ký</th>
              <th>Mã thiết bị</th>
              <th>Vai trò</th>
              <th>Nhân sự</th>
              <th>Phiên bản khóa</th>
              <th>Ngày đăng ký</th>
              <th>Trạng thái</th>
            </tr>
          </thead>
          <tbody>
            {devices.map(d => <tr key={d.id}>
              <td><ShortId value={d.id} label="mã đăng ký" compact/></td>
              <td><ShortId value={d.deviceId} label="mã thiết bị" compact/></td>
              <td>{roleLabel(d.role)}</td>
              <td><ShortId value={d.actorId} label="mã nhân sự" compact/></td>
              <td>v{d.revision}</td>
              <td>{formatDateTime(d.registeredAt)}</td>
              <td>
                <StatusPill tone={d.revokedAt ? 'issue' : 'ok'}>
                  {d.revokedAt ? `Đã thu hồi (${formatDateTime(d.revokedAt)})` : 'Đang hoạt động'}
                </StatusPill>
              </td>
            </tr>)}
          </tbody>
        </table>
      </div>}
    </section>}
  </section>;
}
