// INTRO META — §2A rule 8: same words everywhere. The page title
// and share card match the promise line word for word. Rule 9 —
// for the first 90 days after launch, the title and share card
// lead with "Introducing Someday"; the LAUNCH_ISO date flag
// removes it automatically. Set the real launch date at launch.

export const LAUNCH_ISO = '2026-02-01T00:00:00Z';
const NINETY_DAYS = 90 * 24 * 3600 * 1000;

export const PROMISE = 'Describe anything. See it in 3D.';
export const DESCRIPTION = 'Describe anything and Someday builds it in 3D. Change it by saying so.';

/** true while the "Introducing" lead applies (launch window). */
export const introducing = () => Date.now() < Date.parse(LAUNCH_ISO) + NINETY_DAYS;

export const introTitle = () => `${introducing() ? 'Introducing Someday' : 'Someday'} — ${PROMISE}`;
export const ogHeadline = () => (introducing() ? 'Introducing Someday.' : 'Someday.');

const setMeta = (sel: string, content: string) => {
  const el = document.head.querySelector<HTMLMetaElement>(sel);
  if (el) el.content = content;
};

/** the journey route carries the entry metadata (§2A metadata + share card) */
export function applyIntroMeta() {
  document.title = introTitle();
  setMeta('meta[name="description"]', DESCRIPTION);
  setMeta('meta[property="og:title"]', ogHeadline());
  setMeta('meta[property="og:description"]', PROMISE);
  setMeta('meta[name="twitter:title"]', ogHeadline());
  setMeta('meta[name="twitter:description"]', PROMISE);
}

const DEFAULT_TITLE = 'Someday — make it real';
export function restoreMeta() { document.title = DEFAULT_TITLE; }
