import fs from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromeHttp, type ChromeHttpOptions } from "../src/chromeHttp";
import { CHROME_PATH } from "../src/config";

/** Not valid UTF-8, so a body that was decoded on the way would not survive. */
const BODY = Buffer.from([...Buffer.from('[ {"symbol":"INFY"} ]\r\n'), 0x00, 0xff, 0xfe, 0x80]);
const installed = await fs.access(CHROME_PATH).then(() => true, () => false);

let server: Server;
let port: number;
beforeAll(async () => {
  server = createServer((req, res) => {
    // Stands in for NSE: the listing page redirects to another host, whose API wants that page's cookie.
    if (req.url === "/listing") res.writeHead(302, { Location: `http://localhost:${port}/landed` }).end();
    else if (req.url === "/landed") res.writeHead(200, { "Set-Cookie": "seen=1", "Content-Type": "text/html" }).end("<p>listing</p>");
    else if (!req.headers.cookie?.includes("seen=1")) res.writeHead(403).end("no cookie");
    else if (req.url === "/api/actions?from=01-09-2024") res.writeHead(200).end(BODY);
    else res.writeHead(404).end("<html>Not Found</html>");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as AddressInfo).port;
});
afterAll(() => void server.close());

const get = (path: string, extra: Partial<ChromeHttpOptions> = {}) =>
  chromeHttp({ pageUrl: `http://127.0.0.1:${port}/listing`, chromePath: CHROME_PATH, headless: true, settleMs: 500, ...extra })(
    `https://www.nseindia.com${path}`,
  );

/** A Chrome that leaves its process ID behind, so a test can ask whether it is still running. */
async function chromeWithPid() {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "chrome-test-"));
  const chromePath = path.join(dir, "chrome");
  await fs.writeFile(chromePath, `#!/bin/sh\necho $$ > "${dir}/pid"\nexec "${CHROME_PATH}" "$@"\n`, { mode: 0o755 });
  const isRunning = async () => {
    const pid = Number(await fs.readFile(path.join(dir, "pid"), "utf8"));
    try {
      return process.kill(pid, 0);
    } catch {
      return false;
    }
  };
  return { chromePath, isRunning, remove: () => fs.rm(dir, { recursive: true, force: true }) };
}

describe.skipIf(!installed)("a request made from inside a Chrome page", () => {
  it("fetches the URL's path on the site the page landed on, and gives the body byte for byte", async () => {
    const response = await get("/api/actions?from=01-09-2024");

    expect(response).toEqual({ status: 200, body: BODY });
  }, 30_000);

  it("gives the status of an error answer, so it is not taken for data", async () => {
    const response = await get("/api/gone");

    expect(response.status).toBe(404);
  }, 30_000);

  it("closes Chrome after a download", async () => {
    const chrome = await chromeWithPid();

    await get("/api/actions?from=01-09-2024", { chromePath: chrome.chromePath });

    expect(await chrome.isRunning()).toBe(false);
    await chrome.remove();
  }, 30_000);

  it("closes Chrome when the download fails", async () => {
    const chrome = await chromeWithPid();

    // nothing listens on port 1, so the page cannot be opened
    const failed = get("/api/actions", { chromePath: chrome.chromePath, pageUrl: "http://127.0.0.1:1/listing" });

    await expect(failed).rejects.toThrow("could not open");
    expect(await chrome.isRunning()).toBe(false);
    await chrome.remove();
  }, 30_000);
});

describe("without Chrome", () => {
  it("fails saying Chrome could not be started", async () => {
    await expect(get("/api/actions", { chromePath: "/no/such/chrome" })).rejects.toThrow("could not start Chrome");
  });
});
