import {useEffect, useRef, useState, type ReactNode} from 'react';
import {ClipboardList, Construction, Film, MapPin, Plane, Route} from 'lucide-react';
import type {Position} from '../../Geometry/geometry.api';
import './RecordPreview.scss';

const contexts = {
  project: {icon: Route, label: 'Chưa có tim tuyến công bố'},
  survey: {icon: Plane, label: 'Chưa có ảnh khảo sát'},
  video: {icon: Film, label: 'Chưa có khung hình phân tích'},
  field: {icon: ClipboardList, label: 'Chưa có ảnh hiện trường'},
  repair: {icon: Construction, label: 'Chưa có ảnh sửa chữa'},
  coverage: {icon: MapPin, label: 'Phạm vi bảo hành'},
};

export type RecordPreviewKind = keyof typeof contexts;

function RouteDrawing({route}: {route: readonly Position[]}) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!ctx || !canvas) return;
    const {width, height} = canvas;
    const unitsPerLongitude = Math.cos(route[0][1] * Math.PI / 180);
    const points = route.map(([longitude, latitude]) => [longitude * unitsPerLongitude, -latitude]);
    const bounds = points.reduce((box, [x, y]) => ({
      minX: Math.min(box.minX, x), maxX: Math.max(box.maxX, x),
      minY: Math.min(box.minY, y), maxY: Math.max(box.maxY, y),
    }), {minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity});
    const scale = Math.min((width - 56) / (bounds.maxX - bounds.minX), (height - 56) / (bounds.maxY - bounds.minY));
    const coords = points.map(([x,y]) => [
      width / 2 + (x - (bounds.minX + bounds.maxX) / 2) * scale,
      height / 2 + (y - (bounds.minY + bounds.maxY) / 2) * scale,
    ]);
    ctx.clearRect(0, 0, width, height);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.beginPath();
    coords.forEach(([x,y], index) => index ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
    ctx.lineWidth = 15;
    ctx.strokeStyle = '#fff8f1';
    ctx.stroke();
    ctx.lineWidth = 7;
    ctx.strokeStyle = '#b44a13';
    ctx.stroke();
    for (const [x,y] of [coords[0], coords[coords.length - 1]]) {
      ctx.beginPath();
      ctx.arc(x, y, 9, 0, 2 * Math.PI);
      ctx.fillStyle = '#b44a13';
      ctx.fill();
      ctx.strokeStyle = '#fff8f1';
      ctx.lineWidth = 4;
      ctx.stroke();
    }
  }, [route]);
  return <canvas ref={ref} width={540} height={180} aria-hidden="true"/>;
}

export function RecordPreview({kind, src, alt = '', route, illustration = false, compact = false, pending = false, fallbackLabel, onImageError, children}: {
  kind: RecordPreviewKind;
  src?: string;
  alt?: string;
  route?: readonly Position[];
  illustration?: boolean;
  compact?: boolean;
  pending?: boolean;
  fallbackLabel?: string;
  onImageError?: () => void;
  children?: ReactNode;
}) {
  const [failedSrc, setFailedSrc] = useState<string>();
  const imageReady = src && src !== failedSrc;
  const imageFailed = src && src === failedSrc;
  const previewType = route?.length ? 'route' : imageReady ? illustration ? 'illustration' : 'photo' : pending ? 'loading' : 'empty';
  const {icon: Icon, label} = contexts[kind];
  return <span className={'rgRecordPreview' + (compact ? ' rgRecordPreviewCompact' : '')} data-preview-kind={previewType}>
    {previewType === 'route' && route && <>
      <RouteDrawing route={route}/><span className="rgRecordPreviewCaption">{illustration ? 'Tim tuyến minh họa' : 'Tim tuyến đã công bố'}</span>
    </>}
    {(previewType === 'photo' || previewType === 'illustration') && <>
      <img src={src} alt={illustration ? '' : alt} loading="lazy" decoding="async" onError={() => {
        setFailedSrc(src);
        onImageError?.();
      }}/>
      {illustration && <span className="rgRecordPreviewCaption">Ảnh minh họa</span>}
    </>}
    {(previewType === 'empty' || previewType === 'loading') && <span className="rgRecordPreviewContext">
      <Icon aria-hidden="true" size={19}/>
      {pending ? 'Đang tải ảnh xem trước…' : imageFailed ? 'Chưa tải được ảnh' : fallbackLabel ?? label}
    </span>}
    {children}
  </span>;
}
