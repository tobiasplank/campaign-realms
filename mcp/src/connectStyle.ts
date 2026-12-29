/**
 * Look of the local sign-in page (connectPage.ts): the sign-in page of
 * CampaignRealms in the default theme, dark or light as the device asks.
 * The page may load nothing from outside, so fonts, painting and frame are
 * baked into the bundle as data URIs, and the colors of global.css stand here
 * as values (like the mails, src/lib/mail/layout.ts).
 */
import alegreya from '@fontsource-variable/alegreya/files/alegreya-latin-wght-normal.woff2?inline';
import inter from '@fontsource-variable/inter/files/inter-latin-wght-normal.woff2?inline';
import scene from '../../public/art/auth-tavern-1400.avif?inline';
import goldTop from '../../src/styles/frames/vines-1-gold-tl.svg?inline';
import goldBottom from '../../src/styles/frames/vines-1-gold-br.svg?inline';
import leavesTop from '../../src/styles/frames/vines-1-accent-tl.svg?inline';
import leavesBottom from '../../src/styles/frames/vines-1-accent-br.svg?inline';

const face = (family: string, source: string): string => `@font-face{font-family:'${family}';src:url("${source}") format('woff2');font-weight:100 900;font-display:block}`;
const vines = (top: string, bottom: string): string => `url("${top}") left top/252px 122px no-repeat,url("${bottom}") right bottom/137px 89px no-repeat`;

export const CONNECT_STYLE = `${face('Realm Heading', alegreya)}${face('Realm Text', inter)}
:root{color-scheme:light dark;
--canvas:light-dark(#f2f1e6,#090d10);--card:light-dark(#fcfcf5,#0f1722);--sunken:light-dark(#e0ddd0,#050a18);
--line:light-dark(#0818111f,#33415559);--control:light-dark(#4b5a50,#6c7a72);--frame:light-dark(#7a6a45,#c5a05973);
--heading:light-dark(#0c1a13,#f8fafc);--text:light-dark(#263029,#d2ddd5);--muted:light-dark(#454f47,#a8b9ad);
--accent:light-dark(#235540,#74c69d);--wax:light-dark(#347859,#398362);--wax-shade:#1f4c36;--wax-shine:#4fb184;--wax-mark:#f8ecd0;--gold:light-dark(#77540f,#e2c275);
--danger:light-dark(#a3261f,#fca5a5);--danger-surface:light-dark(#be302a1a,#7f1d1d4d);--danger-line:light-dark(#b4302a61,#b91c1c80)}
*{box-sizing:border-box}
body{margin:0;background:var(--canvas);color:var(--text);font:1rem/1.5 'Realm Text',system-ui,sans-serif}
.page{min-height:100dvh;display:grid;grid-template-columns:minmax(0,1fr)}
.scene{margin:0;height:9rem;background:url("${scene}") center 40%/cover;-webkit-mask-image:linear-gradient(#000 55%,transparent);mask-image:linear-gradient(#000 55%,transparent)}
.scene figcaption{display:none}
.side{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2.25rem;padding:1.5rem 1.5rem 3rem}
.brand{display:flex;align-items:center;gap:.5rem;font:700 1.5rem/1.2 'Realm Heading',serif;color:var(--accent)}
main{position:relative;width:100%;max-width:28rem;padding:1.75rem;border:1px solid var(--frame);border-radius:.75rem;background:var(--card)}
main::before,main::after{content:"";position:absolute;inset:-23px;pointer-events:none;background:var(--gold);-webkit-mask:${vines(goldTop, goldBottom)};mask:${vines(goldTop, goldBottom)}}
main::after{background:var(--accent);-webkit-mask:${vines(leavesTop, leavesBottom)};mask:${vines(leavesTop, leavesBottom)}}
main>*{position:relative;z-index:1}
.steps{display:flex;flex-wrap:wrap;justify-content:center;gap:.5rem 1.1rem;margin:0 0 1rem;padding:0;list-style:none;font-size:.9375rem;color:var(--muted)}
.steps li{display:flex;align-items:center;gap:.45rem}
.steps span{display:grid;place-items:center;width:1.6rem;height:1.6rem;border:1px solid currentColor;border-radius:50%;font-size:.875rem}
.steps .done,.steps [aria-current]{color:var(--accent)}
.steps [aria-current]{font-weight:600}
h1{margin:0 0 .5rem;font:700 2.1rem/1.2 'Realm Heading',serif;text-align:center;color:var(--heading)}
.intro{margin:0;text-align:center;color:var(--muted)}
[role=alert]{margin:1.25rem 0 0;padding:.75rem .9rem;border:1px solid var(--danger-line);border-radius:.5rem;background:var(--danger-surface);color:var(--danger)}
form{display:grid;gap:1rem;margin-top:1.5rem}
label{display:grid;gap:.4rem;font-size:.9375rem;font-weight:600;color:var(--text)}
input{width:100%;padding:.625rem .875rem;border:1px solid var(--control);border-radius:.5rem;background:var(--sunken);color:var(--heading);font:400 1rem/1.5 'Realm Text',system-ui,sans-serif}
input::placeholder{color:var(--muted);opacity:.75}
.code{text-align:center;font:400 1.25rem/1.5 ui-monospace,monospace;letter-spacing:.1em;text-transform:uppercase}
.tick{display:flex;align-items:flex-start;gap:.75rem;font-weight:400}
.tick input{flex:none;width:1.25rem;height:1.25rem;margin:.1rem 0 0;padding:0;accent-color:var(--accent)}
.tick small{display:block;font-size:.9375rem;color:var(--muted)}
.hint{margin:-.4rem 0 0;font-size:.9375rem;color:var(--muted)}
button{margin-top:.5rem;padding:.7rem 1.25rem;border:1px solid #95d5b2d9;border-radius:.5rem;background:linear-gradient(135deg,#2d6a4f,#1e4a37 55%,#133326);color:#fff;font:600 1rem/1.4 'Realm Text',system-ui,sans-serif;cursor:pointer}
button:hover{background:linear-gradient(135deg,#3d8c68,#29684b 55%,#1b4533)}
input:focus-visible,button:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.why{margin-top:1.5rem;padding-top:1rem;border-top:1px solid var(--line);font-size:.9375rem;color:var(--muted)}
.why h2{margin:0;font:600 .9375rem/1.5 'Realm Text',system-ui,sans-serif;color:var(--text)}
.why p{margin:0}
@media(min-width:64rem){.page{grid-template-columns:minmax(0,11fr) minmax(0,9fr)}
.scene{position:sticky;top:0;height:100dvh;background-position:center;-webkit-mask-image:linear-gradient(90deg,#000 76%,transparent);mask-image:linear-gradient(90deg,#000 76%,transparent)}
.scene figcaption{display:block;position:absolute;left:2.5rem;bottom:2.25rem;max-width:28rem;font:500 1.2rem/1.45 'Realm Heading',serif;color:#f1ead2;text-shadow:0 1px 2px #000,0 2px 8px #000,0 0 20px #000}}`;
