// SPDX-License-Identifier: AGPL-3.0-or-later
/** Hands the browser a file to keep. */
export function save(file: Blob, name: string): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}
