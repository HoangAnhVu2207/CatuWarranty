import {useMemo, useState, type FormEvent} from 'react';
import {KeyRound, Package, RefreshCw, Search, ShieldBan, Smartphone, Wrench, X} from 'lucide-react';
import {formatDateTime, roleLabel, statusLabel} from '../../core/labels';
import {usePreviewConfig} from '../../core/preview';
import {useResource} from '../../core/resource';
import {useCheckedCommand} from '../../core/useCheckedCommand';
import {DataTable} from '../../shared/DataTable/DataTable';
import {KpiCard, KpiStrip} from '../../shared/KpiCard/KpiCard';
import {LockHint} from '../../shared/LockHint/LockHint';
import {PageHeader} from '../../shared/PageHeader/PageHeader';
import {ReadOnlyBanner, ShortId, StatusPill} from '../../shared/RecordMeta/RecordMeta';
import {EmptyState, ResourceState} from '../../shared/ResourceState/ResourceState';
import {TabBar, type TabItem} from '../../shared/TabBar/TabBar';
import {
  getOfflineBatchDetail,
  getOfflineGrantDetail,
  getOfflineOriginDetail,
  getOfflinePackageDetail,
  getOfflineSnapshotDetail,
  importOfflinePackage,
  listOfflineDevices,
  listOfflineGrants,
  listOfflinePackages,
  reconcileOfflineStart,
  registerOfflineArtifact,
  registerOfflineDevice,
  revokeOfflineDevice,
  syncOfflineBatch,
  type OfflineBatchResult,
  type OfflineItemResult,
  type OfflineSnapshotDetail,
} from './PmOffline.api';
import type {OfflineDevice, OfflineGrant, OfflinePackage, PmOfflineTab} from './PmOffline.types';
import './PmOfflinePage.scss';

type PmOfflinePageTab = PmOfflineTab | 'operations';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const TABS: TabItem<PmOfflinePageTab>[] = [
  {id: 'devices', label: 'Thiết bị ngoại tuyến', icon: <Smartphone size={15} aria-hidden="true"/>},
  {id: 'packages', label: 'Gói dữ liệu', icon: <Package size={15} aria-hidden="true"/>},
  {id: 'grants', label: 'Quyền bàn giao', icon: <KeyRound size={15} aria-hidden="true"/>},
  {id: 'operations', label: 'Thao tác ngoại tuyến PM', icon: <Wrench size={15} aria-hidden="true"/>},
];

const PACKAGE_ITEM_KINDS: Record<string, string> = {
  FIELD_START: 'Bắt đầu hiện trường',
  FIELD_SUBMISSION: 'Lượt nộp hiện trường',
  REPAIR_START: 'Bắt đầu thi công sửa chữa',
  REPAIR_FINISH: 'Hoàn tất thi công sửa chữa',
  REPAIR_ATTEMPT: 'Lượt nộp sửa chữa',
  OBSERVATION: 'Ghi nhận lỗi phát sinh',
};

const OFFLINE_ITEM_STATES: Record<string, string> = {
  ACCEPTED: 'Đã chấp nhận',
  APPLIED: 'Đã áp dụng',
  REPLAYED: 'Đã ghi nhận trước đó',
  CONFLICT: 'Xung đột dữ liệu',
  REJECTED: 'Bị từ chối',
  PENDING: 'Đang chờ xử lý',
  QUEUED: 'Đang xếp hàng',
  DUPLICATE: 'Bản ghi trùng lặp',
};

function offlineItemStateLabel(state?: string | null): string {
  if (!state) return 'Chưa xác định';
  return OFFLINE_ITEM_STATES[state.toUpperCase()] ?? statusLabel(state);
}

function parseOfflineTab(query: string): PmOfflinePageTab {
  const raw = new URLSearchParams(query.replace(/^\?/, '')).get('tab');
  if (raw === 'packages' || raw === 'grants' || raw === 'operations') return raw;
  return 'devices';
}

function grantStatus(grant: OfflineGrant): {label: string; tone: 'ok' | 'wait' | 'neutral'} {
  if (grant.revokedAt) return {label: 'Đã thu hồi', tone: 'neutral'};
  if (Date.parse(grant.expiresAt) <= Date.now()) return {label: 'Hết hiệu lực', tone: 'neutral'};
  return {label: 'Đang hiệu lực', tone: 'ok'};
}

function parseJsonObject(raw: string, label: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw Error(`Nội dung ${label} không phải JSON hợp lệ.`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw Error(`Nội dung ${label} phải là đối tượng JSON hợp lệ.`);
  }
  return parsed as Record<string, unknown>;
}

function parseJsonArray(raw: string, label: string): Record<string, unknown>[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw Error(`Nội dung ${label} không phải JSON hợp lệ.`);
  }
  if (!Array.isArray(parsed)) {
    throw Error(`Nội dung ${label} phải là danh sách JSON hợp lệ.`);
  }
  return parsed as Record<string, unknown>[];
}

function PackageInspector({projectId, packageId, onClose}: {projectId: string; packageId: string; onClose: () => void}) {
  const detail = useResource(`pm-offline-pkg/${projectId}/${packageId}`, signal =>
    getOfflinePackageDetail(projectId, packageId, signal));
  return <section className="card pmOfflineDetail" aria-label="Chi tiết gói dữ liệu ngoại tuyến">
    <header className="pmOfflineDetailHead">
      <div>
        <h2>Chi tiết gói dữ liệu</h2>
        <ShortId value={packageId} label="mã gói ngoại tuyến" disambiguate/>
      </div>
      <button type="button" className="secondary" onClick={onClose}>
        <X size={15} aria-hidden="true"/> Đóng chi tiết
      </button>
    </header>
    <ResourceState state={detail} loading="Đang tải chi tiết gói dữ liệu…"/>
    {detail.data && (
      detail.data.items.length === 0 ? (
        <EmptyState title="Gói dữ liệu chưa có mục thao tác nào."/>
      ) : (
        <DataTable
          rows={detail.data.items}
          rowKey={row => row.originId}
          ariaLabel="Danh sách mục trong gói dữ liệu"
          columns={[
            {key: 'kind', header: 'Loại thao tác', mobilePrimary: true, render: row => PACKAGE_ITEM_KINDS[row.kind.toUpperCase()] ?? 'Thao tác hiện trường'},
            {key: 'origin', header: 'Mã nguồn', render: row => <ShortId value={row.originId} label="mã nguồn" compact/>},
            {key: 'task', header: 'Nhiệm vụ', render: row => <ShortId value={row.taskId} label="mã nhiệm vụ" compact/>},
            {key: 'snapshot', header: 'Bản chụp', render: row => <ShortId value={row.snapshotId} label="mã bản chụp" compact/>},
          ]}
        />
      )
    )}
  </section>;
}

