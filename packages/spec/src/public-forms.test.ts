// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import { modelFor } from './field-access.js';
import { textEntries } from './i18n.js';
import { loadSpec } from './load.js';

const OBJECTS = [
  {
    path: 'objects/firm.yaml',
    text: `object: firm
fields:
  name: { type: text, unique: true }
permissions:
  staff: all
  leaky: [read]
`,
  },
  {
    path: 'objects/ticket.yaml',
    text: `object: ticket
fields:
  subject: { type: text, required: true }
  body: longtext
  email: { type: text, format: email }
  firm: { type: link, to: firm }
  code: { type: text, unique: true }
  total: { type: int, computed: '1 + 1' }
  secret: { type: text, read: [staff] }
  seen: { type: bool, readonly: true }
  channel: { type: select, options: [web, phone] }
  file: attachment
  rows: { type: table, fields: { a: text } }
  status: { type: select, options: [new, done], default: new, readonly: true }
permissions:
  staff: all
  site: [create]
  leaky: [create]
workflow:
  field: status
  transitions:
    finish: { from: new, to: done, roles: [staff] }
`,
  },
];
const load = (forms: string) =>
  loadSpec([
    { path: 'app.yaml', text: `app: x\nroles: [staff, site, leaky]\nforms:\n${forms}` },
    ...OBJECTS,
  ]);
const codes = (forms: string) =>
  load(forms).diagnostics.map((d) => `${d.line} ${d.code} ${d.message}`);

