const PATHS = {
  box: 'M12 3 3 7.5v9L12 21l9-4.5v-9L12 3Zm0 9L3 7.5M12 12l9-4.5M12 12v9',
  stock: 'M5 4h14v16H5zM9 9h6M9 13h6M9 17h3',
  batch: 'M4 5h16v4H4zM6 9v10h12V9M10 13h4',
  cash: 'M3 7h18v11H3zM8 7V4h8v3M12 15.5a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z',
  cloud: 'M7 18a4.5 4.5 0 0 1-.4-9 6 6 0 0 1 11.5 1.6A3.8 3.8 0 0 1 17.5 18H7Z',
}

export const Icon = ({ name }: { name: keyof typeof PATHS }) => (
  <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={PATHS[name]} />
  </svg>
)
