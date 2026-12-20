/** Size budget for a route asset (spec route-data: "Route asset size stays within budget"). */
export const STARTUP_BUDGET = 10 * 1024 * 1024;
export const TOTAL_BUDGET = 60 * 1024 * 1024;

export interface AssetFile {
  name: string;
  bytes: number;
  /** Loaded before a session can start (everything except detail imagery). */
  startup: boolean;
}

export interface BudgetResult {
  startup: number;
  total: number;
  startupOk: boolean;
  totalOk: boolean;
}

export function checkBudget(files: AssetFile[], startupBudget = STARTUP_BUDGET, totalBudget = TOTAL_BUDGET): BudgetResult {
  const startup = files.filter((f) => f.startup).reduce((s, f) => s + f.bytes, 0);
  const total = files.reduce((s, f) => s + f.bytes, 0);
  return { startup, total, startupOk: startup <= startupBudget, totalOk: total <= totalBudget };
}

export function formatMB(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
