/**
 * HUD Controller + 2D Comic Overlay Renderer (#ui-overlay).
 * Manages the 260px Command Sidebar, Vertical Power Meter, Production Cards with custom SVGs,
 * Selected Inspector Card, Top-Left Tactical Strip, and 2D screen-space popups/marquee/markers.
 */
import { BUILDINGS, BUILDING_ORDER, UNITS, UNIT_ORDER } from '../game/config.js';
import { PALETTE } from '../assets/palette.js';
import { TILE_SIZE, clamp, projectToScreen } from '../engine/math.js';

const POWER_SEGMENT_COUNT = 24;

const TAB_SVGS = {
  structures: `<svg viewBox="0 0 28 22"><path d="M3 19V9l5-3v4l5-4v4l6-6 6 5v10H3z" fill="currentColor" stroke="#111318" stroke-width="2" stroke-linejoin="round"/><rect x="7" y="13" width="4" height="6" fill="#111318"/><rect x="17" y="11" width="4" height="8" fill="#111318"/></svg>`,
  droids: `<svg viewBox="0 0 28 22"><rect x="9" y="2" width="10" height="7" rx="1.5" fill="currentColor" stroke="#111318" stroke-width="1.8"/><rect x="11" y="4" width="6" height="2.4" fill="#2cf6ff" stroke="#111318" stroke-width="1"/><path d="M7 10h14l-1.5 9h-3l-.8-3.5h-3.4L11.5 19h-3L7 10z" fill="currentColor" stroke="#111318" stroke-width="1.8" stroke-linejoin="round"/><path d="M18 12h7" stroke="#111318" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  vehicles: `<svg viewBox="0 0 28 22"><path d="M3 15l2-5h6l2-3h7l3 4 2 4v3H3v-3z" fill="currentColor" stroke="#111318" stroke-width="1.8" stroke-linejoin="round"/><circle cx="8" cy="17.5" r="2.6" fill="#111318"/><circle cx="20" cy="17.5" r="2.6" fill="#111318"/><line x1="18" y1="8" x2="26" y2="6" stroke="#111318" stroke-width="2.2" stroke-linecap="round"/></svg>`,
};

const EMBLEM_SVGS = {
  yard: `<svg viewBox="0 0 64 64"><polygon points="8,38 32,26 56,38 32,50" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="8,38 32,50 32,56 8,44" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,50 56,38 56,44 32,56" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="16,32 32,20 48,32 32,40" fill="#6f7c8c" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M18 31 L32 21 L46 31" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><polygon points="24,25 32,16 40,25 32,30" fill="#e8b339" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><path d="M36 18 L52 8 L56 14" fill="none" stroke="#dfd7c3" stroke-width="2.5" stroke-linecap="round"/><circle cx="32" cy="23" r="3" fill="#3ce86e" stroke="#111318" stroke-width="1.8"/><polygon points="24,46 32,50 32,55 24,51" fill="#181d25" stroke="#111318" stroke-width="1.8"/></svg>`,
  power: `<svg viewBox="0 0 64 64"><polygon points="8,40 32,28 56,40 32,54" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="8,40 32,54 32,58 8,44" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,54 56,40 56,44 32,58" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M15 36 L17 16 L29 16 L31 34 Z" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><ellipse cx="23" cy="16" rx="6" ry="3" fill="#222933" stroke="#dfd7c3" stroke-width="2"/><path d="M33 34 L35 14 L47 14 L49 36 Z" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><ellipse cx="41" cy="14" rx="6" ry="3" fill="#222933" stroke="#dfd7c3" stroke-width="2"/><line x1="16" y1="26" x2="30" y2="26" stroke="#e8b339" stroke-width="2.5"/><line x1="34" y1="24" x2="48" y2="24" stroke="#e8b339" stroke-width="2.5"/><polygon points="33,31 25,42 31,42 29,51 39,39 33,39" fill="#a8ff4a" stroke="#111318" stroke-width="2" stroke-linejoin="round"/></svg>`,
  refinery: `<svg viewBox="0 0 64 64"><polygon points="6,41 30,27 58,41 34,55" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="6,41 34,55 34,59 6,45" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="34,55 58,41 58,45 34,59" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="10,36 26,26 42,34 26,44" fill="#6f7c8c" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="10,36 26,44 26,50 10,42" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M12 35 L26 27 L40 34" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><path d="M15 28 L15 11 L25 11 L25 26 Z" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><ellipse cx="20" cy="11" rx="5" ry="2.4" fill="#e25236" stroke="#111318" stroke-width="2"/><polygon points="36,38 52,30 52,44 36,52" fill="#181d25" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><polygon points="40,42 44,34 48,40 44,46" fill="#a8ff4a" stroke="#111318" stroke-width="1.8" stroke-linejoin="round"/><path d="M25 20 L38 20 L38 30" fill="none" stroke="#e8b339" stroke-width="2.5" stroke-linejoin="round"/></svg>`,
  silo: `<svg viewBox="0 0 64 64"><polygon points="8,42 32,30 56,42 32,56" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="8,42 32,56 32,59 8,45" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,56 56,42 56,45 32,59" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M13 21 L13 42 A9 4.5 0 0 0 31 42 L31 21 Z" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><ellipse cx="22" cy="21" rx="9" ry="4.5" fill="#6f7c8c" stroke="#111318" stroke-width="2.5"/><path d="M15 20 A8 3.6 0 0 1 29 20" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><rect x="19" y="27" width="6" height="12" rx="2" fill="#a8ff4a" stroke="#111318" stroke-width="1.8"/><path d="M34 24 L34 45 A9 4.5 0 0 0 52 45 L52 24 Z" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><ellipse cx="43" cy="24" rx="9" ry="4.5" fill="#6f7c8c" stroke="#111318" stroke-width="2.5"/><path d="M36 23 A8 3.6 0 0 1 50 23" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><rect x="40" y="30" width="6" height="12" rx="2" fill="#2cf6ff" stroke="#111318" stroke-width="1.8"/><path d="M27 30 L38 33" stroke="#e8b339" stroke-width="3" stroke-linecap="round"/></svg>`,
  droidbay: `<svg viewBox="0 0 64 64"><polygon points="8,42 32,28 56,42 32,56" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="10,41 16,22 32,14 48,22 54,41 32,52" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,14 48,22 54,41 32,52" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="16,22 32,14 48,22 32,30" fill="#6f7c8c" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M18 22 L32 15 L46 22" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><polygon points="22,33 32,38 32,50 22,45" fill="#181d25" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><polygon points="32,38 42,33 42,45 32,50" fill="#111318" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><path d="M13 24 L13 11 L51 11 L51 24" fill="none" stroke="#e25236" stroke-width="3" stroke-linejoin="round"/><rect x="26" y="21" width="12" height="4" fill="#2cf6ff" stroke="#111318" stroke-width="1.8"/><line x1="23" y1="47" x2="31" y2="51" stroke="#e8b339" stroke-width="2.2"/></svg>`,
  factory: `<svg viewBox="0 0 64 64"><polygon points="6,41 30,27 58,41 34,55" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="6,41 34,55 34,58 6,44" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="34,55 58,41 58,44 34,58" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="10,38 10,23 22,16 32,22 32,16 44,10 54,18 54,39 34,51" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="34,51 54,39 54,18 34,29" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="10,23 22,16 32,22 20,29" fill="#6f7c8c" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><polygon points="22,29 32,22 44,10 54,18 34,29" fill="#6f7c8c" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><path d="M12 23 L22 17 M34 28 L52 18" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><polygon points="14,32 30,41 30,50 14,41" fill="#181d25" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><line x1="15" y1="30" x2="29" y2="38" stroke="#e8b339" stroke-width="2.5"/><path d="M38 35 L48 29 M38 40 L48 34" stroke="#e25236" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  tech: `<svg viewBox="0 0 64 64"><polygon points="10,44 32,32 54,44 32,57" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="10,44 32,57 32,60 10,47" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,57 54,44 54,47 32,60" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="20,45 27,22 32,19 32,50" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,50 32,19 37,22 44,45" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="29,21 32,5 35,21" fill="#dfd7c3" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><ellipse cx="32" cy="18" rx="18" ry="5.5" fill="none" stroke="#111318" stroke-width="4.5"/><ellipse cx="32" cy="18" rx="18" ry="5.5" fill="none" stroke="#2cf6ff" stroke-width="2.2"/><circle cx="32" cy="18" r="3.5" fill="#c6ffff" stroke="#111318" stroke-width="1.8"/><path d="M18 46 L23 36 M46 46 L41 36" stroke="#e25236" stroke-width="2.5" stroke-linecap="round"/></svg>`,
  turret: `<svg viewBox="0 0 64 64"><polygon points="12,44 32,33 52,44 32,56" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="12,44 32,56 32,59 12,47" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,56 52,44 52,47 32,59" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="17,42 22,30 42,30 47,42 32,50" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="20,25 32,18 44,25 42,34 32,38 22,34" fill="#6f7c8c" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M22 25 L32 19 L42 25" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><path d="M23 31 L32 35 L41 31" fill="none" stroke="#e8b339" stroke-width="2.4"/><line x1="39" y1="22" x2="57" y2="14" stroke="#111318" stroke-width="6" stroke-linecap="round"/><line x1="39" y1="22" x2="57" y2="14" stroke="#dfd7c3" stroke-width="3" stroke-linecap="round"/><line x1="42" y1="28" x2="59" y2="20" stroke="#111318" stroke-width="6" stroke-linecap="round"/><line x1="42" y1="28" x2="59" y2="20" stroke="#dfd7c3" stroke-width="3" stroke-linecap="round"/><circle cx="31" cy="27" r="2.2" fill="#e25236" stroke="#111318" stroke-width="1.4"/></svg>`,
  obelisk: `<svg viewBox="0 0 64 64"><polygon points="12,46 32,35 52,46 32,58" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="12,46 32,58 32,60 12,48" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,58 52,46 52,48 32,60" fill="#222933" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="20,46 27,18 32,15 32,52" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,52 32,15 37,18 44,46" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><line x1="32" y1="16" x2="32" y2="51" stroke="#dfd7c3" stroke-width="1.5"/><polygon points="27,18 32,5 37,18 32,22" fill="#2cf6ff" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><polygon points="29,16 32,8 35,16" fill="#c6ffff"/><path d="M32 6 L48 14 L41 21 L52 26" fill="none" stroke="#2cf6ff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

  harvester: `<svg viewBox="0 0 64 64"><polygon points="11,34 27,24 44,32 28,42" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="11,34 28,42 28,48 11,40" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="28,42 44,32 44,40 28,48" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="16,28 24,22 33,26 25,32" fill="#a8ff4a" stroke="#111318" stroke-width="2" stroke-linejoin="round"/><polygon points="34,26 44,21 53,27 53,38 43,43 34,37" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M36 26 L44 22 L51 27" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><polygon points="40,28 50,28 50,33 40,33" fill="#2cf6ff" stroke="#111318" stroke-width="1.8"/><polygon points="48,40 58,36 58,45 48,47" fill="#e25236" stroke="#111318" stroke-width="2" stroke-linejoin="round"/><line x1="44" y1="36" x2="52" y2="34" stroke="#e8b339" stroke-width="2.5" stroke-linecap="round"/><circle cx="19" cy="44" r="5.5" fill="#222933" stroke="#111318" stroke-width="2.5"/><circle cx="19" cy="44" r="2" fill="#6f7c8c"/><circle cx="33" cy="48" r="5.5" fill="#222933" stroke="#111318" stroke-width="2.5"/><circle cx="33" cy="48" r="2" fill="#6f7c8c"/><circle cx="46" cy="45" r="5" fill="#222933" stroke="#111318" stroke-width="2.5"/><circle cx="46" cy="45" r="1.8" fill="#6f7c8c"/></svg>`,
  droid: `<svg viewBox="0 0 64 64"><polygon points="21,11 32,7 41,11 40,22 22,22" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M23 11 L32 8 L39 11" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><rect x="25" y="14" width="13" height="4.5" rx="1" fill="#2cf6ff" stroke="#111318" stroke-width="1.8"/><polygon points="16,24 44,24 41,42 20,42" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="15,24 23,24 21,33 14,31" fill="#e25236" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><polygon points="36,24 45,24 46,32 38,33" fill="#5b6878" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><path d="M24 42 L20 56 M37 42 L42 56" stroke="#111318" stroke-width="7" stroke-linecap="round"/><path d="M24 42 L20 56 M37 42 L42 56" stroke="#5b6878" stroke-width="3.8" stroke-linecap="round"/><line x1="30" y1="33" x2="57" y2="25" stroke="#111318" stroke-width="6.5" stroke-linecap="round"/><line x1="30" y1="33" x2="57" y2="25" stroke="#dfd7c3" stroke-width="3.2" stroke-linecap="round"/><line x1="46" y1="28" x2="56" y2="25" stroke="#e8b339" stroke-width="2" stroke-linecap="round"/></svg>`,
  purge: `<svg viewBox="0 0 64 64"><rect x="10" y="21" width="10" height="19" rx="3" fill="#3ce86e" stroke="#111318" stroke-width="2.5"/><line x1="12" y1="26" x2="18" y2="26" stroke="#dfd7c3" stroke-width="1.5"/><path d="M21 22 A11 11 0 0 1 43 22 Z" fill="#5b6878" stroke="#111318" stroke-width="2.5"/><path d="M24 17 A8 7 0 0 1 39 16" fill="none" stroke="#dfd7c3" stroke-width="1.5"/><circle cx="33" cy="17" r="4.2" fill="#a8ff4a" stroke="#111318" stroke-width="1.8"/><polygon points="19,23 44,23 42,43 21,43" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><rect x="25" y="27" width="12" height="8" rx="1.5" fill="#5b6878" stroke="#111318" stroke-width="1.8"/><path d="M25 43 L22 56 M38 43 L42 56" stroke="#111318" stroke-width="7" stroke-linecap="round"/><path d="M25 43 L22 56 M38 43 L42 56" stroke="#465362" stroke-width="3.8" stroke-linecap="round"/><line x1="33" y1="34" x2="57" y2="30" stroke="#111318" stroke-width="6.5" stroke-linecap="round"/><line x1="33" y1="34" x2="57" y2="30" stroke="#a8ff4a" stroke-width="3" stroke-linecap="round"/></svg>`,
  scout: `<svg viewBox="0 0 64 64"><polygon points="11,38 26,28 50,30 56,37 40,45 14,43" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="20,30 28,20 40,21 44,30" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M21 29 L28 21 L39 22" fill="none" stroke="#dfd7c3" stroke-width="1.8"/><polygon points="44,32 54,34 52,39 43,38" fill="#e8b339" stroke="#111318" stroke-width="2" stroke-linejoin="round"/><rect x="29" y="16" width="10" height="6" fill="#e25236" stroke="#111318" stroke-width="2"/><line x1="38" y1="18" x2="54" y2="14" stroke="#111318" stroke-width="5" stroke-linecap="round"/><line x1="38" y1="18" x2="54" y2="14" stroke="#dfd7c3" stroke-width="2.4" stroke-linecap="round"/><circle cx="19" cy="43" r="6.5" fill="#222933" stroke="#111318" stroke-width="2.5"/><circle cx="19" cy="43" r="2.3" fill="#6f7c8c"/><circle cx="43" cy="45" r="6.5" fill="#222933" stroke="#111318" stroke-width="2.5"/><circle cx="43" cy="45" r="2.3" fill="#6f7c8c"/></svg>`,
  tank: `<svg viewBox="0 0 64 64"><polygon points="8,41 26,31 54,35 36,48" fill="#222933" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="8,41 36,48 36,53 8,46" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="36,48 54,35 54,41 36,53" fill="#222933" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="12,35 28,25 50,29 36,40" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="12,35 36,40 36,44 12,39" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><line x1="15" y1="35" x2="35" y2="39" stroke="#e25236" stroke-width="2.2"/><polygon points="20,25 31,18 43,21 38,29 24,29" fill="#6f7c8c" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M22 25 L31 19 L41 21" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><circle cx="30" cy="23" r="2.6" fill="#e8b339" stroke="#111318" stroke-width="1.5"/><line x1="39" y1="23" x2="59" y2="15" stroke="#111318" stroke-width="6.5" stroke-linecap="round"/><line x1="39" y1="23" x2="59" y2="15" stroke="#dfd7c3" stroke-width="3.2" stroke-linecap="round"/></svg>`,
  siege: `<svg viewBox="0 0 64 64"><polygon points="15,29 28,18 45,21 44,34 26,38 15,34" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="28,18 45,21 44,29 26,28" fill="#6f7c8c" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><path d="M18 28 L28 19 L43 22" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><polygon points="17,29 26,31 25,36 16,34" fill="#e25236" stroke="#111318" stroke-width="1.8"/><rect x="33" y="14" width="7" height="5" fill="#e8b339" stroke="#111318" stroke-width="1.8"/><line x1="38" y1="20" x2="58" y2="7" stroke="#111318" stroke-width="7.5" stroke-linecap="round"/><line x1="38" y1="20" x2="58" y2="7" stroke="#dfd7c3" stroke-width="3.8" stroke-linecap="round"/><path d="M23 36 L16 46 L21 55 M38 35 L46 45 L42 55" fill="none" stroke="#111318" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M23 36 L16 46 L21 55 M38 35 L46 45 L42 55" fill="none" stroke="#465362" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M14 55h12M37 55h12" stroke="#111318" stroke-width="4" stroke-linecap="round"/></svg>`,
  squad: `<svg viewBox="0 0 64 64"><circle cx="22" cy="20" r="6" fill="#5b6878" stroke="#111318" stroke-width="2.5"/><circle cx="42" cy="20" r="6" fill="#465362" stroke="#111318" stroke-width="2.5"/><circle cx="32" cy="25" r="7" fill="#6f7c8c" stroke="#111318" stroke-width="2.5"/><path d="M28 22 L36 22" stroke="#2cf6ff" stroke-width="2.5"/><path d="M14 48 L18 32 L46 32 L50 48 Z" fill="#e25236" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M19 33 L45 33" stroke="#dfd7c3" stroke-width="1.5"/></svg>`,
};

