import { expect, test } from "bun:test";
import { checkScheduledResources } from "../lib/scheduled-resources.ts";

test("resource failures do not block other maintenance or the host update", async () => {
  const controller = new AbortController();
  const calls: string[] = [];
  const checks = {
    async tools() { calls.push("tools"); throw Error("offline"); },
    async models() { calls.push("models"); },
  };
  const run = (media: boolean) => checkScheduledResources(new URL(import.meta.url), controller.signal, media, checks);
  await run(true);
  await run(false);
  controller.abort();
  await run(true);
  expect(calls).toEqual(["tools", "models", "models"]);
});
