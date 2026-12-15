// 真实 App 的布局与闲置报告回归；从不执行诊断、签名、RPC 或付款。
async page => {
  const origin='http://127.0.0.1:5250',results=[],pageErrors=[];
  let forbiddenCalls=0;
  page.setDefaultTimeout(5000);
  page.on('pageerror',error=>pageErrors.push(String(error)));
  await page.context().unroute('**/*');
  await page.context().route('**/*',route=>{
    const url=new URL(route.request().url());
    if(/rpc|facilitator/.test(url.hostname)||url.pathname.startsWith('/api/mock-x402'))forbiddenCalls++;
    if(url.origin!==origin)return route.abort();
    if(url.pathname==='/api/services')return route.fulfill({json:{services:[],registry:{source:'official',commit:null,fetchedAt:null,stale:false,errors:[]}}});
    if(url.pathname.startsWith('/api/')){forbiddenCalls++;return route.fulfill({status:503,body:'Offline layout regression'});}
    return route.continue();
  });
  await page.addInitScript(()=>{
    if(location.origin!=='http://127.0.0.1:5250')return;
    localStorage.clear();sessionStorage.clear();window.__e2eLayoutWalletCalls=0;
    window.ethereum={request:async()=>{window.__e2eLayoutWalletCalls++;throw new Error('Layout must not request a wallet');}};
  });
  const check=(value,message)=>{if(!value)throw new Error(message);};
  await page.setViewportSize({width:1440,height:1000});
  await page.goto(origin);
  await page.getByRole('button',{name:'Testnet E2E Suite',exact:true}).click();
  await page.getByRole('heading',{name:'Kite Testnet Diagnostic Suite'}).waitFor();
  const heading=page.getByRole('heading',{name:'Test Scenarios (5)',exact:true});
  const measure=()=>heading.evaluate(h=>{
    const list=h.parentElement.parentElement,grid=list.parentElement,main=h.closest('main');
    const download=Array.from(main.querySelectorAll('button')).find(b=>b.textContent.includes('Download Report'));
    const run=Array.from(main.querySelectorAll('button')).find(b=>b.textContent.includes('Run All E2E Tests'));
    const rect=el=>{const r=el.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,clientWidth:el.clientWidth,scrollWidth:el.scrollWidth};};
    return {main:rect(main),root:rect(main.firstElementChild),grid:rect(grid),list:rect(list),logs:rect(grid.lastElementChild),toolbar:rect(download.parentElement),download:rect(download),run:rect(run),columns:getComputedStyle(grid).gridTemplateColumns,scenarios:list.querySelectorAll('.glass-card').length,names:Array.from(list.querySelectorAll('strong')).map(el=>el.textContent),walletCalls:window.__e2eLayoutWalletCalls};
  });
  const initial=await measure();
  check(initial.scenarios===5&&initial.names.every(name=>name.endsWith('— idle')),'all five scenarios must stay idle');
  check(await page.getByText('This suite does not submit payments or verify settlement; unavailable evidence remains failed or blocked.',{exact:false}).count()===1,'evidence boundary text missing');
  results.push({name:'five idle scenarios and diagnostic evidence boundary remain present',passed:true,names:initial.names});
  for(const width of [1440,320,360,375,480,768]){
    let evidence;
    try{
      await page.setViewportSize({width,height:1000});
      evidence=await measure();
      check(JSON.stringify(evidence.names)===JSON.stringify(initial.names),'viewport changed scenarios or status');
      check(evidence.main.scrollWidth<=evidence.main.clientWidth+1,'diagnostic content exceeds main area');
      check(evidence.grid.right<=evidence.main.right+1&&evidence.logs.right<=evidence.main.right+1,'execution logs exceed the content area');
      check(evidence.toolbar.right<=evidence.main.right+1&&evidence.download.left>=evidence.main.left-1,'report controls exceed the content area');
      if(width<=375)check(evidence.logs.top>=evidence.list.bottom-1,'narrow logs must follow the complete scenario list');
      if(width>=768)check(Math.abs(evidence.logs.top-evidence.list.top)<=1&&evidence.list.width>evidence.logs.width,'wide two-column proportion changed');
      check(evidence.walletCalls===0&&forbiddenCalls===0,'unexpected diagnostic/wallet/RPC operation');
      results.push({name:'actual diagnostic layout at '+width+'px',width,passed:true,evidence});
    }catch(error){results.push({name:'actual diagnostic layout at '+width+'px',width,passed:false,evidence,error:String(error)});}
  }
  const downloadReport=async()=>{
    const event=page.waitForEvent('download');
    await page.getByRole('button',{name:'Download Report',exact:true}).click();
    const download=await event;
    check(/^kite-testnet-e2e-report-\d{4}-\d{2}-\d{2}\.json$/.test(download.suggestedFilename()),'report filename changed');
    const stream=await download.createReadStream(),chunks=[];
    for await(const chunk of stream)chunks.push(chunk);
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  };
  await page.setViewportSize({width:320,height:1000});
  const before=await downloadReport();
  check(before.settlementVerified===false&&before.results.length===5&&before.results.every(row=>row.status==='idle'),'idle report cannot claim an executed check or settlement');
  check(before.logs.length===1&&before.logs[0].includes('Ready for execution.'),'initial report logs changed');
  results.push({name:'actual download retains all idle results and unverified settlement',passed:true,statuses:before.results.map(row=>row.status),settlementVerified:before.settlementVerified});
  await page.getByRole('button',{name:'Clear',exact:true}).click();
  const after=await downloadReport();
  check(after.logs.length===1&&after.logs[0].includes('Logs cleared.'),'clear does not affect the downloaded logs');
  check(JSON.stringify(after.results)===JSON.stringify(before.results),'clear changed scenario evidence');
  check(after.settlementVerified===false&&await page.evaluate(()=>window.__e2eLayoutWalletCalls)===0&&forbiddenCalls===0,'control ran unexpected diagnostics or payments');
  results.push({name:'clear and repeated download preserve idle evidence without diagnostics',passed:true,statuses:after.results.map(row=>row.status),settlementVerified:false});
  await page.getByRole('heading',{name:'Kite Testnet Diagnostic Suite'}).scrollIntoViewIfNeeded();
  await page.screenshot({path:'output/playwright/e2e-layout-320.png',fullPage:true});
  await page.setViewportSize({width:1440,height:1000});
  await page.getByRole('heading',{name:'Kite Testnet Diagnostic Suite'}).scrollIntoViewIfNeeded();
  await page.screenshot({path:'output/playwright/e2e-layout-1440.png',fullPage:true});
  return {results,pageErrors,passed:results.filter(r=>r.passed).length,failed:results.filter(r=>!r.passed).length,actualAppViews:true,componentsStylesStateUnreplaced:true,forbiddenCalls,realWalletRPCSigningOrPayment:false,diagnosticExecutionInvoked:false,physicalDeviceClaimed:false};
}
