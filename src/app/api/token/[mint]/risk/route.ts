import { handleRisk } from "@/lib/api/handlers";
export async function GET(req: Request, ctx: { params: Promise<{ mint: string }> }) {
  return handleRisk(req, (await ctx.params).mint);
}