function GrantInspector({projectId, grantId, onClose}: {projectId: string; grantId: string; onClose: () => void}) {
  const detail = useResource(`pm-offline-grant/${projectId}/${grantId}`, signal =>
    getOfflineGrantDetail(projectId, grantId, signal));
  const status = detail.data ? grantStatus(detail.data) : null;
  return <section className="card pmOfflineDetail" aria-label="Chi tiết quyền bàn giao ngoại tuyến">
    <header className="pmOfflineDetailHead">
      <div>
        <h2>Chi tiết quyền bàn giao</h2>
        <ShortId value={grantId} label="mã quyền bàn giao" disambiguate/>
      </div>
      <button type="button" className="secondary" onClick={onClose}>
        <X size={15} aria-hidden="true"/> Đóng chi tiết
      </button>
    </header>
    <ResourceState state={detail} loading="Đang tải chi tiết quyền bàn giao…"/>
    {detail.data && status && (
      <dl className="pmOfflineFacts">
        <div><dt>Trạng thái</dt><dd><StatusPill tone={status.tone}>{status.label}</StatusPill></dd></div>
        <div><dt>Gói dữ liệu</dt><dd><ShortId value={detail.data.packageId} label="mã gói" compact/></dd></div>
        <div><dt>Thời điểm cấp</dt><dd className="pmOfflineMono">{formatDateTime(detail.data.issuedAt)}</dd></div>
        <div><dt>Thời điểm hết hạn</dt><dd className="pmOfflineMono">{formatDateTime(detail.data.expiresAt)}</dd></div>
        {detail.data.revokedAt && (
          <div><dt>Thời điểm thu hồi</dt><dd className="pmOfflineMono">{formatDateTime(detail.data.revokedAt)}</dd></div>
        )}
        {detail.data.recipientDeviceRegistrationId && (
          <div><dt>Thiết bị nhận</dt><dd><ShortId value={detail.data.recipientDeviceRegistrationId} label="mã thiết bị nhận" compact/></dd></div>
        )}
        {detail.data.reason && (
          <div><dt>Lý do</dt><dd>{detail.data.reason}</dd></div>
        )}
      </dl>
    )}
  </section>;
}

const formGridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 220px), 1fr))',
  gap: 12,
  border: 0,
  margin: 0,
  padding: 0,
} as const;

const fieldStyle = {
  display: 'grid',
  gap: 4,
  minWidth: 0,
} as const;

