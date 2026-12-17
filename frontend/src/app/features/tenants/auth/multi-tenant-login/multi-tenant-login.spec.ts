import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MultiTenantLogin } from './multi-tenant-login';

describe('MultiTenantLogin', () => {
  let component: MultiTenantLogin;
  let fixture: ComponentFixture<MultiTenantLogin>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [MultiTenantLogin],
    }).compileComponents();

    fixture = TestBed.createComponent(MultiTenantLogin);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
