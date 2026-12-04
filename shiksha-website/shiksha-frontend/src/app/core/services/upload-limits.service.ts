import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { catchError, map, of, shareReplay } from 'rxjs';
import { environment } from 'src/environments/environment';

// Used only when /upload-limits fails; the backend 413 stays the authority.
const FALLBACK_EXCEL_MAX_BYTES = 2 * 1024 * 1024;

@Injectable({ providedIn: 'root' })
export class UploadLimitsService {
  readonly excelMaxBytes$ = this.http
    .get<{ excelMaxBytes: number }>(`${environment.apiUrl}/upload-limits`)
    .pipe(
      map((limits) => limits.excelMaxBytes),
      catchError(() => of(FALLBACK_EXCEL_MAX_BYTES)),
      shareReplay(1),
    );

  constructor(private http: HttpClient) {}
}
