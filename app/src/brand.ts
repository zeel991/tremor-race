// The Tremor mark: a racing horseshoe with a price spike inside it. Shared by the app, the
// favicon and the share cards so every copy is the same drawing (32x32 viewBox).
export const SHOE = "M6.4 5.6C4.4 8.8 3.5 12 3.6 15.4C3.9 23 9.4 28.6 16 28.6C22.6 28.6 28.1 23 28.4 15.4C28.5 12 27.6 8.8 25.6 5.6L20.9 6.5C22.4 9.2 23 12.1 22.9 15.2C22.7 19.6 19.8 23 16 23C12.2 23 9.3 19.6 9.1 15.2C9 12.1 9.6 9.2 11.1 6.5Z";
export const SPIKE = "M11.4 15h2.3l1.5-4.6 2.3 7.4 1.5-4.2h1.7";
/** Nail holes: x, y, rotation. */
export const NAILS: [number, number, number][] = [[6.5, 10.6, -14], [6.5, 16.4, 0], [9.2, 21.7, 34], [25.5, 10.6, 14], [25.5, 16.4, 0], [22.8, 21.7, -34]];

const holes = (fill: string) => NAILS.map(([x, y, r]) =>
  `<rect x="${x - 0.6}" y="${y - 1.15}" width="1.2" height="2.3" rx="0.55" fill="${fill}" transform="rotate(${r} ${x} ${y})"/>`).join("");

/** The mark as standalone SVG markup, nail holes cut through. */
export function markSvg(color: string, size = 32): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32"><defs><mask id="n"><rect width="32" height="32" fill="#fff"/>${holes("#000")}</mask></defs><path d="${SHOE}" fill="${color}" mask="url(#n)"/><path d="${SPIKE}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

/** The app icon: the mark in ink on a lime tile. */
export function tileSvg(tile: string, ink: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="${tile}"/><g transform="translate(16 16.6) scale(0.86) translate(-16 -16)"><path d="${SHOE}" fill="${ink}"/>${holes(tile)}<path d="${SPIKE}" fill="none" stroke="${ink}" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`;
}
