import { expect, test } from "bun:test";
import { HoyoRequestError } from "@lotus-yunzai/hoyo-client";
import { gameCheckinOutcome } from "../lib/game-checkin-commands.ts";

test("single failure includes safe response codes only", () => {
  const error = new HoyoRequestError("api", "private text", 200, -123);
  const { reason } = gameCheckinOutcome([{ status: "failed", error }]);
  expect(reason).toContain("HTTP 200 retcode=-123");
  expect(reason).not.toContain("private text");
  expect(reason).not.toContain("部分角色");
});

test("mixed results retain both the failure and success count", () => {
  const failure = { status: "failed", error: new Error("private text") } as const;
  const single = gameCheckinOutcome([failure]);
  expect(single.reason).not.toContain("部分角色");
  expect(single.reason).not.toContain("private text");
  const mixed = gameCheckinOutcome([failure, { status: "signed" }]);
  expect(mixed.reason).toContain(single.reason!);
  expect(mixed.reason).toContain("1");
});

test("unknown submission remains distinct from a rejected request", () => {
  const error = new HoyoRequestError("http", "private text", 503);
  const unknown = gameCheckinOutcome([{ status: "unconfirmed", error }]);
  expect(unknown.label).not.toBe(gameCheckinOutcome([{ status: "failed", error }]).label);
  expect(unknown.reason).not.toContain("private text");
});
