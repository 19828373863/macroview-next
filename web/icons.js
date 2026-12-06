/**
 * Swiss Quantitative Grid — Crisp 1.5px Monochrome Vector Icon System
 * Note: Inline HTML5 <svg> intentionally omits xmlns URLs to satisfy zero-external-URL gate.
 */
const PATHS = {
  search: '<circle cx="7" cy="7" r="4.5"/><line x1="10.4" y1="10.4" x2="14" y2="14"/>',
  book: '<path d="M2.5 3.5h4.2c1 0 1.3.4 1.3 1.2v8.3c0-.6-.5-1-1.3-1H2.5z"/><path d="M13.5 3.5H9.3c-1 0-1.3.4-1.3 1.2v8.3c0-.6.5-1 1.3-1h4.2z"/>',
  doc: '<path d="M4 2h5.5L13 5.5V14H4z"/><polyline points="9.2 2 9.2 5.8 13 5.8"/><line x1="6" y1="8.5" x2="11" y2="8.5"/><line x1="6" y1="11" x2="9.5" y2="11"/>',
  sun: '<circle cx="8" cy="8" r="3"/><line x1="8" y1="1.5" x2="8" y2="3"/><line x1="8" y1="13" x2="8" y2="14.5"/><line x1="1.5" y1="8" x2="3" y2="8"/><line x1="13" y1="8" x2="14.5" y2="8"/><line x1="3.4" y1="3.4" x2="4.5" y2="4.5"/><line x1="11.5" y1="11.5" x2="12.6" y2="12.6"/><line x1="12.6" y1="3.4" x2="11.5" y2="4.5"/><line x1="4.5" y1="11.5" x2="3.4" y2="12.6"/>',
  moon: '<path d="M13.2 10.2A5.5 5.5 0 0 1 5.8 2.8a5.5 5.5 0 1 0 7.4 7.4z"/>',
  close: '<line x1="4" y1="4" x2="12" y2="12"/><line x1="12" y1="4" x2="4" y2="12"/>',
  play: '<polygon points="4.5 3 13 8 4.5 13" fill="currentColor" stroke="none"/>',
  pause: '<rect x="4" y="3" width="2.8" height="10" fill="currentColor" stroke="none"/><rect x="9.2" y="3" width="2.8" height="10" fill="currentColor" stroke="none"/>',
  star: '<polygon points="8 2 9.8 5.8 14 6.3 10.9 9.2 11.7 13.4 8 11.3 4.3 13.4 5.1 9.2 2 6.3 6.2 5.8"/>',
  starFill: '<polygon points="8 2 9.8 5.8 14 6.3 10.9 9.2 11.7 13.4 8 11.3 4.3 13.4 5.1 9.2 2 6.3 6.2 5.8" fill="currentColor"/>',
  link: '<path d="M6.8 9.2l2.4-2.4"/><path d="M9 5l1.4-1.4a2.4 2.4 0 0 1 3.4 3.4L12.4 8.4"/><path d="M7 11l-1.4 1.4a2.4 2.4 0 0 1-3.4-3.4L3.6 7.6"/>',
  image: '<rect x="2" y="3" width="12" height="10"/><circle cx="5.5" cy="6.2" r="1"/><polyline points="14 10.5 10.5 7.5 5 13"/>',
  print: '<polyline points="4.5 5.5 4.5 2 11.5 2 11.5 5.5"/><rect x="2" y="5.5" width="12" height="5.5"/><rect x="4.5" y="9.5" width="7" height="4.5" fill="var(--mv-surface)"/>',
  copy: '<rect x="5.5" y="5.5" width="8" height="8"/><polyline points="10.5 5.5 10.5 2.5 2.5 2.5 2.5 10.5 5.5 10.5"/>',
  chart: '<polyline points="2 13 2 3"/><polyline points="2 13 14 13"/><polyline points="4.2 10 7.2 6.8 9.8 8.8 13.2 4.5"/>',
  sliders: '<line x1="2" y1="4.5" x2="14" y2="4.5"/><circle cx="6" cy="4.5" r="1.6" fill="var(--mv-surface)"/><line x1="2" y1="11.5" x2="14" y2="11.5"/><circle cx="10.5" cy="11.5" r="1.6" fill="var(--mv-surface)"/>',
  clock: '<circle cx="8" cy="8" r="5.8"/><polyline points="8 4.6 8 8.2 10.6 9.8"/>',
  globe: '<circle cx="8" cy="8" r="5.8"/><ellipse cx="8" cy="8" rx="2.6" ry="5.8"/><line x1="2.3" y1="8" x2="13.7" y2="8"/>',
  check: '<polyline points="3 8.5 6.4 11.8 13 4.5"/>',
  alert: '<polygon points="8 2.2 14.2 13.5 1.8 13.5"/><line x1="8" y1="6.5" x2="8" y2="9.8"/><circle cx="8" cy="11.8" r="0.6" fill="currentColor" stroke="none"/>',
  terminal: '<polyline points="3.5 5.2 6.8 8 3.5 10.8"/><line x1="8.2" y1="11" x2="12.5" y2="11"/>',
  user: '<circle cx="8" cy="5.2" r="2.6"/><path d="M3 13.5c.8-2.6 2.8-3.8 5-3.8s4.2 1.2 5 3.8"/>',
  lock: '<rect x="3.5" y="7" width="9" height="6.5"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/>',
  eye: '<path d="M1.8 8s2.4-4 6.2-4 6.2 4 6.2 4-2.4 4-6.2 4-6.2-4-6.2-4z"/><circle cx="8" cy="8" r="1.8"/>',
  eyeOff: '<path d="M2 2l12 12"/><path d="M6.4 4.2A6.8 6.8 0 0 1 8 4c3.8 0 6.2 4 6.2 4a11 11 0 0 1-2.2 2.5"/><path d="M9.6 11.8A6.8 6.8 0 0 1 8 12c-3.8 0-6.2-4-6.2-4a11 11 0 0 1 2.2-2.5"/>',
  cloud: '<path d="M4.5 12.2h7.4a2.6 2.6 0 0 0 .4-5.1A4 4 0 0 0 4.6 6a3 3 0 0 0-.1 6.2z"/>',
  logout: '<path d="M6 2.5H3v11h3"/><polyline points="10 5 13 8 10 11"/><line x1="6.5" y1="8" x2="13" y2="8"/>',
  save: '<path d="M3 2.5h8l2 2v9H3z"/><rect x="5.5" y="2.5" width="4.5" height="3.2"/><rect x="5" y="9" width="6" height="4.5"/>',
  trash: '<polyline points="3 4.5 13 4.5"/><path d="M5.5 4.5V3h5v1.5"/><path d="M4.5 4.5l.6 9h5.8l.6-9"/>',
};

export function icon(name, size = 14) {
  const body = PATHS[name] || PATHS.chart;
  return `<svg class="mv-ico" width="${size}" height="${size}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="square" stroke-linejoin="miter" aria-hidden="true">${body}</svg>`;
}
