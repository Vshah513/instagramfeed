import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { hashPassphrase } from "../src/lib/secrets";

/**
 * Sets this project's production secrets on Vercel. Run it yourself: the passphrase is typed here,
 * hidden, and only its hash leaves this computer. Nothing secret is printed.
 * For another copy of the app, name its project: npm run setup:secrets -- proof-2
 */
function ask(label: string): Promise<string> {
  const { stdin, stdout } = process;
  if (!stdin.isTTY) throw new Error("Run this in a terminal, so the passphrase can be typed privately.");
  return new Promise((done) => {
    stdout.write(label);
    stdin.setRawMode(true); stdin.resume(); stdin.setEncoding("utf8");
    let text = "";
    const on = (chunk: string) => {
      for (const ch of chunk) {
        if (ch === "\u0003") { stdout.write("\n"); process.exit(1); }
        if (ch === "\r" || ch === "\n") { stdin.off("data", on); stdin.setRawMode(false); stdin.pause(); stdout.write("\n"); return done(text); }
        if (ch === "\u007f" || ch === "\b") text = text.slice(0, -1); else text += ch;
      }
    };
    stdin.on("data", on);
  });
}
const target = process.argv[2];
const project = target ? ["--project", target] : [];
function vercel(args: string[], input = "") {
  const r = spawnSync("npx", ["--yes", "vercel@latest", ...args, ...project], { input, encoding: "utf8" });
  return { ok: r.status === 0, text: `${r.stdout ?? ""}\n${r.stderr ?? ""}` };
}
function put(name: string, value: string) {
  const r = vercel(["env", "add", name, "--environment", "production", "--sensitive", "--force", "--yes"], value);
  if (!r.ok) throw new Error(`Vercel didn't accept ${name}. Check that you're signed in: npx vercel@latest whoami`);
  console.log(`  ${name} set`);
}
async function main() {
  if (target && !/^[a-z0-9-]+$/.test(target)) throw new Error("That isn't a project name.");
  console.log(`Setting the passphrase for ${target ?? "the project linked to this folder"}.`);
  const pass = await ask("Choose a passphrase (at least 10 characters): ");
  if (pass.trim().length < 10) throw new Error("That's too short. Four random words work well.");
  if ((await ask("Type it again: ")) !== pass) throw new Error("Those didn't match. Nothing was changed.");
  const now = vercel(["env", "ls", "production"]);
  if (!now.ok) throw new Error("Couldn't read that project's settings on Vercel. Nothing was changed.");
  put("OWNER_PASSPHRASE_HASH", hashPassphrase(pass));
  // Replacing these would sign everyone out and make a saved Instagram key unreadable, so they're only set once.
  for (const [name, bytes] of [["AUTH_SECRET", 48], ["CRON_SECRET", 32]] as const) {
    if (new RegExp(`\\b${name}\\b`).test(now.text)) console.log(`  ${name} kept as it was`);
    else put(name, randomBytes(bytes).toString("base64url"));
  }
  console.log("Done. Deploy again for a new passphrase to take effect.");
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
