/** 5x7 bitmap font, ASCII 32..126, one 5-bit row per base-32 digit. Used by the software renderer. */
const GLYPHS = '0000000 4444404 aa00000 aavavaa 4fkeku4 opo48jj coo8lid 4400000 2488842 8422248 04lel40 044v440 0000448 000v000 00000cc 00124og ehjlphe 4c4444e eh1248v v24211e 26aiv22 vgu11he 68guhhe v124888 ehhehhe ehhf12c 0cc0cc0 0cc0448 248g842 00v0v00 8421248 eh12404 eh1dlle ehhvhhh uhhuhhu ehggghe sihhhis vgguggv vgguggg ehgnhhf hhhvhhh e44444e 72222ic hikokih ggggggv hrllhhh hhpljhh ehhhhhe uhhuggg ehhhlid uhhukih fgge11u v444444 hhhhhhe hhhhha4 hhhllla hha4ahh hhha444 v1248gv e88888e 0og4210 e22222e 4ah0000 000000v 8400000 00e1fhf ggmphhu 00eggge 11djhhf 00ehvge 69s8888 0fhhf1e ggmphhh 40c444e 2062 2ic ggiokoi c44444e 00qllhh 00mphhh 00ehhhe 00uhugg 00dj f11 00mpggg 00ege1u 88s8896 00hhhjd 00hhha4 00hhlla 00ha4ah 00hhf1e 00v248v 2448442 4444444 8442448 008l200';
const rows = [];
{
  const flat = GLYPHS.replace(/ (?=2ic|f11)/g, '').split(' ');
  for (const g of flat) rows.push([...g].map((c) => parseInt(c, 32)));
}
export const GLYPH_W = 5;
export const GLYPH_H = 7;
const digits = (s) => [...s].map((c) => parseInt(c, 32)), pairs = (s, make) => new Map(s.split(' ').map((x) => [String.fromCharCode(parseInt(x.slice(0, 4), 16)), make(x.slice(5))]));
/** Letters that are not a plain one with a mark, by code. */
const MORE = pairs('00df:ciikiik 00f8:00fjlpu 00d8:fhjlphu 00e6:00q5fkf 00c6:fkkvkkn 0153:00alnkf 0152:fkknkkf 0142:c46c44e 0141:gkogggv 0131:00c444e 20ac:69s8s96 00a3:698s88v 00ab:05aka50 00bb:0ka5ak0 00bf:4048ghe 00a1:4044444 00b0:ciic000 00d7:00ha4ah', digits);
/** The same as a letter that is there. */
const SAME = pairs('2018:\' 2019:\' 201c:" 201d:" 201e:" 2013:- 2014:- 2026:. 00b7:. 00a0:_', (x) => (x === '_' ? ' ' : x));
/** What goes above a letter, two rows, and what goes below. */
const ABOVE = pairs('0300:84 0301:24 0302:4a 0303:dm 0304:0e 0306:he 0307:04 0308:0a 030a:4a 030b:5a 030c:a4', digits), BELOW = pairs('0323:4 0326:4 0327:4 0328:2', digits);
const BOX = digits('vhhhhhv'), LEFT = digits('vgggggv'), RIGHT = digits('v11111v');
const cache = new Map();
/** Nine rows of 5 bits for a character: one above, seven for the letter, one below. What the font lacks is a box. */
export function glyph(ch) {
  if (!cache.has(ch)) cache.set(ch, build(ch));
  return cache.get(ch);
}
export const WIDE_BOX = [LEFT, RIGHT].map((x) => [0, ...x, 0]);
function build(ch) {
  const [base, ...marks] = [...ch.normalize('NFD')], known = MORE.get(base) || rows[(SAME.get(base) || base).codePointAt(0) - 32] || BOX, g = [0, ...known, 0];
  for (const m of marks) {
    const up = ABOVE.get(m), low = BELOW.get(m);
    if (low) g[8] |= low[0];
    if (!up) continue;
    if (base === 'i' || base === 'j') g[1] = g[2] = 0;
    if (g[1] || g[2]) g[0] |= up[0] || up[1]; else { g[1] = up[0]; g[2] = up[1]; }
  }
  return g;
}
