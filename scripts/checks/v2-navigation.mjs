import assert from 'node:assert/strict';

export async function checkNavigation({evaluate, waitFor, reload, screenshot, networkRequests}) {
  async function click(selector) {
    const clicked = await evaluate(`(() => {
      const node = document.querySelector(${JSON.stringify(selector)});
      if (!node?.getClientRects().length || node.disabled) return false;
      node.focus(); node.click(); return true;
    })()`);
    assert.ok(clicked, 'Expected a visible, enabled control: ' + selector);
  }
  const primary = page => click(`#primary-navigation [data-page="${page}"]`);
  async function openDirectory() {
    await primary('diagnostics');
    await click('.settings-home a[href="#/settings/directory"]');
  }
  async function expectSettings(child, title) {
    const page = child ? 'settings/' + child : 'diagnostics';
    await waitFor(() => evaluate('document.body?.dataset.page === ' + JSON.stringify(page)), 'Expected ' + page);
    assert.deepEqual(await evaluate(`[location.hash, document.querySelector("#page-title").textContent,
      document.querySelector("#settings-breadcrumb").hidden,
      document.querySelector("#primary-navigation [data-page=diagnostics]").getAttribute("aria-current"),
      document.querySelectorAll("[data-view]:not([hidden])").length]`),
      [child ? '#/settings/' + child : '#/settings', title, !child, 'page', 1]);
  }
  async function expectRead(start, resource, filter) {
    await waitFor(() => networkRequests.slice(start).some(request => {
      const url = new URL(request.url);
      return request.method === 'GET' && url.pathname.endsWith('/' + resource) && filter(url.searchParams);
    }), 'Missing filtered read of ' + resource);
  }

  assert.equal(await evaluate('document.querySelector("#account-card").closest("[data-view]").dataset.view'), 'accounts');
  assert.equal(await evaluate('document.querySelector("#account-card").getClientRects().length'), 0);
  await click('#overview-accounts');
  await evaluate('document.querySelector("#accounts-search").value="previous search"; document.querySelector("#accounts-search").dispatchEvent(new Event("input"))');
  await primary('overview');
  await click('[data-account-target="quota_exhausted"]');
  await waitFor(() => evaluate('document.querySelectorAll("#accounts .account-row").length === 3'), 'Expected the three exhausted fixture accounts');
  assert.equal(await evaluate('document.querySelector("#accounts-search").value'), '');
  assert.equal(await evaluate('document.querySelector("[data-account-filter=quota_exhausted]").getAttribute("aria-pressed")'), 'true');

  await primary('overview'); await click('#overview-accounts');
  await waitFor(() => evaluate('document.querySelectorAll("#accounts .account-row").length === 6'), 'Expected the full first account page');
  const accountLabel = await evaluate('document.querySelector("#accounts .account-row:nth-child(2) .account-identity").textContent');
  await click('#accounts .account-row:nth-child(2) .account-identity');
  await click('#account-view-cards');
  await waitFor(() => evaluate('document.querySelector("#reset-page-summary").textContent.includes("共 1 个账号")'), 'Account detail did not filter cards');
  assert.equal(await evaluate('document.querySelector("#reset-search").value'), accountLabel);
  await click('#reset-tab-attempts');
  assert.match(await evaluate('document.querySelector("#reset-page-summary").textContent'), /共 0 条兑换记录/);
  await evaluate('document.querySelector("#reset-search").value=""; document.querySelector("#reset-search").dispatchEvent(new Event("input"))');
  assert.match(await evaluate('document.querySelector("#reset-page-summary").textContent'), /共 1 条兑换记录/);

  await primary('overview'); await click('#overview-show-attention');
  assert.equal(await evaluate('document.activeElement.id'), 'overview-attention-title');
  await click('#overview-attention [data-render-key="unknown"] button');
  assert.equal(await evaluate('document.querySelector("[data-history-status=unknown]").getAttribute("aria-pressed")'), 'true');
  await evaluate('document.querySelector("#history-search").value="old task"; document.querySelector("#history-source").value="manual"; document.querySelector("#history-source").dispatchEvent(new Event("change"))');
  for (const type of ['query', 'wake']) {
    await primary('query');
    if (type === 'wake') await click('#automation-navigation [data-page=wake]');
    const start = networkRequests.length;
    await click(`[data-view="${type}"] [data-task-type="${type}"]`);
    await expectRead(start, 'task-history', q => q.get('type') === type && !['status', 'source', 'search', 'from', 'to'].some(key => q.has(key)));
    assert.deepEqual(await evaluate('[document.querySelector("#task-history-root").hidden,document.querySelector("#history-kind").value,document.querySelector("#history-search").value]'), [false, type, '']);
  }
  for (const status of ['running', 'queued']) {
    await primary('overview');
    const start = networkRequests.length;
    await click(`[data-task-status="${status}"]`);
    await expectRead(start, 'task-history', q => q.get('status') === status && !q.has('type'));
  }

  await primary('diagnostics'); await expectSettings('', '设置');
  await click('.settings-home a[href="#/settings/display"]'); await expectSettings('display', '显示偏好');
  await evaluate('history.back()'); await expectSettings('', '设置');
  await evaluate('history.forward()'); await expectSettings('display', '显示偏好');
  await click('#settings-breadcrumb a'); await expectSettings('', '设置');
  await click('.settings-home a[href="#/settings/runtime"]'); await expectSettings('runtime', '运行诊断');
  await reload();
  await waitFor(() => evaluate('performance.getEntriesByType("navigation")[0]?.type === "reload" && document.querySelector("#login-section")?.hidden && document.querySelector("#diagnostics-content").textContent.includes("schema")'), 'Direct visit did not restore live diagnostics');
  await expectSettings('runtime', '运行诊断');
  await openDirectory(); await expectSettings('directory', '功能设置与结果'); await screenshot('feature-directory.png');
  await click('.feature-directory [data-focus-target=model-preview-summary]');
  assert.equal(await evaluate('document.activeElement.id'), 'model-preview-summary');
  await evaluate('history.back()'); await expectSettings('directory', '功能设置与结果');
  await click('.feature-directory [data-card-tab=attempts]');
  assert.equal(await evaluate('document.querySelector("#reset-tab-attempts").getAttribute("aria-pressed")'), 'true');
  await click('#reset-tab-cards');

  for (const [id, page] of [['routing-requests', 'users'], ['routing-analysis', 'analysis']]) {
    await primary('scheduling');
    await waitFor(() => evaluate('!document.querySelector("#scheduling-fields").disabled && document.querySelector("#routing-requests").textContent==="查看项目请求"'), 'Saved project not loaded');
    const start = networkRequests.length;
    await click('#' + id);
    await expectRead(start, 'traffic', q => q.get('kind') === page && q.get('project') === 'backend' && !q.has('from'));
    assert.equal(await evaluate('document.querySelector("#runtime-records-root").dataset.recordPage'), page);
  }

  await openDirectory(); await click('.feature-directory a[href="#/settings/connection"]');
  await expectSettings('connection', 'CPA 连接');
  assert.equal(await evaluate('document.querySelector("#settings-connection-state").textContent'), '已连接');
  await evaluate('history.back()'); await expectSettings('directory', '功能设置与结果');
  const allRequests = networkRequests.length;
  await click('.feature-directory [data-record-target=users]');
  await expectRead(allRequests, 'traffic', q => q.get('kind') === 'users' && !q.has('project') && !q.has('from'));

  await primary('scheduling');
  await evaluate('const cap=document.querySelector("#routing-cap"); cap.value="7"; cap.dispatchEvent(new Event("input",{bubbles:true}))');
  await primary('query'); await click('#automation-navigation [data-page=cards]');
  await evaluate('const force=document.querySelector("#cards-force"); force.value="900"; force.dispatchEvent(new Event("input",{bubbles:true}))');
  assert.equal(await evaluate('document.querySelector("#scheduling-scope").textContent'), '本次将保存：项目调度、重置卡');
  await click('#scheduling-scope');
  assert.match(await evaluate('document.querySelector("#scheduling-diff").textContent'), /2 → 7.*1800 → 900/);
  await screenshot('shared-save-preview.png');
  await click('#scheduling-reload');
  await waitFor(() => evaluate('document.querySelector("#scheduling-changes").hidden'), 'Reload did not discard both drafts');
  await primary('overview'); await click('#overview-accounts'); await primary('overview');
}
