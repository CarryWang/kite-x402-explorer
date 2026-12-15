// 观察页使用真实 App，写入页只操作同源原生 Storage；跨页通知由浏览器实际产生。
async(page)=>{
  const origin='http://127.0.0.1:5246',proofStoreName='kite_x402_proof_records_v1',results=[],pageErrors=[];
  const address=digit=>`0x${digit.repeat(40)}`;
  const base={timestamp:'2026-11-01T00:00:00Z',httpMethod:'GET',network:'eip155:2368',tokenSymbol:'pieUSD',tokenAddress:address('4'),amountFormatted:'0.001 pieUSD',amountRaw:'1000000000000000',payerAddress:address('1'),payToAddress:address('5'),responseStatus:200,status:'simulated'};
  const alpha={...base,id:'cross-alpha',serviceName:'alpha',serviceDisplayName:'Alpha Cross-tab Fixture',endpointPath:'/v1/alpha'};
  const beta={...base,id:'cross-beta',serviceName:'beta',serviceDisplayName:'Beta Cross-tab Fixture',endpointPath:'/v1/beta'};
  const initial=JSON.stringify([alpha]);let expectedRawStorage=initial,forbiddenCalls=0;
  page.setDefaultTimeout(5000);page.on('pageerror',error=>pageErrors.push(String(error)));
  await page.context().route('**/*',route=>{
    const url=new URL(route.request().url());
    if(/rpc|facilitator/.test(url.hostname)||url.pathname.startsWith('/api/mock-x402'))forbiddenCalls++;
    if(url.origin!==origin)return route.abort();
    if(url.pathname==='/storage-writer.html')return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Offline storage writer</title>'});
    if(url.pathname==='/api/services')return route.fulfill({json:{services:[],registry:{source:'official',commit:null,fetchedAt:null,stale:false,errors:[]}}});
    if(url.pathname.startsWith('/api/'))return route.fulfill({status:503,body:'Offline cross-tab regression'});
    return route.continue();
  });
  await page.addInitScript(({origin,proofStoreName,initial})=>{
    if(location.origin!==origin)return;localStorage.clear();sessionStorage.clear();localStorage.setItem(proofStoreName,initial);
    window.__crossWalletCalls=0;window.__crossClipboardCalls=0;
    window.ethereum={request:async()=>{window.__crossWalletCalls++;throw new Error('No wallet operations');}};
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{window.__crossClipboardCalls++;throw new Error('No clipboard operations');}}});
  },{origin,proofStoreName,initial});
  const writer=await page.context().newPage();
  const check=(value,message)=>{if(!value)throw new Error(message);};
  const trigger=()=>page.locator('header.navbar').getByRole('button',{name:/^Proofs/});
  const heading=()=>page.getByRole('heading',{name:'Persistent Proof Logs',exact:true});
  const drawer=()=>heading().locator('..').locator('..').locator('..').locator('..').locator('..');
  const expectUI=async(names)=>{
    await page.waitForFunction(count=>{
      const button=[...document.querySelectorAll('header.navbar button')].find(el=>el.textContent.replace(/\s/g,'').startsWith('Proofs'));
      return button?.textContent.replace(/\s/g,'')==='Proofs'+(count>0?count:'');
    },names.length);
    for(const name of [alpha.serviceDisplayName,beta.serviceDisplayName])await drawer().getByText(name,{exact:true}).waitFor({state:names.includes(name)?'visible':'hidden'});
  };
  const remoteWrite=async(raw)=>{
    await writer.evaluate(({proofStoreName,raw})=>{if(raw===null)localStorage.removeItem(proofStoreName);else localStorage.setItem(proofStoreName,raw);},{proofStoreName,raw});
    expectedRawStorage=raw;
  };
  async function scenario(name,run){let failure,proof={};
    try{
      await writer.goto(origin+'/storage-writer.html');await page.setViewportSize({width:1440,height:1100});expectedRawStorage=initial;await page.goto(origin);
      await page.getByText('No directory entries.',{exact:true}).waitFor();await trigger().click();await heading().waitFor();await expectUI([alpha.serviceDisplayName]);
      proof=await run();
    }catch(error){failure=String(error);}
    const current=await page.evaluate(proofStoreName=>localStorage.getItem(proofStoreName),proofStoreName);
    const peer=await writer.evaluate(proofStoreName=>localStorage.getItem(proofStoreName),proofStoreName);
    const rawStoragePreserved=current===expectedRawStorage&&peer===expectedRawStorage;
    const calls=await page.evaluate(()=>({wallet:window.__crossWalletCalls,clipboard:window.__crossClipboardCalls}));
    if(!rawStoragePreserved||calls.wallet!==0||calls.clipboard!==0||forbiddenCalls!==0)failure='Raw storage or no-payment/clipboard invariant failed';
    results.push({name,passed:!failure,...(failure?{error:failure}:proof),rawStoragePreserved});await page.goto('about:blank');
  }
  try{
    await scenario('initial persisted record and reported-evidence boundary remain visible',async()=>{
      check(await drawer().getByText('Reported payment records; verify settlement and balances independently',{exact:true}).count()===1,'evidence boundary missing');return {initialCount:1,reportedEvidenceBoundaryPreserved:true};
    });
    await scenario('same-tab delete still updates the drawer and badge',async()=>{
      await drawer().getByText(alpha.serviceDisplayName,{exact:true}).click();await drawer().getByRole('button',{name:'Delete',exact:true}).click();expectedRawStorage='[]';await expectUI([]);return {sameTabDeleteNotified:true};
    });
    await scenario('unrelated local key and peer sessionStorage leave proofs unchanged',async()=>{
      await writer.evaluate(({proofStoreName})=>{localStorage.setItem('appearancePreference','fixture-value');sessionStorage.setItem(proofStoreName,'not-shared');},{proofStoreName});
      await expectUI([alpha.serviceDisplayName]);return {unrelatedAndSessionStorageIgnored:true};
    });
    await scenario('native cross-tab append updates the existing badge and open drawer',async()=>{
      await remoteWrite(JSON.stringify([beta,alpha]));await expectUI([alpha.serviceDisplayName,beta.serviceDisplayName]);return {names:[alpha.serviceDisplayName,beta.serviceDisplayName],badgeCount:2,nativeStorageEvent:true};
    });
    await scenario('native removeItem in the peer empties the existing badge and drawer',async()=>{
      await remoteWrite(null);await expectUI([]);return {badgeCount:0,nativeRemoveItem:true};
    });
    await scenario('native clear in the peer updates proof views without a reload',async()=>{
      await writer.evaluate(()=>localStorage.clear());expectedRawStorage=null;await expectUI([]);return {badgeCount:0,nativeClear:true};
    });
    await scenario('peer changes reuse valid-record filtering while preserving raw storage',async()=>{
      await remoteWrite(JSON.stringify([beta,{id:'not-a-proof'}]));await expectUI([beta.serviceDisplayName]);return {names:[beta.serviceDisplayName],badgeCount:1,invalidRowExcluded:true};
    });
  }finally{await writer.close();}
  return {results,pageErrors,passed:results.filter(r=>r.passed).length,failed:results.filter(r=>!r.passed).length,actualAppViews:true,componentsStylesStateUnreplaced:true,nativeTwoPageStorageEvents:true,forbiddenCalls,realWalletRPCSigningOrPayment:false,realUserDataModified:false,syntheticSameTabDeleteExecuted:true,physicalClipboardOrAssistiveDeviceClaimed:false};
}
