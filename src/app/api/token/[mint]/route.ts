import { handleToken } from "@/lib/api/handlers";
export async function GET(req: Request, ctx: { params: Promise<{ mint: string }> }) {
  return handleToken(req, (await ctx.params).mint);
}
