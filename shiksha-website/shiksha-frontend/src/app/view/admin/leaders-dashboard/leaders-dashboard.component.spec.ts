import { BreakpointObserver } from '@angular/cdk/layout';
import { TranslateService } from '@ngx-translate/core';
import { DashboardViewer, AnalyticsService } from 'src/app/core/services/analytics.service';
import { LeadersDashboardComponent } from './leaders-dashboard.component';

describe('LeadersDashboardComponent viewerLabel', () => {
  const labelFor = (viewer: DashboardViewer | null): string => {
    const analytics = { viewer } as unknown as AnalyticsService;
    const translate = { instant: (key: string) => `[${key}]` } as unknown as TranslateService;
    return new LeadersDashboardComponent(analytics, {} as BreakpointObserver, translate).viewerLabel;
  };

  it('is empty when there is no viewer', () => {
    expect(labelFor(null)).toBe('');
  });

  it('writes the area, then the name and the roles', () => {
    expect(labelFor({ name: 'Asha', roles: ['DEO'], areas: ['Telangana / Vikarabad'], global: false })).toBe('Telangana / Vikarabad: Asha (DEO)');
  });

  it('separates several areas with a bar and several roles with a comma', () => {
    const viewer = { name: 'Asha', roles: ['DEO', 'Head Master'], areas: ['Telangana / Vikarabad', 'Telangana / Medak'], global: false };
    expect(labelFor(viewer)).toBe('Telangana / Vikarabad  |  Telangana / Medak: Asha (DEO, Head Master)');
  });

  it('leaves the brackets out when no role is shown', () => {
    expect(labelFor({ name: 'Asha', roles: [], areas: ['Telangana'], global: false })).toBe('Telangana: Asha');
  });

  it('leaves the area out when the user is bound to none', () => {
    expect(labelFor({ name: 'Asha', roles: ['Observer'], areas: [], global: false })).toBe('Asha (Observer)');
  });

  it('writes the translated "All regions" for a global user', () => {
    expect(labelFor({ name: 'Asha', roles: ['Super Admin'], areas: [], global: true })).toBe('[All regions]: Asha (Super Admin)');
  });
});
