const PATHS = {
  dashboard: 'M4 13h6V4H4zM14 20h6V4h-6zM4 20h6v-3H4z',
  till: 'M5 4h14v6H5zM3 10h18v10H3zM8 14h.01M12 14h.01M16 14h.01M8 17h8',
  box: 'M12 3 3 7.5v9L12 21l9-4.5v-9L12 3Zm0 9L3 7.5M12 12l9-4.5M12 12v9',
  people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM2.5 20a6.5 6.5 0 0 1 13 0M16 4.5a3.5 3.5 0 0 1 0 6M18 14a6 6 0 0 1 3.5 6',
  truck: 'M2 6h12v10H2zM14 10h4l4 3v3h-8M6.5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM17.5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  cash: 'M3 7h18v11H3zM8 7V4h8v3M12 15.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  chart: 'M4 4v16h16M8 16v-5M12 16V8M16 16v-3',
  badge: 'M5 3h14v18H5zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5ZM8 17a4 4 0 0 1 8 0',
  settings: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM8 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4Z',
  cloud: 'M7 18a4.5 4.5 0 0 1-.4-9 6 6 0 0 1 11.5 1.6A3.8 3.8 0 0 1 17.5 18H7Z',
  menu: 'M4 7h16M4 12h16M4 17h16',
  sync: 'M20 11A8 8 0 0 0 5.5 7.5L4 9M4 4v5h5M4 13a8 8 0 0 0 14.5 3.5L20 15M20 20v-5h-5',
}
export type IconName = keyof typeof PATHS

export const Icon = ({ name }: { name: IconName }) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
)
