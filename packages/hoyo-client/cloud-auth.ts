import { createHmac } from "node:crypto";
import type { ProfileAccountContext } from "@lotus-yunzai/account";
import type { HoyoTransport } from "./credentials.ts";
import { passportAppHeaders } from "./passport-qr.ts";
import { readGameRecordPayload } from "./game-record.ts";
import { HoyoRequestError } from "./errors.ts";

export type DomesticCloudGame = "genshin" | "zzz" | "starrail";
// Public cloud client protocol parameters, not user credentials.
// Marchen-orz/MiyoQian fc49497c860b504bcffe05a8c3c37f7f6659b3fa.
const games = {
  // Official sr cloud combo-web.7d4a7ffa.js public client configuration.
  starrail: { biz: "hkrpg_cn", app: 8, passport: "c90mr1bwo2rk", signingKey: "4650f3a396d34d576c3d65df26415394", sdk: "https://hkrpg-sdk.mihoyo.com" },
  genshin: { biz: "hk4e_cn", app: 4, passport: "c76ync6mutq8", signingKey: "d0d3a7342df2026a70f650b907800111", sdk: "https://hk4e-sdk.mihoyo.com" },
  zzz: { biz: "nap_cn", app: 12, passport: "d47umitaylmo", signingKey: "8844b676f3268c082a56021d9f47a206", sdk: "https://nap-sdk.mihoyo.com" },
} as const;
export class CloudAuthError extends HoyoRequestError {
  constructor(readonly stage: string, readonly reason: "credentials" | "risk" | "realname" | "rate-limited" | "response" | "transport",
    status?: number, retcode?: number) {
    super(status && status >= 400 ? "http" : "api", `cloud-auth/${stage}/${reason}`, status, retcode);
  }
}
const object = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
const safe = (v: unknown): v is string => typeof v === "string" && /^[\x21-\x7e]{1,4096}$/u.test(v) && !/[;\r\n]/u.test(v);

