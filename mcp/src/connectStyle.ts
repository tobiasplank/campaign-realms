/**
 * Look of the local sign-in page (connectPage.ts): a page of Campaign Realms
 * outside a campaign (src/layouts/PictureLayout.astro) in the default theme,
 * dark or light as the device asks. The page may load nothing from outside, so
 * fonts, painting and brush strokes are baked into the bundle as data URIs; the
 * colors come from the same function as those of the app.
 */
import garamond from '@fontsource-variable/eb-garamond/files/eb-garamond-latin-wght-normal.woff2?inline';
import text from '@fontsource/alegreya-sans/files/alegreya-sans-latin-500-normal.woff2?inline';
import textBold from '@fontsource/alegreya-sans/files/alegreya-sans-latin-700-normal.woff2?inline';
import scene from '../../public/art/banner-mountains-2000.avif?inline';
import scenePhone from '../../public/art/banner-mountains-phone-880.avif?inline';
import stroke from '../../src/styles/paint/stroke0.webp?inline';
import oil from '../../src/styles/paint/oil.webp?inline';
import { DEFAULT_THEME, sealTones } from '../../src/lib/brand/colors';
import { seedColors, THEME_SEEDS, themeDeclarations, type ThemeMode } from '../../src/lib/themeColors';

const face = (family: string, source: string, weight: string): string => `@font-face{font-family:'${family}';src:url("${source}") format('woff2');font-weight:${weight};font-display:block}`;

const seed = THEME_SEEDS[DEFAULT_THEME];
/** The theme's colors and its seal */
const colors = (mode: ThemeMode): string => {
  const { wax, shade, shine, mark } = sealTones(seed[mode].seal);
  return `${themeDeclarations(seedColors(seed, mode))};--wax:${wax};--wax-shade:${shade};--wax-shine:${shine};--wax-mark:${mark}`;
};
/** `share` percent of the ground, over the painting */
const veil = (share: number): string => `color-mix(in srgb,var(--realm-ground) ${share}%,transparent)`;

