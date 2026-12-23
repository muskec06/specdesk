// SPDX-License-Identifier: AGPL-3.0-or-later
/** `purchase_manager` → `Purchase manager`. */
export const roleLabel = (role: string): string => {
  const s = role.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
};
