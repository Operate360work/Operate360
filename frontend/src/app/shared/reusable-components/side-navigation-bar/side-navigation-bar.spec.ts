import { ComponentFixture, TestBed } from '@angular/core/testing';
import { SideNavigationBar } from './side-navigation-bar';

describe('SideNavigationBar', () => {
  let component: SideNavigationBar;
  let fixture: ComponentFixture<SideNavigationBar>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [SideNavigationBar],
    }).compileComponents();

    fixture = TestBed.createComponent(SideNavigationBar);
    component = fixture.componentInstance;
    await fixture.whenStable();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
