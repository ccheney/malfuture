/**
 * HUD Controller + 2D Comic Overlay Renderer (#ui-overlay).
 * Manages the 260px Command Sidebar, Vertical Power Meter, Production Cards with custom SVGs,
 * Selected Inspector Card, Top-Left Tactical Strip, and 2D screen-space popups/marquee/markers.
 */
import {
  FACTIONS,
  BUILDINGS,
  BUILDING_ORDER,
  UNITS,
  UNIT_ORDER,
  RESEARCH,
  RESEARCH_ORDER,
  POWERS,
  VETERANCY,
} from '../game/config.js';
import { PALETTE } from '../assets/palette.js';
import { TILE_SIZE, clamp, projectToScreen } from '../engine/math.js';

const POWER_SEGMENT_COUNT = 24;

const TAB_SVGS = {
  structures: `<svg viewBox="0 0 28 22"><path d="M3 19V9l5-3v4l5-4v4l6-6 6 5v10H3z" fill="currentColor" stroke="#111318" stroke-width="2" stroke-linejoin="round"/><rect x="7" y="13" width="4" height="6" fill="#111318"/><rect x="17" y="11" width="4" height="8" fill="#111318"/></svg>`,
  droids: `<svg viewBox="0 0 28 22"><rect x="9" y="2" width="10" height="7" rx="1.5" fill="currentColor" stroke="#111318" stroke-width="1.8"/><rect x="11" y="4" width="6" height="2.4" fill="#2cf6ff" stroke="#111318" stroke-width="1"/><path d="M7 10h14l-1.5 9h-3l-.8-3.5h-3.4L11.5 19h-3L7 10z" fill="currentColor" stroke="#111318" stroke-width="1.8" stroke-linejoin="round"/><path d="M18 12h7" stroke="#111318" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  vehicles: `<svg viewBox="0 0 28 22"><path d="M3 15l2-5h6l2-3h7l3 4 2 4v3H3v-3z" fill="currentColor" stroke="#111318" stroke-width="1.8" stroke-linejoin="round"/><circle cx="8" cy="17.5" r="2.6" fill="#111318"/><circle cx="20" cy="17.5" r="2.6" fill="#111318"/><line x1="18" y1="8" x2="26" y2="6" stroke="#111318" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  research: `<svg viewBox="0 0 28 22"><path d="M11 3h6v4l4.5 9.5A2 2 0 0 1 19.7 19H8.3a2 2 0 0 1-1.8-2.5L11 7V3z" fill="currentColor" stroke="#111318" stroke-width="1.8" stroke-linejoin="round"/><line x1="9" y1="3" x2="19" y2="3" stroke="#111318" stroke-width="2.2" stroke-linecap="round"/><polygon points="9.5,14 14,11 18.5,14 17,17.5 11,17.5" fill="#2cf6ff" stroke="#111318" stroke-width="1.2"/></svg>`,
};

