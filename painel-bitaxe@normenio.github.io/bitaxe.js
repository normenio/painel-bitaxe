// SPDX-License-Identifier: GPL-2.0-or-later
// Descoberta e leitura das Bitaxes pela API do AxeOS (GET /api/system/info).
// Não importa nada do GNOME Shell, para poder ser testado direto no gjs.

import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Soup from 'gi://Soup';

import {locale, tr} from './i18n.js';

Gio._promisify(Gio.File.prototype, 'load_contents_async', 'load_contents_finish');
Gio._promisify(Gio.SocketClient.prototype, 'connect_async', 'connect_finish');
Gio._promisify(Soup.Session.prototype, 'send_and_read_async', 'send_and_read_finish');

const PARALLEL = 64;            // conexões simultâneas durante a busca
const MAX_HOSTS = 1024;         // redes maiores que /22 são reduzidas ao /24 local
const VPN_RE = /^(tun|tap|wg|ppp|tailscale|proton|nordlynx)/;

export const ipToInt = ip => ip.split('.').reduce((n, p) => n * 256 + Number(p), 0);
export const intToIp = n => [24, 16, 8, 0].map(s => Math.floor(n / 2 ** s) % 256).join('.');

// /proc/net/route traz os endereços em hexadecimal, com os bytes invertidos.
const hexToInt = h => parseInt(h.match(/../g).reverse().join(''), 16);

// Redes diretamente ligadas às interfaces que têm rota padrão. Isso deixa de
// fora as redes virtuais (Docker, VMware, libvirt) e as VPNs.
export function parseRoutes(text) {
    const rows = text.trim().split('\n').slice(1).map(l => l.trim().split(/\s+/)).map(c => ({
        iface: c[0], dest: hexToInt(c[1]), gateway: hexToInt(c[2]), mask: hexToInt(c[7]),
    }));
    const gateways = new Map(rows
        .filter(r => r.dest === 0 && r.mask === 0 && r.gateway && !VPN_RE.test(r.iface))
        .map(r => [r.iface, r.gateway]));
    return rows
        .filter(r => gateways.has(r.iface) && r.mask && !r.gateway && intToIp(r.dest) !== '169.254.0.0')
        .map(r => ({base: r.dest, size: 2 ** 32 - r.mask, gateway: gateways.get(r.iface)}));
}

// IP deste computador na rota até o gateway (UDP: nenhum pacote é enviado).
function localIp(gateway) {
    const socket = Gio.Socket.new(Gio.SocketFamily.IPV4, Gio.SocketType.DATAGRAM, Gio.SocketProtocol.UDP);
    try {
        socket.connect(Gio.InetSocketAddress.new_from_string(intToIp(gateway), 9), null);
        return ipToInt(socket.get_local_address().get_address().to_string());
    } finally {
        socket.close();
    }
}

export function hostsOf({base, size}) {
    return Array.from({length: Math.max(0, size - 2)}, (_, i) => intToIp(base + 1 + i));
}

async function localHosts(cancellable) {
    const [bytes] = await Gio.File.new_for_path('/proc/net/route').load_contents_async(cancellable);
    const hosts = new Set();
    for (const net of parseRoutes(new TextDecoder().decode(bytes))) {
        if (net.size > MAX_HOSTS) {
            const ip = localIp(net.gateway);
            net.base = ip - ip % 256;
            net.size = 256;
        }
        hostsOf(net).forEach(h => hosts.add(h));
    }
    return [...hosts];
}

export function newSession() {
    // Sem proxy: os aparelhos estão na rede local.
    return new Soup.Session({timeout: 6, max_conns: 32, proxy_resolver: null});
}

const number = v => Number.isFinite(v) ? v : 0;
const positive = v => Number.isFinite(v) && v > 0 ? v : null;   // sensor ausente vem como -1 ou 0

// Converte a resposta do AxeOS; devolve null se o aparelho não for uma Bitaxe.
export function parseInfo(ip, d) {
    if (!d || typeof d.ASICModel !== 'string' || !Number.isFinite(d.hashRate))
        return null;
    return {
        mac: String(d.macAddr || ip).toUpperCase(),
        ip,
        name: String(d.hostname || ip),
        // A média de 1 min oscila menos; firmwares antigos só têm o valor atual.
        hashrate: number(d.hashRate_1m) || d.hashRate,     // GH/s
        power: number(d.power),                            // W
        expected: positive(d.expectedHashrate),            // GH/s
        temp: positive(d.temp),                            // °C, ASIC
        vrTemp: positive(d.vrTemp),                        // °C, regulador
    };
}

// Lê uma Bitaxe; null se não responder ou não for uma.
export async function fetchInfo(session, ip, cancellable) {
    const msg = Soup.Message.new('GET', `http://${ip}/api/system/info`);
    msg.add_flags(Soup.MessageFlags.NO_REDIRECT);
    msg.request_headers.append('Connection', 'close');     // o ESP32 tem poucos sockets
    try {
        const bytes = await session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, cancellable);
        if (msg.get_status() !== Soup.Status.OK)
            return null;
        return parseInfo(ip, JSON.parse(new TextDecoder().decode(bytes.get_data())));
    } catch {
        return null;
    }
}

