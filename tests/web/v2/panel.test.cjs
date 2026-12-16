'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {createHash} = require('node:crypto');
const CWRPresentation = require('../../../internal/v2/daemon/web/presentation.js');
const {ViewTracker, apiBase, readPanelKey, readLogin, age, resetText, windowView, accountStatus, requestID, validateQueryDraft, configDraft, queueText} = require('../../../internal/v2/daemon/web/panel.js');
const script = fs.readFileSync(path.resolve(__dirname, '../../../internal/v2/daemon/web/panel.js'), 'utf8');
const view = (instance = 'a', revision = 1) => ({instance_id: instance, view_revision: revision});
const origin = 'http://127.0.0.1:8317';
const {callerDigest, readCallerNames, resolveCallerNames, resolveCallerKeys, maskedAPIKey, saveCallerName} = require('../../../internal/v2/daemon/web/panel.js');
const location = {origin, host: '127.0.0.1:8317', pathname: '/v0/resource/plugins/codex-window-refresh/status'};
const digest = value => createHash('sha256').update(value).digest('hex');
const nameFingerprint = (address, key) => digest(JSON.stringify(['api-key-name', address, key]));

test('API key masks never expose short secrets or the hidden middle of longer keys', () => {
  for (const value of ['', 'a', 'short-key', '123456789012']) assert.equal(maskedAPIKey(value), '••••••••');
  assert.equal(maskedAPIKey('sk-example-private-key-1234'), 'sk-e••••••••1234');
});

test('unnamed CPA keys resolve to masked identities without persisting or posting raw keys', async () => {
  const clientKey = 'sk-example-private-key-1234', caller = 'caller-' + 'b'.repeat(64), calls = [];
  const context = {location, localStorage: {getItem: () => null}};
  const identities = await resolveCallerKeys(context, '/v0/management/codex-window-refresh/v2', async (path, options, management) => {
    calls.push({path, options});
    if (management) return {'api-keys': [clientKey]};
    return {callers: [caller]};
  });
  assert.deepEqual(identities[caller], {scope: callerDigest('cli-proxy-api:caller-scope:v1\0' + clientKey), name: '', maskedKey: 'sk-e••••••••1234', fingerprint: nameFingerprint(origin, clientKey)});
  assert.equal(JSON.stringify(calls).includes(clientKey), false);
  assert.equal(JSON.stringify(identities).includes(clientKey), false);
  await assert.rejects(resolveCallerKeys(context, '/v0/management/codex-window-refresh/v2', async () => ({'api-keys': 'invalid'})), /invalid_caller_keys/);
});

test('CPA names save in the shared storage format, preserve other names and reject conflicting or invalid writes', () => {
  const address = origin + '/cpa', storageKey = 'api-key-names:v1:' + address;
  const fingerprint = nameFingerprint(address, 'mock-client-one'), other = nameFingerprint(address, 'mock-client-two');
  const storage = {[storageKey]: JSON.stringify({[fingerprint]: '原名称', [other]: '其他名称'})};
  const context = {location, navigator: {userAgent: 'fixture'}, TextEncoder, TextDecoder, atob, btoa,
    localStorage: {getItem: key => storage[key] ?? null, setItem: (key, value) => { storage[key] = value; }}};
  const base = '/cpa/v0/management/codex-window-refresh/v2';
  saveCallerName(context, base, fingerprint, ' 工作电脑 ', '原名称');
  assert.match(storage[storageKey], /^enc::v1::/);
  assert.deepEqual(readCallerNames(context, base), {[fingerprint]: '工作电脑', [other]: '其他名称'});
  const saved = storage[storageKey];
  for (const value of ['x'.repeat(257), 'bad\nname']) assert.throws(() => saveCallerName(context, base, fingerprint, value, '工作电脑'), /invalid_caller_name/);
  assert.throws(() => saveCallerName(context, base, fingerprint, '丢失修改', '原名称'), /caller_name_conflict/);
  assert.equal(storage[storageKey], saved);
  saveCallerName(context, base, fingerprint, '', '工作电脑');
  assert.deepEqual(readCallerNames(context, base), {[other]: '其他名称'});
  storage[storageKey] = 'invalid JSON';
  assert.throws(() => saveCallerName(context, base, fingerprint, '新名称', ''), /caller_name_storage_invalid/);
  assert.equal(storage[storageKey], 'invalid JSON');
  assert.equal(JSON.stringify(storage).includes('mock-client-one'), false);
});

test('caller digests match SHA-256 across UTF-8 and block boundaries on plain HTTP', () => {
  for (const value of ['', 'abc', '客户端😀', ...[55, 56, 63, 64, 65, 4096].map(length => 'x'.repeat(length))]) assert.equal(callerDigest(value), digest(value));
});

test('CPA local names map to recorded callers using only host digests in plugin requests', async () => {
  const address = origin + '/cpa', key = 'fixture-client-key', caller = 'caller-' + 'c'.repeat(64);
  const name = '<script>办公室 / 测试</script>', storageKey = 'api-key-names:v1:' + address;
  const storage = {[storageKey]: JSON.stringify({[nameFingerprint(address, key)]: name})};
  const context = {location: {...location, pathname: '/cpa' + location.pathname}, localStorage: {getItem: name => storage[name] ?? null}};
  const before = JSON.stringify(storage), calls = [];
  const labels = await resolveCallerNames(context, '/cpa/v0/management/codex-window-refresh/v2', async (path, options, management) => {
    calls.push({path, options, management});
    if (management) return {'api-keys': [key, 'unnamed-key']};
    assert.deepEqual(JSON.parse(options.body), {scopes: [digest('cli-proxy-api:caller-scope:v1\0' + key)]});
    assert.equal(options.body.includes(key), false); assert.equal(options.body.includes(name), false);
    return {callers: [caller]};
  });
  assert.equal(labels[caller], name); assert.equal(Object.keys(labels).length, 1);
  assert.deepEqual(calls.map(call => call.path), ['/api-keys', '/traffic-callers']);
  assert.equal(JSON.stringify(storage), before);
  assert.deepEqual(readCallerNames(context, '/v0/management/codex-window-refresh/v2'), {});
});

test('CPA obfuscated names decode locally and missing or blocked storage requires no Key read', async () => {
  const key = 'fixture-client-key', names = {[nameFingerprint(origin, key)]: '我的电脑'};
  const bytes = new TextEncoder().encode(JSON.stringify(names));
  const mask = new TextEncoder().encode('cli-proxy-api-webui::secure-storage|' + location.host + '|fixture');
  for (let i = 0; i < bytes.length; i++) bytes[i] ^= mask[i % mask.length];
  const context = {location, navigator: {userAgent: 'fixture'}, TextEncoder, TextDecoder, atob, localStorage: {getItem: () => 'enc::v1::' + Buffer.from(bytes).toString('base64')}};
  assert.deepEqual(readCallerNames(context, '/v0/management/codex-window-refresh/v2'), names);
  for (const getItem of [() => null, () => 'broken json', () => { throw new Error('denied'); }]) {
    context.localStorage.getItem = getItem;
    const labels = await resolveCallerNames(context, '/v0/management/codex-window-refresh/v2', () => assert.fail('unnecessary Key read'));
    assert.equal(Object.keys(labels).length, 0);
  }
});

test('caller identity lookup batches digests and rejects malformed mappings', async () => {
  const keys = Array.from({length: 65}, (_, i) => 'client-' + i);
  const names = Object.fromEntries(keys.map(key => [nameFingerprint(origin, key), key.replace('client-', '名称 ')]));
  const context = {location, localStorage: {getItem: () => JSON.stringify(names)}};
  const batches = [];
  const labels = await resolveCallerNames(context, '/v0/management/codex-window-refresh/v2', async (path, options, management) => {
    if (management) return {'api-keys': keys};
    const scopes = JSON.parse(options.body).scopes; batches.push(scopes.length);
    return {callers: scopes.map(scope => 'caller-' + scope)};
  });
  assert.deepEqual(batches, [64, 1]); assert.equal(Object.keys(labels).length, 65);
  await assert.rejects(resolveCallerNames(context, '/v0/management/codex-window-refresh/v2', async (path, options, management) => management ? {'api-keys': keys} : {callers: ['invalid']}), /invalid_caller_response/);
});
const overview = (revision = 1) => ({...view('a', revision), read_only: true, accounts_revision: revision, query_concurrency: 8,
  inventory: {status: 'ready', last_success_at: new Date().toISOString()}, capabilities: {quota_query: true, passive_quota: true},
  dashboard: {total: 24, available: 20, disabled: 2, unavailable: 2, capacity: 16, unknown_quota: 4, errors: 2, recent_jobs: [], recent_events: []}});
const accountPage = (revision = 1, accounts = [{id: 'codex-01', status: 'available'}]) => ({...view('a', revision), accounts_revision: revision, accounts, next_after: '', total: accounts.length});

test('a slow earlier read cannot overwrite a later read or an accepted write', () => {
  const state = new ViewTracker();
  const early = state.begin('accounts'), late = state.begin('accounts');
  assert.equal(state.accept('accounts', late, view('a', 20)), true);
  assert.equal(state.accept('accounts', early, view('a', 10)), false);
  const pending = state.begin('accounts'); state.barrier();
  assert.equal(state.accept('accounts', pending, view('a', 21)), false);
});
test('retired instances and older unknown responses cannot roll back a restart', () => {
  const state = new ViewTracker();
  assert.equal(state.accept('overview', state.begin('overview'), view('a', 30)), true);
  const old = state.begin('accounts');
  assert.equal(state.accept('overview', state.begin('overview'), view('b', 1)), true);
  assert.equal(state.accept('accounts', old, view('a', 40)), false);
  assert.equal(state.accept('accounts', old, view('unseen-older-instance', 90)), false);
  assert.equal(state.accept('accounts', state.begin('accounts'), view('b', 2)), true);
});
test('versions are monotonic per resource and independent across resources', () => {
  const state = new ViewTracker();
  assert.equal(state.accept('job:x', state.begin('job:x'), view('a', 50)), true);
  assert.equal(state.accept('accounts', state.begin('accounts'), view('a', 40)), true);
  assert.equal(state.accept('accounts', state.begin('accounts'), view('a', 39)), false);
  assert.equal(state.accept('accounts', state.begin('accounts'), view('a', NaN)), false);
});
test('management requests preserve proxy prefixes and reject cross-origin paths', () => {
  assert.equal(apiBase(location), '/v0/management/codex-window-refresh/v2');
  assert.equal(apiBase({...location, pathname: '/cpa' + location.pathname}), '/cpa/v0/management/codex-window-refresh/v2');
  assert.throws(() => apiBase({...location, pathname: '/other-page'}), /invalid_endpoint/);
  assert.throws(() => apiBase({...location, pathname: '//attacker.example' + location.pathname}), /invalid_endpoint/);
});
test('saved host authentication is read-only and restricted to the same mount', () => {
  const entries = new Map([['cli-proxy-auth', JSON.stringify({state: {managementKey: 'local-test-key', apiBase: origin + '/cpa'}})]]);
  const context = {location, localStorage: {getItem: name => entries.get(name) ?? null}};
  assert.equal(readPanelKey(context, '/cpa/v0/management/codex-window-refresh/v2'), 'local-test-key');
  assert.equal(readPanelKey(context, '/v0/management/codex-window-refresh/v2'), '');
  entries.set('cli-proxy-auth', JSON.stringify({state: {managementKey: 'local-test-key', apiBase: 'https://another.example'}}));
  assert.equal(readPanelKey(context, '/v0/management/codex-window-refresh/v2'), '');
  entries.set('managementKey', 'legacy-test-key'); entries.set('apiBase', origin);
  assert.equal(readPanelKey(context, '/v0/management/codex-window-refresh/v2'), 'legacy-test-key');
});
test('obfuscated host credentials are decoded but damaged storage is not reused', () => {
  const context = {location, navigator: {userAgent: 'fixture'}, TextEncoder, TextDecoder, atob};
  const raw = new TextEncoder().encode(JSON.stringify({state: {managementKey: 'test-only', apiBase: origin}}));
  const mask = new TextEncoder().encode('cli-proxy-api-webui::secure-storage|' + location.host + '|fixture');
  for (let index = 0; index < raw.length; index++) raw[index] ^= mask[index % mask.length];
  let value = 'enc::v1::' + Buffer.from(raw).toString('base64');
  context.localStorage = {getItem: name => name === 'cli-proxy-auth' ? value : null};
  assert.equal(readPanelKey(context, apiBase(location)), 'test-only');
  value = 'enc::v1::bad';
  assert.equal(readPanelKey(context, apiBase(location)), '');
});
test('quota bars show remaining percent without treating tokens as percentages', () => {
  const snapshot = {source: 'cpa_wham_usage', five_hour: {Remaining: {Value: 82, Unit: 'percent'}, ResetAt: '2026-10-17T13:00:00Z', ConfirmedAt: '2026-10-17T11:59:00Z'}, fields: {five_hour: {source: 'cpa_response_headers', observed_at: '2026-10-17T12:00:00Z'}}};
  const displayed = windowView(snapshot, 'five_hour', Date.parse('2026-10-17T12:00:00Z'));
  assert.equal(displayed.percent, 82); assert.equal(displayed.source, '正常业务响应');
  assert.match(displayed.reset, /1 小时/); assert.equal(displayed.observedAt, '2026-10-17T12:00:00Z');
  snapshot.five_hour.Remaining = {Value: 2000, Unit: 'tokens'};
  assert.equal(windowView(snapshot, 'five_hour').percent, null);
  assert.equal(windowView(snapshot, 'five_hour').amount, '2000 tokens');
  snapshot.five_hour.Remaining = {Value: 101, Unit: 'percent'};
  assert.equal(windowView(snapshot, 'five_hour').percent, null);
  assert.equal(windowView(null, 'weekly').percent, null);
});
test('past reset times await verification and disabled is not confused with depleted', () => {
  assert.match(resetText('2026-10-17T11:00:00Z', Date.parse('2026-10-17T12:00:00Z')), /待核实/);
  assert.equal(resetText('0001-01-01T00:00:00Z'), '重置时间未知');
  assert.equal(age(undefined), '尚未观测');
  assert.equal(accountStatus({status: 'disabled', quota: {permission: 'blocked'}}).label, '手动禁用');
  assert.equal(accountStatus({status: 'available', quota: {permission: 'blocked'}}).label, '额度受限');
  assert.equal(accountStatus({status: 'unavailable'}).label, '暂不可用');
});
test('account badges distinguish depletion, restrictions and host state without guessing recovery', () => {
  const exhausted = {status: 'available', quota: {permission: 'allowed', five_hour: {ResetAt: '2000-01-01T00:00:00Z', Remaining: {Value: 0, Unit: 'percent'}}}};
  assert.equal(accountStatus(exhausted).label, '额度耗尽');
  assert.equal(accountStatus({...exhausted, status: 'disabled', display_status: 'quota_exhausted'}).label, '手动禁用');
  assert.equal(accountStatus({...exhausted, status: 'binding_unavailable'}).label, '身份待核实');
  assert.equal(accountStatus({...exhausted, status: 'unavailable'}).label, '暂不可用');
  assert.equal(accountStatus({status: 'available', quota: {weekly: {Remaining: {Value: 0, Unit: 'percent'}}}}).label, '额度耗尽');
  assert.equal(accountStatus({status: 'available', display_status: 'quota_exhausted'}).label, '额度耗尽');
  assert.equal(accountStatus({status: 'available', display_status: 'quota_restricted'}).label, '额度受限');
  assert.equal(accountStatus({status: 'available', quota: {five_hour: {Remaining: {Value: '0', Unit: 'percent'}}}}).label, '正常');
  assert.equal(accountStatus({status: 'unexpected'}).label, '状态未知');
});
test('full five-hour placeholders stay unstarted and never start a display countdown as time passes', () => {
  const observed = Date.parse('2026-10-17T12:00:00.750Z');
  for (const [name, seconds] of [['five_hour', 18000], ['weekly', 604800]]) {
    const window = {ResetAt: new Date(observed + seconds * 1000).toISOString(), ConfirmedAt: new Date(observed).toISOString(), ResetAfterSeconds: seconds, Remaining: {Value: 100, Unit: 'percent'}};
    for (const elapsed of [0, 1000, 60000, seconds * 1000 + 1000]) {
      assert.equal(windowView({[name]: window}, name, observed + elapsed).reset, name === 'five_hour' ? '窗口未启动' : '');
    }
    delete window.ResetAfterSeconds;
    window.ResetAt = new Date(Math.floor(observed / 1000) * 1000 + seconds * 1000).toISOString();
    assert.equal(windowView({[name]: window}, name, observed + 60000).reset, name === 'five_hour' ? '窗口未启动' : '');
  }
});
test('non-full countdowns remain visible independently of percentage, state and window length', () => {
  const observed = Date.parse('2026-10-17T12:00:00Z');
  for (const [name, full] of [['five_hour', 18000], ['weekly', 604800]]) {
    for (const seconds of [0, 1, full - 1, full + 1]) {
      const window = {ResetAt: new Date(observed + seconds * 1000).toISOString(), ConfirmedAt: new Date(observed).toISOString(), ResetAfterSeconds: seconds, State: 'unknown', Remaining: {Value: 100, Unit: 'percent'}};
      assert.equal(windowView({[name]: window}, name, observed).reset, resetText(window.ResetAt, observed));
      delete window.ResetAfterSeconds;
      assert.equal(windowView({[name]: window}, name, observed).reset, resetText(window.ResetAt, observed));
    }
  }
});
test('reported countdown takes precedence over rounded absolute timestamps and global observations', () => {
  const observed = Date.parse('2026-10-17T12:00:00Z');
  for (const [name, full] of [['five_hour', 18000], ['weekly', 604800]]) {
    const window = {ResetAt: new Date(observed + (full - 1) * 1000).toISOString(), ConfirmedAt: new Date(observed).toISOString(), ResetAfterSeconds: full};
    const snapshot = {[name]: window, observed_at: new Date(observed + 60000).toISOString()};
    assert.equal(windowView(snapshot, name, observed).reset, '');
    window.ResetAt = new Date(observed + full * 1000).toISOString(); window.ResetAfterSeconds = full - 1;
    assert.equal(windowView(snapshot, name, observed).reset, resetText(window.ResetAt, observed));
    delete window.ResetAfterSeconds;
    assert.equal(windowView(snapshot, name, observed).reset, '');
    delete window.ConfirmedAt;
    snapshot.fields = {[name]: {observed_at: new Date(observed).toISOString()}};
    assert.equal(windowView(snapshot, name, observed).reset, '');
  }
});
test('HTTP deployments can use getRandomValues when randomUUID is unavailable', () => {
  assert.equal(requestID({getRandomValues: bytes => bytes.fill(3)}), '03'.repeat(16));
  assert.equal(requestID({randomUUID() { throw new Error('unavailable'); }, getRandomValues: bytes => bytes.fill(4)}), '04'.repeat(16));
  assert.throws(() => requestID({}), /secure_random_unavailable/);
});

function panel(respond, options = {}) {
  class Element {
    constructor(tag = 'div') {
      this.nodeType = tag === '#text' ? 3 : 1;
      this.tagName = tag; this.children = []; this.value = ''; this.checked = false; this.disabled = false; this.hidden = false;
      this.datasetWrites = [];
      this.dataset = new Proxy({}, {set: (target, name, value) => {
        this.datasetWrites.push({name, value: String(value)}); target[name] = String(value); return true;
      }});
      this.attributes = new Map(); this.attributeWrites = []; this.listeners = new Map(); this._text = ''; this.parentNode = null; this.style = {};
      this.textWrites = 0; this.replaceChildrenCalls = 0;
      this.classList = {toggle() {}, contains: name => String(this.className || '').split(/\s+/).includes(name)};
    }
    set value(value) {
      const next = String(value);
      this.valueWrites = (this.valueWrites || 0) + 1;
      if (this._value !== next) {
        this._value = next; this.selectionStart = next.length; this.selectionEnd = next.length; this.selectionDirection = 'none';
      }
    }
    get value() { return this._value; }
    set textContent(value) { this.textWrites++; this._text = String(value); this.children = []; }
    get textContent() { return this._text + this.children.map(child => child.textContent).join(''); }
    get childNodes() { return this.children; }
    replaceChildren(...children) { this.replaceChildrenCalls++; this._text = ''; this.children = []; this.append(...children); }
    append(...children) {
      for (const child of children) {
        if (child.parentNode) child.parentNode.children = child.parentNode.children.filter(item => item !== child);
        child.parentNode = this; this.children.push(child);
      }
    }
    setAttribute(name, value) { this.attributeWrites.push({name, value: String(value)}); this.attributes.set(name, String(value)); }
    getAttributeNames() { return [...this.attributes.keys()]; }
    getAttribute(name) { return this.attributes.get(name) ?? null; }
    hasAttribute(name) { return this.attributes.has(name); }
    removeAttribute(name) { this.attributes.delete(name); }
    addEventListener(name, callback) { this.listeners.set(name, callback); }
    insertBefore(child, before) {
      if (child.parentNode) child.parentNode.removeChild(child);
      const index = before ? this.children.indexOf(before) : this.children.length;
      this._text = ''; child.parentNode = this; this.children.splice(index, 0, child);
    }
    removeChild(child) {
      if (child.contains(context.document.activeElement)) context.document.activeElement = null;
      this.children.splice(this.children.indexOf(child), 1); child.parentNode = null; return child;
    }
    contains(child) { return child === this || this.children.some(node => node.contains(child)); }
    querySelectorAll(selector) {
      const nodes = this.children.flatMap(child => [child, ...child.querySelectorAll('*')]);
      return selector === '*' ? nodes : nodes.filter(node => node.tagName === selector.toUpperCase());
    }
    focus() { context.document.activeElement = this; }
    scrollIntoView(options) { this.scrollCalls = (this.scrollCalls || 0) + 1; this.scrollOptions = options; }
    select() { this.selectionStart = 0; this.selectionEnd = this.value.length; }
    blur() { if (context.document.activeElement === this) context.document.activeElement = null; }
    showModal() { this.open = true; }
    close() { this.open = false; }
  }
  const elements = new Map(), timers = new Map(), calls = [], events = new Map(), documentEvents = new Map(), mediaEvents = new Map(), storage = options.storage || {};
  let nextTimer = 0;
  const get = id => {
    if (!elements.has(id)) {
      const node = new Element(); node.id = id; elements.set(id, node);
      if (id !== 'document-root') elements.get('document-root')?.append(node);
    }
    return elements.get(id);
  };
  const root = get('document-root');
  get('accounts-filter').value = 'all'; get('key').value = 'fixture-key';
  get('header-query').dataset.action = 'batch';
  get('history-date').value = 'all'; get('history-page-size').value = '10';
  for (const status of ['', 'running', 'queued', 'completed', 'failed', 'unknown', 'skipped', 'cancelled']) {
    const button = new Element('button'), count = new Element('span');
    button.dataset.historyStatus = status; count.dataset.historyCount = status || 'all';
    button.append(count); get('history-tabs').append(button);
  }
  const recordNav = ['users', 'plugin', 'analysis', 'tasks'].map(name => { const node = new Element('button'); node.dataset.recordPage = name; return node; });
  root.append(...recordNav);
  const nav = ['overview', 'accounts', 'keys', 'query', 'wake', 'cards', 'scheduling', 'models', 'history', 'diagnostics'].map(name => { const node = new Element('button'); node.dataset.page = name; return node; });
  const panels = nav.map(node => { const panel = new Element(); panel.dataset.view = node.dataset.page; return panel; });
  root.append(...nav, ...panels);
  const walk = node => [node, ...node.children.flatMap(walk)];
  const context = vm.createContext({
    document: {documentElement: get('document-root'), body: get('document-body'), activeElement: null, hidden: options.hidden || false,
      get visibilityState() { return this.hidden ? 'hidden' : 'visible'; },
      addEventListener: (name, callback) => documentEvents.set(name, callback),
      getElementById: get, createElement: tag => new Element(tag),
      createElementNS: (namespace, tag) => {
        const node = new Element(tag), className = {baseVal: ''};
        Object.defineProperty(node, 'className', {get: () => className});
        return node;
      }, createTextNode: text => { const node = new Element('#text'); node.textContent = text; return node; },
      querySelectorAll: selector => {
        if (selector === '[data-page]') return nav;
        if (selector === '[data-view]') return panels;
        if (selector === '[data-record-page]') return recordNav;
        if (selector === '[data-action="batch"]') return [get('header-query')];
        const nodes = [...new Set([...elements.values()].flatMap(walk))];
        if (selector.startsWith('.')) return nodes.filter(node => node.className === selector.slice(1));
        const attribute = {'[data-reset-at]': 'resetAt', '[data-observed-at]': 'observedAt', '[data-queue-phase]': 'queuePhase', '[data-wake-account]': 'wakeAccount', '[data-account-status-id]': 'accountStatusId', '[data-account-alias-id]': 'accountAliasId', '[data-account-state-id]': 'accountStateId', '[data-reset-query-account]': 'resetQueryAccount', '[data-history-status]': 'historyStatus', '[data-history-count]': 'historyCount'}[selector];
        return attribute ? nodes.filter(node => Object.hasOwn(node.dataset, attribute)) : [];
      }},
    location: options.location || location, navigator: {userAgent: 'fixture', ...options.navigator}, isSecureContext: options.secure || false,
    CWRRecords: options.records, CWRPresentation: options.presentation,
    matchMedia: query => ({get matches() { return query === '(prefers-color-scheme: dark)' ? !!options.systemDark : !!options.mobile && query === '(max-width: 1100px)'; }, addEventListener: (name, callback) => mediaEvents.set(query, callback)}),
    localStorage: {getItem: name => { if (options.storageReadBlocked) throw new Error('storage unavailable'); return storage[name] ?? null; }, setItem: (name, value) => { if (options.storageBlocked) throw new Error('storage unavailable'); storage[name] = value; }},
    fetch: async (url, settings) => {
      calls.push({url, ...settings});
      const response = url.endsWith('/task-history?status=running&limit=6') && !options.mockOverviewTasks ? [200, historyPage([], view('a', 1))]
        : url.endsWith('/scheduling') && !options.mockScheduling ? [200, {...view('a', 1), revision: 0, config: schedulingFixture()}]
        : await respond(url, settings, calls);
      return {ok: response[0] < 400, status: response[0], json: async () => response[1]};
    },
    AbortController, URL, URLSearchParams, TextEncoder, TextDecoder, Uint8Array, atob, btoa,
    crypto: options.crypto || {randomUUID: () => 'fixture-idempotency-key'},
    addEventListener: (name, callback) => { const previous = events.get(name); events.set(name, previous ? event => { previous(event); callback(event); } : callback); },
    setTimeout: (fn, delay) => { timers.set(++nextTimer, {fn, delay}); return nextTimer; }, clearTimeout: id => timers.delete(id),
  });
  vm.runInContext(script, context);
  async function tick(delay) {
    const entry = [...timers.entries()].find(([, timer]) => timer.delay === delay);
    assert.ok(entry, 'missing timer ' + delay); timers.delete(entry[0]); await entry[1].fn();
  }
  return {get, timers, calls, nav, panels, recordNav, events, documentEvents, mediaEvents, tick, storage, document: context.document, clock: context};
}
function isAuthFilesList(url) { return /\/auth-files(?:\?|$)/.test(url); }
function basic(url) { return url.includes('/task-history?') ? [200, historyPage()] : url.endsWith('/overview') ? [200, overview()] : [200, accountPage()]; }
function historyRecord(overrides = {}) {
  const record = {job_id: 'recorded-query', type: 'query', source: 'automatic', trigger: 'periodic', status: 'completed', account_id: 'recorded-account', model: '',
    created_at: '2026-10-19T01:00:00Z', updated_at: '2026-10-19T01:02:00Z', scheduled_at: '', started_at: '', error_code: '', hold_reason: '', ...overrides};
  return {...record, phase: record.phase || record.status, total: 1, completed: record.status === 'completed' ? 1 : 0, failed: record.status === 'failed' ? 1 : 0, waiting: record.status === 'queued' ? 1 : 0, querying: record.status === 'running' ? 1 : 0};
}
function historyPage(records = [], overrides = {}) {
  return {...view('a', 30), records, page: 1, limit: 10, total: records.length,
    status_counts: {all: records.length, running: 0, queued: 0, completed: records.length, failed: 0, cancelled: 0, skipped: 0, unknown: 0},
    summary: {today: records.length, running: 0, queued: 0, completed: records.length, failed: 0, unknown: 0, today_manual: 0, today_automatic: records.length}, ...overrides};
}
const descendants = node => [node, ...node.children.flatMap(descendants)];
const historyButtons = ui => descendants(ui.get('history-list')).filter(node => node.tagName === 'button');
function openTasks(ui) {
  ui.nav.find(node => node.dataset.page === 'history').listeners.get('click')();
  ui.recordNav.find(node => node.dataset.recordPage === 'tasks').onclick();
}
const accountQuery = (ui, index = 0) => descendants(ui.get('accounts').children[index]).find(node => node.dataset.renderKey === 'query');
const accountWake = (ui, index = 0) => descendants(ui.get('accounts').children[index]).find(node => node.dataset.renderKey === 'wake');
async function openHistory(ui) {
  await ui.get('connect').onclick();
  openTasks(ui);
  await flush();
}

test('history markup exposes only supported triggers and keeps safety outside the scrollable audit body', () => {
  const html = fs.readFileSync(path.resolve(__dirname, '../../../internal/v2/daemon/web/index.html'), 'utf8');
  const triggers = [...html.match(/<select id="history-trigger">([\s\S]*?)<\/select>/)[1].matchAll(/value="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(triggers, ['manual_single', 'manual_batch', 'periodic', 'standby_query', 'five_hour_expiry', 'weekly_expiry', 'initial_sync', 'wake_preflight', 'wake_verification', 'manual', 'five_hour_reset', 'weekly_reset', 'daily']);
  const detail = html.match(/<aside\b[^>]*\bid="history-detail"[\s\S]*?<\/aside>/)[0];
  assert.match(detail, /id="history-detail-title"[^>]*tabindex="-1"/);
  assert.match(detail, /<p[^>]*id="history-detail-safety"[^>]*>/);
  assert.equal((detail.match(/history-unknown/g) || []).length, 1);
  assert.ok(detail.indexOf('history-detail-safety') < detail.indexOf('history-detail-body'), 'Persistent safety remains outside and above the scrollable response body');
  assert.ok(detail.indexOf('history-detail-safety') < detail.indexOf('history-detail-actions'));
  assert.match(detail, /<input\b[^>]*id="history-copy-value"[^>]*readonly/);
  assert.doesNotMatch(detail, /history-detail-warning/);
});

test('skipped and cancelled tabs send read-only filters with backend counts', async () => {
  const counts = {all: 9, running: 0, queued: 0, completed: 0, failed: 0, unknown: 0, skipped: 4, cancelled: 5};
  const ui = panel(url => url.includes('/task-history?') ? [200, historyPage([], {status_counts: counts})] : basic(url));
  await openHistory(ui);
  for (const status of ['skipped', 'cancelled']) {
    const button = ui.document.querySelectorAll('[data-history-status]').find(node => node.dataset.historyStatus === status);
    assert.equal(button.children[0].textContent, String(counts[status]));
    button.onclick(); await flush();
    const request = ui.calls.filter(call => call.url.includes('/task-history?')).at(-1);
    assert.equal(new URL(request.url, origin).searchParams.get('status'), status);
    assert.equal(button.getAttribute('aria-pressed'), 'true');
  }
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});

test('explicit mobile details focus and scroll once while polling preserves focus and close returns to its live opener', async () => {
  for (const mobile of [true, false]) {
    const record = historyRecord();
    const ui = panel(url => url.includes('/task-history?') ? [200, historyPage([record])] : url.includes('/jobs?') ? [200, {...view('a', 30), job_id: record.job_id, phase: 'completed', items: []}] : basic(url), {mobile});
    await openHistory(ui);
    const opener = historyButtons(ui)[0], title = ui.get('history-detail-title'); opener.focus(); opener.onclick(); await flush();
    assert.equal(title.scrollCalls || 0, mobile ? 1 : 0);
    assert.equal(ui.document.activeElement, mobile ? title : opener);
    const reading = ui.get('history-detail-message'); reading.focus();
    ui.get('history-refresh').onclick(); await flush(); await ui.tick(5000); await flush();
    assert.equal(ui.document.activeElement, reading);
    assert.equal(title.scrollCalls || 0, mobile ? 1 : 0);
    ui.get('history-detail-close').onclick();
    assert.equal(ui.document.activeElement, opener);
    assert.equal(ui.get('history-detail-safety').hidden, true);
    assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  }
});

test('closing details never focuses an opener removed by a new history filter', async () => {
  let records = [historyRecord()];
  const ui = panel(url => url.includes('/task-history?') ? [200, historyPage(records)] : url.includes('/jobs?') ? [200, {...view('a', 30), job_id: 'recorded-query', phase: 'completed', items: []}] : basic(url), {mobile: true});
  await openHistory(ui); const opener = historyButtons(ui)[0]; opener.onclick(); await flush();
  records = []; ui.get('history-source').onchange(); await flush();
  assert.equal(ui.document.documentElement.contains(opener), false);
  const focus = ui.get('history-detail-close'); focus.focus(); focus.onclick();
  assert.equal(ui.document.activeElement, focus);
});

test('overview job navigation reveals mobile history details after navigation', async () => {
  const job = {...view('a', 30), job_id: 'overview-failed', phase: 'running', error_code: 'quota_query_failed', items: [{account_id: 'codex-01', phase: 'failed'}]};
  const data = overview(30); data.dashboard.recent_jobs = [job];
  const ui = panel(url => url.endsWith('/overview') ? [200, data] : url.includes('/jobs?') ? [200, job] : url.includes('/task-history?') ? [200, historyPage([historyRecord({job_id: job.job_id, status: 'failed'})])] : basic(url), {mobile: true});
  await ui.get('connect').onclick();
  const opener = descendants(ui.get('tasks')).find(node => node.dataset.renderKey === 'open-errors');
  assert.ok(opener); opener.focus(); await opener.onclick(); await flush();
  assert.equal(ui.get('page-title').textContent, '运行记录');
  assert.equal(ui.document.activeElement, ui.get('history-detail-title'));
  assert.equal(ui.get('history-detail-title').scrollCalls, 1);
  assert.match(ui.get('history-detail-body').textContent, /overview-failed/);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});

test('HTTP, absent clipboard and denied clipboard expose a selected manual-copy input without posting', async () => {
  for (const capability of ['http', 'absent', 'denied', 'success']) {
    const copied = [], records = [historyRecord(), historyRecord({job_id: 'other-account-task', account_id: 'other-account'})];
    const options = {secure: capability !== 'http', navigator: capability === 'absent' ? {} : {clipboard: {writeText: async value => { copied.push(value); if (capability === 'denied') throw new Error('denied'); }}}};
    const ui = panel(url => url.includes('/task-history?') ? [200, historyPage(records)] : url.includes('/jobs?') ? [200, {...view('a', 30), job_id: new URL(url, origin).searchParams.get('job_id'), phase: 'completed', items: []}] : basic(url), options);
    await openHistory(ui); historyButtons(ui)[0].onclick(); await flush();
    assert.equal(ui.get('history-copy').disabled, false);
    await ui.get('history-copy').onclick();
    const input = ui.get('history-copy-value');
    if (capability === 'success') {
      assert.deepEqual(copied, [records[0].job_id]);
      assert.equal(ui.get('history-copy-fallback').hidden, true); assert.match(ui.get('notice').textContent, /已复制任务 ID/);
    } else {
      assert.equal(ui.get('history-copy-fallback').hidden, false); assert.equal(input.value, records[0].job_id);
      assert.equal(input.selectionStart, 0); assert.equal(input.selectionEnd, records[0].job_id.length); assert.equal(ui.document.activeElement, input);
      if (capability === 'http') assert.deepEqual(copied, []);
    }
    historyButtons(ui)[1].onclick(); await flush();
    assert.equal(input.value, ''); assert.equal(ui.get('history-copy-fallback').hidden, true);
    ui.get('history-detail-close').onclick(); assert.equal(input.value, ''); assert.equal(ui.get('history-copy').disabled, true);
    assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  }
});

test('a delayed clipboard rejection cannot reveal an ID belonging to the previous selection', async () => {
  let reject;
  const records = [historyRecord(), historyRecord({job_id: 'new-account-job'})];
  const ui = panel(url => url.includes('/task-history?') ? [200, historyPage(records)] : url.includes('/jobs?') ? [200, {...view('a', 30), job_id: new URL(url, origin).searchParams.get('job_id'), phase: 'completed', items: []}] : basic(url), {secure: true, navigator: {clipboard: {writeText: () => new Promise((resolve, failure) => { reject = failure; })}}});
  await openHistory(ui); historyButtons(ui)[0].onclick(); await flush();
  const copying = ui.get('history-copy').onclick(); historyButtons(ui)[1].onclick(); await flush(); reject(new Error('denied')); await copying;
  assert.equal(ui.get('history-copy-value').value, ''); assert.equal(ui.get('history-copy-fallback').hidden, true);
});

test('newer history metadata wins over earlier and late stale detail snapshots without losing audit text', async () => {
  for (const status of ['unknown', 'completed']) for (const delayed of [false, true]) {
    let revision = 98, release;
    const record = historyRecord({type: 'wake', job_id: 'revision-wake', status: 'running', phase: 'sending', model: 'old-model'});
    const response = {response_text: 'Saved audit response', bytes: 20, completed: true, truncated: false};
    const detail = {...view('a', 99), job_id: record.job_id, phase: 'verifying', model: 'stale-model', updated_at: '2099-01-01T00:00:00Z', response};
    const ui = panel(url => url.includes('/task-history?') ? [200, historyPage([revision === 98 ? record : historyRecord({...record, phase: status, status, model: 'authoritative-model', updated_at: '2020-01-01T00:00:00Z'})], view('a', revision))]
      : url.includes('/wake-jobs?job_id=') ? delayed ? new Promise(resolve => { release = () => resolve([200, detail]); }) : [200, detail] : basic(url));
    await openHistory(ui); historyButtons(ui)[0].onclick(); await flush();
    revision = 100; ui.get('history-source').onchange(); await flush();
    if (delayed) { release(); await flush(); }
    const body = ui.get('history-detail-body'), metadata = descendants(body).find(node => node.className === 'history-metadata');
    assert.match(metadata.textContent, /authoritative-model/); assert.doesNotMatch(metadata.textContent, /stale-model|verifying|2099/);
    assert.equal(metadata.children[metadata.children.findIndex(node => node.textContent === '当前阶段') + 1].textContent, status === 'unknown' ? '结果未知' : '已完成');
    assert.equal(ui.get('history-detail-safety').hidden, status !== 'unknown');
    assert.match(body.textContent, /Saved audit response/);
    assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  }
});

test('changing terminal safety metadata does not detach a focused retained response when error siblings change', async () => {
  for (const initial of ['unknown', 'completed']) {
    let phase = initial, revision = 98;
    const outcome = value => value === 'unknown' ? 'wake_outcome_unknown' : 'window_verified';
    const detail = {...view('a', 99), job_id: 'focus-safe-response', phase: initial, error_code: outcome(initial), response: {response_text: 'Retained audit text', bytes: 19, completed: false, truncated: false}};
    const ui = panel(url => url.includes('/task-history?') ? [200, historyPage([historyRecord({type: 'wake', job_id: detail.job_id, phase, status: phase, error_code: outcome(phase)})], view('a', revision))]
      : url.includes('/wake-jobs?job_id=') ? [200, detail] : basic(url));
    await openHistory(ui); historyButtons(ui)[0].onclick(); await flush();
    const response = descendants(ui.get('history-detail-body')).find(node => node.dataset.renderKey === 'wake-response');
    response.open = true; const summary = response.children[0]; summary.focus();
    phase = initial === 'unknown' ? 'completed' : 'unknown'; revision = 100;
    ui.get('history-refresh').onclick(); await flush();
    assert.equal(ui.document.documentElement.contains(response), true);
    assert.equal(response.open, true);
    assert.equal(ui.document.activeElement, summary);
    assert.equal(ui.get('history-detail-safety').hidden, phase !== 'unknown');
    assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  }
});

test('newer details remain authoritative when a lower-revision history list arrives later', async () => {
  for (const status of ['unknown', 'completed']) {
    let revision = 98;
    const record = historyRecord({type: 'wake', job_id: 'newer-detail', status: 'running', phase: 'sending'});
    const detail = {...view('a', 100), job_id: record.job_id, phase: status, model: 'detail-authority', updated_at: '2020-01-01T00:00:00Z'};
    const ui = panel(url => url.includes('/task-history?') ? [200, historyPage([revision === 98 ? record : historyRecord({...record, phase: status === 'unknown' ? 'completed' : 'unknown', status: status === 'unknown' ? 'completed' : 'unknown', model: 'stale-list', updated_at: '2099-01-01T00:00:00Z'})], view('a', revision))]
      : url.includes('/wake-jobs?job_id=') ? [200, detail] : basic(url));
    await openHistory(ui); historyButtons(ui)[0].onclick(); await flush(); revision = 99; ui.get('history-source').onchange(); await flush();
    const metadata = descendants(ui.get('history-detail-body')).find(node => node.className === 'history-metadata');
    assert.match(metadata.textContent, /detail-authority/); assert.doesNotMatch(metadata.textContent, /stale-list|2099/);
    assert.equal(ui.get('history-detail-safety').hidden, status !== 'unknown');
  }
});

test('query metadata preserves verified list start and finish times without stale detail phase rollback', async () => {
  const started = '2026-10-19T01:00:00Z', finished = '2026-10-19T01:00:01.500Z';
  for (const [status, detailRevision, detailPhase] of [['completed', 99, 'running'], ['queued', 99, 'running'], ['completed', 100, 'completed'], ['completed', 101, 'completed']]) {
    const record = historyRecord({status, started_at: started, finished_at: status === 'completed' ? finished : ''});
    const detail = {...view('a', detailRevision), job_id: record.job_id, phase: detailPhase, items: [{account_id: record.account_id, phase: detailPhase}]};
    const ui = panel(url => url.includes('/task-history?') ? [200, historyPage([record], view('a', 100))] : url.includes('/jobs?') ? [200, detail] : basic(url));
    await openHistory(ui); historyButtons(ui)[0].onclick(); await flush();
    const body = ui.get('history-detail-body');
    const heading = descendants(body).find(node => node.className === 'task-heading');
    assert.match(heading.textContent, status === 'completed' ? /查询完成/ : /等待查询/);
    if (status === 'completed') assert.match(body.textContent, /1\.5 秒/);
    else assert.equal(ui.get('history-list').children[0].children[5].textContent, '—');
  }
});

test('history finish-time validation accepts absent and empty legacy values without inventing elapsed time', () => {
  const {validateTaskHistoryPage, validateQueryJob, historyDuration} = require('../../../internal/v2/daemon/web/panel.js');
  for (const finished of [undefined, '', '2026-10-19T01:00:02Z']) {
    const record = historyRecord({finished_at: finished, started_at: '2026-10-19T01:00:00Z'});
    assert.doesNotThrow(() => validateTaskHistoryPage(historyPage([record])));
    assert.doesNotThrow(() => validateQueryJob({...view(), job_id: record.job_id, phase: 'completed', finished_at: finished, items: []}));
    assert.equal(historyDuration(record), finished ? '2 秒' : '—');
  }
});

test('active query rows show real waiting and querying counts and only persisted schedule hints', async () => {
  let queued = true;
  const future = new Date(Date.now() + 600000).toISOString();
  const waiting = historyRecord({job_id: 'batch-waiting', trigger: 'manual_batch', status: 'queued', account_id: '', scheduled_at: future}); waiting.total = 7; waiting.waiting = 7;
  const running = historyRecord({job_id: 'batch-running', trigger: 'manual_batch', status: 'running', account_id: '', scheduled_at: '2000-01-01T00:00:00Z'}); running.total = 5; running.waiting = 2; running.querying = 3;
  const unplanned = historyRecord({job_id: 'no-future', status: 'queued', account_id: '', scheduled_at: ''}); unplanned.total = 0; unplanned.waiting = 0;
  const finished = historyRecord({...waiting, status: 'completed', phase: 'completed'}); finished.total = 7; finished.completed = 7;
  const ui = panel(url => url.includes('/task-history?') ? [200, historyPage(queued ? [waiting, running, unplanned] : [finished])] : basic(url));
  await openHistory(ui);
  const rows = ui.get('history-list').children;
  assert.match(rows[0].children[0].textContent, /批量查询目标 7 个账号/);
  assert.match(rows[0].children[4].textContent, /执行中 0 · 排队中 7.*后计划查询/);
  assert.doesNotMatch(rows[0].children[4].textContent, /成功|失败/);
  assert.match(rows[1].children[4].textContent, /执行中 3 · 排队中 2.*已到计划时间，等待后台执行/);
  assert.doesNotMatch(rows[2].textContent, /目标 \d|后计划查询|重试/);
  queued = false; ui.get('history-refresh').onclick(); await flush();
  assert.equal(ui.get('history-list').children[0].children[4].textContent, '7 成功 / 0 失败');
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});

test('overview wake waits for the saved model, locks duplicate clicks and submits without a dialog', async () => {
  let release, posted;
  const ui = panel((url, options) => {
    if (url.endsWith('/model-settings')) return new Promise(resolve => { release = () => resolve([200, modelSettings(1, modelConfig({default_model: 'saved-model'}))]); });
    if (url.endsWith('/wake-jobs') && options.method === 'POST') { posted = options; return [202, {...view('a', 20), job_id: 'quick-wake-job', account_id: JSON.parse(options.body).account_id, phase: 'queued'}]; }
    return wakeResponse(url);
  });
  await ui.get('connect').onclick(); ui.get('wake-account').value = 'unrelated manual draft';
  const wake = () => accountWake(ui);
  const pending = wake().onclick(); await flush();
  assert.equal(wake().disabled, false); await wake().onclick(); assert.equal(posted, undefined);
  assert.equal(ui.get('quick-wake-dialog').open, undefined);
  release(); await pending;
  assert.ok(posted); assert.equal(posted.body, JSON.stringify({account_id: 'codex-01'})); assert.ok(posted.headers['Idempotency-Key']);
  assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
  assert.equal(ui.get('page-title').textContent, '账号池概览'); assert.equal(ui.get('wake-account').value, 'unrelated manual draft');
  assert.equal(ui.get('quick-wake-dialog').open, undefined);
});
test('different accounts submit concurrently while each pending or unknown account blocks only itself', async () => {
  let releaseModels, nextKey = 0;
  const releases = new Map(), tasks = new Map();
  const ui = panel((url, options) => {
    if (url.includes('/accounts?')) return [200, accountPage(20, ['a', 'b', 'c'].map(id => ({id, status: 'available'})))];
    if (url.endsWith('/model-settings')) return new Promise(resolve => { releaseModels = () => resolve([200, modelSettings(1, modelConfig({default_model: 'saved-model'}))]); });
    if (url.endsWith('/wake-jobs') && options.method === 'POST') {
      const account = JSON.parse(options.body).account_id;
      return new Promise(resolve => releases.set(account, () => { const task = {...view('a', 30), job_id: 'wake-' + account, account_id: account, phase: account === 'a' ? 'unknown' : 'verifying'}; tasks.set(task.job_id, task); resolve([202, task]); }));
    }
    if (url.includes('/wake-jobs?job_id=')) return [200, tasks.get(new URL(url, origin).searchParams.get('job_id'))];
    return wakeResponse(url);
  }, {crypto: {randomUUID: () => 'wake-key-' + ++nextKey}});
  await ui.get('connect').onclick();
  const first = accountWake(ui, 0).onclick(); await flush();
  const second = accountWake(ui, 1).onclick(); await flush();
  await accountWake(ui, 0).onclick();
  releaseModels(); await flush();
  assert.equal(ui.calls.filter(call => call.method === 'POST').length, 2);
  releases.get('a')(); await first;
  await accountWake(ui, 0).onclick();
  assert.equal(ui.calls.filter(call => call.method === 'POST').length, 2);
  releases.get('b')(); await second;
  await ui.tick(1500);
  const reads = ui.calls.filter(call => call.url.includes('/wake-jobs?job_id=')).map(call => new URL(call.url, origin).searchParams.get('job_id'));
  assert.ok(reads.includes('wake-a')); assert.ok(reads.includes('wake-b'));
  const third = accountWake(ui, 2).onclick(); await flush(); releaseModels(); await flush(); releases.get('c')(); await third;
  const writes = ui.calls.filter(call => call.method === 'POST');
  assert.deepEqual(writes.map(call => JSON.parse(call.body).account_id), ['a', 'b', 'c']);
  assert.equal(new Set(writes.map(call => call.headers['Idempotency-Key'])).size, 3);
});
test('manual account selection permits another account while the original acknowledgement remains unknown', async () => {
  let keys = 0;
  const ui = panel((url, options) => {
    if (url.endsWith('/wake-jobs') && options.method === 'POST') {
      const account = JSON.parse(options.body).account_id;
      if (account === 'codex-01') throw new Error('lost ack');
      return [202, {...view('a', 30), job_id: 'second-account', account_id: account, phase: 'checking'}];
    }
    return wakeResponse(url);
  }, {crypto: {randomUUID: () => 'manual-key-' + ++keys}});
  await openWake(ui); configureWakeRequest(ui); await submitWake(ui);
  configureWakeRequest(ui, 'codex-02'); await submitWake(ui);
  configureWakeRequest(ui, 'codex-01'); await submitWake(ui);
  assert.equal(ui.calls.filter(call => call.method === 'POST').length, 2);
  assert.equal(ui.get('wake-manual-submit').disabled, true);
  assert.equal(ui.get('wake-manual-verify').hidden, false);
});
test('immediate wake rejects missing models and failed model reads without opening a dialog', async () => {
  for (const response of [[200, modelSettings(1, modelConfig({default_model: ''}))], [503, {error: 'backend_unavailable'}]]) {
    const ui = panel(url => url.endsWith('/model-settings') ? response : wakeResponse(url));
    await ui.get('connect').onclick(); const wake = () => accountWake(ui);
    await wake().onclick(); assert.equal(wake().disabled, false); assert.match(ui.get('wake-manual-message').textContent, /已保存模型/);
    assert.equal(ui.get('quick-wake-dialog').open, undefined); assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  }
});
test('wake stays visible and clickable for every status and lets the backend check the current account', async () => {
  for (const status of ['available', 'disabled', 'unavailable', 'binding_unavailable']) {
    let posted;
    const ui = panel((url, options) => {
      if (url.includes('/accounts?')) return [200, accountPage(20, [{id: 'check-account', status}])];
      if (url.endsWith('/model-settings')) return [200, modelSettings(1, modelConfig({default_model: 'saved-model'}))];
      if (url.endsWith('/wake-jobs') && options.method === 'POST') { posted = options; return [422, {error: 'wake_account_disabled'}]; }
      return wakeResponse(url);
    });
    await ui.get('connect').onclick(); const wake = accountWake(ui);
    assert.equal(wake.disabled, false); assert.equal(wake.parentNode.className, 'account-buttons');
    assert.equal(statusSwitch(ui, 'check-account').parentNode.className, 'account-buttons');
    await wake.onclick(); assert.deepEqual(JSON.parse(posted.body), {account_id: 'check-account'});
    assert.equal(accountWake(ui).disabled, false);
  }
});
test('wake response records remain readable and expanded after polling without exposing HTML or resending', async () => {
  const response = {recorded_at: '2026-10-18T12:00:00Z', stage: 'read', http_status: 429, event: 'response.failed', status: 'failed', upstream_error_code: 'rate_limit_exceeded', error_message: '<img src=x onerror=alert(1)>', response_text: 'Partial safe reply', bytes: 100, completed: false, truncated: true};
  const job = {...view('a', 20), job_id: 'response-job', account_id: 'codex-01', phase: 'unknown', error_code: 'wake_outcome_unknown', response};
  const ui = panel(url => url.includes('/wake-jobs?') ? [200, {...view('a', 20), jobs: [job]}] : wakeResponse(url));
  await openWake(ui);
  const card = ui.get('wake-history').children[0], details = card.children.find(node => node.dataset.renderKey === 'wake-response');
  assert.ok(details); details.open = true;
  assert.match(details.textContent, /429/); assert.match(details.textContent, /rate_limit_exceeded/); assert.match(details.textContent, /Partial safe reply/);
  const text = details.children.find(node => node.textContent === response.error_message);
  assert.equal(text.children.length, 0);
  await ui.tick(5000);
  assert.equal(ui.get('wake-history').children[0].children.find(node => node.dataset.renderKey === 'wake-response'), details);
  assert.equal(details.open, true); assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('quick wake lost acknowledgement keeps buttons clickable and never submits a replacement', async () => {
  let writes = 0;
  const ui = panel((url, options) => {
    if (url.endsWith('/wake-jobs') && options.method === 'POST') { writes++; throw new Error('fixture disconnected'); }
    if (url.endsWith('/model-settings')) return [200, modelSettings(1, modelConfig({default_model: 'saved-model'}))];
    return wakeResponse(url);
  });
  await ui.get('connect').onclick();
  const wakeButton = () => accountWake(ui);
  await wakeButton().onclick();
  assert.equal(writes, 1); assert.equal(wakeButton().disabled, false);
  assert.match(ui.get('wake-manual-message').textContent, /尚未确认/);
  await wakeButton().onclick();
  assert.equal(ui.get('quick-wake-dialog').open, undefined);
  await ui.tick(5000); assert.equal(writes, 1); assert.equal(wakeButton().disabled, false);
});

test('task diagnostics classify safe error codes without echoing arbitrary upstream failures', () => {
  const {taskDiagnostic} = require('../../../internal/v2/daemon/web/panel.js');
  assert.match(taskDiagnostic('quota_upstream_rate_limited').stage, /429/);
  assert.match(taskDiagnostic('quota_upstream_forbidden').stage, /403/);
  assert.match(taskDiagnostic('quota_authentication_failed').advice, /凭据/);
  assert.match(taskDiagnostic('quota_transport_failed').advice, /DNS/);
  assert.match(taskDiagnostic('wake_outcome_unknown').advice, /不要重发/);
  assert.equal(taskDiagnostic('wake_outcome_unknown').code, 'wake_outcome_unknown');
  for (const code of ['token=private-secret', '__proto__', null]) {
    const diagnostic = taskDiagnostic(code);
    assert.equal(diagnostic.code, 'task_error_unknown');
    assert.equal(diagnostic.stage, '后台任务');
    assert.equal(JSON.stringify(diagnostic).includes('private-secret'), false);
  }
});
test('task history calendar shortcuts and query parameters preserve local-day boundaries and server filters', () => {
  const {historyTimeRange, historyQuery} = require('../../../internal/v2/daemon/web/panel.js');
  const current = new Date(2026, 0, 3, 15, 42, 18), now = current.getTime();
  for (const [range, start] of [['all', ''], ['today', new Date(2026, 0, 3).toISOString()], ['week', new Date(2025, 11, 28).toISOString()], ['month', new Date(2025, 11, 5).toISOString()]]) {
    assert.deepEqual(historyTimeRange(range, now), {from: start, to: range === 'all' ? '' : new Date(2026, 0, 4).toISOString(), today_from: new Date(2026, 0, 3).toISOString(), today_to: new Date(2026, 0, 4).toISOString()});
  }
  assert.equal(current.getHours(), 15);
  const request = new URL(historyQuery({search: '  account/a & b  ', type: 'wake', source: 'automatic', trigger: 'weekly_reset', status: 'unknown', date: 'today', page: 3, limit: 20}, now), origin);
  assert.equal(request.pathname, '/task-history');
  assert.deepEqual(Object.fromEntries(request.searchParams), {from: new Date(2026, 0, 3).toISOString(), to: new Date(2026, 0, 4).toISOString(), today_from: new Date(2026, 0, 3).toISOString(), today_to: new Date(2026, 0, 4).toISOString(),
    search: 'account/a & b', type: 'wake', source: 'automatic', trigger: 'weekly_reset', status: 'unknown', page: '3', limit: '20'});
  const cleared = new URL(historyQuery({}, now), origin);
  for (const name of ['from', 'to', 'search', 'type', 'source', 'trigger', 'status']) assert.equal(cleared.searchParams.has(name), false);
});
test('task history status groups include wake phases and never infer execution duration from updates', () => {
  const {historyStatus, historyDuration} = require('../../../internal/v2/daemon/web/panel.js');
  for (const status of ['running', 'checking', 'prepared', 'sending', 'verifying']) assert.equal(historyStatus({status}).label, '执行中');
  for (const status of ['queued', 'blocked']) assert.equal(historyStatus({status}).label, '排队中');
  assert.equal(historyStatus({status: 'unknown'}).label, '结果未知');
  assert.equal(historyStatus({phase: 'failed'}).label, '失败');
  assert.equal(historyStatus({status: 'unsupported'}).label, '状态未知');
  const record = historyRecord({started_at: '2026-10-19T01:01:00Z'});
  assert.equal(historyDuration(record), '—');
  assert.equal(historyDuration({...record, finished_at: '2026-10-19T01:00:00Z'}), '—');
  assert.equal(historyDuration({...record, started_at: '', finished_at: record.updated_at}), '—');
  assert.equal(historyDuration({...record, finished_at: '2026-10-19T01:01:01.500Z'}), '1.5 秒');
  assert.equal(historyDuration({...record, finished_at: record.updated_at}), '1 分 0 秒');
});
test('task history reads persisted automatic and manual query and wake records with server totals', async () => {
  const records = [historyRecord(), historyRecord({job_id: 'manual-query', source: 'manual', trigger: 'manual_single'}),
    historyRecord({job_id: 'automatic-wake', type: 'wake', trigger: 'weekly_reset', status: 'unknown', model: 'saved-model'}),
    historyRecord({job_id: 'manual-wake', type: 'wake', source: 'manual', trigger: 'manual', status: 'queued'})];
  const data = historyPage(records, {total: 47,
    summary: {today: 31, today_manual: 7, today_automatic: 24, running: 4, queued: 5, completed: 29, failed: 3, unknown: 3}});
  const ui = panel(url => url.includes('/task-history?') ? [200, data] : basic(url));
  await openHistory(ui);
  assert.equal(ui.get('page-title').textContent, '运行记录');
  assert.deepEqual(ui.get('history-list').children.map(row => row.dataset.renderKey), records.map(record => record.type + ':' + record.job_id));
  assert.equal(ui.get('history-list').children.length, records.length);
  assert.equal(ui.get('history-today').textContent, '31');
  assert.equal(ui.get('history-active').textContent, '9');
  assert.equal(ui.get('history-completed').textContent, '29');
  assert.equal(ui.get('history-attention').textContent, '6');
  assert.match(ui.get('history-page-info').textContent, /47/);
  assert.equal(ui.get('history-next').disabled, false);
  assert.equal(ui.get('history-previous').disabled, true);
  const request = new URL(ui.calls.find(call => call.url.includes('/task-history?') && new URL(call.url, origin).searchParams.has('page')).url, origin);
  assert.equal(request.pathname, '/v0/management/codex-window-refresh/v2/task-history');
  assert.equal(request.searchParams.get('page'), '1');
  assert.equal(request.searchParams.get('limit'), '10');
  assert.ok(request.searchParams.has('today_from')); assert.ok(request.searchParams.has('today_to'));
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('successful wake history outcomes show verified completion rather than an unknown error', async () => {
  const record = historyRecord({job_id: 'verified-wake', type: 'wake', status: 'completed', trigger: 'five_hour_reset', error_code: 'window_verified'});
  const ui = panel(url => url.includes('/task-history?') ? [200, historyPage([record])] : basic(url));
  await openHistory(ui);
  assert.match(ui.get('history-list').textContent, /窗口启动已核实/);
  assert.doesNotMatch(ui.get('history-list').textContent, /请求失败/);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('task history pagination uses requested server pages and page-size changes reset to page one', async () => {
  const ui = panel(url => {
    if (!url.includes('/task-history?')) return basic(url);
    const params = new URL(url, origin).searchParams, page = Number(params.get('page')), limit = Number(params.get('limit'));
    return [200, historyPage([historyRecord({job_id: 'page-' + page, account_id: 'page-' + page + '-account'})], {page, limit, total: 43})];
  });
  await openHistory(ui); ui.get('history-next').onclick(); await flush();
  assert.match(ui.get('history-list').textContent, /page-2-account/);
  assert.doesNotMatch(ui.get('history-list').textContent, /page-1-account/);
  assert.equal(ui.get('history-previous').disabled, false);
  ui.get('history-previous').onclick(); await flush();
  assert.match(ui.get('history-list').textContent, /page-1-account/);
  ui.get('history-next').onclick(); await flush();
  ui.get('history-page-size').value = '20'; ui.get('history-page-size').onchange(); await flush();
  assert.match(ui.get('history-list').textContent, /page-1-account/);
  const request = new URL(ui.calls.filter(call => call.url.includes('/task-history?')).at(-1).url, origin);
  assert.equal(request.searchParams.get('page'), '1'); assert.equal(request.searchParams.get('limit'), '20');
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('task history unavailable endpoint is explicit and never substitutes overview summaries', async () => {
  const ui = panel(url => {
    if (url.includes('/task-history?')) return [503, {error: 'task_history_unavailable'}];
    if (url.endsWith('/overview')) { const data = overview(); data.dashboard.recent_jobs = [{id: 'overview-only', phase: 'completed'}]; return [200, data]; }
    return basic(url);
  });
  await openHistory(ui);
  assert.match(ui.get('history-message').textContent, /失败|不可用|无法/);
  assert.doesNotMatch(ui.get('history-list').textContent, /overview-only/);
  assert.equal(ui.get('history-today').textContent, '—');
  assert.equal(ui.get('history-next').disabled, true);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('task history filters and tabs are sent to the server while status-independent totals stay intact', async () => {
  const data = historyPage([historyRecord({type: 'wake', status: 'unknown'})], {total: 1, status_counts: {all: 18, running: 2, queued: 3, completed: 10, failed: 1, unknown: 1, skipped: 1, cancelled: 0}});
  const ui = panel(url => url.includes('/task-history?') ? [200, data] : basic(url));
  await openHistory(ui);
  for (const [id, value] of [['history-kind', 'wake'], ['history-source', 'automatic'], ['history-trigger', 'weekly_reset'], ['history-date', 'week']]) {
    ui.get(id).value = value; ui.get(id).onchange(); await flush();
  }
  ui.get('history-search').value = ' durable account '; ui.get('history-search').oninput(); await ui.tick(250); await flush();
  const tab = ui.document.querySelectorAll('[data-history-status]').find(node => node.dataset.historyStatus === 'unknown');
  tab.onclick(); await flush();
  const params = new URL(ui.calls.filter(call => call.url.includes('/task-history?')).at(-1).url, origin).searchParams;
  for (const [name, value] of Object.entries({search: 'durable account', type: 'wake', source: 'automatic', trigger: 'weekly_reset', status: 'unknown', page: '1', limit: '10'})) assert.equal(params.get(name), value);
  assert.ok(params.has('from')); assert.ok(params.has('today_from')); assert.ok(params.has('today_to'));
  assert.equal(tab.getAttribute('aria-pressed'), 'true');
  assert.equal(ui.document.querySelectorAll('[data-history-count]').find(node => node.dataset.historyCount === 'all').textContent, '18');
  ui.get('history-reset').onclick(); await flush();
  const reset = new URL(ui.calls.filter(call => call.url.includes('/task-history?')).at(-1).url, origin).searchParams;
  for (const name of ['search', 'type', 'source', 'trigger', 'status', 'from', 'to']) assert.equal(reset.has(name), false);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('task history uses the actual clamped page returned by the backend', async () => {
  const ui = panel(url => url.includes('/task-history?') ? [200, historyPage([historyRecord()], {page: 1, limit: 10, total: 1})] : basic(url));
  await openHistory(ui);
  ui.get('history-next').onclick(); await flush();
  assert.equal(ui.get('history-next').disabled, true); assert.equal(ui.get('history-previous').disabled, true);
  ui.get('history-refresh').onclick(); await flush();
  assert.equal(new URL(ui.calls.filter(call => call.url.includes('/task-history?')).at(-1).url, origin).searchParams.get('page'), '1');
});
test('obsolete task history responses and failures cannot replace newer filters or their totals', async () => {
  for (const status of [200, 503]) {
    let release, hold = false;
    const ui = panel(url => {
      if (!url.includes('/task-history?')) return basic(url);
      if (hold) { hold = false; return new Promise(resolve => { release = () => resolve(status === 200 ? [200, historyPage([historyRecord({account_id: 'obsolete-account'})])] : [status, {error: 'task_history_unavailable'}]); }); }
      const source = new URL(url, origin).searchParams.get('source');
      return [200, historyPage([historyRecord({account_id: source === 'automatic' ? 'newest-account' : 'initial-account'})])];
    });
    await openHistory(ui); hold = true; ui.get('history-refresh').onclick(); await flush();
    ui.get('history-source').value = 'automatic'; ui.get('history-source').onchange(); await flush();
    assert.match(ui.get('history-list').textContent, /newest-account/);
    release(); await flush();
    assert.match(ui.get('history-list').textContent, /newest-account/); assert.doesNotMatch(ui.get('history-list').textContent, /obsolete-account/);
    assert.equal(ui.get('history-message').dataset.error, 'false');
  }
});
test('unknown wake task history keeps safe response text, focus and expansion while verifying only the original record', async () => {
  const response = {recorded_at: '2026-10-19T01:02:00Z', stage: 'read', http_status: 429, event: 'response.failed', status: 'failed', upstream_error_code: 'rate_limit_exceeded',
    error_message: '[已隐藏] <img src=x onerror=alert(1)>', response_text: 'Safe response [已隐藏]', bytes: 512, completed: false, truncated: true};
  const record = historyRecord({job_id: 'durable-unknown', type: 'wake', status: 'unknown', trigger: 'weekly_reset'});
  const job = {...view('a', 30), job_id: record.job_id, account_id: record.account_id, phase: 'unknown', reason: 'weekly_reset', error_code: 'wake_outcome_unknown', response};
  const ui = panel(url => url.includes('/task-history?') ? [200, historyPage([record])] : url.includes('/wake-jobs?job_id=') ? [200, job] : basic(url));
  await openHistory(ui); historyButtons(ui)[0].onclick(); await flush();
  const body = ui.get('history-detail-body'), details = descendants(body).find(node => node.dataset.renderKey === 'wake-response');
  assert.ok(details); details.open = true; const summary = details.children[0]; summary.focus();
  assert.match(body.textContent, /不要重发|禁止重复发送/); assert.match(body.textContent, /429/); assert.match(body.textContent, /rate_limit_exceeded/);
  const error = descendants(details).find(node => node.textContent === response.error_message);
  assert.ok(error); assert.equal(error.children.length, 0);
  await ui.get('history-verify').onclick();
  ui.get('history-refresh').onclick(); await flush();
  assert.equal(descendants(body).find(node => node.dataset.renderKey === 'wake-response'), details);
  assert.equal(details.open, true); assert.equal(ui.document.activeElement, summary);
  assert.ok(ui.calls.filter(call => call.url.includes('/wake-jobs?job_id=durable-unknown')).length >= 3);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('switching selected task ignores late details and does not reuse another task expansion', async () => {
  let release;
  const records = [historyRecord({job_id: 'slow-task'}), historyRecord({job_id: 'new-task'})];
  const ui = panel(url => url.includes('/task-history?') ? [200, historyPage(records)] : url.includes('/jobs?job_id=slow-task') ? new Promise(resolve => { release = () => resolve([200, {...view('a', 30), job_id: 'slow-task', phase: 'completed', items: [{account_id: 'obsolete-detail', phase: 'completed'}]}]); })
    : url.includes('/jobs?job_id=new-task') ? [200, {...view('a', 30), job_id: 'new-task', phase: 'completed', items: [{account_id: 'current-detail', phase: 'completed'}]}] : basic(url));
  await openHistory(ui); historyButtons(ui)[0].onclick(); await flush(); historyButtons(ui)[1].onclick(); await flush();
  assert.match(ui.get('history-detail-body').textContent, /current-detail/);
  release(); await flush();
  assert.match(ui.get('history-detail-body').textContent, /current-detail/); assert.doesNotMatch(ui.get('history-detail-body').textContent, /obsolete-detail/);
  ui.get('history-detail-close').onclick(); assert.doesNotMatch(ui.get('history-detail-body').textContent, /current-detail/);
  assert.equal(ui.get('history-verify').disabled, true);
});
test('task history backend restart clears retired details without clearing active filters', async () => {
  let instance = 'a';
  const identity = () => view(instance, instance === 'a' ? 30 : 1);
  const ui = panel(url => url.includes('/task-history?') ? [200, historyPage([historyRecord({job_id: instance + '-query', account_id: instance + '-account'})], identity())]
    : url.includes('/jobs?job_id=') ? [200, {...identity(), job_id: instance + '-query', phase: 'completed', items: [{account_id: instance + '-detail', phase: 'completed'}]}]
    : url.endsWith('/overview') ? [200, {...overview(), ...identity()}] : [200, {...accountPage(), ...identity()}]);
  await openHistory(ui);
  ui.get('history-source').value = 'automatic'; ui.get('history-source').onchange(); await flush();
  historyButtons(ui)[0].onclick(); await flush(); assert.match(ui.get('history-detail-body').textContent, /a-detail/);
  instance = 'b'; await ui.tick(5000); await flush();
  assert.equal(ui.get('history-source').value, 'automatic');
  assert.match(ui.get('history-list').textContent, /b-account/); assert.doesNotMatch(ui.get('history-list').textContent, /a-account/);
  assert.doesNotMatch(ui.get('history-detail-body').textContent, /a-detail/); assert.equal(ui.get('history-verify').disabled, true);
  assert.equal(new URL(ui.calls.filter(call => call.url.includes('/task-history?')).at(-1).url, origin).searchParams.get('source'), 'automatic');
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('malformed task history pages and query details fail closed without replacing readable records', async () => {
  const {validateTaskHistoryPage, validateQueryJob} = require('../../../internal/v2/daemon/web/panel.js');
  const valid = historyPage([historyRecord()]); assert.equal(validateTaskHistoryPage(valid), valid);
  assert.doesNotThrow(() => validateTaskHistoryPage(historyPage([historyRecord({phase: 'running', status: 'queued'})])));
  assert.doesNotThrow(() => validateTaskHistoryPage(historyPage([historyRecord({type: 'wake', phase: 'sending', status: 'running'})])));
  for (const type of ['query', 'wake']) {
    const unknown = historyRecord({type, phase: 'future-safe-phase', status: 'unknown'});
    assert.doesNotThrow(() => validateTaskHistoryPage(historyPage([unknown])));
    assert.throws(() => validateTaskHistoryPage(historyPage([{...unknown, status: 'completed'}])), {code: 'invalid_response'});
    assert.throws(() => validateTaskHistoryPage(historyPage([{...unknown, phase: 'unsafe\nphase'}])), {code: 'invalid_response'});
  }
  const malformed = [null, {...valid, records: {}}, {...valid, page: 0}, {...valid, limit: 101}, {...valid, total: -1}, {...valid, summary: {...valid.summary, today: '1'}},
    {...valid, status_counts: {...valid.status_counts, running: -1}}, {...valid, records: [valid.records[0], valid.records[0]], total: 2},
    {...valid, records: [{...valid.records[0], source: 'unexpected'}]}, {...valid, records: [{...valid.records[0], status: 'unknown'}]},
    {...valid, records: [{...valid.records[0], querying: 2}]}, {...valid, records: [{...valid.records[0], job_id: 'x'.repeat(257)}]}];
  for (const value of malformed) assert.throws(() => validateTaskHistoryPage(value), {code: 'invalid_response'});
  const job = {...view('a', 30), job_id: 'recorded-query', phase: 'completed', items: [{account_id: 'safe-account', phase: 'completed'}]};
  assert.equal(validateQueryJob(job, job.job_id), job);
  for (const value of [null, {...job, job_id: 'wrong-task'}, {...job, phase: 'unexpected'}, {...job, items: [{}]}, {...job, items: 'invalid'}]) assert.throws(() => validateQueryJob(value, job.job_id), {code: 'invalid_response'});
  let corrupt = false;
  const ui = panel(url => url.includes('/task-history?') ? [200, corrupt ? {...valid, records: null} : valid] : url.includes('/jobs?') ? [200, corrupt ? {...job, job_id: 'wrong-task'} : job] : basic(url));
  await openHistory(ui); historyButtons(ui)[0].onclick(); await flush(); corrupt = true;
  ui.get('history-refresh').onclick(); await flush();
  assert.match(ui.get('history-detail-body').textContent, /safe-account/); assert.equal(ui.get('history-message').dataset.error, 'true');
  assert.match(ui.get('history-detail-message').textContent, /失败/);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('failed task summaries open read-only error details for every failed account beyond the result preview', async () => {
  const job = {...view(), job_id: 'detail-job', phase: 'failed', created_at: '2026-10-18T00:00:00Z', updated_at: '2026-10-18T00:01:00Z',
    items: Array.from({length: 45}, (_, index) => ({account_id: 'detail-account-' + index, phase: index < 20 ? 'completed' : 'failed', error_code: index < 20 ? '' : 'quota_upstream_rate_limited'}))};
  const summary = {id: job.job_id, phase: 'failed', failed: 25, completed: 20, total: 45, created_at: job.created_at};
  const ui = panel(url => {
    if (url.endsWith('/overview')) { const data = overview(); data.dashboard.recent_jobs = [summary]; return [200, data]; }
    if (url.includes('/task-history?')) return [200, historyPage([historyRecord({job_id: job.job_id, status: 'failed'})])];
    return url.includes('/jobs?job_id=') ? [200, job] : basic(url);
  });
  await openHistory(ui);
  const button = historyButtons(ui)[0];
  assert.ok(button); button.onclick(); await flush();
  assert.equal(ui.get('page-title').textContent, '运行记录');
  let errors = descendants(ui.get('history-detail-body')).find(node => node.dataset.renderKey === 'errors');
  assert.match(errors.textContent, /detail-account-20/); assert.match(errors.textContent, /quota_upstream_rate_limited/);
  assert.match(errors.textContent, /detail-job/); assert.match(errors.textContent, /HTTP 429/);
  assert.equal(errors.textContent.includes('detail-account-44'), false);
  errors.open = true;
  const first = errors.children[1]; first.open = true;
  const more = errors.children.find(node => node.dataset.renderKey === 'more-errors'); more.onclick();
  errors = descendants(ui.get('history-detail-body')).find(node => node.dataset.renderKey === 'errors');
  assert.match(errors.textContent, /detail-account-44/);
  assert.equal(errors.children.some(node => node.dataset.renderKey === 'more-errors'), false);
  await ui.tick(5000);
  assert.equal(descendants(ui.get('history-detail-body')).find(node => node.dataset.renderKey === 'errors'), errors);
  assert.equal(errors.open, true); assert.equal(first.open, true);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('wake unknown outcomes expose durable error details without permitting another model send', async () => {
  const job = {...view('a', 20), job_id: 'unknown-detail', account_id: 'wake-detail-account', phase: 'unknown', error_code: 'wake_outcome_unknown'};
  const ui = panel(url => url.includes('/wake-jobs?limit=') ? [200, {...view('a', 20), jobs: [job]}] : wakeResponse(url));
  await openWake(ui);
  assert.match(ui.get('wake-history').textContent, /错误详情/);
  assert.match(ui.get('wake-history').textContent, /unknown-detail/);
  assert.match(ui.get('wake-history').textContent, /不要重发/);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('candidate generation failures keep inspectable details after closing their toast', async () => {
  const ui = panel((url, options) => url.endsWith('/prompt-generations') && options.method === 'POST'
    ? [202, {...view(), job_id: 'generation-detail', phase: 'failed', error_code: 'generation_request_rejected', account_id: 'codex-01'}]
    : modelResponse(url));
  await openModels(ui); configureCandidateRequest(ui); await submitCandidates(ui);
  assert.match(ui.get('generation-task-details').textContent, /错误详情/);
  assert.match(ui.get('generation-task-details').textContent, /generation_request_rejected/);
  assert.match(ui.get('generation-task-details').textContent, /generation-detail/);
  const count = ui.calls.filter(call => call.method === 'POST').length;
  ui.get('generation-message').parentNode.children[1].onclick();
  assert.match(ui.get('generation-task-details').textContent, /generation-detail/);
  assert.equal(ui.calls.filter(call => call.method === 'POST').length, count);
});

function toastPanel() {
  const ui = panel(basic);
  const {createToastCenter} = require('../../../internal/v2/daemon/web/panel.js');
  return {...ui, toasts: createToastCenter(ui.document, ui.clock)};
}
test('toasts reuse a channel, render plain text and expose accessible severity', () => {
  const ui = toastPanel(), region = ui.get('toast-region');
  ui.toasts.show('notice', '<img src=x onerror=alert(1)>', 'success');
  assert.equal(region.children.length, 1);
  assert.equal(ui.get('notice').textContent, '<img src=x onerror=alert(1)>');
  assert.equal(ui.get('notice').children.length, 0);
  assert.equal(ui.get('notice').getAttribute('role'), 'status');
  assert.equal(region.children[0].dataset.tone, 'success');
  ui.toasts.show('notice', '保存失败', 'error');
  assert.equal(region.children.length, 1);
  assert.equal(ui.get('notice').getAttribute('role'), 'alert');
  assert.equal(ui.get('notice').getAttribute('aria-atomic'), 'true');
  assert.equal(ui.timers.size, 0);
});
test('success toasts expire, while repeated polling never resets or reopens them', async () => {
  const ui = toastPanel();
  ui.toasts.show('notice', '已保存', 'success');
  const timer = [...ui.timers.keys()][0];
  ui.toasts.show('notice', '已保存', 'success');
  assert.deepEqual([...ui.timers.keys()], [timer]);
  await ui.tick(4500);
  assert.equal(ui.get('notice').hidden, true);
  ui.toasts.show('notice', '已保存', 'success');
  assert.equal(ui.get('notice').hidden, true);
  assert.equal(ui.timers.size, 0);
  ui.toasts.show('notice', '新结果', 'success');
  assert.equal(ui.get('notice').hidden, false);
});
test('error and unknown-outcome toasts remain until explicitly dismissed', () => {
  const ui = toastPanel();
  ui.toasts.show('error', '网络失败', 'error');
  ui.toasts.show('generation-message', '结果未知，禁止重发', 'warning');
  assert.equal(ui.timers.size, 0);
  const card = ui.get('generation-message').parentNode;
  assert.equal(card.children[1].getAttribute('aria-label'), '关闭提示');
  card.children[1].onclick();
  assert.equal(ui.get('generation-message').hidden, true);
  assert.equal(ui.get('error').hidden, false);
  ui.toasts.show('generation-message', '结果未知，禁止重发', 'warning');
  assert.equal(ui.get('generation-message').hidden, true);
});
test('hover and keyboard focus pause automatic toast dismissal without taking focus', async () => {
  const ui = toastPanel();
  ui.toasts.show('notice', '操作完成', 'success');
  const card = ui.get('notice').parentNode;
  card.listeners.get('mouseenter')(); assert.equal(ui.timers.size, 0);
  card.listeners.get('mouseleave')(); assert.equal(ui.timers.size, 1);
  card.listeners.get('focusin')(); assert.equal(ui.timers.size, 0);
  card.listeners.get('focusout')({relatedTarget: card.children[1]}); assert.equal(ui.timers.size, 0);
  card.listeners.get('focusout')({relatedTarget: ui.get('model-default')}); assert.equal(ui.timers.size, 1);
  await ui.tick(4500); assert.equal(card.hidden, true);
});
test('toast stack is bounded and does not evict a focused notification', () => {
  const ui = toastPanel();
  ui.toasts.show('first', 'first');
  const first = ui.get('first').parentNode;
  first.listeners.get('focusin')();
  for (const id of ['second', 'third', 'fourth', 'fifth']) ui.toasts.show(id, id);
  const visible = ui.get('toast-region').children.filter(card => !card.hidden);
  assert.equal(visible.length, 4);
  assert.equal(first.hidden, false); assert.equal(ui.get('second').hidden, true);
});
test('clearing notifications cancels timers and permits a later identical error', () => {
  const ui = toastPanel();
  ui.toasts.show('notice', '已读取'); ui.toasts.show('error', '网络失败', 'error');
  ui.toasts.clear();
  assert.equal(ui.timers.size, 0);
  assert.equal(ui.get('notice').hidden, true); assert.equal(ui.get('error').hidden, true);
  ui.toasts.show('error', '网络失败', 'error'); assert.equal(ui.get('error').hidden, false);
});
test('query feedback uses the global toast region and disconnect cleans its timers', async () => {
  const ui = panel((url, options) => url.endsWith('/jobs') && options.method === 'POST'
    ? [202, {...view(), job_id: 'toast-query', phase: 'queued'}]
    : url.includes('/jobs?') ? [200, {...view(), job_id: 'toast-query', phase: 'queued'}] : basic(url));
  await ui.get('connect').onclick();
  await ui.get('query').onclick();
  assert.equal(ui.get('notice').parentNode.parentNode, ui.get('toast-region'));
  assert.match(ui.get('notice').textContent, /批量查询/);
  assert.equal(ui.get('notice').parentNode.dataset.tone, 'success');
  ui.get('disconnect').onclick(); assert.equal(ui.timers.size, 0);
  assert.equal(ui.get('notice').hidden, true);
});

test('account rendering and refresh keep full placeholders out of the countdown timer', async () => {
  const observed = Date.now(), stamp = new Date(observed).toISOString();
  const quota = (short, week) => ({five_hour: {ResetAfterSeconds: short, ResetAt: new Date(observed + short * 1000).toISOString(), ConfirmedAt: stamp, Remaining: {Value: 100, Unit: 'percent'}}, weekly: {ResetAfterSeconds: week, ResetAt: new Date(observed + week * 1000).toISOString(), ConfirmedAt: stamp, Remaining: {Value: 100, Unit: 'percent'}}});
  let revision = 0;
  const snapshots = [quota(18000, 604800), quota(17999, 604800), quota(18000, 604799), quota(18000, 604800)];
  const ui = panel(url => url.endsWith('/overview') ? [200, overview(++revision)] : [200, accountPage(revision, [{id: 'countdown-account', status: 'available', quota: snapshots[Math.min(revision - 1, snapshots.length - 1)]}])]);
  const countdowns = node => (Object.hasOwn(node.dataset, 'resetAt') ? [node] : []).concat(node.children.flatMap(countdowns));
  await ui.get('connect').onclick();
  assert.equal(countdowns(ui.get('accounts')).length, 0);
  assert.equal(ui.get('accounts').textContent.includes('100%'), true);
  await ui.tick(5000);
  assert.equal(countdowns(ui.get('accounts')).length, 1);
  assert.match(countdowns(ui.get('accounts'))[0].textContent, /后重置/);
  await ui.tick(5000);
  assert.equal(countdowns(ui.get('accounts')).length, 1);
  assert.match(countdowns(ui.get('accounts'))[0].textContent, /后重置/);
  await ui.tick(5000);
  assert.equal(countdowns(ui.get('accounts')).length, 0);
  await ui.tick(5000);
  assert.equal(countdowns(ui.get('accounts')).length, 0);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});

test('host light, white and dark themes are restored without changing CPA storage or making requests', () => {
  for (const theme of ['light', 'white', 'dark']) {
    const storage = {'cli-proxy-theme': JSON.stringify({state: {theme}, version: 0})};
    const original = {...storage}, ui = panel(basic, {storage});
    assert.equal(ui.document.documentElement.getAttribute('data-theme'), theme);
    assert.deepEqual(storage, original);
    assert.equal(ui.calls.length, 0);
  }
});
test('automatic, missing, malformed and blocked host theme storage follow the system', () => {
  for (const systemDark of [false, true]) {
    for (const saved of [undefined, '{broken', JSON.stringify({state: {theme: 'auto'}}), JSON.stringify({state: {theme: 'invalid'}})]) {
      const ui = panel(basic, {systemDark, storage: {'cli-proxy-theme': saved}});
      assert.equal(ui.document.documentElement.getAttribute('data-theme'), systemDark ? 'dark' : 'white');
      assert.equal(ui.calls.length, 0);
    }
    const ui = panel(basic, {systemDark, storageReadBlocked: true});
    assert.equal(ui.document.documentElement.getAttribute('data-theme'), systemDark ? 'dark' : 'white');
  }
});
test('theme follows host storage, system changes and return to the page without writes or losing drafts', () => {
  const options = {storage: {'cli-proxy-theme': JSON.stringify({state: {theme: 'auto'}})}, systemDark: false};
  const ui = panel(basic, options), root = ui.document.documentElement;
  ui.get('settings-excluded').value = '01:00-02:00'; ui.get('settings-excluded').focus();
  options.systemDark = true; ui.mediaEvents.get('(prefers-color-scheme: dark)')();
  assert.equal(root.getAttribute('data-theme'), 'dark');
  options.storage['cli-proxy-theme'] = JSON.stringify({state: {theme: 'light'}});
  ui.events.get('storage')({key: 'unrelated'});
  assert.equal(root.getAttribute('data-theme'), 'dark');
  ui.events.get('storage')({key: 'cli-proxy-theme'});
  assert.equal(root.getAttribute('data-theme'), 'light');
  options.systemDark = false; ui.mediaEvents.get('(prefers-color-scheme: dark)')();
  assert.equal(root.getAttribute('data-theme'), 'light', 'Explicit CPA preference takes priority over system theme');
  delete options.storage['cli-proxy-theme']; ui.events.get('storage')({key: null});
  assert.equal(root.getAttribute('data-theme'), 'white');
  options.storage['cli-proxy-theme'] = 'dark'; ui.events.get('focus')();
  assert.equal(root.getAttribute('data-theme'), 'dark');
  options.storage['cli-proxy-theme'] = 'white'; ui.documentEvents.get('visibilitychange')();
  assert.equal(root.getAttribute('data-theme'), 'white');
  assert.equal(ui.document.activeElement, ui.get('settings-excluded'));
  assert.equal(ui.get('settings-excluded').value, '01:00-02:00');
  assert.deepEqual(options.storage, {'cli-proxy-theme': 'white'});
  assert.equal(ui.calls.length, 0);
});
test('horizontal navigation ignores the old collapsed preference and keeps accessible page names', () => {
  const storage = {'cwr-v2-sidebar:/v0/management/codex-window-refresh/v2': 'true'};
  const ui = panel(basic, {storage, storageBlocked: true});
  for (const item of ui.nav) {
    assert.ok(item.attributes.get('aria-label')); assert.ok(item.attributes.get('title'));
  }
  const query = ui.nav.find(node => node.dataset.page === 'query');
  query.listeners.get('click')();
  assert.equal(ui.get('page-title').textContent, '自动化');
  assert.equal(query.getAttribute('aria-current'), 'page');
  assert.equal(ui.panels.find(node => node.dataset.view === 'query').hidden, false);
  assert.deepEqual(storage, {'cwr-v2-sidebar:/v0/management/codex-window-refresh/v2': 'true'});
  assert.equal(ui.calls.length, 0);
});

test('opening without host credentials does not send requests or show sample data', () => {
  const ui = panel(basic);
  assert.equal(ui.calls.length, 0); assert.match(ui.get('accounts').textContent, /连接 CPA/);
  assert.equal(ui.get('query').disabled, true); assert.equal(ui.get('login-section').hidden, false);
  assert.equal(ui.get('accounts').textContent.includes('codex-01'), false);
});
test('connection shows global metrics, hides credentials and starts automatic refresh', async () => {
  const ui = panel(basic); await ui.get('connect').onclick();
  assert.equal(ui.get('key').value, ''); assert.equal(ui.get('login-section').hidden, true);
  assert.equal(ui.get('metric-total').textContent, '24'); assert.equal(ui.get('metric-capacity').textContent, '16 / 20');
  assert.equal(ui.get('five-hour-query').disabled, true); assert.equal(ui.get('auto-wake').checked, false);
  assert.ok([...ui.timers.values()].some(timer => timer.delay === 5000));
  assert.equal(ui.calls.every(call => call.redirect === 'error' && call.credentials === 'omit'), true);
});
test('account paging sends its revision and reloads the first page on conflict', async () => {
  let reads = 0;
  const ui = panel(url => {
    if (url.endsWith('/overview')) return [200, overview()];
    if (!url.includes('/accounts?')) return basic(url);
    if (url.includes('after=')) return [409, {error: 'view_changed'}];
    reads++;
    return [200, {...accountPage(reads, [{id: reads === 1 ? 'old-first' : 'new-first', status: 'available'}]), next_after: reads === 1 ? 'cursor-a' : ''}];
  });
  await ui.get('connect').onclick(); await ui.get('next').onclick();
  assert.ok(ui.calls.some(call => call.url.endsWith('/accounts?limit=6&after=cursor-a&revision=1')));
  assert.equal(reads, 2); assert.match(ui.get('accounts').textContent, /new-first/); assert.equal(ui.get('next').disabled, true);
});
test('refresh stops after CPA authentication expires without retrying authentication', async () => {
  let overviews = 0;
  const ui = panel(url => url.endsWith('/overview') ? (++overviews === 1 ? [200, overview()] : [401, {error: 'private-error'}]) : [200, accountPage()]);
  await ui.get('connect').onclick(); await ui.tick(5000);
  assert.match(ui.get('connection').textContent, /认证失效/); assert.equal(ui.get('query').disabled, true);
  assert.equal(ui.timers.size, 0); assert.equal(ui.get('error').textContent.includes('private-error'), false);
});
test('background quota changes reload the table after the overview revision advances', async () => {
  let overviews = 0, accounts = 0;
  const ui = panel(url => url.endsWith('/overview') ? [200, overview(++overviews)] : !url.includes('/accounts?') ? basic(url) : [200, accountPage(++accounts, [{id: accounts === 1 ? 'initial' : 'updated', status: 'available'}])]);
  await ui.get('connect').onclick(); await ui.tick(5000);
  assert.equal(accounts, 2); assert.match(ui.get('accounts').textContent, /updated/);
  assert.equal(ui.calls.filter(call => call.method === 'POST').length, 0);
});
test('account updates reuse rows and buttons while refreshing quota, labels and event handlers', async () => {
  let revision = 0;
  const ui = panel(url => url.endsWith('/overview') ? [200, overview(++revision)] : [200, accountPage(revision, [{id: 'stable-account', status: revision === 1 ? 'available' : 'disabled', pending_query: revision === 1 ? {phase: 'queued', trigger: 'manual_batch'} : undefined}])]);
  await ui.get('connect').onclick();
  const row = ui.get('accounts').children[0], action = row.children[6], button = accountQuery(ui);
  await ui.tick(5000);
  assert.equal(ui.get('accounts').children[0], row);
  assert.equal(accountQuery(ui), button);
  assert.match(row.textContent, /手动禁用/);
  assert.equal(action.children.length, 1, 'Finished queued annotation is removed while the action menu remains');
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('query history keeps expanded results and the same summary while task progress changes', async () => {
  let revision = 1;
  const summary = () => ({id: 'stable-history', phase: 'running', total: 1, completed: revision > 1 ? 1 : 0, failed: 0});
  const ui = panel(url => url.includes('/task-history?') ? [200, historyPage([historyRecord({job_id: 'stable-history', status: 'running'})], view('a', revision))]
    : url.includes('/jobs?job_id=') ? [200, {...view('a', revision), job_id: 'stable-history', phase: 'running', items: [{account_id: 'one', phase: 'running'}]}]
    : url.endsWith('/overview') ? [200, {...overview(revision), dashboard: {...overview().dashboard, recent_jobs: [summary()]}}] : [200, accountPage()]);
  await openHistory(ui);
  const button = historyButtons(ui)[0]; button.onclick(); await flush();
  const card = ui.get('history-list').children[0], details = descendants(ui.get('history-detail-body')).find(node => node.dataset.renderKey === 'results');
  const heading = details.children[0]; details.open = true; heading.focus();
  revision++; await ui.tick(1500);
  assert.equal(ui.get('history-list').children[0], card);
  assert.equal(descendants(ui.get('history-detail-body')).find(node => node.dataset.renderKey === 'results'), details);
  assert.equal(details.children[0], heading); assert.equal(details.open, true);
  assert.equal(ui.document.activeElement, heading);
});
test('background account reads do not disable pagination and obsolete errors cannot reset a newer page', async () => {
  let reads = 0, revision = 0, releaseBackground, releasePage;
  const response = () => [200, {...accountPage(revision), next_after: 'cursor'}];
  const ui = panel(url => {
    if (url.endsWith('/overview')) return [200, overview(++revision)];
    if (!url.includes('/accounts?')) return basic(url);
    reads++;
    if (reads === 2) return new Promise(resolve => { releaseBackground = () => resolve([409, {error: 'view_changed'}]); });
    if (reads === 3) return new Promise(resolve => { releasePage = () => resolve(response()); });
    return response();
  });
  await ui.get('connect').onclick();
  const polling = ui.tick(5000); await flush();
  assert.equal(ui.get('next').disabled, false);
  const paging = ui.get('next').onclick(); await flush();
  assert.equal(ui.get('next').disabled, true);
  releaseBackground(); await polling;
  assert.equal(ui.get('next').disabled, true);
  assert.equal(reads, 3, 'An obsolete background failure reset the new page');
  releasePage(); await paging;
  assert.equal(ui.get('next').disabled, false);
});
test('periodic status reads update disabled, exhausted and recovered badges without requesting quota', async () => {
  let revision = 0;
  const accounts = [{id: 'status-account', status: 'available'}, {id: 'status-account', status: 'disabled'},
    {id: 'status-account', status: 'available', display_status: 'quota_exhausted', quota: {five_hour: {Remaining: {Value: 0, Unit: 'percent'}}}},
    {id: 'status-account', status: 'available', display_status: 'available', quota: {five_hour: {Remaining: {Value: 100, Unit: 'percent'}}}}];
  const ui = panel(url => url.endsWith('/overview') ? [200, {...overview(++revision), inventory: {status: 'ready', refresh_interval_seconds: 30}, dashboard: {...overview().dashboard, normal: 18, quota_exhausted: 1, quota_restricted: 1}}] : [200, accountPage(revision, [accounts[Math.min(revision - 1, 3)]])]);
  await ui.get('connect').onclick(); assert.match(ui.get('accounts').textContent, /正常/);
  await ui.tick(5000); assert.match(ui.get('accounts').textContent, /手动禁用/);
  await ui.tick(5000); assert.match(ui.get('accounts').textContent, /额度耗尽/);
  await ui.tick(5000); assert.match(ui.get('accounts').textContent, /正常/);
  assert.match(ui.get('inventory').textContent, /30 秒/);
  assert.match(ui.get('metric-total-detail').textContent, /18 正常.*1 额度耗尽.*1 额度受限/);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('a failed account read is retried even when the overview revision stops changing', async () => {
  let overviews = 0, accountReads = 0;
  const ui = panel(url => {
    if (url.endsWith('/overview')) return [200, overview(++overviews === 1 ? 1 : 2)];
    if (!url.includes('/accounts?')) return basic(url);
    accountReads++;
    if (accountReads === 2) return [503, {error: 'storage_unavailable'}];
    return [200, accountPage(accountReads === 1 ? 1 : 2, [{id: accountReads === 1 ? 'original' : 'recovered', status: 'available'}])];
  });
  await ui.get('connect').onclick(); await ui.tick(5000);
  assert.match(ui.get('accounts').textContent, /original/); assert.equal(ui.get('error').hidden, false);
  await ui.tick(5000);
  assert.equal(accountReads, 3); assert.match(ui.get('accounts').textContent, /recovered/); assert.equal(ui.get('error').hidden, true);
});
test('automatic refresh preserves the current cursor and uses filtered totals', async () => {
  let revision = 1;
  const ui = panel(url => {
    if (url.endsWith('/overview')) return [200, overview(revision)];
    if (url.includes('after=')) return [200, {...accountPage(revision, [{id: 'codex-07', status: 'available'}]), offset: 6, total: 24, filter_total: 8}];
    return [200, {...accountPage(revision), next_after: 'codex-06', total: 24, filter_total: 8}];
  });
  await ui.get('connect').onclick(); await ui.get('next').onclick(); revision = 2; await ui.tick(5000);
  assert.ok(ui.calls.some(call => call.url.endsWith('&after=codex-06&revision=2')));
  assert.equal(ui.get('accounts-page-info').textContent, '显示 7–7，共 8 个账号');
  assert.match(ui.get('accounts').textContent, /codex-07/);
});
test('inventory failure is never described as a successful synchronization', async () => {
  const failed = overview(); failed.inventory = {status: 'unavailable', error_code: 'inventory_sync_failed'};
  failed.dashboard.recent_events = [{kind: 'inventory', phase: 'unavailable'}];
  const ui = panel(url => url.endsWith('/overview') ? [200, failed] : [200, accountPage()]);
  await ui.get('connect').onclick();
  assert.match(ui.get('recent-events').textContent, /同步失败/);
  assert.equal(ui.get('recent-events').textContent.includes('同步完成'), false);
});
test('manual single query is immediate, carries no model inputs and retries the same key', async () => {
  let writes = 0;
  const ui = panel((url, settings) => {
    if (url.endsWith('/overview')) return [200, overview()];
    if (settings.method === 'POST') {
      writes++; if (writes === 1) throw new Error('fixture network failure');
      return [202, {job_id: 'query-one', instance_id: 'a'}];
    }
    if (url.includes('/jobs?')) return [200, {...view(), job_id: 'query-one', account_id: 'codex-01', phase: 'completed', items: [{phase: 'completed'}]}];
    return [200, accountPage()];
  });
  await ui.get('connect').onclick();
  const row = ui.get('accounts').children[0], button = accountQuery(ui);
  await button.onclick();
  const requests = ui.calls.filter(call => call.method === 'POST');
  assert.equal(requests.length, 2); assert.equal(requests[0].body, requests[1].body);
  assert.equal(requests[0].headers['Idempotency-Key'], requests[1].headers['Idempotency-Key']);
  assert.deepEqual(JSON.parse(requests[0].body), {kind: 'quota_query', account_id: 'codex-01'});
  assert.match(ui.get('notice').textContent, /立即处理/);
});
test('bulk action uses the durable query endpoint and never emits a model request', async () => {
  const ui = panel((url, settings) => settings.method === 'POST' ? [202, {job_id: 'bulk', instance_id: 'a'}] : url.includes('/jobs?') ? [200, {...view(), job_id: 'bulk', phase: 'running', items: []}] : basic(url));
  await ui.get('connect').onclick(); await ui.get('query').onclick();
  const requests = ui.calls.filter(call => call.method === 'POST');
  assert.equal(requests.length, 1); assert.deepEqual(JSON.parse(requests[0].body), {kind: 'quota_query', account_id: ''});
  assert.match(ui.get('notice').textContent, /关闭页面不会取消/);
  assert.ok([...ui.timers.values()].some(timer => timer.delay === 1500));
});
test('query authentication failure is not automatically retried', async () => {
  const ui = panel((url, settings) => settings.method === 'POST' ? [401, {error: 'unauthorized'}] : basic(url));
  await ui.get('connect').onclick(); await ui.get('query').onclick();
  assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
  assert.equal(ui.get('query').disabled, true); assert.equal(ui.timers.size, 0);
});
test('a missing cryptographic source cannot leave querying permanently disabled', async () => {
  const ui = panel(basic, {crypto: {}}); await ui.get('connect').onclick(); await ui.get('query').onclick();
  assert.equal(ui.get('query').disabled, false);
  assert.match(ui.get('error').textContent, /安全的任务标识/);
  assert.equal(ui.calls.filter(call => call.method === 'POST').length, 0);
});
test('unconfirmed jobs retain the same intent across a later click and reconnect', async () => {
  let writes = 0, identifiers = 0;
  const ui = panel((url, settings) => {
    if (settings.method === 'POST') {
      if (++writes <= 2) throw new Error('lost acceptance response');
      return [202, {job_id: 'accepted-before-loss', instance_id: 'a'}];
    }
    if (url.includes('/jobs?')) return [200, {...view(), job_id: 'accepted-before-loss', phase: 'completed', items: []}];
    return basic(url);
  }, {crypto: {randomUUID: () => 'fixture-key-' + ++identifiers}});
  await ui.get('connect').onclick(); await ui.get('query').onclick();
  assert.match(ui.get('error').textContent, /尚未确认/); assert.equal(ui.get('query').textContent, '核实批量查询');
  ui.get('disconnect').onclick(); ui.get('key').value = 'fixture-key'; await ui.get('connect').onclick();
  await ui.get('query').onclick();
  const requests = ui.calls.filter(call => call.method === 'POST');
  assert.equal(requests.length, 3); assert.equal(identifiers, 1);
  assert.equal(new Set(requests.map(request => request.headers['Idempotency-Key'])).size, 1);
});
test('sync queues only CPA inventory refresh, with no account/model payload', async () => {
  const ui = panel((url, settings) => settings.method === 'POST' ? [202, {status: 'queued'}] : basic(url));
  await ui.get('connect').onclick(); await ui.get('sync').onclick();
  const request = ui.calls.find(call => call.method === 'POST');
  assert.ok(request.url.endsWith('/sync')); assert.equal(request.body, undefined);
  assert.match(ui.get('notice').textContent, /不查询上游额度/);
});
test('paging waits for the sync account read and then advances with the same cursor', async () => {
  let revision = 1, finishAccountRead;
  const ui = panel((url, settings) => {
    if (settings.method === 'POST') { revision = 2; return [202, {status: 'queued'}]; }
    if (url.endsWith('/overview')) return [200, {...overview(revision), accounts_revision: 1}];
    if (!url.includes('/accounts?')) return basic(url);
    if (url.includes('after=')) return [200, {...accountPage(1, [{id: 'codex-07', status: 'available'}]), ...view('a', revision), total: 24}];
    const response = [200, {...accountPage(1), ...view('a', revision), next_after: 'codex-06', total: 24}];
    return revision === 2 ? new Promise(resolve => { finishAccountRead = () => resolve(response); }) : response;
  });
  await ui.get('connect').onclick();
  const sync = ui.get('sync').onclick();
  await flush();
  assert.equal(typeof finishAccountRead, 'function');
  assert.equal(ui.get('sync').disabled, true);
  assert.equal(ui.get('next').disabled, true);
  const reads = ui.calls.length;
  await ui.get('next').onclick();
  assert.equal(ui.calls.length, reads, 'An in-flight account read must prevent paging');
  assert.match(ui.get('accounts').textContent, /codex-01/);
  finishAccountRead(); await sync;
  assert.equal(ui.get('sync').disabled, false);
  assert.equal(ui.get('next').disabled, false);
  await ui.get('next').onclick();
  assert.ok(ui.calls.some(call => call.url.endsWith('/accounts?limit=6&after=codex-06&revision=1')));
  assert.match(ui.get('accounts').textContent, /codex-07/);
});
test('search and filter apply to the backend account pool, not only the current page', async () => {
  const ui = panel(basic); await ui.get('connect').onclick();
  ui.get('accounts-search').value = 'another & account'; ui.get('accounts-filter').value = 'disabled';
  ui.get('accounts-search').listeners.get('input')(); await ui.tick(200);
  assert.ok(ui.calls.some(call => call.url.endsWith('/accounts?limit=6&search=another%20%26%20account&status=disabled')));
});
test('same-origin saved authentication connects automatically on opening', async () => {
  const ui = panel(basic, {storage: {'cli-proxy-auth': JSON.stringify({state: {managementKey: 'fixture-auto-key', apiBase: origin}})}});
  for (let turn = 0; turn < 10; turn++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(ui.get('login-section').hidden, true);
  assert.equal(ui.calls[0].headers.Authorization, 'Bearer fixture-auto-key');
  assert.ok([...ui.timers.values()].some(timer => timer.delay === 5000));
});
test('remembered manual login survives reopening and page exit without copying or changing CPA authentication', async () => {
  const storage = {}, ui = panel(basic, {storage});
  const secret = '管理-key-remembered';
  ui.get('key').value = secret; ui.get('auto-login').checked = true;
  await ui.get('connect').onclick();
  const name = 'cwr-v2-auth:' + origin, encoded = storage[name];
  assert.match(encoded, /^enc::v1::/); assert.equal(encoded.includes(secret), false);
  assert.equal(ui.get('key').value, ''); assert.equal(ui.get('login-section').hidden, true);
  assert.deepEqual(Object.keys(storage), [name]);
  assert.equal(readLogin(ui.clock, apiBase(location)).key, secret);
  ui.events.get('pagehide')({persisted: false}); assert.equal(storage[name], encoded);
  const reopened = panel(basic, {storage}); await flush();
  assert.equal(reopened.get('login-section').hidden, true); assert.equal(reopened.get('auto-login').checked, true);
  assert.equal(reopened.calls.every(call => call.headers.Authorization === 'Bearer ' + secret), true);
  assert.equal(storage[name], encoded); assert.equal(mutations(reopened).length, 0);
});
test('unchecked login remains memory-only and explicit preferences suppress host auto-login on reload', async () => {
  const storage = {}, ui = panel(basic, {storage});
  assert.equal(ui.get('auto-login').checked, false);
  await ui.get('connect').onclick();
  assert.equal(JSON.stringify(storage).includes('fixture-key'), false);
  const host = JSON.stringify({state: {managementKey: 'host-key', apiBase: origin}});
  storage['cli-proxy-auth'] = host;
  const reopened = panel(basic, {storage}); await flush();
  assert.equal(reopened.calls.length, 0); assert.equal(reopened.get('login-section').hidden, false);
  assert.equal(storage['cli-proxy-auth'], host);
});
test('saved plugin login is restricted to its origin and proxy prefix, including copied credentials', async () => {
  const storage = {}, ui = panel(basic, {storage});
  ui.get('auto-login').checked = true; await ui.get('connect').onclick();
  for (const address of [{...location, pathname: '/other' + location.pathname}, {...location, origin: 'https://other.example', host: 'other.example'}]) {
    const target = address.origin + (address.pathname.startsWith('/other/') ? '/other' : '');
    storage['cwr-v2-auth:' + target] = storage['cwr-v2-auth:' + origin];
    const other = panel(basic, {storage, location: address}); await flush();
    assert.equal(other.calls.length, 0); assert.equal(other.get('login-section').hidden, false);
  }
});
test('manual remembered login takes precedence over outdated host credentials and does not modify them', async () => {
  const storage = {'cli-proxy-auth': JSON.stringify({state: {managementKey: 'outdated-host-key', apiBase: origin}})};
  const host = storage['cli-proxy-auth'], ui = panel(basic, {storage}); await flush();
  assert.equal(storage['cwr-v2-auth:' + origin], undefined, 'Host auto-login must remain read-only');
  ui.get('disconnect').onclick(); ui.get('key').value = 'updated-manual-key'; ui.get('auto-login').checked = true;
  await ui.get('connect').onclick();
  const reopened = panel(basic, {storage}); await flush();
  assert.equal(reopened.calls[0].headers.Authorization, 'Bearer updated-manual-key');
  assert.equal(storage['cli-proxy-auth'], host);
});
test('disconnect and authentication rejection erase remembered credentials and suppress host fallback after reload', async () => {
  for (const status of [0, 401, 403]) {
    let reject = false;
    const storage = {}, ui = panel(url => status && reject ? [status, {error: 'unauthorized'}] : basic(url), {storage});
    ui.get('auto-login').checked = true; await ui.get('connect').onclick();
    storage['cli-proxy-auth'] = JSON.stringify({state: {managementKey: 'fixture-key', apiBase: origin}});
    const host = storage['cli-proxy-auth'];
    reject = true;
    if (status) await ui.tick(5000); else ui.get('disconnect').onclick();
    assert.equal(ui.get('auto-login').checked, false);
    assert.equal(JSON.stringify(storage['cwr-v2-auth:' + origin]).includes('fixture-key'), false);
    assert.equal(readLogin(ui.clock, apiBase(location)).key, '');
    const reopened = panel(basic, {storage}); await flush();
    assert.equal(reopened.calls.length, 0); assert.equal(reopened.get('login-section').hidden, false);
    assert.equal(storage['cli-proxy-auth'], host); assert.equal(refreshTimers(ui).length, 0);
  }
});
test('initial remembered authentication rejection is cleared without retrying after reopening', async () => {
  const storage = {}, first = panel(basic, {storage});
  first.get('auto-login').checked = true; await first.get('connect').onclick();
  const rejected = panel(() => [401, {error: 'unauthorized'}], {storage}); await flush();
  assert.equal(rejected.calls.length, 1); assert.equal(refreshTimers(rejected).length, 0);
  assert.equal(readLogin(rejected.clock, apiBase(location)).key, '');
  const reopened = panel(basic, {storage}); await flush(); assert.equal(reopened.calls.length, 0);
});
test('remembering waits for authentication success and preserves the choice through a transient retry', async () => {
  let fail = true;
  const ui = panel(url => url.endsWith('/overview') && fail ? [503, {error: 'backend_unavailable'}] : basic(url));
  ui.get('auto-login').checked = true; await ui.get('connect').onclick();
  assert.equal(ui.storage['cwr-v2-auth:' + origin], undefined);
  fail = false; await ui.tick(5000); await flush();
  assert.equal(readLogin(ui.clock, apiBase(location)).key, 'fixture-key');
  assert.equal(ui.get('login-section').hidden, true); assert.equal(mutations(ui).length, 0);
});
test('late successful connection cannot remember credentials after explicit disconnect', async () => {
  let release;
  const ui = panel(url => url.endsWith('/overview') ? new Promise(resolve => { release = () => resolve([200, overview()]); }) : basic(url));
  ui.get('auto-login').checked = true;
  const pending = ui.get('connect').onclick(); await flush();
  assert.equal(ui.storage['cwr-v2-auth:' + origin], undefined); assert.equal(ui.get('auto-login').disabled, true);
  ui.get('disconnect').onclick(); release(); await pending;
  assert.equal(readLogin(ui.clock, apiBase(location)).key, '');
  const reopened = panel(basic, {storage: ui.storage}); await flush(); assert.equal(reopened.calls.length, 0);
});
test('blocked or malformed login storage falls back to a usable manual connection without leaking the key', async () => {
  for (const options of [{storageBlocked: true}, {storageReadBlocked: true, storageBlocked: true}, {storage: {['cwr-v2-auth:' + origin]: 'enc::v1::damaged'}}]) {
    const ui = panel(basic, options); assert.equal(ui.calls.length, 0);
    ui.get('auto-login').checked = true; await ui.get('connect').onclick();
    assert.equal(ui.get('login-section').hidden, true); assert.equal(ui.get('key').value, '');
    if (options.storageBlocked) assert.match(ui.get('notice').textContent, /无法保存登录偏好/);
    assert.equal(JSON.stringify(ui.storage).includes('fixture-key'), false);
  }
  const ui = panel(basic); ui.get('auto-login').checked = true;
  ui.clock.btoa = undefined; await ui.get('connect').onclick();
  assert.equal(ui.storage['cwr-v2-auth:' + origin], undefined);
  assert.match(ui.get('notice').textContent, /无法保存登录偏好/);
});
test('disconnect clears timers and disables stale per-account actions', async () => {
  const ui = panel(basic); await ui.get('connect').onclick(); ui.get('disconnect').onclick();
  assert.equal(ui.timers.size, 0); assert.equal(ui.get('query').disabled, true);
  const rowButton = accountQuery(ui);
  assert.equal(rowButton.disabled, true); const reads = ui.calls.length; await rowButton.onclick(); assert.equal(ui.calls.length, reads);
});
test('navigation moves the same table without losing current account data', async () => {
  const ui = panel(basic); await ui.get('connect').onclick();
  const accountNav = ui.nav.find(node => node.dataset.page === 'accounts'); accountNav.listeners.get('click')();
  assert.equal(ui.get('account-card').parentNode, ui.get('accounts-page-slot'));
  assert.equal(ui.get('page-title').textContent, '账号管理');
  assert.equal(ui.panels.find(node => node.dataset.view === 'overview').hidden, true);
  assert.equal(ui.panels.find(node => node.dataset.view === 'accounts').hidden, false);
});
test('account IDs and server failures remain plain text, never injected HTML', async () => {
  const malicious = '<img src=x onerror=alert(1)>';
  const ui = panel(url => url.endsWith('/overview') ? [200, overview()] : [200, accountPage(1, [{id: malicious, status: 'available'}])]);
  await ui.get('connect').onclick();
  assert.match(ui.get('accounts').textContent, /<img src=x/);
  assert.equal(script.includes('innerHTML'), false);
  assert.equal(script.includes('observed_recent_users'), false);
});

const queryConfig = () => ({timezone: 'Asia/Shanghai', automatic: false, interval_seconds: 300, on_five_hour_expiry: false,
  on_weekly_expiry: false, random_delay: {min_seconds: 5, max_seconds: 60}, excluded_hours: []});
const querySettings = (revision = 1, config = queryConfig(), viewRevision = revision) => ({...view('a', viewRevision), revision, config});
function configuredOverview(settings = querySettings(), revision = settings.view_revision) {
  return {...overview(revision), capabilities: {quota_query: true, query_settings: true, automatic_quota_query: true, randomized_quota_query: true, model_execution: false},
    query_settings: {revision: settings.revision, config: settings.config}};
}
function edit(ui, id, value) {
  const node = ui.get(id);
  if (typeof value === 'boolean') node.checked = value; else node.value = value;
  node.listeners.get('input')();
}
const submitSettings = ui => ui.get('query-settings-form').onsubmit({preventDefault() {}});
const flush = async () => { for (let turn = 0; turn < 8; turn++) await new Promise(resolve => setImmediate(resolve)); };

test('query validation rejects invalid numbers, timezones, spans and overlapping hours', () => {
  const draft = configDraft(queryConfig());
  assert.deepEqual(validateQueryDraft(draft).errors, {});
  for (const interval of ['', '29', '3601', '30.5', '3e2']) assert.ok(validateQueryDraft({...draft, interval}).errors.interval);
  for (const delayMin of ['-1', '86401', 'NaN']) assert.ok(validateQueryDraft({...draft, delayMin}).errors.delayMin);
  assert.ok(validateQueryDraft({...draft, delayMin: '30', delayMax: '29'}).errors.delayMax);
  assert.ok(validateQueryDraft({...draft, delayMax: '86401'}).errors.delayMax);
  for (const timezone of ['', 'Local', 'Mars/Colony', '+08:00']) assert.ok(validateQueryDraft({...draft, timezone}).errors.timezone);
  for (const excluded of ['24:00-08:00', '00:00-24:01', '8:00-09:00', '08:00-08:00', '00:00-01:00,', '23:00-02:00, 01:00-03:00']) assert.ok(validateQueryDraft({...draft, excluded}).errors.excluded, excluded);
  const valid = validateQueryDraft({...draft, interval: '30', delayMin: '0', delayMax: '86400', timezone: 'UTC', excluded: '23:00-02:00, 12:00-13:00, 22:00-23:00'});
  assert.deepEqual(valid.errors, {}); assert.equal(valid.config.excluded_hours.length, 3);
  assert.deepEqual(validateQueryDraft({...draft, excluded: '00:00-24:00'}).errors, {});
});
test('overview settings populate editor without extra reads or writes and model controls stay disabled', async () => {
  const ui = panel(url => url.endsWith('/overview') ? [200, configuredOverview()] : [200, accountPage()]);
  await ui.get('connect').onclick();
  ui.nav.find(node => node.dataset.page === 'query').listeners.get('click')(); await flush();
  assert.equal(ui.get('settings-interval').value, '300'); assert.equal(ui.get('settings-fields').disabled, false);
  assert.equal(ui.get('settings-save').disabled, true); assert.equal(ui.get('five-hour-query').disabled, false);
  assert.equal(ui.get('auto-wake').disabled, true); assert.equal(ui.get('auto-wake').checked, false);
  assert.match(ui.get('account-query-note').textContent, /按账号随机延迟/);
  assert.equal(ui.calls.some(call => call.url.endsWith('/settings') || call.method === 'POST'), false);
});
test('home switches save only their selected rule immediately without leaving overview', async () => {
  for (const [id, field, editor] of [['five-hour-query', 'on_five_hour_expiry', 'settings-five-hour'], ['weekly-query', 'on_weekly_expiry', 'settings-weekly']]) {
    let settings = querySettings();
    const ui = panel((url, options) => {
      if (url.endsWith('/settings') && options.method === 'POST') {
        const request = JSON.parse(options.body);
        assert.deepEqual(Object.keys(request).sort(), ['config', 'revision']);
        assert.equal(request.revision, settings.revision);
        settings = querySettings(settings.revision + 1, request.config); return [200, settings];
      }
      return url.endsWith('/overview') ? [200, configuredOverview(settings)] : [200, accountPage(settings.view_revision)];
    });
    await ui.get('connect').onclick();
    for (const checked of [true, false]) {
      ui.get(id).checked = checked; await ui.get(id).onchange();
      assert.equal(ui.get('page-title').textContent, '账号池概览');
      assert.equal(ui.get(id).checked, checked); assert.equal(ui.get(editor).checked, checked);
      assert.equal(ui.get(id).disabled, false); assert.equal(ui.get('settings-save').disabled, true);
      assert.deepEqual(settings.config, {...queryConfig(), [field]: checked});
      assert.match(ui.get('rules-message').textContent, /已.*并保存/);
      assert.equal(ui.get('auto-wake').disabled, true);
    }
    assert.equal(ui.calls.filter(call => call.method === 'POST').length, 2);
    await ui.get(id).onchange(); await ui.tick(5000);
    assert.equal(ui.calls.filter(call => call.method === 'POST').length, 2);
  }
});
test('home save preserves dirty editor fields but never sends them to the backend', async () => {
  let settings = querySettings();
  const ui = panel((url, options) => {
    if (url.endsWith('/settings') && options.method === 'POST') {
      settings = querySettings(settings.revision + 1, JSON.parse(options.body).config); return [200, settings];
    }
    return url.endsWith('/overview') ? [200, configuredOverview(settings)] : [200, accountPage(settings.view_revision)];
  });
  await ui.get('connect').onclick(); edit(ui, 'settings-interval', '20'); edit(ui, 'settings-delay-min', '17'); edit(ui, 'settings-weekly', true);
  ui.get('five-hour-query').checked = true; await ui.get('five-hour-query').onchange();
  assert.deepEqual(settings.config, {...queryConfig(), on_five_hour_expiry: true});
  assert.equal(ui.get('settings-interval').value, '20'); assert.equal(ui.get('settings-delay-min').value, '17');
  assert.equal(ui.get('settings-weekly').checked, true); assert.equal(ui.get('settings-five-hour').checked, true);
  assert.equal(ui.get('settings-conflict').hidden, true); assert.equal(ui.get('settings-save').disabled, true);
  assert.match(ui.get('settings-message').textContent, /仍为草稿/);
  edit(ui, 'settings-interval', '90'); await submitSettings(ui);
  const request = JSON.parse(ui.calls.filter(call => call.method === 'POST')[1].body);
  assert.equal(request.revision, 2); assert.equal(request.config.interval_seconds, 90);
  assert.equal(request.config.on_five_hour_expiry, true); assert.equal(request.config.on_weekly_expiry, true);
});
test('pending home save disables both switches and editor saves without duplicate writes', async () => {
  let complete;
  const ui = panel((url, options) => {
    if (options.method === 'POST') return new Promise(resolve => { complete = () => resolve([200, querySettings(2, JSON.parse(options.body).config)]); });
    return url.endsWith('/overview') ? [200, configuredOverview()] : [200, accountPage()];
  });
  await ui.get('connect').onclick(); edit(ui, 'settings-interval', '90');
  ui.get('five-hour-query').checked = true; const pending = ui.get('five-hour-query').onchange(); await flush();
  assert.equal(ui.get('five-hour-query').checked, true); assert.equal(ui.get('five-hour-query').disabled, true);
  assert.equal(ui.get('weekly-query').disabled, true); assert.equal(ui.get('settings-save').disabled, true);
  assert.equal(ui.get('five-hour-query').attributes.get('aria-busy'), 'true');
  ui.get('weekly-query').checked = true; await ui.get('weekly-query').onchange(); await submitSettings(ui);
  assert.equal(ui.get('weekly-query').checked, false); assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
  complete(); await pending;
  assert.equal(ui.get('five-hour-query').checked, true); assert.equal(ui.get('five-hour-query').disabled, false);
  assert.equal(ui.get('settings-interval').value, '90'); assert.equal(ui.get('settings-save').disabled, false);
});
test('rejected home saves roll back switches and display errors in place', async () => {
  for (const [status, error] of [[400, 'invalid_query_settings'], [503, 'storage_unavailable']]) {
    const ui = panel((url, options) => options.method === 'POST' ? [status, {error}] : url.endsWith('/overview') ? [200, configuredOverview()] : [200, accountPage()]);
    await ui.get('connect').onclick(); ui.get('weekly-query').checked = true; await ui.get('weekly-query').onchange();
    assert.equal(ui.get('weekly-query').checked, false); assert.equal(ui.get('weekly-query').disabled, false);
    assert.equal(ui.get('page-title').textContent, '账号池概览'); assert.equal(ui.get('rules-message').hidden, false);
    assert.match(ui.get('rules-message').textContent, /开关未保存/); assert.equal(ui.get('rules-reload').hidden, true);
    assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
  }
});
test('conflicting home save requires an explicit read and never overwrites unrelated server settings or drafts', async () => {
  let settings = querySettings(), conflict = true;
  const ui = panel((url, options) => {
    if (url.endsWith('/settings')) {
      if (options.method === 'POST') {
        if (conflict) { settings = querySettings(2, {...queryConfig(), interval_seconds: 180, on_weekly_expiry: true}); return [409, {error: 'settings_conflict'}]; }
        assert.equal(JSON.parse(options.body).revision, 2);
        settings = querySettings(3, JSON.parse(options.body).config);
      }
      return [200, settings];
    }
    return url.endsWith('/overview') ? [200, configuredOverview(settings)] : [200, accountPage(settings.view_revision)];
  });
  await ui.get('connect').onclick(); edit(ui, 'settings-interval', '90');
  ui.get('five-hour-query').checked = true; await ui.get('five-hour-query').onchange();
  assert.equal(ui.get('five-hour-query').checked, false); assert.equal(ui.get('five-hour-query').disabled, true);
  assert.equal(ui.get('rules-reload').hidden, false); assert.match(ui.get('rules-message').textContent, /设置已变化/);
  await ui.tick(5000); await ui.get('five-hour-query').onchange();
  assert.equal(ui.get('five-hour-query').disabled, true); assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
  await ui.get('rules-reload').onclick();
  assert.equal(ui.get('page-title').textContent, '账号池概览'); assert.equal(ui.get('weekly-query').checked, true);
  assert.equal(ui.get('settings-interval').value, '90'); assert.equal(ui.get('settings-conflict').hidden, false);
  assert.equal(ui.get('five-hour-query').disabled, false); conflict = false;
  ui.get('five-hour-query').checked = true; await ui.get('five-hour-query').onchange();
  assert.equal(settings.config.interval_seconds, 180); assert.equal(settings.config.on_weekly_expiry, true);
  assert.equal(settings.config.on_five_hour_expiry, true); assert.equal(ui.get('settings-interval').value, '90');
  assert.equal(ui.get('settings-conflict').hidden, false); assert.equal(ui.get('settings-save').disabled, true);
});
test('lost home save acknowledgement stays locked through polling until explicitly verified without retry', async () => {
  let settings = querySettings();
  const ui = panel((url, options) => {
    if (url.endsWith('/settings')) {
      if (options.method === 'POST') { settings = querySettings(2, JSON.parse(options.body).config); throw new Error('lost response'); }
      return [200, settings];
    }
    return url.endsWith('/overview') ? [200, configuredOverview(settings)] : [200, accountPage(settings.view_revision)];
  });
  await ui.get('connect').onclick(); ui.get('weekly-query').checked = true; await ui.get('weekly-query').onchange();
  assert.equal(ui.get('weekly-query').checked, false); assert.equal(ui.get('weekly-query').disabled, true);
  assert.match(ui.get('rules-message').textContent, /尚未确认/); assert.equal(ui.get('rules-reload').hidden, false);
  await ui.tick(5000);
  assert.equal(ui.get('weekly-query').checked, true); assert.equal(ui.get('weekly-query').disabled, true);
  edit(ui, 'settings-interval', '90'); await submitSettings(ui); await ui.get('weekly-query').onchange();
  assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
  await ui.get('rules-reload').onclick();
  assert.equal(ui.get('weekly-query').disabled, false); assert.equal(ui.get('settings-interval').value, '90');
  assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
});
test('late home save cannot replace newer settings observed while it was pending', async () => {
  let settings = querySettings(), complete;
  const ui = panel((url, options) => {
    if (options.method === 'POST') return new Promise(resolve => { complete = () => resolve([200, querySettings(2, JSON.parse(options.body).config)]); });
    return url.endsWith('/overview') ? [200, configuredOverview(settings)] : [200, accountPage(settings.view_revision)];
  });
  await ui.get('connect').onclick(); ui.get('weekly-query').checked = true;
  const pending = ui.get('weekly-query').onchange(); await flush();
  settings = querySettings(3, {...queryConfig(), interval_seconds: 180}); await ui.tick(5000);
  complete(); await pending;
  assert.equal(ui.get('weekly-query').checked, false); assert.equal(ui.get('weekly-query').disabled, true);
  assert.equal(ui.get('settings-interval').value, '180'); assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
});
test('home switches can save browser-unsupported server timezone aliases without editing them', async () => {
  const config = {...queryConfig(), timezone: 'Factory'};
  const ui = panel((url, options) => options.method === 'POST' ? [200, querySettings(2, JSON.parse(options.body).config)] : url.endsWith('/overview') ? [200, configuredOverview(querySettings(1, config))] : [200, accountPage()]);
  await ui.get('connect').onclick(); ui.get('weekly-query').checked = true; await ui.get('weekly-query').onchange();
  assert.equal(ui.get('weekly-query').checked, true); assert.equal(ui.get('weekly-query').disabled, false);
  assert.deepEqual(JSON.parse(ui.calls.find(call => call.method === 'POST').body).config, {...config, on_weekly_expiry: true});
});
test('failed verification reads keep home switches locked and preserve the draft', async () => {
  const ui = panel((url, options) => {
    if (url.endsWith('/settings')) return options.method === 'POST' ? [409, {error: 'settings_conflict'}] : [503, {error: 'storage_unavailable'}];
    return url.endsWith('/overview') ? [200, configuredOverview()] : [200, accountPage()];
  });
  await ui.get('connect').onclick(); edit(ui, 'settings-interval', '90');
  ui.get('weekly-query').checked = true; await ui.get('weekly-query').onchange();
  await ui.get('rules-reload').onclick();
  assert.equal(ui.get('weekly-query').disabled, true); assert.equal(ui.get('rules-reload').hidden, false);
  assert.equal(ui.get('settings-interval').value, '90'); assert.match(ui.get('rules-message').textContent, /读取设置失败/);
  assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
});
test('home save authentication failure disconnects instead of retrying writes', async () => {
  const ui = panel((url, options) => options.method === 'POST' ? [401, {error: 'unauthorized'}] : url.endsWith('/overview') ? [200, configuredOverview()] : [200, accountPage()]);
  await ui.get('connect').onclick(); ui.get('weekly-query').checked = true; await ui.get('weekly-query').onchange();
  assert.equal(ui.get('login-section').hidden, false); assert.equal(ui.get('weekly-query').disabled, true);
  assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
});
test('polling updates saved settings without overwriting dirty draft or allowing stale saves', async () => {
  let settings = querySettings();
  const ui = panel(url => url.endsWith('/overview') ? [200, configuredOverview(settings)] : [200, accountPage(settings.view_revision)]);
  await ui.get('connect').onclick(); edit(ui, 'settings-interval', '90');
  await ui.tick(5000); assert.equal(ui.get('settings-interval').value, '90');
  settings = querySettings(2, {...queryConfig(), interval_seconds: 180, on_weekly_expiry: true});
  await ui.tick(5000);
  assert.equal(ui.get('settings-interval').value, '90'); assert.equal(ui.get('weekly-query').checked, true);
  assert.equal(ui.get('settings-conflict').hidden, false); assert.equal(ui.get('settings-save').disabled, true);
  await submitSettings(ui); assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('clean drafts follow actual settings polling without a write', async () => {
  let settings = querySettings();
  const ui = panel(url => url.endsWith('/overview') ? [200, configuredOverview(settings)] : [200, accountPage(settings.view_revision)]);
  await ui.get('connect').onclick(); settings = querySettings(2, {...queryConfig(), automatic: true, interval_seconds: 120});
  await ui.tick(5000);
  assert.equal(ui.get('settings-interval').value, '120'); assert.equal(ui.get('settings-automatic').checked, true);
  assert.equal(ui.get('settings-save').disabled, true); assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('invalid editor fields cannot be saved even with direct form submission', async () => {
  const ui = panel(url => url.endsWith('/overview') ? [200, configuredOverview()] : [200, accountPage()]);
  await ui.get('connect').onclick(); edit(ui, 'settings-interval', '20'); edit(ui, 'settings-delay-max', '4');
  edit(ui, 'settings-timezone', 'bad/timezone'); edit(ui, 'settings-excluded', '10:00-10:00');
  await submitSettings(ui);
  assert.equal(ui.get('settings-save').disabled, true); assert.equal(ui.get('settings-validation').hidden, false);
  assert.equal(ui.get('settings-timezone').attributes.get('aria-invalid'), 'true');
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('settings use explicit optimistic save with only revision/config and saved switches update', async () => {
  let settings = querySettings();
  const ui = panel((url, options) => {
    if (url.endsWith('/settings') && options.method === 'POST') {
      const body = JSON.parse(options.body); settings = querySettings(2, body.config); return [200, settings];
    }
    return url.endsWith('/overview') ? [200, configuredOverview(settings)] : [200, accountPage(settings.view_revision)];
  });
  await ui.get('connect').onclick(); edit(ui, 'settings-automatic', true); edit(ui, 'settings-weekly', true);
  edit(ui, 'settings-interval', '60'); edit(ui, 'settings-excluded', '23:00-07:00, 12:00-13:00');
  await submitSettings(ui);
  const writes = ui.calls.filter(call => call.method === 'POST'); assert.equal(writes.length, 1);
  assert.deepEqual(JSON.parse(writes[0].body), {revision: 1, config: {...queryConfig(), automatic: true, on_weekly_expiry: true, interval_seconds: 60, excluded_hours: ['23:00-07:00', '12:00-13:00']}});
  assert.equal(ui.get('settings-save').disabled, true); assert.equal(ui.get('weekly-query').checked, true);
  assert.match(ui.get('settings-message').textContent, /已保存并应用/);
  assert.equal(ui.get('auto-wake').disabled, true);
});
test('409 keeps draft and requires explicit reload/discard before a new save', async () => {
  let settings = querySettings(), conflicting = true;
  const ui = panel((url, options) => {
    if (url.endsWith('/settings')) {
      if (options.method === 'POST' && conflicting) {
        settings = querySettings(2, {...queryConfig(), interval_seconds: 180}); return [409, {error: 'settings_conflict'}];
      }
      if (options.method === 'POST') { settings = querySettings(3, JSON.parse(options.body).config); }
      return [200, settings];
    }
    return url.endsWith('/overview') ? [200, configuredOverview(settings)] : [200, accountPage(settings.view_revision)];
  });
  await ui.get('connect').onclick(); edit(ui, 'settings-interval', '90'); await submitSettings(ui);
  assert.equal(ui.get('settings-interval').value, '90'); assert.equal(ui.get('settings-conflict').hidden, false);
  await ui.tick(5000); assert.equal(ui.get('settings-interval').value, '90');
  await submitSettings(ui); assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
  await ui.get('settings-reload').onclick(); assert.equal(ui.get('settings-interval').value, '180');
  assert.equal(ui.get('settings-conflict').hidden, true); assert.equal(ui.get('settings-save').disabled, true);
  conflicting = false; edit(ui, 'settings-interval', '120'); await submitSettings(ui);
  assert.equal(JSON.parse(ui.calls.filter(call => call.method === 'POST')[1].body).revision, 2);
});
test('failed storage or invalid settings responses preserve the editable draft', async () => {
  for (const [status, code] of [[400, 'invalid_query_settings'], [503, 'storage_unavailable']]) {
    const ui = panel((url, options) => options.method === 'POST' ? [status, {error: code}] : url.endsWith('/overview') ? [200, configuredOverview()] : [200, accountPage()]);
    await ui.get('connect').onclick(); edit(ui, 'settings-interval', '90'); await submitSettings(ui);
    assert.equal(ui.get('settings-interval').value, '90'); assert.equal(ui.get('settings-save').disabled, false);
    assert.equal(ui.get('settings-conflict').hidden, true); assert.match(ui.get('settings-message').textContent, status === 400 ? /无效/ : /存储/);
    assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
  }
});
test('lost settings save response does not retry writes and requires explicit verification', async () => {
  const ui = panel((url, options) => {
    if (options.method === 'POST') throw new Error('lost write response');
    return url.endsWith('/overview') ? [200, configuredOverview()] : [200, accountPage()];
  });
  await ui.get('connect').onclick(); edit(ui, 'settings-interval', '90'); await submitSettings(ui);
  assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
  assert.equal(ui.get('settings-save').disabled, true); assert.match(ui.get('settings-message').textContent, /尚未确认/);
});
test('opening query editor fetches missing config only for capable backends', async () => {
  const withoutConfig = configuredOverview(); delete withoutConfig.query_settings;
  const ui = panel(url => url.endsWith('/overview') ? [200, withoutConfig] : url.endsWith('/settings') ? [200, querySettings()] : [200, accountPage()]);
  await ui.get('connect').onclick(); assert.equal(ui.calls.some(call => call.url.endsWith('/settings')), false);
  ui.nav.find(node => node.dataset.page === 'query').listeners.get('click')(); await flush();
  assert.equal(ui.calls.filter(call => call.url.endsWith('/settings')).length, 1); assert.equal(ui.get('settings-interval').value, '300');
  const legacy = panel(basic); await legacy.get('connect').onclick();
  legacy.nav.find(node => node.dataset.page === 'query').listeners.get('click')(); await flush();
  assert.equal(legacy.calls.some(call => call.url.endsWith('/settings')), false); assert.equal(legacy.get('settings-fields').disabled, true);
});
test('queue-only view changes reload accounts and failed reads do not commit their revision', async () => {
  let revision = 1, reads = 0;
  const due = new Date(Date.now() + 120000).toISOString();
  const ui = panel(url => {
    if (url.endsWith('/overview')) return [200, {...configuredOverview(querySettings(), revision), accounts_revision: 1}];
    reads++;
    if (reads === 2) return [200, {...view('a', 2), accounts_revision: 1, accounts: 'invalid'}];
    return [200, {...accountPage(1, [{id: 'codex-01', status: 'available', pending_query: revision > 1 ? {phase: 'queued', scheduled_at: due, trigger: 'manual_batch', hold_reason: 'excluded_hours'} : undefined}]), ...view('a', revision)}];
  });
  await ui.get('connect').onclick(); revision = 2; await ui.tick(5000);
  assert.equal(ui.get('error').hidden, false); await ui.tick(5000); assert.equal(reads, 3);
  assert.match(ui.get('accounts').textContent, /等待查询 · 手动批量 · 处于排除时段/);
  assert.match(ui.get('accounts').textContent, /后计划查询/);
  assert.equal(accountQuery(ui).textContent, '查询');
  assert.equal(accountQuery(ui).disabled, false);
});
test('queue countdown, trigger and hold reasons appear in task summaries and item detail', async () => {
  const due = new Date(Date.now() + 90000).toISOString();
  const job = {...view(), id: 'queued-job', phase: 'queued', trigger: 'five_hour_expiry', scheduled_at: due, waiting: 1, total: 1,
    items: [{account_id: 'codex-01', phase: 'queued', trigger: 'five_hour_expiry', scheduled_at: due, hold_reason: 'automatic_query_disabled'}]};
  const data = configuredOverview(); data.dashboard.recent_jobs = [job];
  const ui = panel(url => url.endsWith('/overview') ? [200, data] : url.includes('/task-history?') ? [200, historyPage([historyRecord({job_id: job.id, status: job.phase, trigger: job.trigger, scheduled_at: due})])]
    : url.includes('/jobs?job_id=') ? [200, {...job, job_id: job.id}] : [200, accountPage()]);
  await ui.get('connect').onclick();
  assert.match(ui.get('tasks').textContent, /5 小时到期.*等待 1/);
  openTasks(ui); await flush();
  historyButtons(ui)[0].onclick(); await flush();
  assert.match(ui.get('history-detail-body').textContent, /自动查询规则已关闭/);
  assert.match(ui.get('history-detail-body').textContent, /后计划查询/);
  assert.match(queueText({...job, scheduled_at: '2000-01-01T00:00:00Z'}), /等待后台执行/);
  assert.equal(queueText({phase: 'running', trigger: 'manual_single'}), '查询中 · 手动单账号');
});
test('overall running jobs with future due times or waiting items are rendered as waiting queries', async () => {
  for (const scheduling of [{waiting: 2}, {scheduled_at: new Date(Date.now() + 120000).toISOString()}, {items: [{account_id: 'codex-01', phase: 'queued', scheduled_at: '2000-01-01T00:00:00Z', hold_reason: 'excluded_hours'}]}]) {
    const data = configuredOverview();
    data.dashboard.recent_jobs = [{id: 'delayed', phase: 'running', trigger: 'periodic', total: 2, ...scheduling}];
    const ui = panel(url => url.endsWith('/overview') ? [200, data] : [200, accountPage()]);
    await ui.get('connect').onclick();
    assert.match(ui.get('tasks').textContent, /等待查询/); assert.match(ui.get('job').textContent, /等待查询/);
    if (scheduling.scheduled_at) assert.match(ui.get('tasks').textContent, /后计划查询/);
  }
});
test('mixed batches remain querying while other items wait for random delay or exclusions', async () => {
  const due = new Date(Date.now() + 120000).toISOString();
  for (const scheduling of [{querying: 1, waiting: 2}, {items: [{phase: 'running', account_id: 'codex-01'}, {phase: 'queued', account_id: 'codex-02', scheduled_at: due, hold_reason: 'excluded_hours'}]}]) {
    const data = configuredOverview();
    data.dashboard.recent_jobs = [{id: 'mixed', phase: 'running', trigger: 'manual_batch', scheduled_at: due, total: 3, ...scheduling}];
    const job = {...view(), ...data.dashboard.recent_jobs[0], job_id: 'mixed'};
    const ui = panel(url => url.endsWith('/overview') ? [200, data] : url.includes('/task-history?') ? [200, historyPage([historyRecord({job_id: job.id, status: 'running'})])]
      : url.includes('/jobs?job_id=') ? [200, job] : [200, accountPage()]);
    await ui.get('connect').onclick();
    const heading = ui.get('tasks').children[0].children[0];
    assert.match(heading.textContent, /查询中/); assert.doesNotMatch(heading.textContent, /等待查询/);
    assert.match(ui.get('job').textContent, /查询中/);
    assert.match(ui.get('tasks').textContent, /等待 [12]/);
    assert.match(ui.get('tasks').textContent, /后计划查询/);
    if (scheduling.items) {
      openTasks(ui); await flush(); historyButtons(ui)[0].onclick(); await flush();
      assert.match(ui.get('history-detail-body').textContent, /处于排除时段/);
    }
  }
});
test('overdue automatic jobs held by excluded hours show waiting with the hold reason', async () => {
  for (const scheduling of [{querying: 0, waiting: 2}, {items: [{phase: 'queued', account_id: 'codex-01', hold_reason: 'excluded_hours'}]}, {}]) {
    const data = configuredOverview();
    data.dashboard.recent_jobs = [{id: 'excluded', phase: 'running', trigger: 'periodic', scheduled_at: '2000-01-01T00:00:00Z', hold_reason: 'excluded_hours', total: 2, ...scheduling}];
    const ui = panel(url => url.endsWith('/overview') ? [200, data] : [200, accountPage()]);
    await ui.get('connect').onclick();
    assert.match(ui.get('tasks').children[0].children[0].textContent, /等待查询/);
    assert.match(ui.get('tasks').textContent, /处于排除时段/);
    assert.match(ui.get('tasks').textContent, /已到计划时间，等待后台执行/);
    assert.match(ui.get('job').textContent, /等待查询/);
  }
});
test('server-supported timezone aliases do not block overview polling or explicit settings reload', async () => {
  let settings = querySettings(1, {...queryConfig(), timezone: 'Factory'}), reads = 0;
  const ui = panel(url => {
    if (url.endsWith('/overview')) { reads++; return [200, configuredOverview(settings)]; }
    if (url.endsWith('/settings')) return [200, settings];
    return [200, accountPage(settings.view_revision)];
  });
  await ui.get('connect').onclick();
  assert.equal(ui.get('login-section').hidden, true); assert.equal(ui.get('settings-timezone').value, 'Factory');
  assert.equal(ui.get('metric-total').textContent, '24'); assert.equal(ui.get('error').hidden, true);
  await ui.tick(5000); assert.equal(reads, 2); assert.equal(ui.get('error').hidden, true);
  await ui.get('settings-reload').onclick();
  assert.equal(ui.get('settings-timezone').value, 'Factory'); assert.match(ui.get('settings-message').textContent, /已重新加载/);
  edit(ui, 'settings-interval', '90');
  if (validateQueryDraft(configDraft(settings.config)).errors.timezone) {
    assert.equal(ui.get('settings-validation').hidden, false); assert.equal(ui.get('settings-save').disabled, true);
    await submitSettings(ui); assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  }
  settings = querySettings(2, {...queryConfig(), timezone: 'UTC'});
  await ui.tick(5000); assert.equal(ui.get('settings-timezone').value, 'Factory');
  await ui.get('settings-reload').onclick();
  assert.equal(ui.get('settings-timezone').value, 'UTC'); assert.equal(ui.get('settings-validation').hidden, true);
});
test('a backend restart keeps a dirty draft and requires explicit reload before saving', async () => {
  let instance = 'a';
  const ui = panel(url => url.endsWith('/overview') ? [200, {...configuredOverview(), instance_id: instance}] : [200, {...accountPage(), instance_id: instance}]);
  await ui.get('connect').onclick(); edit(ui, 'settings-interval', '90'); instance = 'b';
  await ui.tick(5000);
  assert.equal(ui.get('settings-interval').value, '90'); assert.equal(ui.get('settings-conflict').hidden, false);
  assert.equal(ui.get('settings-save').disabled, true); await submitSettings(ui);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('settings reads cannot roll back a newer config accepted from polling', async () => {
  let settings = querySettings(), resolveRead;
  const ui = panel(url => {
    if (url.endsWith('/settings')) return new Promise(resolve => { resolveRead = resolve; });
    return url.endsWith('/overview') ? [200, configuredOverview(settings)] : [200, accountPage(settings.view_revision)];
  });
  await ui.get('connect').onclick(); const loading = ui.get('settings-reload').onclick();
  settings = querySettings(2, {...queryConfig(), interval_seconds: 120});
  await ui.tick(5000); resolveRead([200, querySettings()]); await loading;
  assert.equal(ui.get('settings-interval').value, '120'); assert.equal(ui.get('settings-status').textContent, '版本 2');
});
test('randomized bulk submission sends no client delay, schedule, settings or model fields', async () => {
  const ui = panel((url, options) => options.method === 'POST' ? [202, {job_id: 'bulk', instance_id: 'a'}] : url.includes('/jobs?') ? [200, {...view(), id: 'bulk', phase: 'queued', waiting: 2, trigger: 'manual_batch', items: []}] : url.endsWith('/overview') ? [200, configuredOverview()] : [200, accountPage()]);
  await ui.get('connect').onclick(); await ui.get('query').onclick();
  const posts = ui.calls.filter(call => call.method === 'POST');
  assert.equal(posts.length, 1); assert.deepEqual(JSON.parse(posts[0].body), {kind: 'quota_query', account_id: ''});
  assert.match(ui.get('notice').textContent, /每个账号由后台随机延迟并持久排队/);
  assert.equal(ui.calls.some(call => /model|wake|completion/.test(call.url)), false);
});

const {modelDefaults, parseModelPhrases, exportModelPhrases, deduplicateModelPhrases, modelConfigDraft, validateModelDraft, modelPromptPreview} = require('../../../internal/v2/daemon/web/panel.js');
const modelConfig = overrides => {
  const {generation_prompt, ...legacyDefaults} = modelDefaults;
  return {...legacyDefaults, phrases: [], ...overrides};
};
const modelSettings = (revision = 1, config = modelConfig(), instance = 'a') => ({...view(instance, revision), revision, config});
const modelOverview = (instance = 'a', capable = true, canGenerate = true) => ({...overview(), ...view(instance, 20), capabilities: {quota_query: true, model_settings: capable, prompt_generation: canGenerate, model_execution: false}});
const submitModels = ui => ui.get('model-settings-form').onsubmit({preventDefault() {}});
const submitCandidates = ui => ui.get('generation-form').onsubmit({preventDefault() {}});
async function openModels(ui) {
  await ui.get('connect').onclick();
  ui.nav.find(node => node.dataset.page === 'models').listeners.get('click')(); await flush();
}
function configureCandidateRequest(ui) {
  ui.get('generation-account').value = 'codex-01'; ui.get('generation-model').value = 'actual-model';
  ui.get('generation-count').value = '3'; ui.get('generation-consent').checked = true;
  ui.get('generation-consent').onchange();
}
function modelResponse(url, settings = modelSettings(), instance = 'a') {
  if (url.endsWith('/model-settings')) return [200, settings];
  return url.endsWith('/overview') ? [200, modelOverview(instance)] : [200, {...accountPage(), ...view(instance)}];
}
function editablePromptResponse(url, settings = modelSettings(1, modelConfig({generation_prompt: modelDefaults.generation_prompt}))) {
  if (url.endsWith('/overview')) { const data = modelOverview(); data.capabilities.editable_generation_prompt = true; return [200, data]; }
  return modelResponse(url, settings);
}
test('background model reads preserve editable drafts while a slow poll is pending', async () => {
  let reads = 0, release;
  const ui = panel(url => url.endsWith('/model-settings') && ++reads > 1 ? new Promise(resolve => { release = () => resolve([200, modelSettings()]); }) : modelResponse(url));
  await openModels(ui); edit(ui, 'model-default', 'unsaved-model');
  const pending = ui.tick(5000); await flush();
  assert.equal(ui.get('model-fields').disabled, false);
  assert.equal(ui.get('model-default').value, 'unsaved-model');
  edit(ui, 'model-default-prompt', 'continue editing'); release(); await pending;
  assert.equal(ui.get('model-default-prompt').value, 'continue editing');
  assert.equal(ui.get('model-fields').disabled, false);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('CPA model catalog uses exact account identity and never saves or sends a model request', async () => {
  const account = {id: 'codex/account-01', provider: 'codex', auth_index: 'bound-index', disabled: false};
  const ui = panel(url => isAuthFilesList(url) ? [200, {files: [account]}] : url.includes('/auth-files/models?') ? [200, {models: [{id: 'actual-model'}, {id: 'other-model'}, {id: 'actual-model'}]}] : modelResponse(url));
  await openModels(ui);
  assert.equal(ui.calls.some(call => call.url.includes('/auth-files')), false);
  ui.get('model-catalog-account').value = account.id; ui.get('model-catalog-account').oninput();
  await ui.get('model-catalog-refresh').onclick();
  assert.deepEqual(ui.get('wake-model-options').children.map(node => node.value), ['actual-model', 'other-model']);
  const reads = ui.calls.filter(call => call.url.includes('/auth-files'));
  assert.deepEqual(reads.map(call => call.url), ['/v0/management/auth-files', '/v0/management/auth-files/models?name=codex%2Faccount-01', '/v0/management/auth-files']);
  assert.equal(reads.every(call => call.headers.Authorization === 'Bearer fixture-key' && call.redirect === 'error' && call.credentials === 'omit'), true);
  assert.equal(ui.get('model-default').value, '');
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('CPA model catalog rejects changed identity and malformed model names without disabling manual inputs', async () => {
  for (const malformed of [false, true]) {
    let reads = 0;
    const ui = panel(url => isAuthFilesList(url) ? [200, {files: [{id: 'codex-01', provider: 'codex', auth_index: 'index-' + (malformed ? 1 : ++reads)}]}] : url.includes('/auth-files/models?') ? [200, {models: [{id: malformed ? 'bad model' : 'valid-model'}]}] : modelResponse(url));
    await openModels(ui); ui.get('model-catalog-account').value = 'codex-01';
    await ui.get('model-catalog-refresh').onclick();
    assert.equal(ui.get('wake-model-options').children.length, 0);
    assert.match(ui.get('model-catalog-status').textContent, /读取模型失败/);
    assert.equal(ui.get('model-fields').disabled, false);
    assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  }
});
test('late model directory replies cannot populate a newly selected account', async () => {
  let release;
  const ui = panel(url => isAuthFilesList(url) ? [200, {files: [{id: 'old-account', provider: 'codex', auth_index: 'one'}]}] : url.includes('/auth-files/models?') ? new Promise(resolve => { release = () => resolve([200, {models: [{id: 'old-model'}]}]); }) : modelResponse(url));
  await openModels(ui); ui.get('model-catalog-account').value = 'old-account';
  const pending = ui.get('model-catalog-refresh').onclick(); await flush();
  ui.get('model-catalog-account').value = 'new-account'; ui.get('model-catalog-account').oninput();
  release(); await pending;
  assert.equal(ui.get('wake-model-options').children.length, 0);
  assert.equal(ui.get('model-catalog-refresh').disabled, false);
});
test('native account model directory uses one exact read and no management credential inventory', async () => {
  const ui = panel(url => {
    if (url.endsWith('/overview')) { const data = modelOverview(); data.capabilities.account_models = true; return [200, data]; }
    if (url.includes('/account-models?')) return [200, {instance_id: 'a', account_id: 'codex/account-01', provider: 'codex', models: ['native-model', 'native-model', 'other-model']}];
    return modelResponse(url);
  });
  await openModels(ui); ui.get('model-catalog-account').value = 'codex/account-01';
  await ui.get('model-catalog-refresh').onclick();
  assert.deepEqual(ui.get('wake-model-options').children.map(node => node.value), ['native-model', 'other-model']);
  assert.deepEqual(ui.calls.filter(call => call.url.includes('/account-models?')).map(call => call.url), ['/v0/management/codex-window-refresh/v2/account-models?account_id=codex%2Faccount-01']);
  assert.equal(ui.calls.some(call => call.url.includes('/auth-files')), false);
  assert.equal(mutations(ui).length, 0); assert.equal(ui.get('model-default').value, '');
});
test('native catalog falls back to the checked legacy directory only for explicit unsupported capability', async () => {
  for (const failure of [[404, {error: 'not_found'}], [501, {error: 'model_catalog_unsupported'}]]) {
    const ui = panel(url => {
      if (url.endsWith('/overview')) { const data = modelOverview(); data.capabilities.account_models = true; return [200, data]; }
      if (url.includes('/account-models?')) return failure;
      if (isAuthFilesList(url)) return [200, {files: [{id: 'codex-01', provider: 'codex', auth_index: 'index-one'}]}];
      if (url.includes('/auth-files/models?')) return [200, {models: [{id: 'legacy-model'}]}];
      return modelResponse(url);
    });
    await openModels(ui); ui.get('model-catalog-account').value = 'codex-01';
    await ui.get('model-catalog-refresh').onclick();
    assert.deepEqual(ui.get('wake-model-options').children.map(node => node.value), ['legacy-model']);
    assert.equal(ui.calls.filter(call => isAuthFilesList(call.url)).length, 2);
    assert.equal(mutations(ui).length, 0);
  }
});
test('native catalog rejects binding failures, unavailable hosts and mismatched replies without fallback', async () => {
  for (const response of [[409, {error: 'model_catalog_changed'}], [503, {error: 'model_catalog_unavailable'}],
    [200, {instance_id: 'stale', account_id: 'codex-01', provider: 'codex', models: ['model']}],
    [200, {instance_id: 'a', account_id: 'other', provider: 'codex', models: ['model']}],
    [200, {instance_id: 'a', account_id: 'codex-01', provider: 'antigravity', models: ['model']}],
    [200, {instance_id: 'a', account_id: 'codex-01', provider: 'codex', models: ['bad model']}]]) {
    const ui = panel(url => {
      if (url.endsWith('/overview')) { const data = modelOverview(); data.capabilities.account_models = true; return [200, data]; }
      if (url.includes('/account-models?')) return response;
      return modelResponse(url);
    });
    await openModels(ui); ui.get('model-catalog-account').value = 'codex-01';
    await ui.get('model-catalog-refresh').onclick();
    assert.equal(ui.get('wake-model-options').children.length, 0);
    assert.equal(ui.calls.some(call => call.url.includes('/auth-files')), false);
    assert.equal(mutations(ui).length, 0);
    assert.match(ui.get('model-catalog-status').textContent, /读取模型失败/);
  }
});
test('late native model replies cannot populate a changed account', async () => {
  let release;
  const ui = panel(url => {
    if (url.endsWith('/overview')) { const data = modelOverview(); data.capabilities.account_models = true; return [200, data]; }
    if (url.includes('/account-models?')) return new Promise(resolve => { release = () => resolve([200, {instance_id: 'a', account_id: 'old', provider: 'codex', models: ['old-model']}]); });
    return modelResponse(url);
  });
  await openModels(ui); ui.get('model-catalog-account').value = 'old';
  const reading = ui.get('model-catalog-refresh').onclick(); await flush();
  ui.get('model-catalog-account').value = 'new'; ui.get('model-catalog-account').oninput(); release(); await reading;
  assert.equal(ui.get('wake-model-options').children.length, 0);
  assert.equal(mutations(ui).length, 0);
});
test('Codex style preset changes only prompt draft and never saves or generates automatically', async () => {
  const ui = panel(url => modelResponse(url)); await openModels(ui);
  assert.equal(ui.get('model-default-prompt').value, modelDefaults.default_prompt);
  ui.get('model-codex-preset').onclick();
  assert.match(ui.get('model-default-prompt').value, /Git.*commit.*push/);
  assert.equal(ui.get('model-save').disabled, false);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('unchanged model polling does not dismiss a pending phrase clear confirmation', async () => {
  const ui = panel(url => modelResponse(url, modelSettings(1, modelConfig({phrases: ['保留的短句']}))));
  await openModels(ui); ui.get('model-clear').onclick();
  assert.equal(ui.get('model-confirmation').hidden, false);
  await ui.tick(5000);
  assert.equal(ui.get('model-confirmation').hidden, false);
  assert.equal(ui.get('model-phrases').value, '保留的短句');
  ui.get('model-cancel-action').onclick(); assert.equal(ui.get('model-confirmation').hidden, true);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('generation prompt validation accepts legacy omissions and empty defaults but enforces bytes and controls', () => {
  const draft = modelConfigDraft(modelConfig());
  assert.equal(draft.generation_prompt, ''); assert.equal(validateModelDraft(draft).config.generation_prompt, '');
  for (const value of ['', ' \t\n\r', '你'.repeat(2730) + 'ab']) assert.equal(validateModelDraft({...draft, generation_prompt: value}).errors.generation_prompt, undefined);
  for (const value of ['你'.repeat(2731), 'x'.repeat(8193), 'bad\0', 'bad\u0085', null, 1]) assert.ok(validateModelDraft({...draft, generation_prompt: value}).errors.generation_prompt);
  const phrases = Array.from({length: 128}, (_, index) => String(index).padStart(3, '0') + 'x'.repeat(509)).join('\n');
  assert.ok(validateModelDraft({...draft, phrases, generation_prompt: 'x'.repeat(8192)}).errors.total);
});
test('editable generation prompt loads and persists only on explicit model configuration save, independently of wake prompts', async () => {
  let settings = modelSettings(1, modelConfig({generation_prompt: '已保存的生成提示词'}));
  const ui = panel((url, options) => {
    if (url.endsWith('/model-settings') && options.method === 'POST') { settings = modelSettings(2, JSON.parse(options.body).config); return [200, settings]; }
    return editablePromptResponse(url, settings);
  });
  await openModels(ui); assert.equal(ui.get('generation-prompt').value, '已保存的生成提示词');
  assert.equal(ui.get('generation-prompt').disabled, false);
  configureCandidateRequest(ui); edit(ui, 'generation-prompt', '  自定义候选\n\t精确保留空白。  ');
  assert.equal(ui.get('generation-consent').checked, false); assert.match(ui.get('model-diff').textContent, /候选生成提示词/);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  await ui.tick(5000); assert.equal(ui.get('generation-prompt').value, '  自定义候选\n\t精确保留空白。  ');
  ui.nav.find(node => node.dataset.page === 'overview').listeners.get('click')();
  ui.nav.find(node => node.dataset.page === 'models').listeners.get('click')(); await flush();
  assert.equal(ui.get('generation-prompt').value, '  自定义候选\n\t精确保留空白。  ');
  await submitModels(ui);
  const posts = ui.calls.filter(call => call.method === 'POST'); assert.equal(posts.length, 1); assert.ok(posts[0].url.endsWith('/model-settings'));
  assert.equal(settings.config.generation_prompt, '  自定义候选\n\t精确保留空白。  ');
  assert.equal(settings.config.default_prompt, modelDefaults.default_prompt); assert.equal(settings.config.five_hour_prompt, ''); assert.equal(settings.config.weekly_prompt, '');
  assert.equal(ui.get('model-save').disabled, true);
});
test('generation uses the exact unsaved prompt snapshot and verification never switches to later edits', async () => {
  let submissions = 0;
  const ui = panel((url, options) => {
    if (url.includes('/prompt-generations')) {
      if (++submissions === 1) throw new Error('lost acknowledgement');
      return [202, {instance_id: 'a', job_id: 'prompt-snapshot', phase: 'queued', candidates: []}];
    }
    return editablePromptResponse(url);
  });
  await openModels(ui); configureCandidateRequest(ui); edit(ui, 'generation-prompt', '  草稿候选\n\t不改唤醒。  ');
  assert.equal(ui.get('generation-consent').checked, false); await submitCandidates(ui); assert.equal(submissions, 0);
  ui.get('generation-consent').checked = true; ui.get('generation-consent').onchange(); await submitCandidates(ui);
  assert.equal(ui.get('generation-prompt').disabled, true); assert.equal(ui.get('generation-reset-prompt').disabled, true);
  ui.get('generation-prompt').value = '不应使用的新提示词'; ui.get('generation-reset-prompt').onclick();
  await ui.get('generation-verify').onclick();
  const posts = ui.calls.filter(call => call.method === 'POST'); assert.equal(posts.length, 2);
  assert.equal(posts[0].body, posts[1].body); assert.equal(posts[0].headers['Idempotency-Key'], posts[1].headers['Idempotency-Key']);
  assert.deepEqual(JSON.parse(posts[0].body), {account_id: 'codex-01', model: 'actual-model', count: 3, prompt: '  草稿候选\n\t不改唤醒。  '});
  assert.equal(ui.calls.some(call => call.url.endsWith('/model-settings') && call.method === 'POST'), false);
});
test('empty editable prompts omit the request field and legacy model configurations load as empty', async () => {
  const ui = panel((url, options) => url.includes('/prompt-generations') ? [202, {instance_id: 'a', job_id: 'empty-prompt', phase: 'queued', candidates: []}] : editablePromptResponse(url, modelSettings()));
  await openModels(ui); assert.equal(ui.get('generation-prompt').value, ''); assert.equal(ui.get('model-save').disabled, true);
  configureCandidateRequest(ui); await submitCandidates(ui);
  assert.deepEqual(JSON.parse(ui.calls.find(call => call.method === 'POST').body), {account_id: 'codex-01', model: 'actual-model', count: 3});
});
test('older backends disable generation prompt editing and never receive unsupported fields in either POST', async () => {
  let settings = modelSettings();
  const ui = panel((url, options) => {
    if (url.endsWith('/model-settings') && options.method === 'POST') { settings = modelSettings(2, JSON.parse(options.body).config); return [200, settings]; }
    if (url.includes('/prompt-generations')) return [202, {instance_id: 'a', job_id: 'legacy-prompt', phase: 'queued', candidates: []}];
    return modelResponse(url, settings);
  });
  await openModels(ui); assert.equal(ui.get('generation-prompt').disabled, true); assert.equal(ui.get('generation-reset-prompt').disabled, true);
  assert.match(ui.get('generation-prompt-help').textContent, /不支持/);
  edit(ui, 'generation-prompt', '不该发送'); ui.get('generation-reset-prompt').onclick();
  assert.equal(ui.get('model-save').disabled, true);
  edit(ui, 'model-default', 'legacy-model'); await submitModels(ui); configureCandidateRequest(ui); await submitCandidates(ui);
  const posts = ui.calls.filter(call => call.method === 'POST'); assert.equal(posts.length, 2);
  assert.equal(Object.hasOwn(JSON.parse(posts[0].body).config, 'generation_prompt'), false);
  assert.equal(Object.hasOwn(JSON.parse(posts[1].body), 'prompt'), false);
});
test('resetting generation prompt changes only a draft and cancels spend consent without any write', async () => {
  const ui = panel(url => editablePromptResponse(url, modelSettings(1, modelConfig({generation_prompt: '自定义'}))));
  await openModels(ui); configureCandidateRequest(ui); ui.get('generation-reset-prompt').onclick();
  assert.equal(ui.get('generation-prompt').value, modelDefaults.generation_prompt); assert.equal(ui.get('generation-consent').checked, false);
  assert.equal(ui.get('model-save').disabled, false); assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  edit(ui, 'generation-prompt', ''); assert.match(ui.get('model-diff').textContent, /内置生成提示词/);
});
test('polling a changed saved generation prompt clears previous spend consent', async () => {
  let settings = modelSettings(1, modelConfig({generation_prompt: '第一版'}));
  const ui = panel(url => editablePromptResponse(url, settings)); await openModels(ui); configureCandidateRequest(ui);
  assert.equal(ui.get('generation-consent').checked, true);
  settings = modelSettings(2, modelConfig({generation_prompt: '第二版'})); await ui.tick(5000);
  assert.equal(ui.get('generation-prompt').value, '第二版'); assert.equal(ui.get('generation-consent').checked, false);
  assert.equal(ui.get('generation-submit').disabled, true); assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('invalid generation prompt blocks direct model and generation submission', async () => {
  const ui = panel(url => editablePromptResponse(url)); await openModels(ui); configureCandidateRequest(ui);
  for (const value of ['你'.repeat(2731), 'bad\0', 'bad\u0085']) {
    edit(ui, 'generation-prompt', value); ui.get('generation-consent').checked = true; ui.get('generation-consent').onchange();
    await submitModels(ui); await submitCandidates(ui);
    assert.equal(ui.calls.some(call => call.method === 'POST'), false); assert.match(ui.get('generation-message').textContent, /8192/);
  }
});
test('unknown generation locks prompt and reset without changing the snapshotted request or allowing resend', async () => {
  const ui = panel((url, options) => url.includes('/prompt-generations') ? [200, {instance_id: 'a', job_id: 'unknown-prompt', phase: 'unknown', candidates: []}] : editablePromptResponse(url));
  await openModels(ui); configureCandidateRequest(ui); await submitCandidates(ui);
  assert.equal(ui.get('generation-prompt').disabled, true); assert.equal(ui.get('generation-reset-prompt').disabled, true);
  ui.get('generation-reset-prompt').onclick(); await submitCandidates(ui); await ui.get('generation-verify').onclick();
  assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
  assert.equal(ui.calls.filter(call => call.url.includes('/prompt-generations?job_id=')).length, 1);
});

test('model validation enforces UTF-8 bytes, controls, prompt strategies and phrase uniqueness', () => {
  const draft = modelConfigDraft(modelConfig());
  assert.deepEqual(validateModelDraft(draft).errors, {});
  for (const value of ['one two', 'model\n', 'x'.repeat(201), '你'.repeat(67), 'model\u0085']) assert.ok(validateModelDraft({...draft, default_model: value}).errors.default_model);
  for (const value of ['', ' \n ', '你'.repeat(2731), 'hello\x00', 'hello\u0085']) assert.ok(validateModelDraft({...draft, default_prompt: value}).errors.default_prompt);
  assert.deepEqual(validateModelDraft({...draft, default_prompt: '一行\n二行\t补充\r\n'}).errors, {});
  assert.ok(validateModelDraft({...draft, prompt_mode: 'other'}).errors.prompt_mode);
  assert.ok(validateModelDraft({...draft, prompt_mode: 'random'}).errors.phrases);
  for (const value of ['重复\n 重复 ', '你'.repeat(171), 'a\tb', 'a\u2028b', Array.from({length: 201}, (_, index) => '短句' + index).join('\n')]) assert.ok(validateModelDraft({...draft, phrases: value}).errors.phrases);
  assert.ok(validateModelDraft({...draft, phrases: Array.from({length: 200}, (_, index) => String(index) + 'x'.repeat(340)).join('\n')}).errors.total);
  assert.deepEqual(validateModelDraft({...draft, phrases: ' \n你好\r\n 再见 \n', prompt_mode: 'random'}).config.phrases, ['你好', '再见']);
});
test('model phrase import/export and deduplication are pure and preserve first occurrence order', () => {
  const phrases = parseModelPhrases(' 一句 \r\n\r另句\n一句\n');
  assert.deepEqual(phrases, ['一句', '另句', '一句']);
  assert.deepEqual(deduplicateModelPhrases(phrases), ['一句', '另句']);
  assert.deepEqual(phrases, ['一句', '另句', '一句']);
  assert.equal(exportModelPhrases(phrases), '一句\n另句\n一句\n');
  assert.equal(exportModelPhrases([]), '');
});
test('model preview resolves overrides and inheritance and random preview uses only local crypto', () => {
  const config = modelConfig({default_model: 'base', five_hour_prompt: '五小时专用', weekly_model: 'weekly-only'});
  assert.deepEqual(modelPromptPreview(config, 'five_hour'), {model: 'base', prompt: '五小时专用', modelInherited: true, promptInherited: false, mode: 'fixed'});
  const weekly = modelPromptPreview(config, 'weekly');
  assert.equal(weekly.model, 'weekly-only'); assert.equal(weekly.prompt, modelDefaults.default_prompt); assert.equal(weekly.promptInherited, true);
  const random = {...config, prompt_mode: 'random', phrases: ['第一句', '第二句']};
  assert.equal(modelPromptPreview(random, 'five_hour', {getRandomValues: bytes => bytes.fill(0)}).prompt, '第一句');
  assert.throws(() => modelPromptPreview(random, 'default', {}), /随机/);
  assert.throws(() => modelPromptPreview({...random, phrases: []}), /至少/);
});
test('model settings load only on explicit navigation and capabilities gate configuration and generation independently', async () => {
  const ui = panel(url => modelResponse(url)); await ui.get('connect').onclick(); await ui.tick(5000);
  assert.equal(ui.calls.some(call => call.url.includes('/model-settings')), false);
  ui.nav.find(node => node.dataset.page === 'models').listeners.get('click')(); await flush();
  assert.equal(ui.calls.filter(call => call.url.endsWith('/model-settings')).length, 1);
  assert.equal(ui.get('model-default-prompt').value, modelDefaults.default_prompt);
  assert.equal(ui.get('generation-fields').disabled, false); assert.equal(ui.get('auto-wake').disabled, true);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  const absent = panel(url => url.endsWith('/overview') ? [200, modelOverview('a', false, false)] : [200, accountPage()]); await openModels(absent);
  assert.equal(absent.calls.some(call => call.url.includes('/model-settings')), false);
  assert.equal(absent.get('model-fields').disabled, true); assert.equal(absent.get('generation-fields').disabled, true);
  await submitModels(absent); configureCandidateRequest(absent); await submitCandidates(absent);
  assert.equal(absent.calls.some(call => call.method === 'POST'), false);
});
test('model settings poll only while visible, update clean drafts and preserve dirty drafts on conflict', async () => {
  let settings = modelSettings();
  const ui = panel(url => modelResponse(url, settings)); await openModels(ui);
  settings = modelSettings(2, modelConfig({default_model: 'new'})); await ui.tick(5000);
  assert.equal(ui.get('model-default').value, 'new');
  edit(ui, 'model-default', 'local-draft'); settings = modelSettings(3, modelConfig({default_model: 'remote'})); await ui.tick(5000);
  assert.equal(ui.get('model-default').value, 'local-draft'); assert.equal(ui.get('model-conflict').hidden, false);
  assert.equal(ui.get('model-save').disabled, true); await submitModels(ui);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  ui.nav.find(node => node.dataset.page === 'overview').listeners.get('click')(); const reads = ui.calls.length; await ui.tick(5000);
  assert.equal(ui.calls.slice(reads).some(call => call.url.endsWith('/model-settings')), false);
});
test('model saves use independent revision/config and never submit query settings, jobs or generation', async () => {
  let settings = modelSettings();
  const ui = panel((url, options) => {
    if (url.endsWith('/model-settings') && options.method === 'POST') { settings = modelSettings(2, JSON.parse(options.body).config); return [200, settings]; }
    return modelResponse(url, settings);
  });
  await openModels(ui); edit(ui, 'model-default', 'actual-model'); edit(ui, 'model-five-hour-prompt', '早上好');
  edit(ui, 'model-phrases', ' 你好 \n再见\n'); edit(ui, 'model-prompt-mode', 'random');
  assert.match(ui.get('model-diff').textContent, /actual-model/); await submitModels(ui);
  const writes = ui.calls.filter(call => call.method === 'POST'); assert.equal(writes.length, 1);
  assert.ok(writes[0].url.endsWith('/model-settings'));
  assert.deepEqual(JSON.parse(writes[0].body), {revision: 1, config: modelConfig({default_model: 'actual-model', five_hour_prompt: '早上好', prompt_mode: 'random', phrases: ['你好', '再见']})});
  assert.equal(ui.get('model-save').disabled, true); assert.match(ui.get('model-message').textContent, /配置已保存/);
  assert.equal(ui.get('auto-wake').disabled, true);
});
test('model no-op normalized saves accept unchanged revisions without inventing a conflict', async () => {
  const settings = modelSettings(2, modelConfig({phrases: ['你好']}));
  const ui = panel(url => modelResponse(url, settings)); await openModels(ui);
  edit(ui, 'model-phrases', ' 你好 \n'); await submitModels(ui);
  assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
  assert.equal(ui.get('model-conflict').hidden, true); assert.equal(ui.get('model-phrases').value, '你好');
});
test('model imports and local previews do not write, while destructive edits require explicit confirmation', async () => {
  const ui = panel(url => modelResponse(url), {crypto: {getRandomValues: bytes => bytes.fill(0)}}); await openModels(ui);
  ui.get('model-transfer').value = ' 一句\r\n另句\n一句'; ui.get('model-import').onclick();
  assert.equal(ui.get('model-phrases').value, '一句\n另句\n一句'); assert.equal(ui.get('model-validation').hidden, false);
  ui.get('model-deduplicate').onclick(); assert.equal(ui.get('model-phrases').value, '一句\n另句\n一句');
  assert.equal(ui.get('model-confirmation').hidden, false); ui.get('model-confirm-action').onclick();
  assert.equal(ui.get('model-phrases').value, '一句\n另句');
  ui.get('model-export').onclick(); assert.equal(ui.get('model-transfer').value, '一句\n另句\n');
  edit(ui, 'model-default', 'actual-model'); edit(ui, 'model-prompt-mode', 'random');
  ui.get('model-preview-rule').value = 'weekly'; ui.get('model-preview').onclick();
  assert.match(ui.get('model-preview-result').textContent, /继承默认模型/); assert.match(ui.get('model-preview-result').textContent, /一句/);
  ui.get('model-clear').onclick(); ui.get('model-cancel-action').onclick(); assert.equal(ui.get('model-phrases').value, '一句\n另句');
  ui.get('model-clear').onclick(); ui.get('model-confirm-action').onclick(); assert.equal(ui.get('model-phrases').value, '');
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('model form validation blocks direct invalid submission and unsupported random preview is text-only', async () => {
  const ui = panel(url => modelResponse(url)); await openModels(ui);
  edit(ui, 'model-default', 'bad model'); edit(ui, 'model-default-prompt', ''); await submitModels(ui);
  assert.equal(ui.get('model-default').attributes.get('aria-invalid'), 'true'); assert.equal(ui.get('model-save').disabled, true);
  edit(ui, 'model-default', 'good'); edit(ui, 'model-default-prompt', '<script>alert(1)</script>');
  edit(ui, 'model-prompt-mode', 'random'); edit(ui, 'model-phrases', '<img src=x onerror=alert(1)>'); ui.get('model-preview').onclick();
  assert.match(ui.get('model-message').textContent, /随机/);
  assert.equal(ui.get('model-preview-result').children.length, 0); assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('model conflict and lost acknowledgement preserve drafts until explicit verification without automatic retry', async () => {
  for (const lost of [false, true]) {
    let settings = modelSettings();
    const ui = panel((url, options) => {
      if (url.endsWith('/model-settings') && options.method === 'POST') {
        settings = modelSettings(2, modelConfig({default_model: 'server'}));
        if (lost) throw new Error('lost acknowledgement');
        return [409, {error: 'model_settings_conflict'}];
      }
      return modelResponse(url, settings);
    });
    await openModels(ui); edit(ui, 'model-default', 'draft'); await submitModels(ui);
    assert.equal(ui.get('model-default').value, 'draft'); assert.equal(ui.get('model-save').disabled, true);
    await ui.tick(5000); await submitModels(ui); assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
    await ui.get('model-reload').onclick(); assert.equal(ui.get('model-default').value, 'server');
    assert.equal(ui.get('model-conflict').hidden, true); assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
  }
});
test('model storage failures remain editable and failed verification cannot unlock an ambiguous save', async () => {
  for (const code of ['invalid_model_settings', 'storage_unavailable']) {
    const ui = panel((url, options) => options.method === 'POST' ? [code === 'storage_unavailable' ? 503 : 400, {error: code}] : modelResponse(url));
    await openModels(ui); edit(ui, 'model-default', 'draft'); await submitModels(ui);
    assert.equal(ui.get('model-default').value, 'draft'); assert.equal(ui.get('model-save').disabled, false);
  }
  let failRead = false;
  const ui = panel((url, options) => {
    if (url.endsWith('/model-settings') && (failRead || options.method === 'POST')) { failRead = true; return [409, {error: 'model_settings_conflict'}]; }
    return modelResponse(url);
  });
  await openModels(ui); edit(ui, 'model-default', 'draft'); await submitModels(ui); await ui.get('model-reload').onclick();
  assert.equal(ui.get('model-save').disabled, true); assert.equal(ui.get('model-default').value, 'draft');
});
test('model restart and delayed responses cannot overwrite dirty drafts or unlock old-instance saves', async () => {
  let instance = 'a', settings = modelSettings(), release;
  const ui = panel((url, options) => {
    if (url.endsWith('/model-settings') && options.method === 'POST') return new Promise(resolve => { release = () => resolve([200, modelSettings(2, JSON.parse(options.body).config)]); });
    return modelResponse(url, settings, instance);
  });
  await openModels(ui); edit(ui, 'model-default', 'draft'); const saving = submitModels(ui); await flush();
  instance = 'b'; settings = modelSettings(0, modelConfig(), instance); await ui.tick(5000); release(); await saving;
  assert.equal(ui.get('model-default').value, 'draft'); assert.equal(ui.get('model-save').disabled, true);
  await submitModels(ui); assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
  await ui.get('model-reload').onclick(); assert.equal(ui.get('model-default').value, '');
});
test('candidate generation requires capability, valid fields and explicit quota consent', async () => {
  const ui = panel(url => modelResponse(url)); await openModels(ui); await submitCandidates(ui);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  configureCandidateRequest(ui); ui.get('generation-count').value = '21'; await submitCandidates(ui);
  ui.get('generation-count').value = '2'; ui.get('generation-model').value = 'bad model'; await submitCandidates(ui);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false); assert.match(ui.get('generation-message').textContent, /有效/);
  ui.get('model-default').value = 'real-default'; ui.get('generation-use-default').onclick(); assert.equal(ui.get('generation-model').value, 'real-default');
});
const generationDirectory = (instance = 'a', accounts = [
  {id: 'codex-01', provider: 'codex', status: 'available'},
  {id: 'antigravity-01', provider: 'antigravity', status: 'available'},
  {id: 'antigravity-disabled', provider: 'antigravity', status: 'disabled'}
]) => ({instance_id: instance, accounts});
const directoryOverview = (instance = 'a') => ({...modelOverview(instance), capabilities: {...modelOverview(instance).capabilities, generation_accounts: true, prompt_generation_providers: ['codex', 'antigravity']}});
function directoryResponse(url, directory = generationDirectory(), instance = 'a') {
  if (url.endsWith('/generation-accounts')) return [200, directory];
  if (url.endsWith('/overview')) return [200, directoryOverview(instance)];
  return modelResponse(url, modelSettings(1, modelConfig(), instance), instance);
}
test('generation account directory loads only on model navigation and explicit refresh without writes or quota changes', async () => {
  const ui = panel(url => directoryResponse(url));
  await ui.get('connect').onclick(); await ui.tick(5000);
  assert.equal(ui.calls.some(call => call.url.endsWith('/generation-accounts')), false);
  ui.nav.find(node => node.dataset.page === 'models').listeners.get('click')(); await flush();
  assert.equal(ui.calls.filter(call => call.url.endsWith('/generation-accounts')).length, 1);
  assert.equal(ui.get('generation-account').value, '');
  assert.equal(ui.get('metric-total').textContent, '24');
  assert.match(ui.get('generation-account-options').textContent, /Codex.*反重力.*已禁用/);
  await ui.tick(5000);
  ui.nav.find(node => node.dataset.page === 'overview').listeners.get('click')();
  ui.nav.find(node => node.dataset.page === 'models').listeners.get('click')(); await flush();
  assert.equal(ui.calls.filter(call => call.url.endsWith('/generation-accounts')).length, 1);
  await ui.get('generation-refresh-accounts').onclick();
  assert.equal(ui.calls.filter(call => call.url.endsWith('/generation-accounts')).length, 2);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('Antigravity model suggestions use its own CPA account and never populate Codex wake choices', async () => {
  const ui = panel(url => isAuthFilesList(url) ? [200, {files: [{id: 'antigravity-01', provider: 'antigravity', auth_index: 'antig-index'}]}] : url.includes('/auth-files/models?') ? [200, {models: [{id: 'antigravity-only-model'}]}] : directoryResponse(url));
  await openModels(ui); ui.get('generation-account').value = 'antigravity-01'; ui.get('generation-account').oninput();
  await ui.get('generation-refresh-models').onclick();
  assert.deepEqual(ui.get('generation-model-options').children.map(node => node.value), ['antigravity-only-model']);
  assert.equal(ui.get('generation-model').value, '');
  assert.equal(ui.get('wake-model-options').children.length, 0);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  ui.get('generation-account').value = 'codex-01'; ui.get('generation-account').oninput();
  assert.equal(ui.get('generation-model-options').children.length, 0);
});
test('Antigravity generation uses its exact selected account and model without a client provider or automatic Codex default', async () => {
  const ui = panel((url, options) => url.includes('/prompt-generations') ? [202, {instance_id: 'a', job_id: 'antig-job', phase: 'queued', candidates: []}] : directoryResponse(url));
  await openModels(ui); configureCandidateRequest(ui); ui.get('generation-account').oninput();
  ui.get('generation-model').value = 'codex-default';
  ui.get('generation-account').value = 'antigravity-01'; ui.get('generation-account').oninput();
  assert.equal(ui.get('generation-model').value, ''); assert.equal(ui.get('generation-consent').checked, false);
  assert.match(ui.get('generation-account-help').textContent, /反重力/);
  ui.get('model-default').value = 'explicit-default'; ui.get('generation-use-default').onclick();
  assert.equal(ui.get('generation-model').value, 'explicit-default'); assert.match(ui.get('generation-message').textContent, /确认.*提供方/);
  ui.get('generation-model').value = 'antigravity-fixture-model'; ui.get('generation-consent').checked = true; ui.get('generation-consent').onchange();
  assert.match(ui.get('generation-consent-label').textContent, /反重力.*额度/);
  await submitCandidates(ui); await submitCandidates(ui);
  const posts = ui.calls.filter(call => call.method === 'POST'); assert.equal(posts.length, 1);
  assert.deepEqual(JSON.parse(posts[0].body), {account_id: 'antigravity-01', model: 'antigravity-fixture-model', count: 3});
});
test('unavailable, missing and replaced generation accounts never fall back or silently permit submission', async () => {
  let directory = generationDirectory();
  const ui = panel(url => directoryResponse(url, directory)); await openModels(ui); configureCandidateRequest(ui);
  ui.get('generation-account').value = 'antigravity-disabled'; ui.get('generation-account').oninput();
  ui.get('generation-model').value = 'model'; ui.get('generation-consent').checked = true; ui.get('generation-consent').onchange();
  assert.equal(ui.get('generation-submit').disabled, true); assert.match(ui.get('generation-account-help').textContent, /已禁用/); await submitCandidates(ui);
  ui.get('generation-account').value = 'antigravity-01'; ui.get('generation-account').oninput();
  ui.get('generation-model').value = 'antig-model';
  for (const status of ['unavailable', 'binding_unavailable']) {
    directory = generationDirectory('a', [{id: 'antigravity-01', provider: 'antigravity', status}]);
    await ui.get('generation-refresh-accounts').onclick();
    assert.equal(ui.get('generation-account').value, 'antigravity-01'); assert.equal(ui.get('generation-submit').disabled, true);
  }
  directory = generationDirectory('a', []); await ui.get('generation-refresh-accounts').onclick();
  assert.match(ui.get('generation-account-help').textContent, /已移除/);
  directory = generationDirectory('a', [{id: 'antigravity-01', provider: 'codex', status: 'available'}]);
  await ui.get('generation-refresh-accounts').onclick(); assert.match(ui.get('generation-account-help').textContent, /提供方已变化/);
  ui.get('generation-consent').checked = true; await submitCandidates(ui);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  ui.get('generation-account').oninput(); assert.equal(ui.get('generation-model').value, '');
  assert.match(ui.get('generation-account-help').textContent, /Codex/);
});
test('Antigravity catalog entries remain blocked when the backend has not advertised that generation provider', async () => {
  const ui = panel(url => {
    if (url.endsWith('/overview')) { const data = directoryOverview(); delete data.capabilities.prompt_generation_providers; return [200, data]; }
    return directoryResponse(url);
  });
  await openModels(ui); configureCandidateRequest(ui); ui.get('generation-account').value = 'antigravity-01'; ui.get('generation-account').oninput();
  ui.get('generation-model').value = 'model'; ui.get('generation-consent').checked = true; ui.get('generation-consent').onchange();
  assert.equal(ui.get('generation-submit').disabled, true); assert.match(ui.get('generation-account-help').textContent, /尚不支持/); await submitCandidates(ui);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('explicit provider capabilities also gate Codex entries and legacy manual Codex input', async () => {
  for (const catalog of [true, false]) {
    const ui = panel(url => {
      if (url.endsWith('/overview')) { const data = directoryOverview(); data.capabilities.generation_accounts = catalog; data.capabilities.prompt_generation_providers = ['antigravity']; return [200, data]; }
      return directoryResponse(url);
    });
    await openModels(ui); configureCandidateRequest(ui);
    assert.equal(ui.get('generation-submit').disabled, true); assert.match(ui.get('generation-account-help').textContent, /未声明支持|尚不支持/);
    await submitCandidates(ui); assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  }
});
test('generation directory unavailable errors have a readable message and never enable manual fallback', async () => {
  const ui = panel(url => url.endsWith('/generation-accounts') ? [503, {error: 'generation_accounts_unavailable'}] : directoryResponse(url));
  await openModels(ui); configureCandidateRequest(ui);
  assert.match(ui.get('generation-directory-status').textContent, /生成账号目录暂不可用/);
  assert.equal(ui.get('generation-submit').disabled, true); await submitCandidates(ui);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('directory read retries remain read-only and keep generation blocked until the explicit account is verified', async () => {
  let resolveCatalog;
  const ui = panel(url => url.endsWith('/generation-accounts') ? new Promise(resolve => { resolveCatalog = resolve; }) : directoryResponse(url));
  await openModels(ui); configureCandidateRequest(ui);
  assert.equal(ui.get('generation-refresh-accounts').disabled, true); assert.equal(ui.get('generation-submit').disabled, true);
  await submitCandidates(ui); assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  resolveCatalog([200, generationDirectory('stale-instance')]); await flush();
  assert.match(ui.get('generation-directory-status').textContent, /失败/); assert.equal(ui.get('generation-submit').disabled, true);
  await ui.tick(5000); assert.equal(ui.calls.filter(call => call.url.endsWith('/generation-accounts')).length, 2);
  assert.equal(ui.get('generation-submit').disabled, true); await submitCandidates(ui);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  resolveCatalog([503, {error: 'storage_unavailable'}]); await flush();
  assert.equal(ui.get('generation-submit').disabled, true); assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  const success = ui.get('generation-refresh-accounts').onclick(); resolveCatalog([200, generationDirectory()]); await success;
  assert.equal(ui.get('generation-submit').disabled, false);
});
test('late catalog responses after disconnect cannot expose options or enable generation', async () => {
  let resolveCatalog;
  const ui = panel(url => url.endsWith('/generation-accounts') ? new Promise(resolve => { resolveCatalog = resolve; }) : directoryResponse(url));
  await openModels(ui); ui.get('disconnect').onclick();
  resolveCatalog([200, generationDirectory()]); await flush();
  assert.equal(ui.get('generation-account-options').children.length, 0);
  assert.equal(ui.get('generation-submit').disabled, true); assert.equal(ui.get('generation-refresh-accounts').disabled, true);
});
test('invalid directory payloads are not rendered or accepted as an implicit manual-account fallback', async () => {
  const invalid = [
    {instance_id: 'a', accounts: null},
    generationDirectory('a', [{id: 'account', provider: 'other', status: 'available'}]),
    generationDirectory('a', [{id: 'account', provider: 'codex', status: 'other'}]),
    generationDirectory('a', [{id: 'account\n', provider: 'codex', status: 'available'}]),
    generationDirectory('a', [{id: 'same', provider: 'codex', status: 'available'}, {id: 'same', provider: 'antigravity', status: 'available'}])
  ];
  for (const directory of invalid) {
    const ui = panel(url => directoryResponse(url, directory)); await openModels(ui); configureCandidateRequest(ui);
    assert.equal(ui.get('generation-account-options').children.length, 0); assert.equal(ui.get('generation-submit').disabled, true);
    assert.match(ui.get('generation-directory-status').textContent, /失败/); await submitCandidates(ui);
    assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  }
});
test('typing through partial account IDs still clears a model when changing the selected provider', async () => {
  const ui = panel(url => directoryResponse(url)); await openModels(ui);
  ui.get('generation-account').value = 'antigravity-01'; ui.get('generation-account').oninput();
  ui.get('generation-model').value = 'antig-model';
  ui.get('generation-account').value = 'codex-'; ui.get('generation-account').oninput();
  ui.get('generation-account').value = 'codex-01'; ui.get('generation-account').oninput();
  assert.equal(ui.get('generation-model').value, ''); assert.match(ui.get('generation-account-help').textContent, /Codex/);
});
test('catalog responses from an earlier backend cannot override a newly observed instance', async () => {
  let instance = 'a', resolveCatalog;
  const ui = panel(url => url.endsWith('/generation-accounts') ? new Promise(resolve => { resolveCatalog = resolve; }) : directoryResponse(url, generationDirectory(instance), instance));
  await openModels(ui); instance = 'b'; await ui.tick(5000);
  resolveCatalog([200, generationDirectory('a')]); await flush();
  assert.equal(ui.get('generation-account-options').children.length, 0); assert.equal(ui.get('generation-submit').disabled, true);
  await ui.tick(5000); resolveCatalog([200, generationDirectory('b')]); await flush();
  assert.equal(ui.get('generation-account-options').children.length, 3);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('catalog refresh never clears unknown generation state, unlocks fields or creates another request key', async () => {
  const ui = panel((url, options) => url.includes('/prompt-generations') ? [200, {instance_id: 'a', job_id: 'unknown-antig', phase: 'unknown', candidates: []}] : directoryResponse(url));
  await openModels(ui); configureCandidateRequest(ui);
  await submitCandidates(ui); assert.equal(ui.get('generation-fields').disabled, true);
  await ui.get('generation-refresh-accounts').onclick();
  assert.equal(ui.get('generation-fields').disabled, true); assert.equal(ui.get('generation-submit').disabled, true);
  assert.match(ui.get('generation-message').textContent, /未知/);
  ui.get('generation-account').value = 'antigravity-01'; ui.get('generation-account').oninput();
  assert.equal(ui.get('generation-fields').disabled, true); await submitCandidates(ui); await ui.get('generation-verify').onclick();
  assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
  assert.equal(ui.calls.filter(call => call.url.includes('/prompt-generations?job_id=')).length, 1);
});
test('catalog refresh after lost generation acknowledgement preserves the original verification key and body', async () => {
  let submissions = 0;
  const ui = panel((url, options) => {
    if (url.includes('/prompt-generations')) {
      if (++submissions === 1) throw new Error('lost acknowledgement');
      return [202, {instance_id: 'a', job_id: 'verified-original', phase: 'queued', candidates: []}];
    }
    return directoryResponse(url);
  });
  await openModels(ui); configureCandidateRequest(ui); await submitCandidates(ui);
  await ui.get('generation-refresh-accounts').onclick();
  ui.get('generation-account').value = 'antigravity-01'; ui.get('generation-model').value = 'changed';
  await ui.get('generation-verify').onclick();
  const posts = ui.calls.filter(call => call.method === 'POST'); assert.equal(posts.length, 2);
  assert.equal(posts[0].body, posts[1].body); assert.equal(posts[0].headers['Idempotency-Key'], posts[1].headers['Idempotency-Key']);
});
test('legacy generation keeps manual Codex entry and never fetches an unsupported directory', async () => {
  const ui = panel(url => modelResponse(url)); await openModels(ui); configureCandidateRequest(ui);
  assert.match(ui.get('generation-account-help').textContent, /旧版.*Codex/);
  assert.equal(ui.get('generation-refresh-accounts').disabled, true);
  await ui.get('generation-refresh-accounts').onclick(); assert.equal(ui.calls.some(call => call.url.endsWith('/generation-accounts')), false);
});
test('candidate generation submits exactly once, polls reads and stages only explicitly selected candidates', async () => {
  let phase = 'queued';
  const ui = panel((url, options) => {
    if (url.includes('/prompt-generations')) return [options.method === 'POST' ? 202 : 200, {...view(), job_id: 'gen-one', phase, candidates: phase === 'completed' ? ['你好', '<img src=x onerror=alert(1)>', '再见'] : []}];
    return modelResponse(url);
  });
  await openModels(ui); configureCandidateRequest(ui); await submitCandidates(ui);
  assert.equal(ui.get('generation-fields').disabled, true); await submitCandidates(ui);
  phase = 'running'; await ui.tick(5000); phase = 'completed'; await ui.tick(5000);
  const posts = ui.calls.filter(call => call.method === 'POST'); assert.equal(posts.length, 1);
  assert.deepEqual(JSON.parse(posts[0].body), {account_id: 'codex-01', model: 'actual-model', count: 3});
  assert.equal(posts[0].headers['Idempotency-Key'], 'fixture-idempotency-key');
  assert.equal(ui.get('generation-results').hidden, false); assert.equal(ui.get('model-phrases').value, '');
  const first = ui.get('generation-candidates').children[1].children[0]; first.checked = true; first.onchange(); ui.get('generation-apply').onclick();
  assert.equal(ui.get('model-phrases').value, '<img src=x onerror=alert(1)>'); assert.equal(ui.get('model-save').disabled, false);
  assert.match(ui.get('generation-message').textContent, /尚未保存/); assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
  assert.equal(ui.get('generation-candidates').children[1].children[1].children.length, 0);
});
test('candidate all-select and navigation preserve results without implicitly applying or saving them', async () => {
  const ui = panel((url, options) => url.includes('/prompt-generations') ? [200, {...view(), job_id: 'gen-two', phase: 'completed', candidates: ['第一句', '第二句']}] : modelResponse(url));
  await openModels(ui); configureCandidateRequest(ui); await submitCandidates(ui);
  ui.nav.find(node => node.dataset.page === 'overview').listeners.get('click')(); ui.nav.find(node => node.dataset.page === 'models').listeners.get('click')(); await flush();
  assert.equal(ui.get('generation-results').hidden, false); assert.equal(ui.get('model-phrases').value, '');
  ui.get('generation-select-all').onclick(); ui.get('generation-apply').onclick();
  assert.equal(ui.get('model-phrases').value, '第一句\n第二句'); assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
});
test('candidate checkboxes keep their nodes and keyboard-toggle handlers through repeated renders', async () => {
  const ui = panel(url => url.includes('/prompt-generations') ? [200, {...view(), job_id: 'stable-candidates', phase: 'completed', candidates: ['第一句', '第二句']}] : modelResponse(url));
  await openModels(ui); configureCandidateRequest(ui); await submitCandidates(ui);
  const label = ui.get('generation-candidates').children[0], checkbox = label.children[0];
  checkbox.checked = true; checkbox.onchange();
  assert.equal(ui.get('generation-candidates').children[0], label);
  assert.equal(label.children[0], checkbox);
  await ui.tick(5000);
  assert.equal(label.children[0], checkbox); assert.equal(checkbox.checked, true);
  checkbox.checked = false; checkbox.onchange();
  assert.equal(ui.get('generation-apply').disabled, true);
  checkbox.checked = true; checkbox.onchange(); ui.get('generation-apply').onclick();
  assert.equal(ui.get('model-phrases').value, '第一句');
  assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
});
test('lost generation acknowledgement never automatically retries and explicit verification keeps the exact key and body', async () => {
  let posts = 0;
  const ui = panel((url, options) => {
    if (url.includes('/prompt-generations')) {
      if (++posts === 1) throw new Error('lost acknowledgement');
      return [202, {...view(), job_id: 'gen-original', phase: 'queued', candidates: []}];
    }
    return modelResponse(url);
  });
  await openModels(ui); configureCandidateRequest(ui); await submitCandidates(ui); await ui.tick(5000);
  assert.equal(posts, 1); assert.equal(ui.get('generation-verify').hidden, false); assert.equal(ui.get('generation-submit').disabled, true);
  ui.get('generation-account').value = 'different-account'; ui.get('generation-model').value = 'different-model'; await submitCandidates(ui);
  assert.equal(posts, 1); await ui.get('generation-verify').onclick(); assert.equal(posts, 2);
  const requests = ui.calls.filter(call => call.method === 'POST');
  assert.equal(requests[0].body, requests[1].body); assert.equal(requests[0].headers['Idempotency-Key'], requests[1].headers['Idempotency-Key']);
  assert.match(ui.get('generation-message').textContent, /任务已接受/);
});
test('unknown generation results can only be read and never resent or replaced by a new request', async () => {
  const ui = panel((url, options) => url.includes('/prompt-generations') ? [200, {...view(), job_id: 'gen-unknown', phase: 'unknown', candidates: []}] : modelResponse(url));
  await openModels(ui); configureCandidateRequest(ui); await submitCandidates(ui);
  assert.equal(ui.get('generation-submit').disabled, true); assert.match(ui.get('generation-message').textContent, /可能已消耗/);
  await submitCandidates(ui); await ui.get('generation-verify').onclick(); await ui.tick(5000);
  assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
  assert.equal(ui.calls.filter(call => call.url.includes('/prompt-generations?job_id=')).length, 1);
});
test('generation task read failures retry only GET and unavailable or rejected backends do not fabricate candidates', async () => {
  let polls = 0;
  const ui = panel((url, options) => {
    if (url.includes('/prompt-generations')) {
      if (options.method === 'POST') return [202, {...view(), job_id: 'gen-retry', phase: 'queued', candidates: []}];
      if (++polls === 1) throw new Error('temporary read error');
      return [200, {...view(), job_id: 'gen-retry', phase: 'failed', error_code: 'quota_authentication_failed', candidates: []}];
    }
    return modelResponse(url);
  });
  await openModels(ui); configureCandidateRequest(ui); await submitCandidates(ui); await ui.tick(5000);
  assert.match(ui.get('generation-message').textContent, /仅读取|读取生成任务失败/); await ui.tick(5000);
  assert.equal(ui.get('generation-results').hidden, true); assert.equal(ui.get('generation-consent').checked, false);
  assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
  const rejected = panel((url, options) => url.includes('/prompt-generations') ? [503, {error: 'prompt_generation_unavailable'}] : modelResponse(url));
  await openModels(rejected); configureCandidateRequest(rejected); await submitCandidates(rejected);
  assert.equal(rejected.get('generation-results').hidden, true); assert.match(rejected.get('generation-message').textContent, /未提供/);
  assert.equal(rejected.calls.filter(call => call.method === 'POST').length, 1);
});
test('a backend restart prevents uncertain generation intents from being posted to a new instance', async () => {
  let instance = 'a';
  const ui = panel((url, options) => {
    if (url.includes('/prompt-generations')) throw new Error('unknown acceptance');
    return modelResponse(url, modelSettings(1, modelConfig(), instance), instance);
  });
  await openModels(ui); configureCandidateRequest(ui); await submitCandidates(ui); instance = 'b'; await ui.tick(5000);
  assert.equal(ui.get('generation-verify').disabled, true); assert.match(ui.get('generation-message').textContent, /实例已更换/);
  await ui.get('generation-verify').onclick(); await submitCandidates(ui);
  assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
});
test('failed verification and storage errors cannot release an uncertain generation for a fresh request', async () => {
  let attempts = 0;
  const ui = panel((url, options) => {
    if (url.includes('/prompt-generations')) {
      attempts++;
      return attempts === 1 ? [503, {error: 'storage_unavailable'}] : [409, {error: 'idempotency_conflict'}];
    }
    return modelResponse(url);
  });
  await openModels(ui); configureCandidateRequest(ui); await submitCandidates(ui);
  assert.equal(ui.get('generation-submit').disabled, true); await ui.get('generation-verify').onclick();
  assert.equal(ui.get('generation-submit').disabled, true); assert.equal(ui.get('generation-verify').hidden, false);
  configureCandidateRequest(ui); await submitCandidates(ui); assert.equal(attempts, 2);
  const writes = ui.calls.filter(call => call.method === 'POST'); assert.equal(writes[0].body, writes[1].body);
  assert.equal(writes[0].headers['Idempotency-Key'], writes[1].headers['Idempotency-Key']);
});
test('missing generation jobs become read-only unknown results and cannot be regenerated automatically', async () => {
  const ui = panel((url, options) => url.includes('/prompt-generations') ? options.method === 'POST' ? [202, {...view(), job_id: 'gone', phase: 'queued', candidates: []}] : [404, {error: 'not_found'}] : modelResponse(url));
  await openModels(ui); configureCandidateRequest(ui); await submitCandidates(ui); await ui.tick(5000);
  assert.match(ui.get('generation-message').textContent, /可能已消耗/); assert.equal(ui.get('generation-submit').disabled, true);
  const reads = ui.calls.filter(call => call.url.includes('/prompt-generations?')).length; await ui.tick(5000);
  assert.equal(ui.calls.filter(call => call.url.includes('/prompt-generations?')).length, reads);
  await ui.get('generation-verify').onclick(); assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
});
test('disconnecting an in-flight model save requires explicit verification after reconnect', async () => {
  let release;
  const ui = panel((url, options) => {
    if (url.endsWith('/model-settings') && options.method === 'POST') return new Promise(resolve => { release = () => resolve([200, modelSettings(2, JSON.parse(options.body).config)]); });
    return modelResponse(url);
  });
  await openModels(ui); edit(ui, 'model-default', 'pending'); const pending = submitModels(ui); await flush();
  ui.get('disconnect').onclick(); ui.get('key').value = 'fixture-key'; await ui.get('connect').onclick(); release(); await pending;
  assert.equal(ui.get('model-default').value, 'pending'); assert.equal(ui.get('model-save').disabled, true);
  await submitModels(ui); assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
  await ui.get('model-reload').onclick(); assert.equal(ui.get('model-default').value, '');
});
test('model and candidate writes never automatically retry after authentication expires', async () => {
  for (const candidate of [false, true]) {
    const ui = panel((url, options) => options.method === 'POST' ? [401, {error: 'unauthorized'}] : modelResponse(url));
    await openModels(ui);
    if (candidate) { configureCandidateRequest(ui); await submitCandidates(ui); }
    else { edit(ui, 'model-default', 'draft'); await submitModels(ui); }
    assert.equal(ui.get('login-section').hidden, false); assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
    assert.equal(ui.get(candidate ? 'generation-submit' : 'model-save').disabled, true);
  }
});

const {wakeDefaults, wakeConfigDraft, validateWakeDraft} = require('../../../internal/v2/daemon/web/panel.js');
const wakeConfig = overrides => ({...wakeDefaults, random_delay: {...wakeDefaults.random_delay}, allowed_hours: [...wakeDefaults.allowed_hours], ...overrides});
const wakeSettings = (revision = 1, config = wakeConfig(), instance = 'a') => ({...view(instance, 20 + revision), revision, config});
const wakeOverview = (instance = 'a', capabilities = {}) => ({...overview(), ...view(instance, 20), capabilities: {quota_query: true, model_settings: true, model_execution: true, wake_settings: true, automatic_wake: true, ...capabilities}});
function wakeResponse(url, settings = wakeSettings(), instance = 'a') {
  if (url.endsWith('/overview')) return [200, wakeOverview(instance)];
  if (url.endsWith('/wake-settings')) return [200, settings];
  if (url.includes('/wake-jobs?')) return [200, {...view(instance, 20), jobs: []}];
  return modelResponse(url, modelSettings(1, modelConfig(), instance), instance);
}
const submitWakeSettings = ui => ui.get('wake-settings-form').onsubmit({preventDefault() {}});
const submitWake = ui => ui.get('wake-manual-form').onsubmit({preventDefault() {}});
async function openWake(ui) {
  await ui.get('connect').onclick(); ui.nav.find(node => node.dataset.page === 'wake').listeners.get('click')(); await flush();
}
test('background wake reads do not disable the editor or overwrite in-progress typing', async () => {
  let reads = 0, release;
  const ui = panel(url => url.endsWith('/wake-settings') && ++reads > 1 ? new Promise(resolve => { release = () => resolve([200, wakeSettings()]); }) : wakeResponse(url));
  await openWake(ui); edit(ui, 'wake-per-user', '0.5');
  const pending = ui.tick(5000); await flush();
  assert.equal(ui.get('wake-settings-fields').disabled, false);
  edit(ui, 'wake-per-user', '0.75'); release(); await pending;
  assert.equal(ui.get('wake-per-user').value, '0.75');
  assert.equal(ui.get('wake-settings-fields').disabled, false);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
function configureWakeRequest(ui, account = 'codex-01') {
  ui.get('wake-account').value = account; ui.get('wake-manual-consent').checked = true; ui.get('wake-manual-consent').onchange();
}
test('wake policy validation mirrors float capacity, interval, timezone and opt-in safety limits', () => {
  const draft = wakeConfigDraft(wakeConfig()); assert.deepEqual(validateWakeDraft(draft).errors, {});
  for (const perUser of ['0', '0.5', '100']) assert.equal(validateWakeDraft({...draft, perUser}).errors.perUser, undefined);
  for (const perUser of ['', 'Infinity', 'NaN', '-1', '100.1']) assert.ok(validateWakeDraft({...draft, perUser}).errors.perUser);
  assert.deepEqual(validateWakeDraft({...draft, allowed: '', dailyTarget: '0'}).config.allowed_hours, []);
  assert.equal(validateWakeDraft({...draft, allowed: '23:00-04:00, 08:00-12:00', dailyWindow: '23:00-24:00'}).errors.allowed, undefined);
  assert.ok(validateWakeDraft({...draft, allowed: '23:00-04:00, 03:00-05:00'}).errors.allowed);
  for (const dailyWindow of ['23:00-01:00', '', '08:00-08:00', '08:00-09:00, 10:00-11:00']) assert.ok(validateWakeDraft({...draft, dailyWindow}).errors.dailyWindow);
  assert.ok(validateWakeDraft({...draft, dailyTarget: '3', maximum: '2'}).errors.dailyTarget);
  assert.ok(validateWakeDraft({...draft, maximum: '0'}).errors.maximum);
  assert.ok(validateWakeDraft({...draft, enabled: true}).errors.enabled);
  assert.deepEqual(validateWakeDraft({...draft, enabled: true, weekly: true}).errors, {});
  assert.ok(validateWakeDraft({...draft, timezone: 'Local'}).errors.timezone);
  assert.ok(validateWakeDraft({...draft, delayMin: '60', delayMax: '5'}).errors.delayMax);
});
test('wake reads are capability gated, defaults stay off and opening or refreshing never submits work', async () => {
  const legacy = panel(basic); await openWake(legacy);
  assert.equal(legacy.calls.some(call => call.url.includes('/wake-')), false);
  assert.equal(legacy.get('auto-wake').disabled, true); assert.equal(legacy.get('wake-manual-fields').disabled, true);
  const ui = panel(url => wakeResponse(url)); await ui.get('connect').onclick();
  assert.equal(ui.calls.filter(call => call.url.endsWith('/wake-settings')).length, 1);
  assert.equal(ui.calls.filter(call => call.url.endsWith('/wake-jobs?limit=20')).length, 1);
  assert.equal(ui.get('auto-wake').checked, false); assert.equal(ui.get('auto-wake').disabled, false);
  ui.nav.find(node => node.dataset.page === 'wake').listeners.get('click')(); await flush(); await ui.get('wake-history-refresh').onclick();
  assert.equal(ui.get('wake-enabled').checked, false); assert.equal(ui.get('wake-manual-submit').disabled, true);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('idle overview polls only overview and tasks, then retries changed resources on return', async () => {
  let settingsRevision = 0, historyRevision = 0, schedulingRevision = 0, failHistory = false;
  const ui = panel(url => {
    if (url.endsWith('/overview')) return [200, {...wakeOverview(), accounts_revision: 20, wake_settings_revision: settingsRevision, wake_history_revision: historyRevision, scheduling_revision: schedulingRevision}];
    if (url.includes('/accounts?')) return [200, accountPage(20)];
    if (url.endsWith('/scheduling')) return [200, {...view('a', 20), revision: schedulingRevision, config: schedulingFixture()}];
    if (url.endsWith('/wake-settings')) return [200, wakeSettings(settingsRevision)];
    if (url.includes('/wake-jobs?limit=')) return failHistory ? [503, {error: 'storage_unavailable'}] : [200, {...view('a', 20), wake_history_revision: historyRevision, jobs: []}];
    return wakeResponse(url);
  }, {mockScheduling: true});
  const counts = () => ['/wake-settings', '/wake-jobs?limit=20', '/scheduling'].map(path => ui.calls.filter(call => call.url.endsWith(path)).length);
  await ui.get('connect').onclick();
  const initialReads = ui.calls.length;
  for (let i = 0; i < 12; i++) await ui.tick(5000);
  assert.equal(ui.calls.length - initialReads, 24);
  assert.deepEqual(counts(), [1, 1, 1]);
  ui.nav.find(node => node.dataset.page === 'diagnostics').listeners.get('click')();
  settingsRevision++; historyRevision++; schedulingRevision++;
  await ui.tick(5000);
  assert.deepEqual(counts(), [1, 1, 1]);
  failHistory = true;
  ui.nav.find(node => node.dataset.page === 'overview').listeners.get('click')(); await flush();
  assert.deepEqual(counts(), [2, 2, 2]);
  failHistory = false;
  await ui.tick(5000);
  assert.deepEqual(counts(), [2, 3, 2]);
  await ui.tick(5000);
  assert.deepEqual(counts(), [2, 3, 2]);
  await ui.get('refresh').onclick();
  assert.deepEqual(counts(), [3, 4, 3]);
  assert.equal(mutations(ui).length, 0);
});
test('unchanged wake polling preserves consent but changed rules and explicit reload clear it', async () => {
  let settings = wakeSettings();
  const ui = panel(url => wakeResponse(url, settings)); await openWake(ui);
  ui.get('wake-settings-consent').checked = true; ui.get('wake-settings-consent').onchange();
  await ui.tick(5000); assert.equal(ui.get('wake-settings-consent').checked, true);
  settings = wakeSettings(2, wakeConfig({accounts_per_user: 0.5}));
  await ui.tick(5000); assert.equal(ui.get('wake-settings-consent').checked, false);
  ui.get('wake-settings-consent').checked = true;
  await ui.get('wake-settings-reload').onclick();
  assert.equal(ui.get('wake-settings-consent').checked, false);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('background wake reads stay quiet and do not reopen dismissed history toasts', async () => {
  const ui = panel(url => wakeResponse(url)); await openWake(ui);
  assert.equal(ui.get('toast-region').children.length, 0);
  await ui.tick(5000); assert.equal(ui.get('toast-region').children.length, 0);
  await ui.get('wake-history-refresh').onclick();
  assert.equal(ui.get('wake-history-message').parentNode.parentNode, ui.get('toast-region'));
  await ui.tick(4500); assert.equal(ui.get('wake-history-message').hidden, true);
  await ui.tick(5000); assert.equal(ui.get('wake-history-message').hidden, true);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('model typing and background reads stay quiet and preserve the last save acknowledgement', async () => {
  let settings = modelSettings();
  const ui = panel((url, options) => {
    if (url.endsWith('/model-settings') && options.method === 'POST') {
      settings = modelSettings(2, JSON.parse(options.body).config); return [200, settings];
    }
    return modelResponse(url, settings);
  });
  await openModels(ui);
  assert.equal(ui.get('toast-region').children.length, 0);
  edit(ui, 'model-default', 'registered-test-model');
  await ui.tick(5000); assert.equal(ui.get('toast-region').children.length, 0);
  await submitModels(ui);
  assert.equal(ui.get('model-message').parentNode.dataset.tone, 'success');
  const acknowledged = ui.get('model-message').textContent;
  await ui.tick(5000); assert.equal(ui.get('model-message').textContent, acknowledged);
  await ui.tick(4500); assert.equal(ui.get('model-message').hidden, true);
  await ui.tick(5000); assert.equal(ui.get('model-message').hidden, true);
});
test('reading historical wake results does not disable an unrelated manual account draft', async () => {
  let release;
  const job = {...view(), job_id: 'historic', account_id: 'historic-account', phase: 'completed'};
  const ui = panel(url => url.includes('/wake-jobs?job_id=') ? new Promise(resolve => { release = () => resolve([200, job]); }) : url.includes('/wake-jobs?limit=') ? [200, {...view(), jobs: [job]}] : wakeResponse(url));
  await openWake(ui); ui.get('wake-account').value = 'new-draft';
  const card = ui.get('wake-history').children[0], button = card.children.at(-1);
  const reading = button.onclick(); await flush();
  assert.equal(ui.get('wake-history').children[0], card);
  assert.equal(card.children.at(-1), button);
  assert.equal(ui.get('wake-manual-fields').disabled, false);
  assert.equal(ui.get('wake-manual-submit').disabled, true);
  release(); await reading;
  assert.equal(ui.get('wake-account').value, 'new-draft');
  assert.equal(card.children.at(-1), button);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('wake opt-in requires a rule and separate spend consent; saving uses only wake revision and config', async () => {
  let settings = wakeSettings();
  const ui = panel((url, options) => {
    if (url.endsWith('/wake-settings') && options.method === 'POST') { settings = wakeSettings(2, JSON.parse(options.body).config); return [200, settings]; }
    return wakeResponse(url, settings);
  });
  await openWake(ui); edit(ui, 'wake-enabled', true); await submitWakeSettings(ui);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  edit(ui, 'wake-five-hour', true); await submitWakeSettings(ui); assert.equal(ui.get('wake-settings-save').disabled, true);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  ui.get('wake-settings-consent').checked = true; ui.get('wake-settings-consent').onchange();
  assert.equal(ui.get('wake-settings-save').disabled, false); await submitWakeSettings(ui);
  const posts = ui.calls.filter(call => call.method === 'POST'); assert.equal(posts.length, 1); assert.ok(posts[0].url.endsWith('/wake-settings'));
  assert.deepEqual(JSON.parse(posts[0].body), {revision: 1, config: wakeConfig({enabled: true, on_five_hour_reset: true})});
  assert.equal(ui.get('wake-settings-consent').checked, false); assert.equal(ui.get('auto-wake').checked, true);
  assert.equal(ui.calls.some(call => /prompt-generations|\/wake-jobs$|\/jobs$/.test(call.url)), false);
});
test('editing any enabled wake draft clears spend consent while disabled rules save without consent', async () => {
  const ui = panel((url, options) => url.endsWith('/wake-settings') && options.method === 'POST' ? [200, wakeSettings(2, JSON.parse(options.body).config)] : wakeResponse(url));
  await openWake(ui); ui.get('wake-settings-consent').checked = true; edit(ui, 'wake-per-user', '0.5');
  assert.equal(ui.get('wake-settings-consent').checked, false); assert.equal(ui.get('wake-settings-save').disabled, false);
  await submitWakeSettings(ui); assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
});
test('overview auto wake directly saves only the saved enabled flag and preserves the independent editor draft', async () => {
  let settings = wakeSettings(1, wakeConfig({on_five_hour_reset: true}));
  const ui = panel((url, options) => {
    if (url.endsWith('/wake-settings') && options.method === 'POST') { settings = wakeSettings(settings.revision + 1, JSON.parse(options.body).config); return [200, settings]; }
    return wakeResponse(url, settings);
  });
  await openWake(ui); edit(ui, 'wake-per-user', '0.5');
  ui.nav.find(node => node.dataset.page === 'overview').listeners.get('click')();
  ui.get('auto-wake').checked = true; await ui.get('auto-wake').onchange();
  assert.equal(ui.get('auto-wake').checked, false); assert.match(ui.get('wake-overview-message').textContent, /确认/);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  ui.get('wake-overview-consent').checked = true; ui.get('auto-wake').checked = true; await ui.get('auto-wake').onchange();
  assert.equal(settings.config.enabled, true); assert.equal(settings.config.accounts_per_user, 1); assert.equal(ui.get('wake-per-user').value, '0.5');
  assert.equal(ui.panels.find(node => node.dataset.view === 'overview').hidden, false); assert.equal(ui.get('wake-overview-consent').checked, false);
  ui.get('auto-wake').checked = false; await ui.get('auto-wake').onchange();
  assert.equal(settings.config.enabled, false); assert.equal(ui.get('wake-per-user').value, '0.5');
  assert.equal(ui.calls.filter(call => call.method === 'POST').length, 2);
});
test('automatic wake spend notice is acknowledged once across toggles, edits and reloads within one CPA mount', async () => {
  const storage = {}; let settings = wakeSettings(1, wakeConfig({on_five_hour_reset: true}));
  const response = (url, options) => {
    if (url.endsWith('/wake-settings') && options.method === 'POST') { settings = wakeSettings(settings.revision + 1, JSON.parse(options.body).config); return [200, settings]; }
    return wakeResponse(url, settings);
  };
  const ui = panel(response, {storage}); await openWake(ui);
  assert.equal(ui.get('wake-overview-consent-row').hidden, true);
  ui.get('auto-wake').checked = true; await ui.get('auto-wake').onchange();
  assert.equal(ui.get('wake-overview-consent-row').hidden, false); assert.equal(mutations(ui).length, 0);
  ui.get('wake-overview-consent').checked = true; await ui.get('wake-overview-consent').onchange();
  assert.equal(settings.config.enabled, true); assert.equal(ui.get('wake-overview-consent-row').hidden, true);
  ui.get('auto-wake').checked = false; await ui.get('auto-wake').onchange();
  ui.get('auto-wake').checked = true; await ui.get('auto-wake').onchange(); assert.equal(settings.config.enabled, true);
  edit(ui, 'wake-per-user', '0.5'); assert.equal(ui.get('wake-settings-consent-row').hidden, true);
  assert.equal(ui.get('wake-settings-save').disabled, false); await submitWakeSettings(ui);
  const restored = panel(response, {storage}); await openWake(restored);
  assert.equal(restored.get('wake-overview-consent-row').hidden, true);
  restored.get('auto-wake').checked = false; await restored.get('auto-wake').onchange();
  restored.get('auto-wake').checked = true; await restored.get('auto-wake').onchange(); assert.equal(settings.config.enabled, true);
  const other = panel(response, {storage, location: {...location, pathname: '/other' + location.pathname}}); await openWake(other);
  edit(other, 'wake-per-user', '0.75'); assert.equal(other.get('wake-settings-consent-row').hidden, false);
  assert.equal(other.get('wake-settings-save').disabled, true);
});
test('automatic wake acknowledgement lasts for the page when browser storage is blocked', async () => {
  let settings = wakeSettings(1, wakeConfig({on_five_hour_reset: true}));
  const ui = panel((url, options) => {
    if (url.endsWith('/wake-settings') && options.method === 'POST') { settings = wakeSettings(settings.revision + 1, JSON.parse(options.body).config); return [200, settings]; }
    return wakeResponse(url, settings);
  }, {storageBlocked: true});
  await openWake(ui); ui.get('auto-wake').checked = true; await ui.get('auto-wake').onchange();
  ui.get('wake-overview-consent').checked = true; await ui.get('wake-overview-consent').onchange();
  ui.get('auto-wake').checked = false; await ui.get('auto-wake').onchange();
  ui.get('auto-wake').checked = true; await ui.get('auto-wake').onchange();
  assert.equal(settings.config.enabled, true); assert.equal(mutations(ui).length, 3);
  assert.equal(ui.get('wake-overview-consent-row').hidden, true);
});
test('overview refuses enabling an empty rule set and settings capability alone cannot authorize execution', async () => {
  const ui = panel(url => url.endsWith('/overview') ? [200, wakeOverview('a', {model_execution: false})] : wakeResponse(url));
  await openWake(ui); assert.equal(ui.get('auto-wake').disabled, true); assert.equal(ui.get('wake-enabled').disabled, true);
  assert.equal(ui.get('wake-manual-fields').disabled, true); assert.equal(ui.get('wake-manual-submit').disabled, true);
  edit(ui, 'wake-enabled', true); edit(ui, 'wake-five-hour', true); ui.get('wake-settings-consent').checked = true; await submitWakeSettings(ui);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  const empty = panel(url => wakeResponse(url)); await openWake(empty);
  empty.get('wake-overview-consent').checked = true; empty.get('auto-wake').checked = true; await empty.get('auto-wake').onchange();
  assert.equal(empty.get('auto-wake').checked, false); assert.match(empty.get('wake-overview-message').textContent, /至少开启/);
  assert.equal(empty.calls.some(call => call.method === 'POST'), false);
});
test('pending wake settings saves lock controls and conflicts require explicit GET verification without automatic retry', async () => {
  let release, posts = 0;
  const ui = panel((url, options) => {
    if (url.endsWith('/wake-settings') && options.method === 'POST') { posts++; return new Promise(resolve => { release = resolve; }); }
    return wakeResponse(url);
  });
  await openWake(ui); edit(ui, 'wake-per-user', '0.5'); const pending = submitWakeSettings(ui); await flush();
  assert.equal(ui.get('wake-settings-fields').disabled, true); assert.equal(ui.get('auto-wake').disabled, true); await submitWakeSettings(ui);
  release([409, {error: 'wake_settings_conflict'}]); await pending;
  assert.equal(ui.get('wake-per-user').value, '0.5'); assert.equal(ui.get('wake-settings-save').disabled, true); assert.equal(ui.get('auto-wake').disabled, true);
  await ui.tick(5000); await submitWakeSettings(ui); assert.equal(posts, 1);
  await ui.get('wake-settings-reload').onclick(); assert.equal(ui.get('wake-per-user').value, '1'); assert.equal(ui.get('wake-settings-conflict').hidden, true);
});
test('lost wake settings acknowledgements never retry; overview GET verification preserves dirty rule drafts', async () => {
  let settings = wakeSettings(1, wakeConfig({on_weekly_reset: true}));
  const ui = panel((url, options) => {
    if (url.endsWith('/wake-settings') && options.method === 'POST') { settings = wakeSettings(2, JSON.parse(options.body).config); throw new Error('lost ack'); }
    return wakeResponse(url, settings);
  });
  await openWake(ui); edit(ui, 'wake-per-user', '0.25');
  ui.get('wake-overview-consent').checked = true; ui.get('auto-wake').checked = true; await ui.get('auto-wake').onchange();
  assert.equal(ui.get('auto-wake').checked, false); assert.equal(ui.get('wake-per-user').value, '0.25');
  await ui.tick(5000); assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
  await ui.get('wake-overview-reload').onclick(); assert.equal(ui.get('auto-wake').checked, true); assert.equal(ui.get('wake-per-user').value, '0.25');
  assert.equal(ui.get('wake-settings-save').disabled, true); assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
});
test('wake draft polling preserves dirty configuration and marks concurrent saved changes as conflicts', async () => {
  let settings = wakeSettings(); const ui = panel(url => wakeResponse(url, settings)); await openWake(ui);
  edit(ui, 'wake-per-user', '0.5'); await ui.tick(5000); assert.equal(ui.get('wake-per-user').value, '0.5');
  settings = wakeSettings(2, wakeConfig({accounts_per_user: 2})); await ui.tick(5000);
  assert.equal(ui.get('wake-per-user').value, '0.5'); assert.equal(ui.get('wake-settings-conflict').hidden, false);
  assert.equal(ui.get('wake-settings-save').disabled, true); assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('manual wake requires explicit spend consent, validates account and posts only its ID once', async () => {
  const ui = panel((url, options) => url.endsWith('/wake-jobs') && options.method === 'POST' ? [202, {...view(), job_id: 'manual-one', phase: 'checking'}] : wakeResponse(url));
  await openWake(ui); await submitWake(ui); assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  configureWakeRequest(ui, ''); await submitWake(ui); configureWakeRequest(ui, 'bad\naccount'); await submitWake(ui);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  configureWakeRequest(ui); await submitWake(ui); await submitWake(ui);
  const posts = ui.calls.filter(call => call.method === 'POST'); assert.equal(posts.length, 1);
  assert.deepEqual(JSON.parse(posts[0].body), {account_id: 'codex-01'}); assert.ok(posts[0].headers['Idempotency-Key']);
  assert.equal(ui.get('wake-manual-fields').disabled, false); assert.equal(ui.get('wake-manual-submit').disabled, true); assert.match(ui.get('wake-manual-message').textContent, /查询并核实/);
});
test('manual wake reads each real execution phase and permits a new intent only after a known terminal result and new consent', async () => {
  let phase = 'queued';
  const ui = panel((url, options) => url.startsWith('/v0/management/codex-window-refresh/v2/wake-jobs') ? url.includes('?limit=') ? [200, {...view(), jobs: []}] : [200, {...view(), job_id: 'phase-job', account_id: 'codex-01', reason: 'manual', phase}] : wakeResponse(url));
  await openWake(ui); configureWakeRequest(ui); await submitWake(ui);
  for (phase of ['checking', 'prepared', 'sending', 'verifying']) {
    await ui.get('wake-history').children[0].children.at(-1).onclick(); assert.equal(ui.get('wake-manual-fields').disabled, false); assert.equal(ui.get('wake-manual-submit').disabled, true);
    assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
  }
  phase = 'completed'; await ui.get('wake-history').children[0].children.at(-1).onclick();
  assert.equal(ui.get('wake-manual-fields').disabled, false); assert.equal(ui.get('wake-manual-consent').checked, false);
  await submitWake(ui); assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
});
test('manual wake lost acknowledgement verifies the exact original key and account without automatic POST retry', async () => {
  let posts = 0;
  const ui = panel((url, options) => {
    if (url.endsWith('/wake-jobs') && options.method === 'POST') { if (++posts === 1) throw new Error('lost acknowledgement'); return [202, {...view(), job_id: 'verified-wake', phase: 'prepared'}]; }
    return wakeResponse(url);
  });
  await openWake(ui); configureWakeRequest(ui); await submitWake(ui); await ui.tick(5000);
  assert.equal(posts, 1); assert.equal(ui.get('wake-manual-fields').disabled, false); assert.equal(ui.get('wake-manual-submit').disabled, true); assert.equal(ui.get('wake-manual-verify').hidden, false);
  ui.get('wake-account').value = 'replacement'; await submitWake(ui); assert.equal(posts, 1);
  await ui.get('wake-manual-verify').onclick(); const writes = ui.calls.filter(call => call.method === 'POST'); assert.equal(writes.length, 2);
  assert.equal(writes[0].body, writes[1].body); assert.equal(writes[0].headers['Idempotency-Key'], writes[1].headers['Idempotency-Key']);
});
test('unknown manual wake blocks its own submission while allowing account selection after refresh', async () => {
  const job = {...view(), job_id: 'unknown-wake', account_id: 'codex-01', reason: 'manual', phase: 'unknown', hold_reason: 'verification_pending'};
  let submitted = false;
  const ui = panel((url, options) => { if (options.method === 'POST') submitted = true; return url.includes('/wake-jobs') ? url.includes('?limit=') ? [200, {...view(), jobs: submitted ? [job] : []}] : [200, job] : wakeResponse(url); });
  await openWake(ui); configureWakeRequest(ui); await submitWake(ui); await ui.get('wake-history-refresh').onclick(); await ui.get('wake-settings-reload').onclick();
  assert.equal(ui.get('wake-manual-fields').disabled, false); assert.equal(ui.get('wake-manual-submit').disabled, true); assert.match(ui.get('wake-manual-message').textContent, /禁止|不会重发/);
  await submitWake(ui); await ui.get('wake-manual-verify').onclick();
  assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1); assert.match(ui.get('wake-history').textContent, /等待结果核实|禁止重发/);
});
test('missing wake jobs become read-only unknown results and never create replacement work', async () => {
  const ui = panel((url, options) => url.endsWith('/wake-jobs') && options.method === 'POST' ? [202, {...view(), job_id: 'gone-wake', phase: 'queued'}] : url.includes('/wake-jobs?job_id=') ? [404, {error: 'not_found'}] : wakeResponse(url));
  await openWake(ui); configureWakeRequest(ui); await submitWake(ui); await ui.tick(1500);
  assert.equal(ui.get('wake-manual-fields').disabled, false); assert.equal(ui.get('wake-manual-submit').disabled, true); assert.match(ui.get('wake-manual-message').textContent, /无法核实/);
  await submitWake(ui); await ui.get('wake-manual-verify').onclick(); assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
});
test('wake skipped and failed results explain holds without inventing success or retrying', async () => {
  for (const phase of ['skipped', 'failed', 'cancelled']) {
    const ui = panel((url, options) => url.endsWith('/wake-jobs') && options.method === 'POST' ? [202, {...view(), job_id: 'terminal-wake', phase, hold_reason: 'active_window', error_code: phase === 'failed' ? 'wake_model_missing' : ''}] : wakeResponse(url));
    await openWake(ui); configureWakeRequest(ui); await submitWake(ui);
    assert.equal(ui.get('wake-manual-fields').disabled, false); assert.equal(ui.get('wake-manual-consent').checked, false);
    assert.match(ui.get('wake-history').textContent, /已有活动窗口/); await submitWake(ui); assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
  }
});
test('manual wake preflight rejections clear spend consent without fabricating jobs', async () => {
  for (const [status, error] of [[409, 'wake_account_unavailable'], [409, 'wake_model_missing'], [400, 'invalid_wake_request'], [429, 'queue_full'], [503, 'wake_unavailable']]) {
    const ui = panel((url, options) => url.endsWith('/wake-jobs') && options.method === 'POST' ? [status, {error}] : wakeResponse(url));
    await openWake(ui); configureWakeRequest(ui); await submitWake(ui);
    assert.equal(ui.get('wake-manual-fields').disabled, false); assert.equal(ui.get('wake-manual-consent').checked, false);
    assert.match(ui.get('wake-manual-message').textContent, /未接受/); await submitWake(ui); assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
  }
});
test('manual wake uncertain storage failures and verification failures stay locked with the same intent', async () => {
  const ui = panel((url, options) => url.endsWith('/wake-jobs') && options.method === 'POST' ? [503, {error: 'storage_unavailable'}] : wakeResponse(url));
  await openWake(ui); configureWakeRequest(ui); await submitWake(ui); await ui.get('wake-manual-verify').onclick(); await submitWake(ui);
  const posts = ui.calls.filter(call => call.method === 'POST'); assert.equal(posts.length, 2); assert.equal(posts[0].body, posts[1].body);
  assert.equal(ui.get('wake-manual-fields').disabled, false); assert.equal(ui.get('wake-manual-submit').disabled, true);
});
test('backend restart prevents uncertain manual wake POST verification against a new instance', async () => {
  let instance = 'a';
  const ui = panel((url, options) => url.endsWith('/wake-jobs') && options.method === 'POST' ? Promise.reject(new Error('lost ack')) : wakeResponse(url, wakeSettings(1, wakeConfig(), instance), instance));
  await openWake(ui); configureWakeRequest(ui); await submitWake(ui); instance = 'b'; await ui.tick(5000);
  assert.match(ui.get('wake-manual-message').textContent, /实例已更换/); assert.equal(ui.get('wake-manual-verify').disabled, true);
  await ui.get('wake-manual-verify').onclick(); await submitWake(ui); assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
});
test('expired authentication during wake writes stops polling and never retries', async () => {
  for (const manual of [true, false]) {
    const ui = panel((url, options) => options.method === 'POST' ? [401, {error: 'unauthorized'}] : wakeResponse(url)); await openWake(ui);
    if (manual) { configureWakeRequest(ui); await submitWake(ui); }
    else { edit(ui, 'wake-per-user', '0.5'); await submitWakeSettings(ui); }
    assert.equal(ui.get('login-section').hidden, false); assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
    assert.equal(ui.get('wake-manual-submit').disabled, true); assert.equal(ui.get('auto-wake').disabled, true);
  }
});
test('disconnecting an in-flight wake settings save preserves its draft and demands explicit read verification after reconnect', async () => {
  let release;
  const ui = panel((url, options) => url.endsWith('/wake-settings') && options.method === 'POST' ? new Promise(resolve => { release = () => resolve([200, wakeSettings(2, JSON.parse(options.body).config)]); }) : wakeResponse(url));
  await openWake(ui); edit(ui, 'wake-per-user', '0.5'); const pending = submitWakeSettings(ui); await flush();
  ui.get('disconnect').onclick(); ui.get('key').value = 'fixture-key'; await ui.get('connect').onclick(); release(); await pending;
  assert.equal(ui.get('wake-per-user').value, '0.5'); assert.equal(ui.get('wake-settings-save').disabled, true); assert.equal(ui.get('auto-wake').disabled, true);
  await submitWakeSettings(ui); assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
  await ui.get('wake-settings-reload').onclick(); assert.equal(ui.get('wake-per-user').value, '1');
});
test('disconnecting a pending manual wake prevents late acknowledgements from enabling a new request', async () => {
  let release;
  const ui = panel((url, options) => url.endsWith('/wake-jobs') && options.method === 'POST' ? new Promise(resolve => { release = () => resolve([202, {...view(), job_id: 'late-wake', phase: 'prepared'}]); }) : wakeResponse(url));
  await openWake(ui); configureWakeRequest(ui); const pending = submitWake(ui); await flush(); ui.get('disconnect').onclick();
  ui.get('key').value = 'fixture-key'; await ui.get('connect').onclick(); release(); await pending;
  assert.equal(ui.get('wake-manual-fields').disabled, false); assert.equal(ui.get('wake-manual-submit').disabled, true); assert.equal(ui.get('wake-manual-verify').hidden, false);
  await submitWake(ui); assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
});
test('backend wake settings changes invalidate an earlier overview spend confirmation', async () => {
  let settings = wakeSettings(1, wakeConfig({on_five_hour_reset: true}));
  const ui = panel(url => wakeResponse(url, settings)); await openWake(ui); ui.get('wake-overview-consent').checked = true;
  settings = wakeSettings(2, wakeConfig({on_five_hour_reset: true, accounts_per_user: 2})); await ui.tick(5000);
  assert.equal(ui.get('wake-overview-consent').checked, false);
  ui.get('auto-wake').checked = true; await ui.get('auto-wake').onchange(); assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('wake histories safely render all backend hold reasons and unknown public errors without exposing arbitrary HTML', async () => {
  const holds = ['quota_pending', 'quota_unknown', 'quota_blocked', 'active_window', 'weekly_reset_conflict', 'activity_unknown', 'account_busy', 'capacity_satisfied', 'outside_allowed_hours', 'model_busy', 'model_missing', 'verification_pending'];
  const jobs = holds.map((hold_reason, index) => ({job_id: 'hold-' + index, account_id: '<img src=x onerror=alert(1)>', phase: 'queued', reason: 'weekly_reset', hold_reason, error_code: index ? '' : 'internal_secret_text'}));
  const ui = panel(url => url.includes('/wake-jobs?limit=') ? [200, {...view(), jobs}] : wakeResponse(url)); await openWake(ui);
  assert.equal(ui.get('wake-history').children.length, 12); assert.match(ui.get('wake-history').textContent, /额度证据未知|目标容量已满足|等待结果核实/);
  assert.doesNotMatch(ui.get('wake-history').textContent, /internal_secret_text/);
  assert.equal(ui.get('wake-history').children[0].children[0].children[0].children.length, 0);
  assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});
test('malformed wake save acknowledgements remain uncertain and cannot be blindly resubmitted', async () => {
  for (const config of [undefined, {}, {...wakeConfig(), allowed_hours: null}]) {
    const ui = panel((url, options) => url.endsWith('/wake-settings') && options.method === 'POST' ? [200, {...view(), revision: 2, config}] : wakeResponse(url));
    await openWake(ui); edit(ui, 'wake-per-user', '0.5'); await submitWakeSettings(ui);
    assert.equal(ui.get('wake-settings-save').disabled, true); assert.equal(ui.get('auto-wake').disabled, true);
    await submitWakeSettings(ui); assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
    assert.match(ui.get('wake-settings-message').textContent, /尚未确认/);
  }
});
test('older wake history snapshots cannot roll a known unknown outcome back to an active state', async () => {
  let jobRevision = 30, phase = 'unknown', submitted = false;
  const ui = panel((url, options) => {
    if (url.includes('/wake-jobs')) {
      if (options.method === 'POST') submitted = true;
      const job = {job_id: 'monotonic-wake', account_id: 'codex-01', phase};
      return url.includes('?limit=') ? [200, {...view('a', jobRevision), jobs: submitted ? [job] : []}] : [200, {...view('a', jobRevision), ...job}];
    }
    return wakeResponse(url);
  });
  await openWake(ui); configureWakeRequest(ui); await submitWake(ui);
  jobRevision = 29; phase = 'queued'; await ui.get('wake-history-refresh').onclick();
  assert.equal(ui.get('wake-manual-fields').disabled, false); assert.equal(ui.get('wake-manual-submit').disabled, true); assert.equal(ui.get('wake-manual-status').textContent, '结果未知');
  await submitWake(ui); assert.equal(ui.calls.filter(call => call.method === 'POST').length, 1);
});

const statusFile = overrides => ({id: 'codex-01', name: 'private+credential.json', auth_index: 'auth-index-01', provider: 'codex', source: 'memory', runtime_only: false, disabled: false, ...overrides});
const statusSwitch = (ui, id = 'codex-01') => ui.document.querySelectorAll('[data-account-status-id]').find(node => node.dataset.accountStatusId === id);
const aliasButton = (ui, id = 'codex-01') => ui.document.querySelectorAll('[data-account-alias-id]').find(node => node.dataset.accountAliasId === id);
const changeDisplay = (ui, mode) => { ui.get('display-mode').value = mode; ui.get('display-mode').onchange(); };

test('CPA status resolver permits disabled files but rejects ambiguous and non-independent identities', () => {
  const {resolveStatusAccount, sameStatusIdentity} = require('../../../internal/v2/daemon/web/panel.js');
  const file = statusFile({disabled: true}), resolved = resolveStatusAccount({files: [file]}, file.id);
  assert.equal(resolved.name, file.name); assert.equal(resolved.index, file.auth_index); assert.equal(resolved.disabled, true);
  assert.equal(sameStatusIdentity(resolved, {...resolved, disabled: false}), true);
  assert.equal(sameStatusIdentity(resolved, {...resolved, id: 'replacement'}), false);
  for (const files of [[file, {...file}], [file, statusFile({id: 'other', name: file.name, auth_index: 'other-index'})],
    [file, statusFile({id: 'other', name: file.id, auth_index: 'other-index'})], [file, statusFile({id: file.name, name: 'other.json', auth_index: 'other-index'})],
    [file, statusFile({id: 'other', name: 'other.json'})], ...[{runtime_only: true}, {runtime_only: 'false'}, {source: 'config'}, {plugin_virtual_child: true},
      {metadata: {plugin_virtual_parent_id: 'parent'}}, {parent_id: 'parent'}, {provider: 'antigravity'}, {disabled: 'false'}, {auth_index: ''}, {name: '../secret.json'}].map(patch => [{...file, ...patch}])]) {
    assert.throws(() => resolveStatusAccount({files}, file.id), {code: 'account_status_identity'});
  }
  assert.throws(() => resolveStatusAccount({files: [statusFile({id: 'file-only'})]}, file.name), {code: 'account_status_identity'});
});

test('CPA account switches directly PATCH the unique filename/binding and confirm with GET without a dialog', async () => {
  let file = statusFile();
  const ui = panel((url, options) => {
    if (isAuthFilesList(url)) return [200, {files: [file]}];
    if (url.endsWith('/auth-files/status')) { file = {...file, disabled: JSON.parse(options.body).disabled}; return [200, {status: 'ok', disabled: file.disabled}]; }
    return basic(url);
  });
  await ui.get('connect').onclick(); const button = statusSwitch(ui); button.focus();
  assert.equal(button.getAttribute('role'), 'switch'); assert.equal(button.getAttribute('aria-checked'), 'true');
  assert.equal(button.children[0].className, 'account-status-track');
  await button.onclick();
  const writes = ui.calls.filter(call => call.method === 'PATCH'); assert.equal(writes.length, 1);
  assert.deepEqual(JSON.parse(writes[0].body), {name: file.name, auth_index: file.auth_index, disabled: true});
  assert.equal(writes[0].url, '/v0/management/auth-files/status'); assert.equal(writes[0].headers.Authorization, 'Bearer fixture-key');
  assert.equal(writes[0].credentials, 'omit'); assert.equal(writes[0].redirect, 'error');
  assert.equal(ui.calls.filter(call => isAuthFilesList(call.url)).length, 3);
  assert.equal(statusSwitch(ui).getAttribute('aria-checked'), 'false');
  assert.equal(ui.get('accounts').children[0].children[4].textContent, '已禁用');
  assert.equal(ui.get('account-status-dialog').open, undefined); assert.equal(ui.document.activeElement, button);
  await statusSwitch(ui).onclick(); assert.equal(statusSwitch(ui).getAttribute('aria-checked'), 'true');
  assert.equal(ui.get('accounts').children[0].children[4].textContent, '正常');
  assert.equal(ui.calls.filter(call => call.method === 'PATCH').length, 2); assert.equal(ui.calls.some(call => call.method === 'POST'), false);
});

test('CPA verified switches request immediate sync without replaying PATCH when the notification fails', async () => {
  for (const syncStatus of [202, 503]) {
    let file = statusFile();
    const ui = panel((url, options) => {
      if (url.endsWith('/overview')) { const data = overview(); data.capabilities.inventory_sync = true; return [200, data]; }
      if (isAuthFilesList(url)) return [200, {files: [file]}];
      if (url.endsWith('/auth-files/status')) { file = {...file, disabled: true}; return [200, {status: 'ok'}]; }
      if (url.endsWith('/sync')) return [syncStatus, syncStatus === 202 ? {status: 'queued'} : {error: 'inventory_sync_unavailable'}];
      return basic(url);
    });
    await ui.get('connect').onclick(); await statusSwitch(ui).onclick(); await flush();
    assert.equal(statusSwitch(ui).dataset.state, 'confirmed');
    assert.equal(statusSwitch(ui).getAttribute('aria-checked'), 'false');
    assert.equal(ui.calls.filter(call => call.method === 'PATCH').length, 1);
    const writes = ui.calls.filter(call => call.method === 'POST');
    assert.equal(writes.length, 1); assert.match(writes[0].url, /\/sync$/);
    const syncIndex = ui.calls.indexOf(writes[0]);
    assert.ok(isAuthFilesList(ui.calls[syncIndex - 1].url), 'sync must follow readonly CPA verification');
  }
});

test('CPA direct writes lock from the first read through verification and ignore repeated clicks', async () => {
  let file = statusFile(), releaseFirst, releasePatch, releaseRead, reads = 0;
  const ui = panel((url, options) => {
    if (url.endsWith('/auth-files/status')) return new Promise(resolve => { releasePatch = () => { file = {...file, disabled: true}; resolve([200, {status: 'ok'}]); }; });
    if (isAuthFilesList(url)) {
      reads++;
      if (reads === 1) return new Promise(resolve => { releaseFirst = () => resolve([200, {files: [file]}]); });
      if (reads === 3) return new Promise(resolve => { releaseRead = () => resolve([200, {files: [file]}]); });
      return [200, {files: [file]}];
    }
    return basic(url);
  });
  await ui.get('connect').onclick(); const pending = statusSwitch(ui).onclick(); await flush();
  assert.equal(statusSwitch(ui).disabled, true); await statusSwitch(ui).onclick(); assert.equal(reads, 1);
  releaseFirst(); await flush(); assert.equal(statusSwitch(ui).getAttribute('aria-checked'), 'true');
  await statusSwitch(ui).onclick(); assert.equal(ui.calls.filter(call => call.method === 'PATCH').length, 1);
  releasePatch(); await flush(); assert.equal(ui.get('account-status-state-message').textContent, '');
  assert.equal(statusSwitch(ui).disabled, true); releaseRead(); await pending;
  assert.match(ui.get('account-status-state-message').textContent, /已禁用/);
});

test('a stale displayed status applies the clicked target without reversing a newer external change', async () => {
  const ui = panel(url => isAuthFilesList(url) ? [200, {files: [statusFile({disabled: true})]}] : basic(url));
  await ui.get('connect').onclick(); await statusSwitch(ui).onclick();
  assert.equal(statusSwitch(ui).getAttribute('aria-checked'), 'false'); assert.equal(mutations(ui).length, 0);
});

test('lost or 5xx PATCH results are never resent and GET-confirmed state is the only success signal', async () => {
  for (const lost of [true, false]) {
    let file = statusFile(), failRead = true, patches = 0;
    const ui = panel((url, options) => {
      if (url.endsWith('/auth-files/status')) { patches++; file = {...file, disabled: true}; return lost ? Promise.reject(new Error('lost response')) : [500, {error: 'post-persist hook failed'}]; }
      if (isAuthFilesList(url)) return patches && failRead ? [503, {error: 'storage_unavailable'}] : [200, {files: [file]}];
      return basic(url);
    });
    await ui.get('connect').onclick(); await statusSwitch(ui).onclick();
    assert.match(statusSwitch(ui).textContent, /核实/);
    assert.equal(statusSwitch(ui).dataset.state, 'unknown'); assert.equal(ui.get('account-status-state-message').parentNode.dataset.tone, 'warning');
    await statusSwitch(ui).onclick(); assert.equal(patches, 1);
    await ui.get('refresh').onclick(); assert.equal(statusSwitch(ui).dataset.state, 'unknown');
    failRead = false; await statusSwitch(ui).onclick(); assert.equal(patches, 1);
    assert.equal(statusSwitch(ui).getAttribute('aria-checked'), 'false'); assert.match(ui.get('account-status-state-message').textContent, /已通过 CPA/);
  }
});

test('CPA post-persist failure can be confirmed by GET without replaying the mutation', async () => {
  let file = statusFile();
  const ui = panel((url, options) => {
    if (url.endsWith('/auth-files/status')) { file = {...file, disabled: true}; return [500, {error: 'hook failed'}]; }
    return isAuthFilesList(url) ? [200, {files: [file]}] : basic(url);
  });
  await ui.get('connect').onclick(); await statusSwitch(ui).onclick();
  assert.equal(statusSwitch(ui).dataset.state, 'confirmed'); assert.equal(ui.calls.filter(call => call.method === 'PATCH').length, 1);
});

test('CPA status identity changes before and after PATCH fail closed without touching a replacement', async () => {
  for (const afterPatch of [false, true]) {
    let reads = 0, restore = false;
    const file = statusFile(), replacement = {...file, id: 'replacement-account', auth_index: 'replacement-index', disabled: true};
    const ui = panel((url, options) => {
      if (isAuthFilesList(url)) { reads++; return [200, {files: [restore ? {...file, disabled: true} : reads > (afterPatch ? 2 : 1) ? replacement : file]}]; }
      if (url.endsWith('/auth-files/status')) return [200, {status: 'ok', disabled: true}];
      return basic(url);
    });
    await ui.get('connect').onclick(); await statusSwitch(ui).onclick();
    assert.equal(ui.calls.filter(call => call.method === 'PATCH').length, afterPatch ? 1 : 0);
    assert.equal(statusSwitch(ui).dataset.state, afterPatch ? 'unknown' : 'error');
    assert.equal(ui.get('account-status-state-message').textContent.includes('已通过'), false);
    if (afterPatch) { restore = true; await statusSwitch(ui).onclick(); assert.equal(statusSwitch(ui).dataset.state, 'confirmed'); }
  }
});

test('unsafe runtime and virtual row identities cannot toggle parent credentials', async () => {
  for (const extra of [{runtime_only: true}, {plugin_virtual_child: true}, {attributes: {plugin_virtual_parent: 'parent'}}]) {
    const ui = panel(url => url.includes('/accounts?') ? [200, accountPage(1, [{id: 'codex-01', status: 'available', ...extra}])] : basic(url));
    await ui.get('connect').onclick(); assert.equal(statusSwitch(ui).disabled, true);
    await statusSwitch(ui).onclick();
    assert.equal(ui.calls.some(call => call.url.includes('/auth-files')), false);
  }
});

test('explicit refresh reconciles external CPA changes without stale daemon accounts rolling back confirmation', async () => {
  let file = statusFile();
  const ui = panel((url, options) => {
    if (url.endsWith('/auth-files/status')) { file = {...file, disabled: true}; return [200, {status: 'ok'}]; }
    return isAuthFilesList(url) ? [200, {files: [file]}] : basic(url);
  });
  await ui.get('connect').onclick(); await statusSwitch(ui).onclick();
  await ui.get('refresh').onclick(); assert.equal(statusSwitch(ui).getAttribute('aria-checked'), 'false');
  assert.equal(ui.get('accounts').children[0].children[4].textContent, '已禁用');
  file = {...file, disabled: false}; await ui.get('refresh').onclick();
  assert.equal(statusSwitch(ui).getAttribute('aria-checked'), 'true'); assert.equal(ui.get('accounts').children[0].children[4].textContent, '正常');
});

test('authentication loss during CPA PATCH preserves unknown intent across reconnect without a second write', async () => {
  let patched = false;
  const ui = panel((url, options) => {
    if (url.endsWith('/auth-files/status')) { patched = true; return [401, {error: 'unauthorized'}]; }
    return isAuthFilesList(url) ? [200, {files: [statusFile({disabled: patched})]}] : basic(url);
  });
  await ui.get('connect').onclick(); await statusSwitch(ui).onclick();
  assert.equal(ui.get('login-section').hidden, false); ui.get('key').value = 'reconnected-key'; await ui.get('connect').onclick();
  await statusSwitch(ui).onclick(); assert.equal(statusSwitch(ui).dataset.state, 'confirmed');
  assert.equal(ui.calls.filter(call => call.method === 'PATCH').length, 1);
});

test('display preferences default to original, survive blocked storage, and remain CPA mount isolated', async () => {
  const storage = {}, ui = panel(basic, {storage}); await ui.get('connect').onclick();
  assert.equal(ui.get('display-mode').value, 'original'); assert.match(ui.get('accounts').textContent, /codex-01/);
  changeDisplay(ui, 'masked'); assert.match(ui.get('accounts').textContent, /c\*\*\*1/); assert.doesNotMatch(ui.get('accounts').textContent, /codex-01/);
  const preference = 'cwr-v2-display:' + origin;
  assert.deepEqual(JSON.parse(storage[preference]), {mode: 'masked', aliases: {}});
  const restored = panel(basic, {storage}); await restored.get('connect').onclick(); assert.equal(restored.get('display-mode').value, 'masked');
  const other = panel(basic, {storage, location: {...location, pathname: '/other' + location.pathname}}); await other.get('connect').onclick(); assert.equal(other.get('display-mode').value, 'original');
  const blocked = panel(basic, {storageBlocked: true}); await blocked.get('connect').onclick(); changeDisplay(blocked, 'masked');
  assert.doesNotMatch(blocked.get('accounts').textContent, /codex-01/); assert.match(blocked.get('notice').textContent, /当前页面/);
  changeDisplay(ui, 'original'); assert.match(ui.get('accounts').textContent, /codex-01/);
});

test('aliases map true identity only in browser display and never change requests or history', async () => {
  const id = 'private+user@example.net', file = statusFile({id}), record = historyRecord({account_id: id});
  const ui = panel((url, options) => {
    if (url.endsWith('/overview')) { const data = overview(); data.dashboard.recent_jobs = [{...view(), job_id: 'running-job', account_id: id, phase: 'queued'}]; data.dashboard.recent_events = [{kind: 'model_wake', phase: 'skipped', account_id: id, hold_reason: 'window_already_active'}]; return [200, data]; }
    if (url.includes('/accounts?')) return [200, accountPage(1, [{id, status: 'available'}])];
    if (url.includes('/task-history?')) return [200, historyPage([record])];
    if (isAuthFilesList(url)) return [200, {files: [file]}];
    if (url.endsWith('/jobs') && options.method === 'POST') return [202, {...view(), job_id: 'private-query', phase: 'queued'}];
    return basic(url);
  });
  await ui.get('connect').onclick(); changeDisplay(ui, 'alias');
  const editor = aliasButton(ui, id); editor.focus(); editor.onclick(); ui.get('account-alias-value').value = '私人账号';
  ui.get('account-alias-form').onsubmit({preventDefault() {}}); assert.equal(ui.get('account-alias-dialog').hidden, true); assert.equal(ui.document.activeElement, editor);
  for (const name of ['accounts', 'tasks', 'recent-events', 'job']) { assert.doesNotMatch(ui.get(name).textContent, /private\+user@example\.net/); assert.match(ui.get(name).textContent, /私人账号/); }
  for (const node of descendants(ui.get('accounts'))) for (const name of ['title', 'aria-label']) assert.equal((node.getAttribute(name) || node.title || '').includes(id), false);
  openTasks(ui); await flush();
  assert.match(ui.get('history-list').textContent, /私人账号/); assert.equal(record.account_id, id);
  ui.get('account').value = '私人账号'; await ui.get('query-single').onclick();
  assert.equal(JSON.parse(ui.calls.find(call => call.url.endsWith('/jobs') && call.method === 'POST').body).account_id, id);
  assert.equal(ui.get('account').value, '私人账号');
  changeDisplay(ui, 'original'); assert.match(ui.get('accounts').textContent, /private\+user@example\.net/);
  assert.equal(ui.calls.some(call => /settings/.test(call.url) && call.method === 'POST'), false);
});

test('short IDs only mask identity tokens and do not rewrite words or input titles unsafely', async () => {
  const ui = panel(url => {
    if (url.endsWith('/overview')) { const data = overview(); data.dashboard.recent_events = [{detail: 'catalog alpha / a / /path/a', kind: 'other'}]; return [200, data]; }
    return [200, accountPage(1, [{id: 'a', status: 'available'}])];
  });
  await ui.get('connect').onclick(); ui.get('account').value = 'a'; ui.get('account').setAttribute('title', '账号 a');
  changeDisplay(ui, 'masked'); assert.match(ui.get('recent-events').textContent, /catalog alpha \/ \*\*\* \/ \/path\/\*\*\*/);
  assert.equal(ui.get('account').value, 'a'); assert.equal(ui.get('account').getAttribute('title'), '账号 ***');
  changeDisplay(ui, 'original'); assert.equal(ui.get('account').getAttribute('title'), '账号 a');
});

test('normal wake skips never show error details or inflate failed-unknown attention counts', async () => {
  for (const legacy of [false, true]) {
    const record = historyRecord({type: 'wake', status: 'skipped', account_id: 'codex-01', error_code: legacy ? 'window_already_active' : '', hold_reason: legacy ? '' : 'window_already_active'});
    const job = {...view('a', 30), job_id: record.job_id, account_id: record.account_id, phase: 'skipped', error_code: record.error_code, hold_reason: record.hold_reason};
    const ui = panel(url => url.includes('/task-history?') ? [200, historyPage([record], {summary: {...historyPage().summary, skipped: 1}})]
      : url.includes('/wake-jobs?job_id=') ? [200, job] : url.includes('/wake-jobs?limit=') ? [200, {...view('a', 30), jobs: [job]}] : wakeResponse(url));
    await openWake(ui); assert.doesNotMatch(ui.get('wake-history').textContent, /错误详情|请求失败/); assert.match(ui.get('wake-history').textContent, /正常跳过.*已有活动窗口/);
    openTasks(ui); await flush(); historyButtons(ui)[0].onclick(); await flush();
    assert.equal(ui.get('history-attention').textContent, '0'); assert.doesNotMatch(ui.get('history-detail-body').textContent, /错误详情|请求失败/);
    assert.match(ui.get('history-detail-body').textContent, /正常跳过原因/); assert.equal(ui.calls.some(call => call.method === 'POST'), false);
  }
});

test('wake precision codes are contextual and the legacy generic code never claims a changed binding', () => {
  const {taskDiagnostic} = require('../../../internal/v2/daemon/web/panel.js');
  assert.match(taskDiagnostic('wake_account_not_found').title, /Codex.*提供方/);
  assert.doesNotMatch(taskDiagnostic('wake_account_not_found').title, /不存在|已删除/);
  assert.doesNotMatch(taskDiagnostic('wake_account_disabled').title, /未发送|已发送/);
  assert.match(taskDiagnostic('wake_binding_changed').title, /绑定已变更/);
  const generic = taskDiagnostic('wake_account_unavailable'); assert.match(generic.title, /无法核实/); assert.doesNotMatch(generic.title + generic.advice, /绑定已变化|绑定已变更/);
});

const refreshTimers = ui => [...ui.timers.values()].filter(timer => [1500, 5000, 30000].includes(timer.delay));
const mutations = ui => ui.calls.filter(call => call.method && call.method !== 'GET');

test('unchanged automatic reads retain event, diagnostic and all editor diff subtrees without rewriting attributes', async () => {
  const data = configuredOverview();
  data.capabilities = {...data.capabilities, ...wakeOverview().capabilities};
  data.dashboard.recent_events = [{kind: 'inventory_sync', at: '2026-10-19T01:00:00Z', phase: 'completed'}];
  const ui = panel(url => url.endsWith('/overview') ? [200, data] : url.endsWith('/model-settings') ? [200, modelSettings()]
    : url.endsWith('/wake-settings') ? [200, wakeSettings()] : [200, accountPage()]);
  await openModels(ui);
  edit(ui, 'settings-interval', '90'); edit(ui, 'model-default', 'local-model'); edit(ui, 'wake-per-user', '0.5');
  const ids = ['recent-events', 'diagnostics-content', 'settings-diff', 'model-diff', 'wake-settings-diff'];
  const retained = ids.map(id => ({id, nodes: descendants(ui.get(id))}));
  const fields = ['settings-interval', 'model-default', 'wake-per-user', 'five-hour-query', 'auto-wake'].map(id => ({id, node: ui.get(id), writes: ui.get(id).attributeWrites.length}));
  for (let round = 0; round < 2; round++) {
    await ui.tick(5000);
    for (const {id, nodes} of retained) {
      const current = descendants(ui.get(id));
      assert.equal(current.length, nodes.length, id + ' changed its subtree size');
      nodes.forEach((node, index) => assert.equal(current[index], node, id + ' detached unchanged node ' + index));
    }
    for (const {id, node, writes} of fields) assert.equal(node.attributeWrites.length, writes, id + ' rewrote unchanged attributes');
  }
  assert.equal(mutations(ui).length, 0);
});

test('unchanged account datasets and countdown text are not rewritten by automatic refresh', async () => {
  const now = Date.parse('2026-10-19T01:00:00Z'), data = overview();
  const account = {id: 'stable-times', status: 'available', pending_query: {phase: 'queued', trigger: 'manual_single'}, quota: {
    five_hour: {Remaining: {Value: 50, Unit: 'percent'}, ResetAt: '2026-10-19T02:00:00Z', ConfirmedAt: '2026-10-19T00:59:00Z'}
  }};
  const ui = panel(url => url.endsWith('/overview') ? [200, data] : [200, accountPage(1, [account])]);
  ui.clock.Date = class extends Date {
    constructor(...args) { super(...(args.length ? args : [now])); }
    static now() { return now; }
  };
  await ui.get('connect').onclick();
  const row = ui.get('accounts').children[0], nodes = descendants(row);
  const timed = nodes.filter(node => ['resetAt', 'observedAt', 'queuePhase'].some(name => Object.hasOwn(node.dataset, name)));
  assert.ok(timed.length >= 3);
  const writes = nodes.map(node => ({node, attributes: node.attributeWrites.length, dataset: node.datasetWrites.length, text: node.textWrites}));
  data.view_revision = 2;
  await ui.tick(5000);
  assert.equal(ui.get('accounts').children[0], row);
  for (const {node, attributes, dataset, text} of writes) {
    assert.equal(node.attributeWrites.length, attributes, 'unchanged account attribute was rewritten');
    assert.equal(node.datasetWrites.length, dataset, 'unchanged account dataset was rewritten');
    if (timed.includes(node)) assert.equal(node.textWrites, text, 'unchanged countdown text was rewritten');
  }
  assert.equal(mutations(ui).length, 0);
});

test('automatic CPA confirmation reads follow later external changes instead of retaining the local override forever', async () => {
  let file = statusFile();
  const ui = panel(url => {
    if (url.endsWith('/auth-files/status')) { file = {...file, disabled: true}; return [200, {status: 'ok'}]; }
    return isAuthFilesList(url) ? [200, {files: [file]}] : basic(url);
  });
  await ui.get('connect').onclick(); await statusSwitch(ui).onclick();
  const button = statusSwitch(ui), reads = ui.calls.filter(call => isAuthFilesList(call.url)).length;
  button.focus(); await ui.tick(5000);
  assert.equal(button.getAttribute('aria-checked'), 'false', 'stale daemon data rolled back the verified CPA disable');
  assert.equal(ui.calls.filter(call => isAuthFilesList(call.url)).length, reads + 1);
  assert.equal(ui.calls.filter(call => isAuthFilesList(call.url)).at(-1).url, '/v0/management/auth-files?auth_index=auth-index-01');
  file = {...file, disabled: false}; await ui.tick(5000);
  assert.equal(statusSwitch(ui), button); assert.equal(ui.document.activeElement, button);
  assert.equal(button.getAttribute('aria-checked'), 'true', 'external CPA enable is hidden by a stale local confirmation');
  file = {...file, disabled: true}; await ui.tick(5000);
  assert.equal(button.getAttribute('aria-checked'), 'false');
  assert.equal(mutations(ui).length, 1); assert.equal(mutations(ui)[0].method, 'PATCH');
});

test('a failed automatic CPA confirmation read neither starves account reads nor prevents a later retry', async () => {
  let file = statusFile(), failing = false, revision = 1;
  const ui = panel(url => {
    if (url.endsWith('/auth-files/status')) { file = {...file, disabled: true}; return [200, {status: 'ok'}]; }
    if (isAuthFilesList(url)) return failing ? [503, {error: 'storage_unavailable'}] : [200, {files: [file]}];
    if (url.endsWith('/overview')) return [200, overview(revision)];
    return [200, accountPage(revision, [{id: 'codex-01', status: 'available'}, {id: 'updated-' + revision, status: 'available'}])];
  });
  await ui.get('connect').onclick(); await statusSwitch(ui).onclick();
  const reads = ui.calls.filter(call => isAuthFilesList(call.url)).length;
  failing = true; revision = 2; await ui.tick(5000);
  assert.equal(ui.calls.filter(call => isAuthFilesList(call.url)).length, reads + 1);
  assert.match(ui.get('accounts').textContent, /updated-2/);
  assert.equal(ui.get('auto-status').dataset.state, 'online');
  failing = false; file = {...file, disabled: false}; await ui.tick(5000);
  assert.equal(statusSwitch(ui).getAttribute('aria-checked'), 'true'); assert.equal(mutations(ui).length, 1);
});

test('automatic refresh never retries or silently clears an unknown CPA mutation', async () => {
  let patched = false;
  const ui = panel(url => {
    if (url.endsWith('/auth-files/status')) { patched = true; return [503, {error: 'storage_unavailable'}]; }
    if (isAuthFilesList(url)) return patched ? [503, {error: 'storage_unavailable'}] : [200, {files: [statusFile()]}];
    return basic(url);
  });
  await ui.get('connect').onclick(); await statusSwitch(ui).onclick();
  assert.equal(statusSwitch(ui).dataset.state, 'unknown');
  const calls = ui.calls.filter(call => call.url.includes('/auth-files')).length;
  await ui.tick(5000); await ui.tick(5000);
  assert.equal(statusSwitch(ui).dataset.state, 'unknown');
  assert.equal(ui.calls.filter(call => call.url.includes('/auth-files')).length, calls);
  assert.equal(mutations(ui).length, 1);
});

test('visibility, focus and online recovery read immediately and keep one visibility-aware poll timer', async () => {
  let revision = 1;
  const ui = panel(url => url.endsWith('/overview') ? [200, overview(revision)] : [200, accountPage(revision, [{id: 'visible-' + revision, status: 'available'}])]);
  await ui.get('connect').onclick();
  assert.equal(typeof ui.documentEvents.get('visibilitychange'), 'function');
  assert.equal(typeof ui.events.get('focus'), 'function');
  ui.document.hidden = true; ui.documentEvents.get('visibilitychange')(); await flush();
  assert.equal(refreshTimers(ui).length, 1); assert.equal(refreshTimers(ui)[0].delay, 30000);
  revision++; await ui.tick(30000);
  assert.match(ui.get('accounts').textContent, /visible-2/);
  for (const event of ['visibilitychange', 'focus', 'online']) {
    const reads = ui.calls.filter(call => call.url.endsWith('/overview')).length;
    revision++; ui.document.hidden = false;
    (event === 'visibilitychange' ? ui.documentEvents : ui.events).get(event)(); await flush();
    assert.equal(ui.calls.filter(call => call.url.endsWith('/overview')).length, reads + 1, event + ' did not read immediately');
    assert.match(ui.get('accounts').textContent, new RegExp('visible-' + revision));
    assert.equal(refreshTimers(ui).length, 1); assert.equal(refreshTimers(ui)[0].delay, 5000);
  }
  assert.equal(mutations(ui).length, 0);
});

test('foreground signals coalesce a pending refresh and schedule at most one catch-up read', async () => {
  let reads = 0, release;
  const ui = panel(url => {
    if (!url.endsWith('/overview')) return [200, accountPage(reads)];
    if (++reads === 2) return new Promise(resolve => { release = () => resolve([200, overview(2)]); });
    return [200, overview(reads)];
  });
  await ui.get('connect').onclick();
  const pending = ui.tick(5000); await flush();
  assert.equal(typeof ui.events.get('focus'), 'function');
  for (let signal = 0; signal < 3; signal++) { ui.events.get('focus')(); ui.events.get('online')(); }
  await flush(); assert.equal(reads, 2, 'foreground signals started overlapping overview reads');
  release(); await pending; await flush();
  assert.equal(reads, 3, 'foreground signals must merge into exactly one catch-up read');
  assert.equal(refreshTimers(ui).length, 1); assert.equal(mutations(ui).length, 0);
});

test('foreground recovery cannot reconnect after explicit disconnect or authentication expiry', async () => {
  for (const unauthorized of [false, true]) {
    let reads = 0;
    const ui = panel(url => url.endsWith('/overview') ? (++reads > 1 && unauthorized ? [401, {error: 'unauthorized'}] : [200, overview()]) : basic(url));
    await ui.get('connect').onclick();
    if (unauthorized) await ui.tick(5000); else ui.get('disconnect').onclick();
    const calls = ui.calls.length;
    assert.equal(typeof ui.events.get('focus'), 'function');
    ui.events.get('focus')(); ui.events.get('online')(); ui.documentEvents.get('visibilitychange')(); ui.events.get('pageshow')({persisted: true}); await flush();
    assert.equal(ui.calls.length, calls); assert.equal(refreshTimers(ui).length, 0);
    assert.equal(ui.get('login-section').hidden, false); assert.equal(mutations(ui).length, 0);
  }
});

test('optional account or job poll failures do not starve history reads or mislabel a healthy connection', async () => {
  for (const failure of ['accounts', 'jobs']) {
    let revision = 1, failing = false;
    const ui = panel((url, options) => {
      if (url.endsWith('/overview')) return [200, overview(revision)];
      if (url.includes('/accounts?')) return failing && failure === 'accounts' ? [503, {error: 'storage_unavailable'}] : [200, accountPage(revision)];
      if (url.endsWith('/jobs') && options.method === 'POST') return [202, {...view('a', revision), job_id: 'optional-read', phase: 'queued'}];
      if (url.includes('/jobs?')) return failing && failure === 'jobs' ? [503, {error: 'storage_unavailable'}] : [200, {...view('a', revision), job_id: 'optional-read', phase: 'running', items: []}];
      if (url.includes('/task-history?')) return [200, historyPage([historyRecord({account_id: 'history-' + revision})], view('a', revision))];
      return basic(url);
    });
    await openHistory(ui);
    if (failure === 'jobs') await ui.get('query').onclick();
    const historyReads = () => ui.calls.filter(call => call.url.includes('/task-history?') && !call.url.endsWith('/task-history?status=running&limit=6')).length;
    const reads = historyReads(), writes = mutations(ui).length;
    revision++; failing = true; await ui.tick(failure === 'jobs' ? 1500 : 5000);
    assert.equal(historyReads(), reads + 1, failure + ' failure blocked the history read');
    assert.match(ui.get('history-list').textContent, /history-2/);
    assert.notEqual(ui.get('auto-status').dataset.state, 'offline'); assert.match(ui.get('connection').textContent, /已连接/);
    assert.doesNotMatch(ui.get('connection').textContent, /连接中断|连接失败/);
    assert.equal(mutations(ui).length, writes);
  }
});

test('a pending optional account read cannot delay model polling or overwrite the focused editor selection', async () => {
  let revision = 1, settings = modelSettings(), release;
  const ui = panel(url => {
    if (url.endsWith('/overview')) return [200, {...modelOverview(), ...view('a', revision), accounts_revision: revision}];
    if (url.endsWith('/model-settings')) return [200, settings];
    if (url.includes('/accounts?') && revision > 1) return new Promise(resolve => { release = () => resolve([503, {error: 'storage_unavailable'}]); });
    return [200, accountPage()];
  });
  await openModels(ui); edit(ui, 'model-default-prompt', '  local unsaved draft  ');
  const input = ui.get('model-default-prompt'); input.focus(); input.selectionStart = 3; input.selectionEnd = 11; input.selectionDirection = 'backward';
  const reads = ui.calls.filter(call => call.url.endsWith('/model-settings')).length;
  revision++; settings = modelSettings(2, modelConfig({default_model: 'remote-model'}));
  const pending = ui.tick(5000); await flush();
  assert.equal(typeof release, 'function');
  assert.equal(ui.calls.filter(call => call.url.endsWith('/model-settings')).length, reads + 1, 'a slow account request blocked independent model reads');
  assert.equal(ui.document.activeElement, input); assert.equal(input.value, '  local unsaved draft  ');
  assert.equal(input.selectionStart, 3); assert.equal(input.selectionEnd, 11); assert.equal(input.selectionDirection, 'backward');
  assert.equal(ui.get('model-fields').disabled, false); assert.equal(ui.get('model-conflict').hidden, false);
  release(); await pending;
  assert.equal(ui.document.activeElement, input); assert.equal(input.value, '  local unsaved draft  ');
  assert.equal(input.selectionStart, 3); assert.equal(input.selectionEnd, 11); assert.equal(mutations(ui).length, 0);
});

test('unchanged background history reads keep results visible without loading flicker', async () => {
  let reads = 0, release;
  const page = historyPage([historyRecord()]);
  const ui = panel(url => url.includes('/task-history?') && ++reads > 1 ? new Promise(resolve => { release = () => resolve([200, page]); })
    : url.includes('/task-history?') ? [200, page] : basic(url));
  await openHistory(ui);
  const button = historyButtons(ui)[0], state = ui.get('history-message').textContent;
  const tabs = ui.get('history-tabs').children.map(node => ({node, writes: node.attributeWrites.length}));
  const busyWrites = ui.get('history-refresh').attributeWrites.length;
  button.focus(); const pending = ui.tick(5000); await flush();
  assert.equal(typeof release, 'function');
  assert.equal(ui.get('history-message').textContent, state); assert.doesNotMatch(ui.get('history-message').textContent, /正在读取|加载/);
  assert.equal(ui.get('history-refresh').getAttribute('aria-busy'), 'false');
  assert.equal(historyButtons(ui)[0], button); assert.equal(ui.document.activeElement, button);
  release(); await pending;
  for (const {node, writes} of tabs) assert.equal(node.attributeWrites.length, writes, 'unchanged history tab aria-pressed was rewritten');
  assert.equal(ui.get('history-refresh').attributeWrites.length, busyWrites, 'background history reads rewrote an unchanged busy attribute');
  assert.equal(historyButtons(ui)[0], button); assert.equal(ui.document.activeElement, button); assert.equal(mutations(ui).length, 0);
});

test('initial network, timeout and server failures retry connection using read-only requests and memory-only credentials', async () => {
  for (const failure of ['network', 'timeout', 'server']) {
    let reads = 0;
    const ui = panel((url, options) => {
      if (!url.endsWith('/overview')) return [200, accountPage()];
      if (++reads > 1) return [200, overview()];
      if (failure === 'network') throw new Error('fixture network failure');
      if (failure === 'timeout') return new Promise((resolve, reject) => options.signal.addEventListener('abort', () => reject(new Error('fixture timeout'))));
      return [503, {error: 'storage_unavailable'}];
    });
    const connecting = ui.get('connect').onclick(); await flush();
    if (failure === 'timeout') await ui.tick(10000);
    await connecting;
    assert.equal(reads, 1); assert.equal(ui.get('key').value, '');
    assert.equal(refreshTimers(ui).length, 1); assert.equal(refreshTimers(ui)[0].delay, 5000);
    await ui.tick(5000); await flush();
    assert.equal(reads, 2); assert.equal(ui.get('login-section').hidden, true);
    assert.match(ui.get('accounts').textContent, /codex-01/); assert.match(ui.get('connection').textContent, /已连接/);
    assert.equal(refreshTimers(ui).length, 1); assert.equal(refreshTimers(ui)[0].delay, 5000);
    assert.equal(ui.calls.every(call => call.headers.Authorization === 'Bearer fixture-key'), true);
    assert.equal(JSON.stringify(ui.storage).includes('fixture-key'), false); assert.equal(mutations(ui).length, 0);
  }
});

test('initial authentication rejection and disconnect cancel connection retries without reusing stored credentials', async () => {
  for (const status of [401, 403, 503]) {
    const ui = panel(url => url.endsWith('/overview') ? [status, {error: status === 503 ? 'storage_unavailable' : 'unauthorized'}] : basic(url));
    await ui.get('connect').onclick();
    if (status === 503) {
      assert.equal(refreshTimers(ui).length, 1); ui.get('disconnect').onclick();
    }
    const calls = ui.calls.length;
    ui.events.get('focus')(); ui.events.get('online')(); ui.documentEvents.get('visibilitychange')(); await flush();
    assert.equal(ui.calls.length, calls); assert.equal(refreshTimers(ui).length, 0);
    assert.equal(ui.get('login-section').hidden, false); assert.equal(mutations(ui).length, 0);
  }
});

test('back-forward cache resumes read-only updates with in-memory authentication and preserves the input draft', async () => {
  const ui = panel(basic);
  await ui.get('connect').onclick();
  const input = ui.get('account'); input.value = 'unsaved-account'; input.focus(); input.selectionStart = 2; input.selectionEnd = 7;
  const calls = ui.calls.length;
  ui.events.get('pagehide')({persisted: true});
  assert.equal(refreshTimers(ui).length, 0); assert.equal(ui.get('login-section').hidden, true);
  ui.events.get('pageshow')({persisted: true}); await flush();
  assert.ok(ui.calls.length > calls); assert.equal(refreshTimers(ui).length, 1);
  assert.equal(ui.get('login-section').hidden, true); assert.equal(ui.document.activeElement, input);
  assert.equal(input.value, 'unsaved-account'); assert.equal(input.selectionStart, 2); assert.equal(input.selectionEnd, 7);
  assert.equal(JSON.stringify(ui.storage).includes('fixture-key'), false); assert.equal(mutations(ui).length, 0);
  ui.events.get('pagehide')({persisted: false});
  const stopped = ui.calls.length;
  ui.events.get('focus')(); ui.events.get('online')(); ui.events.get('pageshow')({persisted: true}); await flush();
  assert.equal(ui.calls.length, stopped); assert.equal(refreshTimers(ui).length, 0);
});

test('desktop history details fit the actual remaining viewport without rewriting an unchanged height or overriding mobile layout', async () => {
  for (const mobile of [false, true]) {
    const ui = panel(basic, {mobile});
    await openHistory(ui);
    let top = 389.28125;
    const detail = ui.get('history-detail'), values = new Map(), writes = [];
    detail.style = {getPropertyValue: name => values.get(name) || '', setProperty: (name, value) => { values.set(name, value); writes.push(value); }};
    detail.getBoundingClientRect = () => ({top}); ui.clock.innerHeight = 900;
    ui.events.get('resize')();
    if (mobile) { assert.equal(writes.length, 0); continue; }
    assert.equal(values.get('--history-detail-height'), '494px');
    ui.events.get('resize')(); assert.equal(writes.length, 1);
    top = 16; ui.events.get('scroll')(); assert.equal(values.get('--history-detail-height'), '868px');
    ui.clock.visualViewport = {height: 800}; ui.events.get('resize')();
    assert.equal(values.get('--history-detail-height'), '768px'); assert.equal(mutations(ui).length, 0);
  }
});

test('returning from the back-forward cache cannot reuse a saved CPA key after explicit disconnect', async () => {
  const ui = panel(basic, {storage: {managementKey: JSON.stringify('fixture-key')}});
  await flush();
  assert.equal(ui.get('login-section').hidden, true);
  ui.get('disconnect').onclick();
  const calls = ui.calls.length;
  ui.events.get('pageshow')({persisted: true}); ui.events.get('focus')(); ui.events.get('online')(); await flush();
  assert.equal(ui.calls.length, calls); assert.equal(refreshTimers(ui).length, 0);
  assert.equal(ui.get('login-section').hidden, false); assert.equal(mutations(ui).length, 0);
});

test('scheduling settings preserve drafts on polls, detect conflicts and save only their own revision', async () => {
  let revision = 0;
  let config = {enabled: false, prefer_reset: true, standby_query_percent: 10, early_switch_percent: 5, quota_max_age_seconds: 300, session_ttl_seconds: 1800, max_inflight: 2, projects: [],
    cards: {enabled: false, auto_consume: false, poll_seconds: 900, expiry_seconds: 86400, force_before_seconds: 1800, min_used_percent: 80}};
  const ui = panel((url, options) => {
    if (url.endsWith('/scheduling')) {
      if (options.method === 'POST') { const request = JSON.parse(options.body); assert.equal(request.revision, revision); config = request.config; revision++; }
      return [200, {instance_id: 'a', revision, config}];
    }
    if (url.endsWith('/reset-cards')) return [200, {instance_id: 'a', accounts: [{account_id:'account-a',credits:{availableCount:2,credits:null},summary_observed_at:new Date().toISOString(),error_code:''}], attempts: []}];
    return basic(url);
  }, {mockScheduling: true});
  await ui.get('connect').onclick();
  ui.nav.find(node => node.dataset.page === 'scheduling').listeners.get('click')(); await flush();
  assert.equal(ui.get('routing-cap').value, '2'); assert.equal(mutations(ui).length, 0);
  assert.equal(ui.get('routing-subagent').checked, true); assert.equal(ui.get('routing-rebind').value, 'quota');
  assert.match(ui.get('reset-cards-list').textContent,/2 张，详情尚未读取/);
  ui.get('routing-cap').value = '7'; ui.get('scheduling-form').listeners.get('input')({target: ui.get('scheduling-form')});
  revision++; config = {...config, max_inflight: 3};
  await ui.get('refresh').onclick(); await flush();
  assert.equal(ui.get('routing-cap').value, '7'); assert.equal(ui.get('scheduling-save').disabled, true);
  await ui.get('scheduling-reload').onclick();
  assert.equal(ui.get('routing-cap').value, '3');
  ui.get('routing-enabled').checked = true; ui.get('routing-projects').value = 'work = account-a, account-b';
  ui.get('routing-subagent').checked = false; ui.get('routing-rebind').value = 'any';
  ui.get('scheduling-form').listeners.get('input')({target: ui.get('scheduling-form')});
  await ui.get('scheduling-form').onsubmit({preventDefault() {}});
  assert.equal(mutations(ui).length, 1); assert.equal(config.enabled, true);
  assert.deepEqual(config.projects, [{project: 'work', accounts: ['account-a', 'account-b']}]);
  assert.equal(config.cards.auto_consume, false);
  assert.equal(config.subagent_affinity, false); assert.equal(config.rebind_on, 'any');
  await ui.get('refresh').onclick(); await flush();
  assert.equal(ui.get('routing-subagent').checked, false); assert.equal(ui.get('routing-rebind').value, 'any');
});

function schedulingFixture(overrides = {}) {
  return {enabled: false, prefer_reset: true, standby_query_percent: 10, early_switch_percent: 5, quota_max_age_seconds: 300, session_ttl_seconds: 1800, max_inflight: 2,
    subagent_affinity: true, rebind_on: 'quota', projects: [],
    cards: {enabled: false, auto_consume: false, poll_seconds: 900, expiry_seconds: 86400, force_before_seconds: 1800, min_used_percent: 80}, ...overrides};
}
function schedulingPanel(handler = () => null, options = {}) {
  let revision = 0, config = schedulingFixture();
  return panel(async (url, request) => {
    const response = await handler(url, request); if (response) return response;
    if (url.endsWith('/scheduling')) {
      if (request.method === 'POST') { const body = JSON.parse(request.body); assert.equal(body.revision, revision); config = body.config; revision++; return [200, {revision, config}]; }
      return [200, {instance_id: 'a', revision, config}];
    }
    if (url.endsWith('/reset-cards')) return [200, {instance_id: 'a', accounts: [], attempts: []}];
    return basic(url);
  }, {...options, mockScheduling: true});
}
async function openScheduling(ui) {
  await ui.get('connect').onclick();
  ui.nav.find(node => node.dataset.page === 'scheduling').listeners.get('click')(); await flush();
}
function editScheduling(ui, id, value) {
  ui.get(id).value = value; ui.get('scheduling-form').listeners.get('input')({target: ui.get('scheduling-form')});
}
const submitScheduling = ui => ui.get('scheduling-form').onsubmit({preventDefault() {}});

test('Pro preference defaults off and can be saved independently', async () => {
  const ui = schedulingPanel(); await openScheduling(ui);
  assert.equal(ui.get('routing-pro').checked, false);
  ui.get('routing-pro').checked = true;
  ui.get('scheduling-form').listeners.get('input')({target: ui.get('routing-pro')});
  await submitScheduling(ui);
  assert.equal(JSON.parse(mutations(ui)[0].body).config.prefer_pro, true);
});

test('standby thresholds validate, save independently and accept zero to disable', async () => {
  const ui = schedulingPanel(); await openScheduling(ui);
  assert.equal(ui.get('routing-standby').value, '10');
  assert.equal(ui.get('routing-switch').value, '5');
  editScheduling(ui, 'routing-standby', '4'); await submitScheduling(ui);
  assert.equal(mutations(ui).length, 0);
  assert.equal(ui.document.activeElement, ui.get('routing-standby'));
  editScheduling(ui, 'routing-standby', '15');
  editScheduling(ui, 'routing-switch', '7'); await submitScheduling(ui);
  assert.equal(JSON.parse(mutations(ui)[0].body).config.early_switch_percent, 7);
  editScheduling(ui, 'routing-switch', '0'); await submitScheduling(ui);
  const saved = JSON.parse(mutations(ui)[1].body).config;
  assert.equal(saved.early_switch_percent, 0);
  assert.equal(saved.standby_query_percent, 15);
});

test('scheduling cross-field validation preserves the draft and allows correction without a reload', async () => {
  const ui = schedulingPanel(); await openScheduling(ui);
  editScheduling(ui, 'cards-expiry', '60'); editScheduling(ui, 'cards-force', '1800');
  await submitScheduling(ui);
  assert.equal(mutations(ui).length, 0); assert.equal(ui.get('scheduling-validation').hidden, false);
  assert.match(ui.get('scheduling-validation').textContent, /不能大于/);
  assert.equal(ui.document.activeElement, ui.get('cards-force'));
  editScheduling(ui, 'cards-force', '30'); await submitScheduling(ui);
  assert.equal(mutations(ui).length, 1); assert.equal(ui.get('scheduling-validation').hidden, true);
  assert.equal(ui.get('cards-expiry').value, '60'); assert.equal(ui.get('scheduling-save').disabled, false);
});

test('scheduling server validation failures keep save available and acknowledged saves need no second read', async () => {
  let reject = true;
  const ui = schedulingPanel((url, request) => {
    if (url.endsWith('/scheduling') && request.method === 'POST' && reject) { reject = false; return [400, {error: 'invalid_scheduling_settings'}]; }
  });
  await openScheduling(ui); editScheduling(ui, 'routing-cap', '7'); await submitScheduling(ui);
  assert.equal(ui.get('scheduling-save').disabled, false); assert.equal(ui.get('routing-cap').value, '7');
  assert.match(ui.get('scheduling-message').textContent, /修正后可重新保存/);
  editScheduling(ui, 'routing-cap', '8'); await submitScheduling(ui);
  assert.equal(mutations(ui).length, 2); assert.equal(ui.get('routing-cap').value, '8');
  assert.match(ui.get('scheduling-message').textContent, /全部设置已保存/);
  assert.equal(ui.calls.filter(call => call.url.endsWith('/scheduling') && !call.method).length, 2, 'Overview and explicit project navigation each read settings; saves add no confirmation read');
});

test('scheduling card switches prevent inactive automatic consumption and stop disables the editor', async () => {
  const ui = schedulingPanel(); await openScheduling(ui);
  assert.equal(ui.get('cards-auto').disabled, true);
  ui.get('cards-enabled').checked = true; ui.get('cards-enabled').onchange();
  assert.equal(ui.get('cards-auto').disabled, false);
  ui.get('cards-auto').checked = true; ui.get('cards-enabled').checked = false; ui.get('cards-enabled').onchange();
  assert.equal(ui.get('cards-auto').checked, false); assert.equal(ui.get('cards-auto').disabled, true);
  await submitScheduling(ui);
  const saved = JSON.parse(mutations(ui)[0].body).config;
  assert.equal(saved.cards.enabled, false); assert.equal(saved.cards.auto_consume, false);
  ui.get('disconnect').onclick();
  for (const id of ['scheduling-fields', 'scheduling-save', 'scheduling-reload', 'scheduling-verify', 'reset-refresh', 'reset-next']) assert.equal(ui.get(id).disabled, true, id);
  await submitScheduling(ui); assert.equal(mutations(ui).length, 1);
});

test('scheduling uncertain saves require explicit readonly verification and preserve subsequent edits', async () => {
  let revision = 0, stored = schedulingFixture(), writes = 0;
  const ui = schedulingPanel((url, request) => {
    if (!url.endsWith('/scheduling')) return;
    if (request.method === 'POST') {
      const body = JSON.parse(request.body); assert.equal(body.revision, revision);
      stored = body.config; revision++; writes++;
      if (writes === 1) throw new Error('lost acknowledgement');
      return [200, {revision, config: stored}];
    }
    // Responses may serialize config fields in a different order.
    return [200, {instance_id: 'a', revision, config: Object.fromEntries(Object.entries(stored).reverse())}];
  });
  await openScheduling(ui); editScheduling(ui, 'routing-cap', '7'); await submitScheduling(ui);
  assert.equal(ui.get('scheduling-save').disabled, true); assert.equal(ui.get('scheduling-verify').hidden, false);
  await ui.get('refresh').onclick(); await flush();
  await submitScheduling(ui); assert.equal(writes, 1);
  editScheduling(ui, 'routing-cap', '8'); editScheduling(ui, 'cards-force', ''); ui.get('reset-search').focus();
  await ui.get('scheduling-verify').onclick();
  assert.equal(ui.get('routing-cap').value, '8'); assert.equal(ui.get('scheduling-save').disabled, false);
  assert.equal(ui.get('cards-force').value, ''); assert.equal(ui.document.activeElement, ui.get('reset-search'));
  assert.match(ui.get('scheduling-message').textContent, /草稿尚未保存/);
  assert.equal(writes, 1); editScheduling(ui, 'cards-force', '1800'); await submitScheduling(ui); assert.equal(writes, 2); assert.equal(stored.max_inflight, 8);
});

test('scheduling late save responses cannot change a reconnected editor or clear verification', async () => {
  let release, sending = false;
  const ui = schedulingPanel((url, request) => {
    if (url.endsWith('/scheduling') && request.method === 'POST') {
      sending = true; return new Promise(resolve => { release = () => resolve([200, {revision: 1, config: JSON.parse(request.body).config}]); });
    }
  });
  await openScheduling(ui); editScheduling(ui, 'routing-cap', '7');
  const pending = submitScheduling(ui); await flush(); assert.equal(sending, true);
  ui.get('disconnect').onclick(); ui.get('key').value = 'fixture-key'; await ui.get('connect').onclick();
  editScheduling(ui, 'routing-cap', '8'); release(); await pending;
  assert.equal(ui.get('routing-cap').value, '8'); assert.equal(ui.get('scheduling-save').disabled, true);
  await ui.get('scheduling-verify').onclick();
  assert.equal(ui.get('scheduling-save').disabled, false); assert.equal(ui.get('routing-cap').value, '8');
  assert.equal(mutations(ui).length, 1);
});

test('scheduling rejects a write from a previous backend instance even when revisions match', async () => {
  let instance = 'a', holdRead = false, release;
  const config = schedulingFixture();
  const ui = schedulingPanel((url, request) => {
    if (url.endsWith('/overview')) return [200, {...overview(), instance_id: instance}];
    if (url.endsWith('/scheduling') && !request.method) {
      const response = [200, {instance_id: instance, revision: 0, config}];
      return holdRead ? new Promise(resolve => { release = () => resolve(response); }) : response;
    }
  });
  await openScheduling(ui); editScheduling(ui, 'routing-cap', '7');
  instance = 'b'; holdRead = true; const refresh = ui.get('refresh').onclick(); await flush();
  await submitScheduling(ui); assert.equal(mutations(ui).length, 0);
  release(); await refresh; await flush(); assert.equal(ui.get('scheduling-save').disabled, true);
  assert.equal(ui.get('routing-cap').value, '7');
});

test('reset records paginate, search, translate results and retain open details across changed observations', async () => {
  const data = {instance_id: 'a', accounts: Array.from({length: 12}, (_, index) => ({account_id: 'reset-account-' + index,
    credits: {availableCount: 1, credits: [{id: 'credit-' + index, status: 'available', expiresAt: 1900000000}]},
    summary_observed_at: '2026-10-29T01:00:00Z', details_observed_at: '2026-10-28T01:00:00Z', error_code: ''})),
    attempts: [{id: 'attempt-one', account_id: 'reset-account-0', credit_id: 'credit-0', updated_at: '2026-10-29T02:00:00Z', phase: 'skipped', outcome: 'nothingToReset', error_code: ''},
      {id: 'attempt-two', account_id: 'reset-account-1', credit_id: '<img src=x onerror=alert(1)>', phase: 'unknown', outcome: '', error_code: 'reset_timeout'}]};
  const ui = schedulingPanel(url => url.endsWith('/reset-cards') ? [200, structuredClone(data)] : null);
  await openScheduling(ui);
  assert.equal(ui.get('reset-cards-list').children.length, 10); assert.match(ui.get('reset-page-summary').textContent, /12 个账号.*1 \/ 2/);
  const detail = descendants(ui.get('reset-cards-list')).find(node => node.className === 'reset-credit-details');
  detail.open = true; detail.children[0].focus(); const focus = ui.document.activeElement;
  data.accounts[0].summary_observed_at = '2026-10-29T03:00:00Z'; await ui.get('reset-refresh').onclick();
  assert.equal(descendants(ui.get('reset-cards-list')).includes(detail), true); assert.equal(detail.open, true); assert.equal(ui.document.activeElement, focus);
  assert.match(ui.get('reset-cards-list').textContent, /数量观测.*2026.*详情观测.*2026/);
  ui.get('reset-next').onclick(); assert.equal(ui.get('reset-cards-list').children.length, 2);
  ui.get('reset-search').value = 'credit-11'; ui.get('reset-search').oninput();
  assert.equal(ui.get('reset-cards-list').children.length, 1); assert.match(ui.get('reset-cards-list').textContent, /reset-account-11/);
  ui.get('reset-search').value = ''; ui.get('reset-search').oninput(); ui.get('reset-tab-attempts').onclick();
  assert.equal(ui.get('reset-cards-list').hidden, true); assert.match(ui.get('reset-attempts-list').textContent, /没有可重置的额度窗口/);
  assert.doesNotMatch(ui.get('reset-attempts-list').textContent, /nothingToReset/);
  assert.match(ui.get('reset-attempts-list').textContent, /后台保留原兑换标识及账号保护/);
  assert.equal(descendants(ui.get('reset-attempts-list')).some(node => node.tagName === 'img'), false);
  ui.get('reset-attention').checked = true; ui.get('reset-attention').onchange();
  assert.equal(ui.get('reset-attempts-list').children.length, 1); assert.match(ui.get('reset-attempts-list').textContent, /attempt-two/);
  ui.get('display-mode').value = 'masked'; ui.get('display-mode').onchange();
  assert.doesNotMatch(ui.get('reset-attempts-list').textContent, /reset-account-1/);
  assert.equal(mutations(ui).length, 0);
});

test('reset quantity-only observations never supply a missing detail observation time', async () => {
  const ui = schedulingPanel(url => url.endsWith('/reset-cards') ? [200, {instance_id: 'a', accounts: [
    {account_id: 'empty', credits: {availableCount: 0, credits: []}, observed_at: '2026-10-29T01:00:00Z', summary_observed_at: '2026-10-29T01:00:00Z', details_observed_at: ''},
    {account_id: 'summary', credits: {availableCount: 2, credits: null}, observed_at: '2026-10-29T01:00:00Z', summary_observed_at: '2026-10-29T01:00:00Z', details_observed_at: ''}
  ], attempts: []}] : null);
  await openScheduling(ui);
  assert.equal(ui.get('reset-cards-list').children.length, 2);
  for (const row of ui.get('reset-cards-list').children) assert.match(row.textContent, /数量观测.*2026.*详情观测—/);
  ui.get('reset-attention').checked = true; ui.get('reset-attention').onchange();
  assert.equal(ui.get('reset-cards-list').children.length, 1); assert.match(ui.get('reset-cards-list').textContent, /summary/);
  assert.equal(mutations(ui).length, 0);
});

test('client directory imports validate portable absolute paths and ambiguous maps', () => {
  const {projectDirectoryKey, readProjectDirectoryMap} = require('../../../internal/v2/daemon/web/panel.js');
  assert.equal(projectDirectoryKey('/work/repo/../repo/'), '/work/repo');
  assert.equal(projectDirectoryKey('C:\\Work\\Repo'), 'c:/work/repo');
  assert.equal(projectDirectoryKey('\\\\Server\\Share\\Repo'), 'unc:/server/share/repo');
  assert.equal(projectDirectoryKey('C:relative'), ''); assert.equal(projectDirectoryKey('/work/\nrepo'), '');
  const data = {projects: [{directory: '/client/repo', project: 'repo'}, {directory: '/client/repo/nested', project: 'nested'}]};
  assert.deepEqual(readProjectDirectoryMap(JSON.stringify(data)), data.projects);
  assert.throws(() => readProjectDirectoryMap(JSON.stringify({projects: [{directory: '/client/repo', project: 'a'}, {directory: '/client/./repo/', project: 'b'}]})), /重复目录/);
  assert.throws(() => readProjectDirectoryMap(JSON.stringify({projects: [{directory: '/client/repo', project: 'bad label'}]})), /有效项目标识/);
});

async function importProjectMap(ui, projects) {
  const text = JSON.stringify({projects}); ui.get('routing-map-file').files = [{size: Buffer.byteLength(text), text: async () => text}];
  await ui.get('routing-map-file').onchange();
}
function routingButtons(ui) { return descendants(ui.get('routing-account-list')).filter(node => node.tagName === 'input' && node.type === 'checkbox'); }
function addRoutingAccount(ui) { const checkbox = routingButtons(ui).find(node => !node.checked && !node.disabled); assert.ok(checkbox, 'An available unchecked account is offered'); checkbox.checked = true; checkbox.onchange(); return checkbox; }

test('project directory imports and account matching save together without upstream or implicit writes', async () => {
  const ui = schedulingPanel(); await openScheduling(ui);
  await importProjectMap(ui, [{directory: '/client/repo', project: 'repo'}, {directory: 'C:\\Work\\Repo', project: 'repo'}]);
  assert.equal(mutations(ui).length, 0); assert.equal(ui.get('routing-project-list').children.length, 1);
  assert.match(ui.get('routing-map-message').textContent, /原有首选账号保留/);
  addRoutingAccount(ui);
  assert.match(ui.get('routing-projects').value, /repo = codex-01/);
  await submitScheduling(ui);
  assert.equal(mutations(ui).length, 1);
  const saved = JSON.parse(mutations(ui)[0].body).config;
  assert.deepEqual(saved.projects, [{project: 'repo', accounts: ['codex-01'], directories: ['/client/repo', 'C:\\Work\\Repo']}]);
  assert.equal(ui.get('routing-map-export').disabled, false);
  editScheduling(ui, 'routing-projects', 'repo = codex-01, manually-added'); await submitScheduling(ui);
  const edited = JSON.parse(mutations(ui)[1].body).config;
  assert.deepEqual(edited.projects[0].directories, ['/client/repo', 'C:\\Work\\Repo']);
  assert.equal(ui.calls.filter(call => call.method === 'POST').every(call => call.url.endsWith('/scheduling')), true);
});

test('project map conflicts and late file reads cannot overwrite an edited draft', async () => {
  const ui = schedulingPanel(); await openScheduling(ui);
  await importProjectMap(ui, [{directory: '/client/repo', project: 'repo'}]);
  await importProjectMap(ui, [{directory: '/client/other', project: 'other'}, {directory: '/client/repo/.', project: 'conflict'}]);
  assert.match(ui.get('routing-map-message').textContent, /已属于其他项目/);
  assert.equal(ui.get('routing-project-list').children.length, 1); assert.doesNotMatch(ui.get('routing-projects').value, /other/);
  let release; ui.get('routing-map-file').files = [{size: 1, text: () => new Promise(resolve => { release = resolve; })}];
  const pending = ui.get('routing-map-file').onchange();
  editScheduling(ui, 'routing-cap', '7'); release(JSON.stringify({projects: [{directory: '/client/late', project: 'late'}]})); await pending;
  assert.match(ui.get('routing-map-message').textContent, /本次导入未应用/); assert.doesNotMatch(ui.get('routing-projects').value, /late/);
  assert.equal(ui.get('routing-cap').value, '7'); assert.equal(mutations(ui).length, 0);
});

test('saved directory downloads use the launcher map format and cannot export unsaved preferences', async () => {
  const ui = schedulingPanel(); await openScheduling(ui);
  await importProjectMap(ui, [{directory: '/client/repo', project: 'repo'}]);
  assert.equal(ui.get('routing-map-export').disabled, true);
  addRoutingAccount(ui); await submitScheduling(ui);
  let downloaded;
  ui.clock.Blob = Blob; ui.clock.URL = class extends URL { static createObjectURL(blob) { downloaded = blob; return 'blob:fixture'; } static revokeObjectURL() {} };
  const create = ui.document.createElement;
  ui.document.createElement = tag => { const node = create(tag); if (tag === 'a') { node.click = () => {}; node.remove = () => node.parentNode.removeChild(node); } return node; };
  ui.get('routing-map-export').onclick();
  assert.deepEqual(JSON.parse(await downloaded.text()), {projects: [{directory: '/client/repo', project: 'repo'}]});
  assert.equal(mutations(ui).length, 1);
});

test('account matching pages are independent of the main account table and reject late search responses', async () => {
  let release, block = false;
  const ui = schedulingPanel(url => {
    const parsed = new URL(url, origin);
    if (parsed.pathname.endsWith('/accounts') && parsed.searchParams.get('limit') === '12') {
      const search = parsed.searchParams.get('search'), after = parsed.searchParams.get('after');
      const data = {...accountPage(1, [{id: search || (after ? 'account-two' : 'account-one'), status: 'available'}]), total: 2, filter_total: 2, offset: after ? 1 : 0, next_after: after || search ? '' : 'account-one'};
      if (block && search === 'early') return new Promise(resolve => { release = () => resolve([200, data]); });
      return [200, data];
    }
  });
  await openScheduling(ui); const main = ui.get('accounts').textContent;
  assert.match(ui.get('routing-account-list').textContent, /account-one/);
  await ui.get('routing-account-next').onclick(); assert.match(ui.get('routing-account-list').textContent, /account-two/);
  await ui.get('routing-account-previous').onclick(); assert.match(ui.get('routing-account-list').textContent, /account-one/);
  block = true; ui.get('routing-account-search').value = 'early'; ui.get('routing-account-search').oninput();
  const pending = ui.tick(200); await flush();
  ui.get('routing-account-search').value = 'latest'; ui.get('routing-account-search').oninput(); await ui.tick(200);
  await flush(); release(); await pending; await flush(); assert.match(ui.get('routing-account-list').textContent, /latest/); assert.doesNotMatch(ui.get('routing-account-list').textContent, /early/);
  assert.equal(ui.get('accounts').textContent, main); assert.equal(mutations(ui).length, 0);
});

test('account matching preserves directory input newlines and blocks adding disabled accounts', async () => {
  const ui = schedulingPanel(url => new URL(url, origin).searchParams.get('limit') === '12' ? [200, accountPage(1, [{id: 'disabled-account', status: 'disabled'}, {id: 'enabled-account', status: 'available'}])] : null);
  await openScheduling(ui); await importProjectMap(ui, [{directory: '/client/repo', project: 'repo'}]);
  await ui.get('routing-accounts-refresh').onclick();
  const name = descendants(ui.get('routing-project-editor')).find(node => node.id?.startsWith('routing-project-name-'));
  name.value = 'renamed'; name.oninput(); ui.get('scheduling-form').listeners.get('input')({target: ui.get('scheduling-form')});
  assert.match(ui.get('routing-projects').value, /^renamed =/);
  const directory = descendants(ui.get('routing-project-editor')).find(node => node.tagName === 'textarea');
  directory.value = '/client/repo\n'; directory.oninput(); ui.get('scheduling-form').listeners.get('input')({target: ui.get('scheduling-form')});
  const current = descendants(ui.get('routing-project-editor')).find(node => node.tagName === 'textarea');
  assert.equal(current, directory); assert.equal(current.value, '/client/repo\n');
  const buttons = routingButtons(ui); assert.equal(buttons[0].disabled, true); assert.equal(buttons[1].disabled, false);
  ui.get('display-mode').value = 'masked'; ui.get('display-mode').onchange();
  assert.doesNotMatch(ui.get('routing-account-list').textContent, /disabled-account|enabled-account/);
  ui.get('disconnect').onclick(); buttons[1].checked = true; buttons[1].onchange(); assert.equal(mutations(ui).length, 0);
});

test('project matching validation identifies the project and field that need correction', async () => {
  const ui = schedulingPanel(); await openScheduling(ui);
  await importProjectMap(ui, [{directory: '/client/repo', project: 'repo'}]);
  await submitScheduling(ui);
  assert.equal(mutations(ui).length, 0); assert.match(ui.get('scheduling-validation').textContent, /repo.*至少一个首选账号/);
  assert.equal(ui.document.activeElement, ui.get('routing-account-title'));
  addRoutingAccount(ui);
  ui.get('routing-project-add').onclick();
  const cards = ui.get('routing-project-list').children, second = ui.get('routing-project-editor');
  const name = descendants(second).find(node => node.id?.startsWith('routing-project-name-')), directory = descendants(second).find(node => node.tagName === 'textarea');
  name.value = 'second'; name.oninput(); ui.get('scheduling-form').listeners.get('input')({target: ui.get('scheduling-form')});
  directory.value = '/client/repo/.'; directory.oninput(); ui.get('scheduling-form').listeners.get('input')({target: ui.get('scheduling-form')});
  addRoutingAccount(ui); await submitScheduling(ui);
  assert.equal(mutations(ui).length, 0); assert.match(ui.get('scheduling-validation').textContent, /重复映射/);
  assert.match(ui.document.activeElement.id, /^routing-project-directories-/);
});

test('only the latest chosen directory file may apply even when the older file finishes first', async () => {
  const ui = schedulingPanel(); await openScheduling(ui);
  let first, latest;
  ui.get('routing-map-file').files = [{size: 1, text: () => new Promise(resolve => { first = resolve; })}];
  const older = ui.get('routing-map-file').onchange();
  ui.get('routing-map-file').files = [{size: 1, text: () => new Promise(resolve => { latest = resolve; })}];
  const newer = ui.get('routing-map-file').onchange();
  first(JSON.stringify({projects: [{directory: '/client/older', project: 'older'}]})); await older;
  assert.doesNotMatch(ui.get('routing-projects').value, /older/);
  latest(JSON.stringify({projects: [{directory: '/client/latest', project: 'latest'}]})); await newer;
  assert.match(ui.get('routing-projects').value, /latest/); assert.doesNotMatch(ui.get('routing-projects').value, /older/);
  assert.equal(mutations(ui).length, 0);
});


test('observed directory projects create named account preferences without client maps and keep drafts during discovery', async () => {
  let revision = 0, config = schedulingFixture();
  let observed = Array.from({length: 12}, (_, index) => ({project: 'dir-' + index.toString(16).padStart(64, '0'), name: 'repo-' + index, first_seen: '2026-10-30T01:00:00Z', last_seen: '2026-10-30T02:00:00Z'}));
  const ui = schedulingPanel((url, request) => {
    if (!url.endsWith('/scheduling')) return;
    if (request.method === 'POST') { const body = JSON.parse(request.body); assert.equal(body.revision, revision); config = body.config; revision++; }
    return [200, {instance_id: 'a', revision, config, observed_projects: observed}];
  });
  await openScheduling(ui);
  assert.equal(ui.get('routing-observed-list').children.length, 10);
  ui.get('routing-observed-next').onclick(); assert.equal(ui.get('routing-observed-list').children.length, 2);
  ui.get('routing-observed-search').value = 'repo-0'; ui.get('routing-observed-search').oninput();
  assert.equal(ui.get('routing-observed-list').children.length, 1);
  descendants(ui.get('routing-observed-list')).find(node => node.tagName === 'button').onclick();
  assert.equal(mutations(ui).length, 0);
  addRoutingAccount(ui);
  const alias = descendants(ui.get('routing-project-editor')).find(node => node.id?.startsWith('routing-project-alias-'));
  alias.value = '商城后台'; alias.oninput(); ui.get('scheduling-form').listeners.get('input')({target: ui.get('scheduling-form')});
  observed = [...observed, {project:'dir-' + 'f'.repeat(64),name:'new repo',last_seen:'2026-10-30T03:00:00Z'}];
  await ui.get('refresh').onclick(); await flush();
  assert.equal(descendants(ui.get('routing-project-editor')).find(node => node.id === alias.id).value, '商城后台');
  assert.equal(ui.get('scheduling-save').disabled, false);
  await submitScheduling(ui);
  assert.equal(mutations(ui).length, 1);
  assert.deepEqual(config.projects, [{project:observed[0].project,accounts:['codex-01'],name:'商城后台'}]);
  assert.equal(ui.get('routing-map-export').disabled, true);
  descendants(ui.get('routing-observed-list')).find(node => node.tagName === 'button').onclick();
  assert.equal(ui.get('routing-project-list').children.length, 1);
  assert.match(ui.get('routing-account-title').textContent, /商城后台/);
  ui.get('disconnect').onclick();
  assert.doesNotMatch(ui.get('routing-observed-list').textContent, /repo-0/);
});

test('selected-account queries share one batch lock across repeated main and header clicks', async () => {
  const submitted = []; let release, serial = 0;
  const ui = panel((url, request) => {
    if (url.endsWith('/jobs') && request.method === 'POST') {
      const target = JSON.parse(request.body).account_id;
      submitted.push({target, key: request.headers['Idempotency-Key']});
      if (target === 'selected-a') return new Promise(resolve => { release = () => resolve([202, {job_id: 'job-a', instance_id: 'a'}]); });
      return [202, {job_id: 'job-b', instance_id: 'a'}];
    }
    if (url.includes('/jobs?')) return [200, {...view(), job_id: new URL(url, origin).searchParams.get('job_id'), phase: 'completed', items: []}];
    return url.endsWith('/overview') ? [200, overview()] : [200, accountPage(1, [{id: 'selected-a', status: 'available'}, {id: 'selected-b', status: 'available'}])];
  }, {crypto: {randomUUID: () => 'selected-key-' + ++serial}});
  await ui.get('connect').onclick();
  for (const checkbox of descendants(ui.get('accounts')).filter(node => node.className === 'account-select')) { checkbox.checked = true; checkbox.onchange(); }
  const first = ui.get('query').onclick(); await flush();
  assert.equal(ui.get('query').disabled, true); assert.equal(ui.get('header-query').disabled, true);
  await ui.get('query').onclick(); await ui.get('header-query').listeners.get('click')();
  assert.deepEqual(submitted.map(item => item.target), ['selected-a']);
  release(); await first;
  assert.deepEqual(submitted.map(item => item.target), ['selected-a', 'selected-b']);
  assert.equal(new Set(submitted.map(item => item.key)).size, 2);
  assert.equal(ui.get('query').disabled, false); assert.equal(ui.get('header-query').disabled, false);
});

test('disconnecting an in-flight selected batch clears selection and prevents the old loop continuing after reconnect', async () => {
  const submitted = []; let release, serial = 0;
  const ui = panel((url, request) => {
    if (url.endsWith('/jobs') && request.method === 'POST') {
      const target = JSON.parse(request.body).account_id; submitted.push(target);
      if (target === 'selected-a') return new Promise(resolve => { release = () => resolve([202, {job_id: 'old-a', instance_id: 'a'}]); });
      return [202, {job_id: 'new-batch', instance_id: 'a'}];
    }
    if (url.includes('/jobs?')) return [200, {...view(), job_id: new URL(url, origin).searchParams.get('job_id'), phase: 'completed', items: []}];
    return url.endsWith('/overview') ? [200, overview()] : [200, accountPage(1, [{id: 'selected-a', status: 'available'}, {id: 'selected-b', status: 'available'}])];
  }, {crypto: {randomUUID: () => 'reconnect-key-' + ++serial}});
  await ui.get('connect').onclick();
  for (const checkbox of descendants(ui.get('accounts')).filter(node => node.className === 'account-select')) { checkbox.checked = true; checkbox.onchange(); }
  const oldBatch = ui.get('query').onclick(); await flush();
  ui.get('disconnect').onclick(); ui.get('key').value = 'new-key'; await ui.get('connect').onclick();
  release(); await oldBatch;
  assert.deepEqual(submitted, ['selected-a']);
  assert.equal(descendants(ui.get('accounts')).filter(node => node.className === 'account-select').some(node => node.checked), false);
  await ui.get('header-query').listeners.get('click')();
  assert.deepEqual(submitted, ['selected-a', '']);
});

function recordedCallbacks() {
  const callbacks = {};
  return {callbacks, records: {mount(options) {
    Object.assign(callbacks, options);
    return {show() {}, refresh() {}, disconnect() {}, setContext() {}};
  }}};
}

test('compact account reads keep batch membership and page through full job progress', async () => {
  const {callbacks, records} = recordedCallbacks();
  const target = 'team+account@01', counts = {total: 24, completed: 23, failed: 1, waiting: 0, querying: 0};
  const batch = historyRecord({job_id: 'batch', account_id: '', trigger: 'manual_batch', source: 'manual', status: 'failed'});
  const ui = panel(url => {
    const path = new URL(url, origin);
    if (path.pathname.endsWith('/overview')) {
      const data = overview(30); data.capabilities.compact_panel_reads = true; return [200, data];
    }
    if (path.pathname.endsWith('/accounts') && path.searchParams.get('account_id') === target) return [200, accountPage(30, [{id: target, status: 'available'}])];
    if (path.pathname.endsWith('/task-history') && path.searchParams.get('account_id') === target) return [200, historyPage([batch])];
    if (path.pathname.endsWith('/jobs') && path.searchParams.get('job_id') === 'batch') {
      const page = Number(path.searchParams.get('page'));
      if (path.searchParams.get('status') === 'failed') return [200, {...view('a', 30), job_id: 'batch', phase: 'failed', items: [{account_id: 'member-0', phase: 'failed'}], item_status: 'failed', item_page: 1, counts}];
      const items = Array.from({length: page === 1 ? 20 : 4}, (_, i) => {
        const n = (page - 1) * 20 + i;
        return {account_id: 'member-' + n, phase: n ? 'completed' : 'failed'};
      });
      return [200, {...view('a', 30), job_id: 'batch', phase: 'failed', trigger: 'manual_batch', items, item_page: page, counts}];
    }
    return basic(url);
  }, {records});
  await ui.get('connect').onclick(); callbacks.onViewAccount(target); await flush();
  const row = descendants(ui.get('account-detail')).find(node => node.tagName === 'button' && node.textContent.includes('额度查询 ·'));
  assert.ok(row, 'a batch without a single account target must appear in the account history');
  row.onclick(); await flush();
  const body = ui.get('history-detail-body');
  assert.match(body.textContent, /成功 23 \/ 失败 1 \/ 共 24/);
  const next = descendants(body).find(node => node.tagName === 'button' && node.textContent === '下一页');
  assert.equal(next.disabled, false); await next.onclick(); await flush();
  assert.match(body.textContent, /第 2 \/ 2 页/); assert.match(body.textContent, /member-23/);
  assert.doesNotMatch(body.textContent, /member-0\b/);
  assert.match(body.textContent, /逐账号结果 · 24 个账号/);
  assert.equal(descendants(body).find(node => node.tagName === 'button' && node.textContent === '下一页').disabled, true);
  await ui.get('history-verify').onclick(); await flush();
  assert.match(body.textContent, /第 2 \/ 2 页/);
  assert.deepEqual(ui.calls.filter(call => call.url.includes('/jobs?job_id=batch')).map(call => new URL(call.url, origin).searchParams.get('page')), ['1','2','2']);
  await descendants(body).find(node => node.tagName === 'button' && node.textContent === '只看失败账号').onclick(); await flush();
  assert.match(body.textContent, /member-0/); assert.doesNotMatch(body.textContent, /member-23/);
  await ui.get('history-verify').onclick(); await flush();
  assert.match(body.textContent, /查看全部账号/);
  assert.match(body.textContent, /成功 23 \/ 失败 1 \/ 共 24/);
  assert.equal(mutations(ui).length, 0);
});

test('compact polling reuses overview progress and batches only missing tracked jobs', async () => {
  let submitted = 0;
  const summary = id => ({id, phase: 'running', target: '', completed: 1, failed: 0, total: 2, querying: 1, waiting: 0});
  const ui = panel((url, options) => {
    if (url.endsWith('/overview')) {
      const data = overview(30); data.capabilities.compact_panel_reads = true;
      if (submitted) data.dashboard.recent_jobs = [summary('job1')];
      return [200, data];
    }
    if (url.endsWith('/jobs') && options.method === 'POST') return [202, {...view(), job_id: 'job' + ++submitted}];
    if (url.includes('/jobs?kind=summaries')) {
      const ids = new URL(url, origin).searchParams.get('job_id').split(',');
      return [200, {...view('a', 30), jobs: ids.map(summary)}];
    }
    return basic(url);
  });
  await ui.get('connect').onclick();
  for (let i = 0; i < 3; i++) await ui.get('query').onclick();
  const calls = ui.calls.filter(call => call.url.includes('/jobs?'));
  assert.deepEqual(calls.map(call => new URL(call.url, origin).searchParams.get('job_id')), ['job2', 'job2,job3']);
  assert.ok(calls.every(call => call.url.includes('kind=summaries')));
});

test('API Key account tab lists unobserved keys, searches across pages and edits shared names', async () => {
  const keys = Array.from({length: 21}, (_, index) => 'sk-private-client-' + String(index).padStart(4, '0'));
  const storageKey = 'api-key-names:v1:' + origin;
  const storage = {[storageKey]: JSON.stringify({[nameFingerprint(origin, keys[0])]: '已命名电脑'})};
  const ui = panel((url, options) => {
    if (url.endsWith('/api-keys')) return [200, {'api-keys': keys}];
    if (url.endsWith('/traffic-callers')) return [200, {callers: JSON.parse(options.body).scopes.map(scope => 'caller-' + scope)}];
    return basic(url);
  }, {storage});
  assert.equal(ui.get('caller-keys-refresh').disabled, true);
  await ui.get('connect').onclick();
  ui.nav.find(node => node.dataset.page === 'keys').listeners.get('click')(); await flush();
  const list = ui.get('caller-keys-list'), buttons = () => descendants(list).filter(node => node.tagName === 'button' && node.textContent === '修改名称');
  assert.equal(ui.get('document-body').dataset.page, 'keys');
  assert.equal(ui.get('accounts-navigation').hidden, false);
  assert.match(ui.get('caller-keys-count').textContent, /共 21 个 · 已命名 1 个/);
  assert.equal(buttons().length, 20);
  ui.get('caller-keys-next').onclick();
  assert.equal(buttons().length, 1); assert.match(list.textContent, /0020/);
  assert.equal(ui.get('caller-keys-next').disabled, true);
  buttons()[0].onclick(); ui.get('caller-name-value').value = '分页电脑';
  await ui.get('caller-name-form').onsubmit({preventDefault() {}});
  assert.match(ui.get('caller-keys-page').textContent, /第 2 \/ 2 页/);
  assert.equal(buttons().length, 1); assert.match(list.textContent, /分页电脑/);
  ui.get('caller-keys-search').value = '已命名电脑'; ui.get('caller-keys-search').oninput();
  assert.equal(buttons().length, 1); assert.match(list.textContent, /已命名电脑/);
  ui.get('caller-keys-search').value = '0020'; ui.get('caller-keys-search').oninput();
  assert.equal(buttons().length, 1);
  buttons()[0].onclick();
  assert.equal(ui.get('caller-name-value').value, '分页电脑');
  ui.get('caller-name-value').value = '新电脑 <img src=x>';
  await ui.get('caller-name-form').onsubmit({preventDefault() {}});
  assert.match(list.textContent, /新电脑 <img src=x>/);
  assert.equal(readCallerNames(ui.clock, '/v0/management/codex-window-refresh/v2')[nameFingerprint(origin, keys[20])], '新电脑 <img src=x>');
  assert.equal(readCallerNames(ui.clock, '/v0/management/codex-window-refresh/v2')[nameFingerprint(origin, keys[0])], '已命名电脑');
  buttons()[0].onclick(); ui.get('caller-name-value').value = '';
  await ui.get('caller-name-form').onsubmit({preventDefault() {}});
  assert.match(list.textContent, /未命名/);
  assert.equal(buttons().length, 1);
  ui.get('caller-keys-search').value = '不存在'; ui.get('caller-keys-search').oninput();
  assert.match(list.textContent, /没有匹配/);
  assert.equal(ui.calls.some(call => call.url.endsWith('/api-keys') && (call.method || 'GET') !== 'GET'), false);
  for (const key of keys) {
    assert.equal(ui.get('document-root').textContent.includes(key), false);
    assert.equal(JSON.stringify(ui.calls).includes(key), false);
    assert.equal(JSON.stringify(storage).includes(key), false);
  }
});

test('API Key request shortcut selects user history with the exact caller identity', async () => {
  const caller = 'caller-' + 'a'.repeat(64), key = 'sk-private-history-key-9876';
  let selectedCaller = '';
  const records = {mount() { return {show() {}, showCaller(id) { selectedCaller = id; }, refresh() {}, disconnect() {}, setContext() {}}; }};
  const ui = panel(url => url.endsWith('/api-keys') ? [200, {'api-keys': [key]}] : url.endsWith('/traffic-callers') ? [200, {callers: [caller]}] : basic(url), {records});
  await ui.get('connect').onclick(); await flush();
  ui.nav.find(node => node.dataset.page === 'keys').listeners.get('click')(); await flush();
  const view = descendants(ui.get('caller-keys-list')).find(node => node.textContent === '查看请求');
  assert.equal(view.disabled, false); view.onclick(); await flush();
  assert.equal(selectedCaller, caller);
  assert.equal(ui.get('document-body').dataset.page, 'history');
  assert.equal(ui.get('task-history-root').hidden, true);
  assert.equal(ui.recordNav.find(node => node.dataset.recordPage === 'users').getAttribute('aria-selected'), 'true');
  assert.equal(ui.calls.some(call => call.url.endsWith('/api-keys') && (call.method || 'GET') !== 'GET'), false);
  assert.equal(JSON.stringify(ui.calls).includes(key), false);
  ui.get('disconnect').onclick(); selectedCaller = ''; view.onclick();
  assert.equal(selectedCaller, '');
});

test('API Key list retries failed reads, reloads changed inventory and clears on disconnect', async () => {
  let keys = ['sk-client-private-key-1234'], failure = false, release;
  const ui = panel((url, options) => {
    if (url.endsWith('/api-keys')) {
      if (failure) return [503, {error: 'backend_unavailable'}];
      if (release === false) return new Promise(resolve => { release = () => resolve([200, {'api-keys': keys}]); });
      return [200, {'api-keys': keys}];
    }
    if (url.endsWith('/traffic-callers')) return [200, {callers: JSON.parse(options.body).scopes.map(scope => 'caller-' + scope)}];
    return basic(url);
  });
  ui.nav.find(node => node.dataset.page === 'keys').listeners.get('click')();
  await ui.get('connect').onclick(); await flush();
  assert.match(ui.get('caller-keys-list').textContent, /1234/);
  failure = true; await ui.get('caller-keys-refresh').onclick();
  assert.match(ui.get('caller-keys-message').textContent, /读取 CPA Key 清单失败/);
  assert.equal(descendants(ui.get('caller-keys-list')).some(node => node.tagName === 'button'), false);
  assert.equal(ui.get('caller-keys-refresh').disabled, false);
  failure = false; keys = []; await ui.get('caller-keys-refresh').onclick();
  assert.match(ui.get('caller-keys-list').textContent, /尚未配置/);
  keys = ['sk-client-new-key-5678']; await ui.get('refresh').onclick();
  assert.match(ui.get('caller-keys-list').textContent, /5678/);
  release = false;
  const pending = ui.get('caller-keys-refresh').onclick(); await flush();
  ui.get('disconnect').onclick(); release(); await pending;
  assert.equal(ui.get('caller-keys-list').textContent, '尚未连接');
  assert.equal(ui.get('caller-keys-search').value, '');
  assert.equal(ui.get('caller-keys-refresh').disabled, true);
  assert.equal(ui.get('caller-keys-count').textContent, '');
});

test('caller names update from CPA storage and deletion restores the masked key', async () => {
  const key = 'local-client-key', caller = 'caller-' + 'a'.repeat(64), fingerprint = nameFingerprint(origin, key);
  const storageKey = 'api-key-names:v1:' + origin, storage = {[storageKey]: JSON.stringify({[fingerprint]: '办公电脑'})};
  let display, updates = 0;
  const records = {callerLabel: () => '调用方 aaaaaaaa', mount(options) {
    display = options.displayCaller;
    return {show() {}, refresh() {}, disconnect() {}, setContext(value) { if (value.displayCaller) { display = value.displayCaller; updates++; } }};
  }};
  const ui = panel((url, options) => url.endsWith('/api-keys') ? [200, {'api-keys': [key]}] : url.endsWith('/traffic-callers') ? [200, {callers: [caller]}] : basic(url), {storage, records});
  await ui.get('connect').onclick(); await flush();
  assert.equal(display(caller), '办公电脑');
  storage[storageKey] = JSON.stringify({[fingerprint]: '笔记本'});
  ui.events.get('storage')({key: storageKey}); await flush();
  assert.equal(display(caller), '笔记本');
  const lookups = ui.calls.filter(call => call.url.endsWith('/traffic-callers')).length;
  delete storage[storageKey]; ui.events.get('storage')({key: storageKey}); await flush();
  assert.equal(display(caller), maskedAPIKey(key));
  assert.equal(ui.calls.filter(call => call.url.endsWith('/traffic-callers')).length, lookups);
  assert.ok(updates >= 3);
  assert.equal(JSON.stringify(storage).includes(key), false);
});

test('caller key names edit the CPA shared map and clear locally without ever updating the actual key list', async () => {
  const key = 'sk-example-private-client-5678', caller = 'caller-' + 'd'.repeat(64), storageKey = 'api-key-names:v1:' + origin;
  const fingerprint = nameFingerprint(origin, key), storage = {};
  const {callbacks, records} = recordedCallbacks();
  let keyInfo;
  records.mount = options => { Object.assign(callbacks, options); keyInfo = options.callerKeyInfo; return {show() {}, refresh() {}, disconnect() {}, setContext(value) { if (value.callerKeyInfo) keyInfo = value.callerKeyInfo; }}; };
  const ui = panel(url => url.endsWith('/api-keys') ? [200, {'api-keys': [key]}] : url.endsWith('/traffic-callers') ? [200, {callers: [caller]}] : basic(url), {records, storage});
  await ui.get('connect').onclick(); await flush();
  assert.deepEqual({...keyInfo(caller)}, {name: '', maskedKey: 'sk-e••••••••5678'});
  callbacks.onRenameCaller(caller);
  assert.equal(ui.get('caller-name-dialog').open, true);
  assert.equal(ui.get('caller-name-key').textContent, 'sk-e••••••••5678');
  ui.get('caller-name-value').value = '办公室 <img src=x>';
  await ui.get('caller-name-form').onsubmit({preventDefault() {}});
  assert.equal(ui.get('caller-name-dialog').hidden, true);
  assert.equal(readCallerNames(ui.clock, '/v0/management/codex-window-refresh/v2')[fingerprint], '办公室 <img src=x>');
  assert.equal(callbacks.displayCaller(caller), '办公室 <img src=x>');
  assert.equal(keyInfo(caller).name, '办公室 <img src=x>');
  callbacks.onRenameCaller(caller); ui.get('caller-name-value').value = '';
  await ui.get('caller-name-form').onsubmit({preventDefault() {}});
  assert.equal(keyInfo(caller).name, ''); assert.equal(keyInfo(caller).maskedKey, 'sk-e••••••••5678');
  assert.equal(callbacks.displayCaller(caller), 'sk-e••••••••5678');
  assert.equal(readCallerNames(ui.clock, '/v0/management/codex-window-refresh/v2')[fingerprint], undefined);
  assert.equal(ui.calls.some(call => call.url.endsWith('/api-keys') && (call.method || 'GET') !== 'GET'), false);
  assert.equal(JSON.stringify(storage).includes(key), false);
  assert.equal(JSON.stringify(ui.calls).includes(key), false);
  assert.ok(storage[storageKey]);
});

test('caller name dialog retains its draft when a key is deleted or a concurrent name edit conflicts', async () => {
  for (const scenario of ['deleted', 'conflict', 'storage-denied', 'disconnect']) {
    const clientKey = 'sk-private-client-key-6789', caller = 'caller-' + 'e'.repeat(64), fingerprint = nameFingerprint(origin, clientKey);
    const storageKey = 'api-key-names:v1:' + origin, storage = {[storageKey]: JSON.stringify({[fingerprint]: '原名称'})};
    const {callbacks, records} = recordedCallbacks(); let keys = [clientKey], release;
    const ui = panel(url => {
      if (url.endsWith('/api-keys')) return release === false ? new Promise(resolve => { release = () => resolve([200, {'api-keys': keys}]); }) : [200, {'api-keys': keys}];
      return url.endsWith('/traffic-callers') ? [200, {callers: [caller]}] : basic(url);
    }, {records, storage, storageBlocked: scenario === 'storage-denied'});
    await ui.get('connect').onclick(); await flush(); callbacks.onRenameCaller(caller); ui.get('caller-name-value').value = '待保存草稿';
    if (scenario === 'deleted') keys = [];
    if (scenario === 'conflict') storage[storageKey] = JSON.stringify({[fingerprint]: '其他页面修改'});
    if (scenario === 'disconnect') release = false;
    const pending = ui.get('caller-name-form').onsubmit({preventDefault() {}}); await flush();
    if (scenario === 'disconnect') { ui.get('disconnect').onclick(); release(); }
    await pending;
    assert.equal(readCallerNames(ui.clock, '/v0/management/codex-window-refresh/v2')[fingerprint], scenario === 'conflict' ? '其他页面修改' : '原名称');
    if (scenario !== 'disconnect') { assert.equal(ui.get('caller-name-dialog').open, true); assert.equal(ui.get('caller-name-value').value, '待保存草稿'); assert.ok(ui.get('caller-name-message').textContent); }
  }
});

test('caller revalidation keeps a known label while pending and revokes it after a failed read', async () => {
  const key = 'sk-private-refresh-key-3456', caller = 'caller-' + 'f'.repeat(64);
  const {callbacks, records} = recordedCallbacks(); records.callerLabel = () => '未匹配 Key';
  let delayed = false, release;
  const ui = panel(url => {
    if (url.endsWith('/api-keys')) return delayed ? new Promise(resolve => { release = () => resolve([503, {error: 'backend_unavailable'}]); }) : [200, {'api-keys': [key]}];
    return url.endsWith('/traffic-callers') ? [200, {callers: [caller]}] : basic(url);
  }, {records});
  await ui.get('connect').onclick(); await flush();
  delayed = true; const pending = ui.get('caller-keys-refresh').onclick(); await flush();
  assert.equal(callbacks.displayCaller(caller), maskedAPIKey(key));
  release(); await pending;
  assert.equal(callbacks.displayCaller(caller), '未匹配 Key');
  assert.equal(callbacks.callerKeyInfo(caller), null);
});

test('caller lookup failure and a late disconnected lookup keep anonymous caller labels', async () => {
  const clientKey = 'caller-key', caller = 'caller-' + 'b'.repeat(64), storageKey = 'api-key-names:v1:' + origin;
  for (const failure of [true, false]) {
    let display, release;
    const records = {callerLabel: () => '调用方 bbbbbbbb', mount(options) {
      display = options.displayCaller;
      return {show() {}, refresh() {}, disconnect() {}, setContext() {}};
    }};
    const ui = panel(url => {
      if (url.endsWith('/api-keys')) return [200, {'api-keys': [clientKey]}];
      if (url.endsWith('/traffic-callers')) return failure ? [404, {error: 'not_found'}] : new Promise(resolve => { release = () => resolve([200, {callers: [caller]}]); });
      return basic(url);
    }, {records, storage: {[storageKey]: JSON.stringify({[nameFingerprint(origin, clientKey)]: '私有备注'})}});
    await ui.get('connect').onclick(); await flush();
    if (!failure) { ui.get('disconnect').onclick(); release(); await flush(); }
    assert.equal(display(caller), '调用方 bbbbbbbb');
  }
});

test('a slower task open cannot replace a newer task of another type', async () => {
  for (const olderKind of ['query', 'wake']) {
    const {callbacks, records} = recordedCallbacks(); let release;
    const detail = (id, kind) => ({...view('a', 30), job_id: id, account_id: id + '-account', reason: 'manual', trigger: 'manual_single', phase: 'completed', items: [], created_at: '2026-10-31T01:00:00Z'});
    const ui = panel(url => {
      if (url.includes('/jobs?') || url.includes('/wake-jobs?')) {
        const id = new URL(url, origin).searchParams.get('job_id'), kind = url.includes('/wake-jobs?') ? 'wake' : 'query';
        return id === 'older-task' ? new Promise(resolve => { release = () => resolve([200, detail(id, kind)]); }) : [200, detail(id, kind)];
      }
      return basic(url);
    }, {records});
    await ui.get('connect').onclick();
    const older = callbacks.onTask('older-task', olderKind); await flush();
    await callbacks.onTask('newer-task', olderKind === 'query' ? 'wake' : 'query');
    assert.match(ui.get('history-detail-body').textContent, /newer-task/);
    release(); await older; await flush();
    assert.match(ui.get('history-detail-body').textContent, /newer-task/);
    assert.doesNotMatch(ui.get('history-detail-body').textContent, /older-task/);
    assert.equal(mutations(ui).length, 0);
  }
});

test('navigating away while opening a task prevents the late response restoring the records page', async () => {
  for (const kind of ['query', 'wake']) {
    const {callbacks, records} = recordedCallbacks(); let release;
    const ui = panel(url => url.includes('/jobs?') || url.includes('/wake-jobs?')
      ? new Promise(resolve => { release = () => resolve([200, {...view('a', 30), job_id: 'slow-task', account_id: 'recorded-account', phase: 'completed', items: []}]); }) : basic(url), {records});
    await ui.get('connect').onclick();
    const opening = callbacks.onTask('slow-task', kind); await flush();
    ui.nav.find(node => node.dataset.page === 'diagnostics').listeners.get('click')();
    release(); await opening; await flush();
    assert.equal(ui.document.body.dataset.page, 'diagnostics');
    assert.equal(ui.get('history-copy').disabled, true);
    assert.equal(mutations(ui).length, 0);
  }
});

test('project search filters labels and identifiers without dropping hidden projects from a saved draft', async () => {
  const projects = [{project: 'project-one', name: '商城后台', accounts: ['codex-01']}, {project: 'project-two', name: '代码审查', accounts: ['codex-01']}];
  let config = schedulingFixture({projects}), revision = 0;
  const ui = schedulingPanel((url, request) => {
    if (!url.endsWith('/scheduling')) return;
    if (request.method === 'POST') { config = JSON.parse(request.body).config; revision++; }
    return [200, {instance_id: 'a', revision, config}];
  });
  await openScheduling(ui);
  const original = ui.get('routing-projects').value;
  ui.get('routing-project-search').value = '商城'; ui.get('routing-project-search').oninput();
  assert.match(ui.get('routing-project-list').textContent, /商城后台/); assert.doesNotMatch(ui.get('routing-project-list').textContent, /代码审查/);
  ui.get('routing-project-search').value = 'PROJECT-TWO'; ui.get('routing-project-search').oninput();
  assert.match(ui.get('routing-project-list').textContent, /代码审查/); assert.doesNotMatch(ui.get('routing-project-list').textContent, /商城后台/);
  assert.equal(ui.get('routing-projects').value, original); assert.equal(mutations(ui).length, 0);
  editScheduling(ui, 'cards-expiry', '120000'); await submitScheduling(ui);
  assert.deepEqual(config.projects, projects); assert.equal(config.cards.expiry_seconds, 120000);
  assert.equal(config.cards.poll_seconds, 900, 'Legacy field must survive without controlling periodic reads');
});

test('account details include completed tasks in the exact account scope and reject a prior account response', async () => {
  let release;
  const {callbacks, records} = recordedCallbacks();
  const ui = panel(url => {
    if (url.includes('/task-history?search=')) {
      const id = new URL(url, origin).searchParams.get('search');
      const data = historyPage([historyRecord({job_id: id + '-completed', account_id: id}), historyRecord({job_id: id + '-substring', account_id: id + '0', status: 'failed'})]);
      return id === 'account-a' ? new Promise(resolve => { release = () => resolve([200, data]); }) : [200, data];
    }
    if (url.endsWith('/reset-cards')) return [200, {instance_id: 'a', accounts: [], attempts: []}];
    return url.endsWith('/overview') ? [200, overview()] : [200, accountPage(1, [{id: 'account-a', status: 'available'}, {id: 'account-b', status: 'available'}])];
  }, {records});
  await ui.get('connect').onclick(); callbacks.onViewAccount('account-a'); await flush();
  callbacks.onViewAccount('account-b'); await flush();
  const recent = () => descendants(ui.get('account-detail')).find(node => node.className === 'detail-section' && node.textContent.startsWith('最近任务'));
  assert.match(recent().textContent, /已完成/); assert.doesNotMatch(recent().textContent, /失败/);
  release(); await flush();
  assert.match(ui.get('account-detail').textContent, /account-b/); assert.doesNotMatch(ui.get('account-detail').textContent, /account-a/);
  assert.match(recent().textContent, /已完成/); assert.equal(mutations(ui).length, 0);
});

test('an unconfirmed all-account batch keeps its original body and idempotency key after account selection changes', async () => {
  for (const entry of ['main', 'header']) {
    let writes = 0, serial = 0;
    const ui = panel((url, request) => {
      if (url.endsWith('/jobs') && request.method === 'POST') {
        if (++writes <= 2) throw new Error('lost original batch acknowledgement');
        return [202, {instance_id: 'a', job_id: 'original-batch'}];
      }
      if (url.includes('/jobs?')) return [200, {...view(), job_id: 'original-batch', phase: 'completed', items: []}];
      return url.endsWith('/overview') ? [200, overview()] : [200, accountPage()];
    }, {crypto: {randomUUID: () => 'original-batch-key-' + ++serial}});
    await ui.get('connect').onclick(); await ui.get('query').onclick();
    assert.equal(writes, 2); assert.match(ui.get('query').textContent, /核实批量查询/);
    const checkbox = descendants(ui.get('accounts')).find(node => node.className === 'account-select');
    checkbox.checked = true; checkbox.onchange();
    if (entry === 'main') await ui.get('query').onclick(); else await ui.get('header-query').listeners.get('click')();
    const posts = mutations(ui).filter(call => call.url.endsWith('/jobs'));
    assert.equal(posts.length, 3);
    assert.deepEqual(posts.map(call => JSON.parse(call.body).account_id), ['', '', '']);
    assert.equal(new Set(posts.map(call => call.body)).size, 1);
    assert.equal(new Set(posts.map(call => call.headers['Idempotency-Key'])).size, 1);
  }
});

test('plugin wake task links reject mismatched IDs and unknown phases without replacing an accepted task', async () => {
  for (const invalid of [{job_id: 'different-wake'}, {phase: 'unrecognized-phase'}]) {
    const {callbacks, records} = recordedCallbacks();
    const ui = panel(url => {
      if (url.includes('/wake-jobs?')) return [200, {...view('a', 30), job_id: 'requested-wake', account_id: 'codex-01', phase: 'completed', ...invalid}];
      if (url.includes('/jobs?')) return [200, {...view('a', 30), job_id: 'accepted-query', account_id: 'codex-01', trigger: 'manual_single', phase: 'completed', items: []}];
      return basic(url);
    }, {records});
    await ui.get('connect').onclick(); await callbacks.onTask('accepted-query', 'query'); await flush();
    assert.match(ui.get('history-detail-body').textContent, /accepted-query/);
    await callbacks.onTask('requested-wake', 'wake'); await flush();
    assert.match(ui.get('history-detail-body').textContent, /accepted-query/);
    assert.doesNotMatch(ui.get('history-detail-body').textContent, /requested-wake|different-wake|unrecognized-phase/);
    assert.ok(ui.get('error').textContent); assert.equal(mutations(ui).length, 0);
  }
});

test('account task lookup failures remain distinguishable from an observed empty history and recover on refresh', async () => {
  let fail = true;
  const {callbacks, records} = recordedCallbacks();
  const ui = panel(url => {
    if (url.includes('/task-history?search=')) return fail ? [503, {error: 'storage_unavailable'}] : [200, historyPage([historyRecord({job_id: 'recovered-account-task', account_id: 'codex-01'})])];
    if (url.endsWith('/reset-cards')) return [200, {instance_id: 'a', accounts: [], attempts: []}];
    return basic(url);
  }, {records});
  await ui.get('connect').onclick(); callbacks.onViewAccount('codex-01'); await flush();
  const recent = () => descendants(ui.get('account-detail')).find(node => node.className === 'detail-section' && node.textContent.startsWith('最近任务'));
  assert.match(recent().textContent, /读取失败/); assert.doesNotMatch(recent().textContent, /暂无最近任务/);
  fail = false; await ui.get('refresh').onclick(); await flush();
  assert.match(recent().textContent, /已完成/); assert.doesNotMatch(recent().textContent, /读取失败|暂无最近任务/);
  fail = true; await ui.get('refresh').onclick(); await flush();
  assert.match(recent().textContent, /读取失败/); assert.match(recent().textContent, /已完成/);
  assert.doesNotMatch(recent().textContent, /暂无最近任务/);
  assert.equal(mutations(ui).length, 0);
});

test('the records header refresh reads the active records page without resetting account pagination or creating tasks', async () => {
  let refreshes = 0;
  const ui = panel(url => url.endsWith('/api-keys') ? [200, {'api-keys': []}] : basic(url), {records: {mount: () => ({setContext() {}, show() {}, disconnect() {}, refresh() { refreshes++; }})}});
  await ui.get('connect').onclick();
  ui.nav.find(node => node.dataset.page === 'history').listeners.get('click')();
  const before = ui.calls.length;
  await ui.get('refresh').onclick();
  assert.equal(ui.get('refresh-label').textContent, '刷新记录');
  assert.equal(refreshes, 1); assert.equal(ui.calls.length, before + 1);
  assert.ok(ui.calls.slice(before).every(call => call.url.endsWith('/api-keys') && (call.method || 'GET') === 'GET'));
  ui.recordNav.find(node => node.dataset.recordPage === 'tasks').onclick(); await flush();
  const historyReads = () => ui.calls.filter(call => call.url.includes('/task-history?')).length;
  const previous = historyReads(); await ui.get('refresh').onclick(); await flush();
  assert.ok(historyReads() > previous); assert.equal(refreshes, 1);
  assert.equal(mutations(ui).length, 0);
});

function observedQuotaAccount(id, at, five = 64, weekly = 100) {
  const observed = new Date(at).toISOString();
  return {id, status: 'available', observed_at: observed, quota: {permission: 'allowed', source: 'cpa_wham_usage', observed_at: observed,
    five_hour: {State: 'active', ConfirmedAt: observed, ResetAt: new Date(at + 3600000).toISOString(), Remaining: {Value: five, Unit: 'percent'}},
    weekly: {State: 'active', ConfirmedAt: observed, ResetAt: new Date(at + 86400000).toISOString(), Remaining: {Value: weekly, Unit: 'percent'}}}};
}
function quotaOverview(revision, capacity, total = 2) {
  const data = overview(revision);
  data.dashboard = {...data.dashboard, total, enabled: total, available: total, disabled: 0, unavailable: 0, capacity, quota_available: total,
    quota_exhausted: 0, unknown_enabled: total - capacity, unknown_quota: total - capacity, errors: 0};
  return data;
}
const quotaUpdateTime = row => descendants(row.children[5]).find(node => node.className === 'observed-age');
const quotaPercentages = row => descendants(row).filter(node => node.className === 'quota-percent').map(node => node.textContent);

test('a recently queried full five-hour window stays unstarted across local clock updates', async () => {
  const at = Date.now(), observed = at - 120000;
  const account = observedQuotaAccount('unstarted', observed, 100, 80);
  Object.assign(account.quota.five_hour, {State: 'unknown', ResetAfterSeconds: 18000, ResetAt: new Date(observed + 18000000).toISOString()});
  const ui = panel(url => url.endsWith('/overview') ? [200, quotaOverview(1, 0, 1)] : url.includes('/task-history?') ? [200, historyPage()] : [200, accountPage(1, [account])], {presentation: CWRPresentation});
  let current = at;
  ui.clock.Date = class extends Date { static now() { return current; } };
  await ui.get('connect').onclick();
  const row = ui.get('accounts').children[0];
  assert.equal(row.children[4].textContent, '窗口未启动');
  assert.match(row.children[2].textContent, /100%窗口未启动/);
  const reads = ui.calls.length;
  current += 60000; await ui.tick(1000);
  assert.equal(row.children[4].textContent, '窗口未启动');
  assert.match(row.children[2].textContent, /窗口未启动/);
  assert.equal(descendants(row.children[2]).some(node => Object.hasOwn(node.dataset, 'resetAt')), false);
  assert.equal(ui.calls.length, reads);
  assert.equal(mutations(ui).length, 0);
});

test('reset query badge counts down each second locally and stops its timer on disconnect', async () => {
  const at = Date.now(), account = observedQuotaAccount('waiting-reset', at - 10000, 0, 75);
  account.quota.five_hour.ResetAt = new Date(at - 1000).toISOString();
  account.pending_query = {phase:'queued',trigger:'five_hour_expiry',scheduled_at:new Date(at+3000).toISOString()};
  const ui = panel(url => url.endsWith('/overview') ? [200, {...quotaOverview(1, 0, 1),dashboard:{...quotaOverview(1,0,1).dashboard,quota_available:0}}] : url.includes('/task-history?') ? [200, historyPage()] : [200, accountPage(1, [account])], {presentation:CWRPresentation});
  let current = at;
  ui.clock.Date = class extends Date { static now() { return current; } };
  await ui.get('connect').onclick();
  assert.equal(ui.get('accounts').children[0].children[4].textContent, '3 秒后查询');
  const reads = ui.calls.length;
  current += 1000; await ui.tick(1000);
  assert.equal(ui.get('accounts').children[0].children[4].textContent, '2 秒后查询');
  current += 2000; await ui.tick(1000);
  assert.equal(ui.get('accounts').children[0].children[4].textContent, '等待查询');
  assert.equal(ui.calls.length, reads, 'Countdown dispatched a network request');
  assert.equal(account.quota.five_hour.Remaining.Value, 0);
  ui.get('disconnect').onclick();
  assert.equal([...ui.timers.values()].some(timer=>timer.delay===1000), false);
});

test('reset runtime diagnostics explain the server-side CLI dependency', async () => {
  const ui = panel(url => url.endsWith('/reset-cards') ? [200,{instance_id:'a',accounts:[],attempts:[],runtime:{available:false,error_code:'reset_codex_unavailable'}}] : basic(url));
  await ui.get('connect').onclick();
  ui.nav.find(node=>node.dataset.page==='cards').listeners.get('click')(); await flush();
  assert.match(ui.get('reset-runtime-message').textContent, /数量优先复用已有流量/);
  assert.match(ui.get('reset-runtime-message').textContent, /无需 Codex CLI/);
  assert.equal(mutations(ui).length, 0);
});

test('manual card count lookup uses the existing CPA quota job with details and automatic redemption off', async () => {
  let count = null;
  const ui = panel((url, options) => {
    if (url.endsWith('/reset-cards')) return [200,{instance_id:'a',accounts:[{account_id:'codex-01',credits:count===null?null:{availableCount:count,credits:null}}],attempts:[],runtime:{available:false,error_code:'reset_codex_unavailable'}}];
    if (url.endsWith('/jobs') && options.method==='POST') { count=2; return [202,{...view(),job_id:'manual-card-count'}]; }
    if (url.includes('/jobs?job_id=')) return [200,{...view(),job_id:'manual-card-count',phase:'completed',items:[]}];
    return basic(url);
  });
  await ui.get('connect').onclick();
  ui.nav.find(node=>node.dataset.page==='cards').listeners.get('click')(); await flush();
  const button=descendants(ui.get('reset-cards-list')).find(node=>node.dataset.resetQueryAccount==='codex-01');
  assert.ok(button); assert.equal(button.disabled,false);
  await button.onclick(); await flush();
  assert.deepEqual(mutations(ui).map(call=>JSON.parse(call.body)),[{kind:'quota_query',account_id:'codex-01'}]);
  assert.match(ui.get('reset-cards-list').textContent,/2 张/);
  assert.equal(ui.get('cards-enabled').checked,false); assert.equal(ui.get('cards-auto').checked,false);
});
const openQuotaDetail = async (ui, index = 0) => {
  descendants(ui.get('accounts').children[index]).find(node => node.className === 'account-identity').onclick();
  await flush();
  return descendants(ui.get('account-detail')).find(node => node.className === 'field-help quota-status-explanation');
};

test('fresh 100-percent unknown windows keep their percentages and explain window verification without stale account labels', async () => {
  const at = Date.now() - 1000;
  const accounts = [observedQuotaAccount('fresh-five-hour', at, 100, 100), observedQuotaAccount('fresh-weekly', at, 54, 100)];
  accounts[0].quota.five_hour.State = 'unknown'; accounts[1].quota.weekly.State = 'unknown';
  const ui = panel(url => {
    if (url.endsWith('/overview')) return [200, quotaOverview(1, 0)];
    if (url.includes('/task-history?')) return [200, historyPage()];
    if (url.endsWith('/reset-cards')) return [200, {instance_id: 'a', accounts: [], attempts: []}];
    return [200, accountPage(1, accounts)];
  }, {presentation: CWRPresentation});
  await ui.get('connect').onclick();
  for (const [index, expected] of [[0, ['100%', '100%']], [1, ['54%', '100%']]]) {
    const row = ui.get('accounts').children[index];
    assert.equal(row.children[4].textContent, '可用');
    assert.doesNotMatch(row.children[4].textContent + row.children[4].title, /过期|已超过/);
    assert.deepEqual(quotaPercentages(row), expected); assert.equal(row.children[5].textContent, quotaUpdateTime(row).textContent);
    const explanation = await openQuotaDetail(ui, index);
    assert.match(explanation.textContent, /额度数据已更新/); assert.match(explanation.textContent, /100%/);
    assert.match(explanation.textContent, /查询额度也不会启动窗口/);
    assert.match(explanation.textContent, index === 0 ? /五小时额度/ : /周额度/);
  }
  assert.equal(ui.get('metric-capacity').textContent, '2 / 2');
  assert.equal(mutations(ui).length, 0);
});

test('older quota evidence keeps only relative update time while its reason remains in account details', async () => {
  const at = Date.now() - 1000, old = new Date(at - 600000).toISOString();
  let revision = 1, accounts = [observedQuotaAccount('old-weekly-only', at, 88, 100), observedQuotaAccount('old-all-fields', at, 100, 93)];
  const ui = panel(url => {
    if (url.endsWith('/overview')) return [200, quotaOverview(revision, revision === 1 ? 2 : 0)];
    if (url.includes('/task-history?')) return [200, historyPage()];
    if (url.endsWith('/reset-cards')) return [200, {instance_id: 'a', accounts: [], attempts: []}];
    return [200, accountPage(revision, accounts)];
  }, {presentation: CWRPresentation});
  await ui.get('connect').onclick();
  assert.equal(ui.get('metric-capacity').textContent, '2 / 2');
  for (const row of ui.get('accounts').children) assert.equal(row.children[4].textContent, '可用');
  accounts = structuredClone(accounts);
  // A recent top-level timestamp must not make the older weekly field fresh.
  accounts[0].quota.fields = {weekly: {observed_at: old, source: 'cpa_wham_usage'}};
  accounts[1].observed_at = old; accounts[1].quota.observed_at = old;
  revision++; await ui.get('refresh').onclick();
  for (const [index, expected] of [[0, ['88%', '100%']], [1, ['100%', '93%']]]) {
    const row = ui.get('accounts').children[index];
    assert.equal(row.children[4].textContent, '可用');
    assert.ok(descendants(row.children[4]).some(node => node.className === 'status-badge available'));
    assert.doesNotMatch(row.children[4].textContent, /过期|待核实/);
    assert.deepEqual(quotaPercentages(row), expected);
    assert.equal(row.children[5].textContent, quotaUpdateTime(row).textContent);
    assert.equal(quotaUpdateTime(row).dataset.observedAt, accounts[index].observed_at);
    assert.doesNotMatch(row.children[5].textContent, /待更新|待核实/);
    const explanation = await openQuotaDetail(ui, index);
    assert.match(explanation.textContent, /CPA 账号状态正常/); assert.match(explanation.textContent, /显示的是上次观测额度/);
    assert.match(explanation.textContent, /不表示账号不可用/);
    if (index === 0) assert.match(explanation.textContent, /周额度的观测/);
  }
  assert.equal(ui.get('metric-capacity').textContent, '2 / 2');
  assert.equal(mutations(ui).length, 0);
});

test('a completed quota query refreshes the displayed observation time without extra hints or repeated calls', async () => {
  for (const windowState of ['active', 'unknown', 'weekly_stale']) {
    let revision = 1, polled = 0;
    let account = observedQuotaAccount('query-refresh-account', Date.now() - 600000, 100, 100);
    const ui = panel((url, request) => {
      if (url.endsWith('/jobs') && request.method === 'POST') {
        account = observedQuotaAccount(account.id, Date.now() - 1000, 100, 100);
        account.quota.five_hour.State = windowState === 'unknown' ? 'unknown' : 'active';
        if (windowState === 'weekly_stale') account.quota.fields = {weekly: {observed_at: new Date(Date.now() - 600000).toISOString(), source: 'cpa_wham_usage'}};
        revision++;
        return [202, {instance_id: 'a', job_id: 'completed-quota-query'}];
      }
      if (url.includes('/jobs?')) {
        polled++;
        return [200, {...view('a', revision), job_id: 'completed-quota-query', account_id: account.id, trigger: 'manual_single', phase: 'completed', items: [{account_id: account.id, phase: 'completed'}]}];
      }
      if (url.endsWith('/overview')) return [200, quotaOverview(revision, revision > 1 && windowState === 'active' ? 1 : 0, 1)];
      if (url.includes('/task-history?')) return [200, historyPage()];
      if (url.endsWith('/reset-cards')) return [200, {instance_id: 'a', accounts: [], attempts: []}];
      return [200, accountPage(revision, [account])];
    }, {presentation: CWRPresentation});
    await ui.get('connect').onclick();
    assert.equal(ui.get('accounts').children[0].children[4].textContent, '可用');
    assert.match(ui.get('accounts').children[0].children[5].textContent, /10 分钟前/);
    await openQuotaDetail(ui);
    await accountQuery(ui).onclick();
    const row = ui.get('accounts').children[0];
    assert.ok(polled > 0); assert.equal(row.children[5].textContent, '刚刚');
    assert.equal(row.children[4].textContent, '可用');
    assert.deepEqual(quotaPercentages(row), ['100%', '100%']);
    assert.equal(descendants(row.children[5]).find(node => node.className === 'observed-age').dataset.observedAt, account.observed_at);
    if (windowState !== 'weekly_stale') assert.doesNotMatch(row.children[4].title, /已超过 5 分钟/);
    const explanation = descendants(ui.get('account-detail')).find(node => node.className === 'field-help quota-status-explanation');
    if (windowState === 'unknown') assert.match(explanation.textContent, /额度数据已更新.*窗口是否已启动尚未确认/);
    else if (windowState === 'weekly_stale') {
      assert.match(explanation.textContent, /周额度的观测已超过 5 分钟/);
      assert.doesNotMatch(explanation.textContent, /五小时额度的观测/);
    } else assert.equal(explanation, undefined);
    await ui.tick(5000); await flush();
    const posts = mutations(ui);
    assert.equal(posts.length, 1); assert.ok(posts[0].url.endsWith('/jobs'));
    assert.deepEqual(JSON.parse(posts[0].body), {kind: 'quota_query', account_id: account.id});
    assert.equal(ui.calls.some(call => /\/(wake-jobs|prompt-generations)(?:\?|$)/.test(call.url)), false);
    assert.equal(ui.get('metric-capacity').textContent, '1 / 1');
  }
});

function wakeSyncBackend(automatic = false) {
  const state = {revision: 40, job: null, account: observedQuotaAccount('codex-01', Date.now() - 600000, 100, 80)};
  state.account.quota.five_hour.State = 'inactive';
  state.account.quota.five_hour.ResetAfterSeconds = 18000;
  state.create = () => {
    state.job = {job_id: 'sync-wake', account_id: state.account.id, reason: automatic ? 'five_hour_reset' : 'manual', phase: 'verifying', created_at: new Date().toISOString(), updated_at: new Date().toISOString()};
  };
  state.complete = () => {
    state.revision++;
    state.account = observedQuotaAccount('codex-01', Date.now() - 1000, 99, 79);
    state.job = {...state.job, phase: 'completed', updated_at: state.account.observed_at, response: {completed: true, response_text: 'Wake completed'}};
  };
  if (automatic) state.create();
  state.respond = (url, request) => {
    if (url.endsWith('/overview')) return [200, {...quotaOverview(state.revision, state.job?.phase === 'completed' ? 1 : 0, 1), capabilities: wakeOverview().capabilities}];
    if (url.includes('/accounts?')) return [200, accountPage(state.revision, [state.account])];
    if (url.includes('/wake-jobs?job_id=')) return [200, {...view('a', state.revision), ...state.job}];
    if (url.includes('/wake-jobs?limit=')) return [200, {...view('a', state.revision), jobs: state.job ? [state.job] : []}];
    if (url.endsWith('/wake-jobs') && request.method === 'POST') { state.create(); return [202, {...view('a', state.revision), ...state.job}]; }
    if (url.includes('/task-history?')) {
      const status = state.job?.phase === 'completed' ? 'completed' : 'running';
      const record = state.job && historyRecord({...state.job, type: 'wake', trigger: state.job.reason, source: automatic ? 'automatic' : 'manual', status});
      const visible = record && (!url.includes('status=running') || status === 'running') ? [record] : [];
      return [200, historyPage(visible, {...view('a', state.revision),
        status_counts: {all: record ? 1 : 0, running: record && status === 'running' ? 1 : 0, queued: 0, completed: record && status === 'completed' ? 1 : 0, failed: 0, cancelled: 0, skipped: 0, unknown: 0}})];
    }
    if (url.endsWith('/model-settings')) return [200, modelSettings(1, modelConfig({default_model: 'saved-model'}))];
    if (url.endsWith('/reset-cards')) return [200, {instance_id: 'a', accounts: [], attempts: []}];
    return wakeResponse(url);
  };
  return state;
}

function assertWakeQuotaUpdated(ui) {
  const row = ui.get('accounts').children[0];
  assert.deepEqual(quotaPercentages(row), ['99%', '79%']);
  assert.equal(row.children[5].textContent, '刚刚');
  assert.doesNotMatch(row.children[2].textContent, /窗口未启动/);
  assert.match(row.children[2].textContent, /后重置/);
  assert.match(ui.get('capacity-pool').textContent, /已确认活动窗口 1/);
  assert.match(ui.get('wake-history').textContent, /已完成/);
  assert.equal(accountWake(ui).getAttribute('aria-busy'), 'false');
}

test('a completed manual wake acknowledgement immediately refreshes quota, capacity, task counts and account details', async () => {
  const backend = wakeSyncBackend();
  const ui = panel((url, request) => {
    if (url.endsWith('/wake-jobs') && request.method === 'POST') {
      backend.create(); backend.complete();
      return [202, {...view('a', backend.revision), ...backend.job}];
    }
    return backend.respond(url, request);
  }, {presentation: CWRPresentation, mockOverviewTasks: true});
  await ui.get('connect').onclick();
  await openQuotaDetail(ui);
  const row = ui.get('accounts').children[0];
  await accountWake(ui).onclick(); await flush();
  assertWakeQuotaUpdated(ui);
  assert.equal(ui.get('accounts').children[0], row);
  assert.match(ui.get('account-detail').textContent, /99%.*79%.*窗口唤醒 · 已完成/);
  assert.equal(ui.get('metric-running').textContent, '0');
  assert.equal(mutations(ui).length, 1);
  const reads = ui.calls.filter(call => call.url.endsWith('/overview')).length;
  await ui.tick(5000); await flush();
  assert.equal(ui.calls.filter(call => call.url.endsWith('/overview')).length, reads + 1);
  assert.equal(mutations(ui).length, 1);
});

test('automatic wake completion during a poll catches up every view without leaving the overview or waiting for another timer', async () => {
  const backend = wakeSyncBackend(true);
  let finishOnList = false;
  const ui = panel((url, request) => {
    if (finishOnList && url.includes('/wake-jobs?limit=')) { finishOnList = false; backend.complete(); }
    return backend.respond(url, request);
  }, {presentation: CWRPresentation, mockOverviewTasks: true});
  await ui.get('connect').onclick();
  assert.equal(ui.get('metric-running').textContent, '1');
  assert.equal(accountWake(ui).getAttribute('aria-busy'), 'true');
  assert.match(ui.get('accounts').children[0].children[2].textContent, /窗口未启动/);
  finishOnList = true;
  const before = ui.calls.filter(call => call.url.endsWith('/overview')).length;
  await ui.tick(1500); await flush();
  assertWakeQuotaUpdated(ui);
  assert.equal(ui.calls.filter(call => call.url.endsWith('/overview')).length, before + 2);
  assert.equal(ui.get('metric-running').textContent, '0');
  assert.match(ui.get('tasks').textContent, /暂无执行中的任务/);
  assert.equal(ui.get('page-title').textContent, '账号池概览');
  assert.equal(mutations(ui).length, 0);
  await ui.tick(5000);
});

test('reading a completed wake from task details synchronizes the manual controls and rejects an older list in flight', async () => {
  const backend = wakeSyncBackend();
  let release, holdList = false, finishOnDetail = false;
  const ui = panel((url, request) => {
    if (holdList && url.includes('/wake-jobs?limit=')) {
      holdList = false;
      const snapshot = JSON.parse(JSON.stringify(backend.respond(url, request)));
      return new Promise(resolve => { release = () => resolve(snapshot); });
    }
    if (finishOnDetail && url.includes('/wake-jobs?job_id=')) { finishOnDetail = false; backend.complete(); }
    return backend.respond(url, request);
  }, {presentation: CWRPresentation, mockOverviewTasks: true});
  await ui.get('connect').onclick(); await accountWake(ui).onclick();
  openTasks(ui); await flush();
  holdList = true;
  const poll = ui.tick(1500); await flush();
  finishOnDetail = true;
  historyButtons(ui)[0].onclick(); await flush();
  assert.match(ui.get('history-detail-body').textContent, /已完成/);
  assert.equal(ui.get('wake-manual-status').textContent, '已完成');
  assert.equal(accountWake(ui).getAttribute('aria-busy'), 'false');
  release(); await poll; await flush();
  assertWakeQuotaUpdated(ui);
  assert.equal(ui.get('wake-manual-status').textContent, '已完成');
  assert.match(ui.get('history-list').textContent, /已完成/);
  assert.doesNotMatch(ui.get('wake-history').textContent, /核实执行结果/);
  assert.equal(mutations(ui).length, 1);
  await ui.tick(5000);
});

test('an account detail opened outside the current page keeps following wake quota updates without moving the list', async () => {
  const backend = wakeSyncBackend(true), {callbacks, records} = recordedCallbacks();
  const ui = panel((url, request) => {
    if (url.includes('/accounts?') && !url.includes('search=')) return [200, accountPage(backend.revision, [{id: 'other-account', status: 'available'}])];
    return backend.respond(url, request);
  }, {records, presentation: CWRPresentation, mockOverviewTasks: true});
  await ui.get('connect').onclick();
  callbacks.onViewAccount('codex-01'); await flush();
  assert.equal(ui.get('account-detail').hidden, false);
  assert.match(ui.get('account-detail').textContent, /窗口未启动/);
  backend.complete();
  await ui.tick(1500); await flush();
  assert.match(ui.get('account-detail').textContent, /99%.*79%.*窗口唤醒 · 已完成/);
  assert.doesNotMatch(ui.get('account-detail').textContent, /窗口未启动/);
  assert.match(ui.get('accounts').textContent, /other-account/);
  assert.doesNotMatch(ui.get('accounts').textContent, /codex-01/);
  assert.equal(mutations(ui).length, 0);
});

test('switching back to accounts reads completed automatic wake state immediately', async () => {
  const backend = wakeSyncBackend(true);
  const ui = panel(backend.respond, {presentation: CWRPresentation, mockOverviewTasks: true});
  await ui.get('connect').onclick();
  ui.nav.find(node => node.dataset.page === 'wake').listeners.get('click')(); await flush();
  backend.complete();
  ui.nav.find(node => node.dataset.page === 'accounts').listeners.get('click')(); await flush();
  assertWakeQuotaUpdated(ui);
  assert.equal(ui.get('metric-running').textContent, '0');
  assert.equal(mutations(ui).length, 0);
});

test('automatic wakes outside the recent twenty still keep every page polling quickly until completion', async () => {
  const backend = wakeSyncBackend(true);
  const ui = panel((url, request) => url.includes('/wake-jobs?limit=') ? [200, {...view('a', backend.revision), jobs: []}] : backend.respond(url, request), {presentation: CWRPresentation, mockOverviewTasks: true});
  await ui.get('connect').onclick();
  ui.nav.find(node => node.dataset.page === 'diagnostics').listeners.get('click')();
  await ui.tick(1500);
  backend.complete();
  await ui.tick(1500); await flush();
  assert.deepEqual(quotaPercentages(ui.get('accounts').children[0]), ['99%', '79%']);
  assert.equal(ui.get('metric-running').textContent, '0');
  await ui.tick(5000);
  assert.equal(ui.get('page-title').textContent, '设置与诊断');
  assert.equal(mutations(ui).length, 0);
});

test('a navigation refresh preserves a validation error raised while its reads were in flight', async () => {
  let hold = false, release;
  const ui = panel(url => {
    if (hold && url.endsWith('/overview')) {
      hold = false;
      return new Promise(resolve => { release = () => resolve([200, overview()]); });
    }
    return basic(url);
  });
  await ui.get('connect').onclick();
  ui.nav.find(node => node.dataset.page === 'query').listeners.get('click')();
  hold = true;
  ui.nav.find(node => node.dataset.page === 'overview').listeners.get('click')(); await flush();
  ui.nav.find(node => node.dataset.page === 'query').listeners.get('click')();
  ui.get('account').value = ''; ui.get('query-single').onclick();
  assert.equal(ui.get('error').hidden, false);
  release(); await flush();
  assert.equal(ui.get('error').hidden, false);
  assert.match(ui.get('error').textContent, /账号 ID/);
  await ui.get('refresh').onclick();
  assert.equal(ui.get('error').hidden, true);
  assert.equal(mutations(ui).length, 0);
});

test('an explicit refresh queued behind navigation can clear an error after verifying the state', async () => {
  let hold = false, release;
  const ui = panel(url => {
    if (hold && url.endsWith('/overview')) { hold = false; return new Promise(resolve => { release = () => resolve([200, overview()]); }); }
    return basic(url);
  });
  await ui.get('connect').onclick();
  ui.nav.find(node => node.dataset.page === 'query').listeners.get('click')();
  hold = true;
  ui.nav.find(node => node.dataset.page === 'overview').listeners.get('click')(); await flush();
  ui.get('account').value = ''; ui.get('query-single').onclick();
  assert.equal(ui.get('error').hidden, false);
  await ui.get('refresh').onclick();
  release(); await flush();
  assert.equal(ui.get('error').hidden, true);
  assert.equal(mutations(ui).length, 0);
});

test('a completed manual wake keeps its catch-up read when its write invalidates a pending overview', async () => {
  const backend = wakeSyncBackend();
  let hold = false, release;
  const ui = panel((url, request) => {
    if (hold && url.endsWith('/overview')) {
      hold = false;
      const snapshot = JSON.parse(JSON.stringify(backend.respond(url, request)));
      return new Promise(resolve => { release = () => resolve(snapshot); });
    }
    if (url.endsWith('/wake-jobs') && request.method === 'POST') {
      backend.create(); backend.complete();
      return [202, {...view('a', backend.revision), ...backend.job}];
    }
    return backend.respond(url, request);
  }, {presentation: CWRPresentation, mockOverviewTasks: true});
  await ui.get('connect').onclick();
  hold = true;
  const poll = ui.tick(5000); await flush();
  await accountWake(ui).onclick();
  release(); await poll; await flush();
  assertWakeQuotaUpdated(ui);
  assert.equal(ui.get('metric-running').textContent, '0');
  assert.equal(mutations(ui).length, 1);
  await ui.tick(5000);
});

test('Pro weekly balance is usable without inventing a five-hour window', () => {
  const now = Date.parse('2026-10-31T00:00:00Z');
  const quota = {plan_type: 'pro', permission: 'allowed', observed_at: new Date(now).toISOString(),
    weekly: {State: 'active', ResetAt: new Date(now + 3600000).toISOString(), Remaining: {Value: 80, Unit: 'percent'}}};
  const account = {status: 'available', quota};
  const label = (at = now) => CWRPresentation.accountView(account, at).label;
  assert.equal(windowView(quota, 'five_hour').amount, '未返回');
  assert.equal(label(), '可用');
  assert.deepEqual(CWRPresentation.quotaEvidence(account, now), {known: true, usable: false});
  assert.equal(label(now + 3600000), '窗口待核实');
  quota.permission = 'blocked';
  assert.equal(label(), '额度受限');
  quota.permission = 'allowed';
  quota.weekly.Remaining.Value = 0;
  assert.equal(label(), '周额度耗尽');
  quota.weekly.Remaining.Value = 100;
  quota.weekly.State = 'unknown';
  assert.equal(label(), '可用');
  delete quota.permission;
  assert.equal(label(), '额度数据不完整');
  quota.permission = 'allowed';
  quota.plan_type = 'other';
  assert.equal(label(), '额度数据不完整');
});

test('weekly-only account details explain the plan recognized by the backend', async () => {
  const accounts = ['pro', 'other', undefined].map((plan, index) => {
    const account = observedQuotaAccount('weekly-' + index, Date.now() - 1000, 100, 78);
    account.quota.plan_type = plan;
    delete account.quota.five_hour;
    return account;
  });
  const ui = panel(url => {
    if (url.endsWith('/overview')) return [200, quotaOverview(1, 0)];
    if (url.includes('/task-history?')) return [200, historyPage()];
    if (url.endsWith('/reset-cards')) return [200, {instance_id: 'a', accounts: [], attempts: []}];
    return [200, accountPage(1, accounts)];
  }, {presentation: CWRPresentation});
  await ui.get('connect').onclick();
  for (const [index, plan] of ['Pro 系列', '其他套餐', '未获取套餐信息'].entries()) {
    await openQuotaDetail(ui, index);
    const detail = ui.get('account-detail').textContent;
    const five = ui.get('accounts').children[index].children[2].textContent;
    assert.ok(detail.includes('套餐识别：' + plan));
    if (plan !== '其他套餐') {
      assert.equal(five, '未返回');
      assert.doesNotMatch(detail, /尚无额度数据|额度数据不完整/);
      assert.match(detail, /78%/);
    } else assert.match(five, /尚无额度数据/);
    assert.equal(ui.get('accounts').children[index].children[4].textContent, ['可用', '额度数据不完整', '仅有周额度'][index]);
  }
});

test('Codex provider IDs use CPA ordering, sorted headers, connection pool and duplicate suffixes', () => {
  const {codexProviderAccounts} = require('../../../internal/v2/daemon/web/panel.js');
  const row = {'api-key':'  fixture-provider-key ', 'base-url':'https://provider.example/v1', 'auth-index':'not-an-auth-id'};
  const rich = {...row, headers:{Z:'last', A:'first'}, prefix:'p', 'proxy-url':'https://proxy.example', 'connection-pool':{enabled:false,'idle-conn-timeout':'1s','max-idle-conns-per-host':2}};
  const accounts = codexProviderAccounts({'codex-api-key':[row, rich, {...row, weight:0}]});
  const id = 'codex:apikey:' + digest('codex:apikey\0fixture-provider-key\0https://provider.example/v1\0\0\0').slice(0, 12);
  const pooled = 'codex:apikey:' + digest(['codex:apikey','fixture-provider-key','https://provider.example/v1','https://proxy.example','p','A\0first\0Z\0last\0','pool:false','1s','2'].join('\0')).slice(0, 12);
  assert.deepEqual(accounts.map(a => a.id), [id, pooled, id + '-1']);
  assert.equal(accounts[2].status, 'disabled');
  assert.doesNotMatch(JSON.stringify(accounts), /fixture-provider-key|example|not-an-auth-id|first|last/);
  for (const bad of [null, {}, {...row, headers:{A:42}}, {...row, prefix:'a\0b'}]) {
    assert.throws(() => codexProviderAccounts({'codex-api-key':[bad]}), /invalid_codex_provider/);
  }
});

test('provider accounts mix with logins across both modes, stay local and remain removable after rotation', async () => {
  const key = 'fixture-provider-key', client = 'fixture-client-key';
  const id = 'codex:apikey:' + digest('codex:apikey\0fixture-provider-key\0https://provider.example/v1\0\0\0').slice(0, 12);
  const scope = digest('cli-proxy-api:caller-scope:v1\0' + client);
  let entries = [{'api-key':key, 'base-url':'https://provider.example/v1'}];
  const ui = schedulingPanel(url => {
    if (url.endsWith('/api-keys')) return [200, {'api-keys':[client]}];
    if (url.endsWith('/traffic-callers')) return [200, {callers:['caller-' + scope]}];
    if (url.endsWith('/codex-api-key')) return entries ? [200, {'codex-api-key': entries}] : [503, {}];
    if (url.includes('/accounts?')) return [200, accountPage(1, [{id:'login', status:'available'}])];
  });
  const source = async value => { ui.get('routing-account-source').value = value; await ui.get('routing-account-source').onchange(); };
  await openScheduling(ui);
  assert.ok(!ui.calls.some(call => call.url.endsWith('/codex-api-key')));
  editScheduling(ui, 'routing-projects', 'work = login');
  await source('provider');
  assert.ok(ui.get('routing-account-list').textContent.includes(maskedAPIKey(key)));
  assert.ok(!ui.get('routing-account-list').textContent.includes(key));
  addRoutingAccount(ui);
  editScheduling(ui, 'routing-mode', 'api_key');
  addRoutingAccount(ui);
  await source('login');
  addRoutingAccount(ui);
  await submitScheduling(ui);
  const saved = JSON.parse(ui.calls.find(call => call.url.endsWith('/scheduling') && call.method === 'POST').body).config;
  assert.deepEqual(saved.projects, [{project:'work', accounts:['login', id]}]);
  assert.deepEqual(saved.key_accounts, {[scope]:[id, 'login']});
  assert.doesNotMatch(JSON.stringify(ui.calls), /fixture-provider-key|provider\.example/);
  entries = null; await source('provider');
  assert.match(ui.get('routing-accounts-message').textContent, /失败/);
  assert.equal(ui.get('routing-key-accounts').children.length, 2);
  entries = []; await ui.get('routing-accounts-refresh').onclick();
  assert.match(ui.get('routing-account-list').textContent, /已缺失/);
  const [box] = routingButtons(ui);
  assert.ok(box.checked && !box.disabled);
  box.checked = false; box.onchange();
  assert.equal(routingButtons(ui).length, 0);
  assert.equal(ui.get('routing-key-accounts').children.length, 1);
});

test('provider filtering and paging are local and stale provider reads cannot replace login accounts', async () => {
  const entries = Array.from({length:13}, (_, i) => ({'api-key':'fake-provider-secret-' + String(i).padStart(4, '0')}));
  let reads = 0, finish;
  const ui = schedulingPanel(url => {
    if (!url.endsWith('/codex-api-key')) return;
    const response = [200, {'codex-api-key':entries}];
    if (++reads === 1) return response;
    return new Promise(resolve => { finish = () => resolve(response); });
  });
  await openScheduling(ui);
  const source = ui.get('routing-account-source'), search = ui.get('routing-account-search');
  source.value = 'provider'; await source.onchange();
  assert.equal(routingButtons(ui).length, 12);
  await ui.get('routing-account-next').onclick();
  assert.equal(routingButtons(ui).length, 1);
  search.value = '0005'; search.oninput();
  assert.match(ui.get('routing-account-list').textContent, /••••0005/);
  assert.equal(reads, 1);
  const pending = ui.get('routing-accounts-refresh').onclick();
  await flush();
  source.value = 'login'; await source.onchange();
  finish(); await pending;
  assert.match(ui.get('routing-account-list').textContent, /codex-01/);
  assert.doesNotMatch(ui.get('routing-account-list').textContent, /codex:apikey:/);
});

test('API Key mode keeps separate multi-account drafts, masks keys and preserves missing bindings until removed', async () => {
  const first = 'test-private-key-for-first', second = 'test-private-key-for-second';
  const digest = key => callerDigest('cli-proxy-api:caller-scope:v1\0' + key);
  let keys = [first, second];
  const ui = schedulingPanel((url, options) => {
    if (url.endsWith('/api-keys')) return keys ? [200, {'api-keys': keys}] : [503, {error: 'backend_unavailable'}];
    if (url.endsWith('/traffic-callers')) return [200, {callers: JSON.parse(options.body).scopes.map(scope => 'caller-' + scope)}];
    if (url.includes('/accounts?')) return [200, accountPage(1, ['a-one', 'b-two'].map(id => ({id, status:'available'})))];
  });
  const saves = () => ui.calls.filter(call => call.url.endsWith('/scheduling') && call.method === 'POST').map(call => JSON.parse(call.body).config);
  await openScheduling(ui);
  assert.equal(ui.get('routing-mode').value, 'project');
  editScheduling(ui, 'routing-projects', 'work = b-two');
  ui.get('routing-enabled').checked = true;
  editScheduling(ui, 'routing-mode', 'api_key');
  assert.equal(ui.get('routing-project-pane').hidden, true);
  assert.match(ui.get('routing-key-summary').textContent, /2 个未绑定/);
  assert.ok(!ui.get('routing-key-list').textContent.includes(first));
  addRoutingAccount(ui); addRoutingAccount(ui);
  assert.equal(ui.get('routing-key-accounts').children.length, 2);
  ui.get('routing-key-list').children[1].children[0].onclick();
  assert.ok(routingButtons(ui).every(box => !box.checked));
  addRoutingAccount(ui);
  assert.equal(saves().length, 0);
  await submitScheduling(ui);
  const bindings = {[digest(first)]: ['a-one', 'b-two'], [digest(second)]: ['a-one']};
  assert.deepEqual(saves()[0].key_accounts, bindings);
  assert.equal(saves()[0].routing_mode, 'api_key');
  assert.equal(JSON.stringify(ui.calls).includes(first), false);
  editScheduling(ui, 'routing-mode', 'project');
  assert.deepEqual(routingButtons(ui).map(box => box.checked), [false, true]);
  await submitScheduling(ui);
  assert.equal(saves()[1].routing_mode, 'project');
  assert.deepEqual(saves()[1].key_accounts, bindings);
  editScheduling(ui, 'routing-mode', 'api_key');
  keys = null; await ui.get('routing-key-refresh').onclick();
  assert.match(ui.get('routing-key-summary').textContent, /失败/);
  await submitScheduling(ui);
  assert.deepEqual(saves()[2].key_accounts, bindings);
  keys = [first]; await ui.get('routing-key-refresh').onclick();
  assert.match(ui.get('routing-key-list').textContent, /已缺失/);
  ui.get('routing-key-list').children[1].children[0].onclick();
  ui.get('routing-key-accounts').children[0].onclick();
  await submitScheduling(ui);
  assert.deepEqual(saves()[3].key_accounts, {[digest(first)]: ['a-one', 'b-two']});
  assert.deepEqual(saves()[3].projects, [{project:'work', accounts:['b-two']}]);
});

test('key routing status reflects the bridge acknowledgement and errors', async () => {
  const state = {instance_id:'a', revision:2, routing_revision:1, config:schedulingFixture({enabled:true, routing_mode:'api_key', key_accounts:{}})};
  const ui = schedulingPanel(url => url.endsWith('/scheduling') ? [200, structuredClone(state)] : null);
  await openScheduling(ui);
  assert.match(ui.get('routing-status').textContent, /等待同步/);
  state.routing_revision = 2;
  await ui.get('scheduling-reload').onclick();
  assert.match(ui.get('routing-status').textContent, /已同步：API Key 绑定/);
  state.routing_error = true;
  await ui.get('scheduling-reload').onclick();
  assert.match(ui.get('routing-status').textContent, /同步失败/);
});
