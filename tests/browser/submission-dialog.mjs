// 真实App与Builder弹窗；只隔离外部HTTP，不提交GitHub表单、不调用剪贴板或钱包。
async (page) => {
  const origin='http://127.0.0.1:5227';
  const results=[],pageErrors=[],snapshots=[];
  let forbiddenCalls=0;
  const service={schema:1,name:'alpha-data',display_name:'Alpha Data',status:'testnet',description:'Synthetic offline submission dialog fixture.',maintainer:{github:'fixture-maintainer'},base_url:'https://alpha-data.example',network:'eip155:2368',pay_to:`0x${'1'.repeat(40)}`,upstream:{name:'Offline fixture',url:'https://upstream.example'},endpoints:[{method:'GET',path:'/v1/data',summary:'Read fixture data',example_request:{},price_usd:'0.003'}],categories:['data'],tags:['fixture']};
  page.setDefaultTimeout(5000);await page.setViewportSize({width:1440,height:1100});
  page.on('pageerror',error=>pageErrors.push(String(error)));
  await page.context().route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==='/api/services')return route.fulfill({json:{services:[service],registry:{source:'official',commit:null,fetchedAt:null,stale:false,errors:[]}}});
    if(url.pathname.startsWith('/api/'))return route.fulfill({status:503,body:'Offline submission dialog fixture'});
    return route.continue();
  });
  await page.addInitScript(()=>{
    if(location.origin!=='http://127.0.0.1:5227')return;
    localStorage.clear();sessionStorage.clear();window.__submissionForbiddenCalls=0;
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async()=>{window.__submissionForbiddenCalls++;throw new Error('No clipboard action belongs in a dialog keyboard regression');}}});
    window.ethereum={request:async()=>{window.__submissionForbiddenCalls++;throw new Error('No wallet action belongs in a dialog keyboard regression');}};
  });
  const check=(condition,message)=>{if(!condition)throw new Error(message);};
  const heading=()=>page.getByRole('heading',{name:'Submit Service to Kite Registry',exact:true});
  const card=()=>heading().locator('..').locator('..').locator('..');
  const root=()=>card().locator('..');
  const close=()=>card().locator('button').first();
  const trigger=()=>page.getByRole('button',{name:'Submit PR to Kite',exact:true});
  const controls=()=>card().locator('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])');
  async function open(){
    await page.goto(origin);await page.getByText('Directory loaded.',{exact:true}).waitFor();
    await page.locator('main select').first().selectOption('0');
    await page.getByRole('button',{name:'Manifest Builder',exact:true}).click();
    await trigger().focus();await page.keyboard.press('Enter');await heading().waitFor();
  }
  async function restored(){
    check(await heading().count()===0,'Dialog remains open');
    check(await trigger().evaluate(element=>element===document.activeElement),'Focus did not return to the submitting control');
  }
  async function scenario(name,run){
    try{await open();await run();check(await page.evaluate(()=>window.__submissionForbiddenCalls)===0,'Unexpected wallet/clipboard action');results.push({name,passed:true});}
    catch(error){results.push({name,passed:false,error:String(error)});}
    finally{forbiddenCalls+=await page.evaluate(()=>window.__submissionForbiddenCalls||0);await page.goto('about:blank');}
  }
  await scenario('keyboard activation opens a named modal and focuses its named close control',async()=>{
    const dialog=page.getByRole('dialog',{name:'Submit Service to Kite Registry',exact:true});
    check(await dialog.count()===1&&await dialog.getAttribute('aria-modal')==='true','Missing named modal semantics');
    const button=dialog.getByRole('button',{name:'Close submission guide',exact:true});
    check(await button.count()===1&&await button.evaluate(element=>element===document.activeElement),'Initial focus must enter the modal');
  });
  await scenario('forward Tab wraps inside the modal instead of entering the background',async()=>{
    const items=controls();const total=await items.count();check(total>=4,'Expected actual guide controls');
    await items.last().focus();await page.keyboard.press('Tab');
    check(await items.first().evaluate(element=>element===document.activeElement),'Forward Tab escaped modal controls');
    for(let i=0;i<total;i++){
      check(await root().evaluate(element=>element.contains(document.activeElement)),'Tab entered background content');
      await page.keyboard.press('Tab');
    }
  });
  await scenario('reverse Tab wraps from the first control to the final modal link',async()=>{
    const items=controls();await items.first().focus();await page.keyboard.press('Shift+Tab');
    check(await items.last().evaluate(element=>element===document.activeElement),'Reverse Tab escaped modal controls');
  });
  await scenario('Escape closes the guide and restores the original trigger',async()=>{
    await close().focus();await page.keyboard.press('Escape');await restored();
  });
  await scenario('Space activates the close button and restores the original trigger',async()=>{
    await close().focus();await page.keyboard.press('Space');await restored();
  });
  await scenario('the footer Close action also restores the original trigger',async()=>{
    await card().getByRole('button',{name:'Close',exact:true}).focus();
    await page.keyboard.press('Enter');await restored();
  });
  await scenario('backdrop dismissal restores focus and repeated opens remain usable',async()=>{
    await page.mouse.click(4,4);await restored();
    for(let i=0;i<3;i++){
      await trigger().focus();await page.keyboard.press('Enter');await heading().waitFor();
      await page.keyboard.press('Escape');await restored();
    }
  });
  await scenario('interior clicks preserve the guide and all generated submission content',async()=>{
    for(const width of [1440,800]){
      await page.setViewportSize({width,height:1100});
      await heading().click();check(await heading().isVisible(),'Interior click unexpectedly closed guide');
      // 原卡片有hover平移过渡；测量前等待既有动画完成，不覆盖样式或比较中途帧。
      await page.mouse.move(2,2);
      await card().evaluate(async element=>{
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        await Promise.all(element.getAnimations().map(animation=>animation.finished.catch(()=>{})));
      });
      const texts=await card().locator('pre').allTextContents();
      const href=await card().getByRole('link',{name:'Open Direct GitHub PR',exact:true}).getAttribute('href');
      check(texts.length===3&&texts[0].includes('gh repo fork gokite-ai/kite-x402-services --clone')&&
        texts[0].includes('README.md')&&texts[1].includes('Autonomous Reasoning & Decision Engine')&&
        texts[2].includes('## Checklist for a new or changed service'),'Generated submission content missing');
      const payloadSHA256=await page.evaluate(async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(x=>x.toString(16).padStart(2,'0')).join(''),JSON.stringify({texts,href}));
      const geometry=await card().evaluate(element=>{const b=element.getBoundingClientRect();return {width:b.width,height:b.height,left:b.left,top:b.top,fontSize:getComputedStyle(element).fontSize};});
      snapshots.push({width,payloadSHA256,geometry});
    }
    await page.screenshot({path:'output/playwright/submission-dialog-open.png'});
  });
  return {results,pageErrors,passed:results.filter(row=>row.passed).length,failed:results.filter(row=>!row.passed).length,snapshots,
    actualAppSubmissionGuide:true,componentsOrReactStateReplaced:false,realWalletRPCSigningOrPayment:false,forbiddenCalls,
    externalGitHubOrClipboardActionExecuted:false};
}
