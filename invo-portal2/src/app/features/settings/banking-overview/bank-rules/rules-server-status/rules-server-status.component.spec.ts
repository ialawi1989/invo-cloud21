import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { TranslateService, provideTranslateService } from '@ngx-translate/core';

import { MODAL_DATA, MODAL_REF } from '@shared/modal/utils/modal.tokens';
import { CreateEntryService } from '../../create-entry/services/create-entry.service';
import { BankRulesButtonComponent } from '../rules-button/bank-rules-button.component';
import { RuleEditorComponent } from '../rule-editor/rule-editor.component';
import { RulesManagerData, RulesManagerDialogComponent } from '../rules-manager/rules-manager-dialog.component';
import { MemoryStorage, NOW, mkRule, rawRule, resetIds, testId } from '../utils/bank-rules.test-utils';
import { BankRulesStore } from '../utils/bank-rules.store';
import { ServerRulesStore } from '../utils/server-rules-store';
import { FakeRulesServer } from '../utils/server-rules.testkit';

const rule = (id: string, name: string) => mkRule({ id, name, match: { text: name.toLowerCase() }, action: { offsetAccount: { id: 'e1', name: 'Bank charges' } } });
const scope = { companyId: 'co-1', employeeId: 'emp-1', accountId: 'acc-1' };
const tick = () => new Promise<void>(r => setTimeout(r, 0));

