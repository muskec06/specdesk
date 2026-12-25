// SPDX-License-Identifier: AGPL-3.0-or-later
/** A chosen CSV or Excel file: CSV as text, an Excel file as it is. */
export interface ImportedFile {
  name: string;
  data: string | Blob;
}

const readText = (file: Blob): Promise<string> =>
  typeof file.text === 'function'
    ? file.text()
    : new Promise((done, fail) => {
        const r = new FileReader();
        r.onload = () => done(String(r.result));
        r.onerror = () => fail(r.error);
        r.readAsText(file);
      });

export const readImport = async (file: File): Promise<ImportedFile> => ({
  name: file.name,
  data: /\.xlsx$/i.test(file.name) ? file : await readText(file),
});
