import { expect, test } from "bun:test";
import { withReadRetries } from "../packages/http/index.ts";

test("a transient gateway connection is replaced before retrying an idempotent read", async () => {
  let failedPort: number | undefined;
  const ports: number[] = [];
  const server = Bun.serve({
    hostname: "127.0.0.1", port: 0,
    fetch(request, server) {
      const port = server.requestIP(request)!.port;
      ports.push(port);
      failedPort ??= port;
      return port === failedPort
        ? new Response("<html>410 Gone - Tengine</html>", {
          status: 410, headers: { "Content-Type": "text/html", "Connection": "keep-alive" },
        })
        : Response.json({ retcode: 0 });
    },
  });
  try {
    const read = withReadRetries((url, init) => fetch(url, { ...init, proxy: false }));
    const options = { keepalive: true };
    const response = await read(new URL(server.url), options);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ retcode: 0 });
    expect(ports).toHaveLength(2);
    expect(ports[1]).not.toBe(ports[0]);
    expect(options.keepalive).toBe(true);
  } finally {
    await server.stop(true);
  }
});
