import './connectionPanel.css';
import { CONNECTION_STAGES, STAGE_TEXT, formatEntry, type ConnectionLog, type LogEntry } from '../rower/connectionLog';

/** The log itself keeps the beginning; the panel follows the end. */
const MAX_LINES = 600;

/**
 * Shows with `?debug=1` how the Bluetooth connection is set up: the stages with their state,
 * and below them every single step with raw packets.
 */
export class ConnectionPanel {
  private readonly root = document.createElement('section');
  private readonly stages = document.createElement('ol');
  private readonly lines = document.createElement('div');
  private readonly copyButton: HTMLButtonElement;
  /** Stops following the log. */
  readonly close: () => void;

  constructor(
    parent: HTMLElement,
    private readonly log: ConnectionLog,
  ) {
    this.root.id = 'debug-connection';
    this.root.setAttribute('aria-label', 'Bluetooth-Diagnose');
    this.lines.className = 'lines';
    const head = document.createElement('header');
    const title = document.createElement('strong');
    title.textContent = 'Bluetooth-Diagnose';
    this.copyButton = this.button('Kopieren', () => void this.copy());
    const fold = this.button('Einklappen', () => {
      const folded = this.root.classList.toggle('folded');
      fold.textContent = folded ? 'Aufklappen' : 'Einklappen';
      if (!folded) this.lines.scrollTop = this.lines.scrollHeight;
    });
    head.append(title, this.copyButton, fold);
    this.root.append(head, this.stages, this.lines);
    parent.append(this.root);
    this.close = log.onChange((entry) => (entry ? this.append(entry) : this.refresh()));
    this.refresh();
  }

  private button(label: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.addEventListener('click', onClick);
    return b;
  }

  private refresh(): void {
    this.stages.replaceChildren(
      ...CONNECTION_STAGES.map(({ id, label }) => {
        const li = document.createElement('li');
        const state = this.log.stage(id);
        li.dataset.stage = id;
        li.dataset.state = state;
        li.textContent = `${label}: ${STAGE_TEXT[state]}`;
        return li;
      }),
    );
    // Only a new attempt empties the log; a changed stage leaves the lines alone.
    if (this.log.entries.length === 0) this.lines.replaceChildren();
    else if (this.lines.childElementCount === 0) for (const entry of this.log.entries) this.append(entry);
  }

  private append(entry: LogEntry): void {
    const { lines } = this;
    const atEnd = lines.scrollHeight - lines.scrollTop - lines.clientHeight < 40;
    const line = document.createElement('div');
    line.dataset.level = entry.level;
    line.textContent = formatEntry(entry);
    lines.append(line);
    if (lines.childElementCount > MAX_LINES) lines.firstElementChild!.remove();
    // Follow the end, unless the reader has scrolled up.
    if (atEnd) lines.scrollTop = lines.scrollHeight;
  }

  private async copy(): Promise<void> {
    let done = true;
    try {
      await navigator.clipboard.writeText(this.log.toText());
    } catch {
      // No access to the clipboard: select the text, so it can be copied by hand.
      done = false;
      getSelection()?.selectAllChildren(this.lines);
    }
    this.copyButton.textContent = done ? 'Kopiert' : 'Markiert';
    setTimeout(() => {
      this.copyButton.textContent = 'Kopieren';
    }, 2000);
  }
}
