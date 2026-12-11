/**
 * The types of the assets of the plugin.
 *
 * The plugin is built by Vite in the mode of a library and it is packed
 * into **one** file (`dist/gui-experimental.cjs`). The window may not read
 * the disk and it may not name an outside URL, so every picture of the
 * panel has to be **inside** the bundle: the `?inline` query of Vite turns
 * an asset into a base64 data URL, and the data URL is the only thing the
 * window ever sees.
 *
 * The `types` of the plugin are `["node"]` and not `["vite/client"]`, and
 * the `tsconfig.json` of the plugin may not be changed in this round. This
 * file is therefore the declaration of the two shapes of the import that
 * the plugin uses:
 *
 * - `*.png` — the asset as a URL of the bundle;
 * - `*.png?inline` — the asset as a base64 data URL.
 *
 * It is a **global** declaration file: it has no import and no export, so
 * every module of the plugin sees it without importing anything.
 */

declare module "*.png?inline" {
  /** The asset as a base64 data URL, word for word. */
  const src: string;
  export default src;
}

declare module "*.png" {
  /** The asset as a URL of the bundle. */
  const src: string;
  export default src;
}
