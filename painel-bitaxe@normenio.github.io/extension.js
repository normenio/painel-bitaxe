// SPDX-License-Identifier: GPL-2.0-or-later
// Painel Bitaxe — indicador da barra superior do GNOME Shell 46.
// Mostra a quantidade de Bitaxes da rede, o hashrate total e o consumo.

import GObject from 'gi://GObject';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import St from 'gi://St';
import Clutter from 'gi://Clutter';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {Fleet, identify, newSession, scan, fmtHashrate, fmtPower, fmtCount, fmtTemp, fmtEfficiency} from './bitaxe.js';
import {setLanguage, locale, tr} from './i18n.js';
import {addPoint, validPoints, stats} from './historico.js';
import {PALETTE, drawLine, drawDonut} from './graficos.js';

Gio._promisify(Gio.File.prototype, 'replace_contents_bytes_async', 'replace_contents_finish');

const HIST_FILE = GLib.build_filenamev([GLib.get_user_cache_dir(), 'painel-bitaxe', 'historico.json']);
const GREEN = '#57e389', AMBER = '#f5c04a', RED = '#ff7b63', GRAY = '#8a8f94';
const TEAL = '#3ec7b0';

const level = (v, warn, bad) => v === null ? '' : v >= bad ? RED : v >= warn ? AMBER : '';
// O CSS do GNOME Shell não aceita transparência em cores hexadecimais.
const translucent = hex => `rgba(${[1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(', ')}, 0.15)`;
const colored = (label, color) => (label.style = color ? `color: ${color};` : '');

function text(style_class = '', props = {}) {
    return new St.Label({style_class, y_align: Clutter.ActorAlign.CENTER, ...props});
}

function vbox(style_class, props = {}) {
    return new St.BoxLayout({style_class, vertical: true, x_expand: true, ...props});
}

// Bloco com título, valor e uma linha de apoio; `chart` entra entre os dois últimos.
function makeTile(title, chart = null) {
    const box = vbox('bitaxe-card');
    const value = text('bitaxe-value');
    const sub = text('bitaxe-dim');
    box.add_child(text('bitaxe-dim', {text: title}));
    box.add_child(value);
    if (chart)
        box.add_child(chart);
    box.add_child(sub);
    return {box, value, sub};
}

function makeChart(style_class, draw) {
    const area = new St.DrawingArea({style_class, x_expand: true});
    area.connect('repaint', draw);
    return area;
}

// Frente de mineradora dos cartões: caixa e grade fixas, com as pás girando no meio.
const MinerFan = GObject.registerClass(
class MinerFan extends St.Widget {
    constructor(dir) {
        super({layout_manager: new Clutter.BinLayout(), y_align: Clutter.ActorAlign.CENTER});
        const layer = name => {
            const icon = new St.Icon({gicon: Gio.icon_new_for_string(`${dir}/miner-${name}.svg`), icon_size: 56});
            this.add_child(icon);
            return icon;
        };
        layer('body');
        this._blades = layer('blades');
        this._blades.set_pivot_point(0.5, 67 / 118);    // centro das pás no desenho
        layer('grille');
    }

    step(degrees) {
        this._blades.rotation_angle_z = (this._blades.rotation_angle_z + degrees) % 360;
    }
});

