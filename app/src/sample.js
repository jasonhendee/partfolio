// The demo's sample lists, by path, from demo/ in this repo, built into the web app.
export const SAMPLE = Object.fromEntries(
  Object.entries(import.meta.glob('../../demo/**/*.json', { query: '?raw', import: 'default', eager: true })).map(([p, text]) => [p.replace('../../demo/', ''), text]),
);
