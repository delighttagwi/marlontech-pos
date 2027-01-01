import { GRACE_DAYS } from '../config'
import { plural } from './format'
import type { Licence, Member, Permission } from './types'

/** Decides what to show. The database applies the same rule (my_businesses) and has the final say. */
export function can(member: Pick<Member, 'role' | 'permissions'>, permission: Permission) {
  if (member.role === 'owner' || member.role === 'admin') return true
  if (permission === 'admin') return false
  return member.role === 'manager' || member.permissions.includes(permission)
}

const DAY = 86_400_000

export function licenceState(licence: Licence | null, now = new Date()) {
  const daysTo = (date: string | null) => (date ? Math.ceil((new Date(date).getTime() - now.getTime()) / DAY) : -Infinity)
  const paid = daysTo(licence?.expires_at ?? null)
  const trial = daysTo(licence?.trial_end ?? null)

  if (licence?.suspended) return { active: false, trial: false, warn: true, summary: 'Licence suspended' }
  if (paid > 0) return { active: true, trial: false, warn: paid <= 5, summary: `Licence active (${plural(paid, 'day')} left)` }
  if (trial > 0) return { active: true, trial: true, warn: trial <= 1, summary: `Free trial (${plural(trial, 'day')} left)` }
  if (paid + GRACE_DAYS > 0) {
    return { active: true, trial: false, warn: true, summary: `Licence expired. Access ends in ${plural(paid + GRACE_DAYS, 'day')}` }
  }
  return { active: false, trial: false, warn: true, summary: 'Licence expired' }
}
