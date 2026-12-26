import { describe, expect, it } from 'vitest';
import { createApp } from '@/worker/index';

describe('Watchlist price alerts CRUD (Track B1 MVP)', () => {
  const app = createApp();

  it('requires sign-in for alert endpoints', async () => {
    const list = await app.request('/api/alerts');
    expect(list.status).toBe(401);
    const post = await app.request('/api/alerts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ shareClassFigi: 'BBG001S5V8V9', alertType: 'price_above', threshold: 100 }),
    });
    expect(post.status).toBe(401);
  });

  it('signs in, creates a price alert, lists it, and removes it', async () => {
    const login = await app.request('/api/auth/session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'alert-user@valueprism.app', displayName: 'Alert User', tier: 'free' }),
    });
    expect(login.status).toBe(200);
    const cookie = (login.headers.get('set-cookie') ?? '').split(';')[0];

    const bad = await app.request('/api/alerts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie },
      body: JSON.stringify({ shareClassFigi: 'BBG001S5V8V9', alertType: 'nope', threshold: 1 }),
    });
    expect(bad.status).toBe(400);

    const created = await app.request('/api/alerts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie },
      body: JSON.stringify({ shareClassFigi: 'BBG001S5V8V9', alertType: 'price_above', threshold: 250.5 }),
    });
    expect(created.status).toBe(200);
    const createdBody = (await created.json()) as { saved: boolean; alerts: Array<{ id: string }> };
    expect(createdBody.saved).toBe(true);
    expect(createdBody.alerts.length).toBeGreaterThan(0);
    const alertId = createdBody.alerts[0].id;

    const list = await app.request('/api/alerts', { headers: { cookie } });
    expect(list.status).toBe(200);
    const listBody = (await list.json()) as { alerts: Array<{ id: string; threshold: number }> };
    expect(listBody.alerts.some((a) => a.id === alertId)).toBe(true);

    const removed = await app.request(`/api/alerts/${encodeURIComponent(alertId)}`, {
      method: 'DELETE',
      headers: { cookie },
    });
    expect(removed.status).toBe(200);
    const removedBody = (await removed.json()) as { removed: boolean };
    expect(removedBody.removed).toBe(true);

    const after = await app.request('/api/alerts', { headers: { cookie } });
    const afterBody = (await after.json()) as { alerts: Array<{ id: string }> };
    expect(afterBody.alerts.some((a) => a.id === alertId)).toBe(false);
  });
});
