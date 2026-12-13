import type {RefObject} from 'react';
import {gsap} from 'gsap';
import {useGSAP} from '@gsap/react';
import {isRestoringHistory} from './scrollHistory';

gsap.registerPlugin(useGSAP);

export function useCardEntrance(scope: RefObject<HTMLElement | null>, records: unknown) {
  useGSAP(() => {
    if (!records || isRestoringHistory() || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const cards = scope.current?.querySelectorAll('[data-card-enter]');
    if (cards?.length) gsap.from(Array.from(cards).slice(0, 6), {
      y: 5, opacity: 0.74, duration: 0.22, stagger: 0.025, ease: 'power2.out', clearProps: 'transform,opacity',
    });
  }, {scope, dependencies: [records], revertOnUpdate: true});
}
