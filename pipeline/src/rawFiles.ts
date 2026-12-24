import fs from "node:fs/promises";
import path from "node:path";
import { LEGACY_DIR } from "./config";

/** Relative paths (forward slashes) of everything under the Raw Files directory but `files/legacy/`. */
export async function rawFilePaths(filesDir: string): Promise<string[]> {
  const entries = await fs.readdir(filesDir, { recursive: true });
  return entries.map((e) => e.split(path.sep).join("/")).filter((e) => !e.startsWith(`${LEGACY_DIR}/`));
}
