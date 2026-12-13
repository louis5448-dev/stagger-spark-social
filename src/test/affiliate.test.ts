import { describe, expect, it, afterAll, beforeAll } from "vitest";
import type postgres from "postgres";
import { startAffiliateDatabase } from "./affiliate-database";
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

let local: Awaited<ReturnType<typeof startAffiliateDatabase>>;
beforeAll(async () => { local = await startAffiliateDatabase(); }, 30000);
afterAll(async () => { if (local) await local.stop(); });

async function isolated(test: (sql: postgres.TransactionSql, referrer: string, user: string) => Promise<void>) {
  const db = local.sql;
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

describe("Affiliate atomic database rules (isolated PostgreSQL)", () => {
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
  it("refuses overspending and leaves earnings intact", async () => isolated(async (sql, referrer, user) => {
    await deposit(sql, user);
    await sql`SELECT set_config('request.jwt.claim.sub',${referrer},true)`;
    await expect(sql.savepoint(async tx => { await tx`SELECT public.affiliate_move_request(${randomUUID()},51)`; })).rejects.toThrow("Insufficient affiliate earnings");
    const rows = await sql`SELECT available FROM public.affiliate_accounts WHERE user_id=${referrer}`;
    expect(Number(rows[0]?.["available"])).toBe(50);
  }));
  it("rejects changed payloads for an already used request ID", async () => isolated(async (sql, referrer, user) => {
    await deposit(sql, user);
    await sql`SELECT set_config('request.jwt.claim.sub',${referrer},true)`;
    const id = randomUUID();
    await sql`SELECT public.affiliate_move_request(${id},25)`;
    await expect(sql.savepoint(async tx => { await tx`SELECT public.affiliate_move_request(${id},30)`; })).rejects.toThrow("Request does not match");
    const rows = await sql`SELECT balance FROM public.user_wallets WHERE user_id=${referrer}`;
    expect(Number(rows[0]?.["balance"])).toBe(25);
  }));
  it("returns rejected withdrawals once and requires admin review", async () => isolated(async (sql, referrer, user) => {
    for (let i = 0; i < 5; i++) await deposit(sql, user);
    await sql`SELECT set_config('request.jwt.claim.sub',${referrer},true)`;
    const result = await sql`SELECT public.affiliate_move_request(${randomUUID()},200,'person@bank') id`;
    const id = result[0]?.["id"];
    await expect(sql.savepoint(async tx => { await tx`SELECT public.affiliate_review(${id},false)`; })).rejects.toThrow("Admin access required");
    await sql`INSERT INTO public.user_roles(user_id,role) VALUES(${referrer},'admin')`;
    await sql`SELECT public.affiliate_review(${id},false)`;
    await sql`SELECT public.affiliate_review(${id},false)`;
    const rows = await sql`SELECT available FROM public.affiliate_accounts WHERE user_id=${referrer}`;
    expect(Number(rows[0]?.["available"])).toBe(250);
  }));
  it("requires bank reference and never refunds an already paid withdrawal", async () => isolated(async (sql, referrer, user) => {
    for (let i = 0; i < 5; i++) await deposit(sql, user);
    await sql`SELECT set_config('request.jwt.claim.sub',${referrer},true)`;
    const result = await sql`SELECT public.affiliate_move_request(${randomUUID()},200,'person@bank') id`;
    const id = result[0]?.["id"];
    await sql`INSERT INTO public.user_roles(user_id,role) VALUES(${referrer},'admin')`;
    await expect(sql.savepoint(async tx => { await tx`SELECT public.affiliate_review(${id},true,'')`; })).rejects.toThrow("Payout reference required");
    await sql`SELECT public.affiliate_review(${id},true,'BANK-123')`;
    await sql`SELECT public.affiliate_review(${id},false)`;
    const rows = await sql`SELECT available FROM public.affiliate_accounts WHERE user_id=${referrer}`;
    expect(Number(rows[0]?.["available"])).toBe(50);
    const withdrawal = await sql`SELECT status,payout_reference FROM public.affiliate_withdrawals WHERE id=${id}`;
    expect(withdrawal[0]).toMatchObject({ status: "paid", payout_reference: "BANK-123" });
  }));
  it("attributes email signups and refuses existing-account reassignment", async () => isolated(async (sql, referrer, user) => {
    const account = await sql`SELECT code FROM public.affiliate_accounts WHERE user_id=${referrer}`;
    const code = account[0]?.["code"];
    const joined = randomUUID();
    await sql`INSERT INTO auth.users(id,email,raw_user_meta_data) VALUES(${joined},'joined@example.test',${sql.json({ referral_code: code })})`;
    const referrals = await sql`SELECT referrer_id FROM public.affiliate_referrals WHERE user_id=${joined}`;
    expect(referrals[0]?.["referrer_id"]).toBe(referrer);
    const old = randomUUID();
    await sql`INSERT INTO auth.users(id,created_at) VALUES(${old},now()-interval '1 day')`;
    await sql`SELECT set_config('request.jwt.claim.sub',${old},true)`;
    const claim = await sql`SELECT public.affiliate_claim(${code}) linked`;
    expect(claim[0]?.["linked"]).toBe(false);
    await sql`INSERT INTO auth.users(id) VALUES(${user})`;
    await sql`SELECT set_config('request.jwt.claim.sub',${user},true)`;
    const own = await sql`SELECT code FROM public.affiliate_accounts WHERE user_id=${user}`;
    await sql`SELECT public.affiliate_claim(${own[0]?.["code"]})`;
    const unchanged = await sql`SELECT referrer_id FROM public.affiliate_referrals WHERE user_id=${user}`;
    expect(unchanged[0]?.["referrer_id"]).toBe(referrer);
  }));
  it("supports a new OAuth user's claim but not a depositing account", async () => isolated(async (sql, referrer) => {
    const account = await sql`SELECT code FROM public.affiliate_accounts WHERE user_id=${referrer}`;
    const code = account[0]?.["code"];
    const joined = randomUUID();
    await sql`INSERT INTO auth.users(id) VALUES(${joined})`;
    await sql`SELECT set_config('request.jwt.claim.sub',${joined},true)`;
    const claim = await sql`SELECT public.affiliate_claim(${code}) linked`;
    expect(claim[0]?.["linked"]).toBe(true);
    const depositing = randomUUID();
    await sql`INSERT INTO auth.users(id) VALUES(${depositing})`;
    await deposit(sql, depositing, "pending");
    await sql`SELECT set_config('request.jwt.claim.sub',${depositing},true)`;
    const blocked = await sql`SELECT public.affiliate_claim(${code}) linked`;
    expect(blocked[0]?.["linked"]).toBe(false);
  }));
  it("restricts customer data and direct money writes through RLS and grants", async () => isolated(async (sql, referrer, user) => {
    await deposit(sql, user);
    await sql`SELECT set_config('request.jwt.claim.sub',${user},true)`;
    await sql`SET LOCAL ROLE authenticated`;
    const rows = await sql`SELECT user_id FROM public.affiliate_accounts`;
    expect(rows.map(row => row["user_id"])).toEqual([user]);
    const commissions = await sql`SELECT * FROM public.affiliate_commissions`;
    expect(commissions).toHaveLength(0);
    await expect(sql.savepoint(async tx => { await tx`UPDATE public.affiliate_accounts SET available=999 WHERE user_id=${user}`; })).rejects.toThrow("permission denied");
    await expect(sql.savepoint(async tx => { await tx`SELECT public.affiliate_dashboard(0,true)`; })).rejects.toThrow("Admin access required");
    await expect(sql.savepoint(async tx => { await tx`SELECT public.affiliate_move(1)`; })).rejects.toThrow("permission denied");
    await sql`RESET ROLE`;
  }));
  it("masks customer referral emails while admins see the referral owner", async () => isolated(async (sql, referrer, user) => {
    await sql`INSERT INTO auth.users(id,email) VALUES(${user},'friend@example.test')`;
    await sql`SELECT set_config('request.jwt.claim.sub',${referrer},true)`;
    const result = await sql`SELECT public.affiliate_dashboard(0,false) dashboard`;
    expect(result[0]?.["dashboard"]).toMatchObject({ joined: 1, referrals: [{ email: "fr***@example.test", referrer_id: referrer }] });
    await sql`INSERT INTO public.user_roles(user_id,role) VALUES(${referrer},'admin')`;
    const admin = await sql`SELECT public.affiliate_dashboard(0,true) dashboard`;
    expect(admin[0]?.["dashboard"]).toMatchObject({ referrals: [{ email: "friend@example.test", referrer_id: referrer }] });
  }));
  it("serializes concurrent approvals at the first-five cutoff", async () => {
    const db = local.sql;
    const referrer = randomUUID(); const user = randomUUID(); const admin = randomUUID();
    await db`INSERT INTO public.affiliate_accounts(user_id) VALUES(${referrer}),(${user})`;
    await db`INSERT INTO public.affiliate_referrals(user_id,referrer_id) VALUES(${user},${referrer})`;
    await db`INSERT INTO public.user_roles(user_id,role) VALUES(${admin},'admin')`;
    const deposits: string[] = [];
    for (let i = 0; i < 6; i++) {
      const rows = await db`INSERT INTO public.payment_deposits(user_id,amount,utr) VALUES(${user},1000,${String(randomInt(100000,999999))+String(randomInt(100000,999999))}) RETURNING id`;
      const id = rows[0]?.["id"];
      if (typeof id !== "string") throw new Error("Missing deposit");
      deposits.push(id);
    }
    await Promise.all(deposits.map(id => db`SELECT public.review_payment_deposit(${id},${admin},true)`));
    const rows = await db`SELECT available FROM public.affiliate_accounts WHERE user_id=${referrer}`;
    expect(Number(rows[0]?.["available"])).toBe(250);
    const wallet = await db`SELECT balance FROM public.user_wallets WHERE user_id=${user}`;
    expect(Number(wallet[0]?.["balance"])).toBe(6000);
    const commissions = await db`SELECT count(*) total FROM public.affiliate_commissions WHERE referrer_id=${referrer}`;
    expect(Number(commissions[0]?.["total"])).toBe(5);
  });
  it("serializes concurrent duplicate wallet requests and prevents double spending", async () => {
    const db = local.sql;
    const user = randomUUID(); const request = randomUUID();
    await db`INSERT INTO public.affiliate_accounts(user_id,available) VALUES(${user},250)`;
    const move = (id: string, amount: number, upi: string | null = null) => db.begin(async sql => {
      await sql`SELECT set_config('request.jwt.claim.sub',${user},true)`;
      return sql`SELECT public.affiliate_move_request(${id},${amount},${upi}) id`;
    });
    await Promise.all([move(request,50),move(request,50)]);
    const wallet = await db`SELECT balance FROM public.user_wallets WHERE user_id=${user}`;
    expect(Number(wallet[0]?.["balance"])).toBe(50);
    const competing = await Promise.allSettled([move(randomUUID(),200,"person@bank"),move(randomUUID(),200)]);
    expect(competing.filter(result => result.status === "fulfilled")).toHaveLength(1);
    expect(competing.filter(result => result.status === "rejected")).toHaveLength(1);
    const earnings = await db`SELECT available FROM public.affiliate_accounts WHERE user_id=${user}`;
    expect(Number(earnings[0]?.["available"])).toBe(0);
  });
});