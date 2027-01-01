import './sourcesPage.css';
import { button, el } from './dom';
import { buildText } from '../build';
import { t } from '../i18n';
import { GPL, licenceTexts, sourceGroups, type Link, type Source } from './sources';

const REPOSITORY = 'https://github.com/Kohli80/OpenRowMap';

/** Opens in a tab of its own, so the ride is not lost. */
function link({ label, url }: Link): HTMLElement {
  if (!url) return el('span', undefined, label);
  const a = el('a', undefined, label);
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

function entry(s: Source): HTMLElement {
  const li = el('li');
  const head = el('div', 'head');
  const name = el('span', 'name');
  name.append(link({ label: s.name, url: s.url }));
  head.append(name);
  if (s.licence) {
    const licence = el('span', 'licence');
    licence.append(link(s.licence));
    head.append(licence);
  }
  li.append(head);
  if (s.by) li.append(el('div', 'by', s.by));
  li.append(el('div', 'use', s.use));
  for (const credit of s.credits ?? []) {
    const line = el('div', 'credit');
    const at = s.creditLink ? credit.indexOf(s.creditLink.label) : -1;
    if (s.creditLink && at >= 0) line.append(credit.slice(0, at), link(s.creditLink), credit.slice(at + s.creditLink.label.length));
    else line.textContent = credit;
    li.append(line);
  }
  return li;
}

/** Address of an empty form on GitHub; `fields` are filled in by their ids (.github/ISSUE_TEMPLATE). */
const issueForm = (template: string, fields: Record<string, string> = {}) =>
  `${REPOSITORY}/issues/new?${new URLSearchParams({ template, ...fields })}`;

/** What the app is, which build of it, and under which licence. */
function aboutApp(): HTMLElement {
  const box = el('section', 'about');
  const line = el('div', 'version');
  const version = el('span', undefined, buildText());
  const copy = button(t('Kopieren', 'Copy'), () => {
    const done = (text: string) => {
      copy.textContent = text;
      setTimeout(() => (copy.textContent = t('Kopieren', 'Copy')), 2000);
    };
    // The browser too: it is the first thing asked when something does not work.
    Promise.resolve()
      .then(() => navigator.clipboard.writeText(`OpenRowMap, ${buildText()}\n${navigator.userAgent}`))
      .then(
        () => done(t('Kopiert', 'Copied')),
        () => {
          // No access to the clipboard: select the text, so it can be copied by hand.
          getSelection()?.selectAllChildren(version);
          done(t('Markiert', 'Selected'));
        },
      );
  }, 'link');
  copy.dataset.action = 'copy-version';
  line.append(version, copy);
  const licence = el('p');
  licence.append(
    t('Freie Software unter der ', 'Free software under the '),
    link(GPL),
    t(
      ': Du darfst sie nutzen, verändern und weitergeben, auch kommerziell, wenn du den Quellcode unter derselben Lizenz mitgibst. Ohne jede Gewährleistung. Für Karten, Bilder und Geräusche gelten die Lizenzen unten.',
      ': you may use, change and pass it on, commercially too, if you provide the source code under the same licence. Without any warranty. Maps, pictures and sounds are under the licences below.',
    ),
  );
  const code = el('p');
  code.append(link({ label: t('Quellcode auf GitHub', 'Source code on GitHub'), url: REPOSITORY }));
  const feedback = el('div', 'feedback');
  feedback.append(
    link({ label: t('Fehler melden', 'Report a problem'), url: issueForm('bug.yml', { version: buildText(), browser: navigator.userAgent }) }),
    link({ label: t('Idee vorschlagen', 'Suggest an idea'), url: issueForm('idea.yml') }),
  );
  const how = el(
    'p',
    undefined,
    t(
      'Beides öffnet ein Formular auf GitHub. Du brauchst dort ein Konto, und alle können deinen Beitrag lesen. Bei Fehlern sind Version und Browser schon eingetragen.',
      'Both open a form on GitHub. You need an account there, and everybody can read what you write. For problems, version and browser are already filled in.',
    ),
  );
  box.append(el('h2', undefined, 'OpenRowMap'), line, el('p', undefined, '© 2026–2027 OpenRowMap contributors'), licence, code, feedback, how);
  return box;
}

/** The app itself, then all sources and licences as a board with its own scroll area; the way back stays in sight. */
export function createSourcesPage(onBack: () => void): HTMLElement {
  const card = el('main', 'hud-board sources');
  card.dataset.screen = 'sources';
  const header = el('header');
  const title = el('h1', undefined, t('Über die App', 'About the app'));
  title.id = 'sources-title';
  card.setAttribute('aria-labelledby', title.id);
  header.append(title, button(t('Zurück', 'Back'), onBack));

  const body = el('div', 'body');
  // Focusable, so that the arrow keys scroll it.
  body.tabIndex = 0;
  body.append(aboutApp(), el('h2', undefined, t('Quellen und Lizenzen', 'Sources and licences')));
  for (const group of sourceGroups()) {
    const list = el('ul');
    list.append(...group.sources.map(entry));
    body.append(el('h3', undefined, group.title));
    if (group.intro) body.append(el('p', undefined, group.intro));
    body.append(list);
  }
  body.append(el('h3', undefined, t('Lizenztexte des Programmcodes', 'Licence texts of the code')));
  for (const { name, text } of licenceTexts()) {
    const details = el('details');
    details.append(el('summary', undefined, name), el('pre', undefined, text.trim()));
    body.append(details);
  }
  card.append(header, body);
  return card;
}
