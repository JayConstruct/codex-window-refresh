import assert from 'node:assert/strict';

// Uses only the browser runner's local traffic fixture.
export async function checkRecords({evaluate, cdp, waitFor, screenshot, networkRequests}) {
  const rows = '.rr-table tbody tr[tabindex="0"]';
  async function ready(count) {
    await waitFor(() => evaluate(`document.querySelectorAll('${rows}').length===${count}&&!document.querySelector('[aria-label="每页记录数"]').disabled`), 'Record list did not settle');
  }
  async function setField(label, value) {
    await evaluate(`(()=>{const input=document.querySelector('[aria-label="${label}"]');input.value=${JSON.stringify(value)};input.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  }
  async function escape() {
    await cdp('Input.dispatchKeyEvent', {type:'keyDown', key:'Escape', code:'Escape', windowsVirtualKeyCode:27});
    await cdp('Input.dispatchKeyEvent', {type:'keyUp', key:'Escape', code:'Escape', windowsVirtualKeyCode:27});
  }
  await evaluate(`document.querySelector('[data-page=history]').click();document.querySelector('[data-record-page=users]').click()`);
  await ready(20);
  assert.equal(await evaluate(`document.querySelector('.rr-detail').open`), false, 'Details opened without selecting a record');
  assert.equal(networkRequests.some(request => { const url = new URL(request.url); return url.pathname.endsWith('/traffic') && url.searchParams.has('id'); }), false, 'List eagerly fetched a hidden detail');
  assert.deepEqual(await evaluate(`Array.from(document.querySelectorAll('.rr-table thead th')).map(cell=>cell.dataset.column)`), ['time','caller','model','account','result','latency','input','cached','output','project','reason']);
  assert.deepEqual(await evaluate(`['input','cached','output'].map(id=>document.querySelector('.rr-table tbody tr [data-column="'+id+'"]').textContent)`), ['8,120','6,000','1,420']);
  assert.deepEqual(await evaluate(`['input','cached','output'].map(id=>document.querySelector('[data-rr-key="request-07"] [data-column="'+id+'"]').textContent)`), ['—','—','—'], 'Unknown usage became zero');
  await screenshot('records-table-desktop.png');

  await evaluate(`document.querySelector('.rr-columns summary').click();document.querySelector('.rr-columns input[data-column=cached]').click()`);
  assert.equal(await evaluate(`document.querySelectorAll('.rr-table [data-column=cached]').length`), 0);
  await evaluate(`document.querySelector('.rr-columns input[data-column=request]').click();document.querySelector('.rr-columns input[data-column=request]').focus()`);
  assert.equal(await evaluate(`document.querySelector('.rr-table tbody [data-column=request]').title`), 'req-request-01');
  assert.equal(await evaluate(`document.querySelector('.rr-columns input[data-column=time]').disabled`), true);
  await screenshot('records-columns.png');
  await escape();
  assert.equal(await evaluate(`document.querySelector('.rr-columns').open`), false);
  await evaluate(`window.recordRow=document.querySelector('${rows}');window.recordCell=recordRow.querySelector('[data-column=model]');document.querySelector('.rr-list-panel>.rr-table-scroll').scrollTop=180;document.getElementById('refresh').click()`);
  await ready(20);
  assert.equal(await evaluate(`recordRow===document.querySelector('${rows}')&&recordCell===recordRow.querySelector('[data-column=model]')&&document.querySelector('.rr-list-panel>.rr-table-scroll').scrollTop===180`), true, 'Refresh replaced rows or reset scrolling');
  assert.equal(await evaluate(`document.querySelectorAll('.rr-table [data-column=cached]').length`), 0, 'Refresh lost the column selection');
  await evaluate(`document.querySelector('.rr-columns summary').click();document.querySelector('.rr-reset-columns').click();document.querySelector('.rr-columns summary').click()`);

  await evaluate(`document.querySelector('.rr-list-panel>.rr-table-scroll').scrollTop=0;document.querySelector('${rows}').focus();document.querySelector('${rows}').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}))`);
  await waitFor(() => evaluate(`document.querySelector('.rr-detail').open&&document.querySelectorAll('.rr-attempt').length===2`), 'Keyboard did not open full request details');
  await evaluate(`document.querySelector('.rr-routing-evidence summary').click();window.recordDetails=document.querySelector('.rr-detail-content');document.getElementById('refresh').click()`);
  await ready(20);
  assert.equal(await evaluate(`document.querySelector('.rr-detail').open&&document.querySelector('.rr-detail-content')===recordDetails&&document.querySelector('.rr-routing-evidence').open`), true, 'Refresh lost open detail state');
  await screenshot('records-detail-desktop.png');
  await escape();
  assert.equal(await evaluate(`!document.querySelector('.rr-detail').open&&document.activeElement===document.querySelector('${rows}')`), true, 'Escape failed to close and restore row focus');
  await evaluate(`document.getElementById('refresh').click()`); await ready(20);
  assert.equal(await evaluate(`document.querySelector('.rr-detail').open`), false, 'Refresh reopened dismissed details');
  await evaluate(`document.querySelector('${rows}').click();Array.from(document.querySelectorAll('.rr-detail-actions button')).find(button=>button.textContent==='查看同会话请求').click()`);
  await ready(1);
  assert.equal(await evaluate(`!document.querySelector('.rr-detail').open&&document.querySelector('${rows}').dataset.rrKey==='request-01'`), true, 'Same-session action left a modal open or lost the request scope');
  await evaluate(`Array.from(document.querySelectorAll('.rr-more button')).find(button=>button.textContent==='清除筛选').click()`); await ready(20);

  await setField('每页记录数', '50'); await ready(50);
  assert.ok(networkRequests.some(request => { const url = new URL(request.url); return url.pathname.endsWith('/traffic') && url.searchParams.get('limit') === '50' && url.searchParams.get('page') === '1'; }));
  await evaluate(`document.querySelector('.rr-pagination [aria-label="下一页"]').click()`);
  await waitFor(() => evaluate(`document.querySelector('.rr-pagination').textContent.includes('显示 51–100')`), 'Next page did not fetch the next 50 records');
  await setField('每页记录数', '100'); await ready(100);
  assert.equal(await evaluate(`document.querySelector('.rr-pagination').textContent.includes('显示 1–100')`), true, 'Changing page size did not reset pagination');
  await evaluate(`document.querySelector('.rr-more summary').click()`);
  await setField('结果筛选', 'unknown'); await ready(1);
  assert.equal(await evaluate(`document.querySelector('.rr-table tbody .rr-badge').textContent`), '结果未知');
  await setField('结果筛选', 'failed'); await ready(0);
  assert.equal(await evaluate(`document.querySelector('.rr-table .rr-empty').textContent.includes('暂无运行记录')&&document.querySelector('.rr-pagination [aria-label="下一页"]').disabled`), true);
  await screenshot('records-empty.png');
  await evaluate(`Array.from(document.querySelectorAll('.rr-more button')).find(button=>button.textContent==='清除筛选').click();document.querySelector('.rr-more').open=false`);
  await ready(100); await setField('每页记录数','20'); await ready(20);

  for (const width of [1586, 390]) {
    await cdp('Emulation.setDeviceMetricsOverride', {width, height:width===390?844:992, deviceScaleFactor:1, mobile:false});
    for (const theme of ['light','white','dark']) {
      await evaluate(`localStorage.setItem('cli-proxy-theme',JSON.stringify({state:{theme:'${theme}'},version:0}));dispatchEvent(new StorageEvent('storage',{key:'cli-proxy-theme'}));scrollTo(0,0)`);
      assert.equal(await evaluate(`document.documentElement.scrollWidth<=innerWidth`), true, 'Records exceeded viewport');
      await screenshot(`records-table-${theme}-${width}.png`);
      await evaluate(`document.querySelector('${rows}').click()`);
      await waitFor(() => evaluate(`document.querySelector('.rr-detail').open&&document.querySelectorAll('.rr-attempt').length===2`), 'Detail did not reopen');
      assert.equal(await evaluate(`(()=>{const r=document.querySelector('.rr-detail').getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight})()`), true, 'Detail exceeded viewport');
      await screenshot(`records-detail-${theme}-${width}.png`);
      await escape();
    }
  }
  await evaluate(`document.querySelector('[data-record-page=plugin]').click()`);
  await ready(18);
  assert.equal(await evaluate(`document.querySelector('.rr-detail').open`), false);
  await evaluate(`document.querySelector('[data-rr-key="plugin-wake-02"]').click()`);
  await waitFor(() => evaluate(`document.querySelector('.rr-detail').open&&document.querySelector('.rr-response-text')?.textContent.includes('响应读取中断')`), 'Plugin response details were lost');
  await screenshot('records-plugin-detail-mobile.png');
  await evaluate(`Array.from(document.querySelectorAll('.rr-detail-actions button')).find(button=>button.textContent==='查看关联任务').click()`);
  await waitFor(() => evaluate(`!document.querySelector('.rr-detail').open&&document.querySelector('[data-record-page=tasks]').getAttribute('aria-selected')==='true'`), 'Related task action left the records modal open');
  await evaluate(`document.querySelector('[data-record-page=analysis]').click()`);
  await waitFor(() => evaluate(`document.querySelectorAll('.rr-matrix-value').length>0`), 'Routing analysis failed');
  await evaluate(`document.querySelector('.rr-matrix-value').click()`);
  await waitFor(() => evaluate(`document.querySelector('[aria-label="项目筛选"]').value!==''&&document.querySelectorAll('${rows}').length>0`), 'Analysis drilldown failed');
  assert.equal(await evaluate(`document.querySelector('.rr-detail').open`), false);
  const queries = networkRequests.map(request => new URL(request.url)).filter(url => url.pathname.endsWith('/traffic')).map(url => url.searchParams);
  assert.ok(queries.some(query => query.get('kind') === 'plugin' && query.get('type') === 'list'));
  assert.ok(queries.some(query => query.get('kind') === 'users' && query.get('type') === 'list'));
  assert.ok(queries.some(query => query.get('kind') === 'analysis'));
  assert.ok(queries.every(query => !(query.has('id') || query.get('kind') === 'analysis') || !query.has('type')));
  console.log('Records Chromium checks passed: full-width table, reported usage, columns, paging, filters, on-demand dialog, keyboard/focus, refresh stability, plugin details, analysis drilldown and three desktop/mobile themes.');
}