// Cartão de uma Bitaxe. O clique abre a página dela (AxeOS).
const DeviceCard = GObject.registerClass(
class DeviceCard extends St.Button {
    constructor(mac, dir, getPoints, onForget, onIdentify) {
        super({style_class: 'bitaxe-card bitaxe-device', can_focus: true, x_expand: true});
        const box = vbox('bitaxe-device-box');
        this.set_child(box);
        const top = new St.BoxLayout({style_class: 'bitaxe-card-top'});
        this.fan = new MinerFan(dir);
        top.add_child(this.fan);
        const info = vbox('bitaxe-device-box', {y_align: Clutter.ActorAlign.CENTER});
        top.add_child(info);
        box.add_child(top);

        const head = new St.BoxLayout({style_class: 'bitaxe-row'});
        this._dot = new St.Widget({style_class: 'bitaxe-dot', y_align: Clutter.ActorAlign.CENTER});
        this._name = text('bitaxe-name');
        this._ip = text('bitaxe-dim', {x_expand: true});
        this._chip = text('bitaxe-chip');
        this._forget = new St.Button({
            style_class: 'bitaxe-forget', can_focus: true,
            accessible_name: tr('forget'),
            child: new St.Icon({icon_name: 'user-trash-symbolic', icon_size: 14}),
        });
        this._forgetId = this._forget.connect('clicked', onForget);
        this.identify = new St.Button({
            style_class: 'bitaxe-forget', can_focus: true, track_hover: true,
            y_align: Clutter.ActorAlign.CENTER, accessible_name: tr('identify'),
            child: new St.Icon({gicon: Gio.icon_new_for_string(`${dir}/identify-symbolic.svg`), icon_size: 14}),
        });
        this._identifyId = this.identify.connect('clicked', onIdentify);
        for (const w of [this._dot, this._name, this._ip, this._chip, this.identify, this._forget])
            head.add_child(w);
        info.add_child(head);

        const main = this._main = new St.BoxLayout({style_class: 'bitaxe-row'});
        this._hash = text('bitaxe-hash');
        main.add_child(this._hash);
        this._chart = makeChart('bitaxe-spark', a => drawLine(a, getPoints(), p => p.d[mac], TEAL));
        main.add_child(this._chart);
        info.add_child(main);

        const minis = this._minis = new St.BoxLayout({style_class: 'bitaxe-minis'});
        const mini = title => {
            const t = vbox('bitaxe-mini');
            const value = text('bitaxe-mini-value');
            t.add_child(text('bitaxe-dim', {text: title}));
            t.add_child(value);
            minis.add_child(t);
            return value;
        };
        this._power = mini(tr('power'));
        this._eff = mini(tr('efficiency'));
        this._temp = mini('ASIC');
        this._vr = mini('VRM');
        minis.layout_manager.homogeneous = true;
        box.add_child(minis);
    }

    update(d) {
        this.ip = d.ip;
        const i = d.info;
        const offline = !i && d.misses > 0;
        this._dot.style = `background-color: ${i ? GREEN : GRAY};`;
        this._name.text = d.name;
        this._ip.text = d.ip;
        this.online = !!i;
        this.fan.opacity = i ? 255 : 110;
        this._main.visible = this._minis.visible = !!i;
        this._forget.visible = offline;
        this.identify.visible = !!i;
        const pct = i?.expected ? Math.round(i.hashrate / i.expected * 100) : null;
        const color = !i ? GRAY : pct >= 90 ? GREEN : pct >= 70 ? AMBER : RED;
        this._chip.visible = !i || pct !== null;
        this._chip.text = i ? tr('expected', {pct}) : offline ? tr('offline') : tr('connecting');
        this._chip.style = `color: ${color}; background-color: ${translucent(color)};`;
        if (!i)
            return;
        this._hash.text = fmtHashrate(i.hashrate);
        this._power.text = fmtPower(i.power);
        this._eff.text = fmtEfficiency(i.power, i.hashrate);
        this._temp.text = fmtTemp(i.temp);
        colored(this._temp, level(i.temp, 65, 70));
        this._vr.text = fmtTemp(i.vrTemp);
        colored(this._vr, level(i.vrTemp, 85, 95));
        this._chart.queue_repaint();
    }

    // Lâmpada acesa enquanto a tela da Bitaxe mostra "Hi!".
    setIdentifying(on) {
        this.identify.style_class = `bitaxe-forget${on ? ' bitaxe-identify-on' : ''}`;
    }

    destroy() {
        this._forget.disconnect(this._forgetId);
        this.identify.disconnect(this._identifyId);
        super.destroy();
    }
});

