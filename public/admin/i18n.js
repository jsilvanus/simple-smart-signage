// Admin interface language: Finnish (default), Swedish and English.
// The choice is kept in localStorage; without one, the browser language decides (fi when unsupported).
// Static text is marked in index.html with data-i18n (text) and data-i18n-attrs="attr:key;attr:key" (attributes).

export const LANGS = ['fi', 'sv', 'en'];
export const STORAGE_KEY = 'sissi-admin-lang';

export const MESSAGES = {
  fi: {
    'app.title': 'SiSSi-hallinta',
    'login.subtitle': 'Kirjaudu hallitaksesi näyttöjä ja soittolistoja.',
    'login.password': 'Ylläpitäjän salasana',
    'login.submit': 'Kirjaudu',
    'login.or': 'tai',
    'login.tunnus': 'Kirjaudu Tunnuksella',
    'login.logo': 'SiSSi-logo',
    'lang.label': 'Kieli',
    'top.logout': 'Kirjaudu ulos',
    'top.logo': 'SiSSi',
    'side.create': 'Luo',
    'side.refresh': 'Päivitä',
    'side.screens': 'Näytöt',
    'side.screensFilter': 'Suodata näyttöjä',
    'side.screensEmpty': 'Ei vielä näyttöjä.',
    'side.views': 'Näkymät',
    'side.viewsFilter': 'Suodata näkymiä',
    'side.viewsType': 'Suodata näkymät tyypin mukaan',
    'side.allTypes': 'Kaikki tyypit',
    'side.viewsEmpty': 'Ei vielä näkymiä.',
    'side.typeView': 'Näkymä',
    'side.typeAggregate': 'Yhdistelmä',
    'detail.select': 'Valitse näyttö nähdäksesi tai muokataksesi sen soittolistaa.',
    'detail.edit': 'Muokkaa',
    'detail.delete': 'Poista',
    'detail.preview': 'Esikatselu',
    'detail.embeds': 'Upotukset',
    'detail.rights': 'Oikeudet',
    'detail.powerGroup': 'Virranhallinnan ohitus',
    'detail.power.auto': 'Auto',
    'detail.power.on': 'Päälle',
    'detail.power.off': 'Pois',
    'playlist.heading': 'Soittolista',
    'playlist.thumbs': 'Pikkukuvat',
    'playlist.purge': 'Tyhjennä vanhentuneet',
    'playlist.upload': 'Lataa PNG/MP4',
    'playlist.empty': 'Tällä näytöllä ei vielä ole soittolistan kohteita.',
    'dialog.close': 'Sulje',
    'dialog.cancel': 'Peruuta',
    'dialog.save': 'Tallenna',
    'dialog.kind': 'Tyyppi',
    'dialog.kindScreen': 'Näyttö (TV / soitin)',
    'dialog.kindView': 'Näkymä (verkkoupotus)',
    'dialog.kindAggregate': 'Yhdistelmä (useita näkymiä)',
    'dialog.id': 'Näytön tunnus',
    'dialog.name': 'Nimi',
    'dialog.orientation': 'Suunta',
    'dialog.landscape': 'Vaaka',
    'dialog.vertical': 'Pysty',
    'dialog.defaultSeconds': 'Kuvan oletuskesto (s)',
    'dialog.width': 'Leveys (px, valinnainen)',
    'dialog.height': 'Korkeus (px, valinnainen)',
    'dialog.maxVideo': 'Videon enimmäiskesto (s, valinnainen)',
    'dialog.background': 'Oletustausta',
    'rights.heading': 'Tunnuksen oikeudet',
    'rights.ok': 'Sulje',
    'confirm.heading': 'Vahvista toiminto',
  },
  sv: {
    'app.title': 'SiSSi-administration',
    'login.subtitle': 'Logga in för att hantera skärmar och spellistor.',
    'login.password': 'Administratörslösenord',
    'login.submit': 'Logga in',
    'login.or': 'eller',
    'login.tunnus': 'Logga in med Tunnus',
    'login.logo': 'SiSSi-logotyp',
    'lang.label': 'Språk',
    'top.logout': 'Logga ut',
    'top.logo': 'SiSSi',
    'side.create': 'Skapa',
    'side.refresh': 'Uppdatera',
    'side.screens': 'Skärmar',
    'side.screensFilter': 'Filtrera skärmar',
    'side.screensEmpty': 'Inga skärmar ännu.',
    'side.views': 'Vyer',
    'side.viewsFilter': 'Filtrera vyer',
    'side.viewsType': 'Filtrera vyer efter typ',
    'side.allTypes': 'Alla typer',
    'side.viewsEmpty': 'Inga vyer ännu.',
    'side.typeView': 'Vy',
    'side.typeAggregate': 'Samlad vy',
    'detail.select': 'Välj en skärm för att granska eller redigera dess spellista.',
    'detail.edit': 'Redigera',
    'detail.delete': 'Ta bort',
    'detail.preview': 'Förhandsgranska',
    'detail.embeds': 'Inbäddningar',
    'detail.rights': 'Behörigheter',
    'detail.powerGroup': 'Åsidosätt strömhantering',
    'detail.power.auto': 'Auto',
    'detail.power.on': 'På',
    'detail.power.off': 'Av',
    'playlist.heading': 'Spellista',
    'playlist.thumbs': 'Miniatyrer',
    'playlist.purge': 'Rensa utgångna',
    'playlist.upload': 'Ladda upp PNG/MP4',
    'playlist.empty': 'Den här skärmen har inga spellistposter ännu.',
    'dialog.close': 'Stäng',
    'dialog.cancel': 'Avbryt',
    'dialog.save': 'Spara',
    'dialog.kind': 'Typ',
    'dialog.kindScreen': 'Skärm (TV / spelare)',
    'dialog.kindView': 'Vy (webbinbäddning)',
    'dialog.kindAggregate': 'Samlad vy (flera vyer)',
    'dialog.id': 'Skärm-ID',
    'dialog.name': 'Namn',
    'dialog.orientation': 'Riktning',
    'dialog.landscape': 'Liggande',
    'dialog.vertical': 'Stående',
    'dialog.defaultSeconds': 'Standardtid per bild (s)',
    'dialog.width': 'Bredd (px, valfritt)',
    'dialog.height': 'Höjd (px, valfritt)',
    'dialog.maxVideo': 'Största videolängd (s, valfritt)',
    'dialog.background': 'Standardbakgrund',
    'rights.heading': 'Behörigheter i Tunnus',
    'rights.ok': 'Stäng',
    'confirm.heading': 'Bekräfta åtgärden',
  },
  en: {
    'app.title': 'SiSSi Admin',
    'login.subtitle': 'Sign in to manage signage screens and playlists.',
    'login.password': 'Admin password',
    'login.submit': 'Sign in',
    'login.or': 'or',
    'login.tunnus': 'Sign in with Tunnus',
    'login.logo': 'SiSSi logo',
    'lang.label': 'Language',
    'top.logout': 'Log out',
    'top.logo': 'SiSSi',
    'side.create': 'Create',
    'side.refresh': 'Refresh',
    'side.screens': 'Screens',
    'side.screensFilter': 'Filter screens',
    'side.screensEmpty': 'No screens yet.',
    'side.views': 'Views',
    'side.viewsFilter': 'Filter views',
    'side.viewsType': 'Filter views by type',
    'side.allTypes': 'All types',
    'side.viewsEmpty': 'No views yet.',
    'side.typeView': 'View',
    'side.typeAggregate': 'Aggregate',
    'detail.select': 'Select a screen to inspect or edit its playlist.',
    'detail.edit': 'Edit',
    'detail.delete': 'Delete',
    'detail.preview': 'Preview',
    'detail.embeds': 'Embeds',
    'detail.rights': 'Rights',
    'detail.powerGroup': 'Power override',
    'detail.power.auto': 'Auto',
    'detail.power.on': 'On',
    'detail.power.off': 'Off',
    'playlist.heading': 'Playlist',
    'playlist.thumbs': 'Thumbnails',
    'playlist.purge': 'Clear expired',
    'playlist.upload': 'Upload PNG/MP4',
    'playlist.empty': 'This screen has no playlist entries yet.',
    'dialog.close': 'Close',
    'dialog.cancel': 'Cancel',
    'dialog.save': 'Save',
    'dialog.kind': 'Kind',
    'dialog.kindScreen': 'Screen (TV / player)',
    'dialog.kindView': 'View (web embed)',
    'dialog.kindAggregate': 'Aggregate (combined views)',
    'dialog.id': 'Screen ID',
    'dialog.name': 'Name',
    'dialog.orientation': 'Orientation',
    'dialog.landscape': 'Landscape',
    'dialog.vertical': 'Vertical',
    'dialog.defaultSeconds': 'Default image seconds',
    'dialog.width': 'Width (px, optional)',
    'dialog.height': 'Height (px, optional)',
    'dialog.maxVideo': 'Max video seconds (optional)',
    'dialog.background': 'Default background color',
    'rights.heading': 'Tunnus rights',
    'rights.ok': 'Close',
    'confirm.heading': 'Confirm action',
  },
};

