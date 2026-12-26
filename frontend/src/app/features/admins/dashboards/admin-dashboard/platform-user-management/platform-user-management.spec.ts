import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PlatformUserManagement } from './platform-user-management';

describe('PlatformUserManagement', () => {
  let component: PlatformUserManagement;
  let fixture: ComponentFixture<PlatformUserManagement>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PlatformUserManagement],
    }).compileComponents();

    fixture = TestBed.createComponent(PlatformUserManagement);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
