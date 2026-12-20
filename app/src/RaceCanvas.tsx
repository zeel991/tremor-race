// The race view: a 3D broadcast of the meeting when WebGL is there, the flat side-on view if not.
import { lazy, Suspense, useState } from "react";
import { RaceFlat } from "./RaceFlat";
import type { RaceFrame } from "./raceShared";

export { PHOTO_HOLD, type RaceFrame } from "./raceShared";

const Race3D = lazy(() => import("./Race3D"));

const HAS_GL = (() => {
  if (typeof document === "undefined") return false;
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch { return false; }
})();

export function RaceCanvas({ frame }: { frame: RaceFrame }) {
  const [failed, setFailed] = useState(false);
  if (!HAS_GL || failed) return <RaceFlat frame={frame} />;
  return (
    <Suspense fallback={<div className="r3" />}>
      <Race3D frame={frame} onFail={() => setFailed(true)} />
    </Suspense>
  );
}
