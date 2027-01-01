/** the atom labels and the measured values of the working view, with their look written in, so that a picture shows what the screen shows */
export function tagsSvg(): string {
  const e = document.querySelector('.vp svg.tags') as SVGSVGElement | null; if (!e) return ''; const w = e.clientWidth || +e.getAttribute('width')!, h = e.clientHeight || +e.getAttribute('height')!, c = e.cloneNode(true) as SVGSVGElement, src = [...e.querySelectorAll('text')], dst = [...c.querySelectorAll('text')];
  src.forEach((s, i) => { const y = getComputedStyle(s); for (const k of ['font-size', 'font-weight', 'text-anchor', 'stroke-width', 'paint-order', 'stroke-linejoin', 'letter-spacing']) dst[i].setAttribute(k, y.getPropertyValue(k)); dst[i].removeAttribute('class'); });
  c.querySelectorAll('circle[stroke="#2454d6"], g[transform]').forEach(x => x.remove()); if (!c.querySelector('text, polyline')) return '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="Arial, Helvetica, sans-serif">${c.innerHTML}</svg>`;
}
