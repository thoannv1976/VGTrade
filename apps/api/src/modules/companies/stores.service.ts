import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ASSET_MAX_BYTES, type UpdateStoreSchema } from '@vgtrade/validation';
import type { z } from 'zod';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { AuthorizationService } from '../../auth/authorization.service.js';
import { Conflict, Invalid, NotFound } from '../../common/errors.js';
import { serverNow, withId } from '../../common/firestore.js';
import { FirebaseService } from '../../firebase/firebase.service.js';
import { AuditService } from '../audit/audit.service.js';
import { CompanyAccess } from './company-access.js';

/** Detect the real image type from magic bytes – never trust the file name or client MIME (SEC10). */
export function sniffImage(buf: Buffer): { ext: string; contentType: string } | null {
  if (
    buf.length > 8 &&
    buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  ) {
    return { ext: 'png', contentType: 'image/png' };
  }
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff)
    return { ext: 'jpg', contentType: 'image/jpeg' };
  if (
    buf.length > 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { ext: 'webp', contentType: 'image/webp' };
  }
  return null;
}

/** Public company fields shown on a storefront – no plan, members or internal data. */
const PUBLIC_COMPANY_FIELDS = [
  'name',
  'nameVi',
  'slogan',
  'industry',
  'mainProducts',
  'introduction',
  'vision',
  'mission',
  'coreValues',
  'address',
  'website',
  'contactEmail',
  'contactPhone',
  'productionCapacity',
  'targetMarkets',
  'certifications',
  'tradePolicies',
  'logoUrl',
  'coverUrl',
  'verificationStatus',
  'mode',
] as const;

@Injectable()
export class StoresService {
  constructor(
    private readonly firebase: FirebaseService,
    private readonly access: CompanyAccess,
    private readonly authz: AuthorizationService,
    private readonly audit: AuditService,
  ) {}

  private get db() {
    return this.firebase.firestore;
  }

  private async load(
    p: AuthenticatedPrincipal,
    companyId: string,
    permission: 'company.read' | 'store.design',
  ) {
    const company = await this.access.company(companyId);
    const scope = this.access.scope(company, companyId);
    this.authz.assert(p, permission, scope);
    return { company, scope };
  }

  async get(p: AuthenticatedPrincipal, companyId: string) {
    await this.load(p, companyId, 'company.read');
    const snap = await this.db.collection('stores').doc(companyId).get();
    if (!snap.exists) throw NotFound('Store');
    return withId(snap.id, snap.data());
  }

  async update(
    p: AuthenticatedPrincipal,
    companyId: string,
    input: z.output<typeof UpdateStoreSchema>,
  ) {
    const { company, scope } = await this.load(p, companyId, 'store.design');
    await this.access.writableClass(company.classId);
    const ref = this.db.collection('stores').doc(companyId);
    const current = (await ref.get()).data();
    if (!current) throw NotFound('Store');
    const { slug, ...rest } = input;
    if (slug && slug !== current.slug) {
      // reserve the new address first, then release the old one
      try {
        await this.db
          .collection('storeSlugs')
          .doc(slug)
          .create({ storeId: companyId, createdAt: serverNow() });
      } catch {
        throw Conflict(`The address /store/${slug} is already taken`);
      }
      await this.db
        .collection('storeSlugs')
        .doc(current.slug as string)
        .delete();
    }
    await ref.update({
      ...rest,
      ...(slug ? { slug } : {}),
      updatedAt: serverNow(),
      updatedBy: p.uid,
    });
    await this.audit.log({
      actorUid: p.uid,
      action: 'store.updated',
      targetType: 'store',
      targetId: companyId,
      scope,
      details: { fields: Object.keys(input) },
    });
    return this.get(p, companyId);
  }

