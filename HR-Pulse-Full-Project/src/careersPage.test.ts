import html from '../public/careers.html?raw';
import {afterEach,expect,it,vi} from 'vitest';

/* The public careers page (public/careers.html) is plain HTML and script, so it is loaded here as it is served. */
const job={job:'REQ-26-27-002',number:'REQ/26-27/002',designation:'Executive',site:'Nagpur CO',status:'Open',driver:false,sources:['LinkedIn','Naukri.com']};

function loadPage(apply:(body:Record<string,unknown>)=>unknown){
 const posts:Record<string,unknown>[]=[];
 vi.stubGlobal('fetch',vi.fn(async(url:string,options?:RequestInit)=>{
  if(String(url).includes('/api/careers/apply')){const body=JSON.parse(String(options?.body));posts.push(body);return new Response(JSON.stringify(apply(body)),{status:200});}
  return new Response(JSON.stringify({jobs:[job],sources:job.sources}),{status:200});
 }));
 document.body.innerHTML=html.slice(html.indexOf('<body')+html.slice(html.indexOf('<body')).indexOf('>')+1,html.lastIndexOf('<script'));
 const script=html.slice(html.lastIndexOf('<script>')+8,html.lastIndexOf('</script>'));
 window.HTMLElement.prototype.scrollIntoView=()=>{};
 new Function(script)();
 return posts;
}
const tick=()=>new Promise(r=>setTimeout(r,0));
afterEach(()=>{vi.unstubAllGlobals();document.body.innerHTML='';});

it('closes the form after sending and thanks the applicant on the page',async()=>{
 const posts=loadPage(()=>({applied:true,number:'REQ/26-27/002'}));
 for(let i=0;i<5;i++)await tick();
 (document.querySelector('#jobs button.apply') as HTMLButtonElement).click();
 const form=document.getElementById('form') as HTMLFormElement;
 (form.elements.namedItem('name') as HTMLInputElement).value='Arjun';
 (form.elements.namedItem('mobile') as HTMLInputElement).value='8922947622';
 form.dispatchEvent(new Event('submit',{cancelable:true}));
 for(let i=0;i<5;i++)await tick();
 expect(posts[0]).toMatchObject({job:'REQ-26-27-002',name:'Arjun',mobile:'8922947622',hp_note:''});
 expect(posts[0]).not.toHaveProperty('website');
 expect(document.getElementById('shade')!.classList.contains('on')).toBe(false);
 const done=document.getElementById('done')!;
 expect(done.hidden).toBe(false);
 expect(done.textContent).toContain('Thank you, Arjun. Your application for Executive (REQ/26-27/002)');
});

it('the robot box is hidden from autofill: not displayed and not named like a field a phone fills',()=>{
 loadPage(()=>({}));
 const trap=document.querySelector('.trap') as HTMLElement;
 expect(trap.hidden).toBe(true);
 expect(trap.querySelector('input')!.name).toBe('hp_note');
 expect(document.querySelector('input[name="website"]')).toBeNull();
});
