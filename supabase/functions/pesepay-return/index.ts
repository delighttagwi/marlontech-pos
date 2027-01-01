// Pesepay sends the Android app's customers here after paying. This opens the app again, which
// asks the server how the payment went. Nothing is decided or revealed here, so it needs no sign-in.
Deno.serve(() => new Response('You can close this page and go back to Marlontech POS.', {
  status: 302,
  headers: { Location: 'zw.co.marlontech.pos://payment/return', 'Cache-Control': 'no-store' },
}))
