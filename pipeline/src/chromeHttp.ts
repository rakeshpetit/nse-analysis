import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { Http, HttpResponse } from "./fetch";

/** Launching, loading the page and downloading together, on top of the settling time. */
const TIMEOUT_MS = 60_000;

export interface ChromeHttpOptions {
  /** The page to open first; requests are made from inside it. */
  pageUrl: string;
  chromePath: string;
  /** Only tests set this: NSE has only been seen to answer a visible window. */
  headless?: boolean;
  /** How long the page is given to redirect and set its cookies. */
  settleMs: number;
}

/**
 * GETs from inside a page in a real Chrome window, for what NSE refuses to other clients. Only
 * the URL's path and query are used, so the request goes to whichever host the page landed on.
 * Each call starts Chrome with a throwaway profile and closes it again.
 */
export function chromeHttp(opts: ChromeHttpOptions): Http {
  return async (url) => {
    const { pathname, search } = new URL(url);
    const profile = await fs.mkdtemp(path.join(os.tmpdir(), "nse-chrome-"));
    const flags = [`--user-data-dir=${profile}`, "--remote-debugging-port=0", "--no-first-run", "--no-default-browser-check"];
    if (opts.headless) flags.push("--headless=new");
    const chrome = spawn(opts.chromePath, [...flags, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
    const closed = new Promise<void>((resolve) => chrome.once("close", () => resolve()));
    const timeout = AbortSignal.timeout(opts.settleMs + TIMEOUT_MS);
    try {
      return await getThroughPage(await debuggingPort(chrome, timeout), pathname + search, opts, timeout);
    } finally {
      chrome.kill();
      await closed;
      await fs.rm(profile, { recursive: true, force: true, maxRetries: 5 });
    }
  };
}

/** Chrome prints the DevTools address it chose on stderr. */
function debuggingPort(chrome: ChildProcess, timeout: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    let stderr = "";
    chrome.stderr!.on("data", (chunk) => {
      stderr += chunk;
      const m = /DevTools listening on ws:\/\/[^:]+:(\d+)\//.exec(stderr);
      if (m) resolve(m[1]!);
    });
    chrome.once("error", (err) => reject(new Error(`could not start Chrome: ${err.message}`)));
    chrome.once("exit", (code) => reject(new Error(`Chrome exited (${code}) before it could be used`)));
    timeout.addEventListener("abort", () => reject(new Error("timed out waiting for Chrome to start")));
  });
}

/** Drives the first tab over the DevTools protocol. */
async function getThroughPage(port: string, target: string, opts: ChromeHttpOptions, timeout: AbortSignal): Promise<HttpResponse> {
  const pages = (await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: timeout })).json()) as {
    type: string;
    webSocketDebuggerUrl: string;
  }[];
  const socket = new WebSocket(pages.find((p) => p.type === "page")!.webSocketDebuggerUrl);
  let lastId = 0;
  const send = <T>(method: string, params: object) =>
    new Promise<T>((resolve, reject) => {
      const id = ++lastId;
      socket.addEventListener("message", (event) => {
        const reply = JSON.parse(String(event.data));
        if (reply.id !== id) return;
        if (reply.error) reject(new Error(`Chrome ${method}: ${reply.error.message}`));
        else resolve(reply.result);
      });
      socket.addEventListener("close", () => reject(new Error("Chrome closed the connection")));
      timeout.addEventListener("abort", () => reject(new Error(`timed out on Chrome ${method}`)));
      socket.send(JSON.stringify({ id, method, params }));
    });
  try {
    await new Promise((resolve, reject) => {
      socket.addEventListener("open", resolve);
      socket.addEventListener("error", () => reject(new Error("could not connect to Chrome")));
    });
    const { errorText } = await send<{ errorText?: string }>("Page.navigate", { url: opts.pageUrl });
    if (errorText) throw new Error(`could not open ${opts.pageUrl}: ${errorText}`);
    await new Promise((resolve) => setTimeout(resolve, opts.settleMs));
    const { result, exceptionDetails } = await send<{
      result: { value: { status: number; base64: string } };
      exceptionDetails?: { exception?: { description?: string } };
    }>("Runtime.evaluate", { expression: `(${download})(${JSON.stringify(target)})`, awaitPromise: true, returnByValue: true });
    if (exceptionDetails) throw new Error(`download in Chrome failed: ${exceptionDetails.exception?.description?.split("\n")[0]}`);
    return { status: result.value.status, body: Buffer.from(result.value.base64, "base64") };
  } finally {
    socket.close();
  }
}

/** Runs inside the page, so it is sent to Chrome as source text. Base64 keeps the body byte for byte. */
const download = `async (target) => {
  const res = await fetch(target);
  const bytes = new Uint8Array(await res.arrayBuffer());
  let binary = "";
  for (let i = 0; i < bytes.length; i += 32768) binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return { status: res.status, base64: btoa(binary) };
}`;
