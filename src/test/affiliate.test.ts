import { describe, expect, it, afterAll } from "vitest";
import postgres from "postgres";
import { randomUUID, randomInt } from "node:crypto";
import { transferSchema, withdrawalSchema, reviewWithdrawalSchema } from "@/lib/affiliate";

const requestId = "10000000-0000-4000-8000-000000000001";
describe("Affiliate request rules", () => {
  it("requires at least ₹200 for withdrawal", () => {
    expect(withdrawalSchema.safeParse({ amount: 199.99, upi: "person@bank", requestId }).success).toBe(false);
    expect(withdrawalSchema.safeParse({ amount: 200, upi: "person@bank", requestId }).success).toBe(true);
  });
  it("allows earnings below ₹200 to be used in the panel", () => {
    expect(transferSchema.safeParse({ amount: 50, requestId }).success).toBe(true);
    expect(transferSchema.safeParse({ amount: 0, requestId }).success).toBe(false);
  });
  it("requires a bank reference for paid withdrawals", () => {
    expect(reviewWithdrawalSchema.safeParse({ id: requestId, paid: true, reference: "" }).success).toBe(false);
    expect(reviewWithdrawalSchema.safeParse({ id: requestId, paid: true, reference: "BANK-123" }).success).toBe(true);
  });
});

const url = process.env["SUPABASE_DB_URL"];
const db = url ? postgres(url, { max: 1, prepare: false }) : undefined;
afterAll(async () => { if (db) await db.end(); });

async function isolated(test: (sql: postgres.TransactionSql, referrer: string, user: string) => Promise<void>) {
  if (!db) throw new Error("Database test connection unavailable");
  const marker = new Error("rollback affiliate test");
  const referrer = randomUUID(); const user = randomUUID();
  try {
    await db.begin(async sql => {
      await sql`INSERT INTO public.affiliate_accounts(user_id) VALUES(${referrer}),(${user})`;
      await sql`INSERT INTO public.affiliate_referrals(user_id,referrer_id) VALUES(${user},${referrer})`;
      await test(sql, referrer, user);
      throw marker;
    });
  } catch (error) { if (error !== marker) throw error; }
}

async function deposit(sql: postgres.TransactionSql, user: string, status = "approved") {
  const utr = String(randomInt(100000, 999999)) + String(randomInt(100000, 999999));
  const rows = await sql`INSERT INTO public.payment_deposits(user_id,amount,utr) VALUES(${user},1000,${utr}) RETURNING id`;
  const id = rows[0]?.["id"];
  if (typeof id !== "string") throw new Error("Missing test deposit");
  await sql`UPDATE public.payment_deposits SET status=${status} WHERE id=${id}`;
  return id;
}

describe.skipIf(!db)("Affiliate atomic database rules (rolled back)", () => {
  it("pays exactly 5% on the first five deposits, none on sixth", async () => isolated(async (sql, referrer, user) => {
    for (let i = 0; i < 6; i++) await deposit(sql, user);
    const rows = await sql`SELECT available FROM public.affiliate_accounts WHERE user_id=${referrer}`;
    expect(Number(rows[0]?.["available"])).toBe(250);
    const referral = await sql`SELECT approved_count,deposit_total,commission_total FROM public.affiliate_referrals WHERE user_id=${user}`;
    expect(Number(referral[0]?.["approved_count"])).toBe(6);
    expect(Number(referral[0]?.["deposit_total"])).toBe(6000);
    expect(Number(referral[0]?.["commission_total"])).toBe(250);
  }));
  it("does not pay for pending or rejected deposits", async () => isolated(async (sql, referrer, user) => {
    await deposit(sql, user, "pending"); await deposit(sql, user, "rejected");
    const rows = await sql`SELECT available FROM public.affiliate_accounts WHERE user_id=${referrer}`;
    expect(Number(rows[0]?.["available"])).toBe(0);
  }));
  it("does not reward a repeated approval", async () => isolated(async (sql, referrer, user) => {
    const id = await deposit(sql, user);
    await sql`UPDATE public.payment_deposits SET status='approved' WHERE id=${id}`;
    const rows = await sql`SELECT available FROM public.affiliate_accounts WHERE user_id=${referrer}`;
    expect(Number(rows[0]?.["available"])).toBe(50);
  }));
  it("supports more than five referred users", async () => isolated(async (sql, referrer) => {
    for (let i = 0; i < 8; i++) await sql`INSERT INTO public.affiliate_referrals(user_id,referrer_id) VALUES(${randomUUID()},${referrer})`;
    const rows = await sql`SELECT count(*) total FROM public.affiliate_referrals WHERE referrer_id=${referrer}`;
    expect(Number(rows[0]?.["total"])).toBe(9);
  }));
  it("reserves ₹200 and makes a repeated withdrawal request idempotent", async () => isolated(async (sql, referrer, user) => {
    for (let i = 0; i < 5; i++) await deposit(sql, user);
    await sql`SELECT set_config('request.jwt.claim.sub',${referrer},true)`;
    const id = randomUUID();
    await sql`SELECT public.affiliate_move_request(${id},200,'person@bank')`;
    await sql`SELECT public.affiliate_move_request(${id},200,'person@bank')`;
    const rows = await sql`SELECT available FROM public.affiliate_accounts WHERE user_id=${referrer}`;
    expect(Number(rows[0]?.["available"])).toBe(50);
    const withdrawals = await sql`SELECT count(*) total FROM public.affiliate_withdrawals WHERE user_id=${referrer}`;
    expect(Number(withdrawals[0]?.["total"])).toBe(1);
  }));
  it("transfers earned ₹50 into wallet only once", async () => isolated(async (sql, referrer, user) => {
    await deposit(sql, user);
    await sql`SELECT set_config('request.jwt.claim.sub',${referrer},true)`;
    const id = randomUUID();
    await sql`SELECT public.affiliate_move_request(${id},50)`;
    await sql`SELECT public.affiliate_move_request(${id},50)`;
    const rows = await sql`SELECT balance FROM public.user_wallets WHERE user_id=${referrer}`;
    expect(Number(rows[0]?.["balance"])).toBe(50);
    const earnings = await sql`SELECT available FROM public.affiliate_accounts WHERE user_id=${referrer}`;
    expect(Number(earnings[0]?.["available"])).toBe(0);
  }));
  it("rejects self referrals", async () => isolated(async (sql, referrer) => {
    await expect(sql.savepoint(async tx => { await tx`INSERT INTO public.affiliate_referrals(user_id,referrer_id) VALUES(${referrer},${referrer})`; })).rejects.toThrow();
  }));
  it("enforces ₹200 minimum in database too", async () => isolated(async (sql, referrer) => {
    await sql`SELECT set_config('request.jwt.claim.sub',${referrer},true)`;
    await expect(sql.savepoint(async tx => { await tx`SELECT public.affiliate_move_request(${randomUUID()},199.99,'person@bank')`; })).rejects.toThrow("Minimum withdrawal");
  }));
});