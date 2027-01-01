// Product name, wording and contacts. Licence prices are changed on the System administration page.
export const APP_NAME = 'Marlontech Quick POS'
export const APP_TAGLINE = 'Smart Business. Simple Management. Real Growth.'
/** Where the web app is published (wrangler.jsonc), for links sent from the Android app. */
export const SITE_URL = 'https://marlontech.datalife.co.zw'
export const CURRENCY = '$'
export const COMPANY = {
  name: 'Marlontech Solutions Pvt Ltd',
  website: 'https://www.marlontech.co.zw',
  whatsapp: '+263 717 288 955',
}
/** Must match is_licensed() in the database. */
export const GRACE_DAYS = 3
export { PLANS } from '../supabase/functions/_shared/plans.ts'