function PmOfflineOperationsPanel({
  projectId,
  devices,
  packages,
  grants,
  onMutated,
}: {
  projectId: string;
  devices: OfflineDevice[];
  packages: OfflinePackage[];
  grants: OfflineGrant[];
  onMutated: () => void;
}) {
  const {capabilities} = usePreviewConfig();
  const canWrite = capabilities.manageOffline === true;
  const activeDevices = useMemo(() => devices.filter(d => !d.revokedAt), [devices]);

  const [notice, setNotice] = useState('');

  // Device registration
  const [devId, setDevId] = useState('');
  const [encKey, setEncKey] = useState('');
  const [signKey, setSignKey] = useState('');
  const [devValidation, setDevValidation] = useState('');

  // Device revoke
  const [revokeRegId, setRevokeRegId] = useState('');
  const [revokeReason, setRevokeReason] = useState('');
  const [revokeValidation, setRevokeValidation] = useState('');

  // Artifact registration
  const [artChunkIndex, setArtChunkIndex] = useState('0');
  const [artSignature, setArtSignature] = useState('');
  const [artManifestJson, setArtManifestJson] = useState('');
  const [artEnvelopeJson, setArtEnvelopeJson] = useState('');
  const [artValidation, setArtValidation] = useState('');

  // Sync batch
  const [syncBatchId, setSyncBatchId] = useState('');
  const [syncDeviceRegId, setSyncDeviceRegId] = useState('');
  const [syncSignature, setSyncSignature] = useState('');
  const [syncOpsJson, setSyncOpsJson] = useState('[]');
  const [syncValidation, setSyncValidation] = useState('');

  // Import package
  const [impBatchId, setImpBatchId] = useState('');
  const [impPackageId, setImpPackageId] = useState('');
  const [impGrantId, setImpGrantId] = useState('');
  const [impDeviceRegId, setImpDeviceRegId] = useState('');
  const [impSrcSig, setImpSrcSig] = useState('');
  const [impRecSig, setImpRecSig] = useState('');
  const [impOpsJson, setImpOpsJson] = useState('[]');
  const [impValidation, setImpValidation] = useState('');

  // Reconcile start
  const [recBatchId, setRecBatchId] = useState('');
  const [recOriginId, setRecOriginId] = useState('');
  const [recValidation, setRecValidation] = useState('');

  // On-demand detail lookups (snapshot, batch, origin)
  const [snapshotInput, setSnapshotInput] = useState('');
  const [activeSnapshotId, setActiveSnapshotId] = useState<string | null>(null);
  const [snapshotErr, setSnapshotErr] = useState('');

  const [batchInput, setBatchInput] = useState('');
  const [activeBatchId, setActiveBatchId] = useState<string | null>(null);
  const [batchErr, setBatchErr] = useState('');

  const [originInput, setOriginInput] = useState('');
  const [activeOriginId, setActiveOriginId] = useState<string | null>(null);
  const [originErr, setOriginErr] = useState('');

  const snapshotState = useResource<OfflineSnapshotDetail | null>(
    activeSnapshotId ? `pm-offline-snap/${projectId}/${activeSnapshotId}` : '',
    signal => activeSnapshotId ? getOfflineSnapshotDetail(projectId, activeSnapshotId, signal) : Promise.resolve(null),
  );
  const batchState = useResource<OfflineBatchResult | null>(
    activeBatchId ? `pm-offline-batch/${projectId}/${activeBatchId}` : '',
    signal => activeBatchId ? getOfflineBatchDetail(projectId, activeBatchId, signal) : Promise.resolve(null),
  );
  const originState = useResource<OfflineItemResult | null>(
    activeOriginId ? `pm-offline-origin/${projectId}/${activeOriginId}` : '',
    signal => activeOriginId ? getOfflineOriginDetail(projectId, activeOriginId, signal) : Promise.resolve(null),
  );

  const registerDevCmd = useCheckedCommand(
    (input: {deviceId: string; encryptionPublicKey: string; signingPublicKey: string}, key) =>
      registerOfflineDevice(projectId, input, key),
    async receipt => receipt,
    () => {
      setDevId('');
      setEncKey('');
      setSignKey('');
      setDevValidation('');
      setNotice('Đã đăng ký thiết bị ngoại tuyến thành công.');
      onMutated();
    },
  );

  const revokeDevCmd = useCheckedCommand(
    (input: {registrationId: string; reason: string}, key) =>
      revokeOfflineDevice(projectId, input.registrationId, {reason: input.reason}, key),
    async receipt => receipt,
    () => {
      setRevokeRegId('');
      setRevokeReason('');
      setRevokeValidation('');
      setNotice('Đã thu hồi thiết bị ngoại tuyến thành công.');
      onMutated();
    },
  );

  const registerArtCmd = useCheckedCommand(
    (input: {manifest: Record<string, unknown>; manifestSignature: string; chunkIndex: number; envelope: Record<string, unknown>}, key) =>
      registerOfflineArtifact(projectId, input, key),
    async receipt => receipt,
    () => {
      setArtSignature('');
      setArtManifestJson('');
      setArtEnvelopeJson('');
      setArtValidation('');
      setNotice('Đã đăng ký tệp minh chứng ngoại tuyến thành công.');
      onMutated();
    },
  );

  const syncCmd = useCheckedCommand(
    (input: {batchId: string; sourceDeviceRegistrationId: string; operations: Record<string, unknown>[]; signature: string}, key) =>
      syncOfflineBatch(projectId, input, key),
    async receipt => receipt,
    receipt => {
      setSyncBatchId('');
      setSyncSignature('');
      setSyncValidation('');
      setActiveBatchId(receipt.batchId);
      setBatchInput(receipt.batchId);
      setNotice(`Đã gửi đồng bộ lô ngoại tuyến (${receipt.items.length} mục thao tác).`);
      onMutated();
    },
  );

  const importCmd = useCheckedCommand(
    (input: {
      batchId: string;
      packageId: string;
      grantId: string;
      recipientDeviceRegistrationId: string;
      operations: Record<string, unknown>[];
      sourceSignature: string;
      recipientSignature: string;
    }, key) => importOfflinePackage(projectId, input, key),
    async receipt => receipt,
    receipt => {
      setImpBatchId('');
      setImpSrcSig('');
      setImpRecSig('');
      setImpValidation('');
      setActiveBatchId(receipt.batchId);
      setBatchInput(receipt.batchId);
      setNotice(`Đã nhập gói bàn giao ngoại tuyến (${receipt.items.length} mục thao tác).`);
      onMutated();
    },
  );

  const reconcileCmd = useCheckedCommand(
    (input: {batchId: string; originId: string}, key) => reconcileOfflineStart(projectId, input, key),
    async receipt => receipt,
    receipt => {
      setRecBatchId('');
      setRecOriginId('');
      setRecValidation('');
      setActiveBatchId(receipt.batchId);
      setBatchInput(receipt.batchId);
      setNotice(`Đã đối soát điểm bắt đầu ngoại tuyến (${receipt.items.length} mục).`);
      onMutated();
    },
  );

  function submitRegisterDevice(e: FormEvent) {
    e.preventDefault();
    if (!canWrite) return;
    if (!UUID_RE.test(devId.trim())) {
      setDevValidation('Vui lòng nhập đúng định dạng mã thiết bị.');
      return;
    }
    if (!encKey.trim() || !signKey.trim()) {
      setDevValidation('Vui lòng nhập đầy đủ khóa mã hóa và khóa ký công khai.');
      return;
    }
    setDevValidation('');
    setNotice('');
    void registerDevCmd.execute({
      deviceId: devId.trim().toLowerCase(),
      encryptionPublicKey: encKey.trim(),
      signingPublicKey: signKey.trim(),
    });
  }

  function submitRevokeDevice(e: FormEvent) {
    e.preventDefault();
    if (!canWrite) return;
    if (!UUID_RE.test(revokeRegId.trim())) {
      setRevokeValidation('Vui lòng chọn thiết bị hợp lệ để thu hồi.');
      return;
    }
    if (!revokeReason.trim()) {
      setRevokeValidation('Vui lòng nhập lý do thu hồi thiết bị.');
      return;
    }
    setRevokeValidation('');
    setNotice('');
    void revokeDevCmd.execute({
      registrationId: revokeRegId.trim().toLowerCase(),
      reason: revokeReason.trim(),
    });
  }

  function submitRegisterArtifact(e: FormEvent) {
    e.preventDefault();
    if (!canWrite) return;
    const chunkIndex = Number(artChunkIndex);
    if (!Number.isInteger(chunkIndex) || chunkIndex < 0) {
      setArtValidation('Chỉ số phân mảnh phải là số nguyên không âm.');
      return;
    }
    if (!artSignature.trim()) {
      setArtValidation('Vui lòng nhập chữ ký danh mục tệp ngoại tuyến.');
      return;
    }
    try {
      const manifest = parseJsonObject(artManifestJson, 'danh mục tệp');
      const envelope = parseJsonObject(artEnvelopeJson, 'phong bì mã hóa');
      setArtValidation('');
      setNotice('');
      void registerArtCmd.execute({
        manifest,
        manifestSignature: artSignature.trim(),
        chunkIndex,
        envelope,
      });
    } catch (err) {
      setArtValidation(err instanceof Error ? err.message : 'Dữ liệu tệp ngoại tuyến chưa hợp lệ.');
    }
  }

  function submitSyncBatch(e: FormEvent) {
    e.preventDefault();
    if (!canWrite) return;
    if (!UUID_RE.test(syncBatchId.trim()) || !UUID_RE.test(syncDeviceRegId.trim())) {
      setSyncValidation('Vui lòng nhập đúng định dạng mã lô đồng bộ và thiết bị nguồn.');
      return;
    }
    if (!syncSignature.trim()) {
      setSyncValidation('Vui lòng nhập chữ ký lô đồng bộ.');
      return;
    }
    try {
      const operations = parseJsonArray(syncOpsJson, 'danh sách thao tác');
      setSyncValidation('');
      setNotice('');
      void syncCmd.execute({
        batchId: syncBatchId.trim().toLowerCase(),
        sourceDeviceRegistrationId: syncDeviceRegId.trim().toLowerCase(),
        operations,
        signature: syncSignature.trim(),
      });
    } catch (err) {
      setSyncValidation(err instanceof Error ? err.message : 'Danh sách thao tác chưa hợp lệ.');
    }
  }

  function submitImportPackage(e: FormEvent) {
    e.preventDefault();
    if (!canWrite) return;
    for (const [val, label] of [
      [impBatchId, 'mã lô nhập'],
      [impPackageId, 'mã gói dữ liệu'],
      [impGrantId, 'mã quyền bàn giao'],
      [impDeviceRegId, 'mã thiết bị nhận'],
    ] as const) {
      if (!UUID_RE.test(val.trim())) {
        setImpValidation(`Vui lòng nhập đúng định dạng ${label}.`);
        return;
      }
    }
    if (!impSrcSig.trim() || !impRecSig.trim()) {
      setImpValidation('Vui lòng nhập đầy đủ chữ ký thiết bị nguồn và thiết bị nhận.');
      return;
    }
    try {
      const operations = parseJsonArray(impOpsJson, 'danh sách thao tác nhập');
      setImpValidation('');
      setNotice('');
      void importCmd.execute({
        batchId: impBatchId.trim().toLowerCase(),
        packageId: impPackageId.trim().toLowerCase(),
        grantId: impGrantId.trim().toLowerCase(),
        recipientDeviceRegistrationId: impDeviceRegId.trim().toLowerCase(),
        operations,
        sourceSignature: impSrcSig.trim(),
        recipientSignature: impRecSig.trim(),
      });
    } catch (err) {
      setImpValidation(err instanceof Error ? err.message : 'Danh sách thao tác chưa hợp lệ.');
    }
  }

  function submitReconcile(e: FormEvent) {
    e.preventDefault();
    if (!canWrite) return;
    if (!UUID_RE.test(recBatchId.trim()) || !UUID_RE.test(recOriginId.trim())) {
      setRecValidation('Vui lòng nhập đúng định dạng mã lô đồng bộ và mã nguồn thao tác.');
      return;
    }
    setRecValidation('');
    setNotice('');
    void reconcileCmd.execute({
      batchId: recBatchId.trim().toLowerCase(),
      originId: recOriginId.trim().toLowerCase(),
    });
  }

  return (
    <div className="stack">
      {notice && <p role="status">{notice}</p>}

      <section className="card pmOfflineCard" aria-label="Thao tác ngoại tuyến của Quản lý dự án">
        <h2><Wrench size={17} aria-hidden="true"/> Thao tác ngoại tuyến được cấp quyền cho PM</h2>

        {!canWrite ? (
          <LockHint
            compact
            title="Thao tác ghi ngoại tuyến đang khóa"
            reason="Phiên hiện tại đang ở chế độ chỉ đọc nên không thể đăng ký hoặc thu hồi thiết bị, đồng bộ, nhập gói hay đối soát ngoại tuyến."
            solution="Dùng tài khoản Quản lý dự án ở môi trường cho phép ghi để thực hiện các thao tác ngoại tuyến."
          />
        ) : (
          <div className="stack">
            <details className="panel" open>
              <summary style={{cursor: 'pointer', fontWeight: 650}}>Đăng ký thiết bị ngoại tuyến</summary>
              <form className="stack" style={{marginTop: 12}} onSubmit={submitRegisterDevice} noValidate>
                <fieldset style={formGridStyle} disabled={registerDevCmd.status.busy}>
                  <label style={fieldStyle}>
                    <span>Mã thiết bị</span>
                    <input value={devId} onChange={e => setDevId(e.target.value)} required placeholder="Nhập mã thiết bị…"/>
                  </label>
                  <label style={fieldStyle}>
                    <span>Khóa công khai mã hóa</span>
                    <input value={encKey} onChange={e => setEncKey(e.target.value)} required placeholder="Chuỗi khóa mã hóa…"/>
                  </label>
                  <label style={fieldStyle}>
                    <span>Khóa công khai chữ ký</span>
                    <input value={signKey} onChange={e => setSignKey(e.target.value)} required placeholder="Chuỗi khóa chữ ký…"/>
                  </label>
                </fieldset>
                {(devValidation || registerDevCmd.status.error) && (
                  <p role="alert">{devValidation || registerDevCmd.status.error}</p>
                )}
                <div className="recordActions">
                  <button type="submit" className="primary" disabled={registerDevCmd.status.busy}>
                    {registerDevCmd.status.busy ? 'Đang đăng ký…' : 'Đăng ký thiết bị'}
                  </button>
                </div>
              </form>
            </details>

            <details className="panel">
              <summary style={{cursor: 'pointer', fontWeight: 650}}>
                <ShieldBan size={14} aria-hidden="true"/> Thu hồi thiết bị ngoại tuyến
              </summary>
              <form className="stack" style={{marginTop: 12}} onSubmit={submitRevokeDevice} noValidate>
                <fieldset style={formGridStyle} disabled={revokeDevCmd.status.busy}>
                  <label style={fieldStyle}>
                    <span>Thiết bị cần thu hồi</span>
                    <select value={revokeRegId} onChange={e => setRevokeRegId(e.target.value)} required>
                      <option value="">— Chọn thiết bị đang hoạt động —</option>
                      {activeDevices.map(d => (
                        <option key={d.id} value={d.id}>
                          Thiết bị #{d.deviceId.slice(0, 4)}…{d.deviceId.slice(-4)} ({roleLabel(d.role)})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label style={fieldStyle}>
                    <span>Lý do thu hồi thiết bị</span>
                    <input value={revokeReason} onChange={e => setRevokeReason(e.target.value)} required placeholder="Ví dụ: Đổi thiết bị hiện trường…"/>
                  </label>
                </fieldset>
                {(revokeValidation || revokeDevCmd.status.error) && (
                  <p role="alert">{revokeValidation || revokeDevCmd.status.error}</p>
                )}
                <div className="recordActions">
                  <button type="submit" className="primary" disabled={revokeDevCmd.status.busy}>
                    {revokeDevCmd.status.busy ? 'Đang thu hồi…' : 'Thu hồi thiết bị'}
                  </button>
                </div>
              </form>
            </details>

            <details className="panel">
              <summary style={{cursor: 'pointer', fontWeight: 650}}>Đăng ký tệp ngoại tuyến</summary>
              <form className="stack" style={{marginTop: 12}} onSubmit={submitRegisterArtifact} noValidate>
                <fieldset style={formGridStyle} disabled={registerArtCmd.status.busy}>
                  <label style={fieldStyle}>
                    <span>Chỉ số phân mảnh</span>
                    <input type="number" min={0} value={artChunkIndex} onChange={e => setArtChunkIndex(e.target.value)} required/>
                  </label>
                  <label style={fieldStyle}>
                    <span>Chữ ký danh mục tệp</span>
                    <input value={artSignature} onChange={e => setArtSignature(e.target.value)} required/>
                  </label>
                  <label style={{...fieldStyle, gridColumn: '1 / -1'}}>
                    <span>Danh mục tệp ngoại tuyến (JSON)</span>
                    <textarea rows={2} value={artManifestJson} onChange={e => setArtManifestJson(e.target.value)} required placeholder='{"version": 1, ...}'/>
                  </label>
                  <label style={{...fieldStyle, gridColumn: '1 / -1'}}>
                    <span>Phong bì mã hóa (JSON)</span>
                    <textarea rows={2} value={artEnvelopeJson} onChange={e => setArtEnvelopeJson(e.target.value)} required placeholder='{"header": {...}, ...}'/>
                  </label>
                </fieldset>
                {(artValidation || registerArtCmd.status.error) && (
                  <p role="alert">{artValidation || registerArtCmd.status.error}</p>
                )}
                <div className="recordActions">
                  <button type="submit" className="primary" disabled={registerArtCmd.status.busy}>
                    {registerArtCmd.status.busy ? 'Đang đăng ký…' : 'Đăng ký tệp ngoại tuyến'}
                  </button>
                </div>
              </form>
            </details>

            <details className="panel">
              <summary style={{cursor: 'pointer', fontWeight: 650}}>Đồng bộ lô thao tác ngoại tuyến</summary>
              <form className="stack" style={{marginTop: 12}} onSubmit={submitSyncBatch} noValidate>
                <fieldset style={formGridStyle} disabled={syncCmd.status.busy}>
                  <label style={fieldStyle}>
                    <span>Mã lô đồng bộ</span>
                    <input value={syncBatchId} onChange={e => setSyncBatchId(e.target.value)} required/>
                  </label>
                  <label style={fieldStyle}>
                    <span>Thiết bị nguồn</span>
                    <select value={syncDeviceRegId} onChange={e => setSyncDeviceRegId(e.target.value)} required>
                      <option value="">— Chọn thiết bị —</option>
                      {activeDevices.map(d => (
                        <option key={d.id} value={d.id}>
                          Thiết bị #{d.deviceId.slice(0, 4)}…{d.deviceId.slice(-4)} ({roleLabel(d.role)})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label style={fieldStyle}>
                    <span>Chữ ký lô đồng bộ</span>
                    <input value={syncSignature} onChange={e => setSyncSignature(e.target.value)} required/>
                  </label>
                  <label style={{...fieldStyle, gridColumn: '1 / -1'}}>
                    <span>Danh sách thao tác (JSON)</span>
                    <textarea rows={2} value={syncOpsJson} onChange={e => setSyncOpsJson(e.target.value)} required/>
                  </label>
                </fieldset>
                {(syncValidation || syncCmd.status.error) && (
                  <p role="alert">{syncValidation || syncCmd.status.error}</p>
                )}
                <div className="recordActions">
                  <button type="submit" className="primary" disabled={syncCmd.status.busy}>
                    {syncCmd.status.busy ? 'Đang đồng bộ…' : 'Gửi đồng bộ lô'}
                  </button>
                </div>
              </form>
            </details>

            <details className="panel">
              <summary style={{cursor: 'pointer', fontWeight: 650}}>Nhập gói bàn giao ngoại tuyến</summary>
              <form className="stack" style={{marginTop: 12}} onSubmit={submitImportPackage} noValidate>
                <fieldset style={formGridStyle} disabled={importCmd.status.busy}>
                  <label style={fieldStyle}>
                    <span>Mã lô nhập</span>
                    <input value={impBatchId} onChange={e => setImpBatchId(e.target.value)} required/>
                  </label>
                  <label style={fieldStyle}>
                    <span>Gói dữ liệu</span>
                    <select value={impPackageId} onChange={e => setImpPackageId(e.target.value)} required>
                      <option value="">— Chọn gói dữ liệu —</option>
                      {packages.map(p => (
                        <option key={p.id} value={p.id}>Gói #{p.id.slice(0, 4)}…{p.id.slice(-4)}</option>
                      ))}
                    </select>
                  </label>
                  <label style={fieldStyle}>
                    <span>Quyền bàn giao</span>
                    <select value={impGrantId} onChange={e => setImpGrantId(e.target.value)} required>
                      <option value="">— Chọn quyền bàn giao —</option>
                      {grants.map(g => (
                        <option key={g.id} value={g.id}>Quyền #{g.id.slice(0, 4)}…{g.id.slice(-4)}</option>
                      ))}
                    </select>
                  </label>
                  <label style={fieldStyle}>
                    <span>Thiết bị nhận</span>
                    <select value={impDeviceRegId} onChange={e => setImpDeviceRegId(e.target.value)} required>
                      <option value="">— Chọn thiết bị nhận —</option>
                      {activeDevices.map(d => (
                        <option key={d.id} value={d.id}>
                          Thiết bị #{d.deviceId.slice(0, 4)}…{d.deviceId.slice(-4)} ({roleLabel(d.role)})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label style={fieldStyle}>
                    <span>Chữ ký thiết bị nguồn</span>
                    <input value={impSrcSig} onChange={e => setImpSrcSig(e.target.value)} required/>
                  </label>
                  <label style={fieldStyle}>
                    <span>Chữ ký thiết bị nhận</span>
                    <input value={impRecSig} onChange={e => setImpRecSig(e.target.value)} required/>
                  </label>
                  <label style={{...fieldStyle, gridColumn: '1 / -1'}}>
                    <span>Danh sách thao tác nhập (JSON)</span>
                    <textarea rows={2} value={impOpsJson} onChange={e => setImpOpsJson(e.target.value)} required/>
                  </label>
                </fieldset>
                {(impValidation || importCmd.status.error) && (
                  <p role="alert">{impValidation || importCmd.status.error}</p>
                )}
                <div className="recordActions">
                  <button type="submit" className="primary" disabled={importCmd.status.busy}>
                    {importCmd.status.busy ? 'Đang nhập gói…' : 'Nhập gói bàn giao'}
                  </button>
                </div>
              </form>
            </details>

            <details className="panel">
              <summary style={{cursor: 'pointer', fontWeight: 650}}>Đối soát điểm bắt đầu ngoại tuyến</summary>
              <form className="stack" style={{marginTop: 12}} onSubmit={submitReconcile} noValidate>
                <fieldset style={formGridStyle} disabled={reconcileCmd.status.busy}>
                  <label style={fieldStyle}>
                    <span>Mã lô đồng bộ</span>
                    <input value={recBatchId} onChange={e => setRecBatchId(e.target.value)} required/>
                  </label>
                  <label style={fieldStyle}>
                    <span>Mã nguồn thao tác</span>
                    <input value={recOriginId} onChange={e => setRecOriginId(e.target.value)} required/>
                  </label>
                </fieldset>
                {(recValidation || reconcileCmd.status.error) && (
                  <p role="alert">{recValidation || reconcileCmd.status.error}</p>
                )}
                <div className="recordActions">
                  <button type="submit" className="primary" disabled={reconcileCmd.status.busy}>
                    {reconcileCmd.status.busy ? 'Đang đối soát…' : 'Đối soát bắt đầu'}
                  </button>
                </div>
              </form>
            </details>
          </div>
        )}
      </section>

      <section className="card pmOfflineCard" aria-label="Tra cứu bản chụp, lô đồng bộ và nguồn thao tác">
        <h2><Search size={17} aria-hidden="true"/> Tra cứu chi tiết bản chụp, lô đồng bộ &amp; nguồn thao tác</h2>

        <form
          className="recordActions"
          onSubmit={e => {
            e.preventDefault();
            const id = snapshotInput.trim().toLowerCase();
            if (!UUID_RE.test(id)) { setSnapshotErr('Vui lòng nhập đúng định dạng mã bản chụp.'); return; }
            setSnapshotErr('');
            setActiveSnapshotId(id);
          }}
          noValidate
        >
          <label style={{...fieldStyle, flex: '1 1 240px'}}>
            <span>Mã bản chụp ngoại tuyến</span>
            <input value={snapshotInput} onChange={e => { setSnapshotInput(e.target.value); if (snapshotErr) setSnapshotErr(''); }} placeholder="Nhập mã bản chụp…"/>
          </label>
          <button type="submit" className="secondary">Tra cứu bản chụp</button>
        </form>
        {snapshotErr && <p role="alert">{snapshotErr}</p>}
        {activeSnapshotId && (
          <div className="stack">
            <ResourceState state={snapshotState} loading="Đang tải chi tiết bản chụp…"/>
            {snapshotState.data && (
              <dl className="pmOfflineFacts">
                <div><dt>Bản chụp</dt><dd><ShortId value={snapshotState.data.id} label="mã bản chụp" compact/></dd></div>
                <div><dt>Nhiệm vụ</dt><dd><ShortId value={snapshotState.data.taskId} label="mã nhiệm vụ" compact/></dd></div>
                <div><dt>Thiết bị đăng ký</dt><dd><ShortId value={snapshotState.data.deviceRegistrationId} label="mã thiết bị đăng ký" compact/></dd></div>
                <div><dt>Thời điểm tải xuống</dt><dd className="pmOfflineMono">{formatDateTime(snapshotState.data.downloadedAt)}</dd></div>
              </dl>
            )}
          </div>
        )}

        <form
          className="recordActions"
          onSubmit={e => {
            e.preventDefault();
            const id = batchInput.trim().toLowerCase();
            if (!UUID_RE.test(id)) { setBatchErr('Vui lòng nhập đúng định dạng mã lô đồng bộ.'); return; }
            setBatchErr('');
            setActiveBatchId(id);
          }}
          noValidate
        >
          <label style={{...fieldStyle, flex: '1 1 240px'}}>
            <span>Mã lô đồng bộ ngoại tuyến</span>
            <input value={batchInput} onChange={e => { setBatchInput(e.target.value); if (batchErr) setBatchErr(''); }} placeholder="Nhập mã lô đồng bộ…"/>
          </label>
          <button type="submit" className="secondary">Tra cứu lô đồng bộ</button>
        </form>
        {batchErr && <p role="alert">{batchErr}</p>}
        {activeBatchId && (
          <div className="stack">
            <ResourceState state={batchState} loading="Đang tải kết quả lô đồng bộ…"/>
            {batchState.data && (
              <DataTable
                rows={batchState.data.items}
                rowKey={row => row.originId}
                ariaLabel="Danh sách mục trong lô đồng bộ"
                emptyTitle="Lô đồng bộ chưa có mục thao tác nào."
                columns={[
                  {key: 'origin', header: 'Mã nguồn', mobilePrimary: true, render: row => <ShortId value={row.originId} label="mã nguồn thao tác" compact/>},
                  {key: 'kind', header: 'Loại thao tác', render: row => PACKAGE_ITEM_KINDS[(row.kind ?? '').toUpperCase()] ?? 'Thao tác ngoại tuyến'},
                  {key: 'state', header: 'Trạng thái', render: row => <StatusPill>{offlineItemStateLabel(row.state)}</StatusPill>},
                  {key: 'received', header: 'Máy chủ nhận lúc', render: row => <span className="pmOfflineMono">{formatDateTime(row.serverReceivedAt)}</span>},
                ]}
              />
            )}
          </div>
        )}

        <form
          className="recordActions"
          onSubmit={e => {
            e.preventDefault();
            const id = originInput.trim().toLowerCase();
            if (!UUID_RE.test(id)) { setOriginErr('Vui lòng nhập đúng định dạng mã nguồn thao tác.'); return; }
            setOriginErr('');
            setActiveOriginId(id);
          }}
          noValidate
        >
          <label style={{...fieldStyle, flex: '1 1 240px'}}>
            <span>Mã nguồn thao tác ngoại tuyến</span>
            <input value={originInput} onChange={e => { setOriginInput(e.target.value); if (originErr) setOriginErr(''); }} placeholder="Nhập mã nguồn thao tác…"/>
          </label>
          <button type="submit" className="secondary">Tra cứu nguồn thao tác</button>
        </form>
        {originErr && <p role="alert">{originErr}</p>}
        {activeOriginId && (
          <div className="stack">
            <ResourceState state={originState} loading="Đang tải chi tiết nguồn thao tác…"/>
            {originState.data && (
              <dl className="pmOfflineFacts">
                <div><dt>Mã nguồn</dt><dd><ShortId value={originState.data.originId} label="mã nguồn thao tác" compact/></dd></div>
                <div><dt>Loại thao tác</dt><dd>{PACKAGE_ITEM_KINDS[(originState.data.kind ?? '').toUpperCase()] ?? 'Thao tác ngoại tuyến'}</dd></div>
                <div><dt>Trạng thái</dt><dd><StatusPill>{offlineItemStateLabel(originState.data.state)}</StatusPill></dd></div>
                <div><dt>Xác nhận bền vững</dt><dd>{originState.data.durableAcknowledgment ? 'Đã xác nhận' : 'Chưa xác nhận'}</dd></div>
                <div><dt>Máy chủ nhận lúc</dt><dd className="pmOfflineMono">{formatDateTime(originState.data.serverReceivedAt)}</dd></div>
              </dl>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

export function PmOfflinePage({
  projectId,
  queryString,
  onQueryChange,
}: {
  projectId: string;
  queryString: string;
  onQueryChange: (nextQuery: string, mode?: 'push' | 'replace') => void;
}) {
  const tab = parseOfflineTab(queryString);
  const [selectedPackageId, setSelectedPackageId] = useState<string | null>(null);
  const [selectedGrantId, setSelectedGrantId] = useState<string | null>(null);

  const devicesState = useResource(`pm-offline-devices/${projectId}`, signal => listOfflineDevices(projectId, signal));
  const packagesState = useResource(`pm-offline-packages/${projectId}`, signal => listOfflinePackages(projectId, signal));
  const grantsState = useResource(`pm-offline-grants/${projectId}`, signal => listOfflineGrants(projectId, signal));

  const devices = devicesState.data?.items ?? [];
  const packages = packagesState.data?.items ?? [];
  const grants = grantsState.data?.items ?? [];

  const activeDevices = useMemo(() => devices.filter(d => !d.revokedAt).length, [devices]);
  const activeGrants = useMemo(() => grants.filter(g => !g.revokedAt && Date.parse(g.expiresAt) > Date.now()).length, [grants]);

  function selectTab(nextTab: PmOfflinePageTab) {
    setSelectedPackageId(null);
    setSelectedGrantId(null);
    const params = new URLSearchParams(queryString.replace(/^\?/, ''));
    if (nextTab === 'devices') params.delete('tab');
    else params.set('tab', nextTab);
    onQueryChange(params.toString(), 'push');
  }

  function refreshAll() {
    devicesState.retry();
    packagesState.retry();
    grantsState.retry();
  }

  const routeReady = Boolean(
    (devicesState.data !== undefined || devicesState.error) &&
    (packagesState.data !== undefined || packagesState.error) &&
    (grantsState.data !== undefined || grantsState.error),
  );

  return <section className="stack pmOfflinePage" aria-label="Điều phối ngoại tuyến" data-route-ready={String(routeReady)}>
    <PageHeader
      title="Điều phối ngoại tuyến"
      subtitle="Theo dõi thiết bị đã đăng ký, gói dữ liệu hiện trường, quyền bàn giao và thực hiện thao tác ngoại tuyến trong dự án."
      actions={
        <button type="button" className="secondary" onClick={refreshAll}>
          <RefreshCw size={15} aria-hidden="true"/> Làm mới
        </button>
      }
    />

    <ReadOnlyBanner note="Quản lý dự án tra cứu và thực hiện đăng ký/thu hồi thiết bị, đồng bộ, nhập gói và đối soát tại đây. Thao tác chuẩn bị gói dữ liệu và cấp hoặc thu hồi quyền bàn giao vẫn thuộc thẩm quyền riêng của Giám sát viên."/>

    <KpiStrip>
      <KpiCard
        label="Thiết bị đang hoạt động"
        value={devicesState.data ? activeDevices.toLocaleString('vi-VN') : '—'}
        hint={devicesState.data ? `${devices.length.toLocaleString('vi-VN')} thiết bị đã đăng ký` : undefined}
        icon={<Smartphone size={18}/>}
        tone="default"
      />
      <KpiCard
        label="Gói dữ liệu ngoại tuyến"
        value={packagesState.data ? packages.length.toLocaleString('vi-VN') : '—'}
        hint="Đã ghi nhận trong dự án"
        icon={<Package size={18}/>}
        tone="default"
      />
      <KpiCard
        label="Quyền bàn giao hiệu lực"
        value={grantsState.data ? activeGrants.toLocaleString('vi-VN') : '—'}
        hint={grantsState.data ? `${grants.length.toLocaleString('vi-VN')} lượt cấp quyền` : undefined}
        icon={<KeyRound size={18}/>}
        tone={activeGrants > 0 ? 'ok' : 'default'}
      />
    </KpiStrip>

    <TabBar items={TABS} active={tab} ariaLabel="Danh mục ngoại tuyến" onChange={selectTab}/>

    {tab === 'devices' && (
      <section className="card pmOfflineCard" aria-label="Danh sách thiết bị ngoại tuyến">
        <ResourceState state={devicesState} loading="Đang tải danh sách thiết bị ngoại tuyến…"/>
        {devicesState.data && (
          <DataTable
            rows={devices}
            rowKey={row => row.id}
            ariaLabel="Danh sách thiết bị ngoại tuyến"
            emptyTitle="Dự án chưa có thiết bị ngoại tuyến nào được đăng ký."
            columns={[
              {key: 'device', header: 'Thiết bị', mobilePrimary: true, render: row => <ShortId value={row.deviceId} label="mã thiết bị" disambiguate/>},
              {key: 'role', header: 'Vai trò', render: row => roleLabel(row.role)},
              {key: 'revision', header: 'Phiên bản', render: row => <span className="pmOfflineMono">v{row.revision}</span>},
              {key: 'registeredAt', header: 'Đăng ký lúc', render: row => <span className="pmOfflineMono">{formatDateTime(row.registeredAt)}</span>},
              {key: 'status', header: 'Trạng thái', render: row => (
                <StatusPill tone={row.revokedAt ? 'neutral' : 'ok'}>
                  {row.revokedAt ? 'Đã thu hồi' : 'Đang hoạt động'}
                </StatusPill>
              )},
            ]}
          />
        )}
      </section>
    )}

    {tab === 'packages' && (
      <>
        <section className="card pmOfflineCard" aria-label="Danh sách gói dữ liệu ngoại tuyến">
          <ResourceState state={packagesState} loading="Đang tải danh sách gói dữ liệu ngoại tuyến…"/>
          {packagesState.data && (
            <DataTable
              rows={packages}
              rowKey={row => row.id}
              ariaLabel="Danh sách gói dữ liệu ngoại tuyến"
              emptyTitle="Dự án chưa có gói dữ liệu ngoại tuyến nào."
              columns={[
                {key: 'id', header: 'Gói dữ liệu', mobilePrimary: true, render: row => <ShortId value={row.id} label="mã gói" disambiguate/>},
                {key: 'device', header: 'Thiết bị nguồn', render: row => <ShortId value={row.sourceDeviceRegistrationId} label="mã thiết bị nguồn" compact/>},
                {key: 'batch', header: 'Lô đồng bộ nguồn', render: row => <ShortId value={row.sourceBatchId} label="mã lô đồng bộ" compact/>},
                {key: 'actions', header: 'Thao tác', render: row => (
                  <button type="button" className="secondary" onClick={() => setSelectedPackageId(row.id)}>
                    Xem chi tiết
                  </button>
                )},
              ]}
            />
          )}
        </section>
        {selectedPackageId && (
          <PackageInspector projectId={projectId} packageId={selectedPackageId} onClose={() => setSelectedPackageId(null)}/>
        )}
      </>
    )}

    {tab === 'grants' && (
      <>
        <section className="card pmOfflineCard" aria-label="Danh sách quyền bàn giao ngoại tuyến">
          <ResourceState state={grantsState} loading="Đang tải danh sách quyền bàn giao ngoại tuyến…"/>
          {grantsState.data && (
            <DataTable
              rows={grants}
              rowKey={row => row.id}
              ariaLabel="Danh sách quyền bàn giao ngoại tuyến"
              emptyTitle="Dự án chưa có quyền bàn giao ngoại tuyến nào."
              columns={[
                {key: 'id', header: 'Mã quyền', mobilePrimary: true, render: row => <ShortId value={row.id} label="mã quyền bàn giao" disambiguate/>},
                {key: 'package', header: 'Gói dữ liệu', render: row => <ShortId value={row.packageId} label="mã gói dữ liệu" compact/>},
                {key: 'issued', header: 'Cấp lúc', render: row => <span className="pmOfflineMono">{formatDateTime(row.issuedAt)}</span>},
                {key: 'expires', header: 'Hết hạn lúc', render: row => <span className="pmOfflineMono">{formatDateTime(row.expiresAt)}</span>},
                {key: 'status', header: 'Trạng thái', render: row => {
                  const st = grantStatus(row);
                  return <StatusPill tone={st.tone}>{st.label}</StatusPill>;
                }},
                {key: 'actions', header: 'Thao tác', render: row => (
                  <button type="button" className="secondary" onClick={() => setSelectedGrantId(row.id)}>
                    Xem chi tiết
                  </button>
                )},
              ]}
            />
          )}
        </section>
        {selectedGrantId && (
          <GrantInspector projectId={projectId} grantId={selectedGrantId} onClose={() => setSelectedGrantId(null)}/>
        )}
      </>
    )}

    {tab === 'operations' && (
      <PmOfflineOperationsPanel
        projectId={projectId}
        devices={devices}
        packages={packages}
        grants={grants}
        onMutated={refreshAll}
      />
    )}
  </section>;
}
