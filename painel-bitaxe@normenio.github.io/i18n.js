// SPDX-License-Identifier: GPL-2.0-or-later
// Traduções. Para acrescentar um idioma, inclua o nome em LANGUAGES e uma
// tabela em STRINGS com as mesmas chaves (testes/testar.js confere).

import GLib from 'gi://GLib';

export const LANGUAGES = {pt: 'Português', en: 'English', es: 'Español'};

export const STRINGS = {
    pt: {
        summary: 'Resumo',
        totalHashrate: 'Hashrate total',
        power: 'Consumo',
        efficiency: 'Eficiência',
        hottest: 'Mais quente',
        hashrateShare: 'Hashrate por Bitaxe',
        expected: '{pct}% do esperado',
        offline: 'Offline',
        connecting: 'Conectando…',
        forget: 'Esquecer esta Bitaxe',
        identify: 'Identificar: mostra “Hi!” na tela da Bitaxe',
        identifyOn: '{name}: “Hi!” na tela por 30 segundos',
        identifyOff: '{name}: “Hi!” apagado',
        identifyUnsupported: '{name}: precisa do AxeOS 2.12 ou mais novo',
        identifyFailed: '{name}: não respondeu',
        countOffline: '{n} offline',
        allOnline: 'todas online',
        average: 'média {value} · {period}',
        collecting: 'coletando histórico…',
        perDay: '{kwh} kWh por dia',
        search: 'Buscar Bitaxes na rede',
        searching: 'Buscando Bitaxes na rede…',
        searchingShort: 'Buscando…',
        noneFound: 'Nenhuma Bitaxe encontrada.',
        searchFailed: 'Busca falhou: {error}',
        noNetwork: 'nenhuma rede local encontrada',
        updated: 'Atualizado às {time}',
        settings: 'Configurações',
        prefsUpdate: 'Atualização',
        prefsRefresh: 'Ler as Bitaxes a cada (segundos)',
        prefsScan: 'Buscar novas Bitaxes a cada (minutos)',
        prefsScanHint: '0 = só ao clicar em "Buscar Bitaxes na rede"',
        prefsAppearance: 'Aparência',
        prefsLanguage: 'Idioma',
        prefsSystem: 'Idioma do sistema',
        prefsAnimate: 'Girar as hélices',
        prefsAnimateHint: 'Na barra e nos cartões; ficam paradas quando a Bitaxe está offline',
    },
    en: {
        summary: 'Summary',
        totalHashrate: 'Total hashrate',
        power: 'Power',
        efficiency: 'Efficiency',
        hottest: 'Hottest',
        hashrateShare: 'Hashrate by Bitaxe',
        expected: '{pct}% of expected',
        offline: 'Offline',
        connecting: 'Connecting…',
        forget: 'Forget this Bitaxe',
        identify: 'Identify: shows “Hi!” on the Bitaxe screen',
        identifyOn: '{name}: “Hi!” on screen for 30 seconds',
        identifyOff: '{name}: “Hi!” dismissed',
        identifyUnsupported: '{name}: requires AxeOS 2.12 or newer',
        identifyFailed: '{name}: no response',
        countOffline: '{n} offline',
        allOnline: 'all online',
        average: 'average {value} · {period}',
        collecting: 'collecting history…',
        perDay: '{kwh} kWh per day',
        search: 'Search the network for Bitaxes',
        searching: 'Searching the network for Bitaxes…',
        searchingShort: 'Searching…',
        noneFound: 'No Bitaxe found.',
        searchFailed: 'Search failed: {error}',
        noNetwork: 'no local network found',
        updated: 'Updated at {time}',
        settings: 'Settings',
        prefsUpdate: 'Updates',
        prefsRefresh: 'Read the Bitaxes every (seconds)',
        prefsScan: 'Search for new Bitaxes every (minutes)',
        prefsScanHint: '0 = only when clicking "Search the network for Bitaxes"',
        prefsAppearance: 'Appearance',
        prefsLanguage: 'Language',
        prefsSystem: 'System language',
        prefsAnimate: 'Spin the fans',
        prefsAnimateHint: 'In the top bar and on the cards; they stop when the Bitaxe is offline',
    },
    es: {
        summary: 'Resumen',
        totalHashrate: 'Hashrate total',
        power: 'Consumo',
        efficiency: 'Eficiencia',
        hottest: 'Más caliente',
        hashrateShare: 'Hashrate por Bitaxe',
        expected: '{pct}% de lo esperado',
        offline: 'Sin conexión',
        connecting: 'Conectando…',
        forget: 'Olvidar esta Bitaxe',
        identify: 'Identificar: muestra “Hi!” en la pantalla',
        identifyOn: '{name}: “Hi!” en pantalla durante 30 segundos',
        identifyOff: '{name}: “Hi!” apagado',
        identifyUnsupported: '{name}: requiere AxeOS 2.12 o posterior',
        identifyFailed: '{name}: no respondió',
        countOffline: '{n} sin conexión',
        allOnline: 'todas en línea',
        average: 'media {value} · {period}',
        collecting: 'recopilando historial…',
        perDay: '{kwh} kWh por día',
        search: 'Buscar Bitaxes en la red',
        searching: 'Buscando Bitaxes en la red…',
        searchingShort: 'Buscando…',
        noneFound: 'No se encontró ninguna Bitaxe.',
        searchFailed: 'La búsqueda falló: {error}',
        noNetwork: 'no se encontró ninguna red local',
        updated: 'Actualizado a las {time}',
        settings: 'Configuración',
        prefsUpdate: 'Actualización',
        prefsRefresh: 'Leer las Bitaxes cada (segundos)',
        prefsScan: 'Buscar nuevas Bitaxes cada (minutos)',
        prefsScanHint: '0 = solo al hacer clic en "Buscar Bitaxes en la red"',
        prefsAppearance: 'Apariencia',
        prefsLanguage: 'Idioma',
        prefsSystem: 'Idioma del sistema',
        prefsAnimate: 'Girar las hélices',
        prefsAnimateHint: 'En la barra y en las tarjetas; se detienen cuando la Bitaxe no tiene conexión',
    },
};

let current = {lang: 'en', locale: 'en'};

// 'auto' usa o primeiro idioma do sistema que tenha tradução; sem nenhum, inglês.
// O locale (ex.: pt-BR) define também a vírgula ou o ponto dos números.
export function pickLanguage(choice, systemNames) {
    if (choice in STRINGS)
        return {lang: choice, locale: choice};
    for (const name of systemNames) {
        const [, lang, region] = name.match(/^([a-z]{2,3})(?:_([A-Z]{2}))?/) ?? [];
        if (lang in STRINGS)
            return {lang, locale: region ? `${lang}-${region}` : lang};
    }
    return {lang: 'en', locale: 'en'};
}

export function setLanguage(choice) {
    current = pickLanguage(choice, GLib.get_language_names());
}

export const locale = () => current.locale;

export function tr(key, vars = {}) {
    const text = STRINGS[current.lang][key] ?? STRINGS.en[key] ?? key;
    return text.replace(/\{(\w+)\}/g, (m, name) => name in vars ? String(vars[name]) : m);
}
