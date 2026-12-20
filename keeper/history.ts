// Rolling price history for the app's form guide, so a first visit shows the last 30 minutes
// instead of an empty chart. One sample per second per track, read from the same ER oracle
// accounts the app and the program read, served as JSON at GET /history?track=<key>.
import type { IncomingMessage, ServerResponse } from "node:http";
import { gzipSync } from "node:zlib";
import type { Connection } from "@solana/web3.js";
import { TRACKS, decodeFeed } from "../client/derby";

export interface PricePoint { t: number; p: (number | null)[] }

const WINDOW_S = 30 * 60;
const series = new Map<string, PricePoint[]>(TRACKS.map((t) => [t.key, []]));
const feeds = TRACKS.flatMap((t) => t.runners.map((h) => h.feed));

/** Sample every track's feeds once a second (one RPC call for all of them). */
export function startHistory(er: Connection, onError: (e: unknown) => void = () => {}) {
  let busy = false, last = 0;
  const sample = async () => {
    if (busy) return;
    busy = true;
    try {
      const infos = await er.getMultipleAccountsInfo(feeds);
      const t = Math.floor(Date.now() / 1000);
      if (t <= last) return;
      last = t;
      let k = 0;
      for (const track of TRACKS) {
        const p = track.runners.map(() => {
          const info = infos[k++];
          const f = info ? decodeFeed(info.data) : null;
          return f ? Number((Number(f.price) / 10 ** f.decimals).toPrecision(10)) : null;
        });
        const s = series.get(track.key)!;
        if (p.some((x) => x !== null)) s.push({ t, p });
        while (s.length && s[0].t < t - WINDOW_S) s.shift();
      }
    } catch (e) { onError(e); } finally { busy = false; }
  };
  return setInterval(sample, 1000);
}

/** Handles GET /history?track=key; returns false for any other path. */
export function handleHistory(req: IncomingMessage, res: ServerResponse): boolean {
  const url = new URL(req.url ?? "/", "http://x");
  if (url.pathname !== "/history") return false;
  const s = series.get(url.searchParams.get("track") ?? "");
  const headers: Record<string, string> = {
    "content-type": "application/json",
    "access-control-allow-origin": "*",
    "cache-control": "no-store",
  };
  if (!s) { res.writeHead(404, headers); res.end('{"error":"unknown track"}'); return true; }
  let body: Buffer = Buffer.from(JSON.stringify(s));
  if (/\bgzip\b/.test(String(req.headers["accept-encoding"] ?? ""))) { body = gzipSync(body); headers["content-encoding"] = "gzip"; }
  res.writeHead(200, headers);
  res.end(body);
  return true;
}
