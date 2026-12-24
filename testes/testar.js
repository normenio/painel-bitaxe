// SPDX-License-Identifier: GPL-2.0-or-later
// gjs -m testes/testar.js          → testes sem rede
// gjs -m testes/testar.js --rede   → também busca as Bitaxes de verdade
import System from 'system';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import * as Hist from '../painel-bitaxe@normenio.github.io/historico.js';
import * as I from '../painel-bitaxe@normenio.github.io/i18n.js';
import * as B from '../painel-bitaxe@normenio.github.io/bitaxe.js';

I.setLanguage('pt');
let bad = 0;
const eq = (name, got, want) => {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    bad += !ok;
    print(`${ok ? 'ok   ' : 'FALHA'} ${name}${ok ? '' : `: ${JSON.stringify(got)} ≠ ${JSON.stringify(want)}`}`);
};

const H = 'Iface Destination Gateway Flags RefCnt Use Metric Mask MTU Window IRTT\n';
const nets = B.parseRoutes(`${H}enp1s0 00000000 0101A8C0 0003 0 0 100 00000000 0 0 0
docker0 000011AC 00000000 0001 0 0 0 0000FFFF 0 0 0
tun0 00000000 0100080A 0003 0 0 50 00000000 0 0 0
tun0 0000080A 00000000 0001 0 0 50 00FFFFFF 0 0 0
enp1s0 0001A8C0 00000000 0001 0 0 100 00FFFFFF 0 0 0`);
eq('só a rede da rota padrão', nets.map(n => [B.intToIp(n.base), n.size]), [['192.168.1.0', 256]]);
const hosts = B.hostsOf(nets[0]);
eq('faixa de endereços', [hosts.length, hosts[0], hosts.at(-1)], [254, '192.168.1.1', '192.168.1.254']);

eq('ignora outro aparelho', B.parseInfo('1.1.1.1', {hashRate: 1}), null);
const a = B.parseInfo('10.0.0.1', {ASICModel: 'BM1370', macAddr: 'aa', hostname: 'Bitaxe10', hashRate: 900, hashRate_1m: 1000, power: 16});
const b = B.parseInfo('10.0.0.2', {ASICModel: 'BM1368', macAddr: 'bb', hostname: 'Bitaxe2', hashRate: 3500, power: 60.5});
const f = new B.Fleet();
f.seen(a); f.seen(b);
eq('totais', f.totals, {online: 2, known: 2, hashrate: 4500, power: 76.5});
eq('ordem natural', f.list.map(d => d.name), ['Bitaxe2', 'Bitaxe10']);
f.seen({...a, ip: '10.0.0.9'});
eq('IP novo, mesma Bitaxe', [f.devices.size, f.devices.get('AA').ip], [2, '10.0.0.9']);
f.missed('BB');
eq('uma falha é tolerada', f.totals.online, 2);
f.missed('BB');
eq('duas falhas: offline', [B.fmtCount(f.totals), f.totals.hashrate, f.totals.power], ['1/2', 1000, 16]);
eq('lista salva e relida', JSON.stringify(new B.Fleet(JSON.stringify(f))), JSON.stringify(f));
eq('lista inválida', new B.Fleet('x').totals.known, 0);
eq('formatos', [B.fmtHashrate(841.8), B.fmtHashrate(13900), B.fmtPower(136.5), B.fmtPower(1500)],
    ['842 GH/s', '13,90 TH/s', '136,5 W', '1,50 kW']);

eq('arredonda para a unidade seguinte', [B.fmtHashrate(999.6), B.fmtHashrate(999.4)], ['1,00 TH/s', '999 GH/s']);
eq('eficiência e temperatura', [B.fmtEfficiency(277, 14500), B.fmtEfficiency(1, 0), B.fmtTemp(null)], ['19,1 J/TH', '—', '—']);

