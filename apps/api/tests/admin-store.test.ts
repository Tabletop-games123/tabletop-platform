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
