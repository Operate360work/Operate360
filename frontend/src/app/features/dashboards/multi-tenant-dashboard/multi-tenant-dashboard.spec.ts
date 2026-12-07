import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MultiTenantDashboard } from './multi-tenant-dashboard';

describe('MultiTenantDashboard', () => {
  let component: MultiTenantDashboard;
  let fixture: ComponentFixture<MultiTenantDashboard>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MultiTenantDashboard],
    }).compileComponents();

    fixture = TestBed.createComponent(MultiTenantDashboard);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
