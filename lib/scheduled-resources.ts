import { lstat } from "node:fs/promises";

async function models(root: URL, signal: AbortSignal) {
  const directory = new URL("data/captcha/models/", root);
  const info = await lstat(directory).catch(error => {
    if (error.code !== "ENOENT") throw error;
  });
  if (!info?.isDirectory()) return;
  const { initializeCaptchaModels } = await import("./captcha/initialize.ts");
  await initializeCaptchaModels(root, signal, { report: () => {} });
}

async function tools(root: URL, signal: AbortSignal) {
  const { updateManagedMedia } = await import(new URL("plugins/media/services/tools/initialize.ts", root).href) as
    typeof import("../plugins/media/services/tools/initialize.ts");
  const results = await updateManagedMedia(root, signal);
  for (const [name, status] of Object.entries(results)) {
    const log = ["failed", "deferred", "modified", "status_unknown"].includes(status) ? console.warn : console.info;
    log(`[maintenance] ${name}=${status}`);
  }
}

export async function checkScheduledResources(root: URL, signal: AbortSignal, media: boolean,
  checks = { models, tools }) {
  for (const name of ["tools", "models"] as const) {
    if (signal.aborted) return;
    if (name === "tools" && !media) continue;
    try {
      await checks[name](root, AbortSignal.any([signal, AbortSignal.timeout(name === "tools" ? 1_210_000 : 300_000)]));
    } catch {
      if (!signal.aborted) console.warn(`[maintenance] ${name}=failed`);
    }
  }
}
