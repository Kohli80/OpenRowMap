import { language, setLanguage } from './i18n';
import type { Host } from './host';
import { BleRowerSource } from './rower/bleRower';

// The page that stays (keep-rower-connected): it holds the Bluetooth connection and shows the app, `ride.html`, in a
// frame. Another route loads only the frame again. three.js and the menus do not belong here.

const APP = 'ride.html';
const frame = document.createElement('iframe');
frame.title = 'OpenRowMap';
frame.allow = 'fullscreen; screen-wake-lock; clipboard-write';

const host: Host = {
  win: window,
  ble: new BleRowerSource({ diagnose: ['1', 'true', 'yes'].includes((new URLSearchParams(location.search).get('debug') ?? '').toLowerCase()) }),
  open(query) {
    // The address follows, so that loading the page again shows the same route.
    history.replaceState(history.state, '', location.pathname + query);
    // In place of the page before, so that the way back does not lead through the routes seen.
    frame.contentWindow!.location.replace(APP + query);
  },
  setLanguage,
  // A frame does not learn this by itself.
  passInsets() {
    const edges = getComputedStyle(document.documentElement);
    const inner = frame.contentDocument?.documentElement;
    for (const side of ['top', 'left', 'right']) inner?.style.setProperty(`--inset-${side}`, edges.getPropertyValue(`padding-${side}`));
  },
};
window.openRowMap = host;
void setLanguage(language());

window.addEventListener('resize', () => host.passInsets!());
// The keys belong to the app.
frame.addEventListener('load', () => frame.contentWindow!.focus());

frame.src = APP + location.search;
document.body.append(frame);
