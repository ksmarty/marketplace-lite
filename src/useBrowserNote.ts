import { useEffect, useState } from "react";
import { api } from "./api";

/**
 * While a request that needs the app's browser is in flight, this reports
 * whether that browser is still starting, so the UI can say so instead of
 * showing a spinner with no explanation. Resolves to "" when it is warm.
 */
export function useBrowserNote(active: boolean): string {
  const [warm, setWarm] = useState(true);

  useEffect(() => {
    if (!active) return;
    let live = true;
    const tick = () => {
      api
        .browserHealth()
        .then((state) => {
          if (live) setWarm(state.warm);
        })
        .catch(() => {});
    };
    tick();
    const id = setInterval(tick, 700);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [active]);

  return warm ? "" : "Starting the browser…";
}
