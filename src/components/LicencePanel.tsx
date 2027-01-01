import { useEffect, useState } from 'react'
import { APP_NAME, COMPANY, PLANS } from '../config'
import { useAccount } from '../context/account'
import { useToast } from '../context/toast'
import { can, licenceState } from '../lib/access'
import { checkPayments, hasUnfinishedPayment, loadPrices, signOut, startCheckout } from '../lib/api'
import { errorMessage, money } from '../lib/format'

export function LicencePanel() {
  const { account, reloadAccounts } = useAccount()
  const notify = useToast()
  const [busy, setBusy] = useState(false)
  const [months, setMonths] = useState<number>(PLANS[0].months)

  const [prices, setPrices] = useState<Record<number, number>>({})
  const price = (plan: (typeof PLANS)[number]) => money(prices[plan.months] ?? plan.price)
  useEffect(() => { loadPrices().then(setPrices, (e) => console.error('Could not load prices', e)) }, [])

  // Someone may pay and close the browser before coming back, so ask Pesepay when this opens.
  useEffect(() => {
    let cancelled = false
    const check = async () => {
      if (!(await hasUnfinishedPayment(account.business.id)) || !(await checkPayments()).confirmed || cancelled) return
      await reloadAccounts()
      notify('Payment confirmed. Your licence is active.')
    }
    check().catch((e) => console.error('Could not check for payments', e))
    return () => { cancelled = true }
  }, [account.business.id, reloadAccounts, notify])

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    await action().catch((e) => notify(errorMessage(e), 'error'))
    setBusy(false)
  }

  return (
    <section className="card stack">
      <div className="row wrap">
        <div><h2>{licenceState(account.licence).summary}</h2>
          <p className="muted">{licenceState(account.licence).trial ? 'Choose a package to upgrade from the free trial.' : account.business.name}</p></div>
        <div className="end"><span className="muted">Activation key</span><code>{account.licence?.activation_key}</code></div>
      </div>
      <div className="plans">
        {PLANS.map((p) => (
          <button type="button" key={p.months} aria-pressed={p.months === months} onClick={() => setMonths(p.months)}>
            {p.label}<strong>{price(p)}</strong>
          </button>
        ))}
      </div>
      <div className="buttons">
        <button type="button" className="primary" disabled={busy} onClick={() => run(() => startCheckout(account.business.id, months))}>
          {busy ? 'Please wait…' : `Pay ${price(PLANS.find((p) => p.months === months)!)} with Pesepay`}
        </button>
        <button type="button" className="text" disabled={busy} onClick={() => run(async () => {
          const { payment, confirmed } = await checkPayments()
          await reloadAccounts()
          if (confirmed) return notify('Payment confirmed. Your licence is active.')
          if (!payment) return notify('No payment found.', 'error')
          const name = `Your last payment (${money(payment.amount)})`
          if (payment.status === 'paid') notify(`${name} was already added to your licence.`)
          else if (payment.status === 'failed') notify(`${name} failed. Your licence was not changed.`, 'error')
          else notify(`${name} has not been confirmed yet. Try again in a minute.`)
        })}>I have already paid</button>
      </div>
      <p className="muted">Paid through Pesepay. It does not renew by itself. After a paid licence expires you keep access for 3 more days.
        Help: WhatsApp {COMPANY.whatsapp}.</p>
    </section>
  )
}

export function LockScreen() {
  const { account, openShop } = useAccount()
  return (
    <section className="lock">
      <h1>{licenceState(account.licence).summary}</h1>
      <p>Your {APP_NAME} data is safe. {can(account.member, 'admin') ? 'Renew to continue.' : 'Ask the owner of the business to renew.'}</p>
      {can(account.member, 'admin') && <LicencePanel />}
      <button className="text" onClick={() => openShop(null)}>Choose another shop</button>
      <button className="danger text" onClick={signOut}>Sign out</button>
    </section>
  )
}
