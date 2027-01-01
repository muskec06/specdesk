// SPDX-License-Identifier: AGPL-3.0-or-later
import { expect, it } from 'vitest';
import { loadSpec } from './load.js';

const load = (line: string, view = '') => {
  const r = loadSpec(
    Object.entries({
      'app.yaml': 'app: site\n',
      'objects/project.yaml':
        'object: project\nfields: { name: text }\npermissions: { boss: all }\n',
      'objects/position.yaml':
        'object: position\nfields: { project: { type: link, to: project } }\npermissions: { boss: all }\n',
      'objects/request.yaml':
        'object: request\nfields: { project: { type: link, to: project } }\npermissions: { boss: all }\n',
      'objects/line.yaml': `object: line\nfields:\n${line}\npermissions: { boss: all }\n`,
      ...(view ? { 'views/request.yaml': view } : {}),
    }).map(([path, text]) => ({ path, text })),
  );
  return [...r.diagnostics, ...(r.warnings ?? [])].map(
    (d) => `${d.file}:${d.line} ${d.code} ${d.message}`,
  );
};
const request = '  request: { type: link, to: request, belongs: true }';
const form = (related: string) =>
  `object: request\nviews: { form: { type: form, related: [${related}] } }\n`;
const shown = form('{ object: line, link_field: request }');

it('a filter may go by a value copied over another link (SD044)', () => {
  const position = '  position: { type: link, to: position, filter: "project={project}" }';
  const project = (rest: string) => `  project: { type: link, to: project, ${rest} }`;
  expect(load([request, project('fetch: request.project'), position].join('\n'), shown)).toEqual(
    [],
  );
  expect(
    load([request, project('fetch: request.project, live: true'), position].join('\n'), shown),
  ).toEqual([]);
  expect(load([request, project('fetch: position.project'), position].join('\n'), shown)).toEqual([
    "objects/line.yaml:5 SD044 'project' comes from the link itself",
  ]);
});

it('says when no form shows the parts of a record (VW025)', () => {
  const said = ["objects/line.yaml:3 VW025 no form of 'request' shows its line records"];
  expect(load(request)).toEqual(said);
  expect(load(request, form(''))).toEqual(said);
  expect(load(request, shown)).toEqual([]);
});
