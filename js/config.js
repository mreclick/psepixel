/* Psepixel GitHub sign-in configuration.
 *
 * 1. Create an OAuth App: https://github.com/settings/developers
 *    - Homepage URL:    https://<user>.github.io/psepixel/
 *    - Callback URL:    https://<user>.github.io/psepixel/
 * 2. Deploy a small OAuth proxy (Cloudflare Worker / Vercel function) that exchanges the
 *    ?code for an access token using the app's client secret and returns JSON {access_token}.
 * 3. Fill in both fields below. Leave them empty to keep sign-in disabled (guest mode).
 */
window.PSEPIXEL_CONFIG = {
  githubClientId: "Ov23liM43Z9VlCSAZR76",
  oauthProxyUrl: "https://pseprite-auth.ccvcvcvcv490.workers.dev/"
};