export class HUDController {
  constructor(overlayCanvas, callbacks = {}) {
    this.overlayCanvas = overlayCanvas;
    this.overlayCtx = overlayCanvas.getContext('2d');
    this.cb = callbacks;

    this.activeTab = 'structures';
    this._builtTab = null;
    this._cards = new Map();

    // Cached DOM refs
    this.appEl = document.getElementById('app');
    this.clockEl = document.getElementById('match-clock');
    this.alertBtn = document.getElementById('alert-ticker');
    this.alertTextEl = document.getElementById('alert-text');
    this.btnSpeed = document.getElementById('btn-speed');
    this.btnPause = document.getElementById('btn-pause');
    this.btnMute = document.getElementById('btn-mute');
    this.btnHelp = document.getElementById('btn-help');
    this.btnMenu = document.getElementById('btn-menu');

    this.modeBanner = document.getElementById('mode-banner');
    this.modeBannerText = document.getElementById('mode-banner-text');

    this.debugPanel = document.getElementById('debug-panel');
    this.debugText = document.getElementById('debug-text');

    this.creditsEl = document.getElementById('credits-value');
    this.storageFillEl = document.getElementById('storage-fill');
    this.storageTextEl = document.getElementById('storage-text');
    this.lowPowerBanner = document.getElementById('low-power-banner');

    this.powerSegmentsEl = document.getElementById('power-segments');
    this.powerReadoutEl = document.getElementById('power-readout');
    this._powerSegNodes = [];

    this.productionGrid = document.getElementById('production-grid');
    this.btnRepair = document.getElementById('btn-repair');
    this.btnSell = document.getElementById('btn-sell');
    this.btnCancelBuild = document.getElementById('btn-cancel-build');

    // Inspector card
    this.inspectorCard = document.getElementById('inspector-card');
    this.inspectorEmblem = document.getElementById('inspector-emblem');
    this.inspectorName = document.getElementById('inspector-name');
    this.inspectorSub = document.getElementById('inspector-sub');
    this.inspectorKills = document.getElementById('inspector-kills');
    this.inspectorRad = document.getElementById('inspector-rad');
    this.inspectorPower = document.getElementById('inspector-power');
    this.inspectorHpFill = document.getElementById('inspector-hp-fill');
    this.inspectorHpText = document.getElementById('inspector-hp-text');
    this.inspectorCargoRow = document.getElementById('inspector-cargo-row');
    this.inspectorCargoFill = document.getElementById('inspector-cargo-fill');
    this.inspectorCargoText = document.getElementById('inspector-cargo-text');
    this.inspectorSquadStrip = document.getElementById('inspector-squad-strip');

    this.cmdAttackMove = document.getElementById('cmd-attack-move');
    this.cmdStop = document.getElementById('cmd-stop');
    this.cmdReturn = document.getElementById('cmd-return');
    this.cmdRally = document.getElementById('cmd-rally');

    this._lastInspectorKey = '';
    this._lastSquadKey = '';

    this._initStaticChrome();
    this._bindEvents();
    this._rebuildTabGrid('structures');
  }

