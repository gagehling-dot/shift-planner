// Phone layout switch: narrow screens get bottom tabs (Day, Week, Month, Tasks)
// and a ☰ menu for Stats and Settings.
// A phone turned sideways (short and wide) gets its own layout instead: a slim rail on the left,
// one compact toolbar and the full week grid (see body.landscape in styles.css).
export const PHONE_MQ = window.matchMedia('(max-width: 700px)');
export const LANDSCAPE_MQ = window.matchMedia('(orientation: landscape) and (max-height: 500px)');
export const isLandscape = () => LANDSCAPE_MQ.matches;
export const isDesk = () => !PHONE_MQ.matches && !isLandscape(); // the Mac app and wide browser windows: sidebar, dark mode
export const isPhone = () => PHONE_MQ.matches && !isLandscape();
