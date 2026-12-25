// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The organisation's own details (faz-25/04, D-263): name, address, tax number, contact and logo
 * of a tenant, written by its admins in the app. One app serves several organisations, so they are
 * data and not spec; once filled in they stand in for the `company` of app.yaml as a whole.
 */
import { createHash } from 'node:crypto';
import { writeAudit, type Changes } from '../data/audit.js';
import { sql } from '../db/sql.js';
import type { Db } from '../db/types.js';
import type { Actor } from './people.js';
import { PlatformError } from './service.js';

/** The texts and their greatest length. */
export const ORGANISATION_TEXTS = {
  name: 200,
  address: 500,
  tax_no: 100,
  phone: 50,
  email: 200,
  website: 200,
} as const;
export type OrganisationText = keyof typeof ORGANISATION_TEXTS;

export type Organisation = {
  name: string;
  /** Whether an admin filled the details in; before that only the name is known. */
  filled: boolean;
  /** Changes with the picture: part of its address. */
  logo: string | null;
} & Record<Exclude<OrganisationText, 'name'>, string | null>;

export interface OrganisationLogo {
  type: 'image/png' | 'image/jpeg';
  data: Buffer;
  tag: string;
}

/** `object` of the audit rows about the organisation; never the name of an object. */
export const ORGANISATION_AUDIT = '_organisation';
export const LOGO_BYTES = 512 * 1024;
/** Pixels: a small file can hold a picture that needs gigabytes to draw. */
const LOGO_PIXELS = 4_000_000;

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Kind and size of a picture by its bytes, not by what the sender calls it. */
export function pictureOf(
  data: Buffer,
): { type: OrganisationLogo['type']; width: number; height: number } | undefined {
  if (data.length > 33 && data.subarray(0, 8).equals(PNG))
    return data.toString('latin1', 12, 16) === 'IHDR' && data.includes('IEND')
      ? { type: 'image/png', width: data.readUInt32BE(16), height: data.readUInt32BE(20) }
      : undefined;
  if (data.length < 4 || data[0] !== 0xff || data[1] !== 0xd8) return undefined;
  // JPEG: segments up to the frame header, which holds the size.
  let at = 2;
  while (at + 9 < data.length && data[at] === 0xff) {
    const marker = data[at + 1]!;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
      return {
        type: 'image/jpeg',
        height: data.readUInt16BE(at + 5),
        width: data.readUInt16BE(at + 7),
      };
    const length = data.readUInt16BE(at + 2);
    if (length < 2) return undefined;
    at += 2 + length;
  }
  return undefined;
}

type Row = Record<OrganisationText, string | null> & {
  name: string;
  filled: boolean;
  logo_tag: string | null;
};

