import {test,expect} from "bun:test";
import {mkdtemp,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {gameCheckinCommands} from "../lib/game-checkin-commands";
import type {CheckinReceiptCardModel} from "../packages/skia/checkin-receipt-card";

async function run(retry:boolean, renderFailure=false) {
 const root=await mkdtemp(join(tmpdir(),"lotus-cloud-receipt-"));
 try{
 await writeFile(join(root,"42.yaml"),Bun.YAML.stringify({
 enabled:true,user:{qq:"42"},profile:{id:1},account:{stuid:"77",ltuid:"77",cookie:"account_id=77;cookie_token=fixture",stoken:"v2_fixture",mid:"m"},device:{id:"fixture-device",bound:true},
 games:{cn:{enable:false}},cloud_games:{cn:{genshin:{enable:true,token:"fixture-gen"},starrail:{enable:true,token:"ai=8;ci=1;oi=o;ct=t;si=s;bi=hkrpg_cn"},zzz:{enable:false,token:"stored-old-token"}}}
 }));
 let model:CheckinReceiptCardModel|undefined,requests=0;
 const module=gameCheckinCommands(root,new AbortController().signal,{
 renderReceipt:async m=>{model=structuredClone(m);if(renderFailure)throw Error("render failed");return {png:Buffer.from("fixture")} as any},
 transport:async url=>{
  requests++;
  if(url.hostname==="api-cloudgame.mihoyo.com")return Response.json({retcode:0,data:{free_time:{free_time:30,send_freetime:0}}});
  if(url.hostname==="cg-hkrpg-api.mihoyo.com")return Response.json({retcode:-100,data:null});
  throw Error("disabled cloud game requested");
 }});
 const result=await module.runScheduled("42",1,{date:"2026-12-13",signal:new AbortController().signal,verifyDay(){},...(retry?{communityRetryForums:[]}: {})});
 return {model,requests,result};
 }finally{await rm(root,{recursive:true,force:true})}
}
test("cloud column pairs each game's status and current time while hiding disabled and failed balances",async()=>{
 const {model,requests}=await run(false);
 expect(requests).toBe(2);
 expect(model?.rows.find(r=>r.label==="原神")?.cloud).toBe("成功 | 30 分钟");
 expect(model?.rows.find(r=>r.label==="星铁")?.cloud).toBe("失败");
 expect(model?.rows.find(r=>r.label==="绝区零")?.cloud).toBe("未开启");
 expect(model?.rows.find(r=>r.label==="星布谷地")?.cloud).toBe("—");
 expect(model?.detail?.message).not.toContain("30 分钟");
 expect(JSON.stringify(model)).not.toContain("stored-old-token");
});
test("scoped retries show skipped cloud status without reading balances",async()=>{
 const {model,requests}=await run(true);
 expect(requests).toBe(0);
 expect(model?.rows.find(r=>r.label==="原神")?.cloud).toBe("不在本轮");
 expect(model?.rows.find(r=>r.label==="绝区零")?.cloud).toBe("未开启");
});
test("text fallback retains the cloud status and time column",async()=>{
 const {result}=await run(false,true);
 if(result.status!=="complete")throw Error("receipt missing");
 expect(String(result.reply)).toContain("云游戏签到 成功 | 30 分钟");
 expect(String(result.reply)).toContain("云游戏签到 未开启");
});