  _initStaticChrome() {
    // Tab icons
    for (const tab of ['structures', 'droids', 'vehicles']) {
      const el = document.getElementById(`tab-icon-${tab}`);
      if (el) el.innerHTML = TAB_SVGS[tab];
    }

    // Power segments (bottom -> top)
    if (this.powerSegmentsEl) {
      this.powerSegmentsEl.replaceChildren();
      for (let i = 0; i < POWER_SEGMENT_COUNT; i++) {
        const seg = document.createElement('div');
        seg.className = 'power-seg';
        this.powerSegmentsEl.appendChild(seg);
        this._powerSegNodes.push(seg);
      }
    }
  }

  _bindEvents() {
    // Build tabs
    for (const btn of document.querySelectorAll('.build-tab')) {
      btn.addEventListener('click', () => {
        const tab = btn.dataset.tab;
        if (!tab) return;
        this.setTab(tab);
        this.cb.onUiClick?.();
      });
    }

    this.alertBtn?.addEventListener('click', () => {
      this.cb.onJumpToAlert?.();
    });
    this.btnSpeed?.addEventListener('click', () => this.cb.onCycleSpeed?.());
    this.btnPause?.addEventListener('click', () => this.cb.onTogglePause?.());
    this.btnMute?.addEventListener('click', () => this.cb.onToggleMute?.());
    this.btnHelp?.addEventListener('click', () => this.cb.onOpenHelp?.());
    this.btnMenu?.addEventListener('click', () => this.cb.onOpenMenu?.());

    this.btnRepair?.addEventListener('click', () => this.cb.onToggleRepairMode?.());
    this.btnSell?.addEventListener('click', () => this.cb.onToggleSellMode?.());
    this.btnCancelBuild?.addEventListener('click', () => this.cb.onCancelActiveQueue?.());

    this.cmdAttackMove?.addEventListener('click', () => this.cb.onCommandAttackMove?.());
    this.cmdStop?.addEventListener('click', () => this.cb.onCommandStop?.());
    this.cmdReturn?.addEventListener('click', () => this.cb.onCommandReturnCargo?.());
    this.cmdRally?.addEventListener('click', () => this.cb.onCommandRallyMode?.());
  }

