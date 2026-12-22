// SPDX-License-Identifier: GPL-2.0-or-later
import Adw from 'gi://Adw';
import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {LANGUAGES, setLanguage, tr} from './i18n.js';

export default class PainelBitaxePrefs extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window._settings = settings;
        let page = null, idle = 0;
        // Ao trocar o idioma, a página é refeita já traduzida.
        const build = () => {
            setLanguage(settings.get_string('language'));
            if (page)
                window.remove(page);
            page = this._page(settings);
            window.add(page);
        };
        build();
        const id = settings.connect('changed::language', () => {
            // Espera o seletor fechar antes de trocar a página que o contém.
            idle ||= GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                idle = 0;
                build();
                return GLib.SOURCE_REMOVE;
            });
        });
        window.connect('close-request', () => {
            settings.disconnect(id);
            if (idle)
                GLib.source_remove(idle);
            return false;
        });
    }

    _page(settings) {
        const page = new Adw.PreferencesPage();

        const update = new Adw.PreferencesGroup({title: tr('prefsUpdate')});
        const refresh = Adw.SpinRow.new_with_range(5, 600, 5);
        refresh.title = tr('prefsRefresh');
        settings.bind('refresh-seconds', refresh, 'value', Gio.SettingsBindFlags.DEFAULT);
        update.add(refresh);

        const scan = Adw.SpinRow.new_with_range(0, 1440, 5);
        scan.title = tr('prefsScan');
        scan.subtitle = tr('prefsScanHint');
        settings.bind('scan-minutes', scan, 'value', Gio.SettingsBindFlags.DEFAULT);
        update.add(scan);
        page.add(update);

        const codes = ['auto', ...Object.keys(LANGUAGES)];
        const appearance = new Adw.PreferencesGroup({title: tr('prefsAppearance')});
        const language = new Adw.ComboRow({
            title: tr('prefsLanguage'),
            model: Gtk.StringList.new([tr('prefsSystem'), ...Object.values(LANGUAGES)]),
            selected: codes.indexOf(settings.get_string('language')),
        });
        language.connect('notify::selected', () => settings.set_string('language', codes[language.selected]));
        appearance.add(language);

        const animate = new Adw.SwitchRow({title: tr('prefsAnimate'), subtitle: tr('prefsAnimateHint')});
        settings.bind('animate', animate, 'active', Gio.SettingsBindFlags.DEFAULT);
        appearance.add(animate);
        page.add(appearance);
        return page;
    }
}
