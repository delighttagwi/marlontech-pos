import type { CapacitorConfig } from '@capacitor/cli'

// appId identifies the app to Android for good. Changing it makes a different app.
// The Android app's own pages load from https://localhost; the payment functions know that address.
const config: CapacitorConfig = {
  appId: 'zw.co.marlontech.pos',
  appName: 'Marlontech POS',
  webDir: 'dist',
}
export default config
