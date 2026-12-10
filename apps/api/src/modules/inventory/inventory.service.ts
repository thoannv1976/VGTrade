import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { InventoryTxInput } from '@vgtrade/validation';
import { FieldValue, type Transaction } from 'firebase-admin/firestore';
import type { AuthenticatedPrincipal } from '../../auth/auth.types.js';
import { AuthorizationService } from '../../auth/authorization.service.js';
import { Conflict, Invalid, NotFound } from '../../common/errors.js';
import { newId, serverNow, withId } from '../../common/firestore.js';
import { FirebaseService } from '../../firebase/firebase.service.js';
import { AuditService } from '../audit/audit.service.js';
import { CompanyAccess, type CompanyDoc } from '../companies/company-access.js';
import { autoStockStatus, type ProductDoc, skuKeyId } from '../products/products.service.js';

export interface InventoryDoc {
  companyId: string;
  tenantId: string;
  classId: string;
  warehouseId: string;
  productId: string;
  sku: string;
  onHand: number;
  reserved: number;
  damaged: number;
}

const EXPIRY_WARNING_DAYS = 30;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9_-]{8,80}$/;

/**
 * Multi-warehouse inventory (spec 20): stock per (warehouse, SKU), lots with expiry (FEFO),
 * holds for orders and an append-only transaction log. Every movement runs in a Firestore
 * transaction guarded by an idempotency key, so stock can never go below what is reserved.
 */
