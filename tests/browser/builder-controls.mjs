// 真实App和Builder；仅隔离目录/健康HTTP、外部网络与剪贴板传输。
async(page)=>{
  const origin='http://127.0.0.1:5223';
  const results=[],pageErrors=[];
  let initialYamlSHA256,controlGeometry;
  const labels=['SERVICE SLUG (DIRECTORY NAME) *','DISPLAY NAME *','DESCRIPTION * (20 - 500 characters)','STATUS','TARGET NETWORK','PAY-TO ADDRESS * (EVM Address receiving micropayments)','MAINTAINER GITHUB USERNAME *','UPSTREAM API URL * (https://...)'];
  const service={schema:1,name:'alpha-data',display_name:'Alpha Data',status:'testnet',description:'Synthetic offline builder control fixture.',maintainer:{github:'fixture-maintainer'},base_url:'https://alpha-data.example',network:'eip155:2368',pay_to:`0x${'1'.repeat(40)}`,upstream:{name:'Offline fixture',url:'https://upstream.example'},endpoints:[{method:'GET',path:'/v1/data',summary:'Read fixture data',example_request:{},price_usd:'0.003'}],categories:['data'],tags:['fixture']};
  page.setDefaultTimeout(5000);await page.setViewportSize({width:1440,height:1100});
  page.on('pageerror',e=>pageErrors.push(String(e)));
  await page.context().route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==='/api/services')return route.fulfill({json:{services:[service],registry:{source:'official',commit:null,fetchedAt:null,stale:false,errors:[]}}});
    if(url.pathname.startsWith('/api/'))return route.fulfill({status:503,body:'Offline builder controls fixture'});
    return route.continue();
  });
  await page.addInitScript(()=>{
    if(location.origin!=='http://127.0.0.1:5223')return;
    localStorage.clear();sessionStorage.clear();window.__builderCopies=[];window.__builderWalletCalls=0;
    Object.defineProperty(navigator,'clipboard',{configurable:true,value:{writeText:async text=>window.__builderCopies.push(text)}});
    window.ethereum={request:async()=>{window.__builderWalletCalls++;throw new Error('No wallet operation belongs in builder labels regression');}};
  });
  const check=(value,message)=>{if(!value)throw new Error(message);};
  const yaml=()=>page.locator('main pre.code-block').textContent();
  async function open(){
    await page.goto(origin);await page.getByText('Directory loaded.',{exact:true}).waitFor();
    await page.locator('main select').first().selectOption('0');
    await page.getByRole('button',{name:'Manifest Builder',exact:true}).click();
    await page.getByRole('heading',{name:'Service Manifest Visual Builder'}).waitFor();
  }
  async function scenario(name,run){
    try{await open();const proof=await run();check(await page.evaluate(()=>window.__builderWalletCalls)===0,'unexpected wallet access');results.push({name,passed:true,...proof});}
    catch(error){results.push({name,passed:false,error:String(error)});}
    finally{await page.goto('about:blank');}
  }
  await scenario('existing preset output and complete YAML copy remain intact',async()=>{
    const text=await yaml();check(text.includes('agent-reasoning-engine'),'missing initial manifest');
    initialYamlSHA256=await page.evaluate(async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(b=>b.toString(16).padStart(2,'0')).join(''),text);
    controlGeometry=await page.locator('main input,main select,main textarea').evaluateAll(elements=>elements.map(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);return {tag:e.tagName,value:e.value,width:r.width,height:r.height,fontFamily:s.fontFamily,fontSize:s.fontSize,padding:s.padding,borderRadius:s.borderRadius};}));
    await page.getByRole('button',{name:'Copy',exact:true}).click();
    await page.getByRole('button',{name:'Copied',exact:true}).waitFor();
    check(await page.evaluate(value=>window.__builderCopies.length===1&&window.__builderCopies[0]===value,text),'partial or wrong YAML copied');
    await page.getByRole('button',{name:'Blank',exact:true}).click();check((await yaml()).includes('my-custom-service'),'preset failed');
    return {completeYAMLCopied:true,presetWorks:true};
  });
  await scenario('every visible form label focuses its own native control',async()=>{
    for(const name of labels){
      const field=page.getByLabel(name,{exact:true});check(await field.count()===1,'missing or ambiguous label '+name);
      await page.locator('main label').filter({hasText:name}).filter({visible:true}).first().click();
      check(await field.evaluate(e=>e===document.activeElement),'label did not focus '+name);
    }
    return {linkedLabels:labels.length};
  });
  await scenario('field names survive editing while real generated YAML changes',async()=>{
    const slug=page.getByLabel(labels[0],{exact:true});await slug.fill('accessible-service');
    await page.getByLabel(labels[1],{exact:true}).fill('Accessible Builder');
    await page.getByLabel(labels[2],{exact:true}).fill('A valid descriptive service summary for local form regression.');
    await page.getByLabel(labels[6],{exact:true}).fill('fixture-maintainer');
    await page.getByLabel(labels[7],{exact:true}).fill('https://upstream.example/edited');
    const text=await yaml();for(const value of ['accessible-service','Accessible Builder','fixture-maintainer','https://upstream.example/edited'])check(text.includes(value),'YAML missing '+value);
    check(await slug.count()===1,'name lost after editing');return {actualYamlUpdated:true};
  });
  await scenario('named status network and recipient controls preserve selected values',async()=>{
    await page.getByLabel(labels[3],{exact:true}).selectOption('draft');
    await page.getByLabel(labels[4],{exact:true}).selectOption('eip155:2366');
    const payer=`0x${'2'.repeat(40)}`;await page.getByLabel(labels[5],{exact:true}).fill(payer);
    const text=await yaml();check(text.includes('status: draft')&&text.includes('eip155:2366')&&text.includes(payer),'selection did not update manifest');
    return {actualSelectionsPreserved:true};
  });
  await scenario('endpoint groups distinguish repeated method path price and summary controls',async()=>{
    await page.getByRole('button',{name:'Add Endpoint',exact:true}).click();
    const first=page.getByRole('group',{name:'Endpoint 1',exact:true});const second=page.getByRole('group',{name:'Endpoint 2',exact:true});
    for(const group of [first,second]){
      check(await group.getByRole('combobox',{name:'HTTP method',exact:true}).count()===1,'unnamed method');
      for(const name of ['Endpoint path','Price USD:','Endpoint summary'])check(await group.getByRole('textbox',{name,exact:true}).count()===1,'unnamed '+name);
    }
    await second.getByRole('combobox',{name:'HTTP method',exact:true}).selectOption('PATCH');
    await second.getByRole('textbox',{name:'Endpoint path',exact:true}).fill('/v1/second');
    await second.getByRole('textbox',{name:'Price USD:',exact:true}).fill('0.007');
    await second.getByRole('textbox',{name:'Endpoint summary',exact:true}).fill('Second endpoint remains separately addressable.');
    const text=await yaml();check(text.includes('PATCH')&&text.includes('/v1/second')&&text.includes('0.007'),'endpoint edit missing');
    check(await first.getByRole('textbox',{name:'Endpoint path',exact:true}).inputValue()==='/v1/agent/solve','wrong endpoint changed');
    return {groupsDistinguishEndpoints:true};
  });
  await scenario('named endpoint removal preserves remaining labels and unique native IDs',async()=>{
    await page.getByRole('button',{name:'Add Endpoint',exact:true}).click();
    await page.getByRole('button',{name:'Add Endpoint',exact:true}).click();
    await page.getByRole('group',{name:'Endpoint 2',exact:true}).getByRole('textbox',{name:'Endpoint path',exact:true}).fill('/v1/survivor');
    const remove=page.getByRole('button',{name:'Remove endpoint 1',exact:true});await remove.focus();await page.keyboard.press('Enter');
    const remaining=page.getByRole('group',{name:'Endpoint 1',exact:true});check(await remaining.getByRole('textbox',{name:'Endpoint path',exact:true}).inputValue()==='/v1/survivor','removed wrong endpoint');
    const proof=await page.locator('main').evaluate(root=>{const ids=[...root.querySelectorAll('[id]')].map(e=>e.id);return {idsUnique:ids.length===new Set(ids).size,allLabelsHaveControls:[...root.querySelectorAll('label[for]')].every(l=>l.control!==null)};});
    check(proof.idsUnique&&proof.allLabelsHaveControls,'invalid label association after removal');return proof;
  });
  await scenario('category group exposes selection and preserves the one-to-three bounds',async()=>{
    const group=page.getByRole('group',{name:'CATEGORIES * (Select 1 to 3)',exact:true});
    const button=name=>group.getByRole('button',{name,exact:true});
    check(await button('AI & ML').getAttribute('aria-pressed')==='true','initial AI state missing');
    check(await button('Data & Analytics').getAttribute('aria-pressed')==='true','initial data state missing');
    const finance=button('DeFi & Finance');await finance.focus();await page.keyboard.press('Space');
    check(await finance.getAttribute('aria-pressed')==='true','keyboard selection not exposed');
    await button('Weather & Climate').click();check(await button('Weather & Climate').getAttribute('aria-pressed')==='false','fourth category selected');
    await finance.click();await button('Data & Analytics').click();await button('AI & ML').click();
    check(await button('AI & ML').getAttribute('aria-pressed')==='true','last category removed');
    return {keyboardPressedAndBoundsPreserved:true};
  });
  return {results,pageErrors,passed:results.filter(r=>r.passed).length,failed:results.filter(r=>!r.passed).length,initialYamlSHA256,controlGeometry,actualAppBuilder:true,componentsOrStylesReplaced:false,clipboardTransportMocked:true,physicalClipboardIntegrationClaimed:false,realWalletRPCSigningOrPayment:false};
}