export async function fetchCloudGameToken(context: ProfileAccountContext, game: DomesticCloudGame, transport: HoyoTransport = fetch,
  options: { signal?: AbortSignal; verifyProfile: () => Promise<void> } = { verifyProfile: async () => {} }): Promise<string> {
  const config = games[game];
  if (!config) throw new CloudAuthError("precheck", "credentials");
  const fields = new Map([context.account.cookie, context.account.stokenCookie].flatMap(cookie => (cookie || "").split(";")
    .map(part => { const i = part.indexOf("="); return [part.slice(0, i).trim(), part.slice(i + 1).trim()] as const; })));
  const stoken = context.account.stoken || fields.get("stoken") || fields.get("stoken_v2");
  const uid = context.account.stuid || context.account.ltuid || fields.get("stuid");
  const mid = context.account.mid || fields.get("mid");
  if (context.account.stuid && context.account.ltuid && context.account.stuid !== context.account.ltuid)
    throw new CloudAuthError("precheck", "credentials");
  if (!safe(stoken) || !stoken.startsWith("v2_") || !safe(uid) || !/^\d+$/u.test(uid) || !safe(mid) ||
    !/^[A-Za-z0-9_-]{1,128}$/u.test(context.device.id)) throw new CloudAuthError("precheck", "credentials");
  const signal = AbortSignal.any([AbortSignal.timeout(60_000), ...(options.signal ? [options.signal] : [])]);
  const verify = async () => { signal.throwIfAborted(); await options.verifyProfile(); signal.throwIfAborted(); };
  async function post(stage: string, url: string, data: unknown, headers: Headers) {
    await verify();
    let response: Response;
    try {
      response = await transport(new URL(url), { method: "POST", headers, body: JSON.stringify(data), redirect: "error", signal });
    } catch { signal.throwIfAborted(); throw new CloudAuthError(stage, "transport"); }
    await verify();
    const challenge = response.headers.get("x-rpc-aigis")?.trim();
    if (challenge && challenge !== "{}") {
      await response.body?.cancel().catch(() => {});
      throw new CloudAuthError(stage, "risk", response.status);
    }
    if (response.redirected || (response.url && response.url !== url)) {
      await response.body?.cancel().catch(() => {});
      throw new CloudAuthError(stage, "response", response.status);
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      throw new CloudAuthError(stage, response.status === 429 ? "rate-limited" : "response", response.status);
    }
    const payload = object(await readGameRecordPayload(response, 64 * 1024, signal, async () => new CloudAuthError(stage, "response")));
    await verify();
    const code = typeof payload.retcode === "number" ? payload.retcode : Number.NaN;
    if (code !== 0) throw new CloudAuthError(stage,
      [-100, -101, -103, 10001, 10101, 10102, 10103].includes(code) ? "credentials" :
      [1034, -3101, -3503, 10035, 10041].includes(code) ? "risk" : code === 429 ? "rate-limited" : "response",
      response.status, Number.isFinite(code) ? code : undefined);
    return { data: object(payload.data), headers: response.headers };
  }
  const webHeaders = new Headers({ "Content-Type": "application/json", "x-rpc-app_id": config.passport, "x-rpc-client_type": "22",
    "x-rpc-device_id": context.device.id, "x-rpc-game_biz": config.biz, Origin: "https://user.mihoyo.com", Referer: "https://user.mihoyo.com/" });
  if (context.device.fp && /^[\x20-\x7e]{1,256}$/u.test(context.device.fp)) webHeaders.set("x-rpc-device_fp", context.device.fp);
  const base = "https://passport-api.mihoyo.com/account/ma-cn-passport/";
  const created = await post("create", base + "web/createQRLogin", { token_type: 4 }, webHeaders);
  const ticket = created.data.ticket;
  if (!safe(ticket) || !/^[A-Za-z0-9_-]+$/u.test(ticket)) throw new CloudAuthError("create", "response");
  // Only tickets created in this function are ever scanned or confirmed.
  const body = { ticket, token_types: [4] };
  for (const stage of ["scan", "confirm"] as const) {
    const headers = passportAppHeaders(context.device, JSON.stringify(body));
    headers.set("Cookie", `stuid=${uid}; stoken=${stoken}; mid=${mid}`);
    headers.set("x-rpc-account_version", "1.3.1.2");
    await post(stage, base + `app/${stage}QRLogin`, body, headers);
  }
  const queried = await post("query", base + "web/queryQRLoginStatus", { ticket, token_type: 4 }, webHeaders);
  if (queried.data.need_realperson || object(queried.data.realname_info).required) throw new CloudAuthError("query", "realname");
  if (queried.data.status !== "Confirmed") throw new CloudAuthError("query", "response");
  const cookies = new Map<string, string>();
  for (const raw of queried.headers.getSetCookie()) {
    const pair = raw.split(";")[0]!, i = pair.indexOf("=");
    if (i > 0 && /^[A-Za-z0-9_-]+$/u.test(pair.slice(0, i)) && /^[\x21-\x7e]*$/u.test(pair.slice(i + 1)))
      cookies.set(pair.slice(0, i), pair.slice(i + 1));
  }
  if (!cookies.size) throw new CloudAuthError("query", "response");
  for (const name of ["account_id", "account_id_v2", "ltuid", "ltuid_v2"]) {
    if (cookies.has(name) && cookies.get(name) !== uid) throw new CloudAuthError("query", "credentials");
  }
  const comboHeaders = new Headers({ "Content-Type": "application/json", Cookie: [...cookies].map(([k, v]) => `${k}=${v}`).join("; "),
    "x-rpc-device_id": context.device.id, "x-rpc-language": "zh-cn", "x-rpc-client_type": "22", "x-rpc-game_biz": config.biz,
    "x-rpc-mdk_version": "2.57.0", "x-rpc-channel_id": "1" });
  if (webHeaders.has("x-rpc-device_fp")) comboHeaders.set("x-rpc-device_fp", webHeaders.get("x-rpc-device_fp")!);
  const combo = await post("combo", config.sdk + "/" + config.biz + "/combo/granter/login/webLogin", { app_id: config.app, channel_id: 1 }, comboHeaders);
  const openId = combo.data.open_id, token = combo.data.combo_token;
  if (!safe(openId) || !safe(token)) throw new CloudAuthError("combo", "response");
  const raw = `app_id=${config.app}&channel_id=1&combo_token=${token}&open_id=${openId}`;
  const signature = createHmac("sha256", config.signingKey).update(raw).digest("hex");
  await verify();
  return `ai=${config.app};ci=1;oi=${openId};ct=${token};si=${signature};bi=${config.biz}`;
}
