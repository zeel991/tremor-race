// /w/<race>/<player>/<horse>: the app page, with link-preview tags for that ticket so X (and
// anything else that unfurls links) shows its result card.
import { parse, lookup, words } from "./_ticket.js";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

export async function GET(req: Request): Promise<Response> {
  const url = new URL(req.url);
  const q = parse(url);
  const page = await fetch(`${url.origin}/index.html`).then((r) => r.text());
  if (!q) return new Response(page, { headers: { "content-type": "text/html; charset=utf-8" } });
  const b = await lookup(q).catch(() => null);
  const w = b ? words(b) : { title: "Tremor: race the market, live", desc: "Six tokens race for sixty seconds on live prices. The biggest move takes the pot." };
  const self = `${url.origin}/w/${q.raceId}/${q.player}/${q.horse}`;
  const image = `${url.origin}/api/card?r=${q.raceId}&p=${q.player}&h=${q.horse}${b ? `&s=${b.result}${b.claimed ? "c" : ""}` : ""}`;
  const meta = [
    `<meta property="og:title" content="${esc(w.title)}" />`,
    `<meta property="og:description" content="${esc(w.desc)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:url" content="${esc(self)}" />`,
    `<meta property="og:image" content="${esc(image)}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(w.title)}" />`,
    `<meta name="twitter:description" content="${esc(w.desc)}" />`,
    `<meta name="twitter:image" content="${esc(image)}" />`,
  ].join("\n    ");
  const html = page
    .replace(/\s*<meta (property="og:|name="twitter:)[^>]*>/g, "")
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(w.title)}</title>`)
    .replace("</head>", `    ${meta}\n  </head>`);
  const final = !!b && (b.claimed || b.result === "lost");
  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": final ? "public, max-age=300, s-maxage=86400" : "public, max-age=30, s-maxage=30" },
  });
}
