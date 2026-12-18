import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, UrlTree } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { PermissionGuard } from './permission.guard';
import { UtilityService } from '../services/utility.service';

describe('PermissionGuard', () => {
  const run = (allowed: boolean) => {
    TestBed.configureTestingModule({
      imports: [RouterTestingModule],
      providers: [{ provide: UtilityService, useValue: { hasPermission: () => allowed } }],
    });
    const route = { data: { permissions: ['question-paper.generate'] } } as unknown as ActivatedRouteSnapshot;
    return TestBed.runInInjectionContext(() => PermissionGuard(route, {} as any));
  };

  it('allows a user who has the permission', () => {
    expect(run(true)).toBeTrue();
  });

  it('redirects to the landing route instead of cancelling the navigation', () => {
    const result = run(false) as UrlTree;
    expect(result.toString()).toBe(TestBed.inject(Router).parseUrl('/').toString());
  });
});
