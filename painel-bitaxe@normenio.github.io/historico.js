// SPDX-License-Identifier: GPL-2.0-or-later
// Histórico das últimas 24 h, um ponto por minuto: {t, h, w, d: {mac: h}}
// (h = hashrate em GH/s, w = consumo em W).

export const MINUTE = 60 * 1000;
export const DAY = 24 * 60 * MINUTE;
const GAP = 5 * MINUTE;     // sem dados por mais que isso, a linha é interrompida

// Dentro do mesmo minuto, a leitura mais nova substitui a anterior.
export function addPoint(points, t, totals, devices) {
    const d = {};
    for (const {mac, info} of devices) {
        if (info)
            d[mac] = Math.round(info.hashrate);
    }
    const point = {t, h: Math.round(totals.hashrate), w: Math.round(totals.power * 10) / 10, d};
    const kept = points.filter(p => p.t > t - DAY && p.t <= t);
    if (kept.length && Math.floor(kept.at(-1).t / MINUTE) === Math.floor(t / MINUTE))
        kept.pop();
    kept.push(point);
    return kept;
}

export function validPoints(points) {
    return Array.isArray(points)
        ? points.filter(p => p && Number.isFinite(p.t) && Number.isFinite(p.h) && Number.isFinite(p.w) && p.d)
        : [];
}

// Reduz a série a no máximo `buckets` médias. Devolve trechos contínuos de
// pontos {x: 0..1, v}; uma falta de dados longa separa os trechos.
export function segments(points, get, buckets) {
    const pts = points.map(p => ({t: p.t, v: get(p)})).filter(p => Number.isFinite(p.v));
    if (pts.length < 2)
        return [];
    const t0 = pts[0].t, span = pts.at(-1).t - t0 || 1;
    const out = [];
    let last = null, lastT = 0, acc = null;
    for (const p of pts) {
        const b = Math.min(buckets - 1, Math.floor((p.t - t0) / span * buckets));
        const gap = last === null || p.t - lastT > GAP;
        if (gap)
            out.push([]);
        if (gap || b !== last) {
            acc = {x: 0, v: 0, n: 0};
            out.at(-1).push(acc);
        }
        acc.x = (p.t - t0) / span;
        acc.v = (acc.v * acc.n + p.v) / (acc.n + 1);
        acc.n++;
        last = b;
        lastT = p.t;
    }
    return out.map(s => s.map(({x, v}) => ({x, v})));
}

export function stats(points, get) {
    const v = points.map(get).filter(Number.isFinite);
    return v.length < 2 ? null : {
        avg: v.reduce((s, x) => s + x, 0) / v.length,
        min: v.reduce((a, x) => Math.min(a, x), Infinity),
        max: v.reduce((a, x) => Math.max(a, x), -Infinity),
        hours: (points.at(-1).t - points[0].t) / (60 * MINUTE),
    };
}
