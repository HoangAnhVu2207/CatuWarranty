import type {ReactNode} from 'react';
import {Tabs, TabsList, TabsTrigger} from '@/components/arc/tabs/tabs';
import './TabBar.scss';

export type TabItem<T extends string> = {
  id: T;
  label: string;
  icon?: ReactNode;
  badge?: number;
  reserveBadge?: boolean;
  hot?: boolean;
};

export function TabBar<T extends string>({
  items,
  active,
  onChange,
  ariaLabel,
  activationMode = 'automatic',
}: {
  items: TabItem<T>[];
  active: T;
  onChange: (id: T) => void;
  ariaLabel: string;
  activationMode?: 'automatic' | 'manual';
}) {
  return <Tabs value={active} onValueChange={v => onChange(v as T)} activationMode={activationMode} className="rgArcTabs">
      <TabsList aria-label={ariaLabel} className="rgTabBar">
        {items.map(item => <TabsTrigger
          key={item.id}
          value={item.id}
          className={'rgTabBtn' + (active === item.id ? ' isActive' : '')}
        >
          <span className="rgTabInner">
            {item.icon}
            <span>{item.label}</span>
            {item.badge !== undefined && <span className={'rgTabCount' + (item.hot ? ' isHot' : '')}>{item.badge}</span>}
            {item.badge === undefined && item.reserveBadge && <span className="rgTabCount isPending" aria-hidden="true"/>}
          </span>
        </TabsTrigger>)}
      </TabsList>
    </Tabs>;
}
