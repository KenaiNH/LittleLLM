import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { ScreenRegion } from '../../shared/screenshot';
import styles from './ScreenSelector.module.css';

type Point = { x: number; y: number };

function regionBetween(start: Point, end: Point): ScreenRegion {
  return {
    left: Math.min(start.x, end.x),
    top: Math.min(start.y, end.y),
    right: Math.max(start.x, end.x),
    bottom: Math.max(start.y, end.y),
  };
}

const coordinate = (value: number, size: number) => Math.max(0, Math.min(1, value / size));
function point(event: PointerEvent) {
  return { x: coordinate(event.clientX, innerWidth), y: coordinate(event.clientY, innerHeight) };
}

export default function ScreenSelector() {
  const start = useRef<{ pointerId: number; point: Point } | null>(null);
  const [region, setRegion] = useState<ScreenRegion | null>(null);
  useEffect(() => {
    const cancel = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        window.screenSelector.finish(null);
      }
    };
    document.addEventListener('keydown', cancel);
    return () => document.removeEventListener('keydown', cancel);
  }, []);

  return (
    <main
      className={styles.selector}
      aria-label="Capture screen region"
      onPointerDown={(event) => {
        if (event.button !== 0 || event.target !== event.currentTarget || start.current) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        const origin = point(event);
        start.current = { pointerId: event.pointerId, point: origin };
        setRegion(regionBetween(origin, origin));
      }}
      onPointerMove={(event) => {
        if (start.current?.pointerId === event.pointerId)
          setRegion(regionBetween(start.current.point, point(event)));
      }}
      onPointerUp={(event) => {
        if (start.current?.pointerId !== event.pointerId) return;
        const selected = regionBetween(start.current.point, point(event));
        start.current = null;
        setRegion(null);
        if (
          (selected.right - selected.left) * innerWidth >= 4 &&
          (selected.bottom - selected.top) * innerHeight >= 4
        )
          window.screenSelector.finish(selected);
      }}
      onLostPointerCapture={() => {
        start.current = null;
        setRegion(null);
      }}
    >
      {region && (
        <span
          className={styles.region}
          style={{
            left: `${region.left * 100}%`,
            top: `${region.top * 100}%`,
            width: `${(region.right - region.left) * 100}%`,
            height: `${(region.bottom - region.top) * 100}%`,
          }}
        />
      )}
      <div className={styles.controls}>
        <span>Drag to select a region</span>
        <button
          onClick={() => window.screenSelector.finish({ left: 0, top: 0, right: 1, bottom: 1 })}
        >
          Attach full display
        </button>
        <button onClick={() => window.screenSelector.finish(null)}>Cancel</button>
      </div>
    </main>
  );
}