// Interpreta a resposta do "Identify": 'on', 'off', 'unsupported' ou 'failed'.
export function identifyResult(status, body) {
    if (status === 404 || status === 405)
        return 'unsupported';
    if (status !== 200)
        return 'failed';
    return /no longer/i.test(body) ? 'off' : 'on';
}

// Mostra "Hi!" na tela da Bitaxe por 30 s; chamar de novo apaga. Só existe a
// partir do AxeOS 2.12.
export async function identify(session, ip, cancellable) {
    const msg = Soup.Message.new('POST', `http://${ip}/api/system/identify`);
    msg.add_flags(Soup.MessageFlags.NO_REDIRECT);
    msg.request_headers.append('Connection', 'close');
    try {
        const bytes = await session.send_and_read_async(msg, GLib.PRIORITY_DEFAULT, cancellable);
        return identifyResult(msg.get_status(), new TextDecoder().decode(bytes.get_data() ?? new Uint8Array()));
    } catch {
        return 'failed';
    }
}

async function portOpen(client, ip, cancellable) {
    try {
        const conn = await client.connect_async(Gio.InetSocketAddress.new_from_string(ip, 80), cancellable);
        conn.close(null);
        return true;
    } catch {
        return false;
    }
}

// Percorre a rede local e chama onFound(info) para cada Bitaxe encontrada.
export async function scan(session, cancellable, onFound) {
    const queue = await localHosts(cancellable);
    if (!queue.length)
        throw new Error(tr('noNetwork'));
    const client = new Gio.SocketClient({timeout: 2, enable_proxy: false});
    const worker = async () => {
        while (queue.length && !cancellable.is_cancelled()) {
            const ip = queue.shift();
            if (!await portOpen(client, ip, cancellable))
                continue;
            const info = await fetchInfo(session, ip, cancellable);
            if (info && !cancellable.is_cancelled())
                onFound(info);
        }
    };
    await Promise.all(Array.from({length: PARALLEL}, worker));
}

// Lista de Bitaxes conhecidas, identificadas pelo MAC (o IP pode mudar).
export class Fleet {
    constructor(json = '[]') {
        this.devices = new Map();
        try {
            for (const {mac, ip, name} of JSON.parse(json)) {
                if (mac && ip)
                    this.devices.set(mac, {mac, ip, name: name || ip, info: null, misses: 0});
            }
        } catch {
            // Lista inválida: a próxima busca refaz.
        }
    }

    seen(info) {
        const {mac, ip, name} = info;
        this.devices.set(mac, {mac, ip, name, info, misses: 0});
    }

    // Uma falha isolada é tolerada; a partir da segunda seguida, fica offline.
    missed(mac) {
        const d = this.devices.get(mac);
        if (d && ++d.misses >= 2)
            d.info = null;
    }

    get list() {
        return [...this.devices.values()].sort((a, b) =>
            a.name.localeCompare(b.name, locale(), {numeric: true}) || a.mac.localeCompare(b.mac));
    }

    get totals() {
        const on = this.list.filter(d => d.info);
        return {
            online: on.length,
            known: this.devices.size,
            hashrate: on.reduce((s, d) => s + d.info.hashrate, 0),
            power: on.reduce((s, d) => s + d.info.power, 0),
        };
    }

    toJSON() {
        return this.list.map(({mac, ip, name}) => ({mac, ip, name}));
    }

    async poll(session, cancellable) {
        const answered = new Set();
        const asked = [...this.devices.values()];
        await Promise.all([...new Set(asked.map(d => d.ip))].map(async ip => {
            const info = await fetchInfo(session, ip, cancellable);
            if (info && !cancellable.is_cancelled()) {
                answered.add(info.mac);
                this.seen(info);
            }
        }));
        if (!cancellable.is_cancelled())
            asked.filter(d => !answered.has(d.mac)).forEach(d => this.missed(d.mac));
    }
}

const fixed = (v, digits) => v.toLocaleString(locale(), {minimumFractionDigits: digits, maximumFractionDigits: digits});

export function fmtHashrate(ghs) {
    if (ghs >= 999995)
        return `${fixed(ghs / 1e6, 2)} PH/s`;
    return ghs >= 999.5 ? `${fixed(ghs / 1000, 2)} TH/s` : `${fixed(ghs, 0)} GH/s`;
}

export const fmtPower = w => w >= 1000 ? `${fixed(w / 1000, 2)} kW` : `${fixed(w, 1)} W`;
export const fmtTemp = t => t === null ? '—' : `${fixed(t, 0)}°C`;
export const fmtEfficiency = (w, ghs) => ghs > 0 ? `${fixed(w / (ghs / 1000), 1)} J/TH` : '—';
export const fmtCount = t => t.online === t.known ? `${t.online}` : `${t.online}/${t.known}`;