@Injectable()
export class InventoryService {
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
    permission: 'company.read' | 'inventory.manage',
  ) {
    const company = await this.access.company(companyId);
    const scope = this.access.scope(company, companyId);
    this.authz.assert(p, permission, scope);
    return { company, scope };
  }

  // ------------------------------------------------------------------ warehouses
  async warehouses(p: AuthenticatedPrincipal, companyId: string) {
    const { company } = await this.load(p, companyId, 'company.read');
    await this.ensureDefaultWarehouse(companyId, company);
    const snap = await this.db
      .collection('warehouses')
      .where('companyId', '==', companyId)
      .limit(50)
      .get();
    return snap.docs
      .map((d) => withId(d.id, d.data()))
      .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  }

  async createWarehouse(
    p: AuthenticatedPrincipal,
    companyId: string,
    input: { name: string; code: string; address?: string; country: string },
  ) {
    const { company, scope } = await this.load(p, companyId, 'inventory.manage');
    await this.access.writableClass(company.classId);
    const dup = await this.db
      .collection('warehouses')
      .where('companyId', '==', companyId)
      .where('code', '==', input.code)
      .limit(1)
      .get();
    if (!dup.empty) throw Conflict(`Warehouse code ${input.code} already exists`);
    const ref = this.db.collection('warehouses').doc(newId('wh'));
    await ref.set({
      ...input,
      companyId,
      tenantId: company.tenantId,
      classId: company.classId,
      isDefault: false,
      createdAt: serverNow(),
    });
    await this.audit.log({
      actorUid: p.uid,
      action: 'warehouse.created',
      targetType: 'warehouse',
      targetId: ref.id,
      scope,
    });
    return withId(ref.id, (await ref.get()).data());
  }

  private async ensureDefaultWarehouse(companyId: string, company: CompanyDoc) {
    const ref = this.db.collection('warehouses').doc(`${companyId}-main`);
    const snap = await ref.get();
    if (!snap.exists) {
      await ref.set(
        {
          companyId,
          tenantId: company.tenantId,
          classId: company.classId,
          name: 'Main warehouse',
          code: 'MAIN',
          country: 'VN',
          isDefault: true,
          createdAt: serverNow(),
        },
        { merge: true },
      );
    }
    return ref.id;
  }

  // ------------------------------------------------------------------ helpers
  private async resolveSku(companyId: string, sku: string) {
    const key = await this.db.collection('skuKeys').doc(skuKeyId(companyId, sku)).get();
    if (!key.exists) throw NotFound(`SKU ${sku}`);
    return key.get('productId') as string;
  }

  private idemRef(companyId: string, key: string | undefined) {
    if (!key || !IDEMPOTENCY_KEY.test(key))
      throw Invalid(
        'Header Idempotency-Key (8–80 characters: letters, digits, - or _) is required',
      );
    return this.db.collection('idempotencyKeys').doc(`${companyId}:${key}`);
  }

  private hash(body: unknown) {
    return createHash('sha256').update(JSON.stringify(body)).digest('hex');
  }

  /** Read lots of one SKU in FEFO order (earliest expiry first, lots without expiry last). */
  private async lotsFefo(tx: Transaction, companyId: string, warehouseId: string, sku: string) {
    const snap = await tx.get(
      this.db
        .collection('inventoryLots')
        .where('companyId', '==', companyId)
        .where('warehouseId', '==', warehouseId)
        .where('sku', '==', sku)
        .where('qtyRemaining', '>', 0),
    );
    return snap.docs
      .map((d) => ({
        ref: d.ref,
        qty: d.get('qtyRemaining') as number,
        expiry: (d.get('expiryDate') as string | null) ?? '9999-12-31',
        lot: d.get('lotNumber') as string,
      }))
      .sort((a, b) => a.expiry.localeCompare(b.expiry));
  }

  /** Apply the availability delta to the product summary and the automatic OUT_OF_STOCK status. */
  private applyProductDelta(
    tx: Transaction,
    productRef: FirebaseFirestore.DocumentReference,
    product: ProductDoc,
    deltaAvailable: number,
  ) {
    if (deltaAvailable === 0) return;
    const available = product.stockAvailable + deltaAvailable;
    tx.update(productRef, {
      stockAvailable: FieldValue.increment(deltaAvailable),
      status: autoStockStatus(product.status, available, product.preorder),
      updatedAt: serverNow(),
    });
  }

  // ------------------------------------------------------------------ movements
  async move(
    p: AuthenticatedPrincipal,
    companyId: string,
    input: InventoryTxInput,
    idempotencyKey?: string,
  ) {
    const { company, scope } = await this.load(p, companyId, 'inventory.manage');
    await this.access.writableClass(company.classId);
    const idem = this.idemRef(companyId, idempotencyKey);
    const requestHash = this.hash(input);
    const productId = await this.resolveSku(companyId, input.sku);
    if (input.warehouseId === `${companyId}-main`)
      await this.ensureDefaultWarehouse(companyId, company);
    const whSnap = await this.db.collection('warehouses').doc(input.warehouseId).get();
    if (!whSnap.exists || whSnap.get('companyId') !== companyId) throw NotFound('Warehouse');

    const productRef = this.db.collection('products').doc(productId);
    const invRef = this.db.collection('inventory').doc(`${input.warehouseId}:${input.sku}`);
    const txRef = this.db.collection('inventoryTransactions').doc();
    const q = input.quantity;

    const result = await this.db.runTransaction(async (tx) => {
      // ---- reads
      const [idemSnap, prodSnap, invSnap] = await Promise.all([
        tx.get(idem),
        tx.get(productRef),
        tx.get(invRef),
      ]);
      if (idemSnap.exists) {
        if (idemSnap.get('requestHash') !== requestHash)
          throw Conflict('Idempotency-Key was already used for a different request');
        return { replayed: true, transactionId: idemSnap.get('transactionId') as string };
      }
      const product = prodSnap.data() as ProductDoc;
      if (product.status === 'ARCHIVED') throw Conflict('Product is archived');
      const consumes =
        input.type === 'ISSUE' || input.type === 'DAMAGE' || (input.type === 'ADJUSTMENT' && q < 0);
      const lots = consumes ? await this.lotsFefo(tx, companyId, input.warehouseId, input.sku) : [];
      const inv: InventoryDoc = (invSnap.data() as InventoryDoc | undefined) ?? {
        companyId,
        tenantId: company.tenantId,
        classId: company.classId,
        warehouseId: input.warehouseId,
        productId,
        sku: input.sku,
        onHand: 0,
        reserved: 0,
        damaged: 0,
      };

      // ---- rules
      if (
        (input.type === 'RECEIPT' || input.type === 'RETURN') &&
        product.requiresLot &&
        (!input.lotNumber || !input.expiryDate)
      ) {
        throw Invalid('This category requires a lot number and expiry date (traceability, FEFO)');
      }
      const amount = Math.abs(q);
      const available = inv.onHand - inv.reserved;
      if (consumes && amount > available) {
        throw Conflict(
          `Insufficient stock: ${available} available (${inv.reserved} reserved) – cannot remove ${amount}`,
        );
      }

      // ---- writes
      let onHandDelta: number;
      let damagedDelta = 0;
      const consumed: { lot: string; qty: number }[] = [];
      if (consumes) {
        onHandDelta = -amount;
        if (input.type === 'DAMAGE') damagedDelta = amount;
        let left = amount;
        for (const lot of lots) {
          if (left <= 0) break;
          const take = Math.min(lot.qty, left);
          tx.update(lot.ref, { qtyRemaining: lot.qty - take, updatedAt: serverNow() });
          consumed.push({ lot: lot.lot, qty: take });
          left -= take;
        }
      } else {
        onHandDelta = amount;
        const lotRef = this.db.collection('inventoryLots').doc();
        tx.set(lotRef, {
          companyId,
          warehouseId: input.warehouseId,
          sku: input.sku,
          productId,
          lotNumber: input.lotNumber ?? `${input.type}-${new Date().toISOString().slice(0, 10)}`,
          mfgDate: input.mfgDate ?? null,
          expiryDate: input.expiryDate ?? null,
          qtyReceived: amount,
          qtyRemaining: amount,
          receivedAt: serverNow(),
        });
      }
      const next = {
        ...inv,
        onHand: inv.onHand + onHandDelta,
        damaged: inv.damaged + damagedDelta,
      };
      tx.set(invRef, {
        ...next,
        lowStockThreshold: product.lowStockThreshold,
        updatedAt: serverNow(),
      });
      this.applyProductDelta(tx, productRef, product, onHandDelta);
      tx.set(txRef, {
        companyId,
        tenantId: company.tenantId,
        classId: company.classId,
        warehouseId: input.warehouseId,
        productId,
        sku: input.sku,
        type: input.type,
        quantity: input.type === 'ADJUSTMENT' ? q : consumes ? -amount : amount,
        lotNumber: input.lotNumber ?? null,
        consumedLots: consumed,
        reason: input.reason ?? null,
        balanceAfter: next.onHand,
        reservedAfter: next.reserved,
        actorUid: p.uid,
        idempotencyKey,
        at: serverNow(),
        simulated: true,
      });
      tx.set(idem, { requestHash, transactionId: txRef.id, createdAt: serverNow() });
      return { replayed: false, transactionId: txRef.id };
    });
    if (!result.replayed) {
      await this.audit.log({
        actorUid: p.uid,
        action: `inventory.${input.type.toLowerCase()}`,
        targetType: 'inventory',
        targetId: invRef.id,
        scope,
        details: { sku: input.sku, quantity: q },
      });
    }
    const tx = await this.db.collection('inventoryTransactions').doc(result.transactionId).get();
    return { replayed: result.replayed, transaction: withId(tx.id, tx.data()) };
  }

  /**
   * Hold stock for an order/quotation. Picks the first warehouse that can cover the quantity
   * (pre-order products may go below zero). Concurrent holds on the last unit: exactly one wins (T09).
   */
  async reserve(
    p: AuthenticatedPrincipal,
    companyId: string,
    input: { sku: string; quantity: number; reference: string },
    idempotencyKey?: string,
  ) {
    const { company, scope } = await this.load(p, companyId, 'inventory.manage');
    await this.access.writableClass(company.classId);
    const idem = this.idemRef(companyId, idempotencyKey);
    const result = await this.holdCore(companyId, company, input, p.uid, {
      ref: idem,
      hash: this.hash(input),
    });
    if (!result.replayed) {
      await this.audit.log({
        actorUid: p.uid,
        action: 'inventory.reserved',
        targetType: 'reservation',
        targetId: result.reservationId,
        scope,
        details: { ...input },
      });
    }
    const snap = await this.db.collection('inventoryReservations').doc(result.reservationId).get();
    return { replayed: result.replayed, reservation: withId(snap.id, snap.data()) };
  }

  /** System hold used by checkout (authorization is done by the caller). */
  async holdForOrder(
    companyId: string,
    input: { sku: string; quantity: number; reference: string },
    actorUid: string,
  ) {
    const company = await this.access.company(companyId);
    await this.ensureDefaultWarehouse(companyId, company);
    return (await this.holdCore(companyId, company, input, actorUid)).reservationId;
  }

  private async holdCore(
    companyId: string,
    company: CompanyDoc,
    input: { sku: string; quantity: number; reference: string },
    actorUid: string,
    idem?: { ref: FirebaseFirestore.DocumentReference; hash: string },
  ) {
    const productId = await this.resolveSku(companyId, input.sku);
    const productRef = this.db.collection('products').doc(productId);
    const resRef = this.db.collection('inventoryReservations').doc();
    const defaultInvRef = this.db.collection('inventory').doc(`${companyId}-main:${input.sku}`);
    return this.db.runTransaction(async (tx) => {
      const [idemSnap, prodSnap, invSnap] = await Promise.all([
        idem ? tx.get(idem.ref) : Promise.resolve(null),
        tx.get(productRef),
        tx.get(
          this.db
            .collection('inventory')
            .where('companyId', '==', companyId)
            .where('sku', '==', input.sku),
        ),
      ]);
      if (idem && idemSnap?.exists) {
        if (idemSnap.get('requestHash') !== idem.hash)
          throw Conflict('Idempotency-Key was already used for a different request');
        return { replayed: true, reservationId: idemSnap.get('reservationId') as string };
      }
      const product = prodSnap.data() as ProductDoc;
      const rows = invSnap.docs.map((d) => ({ ref: d.ref, ...(d.data() as InventoryDoc) }));
      let target = rows.find((r) => r.onHand - r.reserved >= input.quantity);
      if (!target && product.preorder) {
        target = rows[0] ?? {
          ref: defaultInvRef,
          companyId,
          tenantId: company.tenantId,
          classId: company.classId,
          warehouseId: `${companyId}-main`,
          productId,
          sku: input.sku,
          onHand: 0,
          reserved: 0,
          damaged: 0,
        };
      }
      if (!target) {
        const total = rows.reduce((s, r) => s + r.onHand - r.reserved, 0);
        throw Conflict(`Insufficient stock for ${input.sku}: ${total} available`);
      }
      const { ref, ...row } = target;
      tx.set(ref, { ...row, reserved: target.reserved + input.quantity, updatedAt: serverNow() });
      this.applyProductDelta(tx, productRef, product, -input.quantity);
      tx.set(resRef, {
        companyId,
        tenantId: company.tenantId,
        classId: company.classId,
        productId,
        sku: input.sku,
        warehouseId: target.warehouseId,
        quantity: input.quantity,
        reference: input.reference,
        status: 'ACTIVE',
        createdBy: actorUid,
        createdAt: serverNow(),
      });
      if (idem)
        tx.set(idem.ref, {
          requestHash: idem.hash,
          reservationId: resRef.id,
          createdAt: serverNow(),
        });
      return { replayed: false, reservationId: resRef.id };
    });
  }

  async release(p: AuthenticatedPrincipal, companyId: string, reservationId: string) {
    const { company, scope } = await this.load(p, companyId, 'inventory.manage');
    await this.access.writableClass(company.classId);
    const snap = await this.db.collection('inventoryReservations').doc(reservationId).get();
    if (!snap.exists || snap.get('companyId') !== companyId) throw NotFound('Reservation');
    if (snap.get('status') !== 'ACTIVE') throw Conflict('Reservation is no longer active');
    await this.releaseHold(reservationId, p.uid);
    await this.audit.log({
      actorUid: p.uid,
      action: 'inventory.released',
      targetType: 'reservation',
      targetId: reservationId,
      scope,
    });
    return withId(
      reservationId,
      (await this.db.collection('inventoryReservations').doc(reservationId).get()).data(),
    );
  }

  /** Return held stock to "available" (cancelled / failed orders). No-op when not active. */
  async releaseHold(reservationId: string, actorUid: string): Promise<void> {
    const ref = this.db.collection('inventoryReservations').doc(reservationId);
    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists || snap.get('status') !== 'ACTIVE') return;
      const r = snap.data()!;
      const invRef = this.db.collection('inventory').doc(`${r.warehouseId}:${r.sku}`);
      const productRef = this.db.collection('products').doc(r.productId as string);
      const [invSnap, prodSnap] = await Promise.all([tx.get(invRef), tx.get(productRef)]);
      tx.update(invRef, {
        reserved: Math.max(0, (invSnap.get('reserved') as number) - (r.quantity as number)),
        updatedAt: serverNow(),
      });
      this.applyProductDelta(tx, productRef, prodSnap.data() as ProductDoc, r.quantity as number);
      tx.update(ref, { status: 'RELEASED', releasedAt: serverNow(), releasedBy: actorUid });
    });
  }

  /**
   * Ship held stock: physically issue it (FEFO lots) and mark the hold CONSUMED. Availability was
   * already reduced when the hold was created, so the product summary does not change.
   */
  async consumeHold(
    reservationId: string,
    actorUid: string,
    reference: string,
  ): Promise<{ consumedLots: { lot: string; qty: number }[] }> {
    const ref = this.db.collection('inventoryReservations').doc(reservationId);
    const pre = await ref.get();
    if (!pre.exists) throw NotFound('Reservation');
    const r0 = pre.data()!;
    const txRef = this.db.collection('inventoryTransactions').doc();
    return this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (snap.get('status') !== 'ACTIVE') throw Conflict('Stock hold is no longer active');
      const invRef = this.db.collection('inventory').doc(`${r0.warehouseId}:${r0.sku}`);
      const [invSnap, lots] = await Promise.all([
        tx.get(invRef),
        this.lotsFefo(tx, r0.companyId as string, r0.warehouseId as string, r0.sku as string),
      ]);
      const inv = invSnap.data() as InventoryDoc;
      const q = r0.quantity as number;
      if (inv.onHand < q)
        throw Conflict(
          `Only ${inv.onHand} of ${r0.sku} physically in stock – receive goods before shipping (pre-order)`,
        );
      let left = q;
      const consumed: { lot: string; qty: number }[] = [];
      for (const lot of lots) {
        if (left <= 0) break;
        const take = Math.min(lot.qty, left);
        tx.update(lot.ref, { qtyRemaining: lot.qty - take, updatedAt: serverNow() });
        consumed.push({ lot: lot.lot, qty: take });
        left -= take;
      }
      tx.update(invRef, {
        onHand: inv.onHand - q,
        reserved: Math.max(0, inv.reserved - q),
        updatedAt: serverNow(),
      });
      tx.update(ref, { status: 'CONSUMED', consumedAt: serverNow() });
      tx.set(txRef, {
        companyId: inv.companyId,
        tenantId: inv.tenantId,
        classId: inv.classId,
        warehouseId: inv.warehouseId,
        productId: inv.productId,
        sku: inv.sku,
        type: 'ISSUE',
        quantity: -q,
        lotNumber: null,
        consumedLots: consumed,
        reason: `Shipment ${reference}`,
        balanceAfter: inv.onHand - q,
        reservedAfter: Math.max(0, inv.reserved - q),
        actorUid,
        idempotencyKey: `hold-${reservationId}`,
        at: serverNow(),
        simulated: true,
      });
      return { consumedLots: consumed };
    });
  }

  // ------------------------------------------------------------------ read
  async overview(p: AuthenticatedPrincipal, companyId: string) {
    const { company } = await this.load(p, companyId, 'company.read');
    await this.ensureDefaultWarehouse(companyId, company);
    const [inv, lots, products, reservations] = await Promise.all([
      this.db.collection('inventory').where('companyId', '==', companyId).limit(2000).get(),
      this.db
        .collection('inventoryLots')
        .where('companyId', '==', companyId)
        .where('qtyRemaining', '>', 0)
        .limit(2000)
        .get(),
      this.db
        .collection('products')
        .where('companyId', '==', companyId)
        .select('name', 'lowStockThreshold', 'status')
        .limit(2000)
        .get(),
      this.db
        .collection('inventoryReservations')
        .where('companyId', '==', companyId)
        .where('status', '==', 'ACTIVE')
        .limit(500)
        .get(),
    ]);
    const productInfo = new Map(products.docs.map((d) => [d.id, d.data()]));
    const today = new Date().toISOString().slice(0, 10);
    const soon = new Date(Date.now() + EXPIRY_WARNING_DAYS * 86_400_000).toISOString().slice(0, 10);
    const lotRows = lots.docs.map((d) => withId(d.id, d.data()));
    const rows = inv.docs.map((d) => {
      const x = d.data() as InventoryDoc & { lowStockThreshold?: number };
      const info = productInfo.get(x.productId);
      const threshold =
        (info?.lowStockThreshold as number | undefined) ?? x.lowStockThreshold ?? 10;
      const available = x.onHand - x.reserved;
      return {
        id: d.id,
        ...x,
        productName: (info?.name as { en: string } | undefined)?.en ?? x.sku,
        available,
        lowStock: available <= threshold,
        lots: lotRows
          .filter((l) => l.warehouseId === x.warehouseId && l.sku === x.sku)
          .sort((a, b) => String(a.expiryDate ?? '9').localeCompare(String(b.expiryDate ?? '9'))),
      };
    });
    const alerts = [
      ...rows
        .filter((r) => r.lowStock)
        .map((r) => ({
          type: 'LOW_STOCK',
          sku: r.sku,
          warehouseId: r.warehouseId,
          available: r.available,
        })),
      ...lotRows
        .filter((l) => l.expiryDate && String(l.expiryDate) <= soon)
        .map((l) => ({
          type: String(l.expiryDate) < today ? 'EXPIRED' : 'EXPIRING',
          sku: l.sku,
          warehouseId: l.warehouseId,
          lotNumber: l.lotNumber,
          expiryDate: l.expiryDate,
          qty: l.qtyRemaining,
        })),
    ];
    return { rows, alerts, reservations: reservations.docs.map((d) => withId(d.id, d.data())) };
  }

  async transactions(p: AuthenticatedPrincipal, companyId: string, sku?: string) {
    await this.load(p, companyId, 'company.read');
    let q = this.db.collection('inventoryTransactions').where('companyId', '==', companyId);
    if (sku) q = q.where('sku', '==', sku.toUpperCase());
    const snap = await q.orderBy('at', 'desc').limit(200).get();
    return snap.docs.map((d) => withId(d.id, d.data()));
  }
}
