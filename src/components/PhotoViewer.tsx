import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { imageUrl } from "../api";

const MAX_SCALE = 6;
const DOUBLE_TAP_SCALE = 2.6;
const SWIPE_FRACTION = 0.2;

type View = { scale: number; x: number; y: number };

const REST: View = { scale: 1, x: 0, y: 0 };

function distance(a: { x: number; y: number }, b: { x: number; y: number }) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Full-screen photo viewer.
 *
 * The photos are painted edge to edge and the strip is moved with a transform,
 * so the viewer owns its own index and nothing else can scroll it out from
 * under a finger. Gestures are all pointer events on the stage, with
 * `touch-action: none` so the browser does not compete:
 *   one finger, scale 1   → swipe between photos
 *   two fingers           → pinch to zoom, around the point between them
 *   one finger, zoomed    → pan, clamped to the photo
 *   double tap            → zoom in on that spot, or back to fill
 *   swipe down, unzoomed  → back to the listing
 *   single tap            → hide or show the chrome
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
  const stage = useRef<HTMLDivElement | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; scale: number; x: number; y: number } | null>(null);
  const pan = useRef<{ px: number; py: number; x: number; y: number } | null>(null);
  const swipe = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const lastTap = useRef(0);
  const tapTimer = useRef<number | null>(null);

  const [size, setSize] = useState({ w: 0, h: 0 });
  const [index, setIndex] = useState(Math.min(Math.max(startIndex, 0), photos.length - 1));
  const [view, setView] = useState<View>(REST);
  const [drag, setDrag] = useState(0);
  // Vertical pull, only while the photo is whole. Nothing else can move the page
  // here (touch-action is none), so a downward drag has to mean "go back".
  const [lift, setLift] = useState(0);
  const [animating, setAnimating] = useState(false);
  const [chrome, setChrome] = useState(true);

  const zoomed = view.scale > 1.01;
  // One photo has nowhere to swipe to, so the strip must not move at all.
  const single = photos.length <= 1;

  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const measure = () => {
      const box = el.getBoundingClientRect();
      setSize({ w: box.width, h: box.height });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setView(REST);
    setDrag(0);
  }, [index]);

  const clamp = (next: View): View => {
    const mx = (size.w * (next.scale - 1)) / 2;
    const my = (size.h * (next.scale - 1)) / 2;
    return {
      scale: next.scale,
      x: Math.max(-mx, Math.min(mx, next.x)),
      y: Math.max(-my, Math.min(my, next.y)),
    };
  };

  const zoomTo = (scale: number, atX?: number, atY?: number) => {
    if (scale <= 1.01) {
      setView(REST);
      return;
    }
    const cx = atX ?? size.w / 2;
    const cy = atY ?? size.h / 2;
    setView(clamp({ scale, x: -(cx - size.w / 2) * scale, y: -(cy - size.h / 2) * scale }));
  };

  const go = (next: number) => {
    const bounded = Math.min(Math.max(next, 0), photos.length - 1);
    setAnimating(true);
    setDrag(0);
    setIndex(bounded);
  };

  const two = () => {
    const all = [...pointers.current.values()];
    return all.length >= 2 ? [all[0], all[1]] : null;
  };

  /**
   * One tap toggles the chrome, a second tap within 300 ms zooms in or fits
   * again. The chrome waits for that window so a double tap never flashes it.
   */
  const onTap = (clientX: number, clientY: number) => {
    const now = Date.now();
    if (tapTimer.current) {
      window.clearTimeout(tapTimer.current);
      tapTimer.current = null;
    }
    if (now - lastTap.current < 300) {
      lastTap.current = 0;
      if (zoomed) {
        setView(REST);
      } else {
        const box = stage.current?.getBoundingClientRect();
        zoomTo(DOUBLE_TAP_SCALE, clientX - (box?.left ?? 0), clientY - (box?.top ?? 0));
      }
      setDrag(0);
      return;
    }
    lastTap.current = now;
    tapTimer.current = window.setTimeout(() => {
      tapTimer.current = null;
      setChrome((visible) => !visible);
    }, 300);
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    try {
      (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
    } catch {
      /* a synthetic pointer has no capture to take */
    }
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    setAnimating(false);

    const pair = two();
    if (pair && size.w) {
      pinch.current = {
        dist: distance(pair[0], pair[1]),
        scale: view.scale,
        x: view.x,
        y: view.y,
      };
      pan.current = null;
      swipe.current = null;
      return;
    }
    if (pointers.current.size === 1) {
      if (zoomed) {
        pan.current = { px: event.clientX, py: event.clientY, x: view.x, y: view.y };
      } else {
        swipe.current = { x: event.clientX, y: event.clientY, moved: false };
      }
    }
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });

    const pair = two();
    if (pair && pinch.current) {
      const dist = distance(pair[0], pair[1]);
      const next = Math.max(1, Math.min(MAX_SCALE, (pinch.current.scale * dist) / (pinch.current.dist || 1)));
      const cx = (pair[0].x + pair[1].x) / 2;
      const cy = (pair[0].y + pair[1].y) / 2;
      setView(
        clamp({
          scale: next,
          x: pinch.current.x + (cx - size.w / 2) * (1 - next / (pinch.current.scale || 1)),
          y: pinch.current.y + (cy - size.h / 2) * (1 - next / (pinch.current.scale || 1)),
        }),
      );
      return;
    }
    if (pan.current && zoomed) {
      const dx = event.clientX - pan.current.px;
      const dy = event.clientY - pan.current.py;
      setView(clamp({ scale: view.scale, x: pan.current.x + dx, y: pan.current.y + dy }));
      return;
    }
    if (swipe.current) {
      const dx = event.clientX - swipe.current.x;
      const dy = event.clientY - swipe.current.y;
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) swipe.current.moved = true;
      if (Math.abs(dx) > Math.abs(dy)) {
        setDrag(dx);
      } else {
        setLift(Math.max(0, dy));
      }
    }
  };

  const onPointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.delete(event.pointerId);

    if (pinch.current) {
      if (pointers.current.size < 2) {
        pinch.current = null;
        const all = [...pointers.current.values()];
        if (all.length === 1) {
          pan.current = { px: all[0].x, py: all[0].y, x: view.x, y: view.y };
        } else {
          setView((current) => (current.scale < 1.05 ? REST : clamp(current)));
        }
      }
      return;
    }

    if (pan.current) {
      const dx = event.clientX - pan.current.px;
      const dy = event.clientY - pan.current.py;
      pan.current = null;
      // Zoomed in, a tap is not a drag: it must still be able to zoom back out.
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) onTap(event.clientX, event.clientY);
      return;
    }

    if (!swipe.current) return;
    const dx = event.clientX - swipe.current.x;
    const dy = event.clientY - swipe.current.y;
    const tapped = !swipe.current.moved && Math.abs(dx) < 8 && Math.abs(dy) < 8;
    const start = swipe.current;
    swipe.current = null;

    if (tapped) {
      onTap(event.clientX, event.clientY);
      return;
    }

    // A downward flick leaves the viewer; the photo follows the finger first so
    // the gesture reads as moving the picture away.
    if (dy > 110 && Math.abs(dy) > Math.abs(dx) * 1.2) {
      onClose();
      return;
    }

    if (!single && Math.abs(dx) > size.w * SWIPE_FRACTION) {
      // A drag left shows the next photo, a drag right the previous one.
      const forward = dx < 0;
      if (start.moved && (forward ? index < photos.length - 1 : index > 0)) {
        go(index + (forward ? 1 : -1));
        return;
      }
    }
    setAnimating(true);
    setDrag(0);
    setLift(0);
  };

  const offset = -index * size.w + drag;

  return (
    <div className="viewer">
      {/* The photo itself, blurred, fills the screen behind the safe area, so
          the bars above the dynamic island and below the home indicator read as
          part of the picture rather than as black space. */}
      <div
        className="viewer-blur"
        style={{
          backgroundImage: `url(${imageUrl(photos[index]) || ""})`,
          // The backdrop eases away as the photo is dragged down, so the gesture
          // reads as leaving the picture rather than nudging it.
          opacity: Math.max(0, 0.5 - lift / 900),
        }}
        aria-hidden="true"
      />
      <div
        className={`viewer-stage${zoomed ? " is-zoomed" : ""}`}
        ref={stage}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <div
          className={`viewer-frame${animating ? " animating" : ""}`}
          style={{ transform: `translate3d(${offset}px, ${lift}px, 0)` }}
          onTransitionEnd={() => setAnimating(false)}
        >
          {photos.map((photo, i) => (
            <div className="viewer-slide" key={`${photo}-${i}`}>
              <img
                src={imageUrl(photo) || ""}
                alt=""
                draggable={false}
                style={
                  i === index
                    ? {
                        transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`,
                      }
                    : undefined
                }
              />
            </div>
          ))}
        </div>
      </div>

      <div className={`viewer-top${chrome ? "" : " is-hidden"}`}>
        <span className="viewer-count">
          {photos.length > 1 ? `${index + 1}/${photos.length}` : title}
        </span>
        <button type="button" className="viewer-close" aria-label="Close" onClick={onClose}>
          <X size={19} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </div>

      {photos.length > 1 ? (
        <div className={`viewer-dots${chrome ? "" : " is-hidden"}`}>
          {photos.map((photo, i) => (
            <span key={`dot-${photo}-${i}`} className={i === index ? "on" : ""} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
