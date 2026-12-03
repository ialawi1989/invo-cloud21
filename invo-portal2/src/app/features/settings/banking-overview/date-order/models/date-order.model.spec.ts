import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi } from 'vitest';
import { provideTranslateService } from '@ngx-translate/core';

import { ParsedCsv } from '../../pages/file-reconciliation/utils/file-reconciliation-csv';
import { DateOrderControlComponent } from '../date-order-control.component';
import { DateOrderModel } from './date-order.model';
import * as fs from 'node:fs';
import * as path from 'node:path';

const csv = (dates: string[], over: Partial<ParsedCsv> = {}): ParsedCsv => ({
  headers: ['Date', 'Other', 'Ref'],
  rows: dates.map((d, i) => ({ Date: d, Other: d, Ref: `R${i}` })),
  ...over,
});

function make(initial: ParsedCsv | null, column: string | null = 'Date') {
  const file = signal<ParsedCsv | null>(initial);
  const col = signal<string | null>(column);
  const model = new DateOrderModel(() => file(), () => col());
  return { file, col, model };
}

describe('DateOrderModel', () => {
  it('starts on Auto and reads what the column proves', () => {
    const { model } = make(csv(['13/11/2026', '05/11/2026']));
    expect(model.choice()).toBe('auto');
    expect(model.info()).toMatchObject({ order: 'dmy', needsChoice: false });
    expect(model.blocked()).toBe(false);
  });

  it('an ambiguous column blocks amount + date matching until a choice is made', () => {
    const { model } = make(csv(['05/11/2026', '06/11/2026']));
    expect(model.blocked()).toBe(true);
    model.setChoice('dmy');
    expect(model.blocked()).toBe(false);
    expect(model.info().order).toBe('dmy');
  });

  it('the rows it hands out are already yyyy-MM-dd under the chosen order', () => {
    const { model } = make(csv(['05/11/2026', '06/11/2026']));
    expect(model.fix().rows.map(r => r['Date'])).toEqual(['05/11/2026', '06/11/2026']);   // undecided: untouched
    expect(model.fix().unreadable).toBe(2);
    model.setChoice('mdy');
    expect(model.fix().rows.map(r => r['Date'])).toEqual(['2026-05-11', '2026-06-11']);
    expect(model.fix().unreadable).toBe(0);
    model.setChoice('dmy');
    expect(model.fix().rows.map(r => r['Date'])).toEqual(['2026-11-05', '2026-11-06']);
  });

  it('choosing Auto again goes back to what the column proves', () => {
    const { model } = make(csv(['13/11/2026', '05/11/2026']));
    model.setChoice('mdy');
    expect(model.info().order).toBe('mdy');
    model.setChoice('auto');
    expect(model.info().order).toBe('dmy');
  });

  it('loading ANOTHER file forgets the choice (a previous "day first" never leaks onto a different statement)', () => {
    const { file, model } = make(csv(['05/11/2026']));
    model.setChoice('dmy');
    expect(model.choice()).toBe('dmy');
    file.set(csv(['05/11/2026']));                         // same text, a different file
    expect(model.choice()).toBe('auto');
    expect(model.blocked()).toBe(true);
  });

  it('picking ANOTHER date column forgets the choice', () => {
    const { col, model } = make(csv(['05/11/2026']));
    model.setChoice('mdy');
    col.set('Other');
    expect(model.choice()).toBe('auto');
    col.set('Date');
    expect(model.choice()).toBe('mdy');                    // the same file and column again: the user's own earlier choice
    model.setChoice('dmy');
    col.set('Other');
    expect(model.choice()).toBe('auto');
  });

  it('the choice survives unrelated changes to the same file and column', () => {
    const f = csv(['05/11/2026']);
    const { file, model } = make(f);
    model.setChoice('dmy');
    file.set(f);
    expect(model.choice()).toBe('dmy');
  });

  it('MT940 is hidden and never blocks', () => {
    const { model } = make(csv(['2026-11-05', '2026-11-06'], { source: 'mt940' }));
    expect(model.info().hidden).toBe(true);
    expect(model.blocked()).toBe(false);
    const ambiguous = make(csv(['05/11/2026'], { source: 'mt940' }));
    expect(ambiguous.model.blocked()).toBe(false);
  });

  it('no file or no column: nothing to decide, nothing blocked', () => {
    expect(make(null).model.info().hidden).toBe(true);
    expect(make(csv(['05/11/2026']), null).model.blocked()).toBe(false);
    expect(make(null).model.fix().rows).toEqual([]);
  });

  it('unreadable cells are counted for the warning', () => {
    const { model } = make(csv(['13/11/2026', 'Total', '05/11/2026']));
    expect(model.fix().unreadable).toBe(1);
  });
});