export function createOrganisations(db: Db) {
  const read = async (q: Db, tenantId: string): Promise<Organisation> => {
    const [r] = await q.query<Row>(sql`SELECT t.name, o.tenant_id IS NOT NULL AS filled,
        o.address, o.tax_no, o.phone, o.email, o.website, o.logo_tag
      FROM sd_core.tenants t LEFT JOIN sd_core.organisations o ON o.tenant_id = t.id
      WHERE t.id = ${tenantId}`);
    // Data without its tenant (tests, a restore of one schema) still prints.
    const none = { address: null, tax_no: null, phone: null, email: null, website: null };
    const { logo_tag, ...rest } = r ?? { name: '', filled: false, ...none, logo_tag: null };
    return { ...rest, logo: logo_tag };
  };
  /** One change at a time, with what it changed in the audit log. */
  const change = (
    who: Actor,
    run: (tx: Db, before: Organisation) => Promise<void>,
  ): Promise<Organisation> =>
    db.transaction(async (tx) => {
      await tx.query(sql`SELECT 1 FROM sd_core.tenants WHERE id = ${who.tenantId} FOR UPDATE`);
      const before = await read(tx, who.tenantId);
      await tx.query(sql`INSERT INTO sd_core.organisations (tenant_id) VALUES (${who.tenantId})
        ON CONFLICT DO NOTHING`);
      await run(tx, before);
      const after = await read(tx, who.tenantId);
      const changes: Changes = {};
      for (const k of [...Object.keys(ORGANISATION_TEXTS), 'logo'] as (OrganisationText | 'logo')[])
        if (before[k] !== after[k]) changes[k] = [before[k], after[k]];
      if (Object.keys(changes).length)
        await writeAudit(tx, {
          tenantId: who.tenantId,
          userId: who.userId,
          app: '',
          object: ORGANISATION_AUDIT,
          recordId: who.tenantId,
          action: 'update',
          changes,
        });
      return after;
    });
  const wrong = (key: string, message: string) => new PlatformError(key, 'PL041', message);

  return {
    get: (tenantId: string): Promise<Organisation> => read(db, tenantId),

    /** Changes the texts given; an empty one is taken out. */
    save(who: Actor, texts: Partial<Record<OrganisationText, string | null>>) {
      const next = new Map<OrganisationText, string | null>();
      for (const [key, max] of Object.entries(ORGANISATION_TEXTS) as [OrganisationText, number][]) {
        if (texts[key] === undefined) continue;
        const v = (texts[key] ?? '').replace(/\r\n?/g, '\n').trim();
        if (v.length > max) throw wrong(key, `${max} characters at most`);
        // eslint-disable-next-line no-control-regex -- control characters are what it refuses
        if (/[\u0000-\u0009\u000b-\u001f]/.test(v) || (key !== 'address' && v.includes('\n')))
          throw wrong(key, 'one line of plain text');
        if (key === 'name' && !v) throw wrong(key, 'the organisation needs a name');
        if (key === 'email' && v && !/^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(v))
          throw wrong(key, 'not an email address');
        if (key === 'website' && v && !/^(https?:\/\/)?[\w.-]+\.[\p{L}\d-]{2,}(\/\S*)?$/iu.test(v))
          throw wrong(key, 'not a web address');
        next.set(key, v || null);
      }
      return change(who, async (tx, before) => {
        const of = (k: OrganisationText) => (next.has(k) ? next.get(k)! : before[k]);
        await tx.query(sql`UPDATE sd_core.tenants SET name = ${of('name')}
          WHERE id = ${who.tenantId}`);
        await tx.query(sql`UPDATE sd_core.organisations SET address = ${of('address')},
            tax_no = ${of('tax_no')}, phone = ${of('phone')}, email = ${of('email')},
            website = ${of('website')}, updated_at = clock_timestamp()
          WHERE tenant_id = ${who.tenantId}`);
      });
    },

    /** Sets the logo, or takes it out. */
    setLogo(who: Actor, data: Buffer | null) {
      const picture = data && pictureOf(data);
      if (data) {
        if (data.length > LOGO_BYTES) throw wrong('logo', `${LOGO_BYTES / 1024} KB at most`);
        if (!picture) throw wrong('logo', 'send a PNG or JPEG picture');
        if (!picture.width || !picture.height || picture.width * picture.height > LOGO_PIXELS)
          throw wrong('logo', `${picture.width} × ${picture.height} pixels are too many`);
      }
      const tag = data ? createHash('sha256').update(data).digest('hex').slice(0, 16) : null;
      return change(who, async (tx) => {
        await tx.query(sql`UPDATE sd_core.organisations SET logo = ${data},
            logo_type = ${picture ? picture.type : null}, logo_tag = ${tag},
            updated_at = clock_timestamp()
          WHERE tenant_id = ${who.tenantId}`);
      });
    },

    async logo(tenantId: string): Promise<OrganisationLogo | undefined> {
      const [r] = await db.query<{ type: OrganisationLogo['type']; data: Uint8Array; tag: string }>(
        sql`SELECT logo AS data, logo_type AS type, logo_tag AS tag FROM sd_core.organisations
          WHERE tenant_id = ${tenantId} AND logo IS NOT NULL`,
      );
      return r && { ...r, data: Buffer.from(r.data) };
    },
  };
}
export type Organisations = ReturnType<typeof createOrganisations>;
