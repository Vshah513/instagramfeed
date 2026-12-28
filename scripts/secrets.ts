import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { hashPassphrase } from "../src/lib/secrets";

/**
 * Sets this project's production secrets on Vercel. Run it yourself: the passphrase is typed here,
 * hidden, and only its hash leaves this computer. Nothing secret is printed.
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
function put(name: string, value: string, replace: boolean) {
  const args = ["--yes", "vercel@latest", "env", "add", name, "production", "--sensitive", ...(replace ? ["--force"] : [])];
  const r = spawnSync("npx", args, { input: value, stdio: ["pipe", "ignore", "pipe"], encoding: "utf8" });
  if (r.status === 0) return console.log(`  ${name} set`);
  if (!replace && /already (exists|been added)/i.test(r.stderr)) return console.log(`  ${name} kept as it was`);
  throw new Error(`Vercel didn't accept ${name}. ${r.stderr.trim().split("\n").pop() ?? ""}`);
}
async function main() {
  const pass = await ask("Choose a passphrase (at least 10 characters): ");
  if (pass.trim().length < 10) throw new Error("That's too short. Four random words work well.");
  if ((await ask("Type it again: ")) !== pass) throw new Error("Those didn't match. Nothing was changed.");
  put("OWNER_PASSPHRASE_HASH", hashPassphrase(pass), true);
  // Replacing these would sign everyone out and make a saved Instagram key unreadable, so they're only set once.
  put("AUTH_SECRET", randomBytes(48).toString("base64url"), false);
  put("CRON_SECRET", randomBytes(32).toString("base64url"), false);
  console.log("Done. Deploy again for a new passphrase to take effect.");
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
