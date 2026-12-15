import { handleScan } from "@/lib/api/handlers";
// handled by scan(): a hard 240 s budget (SCAN_DEADLINE_MS); stages past it are reported as `timeout` issues.
export const maxDuration = 300;
export const GET = handleScan;
