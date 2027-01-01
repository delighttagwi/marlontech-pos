import { Icon } from '../components/Icon'
import type { AppUser } from '../context/auth'
import { signOut } from '../lib/api'
import type { Account, Branch } from '../lib/types'

interface Props {
  user: AppUser
  shops: { account: Account; branch: Branch }[]
  accounts: Account[]
  onOpen: (branchId: string) => void
  onReload: () => Promise<void>
}

export function ChooseShop({ user, shops, accounts, onOpen, onReload }: Props) {
  return (
    <main className="auth">
      <img src="/icon.svg" alt="" width="72" height="72" />
      <h1>Open a shop</h1>
      <p className="muted">{user.email}</p>
      {shops.map(({ account, branch }) => (
        <button className="card item" key={branch.id} onClick={() => onOpen(branch.id)}>
          <span className="tile-icon"><Icon name="till" /></span>
          <span className="grow"><strong>{branch.name}</strong><span className="muted">{account.business.name} · {account.member.role}</span></span>
        </button>
      ))}
      {shops.length === 0 && (
        <div className="card">
          <p>You are part of {accounts.map((a) => a.business.name).join(', ')}, but no open shop is assigned to you yet. Ask the owner to assign one.</p>
          <button onClick={onReload}>Check again</button>
        </div>
      )}
      <button className="danger text" onClick={signOut}>Sign out</button>
    </main>
  )
}