  setFactionTheme(factionId) {
    const pal = PALETTE.factions[factionId] || PALETTE.factions.ironbloom;
    document.documentElement.style.setProperty('--faction-primary', pal.primaryHex);
    document.documentElement.style.setProperty('--faction-secondary', pal.secondaryHex);
  }

  setTab(tab) {
    this.activeTab = tab;
    for (const btn of document.querySelectorAll('.build-tab')) {
      const isMatch = btn.dataset.tab === tab;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-pressed', String(isMatch));
    }
    this._rebuildTabGrid(tab);
  }

  _rebuildTabGrid(tab) {
    if (!this.productionGrid || this._builtTab === tab) return;
    this._builtTab = tab;
    this.productionGrid.replaceChildren();
    this._cards.clear();

    const items = [];
    if (tab === 'structures') {
      for (const id of BUILDING_ORDER) {
        const def = BUILDINGS[id];
        if (def && def.buildable !== false) items.push({ kind: 'building', def });
      }
    } else {
      const wantCat = tab === 'droids' ? 'droid' : 'vehicle';
      for (const id of UNIT_ORDER) {
        const def = UNITS[id];
        if (def && def.category === wantCat) items.push({ kind: 'unit', def });
      }
    }

    for (const { kind, def } of items) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'prod-card';
      btn.dataset.kind = kind;
      btn.dataset.type = def.id;
      btn.title = `${def.name} ($${def.cost}) — ${def.desc}`;

      const progress = document.createElement('div');
      progress.className = 'prod-progress';

      const readyTag = document.createElement('span');
      readyTag.className = 'prod-ready-tag';
      readyTag.textContent = 'READY';
      readyTag.hidden = true;

      const queueBadge = document.createElement('span');
      queueBadge.className = 'prod-queue-badge';
      queueBadge.hidden = true;

      const art = document.createElement('div');
      art.className = 'prod-art';
      art.innerHTML = EMBLEM_SVGS[def.id] || '';

      const nameEl = document.createElement('div');
      nameEl.className = 'prod-name';
      nameEl.textContent = def.short || def.name;

      const meta = document.createElement('div');
      meta.className = 'prod-meta';

      const costEl = document.createElement('span');
      costEl.className = 'prod-cost';
      costEl.textContent = `$${def.cost}`;

      const powerEl = document.createElement('span');
      powerEl.className = 'prod-power';
      if (kind === 'building') {
        const pw = def.power || 0;
        powerEl.textContent = pw >= 0 ? `+${pw}⚡` : `${pw}⚡`;
        powerEl.classList.add(pw >= 0 ? 'pos' : 'neg');
      } else {
        powerEl.textContent = `${def.buildTime}s`;
      }

      meta.append(costEl, powerEl);
      btn.append(progress, readyTag, queueBadge, art, nameEl, meta);

      btn.addEventListener('click', () => {
        this.cb.onProductionClick?.(kind, def.id);
      });
      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        this.cb.onProductionRightClick?.(kind, def.id);
      });

      this.productionGrid.appendChild(btn);
      this._cards.set(`${kind}:${def.id}`, {
        btn,
        progress,
        readyTag,
        queueBadge,
        costEl,
        def,
        kind,
      });
    }
  }

  update(sim, uiState, metrics = {}) {
    if (!sim) return;
    const playerTeam = sim.playerTeam ?? 0;
    const team = sim.teams?.[playerTeam] || sim.players?.[playerTeam] || {};

    this._updateTacticalStrip(sim, uiState);
    this._updateEconomyAndPower(sim, team);
    this._updateProductionCards(sim, team, uiState);
    this._updateCursorAndModeBanner(uiState);
    this._updateInspector(sim, uiState);
    this._updateDebugPanel(sim, uiState, metrics);
  }

  _updateTacticalStrip(sim, uiState) {
    const t = Math.max(0, Math.floor(sim.time || 0));
    const mm = String(Math.floor(t / 60)).padStart(2, '0');
    const ss = String(t % 60).padStart(2, '0');
    if (this.clockEl) this.clockEl.textContent = `${mm}:${ss}`;

    const alerts = sim.alerts || [];
    const latest = alerts.length > 0 ? alerts[alerts.length - 1] : null;
    const isFresh = latest && (sim.time - (latest.time ?? 0)) < 10.0;
    if (this.alertTextEl && this.alertBtn) {
      this.alertTextEl.textContent = isFresh ? (latest.message || latest.text || 'TACTICAL ALERT') : 'ALL SYSTEMS NOMINAL';
      this.alertBtn.classList.toggle('urgent', Boolean(isFresh && (latest.type === 'attack' || latest.kind === 'attack')));
    }

    if (this.btnSpeed) {
      const spd = uiState.simSpeed || sim.speed || 1;
      this.btnSpeed.textContent = `${spd}×`;
      this.btnSpeed.classList.toggle('active', spd > 1);
    }
    if (this.btnPause) {
      const paused = Boolean(uiState.paused || sim.paused);
      this.btnPause.textContent = paused ? 'RESUME' : 'PAUSE';
      this.btnPause.setAttribute('aria-pressed', String(paused));
    }
    if (this.btnMute) {
      const muted = Boolean(uiState.muted);
      this.btnMute.textContent = muted ? 'MUTED' : 'SFX';
      this.btnMute.setAttribute('aria-pressed', String(muted));
    }
  }

  _updateEconomyAndPower(sim, team) {
    const credits = Math.floor(team.credits ?? 0);
    const storage = Math.max(1, Math.floor(team.storageCap ?? team.storage ?? 1500));

    if (this.creditsEl) {
      this.creditsEl.textContent = String(credits).padStart(5, '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    }
    if (this.storageFillEl) {
      const pct = clamp((credits / storage) * 100, 0, 100);
      this.storageFillEl.style.width = `${pct.toFixed(1)}%`;
      this.storageFillEl.classList.toggle('full', credits >= storage);
    }
    if (this.storageTextEl) {
      this.storageTextEl.textContent = `${credits}/${storage}`;
    }

    const produced = Math.max(0, Math.round(team.powerProduced ?? 20));
    const consumed = Math.max(0, Math.round(team.powerConsumed ?? 0));
    const lowPower = produced < consumed;

    if (this.lowPowerBanner) {
      this.lowPowerBanner.hidden = !lowPower;
    }
    if (this.powerReadoutEl) {
      this.powerReadoutEl.textContent = `${produced}/${consumed}`;
    }

    // Positive grid (produced >= consumed) maps to 62%..100% (green); low-power maps < 55% (amber/red only)
    let litCount;
    if (produced >= consumed) {
      if (produced === 0 && consumed === 0) {
        litCount = 0;
      } else if (consumed === 0) {
        litCount = POWER_SEGMENT_COUNT;
      } else {
        const baseGreen = Math.round(POWER_SEGMENT_COUNT * 0.62);
        const surplusRatio = clamp((produced - consumed) / Math.max(40, consumed), 0, 1);
        litCount = clamp(
          baseGreen + Math.round((POWER_SEGMENT_COUNT - baseGreen) * surplusRatio),
          baseGreen,
          POWER_SEGMENT_COUNT
        );
      }
    } else {
      const maxBrownout = Math.floor(POWER_SEGMENT_COUNT * 0.55) - 1;
      const deficitRatio = produced / Math.max(1, consumed);
      litCount = clamp(Math.round(deficitRatio * maxBrownout), produced > 0 ? 2 : 1, maxBrownout);
    }

    for (let i = 0; i < this._powerSegNodes.length; i++) {
      const seg = this._powerSegNodes[i];
      const isLit = i < litCount;
      let zone = 'red';
      if (i >= Math.floor(POWER_SEGMENT_COUNT * 0.55)) zone = 'green';
      else if (i >= Math.floor(POWER_SEGMENT_COUNT * 0.28)) zone = 'amber';
      seg.className = isLit ? `power-seg lit ${zone}` : 'power-seg';
    }
  }

  _updateProductionCards(sim, team, uiState) {
    const playerTeam = sim.playerTeam ?? 0;
    const credits = team.credits ?? 0;
    const ownedTypes = new Set();
    for (const b of sim.buildings || []) {
      if (b && !b.dead && b.hp > 0 && b.team === playerTeam) {
        ownedTypes.add(b.type);
      }
    }

    const bQueue = team.buildQueue || team.queues?.building || null;
    const readyBuilding = team.readyBuilding || bQueue?.ready || null;
    const dQueue = team.droidQueue || team.queues?.droid || null;
    const vQueue = team.vehicleQueue || team.queues?.vehicle || null;

    const readQueueInfo = (q, defId, defaultTime) => {
      if (!q) return { pct: 0, count: 0 };
      if (Array.isArray(q)) {
        let count = 0;
        for (const item of q) {
          if ((item.type || item.id || item) === defId) count++;
        }
        let pct = 0;
        const head = q[0];
        if (head && (head.type || head.id || head) === defId) {
          const rem = head.remaining ?? head.timeLeft;
          const tot = head.total ?? head.buildTime ?? defaultTime;
          const prog = head.progress != null ? head.progress : rem != null ? Math.max(0, tot - rem) : 0;
          pct = clamp(prog / Math.max(0.01, tot), 0, 1) * 100;
        }
        return { pct, count };
      }
      const activeType = q.active?.type ?? q.type;
      let pct = 0;
      if (activeType === defId) {
        const prog = q.active?.progress ?? q.progress ?? 0;
        const tot = q.active?.total ?? q.total ?? defaultTime;
        pct = clamp(prog / Math.max(0.01, tot), 0, 1) * 100;
      }
      let count = 0;
      if (Array.isArray(q.items)) {
        count = q.items.filter((item) => (item.type || item) === defId).length;
      } else if (typeof q.countOf === 'function') {
        count = q.countOf(defId);
      } else if (activeType === defId) {
        count = q.count || 1;
      }
      return { pct, count };
    };

    for (const entry of this._cards.values()) {
      const { btn, progress, readyTag, queueBadge, costEl, def, kind } = entry;
      const prereqsMet = (def.prereq || []).every((p) => ownedTypes.has(p));
      const affordable = credits >= def.cost;

      let pct = 0;
      let count = 0;
      let isReady = false;

      if (kind === 'building') {
        if (readyBuilding === def.id) {
          isReady = true;
          pct = 100;
        } else {
          const info = readQueueInfo(bQueue, def.id, def.buildTime);
          pct = info.pct;
          count = info.count;
        }
      } else {
        const q = def.category === 'droid' ? dQueue : vQueue;
        const info = readQueueInfo(q, def.id, def.buildTime);
        pct = info.pct;
        count = info.count;
      }

      btn.disabled = !prereqsMet;
      btn.classList.toggle('locked', !prereqsMet);
      btn.classList.toggle('active-build', pct > 0 && !isReady);
      btn.classList.toggle('ready-place', isReady);
      costEl.classList.toggle('unaffordable', !affordable && !isReady && count === 0);

      progress.style.height = `${pct.toFixed(1)}%`;
      readyTag.hidden = !isReady;
      if (count > 0) {
        queueBadge.hidden = false;
        queueBadge.textContent = `×${count}`;
      } else {
        queueBadge.hidden = true;
      }
    }
  }

  _updateCursorAndModeBanner(uiState) {
    const mode = uiState.mode || 'normal';
    const placing = Boolean(uiState.placement?.active);
    const cursorMode = placing ? 'place' : mode;
    if (this.appEl) {
      this.appEl.dataset.cursor = cursorMode;
    }

    this.btnRepair?.setAttribute('aria-pressed', String(mode === 'repair'));
    this.btnSell?.setAttribute('aria-pressed', String(mode === 'sell'));

    if (this.modeBanner && this.modeBannerText) {
      if (placing) {
        const bDef = BUILDINGS[uiState.placement.type];
        this.modeBanner.hidden = false;
        this.modeBannerText.textContent = `DEPLOY: ${bDef?.name || uiState.placement.type}`;
      } else if (mode === 'attackMove') {
        this.modeBanner.hidden = false;
        this.modeBannerText.textContent = 'ATTACK-MOVE TARGET';
      } else if (mode === 'rally') {
        this.modeBanner.hidden = false;
        this.modeBannerText.textContent = 'SET PRODUCTION RALLY POINT';
      } else if (mode === 'repair') {
        this.modeBanner.hidden = false;
        this.modeBannerText.textContent = 'REPAIR STRUCTURE';
      } else if (mode === 'sell') {
        this.modeBanner.hidden = false;
        this.modeBannerText.textContent = 'SELL STRUCTURE (50% REFUND)';
      } else {
        this.modeBanner.hidden = true;
      }
    }
  }

  _updateInspector(sim, uiState) {
    const ids = uiState.selectedIds || [];
    if (!ids.length) {
      this.inspectorCard.hidden = true;
      this._lastInspectorKey = '';
      this._lastSquadKey = '';
      return;
    }

    const selectedUnits = [];
    const selectedBuildings = [];
    const idSet = new Set(ids);

    for (const u of sim.units || []) {
      if (u && !u.dead && u.hp > 0 && idSet.has(u.id)) selectedUnits.push(u);
    }
    for (const b of sim.buildings || []) {
      if (b && !b.dead && b.hp > 0 && idSet.has(b.id)) selectedBuildings.push(b);
    }

    const entities = selectedUnits.length > 0 ? selectedUnits : selectedBuildings;
    if (!entities.length) {
      this.inspectorCard.hidden = true;
      this._lastInspectorKey = '';
      this._lastSquadKey = '';
      return;
    }

    this.inspectorCard.hidden = false;
    const primary = entities[0];
    const isBuilding = selectedUnits.length === 0;
    const def = isBuilding ? BUILDINGS[primary.type] : UNITS[primary.type];
    const multi = entities.length > 1;

    const emblemKey = multi && selectedUnits.length > 1 ? 'squad' : primary.type;
    if (this._lastInspectorKey !== emblemKey) {
      this._lastInspectorKey = emblemKey;
      this.inspectorEmblem.innerHTML = EMBLEM_SVGS[emblemKey] || EMBLEM_SVGS.squad;
    }

    if (multi) {
      this.inspectorName.textContent = `${entities.length} × ${isBuilding ? 'STRUCTURES' : 'COMBAT SQUAD'}`;
      this.inspectorSub.textContent = 'GROUP SELECTION';
    } else {
      this.inspectorName.textContent = (def?.name || primary.type).toUpperCase();
      this.inspectorSub.textContent = this._formatEntityState(primary, isBuilding);
    }

    let totalHp = 0;
    let totalMaxHp = 0;
    let totalKills = 0;
    let anyRad = false;
    let anyCorrosion = false;
    let anyLowPower = false;

    for (const e of entities) {
      totalHp += Math.max(0, e.hp || 0);
      totalMaxHp += Math.max(1, e.maxHp || def?.hp || 100);
      totalKills += e.kills || 0;
      if (e.takingRad || e.takingRadDamage || e.radExposure > 0 || e.irradiated) anyRad = true;
      if (e.corroding || (e.corrosion ?? 0) > 0) anyCorrosion = true;
      if (e.lowPower || e.powered === false) anyLowPower = true;
    }

    const hpRatio = clamp(totalHp / Math.max(1, totalMaxHp), 0, 1);
    this.inspectorHpFill.style.width = `${(hpRatio * 100).toFixed(1)}%`;
    this.inspectorHpFill.className = 'bar-fill hp-fill' + (hpRatio < 0.3 ? ' crit' : hpRatio < 0.6 ? ' warn' : '');
    this.inspectorHpText.textContent = `${Math.ceil(totalHp)} / ${Math.ceil(totalMaxHp)}`;

    // Harvester Cargo Bar
    const harv = !multi && !isBuilding && primary.type === 'harvester' ? primary : null;
    if (harv) {
      const cap = Math.max(1, harv.cargoCapacity || def?.cargoCapacity || 35);
      const cargo = Math.max(0, harv.cargo || 0);
      const voltaic = harv.cargoVariant === 2 || (harv.cargoVoltaic || 0) > (harv.cargoViridian || 0) || harv.dominantVariant === 'voltaic';
      this.inspectorCargoRow.hidden = false;
      this.inspectorCargoFill.style.width = `${clamp((cargo / cap) * 100, 0, 100).toFixed(1)}%`;
      this.inspectorCargoFill.className = voltaic ? 'bar-fill cargo-fill voltaic' : 'bar-fill cargo-fill';
      this.inspectorCargoText.textContent = `${Math.floor(cargo)} / ${cap}`;
    } else {
      this.inspectorCargoRow.hidden = true;
    }

    this.inspectorKills.hidden = totalKills <= 0;
    this.inspectorKills.textContent = `KILLS ${totalKills}`;
    this.inspectorRad.hidden = !(anyRad || anyCorrosion);
    if (anyRad && anyCorrosion) {
      this.inspectorRad.textContent = 'RAD / CORROSION';
    } else if (anyCorrosion) {
      this.inspectorRad.textContent = 'CORROSION';
    } else if (anyRad) {
      this.inspectorRad.textContent = 'RAD HAZARD';
    }
    this.inspectorPower.hidden = !anyLowPower;

    // Multi-select squad chip summary (cached by summary key so DOM isn't rebuilt at 60 FPS)
    if (multi) {
      const counts = new Map();
      for (const e of entities) {
        counts.set(e.type, (counts.get(e.type) || 0) + 1);
      }
      let squadKey = '';
      for (const [type, cnt] of counts) {
        squadKey += `${type}:${cnt}|`;
      }
      this.inspectorSquadStrip.hidden = false;
      if (squadKey !== this._lastSquadKey) {
        this._lastSquadKey = squadKey;
        this.inspectorSquadStrip.replaceChildren();
        for (const [type, cnt] of counts) {
          const chip = document.createElement('span');
          chip.className = 'squad-chip';
          const short = (UNITS[type]?.short || BUILDINGS[type]?.short || type).toUpperCase();
          chip.textContent = `${cnt}× ${short}`;
          this.inspectorSquadStrip.appendChild(chip);
        }
      }
    } else {
      this.inspectorSquadStrip.hidden = true;
      this._lastSquadKey = '';
    }

    const playerTeam = sim.playerTeam ?? 0;
    const isOwn = primary.team === playerTeam;
    const hasUnits = isOwn && selectedUnits.length > 0;
    const hasHarv = isOwn && selectedUnits.some((u) => u.type === 'harvester');
    const hasProdBuilding = isOwn && isBuilding && selectedBuildings.some((b) => b.type === 'droidbay' || b.type === 'factory');

    this.cmdAttackMove.hidden = !hasUnits;
    this.cmdStop.hidden = !hasUnits;
    this.cmdReturn.hidden = !hasHarv;
    this.cmdRally.hidden = !hasProdBuilding;
  }

  _formatEntityState(entity, isBuilding) {
    if (isBuilding) {
      if (entity.repairing) return 'REPAIRING';
      if (entity.lowPower) return 'OFFLINE — LOW POWER';
      return 'OPERATIONAL';
    }
    const state = String(entity.state || 'idle').replace(/_/g, ' ').toUpperCase();
    return state;
  }

  _updateDebugPanel(sim, uiState, metrics) {
    if (!this.debugPanel || !this.debugText) return;
    this.debugPanel.hidden = !uiState.showDebug;
    if (!uiState.showDebug) return;

    const units = sim.units?.length || 0;
    const buildings = sim.buildings?.length || 0;
    const fps = metrics.fps ? metrics.fps.toFixed(1) : '60.0';
    const simMs = metrics.simMs ? metrics.simMs.toFixed(2) : '0.00';
    const renderMs = metrics.renderMs ? metrics.renderMs.toFixed(2) : '0.00';
    this.debugText.textContent =
      `FPS: ${fps}\n` +
      `SIM: ${simMs} ms | RENDER: ${renderMs} ms\n` +
      `UNITS: ${units} | BUILDINGS: ${buildings}\n` +
      `TICK: ${sim.tick || 0} | MAP: ${sim.map?.id || sim.mapId || 'rustbasin'}\n` +
      `CAM: (${(metrics.camX || 0).toFixed(1)}, ${(metrics.camZ || 0).toFixed(1)}) H=${(metrics.camH || 0).toFixed(1)}`;
  }

  renderOverlay(sim, camera, uiState, timeSec = 0) {
    const canvas = this.overlayCanvas;
    const ctx = this.overlayCtx;
    if (!canvas || !ctx || !camera) return;

    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const viewProj = camera.viewProj;
    if (viewProj && sim) {
      this._drawEntityOverlays(ctx, sim, uiState, viewProj, w, h);
      this._drawOrderMarkers(ctx, uiState, viewProj, w, h, timeSec);
      this._drawFloatingPopups(ctx, sim, viewProj, w, h);
    }

    // Marquee selection box
    const box = uiState.marquee;
    if (box && box.active) {
      const x = Math.min(box.x0, box.x1);
      const y = Math.min(box.y0, box.y1);
      const bw = Math.abs(box.x1 - box.x0);
      const bh = Math.abs(box.y1 - box.y0);

      ctx.fillStyle = 'rgba(139, 255, 84, 0.14)';
      ctx.fillRect(x, y, bw, bh);

      ctx.strokeStyle = '#111318';
      ctx.lineWidth = 4;
      ctx.strokeRect(x, y, bw, bh);

      ctx.strokeStyle = '#a8ff4a';
      ctx.lineWidth = 2;
      ctx.strokeRect(x, y, bw, bh);
    }

    ctx.restore();
  }

  _drawEntityOverlays(ctx, sim, uiState, viewProj, w, h) {
    const selectedSet = new Set(uiState.selectedIds || []);
    const groupLookup = uiState.unitToGroup || new Map();
    const playerTeam = sim.playerTeam ?? 0;

    // Draw control group badges & micro HP bars for selected / damaged units
    for (const u of sim.units || []) {
      if (!u || u.dead || u.hp <= 0) continue;
      const wx = u.wx ?? u.x ?? 0;
      const wz = u.wz ?? u.z ?? 0;
      if (u.team !== playerTeam && sim.fog) {
        const visible = typeof sim.fog.isWorldVisible === 'function'
          ? sim.fog.isWorldVisible(wx, wz)
          : true;
        if (!visible) continue;
      }

      const isSelected = selectedSet.has(u.id);
      const groupNum = groupLookup.get(u.id);
      const maxHp = u.maxHp || UNITS[u.type]?.hp || 100;
      const damaged = u.hp < maxHp * 0.99;
      const hasRad = Boolean(u.takingRad || u.takingRadDamage || u.irradiated || u.corroding || (u.corrosion ?? 0) > 0);
      if (!isSelected && !groupNum && !damaged && !hasRad) continue;

      const wy = (u.wy ?? u.y ?? 0) + 1.8;
      const scr = projectToScreen(wx, wy, wz, viewProj, w, h);
      if (!scr || !scr.visible) continue;

      if (isSelected || damaged || hasRad) {
        const bw = u.type === 'harvester' || u.type === 'siege' ? 34 : 26;
        const bx = Math.round(scr.x - bw / 2);
        const by = Math.round(scr.y - 12);
        const ratio = clamp(u.hp / maxHp, 0, 1);
        ctx.fillStyle = '#111318';
        ctx.fillRect(bx - 1, by - 1, bw + 2, 6);
        if (u.team !== playerTeam) {
          ctx.fillStyle = '#e25236';
        } else {
          ctx.fillStyle = ratio > 0.55 ? '#8bff54' : ratio > 0.25 ? '#f5c438' : '#ff463d';
        }
        ctx.fillRect(bx, by, Math.round(bw * ratio), 4);

        if (hasRad) {
          const rx = bx + bw + 5;
          const ry = by + 2;
          ctx.fillStyle = '#a8ff4a';
          ctx.strokeStyle = '#111318';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(rx, ry - 4);
          ctx.lineTo(rx + 4, ry);
          ctx.lineTo(rx, ry + 4);
          ctx.lineTo(rx - 4, ry);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        }
      }

      if (groupNum) {
        ctx.font = 'bold 10px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const gx = Math.round(scr.x - 18);
        const gy = Math.round(scr.y - 12);
        ctx.fillStyle = '#111318';
        ctx.fillRect(gx - 6, gy - 6, 12, 12);
        ctx.strokeStyle = '#f5c438';
        ctx.lineWidth = 1.2;
        ctx.strokeRect(gx - 6, gy - 6, 12, 12);
        ctx.fillStyle = '#f5c438';
        ctx.fillText(String(groupNum), gx, gy + 0.5);
      }
    }

    // Selected / damaged building health bar + rally line
    for (const b of sim.buildings || []) {
      if (!b || b.dead || b.hp <= 0) continue;
      if (b.team !== playerTeam && sim.fog) {
        const btx = b.tx ?? Math.floor((b.wx ?? b.x ?? 0) / TILE_SIZE);
        const btz = b.tz ?? Math.floor((b.wz ?? b.z ?? 0) / TILE_SIZE);
        const bwTiles = b.w ?? 2;
        const bhTiles = b.h ?? 2;
        let explored = true;
        if (typeof sim.fog.isFootprintExplored === 'function') {
          explored = sim.fog.isFootprintExplored(btx, btz, bwTiles, bhTiles);
        } else if (typeof sim.fog.isExplored === 'function') {
          explored = false;
          for (let dz = 0; dz < bhTiles && !explored; dz++) {
            for (let dx = 0; dx < bwTiles; dx++) {
              if (sim.fog.isExplored(btx + dx, btz + dz)) {
                explored = true;
                break;
              }
            }
          }
        }
        if (!explored) continue;
      }

      const isSelected = selectedSet.has(b.id);
      const maxHp = b.maxHp || BUILDINGS[b.type]?.hp || 500;
      const damaged = b.hp < maxHp * 0.99;
      if (!isSelected && !damaged) continue;

      const wx = b.wx ?? b.x ?? 0;
      const wy = (b.wy ?? b.y ?? 0) + 3.0;
      const wz = b.wz ?? b.z ?? 0;
      const scr = projectToScreen(wx, wy, wz, viewProj, w, h);
      if (scr && scr.visible) {
        const bw = 42;
        const bx = Math.round(scr.x - bw / 2);
        const by = Math.round(scr.y - 10);
        const ratio = clamp(b.hp / maxHp, 0, 1);
        ctx.fillStyle = '#111318';
        ctx.fillRect(bx - 1, by - 1, bw + 2, 7);
        if (b.team !== playerTeam) {
          ctx.fillStyle = '#e25236';
        } else {
          ctx.fillStyle = ratio > 0.55 ? '#8bff54' : ratio > 0.25 ? '#f5c438' : '#ff463d';
        }
        ctx.fillRect(bx, by, Math.round(bw * ratio), 5);
      }

      const rally = b.rallyPoint || b.rally;
      if (isSelected && b.team === playerTeam && rally) {
        const startScr = projectToScreen(wx, b.y ?? b.wy ?? 0.4, wz, viewProj, w, h);
        const endScr = projectToScreen(rally.x ?? rally.wx, 0.3, rally.z ?? rally.wz, viewProj, w, h);
        if (startScr && endScr) {
          ctx.save();
          ctx.setLineDash([6, 4]);
          ctx.strokeStyle = '#111318';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(startScr.x, startScr.y);
          ctx.lineTo(endScr.x, endScr.y);
          ctx.stroke();

          ctx.strokeStyle = '#f5c438';
          ctx.lineWidth = 2;
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = '#f5c438';
          ctx.strokeStyle = '#111318';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(endScr.x, endScr.y, 5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  }

  _drawOrderMarkers(ctx, uiState, viewProj, w, h, timeSec) {
    const markers = uiState.orderMarkers || [];
    for (let i = markers.length - 1; i >= 0; i--) {
      const m = markers[i];
      const age = timeSec - m.bornAt;
      if (age > 0.85) {
        markers.splice(i, 1);
        continue;
      }
      const t = clamp(age / 0.85, 0, 1);
      const scr = projectToScreen(m.wx, m.wy ?? 0.2, m.wz, viewProj, w, h);
      if (!scr || !scr.visible) continue;

      const color = m.kind === 'attack' ? '#ff463d' : m.kind === 'harvest' ? '#2cf6ff' : m.kind === 'rally' ? '#f5c438' : '#8bff54';
      const r = 8 + t * 20;

      ctx.save();
      ctx.globalAlpha = 1 - t;
      ctx.strokeStyle = '#111318';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(scr.x, scr.y, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Comic directional chevrons on attack/move
      for (let k = 0; k < 4; k++) {
        const ang = (k * Math.PI) / 2 + (m.kind === 'attack' ? Math.PI / 4 : 0);
        const ix = scr.x + Math.cos(ang) * (r + 3);
        const iy = scr.y + Math.sin(ang) * (r + 3);
        const ox = scr.x + Math.cos(ang) * (r + 9);
        const oy = scr.y + Math.sin(ang) * (r + 9);
        ctx.beginPath();
        ctx.moveTo(ix, iy);
        ctx.lineTo(ox, oy);
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawFloatingPopups(ctx, sim, viewProj, w, h) {
    const popups = sim.popups || sim.floatingTexts || [];
    ctx.save();
    ctx.font = '900 15px "Arial Black", "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (const p of popups) {
      const life = p.life ?? 1.2;
      const age = p.age ?? (p.maxLife ? p.maxLife - life : 0);
      const frac = p.maxLife ? clamp(age / p.maxLife, 0, 1) : clamp(1 - life / 1.4, 0, 1);
      const wx = p.wx ?? p.x ?? 0;
      const wy = (p.wy ?? p.y ?? 1.5) + frac * 2.2;
      const wz = p.wz ?? p.z ?? 0;
      const scr = projectToScreen(wx, wy, wz, viewProj, w, h);
      if (!scr || !scr.visible) continue;

      ctx.globalAlpha = clamp(1 - Math.pow(frac, 2), 0, 1);
      ctx.lineJoin = 'round';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#111318';
      ctx.strokeText(p.text, scr.x, scr.y);
      ctx.fillStyle = p.color || '#f5c438';
      ctx.fillText(p.text, scr.x, scr.y);
    }
    ctx.restore();
  }
}
