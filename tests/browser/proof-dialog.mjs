// 合成日志走真实存储适配器；仅隔离网络，不替换 App、抽屉、样式或 React 状态。
async(page)=>{
  const origin='http://127.0.0.1:5244',key='kite_x402_proof_records_v1',results=[],pageErrors=[];
  const address=digit=>`0x${digit.repeat(40)}`;
  const base={timestamp:'2026-11-01T00:00:00Z',httpMethod:'GET',network:'eip155:2368',tokenSymbol:'pieUSD',tokenAddress:address('4'),amountFormatted:'0.001 pieUSD',amountRaw:'1000000000000000',payToAddress:address('5'),responseStatus:200};
  const proofs=[
    {...base,id:'fixture-alpha',serviceName:'alpha',serviceDisplayName:'Alpha Simulated Fixture',endpointPath:'/v1/alpha',payerAddress:address('1'),status:'simulated'},
    {...base,id:'fixture-beta',serviceName:'beta',serviceDisplayName:'Beta Expired Fixture',endpointPath:'/v1/beta',payerAddress:address('2'),status:'expired_sig'},
    {...base,id:'fixture-gamma',serviceName:'gamma',serviceDisplayName:'Gamma Aborted Fixture',endpointPath:'/v1/gamma',payerAddress:address('3'),status:'aborted_502',responseStatus:502},
  ];
  const storageJson=JSON.stringify(proofs);let forbiddenCalls=0,storageSHA256;
  page.setDefaultTimeout(5000);page.on('pageerror',error=>pageErrors.push(String(error)));
  await page.context().route('**/*',route=>{
    const url=new URL(route.request().url());
    if(/rpc|facilitator/.test(url.hostname)||url.pathname.startsWith('/api/mock-x402'))forbiddenCalls++;
    if(url.origin!==origin)return route.abort();
    if(url.pathname==='/api/services')return route.fulfill({json:{services:[],registry:{source:'official',commit:null,fetchedAt:null,stale:false,errors:[]}}});
    if(url.pathname.startsWith('/api/'))return route.fulfill({status:503,body:'Offline proof dialog regression'});
    return route.continue();
  });
  await page.addInitScript(({origin,key,storageJson})=>{
    if(location.origin!==origin)return;localStorage.clear();sessionStorage.clear();localStorage.setItem(key,storageJson);
    window.__proofDialogWalletCalls=0;window.__proofDialogClipboardCalls=0;
    window.ethereum={request:async()=>{window.__proofDialogWalletCalls++;throw new Error('No wallet action in proof-dialog inspection');}};
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{window.__proofDialogClipboardCalls++;throw new Error('No clipboard action in proof-dialog inspection');}}});
  },{origin,key,storageJson});
  const check=(value,message)=>{if(!value)throw new Error(message);};
  const heading=()=>page.getByRole('heading',{name:'Persistent Proof Logs',exact:true});
  const toolbar=()=>heading().locator('..').locator('..').locator('..').locator('..');
  const panel=()=>toolbar().locator('..');
  const trigger=()=>page.locator('header.navbar').getByRole('button',{name:/^Proofs/});
  const search=()=>page.getByPlaceholder('Search by service, endpoint, or txHash...',{exact:true});
  const close=()=>toolbar().locator('button').last();
  const dialog=()=>page.getByRole('dialog',{name:'Persistent Proof Logs',exact:true});
  const open=async()=>{await trigger().focus();await trigger().press('Enter');await heading().waitFor();};
  const controls=()=>panel().locator('button:visible:not([disabled]),a[href]:visible,input:visible:not([disabled]),select:visible:not([disabled]),textarea:visible:not([disabled])');
  const requireDialog=async()=>{check(await dialog().count()===1,'proof drawer is not a named dialog');check(await dialog().evaluate(el=>el.matches(':modal')),'proof drawer is not a native modal');};
  const stored=()=>page.evaluate(({key,expected})=>localStorage.getItem(key)===expected,{key,expected:storageJson});
  async function scenario(name,run){let proof={},failure;
    try{
      await page.setViewportSize({width:1440,height:1100});await page.goto(origin);await page.getByText('No directory entries.',{exact:true}).waitFor();await open();
      storageSHA256=await page.evaluate(async key=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(localStorage.getItem(key))))].map(v=>v.toString(16).padStart(2,'0')).join(''),key);
      proof=await run();
    }catch(error){failure=String(error);}
    const storageUnchanged=await stored(),calls=await page.evaluate(()=>({wallet:window.__proofDialogWalletCalls,clipboard:window.__proofDialogClipboardCalls}));
    if(!storageUnchanged||calls.wallet!==0||calls.clipboard!==0||forbiddenCalls!==0)failure='Storage/no-payment/no-clipboard invariant failed';
    results.push({name,passed:!failure,...(failure?{error:failure}:proof),storageUnchanged});await page.goto('about:blank');
  }
  await scenario('reported-record text and existing exact search remain unchanged',async()=>{
    for(const p of proofs)check(await panel().getByText(p.serviceDisplayName,{exact:true}).count()===1,'synthetic record missing');
    check(await panel().getByText('Reported payment records; verify settlement and balances independently',{exact:true}).count()===1,'evidence boundary missing');
    await search().fill('beta');check(await panel().getByText('Beta Expired Fixture',{exact:true}).count()===1&&await panel().getByText('Alpha Simulated Fixture',{exact:true}).count()===0,'ordinary search changed');
    return {names:proofs.map(p=>p.serviceDisplayName),exactSearchPreserved:true,reportedEvidenceBoundaryPreserved:true};
  });
  await scenario('pointer content and backdrop preserve search across close and reopen',async()=>{
    await search().fill('beta');await heading().click();check(await heading().isVisible(),'inside click dismissed drawer');
    await page.mouse.click(5,5);await heading().waitFor({state:'hidden'});await open();
    check(await search().inputValue()==='beta'&&await panel().getByText('Beta Expired Fixture',{exact:true}).count()===1,'reopen lost local search state');
    return {insideClickRetained:true,backdropClosed:true,reopenSearchPreserved:true};
  });
  await scenario('keyboard opening names the modal and moves focus inside',async()=>{
    await requireDialog();check(await dialog().evaluate(el=>el.contains(document.activeElement)),'initial focus stayed in background');return {namedNativeModal:true,initialFocusInside:true};
  });
  await scenario('forward Tab cycles from the final visible control',async()=>{
    await controls().last().focus();await page.keyboard.press('Tab');
    check(await controls().first().evaluate(el=>document.activeElement===el),'forward Tab left the drawer');return {forwardCycle:true};
  });
  await scenario('reverse Tab cycles from the first visible control',async()=>{
    await controls().first().focus();await page.keyboard.press('Shift+Tab');
    check(await controls().last().evaluate(el=>document.activeElement===el),'reverse Tab left the drawer');return {reverseCycle:true};
  });
  await scenario('open drawer prevents background controls taking focus',async()=>{
    await search().focus();await trigger().evaluate(el=>el.focus());
    check(await panel().evaluate(el=>el.contains(document.activeElement)),'background trigger accepted focus');return {backgroundFocusIsolated:true};
  });
  await scenario('Escape closes from a text field and restores the opener',async()=>{
    await search().focus();await page.keyboard.press('Escape');await heading().waitFor({state:'hidden'});
    check(await trigger().evaluate(el=>document.activeElement===el),'Escape did not restore the opener');return {escapeClosed:true,openerFocusRestored:true};
  });
  await scenario('named Close is keyboard operable and returns focus on every reopen',async()=>{
    const button=page.getByRole('button',{name:'Close proof logs',exact:true});check(await button.count()===1,'close control is unnamed');
    await button.focus();await button.press('Enter');await heading().waitFor({state:'hidden'});check(await trigger().evaluate(el=>document.activeElement===el),'Close did not restore the opener');
    await open();await requireDialog();await close().focus();await close().press('Enter');await heading().waitFor({state:'hidden'});
    check(await trigger().evaluate(el=>document.activeElement===el),'second close did not restore the opener');return {namedClose:true,keyboardClose:true,reopenFocusLifecycle:true};
  });
  return {results,pageErrors,passed:results.filter(r=>r.passed).length,failed:results.filter(r=>!r.passed).length,storageSHA256,actualAppViews:true,componentsStylesStateUnreplaced:true,forbiddenCalls,realWalletRPCSigningOrPayment:false,physicalClipboardOrAssistiveDeviceClaimed:false};
}
