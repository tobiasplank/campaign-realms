// @ts-check
/**
 * Icon manifest: the single list of icons the application may use.
 *
 * Keys are semantic names used in code (<Icon name="castle" />).
 * Values reference an icon in a locally installed Iconify JSON package:
 *   - lucide:*      Lucide (ISC license)          -> UI and interface symbols
 *   - game-icons:*  Game Icons (CC BY 3.0)        -> fantasy and tabletop motifs
 *   - simple-icons:* Simple Icons (CC0 1.0)       -> sign-in provider logos only
 *   - realm:*       own icons (custom.mjs)        -> module areas
 *
 * After changing this file run `pnpm icons` to regenerate
 * the files src/lib/icons/*.generated.ts and THIRD_PARTY_LICENSES.md.
 * Icons are embedded as inline SVG at build time; nothing is loaded from
 * an external service at runtime.
 */
export const ICON_MANIFEST = {
  // ---------------------------------------------------------------------------
  // Emblems (Game Icons): detailed fantasy artwork. Only for large display
  // sizes (>= 32px: empty states, cover placeholders); at text
  // size they lose their detail. Use Lucide symbols for buttons and labels.
  // ---------------------------------------------------------------------------
  'emblem-castle': 'game-icons:castle',
  'emblem-map': 'game-icons:treasure-map',
  'emblem-chest': 'game-icons:chest',
  'emblem-shield': 'game-icons:shield',
  'emblem-character': 'game-icons:hood',
  // Unknown NPC: a figure kept in shadow
  'emblem-silhouette': 'game-icons:person',

  // ---------------------------------------------------------------------------
  // Module areas (own icons, src/lib/icons/custom.mjs): menu and
  // module headers. Same grid and stroke as Lucide.
  // ---------------------------------------------------------------------------
  'area-overview': 'realm:overview',
  'area-players': 'realm:players',
  'area-logs': 'realm:logs',
  'area-codex': 'realm:codex',
  'area-encounters': 'realm:encounters',
  'area-journal': 'realm:journal',
  'area-world': 'realm:world',
  'area-maps': 'realm:maps',
  'area-planning': 'realm:planning',
  'area-quests': 'realm:quests',
  'area-documents': 'realm:documents',
  'area-shops': 'realm:shops',
  'area-content': 'realm:content',
  'area-settings': 'realm:settings',

  // ---------------------------------------------------------------------------
  // Sign-in provider logos (Simple Icons): only on the SSO buttons
  // ---------------------------------------------------------------------------
  'provider-google': 'simple-icons:google',
  'provider-discord': 'simple-icons:discord',
  'provider-github': 'simple-icons:github',

  // ---------------------------------------------------------------------------
  // Interface symbols (Lucide)
  // ---------------------------------------------------------------------------
  castle: 'lucide:castle',
  crown: 'lucide:crown',
  swords: 'lucide:swords',
  crosshair: 'lucide:crosshair',
  shield: 'lucide:shield',
  dices: 'lucide:dices',
  bed: 'lucide:bed',
  hourglass: 'lucide:hourglass',
  reserve: 'lucide:archive',
  calculator: 'lucide:calculator',
  'list-ordered': 'lucide:list-ordered',
  'list-checks': 'lucide:list-checks',
  'list-tree': 'lucide:list-tree',
  trees: 'lucide:trees',
  coins: 'lucide:coins',
  store: 'lucide:store',
  bug: 'lucide:bug',
  'shopping-cart': 'lucide:shopping-cart',
  undo: 'lucide:undo-2',
  redo: 'lucide:redo-2',
  pointer: 'lucide:mouse-pointer-2',
  brush: 'lucide:brush',
  route: 'lucide:route',
  waves: 'lucide:waves',
  bird: 'lucide:bird',
  room: 'lucide:panels-top-left',
  wall: 'lucide:brick-wall',
  door: 'lucide:door-open',
  eraser: 'lucide:eraser',
  fog: 'lucide:cloud-fog',
  freehand: 'lucide:line-squiggle',
  square: 'lucide:square',
  'hand-coins': 'lucide:hand-coins',
  circle: 'lucide:circle',
  hexagon: 'lucide:hexagon',
  ruler: 'lucide:ruler',
  'grid-lines': 'lucide:grid-3x3',
  octagon: 'lucide:octagon',
  diamond: 'lucide:diamond',
  gem: 'lucide:gem',
  landmark: 'lucide:landmark',
  upload: 'lucide:upload',
  'moon-star': 'lucide:moon-star',
  'user-check': 'lucide:user-check',
  'message-square': 'lucide:message-square',
  languages: 'lucide:languages',
  check: 'lucide:check',
  'check-circle': 'lucide:circle-check',
  plus: 'lucide:plus',
  minus: 'lucide:minus',
  pencil: 'lucide:pencil',
  more: 'lucide:ellipsis-vertical',
  vote: 'lucide:vote',
  'circle-pause': 'lucide:circle-pause',
  'circle-play': 'lucide:circle-play',
  'user-minus': 'lucide:user-minus',
  flag: 'lucide:flag',
  heart: 'lucide:heart',
  brain: 'lucide:brain',
  assistant: 'lucide:bot',
  'heart-pulse': 'lucide:heart-pulse',
  'lock-open': 'lucide:lock-open',
  files: 'lucide:files',
  close: 'lucide:x',
  'arrow-left': 'lucide:arrow-left',
  maximize: 'lucide:maximize-2',
  crop: 'lucide:crop',
  monitor: 'lucide:monitor',
  'arrow-right': 'lucide:arrow-right',
  swap: 'lucide:arrow-left-right',
  'chevron-left': 'lucide:chevron-left',
  'chevron-right': 'lucide:chevron-right',
  'chevrons-right': 'lucide:chevrons-right',
  'chevron-down': 'lucide:chevron-down',
  'chevron-up': 'lucide:chevron-up',
  // Collapse and expand of the session cockpit (side panel)
  'arrow-up': 'lucide:arrow-up',
  'arrow-down': 'lucide:arrow-down',
  'level-up': 'lucide:circle-arrow-up',
  skull: 'lucide:skull',
  // A figure whose fighter players don't know yet
  mask: 'lucide:venetian-mask',
  prone: 'realm:prone',
  package: 'lucide:package',
  settings: 'lucide:settings',
  compass: 'lucide:compass',
  bell: 'lucide:bell',
  'bell-off': 'lucide:bell-off',
  mail: 'lucide:mail',
  'at-sign': 'lucide:at-sign',
  'mail-check': 'lucide:mail-check',
  'check-check': 'lucide:check-check',
  user: 'lucide:user',
  users: 'lucide:users',
  eye: 'lucide:eye',
  'eye-off': 'lucide:eye-off',
  filter: 'lucide:list-filter',
  'circle-help': 'lucide:circle-help',
  table: 'lucide:table-2',
  'layout-grid': 'lucide:layout-grid',
  lock: 'lucide:lock',
  key: 'lucide:key-round',
  'shield-check': 'lucide:shield-check',
  'shield-alert': 'lucide:shield-alert',
  fingerprint: 'lucide:fingerprint',
  warning: 'lucide:triangle-alert',
  'alert-circle': 'lucide:circle-alert',
  info: 'lucide:info',
  copy: 'lucide:copy',
  'bring-to-front': 'lucide:bring-to-front',
  'send-to-back': 'lucide:send-to-back',
  download: 'lucide:download',
  save: 'lucide:save',
  trash: 'lucide:trash-2',
  send: 'lucide:send',
  'log-in': 'lucide:log-in',
  'user-plus': 'lucide:user-plus',
  link: 'lucide:link',
  'link-off': 'lucide:link-2-off',
  clock: 'lucide:clock',
  'log-out': 'lucide:log-out',
  loader: 'lucide:loader-circle',
  image: 'lucide:image',
  'image-off': 'lucide:image-off',
  zap: 'lucide:zap',
  sparkles: 'lucide:sparkles',
  sparkle: 'lucide:sparkle',
  // Favorites (spells marked by the player); filled while active via CSS
  star: 'lucide:star',
  map: 'lucide:map',
  music: 'lucide:music',
  'book-open': 'lucide:book-open',
  'notebook': 'lucide:notebook-pen',
  armchair: 'lucide:armchair',
  database: 'lucide:database',
  'hard-drive': 'lucide:hard-drive',
  layers: 'lucide:layers',
  folder: 'lucide:folder',
  palette: 'lucide:palette',
  type: 'lucide:type',
  sun: 'lucide:sun',
  'layout-dashboard': 'lucide:layout-dashboard',
  home: 'lucide:house',
  menu: 'lucide:menu',
  globe: 'lucide:globe',
  ban: 'lucide:ban',
  'rotate-ccw': 'lucide:rotate-ccw',
  history: 'lucide:history',
  wrench: 'lucide:wrench',
  'scroll-text': 'lucide:scroll-text',
  search: 'lucide:search',
  wand: 'lucide:wand-sparkles',
  // Evocation; the other schools of magic use symbols of this list (components/character/schoolIcons.ts)
  flame: 'lucide:flame',
  backpack: 'lucide:backpack',
  footprints: 'lucide:footprints',
  'paw-print': 'lucide:paw-print',
  // Gifts and the paper doll of the inventory tab
  gift: 'lucide:gift',
  flask: 'lucide:flask-conical',
  utensils: 'lucide:utensils',
  droplet: 'lucide:droplet',
  weight: 'lucide:weight',
  'slot-head': 'lucide:hard-hat',
  'slot-cloak': 'lucide:wind',
  'slot-chest': 'lucide:shirt',
  'slot-belt': 'lucide:grip-horizontal',
  'slot-ring': 'lucide:circle-dot',
  'slot-gloves': 'lucide:hand',
  'slot-bracers': 'lucide:watch',
  'slot-weapon': 'lucide:sword',
  'ranged-weapon': 'lucide:bow-arrow',
  // Codex text editor and views (phase P3)
  bold: 'lucide:bold',
  italic: 'lucide:italic',
  underline: 'lucide:underline',
  strikethrough: 'lucide:strikethrough',
  list: 'lucide:list',
  quote: 'lucide:text-quote',
  network: 'lucide:network',
  'heart-handshake': 'lucide:heart-handshake',
  handshake: 'lucide:handshake',
  tags: 'lucide:tags',
  'map-pin': 'lucide:map-pin',
  calendar: 'lucide:calendar-days',
  heading: 'lucide:heading',
};

/**
 * Every page with an island loads the icons of the registry, so what only one
 * place shows stands in a file of its own. An icon that gets used elsewhere
 * leaves its list (src/lib/icons/__tests__/registry.test.ts).
 */
/** Only on the maps page (src/components/maps/) */
export const MAP_ICONS = ['bird', 'bring-to-front', 'brush', 'door', 'eraser', 'freehand', 'grid-lines', 'mask', 'pointer', 'prone', 'redo', 'room', 'route', 'ruler', 'send-to-back', 'wall', 'waves'];
/** Only in what the server renders (.astro), never in an island */
export const SERVER_ICONS = ['compass', 'emblem-map', 'emblem-shield', 'layout-dashboard', 'log-in', 'mail-check', 'palette', 'provider-discord', 'provider-github', 'provider-google'];
