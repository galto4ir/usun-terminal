/** Small line icons (16×16 grid, current text color), shared by the sidebar and panels. */
const svg = (body: string) =>
  `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;

export const ICON_MORE = svg(
  `<circle cx="8" cy="3.5" r="1.1" fill="currentColor" stroke="none"/><circle cx="8" cy="8" r="1.1" fill="currentColor" stroke="none"/><circle cx="8" cy="12.5" r="1.1" fill="currentColor" stroke="none"/>`,
);
export const ICON_CLOSE = svg(`<path d="M4 4l8 8M12 4l-8 8"/>`);
export const ICON_BACK = svg(`<path d="M10 3.5L5.5 8 10 12.5"/>`);
export const ICON_PLUS = svg(`<path d="M8 2.5v11M2.5 8h11"/>`);
