import {
  CRM_STAGE_PROBABILITY,
  CRM_STAGES,
  type CrmStage,
  type CustomerType,
} from '@vgtrade/types';

/** Pipeline position of a stage (LOST is outside the funnel). */
export const stageIndex = (s: CrmStage) => (s === 'LOST' ? -1 : CRM_STAGES.indexOf(s));

/** Platform quotation status → CRM stage. Drafts do not move a lead. */
export function stageForQuotation(status: string): CrmStage | null {
  switch (status) {
    case 'SENT':
      return 'QUOTATION';
    case 'NEGOTIATING':
      return 'NEGOTIATION';
    case 'ACCEPTED':
      return 'WON';
    case 'NOT_SELECTED':
    case 'REJECTED':
    case 'WITHDRAWN':
    case 'EXPIRED':
      return 'LOST';
    default:
      return null;
  }
}

/** Transparent 0–100 lead score: buyer type, value, pipeline progress and follow-up discipline. */
export function leadScore(
  l: {
    type: CustomerType;
    stage: CrmStage;
    valueUsdMinor: number;
    nextFollowUpAt: string | null;
    lastActivityAt: string | null;
  },
  now = Date.now(),
): number {
  if (l.stage === 'LOST') return 0;
  const type = ['IMPORTER', 'DISTRIBUTOR'].includes(l.type) ? 25 : l.type === 'INDIVIDUAL' ? 5 : 15;
  const v = l.valueUsdMinor;
  const value = v >= 1_000_000 ? 25 : v >= 100_000 ? 15 : v > 0 ? 5 : 0;
  const progress = stageIndex(l.stage) * 8;
  const recent =
    l.lastActivityAt && now - new Date(l.lastActivityAt).getTime() < 14 * 86_400_000 ? 10 : 0;
  return Math.min(100, type + value + progress + recent + (l.nextFollowUpAt ? 8 : 0));
}

export function pipeline(leads: { stage: CrmStage; reached: number; valueUsdMinor: number }[]) {
  const funnel = CRM_STAGES.filter((s) => s !== 'LOST').map((stage, i) => ({
    stage,
    reached: leads.filter((l) => l.reached >= i).length,
    current: leads.filter((l) => l.stage === stage).length,
  }));
  const rate = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);
  const open = leads.filter((l) => !['WON', 'LOST'].includes(l.stage));
  const won = leads.filter((l) => l.stage === 'WON');
  return {
    total: leads.length,
    lost: leads.filter((l) => l.stage === 'LOST').length,
    funnel: funnel.map((f, i) => ({
      ...f,
      /** share of the leads that reached the previous stage and moved on */
      conversionPct: i === 0 ? null : rate(f.reached, funnel[i - 1]!.reached),
    })),
    winRatePct: rate(won.length, leads.length),
    openValueUsdMinor: open.reduce((s, l) => s + l.valueUsdMinor, 0),
    wonValueUsdMinor: won.reduce((s, l) => s + l.valueUsdMinor, 0),
    /** Σ open value × stage probability (an assumption, shown next to the figure). */
    forecastUsdMinor: open.reduce(
      (s, l) => s + Math.round((l.valueUsdMinor * CRM_STAGE_PROBABILITY[l.stage]) / 100),
      0,
    ),
    probabilities: CRM_STAGE_PROBABILITY,
  };
}
