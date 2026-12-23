import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { Subject } from 'rxjs';

import { AnalyticsService } from './analytics.service';
import { environment } from 'src/environments/environment';

describe('AnalyticsService', () => {
  let service: AnalyticsService;
  let http: HttpTestingController;
  const url = (path: string) => `${environment.apiUrl}/analytics/${path}`;
  const envelope = <T>(data: T) => ({ success: true, message: 'ok', data });

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [HttpClientTestingModule] });
    service = TestBed.inject(AnalyticsService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  describe('getGuestToken', () => {
    const tokenData = {
      token: 'guest-1',
      dashboardUuid: 'desktop-uuid',
      mobileDashboardUuid: 'mobile-uuid',
      supersetUrl: 'https://superset.test',
      scope: { state: 'Telangana', district: null, block: null },
      viewer: { name: 'Asha', roles: ['DEO'], areas: ['Telangana'], global: false },
    };

    it('posts to /analytics/guest-token and returns the token from the envelope', async () => {
      const token = service.getGuestToken();
      const req = http.expectOne(url('guest-token'));
      expect(req.request.method).toBe('POST');
      req.flush(envelope(tokenData));

      expect(await token).toBe('guest-1');
    });

    it('keeps the dashboard ids, the Superset URL, the scope and the viewer for the page', async () => {
      const token = service.getGuestToken();
      http.expectOne(url('guest-token')).flush(envelope(tokenData));
      await token;

      expect(service.dashboardUuid).toBe('desktop-uuid');
      expect(service.mobileDashboardUuid).toBe('mobile-uuid');
      expect(service.supersetUrl).toBe('https://superset.test');
      expect(service.scope).toEqual(tokenData.scope);
      expect(service.viewer).toEqual(tokenData.viewer);
    });

    it('aborts the request when cancel$ emits', () => {
      const cancel$ = new Subject<void>();
      service.getGuestToken(cancel$).catch(() => undefined);
      const req = http.expectOne(url('guest-token'));

      cancel$.next();

      expect(req.cancelled).toBeTrue();
    });

    it('rejects with the HTTP error when the server answers 503', async () => {
      const token = service.getGuestToken();
      http.expectOne(url('guest-token')).flush(
        { success: false, message: 'No dashboard board holds your charts.', data: null },
        { status: 503, statusText: 'Service Unavailable' },
      );

      await expectAsync(token).toBeRejected();
    });
  });

  describe('getSyncStatus', () => {
    it('reads the last sync time from /analytics/sync-status', async () => {
      const result = service.getSyncStatus();
      http.expectOne(url('sync-status')).flush(envelope({ lastSyncAt: '2026-10-22T01:18:27.296664+00:00' }));

      expect(await result).toEqual(new Date('2026-10-22T01:18:27.296664+00:00'));
    });

    it('returns null when the ETL has never synced', async () => {
      const result = service.getSyncStatus();
      http.expectOne(url('sync-status')).flush(envelope({ lastSyncAt: null }));

      expect(await result).toBeNull();
    });
  });

  describe('getDistrictDrillData', () => {
    it('reads the blocks from /analytics/district-drill and encodes the district', async () => {
      const result = service.getDistrictDrillData("O'Neil (East)");
      const req = http.expectOne((r) => r.url.startsWith(url('district-drill')));
      expect(req.request.url).toBe(`${url('district-drill')}?district=O%27Neil+%28East%29`);
      req.flush(envelope({ district: "O'Neil (East)", blocks: [{ name: 'Bodhan', lpCount: 339 }] }));

      expect(await result).toEqual({ district: "O'Neil (East)", blocks: [{ name: 'Bodhan', lpCount: 339 }] });
    });
  });
});
