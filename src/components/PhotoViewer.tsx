import { useCallback, useEffect, useRef, useState } from "react";
import { imageUrl } from "../api";

type View = { scale: number; x: number; y: number };

const MIN = 1;
const MAX = 6;

/**
 * Full-screen photo viewer with real pinch-zoom and pan at the same time.
 * Two pointers = pinch (scale + move by the midpoint); one pointer = pan,
 * but only once zoomed in, so a plain swipe still changes photo.
 */
export default function PhotoViewer({
  photos,
  index,
  title,
  onClose,
  onIndex,
}: {
  photos: string[];
  index: number;
  title: string;
  onClose: () => void;
  onIndex: (next: number) => void;
}) {
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{
    dist: number;
    scale: number;
    cx: number;
    cy: number;
    x: number;
    y: number;
  } | null>(null);
  const pan = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const swipe = useRef<{ x: number; y: number; t: number } | null>(null);
  const lastTap = useRef(0);

  useEffect(() => {
    setView({ scale: 1, x: 0, y: 0 });
  }, [index]);

  const clampPan = useCallback((next: View): View => {
    const limit = 200 * next.scale;
    return {
      scale: next.scale,
      x: Math.max(-limit, Math.min(limit, next.x)),
      y: Math.max(-limit, Math.min(limit, next.y)),
    };
  }, []);

  const onPointerDown = (event: React.PointerEvent) => {
    (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    setDragging(true);
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = {
        dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
        scale: view.scale,
        cx: (a.x + b.x) / 2,
        cy: (a.y + b.y) / 2,
        x: view.x,
        y: view.y,
      };
      pan.current = null;
    } else if (pointers.current.size === 1) {
      pan.current = { px: event.clientX, py: event.clientY, x: view.x, y: view.y };
      swipe.current = { x: event.clientX, y: event.clientY, t: Date.now() };
    }
  };

  const onPointerMove = (event: React.PointerEvent) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointers.current.size >= 2 && gesture.current) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y) || 1;
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      const scale = Math.max(MIN, Math.min(MAX, gesture.current.scale * (dist / gesture.current.dist)));
      setView(
        clampPan({
          scale,
          x: gesture.current.x + (cx - gesture.current.cx),
          y: gesture.current.y + (cy - gesture.current.cy),
        }),
      );
      return;
    }

    if (pointers.current.size === 1 && pan.current && view.scale > 1) {
      setView(
        clampPan({
          scale: view.scale,
          x: pan.current.x + (event.clientX - pan.current.px),
          y: pan.current.y + (event.clientY - pan.current.py),
        }),
      );
    }
  };

  const finish = (event: React.PointerEvent) => {
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) gesture.current = null;
    if (pointers.current.size === 0) {
      setDragging(false);
      pan.current = null;
      // Snap back when the pinch left us between 1x and nothing useful.
      if (view.scale < 1.05) setView({ scale: 1, x: 0, y: 0 });
    }
  };

  const onPointerUp = (event: React.PointerEvent) => {
    const start = swipe.current;
    const wasSingle = pointers.current.size === 1;
    finish(event);

    if (view.scale > 1.05 || !wasSingle || !start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const quick = Date.now() - start.t < 600;

    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) && quick) {
      const next = index + (dx < 0 ? 1 : -1);
      if (next >= 0 && next < photos.length) onIndex(next);
      return;
    }
    if (dy > 90 && Math.abs(dy) > Math.abs(dx)) {
      onClose();
      return;
    }

    const now = Date.now();
    if (now - lastTap.current < 300) {
      setView(view.scale > 1.05 ? { scale: 1, x: 0, y: 0 } : { scale: 2.5, x: 0, y: 0 });
    }
    lastTap.current = now;
  };

  const src = imageUrl(photos[index] || photos[0]);

  return (
    <div className="viewer">
      <div className="viewer-top">
        <span className="viewer-count">
          {photos.length > 1 ? `${index + 1}/${photos.length}` : title}
        </span>
        <button className="close" aria-label="Close photo" onClick={onClose}>
          ✕
        </button>
      </div>
      <div
        className={`viewer-stage${dragging ? " dragging" : ""}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={() =>
          setView(view.scale > 1.05 ? { scale: 1, x: 0, y: 0 } : { scale: 2.5, x: 0, y: 0 })
        }
      >
        {src ? (
          <img
            src={src}
            alt={title}
            draggable={false}
            style={{
              transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`,
              transition: pointers.current.size ? "none" : "transform 140ms ease-out",
            }}
          />
        ) : null}
      </div>
      {photos.length > 1 ? (
        <div className="viewer-dots">
          {photos.map((p, i) => (
            <span key={p + i} className={i === index ? "on" : ""} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
