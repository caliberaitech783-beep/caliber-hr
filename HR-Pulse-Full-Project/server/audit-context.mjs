/* Audit Trail (owner, 15 Dec 2026, "Yes, build it"): who did an action and from which system, on every audit line.
 *
 * Every request runs inside an AsyncLocalStorage context: a request id, the login (username, name, role, sites) and
 * the system it came from (IP address, browser, operating system, device, screen, and how it came: the web page, a
 * Telegram button, Pulse-II). Before a statement that writes (INSERT, UPDATE, DELETE), the connection is told that
 * context in the setting `hr.client` (one set_config, queued on the same connection, only when it changed). So:
 *   - every INSERT INTO hr_audit, in any of the 65+ places that write one, takes it in its `client` column by default
 *     (audit-trail-schema.sql, hr_audit_client()), with no change to those places;
 *   - the database's own safety net (hr_audit_row) records every edit and delete of the main tables with it too.
 * A statement that only reads sends nothing. A connection's setting is sent again after a ROLLBACK, which may undo it.
 * pg-pool hands a waiting caller its connection from inside another caller's release; connect callbacks are bound to
 * the caller's context so the wrong request is never written on a line. */
import {AsyncLocalStorage, AsyncResource} from 'node:async_hooks';
import {randomUUID} from 'node:crypto';

const storage=new AsyncLocalStorage();
export const auditContext=()=>storage.getStore();
export const auditRun=(context,fn)=>storage.run(context,fn);

/* What the page names a browser, a system and a device, read from the User-Agent. Never more than the header says:
   a website cannot read a PC's name or MAC address. */
export function describeAgent(ua){
  const text=String(ua||'');
  const version=re=>text.match(re)?.[1];
  let browser='';
  if(/TelegramBot/i.test(text))browser='Telegram';
  else if(version(/Edg(?:e|A|iOS)?\/(\d+)/))browser='Edge '+version(/Edg(?:e|A|iOS)?\/(\d+)/);
  else if(version(/OPR\/(\d+)/))browser='Opera '+version(/OPR\/(\d+)/);
  else if(version(/SamsungBrowser\/(\d+)/))browser='Samsung Internet '+version(/SamsungBrowser\/(\d+)/);
  else if(version(/Firefox\/(\d+)/))browser='Firefox '+version(/Firefox\/(\d+)/);
  else if(version(/FxiOS\/(\d+)/))browser='Firefox '+version(/FxiOS\/(\d+)/);
  else if(version(/CriOS\/(\d+)/))browser='Chrome '+version(/CriOS\/(\d+)/);
  else if(version(/Chrome\/(\d+)/))browser='Chrome '+version(/Chrome\/(\d+)/);
  else if(/Safari\//.test(text)&&version(/Version\/(\d+)/))browser='Safari '+version(/Version\/(\d+)/);
  else if(/node|undici/i.test(text))browser='Server program';
  else if(text)browser=text.split(/[\s/]/)[0].slice(0,40);
  let os='';
  if(/Windows NT 10/.test(text))os='Windows 10 / 11';
  else if(version(/Windows NT ([\d.]+)/))os='Windows '+version(/Windows NT ([\d.]+)/);
  else if(version(/Android ([\d.]+)/))os='Android '+version(/Android ([\d.]+)/).split('.')[0];
  else if(/iPhone|iPad|iPod/.test(text))os=(/iPad/.test(text)?'iPad':'iPhone')+(version(/OS (\d+)_/)?' (iOS '+version(/OS (\d+)_/)+')':'');
  else if(/Mac OS X/.test(text))os='macOS';
  else if(/CrOS/.test(text))os='ChromeOS';
  else if(/Linux/.test(text))os='Linux';
  const device=/iPad|Tablet/i.test(text)||(/Android/.test(text)&&!/Mobile/.test(text))?'Tablet':/Mobi|iPhone|iPod|Android/i.test(text)?'Phone':text&&os?'Desktop':'';
  return {browser,os,device};
}

/* The caller's IP address: Azure's X-Client-IP, else the first X-Forwarded-For, else the socket; a port is taken off. */
export function clientAddress(req){
  const raw=String(req.headers?.['x-client-ip']||req.headers?.['x-forwarded-for']||req.socket?.remoteAddress||'').split(',')[0].trim();
  const v4=raw.match(/^(\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?$/);if(v4)return v4[1];
  const v6=raw.match(/^\[([^\]]+)\](?::\d+)?$/);if(v6)return v6[1];
  return raw.replace(/^::ffff:/,'').slice(0,64);
}

/* The context of one request, before the login is known. */
export function requestContext(req,path=''){
  const ua=String(req.headers?.['user-agent']||'').slice(0,400);
  const screen=String(req.headers?.['x-hr-screen']||'').match(/^\d{2,5}x\d{2,5}$/)?.[0]||'';
  const via=path.startsWith('/api/telegram/')?'Telegram button':path.startsWith('/api/integrations/mis/')?'Pulse-II':'HR Pulse web page';
  return {rid:randomUUID(),ip:clientAddress(req),ua,...describeAgent(ua),...(screen?{screen}:{}),via,path:path.slice(0,120)};
}

/* The login, once Pulse has accepted it. */
export function withLogin(context,profile){
  if(!context||!profile)return;
  const sites=profile.permissions?.site;
  Object.assign(context,{
    actor:String(profile.actor||'').slice(0,80),
    name:String(profile.name||'').slice(0,120),
    role:String(profile.assignedRole||profile.role||'').slice(0,80),
    adminLevel:String(profile.permissions?.adminLevel||'').slice(0,40),
    sites:sites==null||sites===''?'All sites':(Array.isArray(sites)?sites.map(String):[String(sites)]).join(', ').slice(0,400),
  });
}

// A statement that writes (also inside WITH … and DO UPDATE); a SELECT … FOR UPDATE matches too, which only costs one set_config.
const WRITES=/\b(?:INSERT\s+INTO|DELETE\s+FROM|UPDATE)\s+["a-z_]/i;
const ROLLBACK=/^\s*ROLLBACK\b/i;
const SENT=Symbol('hrAuditClient'),INSTALLED=Symbol('hrAuditInstalled');
/* Installed once by index.mjs on the pg module the API uses. */
export function installAuditContext(pg){
  const Client=pg.Client?.prototype;
  if(!Client||Client[INSTALLED])return;
  Client[INSTALLED]=true;
  const query=Client.query;
  Client.query=function(config,values,callback){
    const text=typeof config==='string'?config:config?.text;
    if(typeof text==='string'){
      if(ROLLBACK.test(text))this[SENT]=undefined;
      else if(WRITES.test(text)){
        const context=storage.getStore(),wanted=context?JSON.stringify(context):'';
        if(this[SENT]!==wanted){
          this[SENT]=wanted;
          // Queued ahead of the write on this connection; never waited for and never a reason to fail the write.
          const sent=query.call(this,"SELECT set_config('hr.client',$1,false)",[wanted]);
          if(sent&&typeof sent.catch==='function')sent.catch(()=>{this[SENT]=undefined;});
        }
      }
    }
    return query.call(this,config,values,callback);
  };
  const Pool=pg.Pool?.prototype;
  if(Pool){
    const connect=Object.getPrototypeOf(Pool).connect||Pool.connect;
    Pool.connect=function(callback){return connect.call(this,typeof callback==='function'?AsyncResource.bind(callback):callback);};
  }
}
