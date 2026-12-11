/**
 * The avatars of the three roles of the team.
 *
 * The owner asked for the three roles of the panel to carry a face:
 * Morgan, Leo and Claire. The pictures are the thumbnails of the
 * `cartoon-v1` set of the project (`assets/team-avatars/cartoon-v1/panel`,
 * 96×96), and they are the **only** form in which a picture enters the
 * plugin.
 *
 * Two rules hold here, and they are the reason this module exists at all:
 *
 * - the window may **not** read the disk: it has no built-in of Node and no
 *   way to open a file, and the boundary of the plugin is checked by a
 *   test. A picture that is read at runtime would break that boundary;
 * - the plugin is packed into **one** file (`dist/gui-experimental.cjs`),
 *   and the window may **not** name an outside URL. A picture that is a
 *   separate file of `dist/assets` would not travel with the plugin.
 *
 * Both rules are met by the same thing: the `?inline` query of Vite turns
 * the asset into a **base64 data URL** at build time. The bytes of the
 * picture are then part of the bundle itself, and the window only ever
 * hands a `data:image/png;base64,…` string to the `src` of the picture.
 *
 * The module says nothing about the names of the roles: the name of a role
 * is the business of `panel-view.ts` (`PANEL_ROLE_NAMES`), and this module
 * only maps the identifier of the system (`orchestrator`, `builder`,
 * `guardian`) to the face of that role.
 */

import morganAvatar from "../../../assets/team-avatars/cartoon-v1/panel/morgan.png?inline";
import leoAvatar from "../../../assets/team-avatars/cartoon-v1/panel/leo.png?inline";
import claireAvatar from "../../../assets/team-avatars/cartoon-v1/panel/claire.png?inline";

/**
 * The prefix every data URL of a picture of this module carries.
 *
 * It is the proof that the picture is **inside** the bundle and not a file
 * of the disk or a place on the network.
 */
export const TEAM_AVATAR_DATA_URL_PREFIX = "data:image/png;base64,";

/**
 * The face of every role of the team.
 *
 * The key is the identifier of the system and the value is the data URL of
 * the picture of that role.
 */
export const TEAM_AVATAR_DATA_URLS: Readonly<Record<string, string>> = {
  orchestrator: morganAvatar,
  builder: leoAvatar,
  guardian: claireAvatar,
};

/**
 * The face of a role, or nothing when the role has no face.
 *
 * A role that is not one of the three gets no picture: the card of such a
 * role is drawn without a face and the panel never makes one up.
 */
export function teamAvatarOf(role: string): string | null {
  const avatar = TEAM_AVATAR_DATA_URLS[role];
  return avatar === undefined ? null : avatar;
}
