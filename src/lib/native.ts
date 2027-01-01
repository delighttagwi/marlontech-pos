import { App } from '@capacitor/app'
import { Browser } from '@capacitor/browser'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { SITE_URL } from '../config'

// What the Android app does differently from the website.

/** True inside the Android app. */
export const isApp = Capacitor.isNativePlatform()

/** Where people register. The app's own address means nothing outside the phone. */
export const publicUrl = isApp ? SITE_URL : window.location.origin

const Print = registerPlugin<{ print: () => Promise<void> }>('Print') // android/.../PrintPlugin.java
export const printPage = () => { if (isApp) void Print.print(); else window.print() }

/** Pesepay opens in a browser tab over the app, so the app keeps its place and never sees payment details. */
export const openCheckout = async (url: string) => {
  if (isApp) await Browser.open({ url })
  else window.location.assign(url)
}

export async function download(blob: Blob, fileName: string) {
  if (!isApp) {
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = fileName
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    return
  }
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
  const path = fileName.replace(/[\\/:*?"<>|]/g, '-')
  const { uri } = await Filesystem.writeFile({ path, data, directory: Directory.Cache })
  // Closing the share sheet without choosing anything is not an error.
  await Share.share({ title: fileName, files: [uri] }).catch((e) => { if (!/cancel/i.test(String(e?.message))) throw e })
}

/** Connects Android's back button and the return from Pesepay to the app's pages. */
export function connectApp(openPaymentResult: () => void) {
  if (!isApp) return () => {}
  const listeners = [
    // Coming back by Pesepay's link, or by closing the payment tab: either way, ask the server how it went.
    App.addListener('appUrlOpen', ({ url }) => { if (url.includes('://payment/')) openPaymentResult() }),
    Browser.addListener('browserFinished', openPaymentResult),
    App.addListener('backButton', ({ canGoBack }) => {
      const dialog = [...document.querySelectorAll('dialog[open]')].at(-1)
      if (dialog) dialog.dispatchEvent(new Event('cancel', { cancelable: true }))
      else if (canGoBack) window.history.back()
      else void App.minimizeApp()
    }),
  ]
  return () => { for (const l of listeners) void l.then((x) => x.remove()) }
}
