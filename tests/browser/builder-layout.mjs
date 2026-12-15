// 真实App响应式编辑器；只隔离HTTP/外部网络及剪贴板传输，不替换组件或CSS。
async(page)=>{
  const origin='http://127.0.0.1:5224',results=[],pageErrors=[];
  let initialYamlSHA256;
  const service={schema:1,name:'alpha-data',display_name:'Alpha Data',status:'testnet',description:'Synthetic offline responsive builder fixture.',maintainer:{github:'fixture-maintainer'},base_url:'https://alpha-data.example',network:'eip155:2368',pay_to:`0x${'1'.repeat(40)}`,upstream:{name:'Offline fixture',url:'https://upstream.example'},endpoints:[{method:'GET',path:'/v1/data',summary:'Read fixture data',example_request:{},price_usd:'0.003'}],categories:['data'],tags:['fixture']};
  page.setDefaultTimeout(5000);page.on('pageerror',e=>pageErrors.push(String(e)));
  await page.context().route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==='/api/services')return route.fulfill({json:{services:[service],registry:{source:'official',commit:null,fetchedAt:null,stale:false,errors:[]}}});
    if(url.pathname.startsWith('/api/'))return route.fulfill({status:503,body:'Offline Builder layout fixture'});
    return route.continue();
  });
  await page.addInitScript(()=>{
    if(location.origin!=='http://127.0.0.1:5224')return;
    localStorage.clear();sessionStorage.clear();window.__builderCopies=[];window.__builderWalletCalls=0;
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>window.__builderCopies.push(text)}});
    window.ethereum={request:async()=>{window.__builderWalletCalls++;throw new Error('No wallet operation belongs in responsive form regression');}};
  });
  const check=(v,m)=>{if(!v)throw new Error(m);};
  const yaml=()=>page.locator('main pre.code-block').textContent();
  async function open(width){
    // 先通过现有真实导航进入Builder，再调整视口；不声称修复独立的移动导航问题。
    await page.setViewportSize({width:1440,height:1100});await page.goto(origin);
    await page.getByText('Directory loaded.',{exact:true}).waitFor();await page.locator('main select').first().selectOption('0');
    await page.getByRole('button',{name:'Manifest Builder',exact:true}).click();
    const heading=page.getByRole('heading',{name:'Service Manifest Visual Builder'});await heading.waitFor();
    await page.setViewportSize({width,height:1100});await page.evaluate(()=>{window.scrollTo(0,0);return new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));});
    return heading.locator('..').locator('..').locator('..');
  }
  async function measure(root){
    return root.evaluate(e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,width:r.width,clientWidth:e.clientWidth,scrollWidth:e.scrollWidth,controls:[...e.querySelectorAll('input,textarea,select,button')].filter(n=>n.getClientRects().length).map(n=>{const b=n.getBoundingClientRect();return {tag:n.tagName,name:n.placeholder||n.textContent.trim()||n.value,left:b.left,right:b.right,width:b.width};})};});
  }
  function contained(bounds){return bounds.scrollWidth<=bounds.clientWidth+1&&bounds.controls.every(r=>r.left>=bounds.left-1&&r.right<=bounds.right+1);}
  async function scenario(name,width,run){
    try{const root=await open(width),proof=await run(root);check(await page.evaluate(()=>window.__builderWalletCalls)===0,'unexpected wallet access');results.push({name,width,passed:true,...proof});}
    catch(error){results.push({name,width,passed:false,error:String(error)});}
    finally{await page.goto('about:blank');}
  }
  await scenario('existing complete YAML copy and preset output remain intact',1440,async()=>{
    const text=await yaml();check(text.includes('agent-reasoning-engine'),'default manifest missing');
    initialYamlSHA256=await page.evaluate(async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(b=>b.toString(16).padStart(2,'0')).join(''),text);
    await page.getByRole('button',{name:'Copy',exact:true}).click();await page.getByRole('button',{name:'Copied',exact:true}).waitFor();
    check(await page.evaluate(value=>window.__builderCopies.length===1&&window.__builderCopies[0]===value,text),'incomplete YAML copied');
    await page.getByRole('button',{name:'Blank',exact:true}).click();check((await yaml()).includes('my-custom-service'),'preset broken');return {fullYAMLCopied:true,presetWorks:true};
  });
  for(const width of [320,375,480,768,1024,1440])await scenario('builder controls fit the content column before and after adding an endpoint',width,async root=>{
    const before=await measure(root);check(contained(before),'initial editor overflows: '+JSON.stringify(before));
    const slug=page.getByPlaceholder('e.g. agent-weather-engine',{exact:true});await slug.fill('responsive-service');
    check((await yaml()).includes('responsive-service'),'slug did not update actual YAML');
    const add=page.getByRole('button',{name:'Add Endpoint',exact:true});await add.focus();await page.keyboard.press('Enter');
    const paths=page.getByPlaceholder('/v1/resource',{exact:true});check(await paths.count()===2,'endpoint was not added');
    await paths.last().fill('/v1/responsive');const summaries=page.getByPlaceholder('Summary describing what this endpoint returns (10-200 chars)...',{exact:true});
    await summaries.last().fill('Responsive endpoint editing uses the actual controlled input.');
    check((await yaml()).includes('/v1/responsive'),'new endpoint did not update YAML');
    // 聚焦可能滚动视口；恢复横向起点后再检查，不能靠自动滚动掩盖裁切。
    await page.evaluate(()=>window.scrollTo(0,window.scrollY));
    const after=await measure(root);check(contained(after),'expanded editor overflows: '+JSON.stringify(after));
    return {before,after,keyboardAdditionAndActualEditing:true};
  });
  return {results,pageErrors,passed:results.filter(r=>r.passed).length,failed:results.filter(r=>!r.passed).length,initialYamlSHA256,actualAppBuilder:true,componentsOrStylesReplaced:false,clipboardTransportMocked:true,physicalClipboardIntegrationClaimed:false,realWalletRPCSigningOrPayment:false,mobileNavigationRepairClaimed:false};
}
