// 使用真实App导航与内容；仅隔离目录HTTP及外部网络，不替换状态、组件或样式。
async(page)=>{
  const origin='http://127.0.0.1:5234',results=[],pageErrors=[];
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
    if(location.origin!=='http://127.0.0.1:5234')return;
    localStorage.clear();sessionStorage.clear();window.__navbarWalletCalls=0;
    window.ethereum={request:async()=>{window.__navbarWalletCalls++;throw new Error('Navigation must not access a wallet');}};
  });
  const check=(value,message)=>{if(!value)throw new Error(message);};
  const nav=()=>page.locator('header.navbar nav');
  const select=(name,key)=>key?nav().getByRole('button',{name,exact:true}).press(key):nav().getByRole('button',{name,exact:true}).click();
  const state=()=>nav().getByRole('button').evaluateAll(els=>els.map(el=>({name:el.textContent.trim(),visual:el.classList.contains('active'),current:el.getAttribute('aria-current')})));
  const expectCurrent=async name=>{
    const rows=await state(),current=rows.filter(r=>r.current==='page');
    check(rows.length===5,'primary navigation lost a view');
    check(current.length===1&&current[0].name===name,'current view is not exposed uniquely: '+JSON.stringify(rows));
    check(rows.every(r=>r.visual===(r.name===name)&&r.current===(r.name===name?'page':null)),'visual and announced view disagree');
    return rows;
  };
  async function scenario(name,run){try{
    await page.setViewportSize({width:1440,height:900});await page.goto(origin);
    await page.getByText('Directory loaded.',{exact:true}).waitFor();
    const proof=await run();check(await page.evaluate(()=>window.__navbarWalletCalls)===0&&forbiddenCalls===0,'unexpected wallet/RPC/payment operation');
    results.push({name,passed:true,...proof});
  }catch(error){results.push({name,passed:false,error:String(error)});}finally{await page.goto('about:blank');}}
  await scenario('existing view switching still renders the selected content',async()=>{
    await select('Manifest Builder');await page.getByRole('heading',{name:'Service Manifest Visual Builder',exact:true}).waitFor();
    await select('Architecture & Docs');await page.getByRole('heading',{name:'Architecture & Project History',exact:true}).waitFor();
    return {renderedContentVerified:true};
  });
  await scenario('initial directory exposes exactly one current page',async()=>({state:await expectCurrent('Services Directory')}));
  await scenario('each primary view updates the current page and clears the previous one',async()=>{
    const transitions=[];
    for(const name of ['x402 Playground','Manifest Builder','Testnet E2E Suite','Architecture & Docs','Services Directory']){
      await select(name);transitions.push({name,state:await expectCurrent(name)});
    }
    return {transitions};
  });
  await scenario('Enter and Space selection update the current view',async()=>{
    const transitions=[];
    for(const [name,key] of [['Manifest Builder','Enter'],['Architecture & Docs','Space']]){
      const button=nav().getByRole('button',{name,exact:true});await button.focus();await select(name,key);
      transitions.push({name,key,state:await expectCurrent(name)});
    }
    return {transitions};
  });
  await scenario('reselecting the current view keeps its unique announcement',async()=>{
    await select('Architecture & Docs');const before=await expectCurrent('Architecture & Docs');await select('Architecture & Docs');
    return {before,after:await expectCurrent('Architecture & Docs')};
  });
  await scenario('network filtering keeps the directory current',async()=>{
    await page.locator('header.navbar').getByRole('button',{name:'Testnet (pieUSD)',exact:true}).click();
    await page.getByRole('heading',{name:'Alpha Testnet',exact:true}).waitFor();
    check(await page.getByRole('heading',{name:'Beta Mainnet',exact:true}).count()===0,'network filtering stopped working');
    return {state:await expectCurrent('Services Directory')};
  });
  await scenario('proof drawer actions retain the selected primary view',async()=>{
    await select('Architecture & Docs');await page.locator('header.navbar').getByRole('button',{name:'Proofs',exact:true}).click();
    const title=page.getByRole('heading',{name:'Persistent Proof Logs',exact:true});await title.waitFor();
    const opened=await expectCurrent('Architecture & Docs');
    await title.locator('..').locator('..').locator('..').locator('..').getByRole('button').last().click();
    await title.waitFor({state:'hidden'});return {opened,closed:await expectCurrent('Architecture & Docs')};
  });
  return {results,pageErrors,passed:results.filter(r=>r.passed).length,failed:results.filter(r=>!r.passed).length,actualAppViews:true,componentsStylesStateUnreplaced:true,forbiddenCalls,realWalletRPCSigningOrPayment:false,screenReaderDeviceAuditClaimed:false};
}