// Ventoinha da barra: o quadro fica parado e só as pás giram.
const Fan = GObject.registerClass(
class Fan extends St.Widget {
    constructor(dir) {
        super({style_class: 'bitaxe-fan-box', layout_manager: new Clutter.BinLayout(), y_align: Clutter.ActorAlign.CENTER});
        const layer = name => {
            const icon = new St.Icon({
                gicon: Gio.icon_new_for_string(`${dir}/fan-${name}-symbolic.svg`),
                style_class: 'system-status-icon bitaxe-fan',
            });
            this.add_child(icon);
            return icon;
        };
        layer('frame');
        this._blades = layer('blades');
        this._blades.set_pivot_point(0.5, 0.5);
        this._timerId = null;
    }

    // Passos a 12 quadros por segundo, em vez de acompanhar a tela (60 ou mais),
    // para gastar pouco: a barra fica visível o tempo todo.
    start() {
        if (this._timerId)
            return;
        this._timerId = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 80, () => {
            if (this.mapped)
                this._blades.rotation_angle_z = (this._blades.rotation_angle_z + 15) % 360;
            return GLib.SOURCE_CONTINUE;
        });
    }

    stop() {
        if (this._timerId) {
            GLib.Source.remove(this._timerId);
            this._timerId = null;
        }
    }

    destroy() {
        this.stop();
        super.destroy();
    }
});

