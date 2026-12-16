import { streamAiResponse } from "./ai.server";
import { campaignReviewSchema, type CampaignReview } from "./campaign-review";

type Admin = typeof import("@/integrations/supabase/client.server").supabaseAdmin;

type ReviewTask = {
  id: string;
  plan_revision: string;
  start_at: string;
  duration_minutes: number;
  curve: string;
  layers: unknown;
};
type ReviewMetric = {
  id: string;
  metric: string;
  service_name: string | null;
  total: number;
  runs_requested: number;
  min_qty: number;
  max_qty: number;
};
type ReviewRun = { metric_id: string; seq: number; quantity: number; planned_at: string };

function factsFor(task: ReviewTask, metrics: ReviewMetric[], runs: ReviewRun[]) {
  return {
    startAt: task.start_at,
    endAt: new Date(Date.parse(task.start_at) + task.duration_minutes * 60000).toISOString(),
    durationMinutes: task.duration_minutes,
    curve: task.curve,
    layers: task.layers,
    metrics: metrics.map((metric) => {
      const ownRuns = runs.filter((run) => run.metric_id === metric.id).toSorted((a, b) => Date.parse(a.planned_at) - Date.parse(b.planned_at));
      const gaps = ownRuns.slice(1).map((run, index) => (Date.parse(run.planned_at) - Date.parse(ownRuns[index]?.planned_at ?? run.planned_at)) / 60000);
      return {
        metric: metric.metric,
        service: metric.service_name,
        total: metric.total,
        requestedRuns: metric.runs_requested,
        scheduledRuns: ownRuns.length,
        serviceBatchLimits: { min: metric.min_qty, max: metric.max_qty },
        smallestBatch: ownRuns.length ? Math.min(...ownRuns.map((run) => run.quantity)) : 0,
        largestBatch: ownRuns.length ? Math.max(...ownRuns.map((run) => run.quantity)) : 0,
        averagePerHour: Math.round(metric.total / Math.max(task.duration_minutes / 60, 1 / 60)),
        firstRunAt: ownRuns[0]?.planned_at ?? null,
        lastRunAt: ownRuns.at(-1)?.planned_at ?? null,
        shortestGapMinutes: gaps.length ? Math.min(...gaps) : null,
        longestGapMinutes: gaps.length ? Math.max(...gaps) : null,
        largestRuns: [...ownRuns].toSorted((a, b) => b.quantity - a.quantity).slice(0, 3),
      };
    }),
  };
}

async function askForReview(facts: unknown): Promise<CampaignReview | null> {
  try {
    const stream = await streamAiResponse({
      model: "openai/gpt-6.1-sol",
      input: [{
        role: "user",
        content: `Review this proposed drip-feed campaign before the customer approves it. Flag concrete unrealistic quantities or timing, including batch counts outside service limits, excessive concentration, implausibly compressed delivery, engagement totals that cannot make sense relative to views, or runs outside the delivery window. Do not invent platform rules and do not claim to predict detection or authenticity. If the plan is internally coherent, return no flags. Give at most four flags, each a short one-sentence reason. The summary must also be one short sentence. Return JSON using the required schema.\n\nCampaign facts:\n${JSON.stringify(facts)}`,
      }],
      text: {
        format: {
          type: "json_schema",
          name: "campaign_plan_review",
          strict: true,
          schema: {
            type: "object",
            additionalProperties: false,
            required: ["status", "summary", "flags"],
            properties: {
              status: { type: "string", enum: ["clear", "warning"] },
              summary: { type: "string" },
              flags: {
                type: "array",
                items: {
                  type: "object",
                  additionalProperties: false,
                  required: ["kind", "reason"],
                  properties: {
                    kind: { type: "string", enum: ["quantity", "timing"] },
                    reason: { type: "string" },
                  },
                },
              },
            },
          },
        },
      },
    });
    let text = "";
    for await (const event of stream) {
      if (event.type === "response.output_text.delta") text += event.delta;
    }
    const parsed = campaignReviewSchema.safeParse(JSON.parse(text));
    if (!parsed.success) return null;
    return { ...parsed.data, status: parsed.data.flags.length ? "warning" : "clear" };
  } catch (error) {
    console.error("AI campaign review failed", error);
    return null;
  }
}

/** Reviews the stored schedule and ties the result to its exact draft revision. */
export async function reviewStoredPlan(admin: Admin, taskId: string): Promise<CampaignReview | null> {
  const [{ data: task }, { data: metrics }, { data: runs }] = await Promise.all([
    admin.from("tasks").select("id, plan_revision, start_at, duration_minutes, curve, layers").eq("id", taskId).single(),
    admin.from("task_metrics").select("id, metric, service_name, total, runs_requested, min_qty, max_qty").eq("task_id", taskId),
    admin.from("runs").select("metric_id, seq, quantity, planned_at").eq("task_id", taskId),
  ]);
  if (!task || !metrics?.length || !runs) return null;
  const review = await askForReview(factsFor(task, metrics, runs));
  if (!review) return null;
  const { error } = await admin.from("tasks").update({
    ai_review: review,
    ai_review_revision: task.plan_revision,
    ai_reviewed_at: new Date().toISOString(),
  }).eq("id", taskId).eq("plan_revision", task.plan_revision);
  if (error) {
    console.error("Could not save AI campaign review", error.message);
    return null;
  }
  return review;
}