  async setPublished(p: AuthenticatedPrincipal, companyId: string, publish: boolean) {
    const { company, scope } = await this.load(p, companyId, 'store.design');
    await this.access.writableClass(company.classId);
    if (publish && company.status !== 'ACTIVE') {
      throw Conflict(
        'The lecturer must approve the business plan before the store can be published',
      );
    }
    await this.db
      .collection('stores')
      .doc(companyId)
      .update({
        status: publish ? 'PUBLISHED' : 'DRAFT',
        ...(publish ? { publishedAt: serverNow() } : {}),
        updatedAt: serverNow(),
      });
    await this.audit.log({
      actorUid: p.uid,
      action: publish ? 'store.published' : 'store.unpublished',
      targetType: 'store',
      targetId: companyId,
      scope,
    });
    return this.get(p, companyId);
  }

  async uploadAsset(
    p: AuthenticatedPrincipal,
    companyId: string,
    kind: 'logo' | 'banner' | 'cover',
    contentBase64: string,
  ) {
    const { company, scope } = await this.load(p, companyId, 'store.design');
    await this.access.writableClass(company.classId);
    const buf = Buffer.from(contentBase64, 'base64');
    if (buf.byteLength === 0 || buf.byteLength > ASSET_MAX_BYTES)
      throw Invalid('Image must be between 1 byte and 2 MB');
    const type = sniffImage(buf);
    if (!type) throw Invalid('Only PNG, JPEG or WebP images are allowed');
    const path = `public/companies/${companyId}/${kind}-${randomBytes(6).toString('hex')}.${type.ext}`;
    await this.firebase.bucket.file(path).save(buf, {
      contentType: type.contentType,
      resumable: false,
      metadata: { cacheControl: 'public, max-age=31536000, immutable' },
    });
    const url = this.firebase.publicUrl(path);
    if (kind === 'logo') {
      await this.db
        .collection('companies')
        .doc(companyId)
        .update({ logoUrl: url, updatedAt: serverNow() });
      await this.db
        .collection('stores')
        .doc(companyId)
        .update({ logoUrl: url, updatedAt: serverNow() });
    } else if (kind === 'banner') {
      await this.db
        .collection('stores')
        .doc(companyId)
        .update({ bannerUrl: url, updatedAt: serverNow() });
    } else {
      await this.db
        .collection('companies')
        .doc(companyId)
        .update({ coverUrl: url, updatedAt: serverNow() });
    }
    await this.audit.log({
      actorUid: p.uid,
      action: 'store.asset_uploaded',
      targetType: 'store',
      targetId: companyId,
      scope,
      details: { kind, path },
    });
    return { kind, url };
  }

  /**
   * Storefront for signed-in users (training marketplace is not public on the Internet).
   * Only PUBLISHED stores; a member of the company may preview a draft.
   */
  async publicBySlug(p: AuthenticatedPrincipal, slug: string) {
    const slugDoc = await this.db.collection('storeSlugs').doc(slug).get();
    if (!slugDoc.exists) throw NotFound('Store');
    const storeId = slugDoc.get('storeId') as string;
    const [storeSnap, companySnap] = await Promise.all([
      this.db.collection('stores').doc(storeId).get(),
      this.db.collection('companies').doc(storeId).get(),
    ]);
    if (!storeSnap.exists || !companySnap.exists) throw NotFound('Store');
    const store = storeSnap.data()!;
    const company = companySnap.data()!;
    const preview = store.status !== 'PUBLISHED';
    if (preview && !this.authz.can(p, 'company.read', this.access.scope(company as never, storeId)))
      throw NotFound('Store');
    const publicCompany = Object.fromEntries(
      PUBLIC_COMPANY_FIELDS.map((f) => [f, company[f] ?? null]),
    );
    return {
      preview,
      store: withId(storeSnap.id, {
        slug: store.slug,
        status: store.status,
        template: store.template,
        theme: store.theme,
        tagline: store.tagline,
        sections: store.sections,
        logoUrl: store.logoUrl,
        bannerUrl: store.bannerUrl,
        publishedAt: store.publishedAt ?? null,
      }),
      company: publicCompany,
    };
  }
}