describe('the date-order sources read dates only through statement-date.ts', () => {
  const dir = path.join(__dirname, '..');
  const sources = ['utils/date-order.ts', 'models/date-order.model.ts', 'date-order-control.component.ts'].map(f => fs.readFileSync(path.join(dir, f), 'utf8'));
  it.each(['new Date(', 'toISOString', 'Date.parse', 'moment('])('no source uses %s', token => {
    for (const s of sources) expect(s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')).not.toContain(token);
  });
});

describe('DateOrderControlComponent', () => {
  const render = async (file: ParsedCsv | null, column: string | null = 'Date') => {
    TestBed.configureTestingModule({ providers: [provideTranslateService({ fallbackLang: 'en' })] });
    const f = signal(file); const c = signal(column);
    const model = new DateOrderModel(() => f(), () => c());
    const fixture = TestBed.createComponent(DateOrderControlComponent);
    fixture.componentRef.setInput('model', model);
    await fixture.whenStable();
    fixture.detectChanges();
    return { model, fixture, el: fixture.nativeElement as HTMLElement };
  };
  const text = (el: HTMLElement) => el.textContent ?? '';

  it('offers Auto / Day first / Month first with Auto selected', async () => {
    const { el } = await render(csv(['13/11/2026']));
    const t = text(el);
    expect(t).toContain('BANKING_OVERVIEW.DATE_ORDER.AUTO');
    expect(t).toContain('BANKING_OVERVIEW.DATE_ORDER.DAY_FIRST');
    expect(t).toContain('BANKING_OVERVIEW.DATE_ORDER.MONTH_FIRST');
    expect(el.querySelectorAll('app-segmented-toggle button').length).toBe(3);
  });

  it('shows what was inferred next to the control', async () => {
    const day = await render(csv(['13/11/2026']));
    expect(text(day.el)).toContain('BANKING_OVERVIEW.DATE_ORDER.INFERRED');
    expect(day.fixture.componentInstance.inferredLabel()).toBe('BANKING_OVERVIEW.DATE_ORDER.DAY_FIRST_LC');
    TestBed.resetTestingModule();
    const month = await render(csv(['11/13/2026']));
    expect(month.fixture.componentInstance.inferredLabel()).toBe('BANKING_OVERVIEW.DATE_ORDER.MONTH_FIRST_LC');
    TestBed.resetTestingModule();
    const iso = await render(csv(['2026-11-13']));
    expect(iso.fixture.componentInstance.inferredLabel()).toBe('BANKING_OVERVIEW.DATE_ORDER.YEAR_FIRST_LC');
    TestBed.resetTestingModule();
    const none = await render(csv(['05/11/2026']));
    expect(none.fixture.componentInstance.inferredLabel()).toBe('BANKING_OVERVIEW.DATE_ORDER.NONE_LC');
  });

  it('warns, with an alert, when the column cannot tell and nothing was chosen', async () => {
    const { el } = await render(csv(['05/11/2026', '06/11/2026']));
    expect(el.querySelector('[role=alert]')?.textContent).toContain('BANKING_OVERVIEW.DATE_ORDER.NEEDS_CHOICE');
  });

  it('a conflicting column says so', async () => {
    const { el } = await render(csv(['13/11/2026', '11/13/2026']));
    expect(el.querySelector('[role=alert]')?.textContent).toContain('BANKING_OVERVIEW.DATE_ORDER.CONFLICT');
  });

  it('no warning when the column proves the order, or after a choice', async () => {
    const proven = await render(csv(['13/11/2026', '05/11/2026']));
    expect(proven.el.querySelector('[role=alert]')).toBeNull();
    TestBed.resetTestingModule();
    const { el, model, fixture } = await render(csv(['05/11/2026']));
    expect(el.querySelector('[role=alert]')).not.toBeNull();
    model.setChoice('dmy');
    fixture.detectChanges();
    expect(el.querySelector('[role=alert]')).toBeNull();
  });

  it('clicking a segment sets the choice', async () => {
    const { el, model, fixture } = await render(csv(['05/11/2026']));
    const changed = vi.fn();
    fixture.componentInstance.changed.subscribe(changed);
    const buttons = Array.from(el.querySelectorAll('app-segmented-toggle button')) as HTMLButtonElement[];
    buttons.find(b => b.textContent?.includes('MONTH_FIRST'))!.click();
    fixture.detectChanges();
    expect(model.choice()).toBe('mdy');
    expect(changed).toHaveBeenCalledTimes(1);                // a host holding earlier results can drop them
    buttons.find(b => b.textContent?.includes('DAY_FIRST'))!.click();
    expect(model.choice()).toBe('dmy');
    expect(changed).toHaveBeenCalledTimes(2);
  });

  it('counts the cells that could not be read', async () => {
    const { el } = await render(csv(['13/11/2026', 'Total']));
    expect(text(el)).toContain('BANKING_OVERVIEW.DATE_ORDER.UNREADABLE');
  });

  it('is not shown for MT940, and not before a date column is picked', async () => {
    const mt = await render(csv(['2026-11-05'], { source: 'mt940' }));
    expect(mt.el.querySelector('.doc')).toBeNull();
    TestBed.resetTestingModule();
    const none = await render(csv(['05/11/2026']), null);
    expect(none.el.querySelector('.doc')).toBeNull();
    vi.fn();
  });
});
