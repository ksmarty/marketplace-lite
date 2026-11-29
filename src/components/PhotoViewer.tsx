import { useCallback, useEffect, useRef, useState } from "react";
import { imageUrl } from "../api";

type View = { scale: number; x: number; y: number };

const MIN = 1;
const MAX = 6;
/** How far the photo travels with the finger before the swipe commits. */
const COMMIT = 70;

/**
 * Full-screen photo viewer.
 *
 * Unzoomed it behaves like a filmstrip: three photos sit side by side and the
 * track follows the finger, so dragging shows the next photo sliding in instead
 * of a picture that refuses to move. A tap zooms the centred photo in (that is
 * the only way to enter zoom), and once zoomed one finger pans while two pinch.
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
  const [drag, setDrag] = useState(0);
  const [animating, setAnimating] = useState(true);
  const [width, setWidth] = useState(0);
  const stage = useRef<HTMLDivElement | null>(null);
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

  const zoomed = view.scale > 1.01;

  // Measure once and on rotation: the track is moved in pixels.
  useEffect(() => {
    const node = stage.current;
    if (!node) return undefined;
    const measure = () => setWidth(node.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  // A new photo starts unzoomed, and the drag offset it came in with eases back
  // to centre so the photo slides into place instead of jumping.
  useEffect(() => {
    setView({ scale: 1, x: 0, y: 0 });
    setAnimating(true);
    const frame = requestAnimationFrame(() => setDrag(0));
    return () => cancelAnimationFrame(frame);
  }, [index]);

  const clampPan = useCallback((next: View): View => {
    const limit = width * next.scale;
    return {
      scale: next.scale,
      x: Math.max(-limit, Math.min(limit, next.x)),
      y: Math.max(-limit, Math.min(limit, next.y)),
    };
  }, [width]);

  const onPointerDown = (event: React.PointerEvent) => {
    (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    setAnimating(false);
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

    if (pointers.current.size !== 1) return;
    if (zoomed && pan.current) {
      setView(
        clampPan({
          scale: view.scale,
          x: pan.current.x + (event.clientX - pan.current.px),
          y: pan.current.y + (event.clientY - pan.current.py),
        }),
      );
      return;
    }
    if (!swipe.current) return;
    const dx = event.clientX - swipe.current.x;
    const dy = event.clientY - swipe.current.y;
    // Horizontal drags move the filmstrip; vertical ones stay put so a downward
    // flick to dismiss does not smear the photo sideways.
    setDrag(Math.abs(dx) > Math.abs(dy) ? dx : 0);
  };

  const release = () => {
    pointers.current.clear();
    gesture.current = null;
    pan.current = null;
  };

  const onPointerUp = (event: React.PointerEvent) => {
    const start = swipe.current;
    const wasSingle = pointers.current.size === 1;
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) gesture.current = null;
    const last = { x: view.x, y: view.y, scale: view.scale };
    release();

    if (!wasSingle || !start) {
      if (last.scale < 1.05) setView({ scale: 1, x: 0, y: 0 });
      setAnimating(true);
      return;
    }

    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    const quick = Date.now() - start.t < 600;

    if (!zoomed) {
      const sideways = Math.abs(dx) > Math.abs(dy);
      const flick = quick && Math.abs(dx) > 26;
      if (sideways && (Math.abs(dx) > COMMIT || flick)) {
        const next = index + (dx < 0 ? 1 : -1);
        if (next >= 0 && next < photos.length) {
          // Keep the offset: the incoming photo starts where the finger left it
          // and the effect on `index` eases it to centre.
          setAnimating(false);
          onIndex(next);
          return;
        }
        setAnimating(true);
        setDrag(0);
        return;
      }
      if (dy > 110 && Math.abs(dy) > Math.abs(dx)) {
        onClose();
        return;
      }
      setAnimating(true);
      setDrag(0);
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
        // A tap is how zoom is entered — nothing zooms until you ask for it.
        setView(ZOOMED);
      }
      return;
    }

    // Zoomed: a tap zooms back out, anything else just settles.
    setAnimating(true);
    if (Math.abs(dx) < 10 && Math.abs(dy) < 10) setView({ scale: 1, x: 0, y: 0 });
    else if (last.scale < 1.05) setView({ scale: 1, x: 0, y: 0 });
  };

  const src = (offset: number) => {
    const photo = photos[index + offset];
    return photo ? imageUrl(photo) : "";
  };

  const slides = [-1, 0, 1].map((offset) => ({
    offset,
    id: photos[index + offset] || "",
    src: src(offset),
    isCentre: offset === 0,
    exists: Boolean(photos[index + offset]),
  }));

  const base = -width;
  const track = `${base + (zoomed ? 0 : drag)}px`;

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
        className={`viewer-stage${zoomed ? " zoomed" : ""}`}
        ref={stage}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={() => setView(zoomed ? { scale: 1, x: 0, y: 0 } : ZOOMED)}
      >
        <div
          className="viewer-track"
          style={{
            transform: `translate3d(${track}, 0, 0)`,
            transition: animating ? "transform 220ms ease-out" : "none",
          }}
        >
          {slides.map((slide) => (
            <div className="viewer-slide" key={`${slide.id}-${slide.offset}`}>
              {slide.src ? (
                <img
                  src={slide.src}
                  alt={slide.isCentre ? title : ""}
                  draggable={false}
                  aria-hidden={slide.isCentre ? undefined : true}
                  style={
                    slide.isCentre
                      ? {
                          transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`,
                          transition: animating ? "transform 180ms ease-out" : "none",
                        }
                      : undefined
                  }
                />
              ) : null}
            </div>
          ))}
        </div>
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

/** Entering zoom is deliberate: nothing zooms until the photo is tapped. */
const ZOOMED: View = { scale: 2.5, x: 0, y: 0 };
