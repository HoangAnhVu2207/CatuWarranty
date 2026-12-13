import type {CompositionEventHandler} from 'react';
import {SearchField} from '@/components/arc/search-field/search-field';
import './SearchInput.scss';

export function SearchInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
  onCompositionStart,
  onCompositionEnd,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel: string;
  onCompositionStart?: CompositionEventHandler<HTMLInputElement>;
  onCompositionEnd?: CompositionEventHandler<HTMLInputElement>;
}) {
  return <div className="rgArcSearchWrap">
    <SearchField
      label={ariaLabel}
      value={value}
      onValueChange={onChange}
      placeholder={placeholder}
      aria-label={ariaLabel}
      onCompositionStart={onCompositionStart}
      onCompositionEnd={onCompositionEnd}
    />
  </div>;
}
