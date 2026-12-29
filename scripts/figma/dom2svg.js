/* 화면(DOM)을 Figma에서 고칠 수 있는 SVG로 바꾼다 (scripts/figma/export-screens.js 가 페이지 안에서 실행).
   상자 = <rect>, 글자 = <text>(줄마다 하나), 아이콘 = 원래 SVG. 레이어 이름은 id(태그.클래스)로 남긴다. */
window.__dom2svg = function (W, H, bg) {
  const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const used = {};
  const uid = n => { n = n.replace(/[^\w가-힣.\- ]/g, '').slice(0, 40) || 'layer'; used[n] = (used[n] || 0) + 1; return used[n] > 1 ? n + '-' + used[n] : n; };
  const vis = c => c && c !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(c);
  const num = v => parseFloat(v) || 0;
  const cv = document.createElement('canvas').getContext('2d');
  const metric = {};
  function asc(font) {
    if (!metric[font]) { cv.font = font; const m = cv.measureText('가Ag'); metric[font] = [m.fontBoundingBoxAscent, m.fontBoundingBoxDescent]; }
    return metric[font];
  }
  function fam(cs) {
    const f = cs.fontFamily.split(',')[0].replace(/["']/g, '').trim();
    return /pretendard/i.test(f) ? 'Pretendard' : /plex mono/i.test(f) ? 'IBM Plex Mono' : f;
  }
  function textAttrs(cs) {
    const ls = cs.letterSpacing === 'normal' ? 0 : num(cs.letterSpacing);
    return `font-family="${esc(fam(cs))}" font-size="${num(cs.fontSize)}" font-weight="${cs.fontWeight}" fill="${cs.color}"` + (ls ? ` letter-spacing="${ls.toFixed(2)}"` : '');
  }
  function line(str, x, top, h, cs, id) {
    str = str.replace(/\s+/g, ' ').trim(); if (!str) return '';
    if (cs.textTransform === 'uppercase') str = str.toUpperCase();
    const font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`, [a, d] = asc(font);
    const y = top + (h - (a + d)) / 2 + a;
    return `<text id="${uid(id || str.slice(0, 24))}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" ${textAttrs(cs)}>${esc(str)}</text>`;
  }
  /* 글자 하나씩 위치를 재서 줄 단위로 묶는다 */
  function textNode(tn, cs) {
    const s = tn.textContent; if (!s.trim()) return '';
    const r = document.createRange(), lines = []; let cur = null;
    for (let i = 0; i < s.length; i++) {
      r.setStart(tn, i); r.setEnd(tn, i + 1);
      const b = r.getClientRects()[0]; if (!b || (!b.width && s[i] !== ' ')) continue;
      if (!cur || Math.abs(b.top - cur.top) > 2) { cur = { top: b.top, h: b.height, x: b.left, t: '' }; lines.push(cur); }
      cur.t += s[i];
    }
    return lines.map(l => line(l.t, l.x, l.top + scrollY, l.h, cs)).join('');
  }
  function box(el, cs, r) {
    let out = '';
    const x = r.left, y = r.top + scrollY, w = r.width, h = r.height;
    const rad = Math.min(num(cs.borderTopLeftRadius), w / 2, h / 2);
    const bw = ['Top', 'Right', 'Bottom', 'Left'].map(k => num(cs['border' + k + 'Width']) && cs['border' + k + 'Style'] !== 'none' ? num(cs['border' + k + 'Width']) : 0);
    const bc = ['Top', 'Right', 'Bottom', 'Left'].map(k => cs['border' + k + 'Color']);
    const same = bw.every(v => v === bw[0]) && bc.every(v => v === bc[0]) && bw[0] > 0 && vis(bc[0]);
    if (vis(cs.backgroundColor) || same) {
      const i = same ? bw[0] / 2 : 0;
      out += `<rect id="${uid('bg')}" x="${(x + i).toFixed(1)}" y="${(y + i).toFixed(1)}" width="${Math.max(0, w - 2 * i).toFixed(1)}" height="${Math.max(0, h - 2 * i).toFixed(1)}"` +
        (rad ? ` rx="${rad}"` : '') + ` fill="${vis(cs.backgroundColor) ? cs.backgroundColor : 'none'}"` + (same ? ` stroke="${bc[0]}" stroke-width="${bw[0]}"` : '') + '/>';
    }
    const ow = num(cs.outlineWidth);
    if (ow && cs.outlineStyle !== 'none' && vis(cs.outlineColor)) {
      const o = num(cs.outlineOffset) + ow / 2;
      out += `<rect id="${uid('outline')}" x="${(x - o).toFixed(1)}" y="${(y - o).toFixed(1)}" width="${(w + 2 * o).toFixed(1)}" height="${(h + 2 * o).toFixed(1)}"` + (rad ? ` rx="${rad + o}"` : '') + ` fill="none" stroke="${cs.outlineColor}" stroke-width="${ow}"/>`;
    }
    if (!same) {
      const L = (k, x1, y1, x2, y2) => bw[k] && vis(bc[k]) ? `<line id="${uid('border')}" x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${bc[k]}" stroke-width="${bw[k]}"/>` : '';
      out += L(0, x, y + bw[0] / 2, x + w, y + bw[0] / 2) + L(1, x + w - bw[1] / 2, y, x + w - bw[1] / 2, y + h) +
        L(2, x, y + h - bw[2] / 2, x + w, y + h - bw[2] / 2) + L(3, x + bw[3] / 2, y, x + bw[3] / 2, y + h);
    }
    return out;
  }
  function svgIcon(el, r) {
    const c = el.cloneNode(true);
    c.querySelectorAll('animate,animateTransform,animateMotion,set,title').forEach(n => n.remove());
    const src = [el, ...el.querySelectorAll('*')], dst = [c, ...c.querySelectorAll('*')];
    src.forEach((n, i) => {
      const d = dst[i]; if (!d || !d.setAttribute) return; const cs = getComputedStyle(n);
      ['fill', 'stroke', 'opacity', 'stroke-width'].forEach(p => { const v = cs.getPropertyValue(p); if (v && v !== 'none' || p === 'fill') d.setAttribute(p, v === 'rgb(0, 0, 0)' && !n.getAttribute(p) && p === 'stroke' ? 'none' : v); });
      d.removeAttribute('class'); d.removeAttribute('style');
    });
    if (!c.getAttribute('viewBox')) c.setAttribute('viewBox', `0 0 ${r.width} ${r.height}`);
    c.setAttribute('x', r.left.toFixed(1)); c.setAttribute('y', (r.top + scrollY).toFixed(1));
    c.setAttribute('width', r.width.toFixed(1)); c.setAttribute('height', r.height.toFixed(1));
    c.setAttribute('id', uid('icon'));
    return new XMLSerializer().serializeToString(c).replace(/ xmlns="http:\/\/www.w3.org\/2000\/svg"/, '');
  }
  function field(el, cs, r) {
    let t = '', ph = false;
    if (el.tagName === 'SELECT') t = el.options[el.selectedIndex]?.text || '';
    else if (el.type === 'checkbox' || el.type === 'radio') {
      const sz = Math.min(r.width, r.height) || 18, x = r.left, y = r.top + scrollY, on = el.checked, ac = cs.accentColor && cs.accentColor !== 'auto' ? cs.accentColor : '#4FB3A0';
      const rr = el.type === 'radio' ? sz / 2 : 3;
      return `<rect id="${uid(el.type)}" x="${x + .5}" y="${y + .5}" width="${sz - 1}" height="${sz - 1}" rx="${rr}" fill="${on ? ac : 'none'}" stroke="${on ? ac : '#77736D'}" stroke-width="1.5"/>` +
        (on ? `<path id="${uid('check')}" d="M${x + sz * .25} ${y + sz * .52} L${x + sz * .43} ${y + sz * .7} L${x + sz * .76} ${y + sz * .32}" fill="none" stroke="#171717" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>` : '');
    }
    else { t = el.value; if (!t) { t = el.placeholder || ''; ph = true; } }
    if (!t || el.type === 'date' || el.type === 'hidden') return '';
    const pcs = ph ? getComputedStyle(el, '::placeholder') : cs;
    const x = r.left + num(cs.paddingLeft) + num(cs.borderLeftWidth);
    const fake = { ...Object.fromEntries(['fontWeight', 'fontSize', 'fontFamily', 'letterSpacing', 'textTransform'].map(k => [k, cs[k]])), color: pcs.color };
    let tx = x;
    if (cs.textAlign === 'center') { cv.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`; tx = r.left + (r.width - cv.measureText(t).width) / 2; }
    const lh = num(cs.fontSize) * 1.4;
    const chev = el.tagName === 'SELECT' ? (() => { const cx = r.right - 14, cy = r.top + scrollY + r.height / 2; return `<path id="${uid('chevron')}" d="M${cx - 4} ${cy - 2} L${cx} ${cy + 2} L${cx + 4} ${cy - 2}" fill="none" stroke="${cs.color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`; })() : '';
    return chev + line(t, tx, r.top + scrollY + (el.tagName === 'TEXTAREA' ? num(cs.paddingTop) : (r.height - lh) / 2), lh, fake, ph ? 'placeholder' : 'value');
  }
  function walk(el, depth) {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || num(cs.opacity) === 0 && cs.opacity !== '') return '';
    const r = el.getBoundingClientRect();
    if (r.top + scrollY >= H) return '';
    if (cs.position === 'fixed' && !el.__fx) { el.__fx = 1; fixed.push({ z: parseInt(cs.zIndex) || 0, n: fixed.length, html: walk(el, depth) }); el.__fx = 0; return ''; }
    if (el.id === 'toast' && !el.classList.contains('show')) return '';
    let out = '';
    if (el.tagName === 'svg' || el.tagName === 'SVG') return r.width ? svgIcon(el, r) : '';
    if (/^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT)$/.test(el.tagName)) return '';
    if (r.width && r.height && el !== document.body && el !== document.documentElement) out += box(el, cs, r);
    if (/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName)) return wrap(el, cs, out + field(el, cs, r));
    for (const n of el.childNodes) {
      if (n.nodeType === 3) out += textNode(n, cs);
      else if (n.nodeType === 1) out += walk(n, depth + 1);
    }
    return wrap(el, cs, out);
  }
  function wrap(el, cs, inner) {
    if (!inner) return '';
    const op = num(cs.opacity), cls = (el.getAttribute('class') || '').trim().split(/\s+/)[0];
    const name = el.id && el.id !== 'app' ? el.id : cls ? el.tagName.toLowerCase() + '.' + cls : '';
    if (!name && op >= 1) return inner;
    return `<g id="${uid(name || el.tagName.toLowerCase())}"${op < 1 ? ` opacity="${op}"` : ''}>${inner}</g>`;
  }
  const fixed = [];
  let body = walk(document.body, 0);
  fixed.sort((a, b) => a.z - b.z || a.n - b.n).forEach(f => body += f.html);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect id="background" width="${W}" height="${H}" fill="${bg}"/>${body}</svg>`;
};