/* `.places` is a cell wider than its six: room for the caret, or the first digit would scroll away */
export const CONNECT_STYLE = `${face('Realm Heading', garamond, '400 800')}${face('Realm Text', text, '100 600')}${face('Realm Text', textBold, '700')}
:root{color-scheme:light;${colors('light')};--surface:#3024121a}
@media(prefers-color-scheme:dark){:root{color-scheme:dark;${colors('dark')};--surface:#fff8e81a}}
*{box-sizing:border-box}
body{margin:0;background:var(--realm-ground);color:var(--realm-ink);font:500 1.125rem/1.45 'Realm Text',system-ui,sans-serif}
.scene{position:absolute;z-index:-1;inset:0 0 auto;height:19rem;background:linear-gradient(180deg,${veil(76)} 0,${veil(52)} 22%,${veil(34)} 36%,${veil(72)} 52%,${veil(86)} 66%,var(--realm-ground) 97%),url("${scenePhone}") 66% 45%/cover}
.page{width:100%;max-width:80rem;margin:0 auto;padding:1.25rem 1rem 3rem}
.brand{display:none;align-items:center;gap:.75rem;margin-bottom:2.25rem;font:700 1.5rem/1.2 'Realm Heading',serif}
header{min-height:9.5rem}
h1,h2{margin:0;font-family:'Realm Heading',serif;font-weight:500;line-height:1.12;overflow-wrap:break-word}
h1{font-size:clamp(1.9375rem,1.4rem + 2.4vw,3.375rem)}
h2{font-size:1.625rem}
header,header *{text-shadow:0 0 18px var(--realm-ground),0 0 7px ${veil(70)}}
p{margin:0}
header p{margin-top:.375rem}
main,form,label{grid-template-columns:minmax(0,1fr)}
main{display:grid;gap:2rem;align-items:start}
.step{font-weight:700}
[role=alert]{margin-top:1rem;padding:.75rem 1rem;border-radius:.5rem .35rem .6rem .4rem;background:color-mix(in srgb,var(--realm-danger) 17%,var(--realm-ground))}
form{display:grid;gap:1.25rem;margin-top:1.25rem}
label{display:grid;gap:.4rem;font-size:1rem;font-weight:700}
input{width:100%;min-height:3.25rem;padding:.5rem .875rem;border:0;border-radius:.5rem .35rem .3rem .4rem;outline:none;--line:var(--realm-ink-soft);--weight:1px;
background:linear-gradient(90deg,transparent 1%,var(--line) 4%,var(--line) 88%,transparent 99%) center bottom/100% calc(var(--weight) + .5px) no-repeat,linear-gradient(90deg,transparent 5%,var(--line) 12%,var(--line) 58%,transparent 84%) center bottom/100% calc(var(--weight)*2.6) no-repeat,var(--surface);
color:var(--realm-ink);font:500 1.125rem/1.35 'Realm Text',system-ui,sans-serif}
input:focus{--line:var(--realm-lamp);--weight:2px}
input::placeholder{color:var(--realm-ink-dim);opacity:1}
.code{font:500 1.375rem/1.5 ui-monospace,monospace;letter-spacing:.12em;text-transform:uppercase}
.places{--cell:min(3rem,(100vw - 2rem)/6);width:calc(var(--cell)*7);clip-path:inset(0 var(--cell) 0 0);padding:0 0 0 calc((var(--cell) - .4rem - 1ch)/2);letter-spacing:calc(var(--cell) - 1ch);
border-radius:0;background:linear-gradient(90deg,var(--line) calc(100% - .4rem),transparent 0) left bottom/var(--cell) calc(var(--weight) + 1px) repeat-x,linear-gradient(90deg,var(--surface) calc(100% - .4rem),transparent 0) left top/var(--cell) 100% repeat-x}
label:has(.places){overflow:clip}
.tick{display:flex;align-items:flex-start;gap:.75rem;min-height:2.75rem;font-size:1.125rem;font-weight:500}
.tick input{flex:none;width:1.75rem;height:1.75rem;min-height:0;margin:0;padding:0;appearance:none;display:grid;place-items:center;border:2px solid var(--realm-ink-dim);border-radius:.4rem .3rem .45rem .35rem;background:none;cursor:pointer}
.tick input:checked{border-color:var(--realm-lamp)}
.tick input:checked::before{content:"";width:1.125rem;height:1.125rem;background:var(--realm-lamp);clip-path:polygon(12% 52%,24% 40%,42% 58%,78% 16%,90% 28%,42% 82%)}
.tick small{display:block;font-size:1rem;color:var(--realm-ink-soft)}
.hint{margin-top:-.75rem;font-size:1rem;color:var(--realm-ink-soft)}
button{position:relative;isolation:isolate;justify-self:center;width:100%;max-width:20rem;min-height:3.25rem;padding:0 2.25rem 2px;border:0;background:none;color:var(--realm-button-ink);font:700 1.1875rem/1.3 'Realm Text',system-ui,sans-serif;cursor:pointer}
button::before{content:"";position:absolute;inset:-5px -12px;z-index:-1;background:url("${oil}") 0 0/420px,var(--realm-button);background-blend-mode:soft-light;-webkit-mask:url("${stroke}") center/100% 100% no-repeat;mask:url("${stroke}") center/100% 100% no-repeat}
button:hover::before{background-color:var(--realm-button-hover)}
button:focus-visible,summary:focus-visible,.tick input:focus-visible{outline:2px solid var(--realm-lamp);outline-offset:3px}
.other{margin-top:.75rem}
.other summary{display:flex;align-items:center;justify-content:center;min-height:2.75rem;color:var(--realm-action);font-weight:700;cursor:pointer;list-style:none}
.other summary::-webkit-details-marker{display:none}
.other summary:hover{color:var(--realm-action-hover);text-decoration:underline}
.other:not([open]) .shown,.other[open] .hidden{display:none}
.steps:has(.other[open]) .first{display:none}
.why{font-size:1rem}
.why p,.done p{margin-top:.375rem}
@media(forced-colors:active){input{border:1px solid}input:focus{outline:2px solid}button{border:1px solid}}
@media(min-width:50rem){.scene{height:clamp(22.5rem,17vw,36rem);background:linear-gradient(180deg,${veil(78)} 0,${veil(12)} 24%,${veil(12)} 50%,${veil(80)} 82%,var(--realm-ground) 98%),linear-gradient(90deg,${veil(88)} 0,${veil(76)} 32%,transparent 64%),url("${scene}") 50% 45%/cover}
.page{padding:1.25rem 3rem 4rem}
.brand{display:flex}
header{min-height:10rem}
main{grid-template-columns:minmax(0,26rem) minmax(0,26rem);justify-content:space-between}}`;
