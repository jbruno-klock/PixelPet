import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { BOOTSTRAPPED_ADMIN_EMAIL, DEFAULT_STORE_CONFIG } from './defaults';
import { normalizeCouponCode, roundCurrency } from './pricing';
import type {
  AdminUserRecord,
  Coupon,
  CustomActionDef,
  Order,
  OrderStatus,
  PetPalette,
  SpeciesProfile,
  StoreConfig,
} from '../types';

export async function checkIsAdmin(uid: string, email: string | null, emailVerified: boolean): Promise<boolean> {
  if (!emailVerified) return false;
  if (email && email.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase()) {
    return true;
  }
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    return snap.exists() && snap.data()?.role === 'admin';
  } catch {
    return false;
  }
}

export async function fetchStoreConfig(): Promise<StoreConfig> {
  const path = 'storeConfig/main';
  try {
    const snap = await getDoc(doc(db, 'storeConfig', 'main'));
    if (!snap.exists()) {
      return DEFAULT_STORE_CONFIG;
    }
    const data = snap.data() as Partial<StoreConfig>;
    return {
      ...DEFAULT_STORE_CONFIG,
      ...data,
      pricing: {
        ...DEFAULT_STORE_CONFIG.pricing,
        ...(data.pricing || {}),
      },
      animalTypes: Array.isArray(data.animalTypes) && data.animalTypes.length ? data.animalTypes : DEFAULT_STORE_CONFIG.animalTypes,
      accessories: Array.isArray(data.accessories) && data.accessories.length ? data.accessories : DEFAULT_STORE_CONFIG.accessories,
      personalities: Array.isArray(data.personalities) && data.personalities.length ? data.personalities : DEFAULT_STORE_CONFIG.personalities,
      toys: Array.isArray(data.toys) && data.toys.length ? data.toys : DEFAULT_STORE_CONFIG.toys,
    };
  } catch (error) {
    console.warn('Fallback to default storeConfig:', error);
    return DEFAULT_STORE_CONFIG;
  }
}