describe('public forms', () => {
  it('may call a field by another name', () => {
    const f = (labels: string) =>
      `  ask: { object: ticket, role: site, fields: [subject, email], labels: ${labels} }\n`;
    const r = load(f('{ email: { en: Your email, tr: E-postanız } }'));
    expect(r.model!.app.forms![0]!.labels).toEqual({
      email: { en: 'Your email', tr: 'E-postanız' },
    });
    expect(codes(f('{ body: Text }'))).toEqual(["4 FM001 'body' is not in fields"]);
    expect(textEntries({ forms: { ask: { labels: { title: 'T' } } } })).toMatchObject([
      { path: ['forms', 'ask', 'labels', 'title'], text: { en: 'T' } },
    ]);
  });

  it('become part of the model', () => {
    const r = load(
      '  ask:\n    object: ticket\n    role: site\n    thanks: Bye\n    fields: [subject, email, file]\n    required: [email]\n    set: { channel: web }\n',
    );
    expect(r.diagnostics).toEqual([]);
    expect(r.model!.app.forms).toEqual([
      {
        name: 'ask',
        object: 'ticket',
        role: 'site',
        label: { en: 'Ask' },
        thanks: { en: 'Bye' },
        fields: ['subject', 'email', 'file'],
        required: ['email'],
        set: { channel: 'web' },
      },
    ]);
  });

  it('name an object, a role and fields of the app', () => {
    expect(
      codes(
        '  a: { object: tickt, role: site, fields: [x] }\n  b: { object: ticket, role: sit, fields: [subjct, subject], required: [body] }\n',
      ),
    ).toEqual([
      "4 FM001 unknown object 'tickt'",
      "5 FM001 unknown role 'sit'",
      "5 FM001 unknown field 'subjct' of ticket",
      "5 FM001 'body' is not in fields",
    ]);
  });

  it('ask nothing that shows other records or that nobody may type', () => {
    const f = ['firm', 'code', 'total', 'secret', 'seen', 'rows', 'status'];
    const out = codes(`  a: { object: ticket, role: site, fields: [subject, ${f.join(', ')}] }\n`);
    expect(out.map((l) => /FM002 '(\w+)'/.exec(l)?.[1])).toEqual(f);
    expect(
      codes(
        '  a:\n    object: ticket\n    role: site\n    fields: [subject, subject, body]\n    set: { body: x, channel: fax, file: y, firm: z }\n',
      ),
    ).toEqual([
      "7 FM002 'subject' is listed twice",
      "8 FM002 'body' is asked and set",
      "8 FM002 'fax' is no value for select field 'channel'",
      "8 FM002 'file' cannot be set: files are uploaded",
      "8 FM002 'firm' cannot be set: a link would show other records",
    ]);
  });

  it('offer linked records by a condition and show only what everybody may see', () => {
    const f = (offer: string, fields = 'subject, firm') =>
      `  a:\n    object: ticket\n    role: site\n    fields: [${fields}]\n    offer: ${offer}\n`;
    const ok = load(f('{ firm: { where: name=Acme, show: [name] } }'));
    expect(ok.diagnostics).toEqual([]);
    expect(ok.model!.app.forms![0]!.offer).toEqual({
      firm: { where: 'name=Acme', show: ['name'] },
    });
    // Who may not read the shown or tested fields of the linked object does not see the form.
    expect(modelFor(ok.model!, ['staff']).app.forms).toHaveLength(1);
    const no = [
      [
        '{ firm: { show: [nam, name, name] } }',
        "FM001 unknown field 'nam' of firm",
        "FM002 'name' is listed twice",
      ],
      ['{ firm: { where: nam=x, show: [name] } }', "SD047 unknown field 'nam'"],
      [
        '{ firm: { where: created_by=$user, show: [name] } }',
        'FM002 a visitor is nobody: $user has no value',
      ],
      [
        '{ subject: { show: [name] }, firm: { show: [name] } }',
        "FM002 'subject' is no link: there is nothing to offer",
      ],
    ];
    for (const [offer, ...want] of no) {
      const got = codes(f(offer!));
      expect(got).toHaveLength(want.length);
      want.forEach((w, i) => expect(got[i]).toContain(w));
    }
    expect(codes(f('{ firm: { show: [name] } }', 'subject'))).toEqual([
      "8 FM001 'firm' is not in fields",
    ]);
    expect(
      load('  a: { object: ticket, role: site, fields: [subject, firm] }\n').diagnostics[0]!.hint,
    ).toBe(
      'say which ones everybody may see: offer: { firm: { where: <field>=<value>, show: [<fields of firm>] } }',
    );
  });

  it('show no personal, limited, hidden or linked values of an offer', () => {
    const r = loadSpec([
      {
        path: 'app.yaml',
        text: 'app: x\nroles: [staff, site]\nforms:\n  a: { object: b, role: site, fields: [s, u], offer: { s: { show: [t, who, note, cost, off, boss] }, u: { show: [t] } } }\n',
      },
      {
        path: 'objects/s.yaml',
        text: 'object: s\nfields:\n  t: text\n  who: { type: text, personal: true }\n  note: longtext\n  cost: { type: int, read: [staff] }\n  off: { type: int, hidden: true }\n  boss: { type: link, to: s }\npermissions: { staff: all }\n',
      },
      {
        path: 'objects/b.yaml',
        text: "object: b\nfields:\n  t: text\n  s: { type: link, to: s, filter: 't={t}' }\n  u: { type: link, to: user }\npermissions: { staff: all, site: [create] }\n",
      },
    ]);
    expect(r.diagnostics.map((d) => `${d.code} ${d.message}`)).toEqual([
      "FM002 'u' cannot be on a form: a link would show other records",
      "FM002 the filter of 's' needs 't' of the record: a list for everybody cannot know it",
      "FM002 'who' of s cannot be shown to everybody: it is personal data",
      "FM002 'note' of s cannot be shown to everybody: it is too long for a choice",
      "FM002 'cost' of s cannot be shown to everybody: only some roles may read it",
      "FM002 'off' of s cannot be shown to everybody: it is hidden",
      "FM002 'boss' of s cannot be shown to everybody: it names another record",
    ]);
  });

  it('warn when an unmarked copy of personal data is on offer', () => {
    const r = loadSpec([
      {
        path: 'app.yaml',
        text: 'app: x\nroles: [staff, site]\nforms:\n  a:\n    object: b\n    role: site\n    fields: [s]\n    offer: { s: { show: [t, tel] } }\n',
      },
      {
        path: 'objects/s.yaml',
        text: 'object: s\nfields:\n  t: text\n  boss: { type: link, to: p }\n  tel: { type: text, fetch: boss.phone }\npermissions: { staff: all }\n',
      },
      {
        path: 'objects/p.yaml',
        text: 'object: p\nfields:\n  phone: { type: text, personal: true }\npermissions: { staff: all }\n',
      },
      {
        path: 'objects/b.yaml',
        text: 'object: b\nfields:\n  s: { type: link, to: s }\npermissions: { staff: all, site: [create] }\n',
      },
    ]);
    expect(r.diagnostics).toEqual([]);
    expect(r.warnings?.map((d) => `${d.file}:${d.line} ${d.code} ${d.message}`)).toEqual([
      "app.yaml:8 SD052 'tel' of s is a copy of personal data and everybody sees it here",
      "objects/s.yaml:5 SD052 'tel' copies personal data ('boss.phone')",
    ]);
  });

  it('can make a valid record as a role that can do nothing else', () => {
    expect(codes('  a: { object: ticket, role: site, fields: [body] }\n')).toEqual([
      '4 FM003 ticket needs subject, which the form does not give',
    ]);
    expect(codes('  a: { object: ticket, role: staff, fields: [subject] }\n').join()).toMatch(
      /FM004 role staff may also read, update, delete firm|FM004 role staff may also read/,
    );
    expect(codes('  a: { object: ticket, role: leaky, fields: [subject] }\n')).toEqual([
      '4 FM004 role leaky may also read firm',
    ]);
    expect(codes('  a: { object: firm, role: site, fields: [name] }\n').join()).toContain(
      'FM004 role site may not create firm',
    );
    const hints = (forms: string) => load(forms).diagnostics.map((d) => d.hint);
    expect(hints('  a: { object: ticket, role: leaky, fields: [subject] }\n')).toEqual([
      'give the form a role of its own: website in roles of app.yaml, permissions website: [create] in objects/ticket.yaml',
    ]);
  });

  it('refuse a record name that tells who wrote before, and values that never fit', () => {
    const app = (naming: string, set: string, rule = '[create]') =>
      loadSpec([
        {
          path: 'app.yaml',
          text: `app: x\nroles: [site]\nforms:\n  a: { object: t, role: site, fields: [email], set: {${set}} }\n`,
        },
        {
          path: 'objects/t.yaml',
          text: `object: t
naming: '${naming}'
fields:
  email: text
  code: text
  n: { type: int, max: 5 }
  day: date
  mail: { type: text, format: email }
permissions:
  site: ${rule}
`,
        },
      ]).diagnostics.map((d) => `${d.code} ${d.message}`);
    expect(app('T-{####}', 'n: 5, day: 2026-01-31, mail: a@b.example')).toEqual([]);
    expect(app('C-{email}', '').join()).toMatch(
      /^FM002 t is named 'C-\{email\}' without a counter/,
    );
    expect(app('{code}-{##}', '')).toEqual(['FM003 t needs code, which the form does not give']);
    expect(app('T-{##}', 'n: 6, day: soon, mail: me')).toHaveLength(3);
    expect(app('T-{##}', 'n: 1.5')).toHaveLength(1);
    expect(app('T-{##}', '', '{ ops: [create], where: code=x }')).toEqual([
      'FM004 role site has a row rule on t',
    ]);
  });

  it('are not shown to people who may not see one of their fields', () => {
    const model = load(
      '  ask:\n    object: ticket\n    role: site\n    fields: [subject]\n    set: { body: x }\n',
    ).model!;
    const body = model.objects
      .find((o) => o.name === 'ticket')!
      .fields.find((f) => f.name === 'body')!;
    body.read = ['staff', 'site'];
    expect(modelFor(model, ['leaky']).app.forms).toEqual([]);
    expect(modelFor(model, ['staff']).app.forms).toHaveLength(1);
  });
});
