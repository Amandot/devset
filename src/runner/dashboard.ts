import { heading, orange, pair, safe } from '../cli/banner.js';
import stringWidth from 'string-width';
import chalk from 'chalk';
import { emitKeypressEvents, type Key } from 'node:readline';
import { PassThrough } from 'node:stream';
import { stripVTControlCharacters } from 'node:util';
import type { RunningService } from './process-manager.js';

const clean = (text: string) => stripVTControlCharacters(text).replace(/[\x00-\x1f\x7f-\x9f]/g, ' ');
const limit = 1000;
type Entry = { text: string; time: string; original?: string };
const sgr = /(\x1b\[[\d;]{0,64}m)/g;
const reset = '\x1b[0m';

// Only allow text styling from child processes, never cursor or screen commands.
function styledText(text: string) {
  return text
    .split(sgr)
    .map((part, i) => (i % 2 ? part : clean(part)))
    .join('');
}

// Match only the Nest logger header. Dates in the message and elapsed times are data.
const nestHeader =
  /^(\s*\[Nest\]\s+\d+)\s+-\s+\d{1,4}[./-]\d{1,2}[./-]\d{1,4},?\s+\d{1,2}:\d{2}:\d{2}(?:[.,]\d+)?(?:\s*[ap]\.?m\.?)?\s+(?=(?:LOG|WARN|ERROR|DEBUG|VERBOSE|FATAL)\b)/i;

function withoutNestTimestamp(line: string) {
  const header = nestHeader.exec(stripVTControlCharacters(line));
  if (!header) return line;
  const start = header[1].length;
  const end = header[0].length;
  // Match visible characters while keeping color changes around the removed span.
  let offset = 0;
  return line
    .split(sgr)
    .map((part, i) => {
      if (i % 2) return part;
      const from = offset;
      offset += part.length;
      if (offset <= start || from >= end) return part;
      return (from <= start ? part.slice(0, start - from) + ' ' : '') + part.slice(end - from);
    })
    .join('');
}

function wrap(entry: Entry, width: number, timestamps: boolean) {
  const text = timestamps ? (entry.original ?? entry.time + ' ' + entry.text) : entry.text;
  const rows: string[] = [];
  let row = '',
    used = 0,
    style = '';
  for (const part of text.split(sgr)) {
    if (part.startsWith('\x1b')) {
      row += part;
      style = part === reset || part === '\x1b[m' ? '' : (style.length > 256 ? '' : style) + part;
      continue;
    }
    for (const char of part) {
      const size = char.charCodeAt(0) < 128 ? 1 : stringWidth(char);
      if (used && used + size > width) {
        rows.push(row + (style ? reset : ''));
        row = style;
        used = 0;
      }
      row += char;
      used += size;
    }
  }
  rows.push(row + (style ? reset : ''));
  return rows;
}

export function supportsTabs(input = process.stdin, output = process.stdout, env = process.env) {
  return Boolean(
    input.isTTY &&
    output.isTTY &&
    typeof input.setRawMode === 'function' &&
    env.TERM !== 'dumb' &&
    (!env.CI || env.CI === 'false')
  );
}

export class Dashboard {
  private selected = 0;
  private timestamps = false;
  private views;
  private timer?: NodeJS.Timeout;
  private keys = new PassThrough();
  private raw = false;
  private active = false;
  private flowing = false;
  private noticeTimer?: NodeJS.Timeout;
  private notice = '';
  constructor(
    private services: RunningService[],
    private stop: () => void,
    private restart: (svc: RunningService) => string,
    private input = process.stdin,
    private output = process.stdout,
    private colors = !process.env.NO_COLOR && process.env.FORCE_COLOR !== '0'
  ) {
    this.views = ['All Services', ...services.map((s) => clean(s.service.name))].map((name) => ({
      name,
      lines: [] as Entry[],
      offset: 0,
    }));
  }

  open() {
    this.raw = this.input.isRaw;
    this.flowing = this.input.readableFlowing === true;
    try {
      this.input.setRawMode(true);
    } catch {
      return false;
    }
    this.active = true;
    emitKeypressEvents(this.keys);
    this.keys.on('keypress', this.key);
    this.input.pipe(this.keys);
    this.input.once('end', this.stop);
    this.output.on('resize', this.refresh);
    process.once('exit', this.close);
    this.output.write('\x1b[?1049h\x1b[?25l\x1b[?7l');
    this.draw();
    return true;
  }
  close = () => {
    if (!this.active) return;
    this.active = false;
    clearTimeout(this.timer);
    clearTimeout(this.noticeTimer);
    process.off('exit', this.close);
    this.output.off('resize', this.refresh);
    this.input.off('end', this.stop);
    this.input.unpipe(this.keys);
    this.keys.off('keypress', this.key);
    this.keys.destroy();
    if (this.flowing) this.input.resume();
    else this.input.pause();
    try {
      this.input.setRawMode(this.raw);
    } finally {
      this.output.write('\x1b[?7h\x1b[?25h\x1b[?1049l');
    }
  };

  log(item: RunningService, message: string) {
    const index = this.services.indexOf(item) + 1;
    const clock = new Date().toTimeString().slice(0, 8);
    const time = this.colors ? chalk.dim(clock) : clock;
    const line =
      (this.colors ? styledText : clean)(message.slice(0, 4096)) +
      (message.length > 4096 ? ' [...truncated]' : '');
    const compact = withoutNestTimestamp(line);
    for (const i of [0, index]) {
      const view = this.views[i];
      const label = '[' + this.views[index].name + ']';
      const prefix = i === 0 ? (this.colors ? item.color(label) : label) + ' ' : '';
      const entry = {
        time,
        text: prefix + compact,
        original: compact === line ? undefined : prefix + line,
      };
      view.lines.push(entry);
      if (view.lines.length > limit) view.lines.shift();
      if (view.offset) view.offset += wrap(entry, this.output.columns || 80, this.timestamps).length;
    }
    this.refresh();
  }
  refresh = () => {
    if (this.active && !this.timer) this.timer = setTimeout(this.draw, 50);
  };
  private key = (_: string, key: Key) => {
    if (!key || !this.active) return;
    if (key.ctrl && key.name === 'c') {
      this.stop();
      return;
    }
    if (key.ctrl || key.meta) return;
    this.notice = '';
    const view = this.views[this.selected];
    const n = this.views.length;
    switch (key.name) {
      case 'tab':
      case 'right':
      case 'left':
        this.selected = (this.selected + (key.shift || key.name === 'left' ? -1 : 1) + n) % n;
        break;
      case 'up':
        view.offset++;
        break;
      case 'down':
        view.offset = Math.max(0, view.offset - 1);
        break;
      case 'end':
        view.offset = 0;
        break;
      case 't':
        this.timestamps = !this.timestamps;
        break;
      case 'c':
        view.lines = [];
        view.offset = 0;
        break;
      case 'r':
        this.notice = this.selected
          ? this.restart(this.services[this.selected - 1])
          : 'Select a service to restart';
        break;
      default:
        if (key.name && /^[1-9]$/.test(key.name) && Number(key.name) <= n)
          this.selected = Number(key.name) - 1;
        else return;
    }
    clearTimeout(this.noticeTimer);
    if (this.notice)
      this.noticeTimer = setTimeout(() => {
        this.notice = '';
        this.refresh();
      }, 1500);
    clearTimeout(this.timer);
    this.draw();
  };
  private draw = () => {
    this.timer = undefined;
    if (!this.active) return;
    const width = Math.max(1, this.output.columns || 80);
    const height = Math.max(1, this.output.rows || 24);
    const count = (status: string) => this.services.filter((s) => s.status === status).length;
    const failures = count('failed');
    const title =
      count('running') +
      '/' +
      this.services.length +
      ' running' +
      (failures ? '  ! ' + failures + ' failed' : '');
    const tabs = this.views.map(({ name }, i) => {
      const status = this.services[i - 1]?.status;
      const label =
        i +
        1 +
        ' ' +
        name +
        (status && status !== 'running' ? ' ' + (status === 'failed' ? '! FAILED' : status) : '');
      const active = i === this.selected;
      const tab = active ? '[ ' + label + ' ]' : label;
      const paint = status === 'failed' ? chalk.red : (this.services[i - 1]?.color ?? orange);
      if (!this.colors) return tab;
      return active ? chalk.bold.inverse(paint(tab)) : paint(tab);
    });
    let bar = tabs.join('   ');
    if (stringWidth(bar) > width)
      bar = tabs[this.selected] + '  (' + (this.selected + 1) + '/' + tabs.length + ')';
    const view = this.views[this.selected];
    const header = [bar];
    if (height >= 3) {
      const status = this.colors ? (failures ? chalk.red(title) : chalk.green(title)) : title;
      header.unshift(width < 36 ? status : heading(status, width, this.colors));
    }
    if (height >= 13 && width >= 38) {
      const shown = this.selected ? [this.services[this.selected - 1]] : this.services;
      const capacity = Math.min(6, height - 11);
      const divider = '─'.repeat(Math.min(width, 108));
      header.push(this.colors ? chalk.dim(divider) : divider);
      for (const item of shown.slice(0, capacity)) {
        const name = safe(item.service.name);
        const label = (item.status === 'running' ? '● ' : '○ ') + name;
        const paint = item.status === 'failed' ? chalk.red : item.color;
        const service = this.colors ? paint(label) : label;
        const detail = safe(item.service.framework || item.service.command);
        const endpoint =
          item.status === 'running' && item.detectedUrl
            ? this.colors
              ? chalk.blueBright.underline(item.detectedUrl)
              : item.detectedUrl
            : item.status;
        const left = service + ' '.repeat(Math.max(2, 20 - stringWidth(label))) + detail;
        const size = Math.min(width, 108);
        header.push(
          pair(stringWidth(left) + stringWidth(endpoint) + 2 <= size ? left : service, endpoint, size)
        );
      }
      if (shown.length > capacity)
        header.push('+' + (shown.length - capacity) + ' more · Tab to inspect');
      header.push(this.colors ? chalk.dim(divider) : divider);
    }
    const room = Math.max(0, height - header.length - 1);
    // Reflow only the rows needed for this viewport, including after a resize.
    const visible: string[] = [];
    for (let i = view.lines.length - 1; i >= 0 && visible.length < room + view.offset; i--) {
      visible.push(...wrap(view.lines[i], width, this.timestamps).reverse());
    }
    view.offset = Math.min(view.offset, Math.max(0, visible.length - room));
    const body = visible.slice(view.offset, view.offset + room).reverse();
    const shortcuts = [
      'Tab switch',
      'Ctrl+C stop',
      ...(this.selected ? ['R restart'] : []),
      'C clear',
      'T time',
      'Up/Down scroll',
    ];
    if (view.offset) shortcuts.unshift('End live (+' + view.offset + ')');
    while (shortcuts.length > 1 && shortcuts.join('   ').length > width) shortcuts.pop();
    const help = this.notice || shortcuts.join('   ');
    const rows = [
      ...header,
      ...body,
      ...Array(room - body.length).fill(''),
      this.colors ? chalk.dim(help) : help,
    ];
    this.output.write(
      '\x1b[H' +
        rows
          .slice(0, height)
          .map((row) => '\x1b[2K' + row)
          .join('\r\n')
    );
  };
}
