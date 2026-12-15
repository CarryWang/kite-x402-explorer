// 真实App目录和顶部网络按钮，仅隔离HTTP及钱包；不替换组件、样式或React状态。
async(page)=>{
  const origin='http://127.0.0.1:5248',results=[],pageErrors=[];
  let forbiddenCalls=0;
  const base={schema:1,status:'testnet',description:'Synthetic offline directory filter fixture.',maintainer:{github:'fixture-maintainer'},base_url:'https://offline.example',network:'eip155:2368',pay_to:`0x${'1'.repeat(40)}`,upstream:{name:'Offline',url:'https://upstream.example'},tags:['fixture'],endpoints:[{method:'GET',path:'/v1/offline',summary:'Offline directory example',example_request:{},price_usd:'0.001'}]};
  const services=[{...base,name:'alpha-data',display_name:'Alpha Data',categories:['data']},{...base,name:'beta-finance',display_name:'Beta Finance',categories:['finance']}];
  page.setDefaultTimeout(5000);page.on('pageerror',error=>pageErrors.push(String(error)));
  await page.context().route('**/*',route=>{
    const url=new URL(route.request().url());
    if(/rpc|facilitator/.test(url.hostname)||url.pathname.startsWith('/api/mock-x402'))forbiddenCalls++;
    if(url.origin!==origin)return route.abort();
    if(url.pathname==='/api/services')return route.fulfill({json:{services,registry:{source:'official',commit:null,fetchedAt:null,stale:false,errors:[]}}});
    if(url.pathname.startsWith('/api/'))return route.fulfill({status:503,body:'Offline directory regression'});
    return route.continue();
  });
  await page.addInitScript(()=>{
    if(location.origin!=='http://127.0.0.1:5248')return;
    localStorage.clear();sessionStorage.clear();window.__directoryWalletCalls=0;
    window.ethereum={request:async()=>{window.__directoryWalletCalls++;throw new Error('Directory filters must not request a wallet');}};
  });
  const check=(value,message)=>{if(!value)throw new Error(message);};
  const search=()=>page.getByPlaceholder('Search paid services, categories, endpoints, or tags...');
  const network=value=>page.getByRole('button',{name:{all:'All',testnet:'Testnet (pieUSD)',mainnet:'Mainnet (USDC.e)'}[value],exact:true});
  const reset=()=>page.getByRole('button',{name:'Reset all filters',exact:true});
  const empty=()=>page.getByRole('button',{name:'Clear All Filters',exact:true});
  const names=()=>page.locator('main .glass-card h3').allTextContents();
  const storage=()=>page.evaluate(()=>JSON.stringify(Object.keys(localStorage).sort().map(k=>[k,localStorage.getItem(k)])));
  const expectAll=async()=>{
    await page.waitForFunction(()=>[...document.querySelectorAll('main .glass-card h3')].map(x=>x.textContent).sort().join('|')==='Alpha Data|Beta Finance');
    check(await network('all').evaluate(el=>el.style.fontWeight==='600'),'global network did not return to All');
    check(await search().inputValue()==='','query remained active');
    await reset().waitFor({state:'hidden'});
    return {visibleNames:(await names()).sort(),network:'all',query:'',resetHidden:true};
  };
  async function scenario(name,run){let before;try{
    await page.setViewportSize({width:1440,height:1100});await page.goto(origin);await page.getByText('Directory loaded.',{exact:true}).waitFor();await page.locator('main select').first().selectOption('0');
    await page.getByRole('heading',{name:'Alpha Data',exact:true}).waitFor();before=await storage();
    const proof=await run();check(await page.evaluate(()=>window.__directoryWalletCalls)===0&&forbiddenCalls===0,'unexpected wallet/RPC/payment operation');
    check(await storage()===before,'filter operation modified stored records');results.push({name,passed:true,...proof,rawStoragePreserved:true});
  }catch(error){results.push({name,passed:false,error:String(error),rawStoragePreserved:before===undefined||await storage()===before});}finally{await page.goto('about:blank');}}
  await scenario('All initially shows both services without active reset controls',expectAll);
  await scenario('local query reset retains the original All-network behavior',async()=>{
    await search().fill('Alpha');await page.getByRole('heading',{name:'Beta Finance',exact:true}).waitFor({state:'hidden'});await reset().click();return expectAll();
  });
  await scenario('empty-state Clear All Filters also clears the parent Mainnet filter',async()=>{
    await network('mainnet').click();await empty().waitFor();await empty().click();return expectAll();
  });
  await scenario('a populated network-only filter exposes the directory reset action',async()=>{
    await network('testnet').click();await reset().waitFor();await reset().click();return expectAll();
  });
  await scenario('directory reset clears global network together with query and category',async()=>{
    await network('mainnet').click();await search().fill('Alpha');await page.getByRole('button',{name:'DeFi & Security',exact:true}).click();await reset().click();return expectAll();
  });
  await scenario('keyboard empty-state reset restores the actual global network selection',async()=>{
    await network('mainnet').click();await empty().focus();await empty().press('Enter');return expectAll();
  });
  await scenario('network filters can be reapplied and cleared after an empty-state recovery',async()=>{
    await network('mainnet').click();await empty().click();await expectAll();await network('testnet').click();await reset().click();return expectAll();
  });
  return {results,pageErrors,passed:results.filter(r=>r.passed).length,failed:results.filter(r=>!r.passed).length,actualAppViews:true,componentsStylesStateUnreplaced:true,forbiddenCalls,realWalletRPCSigningOrPayment:false,realUserDataModified:false,physicalClipboardOrAssistiveDeviceClaimed:false};
}