eq('resposta do Identify', [
    B.identifyResult(200, '{"message":"The device says \\"Hi!\\" for 30 seconds."}'),
    B.identifyResult(200, '{"message":"The device no longer says \\"Hi!\\"."}'),
    B.identifyResult(404, '{"error":"unknown route"}'), B.identifyResult(500, '')],
['on', 'off', 'unsupported', 'failed']);

const pick = (...a) => Object.values(I.pickLanguage(...a)).join(' ');
eq('idioma do sistema', [pick('auto', ['pt_BR.UTF-8', 'pt_BR', 'pt', 'C']), pick('auto', ['es_AR', 'C']), pick('auto', ['fr_FR', 'fr', 'C'])],
    ['pt pt-BR', 'es es-AR', 'en en']);
eq('idioma escolhido', pick('es', ['pt_BR']), 'es es');
const shape = s => Object.entries(s).map(([k, v]) => `${k}:${(v.match(/\{\w+\}/g) ?? []).sort()}`).sort();
for (const l of Object.keys(I.LANGUAGES))
    eq(`tradução completa: ${l}`, shape(I.STRINGS[l]), shape(I.STRINGS.pt));
const dir = GLib.path_get_dirname(GLib.filename_from_uri(import.meta.url)[0]);
const code = ['extension', 'bitaxe', 'prefs'].map(f => new TextDecoder().decode(
    GLib.file_get_contents(`${dir}/../painel-bitaxe@normenio.github.io/${f}.js`)[1])).join('');
const used = [...new Set([...code.matchAll(/\btr\('(\w+)'/g)].map(m => m[1]))].sort();
eq('todas as chaves são usadas e existem', used, Object.keys(I.STRINGS.pt).sort());
I.setLanguage('en');
eq('números em inglês', [B.fmtHashrate(13900), I.tr('updated', {time: '10:00'})], ['13.90 TH/s', 'Updated at 10:00']);

const M = Hist.MINUTE;
const add = (pts, t, h) => Hist.addPoint(pts, t, {hashrate: h, power: 10}, [{mac: 'AA', info: {hashrate: h}}, {mac: 'BB', info: null}]);
let pts = add(add([], 10 * M, 100), 10 * M + 15000, 200);
eq('um ponto por minuto', pts, [{t: 10 * M + 15000, h: 200, w: 10, d: {AA: 200}}]);
eq('descarta depois de 24 h', add(pts, 10 * M + 15000 + Hist.DAY, 5).length, 1);
pts = [0, 1, 2, 30, 31].reduce((p, m) => add(p, (100 + m) * M, m), []);
eq('falta de dados separa a linha', Hist.segments(pts, p => p.h, 50).map(s => s.length), [3, 2]);
eq('Bitaxe sem dados não tem linha', Hist.segments(pts, p => p.d.BB, 50), []);
pts = Array.from({length: 1440}, (_, i) => ({t: i * M, h: 7, w: 1, d: {}}));
eq('série reduzida', [Hist.segments(pts, p => p.h, 50)[0].length, Hist.stats(pts, p => p.h).avg], [50, 7]);
eq('histórico inválido', [Hist.validPoints({}), Hist.validPoints([null, {t: 1}])], [[], []]);

if (System.programArgs.includes('--rede')) {
    const session = B.newSession(), c = new Gio.Cancellable(), fleet = new B.Fleet();
    const t0 = GLib.get_monotonic_time();
    await B.scan(session, c, i => fleet.seen(i));
    print(`\nBusca: ${((GLib.get_monotonic_time() - t0) / 1e6).toFixed(1)} s`);
    await fleet.poll(session, c);
    fleet.list.forEach(d => print(`${d.ip}\t${d.name}\t${d.info ? `${B.fmtHashrate(d.info.hashrate)}\t${B.fmtPower(d.info.power)}` : 'offline'}`));
    const t = fleet.totals;
    print(`TOTAL ${B.fmtCount(t)} • ${B.fmtHashrate(t.hashrate)} • ${B.fmtPower(t.power)}`);
}
System.exit(bad ? 1 : 0);