describe('the rules manager over server rules', () => {
  let server: FakeRulesServer;
  let storage: MemoryStorage;

  beforeEach(() => { resetIds(); server = new FakeRulesServer(); storage = new MemoryStorage(); });

  const newStore = () => new ServerRulesStore({ scope: () => scope, dp: () => 3, api: server, storage: () => storage, now: () => new Date(NOW), newId: testId });
  const oldRule = (name: string) => new BankRulesStore({ scope: () => scope, dp: () => 3, storage: () => storage, newId: testId }).add(rawRule({ name }));

  const make = async (store = newStore()) => {
    const data: RulesManagerData = { store, lines: () => ({ subjects: [], notInBooks: [] }), dp: 3 };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withXhr()), provideTranslateService({ fallbackLang: 'en' }),
        { provide: MODAL_DATA, useValue: data }, { provide: MODAL_REF, useValue: { close: vi.fn(), dismiss: vi.fn() } },
        { provide: CreateEntryService, useValue: { getAccounts: vi.fn(async () => [{ id: 'e1', name: 'Bank charges' }]), getTaxes: vi.fn(async () => []) } },
      ],
    });
    const fixture = TestBed.createComponent(RulesManagerDialogComponent);
    const el = fixture.nativeElement as HTMLElement;
    const settle = async () => { fixture.detectChanges(); await tick(); await tick(); fixture.detectChanges(); };
    await settle();
    const c = fixture.componentInstance;
    const editor = () => fixture.debugElement.query(By.directive(RuleEditorComponent)).componentInstance as RuleEditorComponent;
    const text = () => el.textContent ?? '';
    const button = (key: string) => Array.from(el.querySelectorAll('button')).find(b => b.textContent!.includes(key)) as HTMLButtonElement | undefined;
    return { c, fixture, el, settle, editor, text, button, store };
  };
  const locked = (el: HTMLElement) => el.querySelector<HTMLFieldSetElement>('fieldset.rm-lock')!.disabled;

  it('offline: a notice, the copy is shown, and Add, Import and the list are locked', async () => {
    server.seed('acc-1', [rule('a', 'A')]);
    newStore(); await tick();                                        // an earlier visit leaves the copy
    server.nextLoad = [{ kind: 'unreachable' }];
    const m = await make();
    expect(m.text()).toContain('SERVER.OFFLINE');
    expect(m.el.querySelectorAll('.rm-item')).toHaveLength(1);
    expect(locked(m.el)).toBe(true);
    expect(m.button('BANK_RULES.ADD')!.disabled).toBe(true);
    expect(m.button('IMPORT.BUTTON')!.disabled).toBe(true);
    expect(m.button('BANK_RULES.EXPORT')!.disabled).toBe(false);     // what is shown can still be saved to a file
    m.button('SERVER.RETRY')!.click();
    await m.settle();
    expect(m.text()).not.toContain('SERVER.OFFLINE');
    expect(locked(m.el)).toBe(false);
  });

  it('refused: the server\'s words, translated, and no claim that there are no rules', async () => {
    server.nextLoad = [{ kind: 'refused', message: 'Not permitted to view bank reconciliations' }];
    const m = await make();
    const t = TestBed.inject(TranslateService);
    t.setTranslation('en', { BANKING_OVERVIEW: { SERVER_MESSAGES: { VIEW_NOT_PERMITTED: 'You may not view them' } } });
    t.use('en');
    await m.settle();
    expect(m.text()).toContain('SERVER.REFUSED');
    expect(m.text()).toContain('You may not view them');
    expect(m.text()).not.toContain('BANK_RULES.EMPTY');
  });

  it('unreadable rules: their number without decimals, and everything locked', async () => {
    server.seed('acc-1', [rule('a', 'A'), { junk: true }]);
    const m = await make();
    const t = TestBed.inject(TranslateService);
    t.setTranslation('en', { BANKING_OVERVIEW: { BANK_RULES: { SERVER: { UNREADABLE: 'unreadable {{count}};' } } } });
    t.use('en');
    await m.settle();
    expect(m.text()).toContain('unreadable 1;');
    expect(locked(m.el)).toBe(true);
    expect(m.button('BANK_RULES.ADD')!.disabled).toBe(true);
  });

  it('a conflict keeps what was typed in an EDIT, loads the current rules and says so', async () => {
    server.seed('acc-1', [rule('a', 'A')]);
    const m = await make();
    m.c.openEditor(m.store.rules()[0]);
    await m.settle();
    m.editor().name.set('My new name');
    server.put('acc-1', [rule('a', 'Their name'), rule('t', 'Theirs')]);
    m.c.onSave({ ...rawRule({ name: 'My new name', match: { text: 'a' } }) });
    await m.settle();
    expect(m.c.view()).toBe('edit');
    expect(m.editor().name()).toBe('My new name');                   // the draft survived the reload
    expect(m.store.rules().map(r => r.name)).toEqual(['Their name', 'Theirs']);
    expect(m.text()).toContain('NOTICE.CONFLICT_KEPT');
    expect(server.envelope('acc-1').rules.map(r => r.name)).toEqual(['Their name', 'Theirs']);
  });

  it('a conflict keeps the draft of a NEW rule, and saving again then appends it', async () => {
    server.seed('acc-1', [rule('a', 'A')]);
    const m = await make();
    m.c.openEditor(null);
    await m.settle();
    m.editor().name.set('Mine');
    server.put('acc-1', [rule('t', 'Theirs')]);
    m.c.onSave(rawRule({ name: 'Mine' }));
    await m.settle();
    expect(m.c.view()).toBe('edit');
    expect(m.editor().name()).toBe('Mine');
    m.c.onSave(rawRule({ name: 'Mine' }));
    await m.settle();
    expect(server.envelope('acc-1').rules.map(r => r.name)).toEqual(['Theirs', 'Mine']);
    expect(m.c.view()).toBe('list');
  });

  it('the edited rule was removed meanwhile: the draft is kept and saving adds it', async () => {
    server.seed('acc-1', [rule('a', 'A')]);
    const m = await make();
    m.c.openEditor(m.store.rules()[0]);
    await m.settle();
    server.put('acc-1', []);
    m.c.onSave(rawRule({ name: 'Edited' }));
    await m.settle();
    expect(m.text()).toContain('NOTICE.CONFLICT_GONE');
    m.c.onSave(rawRule({ name: 'Edited' }));
    await m.settle();
    expect(server.envelope('acc-1').rules.map(r => r.name)).toEqual(['Edited']);
  });

  it('no answer: "Check", never "saved"; the editor stays open', async () => {
    const m = await make();
    m.c.openEditor(null);
    await m.settle();
    server.nextSave = [{ kind: 'unknown' }];
    m.c.onSave(rawRule({ name: 'Mine' }));
    await m.settle();
    expect(m.c.view()).toBe('edit');
    expect(m.text()).toContain('NOTICE.SERVER_UNKNOWN');
    expect(m.text()).not.toContain('NOTICE.ADDED');
    expect(m.el.querySelector<HTMLButtonElement>('.rss-check')).not.toBeNull();
    m.el.querySelector<HTMLButtonElement>('.rss-check')!.click();
    await m.settle();
    expect(m.text()).toContain('SERVER.CHECK_NOT_SAVED');
  });

  it('server problems are shown per rule, with a text for the code', async () => {
    const m = await make();
    m.c.openEditor(null);
    await m.settle();
    server.nextSave = [{ kind: 'invalid', message: 'Some rules are not valid', issues: [{ index: 0, field: 'name', code: 'REQUIRED' }, { index: 0, field: 'x', code: 'SOMETHING_NEW' }] }];
    m.c.onSave(rawRule({ name: 'Mine' }));
    await m.settle();
    const items = Array.from(m.el.querySelectorAll('.rss-issues li')).map(li => li.textContent!.replace(/\s+/g, ' '));
    expect(items[0]).toContain('Mine');
    expect(items[0]).toContain('SERVER.CODE.REQUIRED');
    expect(items[1]).toContain('SERVER.CODE.OTHER');
    expect(m.text()).toContain('NOTICE.SERVER_INVALID');
    expect(m.c.view()).toBe('edit');
  });

  it('a saved change says "added" only once the server has answered', async () => {
    const m = await make();
    m.c.openEditor(null);
    await m.settle();
    m.c.onSave(rawRule({ name: 'Mine' }));
    expect(m.c.notice()).toBeNull();
    await m.settle();
    expect(m.c.notice()?.key).toContain('NOTICE.ADDED');
    expect(m.c.view()).toBe('list');
  });

  it('delete and enable go to the server', async () => {
    server.seed('acc-1', [rule('a', 'A'), rule('b', 'B')]);
    const m = await make();
    m.c.toggle(m.store.rules()[0]);
    await m.settle();
    expect(server.envelope('acc-1').rules[0].enabled).toBe(false);
    m.c.confirmDelete(m.store.rules()[1]);
    await m.settle();
    expect(server.envelope('acc-1').rules.map(r => r.name)).toEqual(['A']);
  });

  it('a conflict on a list action speaks of someone else, not of another tab', async () => {
    server.seed('acc-1', [rule('a', 'A')]);
    const m = await make();
    server.put('acc-1', [rule('a', 'A'), rule('t', 'Theirs')]);
    m.c.toggle(m.store.rules()[0]);
    await m.settle();
    expect(m.c.notice()?.key).toContain('NOTICE.CONFLICT_SERVER');
    expect(server.envelope('acc-1').rules.map(r => r.enabled)).toEqual([true, true]);
  });

  it('old rules, empty server: a prompt; nothing is imported until the click', async () => {
    oldRule('Old');
    const m = await make();
    expect(m.el.querySelector('.rss-import--prompt')).not.toBeNull();
    expect(m.text()).toContain('SERVER.IMPORT_PROMPT');
    expect(server.saves).toEqual([]);
    m.el.querySelector<HTMLButtonElement>('.rss-import-yes')!.click();
    await m.settle();
    expect(server.envelope('acc-1').rules.map(r => r.name)).toEqual(['Old']);
    expect(m.el.querySelector('.rss-import')).toBeNull();
    expect(m.text()).toContain('SERVER.IMPORTED');
  });

  it('old rules, server not empty: a quiet notice with Merge and Skip, no prompt, nothing merged by itself', async () => {
    oldRule('Old');
    server.seed('acc-1', [rule('a', 'A')]);
    const m = await make();
    expect(m.el.querySelector('.rss-import')).not.toBeNull();
    expect(m.el.querySelector('.rss-import--prompt')).toBeNull();
    expect(m.text()).toContain('SERVER.IMPORT_NOTICE');
    expect(m.text()).toContain('SERVER.MERGE');
    expect(server.saves).toEqual([]);
    m.el.querySelector<HTMLButtonElement>('.rss-import-skip')!.click();
    await m.settle();
    expect(m.el.querySelector('.rss-import')).toBeNull();
    expect(server.saves).toEqual([]);
  });

  it('opening the manager from the button reads the rules again', async () => {
    const store = newStore();
    await tick();
    TestBed.configureTestingModule({ providers: [provideHttpClient(withXhr()), provideTranslateService({ fallbackLang: 'en' })] });
    const fixture = TestBed.createComponent(BankRulesButtonComponent);
    fixture.componentRef.setInput('store', store);
    fixture.componentRef.setInput('lines', () => ({ subjects: [], notInBooks: [] }));
    const modal = (fixture.componentInstance as unknown as { modal: { open: (...a: unknown[]) => unknown } }).modal;
    const open = vi.spyOn(modal, 'open').mockImplementation(() => undefined);
    const before = server.loads.length;
    await fixture.componentInstance.open();
    expect(server.loads.length).toBe(before + 1);
    expect(open).toHaveBeenCalledTimes(1);
  });
});