export async function saveStoreConfig(config: StoreConfig): Promise<void> {
  const path = 'storeConfig/main';
  try {
    const sanitized = {
      brandName: config.brandName.trim().slice(0, 80) || 'PixelPet Studio',
      heroTitle: config.heroTitle.trim().slice(0, 220),
      heroSubtitle: config.heroSubtitle.trim().slice(0, 500),
      heroCtaText: config.heroCtaText.trim().slice(0, 60),
      announcementEnabled: Boolean(config.announcementEnabled),
      announcementText: (config.announcementText || '').trim().slice(0, 180),
      supportEmail: (config.supportEmail || '').trim().slice(0, 120),
      supportWhatsapp: (config.supportWhatsapp || '').trim().slice(0, 40),
      footerNote: (config.footerNote || '').trim().slice(0, 240),
      pricing: {
        individualPrice: roundCurrency(Math.max(0, Math.min(100000, Number(config.pricing.individualPrice) || 0))),
        duoPrice: roundCurrency(Math.max(0, Math.min(100000, Number(config.pricing.duoPrice) || 0))),
        pixDiscountPercent: Math.max(0, Math.min(90, Number(config.pricing.pixDiscountPercent) || 0)),
        currency: 'BRL',
      },
      animalTypes: config.animalTypes.slice(0, 20),
      accessories: config.accessories.slice(0, 20),
      personalities: config.personalities.slice(0, 12),
      toys: config.toys.slice(0, 15).map((t) => ({
        ...t,
        price: roundCurrency(Math.max(0, Math.min(100000, Number(t.price) || 0))),
      })),
      updatedBy: auth.currentUser?.email || auth.currentUser?.uid || 'admin',
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'storeConfig', 'main'), sanitized);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchCouponByCode(rawCode: string): Promise<Coupon | null> {
  const code = normalizeCouponCode(rawCode);
  if (code.length < 2) return null;
  const path = `coupons/${code}`;
  try {
    const snap = await getDoc(doc(db, 'coupons', code));
    if (!snap.exists()) return null;
    return snap.data() as Coupon;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function listAllCoupons(): Promise<Coupon[]> {
  const path = 'coupons';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as Coupon);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createCoupon(input: Omit<Coupon, 'usedCount' | 'totalDiscountGiven' | 'createdAt' | 'updatedAt'>): Promise<Coupon> {
  const code = normalizeCouponCode(input.code);
  const path = `coupons/${code}`;
  try {
    const payload = {
      code,
      description: (input.description || '').trim().slice(0, 200),
      discountType: input.discountType,
      discountValue: roundCurrency(
        input.discountType === 'percentage'
          ? Math.min(100, Math.max(0.1, Number(input.discountValue) || 1))
          : Math.min(100000, Math.max(0.1, Number(input.discountValue) || 1))
      ),
      minOrderAmount: roundCurrency(Math.max(0, Math.min(100000, Number(input.minOrderAmount) || 0))),
      maxUses: Math.max(0, Math.min(1000000, Math.floor(Number(input.maxUses) || 0))),
      usedCount: 0,
      totalDiscountGiven: 0,
      active: Boolean(input.active),
      expiresAt: (input.expiresAt || '').trim().slice(0, 40),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    await setDoc(doc(db, 'coupons', code), payload);
    return { ...payload };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCoupon(code: string, updates: Partial<Coupon>): Promise<void> {
  const normalized = normalizeCouponCode(code);
  const path = `coupons/${normalized}`;
  try {
    const docRef = doc(db, 'coupons', normalized);
    const snap = await getDoc(docRef);
    if (!snap.exists()) return;
    const current = snap.data() as Coupon;
    const nextPayload = {
      code: current.code,
      description: (updates.description ?? current.description ?? '').trim().slice(0, 200),
      discountType: updates.discountType ?? current.discountType,
      discountValue: roundCurrency(
        (updates.discountType ?? current.discountType) === 'percentage'
          ? Math.min(100, Math.max(0.1, Number(updates.discountValue ?? current.discountValue) || 1))
          : Math.min(100000, Math.max(0.1, Number(updates.discountValue ?? current.discountValue) || 1))
      ),
      minOrderAmount: roundCurrency(Math.max(0, Number(updates.minOrderAmount ?? current.minOrderAmount) || 0)),
      maxUses: Math.max(0, Math.floor(Number(updates.maxUses ?? current.maxUses) || 0)),
      usedCount: current.usedCount,
      totalDiscountGiven: current.totalDiscountGiven,
      active: updates.active ?? current.active,
      expiresAt: (updates.expiresAt ?? current.expiresAt ?? '').trim().slice(0, 40),
      createdAt: current.createdAt,
      updatedAt: serverTimestamp(),
    };
    await updateDoc(docRef, nextPayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function removeCoupon(code: string): Promise<void> {
  const normalized = normalizeCouponCode(code);
  const path = `coupons/${normalized}`;
  try {
    await deleteDoc(doc(db, 'coupons', normalized));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function createCloudOrder(
  order: Omit<Order, 'createdAt' | 'updatedAt'>,
  appliedCoupon?: Coupon | null
): Promise<Order> {
  const path = `orders/${order.id}`;
  try {
    const batch = writeBatch(db);
    const orderRef = doc(db, 'orders', order.id);

    const payload: Record<string, unknown> = {
      orderNumber: order.orderNumber,
      userId: order.userId,
      customerName: order.customerName.trim().slice(0, 120),
      customerEmail: order.customerEmail.trim().slice(0, 160),
      packageType: order.packageType,
      pets: order.pets.slice(0, 2),
      toys: order.toys.slice(0, 10),
      paymentMethod: order.paymentMethod,
      paymentStatus: order.paymentStatus,
      status: order.status,
      pipelineStep: order.pipelineStep,
      subtotal: roundCurrency(order.subtotal),
      discountAmount: roundCurrency(order.discountAmount),
      pixDiscountAmount: roundCurrency(order.pixDiscountAmount),
      totalAmount: roundCurrency(order.totalAmount),
      reprocessCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (order.couponCode) {
      payload.couponCode = normalizeCouponCode(order.couponCode);
    }
    batch.set(orderRef, payload);

    if (appliedCoupon && order.discountAmount > 0) {
      const couponRef = doc(db, 'coupons', appliedCoupon.code);
      const couponSnap = await getDoc(couponRef);
      if (couponSnap.exists()) {
        const liveCoupon = couponSnap.data() as Coupon;
        batch.update(couponRef, {
          usedCount: (liveCoupon.usedCount || 0) + 1,
          totalDiscountGiven: roundCurrency((liveCoupon.totalDiscountGiven || 0) + order.discountAmount),
          updatedAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
    return {
      ...order,
      createdAtIso: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateCloudOrderPipeline(
  orderId: string,
  updates: {
    status: OrderStatus;
    pipelineStep: number;
    characterSheet?: string;
    palette?: PetPalette;
    secondaryPalette?: PetPalette;
    visualTraits?: string[];
    customActions?: CustomActionDef[];
    secondaryVisualTraits?: string[];
    secondaryCustomActions?: CustomActionDef[];
    speciesProfile?: SpeciesProfile;
    secondarySpeciesProfile?: SpeciesProfile;
    errorMessage?: string;
  }
): Promise<void> {
  const path = `orders/${orderId}`;
  try {
    const payload: Record<string, unknown> = {
      status: updates.status,
      pipelineStep: updates.pipelineStep,
      updatedAt: serverTimestamp(),
    };
    if (updates.characterSheet !== undefined) {
      payload.characterSheet = updates.characterSheet.slice(0, 4000);
    }
    if (updates.palette !== undefined) {
      payload.palette = updates.palette;
    }
    if (updates.secondaryPalette !== undefined) {
      payload.secondaryPalette = updates.secondaryPalette;
    }
    if (updates.visualTraits !== undefined) {
      payload.visualTraits = updates.visualTraits.slice(0, 10);
    }
    if (updates.customActions !== undefined) {
      payload.customActions = updates.customActions.slice(0, 3);
    }
    if (updates.secondaryVisualTraits !== undefined) {
      payload.secondaryVisualTraits = updates.secondaryVisualTraits.slice(0, 10);
    }
    if (updates.secondaryCustomActions !== undefined) {
      payload.secondaryCustomActions = updates.secondaryCustomActions.slice(0, 3);
    }
    if (updates.speciesProfile !== undefined) {
      payload.speciesProfile = updates.speciesProfile;
    }
    if (updates.secondarySpeciesProfile !== undefined) {
      payload.secondarySpeciesProfile = updates.secondarySpeciesProfile;
    }
    if (updates.errorMessage !== undefined) {
      payload.errorMessage = updates.errorMessage.slice(0, 500);
    }
    await updateDoc(doc(db, 'orders', orderId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function adminUpdateOrder(
  orderId: string,
  updates: Partial<
    Pick<
      Order,
      | 'status'
      | 'paymentStatus'
      | 'pipelineStep'
      | 'reprocessCount'
      | 'characterSheet'
      | 'palette'
      | 'secondaryPalette'
      | 'visualTraits'
      | 'customActions'
      | 'secondaryVisualTraits'
      | 'secondaryCustomActions'
      | 'speciesProfile'
      | 'secondarySpeciesProfile'
      | 'errorMessage'
    >
  >
): Promise<void> {
  const path = `orders/${orderId}`;
  try {
    await updateDoc(doc(db, 'orders', orderId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function listUserOrders(uid: string): Promise<Order[]> {
  const path = 'orders';
  try {
    const q = query(
      collection(db, path),
      where('userId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listAllOrdersAdmin(): Promise<Order[]> {
  const path = 'orders';
  try {
    const q = query(collection(db, path), orderBy('createdAt', 'desc'), limit(100));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) }));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function listAdmins(): Promise<AdminUserRecord[]> {
  const path = 'admins';
  try {
    const q = query(collection(db, path), limit(50));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as AdminUserRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function addAdminRecord(uid: string, email: string, displayName: string): Promise<void> {
  const cleanUid = uid.trim();
  const path = `admins/${cleanUid}`;
  try {
    await setDoc(doc(db, 'admins', cleanUid), {
      uid: cleanUid,
      email: email.trim().slice(0, 160),
      displayName: displayName.trim().slice(0, 120),
      role: 'admin',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function removeAdminRecord(uid: string): Promise<void> {
  const path = `admins/${uid}`;
  try {
    await deleteDoc(doc(db, 'admins', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
