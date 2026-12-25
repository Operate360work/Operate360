import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DataModelDashboard } from './data-model-dashboard';

describe('DataModelDashboard', () => {
  let component: DataModelDashboard;
  let fixture: ComponentFixture<DataModelDashboard>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DataModelDashboard],
    }).compileComponents();

    fixture = TestBed.createComponent(DataModelDashboard);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
