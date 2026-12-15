// 真实App详情弹窗；仅隔离目录/健康HTTP和剪贴板传输，不替换组件、样式或状态。
async (page) => {
  const origin='http://127.0.0.1:5222';
  const results=[],pageErrors=[],codes={},typography={};
  const tabs=['cURL','TypeScript','Python','Go','Rust','Agent Tool','Swarm DAG','State Channel'];
  const service={schema:1,name:'alpha-data',display_name:'Alpha Data',status:'testnet',description:'Synthetic offline snippet selector fixture.',maintainer:{github:'fixture-maintainer'},base_url:'https://alpha-data.example',network:'eip155:2368',pay_to:`0x${'1'.repeat(40)}`,upstream:{name:'Offline fixture',url:'https://upstream.example'},endpoints:[{method:'GET',path:'/v1/data',summary:'Read fixture data',example_request:{},price_usd:'0.003'}],categories:['data'],tags:['fixture']};
  page.setDefaultTimeout(6000);
  page.on('pageerror',error=>pageErrors.push(String(error)));
  await page.context().route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==='/api/services')return route.fulfill({json:{services:[service],registry:{source:'official',commit:null,fetchedAt:null,stale:false,errors:[]}}});
    if(url.pathname.startsWith('/api/'))return route.fulfill({status:503,contentType:'text/plain',body:'Offline snippet layout fixture'});
    return route.continue();
  });
  await page.addInitScript(()=>{
    if(location.origin!=='http://127.0.0.1:5222')return;
    localStorage.clear();sessionStorage.clear();window.__snippetCopies=[];window.__snippetWalletCalls=0;
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>{window.__snippetCopies.push(text);}}});
    window.ethereum={request:async()=>{window.__snippetWalletCalls++;throw new Error('Wallet access is outside the snippet layout regression');}};
  });
  const check=(value,message)=>{if(!value)throw new Error(message);};
  async function open(width){
    await page.setViewportSize({width,height:1100});await page.goto(origin);
    await page.getByText('Directory loaded.',{exact:true}).waitFor();
    await page.locator('main select').first().selectOption('0');
    await page.getByRole('button',{name:'Details & Spec',exact:true}).click();
    const generator=page.getByTitle('Copy snippet',{exact:true}).locator('..').locator('..');
    await generator.scrollIntoViewIfNeeded();
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    return generator;
  }
  async function scenario(name,width,run){
    try{const generator=await open(width);const proof=await run(generator);check(await page.evaluate(()=>window.__snippetWalletCalls)===0,'unexpected wallet request');results.push({name,width,passed:true,...proof});}
    catch(error){results.push({name,width,passed:false,error:String(error)});}
    finally{await page.goto('about:blank');}
  }
  await scenario('existing cURL copy returns the complete displayed snippet',1440,async generator=>{
    const before=await generator.locator('pre.code-block').textContent();
    await page.getByTitle('Copy snippet',{exact:true}).click();
    await generator.getByText('Copied',{exact:true}).waitFor();
    const copied=await page.evaluate(()=>window.__snippetCopies);
    check(copied.length===1&&copied[0]===before,'copy did not receive the full displayed cURL');
    return {fullSnippetCopied:true};
  });
  for(const width of [320,375,480,768,1024,1440]){
    await scenario('all language choices stay inside their selector and remain operable',width,async generator=>{
      const header=generator.locator(':scope > div').first();
      const bounds=await header.evaluate(element=>{
        const rect=element.getBoundingClientRect();
        return {left:rect.left,right:rect.right,clientWidth:element.clientWidth,scrollWidth:element.scrollWidth,buttons:[...element.querySelectorAll('button')].map(button=>{const r=button.getBoundingClientRect();const s=getComputedStyle(button);return {name:button.textContent.trim(),left:r.left,right:r.right,top:r.top,width:r.width,height:r.height,fontFamily:s.fontFamily,fontSize:s.fontSize,fontWeight:s.fontWeight,padding:s.padding,borderRadius:s.borderRadius};})};
      });
      check(bounds.buttons.length===tabs.length,'missing language buttons');
      const contained=bounds.buttons.every(r=>r.left>=bounds.left-1&&r.right<=bounds.right+1);
      // 边界先于焦点/点击读取，避免浏览器自动横向滚动掩盖初始裁切。
      check(contained&&bounds.scrollWidth<=bounds.clientWidth+1,'language controls overflow selector: '+JSON.stringify(bounds));
      const observedCodes={};
      for(const name of tabs){
        const button=header.getByRole('button',{name,exact:true});await button.focus();await page.keyboard.press('Enter');
        check(await button.evaluate(e=>e===document.activeElement),'keyboard focus was lost: '+name);
        const text=await generator.locator('pre.code-block').textContent();check(Boolean(text),'empty code: '+name);
        observedCodes[name]=await page.evaluate(async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(b=>b.toString(16).padStart(2,'0')).join(''),text);
      }
      check(new Set(Object.values(observedCodes)).size===tabs.length,'language changes did not render distinct snippets');
      if(Object.keys(codes).length===0){Object.assign(codes,observedCodes);Object.assign(typography,Object.fromEntries(bounds.buttons.map(({name,left,right,top,...style})=>[name,style])));}
      else check(JSON.stringify(observedCodes)===JSON.stringify(codes),'snippet content changed across widths');
      return {bounds,allLanguagesOperable:true};
    });
  }
  return {results,codes,typography,pageErrors,passed:results.filter(r=>r.passed).length,failed:results.filter(r=>!r.passed).length,actualAppModalAndSnippet:true,componentsOrStylesReplaced:false,clipboardTransportMocked:true,physicalClipboardIntegrationClaimed:false,realWalletRPCSigningOrPayment:false};
}
