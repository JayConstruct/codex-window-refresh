'use strict';
(() => {
  const API = '/v0/management/codex-window-refresh/v2';
  const RESOURCE = '/v0/resource/plugins/codex-window-refresh/';
  const PAGE_SIZE = 6;
  const pages = {
    overview: ['账号池概览', '额度、任务与需要处理的事项'],
    accounts: ['账号管理', '查看额度、管理账号状态与执行操作'],
    keys: ['API Key 管理', '集中查看客户端 Key，修改显示名称'],
    query: ['自动化', '规则保存后，由后台持续执行'],
    wake: ['自动化', '规则保存后，由后台持续执行'],
    cards: ['自动化', '规则保存后，由后台持续执行'],
    scheduling: ['账号调度', '按项目选择首选账号，或限定每个 API Key 可用的账号'],
    models: ['自动化', '规则保存后，由后台持续执行'],
    history: ['运行记录', '用户请求、分流依据与上游执行'],
    diagnostics: ['设置与诊断', '连接、显示偏好与后台运行状态']
  };
  const codes = {
    unauthorized: '管理认证失败，请重新连接', forbidden: '管理访问被拒绝',
    storage_unavailable: '后台存储暂不可用', automatic_query_failed: '后台自动查询调度异常', automatic_query_disabled: '自动查询规则已关闭，尚未开始的任务已取消', bridge_unavailable: 'CPA 接入层未连接',
    bridge_busy: 'CPA 接入层繁忙', bridge_instance_changed: 'CPA 接入实例已更换',
    bridge_transport_failed: 'CPA 本地连接中断', bridge_protocol_incompatible: 'CPA 接入协议不兼容',
    bridge_response_invalid: 'CPA 接入响应无效', backend_unavailable: '独立后台暂不可用',
    host_callback_failed: 'CPA 宿主回调失败', inventory_sync_failed: 'CPA 账号同步失败',
    account_identity_ambiguous: '账号身份重复', account_identity_unavailable: '无法核实账号身份',
    account_binding_changed: '账号凭据绑定已变化', account_not_found: '账号不存在',
    quota_credential_missing: '账号缺少可用凭据', quota_proxy_invalid: '账号代理配置无效',
    quota_transport_failed: '上游额度连接失败', quota_authentication_failed: '账号凭据已过期或认证失败',
    quota_upstream_forbidden: '上游拒绝额度访问', quota_upstream_rate_limited: '上游额度查询限流',
    quota_upstream_http_failed: '上游额度接口返回异常', quota_body_failed: '无法读取额度响应',
    quota_response_too_large: '额度响应超过大小限制', quota_response_unrecognized: '无法识别额度响应',
    quota_query_timeout: '额度查询超时', quota_query_failed: '额度查询失败',
    quota_clock_changed: '系统时钟变化，请重新查询', query_interrupted: '查询被中断',
    queue_full: '后台任务队列已满', job_expired: '任务记录已超过保留期限',
    not_found: '记录不存在', view_changed: '账号状态已变化，正在重新加载',
    network: '连接中断，请检查 CPA 地址和网络', timeout: '读取超时，正在重试',
    invalid_response: '后台响应格式无效', invalid_key: '请输入有效的 CPA 管理密钥',
    invalid_endpoint: '请从 CPA 的插件页面打开', sync_unavailable: '当前后台不支持手动同步', inventory_sync_unavailable: '当前后台不支持手动同步',
    write_unconfirmed: '任务是否接受尚未确认，请保留本页后重试',
    invalid_account_id: '请输入账号 ID', idempotency_conflict: '任务提交标识冲突',
    settings_conflict: '后台设置已变化，请重新加载并丢弃草稿后再编辑',
    invalid_query_settings: '查询设置无效，请检查字段', settings_unconfirmed: '保存结果尚未确认，请重新加载设置核实，不要直接重复提交'
  };
  Object.assign(codes, {invalid_scheduling_settings: '调度设置无效，请检查字段范围与项目账号', reset_codex_unavailable: '后台未找到支持重置卡协议的 Codex CLI', reset_runtime_unavailable: '无法启动重置卡适配器', reset_protocol_invalid: '重置卡协议响应无效', reset_transport_failed: '重置卡连接中断', reset_account_rpc_failed: '官方账号接口拒绝操作或协议版本不支持', reset_timeout: '重置卡操作超时', reset_verification_incomplete: '正在等待两种额度窗口的完整可用证据', reset_operation_failed: '重置卡操作未完成'});
  Object.assign(codes, {reset_codex_unavailable: '服务器未找到 Codex CLI，请在后台服务运行用户下安装，或通过 --codex-binary 指定绝对路径', reset_codex_not_executable: '指定的 Codex CLI 无执行权限，请检查服务用户的文件权限', reset_protocol_unsupported: '当前 Codex CLI 不支持重置卡协议，请更新服务器上的 CLI', reset_runtime_unavailable: 'Codex CLI 启动失败，请检查执行权限、运行依赖和后台服务日志'});
  Object.assign(codes, {reset_authentication_failed:'重置卡接口认证失败，请更新该账号凭据',reset_permission_denied:'上游拒绝访问该账号的重置卡接口',reset_rate_limited:'重置卡接口暂时限流，等待后重试',reset_upstream_failed:'重置卡接口返回异常，请查看任务记录',reset_response_too_large:'重置卡响应超过大小限制'});
  codes.reset_transport_failed = '重置卡请求未完成，请检查 CPA 接入层版本、网络和代理；兑换重试会保留原操作标识';
  codes.secure_random_unavailable = '浏览器无法生成安全的任务标识，请更换浏览器或使用 HTTPS';
  function requestID(crypto) {
    if (typeof crypto?.randomUUID === 'function') {
      try { return crypto.randomUUID(); } catch {}
    }
    if (typeof crypto?.getRandomValues !== 'function') throw Object.assign(new Error('secure_random_unavailable'), {code: 'secure_random_unavailable'});
    const bytes = new Uint8Array(16);
    try { crypto.getRandomValues(bytes); }
    catch { throw Object.assign(new Error('secure_random_unavailable'), {code: 'secure_random_unavailable'}); }
    return Array.from(bytes, value => value.toString(16).padStart(2, '0')).join('');
  }
  class ViewTracker {
    constructor() { this.sequence = 0; this.minimum = 0; this.instance = ''; this.instanceAt = 0; this.latest = new Map(); this.versions = new Map(); this.retired = new Set(); }
    begin(resource) { const sequence = ++this.sequence; this.latest.set(resource, sequence); return sequence; }
    barrier() { this.minimum = ++this.sequence; }
    accept(resource, sequence, data) {
      if (sequence !== this.latest.get(resource) || sequence < this.minimum) return false;
      if (typeof data?.instance_id !== 'string' || !data.instance_id || !Number.isSafeInteger(data.view_revision) || data.view_revision < 0) return false;
      if (data.instance_id !== this.instance) {
        if (this.retired.has(data.instance_id) || sequence < this.instanceAt) return false;
        if (this.instance) this.retired.add(this.instance);
        if (this.retired.size > 64) this.retired.delete(this.retired.values().next().value);
        this.instance = data.instance_id; this.instanceAt = sequence; this.versions.clear();
      }
      if (data.view_revision < (this.versions.get(resource) ?? -1)) return false;
      this.versions.set(resource, data.view_revision); return true;
    }
  }
  function apiBase(location) {
    if (!location) return API;
    const index = location.pathname.lastIndexOf(RESOURCE);
    if (index < 0) throw Object.assign(new Error('invalid_endpoint'), {code: 'invalid_endpoint'});
    const url = new URL(location.pathname.slice(0, index) + API, location.origin);
    if (url.origin !== location.origin || !url.pathname.endsWith(API)) throw Object.assign(new Error('invalid_endpoint'), {code: 'invalid_endpoint'});
    return url.pathname;
  }
  function storedValue(context, name, rawValue) {
    try {
      let raw = rawValue === undefined ? context.localStorage.getItem(name) : rawValue;
      if (raw === null) return null;
      if (raw.startsWith('enc::v1::')) {
        const bytes = Uint8Array.from(context.atob(raw.slice(9)), character => character.charCodeAt(0));
        const mask = new context.TextEncoder().encode('cli-proxy-api-webui::secure-storage|' + context.location.host + '|' + context.navigator.userAgent);
        for (let index = 0; index < bytes.length; index++) bytes[index] ^= mask[index % mask.length];
        return JSON.parse(new context.TextDecoder('utf-8', {fatal: true}).decode(bytes));
      }
      try { return JSON.parse(raw); } catch { return raw; }
    } catch { return null; }
  }
  function followHostTheme(context) {
    const media = context.matchMedia?.('(prefers-color-scheme: dark)');
    const apply = () => {
      const saved = storedValue(context, 'cli-proxy-theme');
      const preference = saved?.state?.theme ?? saved;
      const theme = ['light', 'white', 'dark'].includes(preference) ? preference : media?.matches ? 'dark' : 'white';
      context.document.documentElement.setAttribute('data-theme', theme);
    };
    apply();
    media?.addEventListener?.('change', apply);
    context.addEventListener?.('storage', event => { if (event.key === 'cli-proxy-theme' || event.key === null) apply(); });
    return apply;
  }
  function readPanelKey(context, base) {
    const candidate = (key, address) => {
      if (typeof key !== 'string' || !key.trim() || /[\x00-\x1f\x7f]/.test(key)) return '';
      if (address) {
        if (typeof address !== 'string') return '';
        try {
          const url = new URL(address), prefix = base.slice(0, -API.length);
          if (url.origin !== context.location.origin || url.username || url.password || url.search || url.hash || url.pathname.replace(/\/$/, '') !== prefix) return '';
        } catch { return ''; }
      }
      return key.trim();
    };
    const saved = storedValue(context, 'cli-proxy-auth');
    const current = candidate(saved?.state?.managementKey, saved?.state?.apiBase);
    if (current) return current;
    return candidate(storedValue(context, 'managementKey'), storedValue(context, 'apiBase') || storedValue(context, 'apiUrl'));
  }
  function loginAddress(context, base) {
    return context.location.origin + base.slice(0, -API.length);
  }

  // Synchronous SHA-256 also works on CPA installations served over plain HTTP.
  function callerDigest(value) {
    const bytes = new TextEncoder().encode(value), size = Math.ceil((bytes.length + 9) / 64) * 64;
    const padded = new Uint8Array(size); padded.set(bytes); padded[bytes.length] = 128;
    const data = new DataView(padded.buffer); data.setUint32(size - 8, Math.floor(bytes.length / 0x20000000)); data.setUint32(size - 4, bytes.length * 8);
    const state = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
    const constants = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
    const rotate = (word, bits) => word >>> bits | word << (32 - bits), words = new Uint32Array(64);
    for (let offset = 0; offset < size; offset += 64) {
      for (let i = 0; i < 16; i++) words[i] = data.getUint32(offset + i * 4);
      for (let i = 16; i < 64; i++) {
        const x = words[i - 15], y = words[i - 2];
        words[i] = words[i - 16] + (rotate(x, 7) ^ rotate(x, 18) ^ x >>> 3) + words[i - 7] + (rotate(y, 17) ^ rotate(y, 19) ^ y >>> 10);
      }
      let [a,b,c,d,e,f,g,h] = state;
      for (let i = 0; i < 64; i++) {
        const first = h + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) + (e & f ^ ~e & g) + constants[i] + words[i];
        const second = (rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) + (a & b ^ a & c ^ b & c);
        h=g; g=f; f=e; e=(d+first)>>>0; d=c; c=b; b=a; a=(first+second)>>>0;
      }
      [a,b,c,d,e,f,g,h].forEach((word, i) => { state[i] += word; });
    }
    return Array.from(state, word => word.toString(16).padStart(8, '0')).join('');
  }
  function readCallerNames(context, base) {
    const saved = storedValue(context, 'api-key-names:v1:' + loginAddress(context, base));
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
    return Object.fromEntries(Object.entries(saved).slice(0, 10000).filter(([id, label]) => /^[a-f0-9]{64}$/.test(id) && typeof label === 'string' && label.trim() && label.length <= 256 && !/[\p{Cc}]/u.test(label)).map(([id, label]) => [id, label.trim()]));
  }
  function maskedAPIKey(value) {
    const characters = Array.from(typeof value === 'string' ? value.trim() : '');
    return characters.length > 12 ? characters.slice(0, 4).join('') + '••••••••' + characters.slice(-4).join('') : '••••••••';
  }
  // Mirror CPA's synthesizeCodexStyleKeys and StableIDGenerator.Next. The
  // management auth-index is not the AuthID accepted by scheduler.pick.
  function codexProviderAccounts(data) {
    const entries = data?.['codex-api-key'], counts = new Map(), accounts = [];
    const invalid = () => { throw new Error('invalid_codex_provider'); };
    if (!Array.isArray(entries) || entries.length > 10000) invalid();
    const part = (value = '') => {
      if (typeof value !== 'string' || value.includes('\0')) invalid();
      return value.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, '');
    };
    for (const [index, entry] of entries.entries()) {
      if (!entry || typeof entry['api-key'] !== 'string') invalid();
      const key = part(entry['api-key']), base = part(entry['base-url']);
      if (!key && !base) continue;
      const headers = entry.headers ?? {};
      if (typeof headers !== 'object' || Array.isArray(headers)) invalid();
      let sorted = '';
      for (const name of Object.keys(headers).sort()) {
        if (!/^[\x21-\x7e]+$/.test(name) || typeof headers[name] !== 'string' || headers[name].includes('\0')) invalid();
        sorted += name + '\0' + headers[name] + '\0';
      }
      const parts = ['codex:apikey', key, base, part(entry['proxy-url']), part(entry.prefix), sorted];
      const pool = entry['connection-pool'];
      if (pool != null) {
        const max = pool['max-idle-conns-per-host'];
        if (typeof pool !== 'object' || Array.isArray(pool) || pool.enabled != null && typeof pool.enabled !== 'boolean' || max != null && !Number.isSafeInteger(max)) invalid();
        parts.push(['pool:' + (pool.enabled ?? ''), part(pool['idle-conn-timeout']), max ?? ''].join('\0'));
      }
      const hash = callerDigest(parts.join('\0')).slice(0, 12), duplicate = counts.get(hash) || 0;
      counts.set(hash, duplicate + 1);
      const id = 'codex:apikey:' + hash + (duplicate ? '-' + duplicate : '');
      const disabled = entry.disabled === true || entry.weight != null && entry.weight <= 0;
      accounts.push({id, number: index + 1, maskedKey: key ? maskedAPIKey(key) : '未设置', status: disabled ? 'disabled' : 'available'});
    }
    return accounts;
  }
  async function resolveCallerKeys(context, base, request, namedOnly = false) {
    const names = readCallerNames(context, base), identities = Object.create(null);
    if (namedOnly && !Object.keys(names).length) return identities;
    const data = await request('/api-keys', {}, true), keys = data?.['api-keys'];
    if (!Array.isArray(keys) || keys.length > 10000 || keys.some(key => typeof key !== 'string' || key.length > 4096 || /[\p{Cc}]/u.test(key))) throw new Error('invalid_caller_keys');
    const address = loginAddress(context, base), entries = new Map(), ambiguous = new Set();
    for (const key of keys) {
      if (!key.trim()) continue;
      const fingerprint = callerDigest(JSON.stringify(['api-key-name', address, key]));
      const name = names[fingerprint] || '';
      if (namedOnly && !name) continue;
      const scope = callerDigest('cli-proxy-api:caller-scope:v1\0' + key.trim());
      if (entries.has(scope) && entries.get(scope).fingerprint !== fingerprint) ambiguous.add(scope);
      entries.set(scope, {scope, name, maskedKey: maskedAPIKey(key), fingerprint});
    }
    const scopes = [...entries.keys()].filter(scope => !ambiguous.has(scope));
    for (let start = 0; start < scopes.length; start += 64) {
      const batch = scopes.slice(start, start + 64);
      const response = await request('/traffic-callers', {method: 'POST', body: JSON.stringify({scopes: batch})});
      if (!Array.isArray(response?.callers) || response.callers.length !== batch.length || response.callers.some(id => typeof id !== 'string' || !/^caller-[a-f0-9]{64}$/.test(id))) throw new Error('invalid_caller_response');
      response.callers.forEach((id, index) => { if (Object.hasOwn(identities, id)) throw new Error('invalid_caller_response'); identities[id] = entries.get(batch[index]); });
    }
    return identities;
  }
  async function resolveCallerNames(context, base, request) {
    const identities = await resolveCallerKeys(context, base, request, true);
    return Object.fromEntries(Object.entries(identities).map(([id, identity]) => [id, identity.name]));
  }
  function saveCallerName(context, base, fingerprint, value, expectedName) {
    const name = typeof value === 'string' ? value.trim() : '';
    if (!/^[a-f0-9]{64}$/.test(fingerprint) || typeof value !== 'string' || name.length > 256 || /[\p{Cc}]/u.test(name)) throw new Error('invalid_caller_name');
    const storageKey = 'api-key-names:v1:' + loginAddress(context, base);
    // Re-read the shared map immediately before writing, preserving other tabs'
    // unrelated changes and rejecting a concurrent edit to this same name.
    const previous = context.localStorage.getItem(storageKey), saved = previous === null ? {} : storedValue(context, storageKey, previous);
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('caller_name_storage_invalid');
    const current = saved[fingerprint];
    const currentName = typeof current === 'string' && current.length <= 256 && !/[\p{Cc}]/u.test(current) ? current.trim() : '';
    if (currentName !== expectedName) throw new Error('caller_name_conflict');
    const next = {...saved};
    if (name) next[fingerprint] = name; else delete next[fingerprint];
    const bytes = new context.TextEncoder().encode(JSON.stringify(next));
    const mask = new context.TextEncoder().encode('cli-proxy-api-webui::secure-storage|' + context.location.host + '|' + context.navigator.userAgent);
    for (let index = 0; index < bytes.length; index++) bytes[index] ^= mask[index % mask.length];
    context.localStorage.setItem(storageKey, 'enc::v1::' + context.btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join('')));
    return name;
  }
  function readLogin(context, base) {
    const address = loginAddress(context, base);
    const saved = storedValue(context, 'cwr-v2-auth:' + address);
    if (saved?.version === 1 && saved.apiBase === address) {
      const key = saved.managementKey;
      if (saved.autoLogin === true && typeof key === 'string' && key.trim() && !/[\x00-\x1f\x7f]/.test(key)) return {key: key.trim(), remember: true};
      return {key: '', remember: false};
    }
    const key = readPanelKey(context, base);
    return {key, remember: !!key};
  }
  function saveLogin(context, base, key = '') {
    const address = loginAddress(context, base);
    const saved = {version: 1, apiBase: address, autoLogin: !!key};
    try {
      let raw;
      if (key) {
        saved.managementKey = key;
        const bytes = new context.TextEncoder().encode(JSON.stringify(saved));
        const mask = new context.TextEncoder().encode('cli-proxy-api-webui::secure-storage|' + context.location.host + '|' + context.navigator.userAgent);
        for (let index = 0; index < bytes.length; index++) bytes[index] ^= mask[index % mask.length];
        raw = 'enc::v1::' + context.btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
      } else raw = JSON.stringify(saved);
      context.localStorage.setItem('cwr-v2-auth:' + address, raw);
      return true;
    } catch { return false; }
  }
  function timestamp(raw) {
    if (typeof raw !== 'string' || raw.startsWith('0001-')) return NaN;
    return Date.parse(raw);
  }
  function age(raw, now = Date.now()) {
    const at = timestamp(raw);
    if (!Number.isFinite(at)) return '尚未观测';
    const seconds = Math.max(0, Math.floor((now - at) / 1000));
    if (seconds < 10) return '刚刚';
    if (seconds < 60) return seconds + ' 秒前';
    if (seconds < 3600) return Math.floor(seconds / 60) + ' 分钟前';
    if (seconds < 86400) return Math.floor(seconds / 3600) + ' 小时前';
    return Math.floor(seconds / 86400) + ' 天前';
  }
  function resetText(raw, now = Date.now()) {
    const at = timestamp(raw);
    if (!Number.isFinite(at)) return '重置时间未知';
    if (at <= now) return '已到重置时间 · 待核实';
    const minutes = Math.max(1, Math.ceil((at - now) / 60000));
    if (minutes >= 1440) return '约 ' + Math.floor(minutes / 1440) + ' 天 ' + Math.floor(minutes % 1440 / 60) + ' 小时后重置';
    if (minutes >= 60) return '约 ' + Math.floor(minutes / 60) + ' 小时 ' + minutes % 60 + ' 分钟后重置';
    return '约 ' + minutes + ' 分钟后重置';
  }
  function sourceText(source) {
    const sources = {cpa_wham_usage: '主动查询', cpa_response_headers: '正常业务响应', cpa_websocket_quota: '正常业务推送', cpa_model_response: '模型响应', codex_account: '重置卡详情查询'};
    return Object.hasOwn(sources, source) ? sources[source] : '额度观测';
  }
  function windowView(quota, name, now = Date.now()) {
    const window = quota?.[name], remaining = window?.Remaining, value = remaining?.Value;
    if (name === 'five_hour' && !window && quota?.weekly && (!quota.plan_type || quota.plan_type === 'pro')) {
      return {percent: null, amount: '未返回', reset: ''};
    }
    const percent = remaining?.Unit === 'percent' && typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
    const source = quota?.fields?.[name]?.source || window?.Source || quota?.source;
    const observedAt = quota?.fields?.[name]?.observed_at || window?.ConfirmedAt || quota?.observed_at;
    const seconds = Number.isSafeInteger(window?.ResetAfterSeconds) ? window.ResetAfterSeconds : Math.floor(timestamp(window?.ResetAt) / 1000) - Math.floor(timestamp(window?.ConfirmedAt || observedAt) / 1000);
    const fullWindow = seconds === {five_hour: 18000, weekly: 604800}[name];
    const unstarted = name === 'five_hour' && percent === 100 && !['active', 'expired'].includes(window?.State) && (window?.State === 'inactive' || fullWindow);
    return {percent, amount: percent === null && remaining?.Unit !== 'percent' && typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value + ' ' + (remaining.Unit || '') : '', reset: unstarted ? '窗口未启动' : fullWindow ? '' : resetText(window?.ResetAt, now), source: sourceText(source), observedAt};
  }
  function accountStatus(account) {
    if (account.status === 'disabled') return {label: '手动禁用', kind: 'disabled'};
    if (account.status === 'removed') return {label: '已移除', kind: 'disabled'};
    if (account.status === 'binding_unavailable') return {label: '身份待核实', kind: 'unavailable'};
    if (account.status === 'unavailable') return {label: '暂不可用', kind: 'unavailable'};
    if (account.status !== 'available') return {label: '状态未知', kind: 'unavailable'};
    const empty = ['five_hour', 'weekly'].some(name => {
      const remaining = account.quota?.[name]?.Remaining;
      return remaining?.Unit === 'percent' && remaining.Value === 0;
    });
    if (account.display_status === 'quota_exhausted' || empty) return {label: '额度耗尽', kind: 'attention'};
    if (account.display_status === 'quota_restricted' || account.quota?.permission === 'blocked') return {label: '额度受限', kind: 'attention'};
    return {label: '正常', kind: 'available'};
  }
  const phaseNames = {queued: '等待查询', blocked: '等待 CPA', running: '查询中', completed: '查询完成', failed: '查询失败', cancelled: '已取消'};
  const triggerNames = {manual_single: '手动单账号', manual_batch: '手动批量', periodic: '定期查询', standby_query: '备用账号额度查询', five_hour_expiry: '5 小时到期', weekly_expiry: '周限额到期', initial_sync: '启动同步', wake_preflight: '唤醒前额度核对', wake_verification: '唤醒后窗口验证'};
  const holdNames = {excluded_hours: '处于排除时段', automatic_query_disabled: '自动查询规则已关闭', inventory_unavailable: '等待 CPA 账号同步', bridge_unavailable: '等待 CPA 连接'};
  function queueText(query, now = Date.now()) {
    const trigger = triggerNames[query.trigger], parts = [query.phase === 'running' ? '查询中' : '等待查询'];
    if (trigger) parts.push(trigger);
    if (query.phase !== 'running') {
      if (query.hold_reason) parts.push(holdNames[query.hold_reason] || '后台暂缓执行');
      const at = timestamp(query.scheduled_at);
      if (Number.isFinite(at)) {
        const seconds = Math.ceil((at - now) / 1000);
        parts.push(seconds > 0 ? (seconds >= 60 ? Math.floor(seconds / 60) + ' 分 ' + seconds % 60 + ' 秒' : seconds + ' 秒') + '后计划查询' : '已到计划时间，等待后台执行');
      }
    }
    return parts.join(' · ');
  }
  function displayedJobPhase(job) {
    if (!['running', 'queued', 'blocked'].includes(job.phase)) return job.phase;
    const querying = job.counts ? job.counts.querying > 0 : Array.isArray(job.items) ? job.items.some(item => item.phase === 'running') : job.querying > 0;
    if (querying) return 'running';
    return jobWaiting(job) > 0 || timestamp(job.scheduled_at) > Date.now() || job.hold_reason ? 'queued' : job.phase;
  }
  function jobWaiting(job) {
    if (job.counts) return job.counts.waiting;
    return Array.isArray(job.items) ? job.items.filter(item => item.phase === 'queued').length : job.waiting;
  }
  function configDraft(config) {
    return {automatic: config.automatic, fiveHour: config.on_five_hour_expiry, weekly: config.on_weekly_expiry,
      interval: String(config.interval_seconds), timezone: config.timezone, delayMin: String(config.random_delay.min_seconds), delayMax: String(config.random_delay.max_seconds), excluded: config.excluded_hours.join(', ')};
  }
  function validateQueryDraft(draft) {
    const errors = {}, integer = value => typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : NaN;
    const interval = integer(draft.interval), minimum = integer(draft.delayMin), maximum = integer(draft.delayMax), timezone = draft.timezone.trim();
    if (!Number.isSafeInteger(interval) || interval < 30 || interval > 3600) errors.interval = '查询间隔须为 30–3600 的整数秒';
    if (!Number.isSafeInteger(minimum) || minimum < 0 || minimum > 86400) errors.delayMin = '最小延迟须为 0–86400 的整数秒';
    if (!Number.isSafeInteger(maximum) || maximum < 0 || maximum > 86400 || maximum < minimum) errors.delayMax = '最大延迟须为 0–86400 的整数秒，且不小于最小延迟';
    try {
      if (!timezone || timezone === 'Local' || timezone.length > 128 || /^[+-]/.test(timezone)) throw new Error();
      new Intl.DateTimeFormat('en', {timeZone: timezone}).format();
    } catch { errors.timezone = '请输入有效的 IANA 时区，例如 Asia/Shanghai'; }
    const excluded = draft.excluded.trim() ? draft.excluded.split(',').map(span => span.trim()) : [];
    const covered = new Set();
    if (excluded.length > 24) errors.excluded = '排除时段最多 24 段';
    for (const span of excluded) {
      const match = /^([01]\d|2[0-3]):([0-5]\d)-([01]\d|2[0-3]|24):([0-5]\d)$/.exec(span);
      if (!match || match[3] === '24' && match[4] !== '00') { errors.excluded = '排除时段格式须为 HH:mm-HH:mm，以英文逗号分隔'; break; }
      const first = Number(match[1]) * 60 + Number(match[2]), last = Number(match[3]) * 60 + Number(match[4]);
      if (first === last) { errors.excluded = '排除时段的开始与结束不能相同'; break; }
      for (let minute = 0; minute < 1440; minute++) {
        if (first < last ? minute >= first && minute < last : minute >= first || minute < last) {
          if (covered.has(minute)) errors.excluded = '排除时段不可重叠';
          covered.add(minute);
        }
      }
    }
    return {errors, config: {timezone, automatic: draft.automatic, interval_seconds: interval,
      on_five_hour_expiry: draft.fiveHour, on_weekly_expiry: draft.weekly,
      random_delay: {min_seconds: minimum, max_seconds: maximum}, excluded_hours: excluded}};
  }
  const wakeDefaults = {enabled: false, on_five_hour_reset: false, on_weekly_reset: false, timezone: 'Asia/Shanghai', random_delay: {min_seconds: 5, max_seconds: 60}, allowed_hours: ['08:00-23:00'], accounts_per_user: 1, max_accounts: 10000, daily_enabled: false, daily_window: '09:00-09:10', daily_target: 1};
  function wakeConfigDraft(config) {
    return {enabled: config.enabled, fiveHour: config.on_five_hour_reset, weekly: config.on_weekly_reset, timezone: config.timezone,
      delayMin: String(config.random_delay.min_seconds), delayMax: String(config.random_delay.max_seconds), allowed: config.allowed_hours.join(', '),
      perUser: String(config.accounts_per_user), maximum: String(config.max_accounts), daily: config.daily_enabled, dailyWindow: config.daily_window, dailyTarget: String(config.daily_target)};
  }
  function validateWakeDraft(draft) {
    const query = validateQueryDraft({automatic: false, fiveHour: false, weekly: false, interval: '300', timezone: draft.timezone, delayMin: draft.delayMin, delayMax: draft.delayMax, excluded: draft.allowed});
    const errors = {};
    for (const name of ['timezone', 'delayMin', 'delayMax']) if (query.errors[name]) errors[name] = query.errors[name];
    if (query.errors.excluded) errors.allowed = query.errors.excluded.replaceAll('排除', '允许');
    const integer = (value, name, title, minimum = 1, maximum = 10000) => {
      const result = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : NaN;
      if (!Number.isSafeInteger(result) || result < minimum || result > maximum) errors[name] = title + '须为 ' + minimum + '–' + maximum + ' 的整数';
      return result;
    };
    const accountsPerUser = typeof draft.perUser === 'string' && draft.perUser.trim() ? Number(draft.perUser) : NaN;
    if (!Number.isFinite(accountsPerUser) || accountsPerUser < 0 || accountsPerUser > 100) errors.perUser = '每用户账号数须为 0–100 的有限数值，可含小数';
    const maximum = integer(draft.maximum, 'maximum', '最大账号数'), dailyTarget = integer(draft.dailyTarget, 'dailyTarget', '每日目标容量', 0, maximum);
    const daily = validateQueryDraft({automatic: false, fiveHour: false, weekly: false, interval: '300', timezone: 'UTC', delayMin: '0', delayMax: '0', excluded: draft.dailyWindow});
    const dailySpan = daily.config.excluded_hours[0] || '';
    if (!dailySpan || daily.errors.excluded || daily.config.excluded_hours.length !== 1 || dailySpan.slice(0, 5) >= dailySpan.slice(6)) errors.dailyWindow = '每日准备窗口须为同日的 HH:mm-HH:mm，可结束于 24:00，不可跨夜';
    for (const name of ['enabled', 'fiveHour', 'weekly', 'daily']) if (typeof draft[name] !== 'boolean') errors[name] = '规则开关必须为布尔值';
    if (draft.enabled && !draft.fiveHour && !draft.weekly && !draft.daily) errors.enabled = '启用自动唤醒前，请至少开启五小时、周重置或每日准备中的一项规则';
    return {errors, config: {enabled: draft.enabled, on_five_hour_reset: draft.fiveHour, on_weekly_reset: draft.weekly, timezone: query.config.timezone,
      random_delay: query.config.random_delay, allowed_hours: query.config.excluded_hours, accounts_per_user: accountsPerUser, max_accounts: maximum,
      daily_enabled: draft.daily, daily_window: draft.dailyWindow.trim(), daily_target: dailyTarget}};
  }
  function jobCounts(job) {
    if (job.counts) return job.counts;
    if (Array.isArray(job.items)) return {total: job.items.length, completed: job.items.filter(item => item.phase === 'completed').length, failed: job.items.filter(item => item.phase === 'failed').length};
    return {total: job.total ?? job.total_items ?? 0, completed: job.completed ?? job.completed_items ?? 0, failed: job.failed ?? job.failed_items ?? 0};
  }
  const modelDefaults = {default_model: '', default_prompt: '你好，请用一句简短的中文问候回复。', five_hour_model: '', five_hour_prompt: '', weekly_model: '', weekly_prompt: '', generation_prompt: '生成简短、自然、适合日常问候的中文短句，避免重复。', prompt_mode: 'fixed', phrases: []};
  const codexPromptPreset = '请用一句话解释 Git 中 commit 和 push 的区别，不运行命令、不读取文件。';
  function resolveModelAccount(data, id, provider) {
    const invalid = () => { throw Object.assign(new Error('model_catalog_account_invalid'), {code: 'model_catalog_account_invalid'}); };
    if (typeof id !== 'string' || !id.trim() || new TextEncoder().encode(id).length > 256 || /[\p{Cc}]/u.test(id) || !['codex', 'antigravity'].includes(provider) || !data || typeof data !== 'object' || Array.isArray(data) || !Array.isArray(data.files) || data.files.length > 10000 || data.files.some(account => !account || typeof account !== 'object' || Array.isArray(account))) return invalid();
    const matches = data.files.filter(account => account?.id === id);
    if (matches.length !== 1 || data.files.some(account => account?.id !== id && account?.name === id)) return invalid();
    const account = matches[0];
    if (account.provider !== provider || ['disabled', 'runtime_only'].some(name => account[name] !== undefined && account[name] !== false) || typeof account.auth_index !== 'string' || !account.auth_index.trim() || /[\p{Cc}]/u.test(account.auth_index)) return invalid();
    return {id, provider, index: account.auth_index};
  }
  function independentAuthFile(account) {
    if (!account || typeof account !== 'object' || Array.isArray(account)) return false;
    if (account.runtime_only !== undefined && account.runtime_only !== false) return false;
    if (account.source !== undefined && !['file', 'memory'].includes(account.source)) return false;
    const unsafe = value => value && typeof value === 'object' && Object.entries(value).some(([name, child]) => /virtual|parent|api.?key|configured/i.test(name) && child !== false && child !== null && child !== undefined && child !== '' || child && typeof child === 'object' && unsafe(child));
    return !unsafe(account);
  }
  function resolveStatusAccount(data, id) {
    const invalid = () => { throw Object.assign(new Error('account_status_identity'), {code: 'account_status_identity'}); };
    const safe = value => typeof value === 'string' && value.trim() === value && !!value && new TextEncoder().encode(value).length <= 1024 && !/[\p{Cc}]/u.test(value);
    if (!safe(id) || !data || !Array.isArray(data.files) || data.files.length > 10000 || data.files.some(file => !file || typeof file !== 'object' || Array.isArray(file))) return invalid();
    const matches = data.files.filter(file => file.id === id);
    if (matches.length !== 1) return invalid();
    const file = matches[0];
    if (!independentAuthFile(file) || !safe(file.name) || /[\\/]/.test(file.name) || ['.', '..'].includes(file.name) || !safe(file.auth_index) || file.provider !== 'codex' || typeof file.disabled !== 'boolean') return invalid();
    if (data.files.some(other => other !== file && (other.name === file.name || other.id === file.name || other.name === id || other.auth_index === file.auth_index))) return invalid();
    return {id, name: file.name, index: file.auth_index, provider: file.provider, disabled: file.disabled};
  }
  function sameStatusIdentity(before, after) {
    return ['id', 'name', 'index', 'provider'].every(name => before[name] === after[name]);
  }
  function maskedAccount(id) {
    const characters = Array.from(String(id));
    if (String(id).includes('@')) return characters[0] + '***@***';
    return characters.length > 2 ? characters[0] + '***' + characters.at(-1) : '***';
  }
  function readDisplayPreference(context, name) {
    try {
      const saved = JSON.parse(context.localStorage.getItem(name)), aliases = Object.create(null);
      if (!saved || !['original', 'masked', 'alias'].includes(saved.mode)) return {mode: 'original', aliases};
      if (saved.aliases && typeof saved.aliases === 'object' && !Array.isArray(saved.aliases)) for (const [id, alias] of Object.entries(saved.aliases).slice(0, 10000)) {
        if (typeof alias === 'string' && alias.trim() && alias.length <= 80 && !/[\p{Cc}]/u.test(alias)) aliases[id] = alias.trim();
      }
      return {mode: saved.mode, aliases};
    } catch { return {mode: 'original', aliases: Object.create(null)}; }
  }
  function parseModelPhrases(text) {
    return text.split(/\r\n|\n|\r/).map(phrase => phrase.trim()).filter(Boolean);
  }
  function exportModelPhrases(phrases) { return phrases.length ? phrases.join('\n') + '\n' : ''; }
  function deduplicateModelPhrases(phrases) { return [...new Set(phrases)]; }
  function modelConfigDraft(config) { return {...config, generation_prompt: config.generation_prompt ?? '', phrases: config.phrases.join('\n')}; }
  function validateModelDraft(draft) {
    const errors = {}, config = {}, bytes = value => new TextEncoder().encode(value).length;
    for (const name of ['default_model', 'five_hour_model', 'weekly_model']) {
      config[name] = draft[name];
      if (typeof draft[name] !== 'string' || bytes(draft[name]) > 200 || /[\s\p{Cc}]/u.test(draft[name])) errors[name] = '模型标识最多 200 字节，不能包含空白或控制字符';
    }
    for (const name of ['default_prompt', 'five_hour_prompt', 'weekly_prompt', 'generation_prompt']) {
      config[name] = name === 'generation_prompt' && draft[name] === undefined ? '' : draft[name];
      if (typeof config[name] !== 'string' || bytes(config[name]) > 8192 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/u.test(config[name]) || name === 'default_prompt' && !config[name].trim()) errors[name] = '提示词最多 8192 字节，仅允许换行、回车和制表控制字符，默认提示词不能为空';
    }
    config.prompt_mode = draft.prompt_mode;
    if (!['fixed', 'random'].includes(draft.prompt_mode)) errors.prompt_mode = '请选择固定提示词或随机短句';
    config.phrases = typeof draft.phrases === 'string' ? parseModelPhrases(draft.phrases) : [];
    if (typeof draft.phrases !== 'string' || config.phrases.length > 200 || config.phrases.some(phrase => bytes(phrase) > 512 || /[\p{Cc}\u2028\u2029]/u.test(phrase))) errors.phrases = '短句最多 200 条，每条为不超过 512 字节的单行文本，不能包含控制字符';
    else if (new Set(config.phrases).size !== config.phrases.length) errors.phrases = '存在重复短句，请先检查或确认去重';
    else if (draft.prompt_mode === 'random' && !config.phrases.length) errors.phrases = '随机模式至少需要一条短句';
    if (Object.values(config).reduce((total, value) => total + (Array.isArray(value) ? value.reduce((sum, phrase) => sum + bytes(phrase), 0) : typeof value === 'string' ? bytes(value) : 0), 0) > 65536) errors.total = '配置文本总量不能超过 65536 字节';
    return {errors, config};
  }
  function modelPromptPreview(config, rule = 'default', crypto) {
    const prefix = {five_hour: 'five_hour', weekly: 'weekly'}[rule];
    const modelOverride = prefix && config[prefix + '_model'], promptOverride = prefix && config[prefix + '_prompt'];
    const preview = {model: modelOverride || config.default_model, prompt: promptOverride || config.default_prompt,
      modelInherited: !!prefix && !modelOverride, promptInherited: !!prefix && !promptOverride, mode: config.prompt_mode};
    if (config.prompt_mode !== 'random') return preview;
    if (!config.phrases.length) throw new Error('随机模式至少需要一条短句');
    if (typeof crypto?.getRandomValues !== 'function') throw new Error('浏览器缺少安全随机能力，无法预览随机短句');
    const bytes = new Uint8Array(4), limit = Math.floor(4294967296 / config.phrases.length) * config.phrases.length;
    for (let attempt = 0; attempt < 16; attempt++) {
      crypto.getRandomValues(bytes);
      const value = bytes[0] * 16777216 + bytes[1] * 65536 + bytes[2] * 256 + bytes[3];
      if (value < limit) return {...preview, prompt: config.phrases[value % config.phrases.length], promptInherited: false};
    }
    throw new Error('无法生成随机预览，请稍后重试');
  }
  Object.assign(codes, {invalid_wake_request: '手动唤醒参数无效，请检查 Codex 账号 ID', wake_model_missing: '请先独立保存实际可用的唤醒模型，再确认执行'});
  Object.assign(codes, {wake_settings_unavailable: '后台未提供唤醒设置能力', wake_unavailable: '后台未提供模型唤醒能力', invalid_wake_settings: '唤醒设置无效，请检查字段', wake_settings_conflict: '唤醒设置已在后台变化，请重新读取核实', invalid_wake_job: '手动唤醒参数无效', wake_account_unavailable: '无法核实账号当前是否可用于唤醒，请同步后重试', wake_model_unavailable: '请先保存实际可用的唤醒模型', wake_outcome_unknown: '唤醒结果未知，可能已消耗额度，禁止重发', wake_interrupted: '唤醒被中断，请核实原任务，禁止重发', wake_request_rejected: '模型请求未被接受', wake_quota_unknown: '额度证据未知，跳过模型请求', wake_active_window: '账号已有活动窗口，无需重复唤醒'});
  Object.assign(codes, {wake_account_not_found: '已同步的 Codex 账号清单中未找到此账号，请核对账号 ID 或提供方', wake_account_disabled: 'CPA 已禁用此账号，请核实账号状态', wake_host_unavailable: 'CPA 当前无法提供该账号，请稍后重试', wake_inventory_stale: 'CPA 账号状态尚未同步或已过期，请同步后重试', wake_account_ambiguous: '账号匹配不唯一', wake_binding_missing: '缺少可核实的凭据绑定，请同步 CPA 后重试', wake_binding_changed: '账号绑定已变更，请刷新后重试'});
  Object.assign(codes, {account_status_identity: '无法唯一核实独立认证文件，未修改 CPA；请检查账号目录与文件绑定', account_status_unknown: 'CPA 启停结果未知，不会重发；请显式只读核实', account_status_changed: '认证文件身份或状态已变化，未提交启停；请重新读取核实'});
  Object.assign(codes, {model_catalog_account_invalid: '账号身份、提供方或文件别名无法唯一核实，请刷新账号目录后重试', model_catalog_unavailable: 'CPA 未提供账号模型目录，可继续手动填写模型', model_catalog_changed: '账号目录或绑定已变化，请重新读取模型'});
  codes.model_catalog_unsupported = '当前 CPA 未提供原生账号模型目录，可通过兼容接口读取或手动填写模型';
  codes.invalid_model_settings = '模型与提示词设置无效，请检查字段';
  codes.generation_accounts_unavailable = '生成账号目录暂不可用，请稍后刷新核实';
  codes.generation_prompt_unavailable = '当前后台不支持自定义生成提示词，请升级后台后再试';
  codes.model_settings_conflict = '后台模型配置已变化，请重新读取并丢弃草稿后再编辑';
  Object.assign(codes, {prompt_generation_unavailable: '后台未提供候选生成功能', invalid_prompt_generation: '生成参数无效，请检查账号、模型和数量', generation_account_unavailable: '生成账号不可用或凭据绑定已变化，请检查账号状态', generation_response_invalid: '模型返回的候选短句无效', generation_request_rejected: '模型请求被拒绝', generation_interrupted: '生成被中断，可能已消耗额度', generation_outcome_unknown: '生成结果未知，可能已消耗额度', idempotency_key_required: '缺少有效的请求标识', job_id_required: '缺少有效的生成任务标识'});
  function message(code) { return typeof code === 'string' && Object.hasOwn(codes, code) ? codes[code] : '请求失败，请查看诊断信息'; }
  function skippedReason(job) {
    const reasons = {active_window: '已有活动窗口，无需重复唤醒', window_already_active: '已有活动窗口，无需重复唤醒', wake_active_window: '已有活动窗口，无需重复唤醒', wake_rule_disabled: '自动唤醒规则已关闭', capacity_satisfied: '目标容量已满足', quota_pending: '额度尚待核实，本次不发送模型请求', quota_unknown: '额度证据未知，本次不发送模型请求', wake_quota_unknown: '额度证据未知，本次不发送模型请求', quota_blocked: '额度受限，本次不发送模型请求', activity_unknown: '业务活动证据未知，本次不重复发送', weekly_reset_conflict: '周重置状态冲突，本次不发送模型请求', outside_allowed_hours: '尚未进入允许时段', model_busy: '模型执行资源繁忙，本次不发送', model_missing: '尚未保存可用唤醒模型', account_busy: '账号有其他执行任务，本次不重复发送'};
    const reason = job.hold_reason || job.error_code;
    return reasons[reason] || (Object.hasOwn(codes, reason) ? message(reason) : '未满足后台安全执行条件，本次已跳过');
  }
  function taskDiagnostic(code) {
    const known = typeof code === 'string' && Object.hasOwn(codes, code);
    const safe = known ? code : 'task_error_unknown';
    let stage = '后台任务', advice = '查看 CPA 和插件后台同一时间的本地日志；核实原因后再手动操作。页面未保存上游原始响应。';
    if (/^bridge_|^host_callback_|^backend_/.test(safe)) { stage = 'CPA 本地连接'; advice = '检查 CPA 与独立后台服务、私有 socket 和接入层版本，不必通过模型请求测试连接。'; }
    else if (/^wake_(account|host|inventory|binding)_/.test(safe)) { stage = '唤醒账号安全核实'; advice = safe === 'wake_binding_changed' ? '刷新 CPA 目录，核对该账号新的凭据绑定；不会自动更换账号或重发已有未知任务。' : '同步 CPA 账号目录后核对上述具体状态；不会自动更换账号或清除未知任务防重。'; }
    else if (/^account_|^generation_account/.test(safe)) { stage = '账号身份与状态核实'; advice = '刷新 CPA 账号目录，核对账号是否删除、禁用、暂不可用或凭据绑定已变化；不会自动更换账号。'; }
    else if (safe === 'quota_authentication_failed' || safe === 'quota_credential_missing') { stage = '额度凭据认证'; advice = '在 CPA 中核实并更新该账号凭据。认证失败不等同于额度耗尽，也不会解除禁用。'; }
    else if (safe === 'quota_upstream_rate_limited') { stage = '额度接口 · HTTP 429'; advice = '等待上游限流解除，降低查询频率或增加随机延迟；不要连续提交相同批量任务。'; }
    else if (safe === 'quota_upstream_forbidden') { stage = '额度接口 · HTTP 403'; advice = '核对账号访问权限、区域及该账号代理配置；不能仅凭拒绝访问推断额度耗尽。'; }
    else if (/^quota_(transport|proxy|query_timeout)/.test(safe)) { stage = '额度请求连接'; advice = '检查该账号代理、网络、DNS 与 TLS 以及查询超时；不会回退其他账号或发送模型请求。'; }
    else if (/^quota_/.test(safe)) { stage = '额度接口与响应处理'; advice = '检查上游额度服务及本地日志。异常或无法识别的响应不会覆盖最后一次有效额度。'; }
    else if (known && /unknown|unconfirmed|interrupted/.test(safe)) { stage = '执行结果核实'; advice = '结果可能已产生或消耗额度；仅核实原任务，保留原请求标识，不要重发或创建替代模型任务。'; }
    else if (/^generation_|^wake_|^model_/.test(safe)) { stage = '模型任务与安全准入'; advice = '核对实际账号、已保存模型和提示词及任务状态。结果未知时仅核实原任务，不自动重发。'; }
    else if (safe === 'storage_unavailable') { stage = '后台持久化'; advice = '检查磁盘空间、目录权限和后台日志；不要删除数据库或发送防重记录来恢复执行。'; }
    return {code: safe, title: known ? message(code) : '未识别的任务错误', stage, advice};
  }
  function createToastCenter(document, clock) {
    const region = document.getElementById('toast-region'), entries = new Map();
    function dismiss(id, forget = false) {
      const entry = entries.get(id);
      if (!entry) return;
      clock.clearTimeout(entry.timer); entry.timer = null;
      entry.card.hidden = true; entry.content.hidden = true;
      entry.hovered = false; entry.focused = false;
      if (forget) entry.last = '';
    }
    function schedule(entry) {
      clock.clearTimeout(entry.timer); entry.timer = null;
      if (entry.card.hidden || entry.hovered || entry.focused || ['error', 'warning'].includes(entry.tone)) return;
      entry.timer = clock.setTimeout(() => dismiss(entry.id), entry.tone === 'success' ? 4500 : 6000);
    }
    function show(id, text, tone = 'info') {
      if (!text) { dismiss(id, true); return; }
      let entry = entries.get(id);
      if (!entry) {
        const content = document.getElementById(id), card = document.createElement('div'), close = document.createElement('button');
        if (!content || !region) return;
        card.className = 'toast'; card.dataset.channel = id;
        content.className = 'toast-text';
        close.type = 'button'; close.className = 'toast-close'; close.textContent = '×';
        close.setAttribute('aria-label', '关闭提示');
        entry = {id, card, content, close, last: '', tone, timer: null, hovered: false, focused: false};
        close.onclick = () => dismiss(id);
        card.addEventListener('mouseenter', () => { entry.hovered = true; schedule(entry); });
        card.addEventListener('mouseleave', () => { entry.hovered = false; schedule(entry); });
        card.addEventListener('focusin', () => { entry.focused = true; schedule(entry); });
        card.addEventListener('focusout', event => { entry.focused = card.contains(event.relatedTarget); schedule(entry); });
        card.append(content, close); region.append(card); entries.set(id, entry);
      }
      const signature = tone + ':' + text;
      if (entry.last === signature) return;
      entry.last = signature; entry.tone = tone;
      entry.card.dataset.tone = tone;
      entry.content.setAttribute('role', tone === 'error' ? 'alert' : 'status');
      entry.content.setAttribute('aria-atomic', 'true');
      entry.card.hidden = false; entry.content.hidden = false; entry.content.textContent = text;
      if (!entry.focused && !entry.hovered) region.append(entry.card);
      entries.delete(id); entries.set(id, entry);
      const visible = [...entries.values()].filter(item => !item.card.hidden);
      while (visible.length > 4) {
        const index = visible.findIndex(item => item !== entry && !item.focused && !item.hovered);
        if (index < 0) break;
        dismiss(visible.splice(index, 1)[0].id);
      }
      schedule(entry);
    }
    function clear() { for (const id of entries.keys()) dismiss(id, true); }
    return {show, dismiss, clear};
  }
  function historyTimeRange(range = 'all', now = Date.now()) {
    const today = new Date(now); today.setHours(0, 0, 0, 0);
    const tomorrow = new Date(today); tomorrow.setDate(tomorrow.getDate() + 1);
    const start = new Date(today);
    if (range === 'week') start.setDate(start.getDate() - 6);
    if (range === 'month') start.setDate(start.getDate() - 29);
    const bounded = ['today', 'week', 'month'].includes(range);
    return {from: bounded ? start.toISOString() : '', to: bounded ? tomorrow.toISOString() : '', today_from: today.toISOString(), today_to: tomorrow.toISOString()};
  }
  function historyQuery(filters = {}, now = Date.now()) {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries({...historyTimeRange(filters.date, now), search: filters.search?.trim(), type: filters.type, source: filters.source, trigger: filters.trigger, status: filters.status, page: filters.page || 1, limit: filters.limit || 10})) {
      if (value !== undefined && value !== '') params.set(name, String(value));
    }
    return '/task-history?' + params.toString();
  }
  function historyStatus(record) {
    const status = record.status || record.phase;
    if (['running', 'checking', 'prepared', 'sending', 'verifying'].includes(status)) return {label: '执行中', kind: 'querying'};
    if (['queued', 'blocked'].includes(status)) return {label: '排队中', kind: 'unavailable'};
    return {completed: {label: '已完成', kind: 'available'}, failed: {label: '失败', kind: 'attention'}, unknown: {label: '结果未知', kind: 'attention'}, skipped: {label: '已跳过', kind: 'disabled'}, cancelled: {label: '已取消', kind: 'disabled'}}[status] || {label: '状态未知', kind: 'unavailable'};
  }
  function historyDuration(record) {
    const started = timestamp(record.started_at), finished = timestamp(record.finished_at);
    if (!Number.isFinite(started) || !Number.isFinite(finished) || finished < started) return '—';
    const seconds = (finished - started) / 1000;
    return seconds < 60 ? Number(seconds.toFixed(1)) + ' 秒' : Math.floor(seconds / 60) + ' 分 ' + Math.floor(seconds % 60) + ' 秒';
  }
  function historyString(value, maximum = 256, required = false) {
    return value === undefined ? !required : typeof value === 'string' && value.length <= maximum && (!required || value.length > 0) && !/[\x00-\x1f\x7f]/.test(value);
  }
  function validJobCounts(counts) {
    return counts && ['total', 'completed', 'failed', 'querying', 'waiting'].every(k => Number.isSafeInteger(counts[k]) && counts[k] >= 0) &&
      counts.completed + counts.failed + counts.querying + counts.waiting <= counts.total;
  }
  function validJobSummary(job) {
    return validJobCounts(job) && historyString(job.id, 256, true) && Object.hasOwn(phaseNames, job.phase) &&
      historyString(job.target) && historyString(job.error_code);
  }
  function validateQueryJob(data, expectedID = '') {
    const invalid = () => { throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'}); };
    if (!data || typeof data !== 'object' || Array.isArray(data) || !historyString(data.job_id, 256, true) || expectedID && data.job_id !== expectedID || !Object.hasOwn(phaseNames, data.phase) || !Array.isArray(data.items) || data.items.length > 10000) invalid();
    for (const name of ['account_id', 'error_code', 'hold_reason', 'trigger']) if (!historyString(data[name])) invalid();
    for (const name of ['scheduled_at', 'created_at', 'updated_at', 'started_at', 'finished_at']) if (!historyString(data[name], 64)) invalid();
    if (data.item_page !== undefined) {
      if (!validJobCounts(data.counts) || ![undefined, 'failed'].includes(data.item_status)) invalid();
      const total = data.item_status === 'failed' ? data.counts.failed : data.counts.total;
      if (!Number.isSafeInteger(data.item_page) || data.item_page < 1 || data.item_page > Math.max(1, Math.ceil(total / 20)) ||
          data.items.length !== Math.max(0, Math.min(20, total - (data.item_page - 1) * 20))) invalid();
    }
    for (const item of data.items) {
      if (!item || typeof item !== 'object' || Array.isArray(item) || !historyString(item.account_id, 256, true) || !Object.hasOwn(phaseNames, item.phase)) invalid();
      for (const name of ['error_code', 'hold_reason', 'trigger']) if (!historyString(item[name])) invalid();
      if (!historyString(item.scheduled_at, 64)) invalid();
    }
    return data;
  }
  function validateTaskHistoryPage(data) {
    const invalid = () => { throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'}); };
    const object = value => value && typeof value === 'object' && !Array.isArray(value);
    const integer = value => Number.isSafeInteger(value) && value >= 0;
    const statuses = ['running', 'queued', 'completed', 'failed', 'unknown', 'skipped', 'cancelled'];
    if (!object(data) || !historyString(data.instance_id, 256, true) || !integer(data.view_revision) || !Array.isArray(data.records) || ![data.page, data.limit, data.total].every(integer) || data.limit < 1 || data.limit > 100 || data.page < 1 || data.page > Math.max(1, Math.ceil(data.total / data.limit)) || data.records.length > data.limit || data.records.length > Math.max(0, data.total - (data.page - 1) * data.limit) || !object(data.summary) || !object(data.status_counts)) invalid();
    for (const name of ['all', ...statuses]) if (!integer(data.status_counts[name])) invalid();
    for (const name of ['today', 'today_automatic', 'today_manual', 'running', 'queued', 'completed', 'failed', 'unknown']) if (!integer(data.summary[name])) invalid();
    const ids = new Set();
    for (const record of data.records) {
      if (!object(record) || !historyString(record.job_id, 256, true) || !['query', 'wake'].includes(record.type) || !['manual', 'automatic'].includes(record.source) || !statuses.includes(record.status)) invalid();
      const phases = record.type === 'query' ? Object.keys(phaseNames) : ['queued', 'checking', 'prepared', 'sending', 'verifying', 'completed', 'skipped', 'failed', 'unknown', 'cancelled'];
      const recognizedPhase = phases.includes(record.phase);
      if (!recognizedPhase && (!historyString(record.phase, 80, true) || record.status !== 'unknown')) invalid();
      const waitingQuery = record.type === 'query' && record.phase === 'running' && record.waiting > 0 && record.querying === 0;
      const grouped = waitingQuery || ['queued', 'blocked'].includes(record.phase) ? 'queued' : ['running', 'checking', 'prepared', 'sending', 'verifying'].includes(record.phase) ? 'running' : record.phase;
      if (recognizedPhase && grouped !== record.status) invalid();
      for (const name of ['account_id', 'trigger', 'model', 'error_code', 'hold_reason']) if (!historyString(record[name])) invalid();
      for (const name of ['created_at', 'updated_at', 'scheduled_at', 'started_at', 'finished_at']) if (!historyString(record[name], 64)) invalid();
      for (const name of ['total', 'completed', 'failed', 'waiting', 'querying']) if (!integer(record[name])) invalid();
      if (['completed', 'failed', 'waiting', 'querying'].some(name => record[name] > record.total)) invalid();
      const key = record.type + ':' + record.job_id;
      if (ids.has(key)) invalid(); ids.add(key);
    }
    return data;
  }
  function projectDirectoryKey(value) {
    if (typeof value !== 'string' || !value || value !== value.trim() || new TextEncoder().encode(value).length > 4096 || /[\p{Cc}]/u.test(value)) return '';
    const clean = path => {
      const result = [];
      for (const part of path.split('/')) { if (!part || part === '.') continue; if (part === '..') result.pop(); else result.push(part); }
      return '/' + result.join('/');
    };
    if (value.startsWith('/')) return clean(value);
    const windows = value.replaceAll('\\', '/');
    if (/^[A-Za-z]:\//.test(windows)) return (windows.slice(0, 2) + clean(windows.slice(2))).toLowerCase();
    const parts = windows.replace(/^\/+|\/+$/g, '').split('/');
    if (value.startsWith('\\\\') && parts.length >= 2 && parts.slice(0, 2).every(part => part && part !== '.' && part !== '..')) return ('unc:/' + parts[0] + '/' + parts[1] + clean(parts.slice(2).join('/')).replace(/\/$/, '')).toLowerCase();
    return '';
  }
  function readProjectDirectoryMap(text) {
    if (new TextEncoder().encode(text).length > 256 * 1024) throw new Error('目录清单不能超过 256 KB。');
    let data; try { data = JSON.parse(text); } catch { throw new Error('请选择有效的 projects.json 文件。'); }
    if (!data || !Array.isArray(data.projects) || data.projects.length > 2048) throw new Error('目录清单须包含 projects 数组，最多 2048 条映射。');
    const directories = new Set();
    return data.projects.map(item => {
      const key = projectDirectoryKey(item?.directory);
      if (!key || typeof item?.project !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(item.project)) throw new Error('每条映射须包含绝对目录和有效项目标识。项目标识支持字母、数字及 . _ : -。');
      if (directories.has(key)) throw new Error('目录清单存在重复目录，请先合并。');
      directories.add(key); return {directory: item.directory, project: item.project};
    });
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = {ViewTracker, apiBase, readPanelKey, readLogin, saveLogin, age, resetText, windowView, accountStatus, jobCounts, requestID, validateQueryDraft, configDraft, queueText, historyTimeRange, historyQuery, historyStatus, historyDuration, validateQueryJob, validateTaskHistoryPage, projectDirectoryKey, readProjectDirectoryMap};
  if (typeof module !== 'undefined' && module.exports) Object.assign(module.exports, {modelDefaults, parseModelPhrases, exportModelPhrases, deduplicateModelPhrases, modelConfigDraft, validateModelDraft, modelPromptPreview});
  if (typeof module !== 'undefined' && module.exports) Object.assign(module.exports, {wakeDefaults, wakeConfigDraft, validateWakeDraft});
  if (typeof module !== 'undefined' && module.exports) Object.assign(module.exports, {resolveModelAccount, codexPromptPreset});
  if (typeof module !== 'undefined' && module.exports) Object.assign(module.exports, {createToastCenter});
  if (typeof module !== 'undefined' && module.exports) Object.assign(module.exports, {taskDiagnostic, resolveStatusAccount, sameStatusIdentity, independentAuthFile, maskedAccount, readDisplayPreference, skippedReason});
  if (typeof module !== 'undefined' && module.exports) Object.assign(module.exports, {callerDigest, readCallerNames, resolveCallerNames, resolveCallerKeys, maskedAPIKey, saveCallerName, codexProviderAccounts});
  if (typeof document === 'undefined') return;

  const context = globalThis, $ = id => document.getElementById(id);
  const applyHostTheme = followHostTheme(context);
  const toasts = createToastCenter(document, context);
  for (const id of ['error', 'notice', 'rules-message', 'wake-overview-message', 'settings-message', 'wake-settings-message', 'wake-manual-message', 'wake-history-message', 'model-message', 'generation-message']) $(id).hidden = true;
  let base;
  try { base = apiBase(context.location); } catch (error) { toasts.show('error', message(error.code), 'error'); return; }
  const displayPreferenceKey = 'cwr-v2-display:' + context.location.origin + base.slice(0, -API.length);
  const displayPreference = readDisplayPreference(context, displayPreferenceKey), displayIdentities = new Map(), displaySources = new WeakMap();
  const wakeConsentKey = 'cwr-v2-auto-wake-consent:' + context.location.origin + base.slice(0, -API.length);
  let wakeConsentAcknowledged = false, wakeConsentRequested = false;
  try { wakeConsentAcknowledged = context.localStorage.getItem(wakeConsentKey) === '1'; } catch {}
  function acknowledgeWakeConsent() {
    wakeConsentAcknowledged = true;
    try { context.localStorage.setItem(wakeConsentKey, '1'); } catch {}
  }
  let displayMatcher = null, displayMatcherDirty = true;
  const statusOperations = new Map();
  let aliasSelection = '', aliasOpener = null, statusReadSequence = 0;
  let key = '', generation = 0, views = new ViewTracker(), pollTimer, connectRetryTimer, timeTimer;
  let connected = false, connecting = false, refreshing = false, refreshQueued = false, refreshForceQueued = false;
  let overviewData = null, accountsData = [], accountsRevision = 0, accountsViewRevision = -1, cursor = '', nextCursor = '', previousCursors = [], pageStart = 0, filteredTotal = null;
  let filterTimer, filterSequence = 0, updatingAccounts = false, syncing = false;
  let savedSettings = null, settingsBase = null, settingsLoading = false, settingsSaving = false, settingsConflict = false, activePage = 'overview';
  let settingsNeedsVerification = false, savingRule = null;
  let modelBase = null, savedModelSettings = null, modelLoading = false, modelPolling = false, modelSaving = false, modelConflict = false, modelNeedsVerification = false, modelConfirmation = '';
  const modelCatalogs = {wake: {sequence: 0, loading: false}, generation: {sequence: 0, loading: false}};
  let modelCatalogInstance = '';
  let generationIntent = null, generationTask = null, generationSubmitting = false, generationReading = false, generationUnconfirmed = false, generationUnknown = false;
  let generationCatalog = null, generationCatalogLoading = false, generationCatalogError = '', generationCatalogSequence = 0, generationAccountIdentity = null;
  let savedWakeSettings = null, wakeBase = null, wakeLoading = false, wakePolling = false, wakeSaving = false, wakeConflict = false, wakeNeedsVerification = false, wakeSavingEnabled = null;
  const wakeStates = new Map(), wakeReads = new Set();
  let manualWake = newWakeState(''), wakeJobsLoading = false, wakeJobs = [], quickModelRead = null;
  let wakeHistoryRevision = -1;
  let schedulingSaved = null, schedulingDirty = false, schedulingBusy = false, schedulingLoading = false, schedulingConflict = false, schedulingNeedsVerification = false;
  let schedulingRead = 0, schedulingPending = null, schedulingError = '', schedulingNotice = '';
  let routingProjects = [], routingProjectSerial = 0, routingSelectedProject = null, routingProjectText = '', routingEditSequence = 0, routingImportSequence = 0;
  let routingObserved = [], routingObservedPage = 1;
  let routingKeyAccounts = new Map(), routingSelectedScope = '', routingKeyPage = 1;
  let routingAccounts = null, routingAccountsLoading = false, routingAccountsBlocking = false, routingAccountsSequence = 0, routingAccountsCursor = '', routingAccountsPrevious = [], routingAccountsError = '', routingAccountTimer;
  const routingKnownAccounts = new Map(), routingInvalidFields = new Set();
  let resetData = null, resetRendered = '', resetRead = 0, resetTab = 'cards', resetPage = 1;
  let historyData = null, historyLoading = false, historyPolling = false, historyError = '', historyTimer, historySequence = 0, historyDetailSequence = 0;
  let historySelected = null, historyJob = null, historyDetailLoading = false, historyDetailPolling = false, historyDetailError = '';
  let historyDetailOpener = null, historyCopySequence = 0;
  const historyFilters = {search: '', type: '', source: '', trigger: '', date: 'all', status: '', page: 1, limit: 10};
  const wakeFields = {enabled: 'wake-enabled', fiveHour: 'wake-five-hour', weekly: 'wake-weekly', timezone: 'wake-timezone', delayMin: 'wake-delay-min', delayMax: 'wake-delay-max', allowed: 'wake-allowed', perUser: 'wake-per-user', maximum: 'wake-max-accounts', daily: 'wake-daily', dailyWindow: 'wake-daily-window', dailyTarget: 'wake-daily-target'};
  const wakePhases = {queued: '等待执行', checking: '查询并核实额度', prepared: '已准备', sending: '正在发送模型请求', verifying: '核实执行结果', completed: '已完成', skipped: '已跳过', failed: '执行失败', unknown: '结果未知', cancelled: '已取消'};
  const wakeReasons = {manual: '手动唤醒', manual_single: '手动唤醒', five_hour_reset: '五小时重置', weekly_reset: '周额度重置', startup: '启动分散唤醒', daily: '每日容量准备', daily_capacity: '每日容量准备'};
  const generationSelected = new Set();
  const modelFields = {default_model: 'model-default', default_prompt: 'model-default-prompt', five_hour_model: 'model-five-hour', five_hour_prompt: 'model-five-hour-prompt', weekly_model: 'model-weekly', weekly_prompt: 'model-weekly-prompt', generation_prompt: 'generation-prompt', prompt_mode: 'model-prompt-mode', phrases: 'model-phrases'};
  const settingsFields = {automatic: 'settings-automatic', fiveHour: 'settings-five-hour', weekly: 'settings-weekly', interval: 'settings-interval', timezone: 'settings-timezone', delayMin: 'settings-delay-min', delayMax: 'settings-delay-max', excluded: 'settings-excluded'};
  const pending = new Map(), controllers = new Set(), queryBusy = new Set(), unresolved = new Map();
  const errorLimits = new Map();
  let errorSequence = 0;
  const presentation = context.CWRPresentation;
  let selectedAccountID = '', recordsPage = 'users', overviewTaskData = null, overviewTaskLoading = false;
  let callerNames = Object.create(null), callerKeys = Object.create(null), callerNamesRead = 0, callerNamesSignature = '';
  let callerKeysLoading = false, callerKeysError = '', callerKeysPage = 1;
  let callerNameEditing = null, callerNameOpener = null, callerNameSaving = false;
  let selectedBatchBusy = false;
  let taskOpenSequence = 0, navigationEpoch = 0, accountTaskSequence = 0, selectedAccountTasks = null, selectedAccountTasksError = false;
  const selectedAccounts = new Set();
  const recordsPanel = context.CWRRecords?.mount({root: $('runtime-records-root'), compactLists: () => overviewData?.capabilities?.compact_panel_reads, request: (path, options) => api(path, options),
    displayAccount, displayCaller, callerKeyInfo, callerIDs: () => Object.keys(callerKeys), onRenameCaller: openCallerNameDialog, hideRefresh: true, onTask: (id, kind) => openRecordedTask(id, kind), onViewAccount: id => openAccountDetail(id),
    onNavigate: page => { recordsPage = page; for (const button of document.querySelectorAll('[data-record-page]')) { const selected = button.dataset.recordPage === page; button.classList.toggle('active', selected); button.setAttribute('aria-selected', String(selected)); } }});
  const setText = (id, text) => { if ($(id)) setLiveText($(id), text); };
  function setLiveText(node, text) {
    const raw = String(text), value = displayText(raw);
    if (node.textContent !== value) node.textContent = value;
    const leaf = node.childNodes.length === 1 && node.childNodes[0].nodeType === 3 ? node.childNodes[0] : node;
    const source = displaySources.get(leaf) || {};
    source.text = {raw, last: value}; displaySources.set(leaf, source);
  }
  function setAttribute(node, name, value) {
    if (node.getAttribute(name) !== String(value)) node.setAttribute(name, String(value));
  }
  function setData(node, name, value) {
    if (node.dataset[name] !== String(value)) node.dataset[name] = String(value);
  }
  function displayAccount(id) {
    if (displayPreference.mode === 'original') return id;
    return displayPreference.mode === 'alias' && Object.hasOwn(displayPreference.aliases, id) ? displayPreference.aliases[id] : maskedAccount(id);
  }
  function displayCaller(id) {
    return callerNames[id] || callerKeys[id]?.maskedKey || context.CWRRecords?.callerLabel?.(id) || 'API Key 未记录';
  }
  function callerKeyInfo(id) {
    const identity = callerKeys[id];
    return identity ? {name: identity.name, maskedKey: identity.maskedKey} : null;
  }
  function renderCallerKeys() {
    if (routingByKey()) renderRoutingAccounts();
    const root = $('caller-keys-list');
    if (!root) return;
    const entries = Object.entries(callerKeys), search = $('caller-keys-search').value.trim().toLocaleLowerCase();
    const filtered = entries.filter(([, identity]) => !search || (identity.name + ' ' + identity.maskedKey).toLocaleLowerCase().includes(search));
    const pages = Math.max(1, Math.ceil(filtered.length / 20));
    if (!callerKeysLoading) callerKeysPage = Math.min(callerKeysPage, pages);
    $('caller-keys-refresh').disabled = !connected || callerKeysLoading;
    $('caller-keys-search').disabled = !connected;
    $('caller-keys-previous').disabled = !connected || callerKeysLoading || callerKeysPage <= 1;
    $('caller-keys-next').disabled = !connected || callerKeysLoading || callerKeysPage >= pages;
    setText('caller-keys-count', connected && callerNamesSignature && !callerKeysLoading ? '共 ' + entries.length + ' 个 · 已命名 ' + entries.filter(([, identity]) => identity.name).length + ' 个' : '');
    setText('caller-keys-page', connected && !callerKeysLoading && !callerKeysError && filtered.length ? '第 ' + callerKeysPage + ' / ' + pages + ' 页 · ' + filtered.length + ' 个' : '');
    setText('caller-keys-message', !connected ? '连接 CPA 后读取全部已配置的 API Key。' : callerKeysLoading ? '正在读取 CPA Key 清单…' : callerKeysError || '名称与此浏览器、此 CPA 地址下的管理中心共用；留空可清除。');
    const rows = filtered.slice((callerKeysPage - 1) * 20, callerKeysPage * 20).map(([id, identity]) => {
      const row = element('li', 'caller-key-row'); row.dataset.renderKey = id;
      const info = element('div', 'caller-key-identity');
      info.append(element('strong', identity.name ? '' : 'muted', identity.name || '未命名'), element('code', 'muted', identity.maskedKey));
      const edit = element('button', 'button button-outline button-small caller-key-rename', '修改名称'); edit.type = 'button';
      edit.disabled = !connected || callerKeysLoading;
      edit.setAttribute('aria-label', '修改名称：' + (identity.name || identity.maskedKey));
      edit.onclick = function () { openCallerNameDialog(id, this); };
      const view = element('button', 'button button-outline button-small caller-key-requests', '查看请求'); view.type = 'button';
      view.disabled = !connected || callerKeysLoading || typeof recordsPanel?.showCaller !== 'function';
      view.setAttribute('aria-label', '查看请求：' + (identity.name || identity.maskedKey));
      view.onclick = () => { if (connected && callerKeys[id] && recordsPanel?.showCaller) { recordsPage = 'users'; navigate('history', true, id); } };
      const actions = element('div', 'caller-key-actions'); actions.append(view, edit);
      row.append(info, actions); return row;
    });
    updateChildren(root, rows.length ? rows : [element('li', 'empty-state', !connected ? '尚未连接' : callerKeysLoading ? '正在读取…' : callerKeysError ? '暂时无法显示 Key 清单，请重试。' : search ? '没有匹配的 API Key' : 'CPA 尚未配置 API Key')]);
  }
  function applyCallerNames() {
    const names = readCallerNames(context, base);
    callerNames = Object.create(null);
    for (const [id, identity] of Object.entries(callerKeys)) {
      identity.name = names[identity.fingerprint] || '';
      if (identity.name) callerNames[id] = identity.name;
    }
    recordsPanel?.setContext({displayCaller, callerKeyInfo});
    renderCallerKeys();
  }
  async function refreshCallerNames(force = false) {
    if (!connected || (!recordsPanel && activePage !== 'keys' && activePage !== 'scheduling')) return false;
    const signature = JSON.stringify([views.instance, readCallerNames(context, base)]);
    if (!force && signature === callerNamesSignature) return !callerKeysLoading;
    if (!force && callerNamesSignature && JSON.parse(callerNamesSignature)[0] === views.instance && Object.keys(callerKeys).length) {
      callerNamesSignature = signature;
      applyCallerNames();
      return true;
    }
    const sameInstance = callerNamesSignature && JSON.parse(callerNamesSignature)[0] === views.instance;
    callerNamesSignature = signature;
    const sequence = ++callerNamesRead, current = generation, instance = views.instance;
    if (!sameInstance) { callerNames = Object.create(null); callerKeys = Object.create(null); }
    callerKeysLoading = true; callerKeysError = '';
    recordsPanel?.setContext({displayCaller, callerKeyInfo});
    renderCallerKeys();
    try {
      const identities = await resolveCallerKeys(context, base, api);
      if (sequence !== callerNamesRead || current !== generation || instance !== views.instance || !connected) return false;
      callerKeys = identities;
      applyCallerNames();
      return true;
    } catch {
      if (sequence === callerNamesRead && current === generation) {
        callerNamesSignature = '';
        callerNames = Object.create(null); callerKeys = Object.create(null);
        recordsPanel?.setContext({displayCaller, callerKeyInfo});
        callerKeysError = '读取 CPA Key 清单失败，请点击“刷新清单”重试。';
      }
      return false;
    } finally {
      if (sequence === callerNamesRead && current === generation) { callerKeysLoading = false; renderCallerKeys(); }
    }
  }
  function closeCallerNameDialog() {
    const opener = callerNameOpener;
    callerNameEditing = null; callerNameOpener = null;
    if ($('caller-name-dialog').open) $('caller-name-dialog').close();
    $('caller-name-dialog').hidden = true;
    if (opener && document.documentElement.contains(opener)) opener.focus();
  }
  function openCallerNameDialog(id, opener) {
    const identity = callerKeys[id];
    if (!connected || !identity || callerNameSaving) return;
    callerNameEditing = {id, fingerprint: identity.fingerprint, expectedName: identity.name, instance: views.instance};
    callerNameOpener = opener || document.activeElement;
    setText('caller-name-key', identity.maskedKey); setText('caller-name-message', '');
    $('caller-name-value').value = identity.name;
    $('caller-name-value').disabled = false; $('caller-name-save').disabled = false;
    $('caller-name-dialog').hidden = false; $('caller-name-dialog').showModal();
    $('caller-name-value').focus();
  }
  async function saveCallerNameDialog() {
    if (!callerNameEditing || callerNameSaving || !connected) return;
    const editing = callerNameEditing, current = generation, value = $('caller-name-value').value;
    if (value.trim().length > 256 || /[\p{Cc}]/u.test(value)) { setText('caller-name-message', '名称最多 256 个字符，不含换行或控制字符。'); return; }
    callerNameSaving = editing; $('caller-name-value').disabled = true; $('caller-name-save').disabled = true;
    try {
      const loaded = await refreshCallerNames(true);
      if (current !== generation || editing !== callerNameEditing || !connected) return;
      const identity = callerKeys[editing.id];
      if (!loaded) throw new Error('caller_keys_unavailable');
      if (editing.instance !== views.instance || !identity || identity.fingerprint !== editing.fingerprint) throw new Error('caller_key_changed');
      saveCallerName(context, base, editing.fingerprint, value, editing.expectedName);
      await refreshCallerNames();
      closeCallerNameDialog();
      notice(value.trim() ? 'API Key 名称已保存，并与此浏览器的 CPA 管理中心同步。' : 'API Key 名称已清除，打码 Key 仍可查看。', 'success');
    } catch (error) {
      if (current === generation && editing === callerNameEditing) setText('caller-name-message', {
        caller_name_conflict: '名称已在其他页面修改，请取消后重新打开编辑。',
        caller_keys_unavailable: '暂时无法读取 CPA Key 清单，请稍后再保存。',
        caller_key_changed: 'CPA 实例或 Key 已变化，请取消后重新核实。',
        caller_name_storage_invalid: 'CPA 名称存储无法读取，未覆盖原有数据。',
        invalid_caller_name: '名称最多 256 个字符，不含换行或控制字符。'
      }[error.message] || '浏览器无法保存名称，请检查本地存储权限。');
    } finally {
      if (callerNameSaving === editing) callerNameSaving = false;
      if (current === generation) { $('caller-name-value').disabled = false; $('caller-name-save').disabled = false; }
    }
  }
  function displayText(value) {
    let text = String(value);
    if (displayPreference.mode === 'original') return text;
    if (displayIdentities.has(text)) return displayAccount(displayIdentities.get(text));
    if (displayMatcherDirty) {
      const entries = [...displayIdentities.keys()].sort((first, second) => second.length - first.length);
      displayMatcher = entries.length ? new RegExp('(?<![\\p{L}\\p{N}_])(?:' + entries.map(raw => raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')(?![\\p{L}\\p{N}_])', 'gu') : null;
      displayMatcherDirty = false;
    }
    if (displayMatcher) text = text.replace(displayMatcher, raw => displayAccount(displayIdentities.get(raw)));
    return text.replace(/[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, raw => maskedAccount(raw));
  }
  function rememberDisplayIdentity(raw, id) {
    if (raw !== id && displayIdentities.get(raw) === raw) return;
    if (displayIdentities.get(raw) === id) return;
    displayIdentities.set(raw, id); displayMatcherDirty = true;
  }
  function rememberDisplayIdentities(data, collection = '') {
    if (!data || typeof data !== 'object') return;
    if (Array.isArray(data)) { for (const item of data) rememberDisplayIdentities(item, collection); return; }
    if (typeof data.account_id === 'string' && data.account_id) rememberDisplayIdentity(data.account_id, data.account_id);
    if (typeof data.target === 'string' && data.target) rememberDisplayIdentity(data.target, data.target);
    if (['accounts', 'files'].includes(collection) && typeof data.id === 'string' && data.id) {
      rememberDisplayIdentity(data.id, data.id);
      if (collection === 'files') for (const name of ['name', 'email', 'label']) if (typeof data[name] === 'string' && data[name]) rememberDisplayIdentity(data[name], data.id);
    }
    for (const [name, value] of Object.entries(data)) if (value && typeof value === 'object') rememberDisplayIdentities(value, name);
  }
  function applyDisplayPrivacy(root) {
    if (!root) return;
    const tag = String(root.tagName || '').toLowerCase();
    if (['script', 'style'].includes(tag)) return;
    let source = displaySources.get(root);
    if (!source) { source = {}; displaySources.set(root, source); }
    const transform = (name, read, write) => {
      const current = read();
      if (typeof current !== 'string') return;
      if (!source[name] || current !== source[name].last) source[name] = {raw: current, last: current};
      const next = displayText(source[name].raw);
      if (next !== current) write(next);
      source[name].last = next;
    };
    for (const name of ['title', 'aria-label', 'label']) if (root.hasAttribute?.(name)) transform(name, () => root.getAttribute(name), value => root.setAttribute(name, value));
    if (root.title && !root.hasAttribute?.('title')) transform('titleProperty', () => root.title, value => { root.title = value; });
    if (['input', 'textarea'].includes(tag)) return;
    if (tag === 'option' && root.parentNode?.id === 'generation-account-options') transform('value', () => root.value, value => { root.value = value; });
    if (!root.childNodes?.length) transform('text', () => root.textContent, value => { root.textContent = value; });
    else for (const child of Array.from(root.childNodes)) applyDisplayPrivacy(child);
  }
  function persistDisplayPreference() {
    try { context.localStorage.setItem(displayPreferenceKey, JSON.stringify(displayPreference)); return true; }
    catch { notice('显示偏好仅在当前页面生效；浏览器拒绝本地保存。', 'info'); return false; }
  }
  function closeAliasDialog() {
    const opener = aliasOpener;
    aliasSelection = ''; aliasOpener = null;
    if ($('account-alias-dialog').open) $('account-alias-dialog').close();
    $('account-alias-dialog').hidden = true;
    if (opener && document.documentElement.contains(opener)) opener.focus();
  }
  function openAliasDialog(id, opener) {
    aliasSelection = id; aliasOpener = opener;
    setText('account-alias-account', id); setText('account-alias-message', '');
    $('account-alias-value').value = displayPreference.aliases[id] || '';
    $('account-alias-dialog').hidden = false; $('account-alias-dialog').showModal();
  }
  function saveAlias() {
    if (!aliasSelection) return;
    const alias = $('account-alias-value').value.trim();
    if (alias.length > 80 || /[\p{Cc}]/u.test(alias) || alias && ([...displayIdentities.keys()].some(id => alias.includes(id)) || alias.includes('@'))) {
      setText('account-alias-message', '请使用不含原始账号、文件名、邮箱或控制字符的简短别称。'); return;
    }
    if (alias) displayPreference.aliases[aliasSelection] = alias;
    else delete displayPreference.aliases[aliasSelection];
    persistDisplayPreference(); closeAliasDialog(); applyDisplayPrivacy(document.documentElement); renderAccounts(); renderPreferences();
  }
  function statusBusy() { return [...statusOperations.values()].some(state => ['reading', 'checking', 'saving', 'verifying'].includes(state.phase)); }
  async function toggleAccountStatus(id) {
    if (!connected || statusBusy()) return;
    const account = accountsData.find(item => item.id === id);
    if (!account || !independentAuthFile(account) || account.status === 'removed') return;
    const previous = statusOperations.get(id);
    if (previous?.phase === 'unknown') return explicitlyVerifyStatus(id);
    statusReadSequence++;
    const current = generation, state = {phase: 'reading', sent: false, disabled: previous?.disabled,
      target: !(previous?.disabled ?? (account.status === 'disabled')), message: '正在核实 CPA 账号状态…'};
    statusOperations.set(id, state); renderAccounts();
    try {
      const identity = resolveStatusAccount(await api('/auth-files', {}, true), id);
      if (current !== generation || statusOperations.get(id) !== state) return;
      state.before = identity; state.disabled = identity.disabled;
      if (identity.disabled === state.target) return await verifyStatusOperation(id, state, current);
      state.phase = 'ready';
      await updateAccountStatus(id, state);
    } catch (error) {
      if (current !== generation || statusOperations.get(id) !== state) return;
      state.phase = 'error'; state.message = message(error.code);
      feedback('account-status-state-message', state.message, 'error');
    } finally { if (current === generation) renderAccounts(); }
  }
  async function verifyStatusOperation(id, state, current) {
    const identity = resolveStatusAccount(await api('/auth-files', {}, true), id);
    if (current !== generation || statusOperations.get(id) !== state) return false;
    if (!state.before || !sameStatusIdentity(state.before, identity) || identity.disabled !== state.target) throw Object.assign(new Error('account_status_unknown'), {code: 'account_status_unknown'});
    state.phase = 'confirmed'; state.disabled = identity.disabled;
    state.message = '已通过 CPA 只读目录核实：当前' + (identity.disabled ? '已禁用；未发送模型，未知任务防重保持不变。' : '已启用；正常业务及已授权自动任务可能恢复额度消耗。') + '此结果不保证外部后续修改。';
    views.barrier(); feedback('account-status-state-message', state.message, 'success');
    if (overviewData?.capabilities?.inventory_sync === true) {
      try {
        await api('/sync', {method: 'POST'});
        if (current === generation) { views.barrier(); void refresh(); }
      } catch (error) {
        if (current === generation) {
          if (error.code === 'unauthorized') report(error);
          else notice('CPA 开关已核实，后台同步通知暂未成功；后台会自动检查最新状态。', 'warning');
        }
      }
    }
    return true;
  }
  async function updateAccountStatus(id, state) {
    if (!connected || statusBusy() || state?.phase !== 'ready') return;
    const current = generation; state.phase = 'checking'; state.message = '提交前重新核实文件身份与当前状态…'; renderAccounts();
    try {
      const identity = resolveStatusAccount(await api('/auth-files', {}, true), id);
      if (current !== generation || statusOperations.get(id) !== state) return;
      if (!sameStatusIdentity(state.before, identity) || state.before.disabled !== identity.disabled) throw Object.assign(new Error('account_status_changed'), {code: 'account_status_changed'});
      state.phase = 'saving'; state.sent = true; state.message = '正在提交一次 CPA 启停；不会重发，随后只读核实…'; views.barrier(); renderAccounts();
      try { await api('/auth-files/status', {method: 'PATCH', body: JSON.stringify({name: identity.name, auth_index: identity.index, disabled: state.target})}, true); }
      catch (error) { if (current !== generation) return; }
      if (current !== generation) return;
      state.phase = 'verifying'; state.message = '已提交一次修改，正在 GET 核实真实状态；尚未确认成功…'; renderAccounts();
      await verifyStatusOperation(id, state, current);
    } catch (error) {
      if (current !== generation || statusOperations.get(id) !== state) return;
      state.phase = state.sent ? 'unknown' : 'error';
      state.message = state.sent ? message('account_status_unknown') + '。身份不一致、状态未匹配或读取失败时不会再次提交。' : message(error.code);
      feedback('account-status-state-message', state.message, state.sent ? 'warning' : 'error');
    } finally { if (current === generation) { renderAccounts(); } }
  }
  async function explicitlyVerifyStatus(id) {
    const state = statusOperations.get(id);
    if (!connected || statusBusy() || !state || !['unknown', 'error'].includes(state.phase)) return;
    if (!state.sent) return toggleAccountStatus(id);
    const current = generation; state.phase = 'verifying'; state.message = '只读核实原文件，不重发 PATCH、不调用模型…'; renderAccounts();
    try { await verifyStatusOperation(id, state, current); }
    catch {
      if (current !== generation || statusOperations.get(id) !== state) return;
      state.phase = 'unknown'; state.message = message('account_status_unknown') + '。此次读取仍未确认原文件目标状态。';
      feedback('account-status-state-message', state.message, 'warning');
    } finally { if (current === generation) { renderAccounts(); } }
  }
  async function refreshConfirmedStatuses(background = false) {
    if (statusBusy()) return;
    const confirmed = [...statusOperations].filter(([, state]) => state.phase === 'confirmed');
    if (!confirmed.length) return;
    const current = generation, sequence = ++statusReadSequence;
    try {
      const filter = confirmed.length === 1 && confirmed[0][1].before?.index ? '?auth_index=' + encodeURIComponent(confirmed[0][1].before.index) : '';
      const data = await api('/auth-files' + filter, {}, true);
      if (current !== generation || sequence !== statusReadSequence) return;
      for (const [id, state] of confirmed) {
        if (statusOperations.get(id) !== state || state.phase !== 'confirmed') continue;
        try {
          const identity = resolveStatusAccount(data, id);
          if (!sameStatusIdentity(state.before, identity)) throw new Error('changed');
          state.disabled = identity.disabled; state.before = identity;
          state.message = '已重新只读核实 CPA 当前' + (identity.disabled ? '已禁用。' : '已启用，业务及自动任务可能消耗额度。');
        } catch {
          state.phase = 'error'; state.disabled = undefined; state.message = '当前无法核实原认证文件身份；旧的启停确认不再代表最新状态，请重新核实。';
        }
      }
      renderAccounts();
    } catch {
      if (current === generation && sequence === statusReadSequence && !background) notice('CPA 启停状态重新读取失败，保留上次只读确认；后台轮询将继续只读核实。', 'warning');
    }
  }
  function resolveDisplayAccount(value) {
    const raw = value.trim();
    if (displayIdentities.get(raw) === raw || displayPreference.mode === 'original') return raw;
    const matches = [...new Set(displayIdentities.values())].filter(id => displayAccount(id) === raw);
    return matches.length === 1 ? matches[0] : matches.length ? '' : raw;
  }
  function updateChildren(parent, children, prepared = false) {
    if (!prepared) for (const child of children) applyDisplayPrivacy(child);
    const previous = Array.from(parent.childNodes);
    const keyed = new Map(previous.filter(node => node.dataset?.renderKey).map(node => [node.dataset.renderKey, node]));
    const used = new Set();
    const compatible = (before, after) => before && before.nodeType === after.nodeType && before.tagName === after.tagName;
    const desired = children.map((next, index) => {
      const key = next.dataset?.renderKey;
      const current = key ? keyed.get(key) : previous[index];
      if (!compatible(current, next) || used.has(current) || !key && current.dataset?.renderKey) return next;
      used.add(current);
      if (displaySources.has(next)) displaySources.set(current, displaySources.get(next));
      if (current.nodeType === 3) {
        if (current.textContent !== next.textContent) current.textContent = next.textContent;
        return current;
      }
      for (const name of current.getAttributeNames()) if (!next.hasAttribute(name) && !(name === 'open' && current.tagName === 'DETAILS')) current.removeAttribute(name);
      for (const name of next.getAttributeNames()) if (current.getAttribute(name) !== next.getAttribute(name)) current.setAttribute(name, next.getAttribute(name));
      for (const name of ['className', 'title', 'disabled', 'checked', 'value', 'max', 'type', 'colSpan']) {
        if (name === 'className' && typeof next.className !== 'string') continue;
        if (name in next && current[name] !== next[name]) current[name] = next[name];
      }
      for (const name of Object.keys(current.dataset)) if (!Object.hasOwn(next.dataset, name)) delete current.dataset[name];
      for (const [name, value] of Object.entries(next.dataset)) if (current.dataset[name] !== value) current.dataset[name] = value;
      current.onclick = next.onclick; current.onchange = next.onchange; current.oninput = next.oninput;
      if (next.childNodes.length) updateChildren(current, Array.from(next.childNodes), true);
      else if (current.textContent !== next.textContent) current.textContent = next.textContent;
      return current;
    });
    for (const node of Array.from(parent.childNodes)) if (!desired.includes(node)) parent.removeChild(node);
    for (let index = 0; index < desired.length; index++) {
      if (parent.childNodes[index] !== desired[index]) parent.insertBefore(desired[index], parent.childNodes[index] || null);
    }
    if (!prepared) applyDisplayPrivacy(parent);
  }
  function element(tag, className, text) {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (text !== undefined) item.textContent = text;
    return item;
  }
  function icon(name) {
    const graphic = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    graphic.setAttribute('class', 'icon'); graphic.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#icon-' + name); graphic.append(use);
    return graphic;
  }
  function taskErrorDetails(code, job, account = '', kind = 'query') {
    const diagnostic = taskDiagnostic(code), details = element('details', 'task-error-details');
    details.dataset.renderKey = 'error:' + account + ':' + diagnostic.code;
    details.append(element('summary', '', '错误详情 · ' + diagnostic.title));
    const metadata = element('dl', 'task-error-metadata');
    const phases = kind === 'wake' ? wakePhases : kind === 'generation' ? {queued: '等待生成', running: '正在生成', completed: '生成完成', failed: '生成失败', unknown: '结果未知'} : phaseNames;
    for (const [label, value] of [['任务 ID', job.job_id || job.id || '未知'], ['账号', account || job.account_id || job.target || '批量任务'], ['任务阶段', phases[job.phase] || '未知'], ['错误代码', diagnostic.code], ['失败环节', diagnostic.stage], ['记录时间', job.updated_at || job.created_at || '未提供']]) {
      metadata.append(element('dt', '', label), element('dd', '', value));
    }
    details.append(metadata, element('p', 'task-error-advice', diagnostic.advice), element('p', 'muted', '仅展示脱敏分类与排查建议，不包含凭据、代理密钥、请求提示词或上游原始响应。'));
    return details;
  }
  function wakeResponseDetails(response) {
    const details = element('details', 'task-error-details'); details.dataset.renderKey = 'wake-response';
    details.append(element('summary', '', '响应与执行记录'));
    const metadata = element('dl', 'task-error-metadata');
    const stages = {preflight: '发送前核实', open: '打开模型流', read: '读取模型响应', completed: '模型响应完成', close: '关闭模型流', interrupted: '执行中断'};
    for (const [label, value] of [['记录时间', response.recorded_at || '未提供'], ['执行阶段', stages[response.stage] || '未知'], ['HTTP 状态', response.http_status || '未获得'], ['响应事件', response.event || '未获得'], ['响应状态', response.status || '未获得'], ['上游代码', response.upstream_error_code || '无'], ['上游类型', response.upstream_error_type || '无'], ['执行错误', response.error_code || '无'], ['响应字节', response.bytes ?? 0], ['模型完成', response.completed ? '是（窗口仍需额度核实）' : '否或未确认'], ['关闭异常', response.close_failed ? '是，保留未知结果保护' : '未报告']]) metadata.append(element('dt', '', label), element('dd', '', value));
    details.append(metadata);
    if (response.error_message) details.append(element('strong', '', '错误信息（脱敏）'), element('pre', 'wake-response-text', response.error_message));
    if (response.response_text) details.append(element('strong', '', '响应摘要（脱敏）'), element('pre', 'wake-response-text', response.response_text));
    details.append(element('p', 'muted', response.truncated ? '摘要已截断；未保存原始响应、请求头或凭据。' : '仅保存有限脱敏摘要，不保存原始响应、请求头或凭据。'));
    return details;
  }
  function report(error) {
    feedback('error', message(error.code || error.message) + '。已显示的数据可能已过期。', 'error');
  }
  function feedback(id, text, tone = 'info') { if (id === 'error') errorSequence++; toasts.show(id, text, tone); applyDisplayPrivacy($(id)); }
  function rememberFeedback(id, text) { toasts.dismiss(id, true); setText(id, text); $(id).hidden = true; }
  function notice(text, tone = 'success') { feedback('notice', text, tone); }
  function clearError() { toasts.dismiss('error', true); $('error').hidden = true; $('error').textContent = ''; }
  function ruleMessage(text, tone = 'info') { feedback('rules-message', text, tone); }
  function settingsSupported() { return overviewData?.capabilities?.query_settings === true; }
  function readDraft() {
    return Object.fromEntries(Object.entries(settingsFields).map(([name, id]) => [name, ['automatic', 'fiveHour', 'weekly'].includes(name) ? $(id).checked === true : $(id).value]));
  }
  function draftDirty() { return !!settingsBase && JSON.stringify(readDraft()) !== JSON.stringify(configDraft(settingsBase.config)); }
  function fillDraft(data) {
    const draft = configDraft(data.config);
    for (const [name, id] of Object.entries(settingsFields)) {
      if (typeof draft[name] === 'boolean') $(id).checked = draft[name]; else if ($(id).value !== draft[name]) $(id).value = draft[name];
    }
    settingsBase = data;
  }
  function applySettings(data, discard = false) {
    const config = data?.config;
    if (!Number.isSafeInteger(data?.revision) || data.revision < 0 || typeof data.instance_id !== 'string' || !config || typeof config.timezone !== 'string' ||
      !config.timezone.trim() || config.timezone.length > 128 || /[\x00-\x1f\x7f]/.test(config.timezone) ||
      !['automatic', 'on_five_hour_expiry', 'on_weekly_expiry'].every(name => typeof config[name] === 'boolean') ||
      ![config.interval_seconds, config.random_delay?.min_seconds, config.random_delay?.max_seconds].every(Number.isSafeInteger) ||
      !Array.isArray(config.excluded_hours) || config.excluded_hours.some(span => typeof span !== 'string') ||
      Object.keys(validateQueryDraft(configDraft(config)).errors).some(name => name !== 'timezone')) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
    if (savedSettings?.instance_id === data.instance_id && savedSettings.revision > data.revision) return false;
    const dirty = draftDirty();
    savedSettings = data;
    if (discard || !dirty) { fillDraft(data); settingsConflict = false; }
    else if (settingsBase.instance_id !== data.instance_id || settingsBase.revision !== data.revision) settingsConflict = true;
    renderSettings(); return true;
  }
  function renderSettings() {
    const supported = settingsSupported(), dirty = draftDirty(), draft = readDraft();
    const errors = settingsBase ? validateQueryDraft(draft).errors : {};
    if ($('settings-interval-minutes') && document.activeElement !== $('settings-interval-minutes')) {
      const value = Number(draft.interval); $('settings-interval-minutes').value = draft.interval !== '' && Number.isFinite(value) ? String(value / 60) : '';
    }
    $('settings-fields').disabled = !connected || !supported || !settingsBase || settingsSaving || settingsLoading;
    $('settings-save').disabled = !connected || !supported || !dirty || !!Object.keys(errors).length || settingsConflict || settingsNeedsVerification || settingsSaving || settingsLoading;
    $('settings-reload').disabled = !connected || !supported || settingsSaving || settingsLoading;
    for (const [name, id] of Object.entries(settingsFields)) setAttribute($(id), 'aria-invalid', !!errors[name]);
    if ($('settings-interval-minutes')) setAttribute($('settings-interval-minutes'), 'aria-invalid', !!errors.interval);
    setText('settings-validation', Object.values(errors).join('；')); $('settings-validation').hidden = !Object.keys(errors).length;
    $('settings-conflict').hidden = !settingsConflict;
    setText('settings-status', !connected ? '等待连接' : !supported ? '尚未接入' : settingsLoading ? '读取中' : settingsSaving ? '保存中' : settingsConflict ? '设置冲突' : dirty ? '未保存草稿' : savedSettings ? '版本 ' + savedSettings.revision : '尚未读取');
    const diff = $('settings-diff'), rows = [];
    if (settingsBase) {
      const original = configDraft(settingsBase.config), labels = {automatic: '定期自动查询', fiveHour: '5 小时到期查询', weekly: '周限额到期查询', interval: '查询间隔（秒）', timezone: '时区', delayMin: '最小延迟（秒）', delayMax: '最大延迟（秒）', excluded: '排除时段'};
      const display = value => typeof value === 'boolean' ? value ? '开启' : '关闭' : value || '无';
      for (const name of Object.keys(settingsFields)) {
        if (draft[name] === original[name]) continue;
        const row = element('div', 'settings-diff-row');
        row.dataset.renderKey = name;
        row.append(element('strong', '', labels[name]), element('span', '', display(original[name]) + ' → ' + display(draft[name]))); rows.push(row);
      }
      if (!dirty) rows.push(element('p', '', '暂无修改。只有点击“保存并应用”才会写入后台。'));
    } else rows.push(element('p', '', connected && !supported ? '当前后台未提供查询设置能力，不能保存规则。' : '连接后读取已保存设置'));
    updateChildren(diff, rows);
    for (const [id, name] of [['five-hour-query', 'on_five_hour_expiry'], ['weekly-query', 'on_weekly_expiry']]) {
      $(id).checked = savingRule?.field === name ? savingRule.checked : savedSettings?.config?.[name] === true;
      $(id).disabled = !connected || !supported || !savedSettings || settingsNeedsVerification || settingsSaving || settingsLoading;
      setAttribute($(id), 'aria-busy', savingRule?.field === name);
    }
    renderWakeSettings();
    $('rules-reload').hidden = !connected || !supported || !settingsNeedsVerification && !!savedSettings;
    $('rules-reload').disabled = !connected || settingsSaving || settingsLoading;
    setText('rules-status', !connected || !supported ? '尚未接入' : settingsSaving ? '保存中…' : settingsLoading ? '读取中…' : settingsNeedsVerification ? '需要核实' : '即改即存');
    setText('settings-save', settingsSaving ? '保存中…' : '保存并应用');
  }
  async function reloadSettings(discard = false) {
    if (!connected || !settingsSupported() || settingsLoading || settingsSaving) return false;
    const current = generation, sequence = views.begin('settings'), verifying = settingsNeedsVerification; settingsLoading = true; renderSettings();
    try {
      const data = await api('/settings');
      if (current !== generation || !views.accept('settings', sequence, data)) return false;
      if (!applySettings(data, discard)) return false;
      settingsNeedsVerification = false;
      if (verifying) ruleMessage('已重新读取后台设置，请核对开关状态。未重复提交任何更改。', 'success');
      const text = discard ? '已重新加载后台设置并丢弃草稿，尚未写入任何更改。' : '已读取后台设置；修改后请预览差异并保存。';
      if (discard && !verifying) feedback('settings-message', text, 'success'); else rememberFeedback('settings-message', text);
      return true;
    } catch (error) { if (current === generation) { rememberFeedback('settings-message', message(error.code)); ruleMessage('读取设置失败：' + message(error.code), 'error'); } return false; }
    finally { if (current === generation) { settingsLoading = false; renderSettings(); } }
  }
  async function saveSettings() {
    if (!connected || !settingsSupported() || settingsSaving || settingsLoading || settingsConflict || settingsNeedsVerification || !draftDirty()) return;
    if (settingsBase.instance_id !== views.instance) { settingsConflict = true; renderSettings(); return; }
    const validated = validateQueryDraft(readDraft());
    if (Object.keys(validated.errors).length) { renderSettings(); return; }
    const current = generation, sequence = views.begin('settings');
    settingsSaving = true; renderSettings(); feedback('settings-message', '正在保存设置…');
    try {
      const data = await api('/settings', {method: 'POST', body: JSON.stringify({revision: settingsBase.revision, config: validated.config})});
      if (current !== generation) return;
      if (!views.accept('settings', sequence, data)) throw Object.assign(new Error('settings_unconfirmed'), {code: 'settings_unconfirmed'});
      if (!applySettings(data, true)) throw Object.assign(new Error('settings_conflict'), {code: 'settings_conflict'});
      views.barrier(); feedback('settings-message', '已保存并应用。后台将按此规则持续执行额度查询，不发送模型请求。', 'success');
    } catch (error) {
      if (current !== generation) return;
      if (['settings_conflict', 'settings_unconfirmed', 'network', 'timeout', 'invalid_response'].includes(error.code)) {
        settingsConflict = true; settingsNeedsVerification = true;
        rememberFeedback('rules-message', '查询设置保存失败或结果未确认，请先重新读取后台设置。');
      }
      feedback('settings-message', message(['network', 'timeout', 'invalid_response'].includes(error.code) ? 'settings_unconfirmed' : error.code), 'error');
    } finally { if (current === generation) { settingsSaving = false; renderSettings(); } }
  }
  async function toggleRule(name, checked) {
    const field = {fiveHour: 'on_five_hour_expiry', weekly: 'on_weekly_expiry'}[name];
    if (!field || !connected || !settingsSupported() || !savedSettings || settingsSaving || settingsLoading || settingsNeedsVerification) { renderSettings(); return; }
    const basis = savedSettings;
    if (basis.instance_id !== views.instance) { settingsNeedsVerification = true; ruleMessage('后台已重启，请重新读取设置后再调整开关。'); renderSettings(); return; }
    if (basis.config[field] === checked) { renderSettings(); return; }
    const current = generation, sequence = views.begin('settings'), draft = readDraft();
    const rebase = !settingsConflict && settingsBase?.instance_id === basis.instance_id && settingsBase.revision === basis.revision;
    const original = settingsBase ? configDraft(settingsBase.config) : null;
    const config = {...basis.config, [field]: checked}, label = name === 'fiveHour' ? '5 小时到期查询' : '周限额到期查询';
    settingsSaving = true; savingRule = {field, checked}; renderSettings(); ruleMessage('正在保存' + label + '…');
    try {
      const data = await api('/settings', {method: 'POST', body: JSON.stringify({revision: basis.revision, config})});
      if (current !== generation) return;
      if (data.instance_id !== basis.instance_id || data.config?.[field] !== checked || data.revision <= basis.revision || !views.accept('settings', sequence, data)) throw Object.assign(new Error('settings_unconfirmed'), {code: 'settings_unconfirmed'});
      if (!applySettings(data, rebase)) throw Object.assign(new Error('settings_conflict'), {code: 'settings_conflict'});
      if (rebase) {
        for (const [name, id] of Object.entries(settingsFields)) {
          if (draft[name] === original[name]) continue;
          if (typeof draft[name] === 'boolean') $(id).checked = draft[name]; else $(id).value = draft[name];
        }
      }
      views.barrier(); ruleMessage(label + '已' + (checked ? '开启' : '关闭') + '并保存。', 'success');
      rememberFeedback('settings-message', draftDirty() ? '总览开关已保存；编辑器中的其他修改仍为草稿，尚未应用。' : '总览开关已保存并应用。');
    } catch (error) {
      if (current !== generation) return;
      const uncertain = ['settings_conflict', 'settings_unconfirmed', 'network', 'timeout', 'invalid_response'].includes(error.code);
      if (uncertain) settingsNeedsVerification = true;
      ruleMessage(error.code === 'settings_conflict' ? '后台设置已变化，本次开关未保存。请重新读取后再调整。' : uncertain ? '保存结果尚未确认，已恢复最后已知状态。请重新读取核实，不要重复提交。' : '开关未保存：' + message(error.code), 'error');
    } finally { if (current === generation) { settingsSaving = false; savingRule = null; renderSettings(); } }
  }
  function wakeSettingsSupported() { return overviewData?.capabilities?.wake_settings === true; }
  function wakeExecutionSupported() { return overviewData?.capabilities?.model_execution === true; }
  function automaticWakeSupported() { return wakeSettingsSupported() && wakeExecutionSupported() && overviewData?.capabilities?.automatic_wake === true; }
  function readWakeDraft() { return Object.fromEntries(Object.entries(wakeFields).map(([name, id]) => [name, ['enabled', 'fiveHour', 'weekly', 'daily'].includes(name) ? $(id).checked : $(id).value])); }
  function wakeDirty() {
    if (!wakeBase) return false;
    const original = wakeConfigDraft(wakeBase.config), draft = readWakeDraft();
    return Object.keys(wakeFields).some(name => original[name] !== draft[name]);
  }
  function fillWakeDraft(data) {
    const draft = wakeConfigDraft(data.config);
    for (const [name, id] of Object.entries(wakeFields)) {
      if (typeof draft[name] === 'boolean') $(id).checked = draft[name]; else if ($(id).value !== draft[name]) $(id).value = draft[name];
    }
    wakeBase = data;
  }
  function applyWakeSettings(data, discard = false) {
    const config = data?.config;
    if (!Number.isSafeInteger(data?.revision) || data.revision < 0 || !config || typeof config.timezone !== 'string' || typeof config.daily_window !== 'string' ||
      !Array.isArray(config.allowed_hours) || config.allowed_hours.some(span => typeof span !== 'string') || !config.random_delay ||
      ['enabled', 'on_five_hour_reset', 'on_weekly_reset', 'daily_enabled'].some(name => typeof config[name] !== 'boolean') ||
      ['accounts_per_user', 'max_accounts', 'daily_target'].some(name => typeof config[name] !== 'number') ||
      ['min_seconds', 'max_seconds'].some(name => typeof config.random_delay[name] !== 'number') || Object.keys(validateWakeDraft(wakeConfigDraft(config)).errors).length) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
    if (savedWakeSettings?.instance_id === data.instance_id && savedWakeSettings.revision > data.revision) return false;
    const dirty = wakeDirty();
    if (savedWakeSettings?.instance_id !== data.instance_id || savedWakeSettings.revision !== data.revision) { $('wake-overview-consent').checked = false; $('wake-settings-consent').checked = false; }
    savedWakeSettings = data;
    if (discard || !dirty) { fillWakeDraft(data); wakeConflict = false; if (discard) $('wake-settings-consent').checked = false; }
    else if (wakeBase.instance_id !== data.instance_id || wakeBase.revision !== data.revision) wakeConflict = true;
    renderWakeSettings(); return true;
  }
  function wakeOverviewMessage(text, tone = 'info') { feedback('wake-overview-message', text, tone); }
  function renderWakeSettings() {
    const supported = wakeSettingsSupported(), dirty = wakeDirty(), draft = readWakeDraft(), errors = wakeBase ? validateWakeDraft(draft).errors : {};
    const locked = !connected || !supported || !wakeBase || wakeLoading || wakeSaving;
    $('wake-settings-fields').disabled = locked;
    $('wake-enabled').disabled = locked || !automaticWakeSupported();
    $('wake-settings-consent').disabled = locked || !automaticWakeSupported();
    $('wake-settings-save').disabled = locked || !dirty || !!Object.keys(errors).length || wakeConflict || wakeNeedsVerification || draft.enabled && (!automaticWakeSupported() || !wakeConsentAcknowledged && !$('wake-settings-consent').checked);
    $('wake-settings-reload').disabled = !connected || !supported || wakeLoading || wakeSaving;
    setText('wake-settings-status', !connected ? '等待连接' : !supported ? '尚未接入' : wakeSaving ? '保存中' : wakeLoading ? '读取中' : wakeNeedsVerification ? '需要核实' : wakeConflict ? '设置冲突' : dirty ? '未保存草稿' : savedWakeSettings ? '版本 ' + savedWakeSettings.revision : '尚未读取');
    setText('wake-settings-validation', Object.values(errors).join('；')); $('wake-settings-validation').hidden = !Object.keys(errors).length;
    $('wake-settings-conflict').hidden = !wakeConflict && !wakeNeedsVerification;
    for (const [name, id] of Object.entries(wakeFields)) setAttribute($(id), 'aria-invalid', !!errors[name]);
    const diff = $('wake-settings-diff'), rows = [];
    if (wakeBase) {
      const original = wakeConfigDraft(wakeBase.config), labels = {enabled: '自动唤醒', fiveHour: '五小时重置', weekly: '周重置', timezone: '时区', delayMin: '最小启动延迟', delayMax: '最大启动延迟', allowed: '普通允许时段', perUser: '每用户账号数', maximum: '账号上限', daily: '每日准备', dailyWindow: '每日准备窗口', dailyTarget: '每日目标容量'};
      const display = value => typeof value === 'boolean' ? value ? '开启' : '关闭' : value || '全天';
      for (const name of Object.keys(wakeFields)) if (original[name] !== draft[name]) {
        const row = element('div', 'settings-diff-row'); row.dataset.renderKey = name; row.append(element('strong', '', labels[name]), element('span', '', display(original[name]) + ' → ' + display(draft[name]))); rows.push(row);
      }
      if (!dirty) rows.push(element('p', '', '暂无修改。只有明确保存才会更新后台规则。'));
    } else rows.push(element('p', '', supported ? '连接后读取真实后台规则。' : '当前后台未提供唤醒规则，不会发送模型请求。'));
    updateChildren(diff, rows);
    const current = savedWakeSettings?.instance_id === views.instance;
    $('auto-wake').checked = wakeSavingEnabled === null ? current && savedWakeSettings.config.enabled === true : wakeSavingEnabled;
    $('auto-wake').disabled = !connected || !automaticWakeSupported() || !current || wakeLoading || wakeSaving || wakeNeedsVerification;
    setAttribute($('auto-wake'), 'aria-busy', wakeSavingEnabled !== null);
    $('wake-overview-consent-row').hidden = !automaticWakeSupported() || wakeConsentAcknowledged || !wakeConsentRequested;
    $('wake-settings-consent-row').hidden = !automaticWakeSupported() || wakeConsentAcknowledged || !draft.enabled;
    $('wake-overview-consent').disabled = !connected || !automaticWakeSupported() || !current || wakeLoading || wakeSaving || wakeNeedsVerification;
    $('wake-overview-reload').hidden = !connected || !supported || !wakeNeedsVerification && !!current;
    $('wake-overview-reload').disabled = !connected || !supported || wakeLoading || wakeSaving;
    if (wakeSaving) setText('wake-settings-save', '保存中…'); else setText('wake-settings-save', '保存唤醒规则');
    renderManualWake();
  }
  async function reloadWakeSettings(discard = false, explicit = false) {
    if (!connected || !wakeSettingsSupported() || wakeLoading || wakePolling || wakeSaving || wakeNeedsVerification && !explicit) return false;
    const current = generation, sequence = views.begin('wake-settings');
    wakeLoading = discard || explicit || !wakeBase; wakePolling = !wakeLoading;
    renderWakeSettings();
    try {
      const data = await api('/wake-settings');
      if (current !== generation || !views.accept('wake-settings', sequence, data) || !applyWakeSettings(data, discard)) return false;
      if (explicit) {
        wakeNeedsVerification = false;
        if (discard) { toasts.dismiss('wake-overview-message', true); feedback('wake-settings-message', '已重新读取并丢弃唤醒草稿，没有重发模型请求。', 'success'); }
        else wakeOverviewMessage('已读取真实后台唤醒设置；未重发保存或模型请求。', 'success');
      }
      return true;
    } catch (error) {
      if (current === generation) { rememberFeedback('wake-settings-message', '读取唤醒设置失败：' + message(error.code)); wakeOverviewMessage('读取唤醒设置失败：' + message(error.code), 'error'); }
      return false;
    } finally { if (current === generation) { wakeLoading = false; wakePolling = false; renderWakeSettings(); } }
  }
  function wakeSettingsVisible() { return activePage === 'wake' || activePage === 'overview'; }
  function wakeHistoryNeeded() {
    // Account actions use recent jobs to guard active and unknown outcomes.
    // Continue reconciling a known active job after navigating away.
    return ['wake', 'accounts', 'overview'].includes(activePage) || wakeJobs.some(job => wakeActive({task: job}));
  }
  async function saveWakeSettings(direct = false, checked = false) {
    if (!connected || !wakeSettingsSupported() || wakeLoading || wakeSaving || wakeNeedsVerification) { renderWakeSettings(); return; }
    const basis = direct ? savedWakeSettings : wakeBase;
    if (!basis || !direct && (wakeConflict || !wakeDirty())) { renderWakeSettings(); return; }
    const validated = validateWakeDraft(direct ? wakeConfigDraft({...basis.config, enabled: checked}) : readWakeDraft());
    if (Object.keys(validated.errors).length) {
      if (direct) wakeOverviewMessage(Object.values(validated.errors).join('；') + '。请先编辑唤醒规则并明确保存。', 'error');
      renderWakeSettings(); return;
    }
    if (validated.config.enabled && (!automaticWakeSupported() || !wakeConsentAcknowledged && !$(direct ? 'wake-overview-consent' : 'wake-settings-consent').checked)) {
      wakeConsentRequested = direct;
      if (direct) wakeOverviewMessage('开启自动唤醒前，请先明确确认后台持续消耗模型额度。', 'warning');
      else feedback('wake-settings-message', '请明确确认开启后后台可能持续消耗模型额度，再保存。', 'warning');
      renderWakeSettings(); return;
    }
    if (validated.config.enabled && !wakeConsentAcknowledged) acknowledgeWakeConsent();
    wakeConsentRequested = false;
    if (basis.instance_id !== views.instance) { wakeNeedsVerification = true; wakeOverviewMessage('后台实例已变化，请重新读取唤醒设置后再保存。', 'warning'); renderWakeSettings(); return; }
    if (direct && basis.config.enabled === checked) { renderWakeSettings(); return; }
    const current = generation, sequence = views.begin('wake-settings'), draft = readWakeDraft(), original = wakeBase ? wakeConfigDraft(wakeBase.config) : null;
    const rebase = direct && !wakeConflict && wakeBase?.instance_id === basis.instance_id && wakeBase.revision === basis.revision;
    wakeSaving = true; wakeSavingEnabled = direct ? checked : null; renderWakeSettings();
    const saving = direct ? '正在保存自动唤醒开关…' : '正在保存后台唤醒规则…';
    if (direct) wakeOverviewMessage(saving); else feedback('wake-settings-message', saving);
    try {
      const data = await api('/wake-settings', {method: 'POST', body: JSON.stringify({revision: basis.revision, config: validated.config})});
      if (current !== generation) return;
      if (data.instance_id !== basis.instance_id || views.instance !== basis.instance_id || !Number.isSafeInteger(data.revision) || data.revision < basis.revision || !data.config || !data.config.random_delay || !Array.isArray(data.config.allowed_hours) ||
        !views.accept('wake-settings', sequence, data) || JSON.stringify(wakeConfigDraft(data.config)) !== JSON.stringify(wakeConfigDraft(validated.config))) throw Object.assign(new Error('settings_unconfirmed'), {code: 'settings_unconfirmed'});
      if (!applyWakeSettings(data, !direct || rebase)) throw Object.assign(new Error('wake_settings_conflict'), {code: 'wake_settings_conflict'});
      if (rebase) for (const [name, id] of Object.entries(wakeFields)) if (draft[name] !== original[name]) {
        if (typeof draft[name] === 'boolean') $(id).checked = draft[name]; else $(id).value = draft[name];
      }
      views.barrier(); $('wake-settings-consent').checked = false; $('wake-overview-consent').checked = false;
      const text = wakeDirty() ? '总览开关已保存；编辑器中的其他修改仍是未保存草稿。' : '唤醒规则已保存；后台按已保存模型、提示词和规则执行。';
      if (direct) { rememberFeedback('wake-settings-message', text); wakeOverviewMessage('自动唤醒已' + (checked ? '开启' : '关闭') + '并保存；其他页面草稿未提交。', 'success'); }
      else feedback('wake-settings-message', text, 'success');
    } catch (error) {
      if (current !== generation) return;
      if (['wake_settings_conflict', 'settings_unconfirmed', 'network', 'timeout', 'invalid_response'].includes(error.code) || error.status >= 500) { wakeNeedsVerification = true; wakeConflict = true; }
      const text = wakeNeedsVerification ? '唤醒设置已冲突或保存结果尚未确认。保留草稿与最后已知开关，请显式重新读取核实，不会自动重试。' : '唤醒设置未保存：' + message(error.code);
      if (direct) { rememberFeedback('wake-settings-message', text); wakeOverviewMessage(text, 'error'); }
      else feedback('wake-settings-message', text, 'error');
    } finally { if (current === generation) { wakeSaving = false; wakeSavingEnabled = null; renderWakeSettings(); } }
  }
  function newWakeState(account) { return {account, intent: null, task: null, submitting: false, reading: false, unconfirmed: false, unknown: false, loading: false}; }
  function wakeState(account) {
    if (!wakeStates.has(account)) {
      const state = newWakeState(account), known = wakeJobs.find(job => job.account_id === account && !['completed', 'skipped', 'failed', 'cancelled'].includes(job.phase));
      if (known) { state.task = known; state.unknown = known.phase === 'unknown'; }
      wakeStates.set(account, state);
    }
    return wakeStates.get(account);
  }
  function wakeActive(state = manualWake) { return state.task && !['completed', 'skipped', 'failed', 'unknown', 'cancelled'].includes(state.task.phase); }
  function wakeAccountBlocked(account) {
    const state = wakeStates.get(account);
    return !!(state && (state.loading || state.submitting || state.unconfirmed || state.unknown || wakeActive(state))) || wakeJobs.some(job => job.account_id === account && job.job_id !== state?.task?.job_id && !['completed', 'skipped', 'failed', 'cancelled'].includes(job.phase));
  }
  function wakeHoldText(reason) {
    if (Object.hasOwn(codes, reason) && /^wake_(account_|host_|inventory_|binding_)/.test(reason)) return message(reason);
    return {quota_pending: '等待额度查询', quota_unknown: '额度证据未知，暂不发送', quota_blocked: '额度受限', active_window: '已有活动窗口，防止重复唤醒', weekly_reset_conflict: '周重置状态冲突', activity_unknown: '业务活动证据未知', account_busy: '账号有其他执行任务', capacity_satisfied: '目标容量已满足', outside_allowed_hours: '尚未进入允许时段', model_busy: '模型执行资源繁忙', model_missing: '尚未保存可用唤醒模型', verification_pending: '等待结果核实'}[reason] || (reason ? '后台暂缓执行，请查看诊断' : '');
  }
  function renderWakeHistory() {
    const merged = new Map(wakeJobs.map(job => [job.job_id, job])); for (const state of wakeStates.values()) if (state.task) merged.set(state.task.job_id, state.task);
    const jobs = [...merged.values()].sort((first, second) => (timestamp(second.created_at) || 0) - (timestamp(first.created_at) || 0));
    const items = jobs.slice(0, 20).map(job => {
      const item = element('article', 'task-item'), heading = element('div', 'task-heading');
      item.dataset.renderKey = 'wake:' + job.job_id;
      heading.append(element('strong', '', job.account_id || '指定账号'), badge(wakePhases[job.phase] || '状态未知', ['failed', 'unknown'].includes(job.phase) ? 'attention' : 'available'));
      item.append(heading, element('p', 'task-description', wakeReasons[job.reason] || '后台唤醒任务'));
      if (job.scheduled_at) item.append(element('small', 'task-description', '后台计划：' + (Number.isFinite(timestamp(job.scheduled_at)) ? new Date(job.scheduled_at).toLocaleString('zh-CN', {hour12: false}) : '待核实')));
      if (job.phase === 'skipped') item.append(element('p', 'task-description', '正常跳过：' + skippedReason(job)));
      else if (job.hold_reason) item.append(element('p', 'task-description', wakeHoldText(job.hold_reason)));
      if (['failed', 'unknown'].includes(job.phase)) item.append(taskErrorDetails(job.error_code || (job.phase === 'unknown' ? 'wake_outcome_unknown' : 'wake_request_rejected'), job, '', 'wake'));
      if (job.response && job.phase !== 'skipped') item.append(wakeResponseDetails(job.response));
      else if (['failed', 'unknown'].includes(job.phase)) item.append(element('p', 'muted', '未保存模型响应记录：可能是旧任务或尚未进入模型发送阶段，已有错误分类仍可查看。'));
      if (job.phase === 'unknown') item.append(element('p', 'error-text', '可能已消耗额度；禁止重发，仅可读取原任务。'));
      const time = element('small', 'task-time', age(job.updated_at || job.created_at)); time.dataset.observedAt = job.updated_at || job.created_at || ''; item.append(time);
      const button = element('button', 'text-button', '读取任务结果'); button.dataset.renderKey = 'read'; button.type = 'button'; button.disabled = !connected || !wakeExecutionSupported(); button.onclick = () => readWakeJob(job.job_id); item.append(button); return item;
    });
    updateChildren($('wake-history'), items.length ? items : [element('p', 'muted', wakeExecutionSupported() ? '暂无唤醒任务；读取页面不会创建任务。' : '当前后台尚未接入模型唤醒。')]);
  }
  function renderManualWake() {
    const supported = wakeExecutionSupported(), locked = !connected || !supported || manualWake.submitting || wakeActive() || manualWake.unconfirmed || manualWake.unknown;
    $('wake-manual-fields').disabled = !connected || !supported || manualWake.submitting;
    $('wake-manual-submit').disabled = locked || manualWake.reading || !$('wake-manual-consent').checked;
    $('wake-manual-verify').hidden = !manualWake.unconfirmed && !manualWake.unknown;
    $('wake-manual-verify').disabled = !connected || !supported || manualWake.submitting || manualWake.reading || manualWake.unknown && !manualWake.task?.job_id;
    $('wake-history-refresh').disabled = !connected || !supported || wakeJobsLoading;
    setText('wake-manual-status', !connected ? '等待连接' : !supported ? '尚未接入' : manualWake.submitting ? '提交中' : manualWake.unconfirmed ? '需要核实' : manualWake.unknown ? '结果未知' : wakePhases[manualWake.task?.phase] || '按需唤醒');
    if (!supported) setText('wake-manual-message', '当前后台未提供真实模型唤醒能力，不会提交模型请求。');
    renderWakeHistory();
    renderQuickWake();
  }
  function validateWakeJob(data, expectedID = '') {
    if (!data || typeof data.job_id !== 'string' || !data.job_id || expectedID && data.job_id !== expectedID || !Object.hasOwn(wakePhases, data.phase) ||
      ['account_id', 'reason', 'error_code', 'hold_reason', 'scheduled_at', 'created_at', 'updated_at'].some(name => data[name] !== undefined && typeof data[name] !== 'string')) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
    if (data.response !== undefined && (!data.response || typeof data.response !== 'object' || Array.isArray(data.response) || ['recorded_at', 'stage', 'event', 'status', 'upstream_error_code', 'upstream_error_type', 'error_message', 'response_text', 'error_code'].some(name => data.response[name] !== undefined && (typeof data.response[name] !== 'string' || data.response[name].length > 4096)))) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
    if (data.response && (['completed', 'truncated', 'close_failed'].some(name => data.response[name] !== undefined && typeof data.response[name] !== 'boolean') || ['http_status', 'bytes'].some(name => data.response[name] !== undefined && (!Number.isSafeInteger(data.response[name]) || data.response[name] < 0 || data.response[name] > (name === 'bytes' ? 1048576 : 599))))) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
    if (!historyString(data.job_id, 256, true) || ['account_id', 'reason', 'error_code', 'hold_reason'].some(name => !historyString(data[name])) || ['scheduled_at', 'created_at', 'updated_at', 'started_at', 'finished_at'].some(name => !historyString(data[name], 64))) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
  }
  function acceptWakeTask(data, state = [...wakeStates.values()].find(state => state.task?.job_id === data.job_id)) {
    validateWakeJob(data);
    if (data.instance_id !== views.instance) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
    const previous = [state?.task, wakeJobs.find(job => job.job_id === data.job_id)].filter(job => job?.job_id === data.job_id && job.instance_id === data.instance_id).sort((first, second) => second.view_revision - first.view_revision)[0];
    if (previous && Number.isSafeInteger(previous.view_revision) && Number.isSafeInteger(data.view_revision) && data.view_revision < previous.view_revision) return previous;
    const changed = !previous || previous.phase !== data.phase || previous.updated_at !== data.updated_at;
    // History rows omit the response body. Keep details already read from the
    // same durable job while reconciling every entry point by revision.
    data = {...previous, ...data};
    if (state) { state.task = data; state.unconfirmed = false; state.unknown = data.phase === 'unknown'; }
    if (state === manualWake && ['completed', 'skipped', 'failed', 'cancelled'].includes(data.phase)) $('wake-manual-consent').checked = false;
    wakeJobs = [data, ...wakeJobs.filter(job => job.job_id !== data.job_id)].slice(0, 20);
    // A task read can finish after this polling round's overview/accounts reads.
    // Coalesce one catch-up round so completion and quota never wait for the
    // next idle timer. Repeated observations of the same result stay quiet.
    if (changed && !wakeActive({task: data}) && !state?.submitting && (data.view_revision > overviewData?.view_revision || data.view_revision > accountsViewRevision)) void refresh();
    if (state === manualWake) feedback('wake-manual-message', state.unknown ? '唤醒结果未知，可能已消耗额度。不会重发；只能核实已有任务。' : data.phase === 'completed' ? '唤醒任务已完成；请以后台核实的额度和窗口状态为准。' : data.phase === 'skipped' ? '正常跳过此次唤醒：' + skippedReason(data) : data.phase === 'failed' ? '唤醒失败：' + message(data.error_code) : data.phase === 'cancelled' ? '唤醒任务已取消，未开始的工作不会继续发送。' : '任务已接受：' + wakePhases[data.phase] + '。页面只读取进度，不会再次提交模型请求。', state.unknown ? 'warning' : data.phase === 'failed' ? 'error' : data.phase === 'completed' ? 'success' : 'info');
    return data;
  }
  async function readWakeJob(id = manualWake.task?.job_id) {
    if (!connected || !wakeExecutionSupported() || !id || wakeReads.has(id)) return;
    const state = [...wakeStates.values()].find(state => state.task?.job_id === id);
    const current = generation, sequence = views.begin('wake-job:' + id);
    wakeReads.add(id); if (state) state.reading = true; renderManualWake();
    try {
      const data = await api('/wake-jobs?job_id=' + encodeURIComponent(id));
      if (current !== generation || !views.accept('wake-job:' + id, sequence, data)) return;
      validateWakeJob(data, id);
      acceptWakeTask(data, state);
      if (!state && data.phase === 'unknown') feedback('wake-history-message', '该任务结果未知，可能已消耗额度。读取不会重发模型请求。', 'warning');
    } catch (error) {
      if (current !== generation) return;
      if (state && [404, 410].includes(error.status)) { state.unknown = true; state.task = {...state.task, phase: 'unknown'}; if (state === manualWake) feedback('wake-manual-message', '无法核实原唤醒任务，可能已消耗额度。禁止重发或新建替代请求。', 'warning'); }
      else feedback('wake-history-message', '读取唤醒任务失败：' + message(error.code) + '；只重试读取，不重发模型请求。', 'error');
    } finally { wakeReads.delete(id); if (current === generation) { if (state) state.reading = false; renderManualWake(); } }
  }
  async function loadWakeJobs(explicit = false) {
    if (!connected || !wakeExecutionSupported() || wakeJobsLoading) return;
    const current = generation, sequence = views.begin('wake-jobs'); wakeJobsLoading = true; renderManualWake();
    try {
      const data = await api('/wake-jobs?limit=20');
      if (current !== generation || !views.accept('wake-jobs', sequence, data)) return;
      if (!Array.isArray(data.jobs) || data.jobs.length > 20) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
      const ids = new Set(); for (const job of data.jobs) { validateWakeJob(job); if (ids.has(job.job_id)) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'}); ids.add(job.job_id); }
      const jobs = data.jobs.map(job => acceptWakeTask({...job, instance_id: data.instance_id, view_revision: data.view_revision}));
      wakeJobs = jobs;
      wakeHistoryRevision = data.wake_history_revision ?? -1;
      if (explicit) feedback('wake-history-message', '显示最近 ' + data.jobs.length + ' 条持久任务。刷新只读取状态，不发送模型请求。', 'success');
    } catch (error) { if (current === generation) feedback('wake-history-message', '读取唤醒历史失败：' + message(error.code), 'error'); }
    finally { if (current === generation) { wakeJobsLoading = false; renderManualWake(); } }
  }
  async function submitManualWake(verify = false, quickAccount = '') {
    if (!connected || !wakeExecutionSupported()) return;
    const account = verify ? manualWake.account : quickAccount || resolveDisplayAccount($('wake-account').value);
    if (!account || new TextEncoder().encode(account).length > 256 || /[\p{Cc}]/u.test(account)) { feedback('wake-manual-message', '请输入完整有效的 Codex 账号 ID，并确认可能消耗模型额度。', 'error'); return; }
    if (!verify && !quickAccount && manualWake.account !== account) return;
    const state = wakeState(account);
    if (verify && state.task?.job_id) return readWakeJob(state.task.job_id);
    if (state.submitting || state.reading || state.unknown || (verify ? !state.unconfirmed || !state.intent : state.unconfirmed || wakeActive(state) || wakeAccountBlocked(account))) return;
    if (!verify) {
      if (quickAccount ? savedModelSettings?.instance_id !== views.instance || !savedModelSettings.config.default_model || modelNeedsVerification : !$('wake-manual-consent').checked) return;
      try { state.intent = {key: requestID(context.crypto), instance: views.instance, body: JSON.stringify({account_id: account})}; }
      catch (error) { feedback('wake-manual-message', message(error.code), 'error'); return; }
      state.task = null;
    }
    manualWake = state;
    if (state.intent.instance !== views.instance) { state.unknown = true; feedback('wake-manual-message', '后台实例已更换，原唤醒可能已消耗额度。禁止向新实例重发请求。', 'warning'); renderManualWake(); return; }
    const current = generation; state.submitting = true; renderManualWake();
    feedback('wake-manual-message', verify ? '使用原标识与原账号核实同一唤醒任务，不创建替代请求…' : '正在提交手动唤醒，后台将先查询额度并检查安全条件…');
    try {
      const data = await api('/wake-jobs', {method: 'POST', headers: {'Idempotency-Key': state.intent.key}, body: state.intent.body});
      if (current !== generation) return;
      if (data.account_id && data.account_id !== account) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
      acceptWakeTask({...data, phase: data.phase || 'queued', account_id: data.account_id || account, reason: data.reason || 'manual'}, state);
      views.barrier();
      if (!wakeActive(state)) await refresh();
    } catch (error) {
      if (current !== generation) return;
      if (verify || ['network', 'timeout', 'invalid_response', 'write_unconfirmed', 'idempotency_conflict'].includes(error.code) || error.status >= 500 && error.code !== 'wake_unavailable') { state.unconfirmed = true; if (state === manualWake) feedback('wake-manual-message', '提交结果尚未确认，可能已消耗额度。不会自动重试；请显式核实同一任务，保留原标识与原账号。', 'warning'); }
      else { state.unconfirmed = false; $('wake-manual-consent').checked = false; if (state === manualWake) feedback('wake-manual-message', '唤醒请求未接受：' + message(error.code), 'error'); }
    } finally { if (current === generation) { state.submitting = false; renderManualWake(); monitor(current); } }
  }
  function quickWakeBlocked(account) { return !connected || !wakeExecutionSupported() || wakeAccountBlocked(account); }
  function renderQuickWake() {
    for (const button of document.querySelectorAll('[data-wake-account]')) setAttribute(button, 'aria-busy', quickWakeBlocked(button.dataset.wakeAccount));
  }
  function closeQuickWake() {
    quickModelRead = null;
    for (const state of wakeStates.values()) { state.loading = false; if (state.submitting) state.unconfirmed = true; state.submitting = false; state.reading = false; }
    renderQuickWake();
  }
  async function startQuickWake(id) {
    if (!connected) { notice('请先连接 CPA 管理接口。', 'warning'); return; }
    if (!wakeExecutionSupported()) { notice(message('wake_unavailable'), 'warning'); return; }
    const state = wakeState(id);
    if (quickWakeBlocked(id)) {
      manualWake = state;
      notice(state.unknown || state.unconfirmed ? '该账号上次唤醒结果尚未确认，请在唤醒页核实原任务。' : '该账号已有唤醒任务正在核查或执行，请等待结果。', 'warning');
      renderManualWake(); return;
    }
    if (!accountsData.some(account => account.id === id)) return;
    const current = generation; state.loading = true; renderQuickWake();
    try {
      if (!quickModelRead) quickModelRead = reloadModelSettings().finally(() => { quickModelRead = null; });
      const loaded = await quickModelRead;
      if (current !== generation) return;
      state.loading = false;
      if (!loaded || !savedModelSettings?.config?.default_model || savedModelSettings.instance_id !== views.instance || modelNeedsVerification) {
        feedback('wake-manual-message', '未能核实已保存模型，请先在“模型与提示词”保存实际可用的默认模型后重试。', 'error'); return;
      }
      await submitManualWake(false, id);
    } finally { if (current === generation) { state.loading = false; renderQuickWake(); } }
  }
  function modelSupported() { return overviewData?.capabilities?.model_settings === true; }
  function editableGenerationPrompt() { return overviewData?.capabilities?.editable_generation_prompt === true; }
  function currentModelFields() { return Object.keys(modelFields).filter(name => name !== 'generation_prompt' || editableGenerationPrompt()); }
  function readModelDraft() { return Object.fromEntries(Object.entries(modelFields).map(([name, id]) => [name, name === 'generation_prompt' && !editableGenerationPrompt() ? '' : $(id).value])); }
  function modelDirty() {
    if (!modelBase) return false;
    const original = modelConfigDraft(modelBase.config), draft = readModelDraft();
    return currentModelFields().some(name => draft[name] !== original[name]);
  }
  function fillModelDraft(data) {
    const draft = modelConfigDraft(data.config);
    if ($('generation-prompt').value !== draft.generation_prompt) $('generation-consent').checked = false;
    for (const [name, id] of Object.entries(modelFields)) if ($(id).value !== draft[name]) $(id).value = draft[name];
    modelBase = data;
  }
  function applyModelSettings(data, discard = false) {
    const config = data?.config;
    if (!Number.isSafeInteger(data?.revision) || data.revision < 0 || typeof data.instance_id !== 'string' || !config ||
      Object.keys(modelFields).filter(name => name !== 'phrases' && (name !== 'generation_prompt' || config[name] !== undefined)).some(name => typeof config[name] !== 'string') ||
      !Array.isArray(config.phrases) || config.phrases.some(phrase => typeof phrase !== 'string' || !phrase.trim() || phrase !== phrase.trim() || /[\r\n\u2028\u2029]/u.test(phrase)) ||
      Object.keys(validateModelDraft(modelConfigDraft(config)).errors).length) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
    if (savedModelSettings?.instance_id === data.instance_id && savedModelSettings.revision > data.revision) return false;
    const dirty = modelDirty();
    const sameBase = modelBase?.instance_id === data.instance_id && modelBase.revision === data.revision;
    savedModelSettings = data;
    if (discard || !dirty) { fillModelDraft(data); modelConflict = false; if (discard || !sameBase) modelConfirmation = ''; }
    else if (modelBase.instance_id !== data.instance_id || modelBase.revision !== data.revision) modelConflict = true;
    renderModelSettings(); return true;
  }
  function renderModelSettings() {
    const supported = modelSupported(), dirty = modelDirty(), draft = readModelDraft(), errors = modelBase ? validateModelDraft(draft).errors : {};
    const locked = !connected || !supported || !modelBase || modelSaving || modelLoading;
    $('model-fields').disabled = locked;
    $('model-save').disabled = locked || !dirty || !!Object.keys(errors).length || modelConflict || modelNeedsVerification;
    $('model-reload').disabled = !connected || !supported || modelSaving || modelLoading;
    for (const [name, id] of Object.entries(modelFields)) setAttribute($(id), 'aria-invalid', !!errors[name]);
    setText('model-validation', Object.values(errors).join('；')); $('model-validation').hidden = !Object.keys(errors).length;
    $('model-conflict').hidden = !modelConflict && !modelNeedsVerification;
    setText('model-status', !connected ? '等待连接' : !supported ? '尚未接入' : modelSaving ? '保存中' : modelLoading ? '读取中' : modelNeedsVerification ? '需要核实' : modelConflict ? '设置冲突' : dirty ? '未保存草稿' : savedModelSettings ? '版本 ' + savedModelSettings.revision : '尚未读取');
    setText('model-save', modelSaving ? '保存中…' : '保存配置');
    setText('model-phrase-count', parseModelPhrases(draft.phrases).length + ' / 200 条');
    renderPhrasePool(locked);
    $('model-preview').disabled = locked || !!Object.keys(errors).length;
    for (const id of ['model-import', 'model-export', 'model-deduplicate', 'model-clear', 'model-confirm-action', 'model-cancel-action']) $(id).disabled = locked;
    $('model-confirmation').hidden = !modelConfirmation;
    setText('model-confirmation-text', modelConfirmation === 'clear' ? '确认清空短句池草稿？保存后才影响后台。' : '确认去除重复短句并保留首次出现的顺序？保存后才影响后台。');
    const diff = $('model-diff'), rows = [];
    if (modelBase) {
      const original = modelConfigDraft(modelBase.config), labels = {default_model: '默认模型', default_prompt: '默认提示词', five_hour_model: '五小时模型覆盖', five_hour_prompt: '五小时提示词覆盖', weekly_model: '周模型覆盖', weekly_prompt: '周提示词覆盖', generation_prompt: '候选生成提示词', prompt_mode: '提示词策略', phrases: '短句池'};
      const display = (name, value) => name === 'prompt_mode' ? value === 'random' ? '随机短句' : '固定提示词' : value || (name === 'generation_prompt' ? '内置生成提示词' : name === 'default_model' ? '未指定模型' : name === 'phrases' ? '空' : '继承默认');
      for (const name of currentModelFields()) {
        if (draft[name] === original[name]) continue;
        const row = element('div', 'settings-diff-row model-diff-row');
        row.dataset.renderKey = name;
        row.append(element('strong', '', labels[name]), element('span', '', display(name, original[name]) + ' → ' + display(name, draft[name]))); rows.push(row);
      }
      if (!dirty) rows.push(element('p', '', '暂无修改。编辑、导入和本地预览均不写入后台，也不发送模型请求。'));
    } else rows.push(element('p', '', connected && !supported ? '当前后台未提供模型配置能力。' : '进入本页后读取已保存配置。'));
    updateChildren(diff, rows);
    renderGeneration();
  }
  function renderPhrasePool(locked = false) {
    const root = $('model-phrase-list'); if (!root) return;
    const phrases = $('model-phrases').value.split('\n').filter((phrase, index, values) => phrase !== '' || index < values.length - 1), rows = [];
    for (const [index, phrase] of phrases.entries()) {
      const row = element('div', 'phrase-row'); row.dataset.renderKey = 'phrase:' + index;
      const input = element('input'); input.type = 'text'; input.value = phrase; input.disabled = locked; input.maxLength = 512; input.setAttribute('aria-label', '短句 ' + (index + 1));
      input.oninput = function () { const values = $('model-phrases').value.split('\n'); values[index] = this.value; $('model-phrases').value = values.join('\n'); modelDraftChanged(); };
      const remove = element('button', 'text-button', '×'); remove.type = 'button'; remove.disabled = locked; remove.setAttribute('aria-label', '删除短句 ' + (index + 1));
      remove.onclick = () => { const values = $('model-phrases').value.split('\n'); values.splice(index, 1); $('model-phrases').value = values.join('\n'); modelDraftChanged(); };
      row.append(element('span', '', index + 1), input, remove); rows.push(row);
    }
    const add = element('button', 'button button-outline', '+ 添加短句'); add.type = 'button'; add.disabled = locked || phrases.length >= 200;
    add.onclick = () => { const values = $('model-phrases').value.split('\n'); if (values.length === 1 && !values[0]) values.length = 0; values.push(''); $('model-phrases').value = values.join('\n') + '\n'; modelDraftChanged(); const fields = root.querySelectorAll('input'); fields[fields.length - 1]?.focus(); };
    rows.push(add); updateChildren(root, rows);
  }
  async function reloadModelSettings(discard = false, explicit = false) {
    if (!connected || !modelSupported() || modelLoading || modelPolling || modelSaving || modelNeedsVerification && !explicit) return false;
    const current = generation, sequence = views.begin('model-settings');
    modelLoading = discard || explicit || !modelBase; modelPolling = !modelLoading; renderModelSettings();
    try {
      const data = await api('/model-settings');
      if (current !== generation || !views.accept('model-settings', sequence, data)) return false;
      if (!applyModelSettings(data, discard)) return false;
      if (explicit) modelNeedsVerification = false;
      if (explicit) feedback('model-message', discard ? '已重新读取后台配置并丢弃草稿，未重复提交任何更改。' : '已读取配置；修改后请检查差异并明确保存。', 'success');
      return true;
    } catch (error) { if (current === generation) feedback('model-message', '读取配置失败：' + message(error.code), 'error'); return false; }
    finally { if (current === generation) { modelLoading = false; modelPolling = false; renderModelSettings(); } }
  }
  async function saveModelSettings() {
    if (!connected || !modelSupported() || modelSaving || modelLoading || modelConflict || modelNeedsVerification || !modelDirty()) return;
    const basis = modelBase, validated = validateModelDraft(readModelDraft());
    if (!editableGenerationPrompt()) delete validated.config.generation_prompt;
    if (Object.keys(validated.errors).length) { renderModelSettings(); return; }
    if (basis.instance_id !== views.instance) { modelConflict = true; feedback('model-message', '后台已重启，请重新读取配置后再保存。', 'warning'); renderModelSettings(); return; }
    const current = generation, sequence = views.begin('model-settings'); modelSaving = true; renderModelSettings(); feedback('model-message', '正在保存模型与提示词配置…');
    try {
      const data = await api('/model-settings', {method: 'POST', body: JSON.stringify({revision: basis.revision, config: validated.config})});
      if (current !== generation) return;
      if (data.instance_id !== basis.instance_id || views.instance !== basis.instance_id || data.revision < basis.revision ||
        !views.accept('model-settings', sequence, data) || currentModelFields().some(name => JSON.stringify(name === 'generation_prompt' ? data.config?.[name] ?? '' : data.config?.[name]) !== JSON.stringify(validated.config[name]))) throw Object.assign(new Error('settings_unconfirmed'), {code: 'settings_unconfirmed'});
      if (!applyModelSettings(data, true)) throw Object.assign(new Error('settings_conflict'), {code: 'settings_conflict'});
      views.barrier(); feedback('model-message', '配置已保存，本次未发送模型请求。候选生成与唤醒按已保存规则独立执行。', 'success');
    } catch (error) {
      if (current !== generation) return;
      if (['model_settings_conflict', 'settings_conflict', 'settings_unconfirmed', 'network', 'timeout', 'invalid_response'].includes(error.code)) { modelConflict = true; modelNeedsVerification = true; }
      feedback('model-message', message(['network', 'timeout', 'invalid_response'].includes(error.code) ? 'settings_unconfirmed' : error.code), 'error');
    } finally { if (current === generation) { modelSaving = false; renderModelSettings(); } }
  }
  function modelDraftChanged() {
    modelConfirmation = ''; renderModelSettings(); rememberFeedback('model-message', '草稿尚未保存。请检查差异后保存，本地预览不调用模型。');
    setText('model-preview-result', '草稿已修改，请重新生成本地预览。');
  }
  function previewModel() {
    if (!connected || !modelSupported() || !modelBase || modelSaving || modelLoading) return;
    const validated = validateModelDraft(readModelDraft());
    if (Object.keys(validated.errors).length) { renderModelSettings(); return; }
    try {
      const preview = modelPromptPreview(validated.config, $('model-preview-rule').value, context.crypto);
      setText('model-preview-result', '实际模型：' + (preview.model || '未指定（执行前须独立保存可用模型）') + (preview.modelInherited ? ' · 继承默认模型' : '') + '\n提示词来源：' + (preview.mode === 'random' ? '本地随机短句' : preview.promptInherited ? '继承默认提示词' : '固定提示词') + '\n实际提示词：\n' + preview.prompt + '\n\n仅为当前草稿的本地预览，未发送模型请求。');
    } catch (error) { feedback('model-message', error.message || '本地预览失败', 'error'); }
  }
  function generationSupported() { return overviewData?.capabilities?.prompt_generation === true; }
  function validGenerationPrompt(prompt) { return new TextEncoder().encode(prompt).length <= 8192 && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/u.test(prompt); }
  function generationCatalogSupported() { return overviewData?.capabilities?.generation_accounts === true; }
  function generationProviderName(provider) { return provider === 'antigravity' ? '反重力（Antigravity）' : 'Codex'; }
  function generationProviderSupported(provider) {
    const providers = overviewData?.capabilities?.prompt_generation_providers;
    return Array.isArray(providers) ? providers.includes(provider) : provider === 'codex';
  }
  function generationAccountState() {
    const id = resolveDisplayAccount($('generation-account').value);
    if (!generationCatalogSupported()) return {allowed: generationProviderSupported('codex'), provider: 'codex', text: generationProviderSupported('codex') ? '旧版后台未提供账号目录，仅支持手动输入 Codex 账号 ID。' : '当前后台未提供账号目录，且未声明支持手动 Codex 账号生成。'};
    if (generationCatalogLoading) return {allowed: false, text: '正在读取本地 CPA 账号目录，请稍候。'};
    if (!generationCatalog || generationCatalog.instance !== views.instance || generationCatalogError) return {allowed: false, text: '账号目录尚未核实，请刷新生成账号。'};
    if (!id) return {allowed: false, text: '请选择 Codex 或反重力生成账号，不会自动选择。'};
    const account = generationCatalog.accounts.find(item => item.id === id);
    if (!account) return {allowed: false, text: '所选账号已移除或不在目录中，请核实；不会自动切换。'};
    if (generationAccountIdentity?.id === id && generationAccountIdentity.provider !== account.provider) return {allowed: false, text: '所选账号提供方已变化，请重新明确选择并检查模型；不会自动切换。'};
    const provider = account.provider, label = generationProviderName(provider);
    if (!generationProviderSupported(provider)) return {allowed: false, provider, text: label + ' · 当前后台尚不支持该提供方生成。'};
    const statuses = {disabled: '已禁用', unavailable: '暂不可用', binding_unavailable: '无法核实凭据绑定'};
    return {allowed: account.status === 'available', provider, text: label + ' · ' + (statuses[account.status] || '可用，请填写该提供方实际可用的模型') + '；不会自动回退到其他账号。'};
  }
  async function reloadGenerationAccounts(explicit = false) {
    if (!connected || !generationCatalogSupported() || generationCatalogLoading) return;
    clearModelCatalog('generation');
    const current = generation, instance = views.instance, sequence = ++generationCatalogSequence;
    generationCatalogLoading = true; generationCatalogError = ''; renderGeneration();
    try {
      const data = await api('/generation-accounts');
      if (current !== generation || sequence !== generationCatalogSequence || instance !== views.instance) return;
      const seen = new Set();
      if (data?.instance_id !== instance || !Array.isArray(data.accounts) || data.accounts.some(account => {
        if (typeof account?.id !== 'string' || !account.id.trim() || new TextEncoder().encode(account.id).length > 256 || /[\p{Cc}]/u.test(account.id) || seen.has(account.id) || !['codex', 'antigravity'].includes(account.provider) || !['available', 'disabled', 'unavailable', 'binding_unavailable'].includes(account.status)) return true;
        seen.add(account.id); return false;
      })) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
      generationCatalog = {instance, accounts: data.accounts.map(({id, provider, status}) => ({id, provider, status}))};
      $('generation-account-options').replaceChildren(...generationCatalog.accounts.map(account => {
        const option = element('option'); option.value = account.id;
        option.label = generationProviderName(account.provider) + ' · ' + ({available: '可用', disabled: '已禁用', unavailable: '暂不可用', binding_unavailable: '绑定不可用'}[account.status]);
        option.textContent = option.label; return option;
      }));
      applyDisplayPrivacy($('generation-account-options'));
      const selected = generationCatalog.accounts.find(account => account.id === resolveDisplayAccount($('generation-account').value));
      if (selected && !generationAccountIdentity) generationAccountIdentity = {id: selected.id, provider: selected.provider};
      if (explicit) feedback('catalog-feedback', '已读取 ' + generationCatalog.accounts.length + ' 个生成账号，未调用模型。', 'success');
    } catch (error) {
      if (current !== generation || sequence !== generationCatalogSequence || instance !== views.instance) return;
      generationCatalogError = message(error.code);
      feedback('catalog-feedback', '读取生成账号失败：' + generationCatalogError, 'error');
    } finally {
      if (current === generation && sequence === generationCatalogSequence) { generationCatalogLoading = false; renderGeneration(); }
    }
  }
  function ensureGenerationAccounts() {
    if (generationCatalogSupported() && (!generationCatalog || generationCatalog.instance !== views.instance || generationCatalogError)) void reloadGenerationAccounts();
  }
  async function boundedManagementJSON(response) {
    const invalid = () => Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
    if (!response.body?.getReader) {
      const data = await response.json();
      if (new TextEncoder().encode(JSON.stringify(data)).length > 4 * 1024 * 1024) throw invalid();
      return data;
    }
    const reader = response.body.getReader(), decoder = new TextDecoder('utf-8', {fatal: true});
    let size = 0, text = '';
    try {
      while (true) {
        const result = await reader.read();
        if (result.done) break;
        size += result.value.byteLength;
        if (size > 4 * 1024 * 1024) { await reader.cancel(); throw invalid(); }
        text += decoder.decode(result.value, {stream: true});
      }
      return JSON.parse(text + decoder.decode());
    } finally { reader.releaseLock(); }
  }
  function clearModelCatalog(kind) {
    const state = modelCatalogs[kind]; state.sequence++; state.loading = false;
    $(kind === 'wake' ? 'wake-model-options' : 'generation-model-options').replaceChildren();
    setText(kind === 'wake' ? 'model-catalog-status' : 'generation-model-status', '按所选账号读取 CPA 已注册模型，不查询额度、不试发模型。');
  }
  function renderModelCatalogs() {
    if (modelCatalogInstance !== views.instance) {
      clearModelCatalog('wake'); clearModelCatalog('generation'); modelCatalogInstance = views.instance;
    }
    $('model-catalog-account').disabled = !connected || !modelSupported();
    $('model-catalog-refresh').disabled = !connected || !modelSupported() || modelCatalogs.wake.loading;
    $('generation-refresh-models').disabled = !connected || !generationSupported() || modelCatalogs.generation.loading || !generationAccountState().allowed;
    $('model-codex-preset').disabled = $('model-fields').disabled;
  }
  async function reloadAccountModels(kind) {
    const state = modelCatalogs[kind], target = kind === 'wake' ? 'model-catalog-account' : 'generation-account';
    const status = kind === 'wake' ? 'model-catalog-status' : 'generation-model-status';
    if (!connected || state.loading || kind === 'generation' && !generationAccountState().allowed) return;
    clearModelCatalog(kind);
    const id = resolveDisplayAccount($(target).value), provider = kind === 'wake' ? 'codex' : generationAccountState().provider;
    const sequence = state.sequence, current = generation, instance = views.instance;
    const currentRequest = () => current === generation && sequence === state.sequence && instance === views.instance && resolveDisplayAccount($(target).value) === id && (kind === 'wake' || generationAccountState().provider === provider);
    state.loading = true; renderModelCatalogs(); setText(status, '正在读取并核对 CPA 本地模型目录…');
    try {
      let data, native = overviewData?.capabilities?.account_models === true;
      if (native) {
        try { data = await api('/account-models?account_id=' + encodeURIComponent(id)); }
        catch (error) {
          if (error.status === 404 || error.status === 501 && error.code === 'model_catalog_unsupported') native = false;
          else throw error;
        }
        if (!currentRequest()) return;
      }
      let before;
      if (!native) {
        before = resolveModelAccount(await api('/auth-files', {}, true), id, provider);
        if (!currentRequest()) return;
        data = await api('/auth-files/models?name=' + encodeURIComponent(id), {}, true);
        if (!currentRequest()) return;
      } else if (data?.instance_id !== instance || data.account_id !== id || data.provider !== provider) {
        throw Object.assign(new Error('model_catalog_changed'), {code: 'model_catalog_changed'});
      }
      if (!Array.isArray(data?.models) || data.models.length > (native ? 2048 : 2000)) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
      const models = [...new Set(data.models.map(value => {
        const model = native ? {id: value} : value;
        if (typeof model?.id !== 'string' || !model.id || new TextEncoder().encode(model.id).length > 200 || /[\s\p{Cc}]/u.test(model.id)) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
        return model.id;
      }))];
      if (!native) {
        const after = resolveModelAccount(await api('/auth-files', {}, true), id, provider);
        if (!currentRequest()) return;
        if (before.index !== after.index) throw Object.assign(new Error('model_catalog_changed'), {code: 'model_catalog_changed'});
      }
      $(kind === 'wake' ? 'wake-model-options' : 'generation-model-options').replaceChildren(...models.map(id => { const option = element('option'); option.value = id; return option; }));
      setText(status, models.length ? '已读取 ' + models.length + ' 个 CPA 注册模型；请选择或手动填写，不自动保存，也不保证实时权限。' : '该账号暂无 CPA 注册模型，可手动填写已确认可用的模型；未试发请求。');
      feedback('catalog-feedback', $(status).textContent, 'success');
    } catch (error) {
      if (currentRequest()) {
        setText(status, '读取模型失败：' + message(error.status === 404 ? 'model_catalog_unavailable' : error.code));
        feedback('catalog-feedback', $(status).textContent, 'error');
      }
    } finally {
      if (current === generation && sequence === state.sequence) { state.loading = false; renderModelCatalogs(); }
    }
  }
  function generationActive() { return ['queued', 'running'].includes(generationTask?.phase); }
  function renderGeneration() {
    const supported = generationSupported(), locked = !connected || !supported || generationSubmitting || generationReading || generationActive() || generationUnconfirmed || generationUnknown;
    const account = generationAccountState();
    $('generation-fields').disabled = locked;
    $('generation-prompt').disabled = locked || !editableGenerationPrompt() || modelSaving || modelLoading || !modelBase;
    $('generation-reset-prompt').disabled = $('generation-prompt').disabled;
    setText('generation-prompt-help', editableGenerationPrompt() ? '仅用于手动生成候选，与唤醒提示词独立。留空使用内置生成提示词；最多 8192 字节。当前草稿可直接用于生成，点击“保存配置”才持久保存。' : '当前后台不支持编辑生成提示词，使用内置提示词；不会提交新字段。');
    $('generation-submit').disabled = locked || !account.allowed || editableGenerationPrompt() && !validGenerationPrompt($('generation-prompt').value) || !$('generation-consent').checked;
    $('generation-refresh-accounts').disabled = !connected || !generationCatalogSupported() || generationCatalogLoading;
    setText('generation-directory-status', !connected ? '尚未连接，账号目录仅读取本地 CPA，不调用模型。' : !generationCatalogSupported() ? '当前后台没有账号目录；兼容手动输入 Codex 账号。' : generationCatalogLoading ? '正在读取本地 CPA 账号目录，不调用模型…' : generationCatalogError ? '读取账号目录失败：' + generationCatalogError + '。请显式刷新，不会发送模型请求。' : generationCatalog?.instance === views.instance ? '已读取 ' + generationCatalog.accounts.length + ' 个生成账号；与 Codex 额度统计独立。仅显式刷新，不随页面轮询。' : '请刷新生成账号，仅读取本地 CPA，不调用模型。');
    setText('generation-account-help', account.text);
    for (const button of document.querySelectorAll('[data-generation-provider]')) { const selected = button.dataset.generationProvider === (account.provider || generationAccountIdentity?.provider || 'codex'); button.classList.toggle('active', selected); button.setAttribute('aria-pressed', String(selected)); button.disabled = !connected || generationSubmitting || generationReading || generationUnconfirmed || generationUnknown; }
    setText('generation-consent-label', '我确认通过' + (account.provider ? ' ' + generationProviderName(account.provider) : '所选账号') + ' 发送一次模型请求，可能消耗该账号额度。');
    $('generation-verify').hidden = !generationUnconfirmed && !generationUnknown;
    $('generation-verify').disabled = !connected || !supported || generationSubmitting || generationReading || generationUnknown && !generationTask?.job_id;
    const phases = {queued: '等待生成', running: '生成中', completed: '候选已就绪', failed: '生成失败', unknown: '结果未知'};
    setText('generation-status', !connected ? '等待连接' : !supported ? '尚未接入' : generationSubmitting ? '提交中' : generationUnconfirmed ? '需要核实' : generationUnknown ? '结果未知' : phases[generationTask?.phase] || '按需生成');
    if (!supported) setText('generation-message', '当前后台尚未提供候选生成功能，不会发送模型请求。');
    const candidates = generationTask?.phase === 'completed' ? generationTask.candidates || [] : [];
    $('generation-results').hidden = !candidates.length;
    const candidateNodes = candidates.map((phrase, index) => {
      const label = element('label', 'generation-candidate'), checkbox = element('input');
      label.dataset.renderKey = JSON.stringify([generationTask.job_id, index, phrase]);
      checkbox.type = 'checkbox'; checkbox.checked = generationSelected.has(index);
      checkbox.disabled = !connected || !supported;
      checkbox.setAttribute('aria-label', '选择候选短句 ' + (index + 1));
      checkbox.onchange = function () { if (this.checked) generationSelected.add(index); else generationSelected.delete(index); renderGeneration(); };
      label.append(checkbox, element('span', '', phrase)); return label;
    });
    updateChildren($('generation-candidates'), candidateNodes);
    $('generation-select-all').disabled = !connected || !supported || !candidates.length;
    $('generation-apply').disabled = !connected || !supported || !modelSupported() || !modelBase || modelSaving || modelLoading || !generationSelected.size;
    renderModelCatalogs();
    updateChildren($('generation-task-details'), generationTask && ['failed', 'unknown'].includes(generationTask.phase)
      ? [taskErrorDetails(generationTask.error_code || (generationTask.phase === 'unknown' ? 'generation_outcome_unknown' : 'generation_response_invalid'), generationTask, '', 'generation')] : []);
  }
  function acceptGeneration(data, expectedID = '') {
    const phases = ['queued', 'running', 'completed', 'failed', 'unknown'];
    if (typeof data?.job_id !== 'string' || !data.job_id || expectedID && data.job_id !== expectedID || data.instance_id !== views.instance || !phases.includes(data.phase) ||
      data.candidates !== undefined && (!Array.isArray(data.candidates) || data.candidates.length > 20 || data.candidates.some(phrase => typeof phrase !== 'string' || !phrase.trim() || new TextEncoder().encode(phrase).length > 512 || /[\p{Cc}\u2028\u2029]/u.test(phrase))) ||
      data.phase === 'completed' && !data.candidates?.length) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
    if (generationTask?.job_id !== data.job_id || generationTask.phase !== data.phase) generationSelected.clear();
    generationTask = data; generationUnconfirmed = false; generationUnknown = data.phase === 'unknown';
    if (data.phase === 'completed') { $('generation-consent').checked = false; feedback('generation-message', '候选已生成。请勾选后加入短句池草稿；尚未保存配置。', 'success'); }
    else if (data.phase === 'failed') { $('generation-consent').checked = false; feedback('generation-message', '生成任务失败：' + (codes[data.error_code] || '请查看后台诊断信息') + '。重新生成需要再次明确确认消耗额度。', 'error'); }
    else if (data.phase === 'unknown') feedback('generation-message', '生成结果未知，可能已消耗额度。禁止重复发送；可核实已有任务，不会创建新的模型请求。', 'warning');
    else feedback('generation-message', '任务已接受，正在后台' + (data.phase === 'queued' ? '排队' : '生成') + '。关闭或切换页面不会重发模型请求。');
  }
  async function submitGeneration(verify = false) {
    if (!connected || !generationSupported() || generationSubmitting || generationReading) return;
    if (verify && generationTask?.job_id) return pollGeneration(true);
    if (generationUnknown) return;
    if (verify ? !generationUnconfirmed || !generationIntent : generationUnconfirmed || generationActive() || !$('generation-consent').checked) return;
    if (!verify) {
      if (!generationAccountState().allowed) { feedback('generation-message', '请先核实可用的生成账号与提供方；' + generationAccountState().text, 'error'); return; }
      const account = resolveDisplayAccount($('generation-account').value), model = $('generation-model').value, rawCount = $('generation-count').value;
      const count = /^\d+$/.test(rawCount) ? Number(rawCount) : NaN;
      if (!account || new TextEncoder().encode(account).length > 256 || /[\p{Cc}]/u.test(account) || !model || new TextEncoder().encode(model).length > 200 || /[\s\p{Cc}]/u.test(model) || !Number.isSafeInteger(count) || count < 1 || count > 20) { feedback('generation-message', '请输入有效账号 ID、无空白的实际模型标识及 1–20 的整数数量，并确认消耗额度。', 'error'); return; }
      const prompt = editableGenerationPrompt() ? $('generation-prompt').value : '';
      if (!validGenerationPrompt(prompt)) { feedback('generation-message', '生成提示词最多 8192 字节，仅允许换行、回车和制表控制字符。', 'error'); return; }
      try { generationIntent = {key: requestID(context.crypto), body: JSON.stringify({account_id: account, model, count, ...(prompt ? {prompt} : {})}), instance: views.instance}; }
      catch (error) { feedback('generation-message', message(error.code), 'error'); return; }
      generationTask = null; generationSelected.clear();
    }
    if (generationIntent.instance !== views.instance) { generationUnknown = true; feedback('generation-message', '后台实例已更换，原任务可能已消耗额度。为避免重复调用，不再重发生成请求。', 'warning'); renderGeneration(); return; }
    const current = generation; generationSubmitting = true; renderGeneration(); feedback('generation-message', verify ? '正在使用原请求标识核实同一任务，不更换账号、模型或数量…' : '正在提交一次明确确认的模型请求…');
    try {
      const data = await api('/prompt-generations', {method: 'POST', headers: {'Idempotency-Key': generationIntent.key}, body: generationIntent.body});
      if (current !== generation) return;
      acceptGeneration(data);
    } catch (error) {
      if (current !== generation) return;
      if (verify || ['network', 'timeout', 'invalid_response', 'write_unconfirmed'].includes(error.code) || error.status >= 500 && error.code !== 'prompt_generation_unavailable') {
        generationUnconfirmed = true; feedback('generation-message', '提交结果尚未确认，可能已消耗额度。不会自动重试；请点击“核实同一任务”显式使用原标识和原参数核实。', 'warning');
      } else { generationUnconfirmed = false; $('generation-consent').checked = false; feedback('generation-message', '生成请求未接受：' + message(error.code), 'error'); }
    } finally { if (current === generation) { generationSubmitting = false; renderGeneration(); } }
  }
  async function pollGeneration(explicit = false) {
    if (!connected || !generationSupported() || generationSubmitting || generationReading || !generationTask?.job_id || !explicit && !generationActive()) return;
    const current = generation, expectedID = generationTask.job_id; generationReading = true; renderGeneration();
    try {
      const data = await api('/prompt-generations?job_id=' + encodeURIComponent(expectedID));
      if (current !== generation || generationTask?.job_id !== expectedID) return;
      acceptGeneration(data, expectedID);
    } catch (error) {
      if (current !== generation) return;
      if ([404, 410].includes(error.status)) { generationUnknown = true; generationTask = {...generationTask, phase: 'unknown'}; feedback('generation-message', '无法核实原生成任务，可能已消耗额度。不会重发或创建新请求。', 'warning'); }
      else feedback('generation-message', '读取生成任务失败：' + message(error.code) + '。仅重试读取，不会重发模型请求。', 'error');
    } finally { if (current === generation) { generationReading = false; renderGeneration(); } }
  }
  function applyGenerationCandidates() {
    if ($('generation-apply').disabled || !connected || !modelBase || modelSaving || modelLoading || generationTask?.phase !== 'completed') return;
    const chosen = generationTask.candidates.filter((phrase, index) => generationSelected.has(index));
    if (!chosen.length) return;
    const current = parseModelPhrases($('model-phrases').value);
    $('model-phrases').value = [...current, ...chosen].join('\n'); generationSelected.clear();
    modelDraftChanged(); renderGeneration(); feedback('generation-message', '已将所选候选加入短句池草稿，尚未保存。请检查重复项与差异后保存配置。', 'success');
  }
  function setConnection(text) {
    setText('connection', text);
    setText('header-connection', connected ? 'CPA 已连接' : connecting ? '正在连接 CPA' : 'CPA 未连接');
    if ($('header-connection')) setData($('header-connection'), 'connected', connected);
  }
  function controls() {
    for (const button of document.querySelectorAll('[data-reset-query-account]')) {
      const id = button.dataset.resetQueryAccount, busy = queryBusy.has('account:' + id);
      button.disabled = !connected || busy;
      setLiveText(button, busy ? '提交中…' : unresolved.has('account:' + id) ? '核实查询' : '查询卡片数量');
    }
    for (const id of ['query', 'query-single', 'refresh', 'sync']) if ($(id)) $(id).disabled = !connected || syncing && id === 'sync' || queryBusy.has('batch') && id === 'query';
    $('connect').disabled = connecting; $('key').disabled = connecting; $('auto-login').disabled = connecting;
    setText('query', unresolved.has('batch') ? '核实批量查询' : selectedAccounts.size ? '查询已选 ' + selectedAccounts.size + ' 个' : '查询全部');
    setText('header-query', selectedBatchBusy ? '正在提交查询' : selectedAccounts.size ? '查询已选 ' + selectedAccounts.size + ' 个' : '查询额度');
    if ($('disconnect')) $('disconnect').hidden = !connected;
    if ($('previous')) $('previous').disabled = !connected || updatingAccounts || !previousCursors.length;
    if ($('next')) $('next').disabled = !connected || updatingAccounts || !nextCursor;
    if ($('more')) { $('more').hidden = true; $('more').disabled = !connected; }
    for (const button of document.querySelectorAll('[data-action="batch"]')) button.disabled = !connected || queryBusy.has('batch');
    renderSettings();
    renderModelSettings();
    renderGeneration();
    renderModelCatalogs();
    renderScheduling();
    renderRuleSummaries();
    recordsPanel?.setContext({connected, instanceId: views.instance || '', displayAccount});
    if ($('history-refresh')) $('history-refresh').disabled = !connected;
  }
  function stop() {
    clearTimeout(timeTimer);
    callerNamesRead++; callerNamesSignature = ''; callerNames = Object.create(null); callerKeys = Object.create(null);
    callerKeysLoading = false; callerKeysError = ''; callerKeysPage = 1;
    $('caller-keys-search').value = '';
    closeCallerNameDialog(); callerNameSaving = false;
    recordsPanel?.disconnect(); overviewTaskLoading = false; overviewTaskData = null;
    selectedAccounts.clear(); selectedBatchBusy = false;
    taskOpenSequence++; accountTaskSequence++; selectedAccountTasks = null; selectedAccountTasksError = false;
    toasts.clear();
    closeQuickWake();
    closeAliasDialog();
    for (const state of statusOperations.values()) {
      if (['reading', 'checking', 'saving', 'verifying'].includes(state.phase)) { state.phase = state.sent ? 'unknown' : 'error'; state.message = state.sent ? message('account_status_unknown') : '读取已中断，请重新核实 CPA 目录。'; }
    }
    errorLimits.clear();
    generation++; connected = false; connecting = false; key = '';
    renderCallerKeys();
    clearTimeout(pollTimer); clearTimeout(connectRetryTimer); clearTimeout(filterTimer); clearTimeout(historyTimer);
    historySequence++; historyDetailSequence++;
    historyData = null; historySelected = null; historyJob = null; historyLoading = false; historyPolling = false; historyDetailLoading = false; historyDetailPolling = false; historyError = ''; historyDetailError = '';
    historyDetailOpener = null; clearHistoryCopy();
    for (const controller of controllers) controller.abort();
    controllers.clear(); queryBusy.clear(); pending.clear();
    refreshing = false; refreshQueued = false; refreshForceQueued = false; updatingAccounts = false; syncing = false; settingsLoading = false; settingsSaving = false; settingsNeedsVerification = false; savingRule = null;
    if (modelSaving) { modelConflict = true; modelNeedsVerification = true; }
    modelLoading = false; modelPolling = false; modelSaving = false; modelConfirmation = '';
    if (generationSubmitting && generationIntent) generationUnconfirmed = true;
    generationSubmitting = false; generationReading = false;
    if (wakeSaving) { wakeConflict = true; wakeNeedsVerification = true; }
    if (manualWake.submitting && manualWake.intent) manualWake.unconfirmed = true;
    if (schedulingBusy) { schedulingNeedsVerification = true; schedulingDirty = true; }
    schedulingRead++; resetRead++; schedulingBusy = false; schedulingLoading = false;
    routingAccountsSequence++; routingAccountsLoading = false; routingAccountsBlocking = false; routingAccounts = null; routingKnownAccounts.clear(); clearTimeout(routingAccountTimer);
    $('routing-account-source').value = 'login';
    routingObserved = []; routingObservedPage = 1;
    wakeConsentRequested = false;
    wakeLoading = false; wakePolling = false; wakeSaving = false; wakeSavingEnabled = null; manualWake.submitting = false; manualWake.reading = false; wakeJobsLoading = false; wakeHistoryRevision = -1;
    $('wake-settings-consent').checked = false; $('wake-overview-consent').checked = false; $('wake-manual-consent').checked = false;
    generationCatalogSequence++; generationCatalog = null; generationCatalogLoading = false; generationCatalogError = '';
    clearModelCatalog('wake'); clearModelCatalog('generation');
    $('generation-account-options').replaceChildren();
    ruleMessage('');
    $('login-section').hidden = false;
    setText('auto-status', '尚未连接');
    $('auto-status').dataset.state = 'offline';
    setText('metric-status', '未连接'); setText('metric-status-detail', '网页已断开 · 后台不受影响'); controls();
    for (const button of document.querySelectorAll('.account-query')) button.disabled = true;
    for (const button of document.querySelectorAll('.task-open')) button.disabled = true;
    renderHistory();
  }
  function signOut(text) {
    stop(); $('auto-login').checked = false;
    if (!saveLogin(context, base)) notice('浏览器无法清除自动登录记录，请在浏览器设置中清除此站点的数据。', 'warning');
    setConnection(text);
  }
  async function api(path, options = {}, management = false) {
    if (!key) throw Object.assign(new Error('unauthorized'), {code: 'unauthorized'});
    const current = generation, controller = new AbortController();
    controllers.add(controller);
    const cancel = () => controller.abort();
    if (options.signal?.aborted) controller.abort();
    options.signal?.addEventListener?.('abort', cancel, {once: true});
    let timedOut = false;
    const deadline = setTimeout(() => { timedOut = true; controller.abort(); }, 10000);
    try {
      const endpoint = management ? base.slice(0, -'/codex-window-refresh/v2'.length) : base;
      const response = await fetch(endpoint + path, {...options, headers: {'Authorization': 'Bearer ' + key, 'Accept': 'application/json', ...(options.body ? {'Content-Type': 'application/json'} : {}), ...(options.headers || {})}, credentials: 'omit', redirect: 'error', cache: 'no-store', signal: controller.signal});
      if (current !== generation) throw Object.assign(new Error('stale'), {code: 'stale'});
      if (response.status === 401 || response.status === 403) {
        signOut('认证失效，请重新连接');
        throw Object.assign(new Error('unauthorized'), {code: 'unauthorized', status: response.status});
      }
      const data = management ? await boundedManagementJSON(response) : await response.json();
      if (current !== generation) throw Object.assign(new Error('stale'), {code: 'stale'});
      if (!response.ok) throw Object.assign(new Error('request_failed'), {code: typeof data?.error === 'string' && Object.hasOwn(codes, data.error) ? data.error : 'network', status: response.status});
      if (data === null || typeof data !== 'object' || Array.isArray(data)) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
      if (management && path === '/codex-api-key') return codexProviderAccounts(data);
      rememberDisplayIdentities(data); applyDisplayPrivacy(document.documentElement);
      return data;
    } catch (error) {
      if (error.code) throw error;
      throw Object.assign(new Error('request_failed'), {code: timedOut ? 'timeout' : 'network'});
    } finally { clearTimeout(deadline); controllers.delete(controller); options.signal?.removeEventListener?.('abort', cancel); }
  }
  function badge(label, kind) {
    const span = element('span', 'status-badge ' + kind);
    span.append(element('span', 'status-dot'), document.createTextNode(label)); return span;
  }
  function renderQuota(quota, name) {
    const view = windowView(quota, name), cell = element('div', 'quota-cell');
    if (view.percent !== null) {
      const line = element('div', 'quota-line'), progress = element('progress', 'quota-progress' + (view.percent < 20 ? ' low' : ''));
      progress.max = 100; progress.value = view.percent;
      progress.setAttribute('aria-label', (name === 'five_hour' ? '五小时' : '周') + '剩余 ' + view.percent + '%');
      line.append(progress, element('span', 'quota-percent', Number(view.percent.toFixed(1)) + '%')); cell.append(line);
    } else cell.append(element('span', 'quota-amount', view.amount || '—'));
    if (quota?.[name]) {
      const source = element('small', 'quota-source sr-only', view.source + ' · ' + age(view.observedAt));
      cell.title = view.source + ' · ' + age(view.observedAt);
      if (view.reset) {
        const reset = element('small', 'quota-reset', view.reset);
        if (view.reset !== '窗口未启动') reset.dataset.resetAt = quota[name].ResetAt || '';
        cell.append(reset);
      }
      source.dataset.observedAt = view.observedAt || ''; source.dataset.quotaSource = view.source;
      cell.append(source);
    } else if (!view.amount) cell.append(element('small', 'quota-reset', '尚无额度数据'));
    return cell;
  }
  function renderAccounts() {
    const rows = [];
    const ordered = accountsData;
    for (const account of ordered) {
      const row = element('tr', 'account-row'), name = element('td', 'account-name');
      row.dataset.renderKey = 'account:' + account.id;
      row.dataset.selected = String(activePage === 'accounts' && selectedAccountID === account.id);
      const selection = element('td', 'account-selection'), checkbox = element('input', 'account-select');
      checkbox.type = 'checkbox'; checkbox.checked = selectedAccounts.has(account.id); checkbox.disabled = !connected || selectedBatchBusy;
      checkbox.setAttribute('aria-label', '选择账号 ' + account.id);
      checkbox.onchange = function () { if (this.checked) selectedAccounts.add(account.id); else selectedAccounts.delete(account.id); controls(); };
      selection.append(checkbox);
      const identityLabel = element('button', 'account-identity', account.id); identityLabel.type = 'button'; identityLabel.title = account.id;
      identityLabel.onclick = () => openAccountDetail(account.id);
      name.append(identityLabel, element('small', 'account-secondary', maskedAccount(account.id)));
      const aliasButton = element('button', 'text-button account-alias', '编辑别称'); aliasButton.type = 'button'; aliasButton.dataset.accountAliasId = account.id; aliasButton.dataset.renderKey = 'alias';
      aliasButton.setAttribute('aria-label', '编辑账号 ' + account.id + ' 的浏览器别称'); aliasButton.onclick = function () { openAliasDialog(account.id, this); }; name.append(aliasButton);
      const state = statusOperations.get(account.id);
      const status = element('td'), value = state?.phase === 'confirmed' && state.disabled ? {label: '已禁用', kind: 'disabled'} : state?.phase === 'confirmed' && !state.disabled && account.status === 'disabled' ? {label: 'CPA 已启用 · 等待同步', kind: 'unavailable'} : presentation?.accountView(account, Date.now()) || accountStatus(account);
      const stateBadge = badge(value.label, value.kind); stateBadge.dataset.accountStateId = account.id; status.append(stateBadge);
      status.title = (account.status_observed_at ? 'CPA 状态：' + age(account.status_observed_at) + '同步。' : '') + (value.description || (value.kind === 'attention' ? '额度状态来自最近一次额度观测；重置或恢复需重新核实，不以本地倒计时自动恢复正常。' : '后台定时同步 CPA 账号状态。'));
      const five = element('td'), weekly = element('td'), observed = element('td'), action = element('td');
      five.append(renderQuota(account.quota, 'five_hour')); weekly.append(renderQuota(account.quota, 'weekly'));
      const observedAge = element('span', 'observed-age', age(account.observed_at)); observedAge.dataset.observedAt = account.observed_at || '';
      observed.append(observedAge);
      const accountKey = 'account:' + account.id;
      const button = element('button', 'account-query', queryBusy.has(accountKey) ? '提交中…' : unresolved.has(accountKey) ? '核实查询' : '查询');
      button.type = 'button'; button.disabled = !connected || queryBusy.has(accountKey);
      button.setAttribute('aria-label', '立即查询账号 ' + account.id); button.onclick = () => submitQuery(account.id);
      const buttons = element('div', 'account-buttons');
      const wakeButton = element('button', 'account-query account-wake', '立即唤醒'); wakeButton.type = 'button';
      wakeButton.dataset.wakeAccount = account.id; wakeButton.dataset.accountStatus = account.status;
      wakeButton.dataset.renderKey = 'wake'; button.dataset.renderKey = 'query';
      wakeButton.setAttribute('aria-busy', String(quickWakeBlocked(account.id)));
      wakeButton.title = '后台先检查最新额度与窗口；窗口未开启且符合条件时唤醒，已有窗口则跳过。';
      wakeButton.setAttribute('aria-label', '立即唤醒账号 ' + account.id); wakeButton.onclick = () => startQuickWake(account.id);
      const enabled = typeof state?.disabled === 'boolean' ? !state.disabled : state?.before ? !state.before.disabled : account.status !== 'disabled';
      const statusButton = element('button', 'account-status-switch');
      const statusTrack = element('span', 'account-status-track'); statusTrack.setAttribute('aria-hidden', 'true');
      statusButton.append(statusTrack, element('span', 'account-status-label', state?.phase === 'unknown' ? '状态待核实' : enabled ? 'CPA 已启用' : 'CPA 已禁用'));
      statusButton.type = 'button'; statusButton.dataset.accountStatusId = account.id; statusButton.dataset.renderKey = 'cpa-status'; statusButton.dataset.state = state?.phase || 'idle';
      statusButton.setAttribute('aria-busy', String(['reading', 'checking', 'saving', 'verifying'].includes(state?.phase)));
      statusButton.setAttribute('role', 'switch'); statusButton.setAttribute('aria-checked', String(enabled));
      statusButton.setAttribute('aria-label', (state?.phase === 'unknown' ? 'CPA 状态未知，仅可只读核实' : enabled ? 'CPA 已启用，点击禁用，不发送模型' : 'CPA 已禁用，点击启用，可能恢复额度消耗') + '：' + account.id);
      statusButton.disabled = !connected || statusBusy() || !independentAuthFile(account) || account.status === 'removed';
      statusButton.title = independentAuthFile(account) ? '真实修改 CPA 认证文件状态；启用可能恢复业务及自动任务的额度消耗，禁用不发送模型。' : '虚拟子账号、运行时或配置密钥不能独立启停；不会修改其父级凭据。';
      statusButton.onclick = function () { return toggleAccountStatus(account.id); };
      const menu = element('details', 'account-menu'), more = element('summary', 'account-more', '…'), menuItems = element('div', 'account-menu-items');
      more.setAttribute('aria-label', '账号更多操作：' + account.id);
      const detailButton = element('button', 'text-button', '查看账号详情'); detailButton.type = 'button'; detailButton.onclick = () => openAccountDetail(account.id);
      menuItems.append(detailButton, aliasButton); menu.append(more, menuItems);
      buttons.append(statusButton, button, wakeButton, menu); action.append(buttons);
      if (['queued', 'running'].includes(account.pending_query?.phase)) action.append(queueAnnotation(account.pending_query, 'query-pending'));
      row.append(selection, name, five, weekly, status, observed, action); rows.push(row);
    }
    if (!accountsData.length) {
      const row = element('tr'), cell = element('td', 'empty-state', connected ? ($('accounts-search').value || $('accounts-filter').value !== 'all' ? '没有符合条件的账号' : '尚无账号，后台将自动同步 CPA') : '连接 CPA 后显示真实账号额度');
      cell.colSpan = 7; row.append(cell); rows.push(row);
    }
    updateChildren($('accounts'), rows);
    const total = overviewData?.dashboard?.total ?? accountsData.length;
    setText('accounts-count', connected ? String(total) : '—');
    setText('accounts-page-info', accountsData.length ? '显示 ' + (pageStart + 1) + '–' + (pageStart + accountsData.length) + '，共 ' + (filteredTotal ?? overviewData?.dashboard?.total ?? '—') + ' 个账号' : '共 ' + (connected ? filteredTotal ?? total : '—') + ' 个账号');
    if ($('account-select-all')) { $('account-select-all').checked = !!accountsData.length && accountsData.every(account => selectedAccounts.has(account.id)); $('account-select-all').indeterminate = accountsData.some(account => selectedAccounts.has(account.id)) && !$('account-select-all').checked; $('account-select-all').disabled = !connected || selectedBatchBusy || !accountsData.length; }
    renderAccountDetail(); renderAccountTabs();
    if ($('account-pages')) {
      const current = previousCursors.length + 1, buttons = [];
      for (let index = 1; index <= current; index++) {
        const button = element('button', 'button button-small', String(index)); button.type = 'button'; button.setAttribute('aria-label', '账号第 ' + index + ' 页');
        if (index === current) button.setAttribute('aria-current', 'page');
        button.disabled = !connected || updatingAccounts;
        button.onclick = async () => {
          if (!connected || updatingAccounts || index === current) return;
          cursor = index === 1 ? '' : previousCursors[index - 1]; previousCursors = previousCursors.slice(0, index - 1); pageStart = (index - 1) * PAGE_SIZE;
          try { await accounts(); } catch (error) { report(error); }
        }; buttons.push(button);
      }
      if (nextCursor) { const button = element('button', 'button button-small', String(current + 1)); button.type = 'button'; button.disabled = !connected || updatingAccounts; button.onclick = () => $('next').onclick(); buttons.push(button); }
      updateChildren($('account-pages'), buttons);
    }
    controls();
  }
  function openAccountDetail(id) {
    if (!id) return;
    selectedAccountID = id;
    selectedAccountTasks = null;
    selectedAccountTasksError = false;
    if (activePage !== 'accounts') navigate('accounts');
    renderAccounts();
    if (connected) void loadAccountTasks(id);
    if (connected) void loadSelectedAccount().catch(report);
    if (connected && !schedulingSaved && !schedulingLoading) void loadScheduling().then(renderAccountDetail).catch(report);
    if (connected && !resetData) void loadResetCards().then(renderAccountDetail).catch(report);
  }
  async function loadSelectedAccount() {
    const id = selectedAccountID;
    if (!connected || !id || accountsData.some(account => account.id === id)) return;
    const current = generation, resource = 'account-detail:' + id, sequence = views.begin(resource);
    const data = await api(overviewData?.capabilities?.compact_panel_reads ? '/accounts?account_id=' + encodeURIComponent(id) : '/accounts?search=' + encodeURIComponent(id) + '&limit=100');
    if (current !== generation || selectedAccountID !== id || !views.accept(resource, sequence, data)) return;
    if (!Array.isArray(data.accounts)) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
    const account = data.accounts.find(item => item.id === id);
    if (account) routingKnownAccounts.set(id, account);
    else routingKnownAccounts.delete(id);
    renderAccountDetail();
  }
  async function loadAccountTasks(id = selectedAccountID) {
    if (!connected || !id) return;
    const current = generation, sequence = ++accountTaskSequence, view = views.begin('account-tasks:' + id);
    try {
      const exact = overviewData?.capabilities?.compact_panel_reads;
      const data = await api('/task-history?' + (exact ? 'account_id=' : 'search=') + encodeURIComponent(id) + '&limit=10');
      if (current !== generation || sequence !== accountTaskSequence || id !== selectedAccountID) return;
      validateTaskHistoryPage(data);
      if (!views.accept('account-tasks:' + id, view, data)) return;
      selectedAccountTasks = exact ? data.records : data.records.filter(task => task.account_id === id); selectedAccountTasksError = false; renderAccountDetail();
    } catch (error) { if (current === generation && sequence === accountTaskSequence && id === selectedAccountID) { selectedAccountTasksError = true; renderAccountDetail(); } }
  }
  function renderAccountDetail() {
    const root = $('account-detail');
    if (!root) return;
    const account = accountsData.find(item => item.id === selectedAccountID) || routingKnownAccounts.get(selectedAccountID);
    root.hidden = activePage !== 'accounts' || !account;
    const slot = $('accounts-page-slot'); if (slot) slot.classList.toggle('with-detail', !root.hidden);
    if (root.hidden) return;
    const rows = [], heading = element('div', 'account-detail-heading');
    heading.append(element('h2', '', '账号详情'));
    const close = element('button', 'text-button', '×'); close.type = 'button'; close.setAttribute('aria-label', '关闭账号详情');
    close.onclick = () => { selectedAccountID = ''; renderAccounts(); }; heading.append(close); rows.push(heading);
    const displayedState = presentation?.accountView(account, Date.now()) || accountStatus(account);
    const detailBadge = badge(displayedState.label, displayedState.kind); detailBadge.dataset.accountStateId = account.id;
    const identity = element('div', 'detail-section'); identity.append(element('h3', 'account-detail-name', account.id), element('p', 'account-secondary', maskedAccount(account.id)), detailBadge);
    const state = statusOperations.get(account.id), enabled = typeof state?.disabled === 'boolean' ? !state.disabled : account.status !== 'disabled';
    const switchRow = element('div', 'summary-row'), toggle = element('button', 'account-status-switch');
    toggle.type = 'button'; toggle.setAttribute('role', 'switch'); toggle.setAttribute('aria-checked', String(enabled)); toggle.setAttribute('aria-label', 'CPA 账号状态：' + account.id);
    toggle.append(element('span', 'account-status-track'), element('span', '', state?.phase === 'unknown' ? '只读核实' : enabled ? '已启用' : '已禁用'));
    toggle.disabled = !connected || statusBusy() || !independentAuthFile(account); toggle.onclick = () => toggleAccountStatus(account.id);
    switchRow.append(element('span', 'muted', 'CPA 账号状态'), toggle); identity.append(switchRow); rows.push(identity);
    const actions = element('div', 'account-detail-actions');
    const query = element('button', 'button button-primary', '查询额度'); query.type = 'button'; query.disabled = !connected || queryBusy.has('account:' + account.id); query.onclick = () => submitQuery(account.id);
    const wake = element('button', 'button button-outline', '立即唤醒'); wake.type = 'button'; wake.dataset.wakeAccount = account.id; wake.setAttribute('aria-busy', String(quickWakeBlocked(account.id))); wake.onclick = () => startQuickWake(account.id);
    actions.append(query, wake); rows.push(actions);
    const quota = element('section', 'detail-section detail-quota'); quota.append(element('h3', '', '额度概况'));
    for (const [key, label] of [['five_hour', '五小时剩余'], ['weekly', '周额度剩余']]) { const row = element('div', 'detail-quota-row'); row.append(element('strong', '', label), renderQuota(account.quota, key)); quota.append(row); }
    quota.append(element('p', 'field-help', '观测来源：' + sourceText(account.quota?.source) + ' · 数据更新：' + age(account.observed_at))); rows.push(quota);
    const plan = account.quota?.plan_type;
    if (account.quota) quota.append(element('p', 'field-help', '套餐识别：' + (plan === 'pro' ? 'Pro 系列' : plan === 'other' ? '其他套餐' : '未获取套餐信息')));
    if (displayedState.description) quota.append(element('p', 'field-help quota-status-explanation', displayedState.description));
    const cards = resetData?.accounts?.find(item => item.account_id === account.id || item.id === account.id), cardSection = element('section', 'detail-section');
    cardSection.append(element('h3', '', '重置卡'), element('p', '', cards ? '可用 ' + (cards.available_count ?? cards.summary?.available_count ?? cards.credits?.availableCount ?? '未知') + ' 张' : '尚无已观测卡片详情'));
    const cardLink = element('button', 'text-button', '查看详情 →'); cardLink.type = 'button'; cardLink.onclick = () => navigate('cards'); cardSection.append(cardLink); rows.push(cardSection);
    const projects = presentation?.matchingProjects(account.id, schedulingSaved?.config) || [], projectSection = element('section', 'detail-section');
    projectSection.append(element('h3', '', '首选项目')); const chips = element('div', 'detail-projects');
    for (const project of projects) chips.append(element('span', 'count-badge', project));
    if (!projects.length) chips.append(element('span', 'muted', schedulingSaved ? '未设为项目首选账号' : '正在读取项目匹配'));
    projectSection.append(chips); rows.push(projectSection);
    const related = (selectedAccountTasks || []).slice(0, 2), taskSection = element('section', 'detail-section'); taskSection.append(element('h3', '', '最近任务'));
    for (const task of related) { const button = element('button', 'overview-task-row text-button', (task.type === 'wake' ? '窗口唤醒' : '额度查询') + ' · ' + historyStatus(task).label); button.type = 'button'; button.onclick = () => openTaskRecord(task); taskSection.append(button); }
    if (selectedAccountTasksError) taskSection.append(element('p', 'muted', '最近任务读取失败，稍后自动重试'));
    else if (!related.length) taskSection.append(element('p', 'muted', selectedAccountTasks === null ? '正在读取相关任务' : '暂无最近任务记录'));
    rows.push(taskSection);
    const alias = element('button', 'text-button detail-footer', '编辑本地别称'); alias.type = 'button'; alias.onclick = function () { openAliasDialog(account.id, this); }; rows.push(alias);
    updateChildren(root, rows);
  }
  function renderAccountTabs() {
    const data = overviewData?.dashboard, current = $('accounts-filter')?.value || 'all';
    const counts = {all: data?.total, available: data?.quota_available ?? data?.capacity, usable: data?.quota_available ?? data?.capacity, quota_exhausted: data?.quota_exhausted, attention: data?.unknown_enabled, quota_unknown: data?.unknown_enabled, disabled: data?.disabled};
    for (const node of document.querySelectorAll('[data-account-count]')) setLiveText(node, counts[node.dataset.accountCount] ?? '—');
    for (const button of document.querySelectorAll('[data-account-filter]')) { const filter = {available: 'usable', attention: 'quota_unknown'}[button.dataset.accountFilter] || button.dataset.accountFilter; button.classList.toggle('active', filter === current); button.setAttribute('aria-pressed', String(filter === current)); }
  }
  function updateTimes() {
    for (const node of document.querySelectorAll('[data-account-state-id]')) {
      const account = accountsData.find(account => account.id === node.dataset.accountStateId), state = account && statusOperations.get(account.id);
      if (!account || state?.phase === 'confirmed' && (state.disabled || account.status === 'disabled')) continue;
      const value = presentation?.accountView(account, Date.now()) || accountStatus(account);
      setLiveText(node, value.label);
      if (node.className !== 'status-badge ' + value.kind) node.className = 'status-badge ' + value.kind;
    }
    for (const node of document.querySelectorAll('[data-reset-at]')) setLiveText(node, resetText(node.dataset.resetAt));
    for (const node of document.querySelectorAll('[data-observed-at]')) setLiveText(node, (node.dataset.quotaSource ? node.dataset.quotaSource + ' · ' : '') + age(node.dataset.observedAt));
    for (const node of document.querySelectorAll('[data-queue-phase]')) setLiveText(node, queueText({phase: node.dataset.queuePhase, scheduled_at: node.dataset.scheduledAt, trigger: node.dataset.trigger, hold_reason: node.dataset.holdReason}));
  }
  function scheduleClock() {
    clearTimeout(timeTimer);
    if (!connected || document.hidden) return;
    timeTimer = setTimeout(() => { updateTimes(); scheduleClock(); }, 1000);
  }
  function queueAnnotation(query, className = 'queue-time') {
    const node = element('small', className, queueText(query));
    node.dataset.queuePhase = query.phase; node.dataset.scheduledAt = query.scheduled_at || '';
    node.dataset.trigger = query.trigger || ''; node.dataset.holdReason = query.hold_reason || '';
    const at = timestamp(query.scheduled_at);
    if (Number.isFinite(at)) node.title = '后台计划时间：' + new Date(at).toLocaleString('zh-CN', {hour12: false});
    return node;
  }
  function taskElement(job, detailed = false, phase = displayedJobPhase(job)) {
    const item = element('article', 'task-item'), heading = element('div', 'task-heading');
    item.dataset.renderKey = 'query:' + (job.job_id || job.id);
    heading.append(element('strong', '', job.account_id || job.target || '全部账号'), badge(phaseNames[phase] || '状态未知', phase === 'failed' ? 'attention' : ['queued', 'blocked'].includes(phase) ? 'unavailable' : 'available'));
    const counts = jobCounts(job);
    const waiting = jobWaiting(job);
    const description = (triggerNames[job.trigger] || (job.account_id || job.target ? '单账号额度查询' : '批量额度查询')) + (detailed ? ' · 成功 ' + counts.completed + ' / 失败 ' + counts.failed + ' / 共 ' + counts.total : ' · ' + counts.completed + ' / ' + counts.total + (counts.failed ? ' · 失败 ' + counts.failed : '')) + (Number.isInteger(waiting) ? ' · 等待 ' + waiting : '');
    const time = element('small', 'task-time', age(job.updated_at || job.created_at)); time.dataset.observedAt = job.updated_at || job.created_at || '';
    item.append(heading, element('p', 'task-description', description), time);
    if (['queued', 'blocked', 'running'].includes(job.phase) && (job.scheduled_at || job.hold_reason)) item.append(queueAnnotation({...job, phase: waiting > 0 ? 'queued' : phase}));
    if (job.error_code && ['failed', 'unknown'].includes(job.phase)) item.append(taskErrorDetails(job.error_code, job));
    const failed = Array.isArray(job.items) ? job.items.filter(result => ['failed', 'unknown'].includes(result.phase)) : [];
    if (failed.length) {
      const errors = element('details', 'task-results task-errors'); errors.dataset.renderKey = 'errors';
      errors.append(element('summary', '', (job.item_page && counts.total > 20 ? '本页逐账号错误详情 · ' : '逐账号错误详情 · ') + failed.length + ' 个账号'));
      const id = job.job_id || job.id, limit = errorLimits.get(id) || 20;
      for (const result of failed.slice(0, limit)) errors.append(taskErrorDetails(result.error_code || 'quota_query_failed', {...job, phase: result.phase}, result.account_id));
      if (failed.length > limit) {
        const more = element('button', 'text-button', '显示更多错误（剩余 ' + (failed.length - limit) + ' 个）'); more.type = 'button'; more.dataset.renderKey = 'more-errors';
        more.onclick = () => { errorLimits.delete(id); errorLimits.set(id, limit + 20); if (errorLimits.size > 64) errorLimits.delete(errorLimits.keys().next().value); if (activePage === 'history') renderHistoryDetail(); else renderTasks(); };
        errors.append(more);
      }
      item.append(errors);
    }
    if (detailed && Array.isArray(job.items)) {
      const details = element('details', 'task-results');
      details.dataset.renderKey = 'results';
      const failedOnly = job.item_status === 'failed';
      details.append(element('summary', '', failedOnly ? '失败账号 · ' + counts.failed + ' 个账号' : '逐账号结果 · ' + counts.total + ' 个账号'));
      for (const result of job.items.slice(0, 20)) {
        const row = element('p', 'task-description', (result.account_id || '账号') + ' · ' + (phaseNames[result.phase] || '状态未知') + (result.error_code ? ' · ' + message(result.error_code) : ''));
        if (['queued', 'running'].includes(result.phase)) row.append(queueAnnotation(result));
        else if (triggerNames[result.trigger]) row.append(element('small', 'task-description', ' · ' + triggerNames[result.trigger]));
        details.append(row);
      }
      if (job.item_page && (failedOnly || counts.total > 20 && counts.failed > 0)) {
        const filter = element('button', 'text-button', failedOnly ? '查看全部账号' : '只看失败账号');
        filter.type = 'button'; filter.disabled = !connected || historyDetailLoading;
        filter.onclick = () => readHistoryDetail(false, 1, failedOnly ? '' : 'failed');
        details.append(filter);
      }
      const pages = Math.ceil((failedOnly ? counts.failed : counts.total) / 20);
      if (job.item_page && pages > 1) {
        for (const [label, page] of [['上一页', job.item_page - 1], ['下一页', job.item_page + 1]]) {
          const button = element('button', 'text-button', label);
          button.type = 'button'; button.dataset.renderKey = label; button.disabled = !connected || historyDetailLoading || page < 1 || page > pages;
          button.onclick = () => readHistoryDetail(false, page);
          details.append(button);
        }
        details.append(element('small','muted','第 ' + job.item_page + ' / ' + pages + ' 页'));
      } else if (job.items.length > 20) details.append(element('small', 'muted', '仅展示前 20 个账号结果'));
      item.append(details);
    } else if (detailed && (job.job_id || job.id)) {
      const button = element('button', 'task-open', job.error_code || job.failed ? '查看逐账号结果与错误详情' : '查看逐账号结果'); button.type = 'button'; button.disabled = !connected;
      button.dataset.renderKey = 'open';
      button.onclick = () => openJob(job.job_id || job.id); item.append(button);
    }
    if (!detailed && (job.error_code || job.failed || failed.length) && (job.job_id || job.id)) {
      const button = element('button', 'text-button', '查看错误详情'); button.type = 'button'; button.disabled = !connected;
      button.dataset.renderKey = 'open-errors'; button.onclick = () => openJob(job.job_id || job.id); item.append(button);
    }
    return item;
  }
  function historyDate(raw, full = false) {
    return Number.isFinite(timestamp(raw)) ? new Date(raw).toLocaleString('zh-CN', full ? {hour12: false} : {month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false}) : '—';
  }
  function resetHistory() {
    clearTimeout(historyTimer); historySequence++; historyDetailSequence++;
    historyData = null; historySelected = null; historyJob = null; historyLoading = false; historyPolling = false; historyDetailLoading = false; historyDetailPolling = false; historyError = ''; historyDetailError = '';
    historyDetailOpener = null; clearHistoryCopy();
    renderHistory();
  }
  function historyTrigger(record) { return triggerNames[record.trigger] || wakeReasons[record.trigger] || record.trigger || '未记录'; }
  function historySource(record) { return {manual: '手动', automatic: '自动'}[record.source] || '未记录'; }
  function historyKind(record) { return record.type === 'wake' ? '模型唤醒' : record.trigger === 'manual_batch' ? '批量查询' : '额度查询'; }
  function historyTarget(record) { return record.account_id || (record.type === 'query' && Number.isSafeInteger(record.total) && record.total > 0 ? '目标 ' + record.total + ' 个账号' : '批量账号'); }
  function historyMetadata(record, job) {
    if (!job || job.job_id !== record.job_id || job.instance_id !== record.instance_id || !Number.isSafeInteger(job.view_revision) || job.view_revision < record.view_revision) return record;
    return {...record, ...job, status: record.type === 'query' ? displayedJobPhase(job) : job.phase};
  }
  function historyResult(record) {
    const status = record.status || record.phase;
    if (status === 'skipped') return '正常跳过：' + skippedReason(record);
    if (record.type === 'query' && ['queued', 'blocked', 'running'].includes(status)) {
      const querying = record.counts ? record.counts.querying : Array.isArray(record.items) ? record.items.filter(item => item.phase === 'running').length : record.querying;
      const waiting = jobWaiting(record), parts = [];
      if (Number.isSafeInteger(querying) && querying >= 0) parts.push('执行中 ' + querying);
      if (Number.isSafeInteger(waiting) && waiting >= 0) parts.push('排队中 ' + waiting);
      parts.push(queueText({...record, phase: status === 'queued' || waiting > 0 ? 'queued' : record.phase || status}));
      return parts.join(' · ');
    }
    const outcomes = {window_verified: '窗口启动已核实', window_already_active: '已有活动窗口，未发送', wake_rule_disabled: '自动唤醒规则已关闭'};
    if (record.type === 'wake' && Object.hasOwn(outcomes, record.error_code)) return outcomes[record.error_code];
    if (record.error_code) return message(record.error_code);
    if (record.hold_reason) return holdNames[record.hold_reason] || wakeHoldText(record.hold_reason);
    if (status === 'unknown') return '执行结果待核实，禁止重发';
    const counts = record.counts || record;
    if (record.type === 'query' && Number.isSafeInteger(counts.total) && counts.total > 0 && Number.isSafeInteger(counts.completed) && Number.isSafeInteger(counts.failed)) return counts.completed + ' 成功 / ' + counts.failed + ' 失败';
    if (status === 'completed') return record.type === 'wake' ? '后台记录执行完成' : '额度查询已完成';
    if (status === 'skipped') return '后台已跳过，查看详情';
    if (status === 'cancelled') return '后台已取消';
    return historyStatus(record).label;
  }
  function renderHistoryDetail() {
    const record = historySelected, body = $('history-detail-body');
    $('history-detail-close').disabled = !record;
    $('history-verify').disabled = !connected || !record;
    setAttribute($('history-verify'), 'aria-busy', historyDetailLoading);
    $('history-copy').disabled = !record;
    const job = historyJob, metadataRecord = record ? historyMetadata(record, job) : null, status = metadataRecord?.status || metadataRecord?.phase;
    $('history-detail-safety').hidden = status !== 'unknown';
    setText('history-detail-message', historyDetailLoading ? '正在只读核实原任务，不发送模型请求…' : historyDetailError ? '详情读取失败：' + historyDetailError + '。已保存的详情仍可查看。' : record ? '只读展示原任务；核实仅重新读取记录，不查询上游额度，也不发送模型请求。' : '');
    if (!record) { updateChildren(body, [element('p', 'empty-state', '选择一条任务，查看只读执行元数据与真实记录。')]); return; }
    const content = element('div', 'history-detail-content'); content.dataset.renderKey = record.id;
    const identity = element('div', 'history-detail-identity'), symbol = element('span', 'metric-icon blue');
    const graphic = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); graphic.setAttribute('class', 'icon'); graphic.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use'); use.setAttribute('href', record.type === 'wake' ? '#icon-wake' : '#icon-database'); graphic.append(use); symbol.append(graphic);
    const description = element('div'), heading = element('h3', '', historyKind(metadataRecord)), state = historyStatus({status});
    heading.append(badge(state.label, state.kind)); description.append(heading, element('p', '', historyTarget(metadataRecord)), element('p', 'muted', record.job_id)); identity.append(symbol, description);
    const metadata = element('dl', 'history-metadata');
    const fields = [['来源', historySource(metadataRecord)], ['触发规则', historyTrigger(metadataRecord)], ['模型', metadataRecord.model || '未记录'], ['计划时间', historyDate(metadataRecord.scheduled_at, true)], ['创建时间', historyDate(metadataRecord.created_at, true)], ['开始时间', historyDate(metadataRecord.started_at, true)], ['结束时间', historyDate(metadataRecord.finished_at, true)], ['最近更新', historyDate(metadataRecord.updated_at, true)], ['执行耗时', historyDuration(metadataRecord)], ['当前阶段', (record.type === 'wake' ? wakePhases[status] : phaseNames[status]) || status || '未知'], ['执行结果', historyResult(metadataRecord)]];
    for (const [label, value] of fields) metadata.append(element('dt', '', label), element('dd', '', value));
    content.append(identity, metadata);
    const trail = element('section', 'history-detail-section'), timeline = element('ol', 'history-timeline');
    trail.append(element('h3', '', '执行轨迹'));
    const events = [[metadataRecord.created_at, '任务创建记录'], [metadataRecord.scheduled_at, '后台计划时间（不代表实际执行）'], [metadataRecord.started_at, '已记录开始执行'], [job?.response?.recorded_at, '已保存响应记录'], [metadataRecord.updated_at, '最近更新 · ' + ((record.type === 'wake' ? wakePhases[status] : phaseNames[status]) || '未知阶段')]].filter(([at]) => Number.isFinite(timestamp(at))).sort((first, second) => timestamp(first[0]) - timestamp(second[0]));
    for (const [at, label] of events) { const entry = element('li'), time = element('time', '', new Date(at).toLocaleTimeString('zh-CN', {hour12: false})); time.setAttribute('datetime', at); time.title = historyDate(at, true); entry.append(time, element('span', '', label)); timeline.append(entry); }
    trail.append(timeline, element('p', 'history-timeline-note', '仅展示后台真实时间字段，不补造中间步骤。未记录起止时间时，不计算执行耗时；发送或响应完成不代表窗口已启动。')); content.append(trail);
    if (job && record.type === 'query') {
      const results = element('section', 'history-detail-section'); results.dataset.renderKey = 'query-results'; results.append(element('h3', '', '逐账号执行结果'), taskElement({...job, ...metadataRecord}, true, status)); content.append(results);
    } else if (job && record.type === 'wake') {
      const response = element('section', 'history-detail-section'); response.dataset.renderKey = 'wake-results'; response.append(element('h3', '', status === 'skipped' ? '正常跳过原因' : '响应与错误'));
      if (['failed', 'unknown'].includes(status)) response.append(taskErrorDetails(metadataRecord.error_code || (status === 'unknown' ? 'wake_outcome_unknown' : 'wake_request_rejected'), {...job, ...metadataRecord}, '', 'wake'));
      if (status === 'skipped') response.append(element('p', 'muted', skippedReason(metadataRecord)));
      else if (job.response) response.append(wakeResponseDetails(job.response));
      else response.append(element('p', 'muted', '后台未保存模型响应记录；不推断是否发送或返回了什么内容。'));
      content.append(response);
    }
    updateChildren(body, [content]);
  }
  function fitHistoryDetail() {
    const panel = $('history-detail');
    if (activePage !== 'history' || panel.hidden || !panel.getBoundingClientRect || !panel.style?.setProperty || context.matchMedia?.('(max-width: 1100px)').matches) return;
    const viewport = context.visualViewport?.height || context.innerHeight;
    if (!Number.isFinite(viewport)) return;
    const height = Math.max(280, Math.floor(viewport - Math.max(16, panel.getBoundingClientRect().top) - 16)) + 'px';
    if (panel.style.getPropertyValue('--history-detail-height') !== height) panel.style.setProperty('--history-detail-height', height);
  }
  function renderHistory() {
    const data = historyData, stats = data?.stats, pagination = data?.pagination;
    const count = name => Number.isSafeInteger(stats?.[name]) && stats[name] >= 0 ? stats[name] : null;
    const metric = (name, value) => setText('history-' + name, value === null ? '—' : String(value));
    metric('today', count('today')); metric('completed', count('completed'));
    metric('active', count('running') !== null && count('queued') !== null ? count('running') + count('queued') : null);
    metric('attention', count('failed') !== null && count('unknown') !== null ? count('failed') + count('unknown') : null);
    setText('history-today-detail', stats ? '自动 ' + (count('today_automatic') ?? '—') + ' · 手动 ' + (count('today_manual') ?? '—') : '等待后台统计');
    setText('history-active-detail', '执行中 ' + (count('running') ?? '—') + ' · 排队中 ' + (count('queued') ?? '—'));
    setText('history-attention-detail', '失败 ' + (count('failed') ?? '—') + ' · 结果未知 ' + (count('unknown') ?? '—'));
    for (const button of document.querySelectorAll('[data-history-status]')) setAttribute(button, 'aria-pressed', button.dataset.historyStatus === historyFilters.status);
    for (const node of document.querySelectorAll('[data-history-count]')) { const name = node.dataset.historyCount; const value = count(name === 'all' ? 'total' : name) ?? stats?.by_status?.[name]; if (node.textContent !== String(value ?? '—')) node.textContent = String(value ?? '—'); }
    setText('history-count', pagination ? pagination.total + ' 条' : '— 条');
    setText('history-message', !connected ? '连接后读取后台持久任务记录。' : historyError ? '任务记录暂不可用：' + historyError + '。' + (data ? '以下为上次成功读取的记录，非最新数据。' : '未以总览中的局部任务代替全部历史。') : historyLoading ? '正在读取后台持久任务记录…' : '仅展示后台持久记录；自动刷新不执行查询或唤醒。');
    $('history-message').dataset.error = String(!!historyError);
    const rows = (data?.items || []).map(record => {
      const row = element('tr'); row.dataset.renderKey = record.id; row.dataset.selected = String(historySelected?.id === record.id);
      const task = element('td'); task.append(element('strong', '', historyKind(record)), element('small', '', historyTarget(record)));
      const source = element('td'), sourceTag = element('span', 'history-source', historySource(record)); sourceTag.dataset.source = record.source; source.append(sourceTag, element('span', 'history-rule', historyTrigger(record)));
      const scheduled = element('td', 'history-time', historyDate(record.scheduled_at)); scheduled.title = historyDate(record.scheduled_at, true);
      const status = element('td'), state = historyStatus(record); status.append(badge(state.label, state.kind));
      const action = element('td'), button = element('button', 'text-button', '详情'); button.type = 'button'; button.dataset.renderKey = 'open'; button.disabled = !connected; button.setAttribute('aria-label', '查看任务 ' + record.job_id + ' 详情'); button.setAttribute('aria-pressed', String(historySelected?.id === record.id)); button.onclick = function () { selectHistory(record, null, this); }; action.append(button);
      row.append(task, source, scheduled, status, element('td', '', historyResult(record)), element('td', '', historyDuration(record)), action); return row;
    });
    if (!rows.length) { const row = element('tr'), cell = element('td', 'empty-state', historyError ? '任务记录不可用，请刷新重试' : historyLoading ? '正在读取任务记录…' : connected ? '没有符合筛选条件的持久任务' : '连接后查看后台持久记录'); cell.colSpan = 7; row.append(cell); rows.push(row); }
    updateChildren($('history-list'), rows);
    const page = pagination?.page || historyFilters.page, totalPages = pagination?.pages || 0;
    setText('history-page-info', pagination ? pagination.total ? '显示 ' + ((page - 1) * pagination.limit + 1) + '–' + ((page - 1) * pagination.limit + data.items.length) + ' 条，共 ' + pagination.total + ' 条' : '共 0 条记录' : '尚无任务数据');
    $('history-previous').disabled = !connected || !pagination || page <= 1;
    $('history-next').disabled = !connected || !pagination || page >= totalPages;
    $('history-refresh').disabled = !connected;
    setAttribute($('history-refresh'), 'aria-busy', historyLoading);
    const pages = [...new Set([1, page - 1, page, page + 1, totalPages].filter(value => value > 0 && value <= totalPages))].sort((first, second) => first - second), buttons = [];
    for (const [index, value] of pages.entries()) {
      if (index && value > pages[index - 1] + 1) buttons.push(element('span', 'muted', '…'));
      const button = element('button', 'button button-small', String(value)); button.type = 'button'; button.dataset.renderKey = 'page:' + value; button.disabled = !connected; button.setAttribute('aria-label', '任务第 ' + value + ' 页'); if (value === page) button.setAttribute('aria-current', 'page'); button.onclick = () => changeHistoryPage(value); buttons.push(button);
    }
    updateChildren($('history-pages'), buttons); renderHistoryDetail(); fitHistoryDetail();
  }
  async function loadHistory(background = false) {
    if (!connected) return;
    const current = generation, sequence = ++historySequence, query = historyQuery(historyFilters), view = views.begin('task-history');
    historyLoading = !background || !historyData; historyPolling = true; renderHistory();
    try {
      const data = await api(query);
      if (current !== generation || sequence !== historySequence) return;
      validateTaskHistoryPage(data);
      if (data.instance_id !== views.instance) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
      data.items = data.records.map(record => ({...record, instance_id: data.instance_id, view_revision: data.view_revision, id: record.type + ':' + record.job_id}));
      data.pagination = {page: data.page, limit: data.limit, total: data.total, pages: data.limit > 0 ? Math.ceil(data.total / data.limit) : 0};
      data.stats = {...data.summary, total: data.status_counts.all, by_status: data.status_counts};
      if (!Array.isArray(data.items) || !data.pagination || ![data.pagination.page, data.pagination.limit, data.pagination.total, data.pagination.pages].every(Number.isSafeInteger) || data.pagination.page < 1 || data.pagination.limit < 1 || data.pagination.total < 0 || data.pagination.pages < 0 || !data.stats || data.items.some(record => !record || typeof record.id !== 'string' || typeof record.job_id !== 'string' || !['query', 'wake'].includes(record.type))) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
      if (!views.accept('task-history', view, data)) return;
      historyData = data; historyError = ''; historyFilters.page = data.pagination.page;
      if (historySelected) { const record = data.items.find(item => item.id === historySelected.id); if (record && record.view_revision >= historySelected.view_revision) historySelected = record; }
    } catch (error) {
      if (current !== generation || sequence !== historySequence || error.code === 'stale') return;
      historyError = error.status === 404 ? '当前接入层尚未提供任务记录接口，请升级并重启 CPA 接入层' : message(error.code);
    } finally { if (current === generation && sequence === historySequence) { historyLoading = false; historyPolling = false; renderHistory(); } }
  }
  async function readHistoryDetail(background = false, page = historyJob?.item_page || 1, status = historyJob?.item_status || '') {
    const record = historySelected;
    if (!connected || !record) return;
    const current = generation, sequence = ++historyDetailSequence, resource = 'history-detail:' + record.id, view = views.begin(resource);
    historyDetailLoading = !background || !historyJob; historyDetailPolling = true; renderHistoryDetail();
    try {
      const data = await api(record.type === 'wake' ? '/wake-jobs?job_id=' + encodeURIComponent(record.job_id) : jobDetailPath(record.job_id, page, status));
      if (current !== generation || sequence !== historyDetailSequence || historySelected?.id !== record.id) return;
      if (record.type === 'wake') validateWakeJob(data, record.job_id); else validateQueryJob(data, record.job_id);
      if (data.instance_id !== views.instance || historySelected.instance_id && historySelected.instance_id !== data.instance_id) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
      if (!views.accept(resource, view, data)) return;
      historyJob = record.type === 'wake' ? acceptWakeTask(data) : data; historyDetailError = '';
      if (record.type === 'wake') renderManualWake();
    } catch (error) { if (current === generation && sequence === historyDetailSequence && error.code !== 'stale') historyDetailError = message(error.code); }
    finally { if (current === generation && sequence === historyDetailSequence) { historyDetailLoading = false; historyDetailPolling = false; renderHistoryDetail(); } }
  }
  function selectHistory(record, job = null, opener = document.activeElement) {
    if (historySelected?.id !== record.id) { historyDetailSequence++; historyJob = null; historyDetailError = ''; clearHistoryCopy(); }
    if (historySelected?.id !== record.id || record.view_revision >= historySelected.view_revision) historySelected = record;
    if (job) historyJob = job;
    historyDetailOpener = opener;
    renderHistory(); if (!job) void readHistoryDetail();
    if (context.matchMedia?.('(max-width: 1100px)').matches) {
      $('history-detail-title').scrollIntoView({block: 'start'});
      $('history-detail-title').focus({preventScroll: true});
    }
  }
  function changeHistoryPage(page) { if (!connected || historyLoading) return; historyFilters.page = page; void loadHistory(); }
  function changeHistoryFilter(immediate = false) {
    clearTimeout(historyTimer); historySequence++; historyLoading = false;
    Object.assign(historyFilters, {search: $('history-search').value, type: $('history-kind').value, source: $('history-source').value, trigger: $('history-trigger').value, date: $('history-date').value, limit: Number($('history-page-size').value), page: 1});
    if (immediate) void loadHistory(); else historyTimer = setTimeout(() => { if (connected) void loadHistory(); }, 250);
  }
  function clearHistoryCopy() {
    historyCopySequence++;
    $('history-copy-fallback').hidden = true; $('history-copy-value').value = '';
  }
  async function copyHistoryID() {
    if (!historySelected) return;
    const record = historySelected, current = generation, sequence = ++historyCopySequence;
    const stillSelected = () => current === generation && sequence === historyCopySequence && historySelected?.id === record.id;
    if (context.isSecureContext && typeof context.navigator?.clipboard?.writeText === 'function') {
      try {
        await context.navigator.clipboard.writeText(record.job_id);
        if (stillSelected()) { clearHistoryCopy(); notice('已复制任务 ID。'); }
        return;
      } catch {}
    }
    if (!stillSelected()) return;
    $('history-copy-fallback').hidden = false; $('history-copy-value').value = record.job_id;
    $('history-copy-value').focus(); $('history-copy-value').select();
  }
  function jobDetailPath(id, page = 1, status = '') {
    return '/jobs?job_id=' + encodeURIComponent(id) + (overviewData?.capabilities?.compact_panel_reads ? '&page=' + page + (status === 'failed' ? '&status=failed' : '') : '');
  }
  async function openJob(id) {
    if (!connected) return;
    const current = generation, resource = (overviewData?.capabilities?.compact_panel_reads ? 'job-open:' : 'job:') + id, sequence = views.begin(resource), opener = document.activeElement, openSequence = ++taskOpenSequence, navigation = navigationEpoch;
    try {
      const job = await api(jobDetailPath(id));
      if (current !== generation || openSequence !== taskOpenSequence || navigation !== navigationEpoch) return;
      validateQueryJob(job, id);
      if (job.instance_id !== views.instance || !views.accept(resource, sequence, job)) return;
      if (job.view_revision >= (pending.get(id)?.view_revision ?? 0)) pending.set(id, job);
      recordsPage = 'tasks'; navigate('history');
      selectHistory({...job, id: 'query:' + id, type: 'query', source: ['manual_single', 'manual_batch'].includes(job.trigger) ? 'manual' : job.trigger ? 'automatic' : '', status: displayedJobPhase(job)}, job, opener);
    } catch (error) { if (current === generation || error.code === 'unauthorized') report(error); }
  }
  async function openRecordedTask(id, kind) {
    if (!['wake', 'model_wake'].includes(kind)) {
      if (['generation', 'prompt_generation'].includes(kind)) { navigate('models'); notice('可在模型与提示词页面核实候选生成任务。', 'info'); return; }
      if (kind === 'reset' || kind === 'reset_card') { navigate('cards'); return; }
      return openJob(id);
    }
    if (!connected) return;
    const current = generation, openSequence = ++taskOpenSequence, navigation = navigationEpoch;
    try {
      const job = await api('/wake-jobs?job_id=' + encodeURIComponent(id));
      if (current !== generation || openSequence !== taskOpenSequence || navigation !== navigationEpoch || job.instance_id !== views.instance) return;
      validateWakeJob(job, id);
      acceptWakeTask(job); renderManualWake();
      const record = {job_id: id, account_id: job.account_id, type: 'wake', source: job.reason === 'manual' ? 'manual' : 'automatic', trigger: job.reason, phase: job.phase, status: ['checking', 'prepared', 'sending', 'verifying'].includes(job.phase) ? 'running' : job.phase, created_at: job.created_at, updated_at: job.updated_at, model: job.model || '', error_code: job.error_code, hold_reason: job.hold_reason};
      recordsPage = 'tasks'; navigate('history', false); selectHistory({...record, id: 'wake:' + id, instance_id: views.instance, view_revision: job.view_revision || 0}, job);
    } catch (error) { if (current === generation) report(error); }
  }
  function recentJobs() {
    const jobs = new Map([...(overviewData?.dashboard?.recent_jobs || []), ...(overviewData?.dashboard?.active_jobs || [])].map(job => [job.job_id || job.id, job]));
    for (const [id, job] of pending) jobs.set(id, {...jobs.get(id), ...job});
    return [...jobs.values()].sort((first, second) => (timestamp(second.created_at) || 0) - (timestamp(first.created_at) || 0));
  }
  function renderTasks() {
    const jobs = recentJobs(), active = jobs.filter(job => !['completed', 'failed', 'cancelled'].includes(job.phase));
    const latest = active[0];
    setText('job', latest ? (phaseNames[displayedJobPhase(latest)] || '查询任务') + ' · ' + (latest.account_id || latest.target || '全部账号') : '查询额度不发送模型请求');
    if (presentation && overviewTaskData) { renderDashboard(); return; }
    updateChildren($('tasks'), active.length ? active.slice(0, 3).map(job => taskElement(job)) : [element('div', 'empty-state', connected ? '暂无执行中的任务' : '连接后查看后台任务')]);
    setText('tasks-count', Math.max(active.length, overviewData?.dashboard?.tasks?.active || 0) + ' 项');
  }
  function renderEvents() {
    const events = overviewData?.dashboard?.recent_events || [], rows = [];
    for (const event of events.slice(0, 3)) {
      const item = element('div', 'event-item'), at = timestamp(event.at || event.created_at);
      item.dataset.renderKey = event.id || event.kind + ':' + (event.job_id || event.account_id || rows.length);
      const time = element('time', 'event-time', Number.isFinite(at) ? new Date(at).toLocaleTimeString('zh-CN', {hour12: false}) : '—');
      let detail;
      if (event.kind === 'inventory_sync' || event.kind === 'inventory') detail = event.phase === 'unavailable' ? 'CPA 账号同步失败，后台正在重试' : 'CPA 同步完成，账号状态已更新';
      else if (event.kind === 'model_wake') detail = (event.account_id || '模型唤醒') + ' · ' + (event.phase === 'skipped' ? '唤醒已跳过 · ' + skippedReason(event) : wakePhases[event.phase] || event.detail || '唤醒状态已更新');
      else if (event.phase) detail = (event.account_id || '批量查询') + ' · ' + (phaseNames[event.phase] || '查询任务');
      else detail = event.detail || event.message || '后台状态已更新';
      item.append(time, element('span', 'event-dot'), element('span', 'event-description', detail)); rows.push(item);
    }
    if (!events.length) rows.push(element('div', 'empty-state', connected ? '暂无最近事件' : '连接后显示真实事件'));
    updateChildren($('recent-events'), rows);
  }
  function renderOverview() {
    const data = overviewData, stats = data?.dashboard, ready = data?.inventory?.status === 'ready' && data?.activity?.connected !== false;
    setText('metric-status', ready ? '运行中' : connected ? '等待 CPA' : '未连接');
    setText('metric-status-detail', ready ? '后台独立运行' : connected ? '保留已保存数据' : '请连接管理接口');
    setText('metric-total', stats ? String(stats.total) : '—');
    setText('metric-total-detail', stats ? (stats.normal ?? stats.available) + ' 正常 · ' + stats.disabled + ' 禁用 · ' + (stats.quota_exhausted || 0) + ' 额度耗尽 · ' + (stats.quota_restricted || 0) + ' 额度受限 · ' + stats.unavailable + ' 暂不可用' : '等待同步账号');
    if (!presentation) setText('metric-capacity', stats ? stats.capacity + ' / ' + stats.available : '— / —');
    setText('metric-capacity-detail', stats ? '已核实可用窗口 · ' + (stats.unknown_quota || 0) + ' 待核实' : '等待额度观测');
    setText('metric-errors', stats ? String(stats.errors + (data.last_error ? 1 : 0)) : '—');
    setText('metric-errors-detail', stats?.errors || data?.last_error ? '查看诊断详情' : stats ? '当前无已报告异常' : '等待后台数据');
    setText('last-updated', data?.inventory?.last_success_at ? age(data.inventory.last_success_at) + '同步 CPA' : '尚未同步 CPA');
    if (data) {
      setText('inventory', ready ? (data.inventory.status_refresh_interval_seconds ? '开关操作后立即通知同步，每 ' + data.inventory.status_refresh_interval_seconds + ' 秒检查 CPA 状态变化，每 ' + (data.inventory.refresh_interval_seconds || 30) + ' 秒完整核实身份；' : '账号状态每 ' + (data.inventory.refresh_interval_seconds || 30) + ' 秒同步 CPA；') + '页面关闭后继续。额度查询按已保存规则执行。' : 'CPA 账号同步尚未就绪；后台会自动重试，保留已保存结果。');
      const automatic = data.capabilities?.automatic_quota_query === true, randomized = data.capabilities?.randomized_quota_query === true;
      setText('feature-note', (automatic ? '查询开关即改即存。' : '自动查询尚未接入。') + (automaticWakeSupported() ? '自动唤醒开关直接保存；开启前须确认模型额度消耗。详细规则在唤醒页独立保存。' : '当前后台尚未提供自动模型唤醒。'));
      setText('account-query-note', randomized ? '单账号立即查询 · 批量按账号随机延迟，后台持久排队' : '单账号立即查询 · 批量查询由后台执行');
      setText('batch-query-note', randomized ? '每个账号由后台分别设置随机延迟，关闭页面后继续执行。' : '执行方式以当前后台能力及任务反馈为准。');
      setText('diagnostic-query-note', (automatic ? '自动额度查询已接入。' : '自动额度查询尚未接入。') + (randomized ? '批量及自动查询按账号随机延迟。' : '') + (wakeExecutionSupported() ? '模型唤醒独立确认并按后台安全规则执行。' : '模型唤醒尚未接入。'));
    }
    renderSettings(); renderTasks(); renderEvents(); renderDiagnostics(); renderDashboard(); renderRuleSummaries();
  }
  function openTaskRecord(record) {
    recordsPage = 'tasks';
    navigate('history', false);
    selectHistory({...record, id: record.type + ':' + record.job_id, instance_id: views.instance, view_revision: overviewTaskData?.view_revision ?? 0});
  }
  function openTaskFilter(status = '', account = '') {
    recordsPage = 'tasks'; historyFilters.status = status; historyFilters.page = 1;
    historyFilters.search = account; $('history-search').value = account;
    navigate('history');
  }
  async function loadOverviewTasks() {
    if (!connected || overviewTaskLoading) return;
    const current = generation, sequence = views.begin('overview-tasks'); overviewTaskLoading = true;
    try {
      const data = await api('/task-history?status=running&limit=6');
      if (current !== generation) return;
      validateTaskHistoryPage(data);
      if (!views.accept('overview-tasks', sequence, data)) return;
      for (const record of data.records) if (record.type === 'wake') acceptWakeTask({...record, reason: record.trigger, instance_id: data.instance_id, view_revision: data.view_revision});
      renderManualWake();
      overviewTaskData = data; renderDashboard(); renderAccountDetail();
    } catch (error) { if (current === generation && error.code !== 'stale' && activePage === 'overview') setText('metric-running-detail', '任务记录暂不可用，保留上次状态'); }
    finally { if (current === generation) overviewTaskLoading = false; }
  }
  function renderDashboard() {
    if (!presentation) return;
    const value = presentation.overviewSummary(overviewData, overviewTaskData), stats = overviewData?.dashboard;
    const number = amount => amount === null ? '—' : String(amount);
    if ($('metric-capacity')) updateChildren($('metric-capacity'), [element('span', 'metric-main-number', number(value.usable)), element('span', 'metric-denominator', ' / ' + number(value.enabled))]);
    setText('metric-resetting', number(value.exhausted)); setText('metric-running', number(value.running)); setText('metric-attention', number(value.attention));
    setText('capacity-available', number(value.usable)); setText('capacity-exhausted', number(value.exhausted)); setText('capacity-unknown', number(value.other));
    setText('capacity-pool', stats ? '已确认活动窗口 ' + number(value.capacity) + ' · 已禁用 ' + stats.disabled : '等待账号同步');
    for (const [id, count] of [['capacity-bar-available', value.usable], ['capacity-bar-exhausted', value.exhausted], ['capacity-bar-unknown', value.other]]) {
      if ($(id)) { $(id).style.width = value.enabled > 0 && count !== null ? Math.max(0, Math.min(100, count / value.enabled * 100)) + '%' : '0%'; }
    }
    const five = stats?.five_hour_exhausted, weekly = stats?.weekly_exhausted;
    setText('metric-resetting-detail', Number.isInteger(five) && Number.isInteger(weekly) ? '五小时耗尽 ' + five + ' · 周额度耗尽 ' + weekly : '等待已耗尽窗口重置');
    setText('metric-running-detail', overviewTaskData ? '执行中 ' + overviewTaskData.status_counts.running + ' · 等待执行 ' + overviewTaskData.status_counts.queued : '读取额度查询与窗口核实任务');
    setText('metric-attention-detail', value.unknownTasks !== null && value.unknownAccounts !== null ? '未知结果 ' + value.unknownTasks + ' · 待核实账号 ' + value.unknownAccounts : '读取未知结果与账号观测');
    const tasks = (overviewTaskData?.records || []).filter(task => ['running', 'queued'].includes(task.status)), taskRows = [];
    for (const task of tasks.slice(0, 2)) {
      const row = element('button', 'overview-task-row'); row.type = 'button'; row.dataset.renderKey = task.type + ':' + task.job_id;
      const symbol = element('span', 'task-preview-icon'); symbol.append(icon(task.type === 'wake' ? 'send' : 'query'));
      const content = element('div', 'overview-task-copy');
      content.append(element('strong', '', task.type === 'wake' ? (task.account_id || '账号') + ' · 窗口唤醒' : task.account_id || '批量额度查询'));
      content.append(element('small', 'muted', task.type === 'wake' ? wakePhases[task.phase] || '等待核实' : task.total ? task.completed + ' / ' + task.total + ' 个账号已完成' : '等待后台查询'));
      row.append(symbol, content);
      if (task.type === 'query' && task.total > 0) {
        const progress = element('progress', 'task-preview-progress'); progress.max = task.total; progress.value = Math.min(task.total, Math.max(0, task.completed)); progress.setAttribute('aria-label', '已完成 ' + task.completed + ' / ' + task.total + ' 个账号'); row.append(progress);
      } else if (task.type === 'wake' && task.phase === 'verifying') {
        const progress = element('span', 'task-preview-progress'); progress.dataset.indeterminate = 'true'; progress.setAttribute('aria-label', '等待窗口核实'); row.append(progress);
      }
      row.append(badge(task.type === 'wake' && task.phase === 'verifying' ? '核实中' : task.status === 'queued' ? '等待执行' : '执行中', task.phase === 'verifying' ? 'attention' : 'available'));
      row.onclick = () => openTaskRecord(task); taskRows.push(row);
    }
    if ($('tasks') && overviewTaskData) updateChildren($('tasks'), taskRows.length ? taskRows : [element('p', 'empty-state', '暂无执行中的任务')]);
    if ($('account-recent-tasks')) {
      const records = (stats?.recent_jobs || []).filter(task => !selectedAccountID || (task.target || task.account_id) === selectedAccountID).slice(0, 3);
      updateChildren($('account-recent-tasks'), records.length ? records.map(task => {
        const row = element('button', 'overview-task-row'); row.type = 'button'; row.dataset.renderKey = task.id || task.job_id;
        const copy = element('div'); copy.append(element('strong', '', task.target || task.account_id || '批量额度查询'), element('small', 'muted', triggerNames[task.trigger] || '额度查询'));
        row.append(copy, badge(phaseNames[task.phase] || '待核实', task.phase === 'failed' ? 'attention' : 'available'), element('small', 'muted', age(task.updated_at))); row.onclick = () => openJob(task.id || task.job_id); return row;
      }) : [element('p', 'empty-state', '暂无相关额度查询记录')]);
    }
    if (value.running !== null) setText('tasks-count', value.running);
    const attention = [];
    const addAttention = (key, title, description, action, callback) => {
      const row = element('div', 'overview-attention-row'); row.dataset.renderKey = key;
      const text = element('div'); text.append(element('strong', '', title), element('small', 'muted', description));
      const button = element('button', 'text-button', action + ' →'); button.type = 'button'; button.onclick = callback; row.append(icon(key === 'accounts' ? 'clock' : 'info'), text, button); attention.push(row);
    };
    if (value.unknownTasks > 0) addAttention('unknown', value.unknownTasks + ' 个任务结果未知', '仅核实原任务，暂勿重复发送', '查看原任务', () => openTaskFilter('unknown'));
    if (value.unknownAccounts > 0) addAttention('accounts', value.unknownAccounts + ' 个账号额度待核实', '重新查询后更新已核实状态', '查看账号', () => { $('accounts-filter').value = 'quota_unknown'; navigate('accounts'); changeFilter(); });
    if (overviewData?.last_error) addAttention('backend', message(overviewData.last_error), '查看当前后台运行信息', '查看诊断', () => navigate('diagnostics'));
    if (overviewData?.inventory?.error_code) addAttention('inventory', 'CPA 账号同步尚未就绪', message(overviewData.inventory.error_code), '查看诊断', () => navigate('diagnostics'));
    setText('overview-attention-count', attention.length);
    if ($('overview-attention')) updateChildren($('overview-attention'), attention.length ? attention : [element('p', 'empty-state', connected ? value.attention === null ? '正在核实待办状态' : '暂无需要处理的事项' : '连接后显示需要处理的事项')]);
    renderAccountTabs();
  }
  function renderRuleSummaries() {
    const query = savedSettings?.config, wake = savedWakeSettings?.config, scheduling = schedulingSaved?.config;
    if ($('overview-automation')) {
      const rows = [];
      for (const [label, enabled, page, symbol] of [['额度查询', query ? query.automatic || query.on_five_hour_expiry || query.on_weekly_expiry : null, 'query', 'settings'], ['窗口唤醒', wake?.enabled, 'wake', 'send'], ['重置卡使用', scheduling ? scheduling.cards.enabled && scheduling.cards.auto_consume : null, 'cards', 'calendar']]) {
        const row = element('button', 'overview-rule-row'); row.type = 'button'; row.dataset.renderKey = page;
        const name = element('span', 'overview-rule-label'), state = element('span', 'overview-rule-state ' + (enabled === true ? 'rule-enabled' : 'muted'));
        name.append(icon(symbol), element('span', '', label)); state.append(element('span', 'status-dot' + (enabled === true ? ' available-dot' : '')), element('span', '', enabled === true ? '已开启' : enabled === false ? '未开启' : '待核实'));
        row.append(name, state); row.onclick = () => navigate(page); rows.push(row);
      }
      const row = element('button', 'overview-rule-row'); row.type = 'button'; row.dataset.renderKey = 'models';
      const name = element('span', 'overview-rule-label muted'); name.append(icon('message'), element('span', '', savedModelSettings?.config.default_model ? '模型与提示词已配置' : '模型与提示词'));
      row.append(name, element('span', '', '查看 →')); row.onclick = () => navigate('models'); rows.push(row);
      updateChildren($('overview-automation'), rows);
    }
    setText('query-state-label', !query ? '查询规则待核实' : query.automatic ? '自动查询已开启' : query.on_five_hour_expiry || query.on_weekly_expiry ? '到期补查已开启' : '自动查询未启用');
    if ($('query-rule-summary')) {
      const rows = [];
      for (const [label, value] of [['定期查询', query ? query.automatic ? '开启' : '关闭' : '—'], ['五小时到期补查', query ? query.on_five_hour_expiry ? '开启' : '关闭' : '—'], ['周额度到期补查', query ? query.on_weekly_expiry ? '开启' : '关闭' : '—'], ['随机延迟', query ? query.random_delay.min_seconds + '–' + query.random_delay.max_seconds + ' 秒' : '—'], ['排除时段', query?.excluded_hours.join('、') || '无']]) { const row = element('div', 'summary-row'); row.append(element('span', 'muted', label), element('strong', '', value)); rows.push(row); }
      updateChildren($('query-rule-summary'), rows);
    }
    if ($('query-queue')) {
      const rows = accountsData.filter(account => account.pending_query).slice(0, 3).map(account => { const row = element('div', 'summary-row'); row.dataset.renderKey = account.id; const copy = element('div'); copy.append(element('strong', '', account.id), queueAnnotation(account.pending_query)); row.append(copy); return row; });
      updateChildren($('query-queue'), rows.length ? rows : [element('p', 'empty-state', connected ? '当前账号页暂无排队查询' : '连接后读取查询队列')]);
    }
    if ($('wake-model-summary')) {
      const rows = [], config = savedModelSettings?.config;
      for (const [label, value] of [['默认模型', config?.default_model || '尚未配置'], ['提示词方式', config?.prompt_mode === 'random' ? '随机短句池' : '固定提示词']]) { const row = element('div', 'summary-row'); row.append(element('span', 'muted', label), element('strong', '', value)); rows.push(row); }
      if (config?.default_prompt) rows.push(element('p', 'prompt-preview', config.default_prompt.slice(0, 160)));
      const link = element('button', 'text-button', '编辑模型与提示词 →'); link.type = 'button'; link.onclick = () => navigate('models'); rows.push(link); updateChildren($('wake-model-summary'), rows);
    }
    setText('footer-version', overviewData?.version ? 'v' + overviewData.version.replace(/^v/, '') : 'V2');
    renderPreferences();
  }
  function renderDiagnostics() {
    const data = overviewData, inventory = data?.inventory;
    const rows = [
      ['后台版本', data?.version || '尚未连接'], ['接入层版本', data?.bridge_version || '—'],
      ['数据库版本', data?.schema_version ? 'schema ' + data.schema_version : '—'],
      ['账号状态检查', inventory?.status_refresh_interval_seconds ? inventory.status_refresh_interval_seconds + ' 秒 · 开关操作即时通知' : '—'],
      ['完整身份校验', inventory?.refresh_interval_seconds ? inventory.refresh_interval_seconds + ' 秒' : '—'],
      ['额度查询并发', data?.query_concurrency ? String(data.query_concurrency) : '—'],
      ['单账号查询超时', data?.query_timeout_seconds ? data.query_timeout_seconds + ' 秒' : '—'],
      ['任务保留', data?.retention ? data.retention.history_seconds / 86400 + ' 天 · 最多 ' + data.retention.terminal_jobs + ' 项' : '—']
    ];
    updateChildren($('diagnostics-content'), rows.map(([label, value]) => {
      const row = element('div', 'diagnostic-row'); row.dataset.renderKey = label; row.append(element('span', '', label), element('strong', '', value)); return row;
    }));
    if ($('diagnostic-capabilities')) updateChildren($('diagnostic-capabilities'), [
      ['额度查询', data?.capabilities?.quota_query], ['窗口唤醒', data?.capabilities?.model_execution],
      ['被动额度观测', data?.capabilities?.passive_quota], ['反重力候选生成', data?.capabilities?.prompt_generation_providers?.includes('antigravity')]
    ].map(([label, available]) => { const row = element('div', 'summary-row'); row.append(element('span', 'muted', label), badge(available === true ? '可用' : data ? '未提供' : '待核实', available === true ? 'available' : 'disabled')); return row; }));
    renderPreferences();
  }
  function renderPreferences() {
    renderCallerKeys();
    const theme = document.documentElement.getAttribute('data-theme');
    setText('preference-current-theme', '当前：' + ({light: '暖灰', white: '纯白', dark: '深色'}[theme] || '跟随系统'));
    for (const button of document.querySelectorAll('[data-display-mode]')) { button.classList.toggle('active', button.dataset.displayMode === displayPreference.mode); button.setAttribute('aria-pressed', String(button.dataset.displayMode === displayPreference.mode)); }
    if ($('host-theme-link')) $('host-theme-link').href = base.slice(0, -API.length) + '/management.html';
    if ($('preferences-aliases')) {
      const ids = [...new Set([...accountsData.map(account => account.id), ...Object.keys(displayPreference.aliases)])].slice(0, 2);
      const rows = ids.map(id => { const row = element('div', 'summary-row'); row.dataset.renderKey = id; const button = element('button', 'button button-outline', displayPreference.aliases[id] || '设置别称'); button.type = 'button'; button.onclick = function () { openAliasDialog(id, this); }; row.append(element('span', 'muted', maskedAccount(id)), button); return row; });
      updateChildren($('preferences-aliases'), rows.length ? rows : [element('p', 'field-help', '同步账号后可在此设置本地别称')]);
    }
    if ($('settings-connection')) {
      const rows = [], prefix = base.slice(0, -API.length);
      for (const [label, value] of [['管理地址', context.location.origin + prefix], ['认证方式', '复用 CPA 管理登录或本页输入'], ['连接状态', connected ? '已连接' : '未连接'], ['最近成功同步', overviewData?.inventory?.last_success_at ? historyDate(overviewData.inventory.last_success_at, true) : '—']]) { const row = element('div', 'summary-row'); row.append(element('span', 'muted', label), element('strong', '', value)); rows.push(row); }
      updateChildren($('settings-connection'), rows);
    }
  }
  async function accounts(reset = false, expectedRevision = accountsRevision, background = false) {
    const current = generation, sequence = views.begin('accounts'), filtersAt = filterSequence;
    const search = $('accounts-search').value.trim(), status = $('accounts-filter').value || 'all';
    let path = '/accounts?limit=' + PAGE_SIZE;
    const sort = $('accounts-sort')?.value;
    if (sort && sort !== 'default') path += '&sort=' + encodeURIComponent(sort);
    if (search) path += '&search=' + encodeURIComponent(search);
    if (status !== 'all') path += '&status=' + encodeURIComponent(status);
    const after = reset ? '' : cursor;
    if (after) path += '&after=' + encodeURIComponent(after) + '&revision=' + expectedRevision;
    if (!background) updatingAccounts = true;
    controls();
    try {
      const data = await api(path);
      if (current !== generation || filtersAt !== filterSequence) return;
      if (!Number.isSafeInteger(data.accounts_revision) || !Array.isArray(data.accounts) || data.accounts.some(account => typeof account.id !== 'string' || typeof account.status !== 'string')) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
      if (!views.accept('accounts', sequence, data)) return;
      if (reset) { cursor = ''; previousCursors = []; pageStart = 0; }
      if (Number.isInteger(data.offset)) pageStart = data.offset;
      accountsData = data.accounts; accountsRevision = data.accounts_revision; accountsViewRevision = data.view_revision; nextCursor = data.next_after || '';
      filteredTotal = Number.isInteger(data.filter_total) ? data.filter_total : Number.isInteger(data.total) ? data.total : null; renderAccounts();
    } catch (error) {
      if (current !== generation || filtersAt !== filterSequence || views.latest.get('accounts') !== sequence || error.code === 'stale') return;
      if (after && error.code === 'view_changed') return accounts(true);
      throw error;
    } finally { if (current === generation && filtersAt === filterSequence && views.latest.get('accounts') === sequence) { updatingAccounts = false; controls(); } }
  }
  async function overview() {
    const current = generation, sequence = views.begin('overview'), previous = views.instance;
    const data = await api('/overview');
    if (current !== generation || !views.accept('overview', sequence, data)) return null;
    if (!data.capabilities?.quota_query && !data.read_only) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
    if (previous && previous !== data.instance_id) { cursor = ''; nextCursor = ''; previousCursors = []; pageStart = 0; accountsRevision = -1; accountsViewRevision = -1; pending.clear(); wakeJobs = []; wakeHistoryRevision = -1; resetHistory(); void refreshCallerNames(); }
    overviewData = data;
    if (savedSettings && savedSettings.instance_id !== data.instance_id) {
      if (draftDirty()) settingsConflict = true;
      else { savedSettings = null; settingsBase = null; }
    }
    if (savedModelSettings && savedModelSettings.instance_id !== data.instance_id) {
      if (modelDirty()) modelConflict = true;
      else { savedModelSettings = null; modelBase = null; }
      renderModelSettings();
    }
    if (generationIntent && generationIntent.instance !== data.instance_id && !generationTask?.job_id && generationUnconfirmed) {
      generationUnknown = true; feedback('generation-message', '后台实例已更换，原生成任务可能已消耗额度；不会向新实例重发请求。', 'warning');
    }
    if (savedWakeSettings && savedWakeSettings.instance_id !== data.instance_id) {
      if (wakeDirty()) wakeConflict = true;
      else { savedWakeSettings = null; wakeBase = null; }
      $('wake-settings-consent').checked = false; $('wake-overview-consent').checked = false;
    }
    for (const state of wakeStates.values()) if (state.intent && state.intent.instance !== data.instance_id && !state.task?.job_id && state.unconfirmed) state.unknown = true;
    if (manualWake.intent && manualWake.intent.instance !== data.instance_id && !manualWake.task?.job_id && manualWake.unconfirmed) {
      manualWake.unknown = true; feedback('wake-manual-message', '后台实例已更换，原唤醒可能已消耗额度。禁止向新实例重发请求。', 'warning');
    }
    if (data.query_settings && settingsSupported()) applySettings({...data.query_settings, instance_id: data.instance_id, view_revision: data.view_revision});
    renderOverview(); return data;
  }
  async function pollJobSummaries() {
    const current = generation;
    const tracked = [...pending].filter(([,job]) => !['completed','failed','cancelled'].includes(job.phase));
    const fresh = new Map([...(overviewData.dashboard?.recent_jobs || []), ...(overviewData.dashboard?.active_jobs || [])].map(job => [job.id, job]));
    function accept(id, ticket, job, envelope) {
      if (current !== generation || !views.accept('job:' + id, ticket, envelope) || envelope.view_revision < (pending.get(id)?.view_revision ?? 0)) return;
      if (!job) { pending.delete(id); return; }
      pending.set(id, {...job, job_id: id, account_id: job.target, instance_id: envelope.instance_id, view_revision: envelope.view_revision});
      if (job.phase === 'failed') notice('查询任务已结束：' + message(job.error_code || 'quota_query_failed'), 'error');
    }
    const missing = [];
    for (const [id] of tracked) {
      const ticket = views.begin('job:' + id), job = fresh.get(id);
      if (validJobSummary(job)) accept(id, ticket, job, overviewData);
      else missing.push([id, ticket]);
    }
    // The management bridge accepts up to 256 bytes per query parameter.
    // Seven durable 32-character IDs fit in one read.
    async function readBatch(batch) {
      const ids = batch.map(([id]) => id);
      const data = await api('/jobs?kind=summaries&job_id=' + encodeURIComponent(ids.join(',')));
      if (current !== generation) return;
      if (data.instance_id !== views.instance || !Number.isSafeInteger(data.view_revision) || data.view_revision < 0 || !Array.isArray(data.jobs) || data.jobs.some(job => !validJobSummary(job) || !ids.includes(job.id))) throw Object.assign(new Error('invalid_response'), {code:'invalid_response'});
      const jobs = new Map(data.jobs.map(job => [job.id, job]));
      if (jobs.size !== data.jobs.length) throw Object.assign(new Error('invalid_response'), {code:'invalid_response'});
      for (const [id, ticket] of batch) accept(id, ticket, jobs.get(id), data);
    }
    const batches = [];
    for (let offset = 0; offset < missing.length; offset += 7) batches.push(readBatch(missing.slice(offset, offset + 7)));
    const results = await Promise.allSettled(batches);
    if (current !== generation) return;
    renderTasks();
    const failure = results.find(result => result.status === 'rejected');
    if (failure) throw failure.reason;
  }
  async function pollJobs() {
    if (overviewData?.capabilities?.compact_panel_reads) return pollJobSummaries();
    const failures = [];
    for (const [id, previous] of [...pending]) {
      if (['completed', 'failed', 'cancelled'].includes(previous.phase)) continue;
      const current = generation, resource = 'job:' + id, sequence = views.begin(resource);
      try {
        const job = await api('/jobs?job_id=' + encodeURIComponent(id));
        if (current !== generation || !views.accept(resource, sequence, job)) continue;
        pending.set(id, job);
        if (job.phase === 'failed') notice('查询任务已结束：' + message(job.error_code || job.items?.find(item => item.error_code)?.error_code || 'quota_query_failed'), 'error');
      } catch (error) {
        if (current !== generation || error.code === 'stale') return;
        if (error.status === 404 || error.status === 410) pending.delete(id); else failures.push(error);
      }
    }
    renderTasks();
    if (failures.length) throw failures[0];
  }
  async function refresh(forceAccounts = false) {
    if (!connected) return;
    if (refreshing) { refreshQueued = true; refreshForceQueued ||= forceAccounts; return; }
    const current = generation, errorAtStart = errorSequence; refreshing = true;
    try {
      do {
        forceAccounts ||= refreshForceQueued; refreshQueued = false; refreshForceQueued = false;
        const errorAtRead = forceAccounts ? errorSequence : errorAtStart;
        const data = await overview();
        if (current !== generation) return;
        if (!data) { if (refreshQueued && connected) continue; return; }
        const failures = [], reads = [];
        const needsConfig = (saved, revision) => forceAccounts || saved?.instance_id !== data.instance_id || saved.revision !== revision;
        const read = action => reads.push(Promise.resolve().then(() => {
          if (current === generation && connected) return action();
        }).catch(error => {
          if (current === generation && error.code !== 'stale') failures.push(error);
          else if (error.code === 'unauthorized') report(error);
        }));
        read(() => refreshConfirmedStatuses(!forceAccounts));
        if (!updatingAccounts && (forceAccounts || data.accounts_revision !== accountsRevision || data.view_revision !== accountsViewRevision)) {
          read(async () => { await accounts(forceAccounts || !cursor, data.accounts_revision, !forceAccounts && !syncing); if (activePage === 'accounts') await loadSelectedAccount(); });
        } else if (activePage === 'accounts') read(loadSelectedAccount);
        read(pollJobs);
        if (forceAccounts && activePage === 'keys') read(() => refreshCallerNames(true));
        read(loadOverviewTasks);
        if (activePage === 'accounts' && selectedAccountID) read(() => loadAccountTasks());
        // Scheduling and cards also display live observations outside the config revision.
        if (['scheduling', 'cards'].includes(activePage) || (activePage === 'overview' && needsConfig(schedulingSaved, data.scheduling_revision))) read(() => loadScheduling());
        if (activePage === 'cards') read(() => loadResetCards());
        if (activePage === 'scheduling' && !routingAccountsLoading) read(() => loadRoutingAccounts(false, true));
        if (activePage === 'history') {
          if (recordsPage === 'tasks') {
            if (!historyPolling) read(() => loadHistory(true));
            if (historySelected && !historyDetailPolling) read(() => readHistoryDetail(true));
          } else read(() => recordsPanel?.refresh());
        }
        if (wakeSettingsSupported() && wakeSettingsVisible() && needsConfig(savedWakeSettings, data.wake_settings_revision)) read(() => reloadWakeSettings());
        if (wakeExecutionSupported() && wakeHistoryNeeded() && (forceAccounts || wakeHistoryRevision !== data.wake_history_revision)) read(() => loadWakeJobs());
        if (activePage === 'wake' && !savedModelSettings) read(() => reloadModelSettings());
        for (const state of wakeStates.values()) if (state.task?.job_id && (wakeActive(state) || state.unknown)) read(() => readWakeJob(state.task.job_id));
        if (activePage === 'models') { ensureGenerationAccounts(); read(() => reloadModelSettings()); read(() => pollGeneration()); }
        await Promise.all(reads);
        if (current !== generation) return;
        updateTimes(); renderRuleSummaries(); renderDashboard();
        setText('auto-status', failures.length ? '部分数据待更新 · 自动重试' : '数据自动更新');
        setData($('auto-status'), 'state', failures.length ? 'degraded' : 'online');
        setConnection('独立后台已连接 · 页面自动更新');
        if (failures.length) report(failures[0]); else if (errorSequence === errorAtRead) clearError();
        forceAccounts = false;
      } while (refreshQueued && current === generation && connected);
    } catch (error) {
      if (error.code === 'stale') return;
      if (current === generation) {
        setText('auto-status', '连接中断 · 自动重试'); setData($('auto-status'), 'state', 'offline'); setConnection('后台连接中断，正在重试');
        setText('metric-status', '连接中断'); setText('metric-status-detail', '保留最后已知状态');
      }
      if (current === generation || error.code === 'unauthorized') report(error);
    } finally { if (current === generation) { refreshing = false; refreshQueued = false; refreshForceQueued = false; monitor(current); } }
  }
  function monitor(current) {
    clearTimeout(pollTimer);
    if (current !== generation || !connected || refreshing) return;
    const active = [...wakeStates.values()].some(state => wakeActive(state)) || wakeJobs.some(job => wakeActive({task: job})) || overviewTaskData?.status_counts.running > 0 || overviewTaskData?.status_counts.queued > 0 || recentJobs().some(job => !['completed', 'failed', 'cancelled'].includes(job.phase));
    pollTimer = setTimeout(async () => {
      if (current !== generation || !connected) return;
      await refresh();
      if (current === generation && connected) monitor(current);
    }, document.hidden ? 30000 : active ? 1500 : 5000);
  }
  async function connect(value, remember = $('auto-login').checked, persist = true) {
    stop(); views = new ViewTracker(); overviewData = null; accountsRevision = -1; accountsViewRevision = -1;
    if (typeof value !== 'string' || !value.trim() || /[\x00-\x1f\x7f]/.test(value)) { report({code: 'invalid_key'}); return; }
    key = value.trim(); $('key').value = ''; connecting = true; setConnection('正在连接 CPA'); controls();
    const current = generation;
    try {
      const data = await overview();
      if (current !== generation || !data) return;
      connected = true; connecting = false; $('login-section').hidden = true;
      if (persist && !saveLogin(context, base, remember ? key : '')) notice('已连接，但浏览器无法保存登录偏好；请允许站点存储后重新连接。', 'warning');
      setConnection('独立后台已连接 · 页面自动更新'); setText('auto-status', '数据自动更新'); setData($('auto-status'), 'state', 'online'); controls();
      void refreshCallerNames();
      scheduleClock();
      await Promise.all([refreshConfirmedStatuses(), accounts(true)]);
      if (current !== generation) return;
      const reads = [loadOverviewTasks()];
      if (wakeSettingsSupported() && wakeSettingsVisible()) reads.push(reloadWakeSettings());
      if (['overview', 'scheduling', 'cards'].includes(activePage)) reads.push(loadScheduling());
      if (activePage === 'cards') reads.push(loadResetCards());
      if (activePage === 'scheduling') reads.push(loadRoutingAccounts());
      if (wakeExecutionSupported() && wakeHistoryNeeded()) reads.push(loadWakeJobs());
      const results = await Promise.allSettled(reads);
      if (current !== generation) return;
      if (activePage === 'history') { if (recordsPage === 'tasks') await loadHistory(); else { recordsPanel?.setContext({connected, instanceId: views.instance || '', displayAccount}); recordsPanel?.show(recordsPage); } }
      if (activePage === 'query' && settingsSupported() && !savedSettings) await reloadSettings();
      if (activePage === 'models') { ensureGenerationAccounts(); await reloadModelSettings(); await pollGeneration(); }
      if (current !== generation) return;
      const failure = results.find(result => result.status === 'rejected');
      if (failure) report(failure.reason); else clearError();
      monitor(current);
    } catch (error) {
      if (current !== generation) { if (error.code === 'unauthorized') report(error); return; }
      if (current === generation && connected) { report(error); monitor(current); }
      else if (current === generation && (['network', 'timeout', 'backend_unavailable', 'bridge_unavailable', 'storage_unavailable'].includes(error.code) || error.status >= 500)) {
        setConnection('暂时无法连接 · 5 秒后自动重试'); setText('auto-status', '连接中断 · 自动重试');
        report(error);
        connectRetryTimer = setTimeout(() => {
          if (current === generation && !connected && !connecting) void connect(value, remember, persist);
        }, 5000);
      } else { stop(); setConnection('连接失败，请重新连接'); report(error); }
    } finally { if (current === generation) { connecting = false; controls(); } }
  }
  async function submitQuery(target = '') {
    const busyKey = target ? 'account:' + target : 'batch';
    if (!connected || queryBusy.has(busyKey)) return;
    queryBusy.add(busyKey); controls(); renderAccounts();
    const current = generation;
    try {
      let intent = unresolved.get(busyKey);
      if (!intent) {
        intent = {idempotency: requestID(context.crypto), body: JSON.stringify({kind: 'quota_query', account_id: target})};
        unresolved.set(busyKey, intent);
      }
      const options = {method: 'POST', headers: {'Idempotency-Key': intent.idempotency}, body: intent.body};
      let result;
      try { result = await api('/jobs', options); }
      catch (error) {
        if (current !== generation || !['network', 'timeout'].includes(error.code)) throw error;
        result = await api('/jobs', options);
      }
      if (current !== generation) return;
      if (typeof result.job_id !== 'string' || result.instance_id !== views.instance) throw Object.assign(new Error('write_unconfirmed'), {code: 'write_unconfirmed'});
      unresolved.delete(busyKey);
      views.barrier(); pending.set(result.job_id, {job_id: result.job_id, account_id: target, phase: 'queued', created_at: new Date().toISOString()});
      while (pending.size > 30) pending.delete(pending.keys().next().value);
      notice(target ? target + ' 的查询任务已提交，后台将立即处理，不添加随机延迟。' : overviewData?.capabilities?.randomized_quota_query ? '批量查询已提交，每个账号由后台随机延迟并持久排队，关闭页面不会取消。' : '批量查询已提交，由后台持续执行，关闭页面不会取消。');
      clearError(); renderTasks(); await refresh(); monitor(current);
    } catch (error) {
      if (current === generation || error.code === 'unauthorized') {
        if (['network', 'timeout', 'write_unconfirmed'].includes(error.code)) {
          report({code: 'write_unconfirmed'}); notice('再次点击查询会重试同一项任务，不会创建另一项查询任务。');
        } else report(error);
      }
    }
    finally { if (current === generation) { queryBusy.delete(busyKey); controls(); renderAccounts(); } }
  }
  async function syncInventory() {
    if (!connected || syncing) return;
    const current = generation; syncing = true; controls();
    try {
      await api('/sync', {method: 'POST'});
      if (current !== generation) return;
      views.barrier(); notice('已请求同步 CPA 账号清单与状态，不查询上游额度、不发送模型请求。');
      await refresh(); monitor(current);
    } catch (error) { if (current === generation || error.code === 'unauthorized') report(error); }
    finally { if (current === generation) { syncing = false; controls(); } }
  }

  const schedulingNumbers = {standby_query_percent: 'routing-standby', early_switch_percent: 'routing-switch', quota_max_age_seconds: 'routing-age', session_ttl_seconds: 'routing-session', max_inflight: 'routing-cap'};
  const cardNumbers = {expiry_seconds: 'cards-expiry', force_before_seconds: 'cards-force', min_used_percent: 'cards-used'};
  function routingEditable() { return connected && schedulingSaved?.instance_id === views.instance && !schedulingBusy && !schedulingLoading; }
  function syncRoutingProjectText() {
    routingProjectText = routingProjects.map(row => row.project + ' = ' + row.accounts.join(', ')).join('\n');
    $('routing-projects').value = routingProjectText;
  }
  function readRoutingProjectText() {
    const text = $('routing-projects').value;
    if (text === routingProjectText) return;
    const previous = new Map(routingProjects.map(row => [row.project, row]));
    routingProjects = text.split('\n').map(line => line.trim()).filter(Boolean).map(line => {
      const at = line.indexOf('='), project = (at > 0 ? line.slice(0, at) : line).trim(), old = previous.get(project);
      return {key: old?.key || ++routingProjectSerial, project, name: old?.name || '', directories: [...(old?.directories || [])], accounts: at > 0 ? line.slice(at + 1).split(',').map(id => id.trim()) : []};
    });
    if (!routingProjects.some(row => row.key === routingSelectedProject)) routingSelectedProject = routingProjects[0]?.key ?? null;
    routingProjectText = text;
  }
  function routingProjectChanged() {
    syncRoutingProjectText(); routingEditSequence++; schedulingDirty = true; schedulingError = ''; schedulingNotice = '';
    clearSchedulingValidation(); renderScheduling();
  }
  function renderRoutingProjects() {
    renderObservedProjects();
    const editor = $('routing-project-editor'), rows = [];
    const search = $('routing-project-search')?.value.trim().toLowerCase() || '';
    for (const project of routingProjects.filter(project => !search || (project.name || '').toLowerCase().includes(search) || project.project.toLowerCase().includes(search))) {
      const row = element('article', 'routing-project'); row.id = 'routing-project-row-' + project.key;
      row.dataset.renderKey = 'project:' + project.key; row.dataset.selected = String(project.key === routingSelectedProject);
      const select = element('button', 'routing-project-select'); select.type = 'button';
      select.append(element('strong', '', project.name || project.project || '未命名项目'), element('small', 'muted', project.accounts.length + ' 个首选账号'));
      select.setAttribute('aria-pressed', String(project.key === routingSelectedProject));
      select.onclick = () => { routingSelectedProject = project.key; renderScheduling(); };
      const remove = element('button', 'text-button routing-project-remove', '×'); remove.type = 'button'; remove.title = '删除项目'; remove.disabled = !routingEditable();
      remove.onclick = () => { if (!routingEditable()) return; routingProjects = routingProjects.filter(item => item.key !== project.key); if (routingSelectedProject === project.key) routingSelectedProject = routingProjects[0]?.key ?? null; routingProjectChanged(); };
      row.append(select, remove); rows.push(row);
    }
    updateChildren($('routing-project-list'), rows.length ? rows : [element('p', 'empty-state', '新增项目或从最近发现中选择一个项目')]);
    if (editor) {
      const project = routingProjects.find(row => row.key === routingSelectedProject), content = [];
      if (project) {
        content.push(element('h2', '', project.name || project.project || '新项目'));
        const fields = element('div', 'settings-grid');
        for (const [field, prefix, label, value] of [['name', 'alias', '项目名称', project.name || ''], ['project', 'name', '项目标识', project.project]]) {
          const wrapper = element('div'), input = element('input'), id = 'routing-project-' + prefix + '-' + project.key, title = element('label', 'field-label', label);
          input.id = id; input.value = value; input.type = 'text'; input.autocomplete = 'off'; title.setAttribute('for', id);
          if (routingInvalidFields.has(id)) input.setAttribute('aria-invalid', 'true');
          input.oninput = function () { project[field] = this.value; if (field === 'project') syncRoutingProjectText(); };
          wrapper.append(title, input); fields.append(wrapper);
        }
        content.push(fields);
        const directory = element('details', 'routing-directory-editor'), title = element('summary', '', '客户端目录（可选）'), input = element('textarea');
        input.id = 'routing-project-directories-' + project.key; input.rows = 2; input.value = project.directoryText ?? project.directories.join('\n'); input.placeholder = '每行一个客户端绝对路径';
        if (routingInvalidFields.has(input.id)) { input.setAttribute('aria-invalid', 'true'); directory.open = true; }
        input.oninput = function () { project.directoryText = this.value; project.directories = this.value.split('\n').map(value => value.trim()).filter(Boolean); syncRoutingProjectText(); };
        directory.append(title, input, element('p', 'field-help', '目录属于运行客户端的电脑，后台不会扫描客户端文件。')); content.push(directory);
      } else content.push(element('p', 'empty-state', '选择左侧项目后匹配首选账号'));
      updateChildren(editor, content);
    }
    $('routing-project-add').disabled = !routingEditable() || routingProjects.length >= 128;
    $('routing-map-import').disabled = !routingEditable();
    $('routing-map-export').disabled = !routingEditable() || schedulingDirty || schedulingConflict || schedulingNeedsVerification || !routingProjects.some(row => row.directories.length);
  }
  function renderObservedProjects() {
    const search = $('routing-observed-search').value.trim().toLowerCase();
    const filtered = routingObserved.filter(item => [item.name, item.project].some(value => value.toLowerCase().includes(search)));
    const pages = Math.max(1, Math.ceil(filtered.length / 10)); routingObservedPage = Math.min(routingObservedPage, pages);
    const rows = filtered.slice((routingObservedPage - 1) * 10, routingObservedPage * 10).map(item => {
      const row = element('article', 'routing-project'); row.dataset.renderKey = 'observed:' + item.project;
      const configured = routingProjects.find(project => project.project === item.project), heading = element('div', 'routing-project-heading');
      const choose = element('button', 'button button-outline', configured ? '调整首选账号' : '匹配账号'); choose.type = 'button';
      choose.disabled = !routingEditable() || !configured && routingProjects.length >= 128;
      choose.onclick = () => {
        if (!routingEditable()) return;
        let project = routingProjects.find(value => value.project === item.project);
        if (!project) {
          if (routingProjects.length >= 128) return;
          project = {key: ++routingProjectSerial, project: item.project, name: item.name, directories: [], accounts: []};
          routingProjects.push(project); routingSelectedProject = project.key; routingProjectChanged();
        } else { routingSelectedProject = project.key; renderScheduling(); }
        $('routing-project-row-' + project.key).scrollIntoView?.({block: 'nearest'});
        $('routing-account-title').scrollIntoView?.({block: 'nearest'});
      };
      heading.append(element('strong', '', configured?.name || item.name || '未命名目录'), choose);
      row.title = item.project;
      row.append(heading, element('p', 'field-help', age(item.last_seen) + (configured ? schedulingDirty ? ' · 已加入草稿' : ' · 已匹配' : '')));
      return row;
    });
    updateChildren($('routing-observed-list'), rows.length ? rows : [element('p', 'field-help', routingObserved.length ? '没有匹配的项目。' : '尚未观测到目录标识。请使用新版启动器发送一次 Codex 请求。')]);
    setText('routing-observed-page', '共 ' + filtered.length + ' 个项目 · 第 ' + routingObservedPage + '/' + pages + ' 页');
    $('routing-observed-previous').disabled = routingObservedPage <= 1;
    $('routing-observed-next').disabled = routingObservedPage >= pages;
  }
  $('routing-observed-search').oninput = () => { routingObservedPage = 1; renderObservedProjects(); };
  $('routing-observed-previous').onclick = () => { if (routingObservedPage > 1) { routingObservedPage--; renderObservedProjects(); } };
  $('routing-observed-next').onclick = () => { routingObservedPage++; renderObservedProjects(); };
  const routingByKey = () => $('routing-mode').value === 'api_key';
  function setKeyAccount(scope, id, checked) {
    if (!routingEditable() || !routingByKey() || callerKeysLoading || callerKeysError || scope !== routingSelectedScope) return;
    const ids = new Set(routingKeyAccounts.get(scope));
    if (checked) ids.add(id); else ids.delete(id);
    if (ids.size) routingKeyAccounts.set(scope, [...ids]); else routingKeyAccounts.delete(scope);
    routingEditSequence++; schedulingDirty = true; schedulingError = ''; schedulingNotice = '';
    clearSchedulingValidation(); renderScheduling();
  }
  function renderRoutingKeys() {
    const ready = connected && !callerKeysLoading && !callerKeysError && callerNamesSignature && schedulingSaved?.instance_id === views.instance;
    const keys = new Map();
    let unbound = 0;
    if (ready) {
      for (const {scope, name, maskedKey} of Object.values(callerKeys)) {
        keys.set(scope, {label: (name ? name + ' · ' : '') + maskedKey, active: true});
        if (!routingKeyAccounts.has(scope)) unbound++;
      }
      for (const scope of routingKeyAccounts.keys()) {
        if (!keys.has(scope)) keys.set(scope, {label: '清单中已缺失', active: false});
      }
    }
    const search = $('routing-key-search').value.trim().toLowerCase();
    const matches = [...keys].filter(([scope, key]) => !search || key.label.toLowerCase().includes(search) || scope.slice(0, 8).includes(search));
    const pages = Math.max(1, Math.ceil(matches.length / 10));
    if (ready) routingKeyPage = Math.min(routingKeyPage, pages);
    const page = matches.slice((routingKeyPage - 1) * 10, routingKeyPage * 10);
    if (ready && !page.some(([scope]) => scope === routingSelectedScope)) routingSelectedScope = page[0]?.[0] || '';
    const selected = keys.get(routingSelectedScope);
    $('routing-key-refresh').disabled = !connected || callerKeysLoading;
    $('routing-key-prev').disabled = !ready || routingKeyPage <= 1;
    $('routing-key-next').disabled = !ready || routingKeyPage >= pages;
    setText('routing-key-page', ready ? routingKeyPage + ' / ' + pages : '');
    const total = Object.keys(callerKeys).length;
    const summary = '共 ' + total + ' 个 Key' + (unbound ? ' · ' + unbound + ' 个未绑定，启用后将被拒绝' : total ? ' · 全部已绑定' : '');
    setText('routing-key-summary', !connected ? '连接后读取 Key 清单' : callerKeysError || (ready ? summary : '正在读取 Key 清单…'));
    const rows = page.map(([scope, key]) => {
      const count = routingKeyAccounts.get(scope)?.length || 0;
      const row = element('article', 'routing-project'), select = element('button', 'routing-project-select');
      row.dataset.renderKey = 'key:' + scope; row.dataset.selected = String(scope === routingSelectedScope);
      select.type = 'button'; select.setAttribute('aria-pressed', row.dataset.selected);
      select.append(element('strong', '', key.label), element('small', 'muted', '#' + scope.slice(0, 8) + ' · ' + (count ? count + ' 个绑定账号' : '未绑定')));
      select.onclick = () => { routingSelectedScope = scope; renderRoutingAccounts(); };
      row.append(select); return row;
    });
    updateChildren($('routing-key-list'), rows.length || !ready ? rows : [element('p', 'empty-state', search ? '没有匹配的 Key' : 'CPA 尚未配置 API Key')]);
    setText('routing-key-name', selected ? selected.label + ' · #' + routingSelectedScope.slice(0, 8) : '请选择 API Key');
    const accounts = selected ? routingKeyAccounts.get(routingSelectedScope) || [] : [];
    const scope = routingSelectedScope;
    const chips = accounts.map(id => {
      const chip = element('button', 'routing-account-chip'); chip.type = 'button';
      chip.append(element('span', '', displayAccount(id)), element('span', '', '×'));
      chip.setAttribute('aria-label', '解除绑定 ' + displayAccount(id));
      chip.onclick = () => setKeyAccount(scope, id, false);
      return chip;
    });
    updateChildren($('routing-key-accounts'), chips.length || !selected ? chips : [element('span', 'field-help', '未绑定账号，此 Key 的请求将被拒绝。')]);
    return selected && {scope, accounts, active: selected.active};
  }
  $('routing-key-refresh').onclick = () => refreshCallerNames(true);
  $('routing-key-search').oninput = () => { routingKeyPage = 1; renderRoutingAccounts(); };
  $('routing-key-prev').onclick = () => { if (routingKeyPage > 1) routingKeyPage--; renderRoutingAccounts(); };
  $('routing-key-next').onclick = () => { routingKeyPage++; renderRoutingAccounts(); };
  const routingProviders = () => $('routing-account-source').value === 'provider';
  function providerPage(directory, target) {
    const search = resolveDisplayAccount($('routing-account-search').value).toLowerCase();
    const rows = directory.accounts.slice();
    for (const id of target?.accounts || []) {
      if (id.startsWith('codex:apikey:') && !directory.ids.has(id)) rows.push({id, status: 'missing'});
    }
    const matches = rows.filter(row => !search || row.id.includes(search) || row.maskedKey?.toLowerCase().includes(search));
    const offset = Math.min(directory.offset, Math.max(0, Math.ceil(matches.length / 12) - 1) * 12);
    directory.offset = offset;
    return {accounts: matches.slice(offset, offset + 12), filter_total: matches.length, offset, next_after: offset + 12 < matches.length};
  }
  function renderRoutingAccounts() {
    const byKey = routingByKey(), binding = byKey && renderRoutingKeys();
    const project = routingProjects.find(row => row.key === routingSelectedProject), current = connected && routingAccounts?.instance_id === views.instance;
    const target = byKey ? binding : project;
    const provider = routingProviders(), page = current && provider ? providerPage(routingAccounts, target) : routingAccounts;
    $('routing-account-status').hidden = provider;
    const searchPrompt = provider ? '搜索账号 ID 或打码 Key' : '搜索账号 ID 或完整别称';
    $('routing-account-search').placeholder = searchPrompt;
    setAttribute($('routing-account-search'), 'aria-label', searchPrompt);
    setText('routing-column-first', provider ? '上游 Key' : '五小时剩余');
    setText('routing-column-second', provider ? '配置序号' : '周额度剩余');
    setText('routing-account-title', byKey ? '选择绑定账号' : project ? '为“' + (project.name || project.project || '未命名项目') + '”选择账号' : '选择项目后匹配账号');
    $('routing-accounts-refresh').disabled = !connected || routingAccountsLoading;
    $('routing-account-previous').disabled = !current || routingAccountsBlocking || !(provider ? page.offset : routingAccountsPrevious.length);
    $('routing-account-next').disabled = !current || routingAccountsBlocking || !page.next_after;
    let info = '仅查看已有额度观测，不查询上游。加入后先保存设置；同一账号可被多个项目首选。';
    if (!connected) info = '网页未连接，账号清单待核实。';
    else if (routingAccountsError) info = routingAccountsError;
    else if (routingAccountsBlocking) info = '正在读取 CPA 已同步的账号清单…';
    else if (!current) info = '正在等待当前后台的账号清单。';
    else if (binding && !binding.active) info = '此 Key 已不在 CPA 清单中，可移除已有绑定。';
    else if (provider) info = '上游 Key 仅用于调度，可与登录账号混选。实际可用性由 CPA 按请求判定。更改配置后请刷新并核对绑定。';
    else if (byKey) info = '可多选，同一账号可绑定多个 Key。取消最后一个账号即解除绑定。';
    setText('routing-accounts-message', info);
    const accounts = current ? page.accounts : [];
    setText('routing-account-page', current ? '共 ' + (page.filter_total ?? page.total ?? accounts.length) + ' 个账号 · 当前 ' + ((page.offset || 0) + (accounts.length ? 1 : 0)) + '–' + ((page.offset || 0) + accounts.length) : '尚未读取');
    const rows = accounts.map(account => {
      const chosen = target?.accounts.includes(account.id), node = element('article', provider ? 'routing-account routing-provider' : 'routing-account');
      node.dataset.renderKey = 'account:' + account.id; node.dataset.selected = String(!!chosen);
      const checkbox = element('input', 'routing-account-checkbox'); checkbox.type = 'checkbox'; checkbox.checked = !!chosen;
      checkbox.disabled = !target || !routingEditable() || routingAccountsBlocking || !chosen && (account.status !== 'available' || byKey && !binding.active);
      checkbox.setAttribute('aria-label', (byKey ? chosen ? '解除绑定 ' : '绑定账号 ' : chosen ? '移除首选账号 ' : '选择首选账号 ') + account.id);
      checkbox.onchange = function () {
        if (this.disabled || !target || !routingEditable() || routingAccounts?.instance_id !== views.instance) return;
        if (byKey) return setKeyAccount(binding.scope, account.id, this.checked);
        project.accounts = this.checked ? [...new Set([...project.accounts, account.id])] : project.accounts.filter(id => id !== account.id);
        routingProjectChanged();
      };
      const name = element('div', 'routing-account-identity');
      if (provider) {
        const label = account.status === 'missing' ? '已缺失' : account.status === 'disabled' ? '已停用' : '已配置';
        name.append(element('strong', '', displayAccount(account.id)), element('small', 'muted', 'Codex API Key'));
        node.append(checkbox, name, element('span', 'provider-mask', account.maskedKey || '—'), element('span', 'provider-number', account.number ? '#' + account.number : '—'), badge(label, account.status === 'available' ? 'neutral' : 'warning'));
        return node;
      }
      name.append(element('strong', '', account.id), element('small', 'muted', maskedAccount(account.id)));
      const state = presentation?.accountView(account, Date.now()) || accountStatus(account);
      node.append(checkbox, name, renderQuota(account.quota, 'five_hour'), renderQuota(account.quota, 'weekly'), badge(state.label, state.kind));
      return node;
    });
    const empty = provider && !routingAccounts?.accounts.length ? '请先在 CPA 的「AI 提供商 → Codex」中配置上游 Key。' : '没有匹配的账号，请调整搜索或状态。';
    updateChildren($('routing-account-list'), rows.length ? rows : [element('p', 'field-help', current ? empty : '连接后读取 Codex 账号清单。')]);
  }
  async function loadRoutingAccounts(reset = false, background = false, move = '') {
    if (!connected || background && routingAccountsLoading) return;
    const provider = routingProviders();
    if (provider && background && (routingAccountsError || routingAccounts?.instance_id === views.instance)) return;
    if (provider && move && routingAccounts) {
      routingAccounts.offset += move === 'next' ? 12 : -12;
      renderRoutingAccounts(); return;
    }
    const current = generation, instance = views.instance, sequence = ++routingAccountsSequence;
    if (routingAccounts?.instance_id !== instance) { reset = true; routingKnownAccounts.clear(); }
    let after = reset ? '' : move === 'next' ? routingAccounts?.next_after || '' : move === 'previous' ? routingAccountsPrevious.at(-1) || '' : routingAccountsCursor;
    const search = resolveDisplayAccount($('routing-account-search').value), status = $('routing-account-status').value || 'all';
    if (new TextEncoder().encode(search).length > 256 || /[\p{Cc}]/u.test(search)) { routingAccountsError = '搜索账号最多 256 字节，不含控制字符。'; renderRoutingAccounts(); return; }
    let path = '/accounts?limit=12&status=' + encodeURIComponent(status);
    if (search) path += '&search=' + encodeURIComponent(search);
    if (after) path += '&after=' + encodeURIComponent(after) + '&revision=' + routingAccounts.accounts_revision;
    routingAccountsLoading = true; routingAccountsBlocking = !background; routingAccountsError = ''; renderRoutingAccounts();
    try {
      if (provider) {
        const accounts = await api('/codex-api-key', {}, true);
        if (current !== generation || sequence !== routingAccountsSequence || instance !== views.instance) return;
        routingAccounts = {instance_id: instance, accounts, ids: new Set(accounts.map(row => row.id)), offset: 0};
        rememberDisplayIdentities({accounts});
        return;
      }
      const data = await api(path);
      if (current !== generation || sequence !== routingAccountsSequence || instance !== views.instance || data.instance_id !== instance) return;
      if (!Array.isArray(data.accounts) || !Number.isSafeInteger(data.accounts_revision) || data.accounts.some(account => typeof account.id !== 'string' || typeof account.status !== 'string')) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
      if (reset) routingAccountsPrevious = [];
      else if (move === 'next') routingAccountsPrevious.push(routingAccountsCursor);
      else if (move === 'previous') routingAccountsPrevious.pop();
      if (routingAccounts?.accounts_revision !== data.accounts_revision) routingKnownAccounts.clear();
      routingAccountsCursor = after; routingAccounts = data;
      for (const account of data.accounts) { routingKnownAccounts.delete(account.id); routingKnownAccounts.set(account.id, account); }
      while (routingKnownAccounts.size > 10000) routingKnownAccounts.delete(routingKnownAccounts.keys().next().value);
    } catch (error) {
      if (current !== generation || sequence !== routingAccountsSequence) return;
      if (provider) {
        routingAccounts = null;
        routingAccountsError = '读取 Codex 提供商失败，请检查 CPA 管理接口后刷新账号。已有选择保留。';
        return;
      }
      if (error.code === 'view_changed' && after) return loadRoutingAccounts(true, background);
      routingAccountsError = '读取账号失败：' + message(error.code); throw error;
    } finally { if (current === generation && sequence === routingAccountsSequence) { routingAccountsLoading = false; routingAccountsBlocking = false; renderRoutingProjects(); renderRoutingAccounts(); } }
  }
  function importRoutingDirectories(text) {
    const records = readProjectDirectoryMap(text), projects = routingProjects.map(row => ({...row, accounts: [...row.accounts], directories: [...row.directories]}));
    for (const record of records) {
      const key = projectDirectoryKey(record.directory), owner = projects.find(row => row.directories.some(directory => projectDirectoryKey(directory) === key));
      if (owner && owner.project !== record.project) throw new Error('目录已属于其他项目：' + record.directory);
      let project = projects.find(row => row.project === record.project);
      if (!project) { project = {key: ++routingProjectSerial, project: record.project, accounts: [], directories: []}; projects.push(project); }
      if (!owner) project.directories.push(record.directory);
      if (project.directories.length > 16 || projects.length > 128) throw new Error('最多 128 个项目，每个项目最多 16 个目录。');
    }
    routingProjects = projects;
    if (!routingProjects.some(row => row.key === routingSelectedProject)) routingSelectedProject = routingProjects[0]?.key ?? null;
    routingProjectChanged(); setText('routing-map-message', '已导入 ' + records.length + ' 条目录映射，原有首选账号保留。请补齐账号并保存设置，再下载映射到客户端。');
  }
  $('routing-project-add').onclick = () => {
    if (!routingEditable() || routingProjects.length >= 128) return;
    const row = {key: ++routingProjectSerial, project: '', directories: [], accounts: []};
    routingProjects.push(row); routingSelectedProject = row.key; routingProjectChanged();
    $('routing-project-name-' + row.key).focus();
  };
  $('routing-accounts-refresh').onclick = () => loadRoutingAccounts().catch(report);
  $('routing-account-source').onchange = () => {
    clearTimeout(routingAccountTimer);
    routingAccounts = null; routingAccountsPrevious = []; routingAccountsCursor = '';
    $('routing-account-search').value = ''; $('routing-account-status').value = 'all';
    return loadRoutingAccounts(true).catch(report);
  };
  $('routing-account-next').onclick = () => { if (!$('routing-account-next').disabled) return loadRoutingAccounts(false, false, 'next').catch(report); };
  $('routing-account-previous').onclick = () => { if (!$('routing-account-previous').disabled) return loadRoutingAccounts(false, false, 'previous').catch(report); };
  function filterRoutingAccounts() {
    if (routingProviders()) {
      if (routingAccounts) routingAccounts.offset = 0;
      renderRoutingAccounts(); return;
    }
    clearTimeout(routingAccountTimer); routingAccountsSequence++; routingAccountsLoading = false; routingAccountsBlocking = false;
    const current = generation;
    routingAccountTimer = setTimeout(() => { if (connected && current === generation) void loadRoutingAccounts(true).catch(report); }, 200);
  }
  $('routing-account-search').oninput = filterRoutingAccounts; $('routing-account-status').onchange = filterRoutingAccounts;
  $('routing-map-import').onclick = () => { if (routingEditable()) $('routing-map-file').click(); };
  $('routing-map-file').onchange = async () => {
    const file = $('routing-map-file').files?.[0]; if (!file || !routingEditable()) return;
    const current = generation, sequence = routingEditSequence, read = ++routingImportSequence;
    setText('routing-map-message', '正在读取客户端目录清单…');
    try {
      if (file.size > 256 * 1024) throw new Error('目录清单不能超过 256 KB。');
      const text = await file.text();
      if (read !== routingImportSequence) return;
      if (current !== generation || sequence !== routingEditSequence || !routingEditable()) { setText('routing-map-message', '编辑或连接已变化，本次导入未应用，请重新导入。'); return; }
      importRoutingDirectories(text);
    } catch (error) { if (current === generation && read === routingImportSequence) setText('routing-map-message', error.message); }
    finally { if (current === generation && read === routingImportSequence) $('routing-map-file').value = ''; }
  };
  $('routing-map-export').onclick = () => {
    if ($('routing-map-export').disabled) return;
    const projects = routingProjects.flatMap(row => row.directories.map(directory => ({directory, project: row.project})));
    const blob = new Blob([JSON.stringify({projects}, null, 2) + '\n'], {type: 'application/json'});
    const url = context.URL.createObjectURL(blob), link = element('a'); link.href = url; link.download = 'projects.json';
    document.documentElement.append(link); link.click(); link.remove();
    setTimeout(() => context.URL.revokeObjectURL(url), 1000);
    setText('routing-map-message', '已下载已保存的目录映射。请放到客户端 ~/.config/cwr/projects.json，再使用 cwr-codex 启动器。');
  };
  function renderScheduling() {
    const current = connected && schedulingSaved?.instance_id === views.instance;
    $('scheduling-fields').disabled = !current || schedulingBusy || schedulingLoading;
    $('scheduling-save').disabled = !current || schedulingBusy || schedulingLoading || schedulingConflict || schedulingNeedsVerification;
    $('scheduling-reload').disabled = !connected || schedulingBusy || schedulingLoading;
    $('scheduling-verify').hidden = !schedulingConflict && !schedulingNeedsVerification;
    $('scheduling-verify').disabled = !connected || schedulingBusy || schedulingLoading;
    $('reset-refresh').disabled = !connected;
    $('reset-previous').disabled = !connected || resetPage <= 1;
    $('reset-next').disabled = !connected || !resetData || resetPage * 10 >= resetRecords().length;
    $('cards-auto').disabled = !current || schedulingBusy || schedulingLoading || !$('cards-enabled').checked;
    const saved = current ? schedulingSaved.config : null;
    const byKey = routingByKey();
    for (const id of ['routing-project-tools', 'routing-project-pane', 'routing-project-editor', 'routing-text-editor']) $(id).hidden = byKey;
    $('routing-key-pane').hidden = $('routing-key-editor').hidden = !byKey;
    setText('routing-matcher-title', byKey ? 'API Key 与账号绑定' : '项目与账号匹配');
    setText('routing-mode-help', byKey ? '启用后仅使用绑定账号，未绑定的 Key 将被拒绝。' : '可先保存项目匹配，启用后用于新会话');
    setText('routing-account-note', byKey ? '绑定账号全部不可用时拒绝请求，不使用其他账号。' : '首选账号是软偏好；不可用时可回退其他可用账号。项目匹配不会改变已有会话绑定。');
    const savedMode = saved?.routing_mode === 'api_key' ? 'API Key 绑定' : '项目首选';
    let routingStatus = !saved ? '尚未读取' : !saved.enabled ? '已保存：未开启' : '已保存：' + savedMode;
    if (saved && schedulingSaved.routing_error) routingStatus = '同步失败，请检查接入层版本与连接';
    else if (saved && schedulingSaved.routing_revision !== undefined && schedulingSaved.routing_revision !== schedulingSaved.revision) routingStatus = '已保存，等待同步';
    else if (saved?.enabled && schedulingSaved.routing_revision === schedulingSaved.revision) routingStatus = '已同步：' + savedMode;
    setText('routing-status', routingStatus);
    setText('cards-status', !saved ? '尚未读取' : saved.cards.enabled ? saved.cards.auto_consume ? '已保存：自动使用' : '已保存：按需补全' : '已保存：手动 / 已有观测');
    setText('cards-dependency', !$('cards-enabled').checked && $('cards-auto').checked ? '已保存的自动使用当前不会运行。先开启按需补全详情；保持补全关闭并保存会同时关闭自动使用。' : '先开启按需补全详情，才能自动使用；关闭补全会同时关闭自动使用。');
    const text = !connected ? (schedulingDirty ? '已断开连接，草稿保留。重新连接后再保存。' : '连接后读取设置，关闭页面不停止后台。')
      : schedulingBusy ? '正在保存全部设置…'
      : schedulingLoading ? '正在读取后台设置，草稿保留…'
      : schedulingConflict ? '后台配置已变化，草稿保留。可只读核实，或重新读取并丢弃草稿。'
      : schedulingNeedsVerification ? '保存结果未确认，草稿保留。请先只读核实，再决定是否保存。'
      : !current ? '正在等待当前后台的设置。'
      : schedulingError || (schedulingDirty ? '草稿尚未保存，两组设置将一起应用。' :
        (schedulingSaved.routing_error ? '调度快照尚未同步到 CPA，请检查接入层版本与连接。' : schedulingSaved.reset_error ? '最近一次重置卡操作未完成，请查看下方记录。' : schedulingNotice || '已读取后台设置。保存后应用，关闭页面不停止后台。'));
    setText('scheduling-message', text);
    renderRoutingProjects(); renderRoutingAccounts();
  }
  function clearSchedulingValidation() {
    $('scheduling-validation').hidden = true;
    for (const id of routingInvalidFields) $(id)?.removeAttribute('aria-invalid');
    routingInvalidFields.clear();
    for (const id of [...Object.values(schedulingNumbers), ...Object.values(cardNumbers), 'routing-projects', 'routing-mode']) $(id).removeAttribute('aria-invalid');
  }
  function schedulingInvalid(id, text) {
    if (id.startsWith('cards-') && activePage !== 'cards') navigate('cards', false);
    if (id.startsWith('routing-') && activePage !== 'scheduling') navigate('scheduling', false);
    if (id.startsWith('routing-project-') || id === 'routing-account-title') routingInvalidFields.add(id);
    $(id).setAttribute('aria-invalid', 'true');
    const details = $(id).closest?.('details'); if (details) details.open = true;
    $(id).focus();
    throw new Error(text);
  }
  function routingProjectInvalid(row, field, text) {
    if (routingByKey()) schedulingInvalid('routing-mode', '项目草稿尚未完成，请切回“项目首选”检查。' + text);
    routingSelectedProject = row.key; renderRoutingProjects(); renderRoutingAccounts();
    schedulingInvalid(field === 'accounts' ? 'routing-account-title' : 'routing-project-' + field + '-' + row.key, text);
  }
  function schedulingDraft() {
    const c = JSON.parse(JSON.stringify(schedulingSaved.config));
    c.routing_mode = routingByKey() ? 'api_key' : 'project';
    c.key_accounts = Object.fromEntries(routingKeyAccounts);
    c.enabled = $('routing-enabled').checked; c.prefer_pro = $('routing-pro').checked; c.prefer_reset = $('routing-reset').checked;
    c.subagent_affinity = $('routing-subagent').checked; c.rebind_on = $('routing-rebind').value;
    const number = (id, title, min, max) => {
      const value = $(id).value.trim(), n = value ? Number(value) : NaN;
      if (!Number.isSafeInteger(n) || n < min || n > max) schedulingInvalid(id, title + '须为 ' + min + '–' + max + ' 的整数。');
      return n;
    };
    c.standby_query_percent = number('routing-standby', '开始查询备用账号的剩余百分比', 0, 100);
    c.early_switch_percent = number('routing-switch', '提前换号的剩余百分比', 0, 100);
    if (c.early_switch_percent > c.standby_query_percent) schedulingInvalid('routing-standby', '备用查询阈值须大于或等于提前换号阈值。');
    c.max_inflight = number('routing-cap', '单账号并发上限', 1, 128);
    c.quota_max_age_seconds = number('routing-age', '额度有效时间（秒）', 5, 3600);
    c.session_ttl_seconds = number('routing-session', '会话空闲失效时间（秒）', 1, 86400);
    c.cards.enabled = $('cards-enabled').checked; c.cards.auto_consume = c.cards.enabled && $('cards-auto').checked;
    c.cards.expiry_seconds = number('cards-expiry', '关注到期卡的时间范围（秒）', 60, 2592000);
    c.cards.force_before_seconds = number('cards-force', '最晚尝试兑换的提前量（秒）', 1, 2592000);
    c.cards.min_used_percent = number('cards-used', '兑换所需已用比例（%）', 1, 100);
    if (c.cards.force_before_seconds > c.cards.expiry_seconds) schedulingInvalid('cards-force', '最晚尝试兑换的提前量不能大于关注到期卡的时间范围。');
    readRoutingProjectText();
    const projects = new Set(), directories = new Set(), validLabel = value => value && new TextEncoder().encode(value).length <= 256 && !/[\p{Cc}"\\]/u.test(value);
    c.projects = routingProjects.map(row => {
      const project = row.project.trim(), accounts = row.accounts;
      const name = (row.name || '').trim();
      if (new TextEncoder().encode(name).length > 256 || /[\p{Cc}]/u.test(name)) routingProjectInvalid(row, 'alias', '项目名称最多 256 字节，不含控制字符。');
      if (!validLabel(project)) routingProjectInvalid(row, 'name', '请填写项目标识，最多 256 字节，不含控制字符、引号或反斜线。');
      if (projects.has(project)) routingProjectInvalid(row, 'name', '项目标识“' + project + '”重复，请为各项目使用独立标识。');
      if (!accounts.length) routingProjectInvalid(row, 'accounts', '请为项目“' + project + '”选择至少一个首选账号。');
      if (accounts.some(id => !validLabel(id))) schedulingInvalid('routing-projects', '项目“' + project + '”的账号 ID 无效。请检查文本编辑中的账号，不可为空、超过 256 字节或包含控制字符、引号、反斜线。');
      if (new Set(accounts).size !== accounts.length) routingProjectInvalid(row, 'accounts', '项目“' + project + '”的账号重复，请移除重复项。');
      if (accounts.length > 1000) routingProjectInvalid(row, 'accounts', '每个项目最多填写 1000 个账号。');
      if (row.directories.length > 16) routingProjectInvalid(row, 'directories', '每个项目最多填写 16 个客户端目录。');
      if (row.directories.length && !/^[A-Za-z0-9._:-]{1,128}$/.test(project)) routingProjectInvalid(row, 'name', '使用目录映射的项目标识只支持 1–128 个字母、数字及 . _ : -。');
      for (const directory of row.directories) {
        const key = projectDirectoryKey(directory);
        if (!key) routingProjectInvalid(row, 'directories', '请为项目“' + project + '”填写有效的客户端绝对目录，不含控制字符，最多 4096 字节。');
        if (directories.has(key)) routingProjectInvalid(row, 'directories', '客户端目录存在重复映射：' + directory);
        directories.add(key);
      }
      projects.add(project); return {project, accounts: [...accounts], ...(name ? {name} : {}), ...(row.directories.length ? {directories: [...row.directories]} : {})};
    });
    if (c.projects.length > 128) schedulingInvalid('routing-projects', '最多填写 128 个项目。');
    if (new TextEncoder().encode(JSON.stringify({revision: schedulingSaved.revision, config: c})).length > 256 * 1024) schedulingInvalid('routing-mode', '调度设置超过 256 KB，请减少项目目录或账号绑定条目。');
    return c;
  }
  function fillScheduling(c) {
    $('routing-mode').value = c.routing_mode || 'project';
    routingKeyAccounts = new Map(Object.entries(c.key_accounts || {}));
    $('routing-enabled').checked = c.enabled; $('routing-pro').checked = !!c.prefer_pro; $('routing-reset').checked = c.prefer_reset;
    $('routing-subagent').checked = c.subagent_affinity !== false; $('routing-rebind').value = c.rebind_on || 'quota';
    for (const [key, id] of Object.entries(schedulingNumbers)) $(id).value = c[key];
    $('cards-enabled').checked = c.cards.enabled; $('cards-auto').checked = c.cards.auto_consume;
    for (const [key, id] of Object.entries(cardNumbers)) $(id).value = c.cards[key];
    const previous = new Map(routingProjects.map(row => [row.project, row.key]));
    routingProjects = c.projects.map(p => ({key: previous.get(p.project) || ++routingProjectSerial, project: p.project, name: p.name || '', accounts: [...p.accounts], directories: [...(p.directories || [])]}));
    if (!routingProjects.some(row => row.key === routingSelectedProject)) routingSelectedProject = routingProjects[0]?.key ?? null;
    syncRoutingProjectText(); routingEditSequence++;
    clearSchedulingValidation();
  }
  function schedulingConfigEqual(a, b) {
    // Object key order is not part of the management API contract.
    if (!a || !b) return a === b;
    if (typeof a !== 'object' || typeof b !== 'object') return a === b;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(key => Object.hasOwn(b, key) && schedulingConfigEqual(a[key], b[key]));
  }
  function schedulingInputSignature() {
    return JSON.stringify([
      ...[...Object.values(schedulingNumbers), ...Object.values(cardNumbers), 'routing-projects', 'routing-rebind'].map(id => $(id).value),
      ...['routing-enabled', 'routing-pro', 'routing-reset', 'routing-subagent', 'cards-enabled', 'cards-auto'].map(id => $(id).checked),
      $('routing-mode').value, [...routingKeyAccounts],
      routingProjects.map(row => [row.project, row.name || '', row.accounts, row.directories])
    ]);
  }
  async function loadScheduling(discard = false, verify = false) {
    if (!connected || schedulingBusy || schedulingLoading) return;
    const read = ++schedulingRead, current = generation;
    schedulingLoading = discard || verify || !schedulingSaved; renderScheduling();
    try {
      const data = await api('/scheduling');
      if (current !== generation || read !== schedulingRead || schedulingBusy) return;
      if (data.instance_id !== views.instance) return;
      if (!Number.isSafeInteger(data.revision) || data.revision < 0 || !data.config?.cards || !Array.isArray(data.config.projects)) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
      if (schedulingSaved?.instance_id === data.instance_id && data.revision < schedulingSaved.revision) return;
      const observed = data.observed_projects || [];
      if (!Array.isArray(observed) || observed.length > 1024 || observed.some(item => !item || !/^dir-[a-f0-9]{64}$/.test(item.project) || typeof item.name !== 'string' || new TextEncoder().encode(item.name).length > 256 || /[\p{Cc}]/u.test(item.name) || typeof item.last_seen !== 'string' || !Number.isFinite(Date.parse(item.last_seen)))) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
      routingObserved = observed;
      const sameBasis = schedulingSaved?.instance_id === data.instance_id && schedulingSaved.revision === data.revision;
      if (!discard && schedulingDirty) {
        if (verify && schedulingSaved?.instance_id === data.instance_id && schedulingPending && schedulingConfigEqual(data.config, schedulingPending.config)) {
          const matchesDraft = schedulingInputSignature() === schedulingPending.draft;
          schedulingSaved = data; schedulingNeedsVerification = false; schedulingConflict = false; schedulingPending = null;
          // The user may have continued editing after the unconfirmed save.
          schedulingDirty = !matchesDraft;
          schedulingError = ''; schedulingNotice = '已核实上次保存成功。'; return;
        }
        if (!sameBasis) schedulingConflict = true;
        else if (verify) { schedulingNeedsVerification = false; schedulingConflict = false; schedulingPending = null; schedulingError = ''; schedulingNotice = ''; }
        return;
      }
      if (!sameBasis || discard) { fillScheduling(data.config); schedulingNotice = ''; }
      schedulingSaved = data; schedulingDirty = false; schedulingConflict = false; schedulingNeedsVerification = false; schedulingPending = null;
      if (discard) { schedulingError = ''; schedulingNotice = '已重新读取并丢弃草稿。'; }
    } finally { if (current === generation && read === schedulingRead) { schedulingLoading = false; renderScheduling(); } }
  }
  async function loadResetCards() {
    if (!connected) return;
    const current = generation, read = ++resetRead, data = await api('/reset-cards');
    if (current !== generation || read !== resetRead || data.instance_id !== views.instance) return;
    if (!Array.isArray(data.accounts) || !Array.isArray(data.attempts)) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
    resetData = data; renderResetCards();
  }
  function resetDeadline(account) {
    const values = (account.credits?.credits || []).filter(card => card.status === 'available' && Number.isSafeInteger(card.expiresAt)).map(card => card.expiresAt);
    return values.length ? Math.min(...values) : null;
  }
  function resetRecords() {
    const search = $('reset-search').value.trim().toLocaleLowerCase(), attention = $('reset-attention').checked;
    return (resetTab === 'cards' ? resetData?.accounts || [] : resetData?.attempts || []).filter(record => {
      const match = [record.account_id, displayAccount(record.account_id || ''), record.credit_id, record.id, ...(record.credits?.credits || []).map(card => card.id)].some(value => typeof value === 'string' && value.toLocaleLowerCase().includes(search));
      const deadline = resetTab === 'cards' ? resetDeadline(record) : null;
      const needsAttention = record.error_code || (resetTab === 'cards' ? !record.credits || record.credits.availableCount > 0 && deadline === null || deadline !== null && deadline <= Date.now() / 1000 + 86400 : ['sending', 'unknown', 'verifying'].includes(record.phase));
      return match && (!attention || needsAttention);
    });
  }
  function resetMetadata(node, fields) {
    const list = element('dl', 'reset-metadata');
    list.dataset.renderKey = 'metadata';
    for (const [label, value] of fields) list.append(element('dt', '', label), element('dd', '', value));
    node.append(list);
  }
  function resetDate(seconds) {
    const date = new Date(seconds * 1000);
    return Number.isFinite(date.getTime()) ? historyDate(date.toISOString(), true) : '到期时间未知';
  }
  function resetCardRow(account) {
    const node = element('article', 'reset-record'), heading = element('div', 'reset-record-heading');
    node.dataset.renderKey = 'account:' + account.account_id; heading.dataset.renderKey = 'heading';
    const count = account.credits?.availableCount, deadline = resetDeadline(account);
    const details = count === 0 ? '' : account.credits?.credits == null ? '，详情尚未读取' : deadline === null ? '，到期时间未知' : '，最近到期 ' + resetDate(deadline);
    heading.append(element('strong', '', account.account_id), badge(account.credits ? count + ' 张' + details : '卡片信息未知', account.error_code ? 'attention' : 'available'));
    node.append(heading);
    const query = element('button', 'button button-outline', '查询卡片数量'); query.type = 'button';
    query.dataset.resetQueryAccount = account.account_id; query.dataset.renderKey = 'query-count';
    query.disabled = !connected || queryBusy.has('account:' + account.account_id);
    query.setAttribute('aria-label', '通过 CPA 用量接口查询账号 ' + account.account_id + ' 的重置卡数量');
    query.onclick = () => submitQuery(account.account_id); node.append(query);
    resetMetadata(node, [['数量来源', account.summary_source ? sourceText(account.summary_source) : account.credits ? '详情查询 / 历史记录' : '尚无观测'], ['数量观测', historyDate(account.summary_observed_at || account.observed_at, true)], ['详情观测', historyDate(account.details_observed_at, true)]]);
    if (account.error_code) node.append(element('p', 'reset-warning', message(account.error_code)));
    if (account.credits?.credits?.length) {
      const credits = element('details', 'reset-credit-details'); credits.append(element('summary', '', '查看卡片标识与到期时间（' + account.credits.credits.length + '）'));
      credits.dataset.renderKey = 'credits';
      const statuses = {available: '可使用', redeemed: '已兑换', expired: '已到期', consumed: '已使用'};
      for (const card of account.credits.credits) {
        const row = element('p', 'field-help');
        row.dataset.renderKey = 'credit:' + card.id;
        row.append(element('span', 'reset-identifier', card.id), document.createTextNode(' · ' + (statuses[card.status] || '状态待确认') + ' · ' + (Number.isSafeInteger(card.expiresAt) ? resetDate(card.expiresAt) : '到期时间未知')));
        credits.append(row);
      }
      node.append(credits);
    }
    return node;
  }
  function resetAttemptRow(attempt) {
    const phases = {sending: '正在兑换', unknown: '结果未知', verifying: '正在核实额度', completed: '已兑换并查询额度', skipped: '本次未兑换'};
    const outcomes = {reset: '已使用重置卡', alreadyRedeemed: '此前已兑换', nothingToReset: '没有可重置的额度窗口', noCredit: '卡片不可用'};
    const node = element('article', 'reset-record'), heading = element('div', 'reset-record-heading');
    node.dataset.renderKey = 'attempt:' + attempt.id; heading.dataset.renderKey = 'heading';
    heading.append(element('strong', '', attempt.account_id), badge(phases[attempt.phase] || '状态待确认', attempt.error_code || attempt.phase === 'unknown' ? 'attention' : 'available'));
    node.append(heading);
    resetMetadata(node, [['最近更新', historyDate(attempt.updated_at, true)], ['卡片标识', attempt.credit_id || '未记录'], ['兑换标识', attempt.id || '未记录'], ['兑换结果', outcomes[attempt.outcome] || '尚未确认']]);
    if (attempt.error_code) node.append(element('p', 'reset-warning', message(attempt.error_code)));
    if (attempt.phase === 'unknown') node.append(element('p', 'reset-warning', '结果未知，后台保留原兑换标识及账号保护。查看或刷新记录不会再次兑换。'));
    return node;
  }
  function renderResetCards() {
    const runtime = resetData?.runtime;
    if ($('reset-runtime-message')) {
      const needed = schedulingSaved?.config?.cards?.enabled === true;
      const text = needed && runtime && !runtime.available ? message(runtime.error_code || 'reset_transport_failed') : runtime?.transport==='codex_cli' ? '已显式配置 CLI 兼容通道；数量仍复用已有流量和额度观测。详情只按变化及到期条件读取。' : '数量优先复用已有流量和额度观测，也可手动查询。详情和兑换通过 CPA 的 HTTP 通道访问上游，无需 Codex CLI；自动使用需独立开启。';
      setText('reset-runtime-message', text);
      $('reset-runtime-message').className = needed && runtime && !runtime.available ? 'reset-warning' : 'field-help';
    }
    const records = resetRecords(), pages = Math.max(1, Math.ceil(records.length / 10));
    resetPage = Math.max(1, Math.min(resetPage, pages));
    $('reset-cards-list').hidden = resetTab !== 'cards'; $('reset-attempts-list').hidden = resetTab !== 'attempts';
    for (const tab of ['cards', 'attempts']) setAttribute($('reset-tab-' + tab), 'aria-pressed', tab === resetTab);
    setText('reset-page-summary', resetData ? '共 ' + records.length + (resetTab === 'cards' ? ' 个账号' : ' 条兑换记录') + ' · 第 ' + resetPage + ' / ' + pages + ' 页' : '连接后读取记录');
    renderScheduling();
    const signature = JSON.stringify([resetData, resetTab, resetPage, $('reset-search').value, $('reset-attention').checked, displayPreference.mode, displayPreference.aliases, $('reset-attention').checked ? Math.floor(Date.now() / 60000) : 0]);
    if (signature === resetRendered) return; resetRendered = signature;
    const list = $(resetTab === 'cards' ? 'reset-cards-list' : 'reset-attempts-list');
    const rows = records.slice((resetPage - 1) * 10, resetPage * 10).map(resetTab === 'cards' ? resetCardRow : resetAttemptRow);
    const empty = !resetData ? '连接后读取后台记录。' : $('reset-search').value.trim() || $('reset-attention').checked ? '没有匹配的记录，请调整搜索或筛选。' : resetTab === 'cards' ? '尚无重置卡观测。查询账号额度可同步卡片数量；开启详情查询后补充到期时间。' : '尚无兑换记录。';
    updateChildren(list, rows.length ? rows : [element('p', 'field-help', empty)]);
  }
  $('scheduling-form').addEventListener('input', event => {
    if (event.target?.id?.startsWith('reset-') || event.target?.classList.contains('routing-account-checkbox') || ['routing-key-search', 'routing-observed-search', 'routing-account-source', 'routing-account-search', 'routing-account-status', 'routing-project-search'].includes(event.target?.id)) return;
    readRoutingProjectText(); routingEditSequence++;
    schedulingDirty = true; schedulingError = ''; schedulingNotice = ''; clearSchedulingValidation(); renderScheduling();
  });
  $('cards-enabled').onchange = () => {
    if (!$('cards-enabled').checked) $('cards-auto').checked = false;
    schedulingDirty = true; schedulingError = ''; schedulingNotice = ''; renderScheduling();
  };
  $('scheduling-form').onsubmit = async event => {
    event.preventDefault();
    if (!connected || !schedulingSaved || schedulingBusy || schedulingLoading || schedulingConflict || schedulingNeedsVerification) return;
    if (schedulingSaved.instance_id !== views.instance) { schedulingConflict = true; renderScheduling(); return; }
    clearSchedulingValidation();
    let config; try { config = schedulingDraft(); } catch (error) { setText('scheduling-validation', error.message); $('scheduling-validation').hidden = false; return; }
    const current = generation, basis = schedulingSaved;
    schedulingBusy = true; schedulingDirty = true; schedulingPending = {config, draft: schedulingInputSignature()}; schedulingError = ''; ++schedulingRead; renderScheduling();
    try {
      const data = await api('/scheduling', {method: 'POST', body: JSON.stringify({revision: basis.revision, config})});
      if (current !== generation) return;
      if (views.instance !== basis.instance_id || data.instance_id && data.instance_id !== basis.instance_id || !Number.isSafeInteger(data.revision) || data.revision < basis.revision || !schedulingConfigEqual(data.config, config)) throw Object.assign(new Error('invalid_response'), {code: 'invalid_response'});
      schedulingSaved = {...basis, revision: data.revision, config: data.config}; fillScheduling(data.config);
      schedulingDirty = false; schedulingConflict = false; schedulingNeedsVerification = false; schedulingPending = null;
      schedulingNotice = '全部设置已保存。关闭页面后后台继续执行。'; notice('设置已保存，调度规则将在后台同步到 CPA。');
    } catch (error) {
      if (current !== generation) return;
      if (error.status === 409) schedulingConflict = true;
      else if (error.status >= 400 && error.status < 500) { schedulingPending = null; schedulingError = '保存未成功：' + message(error.code) + '。修正后可重新保存。'; }
      else schedulingNeedsVerification = true;
      report(error);
    } finally { if (current === generation) { schedulingBusy = false; renderScheduling(); } }
  };
  $('scheduling-reload').onclick = () => loadScheduling(true).catch(report);
  $('scheduling-verify').onclick = () => loadScheduling(false, true).catch(report);
  $('reset-refresh').onclick = () => loadResetCards().catch(report);
  for (const tab of ['cards', 'attempts']) $('reset-tab-' + tab).onclick = () => { resetTab = tab; resetPage = 1; renderResetCards(); };
  $('reset-search').oninput = () => { resetPage = 1; renderResetCards(); };
  $('reset-attention').onchange = () => { resetPage = 1; renderResetCards(); };
  $('reset-previous').onclick = () => { if (connected && resetPage > 1) { resetPage--; renderResetCards(); } };
  $('reset-next').onclick = () => { if (connected && resetPage * 10 < resetRecords().length) { resetPage++; renderResetCards(); } };

  function navigate(name, loadSettings = true, callerID = '') {
    if (!Object.hasOwn(pages, name)) return;
    const changedPage = activePage !== name;
    navigationEpoch++; activePage = name;
    const automation = ['query', 'wake', 'cards', 'models'].includes(name);
    document.body.dataset.page = name;
    for (const view of document.querySelectorAll('[data-view]')) view.hidden = view.dataset.view !== name;
    for (const button of document.querySelectorAll('[data-page]')) {
      const selected = button.dataset.primaryPage ? button.dataset.primaryPage === (automation ? 'query' : name === 'keys' ? 'accounts' : name) : button.dataset.page === name; button.classList.toggle('active', selected);
      if (selected) button.setAttribute('aria-current', 'page'); else button.removeAttribute('aria-current');
    }
    if ($('automation-navigation')) $('automation-navigation').hidden = !automation;
    if ($('accounts-navigation')) $('accounts-navigation').hidden = !['accounts', 'keys'].includes(name);
    if ($('records-navigation')) $('records-navigation').hidden = name !== 'history';
    if ($('scheduling-form')) $('scheduling-form').hidden = !['scheduling', 'cards'].includes(name);
    if ($('scheduling-actions')) $('scheduling-actions').hidden = !['scheduling', 'cards'].includes(name);
    if ($('header-query')) $('header-query').hidden = !['overview', 'accounts'].includes(name);
    if ($('sync')) $('sync').hidden = !['overview', 'accounts'].includes(name);
    setText('refresh-label', name === 'history' ? '刷新记录' : '重新读取状态');
    $('refresh').setAttribute('aria-label', name === 'history' ? '刷新记录' : '重新读取状态');
    const slot = name === 'accounts' ? $('accounts-page-slot') : $('overview-account-slot');
    if (slot && $('account-card')) slot.append($('account-card'));
    setText('page-title', pages[name][0]); setText('page-description', pages[name][1]); setText('breadcrumb', pages[name][0]);
    document.title = 'Codex 调度台 · ' + pages[name][0];
    if (name !== 'history') recordsPanel?.show('tasks');
    if (connected) { renderTasks(); renderDiagnostics(); }
    if (name === 'scheduling' && connected) { void refreshCallerNames(); void loadScheduling().catch(report); void loadResetCards().catch(report); void loadRoutingAccounts().catch(report); }
    if (name === 'cards' && connected) { void loadScheduling().catch(report); void loadResetCards().catch(report); }
    if (name === 'query' && loadSettings && connected && settingsSupported() && (!savedSettings || savedSettings.instance_id !== views.instance)) void reloadSettings();
    if (name === 'models' && loadSettings && connected) { ensureGenerationAccounts(); void reloadModelSettings(); void pollGeneration(); }
    if (name === 'wake' && loadSettings && connected) { void reloadWakeSettings(); void loadWakeJobs(); if (!savedModelSettings) void reloadModelSettings(); }
    if (name === 'history') showRecordsPage(recordsPage, loadSettings, callerID);
    if (name === 'keys' && connected) void refreshCallerNames(true);
    if (changedPage && connected && ['overview', 'accounts'].includes(name)) void refresh();
    renderAccountDetail(); renderRuleSummaries();
  }
  function showRecordsPage(page, load = true, callerID = '') {
    if (!['users', 'plugin', 'analysis', 'tasks'].includes(page)) return;
    recordsPage = page;
    for (const button of document.querySelectorAll('[data-record-page]')) { const selected = button.dataset.recordPage === page; button.classList.toggle('active', selected); button.setAttribute('aria-selected', String(selected)); }
    if ($('task-history-root')) $('task-history-root').hidden = page !== 'tasks';
    recordsPanel?.setContext({connected, instanceId: views.instance || '', displayAccount});
    if (callerID) recordsPanel?.showCaller(callerID); else recordsPanel?.show(page);
    if (page !== 'tasks') void refreshCallerNames(true);
    if (page === 'tasks') { renderHistory(); if (load && connected) void loadHistory(); }
  }
  function changeFilter() {
    clearTimeout(filterTimer); filterSequence++;
    if (!connected) return;
    const current = generation;
    filterTimer = setTimeout(() => { if (current === generation && connected) void accounts(true).catch(report); }, 200);
  }
  async function querySelectedAccounts() {
    if (!connected || selectedBatchBusy || queryBusy.has('batch')) return;
    if (unresolved.has('batch') || !selectedAccounts.size) return submitQuery();
    const ids = [...selectedAccounts], current = generation;
    selectedBatchBusy = true; queryBusy.add('batch'); controls(); renderAccounts();
    try {
      for (const id of ids) { if (current !== generation || !connected) return; await submitQuery(id); }
    } finally {
      if (current === generation) { selectedBatchBusy = false; queryBusy.delete('batch'); controls(); renderAccounts(); }
    }
  }
  $('display-mode').value = displayPreference.mode;
  $('display-mode').onchange = () => {
    if (!['original', 'masked', 'alias'].includes($('display-mode').value)) return;
    displayPreference.mode = $('display-mode').value; persistDisplayPreference(); applyDisplayPrivacy(document.documentElement);
    renderRoutingProjects(); renderRoutingAccounts();
    renderResetCards();
    renderGeneration(); renderAccounts(); renderPreferences();
    recordsPanel?.setContext({connected, instanceId: views.instance || '', displayAccount});
  };
  $('account-alias-form').onsubmit = event => { event.preventDefault(); saveAlias(); };
  $('account-alias-cancel').onclick = closeAliasDialog;
  $('account-alias-dialog').addEventListener('cancel', event => { event.preventDefault(); closeAliasDialog(); });
  $('caller-name-form').onsubmit = event => { event.preventDefault(); return saveCallerNameDialog(); };
  $('caller-name-cancel').onclick = closeCallerNameDialog;
  $('caller-name-dialog').addEventListener('cancel', event => { event.preventDefault(); closeCallerNameDialog(); });
  $('caller-keys-refresh').onclick = () => refreshCallerNames(true);
  $('caller-keys-search').oninput = () => { callerKeysPage = 1; renderCallerKeys(); };
  $('caller-keys-previous').onclick = () => { if (connected && !callerKeysLoading && callerKeysPage > 1) { callerKeysPage--; renderCallerKeys(); } };
  $('caller-keys-next').onclick = () => { if (connected && !callerKeysLoading) { callerKeysPage++; renderCallerKeys(); } };
  for (const button of document.querySelectorAll('[data-page]')) {
    if (!Object.hasOwn(pages, button.dataset.page)) continue;
    button.setAttribute('title', pages[button.dataset.page][0]); button.setAttribute('aria-label', pages[button.dataset.page][0]);
  }
  $('connect').onclick = () => connect($('key').value);
  $('key').addEventListener('keydown', event => { if (event.key === 'Enter') void connect($('key').value); });
  if ($('disconnect')) $('disconnect').onclick = () => { signOut('已断开，后台仍持续运行'); setText('metric-status', '未连接'); };
  $('query').onclick = querySelectedAccounts;
  if ($('query-single')) $('query-single').onclick = () => {
    const target = resolveDisplayAccount($('account').value);
    if (!target || target.length > 256 || /[\x00\r\n]/.test(target)) { report({code: 'invalid_account_id'}); return; }
    return submitQuery(target);
  };
  $('refresh').onclick = () => {
    if (activePage !== 'history') return refresh(true);
    if (recordsPage !== 'tasks') return Promise.all([recordsPanel?.refresh(true), refreshCallerNames(true)]);
    void loadHistory(); if (historySelected && !historyDetailLoading) void readHistoryDetail();
  }; $('sync').onclick = syncInventory;
  if ($('routing-project-search')) $('routing-project-search').oninput = renderRoutingProjects;
  if ($('settings-interval-minutes')) $('settings-interval-minutes').addEventListener('input', function () { $('settings-interval').value = this.value === '' ? '' : String(Number(this.value) * 60); renderSettings(); rememberFeedback('settings-message', '草稿尚未保存，请核对差异后保存。'); });
  for (const button of document.querySelectorAll('[data-generation-provider]')) button.onclick = async () => {
    if (button.disabled) return;
    const provider = button.dataset.generationProvider;
    if (!generationCatalog) await reloadGenerationAccounts();
    const current = generationCatalog?.accounts.find(account => account.id === resolveDisplayAccount($('generation-account').value));
    if (current?.provider !== provider) { $('generation-account').value = ''; $('generation-model').value = ''; generationAccountIdentity = {id: '', provider}; clearModelCatalog('generation'); }
    $('generation-account-options').replaceChildren(...(generationCatalog?.accounts || []).filter(account => account.provider === provider).map(account => { const option = element('option'); option.value = account.id; option.label = generationProviderName(provider); return option; }));
    $('generation-consent').checked = false; renderGeneration();
  };
  for (const button of document.querySelectorAll('[data-record-page]')) button.onclick = () => showRecordsPage(button.dataset.recordPage);
  for (const button of document.querySelectorAll('[data-account-filter]')) button.onclick = () => {
    const value = {available: 'usable', attention: 'quota_unknown'}[button.dataset.accountFilter] || button.dataset.accountFilter;
    $('accounts-filter').value = value; renderAccountTabs(); changeFilter();
  };
  if ($('accounts-filter')) for (const [value, label] of [['usable', '已核实可用窗口'], ['quota_unknown', '额度待核实']]) {
    if (![...$('accounts-filter').querySelectorAll('option')].some(option => option.value === value)) { const option = element('option', '', label); option.value = value; $('accounts-filter').append(option); }
  }
  if ($('accounts-sort')) $('accounts-sort').onchange = () => { filterSequence++; if (connected) void accounts(true).catch(report); };
  if ($('account-select-all')) $('account-select-all').onchange = function () { for (const account of accountsData) { if (this.checked) selectedAccounts.add(account.id); else selectedAccounts.delete(account.id); } renderAccounts(); };
  for (const button of document.querySelectorAll('[data-display-mode]')) button.onclick = () => { $('display-mode').value = button.dataset.displayMode; $('display-mode').onchange(); };
  for (const [toggleID, panelID] of [['query-manual-toggle', 'manual-query-panel'], ['manual-wake-toggle', 'manual-wake-panel']]) if ($(toggleID) && $(panelID)) $(toggleID).onclick = () => { $(panelID).hidden = !$(panelID).hidden; $(toggleID).setAttribute('aria-expanded', String(!$(panelID).hidden)); };
  $('query-settings-form').onsubmit = event => { event.preventDefault(); return saveSettings(); };
  $('settings-reload').onclick = () => reloadSettings(true);
  $('rules-reload').onclick = () => reloadSettings();
  $('model-settings-form').onsubmit = event => { event.preventDefault(); return saveModelSettings(); };
  $('model-reload').onclick = () => reloadModelSettings(true, true);
  $('model-catalog-refresh').onclick = () => reloadAccountModels('wake');
  $('generation-refresh-models').onclick = () => reloadAccountModels('generation');
  $('model-catalog-account').oninput = () => { clearModelCatalog('wake'); renderModelCatalogs(); };
  $('model-codex-preset').onclick = () => {
    if ($('model-fields').disabled) return;
    $('model-default-prompt').value = codexPromptPreset; modelDraftChanged();
    feedback('model-message', '已填入 Codex 风格编程短问句，仅修改草稿；保存后才用于唤醒，不读取文件或运行命令。', 'success');
  };
  for (const id of Object.values(modelFields)) $(id).addEventListener('input', () => {
    if (id === 'generation-prompt') {
      if ($('generation-prompt').disabled) return;
      $('generation-consent').checked = false;
    }
    modelDraftChanged();
  });
  $('generation-reset-prompt').onclick = () => {
    if ($('generation-prompt').disabled) return;
    $('generation-prompt').value = modelDefaults.generation_prompt; $('generation-consent').checked = false; modelDraftChanged();
    feedback('model-message', '已填入默认生成提示词，仅修改草稿，尚未保存或调用模型。', 'success');
  };
  $('model-preview').onclick = previewModel;
  $('model-preview-rule').addEventListener('change', () => setText('model-preview-result', '规则已修改，请重新生成本地预览。'));
  $('model-import').onclick = () => {
    if ($('model-import').disabled) return;
    const text = $('model-transfer').value;
    if (new TextEncoder().encode(text).length > 65536) { feedback('model-message', '导入文本超过 65536 字节，请拆分后再导入。', 'error'); return; }
    const phrases = parseModelPhrases(text);
    if (!phrases.length) { feedback('model-message', '请先粘贴非空的纯文本短句。', 'error'); return; }
    $('model-phrases').value = [...parseModelPhrases($('model-phrases').value), ...phrases].join('\n');
    modelDraftChanged(); feedback('model-message', '已追加导入草稿；尚未去重，也未保存后台。', 'success');
  };
  $('model-export').onclick = () => {
    if ($('model-export').disabled) return;
    $('model-transfer').value = exportModelPhrases(parseModelPhrases($('model-phrases').value));
    feedback('model-message', '纯文本已显示在导入 / 导出区，可选择复制；未修改后台。', 'success');
  };
  for (const [id, action] of [['model-deduplicate', 'deduplicate'], ['model-clear', 'clear']]) $(id).onclick = () => {
    if ($(id).disabled) return;
    modelConfirmation = action; renderModelSettings();
  };
  $('model-cancel-action').onclick = () => { modelConfirmation = ''; renderModelSettings(); };
  $('model-confirm-action').onclick = () => {
    if ($('model-confirm-action').disabled || !modelConfirmation) return;
    const action = modelConfirmation;
    $('model-phrases').value = modelConfirmation === 'clear' ? '' : deduplicateModelPhrases(parseModelPhrases($('model-phrases').value)).join('\n');
    modelDraftChanged();
    feedback('model-message', action === 'clear' ? '已清空短句池草稿，尚未保存。' : '已对短句池草稿去重，尚未保存。', 'success');
  };
  $('generation-form').onsubmit = event => { event.preventDefault(); return submitGeneration(); };
  $('generation-verify').onclick = () => submitGeneration(true);
  $('generation-consent').onchange = renderGeneration;
  for (const id of ['generation-model', 'generation-count']) $(id).oninput = () => {
    if ($('generation-fields').disabled) return;
    $('generation-consent').checked = false; renderGeneration();
  };
  $('generation-refresh-accounts').onclick = () => reloadGenerationAccounts(true);
  $('generation-account').oninput = () => {
    if ($('generation-fields').disabled) return;
    clearModelCatalog('generation');
    const id = resolveDisplayAccount($('generation-account').value), selected = generationCatalog?.accounts.find(account => account.id === id);
    if (selected?.provider === 'antigravity' && generationAccountIdentity?.provider !== 'antigravity' || selected && generationAccountIdentity && selected.provider !== generationAccountIdentity.provider) $('generation-model').value = '';
    if (selected) generationAccountIdentity = {id: selected.id, provider: selected.provider};
    $('generation-consent').checked = false; renderGeneration();
  };
  $('generation-use-default').onclick = () => {
    if ($('generation-fields').disabled) return;
    $('generation-model').value = $('model-default').value; $('generation-consent').checked = false;
    feedback('generation-message', '已按你的操作填入草稿默认模型，请确认它属于所选账号提供方且实际可用；尚未调用模型。'); renderGeneration();
  };
  $('generation-select-all').onclick = () => {
    if ($('generation-select-all').disabled) return;
    generationTask.candidates.forEach((phrase, index) => generationSelected.add(index)); renderGeneration();
  };
  $('generation-apply').onclick = applyGenerationCandidates;
  for (const id of Object.values(settingsFields)) $(id).addEventListener('input', () => { renderSettings(); rememberFeedback('settings-message', '草稿尚未保存，请核对差异后保存。'); });
  $('five-hour-query').onchange = () => toggleRule('fiveHour', $('five-hour-query').checked);
  $('weekly-query').onchange = () => toggleRule('weekly', $('weekly-query').checked);
  $('wake-settings-form').onsubmit = event => { event.preventDefault(); return saveWakeSettings(); };
  $('wake-settings-reload').onclick = () => reloadWakeSettings(true, true);
  $('wake-overview-reload').onclick = () => reloadWakeSettings(false, true);
  $('wake-settings-consent').onchange = () => { if ($('wake-settings-consent').checked) acknowledgeWakeConsent(); renderWakeSettings(); };
  $('wake-overview-consent').onchange = () => {
    if ($('wake-overview-consent').checked) {
      const pendingEnable = wakeConsentRequested; acknowledgeWakeConsent(); wakeConsentRequested = false; renderWakeSettings();
      if (pendingEnable) return saveWakeSettings(true, true);
    }
    renderWakeSettings();
  };
  $('auto-wake').onchange = () => { if (!$('auto-wake').checked) wakeConsentRequested = false; return saveWakeSettings(true, $('auto-wake').checked); };
  for (const id of Object.values(wakeFields)) $(id).addEventListener('input', () => {
    if ($('wake-settings-fields').disabled) return;
    $('wake-settings-consent').checked = false; renderWakeSettings(); rememberFeedback('wake-settings-message', '唤醒草稿尚未保存，请核对差异后保存。');
  });
  $('wake-manual-form').onsubmit = event => { event.preventDefault(); return submitManualWake(); };
  $('wake-manual-verify').onclick = () => submitManualWake(true);
  $('wake-manual-consent').onchange = () => { manualWake = wakeState(resolveDisplayAccount($('wake-account').value)); renderManualWake(); };
  $('wake-account').oninput = () => { if (!$('wake-manual-fields').disabled) { $('wake-manual-consent').checked = false; manualWake = wakeState(resolveDisplayAccount($('wake-account').value)); renderManualWake(); } };
  $('wake-history-refresh').onclick = () => loadWakeJobs(true);
  $('history-refresh').onclick = () => { void loadHistory(); if (historySelected && !historyDetailLoading) void readHistoryDetail(); };
  $('history-search').oninput = () => changeHistoryFilter();
  for (const id of ['history-kind', 'history-source', 'history-trigger', 'history-date', 'history-page-size']) $(id).onchange = () => changeHistoryFilter(true);
  for (const button of document.querySelectorAll('[data-history-status]')) button.onclick = () => { clearTimeout(historyTimer); historyFilters.status = button.dataset.historyStatus; historyFilters.page = 1; void loadHistory(); };
  $('history-reset').onclick = () => {
    $('history-search').value = ''; $('history-kind').value = ''; $('history-source').value = ''; $('history-trigger').value = ''; $('history-date').value = 'all'; historyFilters.status = ''; changeHistoryFilter(true);
  };
  $('history-previous').onclick = () => changeHistoryPage(Math.max(1, historyFilters.page - 1));
  $('history-next').onclick = () => changeHistoryPage(historyFilters.page + 1);
  $('history-verify').onclick = () => readHistoryDetail();
  $('history-copy').onclick = copyHistoryID;
  $('history-detail-close').onclick = () => {
    const opener = historyDetailOpener;
    historyDetailSequence++; historySelected = null; historyJob = null; historyDetailLoading = false; historyDetailError = ''; historyDetailOpener = null; clearHistoryCopy(); renderHistory();
    if (opener && document.documentElement.contains(opener)) opener.focus();
  };
  $('accounts-search').addEventListener('input', changeFilter); $('accounts-filter').addEventListener('change', changeFilter);
  $('next').onclick = async () => {
    if (!connected || updatingAccounts || !nextCursor) return;
    previousCursors.push(cursor); cursor = nextCursor; pageStart += accountsData.length;
    try { await accounts(); } catch (error) { cursor = previousCursors.pop() || ''; pageStart = Math.max(0, pageStart - PAGE_SIZE); report(error); }
  };
  $('previous').onclick = async () => {
    if (!connected || updatingAccounts || !previousCursors.length) return;
    const previous = cursor; cursor = previousCursors.pop(); pageStart = Math.max(0, pageStart - PAGE_SIZE);
    try { await accounts(); } catch (error) { previousCursors.push(cursor); cursor = previous; pageStart += PAGE_SIZE; report(error); }
  };
  for (const button of document.querySelectorAll('[data-page]')) button.addEventListener('click', () => { if (button.dataset.recordTarget === 'tasks') recordsPage = 'tasks'; navigate(button.dataset.page); });
  for (const button of document.querySelectorAll('[data-action="batch"]')) button.addEventListener('click', () => button.id === 'header-query' ? querySelectedAccounts() : submitQuery());
  function resumeUpdates() {
    if (!connected || document.hidden) return;
    void refreshCallerNames(true);
    scheduleClock();
    void refresh(); monitor(generation);
  }
  document.addEventListener?.('visibilitychange', () => {
    if (document.hidden) { clearTimeout(timeTimer); monitor(generation); } else { applyHostTheme(); resumeUpdates(); }
  });
  context.addEventListener?.('focus', () => { applyHostTheme(); resumeUpdates(); });
  context.addEventListener?.('storage', event => {
    if (event.key === null || event.key === 'api-key-names:v1:' + loginAddress(context, base)) void refreshCallerNames();
  });
  context.addEventListener?.('resize', fitHistoryDetail);
  context.addEventListener?.('scroll', fitHistoryDetail, {passive: true});
  context.addEventListener?.('pagehide', event => {
    if (event.persisted) clearTimeout(pollTimer); else stop();
  });
  context.addEventListener?.('online', resumeUpdates);
  context.addEventListener?.('pageshow', event => {
    if (event.persisted) resumeUpdates();
  });
  navigate('overview'); controls(); renderAccounts(); renderTasks(); renderEvents(); renderDiagnostics();
  const saved = readLogin(context, base);
  $('auto-login').checked = saved.remember;
  if (saved.key) void connect(saved.key, saved.remember, false);
})();