const BitaxeIndicator = GObject.registerClass(
class BitaxeIndicator extends PanelMenu.Button {
    constructor(ext, points = []) {
        super(0.0, 'Painel Bitaxe');
        this._path = ext.path;
        this._cardFansId = null;
        this._settings = ext.getSettings();
        this._session = newSession();
        this._cancellable = new Gio.Cancellable();
        this._fleet = new Fleet(this._settings.get_string('devices'));
        this._cards = new Map();
        this._points = points;
        this._slices = [];
        this._histSavedAt = Date.now();
        this._timers = {};
        this._scanning = false;
        this._polling = false;
        this._status = '';
        this._hint = '';
        this._notice = '';
        this._identifying = new Set();

        const box = new St.BoxLayout({style_class: 'panel-status-menu-box'});
        this._fan = new Fan(`${ext.path}/icons`);
        box.add_child(this._fan);
        this._label = new St.Label({y_align: Clutter.ActorAlign.CENTER});
        box.add_child(this._label);
        this.add_child(box);

        this._buildMenu(ext);
        this._render();

        this._settingsIds = [
            this._settings.connect('changed::refresh-seconds', () => this._schedule()),
            this._settings.connect('changed::scan-minutes', () => this._schedule()),
            this._settings.connect('changed::animate', () => this._render()),
        ];
        // Ao trocar de rede ou voltar da suspensão, procura de novo.
        this._monitor = Gio.NetworkMonitor.get_default();
        this._monitorId = this._monitor.connect('network-changed', (_m, available) => {
            if (available && this._settings.get_int('scan-minutes') > 0)
                this._timer('network', 5, () => this._scan(), false);
        });

        this._loadHistory();
        this._schedule();
        this._poll();
        if (this._settings.get_int('scan-minutes') > 0)
            this._scan();
    }

    _buildMenu(ext) {
        const section = new PopupMenu.PopupMenuSection();
        const box = vbox('bitaxe-menu');
        section.actor.add_child(box);
        this.menu.addMenuItem(section);

        const tabs = new St.BoxLayout({style_class: 'bitaxe-minis'});
        box.add_child(tabs);
        this._pages = {};
        const page = (key, title) => {
            const button = new St.Button({label: title, can_focus: true, x_expand: true, style_class: 'button bitaxe-tab'});
            button.connect('clicked', () => this._showPage(key));
            tabs.add_child(button);
            const content = vbox('bitaxe-page');
            const scroll = new St.ScrollView({
                style_class: 'bitaxe-scroll',
                hscrollbar_policy: St.PolicyType.NEVER,
                vscrollbar_policy: St.PolicyType.AUTOMATIC,
                overlay_scrollbars: false,      // barra ao lado, sem cobrir os valores
                child: content,
            });
            box.add_child(scroll);
            this._pages[key] = {button, scroll};
            return content;
        };
        const summary = page('resumo', tr('summary'));
        this._list = page('bitaxes', 'Bitaxes');
        this._list.add_style_class_name('bitaxe-page-scroll');
        this._showPage('resumo');

        const row = (...tiles) => {
            const b = new St.BoxLayout({style_class: 'bitaxe-tiles'});
            b.layout_manager.homogeneous = true;
            tiles.forEach(t => b.add_child(t.box));
            summary.add_child(b);
        };
        this._charts = [
            makeChart('bitaxe-chart', a => drawLine(a, this._points, p => p.h, TEAL)),
            makeChart('bitaxe-chart', a => drawLine(a, this._points, p => p.w, AMBER)),
        ];
        this._hash = makeTile(tr('totalHashrate'), this._charts[0]);
        this._power = makeTile(tr('power'), this._charts[1]);
        row(this._hash, this._power);

        this._dots = new St.BoxLayout({style_class: 'bitaxe-squares'});
        this._count = makeTile('Bitaxes', this._dots);
        this._eff = makeTile(tr('efficiency'));
        this._hot = makeTile(tr('hottest'));
        row(this._count, this._eff, this._hot);

        const share = vbox('bitaxe-card bitaxe-share');
        share.add_child(text('bitaxe-dim', {text: tr('hashrateShare')}));
        const shareRow = new St.BoxLayout({style_class: 'bitaxe-share-row'});
        this._donut = makeChart('bitaxe-donut', a => drawDonut(a, this._slices));
        this._donut.set({x_expand: false, y_align: Clutter.ActorAlign.CENTER});
        shareRow.add_child(this._donut);
        this._legend = vbox('bitaxe-legend', {y_align: Clutter.ActorAlign.CENTER});
        shareRow.add_child(this._legend);
        share.add_child(shareRow);
        summary.add_child(share);

        // Rodapé: situação à esquerda e ações em ícones à direita.
        const footer = new St.BoxLayout({style_class: 'bitaxe-footer'});
        this._info = text('bitaxe-dim', {x_expand: true});
        footer.add_child(this._info);
        // Com o mouse ou o foco no ícone, o nome da ação ocupa o lugar da situação.
        this._hintFor = (button, title) => {
            const sync = () => {
                if (button.hover || button.has_key_focus())
                    this._hint = title;
                else if (this._hint === title)
                    this._hint = '';
                this._renderInfo();
            };
            button.connect('notify::hover', sync);
            button.connect('key-focus-in', sync);
            button.connect('key-focus-out', sync);
        };
        const action = (icon, title, fn) => {
            const button = new St.Button({
                style_class: 'bitaxe-action', can_focus: true, track_hover: true, accessible_name: title,
                child: new St.Icon({icon_name: icon, icon_size: 16}),
            });
            button.connect('clicked', fn);
            this._hintFor(button, title);
            footer.add_child(button);
            return button;
        };
        this._searchButton = action('view-refresh-symbolic', tr('search'), () => {
            this._hint = '';
            this._scan();
        });
        this._settingsButton = action('emblem-system-symbolic', tr('settings'), () => {
            this.menu.close();
            ext.openPreferences();
        });
        box.add_child(footer);

        this._menuId = this.menu.connect('open-state-changed', (_m, open) => {
            if (open)
                this._poll();
            this._syncCardFans();
        });
    }

    _showPage(key) {
        for (const [k, {button, scroll}] of Object.entries(this._pages)) {
            scroll.visible = k === key;
            button.style_class = `button bitaxe-tab${k === key ? ' bitaxe-tab-on' : ''}`;
        }
        this._syncCardFans();
    }

    // As ventoinhas dos cartões só giram enquanto a aba Bitaxes está à vista.
    _syncCardFans() {
        const on = this.menu.isOpen && this._pages.bitaxes?.scroll.visible && this._settings.get_boolean('animate');
        if (on && !this._cardFansId) {
            this._cardFansId = GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 80, () => {
                for (const card of this._cards.values()) {
                    if (card.online)
                        card.fan.step(15);
                }
                return GLib.SOURCE_CONTINUE;
            });
        } else if (!on && this._cardFansId) {
            GLib.Source.remove(this._cardFansId);
            this._cardFansId = null;
        }
    }

    async _loadHistory() {
        const cancellable = this._cancellable;
        let saved = [];
        try {
            const [bytes] = await Gio.File.new_for_path(HIST_FILE).load_contents_async(cancellable);
            saved = validPoints(JSON.parse(new TextDecoder().decode(bytes)));
        } catch {
            // Primeira execução ou arquivo inválido: começa vazio.
        }
        if (cancellable.is_cancelled())
            return;
        // Leituras feitas enquanto o arquivo carregava vêm depois das salvas.
        const first = this._points[0]?.t ?? Infinity;
        this._points = [...saved.filter(p => p.t < first), ...this._points];
        this._histLoaded = true;
        this._render();
    }

    _record() {
        const list = this._fleet.list;
        // Sem nenhuma resposta (rede caída) ou com leitura incompleta, não
        // registra: o total pareceria ter despencado.
        if (this._scanning || !list.some(d => d.info) || list.some(d => !d.info && d.misses < 2))
            return;
        this._points = addPoint(this._points, Date.now(), this._fleet.totals, list);
        if (Date.now() - this._histSavedAt > 2 * 60 * 1000)
            this._saveHistory();
    }

    async _saveHistory() {
        if (!this._histLoaded || !this._points.length)
            return;
        this._histSavedAt = Date.now();
        try {
            GLib.mkdir_with_parents(GLib.path_get_dirname(HIST_FILE), 0o700);
            const bytes = new GLib.Bytes(new TextEncoder().encode(JSON.stringify(this._points)));
            await Gio.File.new_for_path(HIST_FILE).replace_contents_bytes_async(
                bytes, null, false, Gio.FileCreateFlags.REPLACE_DESTINATION, null);
        } catch (e) {
            console.warn(`Painel Bitaxe: não foi possível gravar o histórico: ${e.message}`);
        }
    }

    _timer(name, seconds, fn, repeat = true) {
        if (this._timers[name])
            GLib.source_remove(this._timers[name]);
        this._timers[name] = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, seconds, () => {
            if (!repeat)
                delete this._timers[name];
            fn();
            return repeat ? GLib.SOURCE_CONTINUE : GLib.SOURCE_REMOVE;
        });
    }

    _schedule() {
        this._timer('poll', this._settings.get_int('refresh-seconds'), () => this._poll());
        const minutes = this._settings.get_int('scan-minutes');
        if (minutes > 0) {
            this._timer('scan', minutes * 60, () => this._scan());
        } else if (this._timers.scan) {
            GLib.source_remove(this._timers.scan);
            delete this._timers.scan;
        }
    }

    async _poll() {
        if (this._polling || !this._fleet.devices.size)
            return;
        const cancellable = this._cancellable;
        this._polling = true;
        await this._fleet.poll(this._session, cancellable);
        this._polling = false;
        if (cancellable.is_cancelled())
            return;
        this._stamp();
        this._save();
        this._record();
        this._render();
    }

    async _scan() {
        if (this._scanning)
            return;
        const cancellable = this._cancellable;
        this._scanning = true;
        this._render();
        let error = null;
        try {
            await scan(this._session, cancellable, info => {
                this._fleet.seen(info);
                this._render();
            });
        } catch (e) {
            error = e;
        }
        this._scanning = false;
        if (cancellable.is_cancelled())
            return;
        if (error)
            this._status = tr('searchFailed', {error: error.message});
        else
            this._stamp();
        this._save();
        this._render();
    }

    _stamp() {
        this._status = tr('updated', {time: GLib.DateTime.new_now_local().format('%H:%M:%S')});
    }

    _save() {
        const json = JSON.stringify(this._fleet);
        if (json !== this._settings.get_string('devices'))
            this._settings.set_string('devices', json);
    }

    _forget(mac) {
        this._fleet.devices.delete(mac);
        this._save();
        this._render();
    }

    async _identify(mac) {
        const d = this._fleet.devices.get(mac);
        // Um segundo pedido apagaria o aviso: espera a resposta do primeiro.
        if (!d || this._identifying.has(mac))
            return;
        const cancellable = this._cancellable;
        this._identifying.add(mac);
        const result = await identify(this._session, d.ip, cancellable);
        this._identifying.delete(mac);
        if (cancellable.is_cancelled())
            return;
        const name = d.name;
        this._notice = {
            on: () => tr('identifyOn', {name}),
            off: () => tr('identifyOff', {name}),
            unsupported: () => tr('identifyUnsupported', {name}),
            failed: () => tr('identifyFailed', {name}),
        }[result]();
        this._timer('notice', 6, () => {
            this._notice = '';
            this._renderInfo();
        }, false);
        if (result === 'on' || result === 'off') {
            this._cards.get(mac)?.setIdentifying(result === 'on');
            this._timer(`identify-${mac}`, result === 'on' ? 30 : 0, () => this._cards.get(mac)?.setIdentifying(false), false);
        }
        this._renderInfo();
    }

    _render() {
        const t = this._fleet.totals;
        const [count, hash, power] = [fmtCount(t), fmtHashrate(t.hashrate), fmtPower(t.power)];
        this._label.text = t.known ? `${count} • ${hash} • ${power}` : this._scanning ? tr('searchingShort') : '0';
        // Gira enquanto houver Bitaxe online.
        if (t.online > 0 && this._settings.get_boolean('animate'))
            this._fan.start();
        else
            this._fan.stop();
        this._syncCardFans();
        this._renderInfo();

        const list = this._fleet.list;
        this._renderSummary(t, list);
        this._renderCards(list);
    }

    _renderInfo() {
        this._info.text = this._notice || this._hint || (this._scanning ? tr('searching')
            : this._fleet.devices.size ? this._status
                : this._status && `${tr('noneFound')} ${this._status}`);
    }

    _renderSummary(t, list) {
        const online = list.filter(d => d.info);
        const average = (get, fmt) => {
            const s = stats(this._points, get);
            if (!s)
                return tr('collecting');
            const period = s.hours >= 1 ? `${Math.round(s.hours)} h` : `${Math.max(1, Math.round(s.hours * 60))} min`;
            return tr('average', {value: fmt(s.avg), period});
        };
        this._hash.value.text = fmtHashrate(t.hashrate);
        this._hash.sub.text = average(p => p.h, fmtHashrate);
        this._power.value.text = fmtPower(t.power);
        this._power.sub.text = average(p => p.w, fmtPower);
        this._charts.forEach(c => c.queue_repaint());

        const off = t.known - t.online;
        this._count.value.text = fmtCount(t);
        colored(this._count.value, off ? AMBER : t.known ? GREEN : '');
        this._count.sub.text = !t.known ? '' : off ? tr('countOffline', {n: off}) : tr('allOnline');
        this._dots.destroy_all_children();
        // Com muitas Bitaxes, os quadradinhos não caberiam no bloco.
        for (const d of list.slice(0, 10))
            this._dots.add_child(new St.Widget({style_class: 'bitaxe-square', style: `background-color: ${d.info ? GREEN : GRAY};`}));

        this._eff.value.text = fmtEfficiency(t.power, t.hashrate);
        this._eff.sub.text = tr('perDay', {
            kwh: (t.power * 24 / 1000).toLocaleString(locale(), {maximumFractionDigits: 1}),
        });

        const hot = online.filter(d => d.info.temp !== null).sort((a, b) => b.info.temp - a.info.temp)[0];
        this._hot.value.text = fmtTemp(hot?.info.temp ?? null);
        colored(this._hot.value, level(hot?.info.temp ?? null, 65, 70));
        this._hot.sub.text = hot?.name ?? '';

        // A cor segue a ordem da lista, para cada Bitaxe manter a sua.
        this._slices = list.map((d, i) => ({d, color: PALETTE[i % PALETTE.length], value: d.info?.hashrate ?? 0}))
            .filter(s => s.d.info).sort((a, b) => b.value - a.value);
        this._donut.queue_repaint();
        this._legend.destroy_all_children();
        for (const s of this._slices) {
            const line = new St.BoxLayout({style_class: 'bitaxe-row'});
            line.add_child(new St.Widget({style_class: 'bitaxe-square', style: `background-color: ${s.color};`, y_align: Clutter.ActorAlign.CENTER}));
            line.add_child(text('', {text: s.d.name, x_expand: true}));
            line.add_child(text('bitaxe-legend-hash', {text: fmtHashrate(s.value)}));
            line.add_child(text('bitaxe-dim bitaxe-legend-pct', {text: t.hashrate > 0 ? `${Math.round(s.value / t.hashrate * 100)}%` : '—'}));
            this._legend.add_child(line);
        }
    }

    // Os cartões são reaproveitados, para não perder o foco com o menu aberto.
    _renderCards(list) {
        for (const [mac, card] of this._cards) {
            if (!this._fleet.devices.has(mac)) {
                card.destroy();
                this._cards.delete(mac);
            }
        }
        list.forEach((d, i) => {
            let card = this._cards.get(d.mac);
            if (!card) {
                card = new DeviceCard(d.mac, `${this._path}/icons`, () => this._points,
                    () => this._forget(d.mac), () => this._identify(d.mac));
                this._hintFor(card.identify, tr('identify'));
                card.connect('clicked', () => {
                    this.menu.close();
                    Gio.AppInfo.launch_default_for_uri(`http://${card.ip}/`, global.create_app_launch_context(0, -1));
                });
                this._cards.set(d.mac, card);
                this._list.add_child(card);
            }
            card.update(d);
            this._list.set_child_at_index(card, i);
        });
    }

    destroy() {
        this._saveHistory();
        this._cancellable.cancel();
        this._session.abort();
        Object.values(this._timers).forEach(id => GLib.source_remove(id));
        this._timers = {};
        this._settingsIds.forEach(id => this._settings.disconnect(id));
        this._monitor.disconnect(this._monitorId);
        this.menu.disconnect(this._menuId);
        if (this._cardFansId) {
            GLib.Source.remove(this._cardFansId);
            this._cardFansId = null;
        }
        this._fan.destroy();
        this._cards.forEach(card => card.destroy());
        this._cards.clear();
        super.destroy();
    }
});

export default class PainelBitaxe extends Extension {
    enable() {
        this._settings = this.getSettings();
        this._languageId = this._settings.connect('changed::language', () => this._rebuild());
        setLanguage(this._settings.get_string('language'));
        this._indicator = new BitaxeIndicator(this);
        Main.panel.addToStatusArea(this.uuid, this._indicator);
    }

    // Troca de idioma: refaz o indicador no mesmo lugar, mantendo o histórico.
    _rebuild() {
        const {container, _points: points} = this._indicator;
        const position = container.get_parent()?.get_children().indexOf(container) ?? 0;
        this._indicator.destroy();
        setLanguage(this._settings.get_string('language'));
        this._indicator = new BitaxeIndicator(this, points);
        Main.panel.addToStatusArea(this.uuid, this._indicator, Math.max(0, position));
    }

    disable() {
        this._settings.disconnect(this._languageId);
        this._settings = null;
        this._indicator?.destroy();
        this._indicator = null;
    }
}
