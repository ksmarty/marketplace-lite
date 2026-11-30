import { useCallback, useEffect, useRef, useState } from "react";
import { imageUrl } from "../api";

const ZOOM = 2.5;
const MAX = 6;

/**
 * Full-screen photo viewer.
 *
 * Swiping is left to the browser: the photos sit in a real scroll container
 * with x scroll-snapping, so a drag follows the finger and settles exactly once
 * — no hand-written transform that can fight the gesture, and no callback back
 * into the parent, so nothing can scroll the strip out from under the finger.
 * Nothing zooms or pans until the photo is tapped; after a tap one finger pans
 * and two pinch, and a tap again puts it back at fit.
 */
export default function PhotoViewer({
  photos,
  startIndex,
  title,
  onClose,
}: {
  photos: string[];
  startIndex: number;
  title: string;
  onClose: () => void;
}) {
  const track = useRef<HTMLDivElement | null>(null);
  const stage = useRef<HTMLDivElement | null>(null);
  const settle = useRef<number | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ dist: number; scale: number } | null>(null);
  const pan = useRef<{ px: number; py: number; x: number; y: number } | null>(null);

  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(startIndex);
  const [view, setView] = useState({ scale: 1, x: 0, y: 0 });
  const zoomed = view.scale > 1.01;

  // The scroll container is measured in pixels, and again on rotation.
  useEffect(() => {
    const node = stage.current;
    if (!node) return undefined;
    const measure = () => setWidth(node.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // Land on the photo that was tapped, and stay there: this runs only when the
  // width becomes known (or changes on rotation), never in response to a swipe.
  useEffect(() => {
    const node = track.current;
    if (!node || !width) return;
    node.scrollTo({ left: startIndex * width, behavior: "auto" });
  }, [width, startIndex]);

  const onScroll = useCallback(() => {
    const node = track.current;
    if (!node || zoomed || !width) return;
    if (settle.current) window.clearTimeout(settle.current);
    settle.current = window.setTimeout(() => {
      const next = Math.max(0, Math.min(photos.length - 1, Math.round(node.scrollLeft / width)));
      setIndex((cur) => {
        if (cur === next) return cur;
        setView({ scale: 1, x: 0, y: 0 });
        return next;
      });
    }, 110);
  }, [photos.length, width, zoomed]);

  const toggleZoom = () => {
    setView(zoomed ? { scale: 1, x: 0, y: 0 } : { scale: ZOOM, x: 0, y: 0 });
  };

  const clamp = (next: { scale: number; x: number; y: number }) => {
    const limit = Math.max(0, (width * (next.scale - 1)) / 2);
    return {
      scale: Math.max(1, Math.min(MAX, next.scale)),
      x: Math.max(-limit, Math.min(limit, next.x)),
      y: Math.max(-limit, Math.min(limit, next.y)),
    };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!zoomed) return;
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), scale: view.scale };
      pan.current = null;
    } else if (pointers.current.size === 1) {
      pan.current = { px: e.clientX, py: e.clientY, x: view.x, y: view.y };
    }
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!zoomed || !pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pinch = gesture.current;
    if (pinch && pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      setView((cur) => clamp({ ...cur, scale: pinch.scale * (dist / pinch.dist) }));
      return;
    }
    const start = pan.current;
    if (start) {
      setView((cur) =>
        clamp({ ...cur, x: start.x + (e.clientX - start.px), y: start.y + (e.clientY - start.py) }),
      );
    }
  };

  const endPointer = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) gesture.current = null;
    if (pointers.current.size === 0) pan.current = null;
    // Pinching back under fit drops the zoom instead of leaving a 0.8x photo.
    if (view.scale < 1.05 && view.scale !== 1) setView({ scale: 1, x: 0, y: 0 });
  };

  return (
    <div className="viewer">
      <div className="viewer-top">
        {photos.length > 1 ? (
          <span className="viewer-count">
            {index + 1}/{photos.length}
          </span>
        ) : (
          <span className="viewer-count">{title}</span>
        )}
        <button className="close" aria-label="Close" onClick={onClose}>
          ✕
        </button>
      </div>

      <div className={`viewer-stage${zoomed ? " is-zoomed" : ""}`} ref={stage}>
        <div className="viewer-track" ref={track} onScroll={onScroll}>
          {photos.map((photo, i) => (
            <div className="viewer-slide" key={`${photo}-${i}`}>
              <img
                src={imageUrl(photo) || ""}
                alt=""
                draggable={false}
                style={
                  i === index && zoomed
                    ? { transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})` }
                    : undefined
                }
                onClick={i === index ? toggleZoom : undefined}
                onPointerDown={i === index ? onPointerDown : undefined}
                onPointerMove={i === index ? onPointerMove : undefined}
                onPointerUp={i === index ? endPointer : undefined}
                onPointerCancel={i === index ? endPointer : undefined}
              />
            </div>
          ))}
        </div>
      </div>

      {photos.length > 1 ? (
        <div className="viewer-dots">
          {photos.map((photo, i) => (
            <span key={`${photo}-dot-${i}`} className={i === index ? "on" : ""} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
