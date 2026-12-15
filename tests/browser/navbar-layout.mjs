// 直接以目标视口加载真实App；只隔离外部HTTP，不替换Navbar、CSS或React状态。
async(page)=>{
  const origin='http://127.0.0.1:5225',results=[],pageErrors=[];
  let forbiddenCalls=0;
  const base={schema:1,status:'testnet',description:'Synthetic offline navigation fixture.',maintainer:{github:'fixture-maintainer'},base_url:'https://offline.example',pay_to:`0x${'1'.repeat(40)}`,upstream:{name:'Offline',url:'https://upstream.example'},endpoints:[{method:'GET',path:'/v1/data',summary:'Read offline fixture data',example_request:{},price_usd:'0.003'}],categories:['data'],tags:['fixture']};
  const services=[{...base,name:'alpha-testnet',display_name:'Alpha Testnet',network:'eip155:2368'},{...base,name:'beta-mainnet',display_name:'Beta Mainnet',status:'live',network:'eip155:2366'}];
  page.setDefaultTimeout(5000);
  page.on('pageerror',error=>pageErrors.push(String(error)));
  await page.context().route('**/*',route=>{
    const url=new URL(route.request().url());
    if(/rpc|facilitator/.test(url.hostname)||url.pathname.startsWith('/api/mock-x402'))forbiddenCalls++;
    if(url.origin!==origin)return route.abort();
    if(url.pathname==='/api/services')return route.fulfill({json:{services,registry:{source:'official',commit:null,fetchedAt:null,stale:false,errors:[]}}});
    if(url.pathname.startsWith('/api/'))return route.fulfill({status:503,body:'Offline navigation regression'});
    return route.continue();
  });
  await page.addInitScript(()=>{
    if(location.origin!=='http://127.0.0.1:5225')return;
    localStorage.clear();sessionStorage.clear();window.__navbarWalletCalls=0;
    window.ethereum={request:async()=>{window.__navbarWalletCalls++;throw new Error('Navigation must not access a wallet');}};
  });
  const check=(value,message)=>{if(!value)throw new Error(message);};
  const header=()=>page.locator('header.navbar');
  const button=name=>header().getByRole('button',{name,exact:true});
  const card=name=>page.locator('main').getByRole('heading',{name,exact:true});
  const resetOrigin=()=>page.evaluate(()=>{window.scrollTo(0,0);return new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});
  const measure=()=>header().evaluate(element=>{
    const rect=element.getBoundingClientRect();
    return {left:rect.left,right:rect.right,clientWidth:element.clientWidth,scrollWidth:element.scrollWidth,controls:[...element.querySelectorAll('button,.brand')].map(node=>{
      const bounds=node.getBoundingClientRect(),style=getComputedStyle(node);
      return {name:node.textContent.trim(),left:bounds.left,right:bounds.right,width:bounds.width,top:bounds.top,height:bounds.height,fontSize:style.fontSize,padding:style.padding};
    })};
  });
  const contained=bounds=>bounds.controls.length===10&&bounds.scrollWidth<=bounds.clientWidth+1&&bounds.controls.every(control=>control.width>0&&control.height>0&&control.left>=bounds.left-1&&control.right<=bounds.right+1);
  async function keyboard(name){await button(name).focus();await page.keyboard.press('Enter');}
  async function navigation(){
    // 验证真实Tab切换，但不触发诊断、签名或付款按钮。
    await keyboard('Manifest Builder');await page.getByRole('heading',{name:'Service Manifest Visual Builder',exact:true}).waitFor();
    await keyboard('Architecture & Docs');await page.getByRole('heading',{name:'Architecture & Project History',exact:true}).waitFor();
    await keyboard('Testnet E2E Suite');await page.getByRole('heading',{name:'Kite Testnet Diagnostic Suite',exact:true}).waitFor();
    await keyboard('x402 Playground');await page.getByText('The demo payment playground is unavailable for this directory source. Directory metadata does not verify a payment destination.',{exact:true}).waitFor();
    await keyboard('Services Directory');await card('Alpha Testnet').waitFor();await card('Beta Mainnet').waitFor();
  }
  async function filters(){
    await keyboard('Testnet (pieUSD)');await card('Alpha Testnet').waitFor();check(await card('Beta Mainnet').count()===0,'mainnet card remains in testnet selection');
    await keyboard('Mainnet (USDC.e)');await card('Beta Mainnet').waitFor();check(await card('Alpha Testnet').count()===0,'testnet card remains in mainnet selection');
    await keyboard('All');await card('Alpha Testnet').waitFor();await card('Beta Mainnet').waitFor();
  }
  async function scenario(name,width,run){
    try{
      await page.setViewportSize({width,height:1100});await page.goto(origin);
      await page.getByText('Directory loaded.',{exact:true}).waitFor();await resetOrigin();
      const proof=await run();
      check(await page.evaluate(()=>window.__navbarWalletCalls)===0&&forbiddenCalls===0,'unexpected wallet, RPC, facilitator or simulated payment call');
      results.push({name,width,passed:true,...proof});
    }catch(error){results.push({name,width,passed:false,error:String(error)});}
    finally{await page.goto('about:blank');}
  }
  await scenario('existing desktop navigation, network filters and proof drawer remain operational',1440,async()=>{
    const before=await measure();await navigation();await filters();
    await keyboard('Proofs');const heading=page.getByRole('heading',{name:'Persistent Proof Logs',exact:true});await heading.waitFor();
    const toolbar=heading.locator('..').locator('..').locator('..').locator('..');await toolbar.getByRole('button').last().click();await heading.waitFor({state:'hidden'});
    await resetOrigin();return {before,after:await measure(),actualNavigation:true,actualNetworkFilters:true,actualProofDrawer:true};
  });
  for(const width of [320,375,480,768,1024,1440])await scenario('all header controls fit on initial load and remain reachable after actual navigation',width,async()=>{
    const before=await measure();check(contained(before),'initial header overflows: '+JSON.stringify(before));
    await navigation();await filters();await resetOrigin();
    const after=await measure();check(contained(after),'header overflows after navigation: '+JSON.stringify(after));
    return {before,after,actualNavigation:true,actualNetworkFilters:true};
  });
  return {results,pageErrors,passed:results.filter(result=>result.passed).length,failed:results.filter(result=>!result.passed).length,actualAppNavbar:true,componentsOrStylesReplaced:false,directMobileInitialLoad:true,realWalletRPCSigningOrPayment:false,forbiddenCalls};
}