export const EMBLEM_SVGS = {
  yard: `<svg viewBox="0 0 64 64"><polygon points="8,38 32,26 56,38 32,50" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="8,38 32,50 32,56 8,44" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,50 56,38 56,44 32,56" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="16,32 32,20 48,32 32,40" fill="#6f7c8c" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M18 31 L32 21 L46 31" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><polygon points="24,25 32,16 40,25 32,30" fill="#e8b339" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><path d="M36 18 L52 8 L56 14" fill="none" stroke="#dfd7c3" stroke-width="2.5" stroke-linecap="round"/><circle cx="32" cy="23" r="3" fill="#3ce86e" stroke="#111318" stroke-width="1.8"/><polygon points="24,46 32,50 32,55 24,51" fill="#181d25" stroke="#111318" stroke-width="1.8"/></svg>`,
  power: `<svg viewBox="0 0 64 64"><polygon points="8,40 32,28 56,40 32,54" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="8,40 32,54 32,58 8,44" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,54 56,40 56,44 32,58" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M15 36 L17 16 L29 16 L31 34 Z" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><ellipse cx="23" cy="16" rx="6" ry="3" fill="#222933" stroke="#dfd7c3" stroke-width="2"/><path d="M33 34 L35 14 L47 14 L49 36 Z" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><ellipse cx="41" cy="14" rx="6" ry="3" fill="#222933" stroke="#dfd7c3" stroke-width="2"/><line x1="16" y1="26" x2="30" y2="26" stroke="#e8b339" stroke-width="2.5"/><line x1="34" y1="24" x2="48" y2="24" stroke="#e8b339" stroke-width="2.5"/><polygon points="33,31 25,42 31,42 29,51 39,39 33,39" fill="#a8ff4a" stroke="#111318" stroke-width="2" stroke-linejoin="round"/></svg>`,
  refinery: `<svg viewBox="0 0 64 64"><polygon points="6,41 30,27 58,41 34,55" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="6,41 34,55 34,59 6,45" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="34,55 58,41 58,45 34,59" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="10,36 26,26 42,34 26,44" fill="#6f7c8c" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="10,36 26,44 26,50 10,42" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M12 35 L26 27 L40 34" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><path d="M15 28 L15 11 L25 11 L25 26 Z" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><ellipse cx="20" cy="11" rx="5" ry="2.4" fill="#e25236" stroke="#111318" stroke-width="2"/><polygon points="36,38 52,30 52,44 36,52" fill="#181d25" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><polygon points="40,42 44,34 48,40 44,46" fill="#a8ff4a" stroke="#111318" stroke-width="1.8" stroke-linejoin="round"/><path d="M25 20 L38 20 L38 30" fill="none" stroke="#e8b339" stroke-width="2.5" stroke-linejoin="round"/></svg>`,
  silo: `<svg viewBox="0 0 64 64"><polygon points="8,42 32,30 56,42 32,56" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="8,42 32,56 32,59 8,45" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,56 56,42 56,45 32,59" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M13 21 L13 42 A9 4.5 0 0 0 31 42 L31 21 Z" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><ellipse cx="22" cy="21" rx="9" ry="4.5" fill="#6f7c8c" stroke="#111318" stroke-width="2.5"/><path d="M15 20 A8 3.6 0 0 1 29 20" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><rect x="19" y="27" width="6" height="12" rx="2" fill="#a8ff4a" stroke="#111318" stroke-width="1.8"/><path d="M34 24 L34 45 A9 4.5 0 0 0 52 45 L52 24 Z" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><ellipse cx="43" cy="24" rx="9" ry="4.5" fill="#6f7c8c" stroke="#111318" stroke-width="2.5"/><path d="M36 23 A8 3.6 0 0 1 50 23" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><rect x="40" y="30" width="6" height="12" rx="2" fill="#2cf6ff" stroke="#111318" stroke-width="1.8"/><path d="M27 30 L38 33" stroke="#e8b339" stroke-width="3" stroke-linecap="round"/></svg>`,
  droidbay: `<svg viewBox="0 0 64 64"><polygon points="8,42 32,28 56,42 32,56" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="10,41 16,22 32,14 48,22 54,41 32,52" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,14 48,22 54,41 32,52" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="16,22 32,14 48,22 32,30" fill="#6f7c8c" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M18 22 L32 15 L46 22" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><polygon points="22,33 32,38 32,50 22,45" fill="#181d25" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><polygon points="32,38 42,33 42,45 32,50" fill="#111318" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><path d="M13 24 L13 11 L51 11 L51 24" fill="none" stroke="#e25236" stroke-width="3" stroke-linejoin="round"/><rect x="26" y="21" width="12" height="4" fill="#2cf6ff" stroke="#111318" stroke-width="1.8"/><line x1="23" y1="47" x2="31" y2="51" stroke="#e8b339" stroke-width="2.2"/></svg>`,
  factory: `<svg viewBox="0 0 64 64"><polygon points="6,41 30,27 58,41 34,55" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="6,41 34,55 34,58 6,44" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="34,55 58,41 58,44 34,58" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="10,38 10,23 22,16 32,22 32,16 44,10 54,18 54,39 34,51" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="34,51 54,39 54,18 34,29" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="10,23 22,16 32,22 20,29" fill="#6f7c8c" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><polygon points="22,29 32,22 44,10 54,18 34,29" fill="#6f7c8c" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><path d="M12 23 L22 17 M34 28 L52 18" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><polygon points="14,32 30,41 30,50 14,41" fill="#181d25" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><line x1="15" y1="30" x2="29" y2="38" stroke="#e8b339" stroke-width="2.5"/><path d="M38 35 L48 29 M38 40 L48 34" stroke="#e25236" stroke-width="2.2" stroke-linecap="round"/></svg>`,
  tech: `<svg viewBox="0 0 64 64"><polygon points="10,44 32,32 54,44 32,57" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="10,44 32,57 32,60 10,47" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,57 54,44 54,47 32,60" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="20,45 27,22 32,19 32,50" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,50 32,19 37,22 44,45" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="29,21 32,5 35,21" fill="#dfd7c3" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><ellipse cx="32" cy="18" rx="18" ry="5.5" fill="none" stroke="#111318" stroke-width="4.5"/><ellipse cx="32" cy="18" rx="18" ry="5.5" fill="none" stroke="#2cf6ff" stroke-width="2.2"/><circle cx="32" cy="18" r="3.5" fill="#c6ffff" stroke="#111318" stroke-width="1.8"/><path d="M18 46 L23 36 M46 46 L41 36" stroke="#e25236" stroke-width="2.5" stroke-linecap="round"/></svg>`,
  turret: `<svg viewBox="0 0 64 64"><polygon points="12,44 32,33 52,44 32,56" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="12,44 32,56 32,59 12,47" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,56 52,44 52,47 32,59" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="17,42 22,30 42,30 47,42 32,50" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="20,25 32,18 44,25 42,34 32,38 22,34" fill="#6f7c8c" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M22 25 L32 19 L42 25" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><path d="M23 31 L32 35 L41 31" fill="none" stroke="#e8b339" stroke-width="2.4"/><line x1="39" y1="22" x2="57" y2="14" stroke="#111318" stroke-width="6" stroke-linecap="round"/><line x1="39" y1="22" x2="57" y2="14" stroke="#dfd7c3" stroke-width="3" stroke-linecap="round"/><line x1="42" y1="28" x2="59" y2="20" stroke="#111318" stroke-width="6" stroke-linecap="round"/><line x1="42" y1="28" x2="59" y2="20" stroke="#dfd7c3" stroke-width="3" stroke-linecap="round"/><circle cx="31" cy="27" r="2.2" fill="#e25236" stroke="#111318" stroke-width="1.4"/></svg>`,
  obelisk: `<svg viewBox="0 0 64 64"><polygon points="12,46 32,35 52,46 32,58" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="12,46 32,58 32,60 12,48" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,58 52,46 52,48 32,60" fill="#222933" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="20,46 27,18 32,15 32,52" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,52 32,15 37,18 44,46" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><line x1="32" y1="16" x2="32" y2="51" stroke="#dfd7c3" stroke-width="1.5"/><polygon points="27,18 32,5 37,18 32,22" fill="#2cf6ff" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><polygon points="29,16 32,8 35,16" fill="#c6ffff"/><path d="M32 6 L48 14 L41 21 L52 26" fill="none" stroke="#2cf6ff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  radar: `<svg viewBox="0 0 64 64"><polygon points="10,44 32,32 54,44 32,57" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="10,44 32,57 32,60 10,47" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,57 54,44 54,47 32,60" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="21,44 26,28 38,28 43,44 32,50" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M16 20 A16 14 0 0 0 46 24 L32 30 Z" fill="#6f7c8c" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><ellipse cx="31" cy="21" rx="15" ry="7" transform="rotate(-14 31 21)" fill="#dfd7c3" stroke="#111318" stroke-width="2.5"/><ellipse cx="31" cy="21" rx="9" ry="4" transform="rotate(-14 31 21)" fill="#465362" stroke="#111318" stroke-width="1.6"/><line x1="31" y1="21" x2="38" y2="9" stroke="#111318" stroke-width="3" stroke-linecap="round"/><circle cx="39" cy="8" r="3" fill="#2cf6ff" stroke="#111318" stroke-width="1.8"/><path d="M44 10 A12 12 0 0 1 52 19 M48 6 A17 17 0 0 1 57 18" fill="none" stroke="#2cf6ff" stroke-width="2" stroke-linecap="round"/></svg>`,
  repairbay: `<svg viewBox="0 0 64 64"><polygon points="7,42 32,29 57,42 32,56" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="7,42 32,56 32,59 7,45" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,56 57,42 57,45 32,59" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="17,42 32,34 47,42 32,50" fill="#222933" stroke="#111318" stroke-width="2"/><path d="M26 42h12M32 38v8" stroke="#e8b339" stroke-width="3" stroke-linecap="round"/><path d="M14 40 L14 14 L34 14 L39 22" fill="none" stroke="#111318" stroke-width="6" stroke-linejoin="round" stroke-linecap="round"/><path d="M14 40 L14 14 L34 14 L39 22" fill="none" stroke="#dfd7c3" stroke-width="2.8" stroke-linejoin="round" stroke-linecap="round"/><rect x="10" y="25" width="8" height="14" fill="#e8b339" stroke="#111318" stroke-width="2"/><polygon points="36,22 43,22 40,29" fill="#e25236" stroke="#111318" stroke-width="1.8"/><path d="M40 30 L45 34 M40 30 L35 35" stroke="#2cf6ff" stroke-width="2" stroke-linecap="round"/></svg>`,
  sam: `<svg viewBox="0 0 64 64"><polygon points="12,44 32,33 52,44 32,56" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="12,44 32,56 32,59 12,47" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,56 52,44 52,47 32,59" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="20,42 24,30 40,30 44,42 32,48" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><g transform="rotate(-24 32 26)"><rect x="16" y="16" width="14" height="16" rx="2" fill="#6f7c8c" stroke="#111318" stroke-width="2.4"/><rect x="34" y="16" width="14" height="16" rx="2" fill="#465362" stroke="#111318" stroke-width="2.4"/><circle cx="20" cy="21" r="2.2" fill="#e25236" stroke="#111318" stroke-width="1.2"/><circle cx="26" cy="21" r="2.2" fill="#e25236" stroke="#111318" stroke-width="1.2"/><circle cx="20" cy="27" r="2.2" fill="#f5c438" stroke="#111318" stroke-width="1.2"/><circle cx="26" cy="27" r="2.2" fill="#f5c438" stroke="#111318" stroke-width="1.2"/><circle cx="38" cy="21" r="2.2" fill="#e25236" stroke="#111318" stroke-width="1.2"/><circle cx="44" cy="21" r="2.2" fill="#e25236" stroke="#111318" stroke-width="1.2"/></g></svg>`,
  helipad: `<svg viewBox="0 0 64 64"><polygon points="8,40 32,27 56,40 32,54" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="8,40 32,54 32,58 8,44" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,54 56,40 56,44 32,58" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="15,40 32,31 49,40 32,49" fill="#2f3947" stroke="#111318" stroke-width="2"/><path d="M25 38 L29 41 M35 38 L39 41 M27 40 L37 40" stroke="#f5c438" stroke-width="2.8" stroke-linecap="round"/><rect x="13" y="21" width="9" height="16" fill="#5b6878" stroke="#111318" stroke-width="2.2"/><rect x="15" y="24" width="5" height="4" fill="#2cf6ff" stroke="#111318" stroke-width="1.4"/><line x1="17" y1="21" x2="17" y2="12" stroke="#111318" stroke-width="2.5"/><circle cx="17" cy="11" r="2.4" fill="#a8ff4a" stroke="#111318" stroke-width="1.4"/><circle cx="51" cy="40" r="2.5" fill="#2cf6ff" stroke="#111318" stroke-width="1.5"/></svg>`,
  extractor: `<svg viewBox="0 0 64 64"><polygon points="8,42 32,29 56,42 32,55" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><rect x="18" y="16" width="12" height="24" fill="#5b6878" stroke="#111318" stroke-width="2.4"/><rect x="34" y="22" width="12" height="18" fill="#465362" stroke="#111318" stroke-width="2.4"/><path d="M24 16 L24 8 M40 22 L40 13" stroke="#dfd7c3" stroke-width="3" stroke-linecap="round"/><circle cx="24" cy="27" r="4" fill="#2cf6ff" stroke="#111318" stroke-width="2"/><rect x="37" y="28" width="6" height="8" fill="#f5c438" stroke="#111318" stroke-width="1.6"/></svg>`,
  hive: `<svg viewBox="0 0 64 64"><polygon points="10,44 32,33 54,44 32,56" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="16,42 21,24 43,24 48,42 32,49" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><rect x="20" y="17" width="24" height="11" rx="2" fill="#e25236" stroke="#111318" stroke-width="2.4"/><circle cx="26" cy="22" r="2.2" fill="#2cf6ff"/><circle cx="32" cy="22" r="2.2" fill="#2cf6ff"/><circle cx="38" cy="22" r="2.2" fill="#2cf6ff"/><path d="M18 12 L25 18 M32 9 L32 16 M46 12 L39 18" stroke="#f5c438" stroke-width="2.8" stroke-linecap="round"/></svg>`,
  emptower: `<svg viewBox="0 0 64 64"><polygon points="12,46 32,35 52,46 32,57" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="22,46 27,20 37,20 42,46 32,51" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><circle cx="32" cy="14" r="6" fill="#2cf6ff" stroke="#111318" stroke-width="2.4"/><circle cx="32" cy="14" r="14" fill="none" stroke="#2cf6ff" stroke-width="2.2" stroke-dasharray="5 3"/><circle cx="32" cy="14" r="20" fill="none" stroke="#c6ffff" stroke-width="1.6" stroke-dasharray="3 4"/></svg>`,
  superweapon: `<svg viewBox="0 0 64 64"><polygon points="8,44 32,31 56,44 32,58" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="8,44 32,58 32,60 8,46" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="32,58 56,44 56,46 32,60" fill="#222933" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="18,45 25,12 29,12 29,49" fill="#5b6878" stroke="#111318" stroke-width="2.4" stroke-linejoin="round"/><polygon points="35,49 35,12 39,12 46,45" fill="#465362" stroke="#111318" stroke-width="2.4" stroke-linejoin="round"/><rect x="29" y="6" width="6" height="42" fill="#2cf6ff" stroke="#111318" stroke-width="2"/><ellipse cx="32" cy="24" rx="14" ry="4.5" fill="none" stroke="#111318" stroke-width="4"/><ellipse cx="32" cy="24" rx="14" ry="4.5" fill="none" stroke="#e8b339" stroke-width="2"/><ellipse cx="32" cy="34" rx="16" ry="5" fill="none" stroke="#111318" stroke-width="4"/><ellipse cx="32" cy="34" rx="16" ry="5" fill="none" stroke="#2cf6ff" stroke-width="2"/><circle cx="32" cy="6" r="4.5" fill="#c6ffff" stroke="#111318" stroke-width="2"/></svg>`,

  harvester: `<svg viewBox="0 0 64 64"><polygon points="11,34 27,24 44,32 28,42" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="11,34 28,42 28,48 11,40" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="28,42 44,32 44,40 28,48" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="16,28 24,22 33,26 25,32" fill="#a8ff4a" stroke="#111318" stroke-width="2" stroke-linejoin="round"/><polygon points="34,26 44,21 53,27 53,38 43,43 34,37" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M36 26 L44 22 L51 27" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><polygon points="40,28 50,28 50,33 40,33" fill="#2cf6ff" stroke="#111318" stroke-width="1.8"/><polygon points="48,40 58,36 58,45 48,47" fill="#e25236" stroke="#111318" stroke-width="2" stroke-linejoin="round"/><line x1="44" y1="36" x2="52" y2="34" stroke="#e8b339" stroke-width="2.5" stroke-linecap="round"/><circle cx="19" cy="44" r="5.5" fill="#222933" stroke="#111318" stroke-width="2.5"/><circle cx="19" cy="44" r="2" fill="#6f7c8c"/><circle cx="33" cy="48" r="5.5" fill="#222933" stroke="#111318" stroke-width="2.5"/><circle cx="33" cy="48" r="2" fill="#6f7c8c"/><circle cx="46" cy="45" r="5" fill="#222933" stroke="#111318" stroke-width="2.5"/><circle cx="46" cy="45" r="1.8" fill="#6f7c8c"/></svg>`,
  droid: `<svg viewBox="0 0 64 64"><polygon points="21,11 32,7 41,11 40,22 22,22" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M23 11 L32 8 L39 11" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><rect x="25" y="14" width="13" height="4.5" rx="1" fill="#2cf6ff" stroke="#111318" stroke-width="1.8"/><polygon points="16,24 44,24 41,42 20,42" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="15,24 23,24 21,33 14,31" fill="#e25236" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><polygon points="36,24 45,24 46,32 38,33" fill="#5b6878" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><path d="M24 42 L20 56 M37 42 L42 56" stroke="#111318" stroke-width="7" stroke-linecap="round"/><path d="M24 42 L20 56 M37 42 L42 56" stroke="#5b6878" stroke-width="3.8" stroke-linecap="round"/><line x1="30" y1="33" x2="57" y2="25" stroke="#111318" stroke-width="6.5" stroke-linecap="round"/><line x1="30" y1="33" x2="57" y2="25" stroke="#dfd7c3" stroke-width="3.2" stroke-linecap="round"/><line x1="46" y1="28" x2="56" y2="25" stroke="#e8b339" stroke-width="2" stroke-linecap="round"/></svg>`,
  rocket: `<svg viewBox="0 0 64 64"><rect x="11" y="14" width="12" height="16" rx="2" fill="#e25236" stroke="#111318" stroke-width="2.4"/><rect x="41" y="14" width="12" height="16" rx="2" fill="#e25236" stroke="#111318" stroke-width="2.4"/><circle cx="17" cy="19" r="2.2" fill="#f5c438" stroke="#111318" stroke-width="1.2"/><circle cx="47" cy="19" r="2.2" fill="#f5c438" stroke="#111318" stroke-width="1.2"/><polygon points="22,12 32,8 42,12 40,23 24,23" fill="#5b6878" stroke="#111318" stroke-width="2.4" stroke-linejoin="round"/><rect x="26" y="15" width="12" height="4" fill="#f5c438" stroke="#111318" stroke-width="1.6"/><polygon points="18,24 46,24 43,43 21,43" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M25 43 L21 56 M39 43 L43 56" stroke="#111318" stroke-width="7" stroke-linecap="round"/><path d="M25 43 L21 56 M39 43 L43 56" stroke="#5b6878" stroke-width="3.8" stroke-linecap="round"/></svg>`,
  engineer: `<svg viewBox="0 0 64 64"><path d="M21 15 A11 10 0 0 1 43 15 L44 21 L20 21 Z" fill="#f5c438" stroke="#111318" stroke-width="2.4" stroke-linejoin="round"/><rect x="25" y="16" width="14" height="4" fill="#2cf6ff" stroke="#111318" stroke-width="1.6"/><polygon points="19,23 45,23 42,42 22,42" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><rect x="26" y="27" width="12" height="8" fill="#2cf6ff" stroke="#111318" stroke-width="1.8"/><path d="M26 42 L22 56 M38 42 L42 56" stroke="#111318" stroke-width="7" stroke-linecap="round"/><path d="M26 42 L22 56 M38 42 L42 56" stroke="#465362" stroke-width="3.8" stroke-linecap="round"/><path d="M40 31 L55 24" stroke="#111318" stroke-width="5.5" stroke-linecap="round"/><path d="M40 31 L55 24" stroke="#e8b339" stroke-width="2.5" stroke-linecap="round"/><circle cx="57" cy="23" r="3.2" fill="#2cf6ff" stroke="#111318" stroke-width="1.5"/></svg>`,
  purge: `<svg viewBox="0 0 64 64"><rect x="10" y="21" width="10" height="19" rx="3" fill="#3ce86e" stroke="#111318" stroke-width="2.5"/><line x1="12" y1="26" x2="18" y2="26" stroke="#dfd7c3" stroke-width="1.5"/><path d="M21 22 A11 11 0 0 1 43 22 Z" fill="#5b6878" stroke="#111318" stroke-width="2.5"/><path d="M24 17 A8 7 0 0 1 39 16" fill="none" stroke="#dfd7c3" stroke-width="1.5"/><circle cx="33" cy="17" r="4.2" fill="#a8ff4a" stroke="#111318" stroke-width="1.8"/><polygon points="19,23 44,23 42,43 21,43" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><rect x="25" y="27" width="12" height="8" rx="1.5" fill="#5b6878" stroke="#111318" stroke-width="1.8"/><path d="M25 43 L22 56 M38 43 L42 56" stroke="#111318" stroke-width="7" stroke-linecap="round"/><path d="M25 43 L22 56 M38 43 L42 56" stroke="#465362" stroke-width="3.8" stroke-linecap="round"/><line x1="33" y1="34" x2="57" y2="30" stroke="#111318" stroke-width="6.5" stroke-linecap="round"/><line x1="33" y1="34" x2="57" y2="30" stroke="#a8ff4a" stroke-width="3" stroke-linecap="round"/></svg>`,
  scout: `<svg viewBox="0 0 64 64"><polygon points="11,38 26,28 50,30 56,37 40,45 14,43" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="20,30 28,20 40,21 44,30" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M21 29 L28 21 L39 22" fill="none" stroke="#dfd7c3" stroke-width="1.8"/><polygon points="44,32 54,34 52,39 43,38" fill="#e8b339" stroke="#111318" stroke-width="2" stroke-linejoin="round"/><rect x="29" y="16" width="10" height="6" fill="#e25236" stroke="#111318" stroke-width="2"/><line x1="38" y1="18" x2="54" y2="14" stroke="#111318" stroke-width="5" stroke-linecap="round"/><line x1="38" y1="18" x2="54" y2="14" stroke="#dfd7c3" stroke-width="2.4" stroke-linecap="round"/><circle cx="19" cy="43" r="6.5" fill="#222933" stroke="#111318" stroke-width="2.5"/><circle cx="19" cy="43" r="2.3" fill="#6f7c8c"/><circle cx="43" cy="45" r="6.5" fill="#222933" stroke="#111318" stroke-width="2.5"/><circle cx="43" cy="45" r="2.3" fill="#6f7c8c"/></svg>`,
  flamer: `<svg viewBox="0 0 64 64"><polygon points="9,40 27,30 51,35 35,48" fill="#222933" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="9,40 35,48 35,53 9,45" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="14,35 28,26 47,30 34,40" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><rect x="15" y="21" width="10" height="13" rx="4" fill="#e25236" stroke="#111318" stroke-width="2.2"/><rect x="25" y="22" width="10" height="13" rx="4" fill="#f5c438" stroke="#111318" stroke-width="2.2"/><line x1="36" y1="28" x2="53" y2="23" stroke="#111318" stroke-width="6.5" stroke-linecap="round"/><line x1="36" y1="28" x2="53" y2="23" stroke="#dfd7c3" stroke-width="3" stroke-linecap="round"/><path d="M53 23 C57 18, 62 21, 59 26 C57 29, 54 27, 53 23 Z" fill="#ff6b2b" stroke="#111318" stroke-width="1.6"/></svg>`,
  tank: `<svg viewBox="0 0 64 64"><polygon points="8,41 26,31 54,35 36,48" fill="#222933" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="8,41 36,48 36,53 8,46" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="36,48 54,35 54,41 36,53" fill="#222933" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="12,35 28,25 50,29 36,40" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="12,35 36,40 36,44 12,39" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><line x1="15" y1="35" x2="35" y2="39" stroke="#e25236" stroke-width="2.2"/><polygon points="20,25 31,18 43,21 38,29 24,29" fill="#6f7c8c" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><path d="M22 25 L31 19 L41 21" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><circle cx="30" cy="23" r="2.6" fill="#e8b339" stroke="#111318" stroke-width="1.5"/><line x1="39" y1="23" x2="59" y2="15" stroke="#111318" stroke-width="6.5" stroke-linecap="round"/><line x1="39" y1="23" x2="59" y2="15" stroke="#dfd7c3" stroke-width="3.2" stroke-linecap="round"/></svg>`,
  siege: `<svg viewBox="0 0 64 64"><polygon points="15,29 28,18 45,21 44,34 26,38 15,34" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="28,18 45,21 44,29 26,28" fill="#6f7c8c" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><path d="M18 28 L28 19 L43 22" fill="none" stroke="#dfd7c3" stroke-width="1.6"/><polygon points="17,29 26,31 25,36 16,34" fill="#e25236" stroke="#111318" stroke-width="1.8"/><rect x="33" y="14" width="7" height="5" fill="#e8b339" stroke="#111318" stroke-width="1.8"/><line x1="38" y1="20" x2="58" y2="7" stroke="#111318" stroke-width="7.5" stroke-linecap="round"/><line x1="38" y1="20" x2="58" y2="7" stroke="#dfd7c3" stroke-width="3.8" stroke-linecap="round"/><path d="M23 36 L16 46 L21 55 M38 35 L46 45 L42 55" fill="none" stroke="#111318" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/><path d="M23 36 L16 46 L21 55 M38 35 L46 45 L42 55" fill="none" stroke="#465362" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M14 55h12M37 55h12" stroke="#111318" stroke-width="4" stroke-linecap="round"/></svg>`,
  gunship: `<svg viewBox="0 0 64 64"><ellipse cx="16" cy="24" rx="10" ry="3.5" fill="#2cf6ff" fill-opacity="0.35" stroke="#111318" stroke-width="2"/><ellipse cx="48" cy="24" rx="10" ry="3.5" fill="#2cf6ff" fill-opacity="0.35" stroke="#111318" stroke-width="2"/><line x1="16" y1="28" x2="48" y2="28" stroke="#111318" stroke-width="5" stroke-linecap="round"/><line x1="16" y1="28" x2="48" y2="28" stroke="#6f7c8c" stroke-width="2.5" stroke-linecap="round"/><polygon points="24,22 32,16 40,22 38,44 32,50 26,44" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="28,28 36,28 35,38 29,38" fill="#2cf6ff" stroke="#111318" stroke-width="1.8"/><polygon points="27,44 37,44 34,54 30,54" fill="#e25236" stroke="#111318" stroke-width="2"/><line x1="32" y1="48" x2="32" y2="59" stroke="#111318" stroke-width="4" stroke-linecap="round"/><line x1="32" y1="48" x2="32" y2="59" stroke="#dfd7c3" stroke-width="1.8" stroke-linecap="round"/></svg>`,
  swarmer: `<svg viewBox="0 0 64 64"><polygon points="10,41 26,31 52,35 36,48" fill="#394452" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><rect x="16" y="23" width="26" height="12" rx="2" fill="#e25236" stroke="#111318" stroke-width="2.4"/><polygon points="16,13 24,19 20,23" fill="#2cf6ff" stroke="#111318" stroke-width="1.8"/><polygon points="30,10 37,16 32,20" fill="#f5c438" stroke="#111318" stroke-width="1.8"/><polygon points="44,14 50,20 44,23" fill="#2cf6ff" stroke="#111318" stroke-width="1.8"/><circle cx="20" cy="46" r="5" fill="#222933" stroke="#111318" stroke-width="2.4"/><circle cx="40" cy="47" r="5" fill="#222933" stroke="#111318" stroke-width="2.4"/></svg>`,
  empwalker: `<svg viewBox="0 0 64 64"><polygon points="18,22 32,14 46,22 43,35 21,35" fill="#5b6878" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><circle cx="32" cy="18" r="6" fill="#2cf6ff" stroke="#111318" stroke-width="2.2"/><circle cx="32" cy="18" r="14" fill="none" stroke="#2cf6ff" stroke-width="2" stroke-dasharray="4 3"/><path d="M23 35 L17 55 M41 35 L47 55" stroke="#111318" stroke-width="6.5" stroke-linecap="round"/><path d="M23 35 L17 55 M41 35 L47 55" stroke="#465362" stroke-width="3.2" stroke-linecap="round"/></svg>`,
  railgun: `<svg viewBox="0 0 64 64"><polygon points="8,41 26,31 54,35 36,48" fill="#222933" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><ellipse cx="30" cy="49" rx="18" ry="4" fill="none" stroke="#2cf6ff" stroke-width="2.4"/><polygon points="15,34 30,24 48,28 35,38" fill="#6f7c8c" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><line x1="34" y1="25" x2="60" y2="15" stroke="#111318" stroke-width="7" stroke-linecap="round"/><line x1="34" y1="25" x2="60" y2="15" stroke="#2cf6ff" stroke-width="2.6" stroke-linecap="round"/><line x1="35" y1="29" x2="60" y2="19" stroke="#dfd7c3" stroke-width="2.2" stroke-linecap="round"/></svg>`,

  upg_rad_shield: `<svg viewBox="0 0 64 64"><polygon points="32,8 52,16 50,37 32,56 14,37 12,16" fill="#5b6878" stroke="#111318" stroke-width="3" stroke-linejoin="round"/><polygon points="32,14 46,20 44,35 32,48 20,35 18,20" fill="#dfd7c3" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><circle cx="32" cy="30" r="6" fill="#a8ff4a" stroke="#111318" stroke-width="2"/><path d="M32 18v6M22 36l5-3M42 36l-5-3" stroke="#111318" stroke-width="2.5" stroke-linecap="round"/></svg>`,
  upg_harv_boost: `<svg viewBox="0 0 64 64"><polygon points="10,42 24,26 42,26 54,42 42,50 22,50" fill="#465362" stroke="#111318" stroke-width="2.5" stroke-linejoin="round"/><polygon points="16,42 26,30 38,30 48,42" fill="#e8b339" stroke="#111318" stroke-width="2" stroke-linejoin="round"/><polygon points="26,26 32,12 38,26" fill="#a8ff4a" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><path d="M12 18h12M8 24h10M44 18h12" stroke="#2cf6ff" stroke-width="2.6" stroke-linecap="round"/></svg>`,
  upg_armor_hp: `<svg viewBox="0 0 64 64"><polygon points="12,18 32,10 52,18 52,44 32,54 12,44" fill="#465362" stroke="#111318" stroke-width="3" stroke-linejoin="round"/><polygon points="18,23 32,17 46,23 46,41 32,47 18,41" fill="#6f7c8c" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><path d="M24 31 L32 25 L40 31 M24 38 L32 32 L40 38" fill="none" stroke="#f5c438" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  upg_voltaic_ammo: `<svg viewBox="0 0 64 64"><polygon points="18,48 36,16 48,14 46,26 28,52" fill="#5b6878" stroke="#111318" stroke-width="2.6" stroke-linejoin="round"/><polygon points="36,16 48,14 46,26" fill="#2cf6ff" stroke="#111318" stroke-width="2.2" stroke-linejoin="round"/><path d="M14 26 L26 22 L22 34 L34 30" fill="none" stroke="#2cf6ff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M40 38 L52 34 L46 46 L56 44" fill="none" stroke="#c6ffff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  upg_sensors: `<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="19" fill="#222933" stroke="#111318" stroke-width="3"/><circle cx="32" cy="32" r="12" fill="none" stroke="#2cf6ff" stroke-width="2.4"/><circle cx="32" cy="32" r="5" fill="#a8ff4a" stroke="#111318" stroke-width="2"/><path d="M32 8v10M32 46v10M8 32h10M46 32h10" stroke="#dfd7c3" stroke-width="2.8" stroke-linecap="round"/></svg>`,
  upg_sat_optics: `<svg viewBox="0 0 64 64"><rect x="24" y="24" width="16" height="16" rx="2" fill="#5b6878" stroke="#111318" stroke-width="2.5"/><rect x="6" y="26" width="15" height="12" fill="#2cf6ff" stroke="#111318" stroke-width="2.2"/><rect x="43" y="26" width="15" height="12" fill="#2cf6ff" stroke="#111318" stroke-width="2.2"/><path d="M32 40 L20 56 L44 56 Z" fill="#a8ff4a" fill-opacity="0.4" stroke="#111318" stroke-width="2"/></svg>`,
  upg_ai_telemetry: `<svg viewBox="0 0 64 64"><polygon points="32,10 52,22 52,42 32,54 12,42 12,22" fill="#182a34" stroke="#111318" stroke-width="2.8"/><circle cx="32" cy="32" r="9" fill="none" stroke="#2cf6ff" stroke-width="2.6"/><path d="M16 18 L24 24 M48 18 L40 24 M16 46 L24 40 M48 46 L40 40" stroke="#f5c438" stroke-width="2.4" stroke-linecap="round"/><circle cx="32" cy="32" r="3.5" fill="#c6ffff"/></svg>`,
  upg_swarm_ai: `<svg viewBox="0 0 64 64"><circle cx="32" cy="34" r="10" fill="#e25236" stroke="#111318" stroke-width="2.4"/><polygon points="14,18 23,14 21,24" fill="#2cf6ff" stroke="#111318" stroke-width="2"/><polygon points="41,14 50,18 43,24" fill="#2cf6ff" stroke="#111318" stroke-width="2"/><polygon points="27,48 37,48 32,58" fill="#f5c438" stroke="#111318" stroke-width="2"/></svg>`,
  upg_power_grid: `<svg viewBox="0 0 64 64"><rect x="10" y="18" width="14" height="30" rx="3" fill="#465362" stroke="#111318" stroke-width="2.5"/><rect x="40" y="18" width="14" height="30" rx="3" fill="#465362" stroke="#111318" stroke-width="2.5"/><rect x="14" y="24" width="6" height="18" fill="#a8ff4a" stroke="#111318" stroke-width="1.5"/><rect x="44" y="24" width="6" height="18" fill="#2cf6ff" stroke="#111318" stroke-width="1.5"/><polygon points="34,12 24,33 32,33 29,52 41,29 33,29" fill="#f5c438" stroke="#111318" stroke-width="2.4" stroke-linejoin="round"/></svg>`,
  emp_shockwave: `<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="22" fill="#122b36" stroke="#111318" stroke-width="3"/><circle cx="32" cy="32" r="14" fill="none" stroke="#2cf6ff" stroke-width="2.5" stroke-dasharray="4 3"/><polygon points="34,14 23,34 31,34 28,50 41,29 33,29" fill="#2cf6ff" stroke="#111318" stroke-width="2"/></svg>`,
  recon_sweep: `<svg viewBox="0 0 64 64"><circle cx="32" cy="32" r="21" fill="#182a34" stroke="#111318" stroke-width="3"/><circle cx="32" cy="32" r="13" fill="none" stroke="#2cf6ff" stroke-width="2.2" stroke-dasharray="4 3"/><path d="M32 32 L50 20 A21 21 0 0 1 52 38 Z" fill="#2cf6ff" fill-opacity="0.45"/><circle cx="32" cy="32" r="4" fill="#c6ffff" stroke="#111318" stroke-width="2"/></svg>`,
  catalyst_strike: `<svg viewBox="0 0 64 64"><polygon points="24,8 40,8 37,42 27,42" fill="#2cf6ff" stroke="#111318" stroke-width="2.5"/><polygon points="29,8 35,8 34,42 30,42" fill="#c6ffff"/><ellipse cx="32" cy="48" rx="22" ry="8" fill="#a8ff4a" fill-opacity="0.45" stroke="#111318" stroke-width="2.4"/><path d="M14 48 L22 36 M50 48 L42 36 M32 56 L32 44" stroke="#2cf6ff" stroke-width="2.6" stroke-linecap="round"/></svg>`,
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
    this.btnHarv = document.getElementById('btn-harv');
    this.btnArmy = document.getElementById('btn-army');
    this.btnHome = document.getElementById('btn-home');
    this.harvCountEl = document.getElementById('harv-count');
    this.armyCountEl = document.getElementById('army-count');
    this.orbitalPillEl = document.getElementById('orbital-status-pill');
    this.orbitalTextEl = document.getElementById('orbital-status-text');
    this.devModePill = document.getElementById('dev-mode-pill');
    this.btnTech = document.getElementById('btn-tech');
    this.btnSpeed = document.getElementById('btn-speed');
    this.btnPause = document.getElementById('btn-pause');
    this.btnMute = document.getElementById('btn-mute');
    this.btnMusic = document.getElementById('btn-music');
    this.btnMusicNext = document.getElementById('btn-music-next');
    this.musicModeBadge = document.getElementById('music-mode-badge');
    this.musicTrackTitle = document.getElementById('music-title');
    this.btnSettings = document.getElementById('btn-settings');
    this.btnHelp = document.getElementById('btn-help');
    this.btnMenu = document.getElementById('btn-menu');

    this.btnPowerEmp = document.getElementById('btn-power-emp');
    this.powerEmpStatus = document.getElementById('power-emp-status');
    this.btnPowerRecon = document.getElementById('btn-power-recon');
    this.powerReconStatus = document.getElementById('power-recon-status');
    this.btnPowerCatalyst = document.getElementById('btn-power-catalyst');
    this.powerCatalystStatus = document.getElementById('power-catalyst-status');

    this.modeBanner = document.getElementById('mode-banner');
    this.modeBannerText = document.getElementById('mode-banner-text');
    this.pauseBanner = document.getElementById('pause-banner');

    this.debugPanel = document.getElementById('debug-panel');
    this.debugText = document.getElementById('debug-text');

    this.creditsEl = document.getElementById('credits-value');
    this.alloyEl = document.getElementById('alloy-value');
    this.alloyRateEl = document.getElementById('alloy-rate');
    this.storageFillEl = document.getElementById('storage-fill');
    this.storageTextEl = document.getElementById('storage-text');
    this.lowPowerBanner = document.getElementById('low-power-banner');
    this.buildInfoCard = document.getElementById('build-info-card');
    this._infoHideTimer = null;
    this._activeInfoTrigger = null;
    this._activeInfoMeta = null;
    this._lastSim = null;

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
    this.inspectorVet = document.getElementById('inspector-vet');
    this.inspectorKills = document.getElementById('inspector-kills');
    this.inspectorRad = document.getElementById('inspector-rad');
    this.inspectorEmp = document.getElementById('inspector-emp');
    this.inspectorPower = document.getElementById('inspector-power');
    this.inspectorHpFill = document.getElementById('inspector-hp-fill');
    this.inspectorHpText = document.getElementById('inspector-hp-text');
    this.inspectorCargoRow = document.getElementById('inspector-cargo-row');
    this.inspectorCargoFill = document.getElementById('inspector-cargo-fill');
    this.inspectorCargoText = document.getElementById('inspector-cargo-text');
    this.inspectorHint = document.getElementById('inspector-hint');
    this.inspectorSquadStrip = document.getElementById('inspector-squad-strip');

    this.cmdAttackMove = document.getElementById('cmd-attack-move');
    this.cmdPatrol = document.getElementById('cmd-patrol');
    this.cmdStop = document.getElementById('cmd-stop');
    this.stanceGroup = document.getElementById('stance-group');
    this.stanceBtns = Array.from(document.querySelectorAll('.stance-btn'));
    this.cmdReturn = document.getElementById('cmd-return');
    this.cmdRally = document.getElementById('cmd-rally');
    this.cmdPowerToggle = document.getElementById('cmd-power-toggle');

    this._lastInspectorKey = '';
    this._lastSquadKey = '';

    this._initStaticChrome();
    this._bindEvents();
    this._rebuildTabGrid('structures');
  }

  _initStaticChrome() {
    // Tab icons
    for (const tab of ['structures', 'droids', 'vehicles', 'research']) {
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
    this.btnHome?.addEventListener('click', () => this.cb.onJumpHome?.());
    this.btnHarv?.addEventListener('click', () => this.cb.onJumpToHarvester?.());
    this.btnArmy?.addEventListener('click', () => this.cb.onSelectAllArmy?.());
    this.btnTech?.addEventListener('click', () => this.cb.onOpenTechTree?.());
    this.btnSettings?.addEventListener('click', () => this.cb.onOpenSettings?.());
    this.btnSpeed?.addEventListener('click', () => this.cb.onCycleSpeed?.());
    this.btnPause?.addEventListener('click', () => this.cb.onTogglePause?.());
    this.btnMute?.addEventListener('click', () => this.cb.onToggleMute?.());
    this.btnMusic?.addEventListener('click', () => this.cb.onToggleMusic?.());
    this.btnMusicNext?.addEventListener('click', () => this.cb.onNextTrack?.());
    this.btnHelp?.addEventListener('click', () => this.cb.onOpenHelp?.());
    this.btnMenu?.addEventListener('click', () => this.cb.onOpenMenu?.());

    this.btnPowerEmp?.addEventListener('click', () => this.cb.onActivatePower?.('emp_shockwave'));
    this.btnPowerRecon?.addEventListener('click', () => this.cb.onActivatePower?.('recon_sweep'));
    this.btnPowerCatalyst?.addEventListener('click', () => this.cb.onActivatePower?.('catalyst_strike'));

    // WCAG 1.4.13 Hoverable + Dismissible build info card popover
    this.buildInfoCard?.addEventListener('mouseenter', () => {
      if (this._infoHideTimer) {
        clearTimeout(this._infoHideTimer);
        this._infoHideTimer = null;
      }
    });
    this.buildInfoCard?.addEventListener('mouseleave', () => {
      this._scheduleHideBuildInfoCard();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this._activeInfoTrigger) {
        this._hideBuildInfoCard(true);
      }
    });

    this.btnRepair?.addEventListener('click', () => this.cb.onToggleRepairMode?.());
    this.btnSell?.addEventListener('click', () => this.cb.onToggleSellMode?.());
    this.btnCancelBuild?.addEventListener('click', () => this.cb.onCancelActiveQueue?.());

    this.cmdAttackMove?.addEventListener('click', () => this.cb.onCommandAttackMove?.());
    this.cmdPatrol?.addEventListener('click', () => this.cb.onCommandPatrol?.());
    this.cmdStop?.addEventListener('click', () => this.cb.onCommandStop?.());
    for (const btn of this.stanceBtns) {
      btn.addEventListener('click', () => {
        const stance = btn.dataset.stance;
        if (stance) this.cb.onCommandStance?.(stance);
      });
    }
    this.cmdReturn?.addEventListener('click', () => this.cb.onCommandReturnCargo?.());
    this.cmdRally?.addEventListener('click', () => this.cb.onCommandRallyMode?.());
    this.cmdPowerToggle?.addEventListener('click', () => this.cb.onCommandPowerToggle?.());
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
    } else if (tab === 'research') {
      for (const id of RESEARCH_ORDER) {
        const def = RESEARCH[id];
        if (def) items.push({ kind: 'research', def });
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

      const progress = document.createElement('div');
      progress.className = 'prod-progress';

      const readyTag = document.createElement('span');
      readyTag.className = 'prod-ready-tag';
      readyTag.textContent = 'READY';
      readyTag.hidden = true;

      const doneTag = document.createElement('span');
      doneTag.className = 'prod-done-tag';
      doneTag.textContent = 'DONE ✓';
      doneTag.hidden = true;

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
      btn.append(progress, readyTag, doneTag, queueBadge, art, nameEl, meta);

      btn.addEventListener('click', (e) => {
        this.cb.onProductionClick?.(kind, def.id, e);
      });
      btn.addEventListener('contextmenu', (e) => {
        e.preventDefault();
        this.cb.onProductionRightClick?.(kind, def.id);
      });
      btn.addEventListener('mouseenter', () => {
        this._showBuildInfoCard(btn, kind, def);
      });
      btn.addEventListener('mouseleave', () => {
        this._scheduleHideBuildInfoCard();
      });
      btn.addEventListener('focus', () => {
        this._showBuildInfoCard(btn, kind, def);
      });
      btn.addEventListener('blur', () => {
        this._scheduleHideBuildInfoCard();
      });

      this.productionGrid.appendChild(btn);
      this._cards.set(`${kind}:${def.id}`, {
        btn,
        progress,
        readyTag,
        doneTag,
        queueBadge,
        costEl,
        def,
        kind,
      });
    }
  }

  update(sim, uiState, metrics = {}, musicState = null) {
    if (!sim) return;
    this._lastSim = sim;
    const playerTeam = sim.playerTeam ?? 0;
    const team = sim.teams?.[playerTeam] || sim.players?.[playerTeam] || {};

    this._updateTacticalStrip(sim, uiState, musicState);
    this._updateCommanderPowers(sim, team, uiState);
    this._updateEconomyAndPower(sim, team);
    this._updateProductionCards(sim, team, uiState);
    this._updateCursorAndModeBanner(uiState);
    this._updateInspector(sim, uiState);
    this._updateDebugPanel(sim, uiState, metrics);
    if (this._activeInfoTrigger && this._activeInfoMeta) {
      this._renderBuildInfoCard(this._activeInfoMeta.kind, this._activeInfoMeta.def, sim);
    }
  }

  _showBuildInfoCard(btn, kind, def) {
    if (!this.buildInfoCard || !btn || !def) return;
    if (this._infoHideTimer) {
      clearTimeout(this._infoHideTimer);
      this._infoHideTimer = null;
    }
    if (this._activeInfoTrigger && this._activeInfoTrigger !== btn) {
      this._activeInfoTrigger.removeAttribute('aria-describedby');
    }
    this._activeInfoTrigger = btn;
    this._activeInfoMeta = { kind, def };
    btn.setAttribute('aria-describedby', 'build-info-card');
    this._renderBuildInfoCard(kind, def, this._lastSim);

    this.buildInfoCard.setAttribute('aria-hidden', 'false');
    if ('popover' in HTMLElement.prototype && typeof this.buildInfoCard.showPopover === 'function') {
      try {
        if (!this.buildInfoCard.matches(':popover-open')) {
          this.buildInfoCard.showPopover();
        }
      } catch {
        this.buildInfoCard.classList.add('is-open');
      }
    } else {
      this.buildInfoCard.classList.add('is-open');
    }

    // Position left of the 260px sidebar + 26px power meter, aligned near the hovered card
    const rect = btn.getBoundingClientRect();
    const cardHeight = this.buildInfoCard.offsetHeight || 220;
    const cardWidth = this.buildInfoCard.offsetWidth || 300;
    const sidebarLeft = window.innerWidth - 294;
    const left = Math.max(12, Math.min(rect.left - cardWidth - 10, sidebarLeft - cardWidth - 6));
    const top = clamp(rect.top - 10, 12, Math.max(12, window.innerHeight - cardHeight - 14));
    this.buildInfoCard.style.left = `${Math.round(left)}px`;
    this.buildInfoCard.style.top = `${Math.round(top)}px`;
  }

  _scheduleHideBuildInfoCard() {
    if (this._infoHideTimer) clearTimeout(this._infoHideTimer);
    this._infoHideTimer = setTimeout(() => {
      this._hideBuildInfoCard(true);
    }, 90);
  }

  _hideBuildInfoCard(immediate = false) {
    if (!immediate) {
      this._scheduleHideBuildInfoCard();
      return;
    }
    if (this._infoHideTimer) {
      clearTimeout(this._infoHideTimer);
      this._infoHideTimer = null;
    }
    if (this._activeInfoTrigger) {
      this._activeInfoTrigger.removeAttribute('aria-describedby');
    }
    this._activeInfoTrigger = null;
    this._activeInfoMeta = null;
    if (!this.buildInfoCard) return;
    this.buildInfoCard.setAttribute('aria-hidden', 'true');
    this.buildInfoCard.classList.remove('is-open');
    if ('popover' in HTMLElement.prototype && typeof this.buildInfoCard.hidePopover === 'function') {
      try {
        if (this.buildInfoCard.matches(':popover-open')) {
          this.buildInfoCard.hidePopover();
        }
      } catch {
        // Ignore if already closed
      }
    }
  }

  _renderBuildInfoCard(kind, def, sim) {
    const card = this.buildInfoCard;
    if (!card || !def) return;
    const playerTeam = sim?.playerTeam ?? 0;
    const team = sim?.teams?.[playerTeam] || {};
    const credits = team.credits ?? 0;
    const alloy = team.alloy ?? 0;
    const factionDef = FACTIONS[team.factionId || 'ironbloom'];

    const ownedTypes = new Set();
    for (const b of sim?.buildings || []) {
      if (b && !b.dead && b.hp > 0 && b.team === playerTeam) ownedTypes.add(b.type);
    }

    const stats = [];
    if (def.hp) stats.push(['HP', String(def.hp)]);
    if (def.storage) stats.push(['CAP', `+${def.storage}`]);
    if (def.healRate) stats.push(['REPAIR', `${def.healRate} HP/s`]);
    if (def.speed) stats.push(['SPEED', `${def.speed}`]);
    if (def.cargoCapacity) stats.push(['CARGO', `${def.cargoCapacity} VTX`]);
    if (def.sight) stats.push(['SIGHT', `${def.sight} TILES`]);
    if (def.weapon) {
      const w = def.weapon;
      const dps = w.cooldown ? Math.round((w.damage / w.cooldown) * 10) / 10 : w.damage;
      stats.push(['DAMAGE', `${w.damage} (${dps}/s)`]);
      stats.push(['RANGE', `${w.range} TILES`]);
      if (w.splash) stats.push(['SPLASH', `${w.splash} T`]);
      if (w.empDuration) stats.push(['EMP STUN', `${w.empDuration}s`]);
    }
    if (def.radResist != null) {
      stats.push(['RAD SHLD', `${Math.round(def.radResist * 100)}%`]);
    }

    const bonuses = [];
    if (kind === 'building') {
      if (def.spawnsHarvester) bonuses.push('Includes 1 free Bulk Harvester on completion.');
      if (def.id === 'extractor') bonuses.push('+4.5 Alloy/s continuous trickle & salvage boost.');
      if (def.id === 'hive') bonuses.push('Launches autonomous 3-drone rocket salvos over range 17.');
      if (def.id === 'emptower') bonuses.push('Intercepts enemy drone swarms & unlocks [X] EMP Shockwave.');
      if (def.id === 'radar') bonuses.push('Reveals tactical Minimap & unlocks [V] Recon Sweep.');
      if (def.id === 'superweapon') bonuses.push('Unlocks [C] Catalyst Strike & boosts power.');
    } else if (kind === 'unit') {
      const w = def.weapon;
      if (w?.bonusVsAir > 1) bonuses.push(`+${Math.round((w.bonusVsAir - 1) * 100)}% vs Air & Swarms`);
      if (w?.bonusVsVehicle > 1) bonuses.push(`+${Math.round((w.bonusVsVehicle - 1) * 100)}% vs Armor`);
      if (w?.bonusVsBuilding > 1) bonuses.push(`+${Math.round((w.bonusVsBuilding - 1) * 100)}% vs Structures`);
      if (w?.bonusVsDroid > 1) bonuses.push(`+${Math.round((w.bonusVsDroid - 1) * 100)}% vs Droids`);
      if (w?.interceptsSwarms) bonuses.push('Active Drone-Swarm & Missile Interception');
      if (def.maglev) bonuses.push('Maglev Hover Chassis + Hypersonic Railgun');
      if (def.isEngineer) bonuses.push('Captures Salvage Relays & enemy structures instantly');
      if (factionDef) bonuses.push(`${factionDef.name}: ${factionDef.tagline}`);
    } else if (kind === 'research') {
      bonuses.push('Permanent faction-wide upgrade applied to existing & new forces.');
    }

    const prereqNames = (def.prereq || []).map((p) => {
      const bName = BUILDINGS[p]?.short || BUILDINGS[p]?.name || p.toUpperCase();
      return ownedTypes.has(p) ? `${bName} ✓` : bName;
    });
    const prereqsMet = (def.prereq || []).every((p) => ownedTypes.has(p));

    const tierText = kind === 'research' ? 'RESEARCH' : `TIER ${def.tier || 1}`;
    const freeBuild = Boolean(sim?.devMode && playerTeam === 0);
    const pwrChip = kind === 'building' && def.power
      ? `<span class="info-cost-chip ${def.power >= 0 ? 'pwr-gen' : 'pwr-use'}">${def.power >= 0 ? `+${def.power}` : def.power}⚡</span>`
      : '';
    const alloyChip = (def.alloyCost || 0) > 0
      ? `<span class="info-cost-chip alloy ${!freeBuild && alloy < def.alloyCost ? 'lack' : ''}">${freeBuild ? `FREE (${def.alloyCost})` : `${def.alloyCost} ALLOY`}</span>`
      : '';

    card.innerHTML = `
      <div class="info-card-head">
        <h3 class="info-card-title">${def.name}</h3>
        <span class="info-card-tier">${tierText}</span>
      </div>
      <div class="info-card-costs">
        <span class="info-cost-chip vtx ${!freeBuild && credits < def.cost ? 'lack' : ''}">${freeBuild ? 'FREE ($0)' : `$${def.cost} VTX`}</span>
        ${alloyChip}
        ${pwrChip}
        <span class="info-cost-chip time">${freeBuild ? 'INSTANT' : `${def.buildTime}s`}</span>
      </div>
      <p class="info-card-desc">${def.desc || ''}</p>
      ${stats.length ? `<div class="info-card-stats">${stats.map(([k, v]) => `<div class="info-stat"><span>${k}</span><span>${v}</span></div>`).join('')}</div>` : ''}
      ${bonuses.length ? `<div class="info-card-bonus">${bonuses.join(' · ')}</div>` : ''}
      <div class="info-card-req ${prereqsMet ? '' : 'locked'}">REQ: ${prereqNames.length ? prereqNames.join(' + ') : 'NONE'}</div>
    `;
  }

  _updateCommanderPowers(sim, team, uiState) {
    const playerTeam = sim.playerTeam ?? 0;
    const ownedTypes = new Set();
    const onlineTypes = new Set();
    for (const b of sim.buildings || []) {
      if (b && !b.dead && b.hp > 0 && b.team === playerTeam) {
        ownedTypes.add(b.type);
        if (!b.poweredOff) onlineTypes.add(b.type);
      }
    }

    const getCooldown = (powerId) => {
      if (typeof sim.getPowerCooldown === 'function') return Math.max(0, sim.getPowerCooldown(playerTeam, powerId));
      if (team.powerCooldowns && team.powerCooldowns[powerId] != null) return Math.max(0, team.powerCooldowns[powerId]);
      if (team.powers && team.powers[powerId]?.cooldown != null) return Math.max(0, team.powers[powerId].cooldown);
      return 0;
    };

    const syncPowerBtn = (btn, statusEl, powerId, modeKey, lockedLabel) => {
      if (!btn || !statusEl) return;
      const def = POWERS[powerId];
      const prereqs = def?.prereq || [];
      const owned = prereqs.every((p) => ownedTypes.has(p));
      const online = prereqs.every((p) => onlineTypes.has(p));
      const lowPowerBlocked = powerId === 'catalyst_strike' && Boolean(team.lowPower);
      const unlocked = owned && online && !lowPowerBlocked;
      const cd = getCooldown(powerId);
      const isActive = uiState.mode === modeKey;
      const isReady = unlocked && cd <= 0.05;

      btn.disabled = !unlocked || cd > 0.05;
      btn.classList.toggle('locked', !unlocked);
      btn.classList.toggle('cooldown', unlocked && !isReady);
      btn.classList.toggle('ready', isReady && !isActive);
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-pressed', String(isActive));

      if (!owned) {
        statusEl.textContent = lockedLabel;
      } else if (lowPowerBlocked) {
        statusEl.textContent = 'LOW PWR';
      } else if (!online) {
        statusEl.textContent = 'OFFLINE';
      } else if (isActive) {
        statusEl.textContent = 'TARGET';
      } else if (cd > 0.05) {
        statusEl.textContent = `${Math.ceil(cd)}s`;
      } else {
        statusEl.textContent = 'READY';
      }
    };

    syncPowerBtn(this.btnPowerEmp, this.powerEmpStatus, 'emp_shockwave', 'emp_shockwave', 'EMP REQ');
    syncPowerBtn(this.btnPowerRecon, this.powerReconStatus, 'recon_sweep', 'recon', 'RADAR REQ');
    syncPowerBtn(this.btnPowerCatalyst, this.powerCatalystStatus, 'catalyst_strike', 'catalyst', 'CANNON REQ');
  }

  _updateTacticalStrip(sim, uiState, musicState = null) {
    const t = Math.max(0, Math.floor(sim.time || 0));
    const mm = String(Math.floor(t / 60)).padStart(2, '0');
    const ss = String(t % 60).padStart(2, '0');
    if (this.clockEl) this.clockEl.textContent = `${mm}:${ss}`;

    const sat = sim.orbitalSat;
    if (this.orbitalPillEl && this.orbitalTextEl && sat) {
      this.orbitalPillEl.classList.toggle('active', Boolean(sat.active));
      this.orbitalTextEl.textContent = sat.active
        ? `SAT SCAN ${Math.round((sat.progress || 0) * 100)}%`
        : `SAT PASS ${Math.max(1, Math.ceil(sat.gapTimer || 0))}s`;
    }
    if (this.devModePill) {
      this.devModePill.hidden = !Boolean(sim.devMode);
    }

    const playerTeam = sim.playerTeam ?? 0;
    let harvCount = 0;
    let armyCount = 0;
    for (const u of sim.units || []) {
      if (!u || u.dead || u.hp <= 0 || u.team !== playerTeam) continue;
      if (u.type === 'harvester') harvCount++;
      else armyCount++;
    }
    if (this.harvCountEl) this.harvCountEl.textContent = String(harvCount);
    if (this.armyCountEl) this.armyCountEl.textContent = String(armyCount);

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
      this.btnSpeed.setAttribute('aria-pressed', String(spd > 1));
    }
    if (this.btnPause) {
      const paused = Boolean(uiState.paused || sim.paused);
      this.btnPause.classList.toggle('is-paused', paused);
      this.btnPause.setAttribute('aria-pressed', String(paused));
      this.btnPause.setAttribute('aria-label', paused ? 'Resume Simulation' : 'Pause Simulation');
    }
    if (this.pauseBanner) {
      const paused = Boolean(uiState.paused || sim.paused);
      const modalOpen = Boolean(document.querySelector('dialog[open]'));
      this.pauseBanner.hidden = !paused || modalOpen;
    }
    if (this.btnMute) {
      const muted = Boolean(uiState.muted);
      this.btnMute.classList.toggle('is-muted', muted);
      this.btnMute.setAttribute('aria-pressed', String(muted));
      this.btnMute.setAttribute('aria-label', muted ? 'Unmute SFX Audio' : 'Mute SFX Audio');
    }
    if (this.btnMusic) {
      const musicMuted = Boolean(uiState.musicMuted ?? musicState?.muted);
      this.btnMusic.classList.toggle('is-muted', musicMuted);
      this.btnMusic.setAttribute('aria-pressed', String(musicMuted));
      this.btnMusic.setAttribute('aria-label', musicMuted ? 'Unmute Soundtrack Music' : 'Mute Soundtrack Music');
    }
    if (musicState && this.musicModeBadge && this.musicTrackTitle) {
      const userMuted = Boolean(uiState.musicMuted ?? musicState.muted);
      const pauseMuted = Boolean(musicState.pauseMuted && musicState.mode !== 'menu' && !userMuted);
      const effectivelyMuted = Boolean(userMuted || musicState.effectivelyMuted || pauseMuted);
      const modeLabel = userMuted
        ? 'MUTED'
        : pauseMuted
          ? 'PAUSED'
          : musicState.mode === 'battle'
            ? 'BATTLE'
            : musicState.mode === 'menu'
              ? 'MENU'
              : 'CALM';
      this.musicModeBadge.textContent = modeLabel;
      this.musicModeBadge.className = `music-mode-badge ${effectivelyMuted ? 'muted' : musicState.mode || 'ambient'}`;
      this.musicTrackTitle.textContent = (musicState.title || 'OFFLINE').toUpperCase();
      this.musicTrackTitle.title = musicState.bpm
        ? `${musicState.title} (${musicState.bpm} BPM — ${musicState.tag || 'Postflesh OST'})`
        : musicState.title || 'Soundtrack';
    }
  }

  _updateEconomyAndPower(sim, team) {
    const credits = Math.floor(team.credits ?? 0);
    const storage = Math.max(1, Math.floor(team.storageCap ?? team.storage ?? 1500));
    const alloy = Math.floor(team.alloy ?? 0);
    const alloyRate = team.alloyIncome ?? 0;

    if (this.creditsEl) {
      this.creditsEl.textContent = String(credits).padStart(5, '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    }
    if (this.alloyEl) {
      this.alloyEl.textContent = String(alloy).toLocaleString();
    }
    if (this.alloyRateEl) {
      this.alloyRateEl.textContent = `+${alloyRate.toFixed(1)}/s`;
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
    const rQueue = team.researchQueue || team.queues?.research || null;

    const isResearchDone = (id) => {
      if (typeof sim.hasResearch === 'function') return Boolean(sim.hasResearch(playerTeam, id));
      const r = team.research || team.upgrades || team.completedResearch;
      if (!r) return false;
      if (r instanceof Set) return r.has(id);
      if (Array.isArray(r)) return r.includes(id);
      return Boolean(r[id]);
    };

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

    const freeBuild = Boolean(sim.devMode && playerTeam === 0);
    for (const entry of this._cards.values()) {
      const { btn, progress, readyTag, doneTag, queueBadge, costEl, def, kind } = entry;
      const prereqsMet = (def.prereq || []).every((p) => ownedTypes.has(p));
      const alloy = team.alloy ?? 0;
      const affordable = freeBuild || (credits >= def.cost && alloy >= (def.alloyCost || 0));
      costEl.textContent = freeBuild ? 'FREE' : `$${def.cost}`;

      let pct = 0;
      let count = 0;
      let isReady = false;
      let isDone = false;

      if (kind === 'building') {
        if (readyBuilding === def.id) {
          isReady = true;
          pct = 100;
        } else {
          const info = readQueueInfo(bQueue, def.id, def.buildTime);
          pct = info.pct;
          count = info.count;
        }
      } else if (kind === 'research') {
        isDone = isResearchDone(def.id);
        if (isDone) {
          pct = 100;
        } else {
          const info = readQueueInfo(rQueue, def.id, def.buildTime);
          pct = info.pct;
          count = info.count;
        }
      } else {
        const q = def.category === 'droid' ? dQueue : vQueue;
        const info = readQueueInfo(q, def.id, def.buildTime);
        pct = info.pct;
        count = info.count;
      }

      btn.disabled = !prereqsMet || isDone;
      btn.classList.toggle('locked', !prereqsMet && !isDone);
      btn.classList.toggle('research-done', isDone);
      btn.classList.toggle('active-build', pct > 0 && !isReady && !isDone);
      btn.classList.toggle('ready-place', isReady);
      costEl.classList.toggle('unaffordable', !affordable && !isReady && !isDone && count === 0);

      progress.style.height = `${isDone ? 0 : pct.toFixed(1)}%`;
      readyTag.hidden = !isReady;
      if (doneTag) doneTag.hidden = !isDone;
      if (count > 0 && !isDone) {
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
      } else if (mode === 'patrol') {
        this.modeBanner.hidden = false;
        this.modeBannerText.textContent = 'PATROL WAYPOINT TARGET';
      } else if (mode === 'emp_shockwave') {
        this.modeBanner.hidden = false;
        this.modeBannerText.textContent = 'EMP SHOCKWAVE TARGET';
      } else if (mode === 'recon') {
        this.modeBanner.hidden = false;
        this.modeBannerText.textContent = 'RECON SWEEP TARGET SECTOR';
      } else if (mode === 'catalyst') {
        this.modeBanner.hidden = false;
        this.modeBannerText.textContent = 'CATALYST STRIKE TARGET';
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
    let maxVetRank = 0;
    let anyRad = false;
    let anyCorrosion = false;
    let anyEmp = false;
    let anyLowPower = false;

    for (const e of entities) {
      totalHp += Math.max(0, e.hp || 0);
      totalMaxHp += Math.max(1, e.maxHp || def?.hp || 100);
      totalKills += e.kills || 0;
      const rank = this._getUnitVetRank(e, isBuilding);
      if (rank > maxVetRank) maxVetRank = rank;
      if (e.takingRad || e.takingRadDamage || e.radExposure > 0 || e.irradiated) anyRad = true;
      if (e.corroding || (e.corrosion ?? 0) > 0) anyCorrosion = true;
      if ((e.empTimer ?? 0) > 0.05) anyEmp = true;
      if (e.lowPower || e.powered === false || e.powerDisabled || e.poweredOff) anyLowPower = true;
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

    if (this.inspectorVet) {
      this.inspectorVet.hidden = maxVetRank <= 0;
      this.inspectorVet.textContent = maxVetRank >= 2 ? '★★ ELITE' : '★ VETERAN';
      this.inspectorVet.classList.toggle('elite', maxVetRank >= 2);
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
    if (this.inspectorEmp) this.inspectorEmp.hidden = !anyEmp;
    this.inspectorPower.hidden = !anyLowPower;

    const hasEngineer = !isBuilding && selectedUnits.some((u) => u.type === 'engineer' || UNITS[u.type]?.isEngineer);
    if (this.inspectorHint) {
      this.inspectorHint.hidden = !hasEngineer;
    }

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
    const hasCombatUnits = isOwn && selectedUnits.some((u) => Boolean(UNITS[u.type]?.weapon));
    const hasHarv = isOwn && selectedUnits.some((u) => u.type === 'harvester');
    const hasProdBuilding = isOwn && isBuilding && selectedBuildings.some((b) => Boolean(BUILDINGS[b.type]?.trains));
    const hasOwnBuilding = isOwn && isBuilding && selectedBuildings.length > 0;

    this.cmdAttackMove.hidden = !hasCombatUnits;
    if (this.cmdPatrol) {
      this.cmdPatrol.hidden = !hasCombatUnits;
      this.cmdPatrol.setAttribute('aria-pressed', String(uiState.mode === 'patrol'));
    }
    this.cmdStop.hidden = !hasUnits;
    if (this.stanceGroup) {
      this.stanceGroup.hidden = !hasCombatUnits;
      if (hasCombatUnits) {
        const firstCombat = selectedUnits.find((u) => Boolean(UNITS[u.type]?.weapon)) || primary;
        const activeStance = this._normalizeStance(firstCombat.stance);
        for (const btn of this.stanceBtns) {
          btn.setAttribute('aria-pressed', String(btn.dataset.stance === activeStance));
        }
      }
    }
    this.cmdReturn.hidden = !hasHarv;
    this.cmdRally.hidden = !hasProdBuilding;
    if (this.cmdPowerToggle) {
      this.cmdPowerToggle.hidden = !hasOwnBuilding;
      if (hasOwnBuilding) {
        const isOff = Boolean(primary.powerDisabled || primary.poweredOff);
        this.cmdPowerToggle.textContent = isOff ? 'POWER: OFF' : 'POWER: ON';
        this.cmdPowerToggle.classList.toggle('power-off', isOff);
        this.cmdPowerToggle.setAttribute('aria-pressed', String(isOff));
      }
    }
  }

  _normalizeStance(raw) {
    const s = String(raw || 'aggressive').toLowerCase();
    if (s === 'grd' || s === 'guard') return 'guard';
    if (s === 'hld' || s === 'hold') return 'hold';
    return 'aggressive';
  }

  _getUnitVetRank(entity, isBuilding = false) {
    if (isBuilding || !entity) return 0;
    if (typeof entity.veterancy === 'number') return entity.veterancy;
    if (typeof entity.vetRank === 'number') return entity.vetRank;
    if (typeof entity.rank === 'number') return entity.rank;
    const kills = entity.kills || 0;
    let rank = 0;
    for (const v of VETERANCY) {
      if (kills >= v.kills) rank = v.rank;
    }
    return rank;
  }

  _formatEntityState(entity, isBuilding) {
    if (isBuilding) {
      if (entity.powerDisabled || entity.poweredOff) return 'POWERED DOWN';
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
      this._drawWaypointAndPatrolPaths(ctx, sim, uiState, viewProj, w, h);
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

  _drawWaypointAndPatrolPaths(ctx, sim, uiState, viewProj, w, h) {
    const selectedSet = new Set(uiState.selectedIds || []);
    if (selectedSet.size === 0) return;
    const playerTeam = sim.playerTeam ?? 0;

    for (const u of sim.units || []) {
      if (!u || u.dead || u.hp <= 0 || u.team !== playerTeam || !selectedSet.has(u.id)) continue;

      const ux = u.wx ?? u.x ?? 0;
      const uy = (u.wy ?? u.y ?? 0) + 0.35;
      const uz = u.wz ?? u.z ?? 0;

      const pts = [];
      const patrolPts = Array.isArray(u.patrolPoints) && u.patrolPoints.length >= 2
        ? u.patrolPoints
        : Array.isArray(u.patrolPath) && u.patrolPath.length >= 2
          ? u.patrolPath
          : null;

      if (patrolPts) {
        const curIdx = u.patrolIndex ?? 0;
        const curGoal = patrolPts[curIdx] || patrolPts[0];
        if (curGoal) {
          pts.push({ x: ux, z: uz }, { x: curGoal.x ?? curGoal.wx, z: curGoal.z ?? curGoal.wz });
        }
        for (let i = 0; i < patrolPts.length; i++) {
          const p = patrolPts[(curIdx + 1 + i) % patrolPts.length];
          const px = p.x ?? p.wx;
          const pz = p.z ?? p.wz;
          if (px != null && pz != null) pts.push({ x: px, z: pz });
        }
      } else {
        const rawQueue = u.waypoints || u.moveQueue || u.queuedOrders || u.queuedMoves || [];
        const hasQueue = Array.isArray(rawQueue) && rawQueue.length > 0;
        const isPatrol = String(u.state || '').toUpperCase() === 'PATROL';
        if (!hasQueue && !isPatrol) continue;

        pts.push({ x: ux, z: uz });
        if (u.moveGoal && u.moveGoal.x != null && u.moveGoal.z != null) {
          pts.push({ x: u.moveGoal.x, z: u.moveGoal.z });
        }
        if (isPatrol && u.patrolOrigin && u.patrolOrigin.x != null && u.patrolOrigin.z != null) {
          pts.push({ x: u.patrolOrigin.x, z: u.patrolOrigin.z });
        }
        for (const wp of rawQueue) {
          const wx = wp.x ?? wp.wx;
          const wz = wp.z ?? wp.wz;
          if (wx != null && wz != null) pts.push({ x: wx, z: wz });
        }
      }

      if (pts.length < 2) continue;
      const projected = [];
      for (const p of pts) {
        const py = sim.map?.getHeightAtWorld?.(p.x, p.z) ?? uy;
        const scr = projectToScreen(p.x, py + 0.35, p.z, viewProj, w, h);
        if (scr) projected.push(scr);
      }
      if (projected.length < 2) continue;

      ctx.save();
      ctx.setLineDash([7, 5]);
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.strokeStyle = '#111318';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(projected[0].x, projected[0].y);
      for (let i = 1; i < projected.length; i++) {
        ctx.lineTo(projected[i].x, projected[i].y);
      }
      ctx.stroke();

      ctx.strokeStyle = '#2cf6ff';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);

      for (let i = 1; i < projected.length; i++) {
        const pt = projected[i];
        if (!pt.visible) continue;
        ctx.fillStyle = '#2cf6ff';
        ctx.strokeStyle = '#111318';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawEntityOverlays(ctx, sim, uiState, viewProj, w, h) {
    const selectedSet = new Set(uiState.selectedIds || []);
    const groupLookup = uiState.unitToGroup || new Map();
    const playerTeam = sim.playerTeam ?? 0;
    const hasAiMesh = Boolean(sim.hasResearch?.(playerTeam, 'upg_ai_telemetry') ?? sim.teams?.[playerTeam]?.research?.has?.('upg_ai_telemetry'));

    // Draw control group badges, veterancy stars, AI Telemetry locks & micro HP bars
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
      const vetRank = this._getUnitVetRank(u, false);
      const maxHp = u.maxHp || UNITS[u.type]?.hp || 100;
      const damaged = u.hp < maxHp * 0.99;
      const hasRad = Boolean(u.takingRad || u.takingRadDamage || u.irradiated || u.corroding || (u.corrosion ?? 0) > 0);
      const isEmp = (u.empTimer ?? 0) > 0.05;
      const showAiLock = hasAiMesh && u.team !== playerTeam;
      if (!isSelected && !groupNum && !damaged && !hasRad && !isEmp && !showAiLock && vetRank <= 0) continue;

      const wy = (u.wy ?? u.y ?? 0) + (UNITS[u.type]?.flying ? 3.2 : 1.8);
      const scr = projectToScreen(wx, wy, wz, viewProj, w, h);
      if (!scr || !scr.visible) continue;

      if (showAiLock) {
        ctx.save();
        ctx.strokeStyle = '#2cf6ff';
        ctx.lineWidth = 1.6;
        const bsz = 12;
        ctx.beginPath();
        ctx.moveTo(scr.x - bsz, scr.y - 5);
        ctx.lineTo(scr.x - bsz, scr.y - bsz);
        ctx.lineTo(scr.x - 5, scr.y - bsz);
        ctx.moveTo(scr.x + 5, scr.y - bsz);
        ctx.lineTo(scr.x + bsz, scr.y - bsz);
        ctx.lineTo(scr.x + bsz, scr.y - 5);
        ctx.moveTo(scr.x - bsz, scr.y + 5);
        ctx.lineTo(scr.x - bsz, scr.y + bsz);
        ctx.lineTo(scr.x - 5, scr.y + bsz);
        ctx.moveTo(scr.x + 5, scr.y + bsz);
        ctx.lineTo(scr.x + bsz, scr.y + bsz);
        ctx.lineTo(scr.x + bsz, scr.y + 5);
        ctx.stroke();
        ctx.restore();
      }

      if (isEmp) {
        ctx.save();
        ctx.strokeStyle = '#6df2ff';
        ctx.lineWidth = 2;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.arc(scr.x, scr.y, 13, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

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

      if (vetRank > 0) {
        ctx.save();
        ctx.font = 'bold 11px sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const stars = vetRank >= 2 ? '★★' : '★';
        const sy = Math.round(scr.y - 20);
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#111318';
        ctx.strokeText(stars, scr.x, sy);
        ctx.fillStyle = '#f5c438';
        ctx.fillText(stars, scr.x, sy);
        ctx.restore();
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

      const color =
        m.kind === 'attack' || m.kind === 'catalyst'
          ? '#ff463d'
          : m.kind === 'harvest' || m.kind === 'patrol' || m.kind === 'recon'
            ? '#2cf6ff'
            : m.kind === 'rally'
              ? '#f5c438'
              : '#8bff54';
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

    const playerTeam = sim.playerTeam ?? 0;
    for (const p of popups) {
      const wx = p.wx ?? p.x ?? 0;
      const wz = p.wz ?? p.z ?? 0;
      if (p.team !== undefined && p.team !== playerTeam && sim.fog?.isWorldVisible && !sim.fog.isWorldVisible(wx, wz)) {
        continue;
      }
      const life = p.life ?? 1.2;
      const age = p.age ?? (p.maxLife ? p.maxLife - life : 0);
      const frac = p.maxLife ? clamp(age / p.maxLife, 0, 1) : clamp(1 - life / 1.4, 0, 1);
      const wy = (p.wy ?? p.y ?? 1.5) + frac * 2.2;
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
