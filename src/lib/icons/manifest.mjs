// @ts-check
/**
 * Icon manifest: the single list of icons the application may use.
 *
 * Keys are semantic names used in code (<Icon name="castle" />).
 * Values reference an icon in a locally installed Iconify JSON package:
 *   - lucide:*      Lucide (ISC license)          -> UI and interface symbols
 *   - game-icons:*  Game Icons (CC BY 3.0)        -> fantasy and tabletop motifs
 *   - simple-icons:* Simple Icons (CC0 1.0)       -> sign-in provider logos only
 *
 * After changing this file run `pnpm icons` to regenerate
 * src/lib/icons/registry.generated.ts and THIRD_PARTY_LICENSES.md.
 * Icons are embedded as inline SVG at build time; nothing is loaded from
 * an external service at runtime.
 */
export const ICON_MANIFEST = {
  // ---------------------------------------------------------------------------
  // Emblems (Game Icons): detailed fantasy artwork. Only for large display
  // sizes (>= 32px: brand badge, empty states, cover placeholders); at text
  // size they lose their detail. Use Lucide symbols for buttons and labels.
  // ---------------------------------------------------------------------------
  brand: 'game-icons:crossed-swords',
  'emblem-castle': 'game-icons:castle',
  'emblem-map': 'game-icons:treasure-map',
  'emblem-shield': 'game-icons:shield',
  'emblem-character': 'game-icons:hood',

  // ---------------------------------------------------------------------------
  // Sign-in provider logos (Simple Icons): only on the SSO buttons
  // ---------------------------------------------------------------------------
  'provider-google': 'simple-icons:google',
  'provider-github': 'simple-icons:github',

  // ---------------------------------------------------------------------------
  // Interface symbols (Lucide)
  // ---------------------------------------------------------------------------
  castle: 'lucide:castle',
  crown: 'lucide:crown',
  swords: 'lucide:swords',
  shield: 'lucide:shield',
  dices: 'lucide:dices',
  bed: 'lucide:bed',
  hourglass: 'lucide:hourglass',
  calculator: 'lucide:calculator',
  'list-ordered': 'lucide:list-ordered',
  'list-checks': 'lucide:list-checks',
  trees: 'lucide:trees',
  coins: 'lucide:coins',
  circle: 'lucide:circle',
  hexagon: 'lucide:hexagon',
  octagon: 'lucide:octagon',
  diamond: 'lucide:diamond',
  gem: 'lucide:gem',
  landmark: 'lucide:landmark',
  upload: 'lucide:upload',
  'moon-star': 'lucide:moon-star',
  'user-check': 'lucide:user-check',
  'message-square': 'lucide:message-square',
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
  'heart-pulse': 'lucide:heart-pulse',
  'lock-open': 'lucide:lock-open',
  files: 'lucide:files',
  close: 'lucide:x',
  'arrow-left': 'lucide:arrow-left',
  'arrow-right': 'lucide:arrow-right',
  swap: 'lucide:arrow-left-right',
  'chevron-left': 'lucide:chevron-left',
  'chevron-right': 'lucide:chevron-right',
  'chevron-down': 'lucide:chevron-down',
  'chevron-up': 'lucide:chevron-up',
  'arrow-up': 'lucide:arrow-up',
  'arrow-down': 'lucide:arrow-down',
  'level-up': 'lucide:circle-arrow-up',
  skull: 'lucide:skull',
  package: 'lucide:package',
  settings: 'lucide:settings',
  bell: 'lucide:bell',
  mail: 'lucide:mail',
  'mail-check': 'lucide:mail-check',
  'check-check': 'lucide:check-check',
  user: 'lucide:user',
  users: 'lucide:users',
  eye: 'lucide:eye',
  'eye-off': 'lucide:eye-off',
  table: 'lucide:table-2',
  'layout-grid': 'lucide:layout-grid',
  lock: 'lucide:lock',
  key: 'lucide:key-round',
  'shield-check': 'lucide:shield-check',
  'shield-alert': 'lucide:shield-alert',
  fingerprint: 'lucide:fingerprint',
  smartphone: 'lucide:smartphone',
  warning: 'lucide:triangle-alert',
  'alert-circle': 'lucide:circle-alert',
  info: 'lucide:info',
  copy: 'lucide:copy',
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
  zap: 'lucide:zap',
  sparkles: 'lucide:sparkles',
  sparkle: 'lucide:sparkle',
  map: 'lucide:map',
  music: 'lucide:music',
  'book-open': 'lucide:book-open',
  'notebook': 'lucide:notebook-pen',
  armchair: 'lucide:armchair',
  database: 'lucide:database',
  'hard-drive': 'lucide:hard-drive',
  layers: 'lucide:layers',
  palette: 'lucide:palette',
  type: 'lucide:type',
  sun: 'lucide:sun',
  moon: 'lucide:moon',
  'layout-dashboard': 'lucide:layout-dashboard',
  home: 'lucide:house',
  menu: 'lucide:menu',
  globe: 'lucide:globe',
  ban: 'lucide:ban',
  'rotate-ccw': 'lucide:rotate-ccw',
  wrench: 'lucide:wrench',
  'scroll-text': 'lucide:scroll-text',
  search: 'lucide:search',
  wand: 'lucide:wand-sparkles',
  backpack: 'lucide:backpack',
  footprints: 'lucide:footprints',
  'paw-print': 'lucide:paw-print',
  // Codex text editor and views (phase P3)
  bold: 'lucide:bold',
  italic: 'lucide:italic',
  underline: 'lucide:underline',
  strikethrough: 'lucide:strikethrough',
  list: 'lucide:list',
  quote: 'lucide:text-quote',
  network: 'lucide:network',
  'heart-handshake': 'lucide:heart-handshake',
  'map-pin': 'lucide:map-pin',
  heading: 'lucide:heading',
};
