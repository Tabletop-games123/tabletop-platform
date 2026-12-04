import { describe, expect, it } from 'vitest';
import { MemoryAdminStore } from '../src/admin/store';

describe('MemoryAdminStore cosmetics', () => {
  it('creates, grants and resolves manual cosmetics', async () => {
    const store = new MemoryAdminStore();
    const created = await store.saveCosmetic({
      slug: 'test_badge', category: 'badge', label: 'Test', description: '',
      styleConfig: {}, grantMode: 'manual', grantRule: 'supporter', isActive: true, sortOrder: 1,
    });
    expect((await store.listCosmetics())).toHaveLength(1);
    expect(await store.availableCosmetics('u1', false, [])).toHaveLength(0);
    await store.grantCosmetic('u1', created.id, 'admin');
    expect((await store.availableCosmetics('u1', false, [])).map((item) => item.slug)).toContain('test_badge');
    await store.revokeCosmetic('u1', created.id);
    expect(await store.availableCosmetics('u1', false, [])).toHaveLength(0);
  });
});

describe('MemoryAdminStore assets and audit', () => {
  it('stores assets and reports owners', async () => {
    const store = new MemoryAdminStore();
    const asset = await store.uploadAsset('image/png', Buffer.from([1, 2, 3]));
    expect((await store.listAssets())[0]?.mimeType).toBe('image/png');
    const cosmetic = await store.saveCosmetic({
      slug: 'owned_badge', category: 'badge', label: 'Owned', description: '',
      styleConfig: {}, assetId: asset.id, grantMode: 'manual', grantRule: null,
      isActive: true, sortOrder: 1,
    });
    await store.grantCosmetic('u1', cosmetic.id, 'admin');
    expect((await store.listCosmetics())[0]?.ownersCount).toBe(1);
    expect(await store.deleteAsset(asset.id)).toEqual({ ok: true, inUse: 0 });
  });

  it('filters audit by target and query', async () => {
    const store = new MemoryAdminStore();
    await store.addAudit({ adminUserId: 'a', action: 'room.pin', targetType: 'room', targetId: 'ABCD' });
    await store.addAudit({ adminUserId: 'a', action: 'user.ban', targetType: 'user', targetId: 'u1' });
    expect((await store.listAudit(10, 0, 'room.', 'ABCD')).map((entry) => entry.action)).toEqual(['room.pin']);
    expect((await store.listAudit(10, 0, undefined, undefined, 'u1')).map((entry) => entry.action)).toEqual(['user.ban']);
  });
});
