import { execFileSync } from "node:child_process";
import { mkdtemp, chmod, chown, readFile, rm, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";

/** Always creates a disposable local database; never uses Cloud credentials. */
export async function startAffiliateDatabase() {
  const directory = await mkdtemp(join(tmpdir(), "staggerly-affiliate-test-"));
  const root = process.getuid?.() === 0;
  if (root) await chown(directory, 65534, 65534);
  await chmod(directory, 0o700);
  const bin = await realpath(execFileSync("which", ["initdb"], { encoding: "utf8" }).trim());
  const binaries = join(bin, "..");
  const command = (binary: string, args: string[]) => {
    const executable = join(binaries, binary);
    if (root) execFileSync("runuser", ["-u", "nobody", "--", executable, ...args], { stdio: "pipe" });
    else execFileSync(executable, args, { stdio: "pipe" });
  };
  const data = join(directory, "data");
  let started = false;
  const sql = postgres({ host: directory, port: 5432, database: "postgres", username: "affiliate_test", max: 4, prepare: false, ssl: false, password: "local-test-only" });
  const stop = async () => {
    await sql.end();
    if (started) command("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"]);
    await rm(directory, { recursive: true, force: true });
  };
  try {
    command("initdb", ["-D", data, "-U", "affiliate_test", "-A", "trust", "--no-locale"]);
    command("pg_ctl", ["-D", data, "-l", join(directory, "server.log"), "-o", `-k ${directory} -p 5432 -c listen_addresses=''`, "-w", "start"]);
    started = true;
    await sql.unsafe(await readFile(join(process.cwd(), "src/test/fixtures/affiliate-base.sql"), "utf8"));
    const migrations = ["0000_manual_payment_deposits.sql", "0001_affiliate_referrals_earnings_withdrawals.sql", "0002_affiliate_idempotent_earnings_requests.sql"];
    for (const name of migrations) await sql.unsafe(await readFile(join(process.cwd(), "drizzle/migrations", name), "utf8"));
    return { sql, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}
