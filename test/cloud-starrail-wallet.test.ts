import {test,expect} from "bun:test";
import {normalizeCloudStarrailComboToken,readCloudStarrailWallet} from "../packages/hoyo-client";
const token="ai=8;ci=1;oi=fixture;ct=fixture-token;si=fixture-sign;bi=hkrpg_cn";
test("starrail cloud wallet uses its captured endpoint and fields",async()=>{
 let requests=0;
 const wallet=await readCloudStarrailWallet(token,async(url,init)=>{
  requests++;
  expect(url.href).toBe("https://cg-hkrpg-api.mihoyo.com/hkrpg_cn/cg/wallet/wallet/get");
  const h=new Headers(init.headers);
  expect(h.get("x-rpc-combo_token")).toBe(token);
  expect(h.get("x-rpc-app_id")).toBe("8");
  expect(h.get("x-rpc-client_type")).toBe("16");
  expect(h.get("x-rpc-op_biz")).toBe("clgm_hkrpg-cn");
  expect(h.has("Cookie")).toBe(false);
  return Response.json({retcode:0,data:{free_time:{free_time:"600",send_freetime:"0"},coin:{coin_num:"0"},total_time:"600"}});
 });
 expect(wallet).toEqual({freeTimeMinutes:600,grantedMinutes:0,cloudCoins:0,totalTimeMinutes:600});
 expect(requests).toBe(1);
});
for(const invalid of [token.replace("ai=8","ai=4"),token.replace("hkrpg_cn","hk4e_cn"),"opaque-token",token+"\nsecret"])
test("starrail cannot forward a different game's token",()=>{
 expect(()=>normalizeCloudStarrailComboToken(invalid)).toThrow();
});
for(const code of [-100,0])test("starrail cloud handles expiry and missing wallet without treating it as success",async()=>{
 await expect(readCloudStarrailWallet(token,async()=>Response.json({retcode:code,data:null}))).rejects.toMatchObject(code===-100?{reason:"expired"}:{code:"response"});
});
