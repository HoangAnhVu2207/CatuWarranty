import {CopyButton} from '@/components/arc/copy-button/copy-button';
import {formatTaskCodeDisplay} from './field.labels';
import './FieldTaskCode.scss';

const copyMessages = {
  copied: 'Đã sao chép',
  failed: 'Lỗi sao chép',
  couldNotCopy: 'Không sao chép được',
};

export function FieldTaskCode({code}: {code: string}) {
  return (
    <span className="fieldTaskCode" title={code}>
      <CopyButton
        value={code}
        label={formatTaskCodeDisplay(code)}
        variant="outline"
        className="fieldTaskCodeButton"
        aria-label={`Sao chép mã nhiệm vụ ${code}`}
        messages={copyMessages}
      />
    </span>
  );
}
