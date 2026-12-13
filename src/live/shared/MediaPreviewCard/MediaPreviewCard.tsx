import type {ReactNode} from 'react';
import {RecordPreview, type RecordPreviewKind} from '../RecordPreview/RecordPreview';
import './MediaPreviewCard.scss';

export function MediaPreviewCard({
  imageSrc,
  pending,
  kind,
  imageAlt,
  topLeft,
  topRight,
  bottomLeft,
  title,
  subtitle,
  meta,
  actions,
  href,
  testId,
}: {
  imageSrc?: string;
  pending?: boolean;
  kind: RecordPreviewKind;
  imageAlt: string;
  topLeft?: ReactNode;
  topRight?: ReactNode;
  bottomLeft?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  meta?: ReactNode;
  actions?: ReactNode;
  href?: string;
  testId?: string;
}) {
  const mediaBlock = <RecordPreview kind={kind} src={imageSrc} alt={imageAlt} pending={pending}>
    {(topLeft || topRight) && <span className="rgMediaTopOverlay">
      <span>{topLeft}</span>
      <span>{topRight}</span>
    </span>}
    {bottomLeft && <span className="rgMediaBottomOverlay">{bottomLeft}</span>}
  </RecordPreview>;

  return <article className="rgMediaCard" data-testid={testId}>
    {href ? <a href={href} className="rgMediaThumbLink" tabIndex={-1} aria-hidden="true">{mediaBlock}</a> : mediaBlock}
    <div className="rgMediaBody">
      <div className="rgMediaHead">
        <h3 className="rgMediaTitle">{title}</h3>
        {subtitle && <p className="rgMediaSubtitle">{subtitle}</p>}
      </div>
      {meta && <div className="rgMediaMeta">{meta}</div>}
      {actions && <div className="rgMediaActions">{actions}</div>}
    </div>
  </article>;
}
