// SPDX-License-Identifier: GPL-2.0-or-later
// Desenho dos gráficos (cairo) dentro de um St.DrawingArea.
import Cairo from 'cairo';
import {segments} from './historico.js';

export const PALETTE = ['#3ec7b0', '#6b8afd', '#c18cf2', '#f5c04a', '#f78c6b', '#57c7e3', '#e66f8f', '#9bd16b'];
const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);

// Linha suave com área em degradê e um ponto no valor atual.
export function drawLine(area, points, get, color) {
    const cr = area.get_context();
    const [w, h] = area.get_surface_size();
    const segs = segments(points, get, Math.max(2, Math.floor(w / 4)));
    const c = rgb(color);
    const pad = 4;
    if (segs.length) {
        const vals = segs.flat().map(p => p.v);
        const max = Math.max(...vals), min = Math.min(...vals);
        // A escala cobre no mínimo 10% do valor, para não exagerar oscilações pequenas.
        const span = Math.max(max - min, max * 0.1, 1e-6);
        const floor = (max + min) / 2 - span / 2;
        const xy = p => [pad + p.x * (w - 2 * pad), h - pad - (p.v - floor) / span * (h - 2 * pad)];

        const fill = new Cairo.LinearGradient(0, 0, 0, h);
        fill.addColorStopRGBA(0, ...c, 0.38);
        fill.addColorStopRGBA(1, ...c, 0.02);
        cr.setLineWidth(1.8);
        cr.setLineJoin(Cairo.LineJoin.ROUND);
        cr.setLineCap(Cairo.LineCap.ROUND);
        for (const seg of segs) {
            const p = seg.map(xy);
            const path = () => {
                cr.moveTo(...p[0]);
                for (let i = 1; i < p.length; i++) {
                    const mx = (p[i - 1][0] + p[i][0]) / 2;
                    cr.curveTo(mx, p[i - 1][1], mx, p[i][1], ...p[i]);
                }
            };
            path();
            cr.lineTo(p.at(-1)[0], h);
            cr.lineTo(p[0][0], h);
            cr.closePath();
            cr.setSource(fill);
            cr.fill();
            path();
            cr.setSourceRGBA(...c, 1);
            cr.stroke();
        }
        const [x, y] = xy(segs.at(-1).at(-1));
        cr.setSourceRGBA(...c, 0.3);
        cr.arc(x, y, 4, 0, 2 * Math.PI);
        cr.fill();
        cr.setSourceRGBA(...c, 1);
        cr.arc(x, y, 2.2, 0, 2 * Math.PI);
        cr.fill();
    } else {
        // Ainda sem histórico: só a linha de base.
        cr.setSourceRGBA(...c, 0.35);
        cr.setLineWidth(1.5);
        cr.setDash([3, 4], 0);
        cr.moveTo(pad, h / 2);
        cr.lineTo(w - pad, h / 2);
        cr.stroke();
    }
    cr.$dispose();
}

// Rosca: rows = [{value, color}].
export function drawDonut(area, rows) {
    const cr = area.get_context();
    const [w, h] = area.get_surface_size();
    const total = rows.reduce((s, r) => s + r.value, 0);
    const radius = Math.min(w, h) / 2 - 8;
    cr.setLineWidth(14);
    if (total > 0) {
        const gap = rows.length > 1 ? 0.02 : 0;
        let a = -Math.PI / 2;
        for (const r of rows) {
            const da = r.value / total * 2 * Math.PI;
            if (da > 2 * gap) {
                cr.arc(w / 2, h / 2, radius, a + gap, a + da - gap);
                cr.setSourceRGBA(...rgb(r.color), 1);
                cr.stroke();
            }
            a += da;
        }
    } else {
        cr.arc(w / 2, h / 2, radius, 0, 2 * Math.PI);
        cr.setSourceRGBA(0.5, 0.5, 0.5, 0.25);
        cr.stroke();
    }
    cr.$dispose();
}
