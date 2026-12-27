import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PartnerUsersDashboard } from './partner-users-dashboard';

describe('PartnerUsersDashboard', () => {
  let component: PartnerUsersDashboard;
  let fixture: ComponentFixture<PartnerUsersDashboard>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PartnerUsersDashboard],
    }).compileComponents();

    fixture = TestBed.createComponent(PartnerUsersDashboard);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
