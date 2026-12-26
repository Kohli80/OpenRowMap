import './sourcesPage.css';
import { button, el } from './dom';
import { LICENCE_TEXTS, SOURCE_GROUPS, type Link, type Source } from './sources';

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

/** All sources and licences as a board with its own scroll area; the way back stays in sight. */
export function createSourcesPage(onBack: () => void): HTMLElement {
  const card = el('main', 'hud-board sources');
  card.dataset.screen = 'sources';
  const header = el('header');
  const title = el('h1', undefined, 'Quellen und Lizenzen');
  title.id = 'sources-title';
  card.setAttribute('aria-labelledby', title.id);
  header.append(title, button('Zurück', onBack));

  const body = el('div', 'body');
  // Focusable, so that the arrow keys scroll it.
  body.tabIndex = 0;
  for (const group of SOURCE_GROUPS) {
    const list = el('ul');
    list.append(...group.sources.map(entry));
    body.append(el('h2', undefined, group.title));
    if (group.intro) body.append(el('p', undefined, group.intro));
    body.append(list);
  }
  body.append(el('h2', undefined, 'Lizenztexte des Programmcodes'));
  for (const { name, text } of LICENCE_TEXTS) {
    const details = el('details');
    details.append(el('summary', undefined, name), el('pre', undefined, text.trim()));
    body.append(details);
  }
  card.append(header, body);
  return card;
}
