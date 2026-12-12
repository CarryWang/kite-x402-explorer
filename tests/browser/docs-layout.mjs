// 在真实 App 检查流程图内容、宽屏对照和窄屏滚动；不替换组件、样式或状态。
async(page)=>{
  const origin='http://127.0.0.1:5242',results=[],pageErrors=[];
  let forbiddenCalls=0;
  page.setDefaultTimeout(5000);
  page.on('pageerror',error=>pageErrors.push(String(error)));
  await page.context().route('**/*',route=>{
    const url=new URL(route.request().url());
    if(/rpc|facilitator/.test(url.hostname)||url.pathname.startsWith('/api/mock-x402'))forbiddenCalls++;
    if(url.origin!==origin)return route.abort();
    if(url.pathname==='/api/services')return route.fulfill({json:{services:[],registry:{source:'official',commit:null,fetchedAt:null,stale:false,errors:[]}}});
    if(url.pathname.startsWith('/api/'))return route.fulfill({status:503,body:'Offline docs regression'});
    return route.continue();
  });
  await page.addInitScript(()=>{
    if(location.origin!=='http://127.0.0.1:5242')return;
    localStorage.clear();sessionStorage.clear();window.__docsWalletCalls=0;
    window.ethereum={request:async()=>{window.__docsWalletCalls++;throw new Error('Docs must not request a wallet');}};
  });
  const check=(value,message)=>{if(!value)throw new Error(message);};
  await page.setViewportSize({width:1440,height:1000});
  await page.goto(origin);
  await page.getByRole('button',{name:'Architecture & Docs',exact:true}).click();
  await page.getByRole('heading',{name:'Architecture & Project History'}).waitFor();
  const pre=page.locator('main pre'),region=pre.locator('..');
  const measure=()=>pre.evaluate(el=>{
    const area=el.parentElement,main=el.closest('main'),root=main.firstElementChild;
    const rect=e=>{const r=e.getBoundingClientRect();return {left:r.left,right:r.right,width:r.width,clientWidth:e.clientWidth,scrollWidth:e.scrollWidth}};
    return {main:rect(main),root:rect(root),pre:rect(el),area:rect(area),text:el.textContent};
  });
  const initial=await measure();
  check(initial.text.includes('Upstream API')&&initial.text.includes('PAYMENT-RESPONSE (tx hash)'),'reference diagram content missing');
  results.push({name:'complete reference flow text and explanatory boundary remain present',passed:true,text:initial.text,note:await page.getByText('This diagram describes a possible live integration.',{exact:false}).textContent()});
  for(const width of [1440,320,360,375,480,768]){
    let evidence;
    try{
      await page.setViewportSize({width,height:1000});
      await region.evaluate(el=>{el.scrollLeft=0;});
      evidence=await measure();
      check(evidence.text===initial.text,'diagram text changed with viewport');
      check(evidence.main.scrollWidth<=evidence.main.clientWidth+1,'diagram spills beyond the main content: '+JSON.stringify(evidence));
      if(width!==1440){
        check(await region.getAttribute('role')==='region'&&await region.getAttribute('aria-label')==='Reference x402 payment flow','scroll area must be named');
        check(await region.getAttribute('tabindex')==='0','scroll area must be keyboard focusable');
        const overflow=await region.evaluate(el=>getComputedStyle(el).overflowX);
        check(overflow==='auto'||overflow==='scroll','diagram must scroll internally');
        await region.focus();
        await region.evaluate(el=>{window.__docsScrollEnded=false;el.addEventListener('scrollend',()=>{window.__docsScrollEnded=true;},{once:true});});
        await region.press('ArrowRight');
        await page.waitForFunction(()=>document.querySelector('main pre').parentElement.scrollLeft>0&&window.__docsScrollEnded===true);
        check(await region.evaluate(el=>document.activeElement===el&&el.scrollLeft>0),'native arrow key cannot scroll diagram');
        // 核对最大滚动位置能显示原文本末字符；不声称触控设备或读屏设备验收。
        const end=await pre.evaluate(el=>{
          const area=el.parentElement;area.scrollLeft=area.scrollWidth;
          const range=document.createRange();range.setStart(el.firstChild,el.firstChild.length-1);range.setEnd(el.firstChild,el.firstChild.length);
          return {lastCharacterRight:range.getBoundingClientRect().right,viewportRight:area.getBoundingClientRect().right,scrollLeft:area.scrollLeft};
        });
        check(end.scrollLeft>0&&end.lastCharacterRight<=end.viewportRight+1,'last diagram character cannot be revealed');
        evidence.keyboardScrollWorked=true;evidence.lastCharacterRevealed=true;
      }
      check(await page.evaluate(()=>window.__docsWalletCalls)===0&&forbiddenCalls===0,'unexpected payment/wallet activity');
      results.push({name:'reference diagram at '+width+'px',width,passed:true,...evidence});
    }catch(error){results.push({name:'reference diagram at '+width+'px',width,passed:false,evidence,error:String(error)});}
  }
  await page.setViewportSize({width:320,height:1000});await region.scrollIntoViewIfNeeded();
  await page.screenshot({path:'output/playwright/docs-320.png',fullPage:true});
  await page.setViewportSize({width:1440,height:1000});await region.scrollIntoViewIfNeeded();
  await page.screenshot({path:'output/playwright/docs-1440.png',fullPage:true});
  return {results,pageErrors,passed:results.filter(r=>r.passed).length,failed:results.filter(r=>!r.passed).length,actualAppViews:true,componentsStylesStateUnreplaced:true,forbiddenCalls,realWalletRPCSigningOrPayment:false,physicalAssistiveDeviceClaimed:false};
}
