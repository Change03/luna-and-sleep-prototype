import { readFile, writeFile, mkdir, cp } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { spawnSync } from "node:child_process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const server = path.join(root, "dist", "server");
const preview = path.join(root, ".sites-runtime", "built-preview");
const config = JSON.parse(await readFile(path.join(server, "wrangler.json"), "utf8"));
config.main = path.resolve(server, config.main);
config.assets.directory = path.resolve(server, config.assets.directory);
await mkdir(preview, { recursive: true });
await writeFile(path.join(preview, "wrangler.json"), JSON.stringify(config));
await cp(path.join(root, ".dev.vars"), path.join(preview, ".dev.vars"));
const args = process.argv.slice(2);
const cli = path.join(root, "node_modules", "wrangler", "bin", "wrangler.js");
const result = spawnSync(process.execPath, ["--import", pathToFileURL(path.join(root, "scripts", "sites-env.mjs")).href, cli, "dev", "--config", path.join(preview, "wrangler.json"), "--local", "--persist-to", path.join(root, ".wrangler", "state"), "--ip", "127.0.0.1", "--inspector-port", "0", ...args], { stdio: "inherit", windowsHide: true });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
