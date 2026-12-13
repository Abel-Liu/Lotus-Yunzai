import { expect, test } from "bun:test";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProfileStore } from "../packages/account";
import { createProfileHoyoClient, CloudGenshinWalletError } from "../packages/hoyo-client";
import { activateCloudGame } from "../lib/cloud-game-session";
async function fixture(run:(s:ReturnType<typeof createProfileStore>,path:string)=>Promise<void>){
 const root=await mkdtemp(join(tmpdir(),"lotus-cloud-auth-"));
 const file=join(root,"42.yaml");
 try{
 await writeFile(file,Bun.YAML.stringify({enabled:true,account:{cookie:"fixture",stoken:"v2_fixture",stuid:"77",ltuid:"77",mid:"m"},device:{id:"d"},cloud_games:{cn:{genshin:{enable:true,auto_auth:true,token:"expired"}}}}));
 await run(createProfileStore(root),file);
 }finally{await rm(root,{recursive:true,force:true})}
}
for(const reason of ["expired","risk","rate-limited"] as const)test(`cloud ${reason} refreshes only confirmed expiry and persists before the next run`,()=>fixture(async(s,path)=>{
 let reads=0,logins=0;
 const client={async readCloudGenshinWallet(token:string){reads++;if(token==="expired")throw new CloudGenshinWalletError(reason,200,-100);return{freeTimeMinutes:30}},
 async fetchCloudGameToken(){logins++;return "fresh";},async readCloudZzzWallet(){throw Error("wrong game")}} as unknown as ReturnType<typeof createProfileHoyoClient>;
 if(reason!=="expired"){
 await expect(activateCloudGame(s,client,"42",1,"genshin",new AbortController().signal)).rejects.toMatchObject({reason});
 expect(logins).toBe(0);expect(reads).toBe(1);
 }else{
 const r=await activateCloudGame(s,client,"42",1,"genshin",new AbortController().signal);
 expect(r.wallet.freeTimeMinutes).toBe(30);expect(logins).toBe(1);expect(reads).toBe(2);
 expect((await s.cloudGameSession("42",1,"genshin")).token).toBe("fresh");
 await activateCloudGame(s,client,"42",1,"genshin",new AbortController().signal);
 expect(logins).toBe(1);expect(reads).toBe(3);
 expect(await readFile(path,"utf8")).not.toContain("expired");
 }
}));
test("closing or rebinding while cloud auth is running discards the returned credentials",()=>fixture(async(s)=>{
 const client={async readCloudGenshinWallet(token:string){if(token==="expired")throw new CloudGenshinWalletError("expired",200,-100);return{freeTimeMinutes:30}},
 async fetchCloudGameToken(){const c=await s.webCheckinSettings("42",1);await s.setCloudGameEnabled("42",1,c.revision,"genshin",false);return "fresh"},
 async readCloudZzzWallet(){throw Error("wrong game")}} as unknown as ReturnType<typeof createProfileHoyoClient>;
 await expect(activateCloudGame(s,client,"42",1,"genshin",new AbortController().signal)).rejects.toMatchObject({code:"changed"});
 expect((await s.cloudGameSession("42",1,"genshin")).token).toBe("expired");
}));
test("manual cloud sessions do not grant automatic logins",()=>fixture(async(s,path)=>{
 const d=Bun.YAML.parse(await readFile(path,"utf8")) as any;delete d.cloud_games.cn.genshin.auto_auth;await writeFile(path,Bun.YAML.stringify(d));
 let logins=0;
 const client={async readCloudGenshinWallet(){throw new CloudGenshinWalletError("expired",200,-100)},async fetchCloudGameToken(){logins++;return "fresh"}} as unknown as ReturnType<typeof createProfileHoyoClient>;
 await expect(activateCloudGame(s,client,"42",1,"genshin",new AbortController().signal)).rejects.toMatchObject({reason:"expired"});
 expect(logins).toBe(0);
}));

test("normal scheduled checkin acquires all cloud sessions and keeps its revision current", async () => {
 const {gameCheckinCommands}=await import("../lib/game-checkin-commands");
 const root=await mkdtemp(join(tmpdir(),"lotus-cloud-schedule-"));
 const file=join(root,"42.yaml");
 try {
 await writeFile(file,Bun.YAML.stringify({enabled:true,user:{qq:"42"},profile:{id:1},
 account:{cookie:"account_id=77;cookie_token=fixture",stuid:"77",ltuid:"77",stoken:"v2_fixture",mid:"m"},device:{id:"fixture-device",bound:true},
 games:{cn:{enable:false}},cloud_games:{cn:{genshin:{enable:true,auto_auth:true},zzz:{enable:true,auto_auth:true},starrail:{enable:true,auto_auth:true}}}}));
 const calls:string[]=[];
 const module=gameCheckinCommands(root,new AbortController().signal,{transport:async(url)=>{
  calls.push(url.hostname+url.pathname);
  if(url.pathname.endsWith("createQRLogin"))return Response.json({retcode:0,data:{ticket:"t"}});
  if(url.pathname.endsWith("queryQRLoginStatus"))return Response.json({retcode:0,data:{status:"Confirmed"}},{headers:{"Set-Cookie":"account_id=77; Path=/"}});
  if(url.pathname.endsWith("webLogin"))return Response.json({retcode:0,data:{open_id:"o",combo_token:"t"}});
  if(url.pathname.includes("wallet"))return Response.json({retcode:0,data:{free_time:{free_time:30,send_freetime:15}}});
  if(/\/(scan|confirm)QRLogin$/u.test(url.pathname))return Response.json({retcode:0,data:{}});
  throw Error("unexpected request");
 }});
 const result=await module.runScheduled("42",1,{date:"2026-12-13",signal:new AbortController().signal,verifyDay(){}});
 expect(result.status).toBe("complete");
 if(result.status==="complete")expect(result.ok).toBe(true);
 expect(calls.filter(x=>x.endsWith("createQRLogin"))).toHaveLength(3);
 expect(calls.filter(x=>x.includes("wallet"))).toHaveLength(3);
 const store=createProfileStore(root);
 expect((await store.cloudGameSession("42",1,"genshin")).token).toContain("bi=hk4e_cn");
 expect((await store.cloudGameSession("42",1,"zzz")).token).toContain("bi=nap_cn");
 expect((await store.cloudGameSession("42",1,"starrail")).token).toContain("bi=hkrpg_cn");
 }finally{await rm(root,{recursive:true,force:true})}
});

test("independent stores for the same profile cannot start duplicate cloud logins",()=>fixture(async(s,path)=>{
 let release!:()=>void, started!:()=>void, logins=0;
 const ready=new Promise<void>(r=>{started=r}), gate=new Promise<void>(r=>{release=r});
 const client={async readCloudGenshinWallet(token:string){if(token==="expired")throw new CloudGenshinWalletError("expired",200,-100);return{freeTimeMinutes:30}},
 async fetchCloudGameToken(){logins++;started();await gate;return "fresh"}} as unknown as ReturnType<typeof createProfileHoyoClient>;
 const first=activateCloudGame(s,client,"42",1,"genshin",new AbortController().signal);
 await ready;
 try {
 const other=createProfileStore(join(path,".."));
 await expect(activateCloudGame(other,client,"42",1,"genshin",new AbortController().signal)).rejects.toMatchObject({code:"changed"});
 expect(logins).toBe(1);
 }finally{release();await first}
}));
