import { test, expect } from "bun:test";
import { createHmac } from "node:crypto";
import { fetchCloudGameToken } from "../packages/hoyo-client/cloud-auth";
import type { ProfileAccountContext } from "../packages/account";
const context = { qq: "42", profileId: 1, revision: "r", device: { id: "fixture-device", fp: "fixture" },
  account: { stuid: "77", ltuid: "77", mid: "fixture-mid", stoken: "v2_fixture", cookie: "", stokenCookie: "", ltoken: "" } } as ProfileAccountContext;
const ok = (data: unknown, headers?: HeadersInit) => Response.json({retcode:0,data},{headers});

for (const game of ["genshin", "zzz", "starrail"] as const) test(`cloud ${game} gets only its own ticket and constructs the matching envelope`, async () => {
  const trace: string[] = [];
  const result = await fetchCloudGameToken(context, game, async (url, init) => {
    trace.push(url.pathname);
    expect(init.redirect).toBe("error");
    const body = JSON.parse(String(init.body)), headers = new Headers(init.headers);
    if (url.pathname.endsWith("createQRLogin")) {
      expect(headers.get("Cookie")).toBeNull();
      return ok({ticket:"fixture-ticket"});
    }
    if (/\/(scan|confirm)QRLogin$/u.test(url.pathname)) {
      expect(body).toEqual({ticket:"fixture-ticket",token_types:[4]});
      expect(headers.get("Cookie")).toContain("stoken=v2_fixture");
      return ok({});
    }
    if (url.pathname.endsWith("queryQRLoginStatus")) {
      expect(body).toEqual({ticket:"fixture-ticket",token_type:4});
      return ok({status:"Confirmed"}, {"Set-Cookie":"account_id=77; Path=/; Secure"});
    }
    expect(headers.get("Cookie")).toBe("account_id=77");
    expect(headers.get("Cookie")).not.toContain("stoken");
    expect(body.app_id).toBe(game === "genshin" ? 4 : game === "starrail" ? 8 : 12);
    expect(url.hostname).toBe(game === "genshin" ? "hk4e-sdk.mihoyo.com" : game === "starrail" ? "hkrpg-sdk.mihoyo.com" : "nap-sdk.mihoyo.com");
    return ok({open_id:"fixture-open",combo_token:"fixture-token"});
  }, {verifyProfile: async()=>{}});
  expect(trace).toHaveLength(5);
  const app = game === "genshin" ? 4 : game === "starrail" ? 8 : 12, biz = game === "genshin" ? "hk4e_cn" : game === "starrail" ? "hkrpg_cn" : "nap_cn";
  const key = game === "genshin" ? "d0d3a7342df2026a70f650b907800111" : game === "starrail" ? "4650f3a396d34d576c3d65df26415394" : "8844b676f3268c082a56021d9f47a206";
  const sig = createHmac("sha256", key).update(`app_id=${app}&channel_id=1&combo_token=fixture-token&open_id=fixture-open`).digest("hex");
  expect(result).toBe(`ai=${app};ci=1;oi=fixture-open;ct=fixture-token;si=${sig};bi=${biz}`);
});

for (const [reason, code] of [["credentials",-100],["risk",-3503],["rate-limited",429]] as const)
test(`cloud auth stops at ${reason} without confirming or retrying`, async () => {
 let n=0;
 await expect(fetchCloudGameToken(context, "genshin",async()=>{n++;return Response.json({retcode:code,data:{}})}, {verifyProfile:async()=>{}})).rejects.toMatchObject({reason});
 expect(n).toBe(1);
});
test("cloud login requires v2 credentials and guards before sending anything",async()=>{
 let calls=0;const transport=async()=>{calls++;return ok({})};
 await expect(fetchCloudGameToken({...context,account:{...context.account,stoken:"v1"}}, "genshin",transport)).rejects.toMatchObject({reason:"credentials"});
 await expect(fetchCloudGameToken(context,"genshin",transport,{verifyProfile:async()=>{throw Error("changed")}})).rejects.toThrow("changed");
 expect(calls).toBe(0);
});
for(const data of [{status:"Confirmed",realname_info:{required:true}},{status:"Confirmed",need_realperson:true},{status:"Scanned"}])
test("cloud session never continues an unconfirmed or identity challenged login",async()=>{
 let n=0;
 await expect(fetchCloudGameToken(context,"genshin",async()=>{n++;return n===1?ok({ticket:"t"}):n===4?ok(data):ok({})},{verifyProfile:async()=>{}})).rejects.toMatchObject({stage:"query"});
 expect(n).toBe(4);
});
