import { describe, it, expect, beforeEach } from 'vitest';

import type { RemoteLoad, RemoteSave } from '../models/rules-store.types';
import { MemoryStorage, NOW, mkRule, rawRule, resetIds, testId } from './bank-rules.test-utils';
import { BankRulesStore, RulesScope, StoreResult } from './bank-rules.store';
import { ServerRulesStore } from './server-rules-store';
import { FakeRulesServer } from './server-rules.testkit';

const KEY = 'invo:bank-rules:v2:co-1:acc-1';
const OLD_KEY = 'invo:bank-rules:v2:co-1:emp-1:acc-1';

const tick = () => new Promise<void>(r => setTimeout(r, 0));
const names = (s: ServerRulesStore) => s.rules().map(r => r.name);
const rule = (id: string, name: string, text = name.toLowerCase()) => mkRule({ id, name, match: { text } });
const input = (name: string, text = name.toLowerCase()) => rawRule({ name, match: { text } });

describe('ServerRulesStore', () => {
  let server: FakeRulesServer;
  let storage: MemoryStorage;
  let scope: RulesScope;

  beforeEach(() => {
    resetIds();
    server = new FakeRulesServer();
    storage = new MemoryStorage();
    scope = { companyId: 'co-1', employeeId: 'emp-1', accountId: 'acc-1' };
  });

  const make = () => new ServerRulesStore({ scope: () => scope, dp: () => 3, api: server, storage: () => storage, now: () => new Date(NOW), newId: testId });
  const ready = async () => { const s = make(); await tick(); return s; };
  const seeded = async (...rules: ReturnType<typeof rule>[]) => { server.seed('acc-1', rules, 4); return ready(); };
  /** Rules this employee saved in this browser before the server. */
  const oldRules = (...texts: string[]) => {
    const local = new BankRulesStore({ scope: () => scope, dp: () => 3, storage: () => storage, now: () => new Date(NOW), newId: testId });
    texts.forEach(t => local.add(input(t)));
  };

  describe('loading', () => {
    it('shows the server\'s rules and revision, and keeps a copy under company + account (not the employee)', async () => {
      const s = await seeded(rule('a', 'A'), rule('b', 'B'));
      expect(s.status()).toBe('ready');
      expect(names(s)).toEqual(['A', 'B']);
      expect(s.rev()).toBe(4);
      expect(s.readOnly()).toBe(false);
      expect(s.key()).toBe(KEY);
      expect(JSON.parse(storage.getItem(KEY)!).rev).toBe(4);
    });

    it('another employee of the company has the same key; an unknown company or account makes the store inert', async () => {
      const s = await ready();
      scope.employeeId = 'emp-2';
      expect(s.key()).toBe(KEY);
      scope.employeeId = null;
      expect(s.inert()).toBe(false);
      scope.accountId = '';
      expect(s.inert()).toBe(true);
      expect(s.add(input('x'))).toEqual({ ok: false, reason: 'INERT' });
    });

    it('while loading nothing can be changed and "no rules" is not claimed', () => {
      server.seed('acc-1', [rule('a', 'A')]);
      const s = make();
      expect(s.status()).toBe('loading');
      expect(s.blank()).toBe(true);
      expect(s.add(input('x'))).toEqual({ ok: false, reason: 'READ_ONLY' });
      expect(server.saves).toEqual([]);
    });

    it('unreachable: the local copy is shown, marked offline, and nothing can be changed or sent', async () => {
      await seeded(rule('a', 'A'));
      server.nextLoad = [{ kind: 'unreachable' }];
      const s = await ready();
      expect(s.status()).toBe('offline');
      expect(names(s)).toEqual(['A']);
      expect(s.readOnly()).toBe(true);
      for (const res of [s.add(input('x')), s.remove('a'), s.setEnabled('a', false), s.update('a', input('y')), s.replaceAll([])]) {
        expect(res).toEqual({ ok: false, reason: 'READ_ONLY' });
      }
      expect(server.saves).toEqual([]);
    });

    it('unreachable with no copy: offline with nothing, and the next successful read recovers', async () => {
      server.seed('acc-1', [rule('a', 'A')]);
      server.nextLoad = [{ kind: 'unreachable' }];
      const s = await ready();
      expect(s.status()).toBe('offline');
      expect(names(s)).toEqual([]);
      await s.refresh();
      expect(s.status()).toBe('ready');
      expect(names(s)).toEqual(['A']);
    });

    it('a refusal NEVER falls back to the local copy', async () => {
      await seeded(rule('a', 'A'));
      server.nextLoad = [{ kind: 'refused', message: 'Not permitted to view bank reconciliations' }];
      const s = await ready();
      expect(s.status()).toBe('refused');
      expect(names(s)).toEqual([]);
      expect(s.refusal()).toBe('Not permitted to view bank reconciliations');
      expect(s.blank()).toBe(true);
      expect(s.add(input('x'))).toEqual({ ok: false, reason: 'READ_ONLY' });
    });

    it('rules the validator cannot read make the account read-only, with their number, and the server is left as it is', async () => {
      server.seed('acc-1', [rule('a', 'A'), { name: 'unsafe', match: { mode: 'pattern', text: '(a+)+$' }, action: rule('z', 'z').action }, { junk: true }], 4);
      const s = await ready();
      expect(names(s)).toEqual(['A']);
      expect(s.unreadable()).toBe(2);
      expect(s.readOnly()).toBe(true);
      expect(s.remove('a')).toEqual({ ok: false, reason: 'READ_ONLY' });
      expect(server.saves).toEqual([]);
      expect(server.envelope('acc-1').rules).toHaveLength(3);
      expect(s.loadInfo().dropped).toBe(0);                                  // nothing was "left out": it is all still there
    });

    it('rules stored by a newer version are read-only', async () => {
      server.nextLoad = [{ kind: 'ok', envelope: { v: 3 as never, rev: 2, dp: 3, rules: [] } }];
      const s = await ready();
      expect(s.loadInfo().unsupported).toBe(true);
      expect(s.readOnly()).toBe(true);
    });

    it('an answer for an account that is no longer the current one is ignored', async () => {
      server.seed('acc-1', [rule('a', 'First')]);
      server.seed('acc-2', [rule('b', 'Second')]);
      const s = make();
      scope.accountId = 'acc-2';
      expect(s.syncScope()).toBe(true);
      await tick();
      expect(names(s)).toEqual(['Second']);
      expect(s.syncScope()).toBe(false);
    });

    it('an old account\'s answer that arrives LAST does not replace the current account\'s rules or its copy', async () => {
      server.seed('acc-1', [rule('a', 'First')]);
      server.seed('acc-2', [rule('b', 'Second')]);
      let release!: () => void;
      const held = new Promise<void>(r => (release = r));
      const real = server.load.bind(server);
      server.load = async accountId => { const answer = await real(accountId); if (accountId === 'acc-1') await held; return answer; };
      const s = make();
      scope.accountId = 'acc-2';
      s.syncScope();
      await tick();
      expect(names(s)).toEqual(['Second']);
      release();
      await tick();
      expect(names(s)).toEqual(['Second']);
      expect(JSON.parse(storage.getItem('invo:bank-rules:v2:co-1:acc-2')!).rules[0].name).toBe('Second');
    });

    it('a read already under way is not repeated', async () => {
      const s = make();
      void s.refresh();
      void s.refresh();
      await tick();
      expect(server.loads).toEqual(['acc-1']);
    });
  });

  describe('saving', () => {
    it('sends the current revision, shows the change only when the server has taken it, then adopts the server\'s answer', async () => {
      const s = await seeded(rule('a', 'A'));
      const res = s.add(input('B')) as Promise<StoreResult>;
      expect(names(s)).toEqual(['A']);                                       // not shown as saved yet
      expect(s.saving()).toBe(true);
      expect(s.add(input('C'))).toEqual({ ok: false, reason: 'READ_ONLY' }); // one save at a time
      expect((await res).ok).toBe(true);
      expect(server.saves).toHaveLength(1);
      expect(server.saves[0].expectedRev).toBe(4);
      expect(names(s)).toEqual(['A', 'B']);
      expect(s.rev()).toBe(5);
      expect(JSON.parse(storage.getItem(KEY)!).rev).toBe(5);
      await s.remove('a');
      expect(server.saves[1].expectedRev).toBe(5);
    });

    it('update, move, enable and replace are built by the 3A rules and sent whole, in priority order', async () => {
      const s = await seeded(rule('a', 'A'), rule('b', 'B'));
      await s.move('b', -1);
      expect(server.saves.at(-1)!.rules.map(r => r.name)).toEqual(['B', 'A']);
      await s.setEnabled('a', false);
      expect(s.rules().find(r => r.id === 'a')!.enabled).toBe(false);
      await s.update('a', input('A2'));
      expect(names(s)).toEqual(['B', 'A2']);
      await s.replaceAll([]);
      expect(server.envelope('acc-1').rules).toEqual([]);
    });

    it('the 3A validator refuses before anything is sent; a change that changes nothing sends nothing', async () => {
      const s = await seeded(rule('a', 'A'));
      expect((s.add(input('', '')) as StoreResult)).toMatchObject({ ok: false, reason: 'INVALID' });
      expect(s.remove('nope')).toMatchObject({ ok: false, reason: 'NOT_FOUND' });
      expect(s.move('a', -1)).toMatchObject({ ok: true });
      expect(server.saves).toEqual([]);
    });

    it('a stale save is a CONFLICT: the other person\'s rules are loaded and nothing of theirs is overwritten', async () => {
      const s = await seeded(rule('a', 'A'));
      server.put('acc-1', [rule('a', 'A'), rule('t', 'Theirs')]);
      const res = await s.add(input('Mine'));
      expect(res).toEqual({ ok: false, reason: 'CONFLICT' });
      expect(names(s)).toEqual(['A', 'Theirs']);
      expect(s.rev()).toBe(5);
      expect(server.envelope('acc-1').rules.map(r => r.name)).toEqual(['A', 'Theirs']);
      expect(server.saves).toHaveLength(1);                                  // not sent again by itself
    });

    it('server problems are listed per rule, and nothing is applied', async () => {
      const s = await seeded(rule('a', 'A'));
      server.nextSave = [{ kind: 'invalid', message: 'Some rules are not valid', issues: [{ index: 1, field: 'name', code: 'REQUIRED' }] }];
      expect(await s.add(input('B'))).toEqual({ ok: false, reason: 'SERVER_INVALID' });
      expect(s.issues()).toEqual([{ position: 2, name: 'B', field: 'name', code: 'REQUIRED' }]);
      expect(s.refusal()).toBe('Some rules are not valid');
      expect(names(s)).toEqual(['A']);
    });

    it.each<[RemoteSave, string, string]>([
      [{ kind: 'refused', message: 'Not permitted to change bank reconciliations' }, 'REFUSED', 'ready'],
      [{ kind: 'unreachable' }, 'UNREACHABLE', 'offline'],
    ])('%j: %s, nothing shown as saved', async (answer, reason, status) => {
      const s = await seeded(rule('a', 'A'));
      server.nextSave = [answer];
      expect(await s.add(input('B'))).toEqual({ ok: false, reason });
      expect(s.status()).toBe(status);
      expect(names(s)).toEqual(['A']);
      expect(s.rev()).toBe(4);
    });

    it('warns when the server stored other decimals than the screen uses', async () => {
      const s = await seeded(rule('a', 'A'));
      server.nextSave = [{ kind: 'saved', envelope: { v: 2, rev: 5, dp: 2, rules: [rule('a', 'A')] } }];
      await s.add(input('B'));
      expect(s.dpMismatch()).toBe(true);
    });
  });

  describe('no answer to a save', () => {
    const unanswered = async () => {
      const s = await seeded(rule('a', 'A'));
      server.nextSave = [{ kind: 'unknown' }];
      const res = await s.add(input('B'));
      return { s, res };
    };

    it('is UNKNOWN, never "saved": the list is unchanged and nothing else can be changed until checked', async () => {
      const { s, res } = await unanswered();
      expect(res).toEqual({ ok: false, reason: 'UNKNOWN' });
      expect(s.pending()).not.toBeNull();
      expect(names(s)).toEqual(['A']);
      expect(s.readOnly()).toBe(true);
      expect(s.add(input('C'))).toEqual({ ok: false, reason: 'READ_ONLY' });
      expect(server.saves).toHaveLength(1);
    });

    it('Check: the server did take it', async () => {
      const { s } = await unanswered();
      server.put('acc-1', server.saves[0].rules);
      expect(await s.check()).toBe('saved');
      expect(names(s)).toEqual(['A', 'B']);
      expect(s.pending()).toBeNull();
      expect(server.saves).toHaveLength(1);                                  // a check never sends again
    });

    it('Check: the server did not take it', async () => {
      const { s } = await unanswered();
      expect(await s.check()).toBe('not-saved');
      expect(names(s)).toEqual(['A']);
      expect(s.readOnly()).toBe(false);
    });

    it('Check: someone else\'s rules are there now', async () => {
      const { s } = await unanswered();
      server.put('acc-1', [rule('t', 'Theirs')]);
      expect(await s.check()).toBe('changed');
      expect(names(s)).toEqual(['Theirs']);
    });

    it('Check with no answer keeps the question open', async () => {
      const { s } = await unanswered();
      const down: RemoteLoad = { kind: 'unreachable' };
      server.nextLoad = [down];
      expect(await s.check()).toBe('no-answer');
      expect(s.pending()).not.toBeNull();
      expect(s.readOnly()).toBe(true);
    });
  });

  describe('old rules of this browser', () => {
    it('are offered, never imported by themselves', async () => {
      oldRules('Old one', 'Old two');
      const s = await ready();
      expect(s.localRules().map(r => r.name)).toEqual(['Old one', 'Old two']);
      expect(s.rules()).toEqual([]);
      expect(server.saves).toEqual([]);
    });

    it('nothing is offered when there are none', async () => {
      expect((await ready()).localRules()).toEqual([]);
    });

    it('with rules on the server they are offered too, still without merging', async () => {
      oldRules('Old');
      const s = await seeded(rule('a', 'A'));
      expect(s.localRules()).toHaveLength(1);
      expect(names(s)).toEqual(['A']);
      expect(server.saves).toEqual([]);
    });

    it('importing appends them after the server\'s rules, once; the old entry stays in the browser', async () => {
      oldRules('Old');
      const before = storage.getItem(OLD_KEY);
      const s = await seeded(rule('a', 'A'));
      const done = await s.importLocal();
      expect(done).toMatchObject({ added: 1, overflow: 0, result: { ok: true } });
      expect(names(s)).toEqual(['A', 'Old']);
      expect(server.saves[0].expectedRev).toBe(4);
      expect(s.localRules()).toEqual([]);
      expect(storage.getItem(OLD_KEY)).toBe(before);
      expect((await ready()).localRules()).toEqual([]);
    });

    it('skipping sends nothing and is not asked again', async () => {
      oldRules('Old');
      const s = await ready();
      s.skipLocal();
      expect(s.localRules()).toEqual([]);
      expect(server.saves).toEqual([]);
      expect((await ready()).localRules()).toEqual([]);
    });

    it('a failed import keeps the offer', async () => {
      oldRules('Old');
      const s = await ready();
      server.nextSave = [{ kind: 'unknown' }];
      expect((await s.importLocal()).added).toBe(0);
      await s.check();
      expect(s.localRules()).toHaveLength(1);
    });

    it('only this employee\'s old rules are offered', async () => {
      oldRules('Mine');
      scope.employeeId = 'emp-2';
      expect((await ready()).localRules()).toEqual([]);
    });

    it.each<RemoteLoad>([{ kind: 'unreachable' }, { kind: 'refused', message: 'no' }])('nothing is offered when the server answers %j', async answer => {
      oldRules('Old');
      server.nextLoad = [answer];
      expect((await ready()).localRules()).toEqual([]);
    });
  });
});
