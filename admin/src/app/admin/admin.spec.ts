import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideRouter } from '@angular/router';
import { Admin } from './admin';

describe('Admin streamer mode', () => {
  afterEach(() => localStorage.removeItem('admin_streamer_mode'));

  async function createAdmin() {
    await TestBed.configureTestingModule({
      imports: [Admin],
      providers: [provideHttpClient(), provideRouter([])],
    }).compileComponents();
    return TestBed.createComponent(Admin).componentInstance as any;
  }

  it('masks sensitive values and restores them when toggled off', async () => {
    const admin = await createAdmin();
    expect(admin.sensitive('player@example.com')).toBe('player@example.com');
    expect(admin.userInitial('Player')).toBe('P');

    admin.toggleStreamerMode();

    expect(admin.streamerMode()).toBe(true);
    expect(localStorage.getItem('admin_streamer_mode')).toBe('1');
    expect(admin.sensitive('player@example.com')).toBe('••••••');
    expect(admin.sensitive('')).toBe('—');
    expect(admin.sensitive(12345)).toBe('••••••');
    expect(admin.userInitial('Player')).toBe('P');

    admin.toggleStreamerMode();

    expect(admin.streamerMode()).toBe(false);
    expect(localStorage.getItem('admin_streamer_mode')).toBe('0');
    expect(admin.sensitive('player@example.com')).toBe('player@example.com');
  });

  it('restores the saved streamer mode preference', async () => {
    localStorage.setItem('admin_streamer_mode', '1');
    const admin = await createAdmin();
    expect(admin.streamerMode()).toBe(true);
    expect(admin.sensitive('secret')).toBe('••••••');
  });

  it('detects valid discount prices', async () => {
    const admin = await createAdmin();
    expect(admin.hasDiscount({ cost: 200, discount_cost: 150 })).toBe(true);
    expect(admin.hasDiscount({ cost: 200, discount_cost: 0 })).toBe(true);
    expect(admin.hasDiscount({ cost: 200, discount_cost: 200 })).toBe(false);
    expect(admin.hasDiscount({ cost: 200, discount_cost: null })).toBe(false);
    expect(admin.hasDiscount({ cost: 200 })).toBe(false);
  });

  it('derives the discount price from percent and recalculates on cost changes', async () => {
    const admin = await createAdmin();
    admin.onCostChange(200);
    admin.onDiscountPercentChange(15);
    expect(admin.form.discount_cost).toBe(170);
    expect(admin.form.discount_percent).toBe(15);

    admin.onCostChange(250);
    expect(admin.form.discount_cost).toBe(213);

    admin.onDiscountCostChange(199);
    expect(admin.form.discount_cost).toBe(199);
    expect(admin.form.discount_percent).toBeNull();
  });

  it('clears the derived discount price when the percent is cleared', async () => {
    const admin = await createAdmin();
    admin.onCostChange(200);
    admin.onDiscountPercentChange(20);
    expect(admin.form.discount_cost).toBe(160);
    admin.onDiscountPercentChange(null);
    expect(admin.form.discount_percent).toBeNull();
    expect(admin.form.discount_cost).toBeNull();
  });

  it('places Event Window in its own navigation tab', async () => {
    const admin = await createAdmin();
    const item = admin.navItems().find((nav: { id: string }) => nav.id === 'events');
    expect(item?.label).toBe('Event Window');
    admin.tab.set('events');
    expect(admin.pageTitle()).toBe('Event Window');
  });
});
