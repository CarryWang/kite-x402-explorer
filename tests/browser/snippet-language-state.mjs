// 在真实App详情中选择示例语言；仅模拟HTTP/剪贴板传输，不替换组件、CSS或状态。
async(page)=>{
  const origin='http://127.0.0.1:5236',results=[],pageErrors=[];
  const tabs=['cURL','TypeScript','Python','Go','Rust','Agent Tool','Swarm DAG','State Channel'];
  let forbiddenCalls=0;
  const service={schema:1,name:'alpha-data',display_name:'Alpha Data',status:'testnet',description:'Synthetic offline snippet selector fixture.',maintainer:{github:'fixture-maintainer'},base_url:'https://alpha-data.example',network:'eip155:2368',pay_to:`0x${'1'.repeat(40)}`,upstream:{name:'Offline fixture',url:'https://upstream.example'},endpoints:[{method:'GET',path:'/v1/data',summary:'Read fixture data',example_request:{},price_usd:'0.003'}],categories:['data'],tags:['fixture']};
  page.setDefaultTimeout(5000);page.on('pageerror',error=>pageErrors.push(String(error)));
  await page.context().route('**/*',route=>{
    const url=new URL(route.request().url());
    if(/rpc|facilitator/.test(url.hostname)||url.pathname.startsWith('/api/mock-x402'))forbiddenCalls++;
    if(url.origin!==origin)return route.abort();
    if(url.pathname==='/api/services')return route.fulfill({json:{services:[service],registry:{source:'official',commit:null,fetchedAt:null,stale:false,errors:[]}}});
    if(url.pathname.startsWith('/api/'))return route.fulfill({status:503,body:'Offline snippet regression'});
    return route.continue();
  });
  await page.addInitScript(()=>{
    if(location.origin!=='http://127.0.0.1:5236')return;
    localStorage.clear();sessionStorage.clear();window.__snippetCopies=[];window.__snippetWalletCalls=0;
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__snippetCopies.push(text);}}});
    window.ethereum={request:async()=>{window.__snippetWalletCalls++;throw new Error('Snippet selection must not request a wallet');}};
  });
  const check=(value,message)=>{if(!value)throw new Error(message);};
  const generator=()=>page.getByTitle('Copy snippet',{exact:true}).locator('..').locator('..');
  const select=async(name,key)=>{
    const button=generator().getByRole('button',{name,exact:true});
    if(key){await button.focus();await button.press(key);check(await button.evaluate(e=>e===document.activeElement),'selection lost keyboard focus');}
    else await button.click();
  };
  const code=()=>generator().locator('pre.code-block').textContent();
  const digest=text=>page.evaluate(async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(b=>b.toString(16).padStart(2,'0')).join(''),text);
  const expectSelected=async name=>{
    const group=generator();
    const state=await group.getByRole('button').evaluateAll(els=>els.filter(el=>el.title!=='Copy snippet').map(el=>({name:el.textContent.trim(),pressed:el.getAttribute('aria-pressed')})));
    check(state.length===tabs.length&&state.every((r,i)=>r.name===tabs[i]),'language choices changed');
    check(state.every(r=>r.pressed===(r.name===name?'true':'false')),'selected language is not uniquely exposed: '+JSON.stringify(state));
    return state;
  };
  async function scenario(name,run){try{
    await page.setViewportSize({width:1440,height:1100});await page.goto(origin);
    await page.getByText('Directory loaded.',{exact:true}).waitFor();
    await page.locator('main select').first().selectOption('0');
    await page.getByRole('button',{name:'Details & Spec',exact:true}).click();await generator().scrollIntoViewIfNeeded();
    const proof=await run();check(await page.evaluate(()=>window.__snippetWalletCalls)===0&&forbiddenCalls===0,'unexpected wallet/RPC/payment operation');
    results.push({name,passed:true,...proof});
  }catch(error){results.push({name,passed:false,error:String(error)});}finally{await page.goto('about:blank');}}
  await scenario('existing eight language outputs and copy transfers remain complete',async()=>{
    const hashes={};
    for(const name of tabs){
      await select(name);const text=await code();check(Boolean(text),'empty snippet');hashes[name]=await digest(text);
      await page.getByTitle('Copy snippet',{exact:true}).click();await generator().getByText('Copied',{exact:true}).waitFor();
      const copies=await page.evaluate(()=>window.__snippetCopies);check(copies.at(-1)===text,'copy transfer differs from displayed snippet');
    }
    check(new Set(Object.values(hashes)).size===8,'language choices stopped producing distinct snippets');
    check(await page.evaluate(()=>window.__snippetCopies.length)===8,'unexpected copy transfer count');return {codeSHA256:hashes,copyTransfers:8};
  });
  await scenario('initial cURL choice exposes unique selected state',async()=>({state:await expectSelected('cURL')}));
  await scenario('all eight click selections expose the displayed language',async()=>{
    const states=[];
    for(const name of tabs){await select(name);states.push({name,state:await expectSelected(name),codeSHA256:await digest(await code())});}
    return {states};
  });
  await scenario('Enter and Space selection retain focus and update state',async()=>{
    const states=[];
    for(const [name,key] of [['Python','Enter'],['Rust','Space']]){await select(name,key);states.push({name,key,state:await expectSelected(name)});}
    return {states};
  });
  await scenario('reselecting the current language keeps content and selection',async()=>{
    await select('TypeScript');const text=await code();const before=await expectSelected('TypeScript');await select('TypeScript');
    check(await code()===text,'reselection changed displayed code');return {before,after:await expectSelected('TypeScript')};
  });
  await scenario('copying the chosen snippet does not change selected language',async()=>{
    await select('Go');const text=await code();await page.getByTitle('Copy snippet',{exact:true}).click();await generator().getByText('Copied',{exact:true}).waitFor();
    check(await page.evaluate(()=>window.__snippetCopies.at(-1))===text,'copy lost selected code');return {state:await expectSelected('Go')};
  });
  await scenario('reopening details announces the reset default language',async()=>{
    await select('Python');await expectSelected('Python');await page.mouse.click(5,5);await page.getByTitle('Copy snippet',{exact:true}).waitFor({state:'hidden'});
    await page.getByRole('button',{name:'Details & Spec',exact:true}).click();return {state:await expectSelected('cURL')};
  });
  return {results,pageErrors,passed:results.filter(r=>r.passed).length,failed:results.filter(r=>!r.passed).length,actualAppViews:true,componentsStylesStateUnreplaced:true,forbiddenCalls,realWalletRPCSigningOrPayment:false,screenReaderDeviceAuditClaimed:false,physicalClipboardClaimed:false};
}
