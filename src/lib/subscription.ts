import { plural } from './format'
import type { Subscription } from './types'

const daysLeft = (until: string | null, now: Date) =>
  until ? Math.max(0, Math.ceil((new Date(until).getTime() - now.getTime()) / 86_400_000)) : 0

export function subscriptionState(subscription: Subscription | null, now = new Date()) {
  const planDays = subscription?.plan_type === 'PRO' ? daysLeft(subscription.plan_expiry, now) : 0
  if (planDays > 0) return { plan: 'PRO', active: true, summary: `Pro active (${plural(planDays, 'day')} left)` } as const

  const trialDays = daysLeft(subscription?.trial_end ?? null, now)
  if (trialDays > 0) return { plan: 'TRIAL', active: true, summary: `Free trial (${plural(trialDays, 'day')} left)` } as const

  return { plan: 'FREE', active: false, summary: 'Trial or subscription expired' } as const
}
