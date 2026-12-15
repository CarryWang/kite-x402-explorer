// 在真实目录卡片和详情页复现跨服务状态；只隔离HTTP/剪贴板，不替换App、CSS或状态。
async(page)=>{
  const origin='http://127.0.0.1:5240',results=[],pageErrors=[];
  let forbiddenCalls=0;
  const endpoint=(path,price)=>({method:'GET',path,summary:'Offline endpoint '+path,example_request:{},price_usd:price});
  const base={schema:1,status:'testnet',description:'Synthetic offline detail fixture.',maintainer:{github:'fixture-maintainer'},base_url:'https://offline.example',network:'eip155:2368',pay_to:`0x${'1'.repeat(40)}`,upstream:{name:'Offline',url:'https://upstream.example'},categories:['data'],tags:['fixture']};
  const services=[{...base,name:'alpha-data',display_name:'Alpha Data',endpoints:[endpoint('/v1/alpha/one','0.001'),endpoint('/v1/alpha/two','0.009')]},{...base,name:'beta-data',display_name:'Beta Data',endpoints:[endpoint('/v1/beta/one','0.002'),endpoint('/v1/beta/two','0.007')]},{...base,name:'gamma-data',display_name:'Gamma Data',endpoints:[endpoint('/v1/gamma/only','0.005')]}];
  page.setDefaultTimeout(5000);page.on('pageerror',error=>pageErrors.push(String(error)));
  await page.context().route('**/*',route=>{
    const url=new URL(route.request().url());
    if(/rpc|facilitator/.test(url.hostname)||url.pathname.startsWith('/api/mock-x402'))forbiddenCalls++;
    if(url.origin!==origin)return route.abort();
    if(url.pathname==='/api/services')return route.fulfill({json:{services,registry:{source:'official',commit:null,fetchedAt:null,stale:false,errors:[]}}});
    if(url.pathname.startsWith('/api/'))return route.fulfill({status:503,body:'Offline detail regression'});
    return route.continue();
  });
  await page.addInitScript(()=>{
    if(location.origin!=='http://127.0.0.1:5240')return;
    localStorage.clear();sessionStorage.clear();window.__detailCopies=[];window.__detailWalletCalls=0;
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>window.__detailCopies.push(text)}});
    window.ethereum={request:async()=>{window.__detailWalletCalls++;throw new Error('Detail inspection must not request a wallet');}};
  });
  const check=(value,message)=>{if(!value)throw new Error(message);};
  const generator=()=>page.getByTitle('Copy snippet',{exact:true}).locator('..').locator('..');
  const panel=()=>generator().locator('..').locator('..').locator('..');
  const endpointButton=path=>panel().getByRole('button',{name:'GET '+path,exact:true});
  const open=async(name,key)=>{
    const card=page.locator('.glass-card').filter({has:page.getByRole('heading',{name,exact:true})});
    const button=card.getByRole('button',{name:'Details & Spec',exact:true});
    if(key){await button.focus();await button.press(key);}else await button.click();
    await generator().waitFor();
  };
  const close=async()=>{await page.mouse.click(5,5);await page.getByTitle('Copy snippet',{exact:true}).waitFor({state:'hidden'});};
  const observe=async()=>({code:await generator().locator('pre.code-block').textContent(),choices:await panel().getByRole('button').evaluateAll(els=>els.filter(el=>el.children.length===2&&el.children[0].textContent.trim()==='GET'&&el.children[1].textContent.trim().startsWith('/v1/')).map(el=>({label:el.children[0].textContent.trim()+' '+el.children[1].textContent.trim(),selected:el.style.background.includes('0, 245, 255')})))});
  const expectTarget=async(path,price)=>{
    const actual=await observe();check(actual.code.includes(path),'wrong endpoint snippet: '+JSON.stringify(actual));
    check(actual.choices.filter(r=>r.selected).length===1&&actual.choices.some(r=>r.label==='GET '+path&&r.selected),'detail choice does not identify rendered endpoint: '+JSON.stringify(actual));
    check(await panel().getByText('$'+price,{exact:true}).count()===1,'displayed price does not match current endpoint');return {path,price,choices:actual.choices};
  };
  async function scenario(name,run){try{
    await page.setViewportSize({width:1440,height:1100});await page.goto(origin);await page.getByText('Directory loaded.',{exact:true}).waitFor();await page.locator('main select').first().selectOption('0');
    const proof=await run();check(await page.evaluate(()=>window.__detailWalletCalls)===0&&forbiddenCalls===0,'unexpected wallet/RPC/payment operation');results.push({name,passed:true,...proof});
  }catch(error){results.push({name,passed:false,error:String(error)});}finally{await page.goto('about:blank');}}
  await scenario('a first detail open shows that service first endpoint',async()=>{await open('Beta Data');return {target:await expectTarget('/v1/beta/one','0.002')};});
  await scenario('same-open endpoint language and copy actions keep the selected target',async()=>{
    await open('Alpha Data');await endpointButton('/v1/alpha/two').click();await generator().getByRole('button',{name:'Python',exact:true}).click();
    const text=await generator().locator('pre.code-block').textContent();await page.getByTitle('Copy snippet',{exact:true}).click();await generator().getByText('Copied',{exact:true}).waitFor();
    check(await page.evaluate(()=>window.__detailCopies.at(-1))===text,'copy did not retain selected endpoint');return {target:await expectTarget('/v1/alpha/two','0.009'),fullCodeCopied:true};
  });
  for(const [name,from,to,target,price,key] of [
    ['Alpha second endpoint must not carry into Beta details','Alpha Data','Beta Data','/v1/beta/one','0.002',null],
    ['Beta second endpoint must not carry into Alpha details','Beta Data','Alpha Data','/v1/alpha/one','0.001',null],
    ['reopening the same service restores its first endpoint','Alpha Data','Alpha Data','/v1/alpha/one','0.001',null],
    ['keyboard-opened details do not inherit the previous service endpoint','Alpha Data','Beta Data','/v1/beta/one','0.002','Enter'],
    ['a one-endpoint service retains one selected choice after another service','Alpha Data','Gamma Data','/v1/gamma/only','0.005',null],
  ])await scenario(name,async()=>{
    await open(from);await endpointButton(from==='Beta Data'?'/v1/beta/two':'/v1/alpha/two').click();const before=await observe();await close();await open(to,key);return {before,after:await expectTarget(target,price)};
  });
  return {results,pageErrors,passed:results.filter(r=>r.passed).length,failed:results.filter(r=>!r.passed).length,actualAppViews:true,componentsStylesStateUnreplaced:true,forbiddenCalls,realWalletRPCSigningOrPayment:false,physicalClipboardClaimed:false};
}
