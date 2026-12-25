import { ComponentFixture, TestBed } from '@angular/core/testing';
import { DataModelDesigner } from './data-model-designer';

describe('DataModelDesigner', () => {
  let component: DataModelDesigner;
  let fixture: ComponentFixture<DataModelDesigner>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [DataModelDesigner],
    }).compileComponents();

    fixture = TestBed.createComponent(DataModelDesigner);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
