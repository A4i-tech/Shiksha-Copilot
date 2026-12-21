import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, Observable, takeUntil } from 'rxjs';
import { environment } from '../../../environments/environment';

// Every /analytics endpoint answers { success, message, data }.
interface ApiEnvelope<T> {
  success: boolean;
  message: string;
  data: T;
}

interface GuestTokenResponse {
  token: string;
  dashboardUuid: string;
  mobileDashboardUuid: string | null;
  supersetUrl: string;
  scope: DashboardScope | null;
  viewer: DashboardViewer | null;
}

export interface DashboardViewer {
  name: string;
  roles: string[];
  areas: string[];
  global: boolean;
}

export interface DashboardScope {
  state: string | null;
  district: string | null;
  block: string | null;
}

export interface BlockDrillRow {
  name: string;
  lpCount: number;
}

export interface DistrictDrillResponse {
  district: string;
  blocks: BlockDrillRow[];
}

@Injectable({ providedIn: 'root' })
export class AnalyticsService {
  dashboardUuid = '';
  mobileDashboardUuid: string | null = null;
  supersetUrl = '';
  scope: DashboardScope | null = null;
  viewer: DashboardViewer | null = null;

  private readonly baseUrl = `${environment.apiUrl}/analytics`;

  constructor(private http: HttpClient) {}

  // cancel$ lets a caller abort the underlying HTTP request on teardown (e.g. component destroy).
  // Always does a real fetch, no shared cache: two overlapping callers (e.g. rapid re-embeds)
  // must not be able to steal or clobber each other's token.
  getGuestToken(cancel$?: Observable<void>): Promise<string> {
    let req$ = this.http.post<ApiEnvelope<GuestTokenResponse>>(`${this.baseUrl}/guest-token`, {});
    if (cancel$) req$ = req$.pipe(takeUntil(cancel$));
    return firstValueFrom(req$).then(({ data }) => {
      this.dashboardUuid = data.dashboardUuid;
      this.mobileDashboardUuid = data.mobileDashboardUuid;
      this.supersetUrl = data.supersetUrl;
      this.scope = data.scope;
      this.viewer = data.viewer;
      return data.token;
    });
  }

  getSyncStatus(): Promise<Date | null> {
    return firstValueFrom(
      this.http.get<ApiEnvelope<{ lastSyncAt: string | null }>>(`${this.baseUrl}/sync-status`)
    ).then(({ data }) => data.lastSyncAt ? new Date(data.lastSyncAt) : null);
  }

  getDistrictDrillData(district: string): Promise<DistrictDrillResponse> {
    const params = new URLSearchParams({ district });
    return firstValueFrom(
      this.http.get<ApiEnvelope<DistrictDrillResponse>>(`${this.baseUrl}/district-drill?${params}`)
    ).then(({ data }) => data);
  }
}
