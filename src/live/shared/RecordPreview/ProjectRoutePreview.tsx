import {useEffect, useRef, useState} from 'react';
import {geometry, validLine, type Position} from '../../Geometry/geometry.api';
import {RecordPreview} from './RecordPreview';

export function ProjectRoutePreview({project, hasPublishedRoute}: {project: string; hasPublishedRoute: boolean}) {
  const target = useRef<HTMLDivElement>(null);
  const [published, setPublished] = useState<{project: string; points: Position[]; sampleOnly: boolean}>();

  useEffect(() => {
    const node = target.current;
    if (!hasPublishedRoute || !node) return;
    const controller = new AbortController();
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      void geometry(project, controller.signal).then(result => {
        if (!controller.signal.aborted && result?.routePath && validLine(result.line)) {
          setPublished({project, points: result.line.coordinates, sampleOnly: result.sampleOnly});
        }
      }).catch(() => undefined);
    }, {rootMargin: '120px'});
    observer.observe(node);
    return () => {
      observer.disconnect();
      controller.abort();
    };
  }, [project, hasPublishedRoute]);

  const route = hasPublishedRoute && published?.project === project ? published : undefined;
  return <div ref={target}>
    <RecordPreview kind="project" route={route?.points} src={route ? undefined : '/media/survey-surface.webp'} illustration={route?.sampleOnly ?? true}/>
  </div>;
}
