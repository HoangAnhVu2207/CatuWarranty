import {Clock} from 'lucide-react';
import {CopyButton} from '@/components/arc/copy-button/copy-button';
import {Badge, type BadgeTone} from '@/components/arc/badge/badge';
import {Alert} from '@/components/arc/alert/alert';
import {deadlineMeta} from '../../core/labels';
import './RecordMeta.scss';

const copyMessages = {copied: 'Đã sao chép', failed: 'Lỗi sao chép', couldNotCopy: 'Không sao chép được'};

export function formatShortId(value?: string | null, disambiguate = false): string {
  const clean = String(value ?? '').trim();
  if (!clean) return '';
  if (clean.length <= 8) return clean;
  if (disambiguate) return `${clean.slice(0, 4)}…${clean.slice(-4)}`;
  return clean.slice(0, 4);
}

export function ShortId({value, label = 'mã hồ sơ', disambiguate = false, compact = false}: {
  value?: string | null; label?: string; disambiguate?: boolean | Set<string>; compact?: boolean;
}) {
  const safe = String(value ?? '').trim();
  if (!safe) return null;
  const shouldDisambiguate = disambiguate instanceof Set
    ? disambiguate.has(safe.slice(0, 4).toLowerCase())
    : Boolean(disambiguate);
  const shown = formatShortId(safe, shouldDisambiguate);
  return <span
    className={'supId' + (compact ? ' supId-compact' : '')}
    title={safe}
    onClick={event => event.stopPropagation()}
  >
    <CopyButton
      value={safe}
      label={'#' + shown}
      variant="outline"
      className="supArcCopyBtn"
      aria-label={'Sao chép ' + label + ' #' + shown}
      messages={copyMessages}
    />
  </span>;
}

const statusToneMap: Record<'neutral' | 'ok' | 'wait' | 'issue', BadgeTone> = {
  neutral: 'neutral',
  ok: 'success',
  wait: 'warning',
  issue: 'danger',
};

export function StatusPill({children, tone = 'neutral'}: {children: string; tone?: 'neutral' | 'ok' | 'wait' | 'issue'}) {
  return <Badge tone={statusToneMap[tone]} dot size="sm" className={'supStatus supStatus-' + tone}>
    {children}
  </Badge>;
}

const deadlineToneMap: Record<'overdue' | 'soon' | 'normal' | 'done', BadgeTone> = {
  overdue: 'danger',
  soon: 'warning',
  normal: 'info',
  done: 'neutral',
};

export function DeadlinePill({at, status, prefix = 'Hạn'}: {at?: string | null; status?: string; prefix?: string}) {
  const meta = deadlineMeta(at, status);
  if (!meta) return null;
  return <Badge
    tone={deadlineToneMap[meta.tone]}
    outline
    size="sm"
    icon={<Clock size={12} aria-hidden="true"/>}
    className={'supDeadline supDeadline-' + meta.tone}
    title={meta.hint ? `${meta.hint} · ${meta.text}` : meta.text}
  >
    <span>{prefix}: {meta.text}</span>
    {meta.hint && <strong className="supDeadlineHint">{meta.hint}</strong>}
  </Badge>;
}

export function ReadOnlyBanner({note = 'Đang xem ở chế độ chỉ đọc (Ubuntu). Các nút duyệt và ghi dữ liệu chỉ bật ở môi trường cho phép thao tác.'}: {note?: string}) {
  return <Alert tone="warning" title="Chế độ chỉ đọc" className="supReadOnlyBanner">
    {note}
  </Alert>;
}
