// Phone layout switch: narrow screens get bottom tabs (Day, Week, Month, Tasks)
// and a ☰ menu for Stats and Settings.
export const PHONE_MQ = window.matchMedia('(max-width: 700px)');
export const isPhone = () => PHONE_MQ.matches;
