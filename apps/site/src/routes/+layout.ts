// The marketing site prerenders pages by default. Per-request routes opt out.
// Interactive pages load small standalone scripts without the client-side router.
export const prerender = true;
export const csr = false;
