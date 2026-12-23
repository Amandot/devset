import chalk from 'chalk';
import type { SetupStep } from '../types/setup-plan.js';
import { heading, orange, pair, rule, safe } from './banner.js';

// The progress view owns the terminal only while the engine is executing.
export class InstallView {
  private active = false;
  private raw = false;
  private flowing = false;
  private expanded = false;
  private timer?: NodeJS.Timeout;
  private current = 0;
  private completed = 0;
  private states = new Map<string, SetupStep['status']>();
  private lines: string[] = [];
  private partial = { stdout: '', stderr: '' };

  constructor(
    private steps: SetupStep[],
    private cancel: () => void,
    private input = process.stdin,
    private output = process.stdout
  ) {}

  open() {
    this.raw = !!this.input.isRaw;
    this.flowing = this.input.readableFlowing === true;
    try {
      this.input.setRawMode(true);
    } catch {
      return false;
    }
    this.active = true;
    this.input.on('data', this.key);
    this.input.once('end', this.cancel);
    this.input.resume();
    this.output.on('resize', this.schedule);
    process.once('exit', this.close);
    this.output.write('\x1b[?1049h\x1b[?25l\x1b[?7l');
    this.draw();
    return true;
  }

  close = () => {
    if (!this.active) return;
    this.active = false;
    clearTimeout(this.timer);
    process.off('exit', this.close);
    this.output.off('resize', this.schedule);
    this.input.off('end', this.cancel);
    this.input.off('data', this.key);
    if (!this.flowing) this.input.pause();
    try {
      this.input.setRawMode(this.raw);
    } finally {
      this.output.write('\x1b[?7h\x1b[?25h\x1b[?1049l');
    }
  };

  private key = (chunk: Buffer | string) => {
    for (const ch of chunk.toString()) {
      if (ch === '\x03') {
        this.cancel();
        return;
      }
      if (ch === '\x0f') {
        this.expanded = !this.expanded;
        this.draw();
      }
    }
  };

  private push(line: string) {
    this.lines.push(line);
    if (this.lines.length > 200) this.lines.shift();
  }

  private flush(stream: 'stdout' | 'stderr') {
    const text = this.partial[stream];
    if (text) this.push(stream === 'stderr' ? chalk.yellow(safe(text)) : safe(text));
    this.partial[stream] = '';
  }

  outputChunk(stream: 'stdout' | 'stderr', data: string) {
    const parts = data.split(/\r\n|[\n\r]/);
    for (const [i, part] of parts.entries()) {
      this.partial[stream] = (this.partial[stream] + part).slice(-4096);
      if (i < parts.length - 1) this.flush(stream);
    }
    if (this.expanded) this.schedule();
  }

  step(step: SetupStep, status: 'running' | 'completed' | 'failed') {
    this.flush('stdout');
    this.flush('stderr');
    this.current = this.steps.indexOf(step);
    this.states.set(step.id, status);
    if (status === 'completed') this.completed++;
    if (status === 'running')
      this.push(orange('[' + (this.current + 1) + '/' + this.steps.length + '] ' + safe(step.title)));
    this.draw();
  }

  private schedule = () => {
    if (!this.timer && this.active) this.timer = setTimeout(this.draw, 70);
  };

  private draw = () => {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.active) return;
    const width = Math.min(this.output.columns || 80, 108);
    const height = Math.max(1, this.output.rows || 24);
    const count = this.steps.length;
    const n = Math.round((width * this.completed) / count);
    const total = this.completed + ' of ' + count + ' complete';
    const top = [
      heading('Setup', width),
      rule(width),
      pair(orange(safe(this.steps[this.current].title)), total, width),
      chalk.green('━'.repeat(n)) + chalk.dim('─'.repeat(width - n)),
      chalk.dim(this.expanded ? 'LIVE OUTPUT' : 'SETUP PLAN'),
    ];
    const room = Math.max(1, height - top.length - 2);
    const start = Math.max(0, this.current - room + 1);
    const body = this.expanded
      ? [...this.lines, ...Object.values(this.partial).filter(Boolean).map(safe)].slice(-room)
      : this.steps.slice(start, start + room).map((step) => {
          const status = this.states.get(step.id);
          const badge =
            status === 'completed'
              ? chalk.green('✓ Done    ')
              : status === 'running'
                ? orange('› Working ')
                : status === 'failed'
                  ? chalk.red('× Failed  ')
                  : chalk.dim('  Pending ');
          return badge + '  ' + safe(step.title);
        });
    const footer =
      'Ctrl+O ' + (this.expanded ? 'Show summary' : 'View live output') + '    Ctrl+C Cancel';
    const rows = [...top, ...body, ...Array(room - body.length).fill(''), rule(width), footer];
    this.output.write(
      '\x1b[H' +
        rows
          .slice(-height)
          .map((r) => '\x1b[2K' + r)
          .join('\r\n')
    );
  };
}
