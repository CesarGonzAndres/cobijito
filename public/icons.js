// Line icons (24x24, drawn to match each other). Colour comes from `currentColor`.
const P = {
  moon: '<path d="M19.5 14.2A8 8 0 1 1 9.8 4.5a6.4 6.4 0 0 0 9.7 9.7z"/><path d="M15 3.5h4l-4 4h4"/>',
  moonDay: '<path d="M18.5 15.5A7 7 0 1 1 8.5 5.5a5.6 5.6 0 0 0 10 10z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6"/>',
  bottle: '<path d="M10.2 2.5h3.6l.4 2.2h-4.4z"/><path d="M9.2 7c0-1.2.6-2.3 1.4-2.3h2.8c.8 0 1.4 1.1 1.4 2.3"/><path d="M8.2 9.5c0-1.4 1-2.5 2.2-2.5h3.2c1.2 0 2.2 1.1 2.2 2.5v9.4a2.6 2.6 0 0 1-2.6 2.6h-2.4a2.6 2.6 0 0 1-2.6-2.6z"/><path d="M8.2 12.5h3M8.2 16h3"/>',
  nursing: '<path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.7a4.3 4.3 0 0 1 7.5 2.6c0 5.6-7.5 10.2-7.5 10.2z"/>',
  pump: '<path d="M12 3s6 6.2 6 10.5a6 6 0 0 1-12 0C6 9.2 12 3 12 3z"/><path d="M9.2 14a2.8 2.8 0 0 0 2.8 2.8"/>',
  diaper: '<path d="M3 6.5h18V10c0 5-4 8.6-9 10.5C7 18.6 3 15 3 10z"/><path d="M3 6.5c1.6 1.7 4.2 2.7 9 2.7s7.4-1 9-2.7"/><path d="M6.2 9v1.6M17.8 9v1.6"/>',
  // how a sleep goes (chips in the sleep sheet)
  crib: '<path d="M4 5.5v14M20 5.5v14M4 10h16M4 15h16M8.7 10v5M12 10v5M15.3 10v5"/>',
  arms: '<circle cx="12" cy="7.2" r="3"/><path d="M8.2 13.2h7.6"/><path d="M4 12.5c0 5.2 3.6 8 8 8s8-2.8 8-8"/>',
  stroller: '<path d="M4 11.5a8 8 0 0 1 8-8v8z"/><path d="M4 11.5h14.5a5.5 5.5 0 0 1-5.5 5.5H9.5A5.5 5.5 0 0 1 4 11.5z"/><path d="M18 11.5l2-6.5h2"/><circle cx="8" cy="20" r="1.8"/><circle cx="16.5" cy="20" r="1.8"/><path d="M8 17v1.2M16.5 17v1.2"/>',
  walk: '<circle cx="13.5" cy="4.6" r="1.9"/><path d="M12.5 8.5l-1.4 5 3.2 2.2.8 5.3M11.1 13.5L8 15.2M13.3 9.7l3.4 2.3"/>',
  check: '<path d="M5 12.8l4.2 4.2L19 7"/>',
};
export const icon = (name, size = 28) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;
