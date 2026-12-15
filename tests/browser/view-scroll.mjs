// 直接以目标视口加载真实App；只隔离外部HTTP，不替换Navbar、CSS或React状态。
async(page)=>{
  const origin='http://127.0.0.1:5232',results=[],pageErrors=[];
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
    if(location.origin!=='http://127.0.0.1:5232')return;
    localStorage.clear();sessionStorage.clear();window.__navbarWalletCalls=0;
    window.ethereum={request:async()=>{window.__navbarWalletCalls++;throw new Error('Navigation must not access a wallet');}};
  });
  const check=(value,message)=>{if(!value)throw new Error(message);};
  const nav=()=>page.locator('header.navbar');
  const select=(name,keyboard=false)=>keyboard?nav().getByRole('button',{name,exact:true}).press('Enter'):nav().getByRole('button',{name,exact:true}).click();
  const heading=name=>page.getByRole('heading',{name,exact:true});
  const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const scroll=async y=>{await page.evaluate(value=>window.scrollTo(0,value),y);await settle();const actual=await page.evaluate(()=>scrollY);check(actual>=y-1,'fixture page did not reach the requested scroll offset');return actual;};
  const atTop=async name=>{await heading(name).waitFor();await settle();const state=await heading(name).evaluate(el=>({scrollY,headingTop:el.getBoundingClientRect().top}));check(state.scrollY===0&&state.headingTop>=0,'new view opens below its beginning: '+JSON.stringify(state));return state;};
  async function scenario(name,width,run){try{await page.setViewportSize({width,height:600});await page.goto(origin);await page.getByText('Directory loaded.',{exact:true}).waitFor();const proof=await run();check(await page.evaluate(()=>window.__navbarWalletCalls)===0&&forbiddenCalls===0,'unexpected wallet/RPC/payment operation');results.push({name,width,passed:true,...proof});}catch(error){results.push({name,width,passed:false,error:String(error)});}finally{await page.goto('about:blank');}}
  for(const [name,source,target,width,keyboard] of [
    ['Docs to Builder starts at the beginning','Architecture & Docs','Manifest Builder',1440,false],
    ['Builder to Docs starts at the beginning','Manifest Builder','Architecture & Docs',1280,false],
    ['Docs to directory starts at the beginning','Architecture & Docs','Services Directory',1920,false],
    ['keyboard view selection starts at the beginning','Architecture & Docs','Manifest Builder',1440,true],
  ])await scenario(name,width,async()=>{await select(source);const from=source==='Manifest Builder'?'Service Manifest Visual Builder':'Architecture & Project History';await heading(from).waitFor();const before=await scroll(source==='Manifest Builder'?450:650);if(keyboard)await nav().getByRole('button',{name:target,exact:true}).focus();await select(target,keyboard);const to=target==='Manifest Builder'?'Service Manifest Visual Builder':target==='Services Directory'?'Autonomous Agent Service Hub':'Architecture & Project History';return {before,after:await atTop(to)};});
  await scenario('selecting the current view keeps its reading position',1440,async()=>{await select('Architecture & Docs');await heading('Architecture & Project History').waitFor();const before=await scroll(650);await select('Architecture & Docs');await settle();const after=await page.evaluate(()=>scrollY);check(after===before,'current view was unnecessarily scrolled');return {before,after};});
  await scenario('opening and closing proof logs keeps the current reading position',1440,async()=>{await select('Architecture & Docs');await heading('Architecture & Project History').waitFor();const before=await scroll(650);await select('Proofs');const title=heading('Persistent Proof Logs');await title.waitFor();const toolbar=title.locator('..').locator('..').locator('..').locator('..');await toolbar.getByRole('button').last().click();await title.waitFor({state:'hidden'});await settle();const after=await page.evaluate(()=>scrollY);check(after===before,'proof drawer reset the current view');return {before,after};});
  await scenario('network filters within the directory keep its scroll position',1440,async()=>{const before=await scroll(150);await select('Testnet (pieUSD)');await heading('Alpha Testnet').waitFor();check(await heading('Beta Mainnet').count()===0,'mainnet entry was not filtered');await settle();const after=await page.evaluate(()=>scrollY);check(after===before,'network filtering reset the current view');return {before,after};});
  return {results,pageErrors,passed:results.filter(r=>r.passed).length,failed:results.filter(r=>!r.passed).length,actualAppViews:true,componentsStylesStateUnreplaced:true,forbiddenCalls,realWalletRPCSigningOrPayment:false};
}