/** Language to use: the saved choice, else the browser's, else Finnish. */
export function detectLang(storage, navigatorLang) {
  try {
    const saved = storage && storage.getItem(STORAGE_KEY);
    if (LANGS.includes(saved)) return saved;
  } catch { /* storage may be blocked */ }
  const browser = String(navigatorLang || '').slice(0, 2).toLowerCase();
  return LANGS.includes(browser) ? browser : 'fi';
}

/** Translation for a key in a language; falls back to Finnish, then to the key itself. */
export function t(lang, key) {
  return (MESSAGES[lang] && MESSAGES[lang][key]) || MESSAGES.fi[key] || key;
}

/** Writes the translations into the page. */
export function applyI18n(doc, lang) {
  doc.documentElement.lang = lang;
  doc.title = t(lang, 'app.title');
  doc.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(lang, el.dataset.i18n); });
  doc.querySelectorAll('[data-i18n-attrs]').forEach((el) => {
    el.dataset.i18nAttrs.split(';').forEach((pair) => {
      const [attr, key] = pair.split(':');
      if (attr && key) el.setAttribute(attr, t(lang, key));
    });
  });
  const select = doc.getElementById('lang-switch');
  if (select) select.value = lang;
}

if (typeof document !== 'undefined') {
  const current = detectLang(globalThis.localStorage, globalThis.navigator?.language);
  applyI18n(document, current);
  document.getElementById('lang-switch')?.addEventListener('change', (ev) => {
    const next = LANGS.includes(ev.target.value) ? ev.target.value : 'fi';
    try { globalThis.localStorage.setItem(STORAGE_KEY, next); } catch { /* ignore */ }
    applyI18n(document, next);
  });
}
