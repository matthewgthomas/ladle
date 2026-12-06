const paths = {
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 3v4m8-4v4M3 10h18m-13 5h3m3 0h2"/>',
  archive: '<path d="M4 9v11h16V9M9 13h6"/><rect x="3" y="4" width="18" height="5" rx="1"/>',
  passport: '<path d="M6 3h13v17H6a2 2 0 0 1 0-4h13M4 18V5a2 2 0 0 1 2-2m3 5 2 2 4-4"/>',
  stats: '<path d="M4 20h16M7 16v-4m5 4V5m5 11V8"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4m0 3h.01"/>',
  search: '<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 4.5 4.5"/>',
  arrow: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  chevron: '<path d="m6 9 6 6 6-6"/>',
  x: '<path d="m6 6 12 12M18 6 6 18"/>',
  lock: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 1 1 8 0v3m-4 4v2"/>',
  leaf: '<path d="M20 4c-8 0-14 2-14 8a5 5 0 0 0 5 5c6 0 9-5 9-13ZM4 20l9-9"/>',
  flame: '<path d="M13 3c2 5-3 6-1 10 1-1 3-2 4-4 2 2 3 4 3 6a7 7 0 0 1-14 0c0-4 2-6 4-8 0 2 0 3 1 4 1-3 3-4 3-8Z"/>',
  pan: '<path d="M4 10h12v4a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4Zm12 2 5-3M2 10h16"/>',
  spoon: '<path d="M11 13 4 20m14-9c-2 2-5 3-7 1s-1-5 1-7 5-3 7-1 1 5-1 7Z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  spark: '<path d="M12 2c0 6-3 9-9 10 6 0 9 3 9 10 0-7 3-10 9-10-6-1-9-4-9-10Z"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  circle: '<circle cx="12" cy="12" r="7"/>',
  share: '<path d="M12 16V3m-4 4 4-4 4 4M5 12v8h14v-8"/>',
  external: '<path d="M13 4h7v7m0-7-9 9m7 0v7H4V6h7"/>',
  grid: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M13 4v16m0-10h7m-7 5h7"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
};

export function icon(name, className = '') {
  return `<svg class="icon ${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] ?? ''}</svg>`;
}
